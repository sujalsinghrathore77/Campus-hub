import {
  includeFeedCatalog,
  initialCommunity,
} from "../../data/communityFixtures";
import type { CommunityState, VolunteerApplication } from "../../data/models";
import { appError } from "../../lib/errors";
import { readStorage, type StoragePort } from "./browserStorage";
import { STORAGE_KEY } from "./legacyStorage";
import { migrateOptionalV2Fields } from "./migrations";
import { communityIssue, validCommunityState } from "./validation";
export const COMMUNITY_KEY = "campusevent.community.v2";
export function readCommunity(
  storage: StoragePort,
  key = COMMUNITY_KEY,
  includeCatalog = true,
): CommunityState {
  const raw = readStorage(storage, key);
  if (raw === null) {
    // Import recognised legacy personal records only; legacy bytes remain untouched.
    const oldRaw = readStorage(storage, STORAGE_KEY);
    let registrations: string[] = [],
      applications: VolunteerApplication[] = [];
    if (oldRaw !== null) {
      try {
        const old = JSON.parse(oldRaw);
        if (Array.isArray(old.registrations))
          registrations = old.registrations.filter(
            (id: unknown): id is string => typeof id === "string",
          );
        if (Array.isArray(old.applications))
          applications = old.applications.filter(
            (a: VolunteerApplication) =>
              a &&
              typeof a.eventId === "string" &&
              typeof a.role === "string" &&
              a.status === "applied",
          );
      } catch {
        /* The booking adapter reports damaged legacy data; do not reset it. */
      }
    }
    return initialCommunity(registrations, applications);
  }
  let issue = "json";
  try {
    const state: unknown = migrateOptionalV2Fields(JSON.parse(raw));
    if (validCommunityState(state))
      return includeCatalog ? includeFeedCatalog(state) : state;
    issue = communityIssue(state);
  } catch {
    /* Neither parse nor schema failure writes to storage. */
  }
  throw appError(
    "STORAGE_CORRUPT",
    "Saved community data could not be read. It has been preserved. Export or repair it before continuing; nothing was reset.",
    "community",
    `read:${issue}`,
  );
}
