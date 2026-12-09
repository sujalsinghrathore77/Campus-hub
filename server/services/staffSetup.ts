import type {Database} from "../types";
import {assert} from "../http/errors";
/** Operator deployment configuration only, never a client request body. */
export async function controlledStaffSetup(db:Database,raw?:string){
  if(!raw)return;
  let config:any;try{config=JSON.parse(raw);}catch{assert(false,503,"CONFIGURATION","Staff configuration is invalid.");}
  assert(typeof config.collegeId==="string"&&Array.isArray(config.assignments)&&Array.isArray(config.chains??[]),503,"CONFIGURATION","Staff configuration is invalid.");
  if(await db.prepare("SELECT 1 FROM admin_revisions WHERE college_id=?").bind(config.collegeId).first())return;
  for(const a of config.assignments){
    assert(typeof a.userId==="string"&&typeof a.email==="string"&&[null,"faculty","hod","resource-admin","super-admin","department-reviewer"].includes(a.role),503,"CONFIGURATION","Invalid staff assignment.");
    const user=await db.prepare("SELECT 1 FROM users u JOIN college_memberships m ON m.user_id=u.id WHERE u.id=? AND u.email=? AND m.college_id=? AND m.active=1").bind(a.userId,a.email.toLowerCase(),config.collegeId).first();
    if(!user)continue;
    if(a.role===null){await db.prepare("DELETE FROM workflow_staff WHERE college_id=? AND user_id=?").bind(config.collegeId,a.userId).run();continue;}
    for(const field of ["departments","venues","clubs"])assert(Array.isArray(a[field])&&a[field].every((x:unknown)=>typeof x==="string"&&x.length>0&&x.length<=100),503,"CONFIGURATION","Invalid staff scope.");
    for(const id of a.venues)assert(await db.prepare("SELECT 1 FROM venue_resources WHERE college_id=? AND id=?").bind(config.collegeId,id).first(),503,"CONFIGURATION","Assigned venue is missing.");
    for(const id of a.clubs)assert(await db.prepare("SELECT 1 FROM clubs WHERE college_id=? AND id=?").bind(config.collegeId,id).first(),503,"CONFIGURATION","Assigned club is missing.");
    await db.prepare("INSERT INTO workflow_staff(college_id,user_id,role,departments,venues,clubs) VALUES(?,?,?,?,?,?) ON CONFLICT(college_id,user_id) DO UPDATE SET role=excluded.role,departments=excluded.departments,venues=excluded.venues,clubs=excluded.clubs WHERE workflow_staff.role!=excluded.role OR workflow_staff.departments!=excluded.departments OR workflow_staff.venues!=excluded.venues OR workflow_staff.clubs!=excluded.clubs").bind(config.collegeId,a.userId,a.role,JSON.stringify(a.departments),JSON.stringify(a.venues),JSON.stringify(a.clubs)).run();
  }
  for(const c of config.chains??[]){
    assert(typeof c.venueId==="string"&&Array.isArray(c.steps)&&c.steps.length>=2&&c.steps.length<=3&&c.steps.every((s:any)=>typeof s.id==="string"&&typeof s.label==="string"&&["faculty","hod","resource-admin"].includes(s.role)),503,"CONFIGURATION","Invalid initial approval chain.");
    // Bootstrap only. Subsequent editor changes are never reverted by deployment config.
    await db.prepare("INSERT INTO workflow_chains(college_id,venue_id,version,steps) VALUES(?,?,1,?) ON CONFLICT(college_id,venue_id) DO NOTHING").bind(config.collegeId,c.venueId,JSON.stringify(c.steps.map((s:any,i:number)=>({...s,position:i})))).run();
  }
}
