import { workflow,readBookingIntent } from "../../services/workflow/client";
import { sharedMode, serverNow } from "../../services/shared/runtime";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Badge, Button, Card, type Overlay } from "../../components/ui";
import { venues } from "../../data/fixtures";
import type { DemoState } from "../../data/models";
import {
  BOOKING_RULES,
  bookingWindow,
  calendarDates,
  dateError,
  earliestStart,
  formatBookingDate,
  hoursFor,
  navigateWeek,
  timeOptions,
  todayIST,
} from "./bookingCalendar";
import { BookingDatePicker } from "./BookingDatePicker";
import {
  approvalText,
  availableSlots,
  dayAvailability,
  findNextAvailable,
  findNextShared,
  formatRange,
  formatTime,
  loadAvailability,
  readState,
  submitBooking,
  validateBooking,
} from "./bookingService";
type Show = (overlay: Overlay | null) => void;
type Loaded = Awaited<ReturnType<typeof loadAvailability>> & { key: string };
export function Slot({
  state,
  update,
  show,
}: {
  state: DemoState;
  update: (s: DemoState) => void;
  show: Show;
}) {
  const { venueId = "" } = useParams(),
    navigate = useNavigate();
  const [search] = useSearchParams(), clubMode = search.get("clubBooking") === "1";
  const [clubDraft] = useState(() => clubMode ? readBookingIntent() : null);
  const venue = venues.find((v) => v.id === venueId);
  const [now, setNow] = useState(serverNow),
    [date, setDate] = useState(todayIST);
  const [start, setStart] = useState(16),
    [end, setEnd] = useState(20);
  const [name, setName] = useState(clubDraft?.eventName ?? (sharedMode ? "" : "TechFest Opening Night")),
    [recruit, setRecruit] = useState(true);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null),
    [loadError, setLoadError] = useState(""),
    [retry, setRetry] = useState(0);
  const strip = useRef<HTMLDivElement>(null),
    key = `${venueId}:${date}`;
  useEffect(() => {
    const timer = setInterval(() => setNow(serverNow()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (date < todayIST(now)) {
      setDate(todayIST(now));
      setError("");
    }
  }, [now, date]);
  useEffect(() => {
    let active = true;
    setLoaded(null);
    setLoadError("");
    loadAvailability(venueId, date, now)
      .then((result) => {
        if (active) setLoaded({ ...result, key });
      })
      .catch((e) => {
        if (active) setLoadError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, [venueId, date, state, now, retry, key]);
  useEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>(`[data-date="${date}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [date]);
  if (!venue) return <Navigate to="/book" replace />;
  const ready = loaded?.key === key && !loadError;
  const { opens, closes, increment } = hoursFor(venue.id),
    { min, max } = bookingWindow(now);
  const timeValidation = ready
    ? validateBooking(
        { venueId, date, start, end, eventName: "Time selection" },
        loaded.bookings,
        now,
      )
    : null;
  const validation = !name.trim() ? "Enter an event name." : timeValidation;
  const slots = ready
    ? availableSlots(venueId, date, end - start, loaded.bookings, now)
    : [];
  const full = ready && loaded.fullyBooked,
    noRemaining =
      ready &&
      !availableSlots(venueId, date, increment, loaded.bookings, now).length;
  const validRange = start >= opens && end <= closes && end > start;
  const selectDate = (value: string) => {
    if (dateError(value)) return;
    setDate(value);
    setError("");
  };
  function pickTimes() {
    show({
      title: "Choose event times",
      sheet: true,
      body: (
        <TimePicker
          venueId={venueId}
          date={date}
          start={start}
          end={end}
          onSave={(s, e) => {
            setStart(s);
            setEnd(e);
            setError("");
            show(null);
          }}
        />
      ),
    });
  }
  async function suggest() {
    if (!validRange || !Number.isInteger((end - start) / increment)) {
      setError("Choose a valid duration before searching for a slot.");
      return;
    }
    try {
      const suggestion = sharedMode
        ? await findNextShared(venueId, date, end - start)
        : findNextAvailable(venueId, date, end - start, readState().bookings);
      if (!suggestion) {
        show({
          title: "No matching slot found",
          sheet: true,
          body: (
            <p>
              No slot matching {end - start} hours is available through{" "}
              {formatBookingDate(max)}. Try a shorter duration or another venue.
            </p>
          ),
        });
        return;
      }
      show({
        title: "Next available slot",
        sheet: true,
        body: (
          <>
            <p>
              <strong>{venue!.name}</strong>
              <br />
              {formatBookingDate(suggestion.date)}
              <br />
              {formatRange(suggestion.start, suggestion.end)}
            </p>
            <p>
              This is a suggested time. Review it on the timetable before
              sending a request.
            </p>
          </>
        ),
        actionLabel: "Use suggested slot",
        action: () => {
          selectDate(suggestion.date);
          setStart(suggestion.start);
          setEnd(suggestion.end);
          show(null);
        },
      });
    } catch (e) {
      setError((e as Error).message);
      setLoaded(null);
      setLoadError((e as Error).message);
    }
  }
  async function submit() {
    if (lock.current || !ready || validation || noRemaining) return;
    lock.current = true;
    setBusy(true);
    try {
      if(clubMode){
        if(!clubDraft)throw Error("Club booking details are missing. Return to the club workspace and choose Book a venue.");
        const result=await workflow.command({kind:"submit",key:crypto.randomUUID(),clubId:clubDraft.clubId,venueId,date,start,end,eventName:name,purpose:clubDraft.purpose,attendees:clubDraft.attendees,recruit});
        navigate("/workflow/requests/"+result.id);return;
      }
      const result = await submitBooking({
        venueId,
        date,
        start,
        end,
        eventName: name,
        recruit,
      });
      update(result.state);
      setError("");
      show({
        title: "Request sent · pending approval",
        body: (
          <>
            <p>
              <strong>{name.trim()}</strong>
              <br />
              {venue!.name}
              <br />
              {formatBookingDate(date)} · {formatRange(start, end)}
            </p>
            <p>
              Waiting on{" "}
              {venue!.approvals[0]?.toLowerCase() ?? "college review"}. Approval
              chain: {approvalText(venue!.approvals)}.
            </p>
            <p>
              {sharedMode
                ? "This pending hold is shared with your college. It expires automatically and is not a confirmed reservation."
                : "This request is saved on this device for the demo; it does not reserve a real venue across devices."}
            </p>
            <p className="muted">
              {recruit
                ? "Recruitment preference saved for after approval. No volunteer call has been posted."
                : "Volunteer recruitment is turned off."}
            </p>
          </>
        ),
        actionLabel: "Back to spaces",
        dismissLabel: "Close",
        action: () => navigate("/book"),
      });
    } catch (e) {
      setError((e as Error).message);
      setRetry((v) => v + 1);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const heightPerHour = 25.5;
  return (
    <div className="slot-screen booking-calendar-screen">
      <header className="slot-header">
        <button
          className="icon-button"
          aria-label="Back to Book a space"
          onClick={() => navigate(clubMode ? "/workflow/book" : "/book")}
        >
          <ChevronLeft size={20} />
        </button>
        <div>
          <h1>{venue.name}</h1>
          <p className="muted">
            {venue.capacity} seats · {venue.location}
          </p>
        </div>
        <Badge>
          {venue.approvals.length}{" "}
          {venue.approvals.length === 1 ? "approval" : "approvals"}
        </Badge>
      </header>
      <div className="booking-date-heading">
        <h2>{formatBookingDate(date, { month: "long", year: "numeric" })}</h2>
        <button className="chip" onClick={() => selectDate(todayIST())}>
          Today
        </button>
        <button
          className="icon-button"
          aria-label="Open booking calendar"
          onClick={() =>
            show({
              title: "Choose a booking date",
              sheet: true,
              body: (
                <BookingDatePicker
                  selected={date}
                  onSelect={(value) => {
                    selectDate(value);
                    show(null);
                  }}
                />
              ),
            })
          }
        >
          <CalendarDays size={18} />
        </button>
      </div>
      <div className="booking-week-navigation">
        <button
          className="text-button"
          disabled={date <= min}
          onClick={() => selectDate(navigateWeek(date, -1))}
        >
          <ChevronLeft size={15} />
          Previous week
        </button>
        <button
          className="text-button"
          disabled={date >= max}
          onClick={() => selectDate(navigateWeek(date, 1))}
        >
          Next week
          <ChevronRight size={15} />
        </button>
      </div>
      <div
        className="dates booking-date-strip"
        role="group"
        aria-label="Booking dates"
        ref={strip}
      >
        {calendarDates(now).map((value) => {
          const day = dayAvailability(venueId, value, state.bookings, now);
          return (
            <button
              key={value}
              data-date={value}
              className={`date-card ${date === value ? "selected" : ""}`}
              aria-label={sharedMode?undefined:`${formatBookingDate(value)}, ${day.status}`}
              title={sharedMode?formatBookingDate(value):undefined}
              aria-pressed={date === value}
              disabled={!!dateError(value, now)}
              onClick={() => selectDate(value)}
            >
              <span>{formatBookingDate(value, { weekday: "short" })}</span>
              <b>{value.slice(-2)}</b>
              <small>
                <i />
                {day.status === "Free"
                  ? "free"
                  : day.status === "Fully booked"
                    ? "full"
                    : day.status === "Check dates"
                      ? "check"
                      : "partly"}
              </small>
            </button>
          );
        })}
      </div>
      <p className="booking-scroll-hint muted">
        Swipe dates or use the week arrows · {BOOKING_RULES.horizonDays} days
        ahead
      </p>
      <Card className="time-summary">
        <button
          className="plain"
          onClick={pickTimes}
          aria-label={sharedMode?undefined:"Edit start time"} title={sharedMode?"Edit start time":undefined}
          aria-describedby={timeValidation ? "time-error" : undefined}
        >
          <span className="muted">Start</span>
          <strong>{formatTime(start, true)}</strong>
        </button>
        <button
          className="plain"
          onClick={pickTimes}
          aria-label={sharedMode?undefined:"Edit end time"} title={sharedMode?"Edit end time":undefined}
          aria-describedby={timeValidation ? "time-error" : undefined}
        >
          <span className="muted">End</span>
          <strong>{formatTime(end, true)}</strong>
        </button>
        <div>
          <span className="muted">Duration</span>
          <strong>
            {end - start > 0
              ? `${end - start} ${end - start === 1 ? "hour" : "hours"}`
              : "Invalid range"}
          </strong>
        </div>
      </Card>
      <div className="booking-schedule-heading">
        <strong>{formatBookingDate(date)}</strong>
        <span className="muted">
          {ready
            ? loaded.status
            : loadError
              ? "Availability unavailable"
              : "Loading availability…"}{" "}
          · IST
        </span>
      </div>
      {!ready ? (
        <Card className="availability-state">
          <p role={loadError ? "alert" : "status"}>
            {loadError || "Loading this venue’s schedule…"}
          </p>
          {loadError && (
            <Button onClick={() => setRetry((v) => v + 1)}>
              Retry availability
            </Button>
          )}
        </Card>
      ) : (
        <>
          {noRemaining && (
            <Card className="booking-unavailable">
              <strong>No available slots on this date.</strong>
              <p className="muted">
                {full
                  ? "The opening hours are occupied by bookings or pending holds."
                  : "Today’s remaining opening hours have passed."}
              </p>
              <button className="text-button" onClick={suggest}>
                Find next available date
              </button>
            </Card>
          )}
          <Card className="timetable">
            <div className="time-labels" aria-hidden="true">
              {Array.from({ length: closes - opens + 1 }, (_, i) => (
                <span key={i}>{formatTime(opens + i)}</span>
              ))}
            </div>
            <div
              className="schedule-track"
              role={sharedMode?"group":undefined}
              style={{ height: (closes - opens + 1) * heightPerHour }}
              aria-label={`Schedule for ${formatBookingDate(date)}`}
            >
              {loaded.blocks.map((b, i) => (
                <div
                  key={`${b.label}-${i}`}
                  className={`schedule-block ${b.kind}`}
                  style={{
                    top: (b.start - opens) * heightPerHour,
                    height: Math.max(12, (b.end - b.start) * heightPerHour - 2),
                  }}
                >
                  <b>{b.label}</b>
                  <br />
                  {formatRange(b.start, b.end)}
                </div>
              ))}
              {!noRemaining && validRange && (
                <button
                  className={`schedule-block selection ${timeValidation ? "conflict" : ""}`}
                  style={{
                    top: (start - opens) * heightPerHour,
                    height: (end - start) * heightPerHour - 2,
                  }}
                  onClick={pickTimes}
                  aria-label={
                    timeValidation
                      ? "Invalid event time — edit selection"
                      : "Edit your event time"
                  }
                >
                  <span className="selection-copy">
                    <b>{timeValidation ? "Invalid selection" : "Your event"}</b>
                    <br />
                    {formatRange(start, end)}
                  </span>
                  {!timeValidation && <span className="selection-handle" />}
                </button>
              )}
            </div>
          </Card>
          {timeValidation && (
            <div className="booking-time-error">
              <p className="error" id="time-error" role="alert">
                {timeValidation}
              </p>
              {!noRemaining && slots.length > 0 && (
                <div className="available-alternatives">
                  <span className="muted">
                    Available for {end - start} hours:
                  </span>
                  {slots.slice(0, 3).map((slot) => (
                    <button
                      key={slot.start}
                      className="chip"
                      onClick={() => {
                        setStart(slot.start);
                        setEnd(slot.end);
                        setError("");
                      }}
                    >
                      {formatRange(slot.start, slot.end)}
                    </button>
                  ))}
                </div>
              )}
              {!noRemaining && !slots.length && (
                <button className="text-button" onClick={suggest}>
                  Find next available date
                </button>
              )}
            </div>
          )}
        </>
      )}
      <label className="card event-name">
        <span className="muted">Event name</span>
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
          maxLength={100}
          required
          aria-invalid={!name.trim()}
          aria-describedby={!name.trim() ? "name-error" : undefined}
        />
      </label>
      {!name.trim() && (
        <p className="error" id="name-error">
          Enter an event name.
        </p>
      )}
      <Card className="recruit-toggle">
        <div>
          <strong>Recruit volunteers after approval</strong>
          <p className="muted">Preference saved until approval</p>
        </div>
        <button
          role="switch"
          aria-checked={recruit}
          aria-label="Recruit volunteers after approval"
          className={`toggle ${recruit ? "on" : ""}`}
          onClick={() => setRecruit(!recruit)}
        >
          <span />
        </button>
      </Card>
      <div className="slot-submit">
        <p className="muted approval-explanation">
          {approvalText(venue.approvals)} · pending review
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <Button
          className="full"
          disabled={!ready || !!validation || noRemaining || busy}
          onClick={submit}
        >
          {busy ? "Saving request…" : "Hold slot and request"}
        </Button>
        <p className="muted booking-local-note">
          {sharedMode
            ? "Pending holds are shared and expire automatically. Staff approval is not yet available."
            : "Demo availability and pending holds stay on this device."}
        </p>
      </div>
    </div>
  );
}
function TimePicker({
  venueId,
  date,
  start,
  end,
  onSave,
}: {
  venueId: string;
  date: string;
  start: number;
  end: number;
  onSave: (s: number, e: number) => void;
}) {
  const [s, setS] = useState(start),
    [e, setE] = useState(end),
    [error, setError] = useState("");
  const { opens, closes, increment } = hoursFor(venueId),
    earliest = earliestStart(venueId, date);
  const invalid = e <= s || s < earliest || s < opens || e > closes;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const issue = validateBooking(
          { venueId, date, start: s, end: e, eventName: "Time selection" },
          [],
        );
        if (issue && !issue.startsWith("This time overlaps")) {
          setError(issue);
          return;
        }
        onSave(s, e);
      }}
    >
      <div className="time-inputs">
        <label>
          Start
          <select
            value={s}
            onChange={(ev) => {
              setS(Number(ev.target.value));
              setError("");
            }}
          >
            {timeOptions(venueId)
              .filter((t) => t < closes)
              .map((t) => (
                <option key={t} value={t} disabled={t < earliest}>
                  {formatTime(t, true)}
                  {t < earliest ? " · passed" : ""}
                </option>
              ))}
          </select>
        </label>
        <label>
          End
          <select
            value={e}
            onChange={(ev) => {
              setE(Number(ev.target.value));
              setError("");
            }}
          >
            {timeOptions(venueId)
              .filter((t) => t > opens)
              .map((t) => (
                <option key={t} value={t} disabled={t <= earliest}>
                  {formatTime(t, true)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <p className="muted">
        Venue hours · {formatRange(opens, closes)}, in {increment * 60} minute
        steps. IST.
      </p>
      {(invalid || error) && (
        <p className="error" role="alert">
          {error ||
            (s < earliest
              ? "This start time has already passed today."
              : "End must be after start within opening hours.")}
        </p>
      )}
      <Button className="full" disabled={invalid} type="submit">
        Update times
      </Button>
    </form>
  );
}
