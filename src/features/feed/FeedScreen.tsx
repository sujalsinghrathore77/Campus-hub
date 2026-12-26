import {RealVolunteerRoles} from '../volunteering/RealVolunteering';
import { DemoFeedCard } from "./DemoFeedCard";
import { clubs } from "../../data/communityFixtures";
import { serverNow, session, sharedMode, usesPreviewBookingRefresh } from "../../services/shared/runtime";
import { SharedPaging } from "../../components/SharedPaging";
import { Bell, Bookmark, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { PageHeader, type Show } from "../../components/communityUI";
import { Card, Chips } from "../../components/ui";
import { community, eventEnded, selectFeedEvents } from "../../services/communityService";
import { EventCard } from "../events/EventCard";
import { pastHomeEvent } from "../student/presentation";
import { NotificationsSheet } from "../notifications/NotificationsSheet";
const feedFilters = ["All", "Club events", "Volunteer calls", "Following"] as const;
const studentFilters = [...feedFilters, "Past"] as const;
const filterKey = (value: string) => value.toLowerCase().replaceAll(" ", "-");

export function StudentFeed({
  show,
  savedOnly = false,
  compact = false,
  studentPolish = false,
}: {
  show: Show;
  savedOnly?: boolean;
  compact?: boolean;
  studentPolish?: boolean;
}) {
  const navigate=useNavigate();
  const { state, refresh } = useCommunity();
  const user = community.currentUser();
  const [params, setParams] = useSearchParams();
  const [legacyFilter, setLegacyFilter] = useState("All");
  const filter = studentPolish
    ? studentFilters.find(value => filterKey(value) === params.get("filter")) ?? "All"
    : legacyFilter;
  function setFilter(value: string) {
    if (!studentPolish) {
      setLegacyFilter(value);
      return;
    }
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value === "All") next.delete("filter");
      else next.set("filter", filterKey(value));
      return next;
    }, {replace:true});
  }
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [clubError, setClubError] = useState("");
  const [followingClub, setFollowingClub] = useState("");
  useEffect(() => {
    setLegacyFilter("All");
    setQuery("");
    setSearchOpen(false);
  }, [savedOnly]);
  const selected = selectFeedEvents(state, user.id, filter, query, savedOnly);
  const now = studentPolish ? serverNow() : 0;
  const events = studentPolish && !savedOnly ? selected.filter(event =>
    filter === "Past" ? eventEnded(event, now) : !pastHomeEvent(event.details, now),
  ) : selected;
  const noUpcoming = studentPolish && !savedOnly && filter === "All" && !query &&
    !events.some(event => !eventEnded(event, now) && event.details.status === "published");
  const showNoMatches = !noUpcoming && events.length === 0 && !(compact && filter === "Volunteer calls");
  const unread = (sharedMode ? session?.unreadNotifications : undefined) ?? state.notifications.filter(
    (n) => n.userId === user.id && !n.read,
  ).length;
  return (
    <div
      className={`home-screen community-feed ${compact ? "compact-student-home" : ""}`}
      onFocus={studentPolish && compact && !savedOnly ? ({ target }) => {
        const strip = target.parentElement;
        if (!strip?.matches(".chips") || !target.matches("button:focus-visible")) return;
        const chip = target.getBoundingClientRect();
        const row = strip.getBoundingClientRect();
        const inset = parseFloat(getComputedStyle(strip).scrollPaddingInlineStart) || 0;
        if (chip.left < row.left + inset) strip.scrollLeft += chip.left - row.left - inset;
        else if (chip.right > row.right - inset) strip.scrollLeft += chip.right - row.right + inset;
      } : undefined}
    >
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
            {(!compact || studentPolish) && <Link className="icon-button" to="/saved" aria-label="Saved events">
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
          values={studentPolish ? studentFilters : feedFilters}
          selected={filter}
          onSelect={setFilter}
          label="Feed filters"
        />
      )}
      {sharedMode && !compact && !studentPolish && (
        <button className="text-button" onClick={refresh}>
          Refresh feed
        </button>
      )}
      {!compact&&!savedOnly&&["All","Volunteer calls"].includes(filter)&&<RealVolunteerRoles show={show}/>}
      <div className="feed">
        {noUpcoming && <Card className="empty-state home-empty-upcoming"><p>No upcoming events yet. Check back soon.</p></Card>}
        {compact && events[0] && <EventCard event={events[0]} show={show} compact studentPolish={studentPolish} />}
        {compact && ["All","Volunteer calls"].includes(filter) && <RealVolunteerRoles show={show} compact query={query} emptyMessage={filter === "Volunteer calls" && !events.length ? "No matching volunteer calls." : undefined} />}
        {(compact ? events.slice(1) : events).map((e) =>
          !sharedMode && ["techfest", "robo", "alumni"].includes(e.id) ? (
            <DemoFeedCard key={e.id} event={e} show={show} />
          ) : (
            <EventCard key={e.id} event={e} show={show} compact={compact} studentPolish={studentPolish} />
          ),
        )}
        {showNoMatches && (
          <Card className="empty-state">
            <Bookmark size={25} />
            <h2>
              {savedOnly
                ? "No saved events yet"
                : filter === "Following"
                  ? "Your clubs, in one place"
                  : studentPolish && filter === "Past" && !query ? "No past events yet" : "No events found"}
            </h2>
            <p className="muted">
              {savedOnly
                ? "Tap Save on an event to keep it here."
                : filter === "Following"
                  ? "Follow a club from a post to see its events here."
                  : studentPolish && filter === "Past" && !query
                    ? "Events appear here once they end."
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
        {sharedMode && !savedOnly && events.length === 0 && !(compact && filter === "Volunteer calls") && !(studentPolish && filter === "Past") && !query && (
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
        {!studentPolish && <p className="demo-note">
          {sharedMode
            ? (usesPreviewBookingRefresh() ? "Shared college feed · checks for updates while open." : "Shared college feed · refreshes every 30 seconds and when you return to the app.")
            : `Local demo · ${user.name}’s actions stay on this device. Seeded posts and totals are labelled demo content.`}
        </p>}
      </div>
    </div>
  );
}
