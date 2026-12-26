import type { WorkflowState } from "./engine";
export interface WorkflowCommitted {
  id: string;
  status: string;
  revision: number;
  venueId?: string;
  eventId?: string;
  step?: number;
  approvalLabels?: string[];
  expiresAt?: string;
}
export function workflowCommitted(
  state: WorkflowState,
  id: string,
): WorkflowCommitted {
  const booking = state.requests.find((x) => x.id === id);
  if (booking)
    return {
      id,
      status: booking.status,
      revision: booking.revision,
      venueId: booking.venueId,
      ...(booking.eventId ? { eventId: booking.eventId } : {}),
      step: booking.step,
      approvalLabels: (booking.chain??[]).map(step=>step.label),
      expiresAt: booking.expiresAt,
    };
  const venue = state.venues.find((x) => x.id === id);
  return {
    id,
    status: venue ? "configured" : "blocked",
    revision: venue?.version ?? state.revision,
    venueId: venue?.id,
  };
}
