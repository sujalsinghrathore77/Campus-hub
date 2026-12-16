import { BookingRequests } from "./BookingRequests";
import { sharedMode } from "../../services/shared/runtime";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Chips, type Overlay } from "../../components/ui";
import { venues } from "../../data/fixtures";
import type { DemoState, VenueCategory } from "../../data/models";
import "../../styles/base.css";
import "../../styles/community.css";
import { formatBookingDate, todayIST } from "./bookingCalendar";
import { dayAvailability, formatTime } from "./bookingService";
export { Slot } from "./SlotScreen";

type Show = (overlay: Overlay) => void;
export function Book({ state, show }: { state: DemoState; show: Show }) {
  const [category, setCategory] = useState<VenueCategory>("Halls");
  const navigate = useNavigate();
  const latest = state.bookings.at(-1);
  const requested = venues.find((v) => v.id === latest?.venueId);
  const main = venues.find(v=>v.category==="Halls");
  const availability = new Map(
    venues.map((v) => [
      v.id,
      dayAvailability(v.id, todayIST(), state.bookings).status,
    ]),
  );
  const tone = (id: string) =>
    availability.get(id) === "Fully booked"
      ? "red"
      : availability.get(id) === "Partly booked"
        ? "amber"
        : "green";
  if (!venues.length)
    return (
      <div className="book-screen">
        <h1>Venues and facilities</h1>
        <p className="empty-state">
          College venues and opening hours have not been configured yet. Your
          account has no booking requests.
        </p>
      </div>
    );
  return (
    <div className="book-screen">
      <header className="section-header">
        <p className="muted">Book a space</p>
        <h1>Venues and facilities</h1>
      </header>
      <Chips
        label="Venue categories"
        values={venues.some(v=>v.category==="Equipment") ? ["Halls","Sports","Labs","Equipment"] as const : ["Halls", "Sports", "Labs"] as const}
        selected={category}
        onSelect={setCategory}
      />
      {category === "Halls" && main && (
        <button
          className="venue-feature plain"
          onClick={() => navigate(`/book/${main.id}/slot`)}
          aria-label={sharedMode?undefined:`Check dates for ${main.name}`}
        >
          <span className="feature-art" />
          <div className="feature-content">
            <Badge
              tone={tone(main.id) === "green" ? "dark-lime" : tone(main.id)}
            >
              {availability.get(main.id)}
              {sharedMode ? " · choose a date" : " today · demo"}
            </Badge>
            <h2>{main.name}</h2>
            <p>
              {main.approvals.join(", then ")} · {main.capacity} seats
            </p>
            <span className="feature-cta">Check dates</span>
          </div>
        </button>
      )}
      <h2 className="section-label">
        {category === "Halls"
          ? "Seminar and conference halls"
          : category === "Sports"
            ? "Sports facilities"
            : category==="Equipment" ? "Equipment" : "Labs and workspaces"}
      </h2>
      <div className="venue-grid">
        {venues
          .filter((v) => v.category === category && v.id !== main?.id)
          .map((v) => (
            <button
              className="card venue-card"
              key={v.id}
              onClick={() => navigate(`/book/${v.id}/slot`)}
            >
              <h3>{v.name}</h3>
              <p className="muted">{v.capacity} seats</p>
              <Badge tone={tone(v.id)}>{availability.get(v.id)} today</Badge>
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
            body: sharedMode ? (
              <BookingRequests />
            ) : (
              <>
                <p className="muted">
                  {sharedMode
                    ? "Your shared requests · pending approval"
                    : "Local demo requests · pending approval"}
                </p>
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
                          {formatBookingDate(b.date)} · {formatTime(b.start)} –{" "}
                          {formatTime(b.end)}
                          <br />
                          Waiting on{" "}
                          {venues
                            .find((v) => v.id === b.venueId)
                            ?.approvals[0]?.toLowerCase()}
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
            ? `Waiting on ${requested.approvals[0]?.toLowerCase() ?? "college review"}`
            : "Choose a venue to get started"}
        </p>
      </button>
    </div>
  );
}
