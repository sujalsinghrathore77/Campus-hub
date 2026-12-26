import {afterEach, expect, it, vi} from "vitest";
import {api} from "./http/api";
import {MemoryBucket,SqliteDatabase} from "./testing/sqlite";
import {blankInput} from "../src/data/communityFixtures";
import {encode as png} from "fast-png";
import {HttpError} from "./http/errors";
import {exchangeCode, firebaseIdentity, renew} from "./auth/firebase";
import type {Env} from "./types";

vi.mock("./worker",()=>({default:{fetch:(r:Request,env:Env)=>api(r,env),scheduled:vi.fn()}}));
vi.mock("./auth/firebase",async(importActual)=>({
  ...await importActual<typeof import("./auth/firebase")>(),
  exchangeCode:vi.fn(),firebaseIdentity:vi.fn(),renew:vi.fn()
}));
import production from "./production";
afterEach(()=>vi.resetAllMocks());
it("self-registers a verified AIT student, persists private profile data and preserves invited access",async()=>{
  const db=new SqliteDatabase(); db.migrate();
  const email="student@acharya.ac.in";
  const college="acharya-institute-of-technology";
  const env={DB:db,FIREBASE_PROJECT_ID:"fixture",FIREBASE_WEB_API_KEY:"fixture",GOOGLE_OAUTH_CLIENT_ID:"fixture",GOOGLE_OAUTH_CLIENT_SECRET:"fixture",
    CAMPUS_PILOT_CONFIG:JSON.stringify({id:college,name:"Test",invites:["existing@example.invalid"],domains:["acharya.ac.in"],clubs:[]})};
  const origin="https://campus.example";
  const call=(path:string,init?:RequestInit)=>production.fetch(new Request(origin+path,init),env);
  vi.mocked(exchangeCode).mockResolvedValue({idToken:"id",refreshToken:"refresh"});
  vi.mocked(firebaseIdentity).mockResolvedValue({id:"firebase:fixture:uid",email,name:"Student"});
  try {
    const spoof={headers:{"oai-authenticated-user-id":"admin","oai-authenticated-user-email":email}};
    expect((await call("/api/session",spoof)).status).toBe(401);
    expect((await call("/mcp",spoof)).status).toBe(404);
    for (const path of ["/admin/", "/home", "/auth/profile", "/workflow/queue"]) {
      const page = await call(path, spoof);
      expect(page.status).toBe(303);
      expect(page.headers.get("location")).toBe("/sign-in");
    }
    expect((await call("/auth/google/callback?state=wrong&code=bad")).headers.get("location"))
      .toMatch(/^\/sign-in\?reason=retry&ref=[a-f0-9-]{36}$/);
    expect(exchangeCode).not.toHaveBeenCalled();
    async function login(){
      const start=await call("/signin-google?return_to=https://example.invalid"),location=new URL(start.headers.get("location")!);
      expect(location.searchParams.get("code_challenge_method")).toBe("S256");
      const cb=await call("/auth/google/callback?code=test&state="+location.searchParams.get("state"),{headers:{cookie:start.headers.getSetCookie()[0].split(";")[0]}});
      expect(cb.status).toBe(303);
      expect(cb.headers.get("location")).toBe("/");
      expect(cb.headers.getSetCookie()[0]).toContain("HttpOnly; Secure");
      return cb.headers.getSetCookie().slice(0,2).map(item=>item.split(";")[0]).join("; ");
    }
    vi.mocked(firebaseIdentity).mockResolvedValueOnce({
      id:"firebase:fixture:uninvited",email:"uninvited@example.invalid",name:"Uninvited",
    });
    const start = await call("/signin-google");
    const state = new URL(start.headers.get("location")!).searchParams.get("state");
    expect((await call("/auth/google/callback?code=test&state="+state,{
      headers:{cookie:start.headers.getSetCookie()[0].split(";")[0]},
    })).headers.get("location")).toMatch(/^\/sign-in\?reason=restricted&ref=[a-f0-9-]{36}$/);
    for (const forged of ["student@acharya.ac.in.attacker.invalid","student@other.invalid@acharya.ac.in","student@sub.acharya.ac.in"]) {
      vi.mocked(firebaseIdentity).mockResolvedValueOnce({id:"forged",email:forged,name:"Outsider"});
      expect((await call("/auth/google/callback?code=test&state="+state,{
        headers:{cookie:start.headers.getSetCookie()[0].split(";")[0]},
      })).headers.get("location")).toMatch(/^\/sign-in\?reason=restricted&ref=[a-f0-9-]{36}$/);
    }
    vi.mocked(firebaseIdentity).mockRejectedValueOnce(new HttpError(403,"VERIFIED_GOOGLE_REQUIRED","Unverified"));
    expect((await call("/auth/google/callback?code=test&state="+state,{
      headers:{cookie:start.headers.getSetCookie()[0].split(";")[0]},
    })).headers.get("location")).toMatch(/^\/sign-in\?reason=provider&ref=[a-f0-9-]{36}$/);
    const cookie=await login();
    const studentId="firebase:fixture:uid";
    expect(db.connection.prepare("SELECT count(*) n FROM invitations WHERE email='student@acharya.ac.in'").get()?.n).toBe(0);
    expect(db.connection.prepare("SELECT count(*) n FROM club_memberships").get()?.n).toBe(0);
    expect(db.connection.prepare("SELECT count(*) n FROM workflow_staff").get()?.n).toBe(0);
    db.connection.prepare("INSERT INTO admin_college_profile VALUES(?,?,?,?)")
      .run(college,JSON.stringify({departments:["Information Science"],semesters:[]}),studentId,new Date().toISOString());
    const staffId="firebase:fixture:staff";
    const staffEmail="faculty@acharya.ac.in";
    db.connection.prepare("INSERT INTO admin_invites VALUES(?,?,?,?,?,NULL,'pending',?)")
      .run(college,"faculty-invite",staffEmail,"faculty","Information Science",new Date().toISOString());
    vi.mocked(firebaseIdentity).mockResolvedValue({id:staffId,email:staffEmail,name:"Faculty Mentor"});
    const staffCookie=await login();
    expect((await call("/",{headers:{cookie:staffCookie}})).headers.get("location")).toBe("/workflow/queue");
    vi.mocked(firebaseIdentity).mockResolvedValue({id:studentId,email,name:"Student"});
    expect((await call("/",{headers:{cookie}})).headers.get("location")).toBe("/auth/profile");
    expect((await call("/home",{headers:{cookie}})).headers.get("location")).toBe("/auth/profile");
    expect((await call("/api/session",{headers:{cookie}})).status).toBe(403);
    const profile = "/api/account/student-registration";
    const form={name:"Corrected student",usn:" 1ay24is001 ",phone:"+91 98765 43210",department:"Information Science",year:3,mentor:staffId};
    const save=(body:unknown)=>call(profile,{method:"POST",headers:{cookie,origin,
      "Content-Type":"application/json","X-CampusEvent-CSRF":"same-origin"},body:JSON.stringify(body)});
    for (const patch of [{name:""},{phone:"123"},{year:2026},{department:"Other"},{mentor:"unknown"},{usn:""},{role:"super-admin"}]) {
      expect((await save({...form,...patch})).status).toBe(400);
    }
    expect((await call("/auth/profile",{method:"POST",headers:{cookie,origin},body:new URLSearchParams({year:"3"})})).status).toBe(405);
    expect((await save(form)).status).toBe(200);
    expect(db.connection.prepare("SELECT count(*) n FROM mentor_assignments").get()?.n).toBe(0);
    const stored=await (await call(profile,{headers:{cookie}})).json();
    expect(stored.current).toMatchObject({name:form.name,year:3,department:form.department,usn:"1AY24IS001",phone:"+919876543210",mentor:staffId});
    const secondId="firebase:fixture:other";
    vi.mocked(firebaseIdentity).mockResolvedValue({id:secondId,email:"other@acharya.ac.in",name:"Other"});
    await login();
    expect((await save(form)).status).toBe(409);
    expect((await (await call(profile,{headers:{cookie}})).json()).current.phone).toBeNull();
    vi.mocked(firebaseIdentity).mockResolvedValue({id:studentId,email,name:"Student"});
    expect((await call("/api/contributions/assignments",{headers:{cookie}})).status).toBe(403);
    const distinctRecord=await (await call("/api/contributions/record",{headers:{cookie}})).json();
    expect(distinctRecord.studentProfile).toEqual({email,phone:"+919876543210",requestedMentor:"Faculty Mentor"});
    const denied = await call("/admin/", {headers:{cookie}});
    expect(denied.status).toBe(403);
    expect(await denied.text()).toContain("<h1>Access denied</h1>");
    expect((await call("/api/admin/session",{method:"POST",headers:{cookie,origin,"X-CampusEvent-CSRF":"same-origin"}})).status).toBe(403);
    expect((await call("/signout-with-chatgpt",{headers:{cookie}})).headers.getSetCookie().every(x=>x.includes("Max-Age=0"))).toBe(true);
    const second=await login();
    expect((await call("/",{headers:{cookie:second}})).headers.get("location")).toBe("/home");
    expect(db.connection.prepare("SELECT count(*) n FROM users").get()?.n).toBe(3);
    expect(db.connection.prepare("SELECT year FROM college_memberships WHERE user_id=?").get(studentId)?.year).toBe(3);
    vi.mocked(renew).mockResolvedValue({idToken:"renewed",refreshToken:"rotated"});
    expect((await call("/",{headers:{cookie:"__Host-campus-refresh=refresh"}})).headers.getSetCookie()[0]).toContain("renewed");
    vi.mocked(firebaseIdentity).mockRejectedValueOnce(new HttpError(401,"SESSION_EXPIRED","Expired signed token."));
    const kept=await call("/api/session",{headers:{cookie:"__Host-campus-id=expired; __Host-campus-refresh=refresh"}});
    expect(kept.status).toBe(200);
    expect(kept.headers.getSetCookie()[0]).toContain("renewed");
    vi.mocked(firebaseIdentity).mockRejectedValueOnce(new HttpError(401,"AUTH_REQUIRED","Revoked token."));
    expect((await call("/api/session",{headers:{cookie:"__Host-campus-id=revoked; __Host-campus-refresh=refresh"}})).status).toBe(401);
    expect(vi.mocked(renew)).toHaveBeenCalledTimes(2);
    db.connection.prepare("INSERT INTO workflow_staff VALUES(?,?,?,?,?,?)")
      .run(college,"firebase:fixture:uid","super-admin","[]","[]","[]");
    expect((await call("/",{headers:{cookie}})).headers.get("location")).toBe("/admin/");
    expect((await call("/auth/profile",{headers:{cookie}})).headers.get("location")).toBe("/admin/");
    db.connection.prepare("UPDATE workflow_staff SET role='super-admin' WHERE user_id=?").run(staffId);
    vi.mocked(firebaseIdentity).mockResolvedValue({id:staffId,email:staffEmail,name:"Faculty Mentor"});
    db.connection.prepare("DELETE FROM workflow_staff WHERE user_id=?").run(studentId);
    const adminToken=await (await call("/api/admin/session",{method:"POST",headers:{cookie,origin,"X-CampusEvent-CSRF":"same-origin"}})).json();
    const people=await (await call("/api/admin/console/students",{headers:{cookie,"X-Campus-Admin-Session":adminToken.token}})).json();
    expect(people.items.find((item:{id:string})=>item.id===studentId)).toMatchObject({department:form.department,year:3});
    expect(JSON.stringify(people)).not.toContain("+919876543210");
    vi.mocked(firebaseIdentity).mockResolvedValue({id:studentId,email,name:"Student"});
    expect(JSON.stringify(people)).not.toContain(form.phone);
    const externalEmail="owner@example.invalid";
    db.connection.prepare("UPDATE users SET email=? WHERE id=?").run(externalEmail,staffId);
    vi.mocked(firebaseIdentity).mockResolvedValue({id:staffId,email:externalEmail,name:"Existing Owner"});
    const settingsHeaders={cookie,origin,"Content-Type":"application/json","X-CampusEvent-CSRF":"same-origin","X-Campus-Admin-Session":adminToken.token};
    const admin=await (await call("/api/admin",{headers:settingsHeaders})).json();
    const profileSettings={name:"Test",shortName:"AIT",departments:["Information Science","Civil Engineering"],semesters:[],horizonDays:90,maximumRequestMinutes:1440};
    const saveSettings=(domains:string[])=>call("/api/admin",{method:"POST",
      headers:{...settingsHeaders,"Idempotency-Key":crypto.randomUUID()},
      body:JSON.stringify({kind:"settings",expectedRevision:admin.revision,domains,profile:profileSettings,
        expiryDays:2,reminderMinutes:[30],reason:"Update student departments",confirm:true})});
    expect((await saveSettings(["invalid.test"])).status).toBe(409);
    expect((await saveSettings(["acharya.ac.in"])).status).toBe(200);
    expect((await (await call("/api/admin",{headers:settingsHeaders})).json()).settings.profile.departments)
      .toEqual(profileSettings.departments);
    db.connection.prepare("INSERT INTO clubs(college_id,id,name,initials,verified) VALUES(?,?,?,?,1)")
      .run(college,"campus-club","Campus Club","CC");
    const studentInvite=await call("/api/admin/console/actions",{method:"POST",
      headers:{...settingsHeaders,"Idempotency-Key":crypto.randomUUID()},
      body:JSON.stringify({action:"invite",role:"lead",scope:"campus-club",email,reason:"Existing student lead",confirm:true})});
    expect(studentInvite.status).toBe(200);
    vi.mocked(firebaseIdentity).mockResolvedValue({id:studentId,email,name:"Student"});
    expect((await call("/",{headers:{cookie}})).headers.get("location")).toBe("/club/overview");
    expect(db.connection.prepare("SELECT usn FROM student_registration WHERE user_id=?").get(studentId)?.usn).toBe("1AY24IS001");

    vi.mocked(firebaseIdentity).mockResolvedValue({id:studentId,email,name:"Student"});
    db.connection.prepare("UPDATE college_memberships SET active=0 WHERE user_id=?").run(studentId);
    expect((await call("/api/session",{headers:{cookie}})).status).toBe(403);
    expect((await call("/auth/google/callback?code=test&state="+state,{
      headers:{cookie:start.headers.getSetCookie()[0].split(";")[0]},
    })).headers.get("location")).toMatch(/^\/sign-in\?reason=restricted&ref=[a-f0-9-]{36}$/);
    vi.mocked(firebaseIdentity).mockRejectedValue(new HttpError(401,"AUTH_REQUIRED","Revoked"));
    expect((await call("/api/session",{headers:{cookie}})).status).toBe(401);
    const expired = await call("/admin/", {headers:{cookie}});
    expect(expired.headers.get("location")).toBe("/sign-in");
    expect(expired.headers.getSetCookie()).toHaveLength(2);
  } finally {db.close()}
});

