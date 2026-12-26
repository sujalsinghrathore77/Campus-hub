import { ChevronLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Badge, Button, Card, Chips } from "../../components/ui";
import { subscribeBookingRefresh } from "../../app/bookingSubscriptions";
import { readScope, request, serverNow, session } from "../../services/shared/runtime";
import { useScreenRead } from "../../services/shared/useScreenRead";
import { overlaps } from "../../services/workflow/engine";
import type { studentVenues } from "../../../server/services/studentVenues";
import { calendarDates, dateError, formatBookingDate, todayIST } from "./bookingCalendar";
import { formatTime } from "./bookingService";

export type VenuePage = Awaited<ReturnType<typeof studentVenues>>;
type Page = VenuePage;
export type Venue = Page["items"][number];
type Status = Venue["status"];
export const categories = ["Halls", "Sports", "Labs"] as const;
const venueTime = (minutes: number) => minutes === 1440 ? "Midnight" : formatTime(minutes/60);
export const venueSummary = (venue: Venue) => [venue.capacity ? venue.capacity+" seats" : "",venue.location].filter(Boolean).join(" · ");
export const dateLabels: Record<Status["kind"],string> = {
  free:"free", later:"partly", partly:"partly", held:"held", booked:"busy",
  blocked:"blocked", closed:"closed", unknown:"check",
};

export function isStudentVenueView() {
  return !session?.bookingRole &&
    !session?.memberships.some(member => member.userId === session?.user.id && member.role === "lead");
}

export function useVenues(path: string, readAll = false) {
  const cacheCatalog=readAll && new URLSearchParams(path.split("?")[1]).has("leadClub");
  const read=useCallback(async (signal:AbortSignal)=>{
    const result=await request<Page>(path,undefined,false,signal);
    let cursor=result.next;
    while (readAll && cursor) {
      const next:Page=await request<Page>(path+"&cursor="+encodeURIComponent(cursor),undefined,false,signal);
      result.items.push(...next.items);
      cursor=next.next;
    }
    return result;
  },[path,readAll]);
  const catalog=useScreenRead(cacheCatalog ? readScope() : "",path,read,"campusevent:booking-write");
  const [page,setPage] = useState<Page|null>(null);
  const [error,setError] = useState("");
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    if(cacheCatalog) return;
    let active = true;
    let running = false;
    const controller=new AbortController();
    async function load() {
      if (running || document.visibilityState === "hidden") return;
      running = true;
      try {
        const result = await read(controller.signal);
        if (active) {
          setPage(result);
          setError("");
        }
      } catch (failure) {
        if (active) {
          setPage(null);
          setError((failure as Error).message);
        }
      } finally {
        running = false;
      }
    }
    void load();
    const unsubscribe = subscribeBookingRefresh(window,load);
    window.addEventListener("focus",load);
    window.addEventListener("campusevent:workflow-change",load);
    window.addEventListener("campusevent:booking-write",load);
    document.addEventListener("visibilitychange",load);
    return () => {
      active = false;
      controller.abort();
      unsubscribe();
      window.removeEventListener("focus",load);
      window.removeEventListener("campusevent:workflow-change",load);
      window.removeEventListener("campusevent:booking-write",load);
      document.removeEventListener("visibilitychange",load);
    };
  }, [cacheCatalog,read,retry]);
  if(cacheCatalog) return {page:catalog.value??null,error:catalog.error,retry:catalog.refresh};
  return {page,error,retry:()=>{setError("");setRetry(value=>value+1);}};
}

function availabilityBadge(status: Status, featured = false) {
  const minute = status.minute;
  const labels: Record<Status["kind"],string> = {
    free:"Free now", later:minute === undefined ? "Partly occupied" : "Free after "+venueTime(minute),
    held:"Held", partly:"Partly occupied", booked:"Booked today", blocked:"Blocked",
    closed:"Closed", unknown:"Schedule unavailable",
  };
  const tone = status.kind === "free" || status.kind === "later" ? (featured ? "dark-lime" : "green")
    : status.kind === "held" || status.kind === "partly" ? "amber"
    : status.kind === "booked" || status.kind === "blocked" ? "red" : "neutral";
  return <Badge tone={tone}>{labels[status.kind]}</Badge>;
}

function venuePath(venue: Venue) {
  return "/book/"+encodeURIComponent(venue.id)+"/slot";
}

