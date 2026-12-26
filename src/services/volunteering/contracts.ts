export type VolunteerRole = {
  id: string;
  eventId: string;
  clubId: string;
  title: string;
  description: string;
  spots: number;
  filled: number;
  applicantCount?: number;
  startMs: number;
  endMs: number;
  deadlineMs: number;
  status: "open" | "closed" | "cancelled";
  pauseReason: string;
  revision: number;
  createdAt: string;
  eventTitle: string;
  venue: string;
  ownStatus: ApplicationStatus | null;
  ownRevision: number | null;
};
export type ApplicationStatus =
  "applied" | "accepted" | "declined" | "withdrawn";
export type VolunteerApplication = {
  userId: string;
  name: string;
  year: number;
  status: ApplicationStatus;
  reason: string;
  revision: number;
  createdAt: string;
  overlap: boolean;
};
export type RoleInput = {
  title: string;
  description: string;
  spots: number;
  startMs: number;
  endMs: number;
  deadlineMs: number;
};
export type VolunteerCommand =
  | { kind: "create"; eventId: string; id: string; input: RoleInput }
  | { kind: "edit"; roleId: string; expectedRevision: number; input: RoleInput }
  | {
      kind: "close" | "cancel";
      roleId: string;
      expectedRevision: number;
      reason: string;
    }
  | { kind: "apply"; roleId: string }
  | {
      kind: "withdraw";
      roleId: string;
      expectedRevision: number;
      reason: string;
    }
  | {
      kind: "accept" | "decline";
      roleId: string;
      userId: string;
      expectedRevision: number;
      reason: string;
    };
export type RolePage = { pendingApplicants?:number; items: VolunteerRole[]; nextCursor: string | null };
export type ApplicantPage = {
  items: VolunteerApplication[];
  nextCursor: string | null;
  role: VolunteerRole;
};
export type VolunteerHub = {
  next: VolunteerRole | null;
  hours: 0;
  points: 0;
  certificates: [];
};
