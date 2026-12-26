import { demoWorkspace } from "../../services/demo/workspaceSession";
import { attendance } from "../../services/attendance/service";
import { request, sharedMode } from "../../services/shared/runtime";
import { browserStorage } from "../../services/persistence/browserStorage";
import { exclusiveDemo } from "../../services/persistence/demoData";
import { community } from "../../services/communityService";
import { volunteerSummary } from "../../data/fixtures";
import type {
  VolunteerApplication,
  VolunteerRole,
} from "../../services/volunteering/contracts";

type Assignment = {
  student: string;
  mentor: string;
  by: string;
  from: string;
  to: string | null;
};
type Log = {
  student: string;
  actor: string;
  at: string;
  event?: string;
  club?: string;
  shared?: boolean;
};
type State = { assignments: Assignment[]; acks: Log[]; consents: Log[] };
export type Item = {
  event_id: string;
  title: string;
  day: string;
  kind: string;
  status: string;
  minutes?: number;
  resultId?: string;
};
export type RecordView = {
  semesters?:{id:string;name:string}[];
  id: string;
  name: string;
  usn: string;
  studentProfile?: {email: string; phone: string; requestedMentor: string | null};
  year: number;
  department?: string;
  attendanceRate?: number;
  mentor: string;
  events: number;
  minutes: number;
  points: number;
  rows: Item[];
  next: string | null;
  pending?: Item[];
};
type Student = { id: string; name: string; usn: string };
const faculty = "staff-faculty",
  key = "campusevent.mentoring.v1";
const people: Student[] = [
  "Aarav Reddy",
  "Meera Iyer",
  "Karthik N",
  "Sneha K",
  "Rohan P",
  ...Array.from({ length: 17 }, (_, i) => "Demo volunteer " + (i + 7)),
  "Ananya M",
  "Dev S",
  "Anil P",
  "Leela R",
  "Vikram K",
  "Sana B",
  "Asha",
  "Ravi",
].map((name, i) => ({
  id:
    name === "Asha"
      ? "student-asha"
      : name === "Ravi"
        ? "student-ravi"
        : name === "Meera Iyer"
          ? "student-meera"
          : "mentee-" + String(i + 1).padStart(2, "0"),
  name,
  usn: "1AY24IS" + String(101 + i),
}));
const mentors = [
  { id: faculty, name: "Prof. Kavya" },
  { id: "demo-faculty-2", name: "Prof. Anand" },
];
function state(): State {
  const raw = browserStorage.getItem(key);
  return raw
    ? JSON.parse(raw)
    : {
        assignments: people.slice(0, 28).map((s) => ({
          student: s.id,
          mentor: faculty,
          by: "staff-super",
          from: "2026-01-01",
          to: null,
        })),
        acks: [],
        consents: [],
      };
}
function permit(ok: unknown) {
  if (!ok) throw Error("This action is unavailable to this account.");
}
function assignment(s: State, id: string) {
  return s.assignments.find((a) => a.student === id && !a.to);
}
function page<T>(rows: T[], after: string, id: (r: T) => string) {
  const sorted = rows
    .filter((r) => id(r) > after)
    .sort((a, b) => (id(a) < id(b) ? -1 : 1));
  return {
    items: sorted.slice(0, 20),
    next: sorted.length > 20 ? id(sorted[19]) : null,
  };
}
function localRecord(s: State, id: string): RecordView {
  const person = people.find((p) => p.id === id),
    name = person?.name ?? community.currentUser().name;
  const data = community.read() as ReturnType<typeof community.read> & {
    recruitment?: (VolunteerRole & { applications: VolunteerApplication[] })[];
  };
  const rows: Item[] = [];
  function add(eventId: string, kind: string, status: string) {
    const e = data.events.find((e) => e.id === eventId);
    if (e)
      rows.push({
        event_id: e.id,
        title: e.title,
        day: e.details.eventDate,
        kind,
        status,
      });
  }
  data.registrations
    .filter((r) => r.userId === id && r.status === "registered")
    .forEach((r) => add(r.eventId, "Registered", "Registered"));
  data.events
    .filter(
      (e) =>
        e.details.authorId === id &&
        ["published", "closed", "archived"].includes(e.details.status),
    )
    .forEach((e) => add(e.id, "Organised", "Organised"));
  data.recruitment
    ?.filter((r) =>
      r.applications.some((a) => a.userId === id && a.status === "accepted"),
    )
    .forEach((r) => add(r.eventId, "Volunteering", "Accepted"));
  const pending: Item[] = [];
  let minutes = 0,
    credited = 0,
    eligible = 0;
  for (const shift of attendance
    .load()
    .shifts.filter((x) => x.phase === "confirmed")) {
    const p = shift.people.find((x) => x.name === name);
    if (!p) continue;
    const linked = data.events.find((e) => e.title === shift.event);
    const date =
      linked?.details.eventDate ?? (shift.id === "hack" ? "2026-10-01" : "");
    const active = assignment(s, id);
    const acknowledged =
      active &&
      s.acks.some(
        (a) =>
          a.actor === active.mentor && a.event === shift.id && a.student === id,
      );
    if (p.status !== "excused") {
      eligible++;
      if (p.minutes > 0) credited++;
    }
    const item = {
      event_id: linked?.id ?? shift.event,
      resultId: shift.id,
      title: shift.event,
      kind: "Volunteering",
      status: acknowledged ? "Mentor acknowledged" : "Faculty confirmed",
      day: date,
      minutes: p.minutes,
    };
    rows.push(item);
    minutes += p.minutes;
    if (!acknowledged) pending.push(item);
  }
  rows.sort(
    (a, b) =>
      b.day.localeCompare(a.day) || a.event_id.localeCompare(b.event_id),
  );
  return {
    id,
    name,
    usn: person?.usn ?? "",
    year: id === "student-asha" ? 2 : 3,
    department: "ISE",
    attendanceRate: eligible
      ? Math.round((100 * credited) / eligible)
      : undefined,
    mentor: mentors.find((m) => m.id === assignment(s, id)?.mentor)?.name ?? "",
    events: new Set(rows.map((x) => x.event_id)).size,
    minutes,
    points: id === "student-asha" ? volunteerSummary.points : 0,
    rows,
    next: null,
    pending,
  };
}
const url = (op: string, params: Record<string, string>) =>
  "/api/contributions/" + op + "?" + new URLSearchParams(params);