export function VenueCards({category,leadClub,venueLink=venuePath}: {
  category: typeof categories[number]; leadClub?:string; venueLink?:(venue:Venue)=>string;
}) {
  const params=new URLSearchParams({category,...(leadClub?{leadClub}:{})});
  const {page,error,retry} = useVenues("/api/venues?"+params,true);
  if (error) return <div className="empty-state"><p role="alert">{error}</p><Button onClick={retry}>Try again</Button></div>;
  if (!page) return <p className="empty-state muted" role="status">Loading venues…</p>;
  const venues = page.items.filter(venue=>!venue.comingSoon);
  const upcoming = page.items.filter(venue=>venue.comingSoon);
  const featured = category==="Halls" ?
    venues.find(venue=>venue.featured) ?? venues.find(venue=>/\bauditorium\b/i.test(venue.name)) ?? venues[0]
    : undefined;
  const cards = venues.filter(venue=>venue!==featured);
  if (!venues.length && !upcoming.length)
    return <p className="empty-state muted">No {category==="Halls" ? "halls" : category==="Sports" ? "sports facilities" : "labs"} are configured {leadClub ? "yet." : "for students yet."}</p>;
  return <>
    {featured && <Link className="venue-feature plain" to={venueLink(featured)}>
      <span className="feature-art" aria-hidden="true" />
      <div className="feature-content">
        {availabilityBadge(featured.status,true)}
        <h2>{featured.name}</h2>
        <p>{[featured.approvals.join(", then "),featured.capacity ? featured.capacity+" seats" : ""].filter(Boolean).join(" · ")}</p>
      </div>
    </Link>}
    {cards.length>0 && <>
      <h2 className="section-label">{category==="Halls" ? "Seminar and conference halls" : category==="Sports" ? "Sports facilities" : "Labs and workspaces"}</h2>
      <div className="venue-grid">
        {cards.map(venue=><Link className="card venue-card" key={venue.id} to={venueLink(venue)}>
          <h3>{venue.name}</h3>
          {venue.capacity ? <p className="muted">{venue.capacity} seats</p> : null}
          {availabilityBadge(venue.status)}
        </Link>)}
      </div>
    </>}
    {upcoming.length>0 && <>
      <h2 className="section-label coming-title">Coming soon</h2>
      <div className="coming-chips">{upcoming.map(venue=><span className="chip" key={venue.id}>{venue.name}</span>)}</div>
    </>}
  </>;
}

function VenueList() {
  const [search,setSearch] = useSearchParams();
  const category = categories.find(value=>value===search.get("category")) ?? "Halls";
  return <div className="book-screen student-venues">
    <header className="section-header"><p className="muted">Book a space</p><h1>Venues and facilities</h1></header>
    <Chips label="Venue categories" values={categories} selected={category}
      onSelect={value=>setSearch(value==="Halls" ? {} : {category:value},{replace:true})}/>
    <VenueCards key={category} category={category}/>
  </div>;
}

function VenueSchedule({venueId}: {venueId:string}) {
  const [search,setSearch] = useSearchParams();
  const now = serverNow();
  const requested = search.get("date") ?? "";
  const date = dateError(requested,now) ? todayIST(now) : requested;
  const {page,error,retry} = useVenues("/api/venues?"+new URLSearchParams({venueId,date}));
  const venue = page?.items[0];
  const days = page?.days ?? calendarDates(now).map(value=>({date:value,status:"unknown" as const}));
  const loaded = page?.schedule?.date === date;
  const hours = venue?.hours;
  const approvalCount = venue?.approvals.length ?? 0;
  const category = venue?.category === "Equipment" ? "Labs" : venue?.category;
  const back = category && category !== "Halls" ? "/book?category="+encodeURIComponent(category) : "/book";
  useEffect(() => {
    document.querySelector(".student-venue-dates [aria-pressed='true']")
      ?.scrollIntoView({inline:"nearest",block:"nearest"});
  }, [date]);

  return <div className="slot-screen student-venues">
    <header className="slot-header">
      <Link className="icon-button" to={back} aria-label="Back to Book a space"><ChevronLeft size={20}/></Link>
      <div><h1>{venue?.name ?? "Venue schedule"}</h1>{venue && <p className="muted">{venueSummary(venue)}</p>}</div>
      {approvalCount>0 && <Badge>{approvalCount} {approvalCount===1 ? "approval" : "approvals"}</Badge>}
    </header>
    <div className="dates booking-date-strip student-venue-dates" role="group" aria-label="Schedule dates (IST)">
      {days.map(day=><button key={day.date} data-date={day.date}
        className={"date-card"+(day.date===date ? " selected" : "")}
        aria-label={formatBookingDate(day.date)+", "+(day.status==="unknown" ? "availability unavailable" : dateLabels[day.status])}
        aria-pressed={day.date===date} onClick={()=>setSearch({date:day.date},{replace:true})}>
        <span>{formatBookingDate(day.date,{weekday:"short"})}</span>
        <b>{Number(day.date.slice(-2))}</b>
        <small><i aria-hidden="true"/>{dateLabels[day.status]}</small>
      </button>)}
    </div>
    {error ? <Card className="availability-state"><p role="alert">{error}</p><Button onClick={retry}>Retry availability</Button></Card>
      : page?.schedule===null ? <Card className="availability-state"><p role="status">Schedule unavailable.</p></Card>
      : !loaded || !hours ? <Card className="availability-state"><p role="status">Loading this venue’s schedule…</p></Card>
      : <VenueTimeline page={page} hours={hours} date={date}/>}
  </div>;
}

