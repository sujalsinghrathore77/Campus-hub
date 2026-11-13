import type { CommunityState } from "../../src/data/models";
export const collections: {
  key: keyof CommunityState;
  table: string;
  kind:
    | "event"
    | "follow"
    | "question"
    | "report"
    | "update"
    | "notification"
    | "connection"
    | "block"
    | "personal";
}[] = [
  { key: "events", table: "events", kind: "event" },
  { key: "registrations", table: "registrations", kind: "personal" },
  { key: "interests", table: "interests", kind: "personal" },
  { key: "saved", table: "saved_events", kind: "personal" },
  { key: "follows", table: "follows", kind: "follow" },
  { key: "questions", table: "questions", kind: "question" },
  { key: "reports", table: "moderation_reports", kind: "report" },
  { key: "updates", table: "event_updates", kind: "update" },
  { key: "notifications", table: "notifications", kind: "notification" },
  { key: "company", table: "company_opt_ins", kind: "personal" },
  { key: "connections", table: "connection_requests", kind: "connection" },
  { key: "blocks", table: "user_blocks", kind: "block" },
  {
    key: "volunteerApplications",
    table: "volunteer_applications",
    kind: "personal",
  },
];
export const emptyState = (): CommunityState => ({
  schemaVersion: 2,
  revision: 0,
  events: [],
  registrations: [],
  interests: [],
  saved: [],
  follows: [],
  questions: [],
  reports: [],
  updates: [],
  notifications: [],
  company: [],
  connections: [],
  blocks: [],
  volunteerApplications: [],
  legacyImported: true,
});
export function rowId(row: Record<string, unknown>, kind: string): string {
  return String(
    row.id ??
      JSON.stringify(
        kind === "follow"
          ? [row.userId, row.clubId]
          : kind === "block"
            ? [row.userId, row.blockedUserId]
            : [row.userId, row.eventId],
      ),
  );
}
