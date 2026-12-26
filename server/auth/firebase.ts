import {assert,HttpError} from "../http/errors";
import type {Identity} from "../types";

export interface FirebaseConfig {
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
}

export function configured(env: FirebaseConfig) {
  return !!(env.FIREBASE_PROJECT_ID && env.FIREBASE_WEB_API_KEY && env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);
}

async function identityFetch(url: string, init: RequestInit = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { ...init, redirect: "manual", signal: controller.signal });
    if (response.status >= 300 && response.status < 400) throw new Error("Unexpected identity redirect");
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function provider(url: string, body: URLSearchParams | Record<string,unknown>) {
  let response: Response;
  try {
    response = await identityFetch(url, {method:"POST",
      headers:{"Content-Type":body instanceof URLSearchParams ? "application/x-www-form-urlencoded" : "application/json"},
      body:body instanceof URLSearchParams ? body.toString() : JSON.stringify(body)});
  } catch { throw new HttpError(503,"AUTH_UNAVAILABLE","The identity service is unavailable."); }
  assert(response.ok,response.status===400 || response.status===401 ? 401 : 503,"AUTH_PROVIDER","Sign-in could not be verified. Please try again.");
  return response.json();
}

type SigningKey = JsonWebKey & {kid:string};
let keyCache: {until:number; fetchedAt:number; keys:SigningKey[]}|undefined;

async function loadKeys() {
  try {
    const response = await identityFetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    if (!response.ok) throw new Error();
    const data = await response.json() as {keys: SigningKey[]};
    if (!Array.isArray(data.keys) || !data.keys.length) throw new Error();
    const ttl = Number(response.headers.get("Cache-Control")?.match(/max-age=(\d+)/i)?.[1] ?? 0);
    const age = Number(response.headers.get("Age") ?? 0);
    const fetchedAt = Date.now();
    return {keys: data.keys, fetchedAt, until: fetchedAt + Math.max(0, Math.min(ttl - age, 3600)) * 1000};
  } catch {
    throw new HttpError(503, "AUTH_UNAVAILABLE", "Signing keys are unavailable.");
  }
}
function decodePart(value:string){
  return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
}
async function signedClaims(token:string){
  let header,claims,signature;
  const [encodedHeader,body,encodedSignature]=token.split(".");
  try {
    header=JSON.parse(new TextDecoder().decode(decodePart(encodedHeader)));
    claims=JSON.parse(new TextDecoder().decode(decodePart(body)));
    signature=decodePart(encodedSignature);
  } catch {throw new HttpError(401,"AUTH_REQUIRED","Invalid ID token.");}
  assert(header?.alg==="RS256" && typeof header.kid==="string",401,"AUTH_REQUIRED","Invalid ID token.");
  const now = Date.now();
  const cached = keyCache;
  const missing = !cached?.keys.some(key => key.kid === header.kid);
  const keys = !cached || cached.until <= now || (missing && now - cached.fetchedAt >= 30_000)
    ? (keyCache = await loadKeys())
    : cached;
  const jwk = keys.keys.find(key => key.kid === header.kid && key.kty === "RSA");
  assert(jwk,401,"AUTH_REQUIRED","Unknown ID token signing key.");
  const algorithm={name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"};
  const key=await crypto.subtle.importKey("jwk",jwk,algorithm,false,["verify"]);
  assert(await crypto.subtle.verify(algorithm,key,signature,new TextEncoder().encode(encodedHeader+"."+body)),401,"AUTH_REQUIRED","Invalid ID token signature.");
  return claims;
}
export async function firebaseIdentity(token:string, env:FirebaseConfig):Promise<Identity> {
  assert(env.FIREBASE_PROJECT_ID && env.FIREBASE_WEB_API_KEY,503,"CONFIGURATION","Firebase is not configured.");
  assert(token && token.length<8192 && token.split(".").length===3,401,"AUTH_REQUIRED","Sign in to continue.");
  const claims=await signedClaims(token);
  const now = Math.floor(Date.now() / 1000);
  assert(typeof claims?.sub === "string" && claims.sub.length > 0 && claims.sub.length <= 128 &&
    claims.aud === env.FIREBASE_PROJECT_ID && claims.iss === "https://securetoken.google.com/" + env.FIREBASE_PROJECT_ID &&
    Number.isInteger(claims.exp) && claims.exp > claims.iat && Number.isInteger(claims.iat) && claims.iat <= now &&
    Number.isInteger(claims.auth_time) && claims.auth_time <= claims.iat,
    401, "AUTH_REQUIRED", "Your sign-in has expired or is invalid.");
  assert(claims.exp > now, 401, "SESSION_EXPIRED", "Your sign-in has expired.");
  // Read current revocation, disabled and email state independently of the signed claims.
  const result=await provider("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{idToken:token}) as {
    users?: {localId:string; email:string; emailVerified:boolean; validSince:string; disabled?:boolean; displayName?:string}[]
  };
  const user = result.users?.find(candidate => candidate.localId === claims.sub);
  assert(user && !user.disabled && /^\d+$/.test(user.validSince) &&
    Number.isSafeInteger(Number(user.validSince)) && claims.auth_time >= Number(user.validSince),
    401, "AUTH_REQUIRED", "Your sign-in has expired or was revoked.");
  assert(user.emailVerified===true && user.email && claims.email_verified===true && claims.email===user.email &&
    !claims.firebase?.tenant && claims.firebase?.sign_in_provider==="google.com",403,"VERIFIED_GOOGLE_REQUIRED","Use a verified Google account.");
  return {id:"firebase:"+env.FIREBASE_PROJECT_ID+":"+user.localId,email:user.email.trim().toLowerCase(),name:(user.displayName || user.email).slice(0,120)};
}
export async function exchangeCode(env:FirebaseConfig,code:string,verifier:string,callback:string) {
  const google=await provider("https://oauth2.googleapis.com/token",new URLSearchParams({
    code,code_verifier:verifier,client_id:env.GOOGLE_OAUTH_CLIENT_ID!,client_secret:env.GOOGLE_OAUTH_CLIENT_SECRET!,
    redirect_uri:callback,grant_type:"authorization_code"
  })) as {id_token?:string};
  assert(google.id_token,401,"AUTH_REQUIRED","Google sign-in failed.");
  return await provider("https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY!),{
    requestUri:callback,postBody:new URLSearchParams({providerId:"google.com",id_token:google.id_token}).toString(),returnSecureToken:true
  }) as {idToken?:string;refreshToken?:string};
}
export async function renew(env:FirebaseConfig,token:string) {
  const result=await provider("https://securetoken.googleapis.com/v1/token?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY!),new URLSearchParams({grant_type:"refresh_token",refresh_token:token})) as {id_token?:string;refresh_token?:string};
  return {idToken:result.id_token,refreshToken:result.refresh_token};
}
