import { useState } from "react";
import { demoPrefix, staticBuild } from "../../config/staticDemo";
export function StaticDemoDrawer() {
  const [error, setError] = useState("");
  async function reset() {
    if (
      !staticBuild ||
      !window.confirm(
        "Reset this static demo, including saved posts, bookings and registrations?",
      )
    )
      return;
    try {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase(
          demoPrefix + "campusevent.posters.v1",
        );
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(Error("Close other demo tabs and retry."));
      });
      for (const storage of [localStorage, sessionStorage]) {
        for (const key of Object.keys(storage))
          if (key.startsWith(demoPrefix)) storage.removeItem(key);
      }
      window.location.assign(staticBuild.base);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <p>
        Built {staticBuild?.date} · commit <code>{staticBuild?.commit}</code>
      </p>
      <button className="button secondary" onClick={reset}>
        Reset demo data
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
