import type {Account,Database,Env} from "../types";
import {maintainWorkflow} from "../services/workflow";
import {assert} from "../http/errors";
export async function reminderStatus(db:Database,account:Account){const row=await db.prepare("SELECT data FROM maintenance_runs WHERE college_id=? ORDER BY ran_at DESC,id DESC LIMIT 1").bind(account.collegeId).first<{data:string}>();return row?JSON.parse(row.data):null;}
export async function runReminderJob(db:Database,account:Account,env:Env){
 assert(env.CAMPUS_MAINTENANCE_USER_ID===account.id,403,"PERMISSION","This account is not the configured reminder-job principal.");
 const active=await db.prepare("SELECT 1 FROM college_memberships WHERE college_id=? AND user_id=? AND active=1").bind(account.collegeId,account.id).first();assert(active,403,"PERMISSION","The reminder-job account is no longer active.");
 const counts=async()=>({reminders:Number((await db.prepare("SELECT COUNT(*) n FROM booking_notices WHERE college_id=? AND id LIKE 'reminder:%'").bind(account.collegeId).first<{n:number}>())?.n??0),expired:Number((await db.prepare("SELECT COUNT(*) n FROM booking_requests WHERE college_id=? AND status='expired'").bind(account.collegeId).first<{n:number}>())?.n??0)});
 const before=await counts();await maintainWorkflow(db,account,env);const after=await counts(),result={runId:crypto.randomUUID(),ranAt:new Date().toISOString(),remindersCreated:after.reminders-before.reminders,holdsExpired:after.expired-before.expired};
 await db.prepare("INSERT INTO maintenance_runs(college_id,id,actor_id,ran_at,data) VALUES(?,?,?,?,?)").bind(account.collegeId,result.runId,account.id,result.ranAt,JSON.stringify(result)).run();return result;
}
