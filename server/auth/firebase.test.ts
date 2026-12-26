import {afterEach,expect,it,vi} from "vitest";
import {firebaseIdentity} from "./firebase";

const env={FIREBASE_PROJECT_ID:"isolated-test",FIREBASE_WEB_API_KEY:"fixture"};
const now=Math.floor(Date.now()/1000);
const claims={sub:"one",aud:env.FIREBASE_PROJECT_ID,iss:"https://securetoken.google.com/isolated-test",email:"student@example.invalid",email_verified:true,iat:now-2,auth_time:now-5,exp:now+300,firebase:{sign_in_provider:"google.com"}};
const user={localId:"one",emailVerified:true,email:claims.email,validSince:String(now-10)};
const algorithm={name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"};
const keys=await crypto.subtle.generateKey({...algorithm,modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},true,["sign","verify"]);
const publicKey={...await crypto.subtle.exportKey("jwk",keys.publicKey),kid:"test"};
async function token(p:object){
  const encode=(v:object)=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const input=encode({alg:"RS256",kid:"test"})+"."+encode(p);
  return input+"."+Buffer.from(await crypto.subtle.sign(algorithm,keys.privateKey,new TextEncoder().encode(input))).toString("base64url");
}
function mockLookup(response:Response){
  const lookup=vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch",(url:string,options:unknown)=>url.includes("/jwk/")?Response.json({keys:[publicKey]}):lookup(url,options));return lookup;
}
afterEach(()=>vi.unstubAllGlobals());
it("maps a Google-validated token to its project and uid, never its claimed role",async()=>{
  const lookup=mockLookup(Response.json({users:[user]}));
  const jwt=await token({...claims,role:"super-admin"});expect(await firebaseIdentity(jwt,env)).toEqual({id:"firebase:isolated-test:one",name:user.email,email:user.email});
  expect(lookup.mock.calls[0][1].body).toBe(JSON.stringify({idToken:jwt}));
});
it.each([
  [{aud:"unrelated"},{}],[{sub:"another"},{}],[{iss:"unrelated"},{}],[{exp:now-1},{}],
  [{firebase:{sign_in_provider:"password"}},{}],[{email_verified:false},{}],[{},{emailVerified:false}],
  [{},{disabled:true}],[{},{validSince:String(now)}],[{},{validSince:undefined}]
])("refuses invalid claims or account state",async(payload,record)=>{
  mockLookup(Response.json({users:[{...user,...record}]}));
  await expect(firebaseIdentity(await token({...claims,...payload}),env)).rejects.toThrow();
});
it("propagates provider rejection before using client claims",async()=>{
  mockLookup(new Response(null,{status:400}));
  await expect(firebaseIdentity(await token(claims),env)).rejects.toMatchObject({status:401});
});
it("rejects a changed signature before account lookup",async()=>{
  const lookup=mockLookup(Response.json({users:[user]}));
  const parts=(await token(claims)).split(".");
  parts[2]=(parts[2][0]==="A"?"B":"A")+parts[2].slice(1);
  await expect(firebaseIdentity(parts.join("."),env)).rejects.toMatchObject({status:401});
  expect(lookup).not.toHaveBeenCalled();
});
it("reports expiry separately only for a signed token for this project",async()=>{
  const lookup=mockLookup(Response.json({users:[user]}));
  await expect(firebaseIdentity(await token({...claims,exp:now-1}),env)).rejects.toMatchObject({code:"SESSION_EXPIRED"});
  await expect(firebaseIdentity(await token({...claims,exp:now-1,aud:"different-project"}),env)).rejects.toMatchObject({code:"AUTH_REQUIRED"});
  expect(lookup).not.toHaveBeenCalled();
});
