import {createServer, type Server} from "node:http";
import {afterAll,beforeAll,beforeEach,describe,it,expect,vi} from "vitest";
import {api} from "./http/api";
import {SqliteDatabase,MemoryBucket} from "./testing/sqlite";
import {seedTestDatabase} from "./testing/seeds";
import {createDemoAvailabilityAdapter,createSharedAvailabilityAdapter} from "../src/services/availabilityAdapters";
import {availabilityConflicts} from "../src/services/contracts/availability";
import {request} from "../src/services/shared/runtime";
import type {Booking} from "../src/data/models";
let db:SqliteDatabase,server:Server,origin:string;
let unavailable=false,localUnavailable=false;
const nativeFetch=globalThis.fetch;
const date=new Date(Date.now()+7*86400000).toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
const query={venueId:"ana",date};
const holds:Booking[]=[];
const local=createDemoAvailabilityAdapter(()=>{if(localUnavailable)throw Error("offline");return holds;});
const real=createSharedAvailabilityAdapter(request);
beforeAll(async()=>{
  db=new SqliteDatabase();db.migrate();seedTestDatabase(db);
  server=createServer(async(req,res)=>{
    if(unavailable){res.writeHead(503,{"content-type":"application/json"}).end(JSON.stringify({error:{message:"Availability temporarily unavailable.",code:"UNAVAILABLE"}}));return;}
    const headers=new Headers({
      "oai-authenticated-user-id":"student-a",
      "oai-authenticated-user-email":"student-a@pilot.test",
      "oai-authenticated-user-full-name":"Student A",
    });
    const result=await api(new Request(origin+req.url,{headers}),{DB:db,BUCKET:new MemoryBucket()});
    res.writeHead(result.status,Object.fromEntries(result.headers));
    res.end(new Uint8Array(await result.arrayBuffer()));
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
  vi.stubGlobal("fetch",(url:string,init?:RequestInit)=>nativeFetch(new URL(url,origin),init));
});
afterAll(async()=>{vi.unstubAllGlobals();await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));db.close();});
function seedHold(){
    if(!holds.length)holds.push({id:"contract-hold",venueId:"ana",date,start:16,end:18,eventName:"Private title",recruit:false,status:"pending",createdAt:new Date().toISOString()});
    if(!db.connection.prepare("SELECT 1 FROM booking_requests WHERE id='contract-hold'").get()){
      const b=holds[0];
      db.connection.prepare("INSERT INTO booking_requests(college_id,id,user_id,venue_id,date,start_minutes,end_minutes,status,expires_at,data) VALUES(?,?,?,?,?,?,?,?,?,?)").run("alpha",b.id,"student-b","ana",date,960,1080,"pending",new Date(Date.now()+3600000).toISOString(),JSON.stringify(b));
    }
}
// The identical contract runs through the real request transport + HTTP API + SQLite
// and the browser-local adapter. No hosted database is used.
for(const [name,adapter] of [["local demo",local],["real HTTP/SQLite",real]] as const)describe(name+" availability contract",()=>{
  beforeEach(()=>{holds.length=0;db.connection.exec("DELETE FROM booking_requests WHERE id='contract-hold'");});
  it("returns a free slot and authoritative hours",async()=>{
    const result=await adapter.load(query);
    expect(result.venueId).toBe("ana");expect(result.date).toBe(date);
    expect(result.hours).toEqual({opens:9,closes:20,increment:0.5});
    expect(availabilityConflicts(result,16,18)).toBe(false);
    expect(Number.isNaN(Date.parse(result.serverTime))).toBe(false);
  });
  it("reports a conflicting pending hold",async()=>{
    seedHold();
    const result=await adapter.load(query);
    expect(availabilityConflicts(result,17,19)).toBe(true);
    expect(result.blocks.some(b=>b.start===16&&b.end===18)).toBe(true);
    if(name==="real HTTP/SQLite")expect(JSON.stringify(result)).not.toContain("Private title");
  });
  it("keeps start-inclusive/end-exclusive adjacent slots free",async()=>{
    seedHold();
    const result=await adapter.load(query);
    expect(availabilityConflicts(result,14,16)).toBe(false);
    expect(availabilityConflicts(result,18,20)).toBe(false);
    expect(availabilityConflicts(result,16,16.5)).toBe(true);
  });
  it("surfaces an unavailable service without a fallback",async()=>{
    localUnavailable=true;unavailable=true;
    try{await expect(adapter.load(query)).rejects.toMatchObject({code:"UNAVAILABLE"});}
    finally{localUnavailable=false;unavailable=false;}
  });
});
it("query parameters cannot grant staff identity or enable an approval endpoint",async()=>{
  const response=await request<{memberships:{role:string}[]}>("/api/session?role=super-admin&userId=lead-a&collegeId=beta");
  expect(response.memberships).toEqual([]);
  await expect(request("/api/staff/approvals?role=super-admin")).rejects.toMatchObject({status:404});
});
