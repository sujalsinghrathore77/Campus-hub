import { sharedMode } from "../../services/shared/runtime";
import { Badge, Button, Card } from "../../components/ui";
import { categories } from "../../data/communityFixtures";
import type { EventPost, PostInput } from "../../data/models";
import { readState } from "../bookings/bookingService";
import { Field } from "./EditorField";
export function dateTimeInput(iso: string) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (key: string) => parts.find((p) => p.type === key)?.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}
export function isoFromInput(value: string) {
  return value ? `${value}:00+05:30` : "";
}
export function PostDetailsStep({
  values,
  set,
  busy,
  clubName,
  onNext,
  linkedVenue,
  linkedBookingId,
}: {
  values: PostInput;
  set: <K extends keyof PostInput>(key: K, value: PostInput[K]) => void;
  busy: boolean;
  clubName: string;
  onNext: () => void;
  linkedVenue?:EventPost["venueBooking"];
  linkedBookingId?:string;
}) {
  const bookingState = readState();
  return (
    <form
      className="post-details-form"
      onSubmit={(e) => {
        e.preventDefault();
        onNext();
      }}
    >
      <Card className="editor-section">
        <h2>The essentials</h2>
        <Field label="Event title">
          <input
            value={values.title === "Untitled event" ? "" : values.title}
            onChange={(e) => set("title", e.target.value)}
            maxLength={120}
            placeholder="Give students a reason to show up"
          />
        </Field>
        <Field
          label="Organising club"
          hint="Selected from your authorised membership; club identity cannot be entered manually."
        >
          <input value={clubName} readOnly />
        </Field>
        <Field label="Category">
          <select
            value={values.category}
            onChange={(e) => set("category", e.target.value)}
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field
          label="Short caption"
          hint="Up to 240 characters, shown on the feed."
        >
          <textarea
            value={values.caption}
            onChange={(e) => set("caption", e.target.value)}
            rows={3}
            maxLength={240}
          />
        </Field>
        <Field label="Full description">
          <textarea
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            rows={5}
            maxLength={5000}
          />
        </Field>
      </Card>
      {linkedBookingId?<Card className="editor-section linked-venue-block"><h2>Linked campus venue</h2><strong>{linkedVenue?.venueName??values.venueName}</strong><p>{values.eventDate} · {values.startTime}–{values.endTime} IST</p><p className="muted">Venue and time are read-only. Changing them requires a new booking request.</p><Badge tone={linkedVenue?.status==="confirmed"?"green":"amber"}>{linkedVenue?.status==="confirmed"?"Venue confirmed":"Venue changed · booking is no longer confirmed"}</Badge></Card>:<Card className="editor-section">
        <h2>When and where</h2>
        <p className="muted">
          All event and registration times use IST (Asia/Kolkata).
        </p>
        <Field label="Event date">
          <input
            data-field="time"
            type="date"
            value={values.eventDate}
            onInput={(e) => set("eventDate", e.currentTarget.value)}
          />
        </Field>
        <div className="field-pair">
          <Field label="Start time">
            <input
              type="time"
              value={values.startTime}
              onInput={(e) => set("startTime", e.currentTarget.value)}
            />
          </Field>
          <Field label="End time (optional)">
            <input
              type="time"
              value={values.endTime}
              onInput={(e) => set("endTime", e.currentTarget.value)}
            />
          </Field>
        </div>
        <Field label="Venue status">
          <select
            data-field="venue"
            value={values.venueMode}
            onChange={(e) =>
              set("venueMode", e.target.value as PostInput["venueMode"])
            }
          >
            <option value="tbc">Venue to be confirmed</option>
            <option value="external">Off-campus / online venue</option>
            <option value="booking">Link a campus booking</option>
          </select>
        </Field>
        {values.venueMode === "external" && (
          <Field label="Off-campus or online venue">
            <input
              value={values.venueName}
              maxLength={160}
              onChange={(e) => set("venueName", e.target.value)}
              placeholder="e.g. Online on the club's platform"
            />
          </Field>
        )}
        {values.venueMode === "booking" && (
          <>
            <Field label="Campus booking request">
              <select
                value={values.bookingId}
                onChange={(e) => set("bookingId", e.target.value)}
              >
                <option value="">Select an existing request</option>
                {bookingState.bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.eventName} · {b.date} · pending approval
                  </option>
                ))}
              </select>
            </Field>
            <p className="approval-pending" role="status">
              Confirmed campus bookings create their own linked draft. Open that
              draft from My club’s bookings. This unlinked request cannot be
              advertised as a confirmed venue or published until approved.
              Choose Venue to be confirmed to publish without a confirmed venue.
            </p>
          </>
        )}
      </Card>}
      <Card className="editor-section">
        <h2>Entry and registration</h2>
        <Field label="Eligibility rule">
          <select
            value={values.eligibilityRule}
            onChange={(e) =>
              set(
                "eligibilityRule",
                e.target.value as PostInput["eligibilityRule"],
              )
            }
          >
            <option value="all-students">
              {sharedMode ? "All college students" : "All demo students"}
            </option>
            <option value="year-1">First-year students only</option>
            <option value="club-members">Organising club members only</option>
          </select>
        </Field>
        <Field label="Eligibility details">
          <textarea
            maxLength={500}
            rows={2}
            value={values.eligibility}
            onChange={(e) => set("eligibility", e.target.value)}
          />
        </Field>
        <Field label="Entry rules">
          <textarea
            maxLength={500}
            rows={2}
            value={values.entryRules}
            onChange={(e) => set("entryRules", e.target.value)}
            placeholder="Student ID, materials, or other requirements"
          />
        </Field>
        <Field label="Free or paid">
          <select
            value={values.pricing}
            onChange={(e) =>
              set("pricing", e.target.value as PostInput["pricing"])
            }
          >
            <option value="free">Free</option>
            <option value="paid">Paid · label only</option>
          </select>
        </Field>
        {values.pricing === "paid" && (
          <Field
            label="Fee label"
            hint="Display only. No payments are collected or processed."
          >
            <input
              maxLength={80}
              value={values.fee}
              onChange={(e) => set("fee", e.target.value)}
              placeholder="e.g. ₹100, paid to the organiser separately"
            />
          </Field>
        )}
        <Field label="Registration opens">
          <input
            type="datetime-local"
            value={dateTimeInput(values.registrationOpensAt)}
            onInput={(e) =>
              set("registrationOpensAt", isoFromInput(e.currentTarget.value))
            }
          />
        </Field>
        <Field label="Registration closes">
          <input
            data-field="deadline"
            type="datetime-local"
            value={dateTimeInput(values.registrationClosesAt)}
            onInput={(e) =>
              set("registrationClosesAt", isoFromInput(e.currentTarget.value))
            }
          />
        </Field>
        <Field
          label="Capacity (optional)"
          hint={linkedBookingId?`Blank uses the approved attendee count. Maximum ${linkedVenue?.capacity??"the venue capacity"}.`:"Leave blank for no capacity limit."}
        >
          <input
            type="number"
            min={1}
            max={linkedVenue?.capacity??100000}
            step={1}
            value={values.capacity ?? ""}
            onChange={(e) =>
              set(
                "capacity",
                e.target.value === "" ? null : Number(e.target.value),
              )
            }
          />
        </Field>
        <label className="check-label">
          <input
            type="checkbox"
            checked={values.waitlistEnabled}
            onChange={(e) => set("waitlistEnabled", e.target.checked)}
          />
          Enable a waitlist when capacity is reached
        </label>
        <Field label="Contact or organiser help">
          <textarea
            value={values.contact}
            maxLength={300}
            rows={2}
            onChange={(e) => set("contact", e.target.value)}
            placeholder="How students can get help"
          />
        </Field>
      </Card>
      {!sharedMode&&(      <Card className="editor-section">
        <h2>
          <span id="volunteer-recruitment">Volunteer recruitment</span> <span className="muted">optional</span>
        </h2>
        <Field label="Volunteer role">
          <input
            value={values.volunteerRole}
            maxLength={100}
            onChange={(e) => set("volunteerRole", e.target.value)}
            placeholder="Leave blank to skip recruitment"
          />
        </Field>
        {values.volunteerRole.trim() && (
          <>
            <div className="field-pair">
              <Field label="Volunteer places">
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={values.volunteerPlaces ?? ""}
                  onChange={(e) =>
                    set(
                      "volunteerPlaces",
                      e.target.value ? Number(e.target.value) : null,
                    )
                  }
                />
              </Field>
              <Field label="Hours per role">
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={values.volunteerHours ?? ""}
                  onChange={(e) =>
                    set(
                      "volunteerHours",
                      e.target.value ? Number(e.target.value) : null,
                    )
                  }
                />
              </Field>
            </div>
            <label className="check-label">
              <input
                type="checkbox"
                checked={values.volunteerCertificate}
                onChange={(e) => set("volunteerCertificate", e.target.checked)}
              />
              Certificate information included
            </label>
            <p className="demo-note">
              Applications do not award attendance, verified hours or
              certificates.
            </p>
          </>
        )}
      </Card>)}
      {sharedMode&&<Card className="editor-section"><h2>Volunteer recruitment</h2><p>After publishing, post an event-linked call from Volunteer calls in your club workspace.</p></Card>}
      <Button className="full" disabled={busy} type="submit">
        Next: poster and preview
      </Button>
    </form>
  );
}
