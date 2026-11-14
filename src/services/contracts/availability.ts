import type { ScheduleBlock } from "../../data/models";
export interface AvailabilityRequest { venueId: string; date: string }
export interface AvailabilityResponse extends AvailabilityRequest {
  serverTime: string; min: string; max: string;
  hours: { opens: number; closes: number; increment: number };
  blocks: ScheduleBlock[];
}
export interface AvailabilityService { load(input: AvailabilityRequest): Promise<AvailabilityResponse> }
export class AvailabilityError extends Error {
  constructor(readonly code: "UNAVAILABLE" | "PERMISSION" | "VALIDATION", message: string, readonly requestId = "") { super(message); this.name="AvailabilityError"; }
}
export const availabilityConflicts = (value: Pick<AvailabilityResponse,"blocks">,start: number,end: number) => value.blocks.some(b=>start<b.end && end>b.start);
