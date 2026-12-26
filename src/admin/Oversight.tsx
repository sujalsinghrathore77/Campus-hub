import { useEffect, useState } from "react";
import { adminApi } from "./client";

type Row = {
  id: string;
  title?: string;
  venue?: string;
  club?: string;
  date?: string;
  status?: string;
  text?: string;
  reason?: string;
  reporters?: number;
  earlier?: number;
  operation?: string;
  subject_id?: string;
  created_at?: string;
  removalReason?: string;
};
type Detail = {
  booking: {
    id: string;
    eventName: string;
    status: string;
    revision: number;
    step: number;
    assignedReviewer?: string;
    chain: { id: string; label: string }[];
  };
  history: { id: string; action: string; reason: string; occurredAt: string }[];
  reviewers: { id: string; name: string }[];
  next: string | null;
};
type Page = { items: Row[]; next: string | null };
const bookingFilters = [
  ["all", "All"],
  ["pending", "Pending"],
  ["waiting", "Waiting over 48 hours"],
  ["confirmed", "Confirmed"],
  ["declined", "Declined"],
  ["cancelled", "Cancelled"],
];
const moderationFilters = [
  ["open", "Open reports"],
  ["all", "All reports"],
  ["removed", "Removed"],
  ["log", "Moderation log"],
];
const actions: Record<string, string> = {
  remind: "Remind reviewer",
  reassign: "Reassign step",
  cancel: "Cancel request",
  remove: "Remove",
  keep: "Keep",
  warn: "Warn author",
  restore: "Restore",
};

