import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { adminApi } from "./client";
type Resource = {
  id: string;
  name: string;
  archived: number;
  minimumMinutes: number;
  maximumMinutes: number;
  advanceMinutes: number;
  opens_minutes: number;
  closes_minutes: number;
  blockedUntil?: string;
  resourceAdmin?: string;
  details: { capacity: number; category: string; department?: string };
  steps: { label: string }[];
};
type Booking = {
  id: string;
  eventName: string;
  date: string;
  status: string;
  revision: number;
};
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
export default function Resources({ token }: { token: string }) {
  const [filter, setFilter] = useState("Halls"),
    [rows, setRows] = useState<Resource[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [action, setAction] = useState(""),
    [selected, setSelected] = useState<Resource | null>(null),
    [busy, setBusy] = useState(false),
    [from, setFrom] = useState(today()),
    [to, setTo] = useState(today()),
    [affected, setAffected] = useState<Booking[] | null>(null);
  const sequence = useRef(0);
  async function load(next = "") {
    const version = ++sequence.current;
    const page = await adminApi<{ items: Resource[]; next: string | null }>(
      "resources?" + new URLSearchParams({ filter, cursor: next }),
      token,
    );
    if (sequence.current !== version) return;
    setRows((old) => (next ? [...old, ...page.items] : page.items));
    setCursor(page.next);
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [filter, token]);
  function open(kind: string, row: Resource | null) {
    setAction(kind);
    setSelected(row);
    setError("");
    setNotice("");
    setAffected(null);
    const date = (kind === "unblock-resource" && row?.blockedUntil) || today();
    setFrom(date);
    setTo(date);
  }
  async function review() {
    setError("");
    try {
      const p = await adminApi<{ items: Booking[] }>(
        "resources?" +
          new URLSearchParams({
            id: selected!.id,
            from,
            to,
            archive: action === "archive-resource" ? "1" : "0",
          }),
        token,
      );
      setAffected(p.items);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <div className="tabs filters">
        {["Halls", "Sports", "Labs", "Equipment", "Archived"].map((f) => (
          <button
            key={f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {f}
          </button>
        ))}
        <button className="primary" onClick={() => open("add-resource", null)}>
          + Add resource
        </button>
      </div>
      {error && !action && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="resource-grid">
        {rows.map((r) => (
          <section key={r.id}>
            <div className="resource-title">
              <h2>{r.name}</h2>
              <span
                className={
                  "pill " +
                  (r.archived ? "" : r.blockedUntil ? "pending" : "verified")
                }
              >
                {r.archived
                  ? "Archived"
                  : r.blockedUntil
                    ? "Blocked until " + r.blockedUntil
                    : r.details.category === "Sports"
                      ? "Coming soon"
                      : "Active"}
              </span>
            </div>
            <p>
              {r.details.category} · {r.details.capacity} seats
            </p>
            <p>
              Approval:{" "}
              {r.steps.map((s) => s.label).join(", ") ||
                "Configure chain before booking"}
            </p>
            <p>Resource admin: {r.resourceAdmin || "Not assigned"}</p>
            <div className="tabs">
              {r.archived ? (
                <button onClick={() => open("restore-resource", r)}>
                  Restore
                </button>
              ) : (
                <>
                  <button onClick={() => open("edit-resource", r)}>Edit</button>
                  <button onClick={() => open("block-resource", r)}>
                    Block
                  </button>
                  {r.blockedUntil && (
                    <button onClick={() => open("unblock-resource", r)}>
                      Unblock
                    </button>
                  )}
                  <button onClick={() => open("archive-resource", r)}>
                    Archive
                  </button>
                </>
              )}
            </div>
            {!r.archived && (
              <p>
                <Link to={"/admin/chains?venue=" + encodeURIComponent(r.id)}>
                  Edit approval chain
                </Link>{" "}
                ·{" "}
                <Link
                  to={
                    "/admin/people?tab=invites&venue=" +
                    encodeURIComponent(r.id)
                  }
                >
                  Invite resource admin
                </Link>
              </p>
            )}
          </section>
        ))}
      </div>
      {!rows.length && <p>No resources in this category.</p>}
      {cursor && (
        <button onClick={() => load(cursor).catch((e) => setError(e.message))}>
          Load more resources
        </button>
      )}
      {action && (
        <dialog
          className="form resource-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => setAction("")}
          aria-labelledby="change-title"
        >
          <h2 id="change-title">
            {
              {
                "add-resource": "Add resource",
                "edit-resource": "Edit",
                "archive-resource": "Archive",
                "restore-resource": "Restore",
                "block-resource": "Block",
                "unblock-resource": "Unblock",
              }[action]
            }{" "}
            {selected?.name}
          </h2>
          {error && <p role="alert">{error}</p>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              const f = new FormData(e.currentTarget);
              const data: Record<string, unknown> = {
                action,
                id: selected?.id,
                reason: f.get("reason"),
                confirm: f.has("confirm"),
              };
              if (action.includes("add-") || action.includes("edit-")) {
                for (const name of ["name", "type", "department"])
                  data[name] = f.get(name);
                for (const name of [
                  "capacity",
                  "minimumMinutes",
                  "maximumMinutes",
                  "advanceMinutes",
                ])
                  data[name] = Number(f.get(name));
                for (const name of ["opens", "closes"]) {
                  const [h, m] = String(f.get(name)).split(":").map(Number);
                  data[name] = h * 60 + m;
                }
              } else {
                Object.assign(data, {
                  from,
                  to,
                  outcome: f.get("outcome"),
                  category: f.get("category"),
                  note: f.get("note"),
                  affected: affected?.map((b) => b.id + "@" + b.revision) || [],
                });
              }
              try {
                await adminApi("resources", token, data);
                setAction("");
                setNotice("Resource updated.");
                const category = String(
                  data.type ?? selected?.details.category ?? filter,
                );
                const target =
                  action === "archive-resource" ? "Archived" : category;
                if (target === filter) await load();
                else setFilter(target);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {["add-resource", "edit-resource"].includes(action) ? (
              <>
                <label>
                  Name
                  <input
                    name="name"
                    required
                    maxLength={120}
                    defaultValue={selected?.name}
                  />
                </label>
                <label>
                  Type
                  <select
                    name="type"
                    defaultValue={
                      selected?.details.category ||
                      (filter === "Archived" ? "Halls" : filter)
                    }
                  >
                    {["Halls", "Sports", "Labs", "Equipment"].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Department
                  <input
                    name="department"
                    required
                    defaultValue={selected?.details.department || "ISE"}
                  />
                </label>
                <label>
                  Capacity
                  <input
                    name="capacity"
                    type="number"
                    min={1}
                    max={100000}
                    required
                    defaultValue={selected?.details.capacity || 100}
                  />
                </label>
                {(["opens", "closes"] as const).map((k, i) => (
                  <label key={k}>
                    {i ? "Closing time (IST)" : "Opening time (IST)"}
                    <input
                      name={k}
                      type="time"
                      required
                      defaultValue={
                        selected
                          ? String(
                              Math.floor(
                                selected[
                                  i ? "closes_minutes" : "opens_minutes"
                                ] / 60,
                              ),
                            ).padStart(2, "0") +
                            ":" +
                            String(
                              selected[i ? "closes_minutes" : "opens_minutes"] %
                                60,
                            ).padStart(2, "0")
                          : i
                            ? "20:00"
                            : "09:00"
                      }
                    />
                  </label>
                ))}
                {(
                  [
                    "minimumMinutes",
                    "maximumMinutes",
                    "advanceMinutes",
                  ] as const
                ).map((k, i) => (
                  <label key={k}>
                    {
                      [
                        "Minimum duration (minutes)",
                        "Maximum duration (minutes)",
                        "Advance notice (minutes)",
                      ][i]
                    }
                    <input
                      name={k}
                      type="number"
                      required
                      min={i === 2 ? 0 : 1}
                      defaultValue={selected?.[k] ?? [30, 660, 0][i]}
                    />
                  </label>
                ))}
                <p>
                  After saving, use Edit approval chain and Invite resource
                  admin on the card. New resources cannot be booked until their
                  chain is configured.
                </p>
              </>
            ) : (
              <>
                {action !== "restore-resource" &&
                  action !== "archive-resource" && (
                    <>
                      <label>
                        From
                        <input
                          type="date"
                          required
                          value={from}
                          onChange={(e) => {
                            setFrom(e.target.value);
                            setAffected(null);
                          }}
                        />
                      </label>
                      <label>
                        To
                        <input
                          type="date"
                          required
                          value={to}
                          onChange={(e) => {
                            setTo(e.target.value);
                            setAffected(null);
                          }}
                        />
                      </label>
                    </>
                  )}
                {action === "block-resource" && (
                  <>
                    <label>
                      Block reason
                      <select name="category">
                        {["Maintenance", "Exam", "Official event", "Other"].map(
                          (x) => (
                            <option key={x}>{x}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Note shown to clubs
                      <textarea name="note" required maxLength={500} />
                    </label>
                  </>
                )}
                {["block-resource", "archive-resource"].includes(action) && (
                  <>
                    <button type="button" onClick={review}>
                      Review affected bookings
                    </button>
                    {affected && (
                      <div>
                        <p>
                          {affected.length} bookings and pending requests
                          affected.
                        </p>
                        <ul>
                          {affected.map((b) => (
                            <li key={b.id}>
                              {b.eventName} · {b.date} · {b.status}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <label>
                      Outcome
                      <select name="outcome">
                        <option value="keep">Keep them</option>
                        <option value="cancel">
                          Cancel affected bookings and notify requesters
                        </option>
                      </select>
                    </label>
                    <p>
                      {action === "archive-resource"
                        ? "Cancel future reservations and pending requests to archive this resource. History is retained."
                        : "Kept bookings can still be approved. New bookings are blocked for these dates."}
                    </p>
                  </>
                )}
              </>
            )}
            <label>
              Reason
              <textarea name="reason" required maxLength={500} />
            </label>
            <label className="confirm">
              <input name="confirm" type="checkbox" required />
              Confirm this change
            </label>
            <div className="tabs">
              <button type="button" onClick={() => setAction("")}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  (["block-resource", "archive-resource"].includes(action) &&
                    affected === null)
                }
              >
                {action === "block-resource"
                  ? "Confirm block"
                  : "Save resource change"}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
