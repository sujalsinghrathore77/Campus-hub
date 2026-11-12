import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Badge, Button, Card, Chips, type Overlay } from "../../components/ui";
import { dates, venues } from "../../data/fixtures";
import type { DemoState, VenueCategory } from "../../data/models";
import "../../styles/base.css";
import "../../styles/community.css";
import {
  approvalText,
  formatRange,
  formatTime,
  scheduleFor,
  submitBooking,
  validateBooking,
} from "./bookingService";

type Show = (overlay: Overlay) => void;
export function Book({ state, show }: { state: DemoState; show: Show }) {
  const [category, setCategory] = useState<VenueCategory>("Halls");
  const navigate = useNavigate();
  const latest = state.bookings.at(-1);
  const requested = venues.find((v) => v.id === latest?.venueId);
  const main = venues[0];
  return (
    <div className="book-screen">
      <header className="section-header">
        <p className="muted">Book a space</p>
        <h1>Venues and facilities</h1>
      </header>
      <Chips
        label="Venue categories"
        values={["Halls", "Sports", "Labs"] as const}
        selected={category}
        onSelect={setCategory}
      />
      {category === "Halls" && (
        <button
          className="venue-feature plain"
          onClick={() => navigate(`/book/${main.id}/slot`)}
          aria-label="Check dates for Main Auditorium"
        >
          <span className="feature-art" />
          <div className="feature-content">
            <Badge tone="dark-lime">Free after 6 PM today</Badge>
            <h2>Main Auditorium</h2>
            <p>Faculty, then HOD, then Admin · 800 seats</p>
            <span className="feature-cta">Check dates</span>
          </div>
        </button>
      )}
      <h2 className="section-label">
        {category === "Halls"
          ? "Seminar and conference halls"
          : category === "Sports"
            ? "Sports facilities"
            : "Labs and workspaces"}
      </h2>
      <div className="venue-grid">
        {venues
          .filter((v) => v.category === category && v.id !== main.id)
          .map((v) => (
            <button
              className="card venue-card"
              key={v.id}
              onClick={() => navigate(`/book/${v.id}/slot`)}
            >
              <h3>{v.name}</h3>
              <p className="muted">{v.capacity} seats</p>
              <Badge tone={v.tone}>{v.availability}</Badge>
            </button>
          ))}
      </div>
      <h2 className="section-label coming-title">Coming soon</h2>
      <div className="coming-chips">
        {["Swimming pool", "Basketball court", "Box cricket", "3D printer"].map(
          (name) => (
            <button
              className="chip"
              key={name}
              onClick={() =>
                show({
                  title: `${name} is coming soon`,
                  body: <p>This facility is not available for booking yet.</p>,
                  sheet: true,
                })
              }
            >
              {name}
            </button>
          ),
        )}
      </div>
      <button
        className="request-status plain"
        onClick={() =>
          show({
            title: "Your booking requests",
            sheet: true,
            body: (
              <>
                <p className="muted">Local demo requests · pending approval</p>
                <div className="request-list">
                  {state.bookings
                    .slice()
                    .reverse()
                    .map((b) => (
                      <div key={b.id}>
                        <strong>
                          {venues.find((v) => v.id === b.venueId)?.name}
                        </strong>
                        <p>{b.eventName}</p>
                        <p className="muted">
                          {b.date} · {formatTime(b.start)} – {formatTime(b.end)}
                          <br />
                          Waiting on{" "}
                          {venues
                            .find((v) => v.id === b.venueId)
                            ?.approvals[0].toLowerCase()}
                        </p>
                      </div>
                    ))}
                </div>
              </>
            ),
          })
        }
      >
        <strong>Your request: {requested?.name ?? "No requests yet"}</strong>
        <p>
          {requested
            ? `Waiting on ${requested.approvals[0].toLowerCase()}`
            : "Choose a venue to get started"}
        </p>
      </button>
    </div>
  );
}
export function Slot({
  state,
  update,
  show,
}: {
  state: DemoState;
  update: (s: DemoState) => void;
  show: Show;
}) {
  const { venueId } = useParams();
  const venue = venues.find((v) => v.id === venueId);
  const navigate = useNavigate();
  const [date, setDate] = useState("2026-11-14");
  const [start, setStart] = useState(16);
  const [end, setEnd] = useState(20);
  const [name, setName] = useState("TechFest Opening Night");
  const [recruit, setRecruit] = useState(true);
  const [error, setError] = useState("");
  if (!venue) return <Navigate to="/book" replace />;
  const blocks = scheduleFor(venue.id, date, state.bookings);
  const validation = validateBooking(
    { venueId: venue.id, date, start, end, eventName: name },
    state.bookings,
  );
  const timeOptions = Array.from({ length: 23 }, (_, i) => 9 + i / 2);
  function timePicker() {
    show({
      title: "Choose event times",
      sheet: true,
      body: (
        <TimePicker
          start={start}
          end={end}
          options={timeOptions}
          onSave={(s, e) => {
            setStart(s);
            setEnd(e);
            setError("");
            show({
              title: "Times updated",
              body: (
                <p>
                  {formatTime(s, true)} – {formatTime(e, true)}. {e - s}{" "}
                  {e - s === 1 ? "hour" : "hours"} selected.
                </p>
              ),
            });
          }}
        />
      ),
    });
  }
  function submit() {
    try {
      const result = submitBooking({
        venueId: venue!.id,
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
              {dates.find((d) => d.date === date)?.day} {date.slice(-2)} Nov ·{" "}
              {formatTime(start)} – {formatTime(end)}
            </p>
            <p>
              Waiting on {venue!.approvals[0].toLowerCase()}. Approval chain:{" "}
              {approvalText(venue!.approvals)}.
            </p>
            <p>
              This request is stored on this device for the demo; it does not
              reserve a real venue.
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
    }
  }
  return (
    <div className="slot-screen">
      <header className="slot-header">
        <button
          className="icon-button"
          aria-label="Back to Book a space"
          onClick={() => navigate("/book")}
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
      <div
        className="dates"
        role="group"
        aria-label="Choose a date in November 2026"
      >
        {dates.map((d) => {
          const scheduled = scheduleFor(venue.id, d.date, state.bookings);
          const availability = scheduled.some(
            (b) => b.start === 9 && b.end === 20,
          )
            ? "busy"
            : scheduled.length
              ? "partly"
              : "free";
          return (
            <button
              key={d.date}
              className={`date-card ${date === d.date ? "selected" : ""}`}
              aria-label={`${d.day} ${d.number} November, ${availability}`}
              aria-pressed={date === d.date}
              onClick={() => {
                setDate(d.date);
                setError("");
              }}
            >
              <span>{d.day}</span>
              <b>{d.number}</b>
              <small>
                <i />
                {availability}
              </small>
            </button>
          );
        })}
      </div>
      <Card className="time-summary">
        <button
          className="plain"
          onClick={timePicker}
          aria-label="Edit start time"
        >
          <span className="muted">Start</span>
          <strong>{formatTime(start, true)}</strong>
        </button>
        <button
          className="plain"
          onClick={timePicker}
          aria-label="Edit end time"
        >
          <span className="muted">End</span>
          <strong>{formatTime(end, true)}</strong>
        </button>
        <div>
          <span className="muted">Duration</span>
          <strong>
            {end - start} {end - start === 1 ? "hour" : "hours"}
          </strong>
        </div>
      </Card>
      <Card className="timetable">
        <div className="time-labels" aria-hidden="true">
          {[
            "9 AM",
            "10",
            "11",
            "12",
            "1 PM",
            "2",
            "3",
            "4",
            "5",
            "6",
            "7",
            "8 PM",
          ].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <div className="schedule-track" aria-label={`Schedule for ${date}`}>
          {blocks.map((b, i) => (
            <div
              key={`${b.label}-${i}`}
              className={`schedule-block ${b.kind}`}
              style={{
                top: `${(b.start - 9) * 25.5}px`,
                height: `${(b.end - b.start) * 25.5 - 2}px`,
              }}
            >
              <b>{b.label}</b>
              <br />
              {formatRange(b.start, b.end)}
            </div>
          ))}
          <button
            className={`schedule-block selection ${validation ? "conflict" : ""}`}
            style={{
              top: `${(start - 9) * 25.5}px`,
              height: `${(end - start) * 25.5 - 2}px`,
            }}
            onClick={timePicker}
            aria-label="Edit your event time"
          >
            <span className="selection-copy">
              <b>Your event</b>
              <br />
              {formatRange(start, end)}
            </span>
            <span className="selection-handle" />
          </button>
        </div>
      </Card>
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
          aria-describedby={error ? "booking-error" : undefined}
        />
      </label>
      <Card className="recruit-toggle">
        <div>
          <strong>Recruit volunteers after approval</strong>
          <p className="muted">Posts a volunteer call to the feed</p>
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
          {approvalText(venue.approvals)} · decision in about 2 days
        </p>
        {(error || validation) && (
          <p className="error" id="booking-error" role="alert">
            {error || validation}
          </p>
        )}
        <Button className="full" onClick={submit}>
          Hold slot and request
        </Button>
      </div>
    </div>
  );
}
function TimePicker({
  start,
  end,
  options,
  onSave,
}: {
  start: number;
  end: number;
  options: number[];
  onSave: (s: number, e: number) => void;
}) {
  const [s, setS] = useState(start);
  const [e, setE] = useState(end);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (e > s) onSave(s, e);
      }}
    >
      <div className="time-inputs">
        <label>
          Start
          <select value={s} onChange={(ev) => setS(Number(ev.target.value))}>
            {options
              .filter((t) => t < 20)
              .map((t) => (
                <option key={t} value={t}>
                  {formatTime(t, true)}
                </option>
              ))}
          </select>
        </label>
        <label>
          End
          <select value={e} onChange={(ev) => setE(Number(ev.target.value))}>
            {options
              .filter((t) => t > 9)
              .map((t) => (
                <option key={t} value={t}>
                  {formatTime(t, true)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <p className="muted">Demo timetable · 9 AM–8 PM, in 30 minute steps.</p>
      {e <= s && (
        <p role="alert" className="error">
          End must be after start.
        </p>
      )}
      <Button className="full" disabled={e <= s} type="submit">
        Update times
      </Button>
    </form>
  );
}
