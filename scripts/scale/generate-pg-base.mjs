import fs from "node:fs";
let out =
  "-- Expand-only compatibility schema. Original JSON bytes remain text.\nCREATE EXTENSION IF NOT EXISTS btree_gist;\n";
for (const f of fs
  .readdirSync("drizzle")
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  const sql = fs.readFileSync("drizzle/" + f, "utf8");
  for (const m of sql.matchAll(
    /CREATE TABLE[\s\S]*?;|CREATE (?:UNIQUE )?INDEX[\s\S]*?;/g,
  )) {
    let s = m[0]
      .replaceAll("`", "")
      .replaceAll("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ")
      .replace(/CREATE (UNIQUE )?INDEX /, "CREATE $1INDEX IF NOT EXISTS ");
    if (s.includes("event_booking_unique"))
      s =
        "CREATE UNIQUE INDEX IF NOT EXISTS event_booking_unique ON events(college_id,((data::jsonb)#>>'{details,linkedBookingId}')) WHERE (data::jsonb)#>>'{details,linkedBookingId}' IS NOT NULL;";
    out += s + "\n";
  }
}
fs.writeFileSync("db/postgres/001-expand.sql", out);
