import {it,expect,vi,afterEach} from "vitest";
afterEach(()=>{vi.unstubAllGlobals();vi.resetModules();});
it("the demo facade sends zero network requests during role switches, submission, decisions and cancellation",async()=>{
  vi.resetModules();const bytes=new Map<string,string>();
  vi.stubGlobal("location",{pathname:"/demo/workspace"});
  vi.stubGlobal("localStorage",{getItem:(k:string)=>bytes.get(k)??null,setItem:(k:string,v:string)=>bytes.set(k,v)});
  vi.stubGlobal("window",new EventTarget());vi.stubGlobal("navigator",{});
  const network=vi.fn(()=>{throw Error("A demo operation must never use the network");});vi.stubGlobal("fetch",network);
  const {initialiseDemoSession}=await import("../persistence/demoSession");initialiseDemoSession(globalThis.localStorage);
  const communityBefore=bytes.get("campusevent.community.v2");
  const {demoWorkspace}=await import("../demo/workspaceSession");
  const {workflow}=await import("./client");
  demoWorkspace.select("lead");const initial=await workflow.load(),b=initial.requests[0];
  await workflow.command({kind:"submit",key:crypto.randomUUID(),clubId:"ieee",venueId:b.venueId,eventName:"Transport isolation submission",purpose:"Verify that submitting a new club request is local only.",attendees:30,date:b.date,start:18,end:20,recruit:false});
  for(const role of ["faculty","hod","resource-admin"] as const){
    demoWorkspace.select(role);const view=await workflow.load(),current=view.requests.find(x=>x.id===b.id)!;
    await workflow.command({kind:"decide",key:crypto.randomUUID(),id:b.id,expectedRevision:current.revision,stepId:current.chain[current.step].id,decision:"approve",reason:"Transport isolation review"});
  }
  demoWorkspace.select("lead");const confirmed=(await workflow.load()).requests.find(x=>x.id===b.id)!;
  expect(confirmed.status).toBe("confirmed");
  await workflow.command({kind:"cancel",key:crypto.randomUUID(),id:b.id,expectedRevision:confirmed.revision,reason:"Demo cancellation"});
  expect(network).not.toHaveBeenCalled();
  expect(bytes.get("campusevent.community.v2")).toBe(communityBefore);
  expect(JSON.parse(communityBefore!).events.find((e:{id:string})=>e.id==="techfest").details.status).toBe("published");
});
it("keeps the same workflow key after an uncertain shared response",async()=>{
  vi.resetModules();vi.stubGlobal("location",{pathname:"/workflow/queue"});
  const keys:string[]=[];vi.stubGlobal("fetch",vi.fn(async(_url:string,options:RequestInit)=>{keys.push(JSON.parse(String(options.body)).key);if(keys.length===1)throw Error("Response lost");return Response.json({id:"request-1",view:{}});}));
  const {workflow}=await import("./client");
  const input={kind:"decide" as const,id:"request-1",expectedRevision:1,stepId:"faculty",decision:"approve" as const,reason:"Reviewed"};
  await expect(workflow.command({...input,key:crypto.randomUUID()})).rejects.toThrow(/could not be reached/);
  await workflow.command({...input,key:crypto.randomUUID()});
  expect(keys[0]).toBe(keys[1]);
});
it('merges all bounded workflow pages without the old 100-record directory cap',async()=>{
 vi.resetModules();vi.stubGlobal('location',{pathname:'/workflow/queue'});const urls:string[]=[];const actor={id:'server-user',role:'super-admin',clubIds:[],departments:[],venueIds:[],collegeId:'alpha',name:'Server role'};
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{urls.push(url);const index=urls.length-1;return Response.json({actor,requests:Array.from({length:index===2?50:100},(_,j)=>({id:'request-'+(index*100+j)})),venues:[{id:'venue-'+index}],reviewers:[{id:'staff-'+index}],blocks:[],audit:[],notices:[],page:{nextCursor:index<2?'page-'+(index+1):null}});}));
 const {workflow}=await import('./client');const view=await workflow.load();expect(view.requests).toHaveLength(250);expect(view.venues).toHaveLength(3);expect(view.reviewers).toHaveLength(3);expect(urls).toEqual(['/api/workflow','/api/workflow?cursor=page-1','/api/workflow?cursor=page-2']);
});
it('shows a workflow page failure rather than returning a silently truncated queue',async()=>{
 vi.resetModules();vi.stubGlobal('location',{pathname:'/workflow/queue'});let n=0;vi.stubGlobal('fetch',vi.fn(async()=>++n===1?Response.json({actor:{clubIds:[]},requests:[],venues:[],reviewers:[],blocks:[],audit:[],notices:[],page:{nextCursor:'next'}}):Response.json({error:{code:'UNAVAILABLE',message:'Queue unavailable'}},{status:503})));
 const {workflow}=await import('./client');await expect(workflow.load()).rejects.toThrow('Queue unavailable');
});
