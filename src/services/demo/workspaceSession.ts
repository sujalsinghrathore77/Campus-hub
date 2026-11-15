import { staffDemoIds } from "../workflow/demoStore";
import { demoUsers, memberships, clubs } from "../../data/communityFixtures";
import { appError } from "../../lib/errors";
import { browserStorage, readStorage, writeStorage, type StoragePort } from "../persistence/browserStorage";
import { COMMUNITY_KEY } from "../persistence/communityStorage";
import { sharedMode } from "../shared/runtime";

export const simulatedRoles = [
  { id: "student", label: "Student" },
  { id: "member", label: "Club member" },
  { id: "lead", label: "Club lead" },
  { id: "faculty", label: "Faculty coordinator" },
  { id: "hod", label: "HOD" },
  { id: "resource-admin", label: "Resource admin" },
  { id: "department-reviewer", label: "Department reviewer" },
  { id: "super-admin", label: "Super admin" },
] as const;
export type SimulatedRole = typeof simulatedRoles[number]["id"];
export interface DemoSession { version: 1; role: SimulatedRole; userId: string; studentId: string }
export const DEMO_SESSION_KEY = COMMUNITY_KEY + ":user";
const student = (id: unknown) => typeof id === "string" && id.startsWith("student-") && demoUsers.some(u => u.id === id && !memberships.some(m => m.userId === id && m.role === "lead"));
export function isSimulatedRole(value: unknown): value is SimulatedRole {
  return simulatedRoles.some(r => r.id === value);
}
/** Additive upgrade of the existing user key. No event/booking records are rewritten. */
export function decodeDemoSession(raw: string | null): DemoSession {
  if (!raw || !raw.startsWith("{")) {
    const userId = demoUsers.some(u => u.id === raw) ? raw! : "student-asha";
    return { version: 1, role: student(userId) ? "student" : "lead", userId, studentId: student(userId) ? userId : "student-asha" };
  }
  try {
    const s = JSON.parse(raw);
    const expectedUser = s.role === "lead" ? "lead-ieee" : s.role === "member" ? "student-asha" : staffDemoIds[s.role] ?? s.studentId;
    if (s.version === 1 && isSimulatedRole(s.role) && student(s.studentId) && (s.userId === expectedUser || (staffDemoIds[s.role] && s.userId === s.studentId))) return {...s,userId:expectedUser};
  } catch { /* Preserve damaged bytes; never silently replace them. */ }
  throw appError("STORAGE_CORRUPT", "The simulated session could not be read. Saved actions have been preserved; repair the session before switching.", "workspace", "read");
}
export class DemoWorkspaceService {
  constructor(private storage: StoragePort, private enabled: boolean, private changed: () => void = () => {}) {}
  private assertDemo() {
    if (!this.enabled) throw appError("PERMISSION", "Simulated roles are available only in the local demo. Shared roles come from the server.", "workspace", "role");
  }
  read() {
    this.assertDemo();
    return decodeDemoSession(readStorage(this.storage, DEMO_SESSION_KEY));
  }
  select(role: SimulatedRole) {
    this.assertDemo();
    if (!isSimulatedRole(role)) throw appError("VALIDATION", "Choose a listed simulated role.", "workspace", "select");
    const current = this.read();
    const next: DemoSession = { version: 1, role, studentId: current.studentId, userId: role === "lead" ? "lead-ieee" : role === "member" ? "student-asha" : staffDemoIds[role] ?? current.studentId };
    // One atomic localStorage write changes identity + role together, then notifies subscribers.
    writeStorage(this.storage, DEMO_SESSION_KEY, JSON.stringify(next));
    this.changed();
    return next;
  }
  affiliations() {
    const { userId } = this.read();
    return memberships.filter(m => m.userId === userId).map(m => ({ ...m, clubName: clubs.find(c => c.id === m.clubId)?.name ?? m.clubId }));
  }
}
export const demoWorkspace = new DemoWorkspaceService(browserStorage, !sharedMode, () => window.dispatchEvent(new Event("campusevent:community-change")));
