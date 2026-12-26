import type { Booking, LocalNotification } from "../../data/models";
/** Shared approval contracts. Implemented in M2 by workflow/contractAdapter.ts. */
export type StaffRole = "faculty" | "hod" | "resource-admin" | "department-reviewer" | "super-admin";
export type ServiceErrorCode = "VALIDATION" | "PERMISSION" | "NOT_FOUND" | "WRONG_STEP" | "EXPIRED" | "REVISION_CONFLICT" | "SLOT_CONFLICT" | "UNAVAILABLE";
export interface ServiceErrorResponse { error: { code: ServiceErrorCode; message: string; requestId: string; retryable: boolean } }
export interface ApprovalStep { id: string; position: number; role: StaffRole; label: string; reviewerId?: string }
export interface AuditEntry { id: string; actorId: string; occurredAt: string; action: string; reason: string; requestId: string }
export interface ChainHistory { chainVersion: string; steps: ApprovalStep[]; activeStepId: string | null; entries: AuditEntry[] }
export interface BookingQueueItem { purpose:string; department:string; booking: Booking; club: { id: string; name: string }; attendeeCount: number; expiresAt: string; revision: number; activeStepId: string | null }
export interface PendingQueueRequest { venueId?: string; cursor?: string }
export interface PendingQueueResponse { items: BookingQueueItem[]; nextCursor: string | null; serverTime: string }
export interface BookingDetailsRequest { bookingId: string }
export interface BookingDetailsResponse { request: BookingQueueItem; chain: ChainHistory; clashCheck: "clear" | "conflict" | "unavailable"; serverTime: string }
/** Actor, role, college, approval order and server timestamp are never input fields. */
export interface DecisionRequest { bookingId: string; stepId: string; decision: "approve" | "decline"; reason: string; expectedRevision: number; idempotencyKey: string }
export interface DecisionResponse { details: BookingDetailsResponse; auditId: string }
export interface StaffService {
  pending(input: PendingQueueRequest): Promise<PendingQueueResponse>;
  details(input: BookingDetailsRequest): Promise<BookingDetailsResponse>;
  history(input: BookingDetailsRequest): Promise<ChainHistory>;
  decide(input: DecisionRequest): Promise<DecisionResponse>;
}
export interface VolunteerShift { id: string; eventId: string; role: string; startsAt: string; endsAt: string; status: "planned" | "cancelled" | "ended" }
export interface AttendanceEvidence { id: string; shiftId: string; recordedAt: string; source: "check-in" | "spot-check" | "staff-review"; verification: "pending" | "verified" | "rejected" }
export type NotificationContract = Pick<LocalNotification, "id" | "userId" | "createdAt" | "read"> & { kind: "booking" | "shift" | "review"; message: string; subjectId: string };
