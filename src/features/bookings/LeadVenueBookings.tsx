import { CalendarDays, ChevronLeft } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Badge, Button, Card, Chips } from "../../components/ui";
import type { Show } from "../../components/communityUI";
import { bookingWindow, dateError, formatBookingDate, todayIST } from "./bookingCalendar";
import { formatRange, formatTime } from "./bookingService";
import { categories, dateLabels, useVenues, venueSummary, VenueCards, VenueTimeline, type Venue } from "./StudentVenues";
import { ChainProgress } from "../workflow/StaffChrome";
import { deadline, ist, useWorkflow, WorkflowProvider } from "../workflow/WorkflowScreens";
import { bookingStepReviewers, bookingRouteWarning, missingBookingReviewers, overlaps, type WorkflowBooking } from "../../services/workflow/engine";
import { workflow } from "../../services/workflow/client";
import { readScope, serverNow } from "../../services/shared/runtime";

type Period = { start: number; end: number };
const slotTime = (hour:number) => hour===24 ? "Midnight" : formatTime(hour,true);
const filters = ["All", "Pending", "Confirmed", "History"] as const;
const statusNames = {
  pending: "Pending", confirmed: "Confirmed", declined: "Rejected", expired: "Expired",
  cancelled: "Cancelled", overridden: "Overridden",
};

function bookingUrl(clubId: string, query: Record<string, string> = {}) {
  return "/club/bookings?" + new URLSearchParams({ club: clubId, ...query });
}

function durationText({ start, end }: Period) {
  const minutes = Math.round((end-start)*60);
  const hours = Math.floor(minutes/60);
  return [hours ? hours + (hours===1 ? " hour" : " hours") : "", minutes%60 ? minutes%60+" min" : ""].filter(Boolean).join(" ");
}

function availablePeriods(venue: Venue, date: string, blocks: Period[], now: number) {
  const hours = venue.hours;
  if (!hours) return new Map<number,number[]>();
  const {opens, closes, increment} = hours;
  const {advance, minimum, maximum} = venue.rules;
  const midnight = Date.parse(date + "T00:00:00+05:30");
  const earliest = (now-midnight)/60000 + advance;
  const results = new Map<number,number[]>();
  for (let start=opens;start+minimum<=closes;start+=increment) {
    if (start<earliest) continue;
    const ends:number[]=[];
    for (let end=start+Math.ceil(minimum/increment)*increment;end<=closes && end-start<=maximum;end+=increment) {
      if (blocks.some(block=>overlaps(block,{start:start/60,end:end/60}))) break;
      ends.push(end/60);
    }
    if (ends.length) results.set(start/60,ends);
  }
  return results;
}

export function LeadVenueBookings({clubId,clubName,show}: {clubId:string;clubName:string;show:Show}) {
  const [query,setQuery]=useSearchParams();
  const venueId=query.get("venue"), requestId=query.get("request");
  const category=categories.find(value=>value===query.get("category"))??"Halls";
  const activeTab=query.get("tab")==="requests" || requestId ? "My requests" : "Venues";
  return <div className="lead-venue-booking">
    {!venueId && !requestId && <Chips label="Booking views" values={["Venues","My requests"]}
      selected={activeTab} onSelect={value=>setQuery(value==="Venues" ? {club:clubId,category} : {club:clubId,tab:"requests"})}/>}
    {venueId ? <WorkflowProvider key={venueId+":"+clubId}>
      <LeadSlot venueId={venueId} clubId={clubId} clubName={clubName} show={show}/>
    </WorkflowProvider>
      : activeTab==="My requests" ? <WorkflowProvider key={readScope()} remember><LeadRequests clubId={clubId} requestId={requestId}/></WorkflowProvider>
      : <div className="book-screen student-venues lead-venue-list">
        <header className="section-header"><p className="muted">Book a space</p><h1>Venues and facilities</h1></header>
        <Chips label="Venue categories" values={categories} selected={category}
          onSelect={value=>setQuery({club:clubId,category:value},{replace:true})}/>
        <VenueCards key={clubId+category} category={category} leadClub={clubId}
          venueLink={venue=>bookingUrl(clubId,{category,venue:venue.id})}/>
      </div>}
  </div>;
}

