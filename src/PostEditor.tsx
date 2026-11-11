import {
  useEffect,
  useId,
  cloneElement,
  isValidElement,
  type ReactElement,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Check, ImagePlus, Upload, X } from "lucide-react";
import { Badge, Button, Card } from "./components";
import { blankInput, categories, clubs } from "./communityData";
import { canManage, community, inputFromEvent } from "./communityService";
import { useCommunity } from "./communityContext";
import { EventCard } from "./EventCard";
import { AccessDenied } from "./communityScreens";
import { InlineError, PageHeader, type Show } from "./communityUI";
import { POSTER_LIMIT_LABEL, posters } from "./posters";
import { PosterImage } from "./posterComponents";
import { readState } from "./service";
import type { EventPost, PostInput } from "./models";
const steps = ["details", "poster", "confirm"] as const;
export function dateTimeInput(iso: string) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (key: string) => parts.find((p) => p.type === key)?.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}
export function isoFromInput(value: string) {
  return value ? `${value}:00+05:30` : "";
}
function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const id = useId();
  return (
    <label className="editor-field">
      <span id={id}>{label}</span>
      {isValidElement(children)
        ? cloneElement(children as ReactElement<Record<string, unknown>>, {
            "aria-labelledby": id,
            "aria-describedby": hint ? `${id}-hint` : undefined,
          })
        : children}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </label>
  );
}
export function PostEditor({ show }: { show: Show }) {
  const { eventId } = useParams();
  const { state } = useCommunity();
  const [query, setQuery] = useSearchParams();
  const navigate = useNavigate();
  const event = state.events.find((e) => e.id === eventId);
  const [values, setValues] = useState<PostInput>(() =>
    event ? inputFromEvent(event) : blankInput(),
  );
  const [revision, setRevision] = useState(event?.details.revision ?? 0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const rawStep = query.get("step");
  const step = steps.includes(rawStep as (typeof steps)[number])
    ? (rawStep as (typeof steps)[number])
    : "details";
  useEffect(() => {
    const e = community.read().events.find((e) => e.id === eventId);
    if (e) {
      setValues(inputFromEvent(e));
      setRevision(e.details.revision);
    }
    setError("");
    setNotice("");
  }, [eventId]);
  useEffect(() => {
    const focus = query.get("focus");
    if (focus && step === "details")
      document
        .querySelector<HTMLElement>(
          `[data-field="${["time", "venue", "deadline"].includes(focus) ? focus : "time"}"]`,
        )
        ?.focus();
  }, [query, step]);
  if (!event || !canManage(event, community.currentUser().id))
    return <AccessDenied />;
  if (!["draft", "published"].includes(event.details.status))
    return (
      <div className="community-page">
        <PageHeader title="Post is read-only" back="/club" />
        <p className="empty-state">
          Cancelled and archived posts retain their records and cannot be
          edited.
        </p>
        <Link to={`/club/posts/${event.id}`}>Manage event</Link>
      </div>
    );
  const club = clubs.find((c) => c.id === event.details.clubId)!;
  const bookingState = readState();
  const set = <K extends keyof PostInput>(key: K, value: PostInput[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setNotice("");
    setError("");
  };
  function save(input = values) {
    const result = community.saveDraft(event!.id, input, revision);
    setRevision(result.details.revision);
    setNotice(
      event!.details.status === "published"
        ? "Published changes saved locally."
        : "Draft saved on this device.",
    );
    setError("");
    return result;
  }
  function saveAction(next?: (typeof steps)[number]) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      save();
      if (next) {
        setQuery({ step: next });
        document.querySelector(".screen-scroll")?.scrollTo(0, 0);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const refs = () => community.read().events.map((e) => e.details.posterId);
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || lock.current) return;
    if (event!.details.status === "published" && !values.posterAlt.trim()) {
      setError("Add poster alt text before uploading to a published post.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    let newId: string | null = null;
    const old = values.posterId;
    try {
      const asset = await posters.upload(file);
      newId = asset.id;
      const next = { ...values, posterId: asset.id, posterSample: false };
      save(next);
      setValues(next);
      if (old) {
        try {
          await posters.removeIfUnreferenced(old, refs);
        } catch {
          setNotice(
            "Poster saved. The old unreferenced asset could not be cleaned up yet.",
          );
        }
      }
    } catch (err) {
      setError((err as Error).message);
      if (newId) {
        try {
          await posters.removeIfUnreferenced(newId, refs);
        } catch {
          /* Preserve assets when cleanup cannot be verified. */
        }
      }
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function removePoster() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const old = values.posterId;
    try {
      const next = {
        ...values,
        posterId: null,
        posterAlt: "",
        posterSample: false,
      };
      save(next);
      setValues(next);
      if (old) {
        try {
          await posters.removeIfUnreferenced(old, refs);
        } catch {
          setNotice(
            "Poster removed. The unreferenced old asset could not be cleaned up.",
          );
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function publish() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const saved = save();
      const issues = community.validatePost(inputFromEvent(saved));
      if (issues.length) throw new Error(issues.join(" "));
      community.publish(event!.id);
      show({
        title: "Published to the demo feed",
        body: (
          <>
            <p>
              Your event is now visible in the student panel in this browser.
            </p>
            <p className="muted">
              This is device-local publishing. It is not a shared backend and
              does not publish to other users' devices.
            </p>
          </>
        ),
        actionLabel: "Manage event",
        dismissLabel: "Stay here",
        action: () => navigate(`/club/posts/${event!.id}`),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  const preview: EventPost = {
    ...event,
    title: values.title || "Untitled event",
    venue:
      values.venueMode === "tbc"
        ? "Venue to be confirmed"
        : values.venueMode === "booking"
          ? "Venue approval pending"
          : values.venueName,
    details: { ...event.details, ...values },
  };
  const validation = community.validatePost(values);
  return (
    <div className="community-page post-editor">
      <PageHeader
        title={
          event.details.status === "published"
            ? "Edit published post"
            : "Create post"
        }
        eyebrow={club.name}
        back="/club"
      />
      <div className="editor-stepper" aria-label="Publishing steps">
        {steps.map((s, i) => (
          <button
            key={s}
            aria-current={step === s ? "step" : undefined}
            className={step === s ? "active" : ""}
            onClick={() => saveAction(s)}
            disabled={busy}
          >
            <span>{steps.indexOf(step) > i ? <Check size={12} /> : i + 1}</span>
            {["Post details", "Poster & preview", "Confirmation"][i]}
          </button>
        ))}
      </div>
      <div className="editor-content">
        <div className="editor-status">
          <Badge
            tone={event.details.status === "published" ? "green" : "amber"}
          >
            {event.details.status === "published"
              ? "Published · editing"
              : "Draft · local only"}
          </Badge>
          <button
            className="text-button"
            disabled={busy}
            onClick={() => saveAction()}
          >
            Save {event.details.status === "published" ? "changes" : "draft"}
          </button>
        </div>
        <InlineError error={error} />
        {notice && (
          <p className="save-notice" role="status">
            {notice}
          </p>
        )}
        {busy && (
          <p className="muted" role="status">
            Saving…
          </p>
        )}
        {step === "details" && (
          <form
            className="post-details-form"
            onSubmit={(e) => {
              e.preventDefault();
              saveAction("poster");
            }}
          >
            <Card className="editor-section">
              <h2>The essentials</h2>
              <Field label="Event title">
                <input
                  value={values.title === "Untitled event" ? "" : values.title}
                  onChange={(e) => set("title", e.target.value)}
                  maxLength={120}
                  placeholder="Give students a reason to show up"
                />
              </Field>
              <Field
                label="Organising club"
                hint="Selected from your authorised membership; club identity cannot be entered manually."
              >
                <input value={club.name} readOnly />
              </Field>
              <Field label="Category">
                <select
                  value={values.category}
                  onChange={(e) => set("category", e.target.value)}
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="Short caption"
                hint="Up to 240 characters, shown on the feed."
              >
                <textarea
                  value={values.caption}
                  onChange={(e) => set("caption", e.target.value)}
                  rows={3}
                  maxLength={240}
                />
              </Field>
              <Field label="Full description">
                <textarea
                  value={values.description}
                  onChange={(e) => set("description", e.target.value)}
                  rows={5}
                  maxLength={5000}
                />
              </Field>
            </Card>
            <Card className="editor-section">
              <h2>When and where</h2>
              <p className="muted">
                All event and registration times use IST (Asia/Kolkata).
              </p>
              <Field label="Event date">
                <input
                  data-field="time"
                  type="date"
                  value={values.eventDate}
                  onInput={(e) => set("eventDate", e.currentTarget.value)}
                />
              </Field>
              <div className="field-pair">
                <Field label="Start time">
                  <input
                    type="time"
                    value={values.startTime}
                    onInput={(e) => set("startTime", e.currentTarget.value)}
                  />
                </Field>
                <Field label="End time (optional)">
                  <input
                    type="time"
                    value={values.endTime}
                    onInput={(e) => set("endTime", e.currentTarget.value)}
                  />
                </Field>
              </div>
              <Field label="Venue status">
                <select
                  data-field="venue"
                  value={values.venueMode}
                  onChange={(e) =>
                    set("venueMode", e.target.value as PostInput["venueMode"])
                  }
                >
                  <option value="tbc">Venue to be confirmed</option>
                  <option value="external">Off-campus / online venue</option>
                  <option value="booking">Link a campus booking</option>
                </select>
              </Field>
              {values.venueMode === "external" && (
                <Field label="Off-campus or online venue">
                  <input
                    value={values.venueName}
                    maxLength={160}
                    onChange={(e) => set("venueName", e.target.value)}
                    placeholder="e.g. Online on the club's platform"
                  />
                </Field>
              )}
              {values.venueMode === "booking" && (
                <>
                  <Field label="Campus booking request">
                    <select
                      value={values.bookingId}
                      onChange={(e) => set("bookingId", e.target.value)}
                    >
                      <option value="">Select an existing request</option>
                      {bookingState.bookings.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.eventName} · {b.date} · pending approval
                        </option>
                      ))}
                    </select>
                  </Field>
                  <p className="approval-pending" role="status">
                    All existing demo booking requests are pending. A linked
                    request cannot be advertised as a confirmed venue or
                    published until approved. Save a draft, or choose Venue to
                    be confirmed. This phase does not add approval controls.
                  </p>
                </>
              )}
            </Card>
            <Card className="editor-section">
              <h2>Entry and registration</h2>
              <Field label="Eligibility rule">
                <select
                  value={values.eligibilityRule}
                  onChange={(e) =>
                    set(
                      "eligibilityRule",
                      e.target.value as PostInput["eligibilityRule"],
                    )
                  }
                >
                  <option value="all-students">All demo students</option>
                  <option value="year-1">First-year students only</option>
                  <option value="club-members">
                    Organising club members only
                  </option>
                </select>
              </Field>
              <Field label="Eligibility details">
                <textarea
                  maxLength={500}
                  rows={2}
                  value={values.eligibility}
                  onChange={(e) => set("eligibility", e.target.value)}
                />
              </Field>
              <Field label="Entry rules">
                <textarea
                  maxLength={500}
                  rows={2}
                  value={values.entryRules}
                  onChange={(e) => set("entryRules", e.target.value)}
                  placeholder="Student ID, materials, or other requirements"
                />
              </Field>
              <Field label="Free or paid">
                <select
                  value={values.pricing}
                  onChange={(e) =>
                    set("pricing", e.target.value as PostInput["pricing"])
                  }
                >
                  <option value="free">Free</option>
                  <option value="paid">Paid · label only</option>
                </select>
              </Field>
              {values.pricing === "paid" && (
                <Field
                  label="Fee label"
                  hint="Display only. No payments are collected or processed."
                >
                  <input
                    maxLength={80}
                    value={values.fee}
                    onChange={(e) => set("fee", e.target.value)}
                    placeholder="e.g. ₹100, paid to the organiser separately"
                  />
                </Field>
              )}
              <Field label="Registration opens">
                <input
                  type="datetime-local"
                  value={dateTimeInput(values.registrationOpensAt)}
                  onInput={(e) =>
                    set(
                      "registrationOpensAt",
                      isoFromInput(e.currentTarget.value),
                    )
                  }
                />
              </Field>
              <Field label="Registration closes">
                <input
                  data-field="deadline"
                  type="datetime-local"
                  value={dateTimeInput(values.registrationClosesAt)}
                  onInput={(e) =>
                    set(
                      "registrationClosesAt",
                      isoFromInput(e.currentTarget.value),
                    )
                  }
                />
              </Field>
              <Field
                label="Capacity (optional)"
                hint="Leave blank for no local capacity limit."
              >
                <input
                  type="number"
                  min={1}
                  max={100000}
                  step={1}
                  value={values.capacity ?? ""}
                  onChange={(e) =>
                    set(
                      "capacity",
                      e.target.value === "" ? null : Number(e.target.value),
                    )
                  }
                />
              </Field>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={values.waitlistEnabled}
                  onChange={(e) => set("waitlistEnabled", e.target.checked)}
                />
                Enable a waitlist when capacity is reached
              </label>
              <Field label="Contact or organiser help">
                <textarea
                  value={values.contact}
                  maxLength={300}
                  rows={2}
                  onChange={(e) => set("contact", e.target.value)}
                  placeholder="How students can get help"
                />
              </Field>
            </Card>
            <Card className="editor-section">
              <h2>
                Volunteer recruitment <span className="muted">optional</span>
              </h2>
              <Field label="Volunteer role">
                <input
                  value={values.volunteerRole}
                  maxLength={100}
                  onChange={(e) => set("volunteerRole", e.target.value)}
                  placeholder="Leave blank to skip recruitment"
                />
              </Field>
              {values.volunteerRole.trim() && (
                <>
                  <div className="field-pair">
                    <Field label="Volunteer places">
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={values.volunteerPlaces ?? ""}
                        onChange={(e) =>
                          set(
                            "volunteerPlaces",
                            e.target.value ? Number(e.target.value) : null,
                          )
                        }
                      />
                    </Field>
                    <Field label="Hours per role">
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={values.volunteerHours ?? ""}
                        onChange={(e) =>
                          set(
                            "volunteerHours",
                            e.target.value ? Number(e.target.value) : null,
                          )
                        }
                      />
                    </Field>
                  </div>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={values.volunteerCertificate}
                      onChange={(e) =>
                        set("volunteerCertificate", e.target.checked)
                      }
                    />
                    Certificate information included
                  </label>
                  <p className="demo-note">
                    Applications do not award attendance, verified hours or
                    certificates.
                  </p>
                </>
              )}
            </Card>
            <Button className="full" disabled={busy} type="submit">
              Next: poster and preview
            </Button>
          </form>
        )}
        {step === "poster" && (
          <div className="poster-step">
            <Card className="editor-section">
              <h2>Let the artwork speak</h2>
              <p className="muted">
                {POSTER_LIMIT_LABEL}. Original aspect ratio, no cropping or
                stretched text.
              </p>
              <input
                className="visually-hidden"
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label="Upload event poster"
                onChange={upload}
                disabled={busy}
              />
              <Field
                label="Poster alt text"
                hint="Describe the artwork. Required when publishing, and before uploading a poster to an already published post."
              >
                <textarea
                  disabled={busy}
                  value={values.posterAlt}
                  maxLength={300}
                  rows={3}
                  onChange={(e) => set("posterAlt", e.target.value)}
                />
              </Field>
              {values.posterId ? (
                <>
                  <figure className="editor-poster">
                    <PosterImage
                      id={values.posterId}
                      alt={values.posterAlt || "Uploaded event poster"}
                    />
                  </figure>
                  <div className="compact-actions">
                    <Button
                      className="secondary"
                      disabled={busy}
                      onClick={() => fileRef.current?.click()}
                    >
                      <Upload size={16} />
                      Replace poster
                    </Button>
                    <button
                      className="text-button danger-text"
                      disabled={busy}
                      onClick={removePoster}
                    >
                      <X size={14} />
                      Remove poster
                    </button>
                  </div>
                </>
              ) : (
                <button
                  className="poster-upload"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus size={28} />
                  <strong>Upload a poster</strong>
                  <span>{POSTER_LIMIT_LABEL}</span>
                </button>
              )}
              <button
                className="text-button"
                disabled={busy}
                onClick={async () => {
                  if (lock.current) return;
                  lock.current = true;
                  setBusy(true);
                  let id: string | null = null;
                  try {
                    const response = await fetch(
                      "/srujana-historical-sample.jpeg",
                    );
                    if (!response.ok)
                      throw new Error("Sample poster is unavailable.");
                    const asset = await posters.upload(
                      new File(
                        [await response.blob()],
                        "srujana-historical-sample.jpeg",
                        { type: "image/jpeg" },
                      ),
                    );
                    id = asset.id;
                    const old = values.posterId;
                    const next = {
                      ...values,
                      posterId: asset.id,
                      posterSample: true,
                      posterAlt:
                        "Historical Srujana live music poster: band collage, Saturday 24 October, 3 PM. Demo sample artwork.",
                    };
                    save(next);
                    setValues(next);
                    if (old) await posters.removeIfUnreferenced(old, refs);
                  } catch (e) {
                    setError((e as Error).message);
                    if (id) {
                      try {
                        await posters.removeIfUnreferenced(id, refs);
                      } catch {}
                    }
                  } finally {
                    setBusy(false);
                    lock.current = false;
                  }
                }}
              >
                Use Srujana historical sample poster
              </button>
              <p className="demo-note">
                Srujana artwork is a historical October demo sample. Its printed
                date does not set event details or imply venue approval. Use it
                only as labelled demo artwork.
              </p>
            </Card>
            <div className="preview-label">
              <h2>Student preview</h2>
              <span className="muted">Uses the real feed card</span>
            </div>
            <EventCard event={preview} show={show} preview />
            <Button
              className="full"
              disabled={busy}
              onClick={() => saveAction("confirm")}
            >
              Next: publish confirmation
            </Button>
          </div>
        )}
        {step === "confirm" && (
          <div className="confirm-step">
            <Card className="editor-section">
              <h2>
                {event.details.status === "published"
                  ? "Review your changes"
                  : "Ready for the student feed?"}
              </h2>
              <p>
                <strong>{values.title}</strong>
              </p>
              <p className="muted">{club.name}</p>
              {validation.length > 0 ? (
                <div className="validation-summary">
                  <strong>Before publishing</strong>
                  <ul>
                    {validation.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="publish-ready">
                  <Check size={18} />
                  <span>Structured details are ready for this local demo.</span>
                </div>
              )}
              <p className="demo-disclaimer">
                Publishing makes this post visible to demo students in this
                browser. It does not publish to a shared backend, reserve a
                venue, send messages or collect payments.
              </p>
              <p className="muted">
                {values.venueMode === "tbc"
                  ? "Venue will clearly say “Venue to be confirmed”."
                  : values.venueMode === "booking"
                    ? "Publication is blocked while venue approval is pending."
                    : `Off-campus / online venue: ${values.venueName}`}
              </p>
              <Button
                className="full"
                disabled={busy || validation.length > 0}
                onClick={publish}
              >
                {event.details.status === "published"
                  ? "Save published changes"
                  : "Publish to demo feed"}
              </Button>
              <button
                className="text-button"
                disabled={busy}
                onClick={() => saveAction("details")}
              >
                Back to post details
              </button>
            </Card>
            <EventCard event={preview} show={show} preview />
          </div>
        )}
        <div className="editor-footer">
          <button
            className="text-button"
            disabled={busy}
            onClick={() => saveAction()}
          >
            Save {event.details.status === "published" ? "changes" : "draft"}
          </button>
          <Link
            className="text-button"
            to={`/events/${event.id}?preview=1`}
            onClick={(e) => {
              try {
                save();
              } catch (err) {
                e.preventDefault();
                setError((err as Error).message);
              }
            }}
          >
            Preview as student
          </Link>
        </div>
      </div>
    </div>
  );
}