export type Roster = {
  rows: (Student & { events: number; minutes?: number; pending?: number })[];
  total: number;
  counts: Record<string, number>;
  pending: number;
  next: string | null;
};
export async function roster(
  filter = "All",
  search = "",
  after = "",
): Promise<Roster> {
  if (sharedMode) return request(url("roster", { filter, search, after }));
  const actor = demoWorkspace.read();
  permit(actor.role === "faculty");
  const s = state(),
    all = people
      .filter((p) => assignment(s, p.id)?.mentor === actor.userId)
      .map((p) => {
        const r = localRecord(s, p.id);
        return {
          ...p,
          events: r.events,
          minutes: r.minutes,
          pending: r.pending!.length,
        };
      });
  const result = page(
    all.filter(
      (r) =>
        (r.name + r.usn).toLowerCase().includes(search.toLowerCase()) &&
        (filter === "All" ||
          (filter === "Active"
            ? r.events > 0
            : filter === "To confirm"
              ? r.pending > 0
              : r.events === 0)),
    ),
    after,
    (r) => r.id,
  );
  return {
    rows: result.items,
    total: all.length,
    counts: {
      All: all.length,
      Active: all.filter((r) => r.events > 0).length,
      "To confirm": all.filter((r) => r.pending > 0).length,
      "No activity": all.filter((r) => !r.events).length,
    },
    next: result.next,
    pending: all.reduce((n, r) => n + r.pending, 0),
  };
}
export async function record(
  student = "",
  filter = "All",
  semester = "",
  after = "",
  club = "",
): Promise<RecordView> {
  if (sharedMode)
    return request(
      url("record", {
        ...(student ? { student } : {}),
        filter,
        semester,
        after,
        club,
      }),
    );
  const actor = demoWorkspace.read(),
    id = student || actor.userId,
    s = state();
  permit(
    id === actor.userId ||
      (actor.role === "faculty" &&
        assignment(s, id)?.mentor === actor.userId) ||
      (actor.role === "lead" &&
        community.leadMemberships().some((m) => m.clubId === club) &&
        s.consents.filter((c) => c.student === id && c.club === club).at(-1)
          ?.shared),
  );
  const result = localRecord(s, id);
  result.rows = result.rows.filter(
    (r) =>
      (filter === "All" || r.kind === filter) &&
      (!semester ||
        semester ===
          r.day.slice(0, 4) + (r.day.slice(5, 7) < "07" ? "-01-01" : "-07-01")),
  );
  return result;
}
export type Choices = {
  students: { id: string; name: string; mentor: string | null }[];
  mentors: { id: string; name: string }[];
  next: string | null;
  mentorNext: string | null;
};
export async function choices(
  assigned: boolean,
  after = "",
  mentorAfter = "",
): Promise<Choices> {
  if (sharedMode)
    return request(
      url("assignments", {
        assigned: assigned ? "1" : "0",
        after,
        mentorAfter,
      }),
    );
  permit(["hod", "super-admin"].includes(demoWorkspace.read().role));
  const s = state(),
    result = page(
      people
        .map((p) => ({ ...p, mentor: assignment(s, p.id)?.mentor ?? null }))
        .filter((p) => !!p.mentor === assigned),
      after,
      (p) => p.id,
    );
  return {
    mentors,
    students: result.items,
    next: result.next,
    mentorNext: null,
  };
}
export async function assign(students: string[], mentor: string) {
  if (sharedMode) return request(url("assignments", {}), { students, mentor });
  await exclusiveDemo(() => {
    const actor = demoWorkspace.read();
    permit(
      ["hod", "super-admin"].includes(actor.role) &&
        mentors.some((m) => m.id === mentor) &&
        students.length &&
        students.every((id) => people.some((p) => p.id === id)),
    );
    const s = state(),
      now = new Date().toISOString();
    for (const student of new Set(students)) {
      const prev = assignment(s, student);
      if (prev?.mentor === mentor) continue;
      if (prev) prev.to = now;
      s.assignments.push({
        student,
        mentor,
        by: actor.userId,
        from: now,
        to: null,
      });
    }
    browserStorage.setItem(key, JSON.stringify(s));
  });
}
export async function acknowledge(event: string, student?: string) {
  permit(!sharedMode);
  return exclusiveDemo(() => {
    const a = demoWorkspace.read(),
      s = state();
    permit(
      a.role === "faculty" &&
        (!student || assignment(s, student)?.mentor === a.userId),
    );
    for (const p of people.filter(
      (p) =>
        assignment(s, p.id)?.mentor === a.userId &&
        (!student || student === p.id),
    )) {
      for (const result of localRecord(s, p.id).pending ?? []) {
        if ((student ? result.resultId : result.event_id) === event)
          s.acks.push({
            event: result.resultId,
            student: p.id,
            actor: a.userId,
            at: new Date().toISOString(),
          });
      }
    }
    browserStorage.setItem(key, JSON.stringify(s));
  });
}
export async function consent(
  club: string,
  shared?: boolean,
): Promise<boolean> {
  if (sharedMode) {
    if (shared !== undefined)
      await request(url("consent", {}), { club, shared });
    return (await request<{ shared: boolean }>(url("consent", { club })))
      .shared;
  }
  const a = demoWorkspace.read();
  permit(["student", "member", "lead"].includes(a.role));
  return exclusiveDemo(() => {
    const s = state();
    if (shared !== undefined) {
      s.consents.push({
        student: a.userId,
        actor: a.userId,
        club,
        shared,
        at: new Date().toISOString(),
      });
      browserStorage.setItem(key, JSON.stringify(s));
    }
    return !!s.consents
      .filter((c) => c.student === a.userId && c.club === club)
      .at(-1)?.shared;
  });
}
