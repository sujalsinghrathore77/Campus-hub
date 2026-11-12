import { seedBooking } from "../../data/fixtures";
import type { DemoState } from "../../data/models";
import { appError } from "../../lib/errors";
import {
  browserStorage,
  readStorage,
  writeStorage,
  type StoragePort,
} from "./browserStorage";
import { validLegacyState } from "./validation";
export const STORAGE_KEY = "campusevent.demo.v1";
export function readLegacy(storage: StoragePort = browserStorage): DemoState {
  const raw = readStorage(storage, STORAGE_KEY);
  if (raw === null)
    return {
      registrations: [],
      applications: [],
      bookings: [structuredClone(seedBooking)],
    };
  try {
    const value: unknown = JSON.parse(raw);
    if (validLegacyState(value)) return value;
  } catch {
    /* Preserve the original bytes on parse and shape failures. */
  }
  throw appError(
    "STORAGE_CORRUPT",
    "Saved booking and application data could not be read. It has been preserved; repair it before continuing.",
    "bookings",
    "read",
  );
}
export function saveLegacy(state: DemoState) {
  readLegacy();
  writeStorage(browserStorage, STORAGE_KEY, JSON.stringify(state));
  return state;
}
