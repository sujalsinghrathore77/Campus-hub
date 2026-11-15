import {decorateBooking,type BookingSource} from "../../src/services/bookingEvents/domain";
import type { Account, SharedSession, Snapshot } from "../types";
import {
  canManage,
  eventCounts,
  publicEvents,
} from "../../src/features/events/eventQueries";
import { emptyState } from "../db/tables";
import { assert } from "../http/errors";
/** One bounded event page plus bounded nested lists; only authorised personal/organiser data leaves the server. */
export function projectSession(
  snapshot: Snapshot,
  account: Account,
  params: URLSearchParams,
): SharedSession {
  const full = snapshot.state,
    userId = account.id,
    memberships = snapshot.directory.memberships;
  const managed = (id: string) => {
    const e = full.events.find((e) => e.id === id);
    return !!e && canManage(e, userId, memberships);
  };
  const visible = new Set(publicEvents(full, userId).map((e) => e.id));
  const all = full.events
    .filter((e) => visible.has(e.id) || managed(e.id))
    .sort(
      (a, b) =>
        b.details.createdAt.localeCompare(a.details.createdAt) ||
        a.id.localeCompare(b.id),
    );
  const cursor = params.get("cursor") || "",
    limit = Math.min(50, Math.max(1, Number(params.get("limit")) || 20));
  const offset = cursor ? all.findIndex((e) => e.id === cursor) + 1 : 0;
  assert(
    !cursor || offset > 0,
    400,
    "CURSOR",
    "This page cursor is no longer available. Refresh the list.",
  );
  const events = all.slice(offset, offset + limit),
    target = params.get("eventId");
  if (target && !events.some((e) => e.id === target)) {
    const e = all.find((e) => e.id === target);
    if (e) events.push(e);
  }
  const ids = new Set(events.map((e) => e.id));
  const state = emptyState();
  state.revision = full.revision;
  state.events = events.map((e) => ({
    ...decorateBooking(e,{bookings:snapshot.bookings as unknown as BookingSource[],venues:snapshot.venues}),
    sharedCounts: eventCounts(e, full),
  }));
  const bounded = <T>(rows: T[]) => rows.slice(eventOffset, eventOffset + 100);
  const eventOffset = Math.max(
    0,
    Math.min(100000, Number(params.get("detailOffset")) || 0),
  );
  state.interests = bounded(
    full.interests.filter((r) => ids.has(r.eventId) && r.userId === userId),
  );
  state.saved = bounded(
    full.saved.filter((r) => ids.has(r.eventId) && r.userId === userId),
  );
  state.follows = bounded(full.follows.filter((r) => r.userId === userId));
  state.registrations = full.registrations
    .filter(
      (r) => ids.has(r.eventId) && (r.userId === userId || managed(r.eventId)),
    )
    .slice(eventOffset, eventOffset + 100);
  // Keep own registration available even when the organiser's list is paged.
  for (const own of full.registrations.filter(
    (r) => ids.has(r.eventId) && r.userId === userId,
  ))
    if (!state.registrations.some((r) => r.id === own.id))
      state.registrations.push(own);
  state.questions = full.questions
    .filter(
      (q) =>
        ids.has(q.eventId) &&
        (managed(q.eventId) || (!q.deletedAt && !q.hiddenReason)),
    )
    .slice(eventOffset, eventOffset + 100)
    .map((q) =>
      managed(q.eventId) ? q : { ...q, hiddenReason: null, deletedAt: null },
    );
  state.reports = bounded(
    full.reports.filter((r) =>
      state.questions.some((q) => q.id === r.questionId && managed(q.eventId)),
    ),
  );
  state.updates = full.updates
    .filter((u) => ids.has(u.eventId))
    .slice(eventOffset, eventOffset + 100);
  state.notifications = full.notifications
    .filter((n) => n.userId === userId)
    .slice(eventOffset, eventOffset + 100);
  state.company = bounded(
    full.company.filter(
      (c) =>
        ids.has(c.eventId) &&
        (c.userId === userId ||
          (full.company.some(
            (own) => own.userId === userId && own.eventId === c.eventId,
          ) &&
            !full.blocks.some(
              (b) =>
                (b.userId === userId && b.blockedUserId === c.userId) ||
                (b.userId === c.userId && b.blockedUserId === userId),
            ))),
    ),
  );
  state.connections = bounded(
    full.connections.filter(
      (c) =>
        ids.has(c.eventId) &&
        (c.fromUserId === userId || c.toUserId === userId),
    ),
  );
  state.blocks = bounded(full.blocks.filter((b) => b.userId === userId));
  state.volunteerApplications = bounded(
    full.volunteerApplications.filter(
      (a) => ids.has(a.eventId) && a.userId === userId,
    ),
  );
  const exposedUsers = new Set([
    userId,
    ...state.questions.map((q) => q.userId),
    ...state.company.map((c) => c.userId),
    ...state.registrations
      .filter((r) => managed(r.eventId))
      .map((r) => r.userId),
  ]);
  // No email or contact fields are included in the public directory. Display names come only from visible actions.
  const users = snapshot.directory.users.filter((u) => exposedUsers.has(u.id));
  return {
    user: users.find((u) => u.id === userId)!,
    college: {
      id: account.collegeId,
      name: account.collegeName,
      pilot: account.pilot,
    },
    clubs: snapshot.directory.clubs,
    memberships: memberships.filter((m) => m.userId === userId),
    users,
    venues: snapshot.venues,
    state,
    bookings: {
      bookings: snapshot.bookings
        .filter((b) => b.userId === userId)
        .slice(eventOffset, eventOffset + 100)
        .map(({ userId: _, ...b }) => b),
      applications: [],
      registrations: [],
    },
    serverTime: new Date().toISOString(),
    page: {
      limit,
      nextDetailOffset:
        eventOffset + 100 <
        Math.max(
          full.registrations.filter(
            (r) =>
              ids.has(r.eventId) && (r.userId === userId || managed(r.eventId)),
          ).length,
          full.questions.filter(
            (q) =>
              ids.has(q.eventId) &&
              (managed(q.eventId) || (!q.deletedAt && !q.hiddenReason)),
          ).length,
          full.updates.filter((u) => ids.has(u.eventId)).length,
          full.notifications.filter((n) => n.userId === userId).length,
          full.company.filter((c) => ids.has(c.eventId)).length,
          full.connections.filter(
            (c) =>
              ids.has(c.eventId) &&
              (c.fromUserId === userId || c.toUserId === userId),
          ).length,
          full.follows.filter((f) => f.userId === userId).length,
          snapshot.bookings.filter((b) => b.userId === userId).length,
        )
          ? eventOffset + 100
          : null,
      nextCursor:
        offset + limit < all.length
          ? events[Math.min(limit, events.length) - 1].id
          : null,
    },
  };
}
