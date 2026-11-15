import { changeDemoBookingClock } from "../../services/workflow/demoStore";
import {createContext,useContext,useEffect,useRef,useState,type ReactNode,type FormEvent} from "react";
import {Link,Route,Routes,useLocation,useNavigate,useParams} from "react-router-dom";
import {Badge,Card} from "../../components/ui";
import {sharedMode} from "../../services/shared/runtime";
import {workflow,saveBookingIntent} from "../../services/workflow/client";
import {scope,live,overlaps,type WorkflowView,type WorkflowCommand,type WorkflowBooking} from "../../services/workflow/engine";
import {formatBookingDate} from "../bookings/bookingCalendar";
import {formatRange} from "../bookings/bookingService";
import {CalendarPanel,ChainEditor} from "./WorkflowAdmin";
type Model={view:WorkflowView|null;busy:boolean;error:string;reload:()=>Promise<void>;run:(c:WorkflowCommand)=>Promise<string|null>};
const Context=createContext<Model|null>(null);
export const useWorkflow=()=>useContext(Context)!;
export const freshKey=()=>crypto.randomUUID();
export const ist=(date:string)=>new Date(date).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})+" IST";
export function deadline(b:WorkflowBooking,view:WorkflowView){
  if(b.status==="confirmed")return "Confirmed · no hold expiry";
  if(b.status!=="pending")return "Hold released";
  const minutes=Math.max(0,Math.ceil((Date.parse(b.expiresAt)-Date.parse(view.serverTime))/60000));
  return minutes>=1440?`Expires in ${Math.floor(minutes/1440)}d ${Math.floor(minutes%1440/60)}h`:`Expires in ${minutes} min`;
}
export function BookingSummary({b}:{b:WorkflowBooking}){
  const {view}=useWorkflow();if(!view)return null;
  return <><div className="workflow-card-top"><h2>{b.eventName}</h2><Badge tone={b.status==="confirmed"?"green":b.status==="pending"?"amber":"red"}>{b.status[0].toUpperCase()+b.status.slice(1)}</Badge></div>
    <p className="muted">{b.clubName} · {b.attendees} attendees</p>
    <div className="workflow-venue"><strong>{view.venues.find(v=>v.id===b.venueId)?.name??b.venueId}</strong><p>{formatBookingDate(b.date)} · {formatRange(b.start,b.end)} IST</p></div>
    <p>{b.purpose}</p><p className="muted">{b.status==="pending"?"Waiting on "+(b.chain[b.step]?.label??"operator assignment"):"Review ended"} · {deadline(b,view)}</p>
  </>;
}
function WorkflowProvider({children}:{children:ReactNode}){
  const[view,setView]=useState<WorkflowView|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const lock=useRef(false);const location=useLocation();
  async function reload(){try{setView(await workflow.load());setError("");}catch(e){if([401,403].includes((e as {status?:number}).status??0)||(e as {code?:string}).code==="PERMISSION")setView(null);setError((e as Error).message);}}
  useEffect(()=>{let active=true;const read=()=>{workflow.load().then(v=>{if(active){setView(v);setError("");}}).catch(e=>{if(active){if([401,403].includes(e.status)||e.code==="PERMISSION")setView(null);setError(e.message);}});};read();const timer=setInterval(read,30000);window.addEventListener("focus",read);window.addEventListener("storage",read);window.addEventListener("campusevent:workflow-change",read);return()=>{active=false;clearInterval(timer);window.removeEventListener("focus",read);window.removeEventListener("storage",read);window.removeEventListener("campusevent:workflow-change",read);};},[location.pathname]);
  async function run(c:WorkflowCommand){if(lock.current)return null;lock.current=true;setBusy(true);try{const r=await workflow.command(c);setView(r.view);setError("");return r.id;}catch(e){try{setView(await workflow.load());}catch(loadError){if([401,403].includes((loadError as {status?:number}).status??0)||(loadError as {code?:string}).code==="PERMISSION")setView(null);}setError((e as Error).message);return null;}finally{lock.current=false;setBusy(false);}}
  return <Context.Provider value={{view,error,busy,reload,run}}>{children}</Context.Provider>;
}
function Shell(){
  const{view,error,busy,reload}=useWorkflow(),location=useLocation();
  const wide=/calendar|chains/.test(location.pathname);
  return <div className={`workflow-page ${wide?"workflow-desktop":""}`}>
    <header className="workflow-header"><div><p className="muted">{sharedMode?"Shared booking workspace":"Booking demo · device-local"}{view?" · "+view.actor.name:""}</p>{view&&<Badge>{view.actor.role==="faculty"?"Faculty coordinator":view.actor.role==="hod"?"HOD":view.actor.role.replaceAll("-"," ")}</Badge>}<h1>{location.pathname.includes("calendar")?"Resource calendar":location.pathname.includes("chains")?"Approval chains":location.pathname.includes("/book")&&!location.pathname.includes("/bookings")?"Book a venue":location.pathname.includes("/requests/")?"Booking details":location.pathname.includes("/queue")?"Approvals":"My club’s bookings"}</h1></div><Link className="button secondary link-button" to={sharedMode?"/":"/workspace"}>Switch workspace</Link></header>
    {error&&<div className="recovery-banner" role="alert"><p>{error}</p><button className="button secondary" onClick={()=>void reload()}>Refresh records</button></div>}
    {!view&&!error&&<p className="workflow-body" role="status">Loading booking records…</p>}
    {view&&!sharedMode&&<details className="workflow-clock"><summary>Demo booking clock</summary><p>{ist(view.serverTime)} · affects booking expiry only; student data stays saved.</p><button className="button secondary" onClick={()=>{changeDemoBookingClock(4320);void reload();}}>Advance booking clock 3 days</button><button className="button secondary" onClick={()=>{changeDemoBookingClock(null);void reload();}}>Reset booking clock</button></details>}
    {view&&<><nav className="workflow-tabs" aria-label="Booking workspace">
      {view.actor.role==="lead"?<><Link to="/workflow/bookings">My club’s bookings</Link><Link to="/workflow/book">Book a venue</Link></>:view.actor.role==="super-admin"?<Link to="/workflow/chains">Chain editor</Link>:<><Link to="/workflow/queue">Pending reviews</Link><Link to="/workflow/queue/history">History</Link>{view.actor.role==="resource-admin"&&<Link to="/workflow/calendar">Week calendar</Link>}</>}
    </nav>{busy&&<p className="workflow-body" role="status">Saving…</p>}<Routes><Route path="bookings" element={<ClubBookings/>}/><Route path="book" element={<ClubBookingForm/>}/><Route path="requests/:id" element={<BookingDetail/>}/><Route path="queue" element={<ReviewQueue/>}/><Route path="queue/history" element={<ReviewQueue history/>}/><Route path="calendar" element={<CalendarPanel/>}/><Route path="chains" element={<ChainEditor/>}/><Route path="*" element={<p className="workflow-body">Choose a booking view above.</p>}/></Routes></>}
  </div>;
}
export function WorkflowRoot(){return <WorkflowProvider><Shell/></WorkflowProvider>;}
export function ClubBookings(){
  const{view}=useWorkflow();if(!view)return null;
  if(view.actor.role!=="lead")return <p className="workflow-body" role="alert">Select Club lead in the demo workspace to see club bookings.</p>;
  return <div className="workflow-body"><p className="muted">Request a venue and follow each required approval. Holds are temporary until confirmed.</p>
    <Link className="button full link-button" to="/workflow/book">Book a venue</Link>
    {view.notices.length>0&&<details className="workflow-notices"><summary>Club updates ({view.notices.length}) · decisions and reasons</summary><Card className="workflow-card">{view.notices.slice(-6).reverse().map(n=><p key={n.id}><Link to={"/workflow/requests/"+n.requestId}>{n.message}</Link><br/><small>{ist(n.createdAt)}</small></p>)}</Card></details>}
    {!view.requests.length&&<Card className="workflow-card"><p>No requests yet. Book a venue to begin.</p></Card>}
    {view.requests.slice().reverse().map(b=><Card className="workflow-card" key={b.id}><BookingSummary b={b}/><Link className="text-button" to={"/workflow/requests/"+b.id}>View chain and history →</Link></Card>)}
  </div>;
}
export function ClubBookingForm(){
  const{view}=useWorkflow(),navigate=useNavigate();const[error,setError]=useState("");
  const[clubId,setClub]=useState(""),[venueId,setVenue]=useState(""),[eventName,setName]=useState(""),[purpose,setPurpose]=useState(""),[attendees,setAttendees]=useState(100);
  if(!view)return null;if(view.actor.role!=="lead")return <p className="workflow-body" role="alert">Only a club’s assigned lead can request its venue.</p>;
  function submit(e:FormEvent){e.preventDefault();try{const c=clubId||view!.actor.clubIds[0],v=venueId||view!.venues[0]?.id;if(!c||!v||purpose.trim().length<10)throw Error("Choose a club/venue and enter a purpose of at least 10 characters.");saveBookingIntent({clubId:c,venueId:v,eventName,purpose,attendees});navigate(`/book/${v}/slot?clubBooking=1`);}catch(e){setError((e as Error).message);}}
  return <form className="workflow-body workflow-form" onSubmit={submit}><Card className="workflow-card"><p>Club details first, then choose a free time in the existing 90-day calendar.</p>
    <label>Requesting club<select value={clubId||view.actor.clubIds[0]} onChange={e=>setClub(e.target.value)}>{view.actor.clubIds.map(c=><option key={c} value={c}>{c==="ieee"?"IEEE Student Branch":c}</option>)}</select></label>
    <label>Venue<select value={venueId||view.venues[0]?.id} onChange={e=>setVenue(e.target.value)}>{view.venues.map(v=><option key={v.id} value={v.id}>{v.name} · {v.capacity} seats</option>)}</select></label>
    <label>Event name<input value={eventName} onChange={e=>setName(e.target.value)} minLength={3} maxLength={100} required/></label>
    <label>Event purpose<textarea value={purpose} onChange={e=>setPurpose(e.target.value)} minLength={10} maxLength={600} required rows={3}/></label>
    <label>Expected attendees<input type="number" value={attendees} onChange={e=>setAttendees(Number(e.target.value))} min={1} max={view.venues.find(v=>v.id===(venueId||view.venues[0]?.id))?.capacity} required/></label>
    {error&&<p role="alert">{error}</p>}<button className="button full">Choose date and time</button></Card></form>;
}
export function BookingDetail(){
  const{id}=useParams(),{view,busy,run}=useWorkflow(),[reason,setReason]=useState("");
  if(!view)return null;const b=view.requests.find(b=>b.id===id);if(!b)return <p className="workflow-body" role="alert">Request not available to this account.</p>;
  const canDecide=b.status==="pending"&&b.chain[b.step]?.role===view.actor.role&&scope(view.actor,b);
  async function decide(decision:"approve"|"decline"){await run({kind:"decide",key:freshKey(),id:b!.id,expectedRevision:b!.revision,stepId:b!.chain[b!.step].id,decision,reason});}
  return <div className="workflow-body"><Card className="workflow-card"><BookingSummary b={b}/><p className="muted">{b.status==="confirmed"?"Original hold deadline":"Hold deadline"}: {ist(b.expiresAt)} · chain version {b.chainVersion}</p>
    <ol className="preview-chain">{b.chain.map((step,i)=><li key={step.id}>{step.label} · {i<b.step?"Done":i===b.step&&b.status==="pending"?"Current reviewer":"Waiting"}</li>)}</ol>
    {canDecide&&<><label>Decision reason (required to decline)<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={600} rows={3}/></label><div className="workflow-actions"><button className="button secondary" disabled={busy} onClick={()=>void decide("decline")}>Decline</button><button className="button" disabled={busy} onClick={()=>void decide("approve")}>Approve{b.step===b.chain.length-1?" and confirm":""}</button></div></>}
    {view.actor.role==="lead"&&["pending","confirmed"].includes(b.status)&&<><label>Cancellation reason<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={600}/></label><button className="button secondary" disabled={busy} onClick={()=>void run({kind:"cancel",key:freshKey(),id:b.id,expectedRevision:b.revision,reason})}>Cancel booking request</button></>}
  </Card><Card className="workflow-card"><h2>Approval history</h2>{view.audit.filter(e=>e.requestId===b.id).map(e=><div className="workflow-history" key={e.id}><strong>{e.actorName??view.reviewers.find(r=>r.id===e.actorId)?.name??(e.actorId===view.actor.id?view.actor.name:e.actorId)} · {e.role}</strong><p>{e.action} · {e.previousState} → {e.newState}</p><p>{e.reason}</p><small>{ist(e.occurredAt)}</small></div>)}</Card></div>;
}
export function ReviewQueue({history=false}:{history?:boolean}){
  const{view}=useWorkflow();if(!view)return null;
  const requests=view.requests.filter(b=>history?view.audit.some(e=>e.requestId===b.id&&e.actorId===view.actor.id&&["approve","decline","override"].includes(e.action)):b.status==="pending"&&b.chain[b.step]?.role===view.actor.role&&scope(view.actor,b));
  return <div className="workflow-body"><p className="muted">{history?"Your completed decisions, including reasons.":"Only requests at your assigned step appear here."}</p>{!requests.length&&<Card className="workflow-card"><h2>{history?"No decisions yet":"No requests awaiting you"}</h2><p>Refresh to check for new work.</p></Card>}
    {requests.map(b=><Card className="workflow-card" key={b.id}><BookingSummary b={b}/><Badge tone={view.blocks.some(p=>p.venueId===b.venueId&&p.date===b.date&&overlaps(p,b))||view.requests.some(p=>p.id!==b.id&&p.venueId===b.venueId&&p.date===b.date&&live(p,Date.parse(view.serverTime))&&overlaps(p,b))?"red":"green"}>Clash check: {view.blocks.some(p=>p.venueId===b.venueId&&p.date===b.date&&overlaps(p,b))?"Blocked":"No clashes"}</Badge><Link className="button full link-button" to={"/workflow/requests/"+b.id}>{history?"View history":"Review · approve or decline"}</Link></Card>)}
  </div>;
}
