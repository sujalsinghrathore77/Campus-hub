import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
await build({
  entryPoints: ["server/testing/sqlite.ts", "server/testing/seeds.ts"],
  outdir: ".local-data/smoke",
  bundle: true,
  platform: "node",
  format: "esm",
});
const { SqliteDatabase, MemoryBucket } = await import(
  pathToFileURL(process.cwd() + "/.local-data/smoke/sqlite.js")
);
const { seedTestDatabase } = await import(
  pathToFileURL(process.cwd() + "/.local-data/smoke/seeds.js")
);
const worker = (
  await import(pathToFileURL(process.cwd() + "/dist/server/index.js"))
).default;
const db = new SqliteDatabase();
db.migrate();
seedTestDatabase(db);
const env = { DB: db, BUCKET: new MemoryBucket() };
const call = (path, body, user = "student-a") =>
  worker.fetch(
    new Request("https://campus.test" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "oai-authenticated-user-id": user,
        "oai-authenticated-user-email": `${user}@pilot.test`,
        ...(body
          ? {
              Origin: "https://campus.test",
              "Content-Type": "application/json",
              "X-CampusEvent-CSRF": "same-origin",
              "Idempotency-Key": crypto.randomUUID(),
            }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
try {
  assert.equal((await call("/")).status, 200);
  assert.equal((await call("/demo/book")).status, 200);
  const denied = await call("/api/mutations", {
    operation: "createDraft",
    args: ["lead-membership-a", "forbidden-event"],
  });
  assert.equal(denied.status, 403);
  const value = await (await call("/api/session")).json();
  assert.equal(value.user.id, "student-a");
  assert.equal(value.state.events.length, 0);
  assert.equal(
    (
      await call(
        "/api/mutations",
        {
          operation: "createDraft",
          args: ["lead-membership-a", "worker-smoke-event"],
        },
        "lead-a",
      )
    ).status,
    200,
  );
  console.log(
    "Built Worker smoke: assets, demo routing, shared session, permissions and persistent write passed.",
  );
} finally {
  db.close();
}
