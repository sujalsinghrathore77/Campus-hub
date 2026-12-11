import {demoPrefix} from "../../config/staticDemo";
import { appError } from "../../lib/errors";
export type StoragePort = Pick<Storage, "getItem" | "setItem">;
let simulatedFailure: "read" | "write" | null = null;
/** Development only; one failure, in memory. Never alters saved bytes. */
export function simulateNextStorageFailure(operation: "read" | "write") {
  if (import.meta.env.DEV) simulatedFailure = operation;
}
function simulate(operation: "read" | "write") {
  if (import.meta.env.DEV && simulatedFailure === operation) {
    simulatedFailure = null;
    throw new Error("Simulated storage failure");
  }
}
export function readStorage(storage: StoragePort, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    throw appError(
      "STORAGE_READ",
      "Saved data is unavailable. Allow browser storage and retry without resetting.",
      "persistence",
      "read",
    );
  }
}
export function writeStorage(storage: StoragePort, key: string, value: string) {
  try {
    storage.setItem(key, value);
  } catch {
    throw appError(
      "STORAGE_WRITE",
      "Could not save on this device. Check browser storage and retry; no action was completed.",
      "persistence",
      "write",
    );
  }
}
export const browserStorage: StoragePort = {
  getItem(key) {
    simulate("read");
    return globalThis.localStorage.getItem(demoPrefix+key);
  },
  setItem(key, value) {
    simulate("write");
    globalThis.localStorage.setItem(demoPrefix+key, value);
  },
};
