import {demoPrefix} from "../../config/staticDemo";
import {demoWorkspace} from "../../services/demo/workspaceSession";
import { readEditorRecovery, keepEditorRecovery } from "../../services/persistence/editorRecovery";
import { samplePosterFile } from "../../services/samplePoster";
import { sharedMode } from "../../services/shared/runtime";
import { Check, ImagePlus, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useCommunity } from "../../app/providers/CommunityProvider";
import {
  InlineError,
  PageHeader,
  type Show,
} from "../../components/communityUI";
import { Badge, Button, Card } from "../../components/ui";
import { blankInput, clubs } from "../../data/communityFixtures";
import type { EventPost, PostInput } from "../../data/models";
import {
  canManage,
  community,
  inputFromEvent,
} from "../../services/communityService";
import {
  POSTER_LIMIT_LABEL,
  posters,
} from "../../services/persistence/posters";
import { AccessDenied } from "../clubs/AccessDenied";
import { EventCard } from "../events/EventCard";
import { Field } from "./EditorField";
import { PostDetailsStep } from "./PostDetailsStep";
import { PosterImage } from "./PosterImage";
import { useUnsavedChanges } from "./useUnsavedChanges";
const steps = ["details", "poster", "confirm"] as const;
export function PostEditor({ show }: { show: Show }) {
  const { eventId } = useParams();
  const { state } = useCommunity();
  const [query, setQuery] = useSearchParams();
  const navigate = useNavigate();
  const event = state.events.find((e) => e.id === eventId);
  const recoveryKey = demoPrefix+`campusevent.shared-draft:${community.currentUser().id}:${eventId}`;
  const recovered = () => readEditorRecovery(recoveryKey, true);
  const [values, setValues] = useState<PostInput>(
    () => recovered() ?? (event ? inputFromEvent(event) : blankInput()),
  );
  const [savedValues, setSavedValues] = useState(() =>
    JSON.stringify(event ? inputFromEvent(event) : blankInput()),
  );
  const [revision, setRevision] = useState(event?.details.revision ?? 0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const unsavedDialog = useUnsavedChanges(
    JSON.stringify(values) !== savedValues || busy,
  );
  const lock = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const rawStep = query.get("step");
  const step = steps.includes(rawStep as (typeof steps)[number])
    ? (rawStep as (typeof steps)[number])
    : "details";
  useEffect(() => {
    const e = community.read().events.find((e) => e.id === eventId);
    if (e) {
      setValues(recovered() ?? inputFromEvent(e));
      setSavedValues(JSON.stringify(inputFromEvent(e)));
      setRevision(e.details.revision);
    }
    setError("");
    setNotice("");
  }, [eventId, event?.id]);
  useEffect(() => {
    keepEditorRecovery(recoveryKey, values, JSON.stringify(values) !== savedValues, true);
  }, [values, savedValues, recoveryKey]);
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
  const club = clubs.find((c) => c.id === event.details.clubId) ?? {name:event.club};
  const set = <K extends keyof PostInput>(key: K, value: PostInput[K]) => {
    setValues((v) => {
      const next = { ...v, [key]: value };
      const start = (input:PostInput) => Date.parse(input.eventDate+"T"+input.startTime+":00+05:30");
      if ((key === "eventDate" || key === "startTime") && Number.isFinite(start(next))) {
        if (!v.registrationClosesAt || Date.parse(v.registrationClosesAt) === start(v)) next.registrationClosesAt = new Date(start(next)).toISOString();
        if (!v.registrationOpensAt) next.registrationOpensAt = event.details.createdAt;
      }
      return next;
    });
    setNotice("");
    setError("");
  };
  async function save(input = values) {
    const result = await community.saveDraft(event!.id, input, revision);
    setRevision(result.details.revision);
    setSavedValues(JSON.stringify(input));
    setNotice(
      event!.details.status === "published"
        ? sharedMode
          ? "Published changes saved."
          : "Published changes saved locally."
        : sharedMode
          ? "Draft saved to your account."
          : "Draft saved on this device.",
    );
    setError("");
    return result;
  }
  async function saveAction(next?: (typeof steps)[number]) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await save();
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
      const asset = await posters.upload(file, event!.id);
      newId = asset.id;
      const next = { ...values, posterId: asset.id, posterSample: false };
      await save(next);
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
      await save(next);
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
  async function publish() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const saved = await save();
      const issues = community.validatePost(inputFromEvent(saved));
      if (issues.length) throw new Error(issues.join(" "));
      await community.publish(event!.id);
      show({
        title: "Posted. Students can now see it.",
        body: (
          <>
            <p>
              {sharedMode
                ? "Your event is now visible to students with access to this college pilot."
                : "Your event is now visible in the student panel in this browser."}
            </p>
            <Button onClick={() => {show(null);
              if(!sharedMode)demoWorkspace.select("student");
              if(sharedMode && document.querySelector("[data-preview-workspace]")){
                const form=document.createElement("form");form.method="post";form.action="/__preview/session";
                for(const [name,value] of [["user","asha"],["event",event!.id]]){const field=document.createElement("input");field.type="hidden";field.name=name;field.value=value;form.append(field)}
                document.body.append(form);form.submit();return;
              }
              navigate("/events/"+event!.id)}}>View as student</Button>
            <Button onClick={() => {show(null);navigate("/club/volunteering?eventId="+encodeURIComponent(event!.id))}}>Add volunteer call</Button>
            <p className="muted">
              {sharedMode
                ? "The feed refreshes every 30 seconds and when the app regains focus. Students can also refresh manually."
                : "This is device-local publishing. It is not a shared backend and does not publish to other users' devices."}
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
          ? event.details.linkedBookingId?values.venueName:"Venue approval pending"
          : values.venueName,
    details: { ...event.details, ...values },
  };
  const validation = community.validatePost(values);
  return (
    <>
      {unsavedDialog}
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
              <span>
                {steps.indexOf(step) > i ? <Check size={12} /> : i + 1}
              </span>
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
                : sharedMode
                  ? "Draft · private to your club"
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
            <PostDetailsStep
              values={values}
              set={set}
              busy={busy}
              clubName={club.name}
              linkedVenue={event.venueBooking}
              linkedBookingId={event.details.linkedBookingId}
              onNext={() => saveAction("poster")}
            />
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
                  tabIndex={sharedMode ? -1 : undefined}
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
                      const asset = await posters.upload(await samplePosterFile(), event!.id);
                      id = asset.id;
                      const old = values.posterId;
                      const next = {
                        ...values,
                        posterId: asset.id,
                        posterSample: true,
                        posterAlt:
                          "Historical Srujana live music poster: band collage, Saturday 24 October, 3 PM. Demo sample artwork.",
                      };
                      await save(next);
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
                  Srujana artwork is a historical October demo sample. Its
                  printed date does not set event details or imply venue
                  approval. Use it only as labelled demo artwork.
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
                    <span>
                      {sharedMode
                        ? "Structured details are ready to publish."
                        : "Structured details are ready for this local demo."}
                    </span>
                  </div>
                )}
                <p className="demo-disclaimer">
                  {sharedMode
                    ? "Publishing makes this post visible in your college feed. Pending venue requests still need staff approval. No payments or outbound messages are sent."
                    : "Publishing makes this post visible to demo students in this browser. It does not publish to a shared backend, reserve a venue, send messages or collect payments."}
                </p>
                <p className="muted">
                  {values.venueMode === "tbc"
                    ? "Venue will clearly say “Venue to be confirmed”."
                    : values.venueMode === "booking"
                      ? event.details.venueState==="changed"?"Venue changed. Request a new booking before publishing.":event.details.linkedBookingId&&event.venueBooking?.status==="confirmed"?"Venue confirmed. Your booking must remain confirmed when you publish.":"Publication is blocked while venue approval is pending."
                      : `Off-campus / online venue: ${values.venueName}`}
                </p>
                <Button
                  className="full"
                  disabled={busy || validation.length > 0}
                  onClick={publish}
                >
                  {event.details.status === "published"
                    ? "Save published changes"
                    : sharedMode
                      ? "Publish to college feed"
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
              onClick={async (e) => {
                try {
                  await save();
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
    </>
  );
}
