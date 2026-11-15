import { events } from "./fixtures";
import type {
  Club,
  CommunityState,
  DemoUser,
  EventDetails,
  EventPost,
  Membership,
  PostInput,
  VolunteerApplication,
} from "./models";
export const demoUsers: DemoUser[] = [
  {id:"staff-faculty",name:"Prof. Kavya",year:0,label:"Faculty coordinator · demo"},
  {id:"staff-hod",name:"Dr. Rao",year:0,label:"HOD · demo"},
  {id:"staff-resource",name:"Kiran",year:0,label:"Resource admin · demo"},
  {id:"staff-super",name:"Dr. Sen",year:0,label:"Super admin · demo"},
  {id:"staff-department",name:"Dr. Meera",year:0,label:"Department reviewer · demo"},

  { id: "student-asha", name: "Asha", year: 2, label: "Asha · student (demo)" },
  { id: "student-ravi", name: "Ravi", year: 1, label: "Ravi · student (demo)" },
  {
    id: "student-meera",
    name: "Meera",
    year: 3,
    label: "Meera · student (demo)",
  },
  { id: "lead-ieee", name: "Isha", year: 3, label: "Isha · IEEE lead (demo)" },
  {
    id: "lead-robotics",
    name: "Arjun",
    year: 3,
    label: "Arjun · Robotics lead (demo)",
  },
];
export const clubs: Club[] = [
  {
    id: "srujana-sample",
    name: "Srujana · Cultural team",
    initials: "SR",
    verified: false,
  },
  { id: "ieee", name: "IEEE Student Branch", initials: "IE", verified: true },
  { id: "robotics", name: "Robotics Club", initials: "RC", verified: true },
  { id: "ecell", name: "E-Cell", initials: "EC", verified: false },
];
export const memberships: Membership[] = [
  { id: "membership-ieee", userId: "lead-ieee", clubId: "ieee", role: "lead" },
  {
    id: "membership-robotics",
    userId: "lead-robotics",
    clubId: "robotics",
    role: "lead",
  },
  {
    id: "membership-asha",
    userId: "student-asha",
    clubId: "ieee",
    role: "member",
  },
];
export const categories = [
  "Technology",
  "Workshop",
  "Culture",
  "Talk",
  "Sports",
  "Community",
] as const;
export const defaultUserId = "student-asha";
export const seedTime = "2026-11-12T03:30:00.000Z";
export function blankInput(): PostInput {
  return {
    title: "",
    category: "Technology",
    caption: "",
    description: "",
    eventDate: "",
    startTime: "",
    endTime: "",
    venueMode: "tbc",
    venueName: "",
    bookingId: "",
    eligibilityRule: "all-students",
    eligibility: "AIT students",
    entryRules: "",
    pricing: "free",
    fee: "",
    registrationOpensAt: "",
    registrationClosesAt: "",
    capacity: null,
    waitlistEnabled: true,
    contact: "",
    posterId: null,
    posterAlt: "",
    posterSample: false,
    volunteerRole: "",
    volunteerPlaces: null,
    volunteerHours: null,
    volunteerCertificate: false,
  };
}
export function blankDetails(
  clubId: string,
  authorId: string,
  now: string,
): EventDetails {
  const { title: _title, ...fields } = blankInput();
  return {
    ...fields,
    clubId,
    authorId,
    status: "draft",
    registrationsClosed: false,
    cancellationReason: "",
    pinnedQuestionId: null,
    seedInterestedCount: 0,
    seedRegistrationCount: 0,
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
    revision: 0,
    historicalDemo: false,
  };
}
export function seedEvents(): EventPost[] {
  return events.map((e) => {
    const clubId =
      e.id === "techfest" ? "ieee" : e.id === "robo" ? "robotics" : "ecell";
    const details = blankDetails(
      clubId,
      clubId === "robotics" ? "lead-robotics" : "lead-ieee",
      seedTime,
    );
    const eventDate =
      e.id === "techfest"
        ? "2026-11-14"
        : e.id === "robo"
          ? "2026-11-17"
          : "2026-11-19";
    return {
      ...e,
      details: {
        ...details,
        status: "published",
        category:
          e.id === "alumni"
            ? "Talk"
            : e.id === "robo"
              ? "Workshop"
              : "Technology",
        caption:
          e.id === "techfest"
            ? "An evening to meet, make and celebrate campus innovation."
            : e.id === "robo"
              ? "Help bring the Robo Workshop to life."
              : "Ideas and stories from our alumni community.",
        description:
          e.id === "techfest"
            ? "Join the IEEE Student Branch for TechFest Opening Night. Explore student projects and meet the campus community. This is a seeded demo event."
            : "A seeded campus event for exploring the CampusEvent demo. Details and participation are stored on this device.",
        eventDate,
        startTime:
          e.id === "techfest" ? "17:00" : e.id === "robo" ? "14:00" : "16:00",
        endTime: e.id === "techfest" ? "20:00" : "18:00",
        venueMode: "external",
        venueName: e.venue,
        entryRules: "Bring your student ID.",
        contact: "Ask the club using the questions sheet.",
        registrationOpensAt: "2026-11-01T00:00:00+05:30",
        registrationClosesAt: `${eventDate}T${e.id === "techfest" ? "16:30" : e.id === "robo" ? "13:30" : "15:30"}:00+05:30`,
        capacity: e.id === "techfest" ? 100 : 40,
        seedInterestedCount: e.id === "techfest" ? 24 : 0,
        seedRegistrationCount: e.going ?? 0,
        publishedAt: seedTime,
        volunteerRole: e.id === "robo" ? "Stage manager" : "",
        volunteerPlaces: e.id === "robo" ? 5 : null,
        volunteerHours: e.id === "robo" ? 4 : null,
        volunteerCertificate: e.id === "robo",
      },
    };
  });
}
export function initialCommunity(
  legacyRegistrations: string[] = [],
  legacyApplications: VolunteerApplication[] = [],
): CommunityState {
  return {
    schemaVersion: 2,
    revision: 0,
    events: [...seedEvents(), structuredClone(feedSrujana)],
    interests: [],
    saved: [],
    follows: [],
    registrations: legacyRegistrations.map((eventId) => ({
      id: `${eventId}:${defaultUserId}`,
      userId: defaultUserId,
      eventId,
      status: "registered",
      createdAt: seedTime,
      changedAt: seedTime,
    })),
    questions: [],
    reports: [],
    updates: [],
    notifications: [],
    company: [],
    connections: [],
    blocks: [],
    volunteerApplications: legacyApplications.map((a) => ({
      ...a,
      userId: defaultUserId,
    })),
    legacyImported: true,
  };
}

