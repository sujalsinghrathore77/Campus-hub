import {assetUrl} from "../../config/staticDemo";
import { SharedPaging } from "../../components/SharedPaging";
import { sharedMode } from "../../services/shared/runtime";
import { ArrowRight, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import {
  InlineError,
  PageHeader,
  type Show,
} from "../../components/communityUI";
import { Badge, Button, Card, Chips } from "../../components/ui";
import { clubs } from "../../data/communityFixtures";
import {
  canManage,
  community,
  eventCounts,
} from "../../services/communityService";
import { readableDate } from "../events/EventCard";
import { AccessDenied } from "./AccessDenied";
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
  const selected =
    tab === "Closed"
      ? events.filter(
          (e) =>
            e.details.status === "published" && e.details.registrationsClosed,
        )
      : events.filter(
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
  async function create() {
    try {
      const e = await community.createDraft(membershipId, requestId);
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
        <Badge>
          {sharedMode ? "Assigned club lead" : "Club lead · local demo"}
        </Badge>
        <p className="muted">
          {sharedMode
            ? "Manage posts for the clubs assigned to your account."
            : "Manage posts for your authorised clubs. Role switching is a demo, not secure authorisation."}
        </p>
        <Link className="text-button" to="/">
          Preview student panel <ArrowRight size={13} />
        </Link>
      </div>
      <div className="workflow-club-links">
        {sharedMode&&<Link className="button secondary link-button" to="/club/volunteering">Volunteer calls</Link>}
        <Link className="button link-button" to="/workflow/book">Book a venue</Link>
        <Link className="button secondary link-button" to="/workflow/bookings">My club’s bookings</Link>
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
          hidden={sharedMode}
          onClick={() =>
            show({
              title: "Srujana sample · historical demo",
              sheet: true,
              body: (
                <>
                  <img
                    className="sample-poster"
                    src={assetUrl("srujana-historical-sample.jpeg")}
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
        values={["Published", "Drafts", "Closed", "Cancelled", "Archived"]}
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
        <SharedPaging />
        <p className="demo-note">
          Interest, registration and attendance are separate. Attendance remains
          deferred.
        </p>
      </div>
    </div>
  );
}