function LeadSlot({venueId,clubId,clubName,show}: {venueId:string;clubId:string;clubName:string;show:Show}) {
  const [query,setQuery]=useSearchParams();
  const [saved,setSaved]=useState(false);
  const [selection,setSelection]=useState<Period>();
  const [dateIssue,setDateIssue]=useState("");
  const [inspected,setInspected]=useState("");
  const [actions,setActions]=useState<HTMLElement|null>(null);
  const dates=useRef<HTMLDivElement>(null);
  const calendar=useRef<HTMLInputElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const {view,error:workflowError,reload}=useWorkflow();
  const now=serverNow();
  const requested=query.get("date")??"";
  const date=dateError(requested,now) ? todayIST(now) : requested;
  const {min,max}=bookingWindow(now);
  const category=query.get("category")??"Halls";
  const {page,error,retry}=useVenues("/api/venues?"+new URLSearchParams({venueId,date,leadClub:clubId}));
  const venue=page?.items[0];
  const ready=page?.schedule?.date===date;
  const lastDate=page?.days?.at(-1)?.date??max;
  const times=ready && venue && date<=lastDate ? availablePeriods(venue,date,page.schedule?.blocks??[],now) : new Map<number,number[]>();
  const selected=selection && times.get(selection.start)?.includes(selection.end) ? selection : undefined;
  const [start,ends]=times.entries().next().value??[];
  const range=selection ? selected : start!==undefined && ends ? {start,end:ends[0]} : undefined;
  const displayedRange=range??selection;
  const isForm=query.get("step")==="request";
  const back=bookingUrl(clubId,{category});
  const approvalVenue=view?.venues.find(item=>item.id===venueId);
  const missing=approvalVenue && view ? missingBookingReviewers(view.reviewers,approvalVenue,clubId,view.actor.id,view.clubCoordinators?.[clubId]) : [];
  const availabilityIssue=error ? "Couldn’t load availability. Try again above."
    : dateIssue || (date>lastDate ? `Bookings are open through ${formatBookingDate(lastDate)}.`
    : page?.schedule===null ? "This venue’s schedule is unavailable for this date."
    : !ready ? "Checking availability…"
    : selection && !selected ? "That time is no longer available. Choose another start time."
    : !range ? "No times meet the venue’s booking rules on this date. Choose another day." : "");
  const approvalIssue=venue && !venue.approvals.length ? "This venue has no approval chain. Ask your college organiser to configure it."
    : workflowError ? "Couldn’t check the approval route. Try again above."
    : !view ? "Checking the approval route…"
    : !approvalVenue ? "This venue isn’t available for booking by your club."
    : missing.length ? bookingRouteWarning(missing) : "";
  function chooseDate(value:string) {
    const issue=dateError(value,now) || (value>lastDate ? `Bookings are open through ${formatBookingDate(lastDate)}.` : "");
    setDateIssue(issue);
    if(issue) return;
    setSelection(undefined);
    setInspected("");
    setQuery({club:clubId,venue:venueId,date:value,category},{replace:true});
  }
  function chooseStart(start:number) {
    const choices=times.get(start);
    if(!choices?.length) return;
    const sameDuration=range ? Math.round((start+range.end-range.start)*60) : undefined;
    setInspected("");
    setSelection({start,end:choices.find(end=>Math.round(end*60)===sameDuration)??choices[0]});
  }
  useEffect(()=>setActions(document.getElementById("lead-slot-actions")),[]);
  useEffect(()=>{
    if(isForm) heading.current?.focus();
  },[isForm]);
  useEffect(()=>{
    dates.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest",inline:"nearest"});
  },[date,ready]);
  function continueToForm() {
    if (!range || availabilityIssue || approvalIssue) return;
    setSelection(range);
    setQuery({club:clubId,venue:venueId,date,category,step:"request",start:String(range.start),end:String(range.end)});
  }
  const fromUrl={start:Number(query.get("start")),end:Number(query.get("end"))};
  const formRange=times.get(fromUrl.start)?.includes(fromUrl.end) ? fromUrl : undefined;
  return <div className={`slot-screen student-venues lead-slot${isForm ? "" : " lead-slot-picker"}`}>
    <header className="slot-header">
      <Link className="icon-button" to={isForm ? bookingUrl(clubId,{venue:venueId,date,category}) : back}
        aria-label={isForm ? "Back to slot selection" : "Back to venues"}><ChevronLeft size={20}/></Link>
      <div><h1 ref={heading} tabIndex={isForm ? -1 : undefined}>{isForm ? "Request this slot" : venue?.name??"Venue schedule"}</h1>
        {venue && <p className="muted">{isForm ? venue.name+" · " : ""}{venueSummary(venue)}</p>}</div>
      {!!venue?.approvals.length && <Badge>{venue.approvals.length} approvals</Badge>}
    </header>
    {saved && isForm ? <Card><h2>Venue request submitted</h2><Link className="button" to={bookingUrl(clubId,{tab:"requests"})}>View bookings</Link></Card>
      : error ? <Card><p role="alert">{error}</p><Button onClick={retry}>Try again</Button></Card>
      : isForm && ready && venue ? formRange ? <LeadRequestForm
          venue={venue} date={date} period={formRange} clubId={clubId} clubName={clubName} saved={saved}
          onSaved={()=>setSaved(true)} show={show}/>
        : <Card><p role="alert">This slot is no longer available. Choose another time.</p>
            <Link className="button" to={bookingUrl(clubId,{venue:venueId,date,category})}>Choose another time</Link></Card>
      : <>
        {!isForm && <>
          <div className="lead-calendar-heading">
            <h2>{formatBookingDate(date,{month:"long",year:"numeric"})}</h2>
            <label className="icon-button lead-calendar-picker">
              <CalendarDays size={18} aria-hidden="true"/>
              <input ref={calendar} aria-label="Choose booking date" type="date" value={date} min={min} max={lastDate}
                onChange={event=>chooseDate(event.target.value)}
                onClick={()=>{try {calendar.current?.showPicker?.();} catch { /* Native control handles the click. */ }}}/>
            </label>
          </div>
          <div ref={dates} className="dates booking-date-strip student-venue-dates" role="group" aria-label="Schedule dates (IST)">
            {page?.days?.map(day=><button type="button" key={day.date}
              className={"date-card"+(day.date===date?" selected":"")} aria-pressed={day.date===date}
              aria-label={formatBookingDate(day.date)+", "+dateLabels[day.status]} onClick={()=>chooseDate(day.date)}>
              <span>{formatBookingDate(day.date,{weekday:"short"})}</span><b>{Number(day.date.slice(-2))}</b>
              <small><i aria-hidden="true"/>{dateLabels[day.status]}</small>
            </button>)}
          </div>
          {workflowError && venue?.approvals.length ? <div className="lead-route-retry">
            <p role="alert">Couldn’t check the approval route.</p><Button className="secondary" onClick={()=>void reload()}>Try again</Button>
          </div> : null}
        </>}
        {!ready || !venue?.hours ? <Card>
          <p role="status">{page?.schedule===null ? "Schedule unavailable." : "Loading this venue’s schedule…"}</p>
          {!page && <div className="lead-booking-skeleton" aria-hidden="true"/>}
        </Card> : !isForm && <>
          <Card className="time-summary lead-time-summary">
            <label>Start<select aria-label="Start time" value={range?.start??""} disabled={!times.size}
              onChange={event=>chooseStart(Number(event.target.value))}>
              {!range && <option value="" disabled>Choose time</option>}
              {[...times.keys()].map(time=><option key={time} value={time}>{slotTime(time)}</option>)}
            </select></label>
            <label>End<select aria-label="End time" value={range?.end??""} disabled={!range} onChange={event=>{
              if (range) {setInspected("");setSelection({start:range.start,end:Number(event.target.value)});}
            }}>
              {range ? times.get(range.start)?.map(time=><option key={time} value={time}>{slotTime(time)}</option>)
                : <option value="">Choose time</option>}
            </select></label>
            <div><span className="muted">Duration</span><strong>{range ? durationText(range) : "—"}</strong></div>
          </Card>
          <div className="lead-schedule-legend" aria-label="Schedule key">
            {["Free","Held","Confirmed","Blocked","Selected"].map(label=><span key={label} data-state={label.toLowerCase()}>{label}</span>)}
          </div>
          <VenueTimeline page={page} hours={venue.hours} date={date} selection={range}
            picker={{starts:[...times.keys()],choose:chooseStart,inspect:setInspected}}/>
        </>}
      </>}
    {!isForm && actions && createPortal(<section className="lead-slot-action" aria-label="Selected slot">
      <div aria-live="polite">
        <strong>{formatBookingDate(date,{weekday:"short",day:"numeric",month:"short"})}
          {displayedRange && <> · {slotTime(displayedRange.start)} – {slotTime(displayedRange.end)} IST</>}</strong>
        <p className={availabilityIssue || approvalIssue ? "muted" : "lead-slot-available"}>
          {availabilityIssue || approvalIssue || "Available to request"}</p>
        {inspected && <p className="lead-inspected-slot">{inspected}</p>}
      </div>
      <Button className="full" disabled={!range || !!availabilityIssue || !!approvalIssue}
        onClick={continueToForm}>Continue to request</Button>
    </section>,actions)}
  </div>;
}

