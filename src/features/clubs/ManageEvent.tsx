import { SharedPaging } from "../../components/SharedPaging";
import { sharedMode } from "../../services/shared/runtime";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import {
  InlineError,
  PageHeader,
  TextActionForm,
  type Show,
} from "../../components/communityUI";
import { Badge, Button, Card } from "../../components/ui";
import {
  canManage,
  community,
  eventCounts,
} from "../../services/communityService";
import { QuestionsSheet } from "../discussions/QuestionsSheet";
import { AccessDenied } from "./AccessDenied";
export function ManageEvent({ show }: { show: Show }) {
  const { eventId } = useParams();
  const { state } = useCommunity();
  const event = state.events.find((e) => e.id === eventId);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [updateKind, setUpdateKind] = useState<"general" | "deadline">(
    "general",
  );
  if (!event || !canManage(event, community.currentUser().id))
    return <AccessDenied />;
  const counts = eventCounts(event, state);
  let registrations;
  try {
    registrations = community
      .registrants(event.id, search)
      .filter((r) => statusFilter === "all" || r.status === statusFilter);
  } catch {
    return <AccessDenied />;
  }
  const run = async (fn: () => unknown | Promise<unknown>) => {
    try {
      await fn();
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  function cancel() {
    show({
      title: "Cancel event",
      sheet: true,
      body: (
        <>
          <p>
            {sharedMode
              ? "Registered and waitlisted students retain their records and receive an in-app cancellation notice."
              : "Registered and waitlisted students retain their records and receive a local cancellation notice."}
          </p>
          <TextActionForm
            label="Cancellation reason"
            min={5}
            max={500}
            submitLabel="Confirm event cancellation"
            onSubmit={async (reason) => {
              await community.lifecycle(event!.id, "cancel", reason);
              show({
                title: "Event cancelled",
                body: (
                  <p>
                    The cancellation and reason are saved. Registrations have
                    not been deleted.
                  </p>
                ),
              });
            }}
          />
        </>
      ),
    });
  }
  return (
    <div className="community-page manage-event">
      <PageHeader title="Manage event" eyebrow={event.club} back="/club" />
      <div className="manage-content">
        <Card className="management-card">
          <Badge
            tone={event.details.status === "published" ? "green" : "amber"}
          >
            {event.details.registrationsClosed &&
            event.details.status === "published"
              ? "Registration closed"
              : event.details.status}
          </Badge>
          <h2>{event.title}</h2>
          <div className="management-counts">
            <span>{counts.interested} interested</span>
            <span>{counts.registered} registered</span>
            <span>{counts.waitlisted} waitlisted</span>
            <span>{counts.unanswered} questions awaiting reply</span>
          </div>
          <p className="demo-note">
            {sharedMode
              ? "Counts reflect shared records. Registration is not attendance."
              : "Counts include clearly seeded demo totals where present. Registration is not attendance."}
          </p>
          <div className="compact-actions">
            {["draft", "published"].includes(event.details.status) && (
              <Link
                className="button link-button"
                to={`/club/posts/${event.id}/edit`}
              >
                Edit post
              </Link>
            )}
            <Link className="text-button" to={`/events/${event.id}?preview=1`}>
              Preview as student
            </Link>
          </div>
        </Card>
        <Button
          className="full"
          onClick={() =>
            show({
              title: "Manage questions",
              sheet: true,
              body: (
                <QuestionsSheet eventId={event.id} show={show} moderation />
              ),
            })
          }
        >
          Questions · {counts.unanswered} awaiting reply
        </Button>
        {event.details.status === "published" && (
          <>
            <Card className="management-card">
              <h2>Organiser updates</h2>
              <p className="muted">
                Editing time, venue or registration deadline creates an update.
                Registered students receive in-app notifications for time and
                venue changes.
              </p>
              <div className="update-links">
                <Link to={`/club/posts/${event.id}/edit?focus=time`}>
                  Change time
                </Link>
                <Link to={`/club/posts/${event.id}/edit?focus=venue`}>
                  Change venue
                </Link>
                <Link to={`/club/posts/${event.id}/edit?focus=deadline`}>
                  Deadline reminder
                </Link>
              </div>
              <label>
                Update type
                <select
                  className="update-type-select"
                  value={updateKind}
                  onChange={(e) =>
                    setUpdateKind(e.target.value as "general" | "deadline")
                  }
                >
                  <option value="general">General announcement</option>
                  <option value="deadline">
                    Registration deadline reminder
                  </option>
                </select>
              </label>
              <TextActionForm
                label={
                  updateKind === "deadline"
                    ? "Deadline reminder"
                    : "General announcement"
                }
                max={1000}
                submitLabel="Post update"
                onSubmit={async (text) =>
                  await community.postUpdate(event.id, updateKind, text)
                }
              />
            </Card>
            <div className="lifecycle-actions">
              <Button
                className="secondary full"
                disabled={event.details.registrationsClosed}
                onClick={() =>
                  run(async () => await community.lifecycle(event.id, "close"))
                }
              >
                {event.details.registrationsClosed
                  ? "Registrations closed"
                  : "Close registrations"}
              </Button>
              <button className="text-button danger-text" onClick={cancel}>
                Cancel event with a reason
              </button>
            </div>
          </>
        )}
        {event.details.status === "cancelled" && (
          <p className="event-cancellation">
            {event.details.cancellationReason}
          </p>
        )}
        <Card className="management-card registrants-card">
          <h2>Registration list</h2>
          <p className="muted">
            Private to assigned club leads. Only names and registration status
            are shown.
          </p>
          <label>
            Search registrants
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name or registration status"
            />
          </label>
          <label>
            Registration status
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="registered">Registered</option>
              <option value="waitlisted">Waitlisted</option>
              <option value="cancelled">Cancelled by student</option>
              <option value="event-cancelled">Event cancelled</option>
            </select>
          </label>
          {registrations.length === 0 ? (
            <p className="small-empty">
              {sharedMode
                ? "No matching registrations."
                : "No matching local registrations. Seeded aggregate counts have no personal records."}
            </p>
          ) : (
            <ul className="registration-list">
              {registrations.map((r) => (
                <li key={r.id}>
                  <strong>
                    {r.name}{" "}
                    {!sharedMode && <span className="muted">(demo)</span>}
                  </strong>
                  <Badge tone={r.status === "registered" ? "green" : "amber"}>
                    {r.status}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {event.details.status !== "archived" && (
          <button
            className="text-button archive-action"
            onClick={() =>
              show({
                title: "Archive this post?",
                body: (
                  <p>
                    The post will leave the general feed. Registrations and
                    questions remain in local history.
                  </p>
                ),
                actionLabel: "Archive post",
                action: () =>
                  run(async () => {
                    await community.lifecycle(event.id, "archive");
                    show({
                      title: "Post archived",
                      body: <p>The post and its records have been retained.</p>,
                    });
                  }),
              })
            }
          >
            Archive post
          </button>
        )}
        <SharedPaging details />
        <InlineError error={error} />
        <p className="demo-note">
          {sharedMode
            ? "Changes are saved to the shared account. Emails, push delivery and attendance remain deferred."
            : "All management actions are device-local. No emails, push messages or attendance records are created."}
        </p>
      </div>
    </div>
  );
}
