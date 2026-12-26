import type { Account, Database } from "../types";
import { assert } from "../http/errors";
import { studentVisibleVenue, venueOccupancy } from "./bookings";
import { addDays, bookingWindow, calendarDates, currentHourIST, dateError } from "../../src/features/bookings/bookingCalendar";
import { overlaps } from "../../src/services/workflow/engine";

const PAGE_SIZE = 20;
const OCCUPANCY_LIMIT = 1200;
type Occupancy = Awaited<ReturnType<typeof venueOccupancy>>[number];
type Hours = {opens:number;closes:number;increment:number};
type Rules = {advance:number; minimum:number; maximum:number};
const approvalNames: Record<string,string> = {faculty:"Faculty",hod:"HOD","resource-admin":"Admin"};
type PublicEvent = {id:string;name:string;club:string;date:string;start:number;end:number};
type Status = {kind:"free"|"later"|"held"|"partly"|"booked"|"blocked"|"closed"|"unknown"; minute?:number};

function withinHours(blocks: Occupancy[], hours: Hours) {
  return blocks.flatMap(block => {
    const start = Math.max(block.start,hours.opens), end = Math.min(block.end,hours.closes);
    return start < end ? [{...block,start,end}] : [];
  });
}

function statusFor(
  hours: Hours | null, rules: Rules, blocks: Occupancy[], date: string, now: number, today: string, current: boolean,
): Status {
  if (!hours || rules.minimum <= 0 || rules.maximum < rules.minimum || rules.advance < 0)
    return {kind:"unknown"};
  const minute = current || date===today ? currentHourIST(now)*60 : 0;
  if (date === today && minute >= hours.closes) return {kind:"closed"};
  const occupied = withinHours(blocks,hours);
  const duration = Math.ceil(rules.minimum/hours.increment)*hours.increment;
  const midnight = Date.parse(date+"T00:00:00+05:30");
  const earliest = (now-midnight)/60_000 + rules.advance;
  let first: number | undefined;
  const firstAligned = hours.opens + Math.max(0,Math.ceil((earliest-hours.opens)/hours.increment))*hours.increment;
  for (let start = firstAligned; start+duration <= hours.closes && duration <= rules.maximum; start+=hours.increment) {
    if (!occupied.some(block=>overlaps(block,{start,end:start+duration}))) {
      first = start;
      break;
    }
  }
  if (current) {
    const active = occupied.filter(block=>block.start<=minute && minute<block.end);
    if (active.some(block=>block.kind==="blocked")) return {kind:"blocked"};
    if (active.some(block=>block.kind==="held")) return {kind:"held",minute:first};
    if (active.some(block=>block.kind==="booked"))
      return first === undefined ? {kind:"booked"} : {kind:"later",minute:first};
    if (minute < hours.opens) return first === undefined ? {kind:"closed"} : {kind:"later",minute:first};
    if (first !== undefined) {
      const futureConflict = occupied.some(block=>overlaps(block,{start:minute,end:minute+duration}));
      if (first !== firstAligned || futureConflict || rules.advance > 0) return {kind:"later",minute:first};
      return {kind:"free"};
    }
    return {kind:occupied.some(block=>block.end>minute) ? "partly" : "closed"};
  }
  if (first !== undefined) return {kind:occupied.length ? "partly" : "free"};
  if (occupied.some(block=>block.kind==="blocked")) return {kind:"blocked"};
  if (occupied.some(block=>block.kind==="held")) return {kind:"held"};
  return {kind:occupied.length ? "booked" : "closed"};
}

const publishedBookingEvents = `FROM booking_requests b JOIN events e ON e.college_id=b.college_id
  AND e.club_id=json_extract(b.data,'$.clubId') AND json_extract(e.data,'$.details.linkedBookingId')=b.id
  JOIN clubs c ON c.college_id=e.college_id AND c.id=e.club_id
  WHERE b.college_id=? AND b.venue_id=? AND b.status='confirmed'
    AND e.status='published' AND COALESCE(json_extract(e.data,'$.details.venueState'),'')<>'changed'`;