// Read-only preview fixture. The feed uses the ended historical demo copy below.
export const historicalSrujana: EventPost = {
  id: "srujana-historical-sample",
  type: "event",
  title: "Live at Srujana",
  club: "Srujana · Cultural team",
  initials: "SR",
  venue: "Venue to be confirmed",
  date: "Sat 24 Oct",
  time: "3 PM",
  details: {
    ...blankDetails("srujana-sample", "sample", seedTime),
    historicalDemo: true,
    category: "Live music · Campus fest",
    caption: "A stage, a crowd, and good music together.",
    description:
      "Historical October artwork supplied for this design preview. Venue, eligibility, entry rules and approval information are not confirmed by this sample.",
    eventDate: "2026-10-24",
    startTime: "15:00",
    posterId: "bundled:srujana",
    posterAlt:
      "Original Srujana live music poster featuring musicians and Saturday 24 October at 3 PM. Historical demo artwork.",
    posterSample: true,
    eligibility: "Eligibility to be confirmed",
    entryRules: "Entry rules to be confirmed",
    contact:
      "Historical design preview only; no organiser contact is provided.",
  },
};

// Included in the feed as an ended historical demo, never as an upcoming event.
export const feedSrujana: EventPost = {
  ...historicalSrujana,
  details: {
    ...historicalSrujana.details,
    status: "published",
    publishedAt: "2026-10-24T09:30:00.000Z",
    registrationsClosed: true,
    waitlistEnabled: false,
  },
};
export function includeFeedCatalog(state: CommunityState): CommunityState {
  if (state.events.some((event) => event.id === feedSrujana.id)) return state;
  return { ...state, events: [...state.events, structuredClone(feedSrujana)] };
}
