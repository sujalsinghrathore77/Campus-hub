import {SignIn} from "../../features/account/SignIn";
import { maintainDemoWorkflow } from "../../services/workflow/demoStore";
import { initialiseDemoSession } from "../../services/persistence/demoSession";
import {
  createContext,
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
  request,
  refreshShared,
  session,
  sharedMode,
  usesPreviewBookingRefresh,
} from "../../services/shared/runtime";
type Value = { state: CommunityState; refresh: () => void } | null;
const Context = createContext<Value>(null);
export function CommunityProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CommunityState | null>(null),
    [error, setError] = useState(""),
    [status, setStatus] = useState(0), [code,setCode]=useState("");
  const location = useLocation();
  async function refresh() {
    try {
      if (sharedMode) await refreshShared();
      else { initialiseDemoSession(); await maintainDemoWorkflow(); }
      setState(community.read());
      setError("");
      setStatus(0);
    } catch (e) {
      setError((e as Error).message);
      setStatus(e instanceof ApiError ? e.status : 0);setCode(e instanceof ApiError?e.code:"");
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setState(null);
        if (e.status===401 && document.querySelector("[data-preview-workspace]")) {
          window.location.replace("/__preview/workspace?return_to="+encodeURIComponent(window.location.pathname));
        }
      }
    }
  }
  useEffect(() => {
    void refresh();
  }, [location.pathname]);
  useEffect(() => {
    const changed = () => {
      if (!sharedMode || session) setState(community.read());
    };
    const focus = () => {
      void refresh();
    };
    window.addEventListener(COMMUNITY_CHANGED, changed);
    window.addEventListener("storage", focus);
    window.addEventListener("focus", focus);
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
      active = false;
      clearTimeout(timer);
    };
  }, [location.pathname]);
  if(!state&&sharedMode&&(status===401||status===403))return <SignIn status={status} code={code}/>;
  if (!state)
    return (
      <div className="app-surface storage-error">
        <h1>CampusEvent</h1>
        <p>
          {sharedMode
            ? "Acharya Institute of Technology · shared pilot"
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
        <p>
          <a href="/demo/">Open preserved local demo</a>
        </p>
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
      {children}
    </Context.Provider>
  );
}
export function useCommunity() {
  const value = useContext(Context);
  if (!value) throw new Error("CommunityProvider is required.");
  return value;
}