export async function studentVenues(db: Database, account: Account, params: URLSearchParams) {
  const leadClub = params.get("leadClub") ?? "";
  if (leadClub) {
    assert(leadClub.length<=160,400,"VALIDATION","Invalid club.");
    assert(await db.prepare(`SELECT 1 FROM club_memberships m
      JOIN clubs c ON c.college_id=m.college_id AND c.id=m.club_id
      LEFT JOIN admin_club_state s ON s.college_id=c.college_id AND s.club_id=c.id
      WHERE m.college_id=? AND m.user_id=? AND m.club_id=? AND m.role='lead'
        AND COALESCE(s.state,'pending') NOT IN ('archived','suspended')`)
      .bind(account.collegeId,account.id,leadClub).first(),403,"PERMISSION","Choose a club you lead.");
  }
  const id = params.get("venueId") ?? "", cursor = params.get("cursor") ?? "";
  const category = params.get("category") ?? "";
  assert(id.length <= 160 && cursor.length <= 160 && category.length <= 40,400,"VALIDATION","Invalid venue filter.");
  const now = Date.now(), {min:today,max} = bookingWindow(now);
  const date = params.get("date") || today;
  if (id) {
    const issue = dateError(date,now);
    assert(!issue,400,"BOOKING_WINDOW",issue || "");
  }
  const rows = (await db.prepare(`SELECT v.id,v.name,v.data,v.opens_minutes opens,
    v.closes_minutes closes,v.increment_minutes increment,w.steps,
    COALESCE(r.advance_minutes,0) advance,COALESCE(r.minimum_minutes,30) minimum,
    COALESCE(r.maximum_minutes,1440) maximum,json_extract(p.data,'$.maximumRequestMinutes') college_maximum,json_extract(p.data,'$.horizonDays') college_horizon
    FROM venue_resources v LEFT JOIN admin_resources r ON r.college_id=v.college_id AND r.venue_id=v.id
    LEFT JOIN workflow_chains w ON w.college_id=v.college_id AND w.venue_id=v.id
    LEFT JOIN admin_college_profile p ON p.college_id=v.college_id
    WHERE v.college_id=? AND COALESCE(r.archived,0)=0 AND (${leadClub
      ? "COALESCE(CAST(json_extract(v.data,'$.approved') AS TEXT),'1') NOT IN ('0','false')"
      : studentVisibleVenue})
      AND v.id>? AND (?='' OR v.id=?) AND (?='' OR json_extract(v.data,'$.category')=? OR (?='Labs' AND json_extract(v.data,'$.category')='Equipment'))
    ORDER BY v.id LIMIT ?`)
    .bind(account.collegeId,id ? "" : cursor,id,id,id ? "" : category,id ? "" : category,id ? "" : category,id ? 1 : PAGE_SIZE+1)
    .all<{id:string; name:string; data:string; opens:number; closes:number; increment:number;
      steps:string|null; advance:number; minimum:number; maximum:number; college_maximum:number|string|null;college_horizon:number|null}>()).results;
  if (id) assert(rows.length,404,"VENUE_NOT_FOUND","This venue is not available to your college.");
  const listed = rows.slice(0,PAGE_SIZE);
  const occupancy = await venueOccupancy(db,account.collegeId,listed.map(row=>row.id),today,id ? max : today,now,OCCUPANCY_LIMIT,true);
  const complete = occupancy.length <= OCCUPANCY_LIMIT;
  const items = listed.map(row => {
    const data = JSON.parse(row.data);
    const hours = [row.opens,row.closes,row.increment].every(Number.isInteger) &&
      row.opens >= 0 && row.closes <= 1440 && row.closes > row.opens && row.increment > 0
      ? {opens:row.opens,closes:row.closes,increment:row.increment} : null;
    const rules = {advance:row.advance,minimum:row.minimum,maximum:Math.min(row.maximum,Number(row.college_maximum ?? 1440))};
    const approvals = leadClub && row.steps ? (JSON.parse(row.steps) as {label:string}[]).map(step=>step.label) : row.steps ? (JSON.parse(row.steps) as {role:string}[]).flatMap(step=>approvalNames[step.role] ? [approvalNames[step.role]] : []) : [];
    const status: Status = complete && !data.comingSoon ? statusFor(hours,rules,occupancy.filter(block=>block.venueId===row.id && block.date===today),today,now,today,true) : {kind:"unknown"};
    return {id:row.id,name:row.name,category:data.category as string,capacity:data.capacity as number|undefined,
      location:data.location as string|undefined,featured:data.featured===true,
      comingSoon:data.comingSoon===true || Boolean(leadClub && data.category==="Sports"),hours,rules,approvals,status};
  });
  if (!id) return {items,next:rows.length>PAGE_SIZE ? items.at(-1)!.id : null};

  const venue = items[0];
  const hours = venue.comingSoon ? null : venue.hours;
  const limit = 400;
  const selected = complete ? occupancy.filter(block=>block.date===date)
    : await venueOccupancy(db,account.collegeId,[id],date,date,now,limit,true);
  const lastLeadDate=leadClub ? addDays(today,Math.min(90,rows[0].college_horizon??90)) : max;
  const days = calendarDates(now).filter(day=>day<=lastLeadDate).map(day => ({
    date:day,status:complete ? statusFor(hours,venue.rules,occupancy.filter(block=>block.date===day),day,now,today,false).kind
      : day === date && selected.length <= limit
        ? statusFor(hours,venue.rules,selected,day,now,today,false).kind : "unknown",
  }));
  if (!hours || selected.length>limit)
    return {items,next:null,days,schedule:null,events:[]};
  const events = (await db.prepare(`SELECT e.id,json_extract(e.data,'$.title') name,c.name club,
    b.id AS "bookingId",b.date,b.start_minutes start,b.end_minutes end ${publishedBookingEvents} AND b.date=?
    ORDER BY b.start_minutes,e.id LIMIT ?`).bind(account.collegeId,id,date,limit+1).all<PublicEvent & {bookingId:string}>()).results;
  const scopedBookings = leadClub ? (await db.prepare(`SELECT b.id,c.name club,json_extract(b.data,'$.eventName') event
    FROM booking_requests b JOIN clubs c ON c.college_id=b.college_id AND c.id=json_extract(b.data,'$.clubId')
    WHERE b.college_id=? AND b.venue_id=? AND b.date=? AND c.id=?
      AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>?)) LIMIT ?`)
    .bind(account.collegeId,id,date,leadClub,new Date(now).toISOString(),limit)
    .all<{id:string;club:string;event:string}>()).results : [];
  const permitted = new Map(scopedBookings.map(booking=>[booking.id,booking]));
  const blocks = withinHours(selected,hours).map(({id,start,end,kind})=>{
    const detail=permitted.get(id);
    return {start:start/60,end:end/60,kind,label:"Occupied",
      ...(detail ? {club:detail.club,event:detail.event} : {})};
  });
  // Keep public events tied to the same approved period returned on this timeline.
  const approved = new Set(selected.filter(block=>block.kind==="booked").map(block=>block.id));
  const publicEvents = events.filter(event=>approved.has(event.bookingId))
    .map(({id,name,club,date,start,end})=>({id,name,club,date,start,end}));
  return {items,next:null,days,schedule:{date,blocks},events:publicEvents};
}
