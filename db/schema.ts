import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  foreignKey,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
export const colleges = sqliteTable("colleges", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  pilot: integer("pilot").notNull().default(1),
  revision: integer("revision").notNull().default(0),
});
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("users_email").on(t.email)],
);
export const collegeMemberships = sqliteTable(
  "college_memberships",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    year: integer("year").notNull().default(0),
    active: integer("active").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.collegeId, t.userId] })],
);
export const domains = sqliteTable(
  "college_domains",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    domain: text("domain").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.domain] }),
    uniqueIndex("college_domain_unique").on(t.domain),
  ],
);
export const invitations = sqliteTable(
  "invitations",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    email: text("email").notNull(),
    year: integer("year").notNull().default(0),
    expiresAt: text("expires_at"),
  },
  (t) => [primaryKey({ columns: [t.collegeId, t.email] })],
);
export const clubs = sqliteTable(
  "clubs",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    id: text("id").notNull(),
    name: text("name").notNull(),
    initials: text("initials").notNull(),
    verified: integer("verified").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.collegeId, t.id] })],
);
export const clubMemberships = sqliteTable(
  "club_memberships",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    clubId: text("club_id").notNull(),
    userId: text("user_id").notNull(),
    role: text("role", { enum: ["lead", "member"] }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    uniqueIndex("club_user_unique").on(t.collegeId, t.clubId, t.userId),
    foreignKey({
      columns: [t.collegeId, t.clubId],
      foreignColumns: [clubs.collegeId, clubs.id],
    }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
  ],
);
export const events = sqliteTable(
  "events",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    clubId: text("club_id").notNull(),
    authorId: text("author_id").notNull(),
    status: text("status", {
      enum: ["draft", "published", "cancelled", "archived"],
    }).notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    uniqueIndex("events_volunteer_club").on(t.collegeId, t.id, t.clubId),
    index("events_feed_keyset")
      .on(t.collegeId, sql`${t.createdAt} DESC`, t.id)
      .where(sql`${t.status}='published'`),
    index("event_poster_lookup").on(
      t.collegeId,
      sql`json_extract(data,'$.details.posterId')`,
    ),
    index("event_feed").on(t.collegeId, t.status, t.createdAt, t.id),
    uniqueIndex("event_booking_unique")
      .on(t.collegeId, sql`json_extract(data, '$.details.linkedBookingId')`)
      .where(sql`json_extract(data, '$.details.linkedBookingId') IS NOT NULL`),
    foreignKey({
      columns: [t.collegeId, t.clubId],
      foreignColumns: [clubs.collegeId, clubs.id],
    }),
    foreignKey({
      columns: [t.collegeId, t.authorId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
  ],
);
export const assets = sqliteTable(
  "poster_assets",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    clubId: text("club_id").notNull(),
    userId: text("user_id").notNull(),
    objectKey: text("object_key").notNull(),
    mime: text("mime").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    size: integer("size").notNull(),
    createdAt: text("created_at").notNull(),
    status: text("status", { enum: ["uploaded", "retired"] })
      .notNull()
      .default("uploaded"),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.clubId],
      foreignColumns: [clubs.collegeId, clubs.id],
    }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("asset_cleanup").on(t.collegeId, t.status, t.createdAt),
  ],
);
export const registration = sqliteTable(
  "registrations",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
    queueOrder: integer("queue_order").notNull(),
    status: text("status", {
      enum: ["registered", "waitlisted", "cancelled", "event-cancelled"],
    }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("registrations_waitlist_keyset")
      .on(t.collegeId, t.eventId, t.queueOrder, t.id)
      .where(sql`${t.status}='waitlisted'`),
    index("registrations_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("registrations_user_page").on(
      t.collegeId,
      t.userId,
      t.createdAt,
      t.id,
    ),
    uniqueIndex("registrations_one_per_user").on(
      t.collegeId,
      t.eventId,
      t.userId,
    ),
  ],
);
export const interest = sqliteTable(
  "interests",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("interests_event_page").on(t.collegeId, t.eventId, t.createdAt, t.id),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("interests_user_page").on(t.collegeId, t.userId, t.createdAt, t.id),
    uniqueIndex("interests_one_per_user").on(t.collegeId, t.eventId, t.userId),
  ],
);
export const savedEvent = sqliteTable(
  "saved_events",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("saved_events_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("saved_events_user_page").on(
      t.collegeId,
      t.userId,
      t.createdAt,
      t.id,
    ),
    uniqueIndex("saved_events_one_per_user").on(
      t.collegeId,
      t.eventId,
      t.userId,
    ),
  ],
);
export const follow = sqliteTable(
  "follows",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    userId: text("user_id").notNull(),
    clubId: text("club_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("follows_user_page").on(t.collegeId, t.userId, t.createdAt, t.id),
    foreignKey({
      columns: [t.collegeId, t.clubId],
      foreignColumns: [clubs.collegeId, clubs.id],
    }),
    uniqueIndex("follow_one_per_user").on(t.collegeId, t.clubId, t.userId),
  ],
);
export const question = sqliteTable(
  "questions",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("questions_event_page").on(t.collegeId, t.eventId, t.createdAt, t.id),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("questions_user_page").on(t.collegeId, t.userId, t.createdAt, t.id),
  ],
);
export const moderationReport = sqliteTable(
  "moderation_reports",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    userId: text("user_id").notNull(),
    questionId: text("question_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("moderation_reports_user_page").on(
      t.collegeId,
      t.userId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.questionId],
      foreignColumns: [question.collegeId, question.id],
    }),
  ],
);
export const eventUpdate = sqliteTable(
  "event_updates",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    clubId: text("club_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("event_updates_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.clubId],
      foreignColumns: [clubs.collegeId, clubs.id],
    }),
  ],
);
export const notification = sqliteTable(
  "notifications",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("notifications_user_keyset").on(
      t.collegeId,
      t.userId,
      sql`${t.createdAt} DESC`,
      t.id,
    ),
    index("notifications_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("notifications_user_page").on(
      t.collegeId,
      t.userId,
      t.createdAt,
      t.id,
    ),
  ],
);
export const companyOptIn = sqliteTable(
  "company_opt_ins",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("company_opt_ins_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("company_opt_ins_user_page").on(
      t.collegeId,
      t.userId,
      t.createdAt,
      t.id,
    ),
    uniqueIndex("company_opt_ins_one_per_user").on(
      t.collegeId,
      t.eventId,
      t.userId,
    ),
  ],
);
export const connectionRequest = sqliteTable(
  "connection_requests",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    fromUserId: text("from_user_id").notNull(),
    toUserId: text("to_user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    index("connection_pair_from").on(
      t.collegeId,
      t.fromUserId,
      t.toUserId,
      t.eventId,
      t.id,
    ),
    index("connection_pair_to").on(
      t.collegeId,
      t.toUserId,
      t.fromUserId,
      t.eventId,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("connection_requests_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.fromUserId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    foreignKey({
      columns: [t.collegeId, t.toUserId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    uniqueIndex("connection_pair_unique").on(
      t.collegeId,
      t.eventId,
      t.fromUserId,
      t.toUserId,
    ),
  ],
);
export const userBlock = sqliteTable(
  "user_blocks",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    userId: text("user_id").notNull(),
    blockedUserId: text("blocked_user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("user_blocks_user_page").on(t.collegeId, t.userId, t.createdAt, t.id),
    foreignKey({
      columns: [t.collegeId, t.blockedUserId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
  ],
);
export const volunteerApplication = sqliteTable(
  "volunteer_applications",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
    eventId: text("event_id").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId],
      foreignColumns: [events.collegeId, events.id],
    }),
    index("volunteer_applications_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("volunteer_applications_user_page").on(
      t.collegeId,
      t.userId,
      t.createdAt,
      t.id,
    ),
    uniqueIndex("volunteer_applications_one_per_user").on(
      t.collegeId,
      t.eventId,
      t.userId,
    ),
  ],
);
export const venues = sqliteTable(
  "venue_resources",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    id: text("id").notNull(),
    name: text("name").notNull(),
    data: text("data").notNull(),
    opens: integer("opens_minutes").notNull(),
    closes: integer("closes_minutes").notNull(),
    increment: integer("increment_minutes").notNull(),
    approvalChain: text("approval_chain").notNull(),
  },
  (t) => [primaryKey({ columns: [t.collegeId, t.id] })],
);
export const bookings = sqliteTable(
  "booking_requests",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    userId: text("user_id").notNull(),
    venueId: text("venue_id").notNull(),
    date: text("date").notNull(),
    start: integer("start_minutes").notNull(),
    end: integer("end_minutes").notNull(),
    status: text("status", {
      enum: [
        "pending",
        "confirmed",
        "declined",
        "expired",
        "cancelled",
        "overridden",
      ],
    })
      .notNull()
      .default("pending"),
    expiresAt: text("expires_at").notNull(),
    data: text("data").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    foreignKey({
      columns: [t.collegeId, t.venueId],
      foreignColumns: [venues.collegeId, venues.id],
    }),
    index("bookings_deadline")
      .on(t.expiresAt, t.collegeId, t.id)
      .where(sql`${t.status}='pending'`),
    index("bookings_owner_keyset").on(t.collegeId, t.userId, t.id),
    index("booking_availability").on(
      t.collegeId,
      t.venueId,
      t.date,
      t.status,
      t.expiresAt,
      t.start,
      t.end,
    ),
  ],
);
export const guards = sqliteTable("transaction_guards", {
  id: text("id").primaryKey(),
  collegeId: text("college_id")
    .notNull()
    .references(() => colleges.id),
  expectedRevision: integer("expected_revision").notNull(),
});
export const mutations = sqliteTable(
  "mutations",
  {
    collegeId: text("college_id").notNull(),
    userId: text("user_id").notNull(),
    id: text("id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    result: text("result").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.userId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
  ],
);
export const audit = sqliteTable(
  "audit_records",
  {
    id: text("id").primaryKey(),
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    userId: text("user_id").notNull(),
    operation: text("operation").notNull(),
    requestId: text("request_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("audit_trace").on(t.collegeId, t.requestId, t.createdAt),
    index("community_operation_limit").on(
      t.collegeId,
      t.userId,
      t.operation,
      t.createdAt,
    ),
  ],
);

// M2: booking workflow configuration and append-only evidence, scoped by college.
export const workflowStaff = sqliteTable(
  "workflow_staff",
  {
    collegeId: text("college_id").notNull(),
    userId: text("user_id").notNull(),
    role: text("role").notNull(),
    departments: text("departments").notNull(),
    venues: text("venues").notNull(),
    clubs: text("clubs").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.userId] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
  ],
);
export const workflowChains = sqliteTable(
  "workflow_chains",
  {
    collegeId: text("college_id").notNull(),
    venueId: text("venue_id").notNull(),
    version: integer("version").notNull(),
    steps: text("steps").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.venueId] }),
    foreignKey({
      columns: [t.collegeId, t.venueId],
      foreignColumns: [venues.collegeId, venues.id],
    }),
  ],
);
export const resourceBlocks = sqliteTable(
  "resource_blocks",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    venueId: text("venue_id").notNull(),
    date: text("date").notNull(),
    start: integer("start_minutes").notNull(),
    end: integer("end_minutes").notNull(),
    data: text("data").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.venueId],
      foreignColumns: [venues.collegeId, venues.id],
    }),
  ],
);
export const bookingAudit = sqliteTable(
  "booking_audit",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    id: text("id").notNull(),
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    index("notice_request_page").on(
      t.collegeId,
      t.requestId,
      t.createdAt,
      t.id,
    ),
  ],
);
export const bookingNotices = sqliteTable(
  "booking_notices",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    id: text("id").notNull(),
    clubId: text("club_id").notNull(),
    requestId: text("request_id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
  },
  (t) => [primaryKey({ columns: [t.collegeId, t.id] })],
);

