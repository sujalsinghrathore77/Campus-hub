import { SharedPaging } from "../../components/SharedPaging";
import { useState } from "react";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { venues } from "../../data/fixtures";
import {
  session,
  request,
  refreshShared,
  acknowledge,
} from "../../services/shared/runtime";
import { formatBookingDate } from "./bookingCalendar";
import { formatRange } from "./bookingService";
export function BookingRequests() {
  useCommunity();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  return (
    <div>
      <p>
        Pending holds expire automatically. They are not confirmed reservations.
      </p>
      {session?.bookings.bookings.length === 0 && <p>No active requests.</p>}
      {session?.bookings.bookings.map((b) => (
        <article className="card" key={b.id}>
          <h3>{b.eventName}</h3>
          <p>
            {venues.find((v) => v.id === b.venueId)?.name} ·{" "}
            {formatBookingDate(b.date)} · {formatRange(b.start, b.end)}
          </p>
          <p>
            Pending review
            {b.expiresAt
              ? ` · expires ${new Date(b.expiresAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`
              : ""}
          </p>
          <button
            className="text-button"
            disabled={!!busy}
            onClick={async () => {
              setBusy(b.id);
              const body = { bookingId: b.id };
              try {
                await request("/api/bookings/cancel", body, true);
                await refreshShared();
                acknowledge("/api/bookings/cancel", body);
                setError("");
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy("");
              }
            }}
          >
            {busy === b.id ? "Cancelling…" : "Cancel pending request"}
          </button>
        </article>
      ))}
      <SharedPaging details />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
