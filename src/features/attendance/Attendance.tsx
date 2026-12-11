import { demoSchedule } from "../../services/attendance/policy";
import { SharedAttendance } from "./SharedAttendance";
import { useEffect, useState, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  attendance,
  type Action,
  type Model,
  type Person,
  type Shift,
} from "../../services/attendance/service";
import { demoWorkspace } from "../../services/demo/workspaceSession";
import { sharedMode } from "../../services/shared/runtime";
import { StaffSheet } from "../workflow/StaffChrome";
import { Badge, Card } from "../../components/ui";
const base = "/club/volunteers/attendance/";
const labels = {
  not_yet: "Not yet",
  present: "Present",
  needs_review: "Needs review",
  off_site: "Off-site",
  excused: "Excused",
  live: "Live now",
  open: "Check-in open",
  ended: "Needs review",
  not_set_up: "Not set up",
  set_up: "Set up",
  submitted: "Submitted",
  confirmed: "Faculty confirmed",
};
const tones: Record<string, string> = {
  live: "dark",
  open: "green",
  present: "green",
  confirmed: "green",
  not_yet: "amber",
  ended: "amber",
  not_set_up: "amber",
  needs_review: "amber",
  excused: "neutral",
};
const actionLink = (s: Shift, path: string, label: string) => (
  <Link className="button link-button" to={base + s.id + "/" + path}>
    {label}
  </Link>
);
export function Attendance({ faculty = false }: { faculty?: boolean }) {
  const { id, view } = useParams(),
    [q] = useSearchParams(),
    [model, setModel] = useState<Model>(),
    [error, setError] = useState(""),
    [sheet, setSheet] = useState(""),
    [selected, setSelected] = useState<Person>(),
    [filter, setFilter] = useState("All"),
    [limit, setLimit] = useState(5),
    [tick, setTick] = useState(Date.now()),
    [notice, setNotice] = useState(""),
    [saving, setSaving] = useState(false),
    lock = useRef(false);
  function load() {
    try {
      setModel(attendance.load());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    setSheet("");
    setSelected(undefined);
    setFilter("All");
    setLimit(5);
    setNotice("");
  }, [id, view]);
  useEffect(() => {
    load();
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage", load);
  }, []);
  useEffect(() => {
    if (
      model?.shifts.some(
        (s) =>
          s.id === id &&
          s.phase === "live" &&
          s.rounds.some((r) => !r.resolved && r.until <= tick),
      )
    )
      load();
  }, [tick, id, model]);
  useEffect(() => {
    if (view !== "door" && view !== "live") return;
    const i = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(i);
  }, [view]);
  if (sharedMode)
    return (
      <SharedAttendance
        key={q.get("club")}
        clubId={q.get("club") ?? undefined}
      />
    );
  if (demoWorkspace.read().role !== (faculty ? "faculty" : "lead"))
    return (
      <p role="alert">Switch to the assigned role in the demo workspace.</p>
    );
  if (!model) return <p role="status">{error || "Loading shifts…"}</p>;
  const shift = model.shifts.find((s) => s.id === id),
    locked = shift && ["submitted", "confirmed"].includes(shift.phase);
  async function act(a: Action, target = id) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setNotice("");
    try {
      setModel(await attendance.apply(target!, a));
      setError("");
      setSheet("");
      setNotice(
        a.type === "setup"
          ? ["live", "open"].includes(shift?.phase ?? "")
            ? "Change sent to faculty."
            : "Attendance setup saved."
          : a.type === "end"
            ? "Shift ended. Review the list before submitting."
            : "Saved in this demo.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  const alert = (
    <>
      {error && <p role="alert">{error}</p>}
      {(saving || notice) && <p role="status">{saving ? "Saving…" : notice}</p>}
    </>
  );
  if (faculty)
    return (
      <section className="lead-stack">
        <h1>Attendance requests</h1>
        {alert}
        {!model.requests.some((r) => r.status === "sent") && (
          <p>No requests awaiting review.</p>
        )}
        {model.requests.map((r) => (
          <Card key={r.id}>
            <h2>{r.detail}</h2>
            <p>
              {r.names.join(", ")} · {r.status}
            </p>
            {r.kind === "list" &&
              model.shifts
                .find((s) => s.id === r.shift)
                ?.people.map((p) => (
                  <p key={p.name}>
                    {p.name} · {labels[p.status]} · {p.notes.join(", ")}
                  </p>
                ))}
            {r.status === "sent" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void act(
                    {
                      type: "decision",
                      id: r.id,
                      approve:
                        (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                          "value",
                        ) === "approve",
                      reason: String(f.get("reason")),
                    },
                    r.shift,
                  );
                }}
              >
                <label>
                  Decision reason
                  <input name="reason" />
                </label>
                <button className="button secondary" value="decline">
                  Decline
                </button>
                <button className="button" value="approve">
                  Approve
                </button>
              </form>
            )}
          </Card>
        ))}
      </section>
    );
  if (!id)
    return (
      <div className="lead-stack shift-list">
        {model.shifts.map((s) => (
          <Card
            key={s.id}
            className={
              "lead-card shift-" +
              s.phase +
              (s.phase === "live" ? " lead-lime" : "")
            }
          >
            <Badge tone={tones[s.phase]}>{labels[s.phase]}</Badge>
            <h2>{s.title}</h2>
            <p>
              {s.event} · {demoSchedule[s.id].label}
            </p>
            {s.phase === "live" && (
              <>
                <strong>
                  {s.people.filter((p) => p.status === "present").length} of{" "}
                  {s.people.length} present
                </strong>
                <progress
                  aria-label="Currently present"
                  value={s.people.filter((p) => p.status === "present").length}
                  max={s.people.length}
                />
              </>
            )}
            <div className="compact-actions">
              {actionLink(
                s,
                s.phase === "not_set_up"
                  ? "setup"
                  : ["ended", "submitted", "confirmed"].includes(s.phase)
                    ? "review"
                    : "live",
                s.phase === "not_set_up"
                  ? "Set up attendance"
                  : s.phase === "ended"
                    ? "Review and submit"
                    : "Open attendance",
              )}
              {["live", "open"].includes(s.phase) &&
                actionLink(s, "door", "Door QR")}
            </div>
          </Card>
        ))}
      </div>
    );
  if (!shift) return <p>Shift unavailable.</p>;
  const s = shift,
    people = s.people,
    read = !!locked,
    person = selected && people.find((p) => p.name === selected.name);
  const button = (title: string, fn: () => void, disabled = false) => (
    <button className="button secondary" onClick={fn} disabled={disabled}>
      {title}
    </button>
  );
  const rows = (list: Person[]) =>
    list.map((p) => (
      <button
        key={p.name}
        className="lead-row card"
        onClick={() => {
          setSelected(p);
          setSheet("person");
        }}
      >
        <span className="avatar">
          {p.name
            .split(" ")
            .map((w) => w[0])
            .join("")}
        </span>
        <span>
          <strong>{p.name}</strong>
          <small>{p.timeline.at(-1)}</small>
        </span>
        <Badge tone={tones[p.status]}>{labels[p.status]}</Badge>
      </button>
    ));
  const count = (status: string) =>
    people.filter((p) => p.status === status).length;
  return (
    <section className={"lead-stack attendance-detail attendance-" + view}>
      <header className="attendance-header">
        <Link
          className="icon-button"
          aria-label="Back to volunteer attendance"
          to="/club/volunteers?tab=attendance"
        >
          ‹
        </Link>
        <div>
          <h1>
            {{
              setup: "Set up attendance",
              live: s.title,
              review: "Review and submit",
              door: "Door QR",
              "off-site": "New off-site task",
            }[view ?? ""] ?? s.title}
          </h1>
          <p>
            {s.event} · {demoSchedule[s.id].label}
          </p>
        </div>
      </header>
      {alert}
      {view === "setup" && (
        <form
          className="lead-stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void act({
              type: "setup",
              setup: {
                early: Number(f.get("early")),
                late: Number(f.get("late")),
                rounds: Number(f.get("rounds")),
                device: String(f.get("device")),
                backup: String(f.get("backup")),
              },
            });
          }}
        >
          <Card>
            Venue and time
            <strong>
              {demoSchedule[s.id].venue} · {demoSchedule[s.id].label}
            </strong>
          </Card>
          {(["early", "late", "rounds", "device", "backup"] as const).map(
            (k, i) => (
              <label className="card" key={k}>
                {
                  [
                    "Check-in opens (minutes before)",
                    "Late check-in until (minutes after)",
                    "Spot checks during shift",
                    "Door QR device",
                    "Backup organiser",
                  ][i]
                }
                <input
                  name={k}
                  defaultValue={s.setup[k]}
                  type={i < 3 ? "number" : "text"}
                  disabled={read}
                />
              </label>
            ),
          )}
          <button className="button" disabled={read}>
            {["live", "open"].includes(s.phase)
              ? "Request change"
              : "Save attendance setup"}
          </button>
          {actionLink(s, "live", "Preview volunteer view")}
        </form>
      )}
      {view === "door" && (
        <Card>
          <Badge>Demo code</Badge>
          <h2>
            {s.id.toUpperCase()}-{Math.floor(tick / 20000) % 10000}
          </h2>
          <p>
            Refreshes in {20 - (Math.floor(tick / 1000) % 20)}s. Illustrative
            code only.
          </p>
        </Card>
      )}
      {view === "off-site" && (
        <form
          className="lead-stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const form = {
              names: f.getAll("names").map(String),
              purpose: String(f.get("purpose")),
              place: String(f.get("place")),
              from: String(f.get("from")),
              to: String(f.get("to")),
            };
            void act(
              (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                "value",
              ) === "draft"
                ? { type: "save-task-draft", form }
                : { type: "off-site", ...form },
            );
          }}
        >
          <fieldset>
            <legend>Volunteers</legend>
            <details>
              <summary>{q.get("name") || "Choose volunteers"} · Edit</summary>
              <div className="shift-picker">
                {people.map((p) => (
                  <label key={p.name}>
                    <input
                      type="checkbox"
                      name="names"
                      value={p.name}
                      defaultChecked={
                        s.taskDraft?.names.includes(p.name) ||
                        p.name === q.get("name")
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </div>
            </details>
          </fieldset>
          {["purpose", "from", "to", "place"].map((k, i) => (
            <label key={k}>
              {["Purpose", "Leaves at", "Back by", "Where (optional)"][i]}
              <input
                name={k}
                defaultValue={
                  s.taskDraft?.[k as "purpose" | "from" | "to" | "place"] ?? ""
                }
                required={k !== "place"}
                type={i === 1 || i === 2 ? "time" : "text"}
              />
            </label>
          ))}
          <p>Status · {s.taskDraft ? "Draft saved" : "Not sent"}</p>
          <button
            className="button secondary"
            value="draft"
            formNoValidate
            disabled={read || saving}
          >
            Save task draft
          </button>
          <Card className="offsite-info">
            <strong>How it works</strong>
            <p>
              Faculty reviews the task and its scheduled time. The list shows
              Off-site after approval.
            </p>
          </Card>
          <button className="button" disabled={read || saving}>
            Send to faculty coordinator
          </button>
        </form>
      )}
      {view === "live" && (
        <>
          <div className="lead-stats">
            {["present", "not_yet", "needs_review", "other"].map((k, i) => (
              <Card key={k}>
                <strong>
                  {k === "other"
                    ? count("excused") + count("off_site")
                    : count(k)}
                </strong>
                {["Present", "Not yet", "Flagged", "Other"][i]}
              </Card>
            ))}
          </div>
          <div className="compact-actions">
            {actionLink(s, "door", "Show door QR")}
            {button(
              "Send spot check",
              () => setSheet("round"),
              s.phase !== "live",
            )}
          </div>
          <p>A missed check needs review. It does not establish absence.</p>
          <div className="chips">
            {["All", "not_yet", "needs_review", "off_site"].map((k) => (
              <button
                className={"chip " + (filter === k ? "selected" : "")}
                aria-pressed={filter === k}
                key={k}
                onClick={() => {
                  setFilter(k);
                  setLimit(5);
                }}
              >
                {k === "All" ? "All" : labels[k as Person["status"]]}
              </button>
            ))}
          </div>
          {rows(
            people
              .filter((p) => filter === "All" || p.status === filter)
              .slice(0, limit),
          )}
          {people.filter((p) => filter === "All" || p.status === filter)
            .length > limit &&
            button("More volunteers", () => setLimit((n) => n + 10))}
          {actionLink(s, "setup", "Attendance setup")}
          {s.rounds.map((r, i) => (
            <p key={i}>
              Round {i + 1} ·{" "}
              {r.resolved
                ? "Replies reviewed"
                : Math.max(0, Math.ceil((r.until - tick) / 1000)) +
                  " seconds remaining"}
            </p>
          ))}
        </>
      )}
      {view === "review" && (
        <>
          <Badge tone={tones[s.phase]}>{labels[s.phase]}</Badge>
          <div className="lead-stats">
            {["present", "needs_review", "excused", "off_site"].map((k) => (
              <Card key={k}>
                <strong>{count(k)}</strong>
                {labels[k as Person["status"]]}
              </Card>
            ))}
          </div>
          <h2>Add context for faculty</h2>
          {rows(
            people.filter((p) => p.status === "needs_review").slice(0, limit),
          )}
          {count("needs_review") > limit &&
            button("More records needing context", () =>
              setLimit((n) => n + 10),
            )}
          {
            <div className="attendance-footer">
              <p>
                Faculty reviews the submitted list. Verified results are
                read-only.
              </p>
              <button
                className="button full"
                disabled={s.phase !== "ended"}
                onClick={() => setSheet("submit")}
              >
                Submit to faculty coordinator
              </button>
            </div>
          }
        </>
      )}
      {model.requests
        .filter((r) => r.shift === id)
        .map((r) => (
          <p key={r.id}>
            {r.detail} · {r.status === "sent" ? "Sent to faculty" : r.status}{" "}
            {r.reason}
          </p>
        ))}
      <details className="attendance-simulator">
        <summary>Local demo simulator</summary>
        {(["open", "arrive", "replies", "end", "reset"] as const).map(
          (type, i) => (
            <button
              key={type}
              className="chip"
              onClick={() => void act({ type })}
            >
              {
                [
                  "Open check-in",
                  "Simulate arrivals",
                  "Simulate spot-check replies",
                  "End shift",
                  "Reset session",
                ][i]
              }
            </button>
          ),
        )}
      </details>
      {sheet && (
        <StaffSheet
          title={
            sheet === "person"
              ? person!.name
              : sheet === "round"
                ? "Send a simulated spot check?"
                : sheet === "submit"
                  ? "Submit this list to faculty?"
                  : sheet
          }
          close={() => setSheet("")}
        >
          <h2>
            {sheet === "person"
              ? person!.name
              : sheet === "round"
                ? "Send a simulated spot check?"
                : sheet === "submit"
                  ? "Submit this list to faculty?"
                  : sheet}
          </h2>
          {alert}
          {sheet === "person" && person ? (
            <>
              <div className="attendance-timeline">
                {person.timeline.map((entry, i) => (
                  <p key={i}>{entry}</p>
                ))}
                <p>
                  <strong>{person.minutes} min</strong> verified so far ·
                  simulated
                </p>
              </div>
              {person.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
              {!read && (
                <>
                  {button("Add a note for faculty", () => setSheet("note"))}
                  {s.phase !== "ended" &&
                    actionLink(
                      s,
                      "off-site/new?name=" + encodeURIComponent(person.name),
                      "Assign an off-site task",
                    )}
                  {button("Recommend an excuse", () => setSheet("excuse"))}
                  {button("Request correction", () => setSheet("correction"))}
                </>
              )}
              <p>
                Only verified scans can mark someone present. Faculty decides
                every exception.
              </p>
            </>
          ) : sheet === "round" || sheet === "submit" ? (
            button(
              "Confirm",
              () => void act({ type: sheet === "round" ? "round" : "submit" }),
            )
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void act({
                  type: sheet as "note" | "excuse" | "correction",
                  name: person!.name,
                  text: String(new FormData(e.currentTarget).get("note")),
                });
              }}
            >
              <label>
                Context for faculty
                <textarea required name="note" />
              </label>
              <button className="button">Save</button>
            </form>
          )}
        </StaffSheet>
      )}
    </section>
  );
}
