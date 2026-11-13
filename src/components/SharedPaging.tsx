import { useState } from "react";
import {
  hasMoreShared,
  loadMoreShared,
  session,
  sharedMode,
} from "../services/shared/runtime";
export function SharedPaging({ details = false }: { details?: boolean }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (
    !sharedMode ||
    !(details ? session?.page.nextDetailOffset != null : hasMoreShared())
  )
    return null;
  return (
    <div className="shared-paging">
      <button
        className="chip"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await loadMoreShared(
              details
                ? (session?.page.nextDetailOffset ?? undefined)
                : undefined,
            );
            setError("");
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Loading…" : details ? "Load more records" : "Load more events"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
