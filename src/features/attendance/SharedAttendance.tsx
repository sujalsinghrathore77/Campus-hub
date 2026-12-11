import { useEffect, useState } from "react";
import { volunteering } from "../../services/volunteering/client";
import type { VolunteerRole } from "../../services/volunteering/contracts";
import { Card } from "../../components/ui";

export function SharedAttendance({ clubId }: { clubId?: string }) {
  const [roles, setRoles] = useState<VolunteerRole[]>([]);
  const [cursor, setCursor] = useState(""),
    [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    volunteering
      .roles({ manage: "1", cursor })
      .then((page) => {
        if (!active) return;
        const accepted = page.items.filter(
          (r) => r.filled > 0 && (!clubId || r.clubId === clubId),
        );
        setRoles((old) => (cursor ? [...old, ...accepted] : accepted));
        setNext(page.nextCursor);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cursor, clubId, retry]);
  return (
    <section className="lead-stack">
      <h2>Attendance check-in is coming later</h2>
      {roles.map((r) => (
        <Card key={r.id}>
          <strong>{r.title}</strong>
          <p>
            {r.eventTitle} · {r.filled} accepted
          </p>
          <button disabled>Open attendance</button>
        </Card>
      ))}
      {loading && <p role="status">Loading accepted shifts…</p>}
      {error && (
        <p role="alert">
          {error} <button onClick={() => setRetry((n) => n + 1)}>Retry</button>
        </p>
      )}
      {!error && !loading && !roles.length && (
        <p>No accepted shifts on this page.</p>
      )}
      {!error && next && (
        <button disabled={loading} onClick={() => setCursor(next)}>
          More shifts
        </button>
      )}
    </section>
  );
}
