import {previewUnavailable,previewEnabled} from "./preview/settings";
import {finalizeDeletedAccounts} from "./jobs/accountFinalization";
import {runBookingReminders} from "./jobs/bookingReminders";
import {drainDeliveries} from './data/targeted/outbox';
import {mcp} from "./http/mcp";
import { sweepColleges } from "./services/workflow";
import { reviewEntryLocation } from "../src/config/reviewEntry";
import { api } from "./http/api";
import type { Env } from "./types";
import { assets } from "./generated-assets";
const worker = {
  async scheduled(_event: unknown, env: Env) { if(env.DB){await finalizeDeletedAccounts(env.DB);await runBookingReminders(env.DB);await sweepColleges(env.DB,env);await drainDeliveries(env.DB,100,1000);} },
  async route(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const unavailable=previewUnavailable(url.pathname);if(unavailable)return unavailable;
    if(url.pathname==="/mcp")return mcp(request,env);
    const entry = reviewEntryLocation(url, request.method);
    if (entry)
      return new Response(null, {
        status: 302,
        headers: { Location: entry, "Cache-Control": "no-store" },
      });
    if (url.pathname === "/favicon.ico")
      return Response.redirect(new URL("/favicon.svg", url).href, 308);
    if (url.pathname.startsWith("/api/")) return api(request, env);
    if (!["GET", "HEAD"].includes(request.method))
      return new Response("Not found", { status: 404 });
    const asset =
      assets[url.pathname] ??
      (!url.pathname.split("/").at(-1)?.includes(".")
        ? assets[/^\/admin(?:\/|$)/.test(url.pathname)?"/admin/index.html":"/index.html"]
        : undefined);
    if (!asset) return new Response("Not found", { status: 404 });
    const bytes = Uint8Array.from(atob(asset.body), (c) => c.charCodeAt(0));
    return new Response(request.method === "HEAD" ? null : bytes, {
      headers: {
        "Content-Type": asset.mime,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin",
        "Cache-Control": url.pathname.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      },
    });
  },
};

export default {
 scheduled:worker.scheduled,
 async fetch(request:Request,env:Env):Promise<Response>{
  previewEnabled({NODE_ENV:"production", CAMPUS_PREVIEW_IDENTITIES:env.CAMPUS_PREVIEW_IDENTITIES});
  const response=await worker.route(request,env),headers=new Headers(response.headers);
  if(!headers.has('X-Request-ID'))headers.set('X-Request-ID',crypto.randomUUID());
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
 }
};
