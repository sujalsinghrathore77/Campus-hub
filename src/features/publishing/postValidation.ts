import type { CommunityState, PostInput } from "../../data/models";
import { validPostInput } from "../../services/persistence/validation";
import { acceptsRegistrations, eventInstant } from "../events/eventQueries";
export function validatePostInput(
  input: PostInput,
  state: CommunityState,
  publishing: boolean,
  now: number,
  linkedBooking = false,
): string[] {
  if (!validPostInput(input))
    return [
      "Check the post fields: a value has an invalid type. Your saved post was not changed.",
    ];
  const errors: string[] = [];
  if (!input.title.trim() || input.title.trim() === "Untitled event")
    errors.push("Add an event title.");
  const limits: [string, string, number][] = [
    ["Title", input.title, 120],
    ["Caption", input.caption, 240],
    ["Description", input.description, 5000],
    ["Eligibility", input.eligibility, 500],
    ["Entry rules", input.entryRules, 500],
    ["Contact", input.contact, 300],
    ["Alt text", input.posterAlt, 300],
    ["Venue", input.venueName, 160],
    ["Volunteer role", input.volunteerRole, 100],
  ];
  limits.forEach(([name, value, max]) => {
    if (value.length > max)
      errors.push(`${name} must be ${max} characters or fewer.`);
  });
  if (
    input.capacity !== null &&
    (!Number.isInteger(input.capacity) ||
      input.capacity < 1 ||
      input.capacity > 100000)
  )
    errors.push("Capacity must be a whole number from 1 to 100,000.");
  if (
    !["free", "paid"].includes(input.pricing) ||
    !["all-students", "year-1", "club-members"].includes(
      input.eligibilityRule,
    ) ||
    !["tbc", "external", "booking"].includes(input.venueMode)
  )
    errors.push("Choose valid entry and venue options.");
  if (!publishing)
    return errors.filter((e) => !e.startsWith("Add an event title"));
  if (
    !input.category.trim() ||
    !input.caption.trim() ||
    !input.description.trim()
  )
    errors.push("Add a category, caption and full description.");
  const start = eventInstant(input.eventDate, input.startTime);
  const end = eventInstant(input.eventDate, input.endTime || "23:59");
  if (
    !input.eventDate ||
    !input.startTime ||
    !Number.isFinite(start) ||
    start <= now
  )
    errors.push(
      "Choose a future event date and start time. Historical samples stay in preview.",
    );
  if (input.endTime && (!Number.isFinite(end) || end <= start))
    errors.push("The event end must be after its start on the same day.");
  const open = Date.parse(input.registrationOpensAt);
  const close = Date.parse(input.registrationClosesAt);
  if (
    !Number.isFinite(open) ||
    !Number.isFinite(close) ||
    close <= open ||
    close > start ||
    close <= now
  )
    errors.push(
      "Set registration opening and closing times, closing after opening and no later than the event start.",
    );
  if (
    !input.eligibility.trim() ||
    !input.entryRules.trim() ||
    !input.contact.trim()
  )
    errors.push("Add eligibility, entry rules and organiser help information.");
  if (input.pricing === "paid" && (!input.fee.trim() || input.fee.length > 80))
    errors.push(
      "Add a fee label (up to 80 characters); payments are not processed here.",
    );
  if (
    input.posterSample &&
    !/demo|sample|historical/i.test(`${input.title} ${input.caption}`)
  )
    errors.push(
      "Historical sample artwork may be published only in a clearly labelled demo or historical post.",
    );
  if (input.posterId && !input.posterAlt.trim())
    errors.push("Add descriptive alt text for your poster.");
  if (input.venueMode === "external" && !input.venueName.trim())
    errors.push(
      "Name the off-campus or online venue, or choose Venue to be confirmed.",
    );
  if (
    input.venueMode === "external" &&
    /auditorium|seminar|library|campus|block\s|lab|sports ground|indoor court/i.test(
      input.venueName,
    )
  )
    errors.push(
      "Campus spaces must be linked to an approved booking or shown as Venue to be confirmed.",
    );
  if (input.venueMode === "booking" && !linkedBooking)
    errors.push(
      "Campus booking approval is pending in this demo. Choose Venue to be confirmed to publish without a confirmed venue.",
    );
  if (
    input.volunteerRole.trim() &&
    (!input.volunteerPlaces ||
      !Number.isInteger(input.volunteerPlaces) ||
      input.volunteerPlaces < 1 ||
      !input.volunteerHours ||
      input.volunteerHours <= 0)
  )
    errors.push(
      "Add valid volunteer places and hours, or remove the optional volunteer role.",
    );
  void state;
  return errors;
}

export type PostIssue = {field: keyof PostInput; message: string};

