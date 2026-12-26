import {withAppShell} from "../http/appSplash";
import {acceptAdminInvites} from "../services/adminConsole";
import {accountFor} from "../auth/identity";
import {previewBar as bar,workspaceHtml} from "./workspace";
import { pipeline } from "node:stream/promises";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname, resolve, sep } from "node:path";
import { api } from "../http/api";
import { drainDeliveries } from "../data/targeted/outbox";
import {previewStatus} from "./status";
import { accounts, previewDatabase, previewBucket, resetPreview } from "./fixtures";
import { previewEnabled, previewUnavailable } from "./settings";
const enabled = previewEnabled(process.env);
const port = Number(process.env.CAMPUS_PREVIEW_PORT || 5182);
const privateIps = Object.values(networkInterfaces())
  .flat()
  .filter(
    (i) =>
      i?.family === "IPv4" &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
  )
  .map((i) => i!.address);
const hosts = new Set(
  [
    "127.0.0.1",
    "localhost",
    ...(process.argv.includes("--lan") ? privateIps : []),
  ].map((ip) => ip + ":" + port),
);
// Preserve only known booking pages when an expired preview user signs in again.
function bookingReturnPath(raw:string|null) {
  return raw && /^\/(?:club\/bookings|workflow\/(?:queue|calendar|bookings|requests\/[a-zA-Z0-9_-]+)|book\/[a-zA-Z0-9_-]+\/slot)$/.test(raw) ? raw : "";
}
const sessions = new Map<string, string>();
const db = enabled ? previewDatabase(process.env.CAMPUS_PREVIEW_DB_FILE) : null;
const bucket=db?previewBucket(db):undefined;
const reachable=new Set<string>();
const root = resolve(".local-data/preview-"+port+"/ui");
let activeRequests = 0;
const uuid =
  '<script>if(!crypto.randomUUID)crypto.randomUUID=()=>{const a=crypto.getRandomValues(new Uint8Array(16));a[6]=a[6]&15|64;a[8]=a[8]&63|128;const s=Array.from(a,x=>x.toString(16).padStart(2,"0")).join("");return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join("-")}</script>';