export function VenueTimeline({page,hours,date,selection,picker}: {
  page:Page; hours:NonNullable<Venue["hours"]>; date:string; selection?:{start:number;end:number};
  picker?:{starts:number[]; choose:(start:number)=>void; inspect:(description:string)=>void};
}) {
  const blocks = page.schedule?.blocks ?? [];
  const heightPerHour = picker ? 48 : 28;
  const opening = hours.opens/60, closing = hours.closes/60;
  const offset = (hour:number) => (hour-opening)*heightPerHour;
  const selectionHeight=selection ? Math.max(1,(selection.end-selection.start)*heightPerHour-2) : 0;
  const ticks = [opening,...Array.from({length:Math.max(0,Math.ceil(closing)-Math.floor(opening)-1)},
    (_,index)=>Math.floor(opening)+index+1),closing];
  return <Card className={"timetable student-venue-timeline"+(picker?" lead-slot-timeline":"")}>
    <div className="time-labels" aria-hidden="true">
      {ticks.map(hour=><span key={hour} style={{top:offset(hour)}}>{venueTime(hour*60)}</span>)}
    </div>
    <div className="schedule-track" style={{height:offset(closing)+28}}
      role="group" aria-label={`Schedule for ${formatBookingDate(date)}, ${venueTime(hours.opens)} to ${venueTime(hours.closes)} IST`}>
      {ticks.map(hour=><span key={hour} className="student-venue-hour" style={{top:offset(hour)}} aria-hidden="true"/>)}
      {picker?.starts.map(start=>{
        const time=venueTime(Math.round(start*60));
        return <button key={start} type="button" className="lead-free-slot" style={{top:offset(start),height:hours.increment/60*heightPerHour}}
          aria-label={`Start at ${time} IST`} aria-pressed={selection?.start===start} onClick={()=>picker.choose(start)}/>;
      })}
      {blocks.map((block,index)=>{
        const event = block.kind==="booked" ? page.events?.find(item=>
          Math.max(item.start,hours.opens)===Math.round(block.start*60) &&
          Math.min(item.end,hours.closes)===Math.round(block.end*60)) : undefined;
        const range = venueTime(Math.round(block.start*60))+" – "+venueTime(Math.round(block.end*60));
        const status=block.kind==="blocked" ? "Blocked" : block.kind==="held" ? "Held" : picker ? "Confirmed" : "Booked";
        const label = event?.name ?? (block.event ? status+" · "+block.event : status);
        const club = event?.club ?? block.club;
        const shared = blocks.some(other=>(block.kind==="blocked")!==(other.kind==="blocked") && overlaps(block,other));
        const style = {top:offset(block.start),height:Math.max(1,(block.end-block.start)*heightPerHour-2),
          left:shared && block.kind!=="blocked" ? "50%" : undefined,
          right:shared && block.kind==="blocked" ? "50%" : undefined};
        const description = [label,club,range+" IST"].filter(Boolean).join(" · ");
        if (picker) return <button key={index} type="button" className={`schedule-block ${block.kind}`}
          style={style} title={description} aria-label={description} onClick={()=>picker.inspect(description)}>
          {style.height>=36 && <><b>{label}{club && " · "+club}</b><span>{range}</span></>}
        </button>;
        return <div key={index} className={`schedule-block ${block.kind}`} style={style} title={description}>
          {event ? <Link to={"/events/"+encodeURIComponent(event.id)} aria-label={description}><b>{label}</b></Link>
            : <b>{label}</b>}
          {club && <span> · {club}</span>}
          <br/>{range}
        </div>;
      })}
      {selection && <div className="schedule-block selection" aria-hidden={picker ? true : undefined}
        style={{top:offset(selection.start),height:selectionHeight}}>
        {(!picker || selection.end-selection.start>1) &&
          <><b>Selected</b><br/>{venueTime(selection.start*60)} – {venueTime(selection.end*60)}</>}
      </div>}
    </div>
  </Card>;
}

export function StudentVenues() {
  const {venueId} = useParams();
  return venueId ? <VenueSchedule key={venueId} venueId={venueId}/> : <VenueList/>;
}
