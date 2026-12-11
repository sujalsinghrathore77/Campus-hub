import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
await build({
  entryPoints: ["server/testing/sqlite.ts", "server/testing/seeds.ts"],
  outdir: ".local-data/smoke",
  bundle: true,
  packages: "external",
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
for(const route of ['/','/demo/','/favicon.svg','/missing-file.xyz']){const response=await worker.fetch(new Request('https://campus.test'+route),env);assert.ok(response.headers.get('X-Request-ID'),'Trace missing for '+route);}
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
  const entry = await call("/");
  assert.equal(entry.status, 302);
  assert.equal(entry.headers.get("Location"), "/demo/start");
  for (const path of [
    "/events/shared-deep-link",
    "/book",
    "/volunteer",
    "/callback",
    "/signin-with-chatgpt",
    "/signout-with-chatgpt",
  ]) {
    const response = await call(path);
    assert.notEqual(response.status, 302);
  }
  const demoBefore = db.connection
    .prepare("SELECT COUNT(*) n FROM mutations")
    .get().n;
  for (const path of [
    "/demo/",
    "/demo/book",
    "/demo/book/main-auditorium/slot",
    "/demo/volunteer",
    "/demo/workspace",
    "/demo/workflow/queue",
    "/demo/workflow/calendar",
    "/demo/workflow/chains",
  ]) {
    assert.equal((await call(path)).status, 200);
  }
  assert.equal(
    db.connection.prepare("SELECT COUNT(*) n FROM mutations").get().n,
    demoBefore,
  );
  assert.equal((await call("/demo/book")).status, 200);
  assert.equal(typeof worker.scheduled, "function");
  await worker.scheduled({}, env);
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
  const discovery=await worker.fetch(new Request("https://campus.test/mcp",{method:"POST",body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})}),env);
  assert.equal((await discovery.json()).result.tools.length,2);
  const job=await worker.fetch(new Request("https://campus.test/mcp",{method:"POST",headers:{"oai-authenticated-user-id":"student-a","oai-authenticated-user-email":"student-a@pilot.test"},body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"run_booking_reminders",arguments:{}}})}),{...env,CAMPUS_MAINTENANCE_USER_ID:"student-a"});
  assert.equal(job.status,200);assert.equal(db.connection.prepare("SELECT COUNT(*) n FROM maintenance_runs").get().n,1);
  console.log(
    "Built Worker smoke: assets, demo routing, shared session, permissions and persistent write passed.",
  );
} finally {
  db.close();
}
