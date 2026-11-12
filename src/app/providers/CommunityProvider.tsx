import {
  createContext,
  useContext,
  useEffect,
  useState,
  type Context as ReactContext,
  type ReactNode,
} from "react";
import type { CommunityState } from "../../data/models";
import { community, COMMUNITY_CHANGED } from "../../services/communityService";
type CommunityContextValue = {
  state: CommunityState;
  refresh: () => void;
} | null;
// Preserve context identity across Vite updates while a form is open.
const Context: ReactContext<CommunityContextValue> =
  import.meta.hot?.data.communityContext ??
  createContext<CommunityContextValue>(null);
if (import.meta.hot) import.meta.hot.data.communityContext = Context;
export function CommunityProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CommunityState | null>(null);
  const [error, setError] = useState("");
  function refresh() {
    try {
      setState(community.read());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    refresh();
    window.addEventListener(COMMUNITY_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.removeEventListener(COMMUNITY_CHANGED, refresh);
      window.removeEventListener("storage", refresh);
      clearInterval(timer);
    };
  }, []);
  if (error && !state)
    return (
      <div className="app-surface storage-error">
        <h1>Saved data needs attention</h1>
        <p role="alert">{error}</p>
        <button className="button" onClick={refresh}>
          Retry without resetting
        </button>
      </div>
    );
  if (!state)
    return (
      <div className="app-surface storage-error" role="status">
        Loading your local demo…
      </div>
    );
  return (
    <Context.Provider value={{ state, refresh }}>
      {error && (
        <div className="recovery-banner" role="alert">
          <p>{error}</p>
          <p>Showing the last loaded data. Unsaved form input is kept.</p>
          <button className="button" onClick={refresh}>
            Retry without resetting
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
