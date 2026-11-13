import { SharedPaging } from "../../components/SharedPaging";
import { sharedMode } from "../../services/shared/runtime";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { InlineError } from "../../components/communityUI";
import { community } from "../../services/communityService";
export function NotificationsSheet() {
  const { state } = useCommunity();
  const user = community.currentUser();
  const own = state.notifications
    .filter((n) => n.userId === user.id)
    .slice()
    .reverse();
  const [error, setError] = useState("");
  return (
    <div className="notification-list">
      <p className="muted">
        {sharedMode
          ? "In-app notifications · no email or push delivery"
          : "Local demo notifications · no email or push delivery"}
      </p>
      {sharedMode && own.length === 0 && <p>No notifications yet.</p>}
      {!sharedMode && own.length === 0 && (
        <>
          <p>
            <strong>TechFest is coming up</strong>
            <br />
            Sat 14 Nov · 5 PM · Main Auditorium
          </p>
          <p className="muted">
            Seeded demo notice. Changes to your registered events will appear
            here.
          </p>
        </>
      )}
      {own.map((n) => (
        <article className={`notification ${n.read ? "read" : ""}`} key={n.id}>
          <strong>{n.title}</strong>
          <p className="user-copy">{n.text}</p>
          <Link to={`/events/${n.eventId}`}>View event</Link>
          {!n.read && (
            <button
              className="text-button"
              onClick={async () => {
                try {
                  await community.readNotification(n.id);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Mark read
            </button>
          )}
        </article>
      ))}
      <SharedPaging details />
      <InlineError error={error} />
    </div>
  );
}
