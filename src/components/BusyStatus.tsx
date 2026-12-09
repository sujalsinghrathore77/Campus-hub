import { useSyncExternalStore } from "react";
import { busySnapshot, subscribeBusy } from "../services/shared/busy";
export function BusyStatus() {
  const busy = useSyncExternalStore(subscribeBusy, busySnapshot, () => false);
  return busy ? (
    <p className="m5-busy" role="status">
      Busy, trying again
    </p>
  ) : null;
}
