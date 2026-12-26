export type FeedFilter = "All" | "Club events" | "Volunteer calls";
export type VenueCategory = "Halls" | "Sports" | "Labs" | "Equipment";
export interface CampusEvent {
  id: string;
  type: "event" | "volunteer";
  title: string;
  club: string;
  initials: string;
  venue: string;
  date: string;
  time: string;
  going?: number;
}
export interface Venue {
  id: string;
  name: string;
  capacity: number;
  location: string;
  category: VenueCategory;
  availability: string;
  tone: "green" | "amber" | "red";
  approvals: string[];
}
export interface Booking {
  expiresAt?: string;
  id: string;
  venueId: string;
  eventName: string;
  date: string;
  start: number;
  end: number;
  recruit: boolean;
  status: "pending" | "confirmed" | "declined" | "cancelled" | "expired" | "overridden";
  createdAt: string;
}
export interface VolunteerApplication {
  eventId: string;
  role: string;
  status: "applied";
}
export interface Certificate {
  id: string;
  title: string;
  month: string;
  status: "Approved" | "In review";
  description: string;
}
export interface DemoState {
  registrations: string[];
  applications: VolunteerApplication[];
  bookings: Booking[];
}
export interface ScheduleBlock {
  start: number;
  end: number;
  label: string;
  kind: "held" | "blocked" | "booked";
}

// Publishing extends the original CampusEvent, keeping the existing fixtures and flows.
export interface DemoUser {
  id: string;
  name: string;
  year: number;
  label: string;
}
export interface Club {
  id: string;
  name: string;
  initials: string;
  verified: boolean;
}
export interface Membership {
  id: string;
  userId: string;
  clubId: string;
  role: "lead" | "member";
}
export type EventLifecycle = "draft" | "published" | "cancelled" | "archived";
export type EligibilityRule = "all-students" | "year-1" | "club-members";
export type UpdateKind =
  | "general"
  | "time"
  | "venue"
  | "deadline"
  | "cancellation";
export interface EventDetails {
  draftDeletedAt?: string;
  leadArchivedAt?: string;
  linkedBookingId?: string;
  venueState?: "changed";
  venueChangedReason?: string;
  venueChangedAt?: string;
  postKind?: "announcement";
  announcementAudience?: "college" | "club-members";
  clubId: string;
  authorId: string;
  status: EventLifecycle;
  category: string;
  caption: string;
  description: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  venueMode: "tbc" | "external" | "booking";
  venueName: string;
  bookingId: string;
  eligibilityRule: EligibilityRule;
  eligibility: string;
  entryRules: string;
  pricing: "free" | "paid";
  fee: string;
  registrationOpensAt: string;
  registrationClosesAt: string;
  capacity: number | null;
  waitlistEnabled: boolean;
  contact: string;
  posterId: string | null;
  posterAlt: string;
  posterSample: boolean;
  volunteerRole: string;
  volunteerPlaces: number | null;
  volunteerHours: number | null;
  volunteerCertificate: boolean;
  registrationsClosed: boolean;
  registrationEnabled?: true;
  registrationsPaused?: true;
  cancellationReason: string;
  pinnedQuestionId: string | null;
  seedInterestedCount: number;
  seedRegistrationCount: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  revision: number;
  historicalDemo: boolean;
}
export type EventPost = CampusEvent & {
  details: EventDetails;
  venueBooking?: {id:string;clubId:string;venueId:string;venueName:string;capacity:number;status:Booking["status"];date:string;startTime:string;endTime:string};
  sharedCounts?: {
    interested: number;
    registered: number;
    waitlisted: number;
    unanswered: number;
  };
};
export type PostInput = Pick<CampusEvent, "title"> &
  Pick<
    EventDetails,
    | "postKind"
    | "registrationEnabled"
    | "announcementAudience"
    | "category"
    | "caption"
    | "description"
    | "eventDate"
    | "startTime"
    | "endTime"
    | "venueMode"
    | "venueName"
    | "bookingId"
    | "eligibilityRule"
    | "eligibility"
    | "entryRules"
    | "pricing"
    | "fee"
    | "registrationOpensAt"
    | "registrationClosesAt"
    | "capacity"
    | "waitlistEnabled"
    | "contact"
    | "posterId"
    | "posterAlt"
    | "posterSample"
    | "volunteerRole"
    | "volunteerPlaces"
    | "volunteerHours"
    | "volunteerCertificate"
  >;
export interface PosterAsset {
  id: string;
  blob: Blob;
  name: string;
  mime: string;
  width: number;
  height: number;
  createdAt: string;
}
export interface UserEventRecord {
  userId: string;
  eventId: string;
}
export interface Follow {
  userId: string;
  clubId: string;
}
export type RegistrationStatus =
  | "registered"
  | "waitlisted"
  | "cancelled"
  | "event-cancelled";
export interface Registration extends UserEventRecord {
  id: string;
  status: RegistrationStatus;
  createdAt: string;
  changedAt: string;
}
export interface OrganiserReply {
  userId: string;
  clubId: string;
  text: string;
  createdAt: string;
}
export interface EventQuestion extends UserEventRecord {
  id: string;
  text: string;
  createdAt: string;
  reply: OrganiserReply | null;
  deletedAt: string | null;
  hiddenReason: string | null;
  adminRemovalReason?: string;
}
export interface ModerationReport {
  id: string;
  questionId: string;
  userId: string;
  reason: string;
  createdAt: string;
}
export interface OrganiserUpdate {
  id: string;
  eventId: string;
  clubId: string;
  kind: UpdateKind;
  text: string;
  createdAt: string;
}
export interface LocalNotification {
  id: string;
  userId: string;
  eventId: string;
  title: string;
  text: string;
  createdAt: string;
  read: boolean;
}
export interface CompanyOptIn extends UserEventRecord {
  createdAt: string;
}
export interface ConnectionRequest {
  id: string;
  eventId: string;
  fromUserId: string;
  toUserId: string;
  status: "pending" | "accepted" | "declined" | "blocked";
  createdAt: string;
}
export interface UserBlock {
  userId: string;
  blockedUserId: string;
}
export interface CommunityState {
  schemaVersion: 2;
  revision: number;
  events: EventPost[];
  interests: UserEventRecord[];
  saved: UserEventRecord[];
  follows: Follow[];
  registrations: Registration[];
  questions: EventQuestion[];
  reports: ModerationReport[];
  updates: OrganiserUpdate[];
  notifications: LocalNotification[];
  company: CompanyOptIn[];
  connections: ConnectionRequest[];
  blocks: UserBlock[];
  volunteerApplications: (VolunteerApplication & { userId: string })[];
  legacyImported: boolean;
}
