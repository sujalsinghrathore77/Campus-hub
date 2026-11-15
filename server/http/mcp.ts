import type {Env} from "../types";
import {sitesIdentity,accountFor} from "../auth/identity";
import {HttpError,assert} from "./errors";
import {runReminderJob,reminderStatus} from "../jobs/reminders";
const tools=[{name:"run_booking_reminders",description:"Run college-scoped pending-booking reminder and expiry maintenance once. Idempotent in-app notices only; no approval, publication, email or push. Restricted to the operator-configured authenticated maintenance principal.",inputSchema:{type:"object",properties:{},additionalProperties:false}},{name:"booking_reminder_status",description:"Read the last successful reminder-maintenance run for the configured principal’s college.",inputSchema:{type:"object",properties:{},additionalProperties:false}}];
export async function mcp(request:Request,env:Env){
 let id:unknown=null;try{
  assert(request.method==="POST",405,"METHOD","Use POST JSON-RPC.");const reader=request.body?.getReader(),chunks:Uint8Array[]=[];let size=0;if(reader)while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>32768){await reader.cancel();assert(false,413,"REQUEST_SIZE","Request too large.");}chunks.push(r.value);}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}const body=JSON.parse(new TextDecoder().decode(bytes));id=body.id??null;
  if(body.method==="notifications/initialized")return new Response(null,{status:204});
  let result:unknown;
  if(body.method==="server/discover")result={supportedVersions:["2026-07-28"],capabilities:{tools:{}}};
  else if(body.method==="initialize")result={protocolVersion:"2026-07-28",capabilities:{tools:{}},serverInfo:{name:"campusevent-maintenance",version:"1.0.0"}};
  else if(body.method==="tools/list")result={tools};
  else{
   assert(body.method==="tools/call"&&tools.some(t=>t.name===body.params?.name),404,"NOT_FOUND","Unknown maintenance tool.");assert(env.DB,503,"CONFIGURATION","Database unavailable.");const account=await accountFor(env.DB,sitesIdentity(request));
   assert(account.id===env.CAMPUS_MAINTENANCE_USER_ID,403,"PERMISSION","This account is not the configured reminder-job principal.");
   assert(!body.params.arguments||Object.keys(body.params.arguments).length===0,400,"VALIDATION","Maintenance scope is assigned by the server.");
   const value=body.params.name==="run_booking_reminders"?await runReminderJob(env.DB,account,env):await reminderStatus(env.DB,account);result={content:[{type:"text",text:JSON.stringify(value)}]};
  }
  return Response.json({jsonrpc:"2.0",id,result},{headers:{"Cache-Control":"no-store"}});
 }catch(e){const code=e instanceof HttpError?e.status:e instanceof SyntaxError?400:503;return Response.json({jsonrpc:"2.0",id,error:{code:-32000,message:e instanceof HttpError&&code<500?e.message:"Reminder maintenance is unavailable. No successful run was recorded; retry safely."}},{status:code>=500?503:code===403||code===401?code:400,headers:{"Cache-Control":"no-store"}});}
}
