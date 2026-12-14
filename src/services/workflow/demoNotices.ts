import { scope, type WorkflowAudit, type WorkflowState } from "./engine";

/** Local adapter equivalent of the booking_audit delivery trigger. */
export function addDemoBookingNotices(s: WorkflowState, audit: WorkflowAudit) {
  const b = s.requests.find((r) => r.id === audit.requestId);
  if (!b) return;
  const next = b.chain[b.step];
  function send(userId: string, kind: string, message: string) {
    const id = JSON.stringify([
      "booking",
      s.collegeId,
      b!.id,
      b!.step,
      kind,
      userId,
    ]);
    if (!s.notices.some((n) => n.id === id))
      s.notices.push({
        id,
        userId,
        clubId: b!.clubId,
        requestId: b!.id,
        message,
        createdAt: audit.occurredAt,
      });
  }
  if (
    (audit.action === "submit" || audit.action === "approve") &&
    b.status === "pending" &&
    next
  ) {
    for (const reviewer of s.reviewers)
      if (
        reviewer.id !== b.ownerId &&
        reviewer.role === next.role &&
        scope(reviewer, b)
      )
        send(reviewer.id, "review", "Awaiting your approval · " + next.label);
    if (audit.action === "approve")
      send(
        b.ownerId,
        "progress",
        audit.previousState.slice("pending:".length) +
          " approved. Next: " +
          next.label,
      );
  }
  if (["override", "expire", "decline"].includes(audit.action)) {
    for (const step of s.audit)
      if (
        step.requestId === b.id &&
        step.action === "approve"
      )
        send(step.actorId, audit.action, audit.newState + " · " + audit.reason);
  }
}
