import { acceptsRegistrations } from "../events/eventQueries";
import { VolunteerSummary } from "./VolunteerSummary";
import { CompactCall } from "../feed/CompactCards";
import { readableDate, readableTime } from "../events/EventCard";
import { clubs } from "../../data/communityFixtures";
import { subscribeVolunteerChanges } from "../../services/volunteering/events";
import { SharedPaging } from "../../components/SharedPaging";
import { useCallback, useEffect, useState, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Badge, Button, Card, type Overlay } from "../../components/ui";
import { useCommunity } from "../../app/providers/CommunityProvider";
import { community } from "../../services/communityService";
import { serverNow, sharedMode } from "../../services/shared/runtime";
import { volunteering, useLeadVolunteerRoles } from "../../services/volunteering/client";
import type {
  VolunteerRole,
  VolunteerHub,
  VolunteerCommand,
  RoleInput,
  VolunteerApplication,
} from "../../services/volunteering/contracts";
import {StaffSheet} from "../workflow/StaffChrome";
import "../../styles/real-volunteering.css";
type Show = (o: Overlay | null) => void;
const format = (ms: number) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(ms);
function shiftTime(start: number, end: number) {
  const ist = (ms: number) => new Date(ms + 330 * 60000).toISOString();
  const from = ist(start), to = ist(end);
  const first = readableTime(from.slice(11,16)), last = readableTime(to.slice(11,16));
  if (from.slice(0,10) !== to.slice(0,10)) return format(start) + " – " + format(end);
  return readableDate(from.slice(0,10)).replace(",", "") + " · " +
    (first.slice(-2) === last.slice(-2) ? first.slice(0,-3) : first) + "–" + last;
}
function useLoad<T>(load: () => Promise<T>, enabled=true) {
  const [value, setValue] = useState<T | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      setValue(await load());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [load]);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const changed = () => {
      void refresh();
    };
    return subscribeVolunteerChanges(changed);
  }, [refresh,enabled]);
  return { value, error, busy, refresh };
}
function Failure({ error, retry, label = "Retry volunteering data" }: { error: string; retry: () => void; label?:string }) {
  return error ? (
    <Card>
      <p role="alert">{error}</p>
      <Button onClick={retry}>{label}</Button>
    </Card>
  ) : null;
}
function ReasonSheet({
  label,
  submit,
  done,
}: {
  label: string;
  submit: (reason: string) => Promise<unknown>;
  done: () => void;
}) {
  const [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="real-volunteer-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await submit(reason);
          done();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Reason
        <textarea
          required
          minLength={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy} className="full">
        {busy ? "Saving…" : label}
      </Button>
    </form>
  );
}
function RoleCard({ role, show, compact = false }: { role: VolunteerRole; show: Show; compact?: boolean }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const applied = role.ownStatus === "applied" || role.ownStatus === "accepted",
    available =
      role.status === "open" &&
      !role.pauseReason &&
      role.filled < role.spots &&
      serverNow() < role.deadlineMs;
  const club = clubs.find(c => c.id === role.clubId);
  const action = (applied ? (
        <Button
          className="dark full"
          onClick={() =>
            show({
              title: "Withdraw application",
              sheet: true,
              body: (
                <ReasonSheet
                  label="Confirm withdrawal"
                  done={() => show(null)}
                  submit={(reason) =>
                    volunteering.command({
                      kind: "withdraw",
                      roleId: role.id,
                      expectedRevision: role.ownRevision!,
                      reason,
                    })
                  }
                />
              ),
            })
          }
        >
          Withdraw application
        </Button>
      ) : (
        <Button
          className="dark full"
          disabled={!available || busy || role.ownStatus === "declined"}
          onClick={async () => {
            setBusy(true);
            try {
              await volunteering.command({ kind: "apply", roleId: role.id });
              setError("");
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy
            ? "Applying…"
            : role.ownStatus === "declined"
              ? "Declined"
              : available
                ? "Apply to volunteer"
                : role.filled >= role.spots
                  ? "All places filled"
                  : "Applications closed"}
        </Button>
      ));
  if (compact) {
    const status = applied ? (role.ownStatus === "accepted" ? "Accepted" : "Applied")
      : role.ownStatus === "declined" ? "Declined" : role.filled >= role.spots ? "All places filled"
      : available ? "Volunteers needed" : "Applications closed";
    return <CompactCall id={role.eventId} title={role.spots + " " + role.title + " for " + role.eventTitle}
      header={{shared:true, club:club?.name ?? role.eventTitle, initials:club?.initials, byline:club?.verified ? "Verified club" : "Volunteer call", status, muted:!available}}
      when={shiftTime(role.startMs, role.endMs)} venue={role.venue || "Venue to be confirmed"} filled={role.filled} total={role.spots}
      action={applied || (available && role.ownStatus !== "declined") ? action : null} error={error}/>;
  }
  return (
    <Card className="real-volunteer-call">
      <div className="real-volunteer-heading">
        <Badge tone="dark-lime">Volunteers needed</Badge>
        <Badge tone={role.ownStatus === "accepted" ? "green" : "indigo"}>
          {role.ownStatus ?? role.status}
        </Badge>
      </div>
      <h2>{role.title}</h2>
      <Link to={"/events/" + role.eventId}>{role.eventTitle}</Link>
      <p>
        {format(role.startMs)} – {format(role.endMs)} IST ·{" "}
        {role.venue || "Venue to be confirmed"}
      </p>
      <p>{role.description}</p>
      <p>
        <strong>
          {role.filled} of {role.spots} filled
        </strong>{" "}
        · Apply by {format(role.deadlineMs)} IST
      </p>
      {role.pauseReason && <p role="status">{role.pauseReason}</p>}
      {error && <p role="alert">{error}</p>}
      {action}
    </Card>
  );
}
export function RealVolunteerRoles({
  show,
  eventId,
  compact = false,
  query = "",
  emptyMessage,
}: {
  show: Show;
  eventId?: string;
  compact?: boolean;
  query?: string;
  emptyMessage?: string;
}) {
  const load = useCallback(
    () => volunteering.roles(eventId ? { eventId } : {}),
    [eventId],
  );
  const { value, error, busy, refresh } = useLoad(load);
  const [extra, setExtra] = useState<VolunteerRole[]>([]),
    [cursor, setCursor] = useState<string | null | undefined>(undefined),
    [pageError, setPageError] = useState("");
  useEffect(() => {
    setExtra([]);
    setCursor(undefined);
  }, [value]);
  const search = query.trim().toLowerCase();
  const matches = [...(value?.items ?? []), ...extra].filter(role =>
    !search || [role.title, role.eventTitle, role.venue, clubs.find(c => c.id === role.clubId)?.name].join(" ").toLowerCase().includes(search)
  );
  return (
    <section className={compact ? "compact-feed-roles" : "real-volunteering"} aria-label="Volunteer roles">
      <Failure error={error || pageError} retry={() => void refresh()} />
      {busy && !value && <p role="status">Loading volunteer roles…</p>}
      {value && matches.map(role => <RoleCard key={role.id} role={role} show={show} compact={compact} />)}
      {value && !matches.length && emptyMessage && <Card className="empty-state"><p>{emptyMessage}</p></Card>}
      {eventId && value && !value.items.length && (
        <p className="muted">No volunteer roles posted for this event.</p>
      )}
      {(cursor === undefined ? value?.nextCursor : cursor) && (
        <Button
          className="secondary"
          onClick={async () => {
            try {
              const p = await volunteering.roles({
                ...(eventId ? { eventId } : {}),
                cursor: (cursor === undefined ? value!.nextCursor : cursor)!,
              });
              setExtra((x) => [...x, ...p.items]);
              setCursor(p.nextCursor);
              setPageError("");
            } catch (e) {
              setPageError((e as Error).message);
            }
          }}
        >
          More volunteer roles
        </Button>
      )}
    </section>
  );
}
export function RealVolunteerHub({ show, studentPolish = false }: { show: Show; studentPolish?: boolean }) {
  const load = useCallback(() => volunteering.hub(), []);
  const { value, error, busy, refresh } = useLoad<VolunteerHub>(load);
  return (
    <div className="volunteer-screen">
      <header><h1>Volunteering</h1></header>
      <Failure error={error} retry={() => void refresh()} />
      {busy && !value && <p role="status">Loading your shifts…</p>}
      {value && <>
        <VolunteerSummary hours={value.hours} points={value.points} />
        <h2 className="section-label">Next shift</h2>
        <Card className="shift-card">
          {value.next ? <>
            <div className="shift-heading">
              <div><h3>{value.next.title}</h3>
                <p className="muted">{value.next.eventTitle} · {value.next.venue} · {shiftTime(value.next.startMs, value.next.endMs)}</p>
              </div>
              <Badge tone="green">Accepted</Badge>
            </div>
            <Button className="full" onClick={() => show({
              title: "Shift details", sheet: true, body: <RoleCard role={value.next!} show={show} />,
            })}>View shift details</Button>
            {!studentPolish && <p className="muted">Check-in · coming later</p>}
          </> : <>
            <h3>No accepted shifts yet</h3>
            <Link className={studentPolish ? "button student-primary-link" : "text-button"} to={studentPolish ? "/home?filter=volunteer-calls" : "/home"}>Find a volunteer call</Link>
          </>}
        </Card>
        <div className="certificate-heading"><h2>Certificates</h2></div>
        <Card className="shift-card"><p className="muted">No certificates yet. Hours and certificates follow verified attendance.</p></Card>
      </>}
    </div>
  );
}
const localInput = (ms: number) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(ms)
    .replace(" ", "T");
export function VolunteerLead({ show,clubId="", applicantsOnly=false }: { show: Show;clubId?:string;applicantsOnly?:boolean }) {
  const saveLock=useRef(false);
  const { state } = useCommunity(),
    { roleId } = useParams(),
    [q,setQuery] = useSearchParams();
  const [editorOpen,setEditorOpen]=useState(false);
  useEffect(()=>{
    if (!sharedMode || applicantsOnly || q.get("create")!=="1") return;
    setEditorOpen(true);
    const next=new URLSearchParams(q);
    next.delete("create");
    setQuery(next,{replace:true});
  },[q,setQuery,applicantsOnly]);
  const eligible = state.events.filter(
    (e) =>
      e.details.status === "published" && acceptsRegistrations(e.details) && (!clubId || e.details.clubId===clubId) &&
      community.leadMemberships().some((m) => m.clubId === e.details.clubId),
  );
  const firstEligibleId = eligible[0]?.id;
  const [draftRoleId, setDraftRoleId] = useState(
    () => "role-" + crypto.randomUUID(),
  );
  const [eventId, setEventId] = useState(
      q.get("eventId") ?? eligible[0]?.id ?? "",
    ),
    [editing, setEditing] = useState<VolunteerRole | null>(null),
    [form, setForm] = useState({
      title: "",
      description: "",
      spots: 5,
      start: "",
      end: "",
      deadline: "",
    }),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [saving, setSaving] = useState(false);
  const load = useCallback(() => volunteering.roles({ manage: "1",clubId }), [clubId]);
  const localRoles=useLoad(load,!sharedMode);
  const sharedRoles=useLeadVolunteerRoles(clubId);
  const roles=sharedMode ? sharedRoles : localRoles;
  const appLoad = useCallback(
      () => (roleId ? volunteering.applicants(roleId) : Promise.resolve(null)),
      [roleId],
    ),
    apps = useLoad(appLoad);
  const [moreApps, setMoreApps] = useState<VolunteerApplication[]>([]),
    [appCursor, setAppCursor] = useState<string | null | undefined>(undefined),
    [moreRoles, setMoreRoles] = useState<VolunteerRole[]>([]),
    [roleCursor, setRoleCursor] = useState<string | null | undefined>(
      undefined,
    );
  useEffect(() => {
    if (!eventId && firstEligibleId && !editing) setEventId(firstEligibleId);
  }, [eventId, firstEligibleId, editing]);
  useEffect(() => {
    setMoreApps([]);
    setAppCursor(undefined);
  }, [apps.value]);
  useEffect(() => {
    setMoreRoles([]);
    setRoleCursor(undefined);
  }, [roles.value]);
  useEffect(() => {
    if (editing) {
      setEventId(editing.eventId);
      setForm({
        title: editing.title,
        description: editing.description,
        spots: editing.spots,
        start: localInput(editing.startMs),
        end: localInput(editing.endMs),
        deadline: localInput(editing.deadlineMs),
      });
      return;
    }
    const e = eligible.find((e) => e.id === eventId);
    if (e) {
      const start = e.details.eventDate + "T" + e.details.startTime;
      setForm((v) => ({
        ...v,
        start,
        end: e.details.endTime ? e.details.eventDate + "T" + e.details.endTime : "",
        deadline: Date.parse(start + ":00+05:30") - 86400000 > serverNow()
          ? localInput(Date.parse(start + ":00+05:30") - 86400000)
          : "",
      }));
    }
  }, [eventId, editing]);
  if (!community.leadMemberships().length)
    return (
      <div className="community-page">
        <h1>Club lead access required</h1>
        <Link to="/home">Back to student feed</Link>
      </div>
    );
  const decide = (kind: "accept" | "decline", x: VolunteerApplication) =>
    show({
      title: kind === "accept" ? "Accept volunteer" : "Decline volunteer",
      sheet: true,
      body: (
        <ReasonSheet
          label={kind === "accept" ? "Accept volunteer" : "Decline volunteer"}
          done={() => show(null)}
          submit={(reason) =>
            volunteering.command({
              kind,
              roleId: roleId!,
              userId: x.userId,
              expectedRevision: x.revision,
              reason,
            })
          }
        />
      ),
    });
  return (
    <div className="community-page real-volunteering real-volunteer-page">
      {!sharedMode && <Link className="text-button" to="/club">Back to club workspace</Link>}
      <h1>{roleId || applicantsOnly ? "Volunteer applicants" : "Volunteer calls"}</h1>
      {!roleId && <SharedPaging />}
      <Failure
        error={roles.error || apps.error}
        label={sharedMode ? "Try again" : undefined}
        retry={() => {
          void roles.refresh();
          void apps.refresh();
        }}
      />
      {error && !editorOpen && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {roleId ? (
        <>
          {apps.busy && !apps.value && <div role="status"><p>Loading applicants…</p><div className="lead-booking-skeleton" aria-hidden="true"/></div>}
          {apps.value && (
            <>
              <Card>
                <h2>{apps.value.role.title}</h2>
                <p>
                  {apps.value.role.filled} of {apps.value.role.spots} filled
                </p>
                <Badge>{apps.value.role.status}</Badge>
                {apps.value.role.pauseReason && (
                  <p>{apps.value.role.pauseReason}</p>
                )}
              </Card>
              {[...apps.value.items, ...moreApps].map((x) => (
                <Card key={x.userId}>
                  <h3>{x.name}</h3>
                  <p>
                    Year {x.year} ·{" "}
                    <Badge tone={x.status === "accepted" ? "green" : "indigo"}>
                      {x.status}
                    </Badge>
                  </p>
                  {x.reason && <p>{x.reason}</p>}
                  {x.overlap && (
                    <p className="real-volunteer-warning">
                      Overlap warning: this student has an accepted shift at
                      this time.
                    </p>
                  )}
                  {x.status === "applied" && (
                    <div className="real-volunteer-actions">
                      <Button
                        disabled={
                          x.overlap ||
                          apps.value!.role.status === "cancelled" ||
                          !!apps.value!.role.pauseReason
                        }
                        onClick={() => decide("accept", x)}
                      >
                        Accept
                      </Button>
                      <Button
                        className="secondary"
                        onClick={() => decide("decline", x)}
                      >
                        Decline
                      </Button>
                    </div>
                  )}
                </Card>
              ))}
              {!apps.value.items.length && <p>No applications yet</p>}
              {(appCursor === undefined
                ? apps.value.nextCursor
                : appCursor) && (
                <Button
                  className="secondary"
                  onClick={async () => {
                    try {
                      const p = await volunteering.applicants(
                        roleId,
                        (appCursor === undefined
                          ? apps.value!.nextCursor
                          : appCursor)!,
                      );
                      setMoreApps((x) => [...x, ...p.items]);
                      setAppCursor(p.nextCursor);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  More applicants
                </Button>
              )}
            </>
          )}
          <Link to="/club/volunteering">All volunteer calls</Link>
        </>
      ) : (
        <>
          {sharedMode && !applicantsOnly && <Button onClick={()=>{setError("");setEditorOpen(true);}}>+ Volunteer call</Button>}
          {!applicantsOnly && (!sharedMode || editorOpen) && (() => {
            const title=editing ? "Edit volunteer call" : "Post a volunteer call";
            const formContent=<>
            <h2 tabIndex={-1}>{title}</h2>
            {!eligible.length ? (
              <p>Publish an event before creating a volunteer call.</p>
            ) : (
              <form
                className="real-volunteer-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if(saveLock.current)return;saveLock.current=true;
                  setSaving(true);
                  try {
                    const input: RoleInput = {
                      title: form.title,
                      description: form.description,
                      spots: form.spots,
                      startMs: Date.parse(form.start + ":00+05:30"),
                      endMs: Date.parse(form.end + ":00+05:30"),
                      deadlineMs: Date.parse(form.deadline + ":00+05:30"),
                    };
                    const command: VolunteerCommand = editing
                      ? {
                          kind: "edit",
                          roleId: editing.id,
                          expectedRevision: editing.revision,
                          input,
                        }
                      : { kind: "create", eventId, id: draftRoleId, input };
                    await volunteering.command(command);
                    setError("");
                    setNotice(
                      editing
                        ? "Volunteer call updated"
                        : "Volunteer call posted",
                    );
                    setDraftRoleId("role-" + crypto.randomUUID());
                    setEditing(null);
                    setEditorOpen(false);
                    setForm((v) => ({ ...v, title: "", description: "" }));
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setSaving(false);saveLock.current=false;
                  }
                }}
              >
                <label>
                  Linked event
                  <select
                    disabled={!!editing}
                    value={eventId}
                    onChange={(e) => setEventId(e.target.value)}
                  >
                    {eligible.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Role title
                  <input
                    required
                    maxLength={100}
                    minLength={2}
                    value={form.title}
                    onChange={(e) =>
                      setForm({ ...form, title: e.target.value })
                    }
                  />
                </label>
                <label>
                  Role description
                  <textarea
                    required
                    minLength={5}
                    maxLength={2000}
                    value={form.description}
                    onChange={(e) =>
                      setForm({ ...form, description: e.target.value })
                    }
                  />
                </label>
                <label>
                  Places
                  <input
                    type="number"
                    required
                    min={1}
                    max={5000}
                    value={form.spots}
                    onChange={(e) =>
                      setForm({ ...form, spots: Number(e.target.value) })
                    }
                  />
                </label>
                {eligible.filter(event => event.id === eventId).map(event => event.details.endTime ? (
                  <p key={event.id}>
                    Shift must be inside {readableDate(event.details.eventDate)}, {readableTime(event.details.startTime)} to {readableTime(event.details.endTime)}.
                    Apply-by must be in the future and no later than shift start.
                  </p>
                ) : (
                  <p key={event.id}>
                    This event has no end time. <Link to={"/club/posts/" + event.id + "/edit"}>Edit the event</Link> and set its end time before posting a volunteer call.
                  </p>
                ))}
                {(["start", "end", "deadline"] as const).map((k) => (
                  <label key={k}>
                    {k === "start"
                      ? "Shift starts"
                      : k === "end"
                        ? "Shift ends"
                        : "Apply by"}{" "}
                    (IST)
                    <input
                      required
                      type="datetime-local"
                      value={form[k]}
                      onChange={(e) =>
                        setForm({ ...form, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
                {sharedMode && error && <p role="alert">{error}</p>}
                <Button disabled={saving || !eligible.find(event => event.id === eventId)?.details.endTime} className="full">
                  {saving
                    ? "Saving…"
                    : editing
                      ? "Save volunteer call"
                      : "Post volunteer call"}
                </Button>
                {editing && (
                  <Button
                    type="button"
                    className="secondary"
                    onClick={() => {setEditing(null);setEditorOpen(false);}}
                  >
                    Cancel edit
                  </Button>
                )}
              </form>
            )}
          </>;
          return sharedMode ? <StaffSheet title={title} close={()=>{setEditorOpen(false);setEditing(null);setError("");}}>{formContent}</StaffSheet>
            : <Card>{formContent}</Card>;
          })()}
          {roles.value && !roles.value.items.length&&<p>No volunteer calls yet</p>}
          {roles.busy && !roles.value && (
            <div role="status"><p>Loading your roles…</p><div className="lead-booking-skeleton" aria-hidden="true"/></div>
          )}
          {roles.value &&
            [...roles.value.items, ...moreRoles].map((r) => (
              <Card key={r.id}>
                <h2>{r.title}</h2>
                <p>
                  {r.eventTitle} · {r.filled} of {r.spots} filled
                  {r.applicantCount!==undefined && ` · ${r.applicantCount} applicants`}
                </p>
                <Badge>{r.status}</Badge>
                {r.pauseReason && <p>{r.pauseReason}</p>}
                <Link
                  className="button link-button"
                  to={"/club/volunteering/" + r.id}
                >
                  View applicants
                </Link>
                {!applicantsOnly && r.status !== "cancelled" && (
                  <div className="real-volunteer-actions">
                    <Button className="secondary" onClick={() => {setEditing(r);setError("");setEditorOpen(true);}}>
                      Edit
                    </Button>
                    {(["close", "cancel"] as const).map((kind) => (
                      <Button
                        className="secondary"
                        key={kind}
                        onClick={() =>
                          show({
                            title:
                              kind === "close" ? "Close role" : "Cancel role",
                            sheet: true,
                            body: (
                              <ReasonSheet
                                label={
                                  kind === "close"
                                    ? "Close role"
                                    : "Cancel role"
                                }
                                done={() => show(null)}
                                submit={(reason) =>
                                  volunteering.command({
                                    kind,
                                    roleId: r.id,
                                    expectedRevision: r.revision,
                                    reason,
                                  })
                                }
                              />
                            ),
                          })
                        }
                      >
                        {kind === "close" ? "Close role" : "Cancel role"}
                      </Button>
                    ))}
                  </div>
                )}
              </Card>
            ))}
          {(roleCursor === undefined
            ? roles.value?.nextCursor
            : roleCursor) && (
            <Button
              onClick={async () => {
                try {
                  const p = await volunteering.roles({
                    manage: "1",clubId,
                    cursor: (roleCursor === undefined
                      ? roles.value!.nextCursor
                      : roleCursor)!,
                  });
                  setMoreRoles((x) => [...x, ...p.items]);
                  setRoleCursor(p.nextCursor);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              More club roles
            </Button>
          )}
        </>
      )}
    </div>
  );
}
