import { useEffect, useState } from "react";
import {
  Routes,
  Route,
  useLocation,
  useNavigate,
  useParams,
  Navigate,
} from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Chips,
  Modal,
  Navigation,
  type Overlay,
} from "./components";
import { dates, venues, certificates, volunteerSummary } from "./data";
import {
  approvalText,
  formatTime,
  formatRange,
  readState,
  scheduleFor,
  submitBooking,
  validateBooking,
} from "./service";
import type { Certificate, DemoState, VenueCategory } from "./models";
import "./styles.css";
import "./community.css";
import {
  StudentFeed,
  HistoricalSample,
  EventDetail,
  ClubDashboard,
  ManageEvent,
} from "./communityScreens";
import { PostEditor } from "./PostEditor";
import { DemoToolbar } from "./communityUI";
import { CommunityProvider } from "./communityContext";

type Show = (overlay: Overlay) => void;
function AppScreens() {
  const [state, setState] = useState<DemoState>(readState);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const location = useLocation();
  useEffect(() => {
    setOverlay(null);
    document.querySelector(".screen-scroll")?.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    const refresh = () => setState(readState());
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  const show = (o: Overlay | null) => setOverlay(o);
  const slot = /^\/book\/[^/]+\/slot/.test(location.pathname);
  return (
    <div className={`app-surface ${slot ? "slot-surface" : ""}`}>
      <main className="screen-scroll" id="main-content">
        <DemoToolbar show={show} />
        <Routes>
          <Route path="/" element={<StudentFeed show={show} />} />
          <Route
            path="/sample/srujana"
            element={<HistoricalSample show={show} />}
          />
          <Route
            path="/saved"
            element={<StudentFeed show={show} savedOnly />}
          />
          <Route
            path="/events/:eventId"
            element={<EventDetail show={show} />}
          />
          <Route path="/club" element={<ClubDashboard show={show} />} />
          <Route
            path="/club/posts/:eventId/edit"
            element={<PostEditor show={show} />}
          />
          <Route
            path="/club/posts/:eventId"
            element={<ManageEvent show={show} />}
          />
          <Route path="/book" element={<Book state={state} show={show} />} />
          <Route
            path="/book/:venueId/slot"
            element={<Slot state={state} update={setState} show={show} />}
          />
          <Route path="/volunteer" element={<Volunteer show={show} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {!slot && (
        <Navigation
          profile={() =>
            show({
              title: "Profile",
              body: <p>Profile will be added in the next phase.</p>,
              sheet: true,
            })
          }
        />
      )}{" "}
      {overlay && (
        <Modal
          key={overlay.title}
          overlay={overlay}
          close={() => setOverlay(null)}
        />
      )}
    </div>
  );
}
function Book({ state, show }: { state: DemoState; show: Show }) {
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
function Slot({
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
function Volunteer({ show }: { show: Show }) {
  function certificate(c: Certificate) {
    show({
      title: c.title,
      sheet: true,
      body: (
        <>
          <Badge tone={c.status === "Approved" ? "green" : "amber"}>
            {c.status}
          </Badge>
          <p>{c.month}</p>
          <p>{c.description}</p>
          <p className="muted">
            Seeded demo data. This is not an issued certificate.
          </p>
        </>
      ),
    });
  }
  return (
    <div className="volunteer-screen">
      <header>
        <h1>Volunteering</h1>
      </header>
      <section
        className="volunteer-summary"
        aria-label="Seeded demo volunteering summary"
      >
        <svg
          viewBox="0 0 120 120"
          role="img"
          aria-label="34 of 40 hours verified, seeded demo"
        >
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#2B2F3A"
            strokeWidth="12"
          />
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#C8F169"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray="278 327"
            transform="rotate(-90 60 60)"
          />
          <text
            x="60"
            y="66"
            textAnchor="middle"
            fill="#fff"
            fontSize="26"
            fontWeight="700"
          >
            {volunteerSummary.hours}h
          </text>
        </svg>
        <div>
          <p>Verified this semester</p>
          <h2>
            {volunteerSummary.goal - volunteerSummary.hours} hours to goal
          </h2>
          <Badge tone="dark-lime">
            {volunteerSummary.points} activity points
          </Badge>
        </div>
      </section>
      <h2 className="section-label">Next shift</h2>
      <Card className="shift-card">
        <div className="shift-heading">
          <div>
            <h3>Stage manager</h3>
            <p className="muted">TechFest · Main Auditorium · Sat 2–6 PM</p>
          </div>
          <Badge tone="amber">Opens in 2h 10m</Badge>
        </div>
        <Button
          className="full"
          onClick={() =>
            show({
              title: "Open check-in",
              body: <p>Attendance check-in is coming later.</p>,
              sheet: true,
            })
          }
        >
          Open check-in
        </Button>
        <p className="muted">
          You need a registered device and fingerprint to check in.
        </p>
      </Card>
      <div className="certificate-heading">
        <h2>Certificates</h2>
        <button
          className="text-button"
          onClick={() =>
            show({
              title: "Certificates",
              sheet: true,
              body: (
                <>
                  <p className="muted">Seeded demo certificates</p>
                  <div className="certificate-list">
                    {certificates.map((c) => (
                      <button
                        className="card"
                        key={c.id}
                        onClick={() => certificate(c)}
                      >
                        <strong>{c.title}</strong>
                        <p className="muted">{c.month}</p>
                        <Badge
                          tone={c.status === "Approved" ? "green" : "amber"}
                        >
                          {c.status}
                        </Badge>
                      </button>
                    ))}
                  </div>
                </>
              ),
            })
          }
        >
          View all
        </button>
      </div>
      <div className="certificate-grid">
        {certificates.map((c) => (
          <button
            key={c.id}
            className="card certificate-card"
            onClick={() => certificate(c)}
          >
            <p className="muted">{c.month}</p>
            <h3>{c.title}</h3>
            <Badge tone={c.status === "Approved" ? "green" : "amber"}>
              {c.status}
            </Badge>
          </button>
        ))}
      </div>
      <p className="demo-note volunteer-demo">
        Seeded demo · hours, points, shift and certificates
      </p>
    </div>
  );
}

export default function App() {
  return (
    <CommunityProvider>
      <AppScreens />
    </CommunityProvider>
  );
}
