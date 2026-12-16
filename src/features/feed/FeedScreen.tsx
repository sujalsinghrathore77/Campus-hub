import {RealVolunteerRoles} from '../volunteering/RealVolunteering';
import { DemoFeedCard } from "./DemoFeedCard";
import { clubs } from "../../data/communityFixtures";
import { sharedMode, usesPreviewBookingRefresh } from "../../services/shared/runtime";
import { SharedPaging } from "../../components/SharedPaging";
import { Bell, Bookmark, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { PageHeader, type Show } from "../../components/communityUI";
import { Card, Chips } from "../../components/ui";
import { community, selectFeedEvents } from "../../services/communityService";
import { EventCard } from "../events/EventCard";
import { NotificationsSheet } from "../notifications/NotificationsSheet";
export function StudentFeed({
  show,
  savedOnly = false,
  compact = false,
}: {
  show: Show;
  savedOnly?: boolean;
  compact?: boolean;
}) {
  const navigate=useNavigate();
  const { state, refresh } = useCommunity();
  const user = community.currentUser();
  const [filter, setFilter] = useState("All");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [clubError, setClubError] = useState("");
  const [followingClub, setFollowingClub] = useState("");
  useEffect(() => {
    setFilter("All");
    setQuery("");
    setSearchOpen(false);
  }, [savedOnly]);
  const events = selectFeedEvents(state, user.id, filter, query, savedOnly);
  const unread = state.notifications.filter(
    (n) => n.userId === user.id && !n.read,
  ).length;
  return (
    <div className={`home-screen community-feed ${compact ? "compact-student-home" : ""}`}>
      {savedOnly ? (
        <PageHeader
          title="Saved events"
          eyebrow={
            sharedMode
              ? "Your private collection"
              : "Your private demo collection"
          }
        />
      ) : (
        <header className="home-header">
          <div>
            <p className="muted">AIT Campus</p>
            <h1>What's on</h1>
          </div>
          <div className="header-actions">
            {!compact && <Link className="icon-button" to="/saved" aria-label="Saved events">
              <Bookmark size={18} />
            </Link>}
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
                sharedMode?navigate("/notifications"):show({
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
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearchOpen(false);
                setQuery("");
              }
            }}
          />
          {query && (
            <button
              className="clear-search"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <X size={16} />
            </button>
          )}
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
      {sharedMode && !compact && (
        <button className="text-button" onClick={refresh}>
          Refresh feed
        </button>
      )}
      {!compact&&!savedOnly&&["All","Volunteer calls"].includes(filter)&&<RealVolunteerRoles show={show}/>}
      <div className="feed">
        {compact && events[0] && <EventCard event={events[0]} show={show} compact />}
        {compact && ["All","Volunteer calls"].includes(filter) && <RealVolunteerRoles show={show} compact query={query} emptyMessage={filter === "Volunteer calls" && !events.length ? "No matching volunteer calls." : undefined} />}
        {(compact ? events.slice(1) : events).map((e) =>
          !sharedMode && ["techfest", "robo", "alumni"].includes(e.id) ? (
            <DemoFeedCard key={e.id} event={e} show={show} />
          ) : (
            <EventCard key={e.id} event={e} show={show} compact={compact} />
          ),
        )}
        {events.length === 0 && !(compact && filter === "Volunteer calls") && (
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
                  : sharedMode && !query
                    ? "Events will appear here when your club organisers publish."
                    : "Try another title, club or venue."}
            </p>
            {filter === "Following" && (
              <button className="text-button" onClick={() => setFilter("All")}>
                Explore all events
              </button>
            )}
          </Card>
        )}
        {sharedMode && !savedOnly && events.length === 0 && !(compact && filter === "Volunteer calls") && !query && (
          <Card className="campus-clubs">
            <h2>Meet your campus clubs</h2>
            <p className="muted">
              Follow a club to find its events in Following.
            </p>
            {clubs.map((club) => {
              const followed = state.follows.some(
                (f) => f.userId === user.id && f.clubId === club.id,
              );
              return (
                <div className="campus-club" key={club.id}>
                  <span className="avatar">{club.initials}</span>
                  <strong>{club.name}</strong>
                  <button
                    className="chip"
                    disabled={!!followingClub}
                    aria-pressed={followed}
                    onClick={async () => {
                      setFollowingClub(club.id);
                      try {
                        await community.setFollow(club.id, !followed);
                        setClubError("");
                      } catch (e) {
                        setClubError((e as Error).message);
                      } finally {
                        setFollowingClub("");
                      }
                    }}
                  >
                    {followingClub === club.id
                      ? "Saving…"
                      : followed
                        ? "Following"
                        : "Follow"}
                  </button>
                </div>
              );
            })}
            {clubError && <p role="alert">{clubError}</p>}
          </Card>
        )}
        <SharedPaging />
        <p className="demo-note">
          {sharedMode
            ? (usesPreviewBookingRefresh() ? "Shared college feed · checks for updates while open." : "Shared college feed · refreshes every 30 seconds and when you return to the app.")
            : `Local demo · ${user.name}’s actions stay on this device. Seeded posts and totals are labelled demo content.`}
        </p>
      </div>
    </div>
  );
}
