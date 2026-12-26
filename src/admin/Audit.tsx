import { useEffect, useRef, useState } from "react";
import { adminApi } from "./client";
type Entry = {
  id: string;
  actor_id: string;
  subject_id: string;
  operation: string;
  reason: string;
  created_at: string;
  data: unknown;
};
export default function Audit({ token }: { token: string }) {
  const [query, setQuery] = useState(""),
    [rows, setRows] = useState<Entry[]>([]),
    [next, setNext] = useState<string | null>(null),
    [error, setError] = useState(""),
    [selected, setSelected] = useState<Entry | null>(null);
  const sequence = useRef(0);
  async function load(cursor = "") {
    const version = ++sequence.current;
    const page = await adminApi<{ items: Entry[]; next: string | null }>(
      "audit?" + query + "&cursor=" + encodeURIComponent(cursor),
      token,
    );
    if (version !== sequence.current) return;
    setRows((old) => (cursor ? [...old, ...page.items] : page.items));
    setNext(page.next);
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [query, token]);
  return (
    <>
      <form
        className="form audit-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          setRows([]);
          setNext(null);
          const values = new FormData(e.currentTarget);
          const params = new URLSearchParams(
            [...values.entries()].map(([k, v]) => [k, String(v)]),
          ).toString();
          if (params === query) load().catch((e) => setError(e.message));
          else setQuery(params);
        }}
      >
        <h2>Filter audit log</h2>
        {["actor", "action", "entity"].map((k) => (
          <label key={k}>
            {k[0].toUpperCase() + k.slice(1)}
            <input name={k} maxLength={160} />
          </label>
        ))}
        <label>
          From (IST)
          <input type="date" name="from" />
        </label>
        <label>
          To (IST)
          <input type="date" name="to" />
        </label>
        <button>Apply filters</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <button
        onClick={async () => {
          try {
            const r = await fetch("/api/admin/console/audit.csv?" + query, {
              headers: { "X-Campus-Admin-Session": token },
            });
            if (!r.ok) throw Error("Export failed.");
            const url = URL.createObjectURL(await r.blob()),
              link = document.createElement("a");
            link.href = url;
            link.download = "campusevent-audit.csv";
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        Export current filter (up to 5,000 rows)
      </button>
      <section aria-label="Audit entries">
        {!rows.length && <p>No audit entries match these filters.</p>}
        {rows.map((r) => (
          <div className="row" key={r.id}>
            <div>
              <strong>{r.operation}</strong>
              <p>
                {r.actor_id} ·{" "}
                {new Date(r.created_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}
              </p>
              <small>{r.subject_id}</small>
            </div>
            <button onClick={() => setSelected(r)}>Details</button>
          </div>
        ))}
        {next && (
          <button onClick={() => load(next).catch((e) => setError(e.message))}>
            Load more audit entries
          </button>
        )}
      </section>
      {selected && (
        <dialog
          aria-label="Audit details"
          className="form audit-detail"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => setSelected(null)}
        >
          <h2>{selected.operation}</h2>
          <p>Reason: {selected.reason}</p>
          <h3>Before and after</h3>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {JSON.stringify(selected.data, null, 2)}
          </pre>
          <p>
            Sensitive fields are excluded. Older entries may not contain before
            and after values.
          </p>
          <button onClick={() => setSelected(null)}>Close details</button>
        </dialog>
      )}
    </>
  );
}
