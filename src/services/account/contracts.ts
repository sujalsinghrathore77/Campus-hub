export interface AccountProfile {
  id: string;
  name: string;
  email: string;
  department: string;
  year: number;
  college: string;
  staffRole: string | null;
  deletionGraceHours?: number;
  hours: 0;
  points: 0;
  certificates: [];
}
export interface NoticeItem {
  id: string;
  title: string;
  text: string;
  createdAt: string;
  read: boolean;
  href: string;
}
export interface NoticePage {
  items: NoticeItem[];
  nextCursor: string | null;
}
export interface CollegeProfile { name:string;shortName:string;departments:string[];semesters:{id:string;name:string;start:string;end:string}[];horizonDays:number;maximumRequestMinutes:number; }
export interface CollegeSettings {
  profile?:CollegeProfile;
  updatedAt?:string|null;
  updatedBy?:string|null;
  revision: number;
  domains: string[];
  expiryDays: number;
  reminderMinutes: number[];
}
export interface AdminPage {
  revision: number;
  clubs: {
    id: string;
    name: string;
    verified: boolean;
    coordinator: string;
    members: number;
    decision: string;
    reason: string;
  }[];
  users: {
    id: string;
    name: string;
    email: string;
    department: string;
    role: string | null;
    clubs: string[];
    departments: string[];
    venues: string[];
  }[];
  venues: { id: string; name: string }[];
  nextCursor: string | null;
  nextUsers: string | null;
  nextVenues: string | null;
  settings: CollegeSettings;
}
export type AdminCommand =
  | {
      kind: "club";
      clubId: string;
      decision: "verify" | "reject";
      reason: string;
      expectedRevision: number;
    }
  | {
      kind: "staff";
      userId: string;
      role:
        | "faculty"
        | "hod"
        | "resource-admin"
        | "department-reviewer"
        | "super-admin"
        | null;
      clubs: string[];
      departments: string[];
      venues: string[];
      reason: string;
      expectedRevision: number;
    }
  | {
      kind: "settings";
      profile?:CollegeProfile;
      domains: string[];
      expiryDays: number;
      reminderMinutes: number[];
      reason: string;
      expectedRevision: number;
    };
export interface DeletionResult {
  deleted: true;
  finalizeAt: string;
  graceHours: number;
}
