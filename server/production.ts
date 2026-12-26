import {withAppShell} from "./http/appSplash";
import worker from "./worker";
import type {Env} from "./types";
import {accountFor} from "./auth/identity";
import {configured,exchangeCode,firebaseIdentity,renew,type FirebaseConfig} from "./auth/firebase";
import {assert,HttpError,safeFailure} from "./http/errors";
import {ensurePilot} from "./services/pilot";
import {privilegedWorkspace} from "./services/studentRegistration";
import {acceptAdminInvites,activateGmailInvite} from "./services/adminConsole";
import {supabasePosters} from "./services/supabasePosters";

type ProductionEnv = Env & FirebaseConfig & {SUPABASE_POSTERS_URL?:string;SUPABASE_POSTERS_KEY?:string};
const prefix="__Host-campus-";
const cookie=(name:string,value:string,age:number)=>prefix+name+"="+encodeURIComponent(value)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+age;
function cookies(r:Request){
  const values=new Map<string,string>();
  for(const part of (r.headers.get("Cookie")||"").split(";")){
    const [key,...rest]=part.trim().split("=");
    if (key.startsWith(prefix)) {
      try {
        values.set(key.slice(prefix.length), decodeURIComponent(rest.join("=")));
      } catch {
        // Ignore malformed cookies so the user can still reach sign-in.
      }
    }
  }
  return values;
}
function redirect(path:string){return new Response(null,{status:303,headers:{Location:path,"Cache-Control":"no-store"}});}
function base64url(data:Uint8Array){return btoa(String.fromCharCode(...data)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
function sessionCookies(response:Response,id:string,refresh:string){
  response.headers.append("Set-Cookie",cookie("id",id,3300));
  response.headers.append("Set-Cookie",cookie("refresh",refresh,14*86400));
  response.headers.set("Cache-Control","no-store");
  return response;
}
const publicPages = new Set(["/sign-in", "/privacy", "/terms", "/delete-account", "/account-deleted"]);
function isPage(request: Request, path: string) {
  return (request.method === "GET" || request.method === "HEAD" || path === "/auth/profile") &&
    !path.startsWith("/api/") && !path.split("/").at(-1)?.includes(".");
}
type SignInStage = "start" | "state" | "provider" | "identity" | "invitation" | "authorization" | "session";
function pageFailure(request: Request, error: unknown, stage?: SignInStage) {
  const path = new URL(request.url).pathname;
  const requestId = crypto.randomUUID();
  const failure = safeFailure(error, requestId, "production-auth");
  if (!isPage(request, path)) return failure;
  if (path === "/auth/google/callback" || path === "/signin-google") {
    const code = error instanceof HttpError ? error.code : "SERVER_ERROR";
    const knownReasons: Record<string,string> = {
      INVITE_EXPIRED:"invite-expired", INVITE_REVOKED:"invite-revoked", INVITE_MISSING:"restricted",
      AUTH_EMBEDDED:"browser", VERIFIED_GOOGLE_REQUIRED:"provider",
    };
    const fallback = stage==="invitation" && failure.status>=500 ? "activation"
      : stage==="session" ? "session"
      : ["provider","identity"].includes(stage ?? "") ? "provider"
      : failure.status>=500 ? "unavailable" : failure.status===403 ? "restricted" : "retry";
    const reason = knownReasons[code] ?? fallback;
    console.error(JSON.stringify({operation:"production-signin",requestId,stage,code,status:failure.status}));
    const response = redirect("/sign-in?" + new URLSearchParams({reason,ref:requestId}));
    response.headers.set("X-Request-ID",requestId);
    response.headers.append("Set-Cookie", cookie("oauth", "", 0));
    if(path==="/auth/google/callback" && stage!=="state")
      for(const name of ["id","refresh"]) response.headers.append("Set-Cookie", cookie(name,"",0));
    return response;
  }
  if (failure.status === 401) {
    const response = redirect("/sign-in");
    for (const name of ["id", "refresh"]) response.headers.append("Set-Cookie", cookie(name, "", 0));
    return response;
  }
  const message = failure.status === 403 ? "Access denied" : "Campus Hub is temporarily unavailable";
  const link = "/";
  return new Response(request.method === "HEAD" ? null : `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${message} · Campus Hub</title><main><h1>${message}</h1><a href="${link}">Back to Campus Hub</a></main></html>`, {
    status: failure.status,
    headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"},
  });
}
async function route(r:Request,env:ProductionEnv, setStage: (stage: SignInStage)=>void){
  const u=new URL(r.url),path=u.pathname,c=cookies(r);
  if(/^\/(demo|workspace|start|__preview|__e2e|mcp|preview-status)(\/|$)/.test(path))return new Response(null,{status:404});
  if(path==="/api/auth/options")return Response.json({ready:configured(env),path:"/signin-google",production:true,posterUploads:!!env.BUCKET},{headers:{"Cache-Control":"no-store"}});
  if(path==="/signin")return redirect("/sign-in");
  if(path==="/signout-with-chatgpt"){
    const res=redirect("/sign-in");
    for(const k of ["id","refresh","oauth"])res.headers.append("Set-Cookie",cookie(k,"",0));
    return res;
  }
  const callback=u.origin+"/auth/google/callback";
  if(path==="/signin-google"){
    setStage("start");
    assert(configured(env),503,"CONFIGURATION","Google sign-in configuration is pending.");
    const verifier=base64url(crypto.getRandomValues(new Uint8Array(32))),state=crypto.randomUUID();
    const challenge=base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
    const params=new URLSearchParams({client_id:env.GOOGLE_OAUTH_CLIENT_ID!,response_type:"code",scope:"openid email profile",
      redirect_uri:callback,state,code_challenge:challenge,code_challenge_method:"S256",prompt:"select_account"});
    const res=redirect("https://accounts.google.com/o/oauth2/v2/auth?"+params);
    res.headers.append("Set-Cookie",cookie("oauth",state+"."+verifier,600));return res;
  }
  if(path=== "/auth/google/callback"){
    setStage("state");
    const [state,verifier]=(c.get("oauth")||"").split(".");
    assert(configured(env)&&state&&verifier&&u.searchParams.get("state")===state,401,"AUTH_STATE","Restart Google sign-in.");
    setStage("provider");
    assert(u.searchParams.get("error")!=="disallowed_useragent",400,"AUTH_EMBEDDED","Open Campus Hub in Safari or Chrome.");
    assert(u.searchParams.get("code"),401,"AUTH_PROVIDER","Google sign-in did not finish.");
    const tokens=await exchangeCode(env,u.searchParams.get("code")!,verifier,callback);
    assert(tokens.idToken&&tokens.refreshToken,401,"AUTH_PROVIDER","Google sign-in did not finish.");
    setStage("identity");
    const identity=await firebaseIdentity(tokens.idToken,env);
    setStage("invitation");
    assert(env.DB,503,"CONFIGURATION","Database unavailable.");
    await ensurePilot(env.DB,env.CAMPUS_PILOT_CONFIG);
    const gmailDecision=await activateGmailInvite(env.DB,identity);
    setStage("authorization");
    const account=await accountFor(env.DB,identity,false,true,true).catch(error=>{
      if(gmailDecision && error instanceof HttpError && error.code==="COLLEGE_ACCESS_REQUIRED")
        throw new HttpError(403,gmailDecision,"Invited access could not be resolved.");
      throw error;
    });
    setStage("invitation");
    await acceptAdminInvites(env.DB,account);
    const destination=account.externalLeadOnly || account.externalStaffOnly ? await privilegedWorkspace(env.DB,account) : "/";
    setStage("session");
    assert(destination,403,"COLLEGE_ACCESS_REQUIRED","Your invited access is no longer active.");
    const res=sessionCookies(redirect(destination),tokens.idToken,tokens.refreshToken);
    res.headers.append("Set-Cookie",cookie("oauth","",0));return res;
  }
  if(path==="/" && !c.has("id")&&!c.has("refresh"))return redirect("/sign-in");
  const protectedRoute=path==="/"||path.startsWith("/api/")||/^\/admin(?:\/|$)/.test(path)||path==="/auth/profile"||(isPage(r,path)&&!publicPages.has(path));
  if(!protectedRoute)return worker.fetch(r,env);
  if(r.method!=="GET" && r.method!=="HEAD")assert(r.headers.get("Origin")===u.origin,403,"CSRF","Same-origin request required.");
  const id=c.get("id"), refresh=c.get("refresh");
  let refreshed: Awaited<ReturnType<typeof renew>> | undefined;
  async function authenticated() {
    if (id) {
      try { return await firebaseIdentity(id,env); }
      catch (error) {
        if (!(error instanceof HttpError && error.code==="SESSION_EXPIRED" && refresh && configured(env))) throw error;
      }
    }
    assert(refresh && configured(env),401,"AUTH_REQUIRED","Sign in to continue.");
    refreshed=await renew(env,refresh);
    assert(refreshed.idToken && refreshed.refreshToken,401,"AUTH_REQUIRED","Sign in to continue.");
    return firebaseIdentity(refreshed.idToken,env);
  }
  const identity=await authenticated();
  assert(env.DB,503,"CONFIGURATION","Database unavailable.");
  let response:Response;
  if (!path.startsWith("/api/")) {
    const a = await accountFor(env.DB,identity,false,true);
    const adminPage = /^\/admin(?:\/|$)/.test(path);
    if (path==="/" || path==="/auth/profile" || adminPage || !a.year || a.externalLeadOnly || a.externalStaffOnly) {
      await acceptAdminInvites(env.DB,a);
      const workspace = await privilegedWorkspace(env.DB,a);
      if (adminPage) assert(workspace==="/admin/",403,"PERMISSION","Super admin access required.");
      if (path==="/") response=redirect(workspace ?? (a.year ? "/home" : "/auth/profile"));
      else if (path==="/auth/profile") {
        if (workspace) response=redirect(workspace);
        else if (r.method!=="GET" && r.method!=="HEAD") response=new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});
        else if (a.year && u.searchParams.get("edit")!=="1") response=redirect("/home");
        else {
          const page=await worker.fetch(r,env);
          response=new Response(page.body,page);
          response.headers.set("Cache-Control","no-store");
        }
      } else if (a.externalStaffOnly && path!=="/notifications" && !/^\/workflow(?:\/|$)/.test(path)) {
        assert(workspace,403,"COLLEGE_ACCESS_REQUIRED","Your invited staff access is no longer active.");
        response=redirect(workspace);
      } else if (a.externalLeadOnly && path!=="/notifications" && !/^\/(club|workflow)(\/|$)/.test(path) && !(/^\/book\/[^/]+\/slot$/.test(path) && u.searchParams.get("clubBooking")==="1")) response=redirect("/club/overview");
      else if (!workspace && !a.year && !publicPages.has(path)) response=redirect("/auth/profile");
      else response=await worker.fetch(r,env);
    } else response=await worker.fetch(r,env);
  } else {
    const headers=new Headers(r.headers);
    for(const key of [...headers.keys()])if(key.startsWith("oai-")||key==="cookie")headers.delete(key);
    headers.set("oai-authenticated-user-id",identity.id);headers.set("oai-authenticated-user-email",identity.email);
    headers.set("oai-authenticated-user-full-name",encodeURIComponent(identity.name));headers.set("oai-authenticated-user-full-name-encoding","percent-encoded-utf-8");
    response=await worker.fetch(new Request(r,{headers}),env);
  }
  return refreshed?.idToken && refreshed.refreshToken
    ? sessionCookies(new Response(response.body,response),refreshed.idToken,refreshed.refreshToken)
    : response;
}
export default {scheduled:worker.scheduled,async fetch(r:Request,env:ProductionEnv){
  let stage: SignInStage | undefined;
  try{
    const response=await route(r,{...env,BUCKET:env.BUCKET ?? supabasePosters(env.SUPABASE_POSTERS_URL,env.SUPABASE_POSTERS_KEY),
      CAMPUS_PREVIEW_IDENTITIES:undefined,productionInviteRequired:true}, next=>{stage=next;});
    const path=new URL(r.url).pathname;
    if(r.method!=="GET"||response.status!==200||!response.headers.get("Content-Type")?.includes("text/html")||/^\/admin(?:\/|$)/.test(path))return response;
    return new Response(withAppShell(await response.text(),!publicPages.has(path)&&path!=="/auth/profile"),response);
  }
  catch(e){return pageFailure(r,e,stage);}
}};
