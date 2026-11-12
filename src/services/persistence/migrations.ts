/** Additive compatibility for v2 records saved before optional artwork flags.
 * The parsed copy is upgraded in memory; reads never rewrite the stored bytes.
 * Core content, IDs, counts, statuses and unknown fields are never replaced.
 */
export function migrateOptionalV2Fields(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const state = value as Record<string, unknown>;
  if (state.schemaVersion !== 2 || !Array.isArray(state.events)) return value;
  for (const event of state.events) {
    if (
      !event ||
      typeof event !== "object" ||
      !event.details ||
      typeof event.details !== "object"
    )
      continue;
    const details = event.details as Record<string, unknown>;
    if (!("posterSample" in details))
      details.posterSample = details.posterId === "bundled:srujana";
    if (!("historicalDemo" in details))
      details.historicalDemo = event.id === "srujana-historical-sample";
  }
  return value;
}