/** Shared post forms and the Worker use the same publish rules. */
export function sharedPostIssues(input: PostInput, now: number, linkedBooking: boolean): PostIssue[] {
  if (!validPostInput(input)) return [{field:"title",message:"Check the post fields. A value has an invalid type."}];
  const issues: PostIssue[] = [];
  const add = (field: keyof PostInput, message: string) => issues.push({field,message});
  const announcement = input.postKind === "announcement";
  if (!input.title.trim() || input.title.trim() === "Untitled event") add("title","Enter a title.");
  if (!input.description.trim()) add("description","Enter a description.");
  if (!announcement && !input.caption.trim()) add("caption","Enter a short caption.");
  if (!input.category.trim()) add("category","Choose a category.");
  if (acceptsRegistrations(input)) issues.push(...registrationIssues(input,now,linkedBooking,!announcement));
  else {
    const start=input.startTime ? eventInstant(input.eventDate,input.startTime) : NaN;
    if ((input.eventDate || input.startTime || input.endTime) && !Number.isFinite(eventInstant(input.eventDate,"00:00")))
      add("eventDate","Choose a valid date.");
    if ((input.startTime || input.endTime) && !Number.isFinite(start)) add("startTime","Choose a valid start time.");
    if (input.endTime && !(eventInstant(input.eventDate,input.endTime)>start)) add("endTime","End time must be after the start time on the same day.");
    issues.push(...registrationVenueIssues(input,false));
  }
  if (input.posterId && !input.posterAlt.trim()) add("posterAlt","Describe the poster for students who cannot see it.");
  if (input.posterSample) add("posterAlt","Remove the historical sample poster before publishing.");
  return issues;
}

export const registrationFields = ["eventDate","startTime","endTime","venueMode","venueName","eligibilityRule",
  "eligibility","entryRules","contact","pricing","fee","registrationOpensAt","registrationClosesAt","capacity","waitlistEnabled"] as const;
export type RegistrationSettings = Pick<PostInput,(typeof registrationFields)[number]>;
export function registrationSettings(input: PostInput): RegistrationSettings {
  return Object.fromEntries(registrationFields.map(field=>[field,input[field]])) as RegistrationSettings;
}
function registrationVenueIssues(input: RegistrationSettings, linkedBooking: boolean): PostIssue[] {
  if (input.venueMode === "external" && (!input.venueName.trim() ||
      /auditorium|seminar|library|campus|block\s|lab|sports ground|indoor court/i.test(input.venueName)))
    return [{field:"venueName",message:"Enter an off-campus or online venue. Campus spaces require an approved booking."}];
  if (!["tbc","external","booking"].includes(input.venueMode) || (input.venueMode==="booking" && !linkedBooking))
    return [{field:"venueMode",message:"Open the editor from an approved booking or choose another venue option."}];
  return [];
}
export function registrationIssues(input: RegistrationSettings,now:number,linkedBooking:boolean,requireCopy=false): PostIssue[] {
  const issues:PostIssue[]=[];
  const add=(field: keyof RegistrationSettings,message:string)=>issues.push({field,message});
  const start=input.startTime ? eventInstant(input.eventDate,input.startTime) : NaN;
  if (!Number.isFinite(eventInstant(input.eventDate,"00:00"))) add("eventDate","Choose a valid date.");
  if (!(start>now)) add("startTime","Choose a future date and start time.");
  if (input.endTime && !(eventInstant(input.eventDate,input.endTime)>start))
    add("endTime","End time must be after the start time on the same day.");
  if (!["all-students","year-1","club-members"].includes(input.eligibilityRule)) add("eligibilityRule","Choose who can register.");
  if (requireCopy && !input.eligibility.trim()) add("eligibility","Describe who can register or use the selected eligibility rule.");
  if (requireCopy && !input.entryRules.trim()) add("entryRules","Enter entry rules or choose No additional entry rules.");
  if (requireCopy && !input.contact.trim()) add("contact","Tell students how to get help from the organiser.");
  if (!["free","paid"].includes(input.pricing)) add("pricing","Choose free or paid entry.");
  if (input.pricing==="paid" && (!input.fee.trim() || input.fee.length>80)) add("fee","Enter a fee label of up to 80 characters.");
  const opens=Date.parse(input.registrationOpensAt),closes=Date.parse(input.registrationClosesAt);
  if (!Number.isFinite(opens)) add("registrationOpensAt","Choose when registration opens.");
  if (!(closes>now && closes>opens && closes<=start))
    add("registrationClosesAt","Choose a future closing time after registration opens and no later than the event start.");
  if (input.capacity!==null && (!Number.isInteger(input.capacity) || input.capacity<1 || input.capacity>100000))
    add("capacity","Capacity must be a whole number from 1 to 100,000.");
  for (const [field,max] of [["eligibility",500],["entryRules",500],["contact",300],["venueName",160]] as const)
    if (input[field].length>max) add(field,"Use "+max+" characters or fewer.");
  return [...issues,...registrationVenueIssues(input,linkedBooking)];
}