function LeadRequestForm({venue,date,period,clubId,clubName,saved,onSaved,show}: {
  venue:Venue;date:string;period:Period;clubId:string;clubName:string;saved:boolean;onSaved:()=>void;show:Show;
}) {
  const {view,error,reload}=useWorkflow();
  const [facultyId,setFacultyId]=useState("");
  const [failure,setFailure]=useState("");
  const [saving,setSaving]=useState(false);
  const lock=useRef(false);
  const approvalVenue=view?.venues.find(item=>item.id===venue.id);
  const reviewers=view?.reviewers??[];
  const coordinator=view?.clubCoordinators?.[clubId];
  const missing=approvalVenue && view ? missingBookingReviewers(reviewers,approvalVenue,clubId,view.actor.id,coordinator) : [];
  const facultyStep=approvalVenue?.steps.find(step=>step.role==="faculty");
  const faculty=approvalVenue && facultyStep && view ? bookingStepReviewers(reviewers,approvalVenue,clubId,facultyStep,view.actor.id,coordinator) : [];
  const selected=faculty.length===1 ? faculty[0] : faculty.find(person=>person.id===facultyId);
  return <>
    <Card><p>{formatBookingDate(date)} · {formatRange(period.start,period.end)} IST</p>
      <p>{durationText(period)} · {venue.capacity} seats</p><p>Organizing club · <strong>{clubName}</strong></p>
    </Card>
    {error && <Card><p role="alert">{error}</p><Button onClick={()=>void reload()}>Try again</Button></Card>}
    {!view && !error && <Card><p role="status">Loading the approval route…</p><div className="lead-booking-skeleton" aria-hidden="true"/></Card>}
    <form className="lead-request-form" onSubmit={async event=>{
      event.preventDefault();
      if (lock.current || saved || !selected || !approvalVenue || missing.length) return;
      const fields=new FormData(event.currentTarget);
      lock.current=true;
      setSaving(true);
      setFailure("");
      try {
        const receipt=await workflow.command({kind:"submit",key:crypto.randomUUID(),clubId,venueId:venue.id,
          date,...period,eventName:String(fields.get("eventName")).trim(),purpose:String(fields.get("purpose")).trim(),
          attendees:Number(fields.get("attendees")),facultyId:selected.id,recruit:false});
        onSaved();
        show({title:"Venue request submitted",sheet:true,
          body:<><p>Waiting on {selected.name} ({receipt.approvalLabels?.[receipt.step??0]??"Faculty"}).</p>
            {receipt.expiresAt && <p>Hold expires {ist(receipt.expiresAt)}.</p>}
            <Link className="button full" to={bookingUrl(clubId,{tab:"requests",request:receipt.id})} onClick={()=>show(null)}>View request</Link></>});
      } catch (err) {setFailure((err as Error).message);}
      finally {lock.current=false;setSaving(false);}
    }}>
      <Card className="lead-request-form">
        <label>Event name<input name="eventName" required minLength={3} maxLength={100}/></label>
        <label>Purpose<textarea name="purpose" required minLength={10} maxLength={600} rows={3}/></label>
        <label>Expected participants<input name="attendees" type="number" required min={1} max={venue.capacity}/></label>
        <label>Faculty coordinator<select aria-label="Faculty coordinator" value={selected?.id??""} onChange={event=>setFacultyId(event.target.value)} required>
          <option value="">Choose a faculty coordinator</option>
          {faculty.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}
        </select></label>
        {missing.length>0 && <p role="alert">{bookingRouteWarning(missing)}</p>}
        {approvalVenue && <><h2>Approval route</h2><ol>{approvalVenue.steps.map(step=>{
          const reviewer=step.role==="faculty" ? selected : bookingStepReviewers(reviewers,approvalVenue,clubId,step,view?.actor.id,coordinator)[0];
          return <li key={step.id}>{step.label}{reviewer ? " · "+reviewer.name : ""}</li>;
        })}</ol></>}
        {failure && <p role="alert">{failure}</p>}
        {saved ? <Link className="button full" to={bookingUrl(clubId,{tab:"requests"})}>View bookings</Link>
          : <Button className="full" disabled={!view || !approvalVenue || !!missing.length || saving} type="submit">
            {saving ? "Submitting…" : "Hold slot and request"}
          </Button>}
      </Card>
    </form>
  </>;
}

