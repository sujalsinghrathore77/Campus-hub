import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "../../components/ui";
import {
  accountClient,
  intendedDestination,
} from "../../services/account/client";
import {ApiError, request} from "../../services/shared/runtime";
import "../../styles/account.css";
export function SignIn({
  status = 0,
  code = "",
}: {
  status?: number;
  code?: string;
}) {
  const location = useLocation(),
    q = new URLSearchParams(location.search),
    destination = intendedDestination(
      location.pathname === "/sign-in"
        ? q.get("return_to")
        : location.pathname + location.search,
    ),
    [options, setOptions] = useState<{
      ready: boolean;
      path: string;
      synthetic?: boolean;
      production?: boolean;
    } | null>(null),
    [error, setError] = useState(""),
    [leaving, setLeaving] = useState(false);
  useEffect(() => {
    let active = true;
    accountClient
      .signInOptions()
      .then((x) => {
        if (active) setOptions(x);
      })
      .catch(() => {
        if (active)
          setError("Sign-in is temporarily unavailable. Please try again.");
      });
    return () => {
      active = false;
    };
  }, []);
  const reason = q.get("reason") ?? "";
  const ref = q.get("ref") ?? "";
  const reference = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ref) ? ref : "";
  const inAppBrowser = options?.production && /WhatsApp|Instagram|FBAN|FBAV|; wv\)/i.test(navigator.userAgent);
  const messages: Record<string,string> = {
    restricted: "This Google account could not access Campus Hub. Students use an AIT account. Invited staff and club leads use the exact account invited by their administrator.",
    "invite-expired": "This invitation has expired. Ask your Campus Hub administrator for a new invitation.",
    "invite-revoked": "This invitation is no longer active. Contact your Campus Hub administrator.",
    unavailable: "Sign-in is temporarily unavailable. Please try again.",
    activation: "Campus Hub could not activate your invitation. Try again or share the reference below with your administrator.",
    session: "Campus Hub could not start your session. Try signing in again.",
    provider: "Google sign-in could not be verified. Try again using Safari or Chrome.",
    browser: "Open Campus Hub in Safari or Chrome to finish signing in.",
    retry: "Google sign-in did not finish. Start again in the same browser.",
  };
  const message =
    code === "ACCOUNT_DELETED" ? "This account has been deleted. Contact your college organiser if you need help."
      : status === 403 ? messages.restricted
      : status === 401 ? "Your session expired. Sign in again to continue."
      : Object.hasOwn(messages,reason) ? messages[reason] : "";
  return (
    <main className="m5-signin campus-signin">
      <div className="campus-signin-content">
      <div className="campus-signin-mark" aria-label="Campus Hub" role="img">C</div>
      <h1>Book it. Post it.<br />Prove you were there.</h1>
      <p className="campus-signin-description">One app for venues, club events and volunteering at AIT.</p>
      {message && (
        <p className="m5-signin-error" role="alert">
          {message}{reference && <><br />Reference: {reference}</>}
        </p>
      )}
      {error && (
        <p className="m5-signin-error" role="alert">
          {error}
        </p>
      )}
      {inAppBrowser && <p role="status">Use the app menu to open this page in Safari or Chrome before signing in.</p>}
      <Button
        className="m5-google"
        disabled={!options || leaving || !!inAppBrowser}
        aria-busy={leaving || (!options && !error)}
        onClick={() => {
          if (!options?.ready) {
            setError(
              options?.production ? "Google sign-in is awaiting configuration." : "Google sign-in is not connected on this preview yet. You can still explore the demo.",
            );
            return;
          }
          setLeaving(true);
          window.location.assign(options.production
            ? options.path
            : options.path + "?return_to=" + encodeURIComponent(destination));
        }}
      >
        Continue with Google
      </Button>
      <p className="campus-signin-note">{options?.production ? "Students use @acharya.ac.in. Invited staff and club leads can use their authorized Gmail account." : "Use your invited college email. Access is invitation only."}</p>
      <span className="sr-only" role="status">{leaving ? "Opening Google sign-in…" : !options && !error ? "Checking sign-in availability…" : ""}</span>
      {options?.synthetic && (
        <p className="m5-synthetic">
          Local synthetic sign-in · test accounts only
        </p>
      )}
      {options && !options.production && <a href="/demo/">Explore the demo</a>}
      {options && !options.production && <footer>
        <Link to="/privacy">Privacy policy</Link>
        <Link to="/terms">Terms</Link>
      </footer>}
      </div>
    </main>
  );
}

function LegacyProfile() {
  return (
    <main className="m5-signin">
      <div className="m5-brand">CampusEvent</div>
      <h1>Complete your profile</h1>
      <form method="post" className="m5-profile-form">
        <label htmlFor="academic-year">Current academic year</label>
        <p id="academic-year-help">Enter your year of study, from 1 to 8.</p>
        <input id="academic-year" aria-describedby="academic-year-help" name="year"
          type="number" min="1" max="8" step="1" required />
        <Button className="m5-google" type="submit">Save and continue</Button>
      </form>
    </main>
  );
}

