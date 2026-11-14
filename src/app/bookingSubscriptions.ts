/** One subscription per mount. StrictMode cleanup/remount must not duplicate refreshes. */
export function subscribeBookingRefresh(target: EventTarget, refresh: () => void) {
  target.addEventListener("storage", refresh);
  target.addEventListener("campusevent:community-change", refresh);
  return () => {
    target.removeEventListener("storage", refresh);
    target.removeEventListener("campusevent:community-change", refresh);
  };
}
