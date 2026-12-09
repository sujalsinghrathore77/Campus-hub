import { connectPostgres } from "../data/postgres/connection";
import { createServer } from "node:http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { SqliteDatabase } from "../testing/sqlite";
import { seedTestDatabase } from "../testing/seeds";
import { api } from "../http/api";
import type { Bucket } from "../types";
if(process.env.CAMPUS_DATABASE_PROVIDER&&!['postgres','sqlite'].includes(process.env.CAMPUS_DATABASE_PROVIDER))throw new Error('Unknown server database provider; refusing fallback');
const pgRuntime =
  process.env.CAMPUS_DATABASE_PROVIDER === "postgres"
    ? await connectPostgres(process.env)
    : null;
const db =
  pgRuntime?.DB ?? new SqliteDatabase(".local-data/development.sqlite");
if (db instanceof SqliteDatabase) {
  db.migrate();
  if (!db.connection.prepare("SELECT 1 FROM colleges WHERE id='alpha'").get())
    seedTestDatabase(db);
}
const users = [
  "lead-a",
  "lead-b",
  "student-a",
  "student-b",
  "student-c",
  "outsider",
];
const secret = randomBytes(32);
const sign = (s: string) =>
  createHmac("sha256", secret).update(s).digest("base64url");
function identity(cookie: string) {
  const token = /campus_local_test=([^;]+)/.exec(cookie)?.[1];
  if (!token) return null;
  try {
    const [payload, sig] = token.split("."),
      expected = sign(payload);
    if (
      !sig ||
      sig.length !== expected.length ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    )
      return null;
    const value = JSON.parse(Buffer.from(payload, "base64url").toString());
    return users.includes(value.id) && value.expires > Date.now()
      ? value.id
      : null;
  } catch {
    return null;
  }
}
class DiskBucket implements Bucket {
  async put(key: string, body: ArrayBuffer | Uint8Array) {
    const path = ".local-data/posters/" + key;
    await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
    await writeFile(path, new Uint8Array(body));
  }
  async get(key: string) {
    try {
      const b = await readFile(".local-data/posters/" + key);
      return {
        arrayBuffer: async () =>
          b.buffer.slice(
            b.byteOffset,
            b.byteOffset + b.byteLength,
          ) as ArrayBuffer,
      };
    } catch {
      return null;
    }
  }
  async delete(key: string) {
    await unlink(".local-data/posters/" + key).catch(() => {});
  }
}
const bucket = new DiskBucket();
const server = createServer(async (req, res) => {
  try {
    const origin = `http://${req.headers.host}`,
      url = new URL(req.url || "/", origin);
    if (url.pathname === "/signin-with-chatgpt") {
      const dest = url.searchParams.get("return_to") || "/";
      res.setHeader("Content-Type", "text/html");
      res.end(
        `<html><meta name="viewport" content="width=device-width"><title>CampusEvent local test sign-in</title><body style="font:16px system-ui;max-width:480px;margin:60px auto;padding:20px"><h1>Local test sign-in</h1><p>Simulated accounts for this development database. This does not authenticate a real person.</p><form method="post" action="/__local-test-signin"><input type="hidden" name="return_to" value="${dest.replace(/[<>"&]/g, "")}"><label>Test account <select name="user">${users.map((id) => `<option>${id}</option>`).join("")}</select></label><p><button>Continue in local test mode</button></p></form></body></html>`,
      );
      return;
    }
    if (url.pathname === "/__local-test-signin" && req.method === "POST") {
      if (req.headers.origin !== origin) {
        res.writeHead(403).end();
        return;
      }
      let data = "";
      for await (const chunk of req) {
        data += chunk;
        if (data.length > 4096) throw new Error("Too large");
      }
      const body = new URLSearchParams(data),
        id = body.get("user");
      if (!id || !users.includes(id)) {
        res.writeHead(400).end();
        return;
      }
      const payload = Buffer.from(
        JSON.stringify({ id, expires: Date.now() + 8 * 3600000 }),
      ).toString("base64url");
      let dest = body.get("return_to") || "/";
      if (!dest.startsWith("/") || dest.startsWith("//")) dest = "/";
      res.writeHead(303, {
        "Set-Cookie": `campus_local_test=${payload}.${sign(payload)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800`,
        Location: dest,
      });
      res.end();
      return;
    }
    if (url.pathname === "/signout-with-chatgpt") {
      res
        .writeHead(303, {
          "Set-Cookie":
            "campus_local_test=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
          Location: "/",
        })
        .end();
      return;
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers))
      if (v && !k.startsWith("oai-authenticated-") && k !== "cf-connecting-ip")
        headers.set(k, Array.isArray(v) ? v.join(",") : v);
    headers.set("CF-Connecting-IP", req.socket.remoteAddress ?? "local");
    const id = identity(req.headers.cookie || "");
    if (id) {
      headers.set("oai-authenticated-user-id", id);
      headers.set(
        "oai-authenticated-user-email",
        `${id}@${id === "outsider" ? "other" : "pilot"}.test`,
      );
      headers.set("oai-authenticated-user-full-name", id);
    }
    let length = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 9 * 1024 * 1024) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    let response = await api(
      new Request(url, {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method || "GET")
          ? undefined
          : Buffer.concat(chunks),
      }),
      {
        DB: db,
        DATA: pgRuntime?.DATA,
        BUCKET: bucket,
        HOLD_TTL_MINUTES: "120",
      },
    );
    if (url.pathname === "/api/session" && response.ok) {
      const data = (await response.json()) as object;
      response = Response.json(
        { ...data, authMode: "local-test" },
        { headers: response.headers },
      );
    }
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        error: {
          message: "Local development server failed. Inspect its terminal.",
        },
      }),
    );
  }
});
server.listen(8787, "127.0.0.1", () =>
  console.log(
    "CampusEvent local test API: http://127.0.0.1:8787 (simulated authentication only)",
  ),
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