function LeadRequests({clubId,requestId}: {clubId:string;requestId:string|null}) {
  const {view,error,reload,run,busy}=useWorkflow();
  const [filter,setFilter]=useState<(typeof filters)[number]>("All");
  if (!view) return error ? <Card><p role="alert">{error}</p><Button onClick={()=>void reload()}>Try again</Button></Card>
    : <Card><p role="status">Loading bookings…</p><div className="lead-booking-skeleton" aria-hidden="true"/></Card>;
  const requests=view.requests.filter(item=>item.clubId===clubId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const request=requestId ? requests.find(item=>item.id===requestId) : undefined;
  if (requestId && !request) return <Card><h1>Request unavailable</h1><Link to={bookingUrl(clubId,{tab:"requests"})}>Back to my requests</Link></Card>;
  if (request) return <ApprovalTracker key={request.id} booking={request} venueName={view.venues.find(v=>v.id===request.venueId)?.name}
    cancel={async reason=>{await run({kind:"cancel",key:crypto.randomUUID(),id:request.id,expectedRevision:request.revision,reason});}}
    cancelAllowed={view.actor.role==="lead" && ["pending","confirmed"].includes(request.status)} error={error} busy={busy}/>;
  const matches=(b:WorkflowBooking,f:(typeof filters)[number])=>f==="All" ||
    (f==="History" ? !["pending","confirmed"].includes(b.status) : b.status===f.toLowerCase());
  return <div className="lead-request-list">
    <div className="lead-row"><h1>My requests</h1><Link className="button" to={bookingUrl(clubId)}>Book a venue</Link></div>
    <div className="lead-chips" role="group" aria-label="Request status">
      {filters.map(value=><button key={value} type="button" className={"chip"+(value===filter?" selected":"")}
        aria-pressed={value===filter} onClick={()=>setFilter(value)}>{value} {requests.filter(b=>matches(b,value)).length}</button>)}
    </div>
    {error && <Card><p role="alert">{error}</p><Button onClick={()=>void reload()}>Try again</Button></Card>}
    {!requests.some(b=>matches(b,filter)) && <Card><p>{filter==="All"?"No venue requests yet.":"No requests in this filter."}</p></Card>}
    {requests.filter(b=>matches(b,filter)).map(b=>{
      const step=b.chain[b.step], person=step ? b.reviewAssignments?.[step.id]?.name : undefined;
      const progress=b.status==="confirmed" ? "All approvals done" : b.status==="pending" ? "Step "+(b.step+1)+" of "+b.chain.length : "Review ended";
      return <Card key={b.id} className="lead-request-card">
        <h2>{b.eventName}</h2>
        <p className="muted">{[view.venues.find(v=>v.id===b.venueId)?.name, formatBookingDate(b.date), formatRange(b.start,b.end)+" IST"].filter(Boolean).join(" · ")}</p>
        <div className="lead-row"><Badge tone={b.status==="pending"?"amber":b.status==="confirmed"?"green":"red"}>
          {b.status==="pending" ? "Waiting on "+(person??step?.label??"assignment") : statusNames[b.status]}
        </Badge><span className="muted">{progress}</span></div>
        {b.chain.length>0 && <ChainProgress steps={b.chain.length} current={b.step} status={b.status}/>}
        {b.status==="pending" && <p className="muted">{deadline(b,view)}</p>}
        <Link className="button secondary full" to={bookingUrl(clubId,{tab:"requests",request:b.id})}>View chain and history</Link>
        {b.status==="confirmed" && b.eventDraftDeleted && <p className="muted">The linked draft was deleted. The booking is still confirmed.</p>}
        {b.status==="confirmed" && b.eventId && !b.eventDraftDeleted && <Link className="button full" to={"/club/posts/"+encodeURIComponent(b.eventId)+"/edit"}>Create event post</Link>}
      </Card>;
    })}
  </div>;
}

function ApprovalTracker({booking:b,venueName,cancel,cancelAllowed,error,busy}: {
  booking:WorkflowBooking;venueName?:string;cancel:(reason:string)=>Promise<void>;cancelAllowed:boolean;error:string;busy:boolean;
}) {
  const {view}=useWorkflow();
  const [reason,setReason]=useState("");
  const [confirm,setConfirm]=useState(false);
  const audit=view?.audit.filter(row=>row.requestId===b.id).sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt))??[];
  const terminal=audit.find(row=>["decline","cancel","expire","override"].includes(row.action));
  return <div className="lead-request-list">
    <Link className="text-button" to={bookingUrl(b.clubId,{tab:"requests"})}>Back to my requests</Link>
    <Card className="lead-request-card">
      <div className="lead-row"><h1>{b.eventName}</h1><Badge>{statusNames[b.status]}</Badge></div>
      <p>{[venueName,formatBookingDate(b.date),formatRange(b.start,b.end)+" IST"].filter(Boolean).join(" · ")}</p>
      <p className="muted">{b.clubName} · {b.attendees} participants · {durationText(b)}</p>
      <p>{b.purpose}</p>
      {b.status==="pending" && <p>Hold expires {ist(b.expiresAt)}.</p>}
    </Card>
    <Card className="lead-request-card">
      <h2>Approval tracker</h2>
      {b.chain.length===0 && <p>No approval chain was recorded for this request.</p>}
      <ol className="lead-approval-tracker">{b.chain.map((step,index)=>{
        const decision=audit.find(row=>row.role===step.role && ["approve","decline","requested by"].includes(row.action));
        const stopped=index===b.step && b.status!=="pending" && b.status!=="confirmed";
        const status=decision?.action==="decline" ? "Rejected" : decision || b.status==="confirmed" || index<b.step ? "Approved"
          : index===b.step && b.status==="pending" ? "Awaiting approval" : stopped ? statusNames[b.status] : "Not yet reached";
        const note=decision ?? (stopped ? terminal : undefined);
        return <li key={step.id} data-state={status}>
          <div className="lead-row"><h3>{step.label}</h3><Badge tone={status==="Approved"?"green":status==="Awaiting approval"?"amber":"neutral"}>{status}</Badge></div>
          <p>{decision?.actorName ?? b.reviewAssignments?.[step.id]?.name ?? (index===b.step ? view?.reviewers.find(person=>person.id===b.assignedReviewer)?.name : undefined) ?? "Scoped approval team"}</p>
          {note && <><p className="muted"><time dateTime={note.occurredAt}>{ist(note.occurredAt)}</time></p><p>{note.reason}</p></>}
        </li>;
      })}</ol>
      {terminal && b.step>=b.chain.length && <p>{statusNames[b.status]} · {ist(terminal.occurredAt)} · {terminal.reason}</p>}
      {b.status==="confirmed" && b.eventDraftDeleted && <p className="muted">The linked draft was deleted. The booking is still confirmed.</p>}
      {b.status==="confirmed" && b.eventId && !b.eventDraftDeleted && <Link className="button full" to={"/club/posts/"+encodeURIComponent(b.eventId)+"/edit"}>Create event post</Link>}
    </Card>
    {error && <Card><p role="alert">{error}</p></Card>}
    {cancelAllowed && <Card className="lead-request-form">
      {confirm ? <form className="lead-request-form" onSubmit={event=>{event.preventDefault();void cancel(reason);}}>
        <label>Cancellation reason<textarea value={reason} maxLength={600} onChange={event=>setReason(event.target.value)}/></label>
        <Button type="submit" className="secondary" disabled={busy}>Confirm cancellation</Button>
        <Button type="button" onClick={()=>setConfirm(false)}>Keep request</Button>
      </form> : <Button className="secondary" onClick={()=>setConfirm(true)}>Cancel booking request</Button>}
    </Card>}
  </div>;
}