export default function Oversight({
  token,
  section,
}: {
  token: string;
  section: "bookings" | "moderation";
}) {
  const bookings = section === "bookings",
    filters = bookings ? bookingFilters : moderationFilters;
  const [filter, setFilter] = useState(
    () =>
      filters.find(
        ([key]) => key === new URLSearchParams(location.search).get("filter"),
      )?.[0] ?? filters[0][0],
  );
  const [search, setSearch] = useState({ venue: "", club: "" });
  const [page, setPage] = useState<Page | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const path = (cursor = "") =>
    section + "?" + new URLSearchParams({ filter, ...search, cursor });
  useEffect(() => {
    let current = true;
    setPage(null);
    adminApi<Page>(path(), token)
      .then((result) => {
        if (current) setPage(result);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [section, token, filter, search, refresh]);
  const loadDetail = (id: string, cursor = "") =>
    adminApi<Detail>(
      section + "?" + new URLSearchParams({ id, cursor }),
      token,
    );
  function open(row: Row) {
    setSelected(row);
    setDetail(null);
    setAction("");
    setError("");
    if (bookings)
      loadDetail(row.id)
        .then(setDetail)
        .catch((e) => setError(e.message));
  }
  function close() {
    setSelected(null);
    setAction("");
    setError("");
  }
  const heading =
    selected?.title ?? (bookings ? "Booking request" : "Reported question");
  return (
    <>
      <div className="tabs filters">
        {filters.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={key === filter}
            onClick={() => {
              setError("");
              setFilter(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {bookings && (
        <form
          className="form audit-filters"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setSearch({
              venue: String(f.get("venue")),
              club: String(f.get("club")),
            });
          }}
        >
          <label>
            Venue
            <input name="venue" maxLength={120} />
          </label>
          <label>
            Club
            <input name="club" maxLength={120} />
          </label>
          <button>Apply filters</button>
        </form>
      )}
      {error && !selected && <p role="alert">{error}</p>}
      {success && <p role="status">{success}</p>}
      <section
        aria-label={bookings ? "Booking requests" : "Moderation records"}
      >
        {!page && !error && <p role="status">Loading records…</p>}
        {page && !page.items.length && <p>No matching records.</p>}
        {!!page?.items.length && (
          <table className="oversight-table">
            <thead>
              <tr>
                {(bookings
                  ? ["Request", "Venue and club", "Status"]
                  : filter === "log"
                    ? ["Action", "Reason", "Date"]
                    : ["Content", "Report reason", "Reporters", "Status"]
                ).map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.items.map((row) => (
                <tr key={row.id}>
                  {bookings ? (
                    <>
                      <td>
                        <button onClick={() => open(row)}>{row.title}</button>
                      </td>
                      <td>
                        {row.venue}
                        <br />
                        {row.club}
                        <br />
                        {row.date}
                      </td>
                      <td>{row.status}</td>
                    </>
                  ) : filter === "log" ? (
                    <>
                      <td>{row.operation}</td>
                      <td>{row.reason}</td>
                      <td>{row.created_at}</td>
                    </>
                  ) : (
                    <>
                      <td>
                        <button onClick={() => open(row)}>Question</button>
                      </td>
                      <td>{row.reason}</td>
                      <td>{row.reporters}</td>
                      <td>{row.status}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {page?.next && (
          <button
            onClick={async () => {
              try {
                const result = await adminApi<Page>(path(page.next!), token);
                setPage({
                  items: [...page.items, ...result.items],
                  next: result.next,
                });
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Load more
          </button>
        )}
      </section>
      {selected && (
        <dialog
          className="form resource-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          aria-labelledby="oversight-detail"
          onCancel={close}
        >
          <h2 id="oversight-detail">{heading}</h2>
          {error && <p role="alert">{error}</p>}
          {bookings ? (
            detail?.booking.id === selected.id ? (
              <>
                <h3>Approval chain</h3>
                <ol>
                  {detail.booking.chain.map((step, i) => (
                    <li key={step.id}>
                      {step.label}
                      {i === detail.booking.step &&
                      detail.booking.status === "pending"
                        ? " · current"
                        : ""}
                    </li>
                  ))}
                </ol>
                {detail.booking.assignedReviewer && (
                  <p>
                    Assigned reviewer:{" "}
                    {detail.reviewers.find(
                      (r) => r.id === detail.booking.assignedReviewer,
                    )?.name ?? detail.booking.assignedReviewer}
                  </p>
                )}
                <h3>Request history</h3>
                {detail.history.length ? (
                  detail.history.map((h) => (
                    <p key={h.id}>
                      {h.action} · {h.reason}
                    </p>
                  ))
                ) : (
                  <p>No decisions recorded.</p>
                )}
              </>
            ) : (
              !error && <p role="status">Loading request…</p>
            )
          ) : (
            <>
              <p>{selected.text}</p>
              <p>Report reason: {selected.reason}</p>
              <p>Author’s earlier removals: {selected.earlier}</p>
              {selected.removalReason && (
                <p>Removal reason: {selected.removalReason}</p>
              )}
            </>
          )}
          <div className="tabs">
            {(bookings
              ? detail?.booking.id === selected.id
                ? detail.booking.status === "pending"
                  ? ["remind", "reassign", "cancel"]
                  : detail.booking.status === "confirmed"
                    ? ["cancel"]
                    : []
                : []
              : selected.status === "removed"
                ? ["restore"]
                : ["remove", "keep", "warn"]
            ).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={action === key}
                onClick={() => {
                  setAction(key);
                  setError("");
                }}
              >
                {actions[key]}
              </button>
            ))}
          </div>
          {action && (
            <form
              key={action}
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                setBusy(true);
                setError("");
                setSuccess("");
                try {
                  await adminApi(section, token, {
                    action,
                    id: selected.id,
                    revision: detail?.booking.revision,
                    reviewer: f.get("reviewer"),
                    reason: f.get("reason"),
                    confirm: f.has("confirm"),
                  });
                  setSuccess(actions[action] + " · Saved");
                  close();
                  setRefresh((v) => v + 1);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {action === "reassign" && detail && (
                <>
                  <label>
                    Eligible reviewer
                    <select name="reviewer" required defaultValue="">
                      <option value="">Choose reviewer</option>
                      {detail.reviewers
                        .filter((r) => r.id !== detail.booking.assignedReviewer)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  {detail.next && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const result = await loadDetail(
                            selected.id,
                            detail.next!,
                          );
                          setDetail({
                            ...detail,
                            reviewers: [
                              ...detail.reviewers,
                              ...result.reviewers,
                            ],
                            next: result.next,
                          });
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      More eligible reviewers
                    </button>
                  )}
                </>
              )}
              <label>
                Reason
                <textarea
                  name="reason"
                  required
                  minLength={5}
                  maxLength={500}
                />
              </label>
              <label className="confirm">
                <input type="checkbox" name="confirm" required />
                Confirm this action
              </label>
              <button className="primary" disabled={busy}>
                Save action
              </button>
            </form>
          )}
          <button type="button" onClick={close}>
            Close details
          </button>
        </dialog>
      )}
    </>
  );
}