type Registration = {
  current: {name:string; usn:string|null; phone:string|null; department:string|null; year:number; mentor:string|null};
  email:string;
  departments:string[];
  mentors:{id:string;name:string}[];
};

export function CompleteProfile() {
  const editing = new URLSearchParams(useLocation().search).get("edit") === "1";
  const [production,setProduction] = useState<boolean>();
  const [data,setData] = useState<Registration>();
  const [error,setError] = useState("");
  const [saving,setSaving] = useState(false);
  const [loadError,setLoadError] = useState("");
  const [loading,setLoading] = useState(true);
  const [loadAttempt,setLoadAttempt] = useState(0);
  const submitting = useRef(false);
  function retryLoad() {
    setLoadError("");
    setLoading(true);
    setLoadAttempt(attempt=>attempt+1);
  }
  useEffect(() => {
    let active = true;
    accountClient.signInOptions().then(async options => {
      if (active) setProduction(!!options.production);
      if (options.production) {
        const profile = await request<Registration>("/api/account/student-registration");
        if (active) setData(profile);
      }
    }).catch(err => {
      if (active) setLoadError(err instanceof ApiError && err.status===401
        ? "Your session expired. Sign in again to continue."
        : "Campus Hub could not load your profile and departments. Try again.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [loadAttempt]);
  if (production === false) return <LegacyProfile />;
  return (
    <main className="m5-signin m5-student-onboarding">
      <div className="m5-brand">Campus Hub</div>
      <h1>{editing ? "Edit student profile" : "Complete your profile"}</h1>
      {loadError && <p className="m5-signin-error" role="alert">{loadError}</p>}
      {loading && <p role="status">Loading your profile and departments…</p>}
      {loadError && !data && <>
        <Button className="m5-google" onClick={retryLoad}>Try again</Button>
        <a href="/sign-in">Return to sign-in</a>
      </>}
      {data && <form className="m5-profile-form" onSubmit={async event => {
        event.preventDefault();
        if (submitting.current || loading || !data.departments.length) return;
        submitting.current = true;
        const fields = new FormData(event.currentTarget);
        setError("");
        setSaving(true);
        try {
          await request("/api/account/student-registration", {
            name:fields.get("name"), usn:fields.get("usn"), phone:fields.get("phone"),
            department:fields.get("department"), year:Number(fields.get("year")), mentor:fields.get("mentor"),
          });
          window.location.assign(editing ? "/profile" : "/home");
        } catch (err) {
          setError((err as Error).message);
          submitting.current = false;
          setSaving(false);
        }
      }}>
        <label>Full name<input name="name" autoComplete="name" defaultValue={data.current.name===data.email?"":data.current.name} maxLength={120} required /></label>
        <label>Verified college email<input type="email" value={data.email} readOnly /></label>
        <label>USN<input name="usn" defaultValue={data.current.usn??""} minLength={5} maxLength={20} autoCapitalize="characters" required /></label>
        <label>Phone number<input name="phone" type="tel" autoComplete="tel" defaultValue={data.current.phone??""} maxLength={24} required /></label>
        <label><span id="student-department-label">Department</span><select aria-labelledby="student-department-label" aria-describedby={!data.departments.length ? "student-departments-unavailable" : undefined} name="department" defaultValue={data.current.department??""} required>
          <option value="" disabled>Choose a department</option>
          {data.departments.map(department=><option key={department}>{department}</option>)}
        </select></label>
        {!data.departments.length && !loading && !loadError && (
          <p id="student-departments-unavailable" role="status">AIT has no departments configured yet. You can save once your college organiser adds them.</p>
        )}
        {!loading && (!data.departments.length || loadError) &&
          <Button className="m5-google" type="button" onClick={retryLoad}>Reload departments</Button>}
        <label><span id="student-year-label">Year of study</span><select aria-labelledby="student-year-label" name="year" defaultValue={data.current.year||""} required>
          <option value="" disabled>Choose your year</option>
          {Array.from({length:8},(_,i)=><option key={i+1} value={i+1}>Year {i+1}</option>)}
        </select></label>
        <label><span id="student-mentor-label">Mentor name</span><select aria-labelledby="student-mentor-label" name="mentor" aria-describedby="mentor-preference" defaultValue={data.mentors.some(mentor=>mentor.id===data.current.mentor)?data.current.mentor??"":""}>
          <option value="">Not assigned yet</option>
          {data.mentors.map(mentor=><option key={mentor.id} value={mentor.id}>{mentor.name}</option>)}
        </select></label>
        <p id="mentor-preference">Your selection is a preference. College staff verify mentor assignments.</p>
        {error && <p className="m5-signin-error" role="alert">{error}</p>}
        <Button className="m5-google" type="submit" disabled={saving||loading||!data.departments.length}>
          {saving ? "Saving…" : editing ? "Save changes" : "Save and continue"}
        </Button>
        {editing && <a href="/profile">Back to profile</a>}
      </form>}
    </main>
  );
}
