const active = new Set<string>(),
  listeners = new Set<() => void>();
export const busySnapshot = () => active.size > 0;
export function subscribeBusy(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function setRequestBusy(key: string, busy: boolean) {
  if (busy) active.add(key);
  else active.delete(key);
  for (const fn of listeners) fn();
}
export function retryDelay(
  header: string | null,
  attempt: number,
  now = Date.now(),
  random = Math.random,
): number | null {
  if (header === null) return null;
  const seconds = Number(header),
    base =
      Number.isFinite(seconds) && seconds >= 0
        ? seconds * 1000
        : Date.parse(header) - now;
  if (!Number.isFinite(base) || base < 0 || base > 8000) return null;
  return Math.min(
    8000,
    Math.max(base, 250) * 2 ** attempt + Math.floor(random() * 250),
  );
}
