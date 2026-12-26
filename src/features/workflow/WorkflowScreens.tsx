import {BookingBell} from "../notifications/BookingBell";
import {Assignments,MentorList,Contribution} from "../records/Screens";
import {useMentees} from "./useMentees";
import {Attendance} from "../attendance/Attendance";
import {createPortal} from "react-dom";
import {clubs} from "../../data/communityFixtures";
import {StaffHeader,StaffNavigation,StaffSheet,ChainProgress} from "./StaffChrome";
import {facultyWithoutAssignments,unassignedFaculty} from "./facultyCalendar";
import { changeDemoBookingClock } from "../../services/workflow/demoStore";
import {createContext,lazy,useContext,useEffect,useRef,useState,type ReactNode,type FormEvent} from "react";
import {Link,Navigate,Route,Routes,useLocation,useNavigate,useParams,useSearchParams} from "react-router-dom";
import {Badge,Card} from "../../components/ui";
import {readScope,session,sharedMode,usesPreviewBookingRefresh} from "../../services/shared/runtime";
import {coordinatorChangeSignal,screenReads} from "../../services/shared/screenReads";
import {workflow,saveBookingIntent} from "../../services/workflow/client";
import {scope,live,overlaps,missingBookingReviewers,bookingRouteWarning,type WorkflowView,type WorkflowCommand,type WorkflowBooking} from "../../services/workflow/engine";
import {formatBookingDate,todayIST,addDays} from "../bookings/bookingCalendar";
import {formatRange} from "../bookings/bookingService";
const FacultyBook=lazy(()=>import("./FacultyScreens").then(module=>({default:module.FacultyBook})));
const FacultyCalendar=lazy(()=>import("./FacultyScreens").then(module=>({default:module.FacultyCalendar})));
const FacultyHistory=lazy(()=>import("./FacultyScreens").then(module=>({default:module.FacultyHistory})));
const StaffProfile=lazy(()=>import("./FacultyScreens").then(module=>({default:module.StaffProfile})));
const CalendarPanel=lazy(()=>import("./WorkflowAdmin").then(module=>({default:module.CalendarPanel})));
const ChainEditor=lazy(()=>import("./WorkflowAdmin").then(module=>({default:module.ChainEditor})));
type Model={view:WorkflowView|null;busy:boolean;error:string;reload:()=>Promise<void>;run:(c:WorkflowCommand)=>Promise<string|null>};
const Context=createContext<Model|null>(null);
export const useWorkflow=()=>useContext(Context)!;
export const freshKey=()=>crypto.randomUUID();
export const ist=(date:string)=>new Date(date).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})+" IST";
export function deadline(b:WorkflowBooking,view:WorkflowView){
  if(b.status==="confirmed")return "Confirmed · no hold expiry";
  if(b.status!=="pending")return "Hold released";
  const minutes=Math.max(0,Math.ceil((Date.parse(b.expiresAt)-Date.parse(view.serverTime))/60000));
  if(["faculty","hod"].includes(view.actor.role))return "Expires in "+(minutes>=1440?Math.floor(minutes/1440)+" d "+Math.floor(minutes%1440/60)+" h":minutes>=60?Math.floor(minutes/60)+" h "+minutes%60+" m":minutes+" m");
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
const workflowPath="/api/workflow";
export function WorkflowProvider({children,remember=false}:{children:ReactNode;remember?:boolean}){
  const scope=sharedMode && remember ? readScope() : "";
  const[view,setView]=useState<WorkflowView|null>(()=>(scope ? screenReads.peek<WorkflowView>(scope,workflowPath) : undefined)??null),
    [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const cancelRead=useRef<(()=>void)|undefined>(undefined);
  const lock=useRef(false);const loadId=useRef(0),loading=useRef(false);const location=useLocation();
  async function reload(){
    if(loading.current)return;
    loading.current=true;
    const id=++loadId.current;
    setError("");
    const controller=new AbortController();
    const lease=scope ? screenReads.acquire(scope,workflowPath,workflow.load) : undefined;
    const cancel=lease?.release??(()=>controller.abort());
    cancelRead.current=cancel;
    try {
      const next=await (lease?.result??workflow.load(controller.signal));
      if(id===loadId.current)setView(next);
    }catch(error){
      if(id!==loadId.current)return;
      const failure=error as Error & {status?:number;code?:string};
      if([401,403].includes(failure.status??0)||failure.code==="PERMISSION")setView(null);
      setError(failure.message);
    } finally {
      if(cancelRead.current===cancel) {
        cancelRead.current=undefined;
        cancel();
      }
      if(id===loadId.current)loading.current=false;
    }
  }
  useEffect(()=>{
    const read=()=>void reload();
    function onStorage(event:StorageEvent){
      if(sharedMode && event.key===coordinatorChangeSignal) {
        loadId.current++;
        loading.current=false;
        cancelRead.current?.();
        cancelRead.current=undefined;
      }
      read();
    }
    read();
    const timer=usesPreviewBookingRefresh()?undefined:setInterval(read,30000);
    window.addEventListener("storage",onStorage);
    for(const name of ["focus","campusevent:workflow-change"])window.addEventListener(name,read);
    return ()=>{
      loadId.current++;
      loading.current=false;
      cancelRead.current?.();
      cancelRead.current=undefined;
      clearInterval(timer);
      window.removeEventListener("storage",onStorage);
      for(const name of ["focus","campusevent:workflow-change"])window.removeEventListener(name,read);
    };
  },[location.pathname,scope]);
  async function run(c:WorkflowCommand){if(lock.current)return null;lock.current=true;setBusy(true);try{const r=await workflow.command(c);if(r.view)setView(r.view);else {setView(previous=>previous?{...previous,requests:previous.requests.map(b=>b.id===r.id?{...b,status:r.status as typeof b.status,revision:r.revision??b.revision,step:r.step??b.step}:b)}:previous);void reload();}setError("");return r.id;}catch(e){try{setView(await workflow.load());}catch(loadError){if([401,403].includes((loadError as {status?:number}).status??0)||(loadError as {code?:string}).code==="PERMISSION")setView(null);}setError((e as Error).message);return null;}finally{lock.current=false;setBusy(false);}}
  return <Context.Provider value={{view,error,busy,reload,run}}>{children}</Context.Provider>;
}
function ClockDrawer(){
  const{view,reload}=useWorkflow();const[target,setTarget]=useState<HTMLElement|null>(null);
  useEffect(()=>setTarget(document.getElementById("staff-toolbar-actions")),[]);
  if(sharedMode||!view||!target)return null;
  return createPortal(<details className="staff-clock"><summary aria-label="Demo booking clock">Clock</summary><div><strong>Demo booking clock</strong><p>{ist(view.serverTime)}</p><p>Affects booking expiry only; student data stays saved.</p><button className="button secondary" onClick={()=>{changeDemoBookingClock(4320);void reload();}}>Advance booking clock 3 days</button><button className="button secondary" onClick={()=>{changeDemoBookingClock(null);void reload();}}>Reset booking clock</button></div></details>,target);
}
function Shell(){
  const{view,error,busy,reload}=useWorkflow(),location=useLocation();
  const academic=["faculty","hod"].includes(view?.actor.role??""),mentors=useMentees(view?.actor.role??"");
  const path=location.pathname;
  const wide=!academic&&/calendar|chains/.test(location.pathname),lead=view?.actor.role==="lead";
  const title=path.endsWith("/assignments")?"Assign mentors":path.endsWith("/profile")?"Profile":path.includes("/mentees")?"Mentees":academic&&path.endsWith("/history")?"History":academic&&path.endsWith("/calendar")?"Calendar":path.endsWith("/attendance")?"Attendance":location.pathname.includes("calendar")?(view?.venues[0]?.name??"Resource calendar"):location.pathname.includes("chains")?"College setup":location.pathname.includes("/book")&&!location.pathname.includes("/bookings")?"Book a venue":location.pathname.includes("/requests/")?"Booking details":location.pathname.includes("/queue")?"Approvals":"Your bookings";
  const role=view?.actor.role==="faculty"?"Faculty coordinator":view?.actor.role==="hod"?"HOD":view?.actor.role==="resource-admin"?"Resource admin":view?.actor.role==="super-admin"?"Super admin":"Club lead";
  const compact=sharedMode&&["faculty","hod","resource-admin"].includes(view?.actor.role??session?.bookingRole??"");
  if(view?.actor.role==="super-admin")return <section className="workflow-body"><h1>The admin console runs on a computer</h1><a className="button secondary" href="/admin/">Open admin console</a></section>;
  return <div className={`workflow-page ${wide?"workflow-desktop":""} ${role==="Super admin"?"staff-super":""} ${!academic&&location.pathname.includes("calendar")?"staff-resource-calendar":""}`}>
    <ClockDrawer/>
    {compact && view && <StaffHeader key={path} title={path.endsWith("/calendar")?"Calendar":title} role={role} name={view.actor.name}/>}
    {!compact&&view&&!lead&&<BookingBell/>}
    {!compact&&!(academic&&path.endsWith("/calendar"))&&<header className="workflow-header"><div>{!path.endsWith("/profile")&&<Badge>{role}</Badge>}<h1>{lead&&location.pathname.includes("bookings")?(view?.requests[0]?.clubName??"Your club"):title}</h1>{lead&&<p className="muted">Club lead · {view?.actor.name}</p>}</div>{academic&&path.endsWith("/book")?<Link className="button secondary" to="/workflow/calendar">Back</Link>:view&&!path.endsWith("/profile")&&<span className="staff-avatar" aria-label={view.actor.name}>{view.actor.name.split(" ").map(n=>n[0]).slice(0,2).join("")}</span>}</header>}
    {error&&<div className="recovery-banner" role="alert"><p>{error}</p><button className="button secondary" onClick={()=>void reload()}>Try again</button></div>}
    {!view&&!error&&<div className="workflow-body" role="status"><p>Loading booking records…</p><div className="lead-booking-skeleton" aria-hidden="true"/></div>}
    {view&&<>{busy&&<p className="workflow-body" role="status">Saving…</p>}<Routes><Route path="bookings" element={<ClubBookings/>}/><Route path="book" element={academic?<FacultyBook/>:<ClubBookingForm/>}/><Route path="requests/:id" element={<BookingDetail/>}/><Route path="queue" element={<ReviewQueue/>}/><Route path="attendance" element={!sharedMode&&view.actor.role==="faculty"?<Attendance faculty/>:<div className="workflow-body"><Card><h2>No attendance lists awaiting confirmation</h2><p>Submitted lists assigned to you will appear here.</p></Card></div>}/><Route path="queue/history" element={academic?<FacultyHistory/>:<ReviewQueue history/>}/><Route path="calendar" element={academic?<FacultyCalendar/>:<CalendarPanel/>}/><Route path="profile" element={<StaffProfile role={view.actor.role} view={view} mentees={mentors.total}/>}/><Route path="mentees" element={<MentorList/>}/><Route path="mentees/:id" element={<Contribution mentor/>}/><Route path="mentees/:id/record" element={<Contribution mentor full/>}/><Route path="assignments" element={<Assignments/>}/><Route path="chains" element={<ChainEditor/>}/><Route path="*" element={<p className="workflow-body">Choose a booking view from navigation.</p>}/></Routes><StaffNavigation role={view.actor.role} hasMentees={mentors.total>0}/></>}
  </div>;
}
export function WorkflowRoot(){return <WorkflowProvider><Shell/></WorkflowProvider>;}
export function ClubBookingList({clubId}:{clubId?:string}){return <WorkflowProvider><ClubBookings clubId={clubId}/></WorkflowProvider>}
export function ClubBookings({clubId}:{clubId?:string}={}){
  const {view,error,reload}=useWorkflow();
  const [filter,setFilter]=useState("All");
  if(!view) return error
    ? <Card><p role="alert">{error}</p><button className="button secondary" onClick={()=>void reload()}>Try again</button></Card>
    : <div className="workflow-body" role="status"><p>Loading bookings…</p><div className="lead-booking-skeleton" aria-hidden="true"/></div>;
  const matches=(b:WorkflowBooking,f:string)=>(!clubId||b.clubId===clubId)&&(f==="All"||(f==="Pending"?b.status==="pending":f==="Confirmed"?b.status==="confirmed":!["pending","confirmed"].includes(b.status)));
  if(view.actor.role!=="lead")return <p className="workflow-body" role="alert">Your account needs an assigned club leadership role to view these bookings.</p>;
  const bookLink="/workflow/book"+(clubId ? "?club="+encodeURIComponent(clubId) : "");
  const hasRequests=view.requests.some(b=>matches(b,"All"));
  return <div className="workflow-body staff-club-bookings">
    {error && <Card><p role="alert">{error}</p><button className="button secondary" onClick={()=>void reload()}>Try again</button></Card>}
    {hasRequests && <Link className="button" to={bookLink}>Book a venue</Link>}
    <div className="lead-chips">{["All","Pending","Confirmed","Past"].map(f=><button key={f} className={"chip "+(f===filter?"selected":"")} aria-pressed={f===filter} onClick={()=>setFilter(f)}>{f} {view.requests.filter(b=>matches(b,f)).length}</button>)}</div>
    {view.notices.length>0&&<details className="workflow-notices"><summary>Club updates ({view.notices.length}) · decisions and reasons</summary><Card className="workflow-card">{view.notices.slice(-6).reverse().map(n=><p key={n.id}><Link to={"/workflow/requests/"+n.requestId}>{n.message}</Link><br/><small>{ist(n.createdAt)}</small></p>)}</Card></details>}
    {!hasRequests ? <Card className="workflow-card"><p>No venue requests yet.</p><Link className="button" to={bookLink}>Book a venue</Link></Card>
      : !view.requests.some(b=>matches(b,filter)) && <Card className="workflow-card"><p>No {filter.toLowerCase()} venue requests.</p></Card>}
    {view.requests.filter(b=>matches(b,filter)).reverse().map(b=><Card className="workflow-card staff-booking-card" key={b.id}><div className="workflow-card-top"><div><h2>{b.eventName}</h2><p className="muted">{view.venues.find(v=>v.id===b.venueId)?.name} · {formatBookingDate(b.date)}</p></div><Badge tone={b.status==="confirmed"?"green":b.status==="pending"?"amber":"red"}>{b.status==="pending"?"Waiting on "+(b.chain[b.step]?.label??"assignment"):b.status[0].toUpperCase()+b.status.slice(1)}</Badge></div><ChainProgress steps={b.chain.length} current={b.step} status={b.status}/><p className="muted">{formatRange(b.start,b.end)} IST · {deadline(b,view)}</p><Link className="text-button" to={"/workflow/requests/"+b.id}>View chain and history →</Link>{b.status==="confirmed"&&b.eventId&&<Link className="button link-button" to={"/club/posts/"+b.eventId+"/edit"}>Create event post</Link>}</Card>)}
  </div>;
}
export function ClubBookingForm(){
  const {view}=useWorkflow(),navigate=useNavigate(),[query]=useSearchParams();
  const [error,setError]=useState("");
  const [clubId,setClub]=useState(query.get("club")??""),[venueId,setVenue]=useState(""),
    [eventName,setName]=useState(""),[purpose,setPurpose]=useState(""),[attendees,setAttendees]=useState(1);
  if(!view)return null;
  const eligible=view.actor.clubIds;
  if(view.actor.role!=="lead")return <p className="workflow-body" role="alert">Only a club’s assigned lead can request its venue.</p>;
  if(sharedMode)return <Navigate to={"/club/bookings"+(query.has("club")?"?club="+encodeURIComponent(query.get("club")!):"")} replace/>;
  const club=eligible.includes(clubId)?clubId:eligible[0];
  const today=todayIST(Date.parse(view.serverTime));
  const blockedThrough = (id:string) => {
    const venue=view.venues.find(v=>v.id===id);
    if(!venue?.hours)return null;
    let last=null;
    for(let day=today;day<=view.window.max;day=addDays(day,1)){
      let covered=venue.hours.opens;
      for(const block of view.blocks.filter(b=>b.venueId===id&&b.date===day).sort((a,b)=>a.start-b.start))
        if(block.start<=covered) covered=Math.max(covered,block.end);
      if(covered<venue.hours.closes)break;
      last=day;
    }
    return last;
  };
  const venue=view.venues.find(v=>v.id===venueId);
  const missing=venue ? missingBookingReviewers(view.reviewers,venue,club) : [];
  function submit(e:FormEvent){
    e.preventDefault();
    if(!club||!venue||blockedThrough(venue.id)||missing.length)return;
    if(purpose.trim().length<10){setError("Enter a purpose of at least 10 characters.");return;}
    saveBookingIntent({clubId:club,venueId:venue.id,eventName:eventName.trim(),purpose:purpose.trim(),attendees});
    navigate(`/book/${encodeURIComponent(venue.id)}/slot?clubBooking=1`);
  }
  return <form className="workflow-body workflow-form" onSubmit={submit}><Card className="workflow-card">
    <label>Requesting club<select aria-label="Requesting club" value={club} onChange={e=>setClub(e.target.value)}>
      {eligible.map(c=><option key={c} value={c}>{clubs.find(x=>x.id===c)?.name??c}</option>)}</select></label>
    <label>Venue<select aria-label="Venue" value={venueId} required onChange={e=>setVenue(e.target.value)}>
      <option value="" disabled>Choose a venue</option>
      {view.venues.map(v=>{const blocked=blockedThrough(v.id);return <option key={v.id} value={v.id} disabled={!!blocked}>
        {v.name} · {v.capacity} seats · {blocked ? "Blocked until "+formatBookingDate(blocked) : v.steps.map(step=>step.label).join(", ")||"Approval chain pending"}
      </option>;})}</select></label>
    {!view.venues.length && <p>No active venue resources are configured yet.</p>}
    {!!missing.length && <p role="alert">{bookingRouteWarning(missing)}</p>}
    <label>Event name<input value={eventName} onChange={e=>setName(e.target.value)} minLength={3} maxLength={100} required/></label>
    <label>Event purpose<textarea value={purpose} onChange={e=>setPurpose(e.target.value)} minLength={10} maxLength={600} required rows={3}/></label>
    <label>Expected attendees<input type="number" value={attendees} onChange={e=>setAttendees(Number(e.target.value))} min={1} max={venue?.capacity} required/></label>
    {error&&<p role="alert">{error}</p>}
    <button className="button full" disabled={!venue||!club||!!missing.length||!!blockedThrough(venue.id)}>Choose date and time</button>
  </Card></form>;
}

export function BookingDetail(){
  const{id}=useParams(),{view,busy,run}=useWorkflow(),[reason,setReason]=useState("");
  if(!view)return null;const b=view.requests.find(b=>b.id===id);if(!b)return <p className="workflow-body" role="alert">Request not available to this account.</p>;
  if(sharedMode && view.actor.role==="lead" && b.clubId) return <Navigate to={"/club/bookings?"+new URLSearchParams({club:b.clubId,tab:"requests",request:b.id})} replace/>;
  const canDecide=b.ownerId!==view.actor.id&&b.status==="pending"&&b.chain[b.step]?.role===view.actor.role&&(!b.assignedReviewer||b.assignedReviewer===view.actor.id)&&scope(view.actor,b);
  async function decide(decision:"approve"|"decline"){await run({kind:"decide",key:freshKey(),id:b!.id,expectedRevision:b!.revision,stepId:b!.chain[b!.step].id,decision,reason});}
  const venue=view.venues.find(v=>v.id===b.venueId),verified=clubs.find(c=>c.id===b.clubId)?.verified;
  const clash=view.blocks.some(p=>p.venueId===b.venueId&&p.date===b.date&&overlaps(p,b))||view.requests.some(p=>p.id!==b.id&&p.venueId===b.venueId&&p.date===b.date&&live(p,Date.parse(view.serverTime))&&overlaps(p,b));
  const summary=<><BookingSummary b={b}/><p className="muted">{b.status==="confirmed"?"Original hold deadline":"Hold deadline"}: {ist(b.expiresAt)} · chain version {b.chainVersion}</p><ol className="preview-chain">{b.chain.map((step,i)=><li key={step.id}>{step.label} · {i<b.step?"Done":i===b.step&&b.status==="pending"?"Current reviewer":"Waiting"}</li>)}</ol></>;
  const history=<Card className="workflow-card"><h2>Approval history</h2>{view.audit.filter(e=>e.requestId===b.id).map(e=><div className="workflow-history" key={e.id}><strong>{e.actorName??view.reviewers.find(r=>r.id===e.actorId)?.name??(e.actorId===view.actor.id?view.actor.name:e.actorId)} · {e.role}</strong><p>{e.action} · {e.previousState} → {e.newState}</p><p>{e.reason}</p><small>{ist(e.occurredAt)}</small></div>)}</Card>;
  return <div className="workflow-body"><Card className="workflow-card">{summary}{view.actor.role==="lead"&&["pending","confirmed"].includes(b.status)&&<><label>Cancellation reason<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={600}/></label><button className="button secondary" disabled={busy} onClick={()=>void run({kind:"cancel",key:freshKey(),id:b.id,expectedRevision:b.revision,reason})}>Cancel booking request</button></>}</Card>{history}
    {canDecide&&<DecisionSheet b={b} closeTo={view.actor.role==="resource-admin"?"/workflow/calendar":"/workflow/queue"}>
      <div className="workflow-card-top"><h2 tabIndex={-1}>{b.eventName}</h2><Badge tone="amber">{deadline(b,view)}</Badge></div><p className="muted">{b.clubName} · by {view.audit.find(a=>a.requestId===b.id&&a.action==="submit")?.actorName??b.ownerId}</p>
      <div className="workflow-venue"><strong>{venue?.name}</strong><p>{formatBookingDate(b.date)} · {formatRange(b.start,b.end)} IST · <span style={{whiteSpace:"nowrap"}}>{b.attendees} attendees</span></p></div>
      <div className="staff-check-rows"><p>Clash check<Badge tone={clash?"red":"green"}>{clash?"Clash detected":"No clashes"}</Badge></p><p>{b.bookFor==="department"?"Department":"Club status"}<Badge tone={b.bookFor==="department"||verified?"green":"amber"}>{b.bookFor==="department"?b.department:verified?"Verified":"Not recorded as verified"}</Badge></p><p>Attendees vs capacity<Badge tone={venue&&b.attendees<=venue.capacity?"green":"amber"}>{b.attendees} of {venue?.capacity??"unknown"}</Badge></p></div>
      <ChainProgress steps={b.chain.length} current={b.step} status={b.status}/><p className="muted">Your step: {b.step+1} of {b.chain.length}{b.chain.slice(b.step+1).length?" (then "+b.chain.slice(b.step+1).map(s=>s.label).join(", then ")+")":" · final approval"}</p>
      <label>Reason (required to decline)<textarea aria-label="Decision reason (required to decline)" placeholder="Add a note for the club" value={reason} onChange={e=>setReason(e.target.value)} maxLength={600} rows={2}/></label>
      <div className="workflow-actions"><button className="button secondary danger-text" disabled={busy} onClick={()=>void decide("decline")}>Decline</button><button className="button" disabled={busy} onClick={()=>void decide("approve")}>Approve{b.step===b.chain.length-1?" and confirm":""}</button></div>
      <details className="staff-history-disclosure"><summary>Full request and history</summary><p>{b.purpose}</p>{history}</details>
    </DecisionSheet>}
  </div>;
}
function DecisionSheet({b,children,closeTo}:{b:WorkflowBooking;children:ReactNode;closeTo:string}){const navigate=useNavigate(),{error}=useWorkflow();return <StaffSheet title={"Review "+b.eventName} close={()=>navigate(closeTo)}>{children}{error&&<p className="error" role="alert">{error}</p>}</StaffSheet>;}

export function ReviewQueue({history=false}:{history?:boolean}){
  const{view}=useWorkflow();if(!view)return null;
  const requests=view.requests.filter(b=>history?view.audit.some(e=>e.requestId===b.id&&e.actorId===view.actor.id&&["approve","decline","override"].includes(e.action)):b.status==="pending"&&b.chain[b.step]?.role===view.actor.role&&(!b.assignedReviewer||b.assignedReviewer===view.actor.id)&&scope(view.actor,b));
  const pending=view.requests.filter(b=>b.status==="pending"&&b.chain[b.step]?.role===view.actor.role&&(!b.assignedReviewer||b.assignedReviewer===view.actor.id)&&scope(view.actor,b)).length;
  return <div className="workflow-body staff-review-queue"><Link className="button secondary" to="/workflow/book">+ Book a venue</Link><div className="staff-filter-chips"><Link className={!history?"selected":""} to="/workflow/queue">Bookings {pending}</Link><Link to="/workflow/attendance">Attendance</Link>{!["faculty","hod"].includes(view.actor.role)&&<Link to="/workflow/queue/history">History</Link>}</div>
    {!requests.length&&<Card className="workflow-card"><h2>{history?"No decisions yet":"No requests awaiting you"}</h2><p>{sharedMode&&facultyWithoutAssignments(view)?unassignedFaculty:"Requests appear here when they reach your approval step."}</p></Card>}
    {requests.map(b=>{const clash=view.blocks.some(p=>p.venueId===b.venueId&&p.date===b.date&&overlaps(p,b))||view.requests.some(p=>p.id!==b.id&&p.venueId===b.venueId&&p.date===b.date&&live(p,Date.parse(view.serverTime))&&overlaps(p,b));return <Card className="workflow-card staff-request-card" key={b.id}><div className="workflow-card-top"><div><h2>{b.eventName.replace(/^TechFest booking [0-9]+$/,"TechFest")}</h2><p className="muted">{b.clubName} · by <span style={{textTransform:"capitalize"}}>{view.audit.find(a=>a.requestId===b.id&&a.action==="submit")?.actorName??b.ownerId}</span></p></div><Badge tone={clash?"red":"green"}>{clash?"Clash detected":"No clashes"}</Badge></div>
      <div className="workflow-venue"><strong>{view.venues.find(v=>v.id===b.venueId)?.name}</strong><p>{formatBookingDate(b.date)} · {formatRange(b.start,b.end)} IST · <span style={{whiteSpace:"nowrap"}}>{b.attendees} attendees</span></p></div>
      <div className="staff-request-meta"><p className="muted">{history?b.status:"You"+(b.chain.slice(b.step+1).length?", then "+b.chain.slice(b.step+1).map(s=>s.label).join(", then "):" · final step")}</p><Badge tone={b.status==="pending"?"amber":b.status==="confirmed"?"green":"red"}>{deadline(b,view)}</Badge></div>
      {history?<Link className="text-button" to={"/workflow/requests/"+b.id}>View history</Link>:<div className="workflow-actions"><Link className="button secondary link-button" to={"/workflow/requests/"+b.id}>Decline</Link><Link className="button link-button" to={"/workflow/requests/"+b.id}>Approve</Link></div>}
    </Card>;})}
    {view.actor.role==="hod"&&<p className="muted staff-explainer">Only venues whose captured chain needs HOD sign-off appear here.</p>}
  </div>;
}
