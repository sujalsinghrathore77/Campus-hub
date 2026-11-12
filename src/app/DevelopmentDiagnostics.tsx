import { simulateNextAvailabilityFailure } from "../features/bookings/bookingService";
import { useState } from "react";
import { appError } from "../lib/errors";
import { simulateNextStorageFailure } from "../services/persistence/browserStorage";
export function DevelopmentDiagnostics({
  close,
  refresh,
}: {
  close: () => void;
  refresh: () => void;
}) {
  const [crash, setCrash] = useState(false);
  if (crash)
    throw appError(
      "UNEXPECTED",
      "Development recovery test. Your saved data was not changed.",
      "diagnostics",
      "render-test",
    );
  if (!import.meta.env.DEV) return null;
  return (
    <details className="dev-diagnostics">
      <summary>Development diagnostics</summary>
      <p>
        One simulated failure; saved data stays intact. Reload clears pending
        simulations.
      </p>
      <button
        className="chip"
        onClick={() => {
          simulateNextStorageFailure("write");
          close();
        }}
      >
        Fail next save
      </button>
      <button
        className="chip"
        onClick={() => {
          simulateNextStorageFailure("read");
          close();
          refresh();
        }}
      >
        Fail next read
      </button>
      <button
        className="chip"
        onClick={() => {
          simulateNextAvailabilityFailure();
          close();
        }}
      >
        Fail next availability load
      </button>
      <button className="chip" onClick={() => setCrash(true)}>
        Test screen recovery
      </button>
    </details>
  );
}