const server = createServer(async (req, res) => {
  try {
    const host = req.headers.host || "";
    if (!hosts.has(host)) {
      res.writeHead(403).end();
      return;
    }
    const origin = "http://" + host,
      u = new URL(req.url!, origin),
      path = u.pathname;
    const redirect = (to: string) =>
      res.writeHead(303, { location: to, "cache-control": "no-store" }).end();
    if (previewUnavailable(path, enabled) || !enabled || !db) {
      res.writeHead(404).end();
      return;
    }
    if(path==="/preview-status"){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}).end(previewStatus(db,reachable,sessions.size));return}
    const sid =
        /\bpreview_session=([a-f0-9]+)/.exec(req.headers.cookie || "")?.[1] ||
        "",
      id = sessions.get(sid);
    if (req.method === "POST" && req.headers.origin !== origin) {
      res.writeHead(403).end();
      return;
    }
    if (["/signin", "/sign-in", "/signin-with-chatgpt", "/"].includes(path)) {
      redirect("/__preview/workspace");
      return;
    }
    if (path === "/__preview/workspace") {
      res
        .writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        })
        .end(workspaceHtml.replaceAll('action="/__preview/session">', 'action="/__preview/session"><input type="hidden" name="return_to" value="'+bookingReturnPath(u.searchParams.get("return_to"))+'">'));
      return;
    }
    let raw = Buffer.alloc(0);
    if (req.method === "POST") {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const b of req) {
        size += b.length;
        if (size > 9 * 1024 * 1024) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(b);
      }
      raw = Buffer.concat(chunks);
    }
    const form = new URLSearchParams(raw.toString());
    if (path === "/__preview/session" && req.method === "POST") {
      const account = accounts.find((a) => a[0] === form.get("user"));
      if (!account) {
        res.writeHead(400).end();
        return;
      }
      await acceptAdminInvites(db,await accountFor(db,{id:account[0],name:account[1],email:account[0]+"@preview.invalid"}));
      const token = randomBytes(32).toString("hex");
      sessions.delete(sid);
      sessions.set(token, account[0]);
      res.setHeader(
        "set-cookie",
        "preview_session=" + token + "; HttpOnly; SameSite=Strict; Path=/",
      );
      const event = form.get("event") ?? "";
      redirect(
        account[0] === "asha" && /^[a-zA-Z0-9_-]{1,100}$/.test(event)
          ? "/events/" + event
          : bookingReturnPath(form.get("return_to")) || account[3],
      );
      return;
    }
    if (
      path === "/__preview/reset" &&
      req.method === "POST" &&
      form.get("confirm") === "reset-preview"
    ) {
      if (activeRequests) {
        res.writeHead(409).end("A request is active. Retry the reset.");
        return;
      }
      resetPreview(db);sessions.clear();
      redirect("/__preview/workspace");
      return;
    }
    if (path.startsWith("/__preview/")) {
      res.writeHead(404).end();
      return;
    }
    if (path === "/signout-with-chatgpt") {
      sessions.delete(sid);
      redirect("/__preview/workspace");
      return;
    }
    if (path.startsWith("/api/")) {
      activeRequests++;
      try {
        const headers = new Headers();
        for (const k of [
          "origin",
          "content-type",
          "x-campusevent-csrf",
          "idempotency-key",
          "x-campus-admin-session",
        ])
          if (req.headers[k]) headers.set(k, String(req.headers[k]));
        if (id) {
          headers.set("oai-authenticated-user-id", id);
          headers.set("oai-authenticated-user-email", id + "@preview.invalid");
          headers.set(
            "oai-authenticated-user-full-name",
            accounts.find((a) => a[0] === id)![1],
          );
        }
        const response = await api(
          new Request(u, {
            method: req.method,
            headers,
            body: req.method === "POST" ? new Uint8Array(raw) : undefined,
          }),
          { DB: db, BUCKET: bucket, CAMPUS_PREVIEW_IDENTITIES:"1",authenticatedPreviewUser:id },
        );
        if (req.method === "POST" && response.ok)
          await drainDeliveries(db, 100, 100);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        if(response.body) {
          const reader=response.body.getReader();
          await pipeline(async function*(){
            try {
              while(true){
                const chunk=await reader.read();
                if(chunk.done)return;
                yield chunk.value;
              }
            } finally { await reader.cancel(); }
          },res);
        }
        else res.end();
        return;
      } finally {
        activeRequests--;
      }
    }
    const ext = extname(path);
    if (!ext && !id && !path.startsWith("/demo")) {
      redirect("/__preview/workspace?return_to="+encodeURIComponent(bookingReturnPath(path)));
      return;
    }
    const admin=/^\/admin(?:\/|$)/.test(path);
    const file = resolve(root, "." + (ext ? path : admin ? "/admin/index.html" : "/index.html"));
    if (!file.startsWith(root + sep)) {
      res.writeHead(404).end();
      return;
    }
    const mime: Record<string, string> = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".woff2": "font/woff2",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpeg": "image/jpeg",
    };
    let bytes;
    try {
      bytes = await readFile(file);
    } catch {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, {
        "content-type": mime[ext || ".html"] || "application/octet-stream",
        "cache-control": "no-store",
      })
      .end(
        !ext
          ? (path.startsWith("/demo") || admin ? bytes.toString() : withAppShell(bytes.toString(),true))
              .replace(
                "<body>",
                "<body>" + uuid + (path.startsWith("/demo") || admin ? "" : bar),
              )
          : bytes,
      );
  } catch (err) {
    console.error(err);
    if(res.headersSent)res.destroy();else res.writeHead(500).end("Preview request failed");
  }
});
const addresses = process.argv.includes("--lan")
  ? ["127.0.0.1", ...new Set(privateIps)]
  : ["127.0.0.1"];
for (const [index, address] of addresses.entries()) {
  const listener = index
    ? createServer(server.listeners("request")[0])
    : server;
  const guidance="LAN connectivity check failed. Join the same private hotspot, allow the server through the firewall and turn off client isolation.";
  listener.on("error",error=>{console.error(guidance,error.message);if(!index)process.exit(1)});
  listener.listen(port, address, async () => {
    const url = "http://" + address + ":" + port + "/";
    console.log(url);
    if (index) {
      try{const check=await fetch(url+"preview-status",{signal:AbortSignal.timeout(2500)});if(!check.ok)throw Error(String(check.status));await check.text();reachable.add(url)}catch(error){console.warn(guidance,error);return}
      const qr = await import("qrcode-terminal" as string);
      qr.default.generate(url, { small: true });
    }
  });
}

if(process.argv.includes("--lan")&&!privateIps.length)console.warn("No private LAN interface. Connect the laptop and phones to the same private hotspot and restart preview:lan.");