it("activates only valid Gmail club invitations and removes access on the existing session",async()=>{
  const db=new SqliteDatabase();db.migrate();
  const col="acharya-institute-of-technology", origin="https://campus.example";
  const env={DB:db,BUCKET:new MemoryBucket(),FIREBASE_PROJECT_ID:"fixture",FIREBASE_WEB_API_KEY:"fixture",GOOGLE_OAUTH_CLIENT_ID:"fixture",GOOGLE_OAUTH_CLIENT_SECRET:"fixture"};
  const call=(path:string,init?:RequestInit)=>production.fetch(new Request(origin+path,init),env);
  const leader={id:"firebase:fixture:guest",email:"invited@gmail.com",name:"Invited Lead"};
  const owner={id:"firebase:fixture:owner",email:"owner@acharya.ac.in",name:"Owner"};
  vi.mocked(exchangeCode).mockResolvedValue({idToken:"id",refreshToken:"refresh"});
  try {
    db.connection.prepare("INSERT INTO colleges(id,name) VALUES(?,?)").run(col,"AIT");
    db.connection.prepare("INSERT INTO college_domains VALUES(?,?)").run(col,"acharya.ac.in");
    for (const id of ["club-a","club-b","unrelated"])
      db.connection.prepare("INSERT INTO clubs(college_id,id,name,initials,verified) VALUES(?,?,?,?,1)").run(col,id,id,"C");
    db.connection.prepare("INSERT INTO users VALUES(?,?,?,?)").run(owner.id,owner.email,owner.name,new Date().toISOString());
    db.connection.prepare("INSERT INTO college_memberships VALUES(?,?,0,1)").run(col,owner.id);
    db.connection.prepare("INSERT INTO workflow_staff VALUES(?,?,'super-admin','[]','[]','[]')").run(col,owner.id);
    const headers={cookie:"__Host-campus-id=id",origin,"X-CampusEvent-CSRF":"same-origin","Content-Type":"application/json"};
    vi.mocked(firebaseIdentity).mockResolvedValue(owner);
    const admin = await (await call("/api/admin/session",{method:"POST",headers})).json();
    const adminHeaders={...headers,"X-Campus-Admin-Session":admin.token};
    const action=async(payload:Record<string,unknown>)=>{
      vi.mocked(firebaseIdentity).mockResolvedValue(owner);
      return call("/api/admin/console/actions",{method:"POST",
        headers:{...adminHeaders,"Idempotency-Key":crypto.randomUUID()},
        body:JSON.stringify({confirm:true,reason:"Club access test", ...payload})});
    };
    async function login(identity=leader) {
      vi.mocked(firebaseIdentity).mockResolvedValue(identity);
      const start=await call("/signin-google");
      const state=new URL(start.headers.get("Location")!).searchParams.get("state");
      return call("/auth/google/callback?code=test&state="+state,{headers:{cookie:start.headers.getSetCookie()[0].split(";")[0]}});
    }
    expect((await login()).headers.get("location")).toMatch(/^\/sign-in\?reason=restricted&ref=[a-f0-9-]{36}$/);
    expect((await action({action:"invite",role:"faculty",scope:"Example",email:leader.email})).status).toBe(400);
    const invite=(scope:string)=>action({action:"invite",role:"lead",scope,email:" Invited@GMAIL.com "});
    const expired=await (await invite("club-a")).json();
    db.connection.prepare("UPDATE admin_invites SET updated_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(expired.id);
    expect((await login()).headers.get("location")).toMatch(/reason=invite-expired&ref=/);
    const pending=await (await invite("club-b")).json();
    expect((await action({action:"revoke",id:pending.id})).status).toBe(200);
    const revoked = await login();
    expect(revoked.headers.get("location")).toContain("reason=invite-revoked&ref="+revoked.headers.get("X-Request-ID"));
    expect(revoked.headers.getSetCookie().every(cookie=>cookie.includes("Max-Age=0"))).toBe(true);
    expect((await invite("club-a")).status).toBe(200);
    expect((await invite("club-b")).status).toBe(200);
    const wrong=await login({...leader,id:"firebase:fixture:wrong",email:"wrong@gmail.com"});
    expect(wrong.headers.get("location")).toMatch(/reason=restricted&ref=/);
    expect(db.connection.prepare("SELECT count(*) n FROM admin_invites WHERE state='pending'").get()?.n).toBe(2);
    expect((await login()).headers.get("location")).toBe("/club/overview");
    expect((await call("/",{headers})).headers.get("location")).toBe("/club/overview");
    expect((await call("/auth/profile",{headers})).headers.get("location")).toBe("/club/overview");
    const session=await (await call("/api/session",{headers})).json();
    expect(session.clubs.map((c:{id:string})=>c.id)).toEqual(["club-a","club-b"]);
    expect((await call("/api/venues?leadClub=club-a&category=Halls",{headers})).status).toBe(200);
    expect((await call("/api/venues?leadClub=unrelated&category=Halls",{headers})).status).toBe(403);

    const clubA=session.memberships.find((m:{clubId:string})=>m.clubId==="club-a");
    const draft=(membershipId:string)=>call("/api/mutations",{method:"POST",
      headers:{...headers,"Idempotency-Key":crypto.randomUUID()},
      body:JSON.stringify({operation:"createDraft",args:[membershipId,crypto.randomUUID()]})});
    expect((await draft(clubA.id)).status).toBe(200);
    expect((await draft("unrelated-membership")).status).toBe(403);
    expect((await call("/api/volunteering/roles?manage=1&clubId=unrelated",{headers})).status).toBe(403);
    expect((await call("/api/admin/console/clubs",{headers})).status).toBe(403);
    expect((await call("/api/mutations",{method:"POST",headers:{...headers,"Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({operation:"register",args:["event",true]})})).status).toBe(403);
    const announcement="gmail-lead-announcement";
    const write=(operation:string,args:unknown[])=>call("/api/mutations",{method:"POST",
      headers:{...headers,"Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({operation,args})});
    expect((await write("createDraft",[clubA.id,announcement,{...blankInput(),postKind:"announcement",
      title:"Authorised announcement",description:"Private preview before publishing."}])).status).toBe(200);
    const form=new FormData();
    form.set("eventId",announcement);form.set("revision","1");form.set("alt","Club illustration");
    form.set("file",new File([Uint8Array.from(png({width:2,height:2,data:new Uint8Array(16).fill(255)})).buffer],
      "poster.png",{type:"image/png"}));
    const multipart=new Headers(headers);
    multipart.delete("Content-Type");
    multipart.set("Idempotency-Key",crypto.randomUUID());
    const image=await call("/api/assets",{method:"POST",headers:multipart,body:form});
    expect(image.status).toBe(200);
    const asset=await image.json();
    expect((await call("/api/assets/"+asset.id,{headers})).status).toBe(200);
    expect((await write("publish",[announcement])).status).toBe(200);
    const settings={
      eventDate:new Date(Date.now()+7*86400000).toISOString().slice(0,10),startTime:"17:00",
      registrationOpensAt:new Date(Date.now()-60000).toISOString(),registrationClosesAt:new Date(Date.now()+86400000).toISOString(),
    };
    const enabled=await write("configureRegistration",[announcement,settings,3]);
    expect(enabled.status).toBe(200);
    expect((await enabled.json()).result.details).toMatchObject({posterId:asset.id,registrationEnabled:true});
    expect((await write("setRegistrationState",[announcement,"pause",4])).status).toBe(200);
    expect((await login()).headers.get("location")).toBe("/club/overview");
    expect((await action({action:"remove-lead",id:leader.id,scope:"club-a"})).status).toBe(200);
    vi.mocked(firebaseIdentity).mockResolvedValue(leader);
    expect((await write("setRegistrationState",[announcement,"reopen",5])).status).toBe(403);
    expect((await call("/api/volunteering/roles?manage=1&clubId=club-a",{headers})).status).toBe(403);
    expect((await draft(clubA.id)).status).toBe(403);
    expect((await call("/api/assets/"+asset.id,{headers})).status).toBe(404);
    expect((await call("/api/volunteering/roles?manage=1&clubId=club-b",{headers})).status).toBe(200);
    expect((await action({action:"remove-lead",id:leader.id,scope:"club-b"})).status).toBe(200);
    vi.mocked(firebaseIdentity).mockResolvedValue(leader);
    expect((await call("/api/session",{headers})).status).toBe(403);
    expect((await login()).headers.get("location")).toMatch(/^\/sign-in\?reason=restricted&ref=[a-f0-9-]{36}$/);
    expect(db.connection.prepare("SELECT count(*) n FROM administration_audit WHERE operation='accept-invite'").get()?.n).toBe(2);
    expect(db.connection.prepare("SELECT count(*) n FROM student_registration").get()?.n).toBe(0);
  } finally {db.close()}
});

it("activates verified Gmail staff at their exact scopes and carries a booking through Faculty and HOD",async()=>{
  const db=new SqliteDatabase();db.migrate();
  const college="acharya-institute-of-technology",origin="https://campus.example";
  const env={DB:db,FIREBASE_PROJECT_ID:"fixture",FIREBASE_WEB_API_KEY:"fixture",GOOGLE_OAUTH_CLIENT_ID:"fixture",GOOGLE_OAUTH_CLIENT_SECRET:"fixture"};
  const call=(path:string,init?:RequestInit)=>production.fetch(new Request(origin+path,init),env);
  const identity=(name:string,domain="gmail.com")=>({id:"firebase:fixture:"+name,email:name+"@"+domain,name});
  const owner=identity("owner"),faculty=identity("faculty"),hod=identity("head"),resource=identity("resources"),
    unknown=identity("no-invite"),collegeLead=identity("college-lead","acharya.ac.in"),
    collegeFaculty=identity("college-faculty","acharya.ac.in");
  const baseHeaders={cookie:"__Host-campus-id=id",origin,"Content-Type":"application/json","X-CampusEvent-CSRF":"same-origin"};
  function as(user:typeof owner){
    vi.mocked(firebaseIdentity).mockResolvedValue(user);
  }
  async function login(user:typeof owner){
    as(user);
    const start=await call("/signin-google");
    const state=new URL(start.headers.get("location")!).searchParams.get("state");
    return call("/auth/google/callback?code=test&state="+state,{headers:{cookie:start.headers.getSetCookie()[0].split(";")[0]}});
  }
  function post(path:string,data:Record<string,unknown>,token?:string){
    return call(path,{method:"POST",headers:{...baseHeaders,"Idempotency-Key":crypto.randomUUID(),
      ...(token?{"X-Campus-Admin-Session":token}:{})},body:JSON.stringify(data)});
  }
  vi.mocked(exchangeCode).mockResolvedValue({idToken:"id",refreshToken:"refresh"});
  try {
    db.connection.prepare("INSERT INTO colleges(id,name) VALUES(?,?)").run(college,"AIT");
    db.connection.prepare("INSERT INTO college_domains VALUES(?,?)").run(college,"acharya.ac.in");
    const now=new Date().toISOString();
    db.connection.prepare("INSERT INTO admin_college_profile VALUES(?,?,?,?)").run(college,JSON.stringify({
      name:"AIT",departments:["Information Science & Engineering","Mechanical Engineering"],maximumRequestMinutes:660,horizonDays:90,
    }),now,"");
    for(const [id,dept] of [["ana","ISE"],["mechanical","ME"]])
      db.connection.prepare("INSERT INTO venue_resources VALUES(?,?,?,?,540,1200,30,'[]')")
        .run(college,id,id,JSON.stringify({department:dept,capacity:100,approved:true,category:"Halls"}));
    db.connection.prepare("INSERT INTO clubs VALUES(?,?,?,?,1)").run(college,"club","Test club","TC");
    for(const person of [owner,collegeLead]){
      db.connection.prepare("INSERT INTO users VALUES(?,?,?,?)").run(person.id,person.email,person.name,now);
      db.connection.prepare("INSERT INTO college_memberships VALUES(?,?,1,1)").run(college,person.id);
    }
    db.connection.prepare("INSERT INTO workflow_staff VALUES(?,?,'super-admin','[]','[]','[]')").run(college,owner.id);
    db.connection.prepare("INSERT INTO club_memberships VALUES(?,?,?,?,'lead')").run(college,"assigned","club",collegeLead.id);
    expect((await login(owner)).headers.get("location")).toBe("/");
    as(owner);
    const auth=await(await post("/api/admin/session",{})).json();
    const admin=async(data:Record<string,unknown>)=>{
      as(owner);
      return post("/api/admin/console/actions",{confirm:true,reason:"Staff invite verification",...data},auth.token);
    };
    const invite=(person:typeof owner,role:string,scope:string)=>admin({action:"invite",email:person.email,role,scope});
    const choices=await(await call("/api/admin/console/invite-scopes",{headers:{...baseHeaders,"X-Campus-Admin-Session":auth.token}})).json();
    expect(choices.departments).toContainEqual({id:"ISE",label:"ISE · Information Science & Engineering"});
    expect(choices.departments).not.toContainEqual(expect.objectContaining({id:"Information Science & Engineering"}));
    expect((await invite(unknown,"student","")).status).toBe(400);
    expect((await invite(unknown,"super-admin","ISE")).status).toBe(400);
    expect((await invite(unknown,"department-reviewer","ISE")).status).toBe(400);
    expect((await invite(faculty,"faculty","unconfigured")).status).toBe(400);
    expect((await login(unknown)).headers.get("location")).toContain("reason=restricted");
    expect(db.connection.prepare("SELECT id FROM users WHERE id=?").get(unknown.id)).toBeUndefined();
    expect((await invite({...faculty,email:" FACULTY@GMAIL.COM "},"faculty","Information Science and Engineering")).status).toBe(200);
    const pending=await(await invite(hod,"hod","ise")).json();
    db.connection.prepare("UPDATE admin_invites SET updated_at=? WHERE id=?").run("2020-01-01T00:00:00.000Z",pending.id);
    expect((await login(hod)).headers.get("location")).toContain("reason=invite-expired");
    expect((await admin({action:"resend",id:pending.id})).status).toBe(200);
    expect((await admin({action:"revoke",id:pending.id})).status).toBe(200);
    expect((await login(hod)).headers.get("location")).toContain("reason=invite-revoked");
    expect((await invite(hod,"hod","ISE")).status).toBe(200);
    expect((await invite(resource,"resource-admin","ana")).status).toBe(200);
    for(const [user,role,route,scopes] of [
      [faculty,"faculty","/workflow/queue",{departments:'["ISE"]',venues:"[]"}],
      [hod,"hod","/workflow/queue",{departments:'["ISE"]',venues:"[]"}],
      [resource,"resource-admin","/workflow/calendar",{departments:"[]",venues:'["ana"]'}],
    ] as const) {
      expect((await login(user)).headers.get("location")).toBe(route);
      expect((await call("/auth/profile",{headers:baseHeaders})).headers.get("location")).toBe(route);
      expect((await call("/home",{headers:baseHeaders})).headers.get("location")).toBe(route);
      expect((await call("/api/account/student-registration",{headers:baseHeaders})).status).toBe(403);
      expect((await call("/api/admin/session",{method:"POST",headers:baseHeaders})).status).toBe(403);
      const staffSession=await call("/api/session",{headers:baseHeaders});
      expect(staffSession.status).toBe(200);
      expect(await staffSession.json()).toMatchObject({bookingRole:role,externalStaffOnly:true});
      expect(db.connection.prepare("SELECT role,departments,venues,clubs FROM workflow_staff WHERE user_id=?").get(user.id)).toMatchObject({role,...scopes,clubs:"[]"});
    }
    expect(db.connection.prepare("SELECT count(*) n FROM student_registration").get()?.n).toBe(0);
    expect(db.connection.prepare("SELECT count(*) n FROM administration_audit WHERE operation='accept-invite'").get()?.n).toBe(3);
    as(owner);
    const staff=await(await call("/api/admin/console/staff",{headers:{...baseHeaders,"X-Campus-Admin-Session":auth.token}})).json();
    expect(staff.items).toEqual(expect.arrayContaining([expect.objectContaining({id:faculty.id,active:1}),expect.objectContaining({id:hod.id,active:1})]));
    const facultyChoices=await(await call("/api/admin/console/eligible-faculty?q=faculty",{headers:{...baseHeaders,"X-Campus-Admin-Session":auth.token}})).json();
    expect(facultyChoices.items).toEqual([expect.objectContaining({id:faculty.id,email:faculty.email,active:1,departments:'["ISE"]'})]);
    expect((await admin({action:"coordinator",id:"club",facultyMemberId:faculty.id})).status).toBe(200);
    expect((await invite(collegeFaculty,"faculty","ISE")).status).toBe(200);
    expect((await login(collegeFaculty)).headers.get("location")).toBe("/");
    as(owner);
    const chain=await post("/api/workflow",{kind:"chain",key:crypto.randomUUID(),venueId:"ana",expectedVersion:0,steps:[
      {id:"faculty",role:"faculty",label:"Faculty",position:0},
      {id:"hod",role:"hod",label:"HOD",position:1,reviewerId:hod.id},
    ]},auth.token);
    expect(chain.status).toBe(200);
    const {addDays,todayIST}=await import("../src/features/bookings/bookingCalendar");
    const date=addDays(todayIST(),5);
    as(faculty);
    expect(await (await call("/api/workflow",{headers:baseHeaders})).json())
      .toMatchObject({coordinatedClubs:[{id:"club",name:"Test club"}]});
    const calendar=await call("/api/bookings/availability?venueId=ana&date="+date,{headers:baseHeaders});
    expect(calendar.status).toBe(200);
    expect(await calendar.json()).toMatchObject({hours:{opens:9,closes:20,increment:0.5},blocks:[]});
    expect((await login(collegeLead)).headers.get("location")).toBe("/");
    const submitted=await post("/api/workflow",{kind:"submit",key:crypto.randomUUID(),clubId:"club",venueId:"ana",
      date,start:10,end:12,attendees:20,eventName:"Faculty invitation test",purpose:"Verify the scoped venue approval route.",recruit:false,facultyId:faculty.id});
    expect(submitted.status).toBe(200);
    const {id}=await submitted.json();
    const original=db.connection.prepare("SELECT data FROM booking_requests WHERE id=?").get(id)!.data;
    db.connection.prepare("UPDATE booking_requests SET data=json_remove(data,'$.reviewAssignments','$.assignedReviewer') WHERE id=?").run(id);
    const blocked=await admin({action:"coordinator",id:"club",facultyMemberId:collegeFaculty.id});
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.code).toBe("COORDINATOR_PENDING");
    db.connection.prepare("UPDATE booking_requests SET data=? WHERE id=?").run(original,id);
    expect((await admin({action:"coordinator",id:"club",facultyMemberId:collegeFaculty.id})).status).toBe(200);
    const saved=await(await call("/api/admin/console/clubs?id=club",{headers:{...baseHeaders,"X-Campus-Admin-Session":auth.token}})).json();
    expect(saved.items[0].coordinator).toBe(collegeFaculty.name);
    as(collegeFaculty);
    expect(await(await call("/api/workflow?id="+id,{headers:baseHeaders})).json())
      .toMatchObject({coordinatedClubs:[{id:"club",name:"Test club"}],requests:[],audit:[]});
    const unauthorised=await post("/api/workflow",{kind:"decide",key:crypto.randomUUID(),id,stepId:"faculty",
      expectedRevision:1,decision:"approve",reason:"Outside the saved review scope"});
    expect(unauthorised.status).toBe(403);
    as(collegeLead);
    const nextRequest=await post("/api/workflow",{kind:"submit",key:crypto.randomUUID(),clubId:"club",venueId:"ana",
      date,start:13,end:14,attendees:20,eventName:"Replacement route",purpose:"Verify that new requests reach the new coordinator.",recruit:false});
    expect(nextRequest.status).toBe(200);
    const nextId=(await nextRequest.json()).id;
    as(collegeFaculty);
    expect((await(await call("/api/workflow?id="+nextId,{headers:baseHeaders})).json()).requests[0].assignedReviewer)
      .toBe(collegeFaculty.id);
    as(faculty);
    expect(await(await call("/api/workflow?id="+nextId,{headers:baseHeaders})).json())
      .toMatchObject({coordinatedClubs:[],requests:[],audit:[]});
    for(const [reviewer,stepId,revision] of [[faculty,"faculty",1],[hod,"hod",2]] as const){
      as(reviewer);
      expect((await call("/api/bookings/availability?venueId=mechanical&date="+date,{headers:baseHeaders})).status).toBe(403);
      const view=await(await call("/api/workflow?id="+id,{headers:baseHeaders})).json();
      expect(view.requests[0].assignedReviewer).toBe(reviewer.id);
      const decision=await post("/api/workflow",{kind:"decide",key:crypto.randomUUID(),id,stepId,expectedRevision:revision,decision:"approve",reason:"Scoped approval check"});
      expect(decision.status).toBe(200);
    }
    expect(db.connection.prepare("SELECT status FROM booking_requests WHERE id=?").get(id)).toMatchObject({status:"confirmed"});
    expect((await admin({action:"remove-role",id:faculty.id})).status).toBe(200);
    as(faculty);
    expect((await call("/api/session",{headers:baseHeaders})).status).toBe(403);
    db.connection.prepare("UPDATE college_memberships SET active=0 WHERE user_id=?").run(hod.id);
    expect((await login(hod)).headers.get("location")).toContain("reason=restricted");
    expect((await call("/api/workflow",{headers:baseHeaders})).status).toBe(403);
  } finally {db.close();}
});
