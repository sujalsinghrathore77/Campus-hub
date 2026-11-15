import {it,expect,vi} from "vitest";
import {SqliteDatabase} from "./testing/sqlite";
import {seedTestDatabase} from "./testing/seeds";
import {mcp} from "./http/mcp";
import {runReminderJob} from "./jobs/reminders";
import type {Account,Env} from "./types";
it("authenticates a maintenance-only principal, scopes its college and records real successful runs",async()=>{
 const db=new SqliteDatabase();db.migrate();seedTestDatabase(db);const env:Env={DB:db,CAMPUS_MAINTENANCE_USER_ID:"student-a"};
 const call=(name:string,user="student-a",args={})=>mcp(new Request("https://campus.test/mcp",{method:"POST",headers:{"Content-Type":"application/json","oai-authenticated-user-id":user,"oai-authenticated-user-email":user+"@pilot.test"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})}),env);
 try{
  expect((await call("run_booking_reminders","student-b")).status).toBe(403);expect((await call("run_booking_reminders","student-a",{collegeId:"beta"})).status).toBe(400);
  const response=await call("run_booking_reminders");expect(response.status).toBe(200);const body=await response.json(),run=JSON.parse(body.result.content[0].text);expect(run).toMatchObject({remindersCreated:0,holdsExpired:0});
  expect(db.connection.prepare("SELECT COUNT(*) n FROM maintenance_runs WHERE college_id='alpha'").get()?.n).toBe(1);expect(db.connection.prepare("SELECT COUNT(*) n FROM maintenance_runs WHERE college_id='beta'").get()?.n).toBe(0);expect(db.connection.prepare("SELECT COUNT(*) n FROM workflow_staff").get()?.n).toBe(0);
  const status=await(await call("booking_reminder_status")).json();expect(JSON.parse(status.result.content[0].text).runId).toBe(run.runId);
  const original=db.prepare.bind(db);vi.spyOn(db,"prepare").mockImplementation(sql=>original(sql.startsWith("INSERT INTO maintenance_runs")?"INSERT INTO maintenance_runs(no_such_column) VALUES(1)":sql));
  await expect(runReminderJob(db,{id:"student-a",collegeId:"alpha"} as Account,env)).rejects.toThrow();
 }finally{vi.restoreAllMocks();db.close();}
});
it("the runnable job emits each due threshold once and expires a hold without a queue visit",async()=>{
 const db=new SqliteDatabase();db.migrate();seedTestDatabase(db);const now=Date.now(),date=new Date(now+7*86400000).toISOString().slice(0,10),expires=new Date(now+10*60000).toISOString();
 db.connection.prepare("INSERT INTO booking_requests VALUES(?,?,?,?,?,?,?,?,?,?)").run("alpha","reminder-seed","lead-a","ana",date,600,720,"pending",expires,JSON.stringify({id:"reminder-seed",venueId:"ana",eventName:"Reminder job fixture",date,start:10,end:12,status:"pending",createdAt:new Date(now).toISOString(),recruit:false}));
 const env:Env={DB:db,CAMPUS_MAINTENANCE_USER_ID:"student-a"},account={id:"student-a",email:"student-a@pilot.test",name:"Test student",collegeId:"alpha",collegeName:"Test college",year:1,pilot:false};
 try{expect((await runReminderJob(db,account,env)).remindersCreated).toBe(2);expect((await runReminderJob(db,account,env)).remindersCreated).toBe(0);vi.spyOn(Date,"now").mockReturnValue(now+11*60000);expect((await runReminderJob(db,account,env)).holdsExpired).toBe(1);expect(db.connection.prepare("SELECT COUNT(*) n FROM booking_notices WHERE id LIKE 'reminder:%'").get()?.n).toBe(2);}finally{vi.restoreAllMocks();db.close();}
});
