import {browserStorage,readStorage,writeStorage,type StoragePort} from "./browserStorage";
import {appError} from "../../lib/errors";
const COMMUNITY="campusevent.community.v2",WORKFLOW="campusevent.booking-workflow.v1";
export const DEMO_DATA_KEY="campusevent.booking-events.atomic.v1";
type Pair={version:1;community:string;workflow:string};
/** A single authoritative write for linked workflow/community transitions; original keys stay as backups. */
export class DemoDataStorage implements StoragePort{
  constructor(readonly raw:StoragePort){}
  private pair():Pair|null{const raw=readStorage(this.raw,DEMO_DATA_KEY);if(raw===null)return null;try{const p=JSON.parse(raw);if(p.version===1&&typeof p.community==="string"&&typeof p.workflow==="string")return p;}catch{}throw appError("STORAGE_CORRUPT","Linked demo data is damaged and has been preserved.","persistence","linked-read");}
  getItem(key:string){const p=(key===COMMUNITY||key===WORKFLOW)?this.pair():null;return p?(key===COMMUNITY?p.community:p.workflow):this.raw.getItem(key);}
  setItem(key:string,value:string){const p=(key===COMMUNITY||key===WORKFLOW)?this.pair():null;if(!p){this.raw.setItem(key,value);return;}
    if(key===COMMUNITY){const before=JSON.parse(p.community),after=JSON.parse(value),w=JSON.parse(p.workflow);let actor="demo-user";try{const u=JSON.parse(this.raw.getItem(COMMUNITY+":user")||"null");actor=u?.userId||actor;}catch{actor=this.raw.getItem(COMMUNITY+":user")||actor;}
      for(const e of after.events){const old=before.events.find((x:{id:string})=>x.id===e.id);if(e.details.linkedBookingId&&old&&JSON.stringify(old)!==JSON.stringify(e))w.audit.push({id:crypto.randomUUID(),actorId:actor,role:"club-lead",requestId:e.details.linkedBookingId,action:e.details.status!==old.details.status?"event-"+e.details.status:"event-edit",previousState:old.details.status,newState:e.details.status,occurredAt:new Date().toISOString(),reason:"Club lead saved event changes."});}
      p.community=value;p.workflow=JSON.stringify(w);
    }else p.workflow=value;
    writeStorage(this.raw,DEMO_DATA_KEY,JSON.stringify(p));
  }
  pairCommit(workflow:string,community:string){writeStorage(this.raw,DEMO_DATA_KEY,JSON.stringify({version:1,workflow,community}));}
}
export const demoData=new DemoDataStorage(browserStorage);
let queued=Promise.resolve();
export async function exclusiveDemo<T>(fn:()=>T|Promise<T>):Promise<T>{
  if(typeof window!=="undefined"&&typeof navigator!=="undefined"&&navigator.locks)return navigator.locks.request(DEMO_DATA_KEY,fn);
  const next=queued.then(fn,fn);queued=next.then(()=>{},()=>{});return next;
}