export const maintenanceRuns = sqliteTable(
  "maintenance_runs",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    ranAt: text("ran_at").notNull(),
    data: text("data").notNull(),
  },
  (t) => [
    index("maintenance_runs_latest").on(
      t.collegeId,
      sql`${t.ranAt} DESC`,
      sql`${t.id} DESC`,
    ),
  ],
);

export const rateBuckets = sqliteTable(
  "rate_buckets",
  {
    scopeHash: text("scope_hash").notNull(),
    bucket: integer("bucket").notNull(),
    n: integer("n").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.scopeHash, t.bucket] }),
    index("rate_bucket_expiry").on(t.bucket),
  ],
);
export const posterVariants = sqliteTable(
  "poster_variants",
  {
    collegeId: text("college_id").notNull(),
    assetId: text("asset_id").notNull(),
    variant: integer("variant").notNull(),
    objectKey: text("object_key").notNull(),
    mime: text("mime").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    size: integer("size").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.assetId, t.variant] }),
    foreignKey({
      columns: [t.collegeId, t.assetId],
      foreignColumns: [assets.collegeId, assets.id],
    }),
  ],
);

export const deliveryClock = sqliteTable("delivery_clock", {
  id: integer("id").primaryKey({ autoIncrement: true }),
});
export const deliveryAudience = sqliteTable(
  "delivery_audience",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    collegeId: text("college_id").notNull(),
    scopeKind: text("scope_kind").notNull(),
    scopeId: text("scope_id").notNull(),
    userId: text("user_id").notNull(),
    status: text("status").notNull(),
    joined: integer("joined").notNull(),
    departed: integer("departed"),
  },
  (t) => [
    uniqueIndex("delivery_active")
      .on(t.collegeId, t.scopeKind, t.scopeId, t.userId)
      .where(sql`${t.departed} IS NULL`),
    index("delivery_page").on(t.collegeId, t.scopeKind, t.scopeId, t.id),
  ],
);
export const notificationOutbox = sqliteTable(
  "notification_outbox",
  {
    id: text("id").primaryKey(),
    collegeId: text("college_id").notNull(),
    eventId: text("event_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    cursorOrder: integer("cursor_order").notNull().default(-1),
    cursorId: text("cursor_id").notNull().default(""),
    createdAt: text("created_at").notNull(),
    availableAt: text("available_at").notNull(),
    done: integer("done").notNull().default(0),
    audienceCutoff: integer("audience_cutoff").notNull().default(1),
    audienceKind: text("audience_kind").notNull().default("all"),
    audienceMode: text("audience_mode").notNull().default("active"),
    clubId: text("club_id").notNull().default(""),
    withLeads: integer("with_leads").notNull().default(0),
    leaseToken: text("lease_token"),
    leaseUntil: text("lease_until"),
    phase: integer("phase").notNull().default(0),
  },
  (t) => [
    index("outbox_ready")
      .on(t.availableAt, t.id)
      .where(sql`NOT ${t.done}`),
  ],
);
export const deliveryGuards = sqliteTable("delivery_guards", {
  id: text("id").primaryKey(),
  jobId: text("job_id").notNull(),
  leaseToken: text("lease_token").notNull(),
});
export const jobCursors = sqliteTable("job_cursors", {
  id: text("id").primaryKey(),
  cursor: text("cursor").notNull().default(""),
});

// M4 real volunteering only. No attendance or award records.
export const volunteerRoles = sqliteTable(
  "volunteer_roles",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    eventId: text("event_id").notNull(),
    clubId: text("club_id").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    spots: integer("spots").notNull(),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    deadlineMs: integer("deadline_ms").notNull(),
    status: text("status", { enum: ["open", "closed", "cancelled"] }).notNull(),
    pauseReason: text("pause_reason").notNull().default(""),
    pauseToken: text("pause_token").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.eventId, t.clubId],
      foreignColumns: [events.collegeId, events.id, events.clubId],
    }),
    index("volunteer_roles_event_page").on(
      t.collegeId,
      t.eventId,
      t.createdAt,
      t.id,
    ),
    index("volunteer_roles_feed_page").on(t.collegeId, t.createdAt, t.id),
  ],
);
export const volunteerRoleApplications = sqliteTable(
  "volunteer_role_applications",
  {
    collegeId: text("college_id").notNull(),
    roleId: text("role_id").notNull(),
    userId: text("user_id").notNull(),
    status: text("status", {
      enum: ["applied", "accepted", "declined", "withdrawn"],
    }).notNull(),
    activeShift: integer("active_shift").notNull().default(0),
    reason: text("reason").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    startMs: integer("start_ms"),
    endMs: integer("end_ms"),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.roleId, t.userId] }),
    foreignKey({
      columns: [t.collegeId, t.roleId],
      foreignColumns: [volunteerRoles.collegeId, volunteerRoles.id],
    }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("volunteer_applicants_page").on(
      t.collegeId,
      t.roleId,
      t.createdAt,
      t.userId,
    ),
    index("volunteer_accepted_role").on(t.collegeId, t.roleId, t.status),
    index("volunteer_accepted_student")
      .on(t.collegeId, t.userId, t.startMs, t.roleId)
      .where(sql`${t.status}='accepted'`),
  ],
);
export const volunteerWriteGuards = sqliteTable(
  "volunteer_write_guards",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    scope: text("scope").notNull(),
    revision: integer("revision").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.collegeId, t.scope] })],
);
export const volunteerChecks = sqliteTable("volunteer_checks", {
  id: text("id").primaryKey(),
  collegeId: text("college_id").notNull(),
  scope: text("scope").notNull(),
  expected: integer("expected").notNull(),
  actorId: text("actor_id").notNull(),
  clubId: text("club_id").notNull(),
  needsLead: integer("needs_lead").notNull(),
});
export const volunteerAudit = sqliteTable(
  "volunteer_audit",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    roleId: text("role_id").notNull(),
    actorId: text("actor_id").notNull(),
    applicationUserId: text("application_user_id"),
    action: text("action").notNull(),
    reason: text("reason").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.roleId],
      foreignColumns: [volunteerRoles.collegeId, volunteerRoles.id],
    }),
    foreignKey({
      columns: [t.collegeId, t.actorId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("volunteer_audit_role").on(t.collegeId, t.roleId, t.createdAt, t.id),
  ],
);

export const accountDeletions = sqliteTable(
  "account_deletions",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id),
    requestedAt: text("requested_at").notNull(),
    finalizeAt: text("finalize_at").notNull(),
    graceHours: integer("grace_hours").notNull(),
    state: text("state").notNull(),
  },
  (t) => [
    index("account_deletion_finalize").on(t.state, t.finalizeAt, t.userId),
  ],
);
export const memberProfiles = sqliteTable(
  "member_profiles",
  {
    collegeId: text("college_id").notNull(),
    userId: text("user_id").notNull(),
    department: text("department").notNull().default(""),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.userId] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
  ],
);
export const collegeSettings = sqliteTable("college_settings", {
  collegeId: text("college_id")
    .primaryKey()
    .references(() => colleges.id),
  revision: integer("revision").notNull().default(1),
  expiryDays: integer("expiry_days").notNull().default(3),
  reminderMinutes: text("reminder_minutes").notNull().default("[60,15]"),
  legacyReminderMinutes: text("legacy_reminder_minutes")
    .notNull()
    .default("[60,15]"),
  updatedAt: text("updated_at").notNull(),
});
export const clubReviews = sqliteTable(
  "club_reviews",
  {
    collegeId: text("college_id").notNull(),
    clubId: text("club_id").notNull(),
    coordinatorId: text("coordinator_id"),
    decision: text("decision").notNull(),
    reason: text("reason").notNull(),
    revision: integer("revision").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.clubId] }),
    foreignKey({
      columns: [t.collegeId, t.clubId],
      foreignColumns: [clubs.collegeId, clubs.id],
    }),
  ],
);
export const adminRevisions = sqliteTable("admin_revisions", {
  collegeId: text("college_id")
    .primaryKey()
    .references(() => colleges.id),
  revision: integer("revision").notNull().default(0),
});
export const administrationAudit = sqliteTable(
  "administration_audit",
  {
    collegeId: text("college_id")
      .notNull()
      .references(() => colleges.id),
    id: text("id").notNull(),
    actorId: text("actor_id").notNull(),
    subjectId: text("subject_id").notNull(),
    operation: text("operation").notNull(),
    reason: text("reason").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    index("administration_audit_page").on(t.collegeId, t.createdAt, t.id),
  ],
);
export const systemNotifications = sqliteTable(
  "system_notifications",
  {
    collegeId: text("college_id").notNull(),
    id: text("id").notNull(),
    userId: text("user_id").notNull(),
    createdAt: text("created_at").notNull(),
    data: text("data").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.id] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
    index("system_notifications_user").on(
      t.collegeId,
      t.userId,
      t.createdAt,
      t.id,
    ),
  ],
);
export const noticeReads = sqliteTable(
  "notice_reads",
  {
    collegeId: text("college_id").notNull(),
    userId: text("user_id").notNull(),
    noticeId: text("notice_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.userId, t.noticeId] }),
    foreignKey({
      columns: [t.collegeId, t.userId],
      foreignColumns: [collegeMemberships.collegeId, collegeMemberships.userId],
    }),
  ],
);

export const bookingReminderSchedule = sqliteTable(
  "booking_reminder_schedule",
  {
    collegeId: text("college_id").notNull(),
    bookingId: text("booking_id").notNull(),
    threshold: integer("threshold").notNull(),
    dueAt: text("due_at").notNull(),
    done: integer("done").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.collegeId, t.bookingId, t.threshold] }),
    foreignKey({
      columns: [t.collegeId, t.bookingId],
      foreignColumns: [bookings.collegeId, bookings.id],
    }).onDelete("cascade"),
    index("booking_reminder_due").on(
      t.done,
      t.dueAt,
      t.collegeId,
      t.bookingId,
      t.threshold,
    ),
  ],
);

export const administrationOutbox = sqliteTable(
  "administration_outbox",
  {
    id: text("id").primaryKey(),
    collegeId: text("college_id").notNull(),
    clubId: text("club_id").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    createdAt: text("created_at").notNull(),
    audienceCutoff: integer("audience_cutoff").notNull(),
    cursorOrder: integer("cursor_order").notNull().default(-1),
    done: integer("done").notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.collegeId, t.clubId],
      foreignColumns: [clubs.collegeId, clubs.id],
    }),
    index("administration_delivery").on(t.done, t.createdAt, t.id),
  ],
);
