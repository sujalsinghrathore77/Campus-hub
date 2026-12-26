import {SignIn} from "../../features/account/SignIn";
import { maintainDemoWorkflow } from "../../services/workflow/demoStore";
import { initialiseDemoSession } from "../../services/persistence/demoSession";
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import type { CommunityState } from "../../data/models";
import { community, COMMUNITY_CHANGED } from "../../services/communityService";
import {
  ApiError,
  clearSharedSession,
  request,
  refreshShared,
  session,
  sharedMode,
  usesPreviewBookingRefresh,
  reuseLeadSession,
} from "../../services/shared/runtime";
type Value = { state: CommunityState; refresh: () => void } | null;
const Context = createContext<Value>(null);
export function CommunityProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CommunityState | null>(null),
    [error, setError] = useState(""),
    [status, setStatus] = useState(0), [code,setCode]=useState("");
  const location = useLocation();
  async function refresh(force=false) {
    try {
      if (sharedMode) await refreshShared(force);
      else { initialiseDemoSession(); await maintainDemoWorkflow(); }
      setState(community.read());
      setError("");
      setStatus(0);
    } catch (e) {
      setError((e as Error).message);
      setStatus(e instanceof ApiError ? e.status : 0);setCode(e instanceof ApiError?e.code:"");
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        clearSharedSession();
        setState(null);
        if (e.status===401 && document.querySelector("[data-preview-workspace]")) {
          window.location.replace("/__preview/workspace?return_to="+encodeURIComponent(window.location.pathname));
        }
      }
    }
  }
  const registrationRoute = new URLSearchParams(location.search).has("registration");
  useEffect(() => {
    if (!sharedMode || !reuseLeadSession(location.pathname,location.search,session)) void refresh();
  }, [location.pathname, registrationRoute]);
  useEffect(() => {
    const changed = () => {
      if (!sharedMode || session) setState(community.read());
    };
    const focus = () => {
      void refresh();
    };
    const restore = (event:PageTransitionEvent) => {
      if (!sharedMode || !event.persisted) return;
      if (!session) setState(null);
      void refresh();
    };
    const postCommitted = () => void refresh(true);
    window.addEventListener(COMMUNITY_CHANGED, changed);
    window.addEventListener("storage", focus);
    window.addEventListener("focus", focus);
    window.addEventListener("pageshow", restore);
    window.addEventListener("campusevent:post-committed", postCommitted);
    let active = true;
    let delay = 5000;
    let lastRevision: number | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      if (document.visibilityState === "visible") {
        try {
          if (usesPreviewBookingRefresh()) {
            const {revision} = await request<{revision:number}>("/api/booking-revision");
            if (active && (revision !== lastRevision || !session)) {
              await refreshShared();
              if (active) {
                window.dispatchEvent(new Event("campusevent:workflow-change"));
                setError("");
                lastRevision = revision;
              }
            }
          } else await refresh();
          delay = 5000;
        } catch (error) {
          if (active && error instanceof ApiError && [401,403].includes(error.status)) await refresh();
          delay = Math.min(30000, delay * 2);
        }
      }
      if (active) timer = setTimeout(tick, usesPreviewBookingRefresh() ? delay : 30000);
    }
    timer = setTimeout(tick, usesPreviewBookingRefresh() ? delay : 30000);
    return () => {
      window.removeEventListener(COMMUNITY_CHANGED, changed);
      window.removeEventListener("storage", focus);
      window.removeEventListener("focus", focus);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("campusevent:post-committed", postCommitted);
      active = false;
      clearTimeout(timer);
    };
  }, []);
  useEffect(()=>{
    if(!sharedMode)return;
    const splash=document.getElementById("campus-loading");
    if (!state && [401,403].includes(status) && splash && !document.querySelector("[data-preview-workspace]")) {
      window.location.replace(status===403 ? "/sign-in?reason=restricted" : "/sign-in");
      return;
    }
    if(state || status===403) splash?.dispatchEvent(new Event("campus:ready"));
  },[state,status]);
  useEffect(()=>{
    const retry=document.getElementById("campus-loading-retry");
    const handle=(event:Event)=>{event.preventDefault();void refresh();};
    retry?.addEventListener("campus:retry",handle);
    return ()=>retry?.removeEventListener("campus:retry",handle);
  },[]);
  if(!state&&sharedMode&&document.getElementById("campus-loading") && status!==403)return null;
  if(!state&&sharedMode&&(status===401||status===403))return <SignIn status={status} code={code}/>;
  if (!state)
    return (
      <div className="app-surface storage-error">
        <h1>CampusEvent</h1>
        <p>
          {sharedMode
            ? "Acharya Institute of Technology"
            : "Local demo"}
        </p>
        <p role={error ? "alert" : "status"}>
          {error || "Loading your account…"}
        </p>
        {sharedMode && (status === 401 || status === 403) && (
          <a
            className="button"
            target="_top"
            href={`/signin-with-chatgpt?return_to=${encodeURIComponent(window.location.pathname + window.location.search)}`}
          >
            Sign in with ChatGPT
          </a>
        )}
        {status === 403 && (
          <p>
            Use the explicitly invited account. Club lead access is assigned
            separately by the pilot operator.
          </p>
        )}
        {error && (
          <button className="button" onClick={() => void refresh()}>
            Retry
          </button>
        )}
        {!sharedMode && <p><a href="/demo/">Open preserved local demo</a></p>}
      </div>
    );
  return (
    <Context.Provider value={{ state, refresh: () => void refresh() }}>
      {error && (
        <div className="recovery-banner" role="alert">
          <p>{error}</p>
          <p>Showing the last loaded data. Unsaved input is kept.</p>
          <button className="button" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
      )}
      {sharedMode ? <Fragment key={session?.college.id+":"+session?.user.id}>{children}</Fragment> : children}
    </Context.Provider>
  );
}
export function useCommunity() {
  const value = useContext(Context);
  if (!value) throw new Error("CommunityProvider is required.");
  return value;
}
