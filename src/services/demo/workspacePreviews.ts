import type { SimulatedRole } from "./workspaceSession";
export const staffPreviews: Partial<Record<SimulatedRole, { responsibility: string; title: string; description: string; chain: string[]; next: string }>> = {
  faculty: {
    responsibility: "Review the event purpose, attendance estimate and venue suitability before departmental sign-off.",
    title: "TechFest Opening Night", description: "IEEE Student Branch · Main Auditorium · Saturday, 4–8 PM · about 400 attendees. This illustrative request is awaiting its first faculty review.",
    chain: ["Faculty · awaiting review", "HOD · next", "Resource admin · final"],
    next: "A decision and its reason will move the request to the next configured step in Milestone C.",
  },
  hod: {
    responsibility: "Review requests only when the venue’s approval chain requires HOD sign-off.",
    title: "Why Main Auditorium needs HOD", description: "This sample venue’s chain includes Faculty → HOD → Resource admin. Faculty has reviewed the sample TechFest request; HOD checks departmental suitability before final resource approval.",
    chain: ["Faculty · sample reviewed", "HOD · awaiting review", "Resource admin · final"],
    next: "Venues without an HOD step will not appear in the HOD queue when approvals are implemented.",
  },
  "resource-admin": {
    responsibility: "Manage venue availability and give final approval after the required academic reviews.",
    title: "Main Auditorium · final review", description: "TechFest has sample Faculty and HOD sign-offs. A Chess Club hold occupies 11 AM–1 PM; the proposed TechFest slot is 4–8 PM. These are illustrative calendar entries, not live availability.",
    chain: ["Faculty · sample reviewed", "HOD · sample reviewed", "Resource admin · awaiting review"],
    next: "Final approval, date blocks and priority overrides with affected-club notifications belong to Milestone C.",
  },
  "department-reviewer": {
    responsibility: "Review departmental evidence before any volunteering credit recommendation.",
    title: "TechFest volunteer review", description: "A sample Stage manager shift claims 4 hours. Its attendance evidence has not been collected or verified; this preview awards no hours, points or certificate.",
    chain: ["Shift record · sample only", "Attendance evidence · not collected", "Credit review · not available"],
    next: "Attendance collection and credit decisions remain deferred; this role currently has no working review actions.",
  },
  "super-admin": {
    responsibility: "Configure college resources and ordered approval chains without changing requests already in progress.",
    title: "Main Auditorium · approval chain", description: "The sample chain is Faculty coordinator → HOD → Resource admin. A future edit will apply to new requests only; existing requests retain their chain snapshot.",
    chain: ["1 · Faculty coordinator", "2 · HOD", "3 · Resource admin"],
    next: "Chain editing, staff assignments and audited configuration changes are reserved for Milestone C.",
  },
};
