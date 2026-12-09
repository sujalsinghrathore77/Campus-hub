import type { Database } from "../types";
import { HttpError } from "./errors";
/** Per adapter/process backpressure, not an identity quota or correctness lock. */
const active = new WeakMap<Database, number>();
export const VOLUNTEER_INFLIGHT = 32;
export async function withVolunteerAdmission<T>(
  db: Database,
  work: () => Promise<T>,
): Promise<T> {
  const n = active.get(db) ?? 0;
  if (n >= VOLUNTEER_INFLIGHT)
    throw new HttpError(
      503,
      "UNAVAILABLE",
      "Volunteer requests are busy. Retry with the same request key.",
    );
  active.set(db, n + 1);
  try {
    return await work();
  } finally {
    active.set(db, (active.get(db) ?? 1) - 1);
  }
}
