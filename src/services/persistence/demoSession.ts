import {demoData} from "./demoData";
import { addDays, todayIST } from "../../features/bookings/bookingCalendar";
import { COMMUNITY_KEY, readCommunity } from "./communityStorage";
import { STORAGE_KEY, readLegacy } from "./legacyStorage";
import {
  readStorage,
  writeStorage,
  type StoragePort,
} from "./browserStorage";
/** Explicit demo bootstrap only. Never imported by the shared request handler. Existing bytes are never replaced. */
export function initialiseDemoSession(
  storage: StoragePort = demoData,
  now = Date.now(),
) {
  const today = todayIST(now);
  if (readStorage(storage, STORAGE_KEY) === null) {
    const state = readLegacy(storage);
    for (const booking of state.bookings) booking.date = addDays(today, 4);
    writeStorage(storage, STORAGE_KEY, JSON.stringify(state));
  }
  if (readStorage(storage, COMMUNITY_KEY) !== null) return;
  const state = readCommunity(storage);
  state.follows.push({userId:"student-asha",clubId:"ieee"});
  for (const event of state.events) {
    const offset: Record<string, number> = { techfest: 2, robo: 5, alumni: 7 };
    if (!(event.id in offset)) continue;
    const date = addDays(today, offset[event.id]);
    event.details.eventDate = date;
    event.date = date;
    event.details.registrationOpensAt = new Date(now - 86400000).toISOString();
    event.details.registrationClosesAt = `${date}T${event.id === "techfest" ? "16:30" : event.id === "robo" ? "13:30" : "15:30"}:00+05:30`;
    event.details.publishedAt =
      event.details.createdAt =
      event.details.updatedAt =
        new Date(now - (event.id === "robo" ? 5 : 2) * 3600000).toISOString();
  }
  writeStorage(storage, COMMUNITY_KEY, JSON.stringify(state));
}
