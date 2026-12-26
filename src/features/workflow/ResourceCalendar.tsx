import {sharedMode} from "../../services/shared/runtime";
import {ChevronLeft,ChevronRight} from "lucide-react";
import {StaffSheet} from "./StaffChrome";
import {useState,type FormEvent} from "react";
import {Link} from "react-router-dom";
import {Badge,Card} from "../../components/ui";
import {useWorkflow,freshKey,BookingSummary} from "./WorkflowScreens";
import {live,overlaps,type WorkflowVenue} from "../../services/workflow/engine";
import {addDays,todayIST,formatBookingDate} from "../bookings/bookingCalendar";
import {formatRange,formatTime} from "../bookings/bookingService";
export function CalendarPanel(){
  const{view}=useWorkflow();
  const[selectedBlock,setSelectedBlock]=useState("");
  const[venueId,setVenue]=useState(""),[week,setWeek]=useState(""),[day,setDay]=useState(0),[block,setBlock]=useState(false);
  if(!view)return null;
  if(view.actor.role!=="resource-admin")return <p className="workflow-body" role="alert">Only an assigned resource admin can manage this calendar.</p>;
  const now=Date.parse(view.serverTime),v=view.venues.find(v=>v.id===venueId)??view.venues[0];
  if(!v)return <p className="workflow-body">No venues are assigned. Ask the operator to configure your scope.</p>;
  const selected=view.blocks.find(b=>b.id===selectedBlock);
  const opens=v.hours?.opens??9, closes=v.hours?.closes??20;
  const first=week||todayIST(now),dates=Array.from({length:7},(_,i)=>addDays(first,i));
  const rows=[...view.requests.filter(b=>b.venueId===v.id&&live(b,now)).map(b=>({id:b.id,date:b.date,start:b.start,end:b.end,label:b.eventName,status:b.status,request:true})),...view.blocks.filter(b=>b.venueId===v.id).map(b=>({...b,start:Math.max(b.start,opens),end:Math.min(b.end,closes),status:"blocked",request:false}))].sort((a,b)=>Number(a.request)-Number(b.request));
  const waiting=view.requests.filter(b=>b.venueId===v.id&&b.status==="pending"&&b.chain[b.step]?.role==="resource-admin"&&(!b.assignedReviewer||b.assignedReviewer===view.actor.id));
  return <div className="resource-layout">{sharedMode ? <h2 className="resource-selected-title">{v.name}</h2> : <h1 className="resource-selected-title">{v.name}</h1>}
    <aside className="resource-sidebar resource-venue-chips" aria-label="Assigned venues">{view.venues.map(x=><button className={x.id===v.id?"selected":""} key={x.id} onClick={()=>{setVenue(x.id);setBlock(false);}}>{x.name} · <span>{view.requests.filter(b=>b.venueId===x.id&&b.status==="pending").length}</span></button>)}</aside>
    <div className="workflow-body">
      <div className="calendar-controls staff-week-strip">
        <button className="icon-button" aria-label="Previous week" disabled={first<=view.window.min} onClick={()=>setWeek(addDays(first,-7)<view.window.min?view.window.min:addDays(first,-7))}><ChevronLeft size={20}/></button>
        <div className="staff-date-chips">{dates.map((d,i)=><button key={d} className={i===day?"selected":""} aria-label={sharedMode?undefined:formatBookingDate(d)} title={sharedMode?formatBookingDate(d):undefined} aria-pressed={i===day} onClick={()=>setDay(i)}><span>{formatBookingDate(d,{weekday:"narrow"})}</span><strong>{Number(d.slice(-2))}</strong></button>)}</div>
        <button className="icon-button" aria-label="Next week" disabled={addDays(first,7)>view.window.max} onClick={()=>setWeek(addDays(first,7))}><ChevronRight size={20}/></button>
      </div>
      <details className="staff-week-picker"><summary>Choose week and calendar key</summary><p className="muted">IST · Held = temporary pending review · Confirmed = reserved · Blocked = official event</p><label>Week starting<input type="date" value={first} min={view.window.min} max={view.window.max} onChange={e=>{if(e.target.value)setWeek(e.target.value);}}/></label></details>
      <div className="week-calendar" aria-label="Week calendar">
        <div className="calendar-head"><span>IST</span>{dates.map(d=><strong key={d}>{formatBookingDate(d,{weekday:"short",day:"numeric",month:"short"})}</strong>)}</div>
        <div className="calendar-grid" style={{height:(closes-opens)*36}}><div className="calendar-hours">{Array.from({length:Math.ceil(closes-opens)+1},(_,i)=><span key={i}>{formatTime(opens+i)}</span>)}</div>
          {dates.map(d=><div className="calendar-day" key={d}>{rows.filter(r=>r.date===d).map(r=>r.request
            ? <Link key={r.id} to={"/workflow/requests/"+r.id} className={"calendar-period "+r.status+(r.status==="pending"&&waiting.some(b=>b.id===r.id)?" awaiting":"")} style={{top:(r.start-opens)*36,height:Math.max(36,(r.end-r.start)*36)}}><strong>{r.label}</strong><span>{r.status==="pending"?"Held / pending":r.status} · {formatRange(r.start,r.end)}</span></Link>
            : <button key={r.id} className="calendar-period blocked" style={{top:(r.start-opens)*36,height:Math.max(36,(r.end-r.start)*36)}} onClick={()=>setSelectedBlock(r.id)}><strong>{r.label}</strong><span>Blocked · {formatRange(r.start,r.end)}</span></button>)}</div>)}
        </div>
      </div>
      <div className="mobile-calendar staff-day-timeline" aria-label={"Day calendar for "+formatBookingDate(dates[day])}>
        <div className="calendar-grid" style={{height:(closes-opens)*22}}><div className="calendar-hours">{Array.from({length:Math.ceil(closes-opens)+1},(_,i)=><span key={i}>{formatTime(opens+i)}</span>)}</div><div className="calendar-day">
        {rows.filter(r=>r.date===dates[day]).map(r=>r.request?<Link key={r.id} to={"/workflow/requests/"+r.id} className={"calendar-period "+r.status+(r.status==="pending"&&waiting.some(b=>b.id===r.id)?" awaiting":"")} style={{top:(r.start-opens)*22,height:Math.max(44,(r.end-r.start)*22)}}><strong>{r.status==="pending"?(waiting.some(b=>b.id===r.id)?"Pending · ":"Held · "):"Confirmed · "}{r.label}</strong><span>{formatRange(r.start,r.end)}</span></Link>:<button key={r.id} className="calendar-period blocked" style={{top:(r.start-opens)*22,height:Math.max(44,(r.end-r.start)*22)}} onClick={()=>setSelectedBlock(r.id)}><strong>Blocked · {r.label}</strong><span>{formatRange(r.start,r.end)}</span></button>)}
        </div></div>{!rows.some(r=>r.date===dates[day])&&<p className="muted timeline-empty">No held, confirmed or blocked periods on this day.</p>}
      </div>
      {selected&&<Card className="workflow-card"><h2>{selected.label}</h2><p>{formatBookingDate(selected.date)} · {formatRange(selected.start,selected.end)} IST</p><p>Reason: {selected.reason}</p>{view.audit.filter(a=>a.requestId===selected.id).map(a=><p key={a.id}>{view.reviewers.find(r=>r.id===a.actorId)?.name??a.actorId} · {new Date(a.occurredAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</p>)}<button className="button secondary" onClick={()=>setSelectedBlock("")}>Close block details</button></Card>}
      {block&&<BlockForm venue={v} date={dates[day]} close={()=>setBlock(false)}/>}
      <h2 className="resource-section-title">Awaiting your final approval</h2>{!waiting.length&&<Card className="workflow-card"><p>No requests at your final step.</p></Card>}
      {waiting.map(b=><Card className="workflow-card" key={b.id}><div className="workflow-card-top"><div><h2>{b.eventName}</h2><p className="muted">{b.clubName} · {b.chain.slice(0,b.step).map(s=>s.label+" done").join(" · ")}</p></div><Badge tone="green">Final step</Badge></div><div className="workflow-actions"><Link className="button secondary link-button" to={"/workflow/requests/"+b.id}>Decline</Link><Link className="button link-button" to={"/workflow/requests/"+b.id}>Approve</Link></div></Card>)}
      <button className="button secondary staff-block-trigger" onClick={()=>setBlock(!block)}>Block dates or override</button>
      <h2>Confirmed bookings</h2>{view.requests.filter(b=>b.venueId===v.id&&b.status==="confirmed").map(b=><Card className="workflow-card" key={b.id}><BookingSummary b={b}/><Link to={"/workflow/requests/"+b.id}>View confirmed booking</Link></Card>)}
      <h2>Official blocks</h2>{view.blocks.filter(b=>b.venueId===v.id).map(b=><Card className="workflow-card" key={b.id}><h3>{b.label}</h3><p>{formatBookingDate(b.date)} · {formatRange(b.start,b.end)} IST</p><p>Reason: {b.reason}</p></Card>)}
    </div>
  </div>;
}
function BlockForm({venue,date:initial,close}:{venue:WorkflowVenue;date:string;close:()=>void}){
  const{view,run,busy,error}=useWorkflow();
  const[date,setDate]=useState(initial),[start,setStart]=useState("09:00"),[end,setEnd]=useState("11:00"),[label,setLabel]=useState(""),[reason,setReason]=useState(""),[reviewed,setReviewed]=useState("");
  if(!view)return null;
  const hour=(v:string)=>Number(v.slice(0,2))+Number(v.slice(3))/60,range={start:hour(start),end:hour(end)};
  const affected=view.requests.filter(b=>b.venueId===venue.id&&b.date===date&&live(b,Date.parse(view.serverTime))&&overlaps(b,range));
  const signature=affected.map(b=>b.id+"@"+b.revision).sort().join("|");
  async function submit(e:FormEvent){e.preventDefault();const id=await run({kind:"block",key:freshKey(),venueId:venue.id,date,...range,label,reason,override:affected.length>0,affected:affected.map(b=>b.id+"@"+b.revision)});if(id)close();}
  return <StaffSheet title="Priority override" close={close}><form className="workflow-form staff-block-form" onSubmit={submit}>
    <h2 tabIndex={-1}>Priority override</h2><p className="muted">{venue.name}</p>
    <label>Block date<input type="date" value={date} min={view.window.min} max={view.window.max} onInput={e=>{setDate(e.currentTarget.value);setReviewed("");}} required/></label>
    <div className="workflow-actions"><label>Block start<input type="time" step={1800} value={start} onInput={e=>{setStart(e.currentTarget.value);setReviewed("");}} required/></label><label>Block end<input type="time" step={1800} value={end} onInput={e=>{setEnd(e.currentTarget.value);setReviewed("");}} required/></label></div>
    <div className="staff-reason-chips" role="group" aria-label="Official block reason">{["Semester exam","Official event","Maintenance"].map(value=><button className={label===value?"selected":""} aria-pressed={label===value} type="button" key={value} onClick={()=>setLabel(value)}>{value}</button>)}</div>
    <label>Block label<input value={label} onChange={e=>setLabel(e.target.value)} minLength={3} maxLength={100} required/></label>
    <label>Note to affected clubs · reason required<textarea aria-label="Block / override reason" value={reason} onChange={e=>setReason(e.target.value)} minLength={5} maxLength={600} required/></label>
    {affected.length>0&&<div className="override-warning"><h3>{affected.length} booking{affected.length===1?"":"s"} will be bumped</h3>{affected.map(b=><p key={b.id}><strong>{b.clubName} · {b.eventName}</strong><br/>{b.status} · {formatRange(b.start,b.end)} · version {b.revision}</p>)}<label className="check-label"><input type="checkbox" checked={reviewed===signature} onChange={e=>setReviewed(e.target.checked?signature:"")} required/>I reviewed these bookings. Override and notify the affected club.</label></div>}
    <div className="workflow-actions"><button type="button" className="button secondary" onClick={close}>Cancel</button><button className="button danger" disabled={busy||(affected.length>0&&reviewed!==signature)}>{affected.length?"Confirm override":"Save official block"}</button></div>
    <p className="muted audit-caption">Recorded in the audit log with your name.</p>
    {error&&<p className="error" role="alert">{error}</p>}
  </form></StaffSheet>;
}
