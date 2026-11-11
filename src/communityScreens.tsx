import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Bell, Bookmark, Search, Plus, ArrowRight } from "lucide-react";
import { Badge, Button, Card, Chips } from "./components";
import {
  community,
  canManage,
  eventCounts,
  publicEvents,
} from "./communityService";
import { clubs, historicalSrujana } from "./communityData";
import { useCommunity } from "./communityContext";
import { EventCard, readableDate } from "./EventCard";
import {
  InlineError,
  PageHeader,
  TextActionForm,
  type Show,
} from "./communityUI";
import { NotificationsSheet, QuestionsSheet } from "./interactionSheets";
export function StudentFeed({
  show,
  savedOnly = false,
}: {
  show: Show;
  savedOnly?: boolean;
}) {
  const { state } = useCommunity();
  const user = community.currentUser();
  const [filter, setFilter] = useState("All");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const events = publicEvents(state, user.id)
    .filter(
      (e) =>
        (!savedOnly ||
          state.saved.some(
            (s) => s.eventId === e.id && s.userId === user.id,
          )) &&
        (filter !== "Following" ||
          state.follows.some(
            (f) => f.userId === user.id && f.clubId === e.details.clubId,
          )) &&
        (filter !== "Club events" || e.type === "event") &&
        (filter !== "Volunteer calls" || Boolean(e.details.volunteerRole)) &&
        `${e.title} ${e.club} ${e.venue} ${e.details.caption}`
          .toLowerCase()
          .includes(query.toLowerCase().trim()),
    )
    .sort(
      (a, b) =>
        (["techfest", "robo", "alumni"].includes(b.id)
          ? 0
          : Date.parse(b.details.publishedAt ?? b.details.createdAt)) -
        (["techfest", "robo", "alumni"].includes(a.id)
          ? 0
          : Date.parse(a.details.publishedAt ?? a.details.createdAt)),
    );
  const unread = state.notifications.filter(
    (n) => n.userId === user.id && !n.read,
  ).length;
  return (
    <div className="home-screen community-feed">
      {savedOnly ? (
        <PageHeader
          title="Saved events"
          eyebrow="Your private demo collection"
        />
      ) : (
        <header className="home-header">
          <div>
            <p className="muted">CampusEvent · Demo campus</p>
            <h1>What's on</h1>
          </div>
          <div className="header-actions">
            <Link className="icon-button" to="/saved" aria-label="Saved events">
              <Bookmark size={18} />
            </Link>
            <button
              className="icon-button"
              aria-label="Search"
              aria-expanded={searchOpen}
              onClick={() => {
                setSearchOpen(!searchOpen);
                setQuery("");
              }}
            >
              <Search size={19} />
            </button>
            <button
              className="icon-button notification-trigger"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
              onClick={() =>
                show({
                  title: "Notifications",
                  sheet: true,
                  body: <NotificationsSheet />,
                })
              }
            >
              <Bell size={18} />
              {unread > 0 && <span className="notification-dot" />}
            </button>
          </div>
        </header>
      )}
      {savedOnly && (
        <button
          className="text-button saved-search"
          onClick={() => setSearchOpen(!searchOpen)}
        >
          Search saved events
        </button>
      )}
      {searchOpen && (
        <div className="search-field">
          <Search size={17} />
          <input
            autoFocus
            aria-label="Search events, clubs or venues"
            placeholder="Search events, clubs or venues"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      {!savedOnly && (
        <Chips
          values={["All", "Club events", "Volunteer calls", "Following"]}
          selected={filter}
          onSelect={setFilter}
          label="Feed filters"
        />
      )}
      <div className="feed">
        {!savedOnly && filter === "All" && !query && (
          <Link className="historical-preview-link" to="/sample/srujana">
            View the compact Srujana sample <ArrowRight size={12} />
          </Link>
        )}
        {events.map((e) => (
          <EventCard key={e.id} event={e} show={show} />
        ))}
        {events.length === 0 && (
          <Card className="empty-state">
            <Bookmark size={25} />
            <h2>
              {savedOnly
                ? "No saved events yet"
                : filter === "Following"
                  ? "Your clubs, in one place"
                  : "No events found"}
            </h2>
            <p className="muted">
              {savedOnly
                ? "Tap Save on an event to keep it here."
                : filter === "Following"
                  ? "Follow a club from a post to see its events here."
                  : "Try another title, club or venue."}
            </p>
            {filter === "Following" && (
              <button className="text-button" onClick={() => setFilter("All")}>
                Explore all events
              </button>
            )}
          </Card>
        )}
        <p className="demo-note">
          Local demo · {user.name}'s actions stay on this device. Seeded posts
          and totals are labelled demo content.
        </p>
      </div>
    </div>
  );
}
export function HistoricalSample({ show }: { show: Show }) {
  return (
    <div className="event-detail">
      <PageHeader
        title="Srujana design preview"
        eyebrow="Historical sample · not an upcoming event"
      />
      <div className="feed">
        <EventCard event={historicalSrujana} show={show} preview />
      </div>
    </div>
  );
}

export function EventDetail({ show }: { show: Show }) {
  const { eventId } = useParams();
  const [query] = useSearchParams();
  const { state } = useCommunity();
  const user = community.currentUser();
  let event;
  try {
    event = community.getEvent(eventId ?? "", query.get("preview") === "1");
  } catch (e) {
    return (
      <div className="community-page">
        <PageHeader title="Event unavailable" />
        <Card className="empty-state">
          <p>{(e as Error).message}</p>
          <p className="muted">
            Device-local posts and posters are available only in the browser
            where they were created. A shared URL does not transfer that data.
          </p>
          <Link to="/">Back to feed</Link>
        </Card>
      </div>
    );
  }
  const preview = query.get("preview") === "1" && canManage(event, user.id);
  return (
    <div className="event-detail">
      <PageHeader
        title={preview ? "Student preview" : "Event details"}
        back={preview ? `/club/posts/${event.id}/edit` : "/"}
        eyebrow={preview ? "Same card as the student feed" : undefined}
      />
      {preview && (
        <p className="preview-notice">
          Preview only. Student actions are disabled.
        </p>
      )}
      <div className="feed">
        <EventCard
          event={state.events.find((e) => e.id === event!.id)!}
          show={show}
          preview={preview}
          detail={!preview}
        />
      </div>
    </div>
  );
}
export function ClubDashboard({ show }: { show: Show }) {
  const { state } = useCommunity();
  const navigate = useNavigate();
  const allowed = community.leadMemberships();
  const [tab, setTab] = useState("Published");
  const [membershipId, setMembershipId] = useState(allowed[0]?.id ?? "");
  const [error, setError] = useState("");
  const [requestId] = useState(() => `post-${crypto.randomUUID()}`);
  if (!allowed.length) return <AccessDenied />;
  const events = state.events.filter((e) =>
    canManage(e, community.currentUser().id),
  );
  const selected = events.filter(
    (e) =>
      e.details.status ===
      (
        {
          Published: "published",
          Drafts: "draft",
          Cancelled: "cancelled",
          Archived: "archived",
        } as const
      )[tab as "Published"],
  );
  function create() {
    try {
      const e = community.createDraft(membershipId, requestId);
      navigate(`/club/posts/${e.id}/edit`);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="community-page workspace">
      <PageHeader
        title="Club workspace"
        eyebrow="Create something worth showing up for"
      />
      <div className="workspace-intro">
        <Badge>Club lead · local demo</Badge>
        <p className="muted">
          Manage posts for your authorised clubs. Role switching is a demo, not
          secure authorisation.
        </p>
        <Link className="text-button" to="/">
          Preview student panel <ArrowRight size={13} />
        </Link>
      </div>
      <div className="workspace-summary">
        <div>
          <strong>
            {events.filter((e) => e.details.status === "published").length}
          </strong>
          <span>Published</span>
        </div>
        <div>
          <strong>
            {events.filter((e) => e.details.status === "draft").length}
          </strong>
          <span>Drafts</span>
        </div>
        <div>
          <strong>
            {events.reduce((n, e) => n + eventCounts(e, state).registered, 0)}
          </strong>
          <span>Registrations</span>
        </div>
      </div>
      <div className="create-post-action">
        {allowed.length > 1 && (
          <label>
            Organising club
            <select
              value={membershipId}
              onChange={(e) => setMembershipId(e.target.value)}
            >
              {allowed.map((m) => (
                <option key={m.id} value={m.id}>
                  {clubs.find((c) => c.id === m.clubId)?.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button className="full" onClick={create}>
          <Plus size={17} />
          Create post
        </Button>
        <button
          className="text-button"
          onClick={() =>
            show({
              title: "Srujana sample · historical demo",
              sheet: true,
              body: (
                <>
                  <img
                    className="sample-poster"
                    src="/srujana-historical-sample.jpeg"
                    alt="Srujana live music poster showing a band collage, Saturday 24 October, 3 PM"
                  />
                  <p>
                    The supplied Srujana poster is an October historical demo
                    sample. Its original artwork is preserved in a compact,
                    uncropped view.
                  </p>
                  <p>
                    Its October date is historical demo content. Do not publish
                    it as an upcoming real event. No venue, eligibility or
                    approval details have been inferred.
                  </p>
                </>
              ),
            })
          }
        >
          About the Srujana sample
        </button>
      </div>
      <Chips
        values={["Published", "Drafts", "Cancelled", "Archived"]}
        selected={tab}
        onSelect={setTab}
        label="Post status"
      />
      <InlineError error={error} />
      <div className="workspace-posts">
        {selected.length === 0 && (
          <Card className="empty-state">
            <h2>No {tab.toLowerCase()} posts</h2>
            <p className="muted">Your club's posts will appear here.</p>
          </Card>
        )}
        {selected
          .slice()
          .reverse()
          .map((e) => {
            const counts = eventCounts(e, state);
            return (
              <Card className="workspace-post" key={e.id}>
                <div className="workspace-post-top">
                  <Badge
                    tone={e.details.status === "published" ? "green" : "amber"}
                  >
                    {e.details.registrationsClosed &&
                    e.details.status === "published"
                      ? "Registration closed"
                      : e.details.status}
                  </Badge>
                  <span className="muted">{e.club}</span>
                </div>
                <h2>{e.title}</h2>
                <p className="muted">{readableDate(e.details.eventDate)}</p>
                <div className="management-counts">
                  <span>{counts.interested} interested</span>
                  <span>{counts.registered} registered</span>
                  <span>{counts.waitlisted} waitlisted</span>
                  <span>{counts.unanswered} unanswered</span>
                </div>
                <div className="compact-actions">
                  {["draft", "published"].includes(e.details.status) && (
                    <Link
                      className="button link-button"
                      to={`/club/posts/${e.id}/edit`}
                    >
                      Edit post
                    </Link>
                  )}
                  <Link className="text-button" to={`/club/posts/${e.id}`}>
                    Manage event
                  </Link>
                </div>
              </Card>
            );
          })}
        <p className="demo-note">
          Interest, registration and attendance are separate. Attendance remains
          deferred.
        </p>
      </div>
    </div>
  );
}
export function AccessDenied() {
  return (
    <div className="community-page">
      <PageHeader title="Club access required" />
      <Card className="empty-state">
        <p>
          Only a club's authorised demo lead can open this workspace or manage
          its posts.
        </p>
        <p className="muted">
          Use the visibly labelled demo role switch to explore a lead account.
          This is not secure authentication.
        </p>
        <Link to="/">Back to student feed</Link>
      </Card>
    </div>
  );
}
export function ManageEvent({ show }: { show: Show }) {
  const { eventId } = useParams();
  const { state } = useCommunity();
  const event = state.events.find((e) => e.id === eventId);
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
    registrations = community.registrants(event.id, search);
  } catch {
    return <AccessDenied />;
  }
  const run = (fn: () => void) => {
    try {
      fn();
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
            Registered and waitlisted students retain their records and receive
            a local cancellation notice.
          </p>
          <TextActionForm
            label="Cancellation reason"
            min={5}
            max={500}
            submitLabel="Confirm event cancellation"
            onSubmit={(reason) => {
              community.lifecycle(event!.id, "cancel", reason);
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
            Counts include clearly seeded demo totals where present.
            Registration is not attendance.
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
                Registered students receive local notifications for time and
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
                onSubmit={(text) =>
                  community.postUpdate(event.id, updateKind, text)
                }
              />
            </Card>
            <div className="lifecycle-actions">
              <Button
                className="secondary full"
                disabled={event.details.registrationsClosed}
                onClick={() =>
                  run(() => community.lifecycle(event.id, "close"))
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
            Private to this club's demo leads. Only names and registration
            status are shown.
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
          {registrations.length === 0 ? (
            <p className="small-empty">
              No matching local registrations. Seeded aggregate counts have no
              personal records.
            </p>
          ) : (
            <ul className="registration-list">
              {registrations.map((r) => (
                <li key={r.id}>
                  <strong>
                    {r.name} <span className="muted">(demo)</span>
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
                  run(() => {
                    community.lifecycle(event.id, "archive");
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
        <InlineError error={error} />
        <p className="demo-note">
          All management actions are device-local. No emails, push messages or
          attendance records are created.
        </p>
      </div>
    </div>
  );
}
