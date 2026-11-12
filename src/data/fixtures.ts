import type {
Booking,
CampusEvent,
Certificate,
ScheduleBlock,
Venue,
} from "./models";
export const events: CampusEvent[] = [
  {
    id: "techfest",
    type: "event",
    title: "TechFest Opening Night",
    club: "IEEE Student Branch",
    initials: "IE",
    venue: "Main Auditorium",
    date: "Sat 14 Nov",
    time: "5 PM",
    going: 86,
  },
  {
    id: "robo",
    type: "volunteer",
    title: "5 stage managers for Robo Workshop",
    club: "Robotics Club",
    initials: "RC",
    venue: "ECE Seminar Hall",
    date: "Mon 17 Nov",
    time: "2–6 PM",
  },
  {
    id: "alumni",
    type: "event",
    title: "Alumni Talk Series",
    club: "E-Cell",
    initials: "EC",
    venue: "ANA Seminar Hall",
    date: "Thu 19 Nov",
    time: "4 PM",
  },
];
export const venues: Venue[] = [
  {
    id: "main-auditorium",
    name: "Main Auditorium",
    capacity: 800,
    location: "Block A",
    category: "Halls",
    availability: "Free after 6 PM today",
    tone: "green",
    approvals: ["Faculty", "HOD", "Admin"],
  },
  {
    id: "ana",
    name: "ANA Seminar Hall",
    capacity: 120,
    location: "ANA Block",
    category: "Halls",
    availability: "Free now",
    tone: "green",
    approvals: ["Block in-charge"],
  },
  {
    id: "mech",
    name: "Mech Seminar Hall",
    capacity: 100,
    location: "Mech Block",
    category: "Halls",
    availability: "Held 2 PM",
    tone: "amber",
    approvals: ["Block in-charge", "HOD"],
  },
  {
    id: "ece",
    name: "ECE Seminar Hall",
    capacity: 110,
    location: "ECE Block",
    category: "Halls",
    availability: "Free now",
    tone: "green",
    approvals: ["Block in-charge"],
  },
  {
    id: "library",
    name: "Library Conference",
    capacity: 40,
    location: "Library",
    category: "Halls",
    availability: "Booked today",
    tone: "red",
    approvals: ["Librarian"],
  },
  {
    id: "sports-ground",
    name: "Sports ground",
    capacity: 200,
    location: "Sports Block",
    category: "Sports",
    availability: "Free now",
    tone: "green",
    approvals: ["Sports in-charge"],
  },
  {
    id: "indoor-court",
    name: "Indoor court",
    capacity: 60,
    location: "Sports Block",
    category: "Sports",
    availability: "Held 2 PM",
    tone: "amber",
    approvals: ["Sports in-charge"],
  },
  {
    id: "computer-lab",
    name: "Computer Lab",
    capacity: 40,
    location: "Block B",
    category: "Labs",
    availability: "Free now",
    tone: "green",
    approvals: ["Lab in-charge", "HOD"],
  },
  {
    id: "innovation-lab",
    name: "Innovation Lab",
    capacity: 30,
    location: "Block C",
    category: "Labs",
    availability: "Free now",
    tone: "green",
    approvals: ["Lab in-charge"],
  },
];
// Historical screenshot reference only. The booking calendar is generated in bookingCalendar.ts.
export const historicalScreenshotDates = [
  { date: "2026-11-12", day: "Thu", number: "12", state: "free" },
  { date: "2026-11-13", day: "Fri", number: "13", state: "free" },
  { date: "2026-11-14", day: "Sat", number: "14", state: "partly" },
  { date: "2026-11-15", day: "Sun", number: "15", state: "free" },
  { date: "2026-11-16", day: "Mon", number: "16", state: "busy" },
];
export const certificates: Certificate[] = [
  {
    id: "hackathon",
    title: "Hackathon crew",
    month: "Oct 2026",
    status: "Approved",
    description:
      "Seeded demo certificate for helping the Hackathon crew. Status: Approved.",
  },
  {
    id: "nss",
    title: "NSS drive",
    month: "Nov 2026",
    status: "In review",
    description:
      "Seeded demo certificate for the NSS drive. Status: In review. No approval actions are available in this phase.",
  },
];
export const volunteerSummary = { hours: 34, goal: 40, points: 280 };
export const seedBooking: Booking = {
  id: "seed-ece",
  venueId: "ece",
  eventName: "Campus club meetup",
  date: "2026-11-17",
  start: 14,
  end: 18,
  recruit: false,
  status: "pending",
  createdAt: "2026-11-10T09:00:00Z",
};
export function fixtureSchedule(
  venueId: string,
  date: string,
): ScheduleBlock[] {
  if (date === "2026-11-16" || (venueId === "library" && date === "2026-11-14"))
    return [
      { start: 9, end: 20, label: "Booked · Campus programme", kind: "booked" },
    ];
  if (date === "2026-11-14")
    return [
      { start: 11, end: 13, label: "Held · Chess Club", kind: "held" },
      { start: 13, end: 16, label: "Blocked · Semester exam", kind: "blocked" },
    ];
  return [];
}
