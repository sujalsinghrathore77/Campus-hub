import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { sharedMode, session } from "../../services/shared/runtime";
import { demoInbox } from "../../services/workflow/demoInbox";
export function BookingBell({ allNotices=false }: {allNotices?:boolean} = {}) {
  const { state } = useCommunity();
  const [, update] = useState(0);
  useEffect(() => {
    const refresh = () => update((n) => n + 1);
    window.addEventListener("campusevent:workflow-change", refresh);
    return () =>
      window.removeEventListener("campusevent:workflow-change", refresh);
  }, []);
  const unread = sharedMode
    ? (allNotices && !!session?.unreadNotifications) || session?.unreadBookingNotices ||
      state.notifications.some((n) => n.userId === session?.user.id && !n.read)
    : demoInbox(state).some((n) => !n.read);
  return (
    <Link
      className="icon-button"
      style={{ position: "relative" }}
      to="/notifications"
      aria-label={unread ? "Notifications, unread" : "Notifications"}
    >
      <Bell size={20} />
      {unread && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 7,
            right: 8,
            width: 9,
            height: 9,
            borderRadius: "50%",
            background: "var(--indigo,#392acc)",
            border: "1px solid white",
          }}
        />
      )}
    </Link>
  );
}
