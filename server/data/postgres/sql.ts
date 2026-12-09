/** Compatibility for existing prepared statements. New repositories use native SQL. */
export function postgresSQL(sql: string) {
  let n = 0,
    quoted = false,
    out = "";
  sql = sql
    .replace(/`/g, "")
    .replace(/\) year\b/g, ") AS year")
    .replace(/BEGIN IMMEDIATE/g, "BEGIN")
    .replace(
      /strftime\('%Y-%m-%dT%H:%M:%fZ','now'\)/g,
      "to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')",
    )
    .replace(
      /json_extract\(([^,]+),\s*'\$\.([^']+)'\)/g,
      (_, col, path) => `(${col}::jsonb #>> '{${path.split(".").join(",")}}')`,
    )
    .replace(
      /json_set\((\w+),\s*'\$\.([^']+)',\s*'([^']*)'\)/g,
      (_, col, path, value) =>
        `jsonb_set(${col}::jsonb,'{${path.split(".").join(",")}}',to_jsonb('${value}'::text))::text`,
    )
    .replace(/\bIS NOT '([^']*)'/g, "IS DISTINCT FROM '$1'")
    .replace(/\bcollegeId\b/g, '"collegeId"')
    .replace(/\bcollegeName\b/g, '"collegeName"')
    .replace(/\bclubId\b/g, '"clubId"')
    .replace(/\buserId\b/g, '"userId"');
  sql=sql.replace(/json_each\((\?|[\w.]+)\) AS (\w+)/g,(_,arg,alias)=>`jsonb_array_elements_text(${arg}::jsonb) AS ${alias}(value)`);
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (quoted && sql[i + 1] === "'") {
        out += sql[++i];
        continue;
      }
      quoted = !quoted;
    } else out += ch === "?" && !quoted ? "$" + ++n : ch;
  }
  return out;
}
