import type {
  CommunityState,
  DemoState,
  DemoUser,
  Club,
  Membership,
  Venue,
} from "../src/data/models";
export interface Result<T = Record<string, unknown>> {
  success: boolean;
  results: T[];
  meta: { changes?: number };
}
export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T = Record<string, unknown>>(): Promise<Result<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<Result>;
}
export interface Database {
  withAccountWrite?<T>(userId:string,work:()=>Promise<T>):Promise<T>;
  readonly inCommunityWrite?: boolean;
  readonly scopedCommunityWrite?: boolean;
  withCommunityWrite?<T>(
    a: Account,
    operation: string,
    args: unknown[],
    work: () => Promise<T>,
  ): Promise<T>;
  readonly dialect?: "postgres" | "sqlite";
  prepare(sql: string): Statement;
  batch<T = Record<string, unknown>>(
    statements: Statement[],
  ): Promise<Result<T>[]>;
}
export interface Bucket {
  put(
    key: string,
    body: ArrayBuffer | Uint8Array,
    options?: unknown,
  ): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<void>;
}
export interface Env {
  productionInviteRequired?: boolean;
  authenticatedPreviewUser?: string;
  CAMPUS_PREVIEW_IDENTITIES?: string;
  CAMPUS_ACCOUNT_DELETION_GRACE_HOURS?: string;
  CAMPUS_GOOGLE_SIGNIN_PATH?: string;
  CAMPUS_RATE_UNAUTH_IP_LIMIT?: string;
  CAMPUS_RATE_CAMPUS_IP_LIMITS?: string;
  CAMPUS_DATABASE_PROVIDER?: string;
  DATA?: import("./data/types").HotData;
  CAMPUS_MAINTENANCE_USER_ID?: string;
  DB?: Database;
  BUCKET?: Bucket;
  HOLD_TTL_MINUTES?: string;
  CAMPUS_PILOT_CONFIG?: string;
  CAMPUS_OPERATOR_CONFIG?: string;
  CAMPUS_STAFF_CONFIG?: string;
  BOOKING_REMINDER_MINUTES?: string;
  BOOKING_LEGACY_REMINDER_MINUTES?: string;
}
export interface Identity {
  id: string;
  email: string;
  name: string;
}
export interface Account extends Identity {
  externalLeadOnly?: boolean;
  externalStaffOnly?: boolean;
  collegeId: string;
  collegeName: string;
  year: number;
  pilot: boolean;
}
export interface Directory {
  users: DemoUser[];
  clubs: Club[];
  memberships: Membership[];
}
export interface Snapshot {
  collegeId: string;
  revision: number;
  state: CommunityState;
  directory: Directory;
  bookings: (DemoState["bookings"][number] & {
    userId: string;
    expiresAt: string;
  })[];
  venues: (Venue & {
    opens: number;
    closes: number;
    increment: number;
    approvalChain: string[];
  })[];
}
export interface SharedSession {
  externalStaffOnly?: boolean;
  posterUploads?: boolean;
  externalLeadOnly?: boolean;
  bookingRole?: string;
  unreadBookingNotices?: boolean;
  unreadNotifications?: number;
  user: DemoUser;
  college: { id: string; name: string; pilot: boolean };
  clubs: Club[];
  memberships: Membership[];
  users: DemoUser[];
  venues: Snapshot["venues"];
  state: CommunityState;
  bookings: DemoState;
  serverTime: string;
  page: {
    nextCursor: string | null;
    limit: number;
    nextDetailOffset: number | null;
    nextDetailCursor?: string | null;
    nextDirectoryCursor?: string | null;
  };
}
