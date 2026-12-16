import { useEffect, useState } from "react";
import type { AdminPage, AdminCommand } from "../services/account/contracts";
export default function Settings({ token }: { token: string }) {
  const [data, setData] = useState<AdminPage | null>(null),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    const r = await fetch("/api/admin", {
      headers: { "X-Campus-Admin-Session": token },
    });
    const body = await r.json();
    if (!r.ok) throw Error(body.error.message);
    setData(body);
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [token]);
  return (
    <section className="form">
      <h2>College settings</h2>
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">{saved}</p>}
      {data && (
        <form
          key={data.revision}
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setBusy(true);
            setError("");
            setSaved("");
            try {
              const split = (k: string) =>
                String(f.get(k))
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean);
              const cmd: AdminCommand = {
                kind: "settings",
                domains: split("domains"),
                expiryDays: Number(f.get("days")),
                reminderMinutes: split("minutes").map(Number),
                reason: String(f.get("reason")),
                expectedRevision: data.revision,
              };
              const r = await fetch("/api/admin", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-CampusEvent-CSRF": "same-origin",
                  "X-Campus-Admin-Session": token,
                  "Idempotency-Key": crypto.randomUUID(),
                },
                body: JSON.stringify({ ...cmd, confirm: f.has("confirm") }),
              });
              if (!r.ok) throw Error((await r.json()).error.message);
              await load();
              setSaved("Settings saved.");
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Allowed college domains
            <input
              name="domains"
              required
              defaultValue={data.settings.domains.join(", ")}
            />
          </label>
          <label>
            Request expiry (days)
            <input
              type="number"
              name="days"
              min="1"
              max="7"
              required
              defaultValue={data.settings.expiryDays}
            />
          </label>
          <label>
            Reminder times (minutes)
            <input
              name="minutes"
              required
              defaultValue={data.settings.reminderMinutes.join(", ")}
            />
          </label>
          <label>
            Reason
            <textarea name="reason" required minLength={3} maxLength={500} />
          </label>
          <label className="confirm">
            <input type="checkbox" required name="confirm" />
            Confirm this change
          </label>
          <button className="primary" disabled={busy}>
            Save settings
          </button>
        </form>
      )}
      <p>
        <a href="/admin/mentors">Manage mentor assignments</a>
      </p>
    </section>
  );
}
