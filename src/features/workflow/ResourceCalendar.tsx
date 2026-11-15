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
  const rows=[...view.requests.filter(b=>b.venueId===v.id&&live(b,now)).map(b=>({id:b.id,date:b.date,start:b.start,end:b.end,label:b.eventName,status:b.status,request:true})),...view.blocks.filter(b=>b.venueId===v.id).map(b=>({...b,status:"blocked",request:false}))];
  const waiting=view.requests.filter(b=>b.venueId===v.id&&b.status==="pending"&&b.chain[b.step]?.role==="resource-admin");
  return <div className="resource-layout">
    <aside className="resource-sidebar"><strong>CampusEvent</strong><p>Assigned venues</p>{view.venues.map(x=><button className={x.id===v.id?"selected":""} key={x.id} onClick={()=>{setVenue(x.id);setBlock(false);}}>{x.name} <span>{view.requests.filter(b=>b.venueId===x.id&&b.status==="pending").length}</span></button>)}</aside>
    <div className="workflow-body">
      <div className="workflow-card-top"><div><p className="muted">Resource admin · final approval</p><h2>{v.name}</h2></div><button className="button" onClick={()=>setBlock(!block)}>Block dates / priority override</button></div>
      <div className="calendar-controls">
        <button className="button secondary" disabled={first<=view.window.min} onClick={()=>setWeek(addDays(first,-7)<view.window.min?view.window.min:addDays(first,-7))}>Previous week</button>
        <label>Week starting<input type="date" value={first} min={view.window.min} max={view.window.max} onChange={e=>{if(e.target.value)setWeek(e.target.value);}}/></label>
        <button className="button secondary" disabled={addDays(first,7)>view.window.max} onClick={()=>setWeek(addDays(first,7))}>Next week</button>
      </div>
      <p className="muted">IST · Held = temporary pending review · Confirmed = reserved · Blocked = official event</p>
      <div className="week-calendar" aria-label="Week calendar">
        <div className="calendar-head"><span>IST</span>{dates.map(d=><strong key={d}>{formatBookingDate(d,{weekday:"short",day:"numeric",month:"short"})}</strong>)}</div>
        <div className="calendar-grid" style={{height:(closes-opens)*36}}><div className="calendar-hours">{Array.from({length:Math.ceil(closes-opens)+1},(_,i)=><span key={i}>{formatTime(opens+i)}</span>)}</div>
          {dates.map(d=><div className="calendar-day" key={d}>{rows.filter(r=>r.date===d).map(r=>r.request
            ? <Link key={r.id} to={"/workflow/requests/"+r.id} className={"calendar-period "+r.status} style={{top:(r.start-opens)*36,height:Math.max(36,(r.end-r.start)*36)}}><strong>{r.label}</strong><span>{r.status==="pending"?"Held / pending":r.status} · {formatRange(r.start,r.end)}</span></Link>
            : <button key={r.id} className="calendar-period blocked" style={{top:(r.start-opens)*36,height:Math.max(36,(r.end-r.start)*36)}} onClick={()=>setSelectedBlock(r.id)}><strong>{r.label}</strong><span>Blocked · {formatRange(r.start,r.end)}</span></button>)}</div>)}
        </div>
      </div>
      <div className="mobile-calendar"><label>Calendar day<select value={day} onChange={e=>setDay(Number(e.target.value))}>{dates.map((d,i)=><option key={d} value={i}>{formatBookingDate(d)}</option>)}</select></label>
        {rows.filter(r=>r.date===dates[day]).map(r=><Card className="workflow-card" key={r.id}><Badge tone={r.status==="confirmed"?"green":r.status==="blocked"?"red":"amber"}>{r.status==="pending"?"Held / pending":r.status}</Badge><h3>{r.label}</h3><p>{formatRange(r.start,r.end)} IST</p>{r.request?<Link to={"/workflow/requests/"+r.id}>Open booking details</Link>:<button className="button secondary" onClick={()=>setSelectedBlock(r.id)}>View block details</button>}</Card>)}
        {!rows.some(r=>r.date===dates[day])&&<p className="empty-state">No held, confirmed or blocked periods on this day.</p>}
      </div>
      {selected&&<Card className="workflow-card"><h2>{selected.label}</h2><p>{formatBookingDate(selected.date)} · {formatRange(selected.start,selected.end)} IST</p><p>Reason: {selected.reason}</p>{view.audit.filter(a=>a.requestId===selected.id).map(a=><p key={a.id}>{view.reviewers.find(r=>r.id===a.actorId)?.name??a.actorId} · {new Date(a.occurredAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</p>)}<button className="button secondary" onClick={()=>setSelectedBlock("")}>Close block details</button></Card>}
      {block&&<BlockForm venue={v} date={dates[day]} close={()=>setBlock(false)}/>}
      <h2>Awaiting your final approval</h2>{!waiting.length&&<Card className="workflow-card"><p>No requests at your final step.</p></Card>}
      {waiting.map(b=><Card className="workflow-card" key={b.id}><BookingSummary b={b}/><p className="muted">{b.chain.slice(0,b.step).map(s=>s.label+" done").join(" · ")}</p><Link className="button link-button" to={"/workflow/requests/"+b.id}>Review final approval</Link></Card>)}
      <h2>Confirmed bookings</h2>{view.requests.filter(b=>b.venueId===v.id&&b.status==="confirmed").map(b=><Card className="workflow-card" key={b.id}><BookingSummary b={b}/><Link to={"/workflow/requests/"+b.id}>View confirmed booking</Link></Card>)}
      <h2>Official blocks</h2>{view.blocks.filter(b=>b.venueId===v.id).map(b=><Card className="workflow-card" key={b.id}><h3>{b.label}</h3><p>{formatBookingDate(b.date)} · {formatRange(b.start,b.end)} IST</p><p>Reason: {b.reason}</p></Card>)}
    </div>
  </div>;
}
function BlockForm({venue,date:initial,close}:{venue:WorkflowVenue;date:string;close:()=>void}){
  const{view,run,busy}=useWorkflow();
  const[date,setDate]=useState(initial),[start,setStart]=useState("09:00"),[end,setEnd]=useState("11:00"),[label,setLabel]=useState(""),[reason,setReason]=useState(""),[reviewed,setReviewed]=useState("");
  if(!view)return null;
  const hour=(v:string)=>Number(v.slice(0,2))+Number(v.slice(3))/60,range={start:hour(start),end:hour(end)};
  const affected=view.requests.filter(b=>b.venueId===venue.id&&b.date===date&&live(b,Date.parse(view.serverTime))&&overlaps(b,range));
  const signature=affected.map(b=>b.id+"@"+b.revision).sort().join("|");
  async function submit(e:FormEvent){e.preventDefault();const id=await run({kind:"block",key:freshKey(),venueId:venue.id,date,...range,label,reason,override:affected.length>0,affected:affected.map(b=>b.id+"@"+b.revision)});if(id)close();}
  return <form className="workflow-card card workflow-form" onSubmit={submit}>
    <h2>Block time · {venue.name}</h2>
    <label>Block date<input type="date" value={date} min={view.window.min} max={view.window.max} onChange={e=>{setDate(e.target.value);setReviewed("");}} required/></label>
    <div className="workflow-actions"><label>Block start<input type="time" step={1800} value={start} onChange={e=>{setStart(e.target.value);setReviewed("");}} required/></label><label>Block end<input type="time" step={1800} value={end} onChange={e=>{setEnd(e.target.value);setReviewed("");}} required/></label></div>
    <label>Block label<input value={label} onChange={e=>setLabel(e.target.value)} minLength={3} maxLength={100} required/></label>
    <label>Block / override reason<textarea value={reason} onChange={e=>setReason(e.target.value)} minLength={5} maxLength={600} required/></label>
    {affected.length>0&&<div className="override-warning"><h3>Priority override · affected bookings</h3>{affected.map(b=><p key={b.id}><strong>{b.clubName} · {b.eventName}</strong><br/>{b.status} · {formatRange(b.start,b.end)} · version {b.revision}</p>)}<label className="check-label"><input type="checkbox" checked={reviewed===signature} onChange={e=>setReviewed(e.target.checked?signature:"")} required/>I reviewed these bookings. Override and notify the affected club.</label></div>}
    <button className="button" disabled={busy||(affected.length>0&&reviewed!==signature)}>{affected.length?"Confirm priority override and block":"Save official block"}</button>
    <button type="button" className="button secondary" onClick={close}>Cancel block</button>
  </form>;
}
