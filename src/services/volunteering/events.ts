/** Subscription boundary shared by volunteering reads; release both sources on unmount. */
export function subscribeVolunteerChanges(
  refresh: () => void,
  target: EventTarget = window,
): () => void {
  const sources = ['campusevent:volunteer-change', 'campusevent:community-change'];
  for (const source of sources) target.addEventListener(source, refresh);
  return () => {
    for (const source of sources) target.removeEventListener(source, refresh);
  };
}
