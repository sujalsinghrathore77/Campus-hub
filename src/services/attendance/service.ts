import {
  browserStorage,
  readStorage,
  writeStorage,
} from "../persistence/browserStorage";
import { demoWorkspace } from "../demo/workspaceSession";
import { sharedMode } from "../shared/runtime";

import { policy, demoSchedule } from "./policy";
export type Phase =
  | "not_set_up"
  | "set_up"
  | "open"
  | "live"
  | "ended"
  | "submitted"
  | "confirmed";
export type Status =
  "not_yet" | "present" | "needs_review" | "off_site" | "excused";
export type Setup = {
  early: number;
  late: number;
  rounds: number;
  device: string;
  backup: string;
};
export type Person = {
  name: string;
  status: Status;
  timeline: string[];
  notes: string[];
  minutes: number;
};
export type TaskForm = {
  names: string[];
  purpose: string;
  place: string;
  from: string;
  to: string;
};
export type Shift = {
  taskDraft?: TaskForm;
  id: string;
  title: string;
  event: string;
  phase: Phase;
  setup: Setup;
  people: Person[];
  rounds: { until: number; resolved: boolean }[];
};
type Req = {
  id: string;
  shift: string;
  kind: "off-site" | "excuse" | "change" | "list" | "correction";
  detail: string;
  names: string[];
  setup?: Setup;
  status: "sent" | "approved" | "declined";
  reason?: string;
};
export type Model = { version: 1; shifts: Shift[]; requests: Req[] };
export type Action =
  | { type: "setup"; setup: Setup }
  | {
      type:
        "open" | "arrive" | "round" | "replies" | "end" | "submit" | "reset";
    }
  | { type: "note" | "excuse" | "correction"; name: string; text: string }
  | {
      type: "off-site";
      names: string[];
      purpose: string;
      place: string;
      from: string;
      to: string;
    }
  | { type: "save-task-draft"; form: TaskForm }
  | { type: "decision"; id: string; approve: boolean; reason: string };
