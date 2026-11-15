import { controlledStaffSetup } from "../services/staffSetup";
import { maintainWorkflow,workflowRead,workflowCommand } from "../services/workflow";
import { WorkflowError,type WorkflowCommand } from "../../src/services/workflow/engine";
import { controlledSetup } from "../services/setup";
import { introduction } from "../services/introduction";
import type { Env } from "../types";
import { accountFor, sitesIdentity } from "../auth/identity";
import { assert, HttpError, safeFailure } from "./errors";
import { ensurePilot } from "../services/pilot";
import { loadSnapshot } from "../db/snapshot";
import { projectSession } from "../services/projection";
import { mutateCommunity, type MutationName } from "../services/community";
import { availability, cancelBooking, holdBooking } from "../services/bookings";
import { readAsset, retireAsset, uploadAsset } from "../services/assets";
const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cache-Control": "no-store",
};
export async function api(request: Request, env: Env): Promise<Response> {
  const traceId = crypto.randomUUID();
  const url = new URL(request.url);
  try {
    const identity = sitesIdentity(request);
    if (url.pathname === "/api/identity" && request.method === "GET")
      return reply(
        { signedIn: true, name: identity.name, email: identity.email },
        traceId,
      );
    assert(
      env.DB,
      503,
      "CONFIGURATION",
      "The shared database is not configured. Your local demo is still available separately.",
    );
    await ensurePilot(env.DB, env.CAMPUS_PILOT_CONFIG);
    const account = await accountFor(env.DB, identity);
    await controlledSetup(env.DB, env.CAMPUS_OPERATOR_CONFIG);
    await controlledStaffSetup(env.DB, env.CAMPUS_STAFF_CONFIG);
    if (request.method !== "GET") {
      assert(
        request.method === "POST",
        405,
        "METHOD",
        "Use a supported request method.",
      );
      assert(
        request.headers.get("Origin") === url.origin &&
          request.headers.get("X-CampusEvent-CSRF") === "same-origin",
        403,
        "CSRF",
        "Reload the app and retry from this site.",
      );
      assert(
        Number(request.headers.get("Content-Length") || 0) <= 9 * 1024 * 1024,
        413,
        "REQUEST_SIZE",
        "This request is too large.",
      );
    }
    if(url.pathname === "/api/workflow"){
      if(request.method === "GET")return reply(await workflowRead(env.DB,account,env),traceId);
      let body:WorkflowCommand;
      try{body=JSON.parse(new TextDecoder().decode(await boundedBody(request,32768)));}catch{throw new HttpError(400,"VALIDATION","Enter a valid booking operation.");}
      return reply(await workflowCommand(env.DB,account,env,body),traceId);
    }
    if(request.method === "GET" && ["/api/session","/api/bookings/availability"].includes(url.pathname))await maintainWorkflow(env.DB,account,env);
    if(request.method==="POST"&&url.pathname==="/api/mutations")await maintainWorkflow(env.DB,account,env);
    if (url.pathname === "/api/session" && request.method === "GET") {
      const bookingRole=await env.DB.prepare("SELECT role FROM workflow_staff WHERE college_id=? AND user_id=?").bind(account.collegeId,account.id).first<{role:string}>();
      return reply({...projectSession(await loadSnapshot(env.DB,account,Date.now()),account,url.searchParams),bookingRole:bookingRole?.role},traceId);
    }
    if (
      url.pathname === "/api/bookings/availability" &&
      request.method === "GET"
    )
      return reply(
        await availability(
          env.DB,
          account,
          url.searchParams.get("venueId") || "",
          url.searchParams.get("date") || "",
        ),
        traceId,
      );
    const connection = /^\/api\/connections\/([\w-]+)$/.exec(url.pathname);
    if (connection && request.method === "GET")
      return reply(await introduction(env.DB, account, connection[1]), traceId);
    const asset = /^\/api\/assets\/([\w-]+)$/.exec(url.pathname);
    if (asset && request.method === "GET") {
      assert(
        env.BUCKET,
        503,
        "CONFIGURATION",
        "Shared poster storage is not configured.",
      );
      return await readAsset(env.DB, env.BUCKET, account, asset[1]);
    }
    assert(
      request.method === "POST",
      404,
      "NOT_FOUND",
      "This server operation was not found.",
    );
    const id = request.headers.get("Idempotency-Key") || "";
    assert(
      /^[\w-]{8,100}$/.test(id),
      400,
      "REQUEST_ID",
      "Provide a stable request ID before submitting.",
    );
    if (url.pathname === "/api/assets" && request.method === "POST") {
      assert(
        env.BUCKET,
        503,
        "CONFIGURATION",
        "Shared poster storage is not configured.",
      );
      const bytes = await boundedBody(request, 9 * 1024 * 1024);
      const form = await new Request(request.url, {
          method: "POST",
          headers: {
            "Content-Type": request.headers.get("Content-Type") || "",
          },
          body: bytes,
        }).formData(),
        file = form.get("file"),
        eventId = form.get("eventId");
      assert(
        file instanceof File && typeof eventId === "string",
        400,
        "UPLOAD",
        "Choose an event and a poster file.",
      );
      return reply(
        await uploadAsset(env.DB, env.BUCKET, account, eventId, file, id),
        traceId,
      );
    }
    if (asset && request.method === "POST")
      return reply(await retireAsset(env.DB, account, asset[1], id), traceId);
    assert(
      request.headers.get("Content-Type")?.startsWith("application/json"),
      415,
      "CONTENT_TYPE",
      "Send JSON for this operation.",
    );
    const raw = new TextDecoder().decode(await boundedBody(request, 64000));
    assert(
      raw.length <= 64000,
      413,
      "REQUEST_SIZE",
      "This request is too large.",
    );
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new HttpError(400, "VALIDATION", "Check the request format.");
    }
    assert(
      body && typeof body === "object" && !Array.isArray(body),
      400,
      "VALIDATION",
      "Check the request fields.",
    );
    if (url.pathname === "/api/mutations")
      return reply(
        {
          result: await mutateCommunity(
            env.DB,
            account,
            String(body.operation) as MutationName,
            body.args as unknown[],
            id,
          ),
        },
        traceId,
      );
    if (url.pathname === "/api/bookings")
      return reply(await holdBooking(env.DB, account, body, id, env), traceId);
    if (url.pathname === "/api/bookings/cancel")
      return reply(
        await cancelBooking(env.DB, account, String(body.bookingId), id, env),
        traceId,
      );
    throw new HttpError(
      404,
      "NOT_FOUND",
      "This server operation was not found.",
    );
  } catch (error) {
    const response = safeFailure(
      error instanceof WorkflowError ? new HttpError(error.status,error.code,error.message) : error,
      traceId,
      url.pathname.startsWith("/api/assets")
        ? "assets"
        : url.pathname.startsWith("/api/bookings")
          ? "bookings"
          : url.pathname === "/api/mutations"
            ? "community"
            : url.pathname === "/api/session"
              ? "session"
              : "request",
    );
    for (const [k, v] of Object.entries(securityHeaders))
      response.headers.set(k, v);
    return response;
  }
}
function reply(value: unknown, id: string) {
  return Response.json(value, {
    headers: { ...securityHeaders, "X-Request-ID": id },
  });
}

async function boundedBody(request: Request, max: number) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw new HttpError(413, "REQUEST_SIZE", "This request is too large.");
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.length;
  }
  return body;
}
