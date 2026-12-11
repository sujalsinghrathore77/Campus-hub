import type { SqliteDatabase } from "../testing/sqlite";
export function previewStatus(
  db: SqliteDatabase,
  urls: Set<string>,
  sessions: number,
) {
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const rows = db.connection
    .prepare(
      "SELECT data FROM events WHERE college_id='preview' AND id IN ('review-event','live','workshop') ORDER BY id",
    )
    .all();
  const escape = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const events = rows.map((row) => JSON.parse(String(row.data)));
  const expired = events.filter((e) => e.details.eventDate < today);
  return `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Preview status</title><main><h1>Preview status</h1>
  <p>Build date (UTC): ${escape(process.env.CAMPUS_BUILD_DATE ?? "unknown")} · commit <code>${escape(process.env.CAMPUS_BUILD_COMMIT ?? "unknown")}</code></p>
  <p>Today (Asia/Kolkata): ${today}</p><p>Signed-in preview sessions: ${sessions}</p>
  <h2>Reachable LAN URLs</h2>${urls.size ? [...urls].map((url) => `<p><a href="${escape(url)}">${escape(url)}</a></p>`).join("") : "<p>No LAN address verified from this computer.</p>"}
  <h2>Seeded events</h2><ul>${events.map((e) => `<li>${escape(e.title)} · ${escape(e.details.eventDate)}</li>`).join("")}</ul>
  ${expired.length ? "<p role='alert'>Warning: a seeded event is in the past. Reset preview data to generate fresh dates.</p>" : ""}<a href="/__preview/workspace">Preview workspace</a></main></html>`;
}