const key = "campusevent.demo.attendance.v1";
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
export function seed(): Model {
  const names = [
    "Aarav Reddy",
    "Meera Iyer",
    "Karthik N",
    "Sneha K",
    "Rohan P",
    ...Array.from({ length: 37 }, (_, i) => i===0?"Asha":"Demo volunteer " + (i + 6)),
  ];
  return {
    version: 1,
    requests: [],
    shifts: (
      [
        ["stage", "Stage managers", "TechFest Opening Night", "live"],
        ["ushers", "Ushers", "TechFest", "not_set_up"],
        ["crew", "Workshop crew", "Robotics Workshop", "ended"],
        ["hack", "Hackathon crew", "Hackathon", "confirmed"],
      ] as const
    ).map(([id, title, event, phase]) => ({
      id,
      title,
      event,
      phase,
      setup: {
        early: 30,
        late: 15,
        rounds: 2,
        device: "Aarav’s phone",
        backup: "",
      },
      rounds: [],
      people: names.map((name, i) => {
        const status: Status =
          phase === "not_set_up"
            ? "not_yet"
            : i < 5
              ? (
                  [
                    "present",
                    "needs_review",
                    phase === "ended" ? "needs_review" : "not_yet",
                    "off_site",
                    "excused",
                  ] as const
                )[i]
              : i < 35
                ? "present"
                : i < 40
                  ? phase === "ended"
                    ? "needs_review"
                    : "not_yet"
                  : "needs_review";
        return {
          name,
          status,
          minutes:
            ["present", "needs_review"].includes(status) && i !== 2 ? 112 : 0,
          notes: [],
          timeline: [
            status === "needs_review"
              ? i === 2
                ? "No check-in"
                : "Spot check missed"
              : status === "present"
                ? "Simulated verified check-in"
                : status.replace("_", " "),
          ],
        };
      }),
    })),
  };
}
export function transition(
  model: Model,
  id: string,
  a: Action,
  role: string,
  now = Date.now(),
): Model {
  const m = structuredClone(model),
    s = m.shifts.find((x) => x.id === id);
  check(s, "Shift unavailable.");
  const person = (name: string) => {
    const p = s.people.find((x) => x.name === name);
    check(p, "Choose a volunteer on this shift.");
    return p;
  };
  const request = (
    kind: Req["kind"],
    detail: string,
    names: string[] = [],
    setup?: Setup,
  ) =>
    m.requests.push({
      kind,
      detail,
      names,
      setup,
      id: crypto.randomUUID(),
      shift: id,
      status: "sent",
    });
  if (a.type === "decision") {
    check(role === "faculty", "Only faculty decide requests.");
    const r = m.requests.find(
      (x) => x.id === a.id && x.shift === id && x.status === "sent",
    );
    check(r, "Request already decided.");
    check(a.approve || a.reason.trim(), "Enter a decline reason.");
    r.status = a.approve ? "approved" : "declined";
    r.reason = a.reason.trim();
    if (r.kind === "list") s.phase = a.approve ? "confirmed" : "ended";
    else if (a.approve) {
      if (r.kind === "change" && r.setup) s.setup = r.setup;
      for (const n of r.names) {
        const p = person(n);
        if (r.kind === "off-site") p.status = "off_site";
        if (r.kind === "excuse") p.status = "excused";
        p.timeline.push("Faculty approved " + r.kind);
      }
    }
    return m;
  }
  check(role === "lead", "Switch to Club lead to manage this shift.");
  if (a.type === "reset") {
    m.shifts[m.shifts.indexOf(s)] = seed().shifts.find((x) => x.id === id)!;
    m.requests = m.requests.filter((x) => x.shift !== id);
    return m;
  }
  check(
    !["submitted", "confirmed"].includes(s.phase),
    "The submitted list is read-only.",
  );
  switch (a.type) {
    case "setup": {
      const v = a.setup;
      check(
        [v.early, v.late, v.rounds].every(Number.isInteger) &&
          v.early >= 0 &&
          v.early <= policy.earlyMax &&
          v.late >= 0 &&
          v.late <= policy.lateMax &&
          v.rounds >= 1 &&
          v.rounds <= policy.roundsMax &&
          v.device.trim(),
        "Check the setup limits and door device.",
      );
      if (["open", "live"].includes(s.phase))
        request("change", "Attendance setup change", [], v);
      else {
        check(
          ["set_up", "not_set_up"].includes(s.phase),
          "Shift already ended.",
        );
        s.setup = v;
        s.phase = "set_up";
      }
      break;
    }
    case "open":
      check(s.phase === "set_up", "Save setup first.");
      s.phase = "open";
      break;
    case "arrive":
      check(["open", "live"].includes(s.phase), "Open check-in first.");
      s.phase = "live";
      {
        const p = s.people.find((x) => x.status === "not_yet");
        check(p, "All arrivals simulated.");
        p.status = "present";
        p.timeline.push("Simulated verified check-in");
      }
      break;
    case "round":
      check(
        s.phase === "live" &&
          s.rounds.length < s.setup.rounds &&
          !s.rounds.some((r) => !r.resolved),
        "No spot check available.",
      );
      s.rounds.push({
        until: now + policy.replySeconds * 1000,
        resolved: false,
      });
      break;
    case "replies": {
      const r = s.rounds.find((x) => !x.resolved);
      check(s.phase === "live" && r, "Start a round first.");
      r.resolved = true;
      s.people
        .filter((p) => p.status === "present")
        .forEach((p, i) => {
          if (i % 2 === 0 || now > r.until) {
            p.status = "needs_review";
            p.timeline.push("Spot check missed · needs review");
          } else p.timeline.push("Simulated reply verified");
        });
      break;
    }
    case "end":
      check(["live", "open"].includes(s.phase), "Shift is not open.");
      s.phase = "ended";
      for (const p of s.people)
        if (p.status === "not_yet") {
          p.status = "needs_review";
          p.timeline.push("No check-in");
        }
      break;
    case "submit":
      check(s.phase === "ended", "End the shift before submitting.");
      s.phase = "submitted";
      request("list", "Confirm submitted list");
      break;
    case "note":
    case "excuse":
    case "correction": {
      const p = person(a.name);
      check(a.text.trim(), "Enter a note or reason.");
      if (a.type === "note") p.notes.push(a.text.trim());
      else request(a.type, a.text.trim(), [p.name]);
      break;
    }
    case "save-task-draft":
      check(
        ["set_up", "live", "open"].includes(s.phase),
        "Tasks must be assigned before the shift ends.",
      );
      a.form.names.forEach(person);
      s.taskDraft = structuredClone(a.form);
      break;
    case "off-site":
      check(
        ["set_up", "live", "open"].includes(s.phase),
        "Tasks must be assigned before the shift ends.",
      );
      check(
        a.names.length &&
          a.purpose.trim() &&
          [a.from, a.to].every((t) => /^\d\d:[0-5]\d$/.test(t)) &&
          a.from >= demoSchedule[id].from &&
          a.from < a.to &&
          a.to <= demoSchedule[id].to,
        "Choose volunteers and a time inside the scheduled shift.",
      );
      a.names.forEach(person);
      delete s.taskDraft;
      request(
        "off-site",
        [a.purpose, a.from + "–" + a.to, a.place].filter(Boolean).join(" · "),
        a.names,
      );
      break;
    default:
      throw Error("Unknown attendance action.");
  }
  return m;
}
function validateModel(m: Model) {
  const strings = (a: unknown) =>
    Array.isArray(a) && a.every((x) => typeof x === "string");
  check(
    m?.version === 1 && Array.isArray(m.shifts) && Array.isArray(m.requests),
    "Unknown attendance format.",
  );
  for (const s of m.shifts) {
    check(
      Object.hasOwn(demoSchedule, s.id) &&
        [
          "not_set_up",
          "set_up",
          "open",
          "live",
          "ended",
          "submitted",
          "confirmed",
        ].includes(s.phase) &&
        typeof s.title === "string" &&
        typeof s.event === "string",
      "Invalid shift.",
    );
    check(
      s.setup &&
        [s.setup.early, s.setup.late, s.setup.rounds].every(Number.isInteger) &&
        typeof s.setup.device === "string" &&
        typeof s.setup.backup === "string",
      "Invalid setup.",
    );
    check(
      Array.isArray(s.people) &&
        s.people.every(
          (p) =>
            typeof p.name === "string" &&
            [
              "not_yet",
              "present",
              "needs_review",
              "off_site",
              "excused",
            ].includes(p.status) &&
            strings(p.timeline) &&
            strings(p.notes) &&
            Number.isFinite(p.minutes),
        ),
      "Invalid volunteer.",
    );
    check(
      Array.isArray(s.rounds) &&
        s.rounds.every(
          (r) => typeof r.resolved === "boolean" && Number.isFinite(r.until),
        ),
      "Invalid round.",
    );
  }
  check(
    m.requests.every(
      (r) =>
        m.shifts.some((s) => s.id === r.shift) &&
        typeof r.id === "string" &&
        typeof r.detail === "string" &&
        ["off-site", "excuse", "change", "list", "correction"].includes(
          r.kind,
        ) &&
        ["sent", "approved", "declined"].includes(r.status) &&
        strings(r.names),
    ),
    "Invalid request.",
  );
}
export function resolveExpired(model: Model, now: number) {
  const m = structuredClone(model);
  for (const s of m.shifts)
    if (
      s.phase === "live" &&
      s.rounds.some((r) => !r.resolved && r.until <= now)
    ) {
      s.rounds
        .filter((r) => r.until <= now)
        .forEach((r) => (r.resolved = true));
      for (const p of s.people)
        if (p.status === "present") {
          p.status = "needs_review";
          p.timeline.push("Reply window ended · needs review");
        }
    }
  return m;
}
export class AttendanceUnavailable extends Error {
  readonly code = "NOT_AVAILABLE";
  constructor() {
    super("Attendance check-in is coming later");
  }
}
export interface AttendanceService {
  load(): Model;
  apply(id: string, action: Action): Promise<Model>;
}
export const attendance: AttendanceService = {
  load() {
    if (sharedMode) throw new AttendanceUnavailable();
    const raw = readStorage(browserStorage, key);
    if (!raw) return seed();
    let m: Model;
    try {
      m = JSON.parse(raw);
      validateModel(m);
    } catch {
      throw Error(
        "Saved attendance could not be read. Your saved records have been preserved.",
      );
    }
    return resolveExpired(m, Date.now());
  },
  async apply(id, a) {
    const save = () => {
      const next = transition(this.load(), id, a, demoWorkspace.read().role);
      validateModel(next);
      writeStorage(browserStorage, key, JSON.stringify(next));
      return next;
    };
    return navigator.locks ? navigator.locks.request(key, save) : save();
  },
};
