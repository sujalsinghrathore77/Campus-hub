import {privilegedWorkspace,studentRegistration} from "../services/studentRegistration";
import {oversightRead,oversightWrite} from "../services/adminOversight";
import {validateResourceRules} from "../services/adminProfile";
import {resourceRead,resourceWrite} from "../services/adminResources";
import {auditPage,auditCsv} from "../services/adminAudit";
import {acceptAdminInvites,adminRead,adminWrite,checkAdmin,startAdmin} from "../services/adminConsole";
import {contributions} from "../services/contributions";
import {facultyRecords} from "../services/faculty";
import {workflowSettingsEnv,accountProfile,noticePage,markNotice,administrationPage,administrationCommand,deleteAccount,administrationAudit} from "../services/accounts";
import type {AdminCommand} from "../../src/services/account/contracts";
import { withVolunteerAdmission } from "./volunteerAdmission";
import {
  volunteerRoles,
  volunteerApplicants,
  volunteerHub,
  volunteerCommand,
} from "../services/volunteering";
import type { VolunteerCommand } from "../../src/services/volunteering/contracts";
import {
  limitUnauthenticated,
  limitAuthenticated,
  limitPosting,
} from "./ratePolicy";
import { consumeRate, metric } from "../data/operations";
import { controlledStaffSetup } from "../services/staffSetup";
import {
  maintainWorkflow,
  workflowRead,
  workflowCommand,
} from "../services/workflow";
import {
  WorkflowError,
  type WorkflowCommand,
} from "../../src/services/workflow/engine";
import { controlledSetup } from "../services/setup";
import { introduction } from "../services/introduction";
import type { Env } from "../types";
import { accountFor, sitesIdentity } from "../auth/identity";
import { assert, HttpError, safeFailure } from "./errors";
import { ensurePilot } from "../services/pilot";
import { sessionPage } from "../services/sessionPage";

import { mutateCommunity, type MutationName } from "../services/community";
import { studentVenues } from "../services/studentVenues";
import { availability, cancelBooking, holdBooking } from "../services/bookings";
import { readAsset, retireAsset, uploadAsset } from "../services/assets";
const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cache-Control": "no-store",
};
async function apiInner(request: Request, env: Env): Promise<Response> {
  const traceId = crypto.randomUUID();
  const url = new URL(request.url);
  try {
    if (
      env.DB &&
      (!request.headers.get("oai-authenticated-user-id") ||
        !request.headers.get("oai-authenticated-user-email"))
    )
      await limitUnauthenticated(
        env.DB,
        env,
        request.headers.get("CF-Connecting-IP"),
      );
    if(url.pathname==='/api/auth/options'&&request.method==='GET'){
      const path=env.CAMPUS_GOOGLE_SIGNIN_PATH??'';
      const ready=/^\/signin-[a-z0-9-]+$/.test(path);
      return reply({ready,path:ready?path:''},traceId);
    }
    const identity = sitesIdentity(request);
    if (env.DB && request.method === "GET")
      await consumeRate(env.DB, "user:" + identity.id + ":read", 600);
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
    assert(
      !env.CAMPUS_DATABASE_PROVIDER ||
        env.CAMPUS_DATABASE_PROVIDER === "d1" ||
        (env.CAMPUS_DATABASE_PROVIDER === "postgres" && env.DATA),
      503,
      "CONFIGURATION",
      "The selected database adapter is not configured.",
    );
    await ensurePilot(env.DB, env.CAMPUS_PILOT_CONFIG);
    if(url.pathname==='/api/account/delete'&&request.method==='POST'){
      assert(request.headers.get('Origin')===url.origin&&request.headers.get('X-CampusEvent-CSRF')==='same-origin',403,'CSRF','Reload this page and try again.');
      await consumeRate(env.DB,'account-deletion:'+identity.id,10);
      let confirmation;try{confirmation=JSON.parse(new TextDecoder().decode(await boundedBody(request,1024)));}catch{throw new HttpError(400,'VALIDATION','Confirm that you want to delete your account.');}
      assert(confirmation&&Object.keys(confirmation).length===1&&confirmation.confirm==='delete',400,'VALIDATION','Confirm that you want to delete your account.');
      return reply(await deleteAccount(env.DB,identity,request.headers.get('Idempotency-Key')??'',env),traceId);
    }
    const account = await accountFor(env.DB, identity, env.CAMPUS_PREVIEW_IDENTITIES==="1" && env.authenticatedPreviewUser===identity.id, env.productionInviteRequired);
    if(account.externalStaffOnly) {
      assert(["/api/session","/api/booking-revision","/api/workflow","/api/bookings/availability",
        "/api/account/notifications","/api/account/read-notice","/api/account/profile",
        "/api/staff/history","/api/staff/decision-count","/api/staff/mentees","/api/staff/mentee-record",
        "/api/contributions/roster","/api/contributions/record","/api/contributions/assignments","/api/contributions/department",
      ].includes(url.pathname),403,"PERMISSION","This account has access to its assigned staff workspace.");
    }
    if (account.externalLeadOnly) {
      const path = url.pathname;
      const allowed = ["/api/session","/api/booking-revision","/api/workflow","/api/bookings/availability",
        "/api/bookings","/api/bookings/cancel","/api/account/notifications","/api/account/read-notice",
        "/api/volunteering","/api/volunteering/applicants","/api/mutations","/api/assets"].includes(path) ||
        /^\/api\/assets\/[\w-]+$/.test(path) ||
        (path==="/api/venues" && Boolean(url.searchParams.get("leadClub"))) ||
        (path==="/api/volunteering/roles" && url.searchParams.get("manage")==="1");
      assert(allowed,403,"PERMISSION","This account has club leadership access only.");
    }
    if (request.method !== "GET") {
      const upload = url.pathname === "/api/assets";
      await limitAuthenticated(env.DB, account, upload);
    }
    if (env.productionInviteRequired && url.pathname === "/api/account/student-registration") {
      if (request.method === "GET") return reply(await studentRegistration(env.DB,account),traceId);
      assert(request.method==="POST",405,"METHOD","Use a supported request method.");
      assert(request.headers.get("Origin")===url.origin && request.headers.get("X-CampusEvent-CSRF")==="same-origin",
        403,"CSRF","Reload this page and try again.");
      const bytes = await boundedBody(request,4096);
      let body: unknown;
      try { body=JSON.parse(new TextDecoder().decode(bytes)); }
      catch { throw new HttpError(400,"VALIDATION","Enter a valid student profile."); }
      return reply(await studentRegistration(env.DB,account,body),traceId);
    }
    if (env.productionInviteRequired && !account.year) {
      await acceptAdminInvites(env.DB,account);
      assert(await privilegedWorkspace(env.DB,account),403,"PROFILE_REQUIRED","Complete your student profile to continue.");
    }
    if (request.method === "GET" && url.pathname === "/api/booking-revision") {
      const row = await env.DB.prepare("SELECT revision FROM colleges WHERE id=?").bind(account.collegeId).first<{revision:number}>();
      return reply({revision:Number(row?.revision)}, traceId);
    }
      await env.DB.prepare("INSERT INTO admin_activity VALUES(?,?,?) ON CONFLICT DO NOTHING").bind(account.collegeId,account.id,new Date(Date.now()+19800000).toISOString().slice(0,10)).run();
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
    if(url.pathname.startsWith("/api/admin") && url.searchParams.has("college"))assert(url.searchParams.get("college")===account.collegeId,403,"PERMISSION","Use your own college console.");
    if(url.pathname==="/api/admin/session" && request.method==="POST") return reply({...await startAdmin(env.DB,account),sample:env.CAMPUS_PREVIEW_IDENTITIES==="1"},traceId);
    if(url.pathname==="/api/admin/session" && request.method==="GET"){
      const token=request.headers.get("x-campus-admin-session");
      await checkAdmin(env.DB,account,token);
      const active=await env.DB.prepare("SELECT expires_at FROM admin_sessions WHERE token=? AND college_id=? AND user_id=?").bind(token,account.collegeId,account.id).first<{expires_at:string}>();
      return reply({token,expires:active?.expires_at,name:account.name,college:account.collegeName,sample:env.CAMPUS_PREVIEW_IDENTITIES==="1"},traceId);
    }
    if(url.pathname.startsWith("/api/admin/console/")){
      await checkAdmin(env.DB,account,request.headers.get("x-campus-admin-session"));
      const section=url.pathname.slice("/api/admin/console/".length);
      if(request.method==="GET" && (section==="bookings"||section==="moderation"))return reply(await oversightRead(env.DB,account,section,url.searchParams),traceId);
      if(request.method==="GET" && section==="resources") return reply(await resourceRead(env.DB,account,url.searchParams),traceId);
      if(request.method==="GET" && section==="audit.csv") return auditCsv(env.DB,account,url.searchParams);
      if(request.method==="GET" && section==="audit") return reply(await auditPage(env.DB,account,url.searchParams),traceId);
      if(request.method==="GET")return reply(await adminRead(env.DB,account,section,url.searchParams),traceId);
      assert(["actions","resources","bookings","moderation"].includes(section),405,"METHOD","Read-only page.");
      let body;try{body=JSON.parse(new TextDecoder().decode(await boundedBody(request,8192)));}catch{throw new HttpError(400,"VALIDATION","Invalid action.");}
      assert(body&&typeof body==="object"&&!Array.isArray(body),400,"VALIDATION","Invalid action.");
      if(section==="bookings"||section==="moderation")return reply(await oversightWrite(env.DB,account,section,body,request.headers.get("Idempotency-Key")??""),traceId);
      if(section==="resources")return reply(await resourceWrite(env.DB,account,body,request.headers.get("Idempotency-Key")??""),traceId);
      return reply(await adminWrite(env.DB,account,body,request.headers.get("Idempotency-Key")??""),traceId);
    }
    if(url.pathname.startsWith("/api/contributions/")){
      let body;if(request.method==="POST"){assert(["assignments","consent"].includes(url.pathname.split("/").at(-1)!),405,"METHOD","Read-only record.");try{body=JSON.parse(new TextDecoder().decode(await boundedBody(request,8192)))}catch{throw new HttpError(400,"VALIDATION","Invalid request.")}assert(body&&typeof body==="object"&&!Array.isArray(body),400,"VALIDATION","Invalid request.");}
      return reply(await contributions(env.DB,account,url,body,env.productionInviteRequired),traceId);
    }
    if(request.method==='GET'&&url.pathname==='/api/account/profile')return reply(await accountProfile(env.DB,account,env),traceId);
    if(request.method==='GET'&&url.pathname==='/api/account/notifications')return reply(await noticePage(env.DB,account,url.searchParams),traceId);
    if(["/api/admin","/api/admin/audit"].includes(url.pathname))await checkAdmin(env.DB,account,request.headers.get("x-campus-admin-session"));
    if(request.method==='GET'&&url.pathname==='/api/admin/audit')return reply(await administrationAudit(env.DB,account,url.searchParams),traceId);
    if(request.method==='GET'&&url.pathname==='/api/admin')return reply(await administrationPage(env.DB,account,url.searchParams),traceId);
    if(request.method==='POST'&&['/api/account/read-notice','/api/admin'].includes(url.pathname)){
      let body;try{body=JSON.parse(new TextDecoder().decode(await boundedBody(request,8192)));}catch{throw new HttpError(400,'VALIDATION','Enter a valid request.');}
      if(url.pathname==='/api/admin'){
        assert(body?.kind==="settings"&&body.confirm===true,400,"VALIDATION","Use the console to confirm changes and invite people.");
        const {confirm,...settings}=body;
        return reply(await administrationCommand(env.DB,account,settings as AdminCommand,request.headers.get('Idempotency-Key')??'',env),traceId);
      }
      assert(body&&Object.keys(body).length===1&&typeof body.id==='string',400,'VALIDATION','Choose a notification.');return reply(await markNotice(env.DB,account,body.id),traceId);
    }
    if (url.pathname === "/api/volunteering" && request.method === "POST") {
      let body: VolunteerCommand;
      try {
        body = JSON.parse(
          new TextDecoder().decode(await boundedBody(request, 8192)),
        ) as VolunteerCommand;
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(
          400,
          "VALIDATION",
          "Enter a valid volunteering operation.",
        );
      }
      assert(
        body && typeof body === "object" && !Array.isArray(body),
        400,
        "VALIDATION",
        "Enter a valid volunteering operation.",
      );
      if (account.externalLeadOnly) assert(body.kind!=="apply" && body.kind!=="withdraw",403,"PERMISSION","This account has club leadership access only.");
      if (body.kind === "create" || body.kind === "edit")
        await limitPosting(env.DB, account, "volunteer:" + body.kind);
      return reply(
        await volunteerCommand(
          env.DB,
          account,
          body,
          request.headers.get("Idempotency-Key") ?? "",
        ),
        traceId,
      );
    }
    if (request.method === "GET" && url.pathname === "/api/volunteering/roles")
      return reply(
        await volunteerRoles(env.DB, account, url.searchParams),
        traceId,
      );
    if (
      request.method === "GET" &&
      url.pathname === "/api/volunteering/applicants"
    )
      return reply(
        await volunteerApplicants(env.DB, account, url.searchParams),
        traceId,
      );
    if (request.method === "GET" && url.pathname === "/api/volunteering/hub")
      return reply(await volunteerHub(env.DB, account), traceId);
    if(request.method==="GET" && ["/api/staff/history","/api/staff/decision-count","/api/staff/mentees","/api/staff/mentee-record"].includes(url.pathname))return reply(await facultyRecords(env.DB,account,url),traceId);
    if (url.pathname === "/api/workflow") {
      if (request.method === "GET")
        return reply(
          env.DATA
            ? await env.DATA.workflowRead(
                account,
                env,
                url.searchParams.get("cursor") ?? "",
                url.searchParams.get("id") ?? "",
              )
            : await workflowRead(
                env.DB,
                account,
                env,
                url.searchParams.get("cursor") ?? "",
                url.searchParams.get("id") ?? "",
              ),
          traceId,
        );
      let body: WorkflowCommand;
      try {
        body = JSON.parse(
          new TextDecoder().decode(await boundedBody(request, 32768)),
        );
      } catch {
        throw new HttpError(
          400,
          "VALIDATION",
          "Enter a valid booking operation.",
        );
      }
      if(account.externalLeadOnly && body?.kind==="submit") assert(body.bookFor!=="department",403,"PERMISSION","Request a venue for your assigned club.");
      if(body?.kind==="chain")await checkAdmin(env.DB,account,request.headers.get("x-campus-admin-session"));
      if(body?.kind==="submit" && typeof body.venueId==="string" && typeof body.key==="string" && !await env.DB.prepare("SELECT 1 FROM mutations WHERE college_id=? AND user_id=? AND id=?").bind(account.collegeId,account.id,body.key).first())await validateResourceRules(env.DB,account,body);
      return reply(
        env.DATA
          ? await env.DATA.workflow(account, body, env)
          : await workflowCommand(env.DB, account, env, body),
        traceId,
      );
    }
    if (
      request.method === "GET" &&
      url.pathname === "/api/session"
    )
      await (env.DATA
        ? env.DATA.maintain()
        : maintainWorkflow(env.DB, account, env));
    if (request.method === "POST" && url.pathname === "/api/mutations")
      await (env.DATA
        ? env.DATA.maintain()
        : maintainWorkflow(env.DB, account, env));
    if (url.pathname === "/api/session" && request.method === "GET") {
      if(env.CAMPUS_PREVIEW_IDENTITIES!=="1")await acceptAdminInvites(env.DB,account);


      const db=env.DB;
      const [page, metadata] = await Promise.all([
        env.DATA ? env.DATA.session(account,url.searchParams) : sessionPage(db,account,url.searchParams),
        db.batch([db.prepare(
        "SELECT role FROM workflow_staff WHERE college_id=? AND user_id=?",
      )
        .bind(account.collegeId, account.id), db.prepare(
        "SELECT 1 FROM system_notifications WHERE college_id=? AND user_id=? AND json_extract(data,'$.requestId') IS NOT NULL AND CAST(json_extract(data,'$.read') AS TEXT) IN ('0','false') LIMIT 1"
      ).bind(account.collegeId,account.id), db.prepare(
        "SELECT 1 FROM club_memberships m JOIN booking_notices n ON n.college_id=m.college_id AND n.club_id=m.club_id WHERE m.college_id=? AND m.user_id=? AND m.role='lead' AND NOT EXISTS(SELECT 1 FROM notice_reads r WHERE r.college_id=n.college_id AND r.user_id=m.user_id AND r.notice_id='booking:'||n.id) LIMIT 1"
      ).bind(account.collegeId,account.id), db.prepare(`SELECT
        (SELECT count(*) FROM notifications n WHERE n.college_id=? AND n.user_id=?
          AND COALESCE(json_extract(n.data,'$.read'),0)=0 AND NOT EXISTS(SELECT 1 FROM questions q WHERE q.college_id=n.college_id AND q.id=json_extract(n.data,'$.questionId') AND json_extract(q.data,'$.adminRemovalReason') IS NOT NULL))
        +(SELECT count(*) FROM system_notifications n WHERE n.college_id=? AND n.user_id=? AND COALESCE(json_extract(n.data,'$.read'),0)=0)
        +(SELECT count(*) FROM booking_notices n WHERE n.college_id=? AND EXISTS(SELECT 1 FROM club_memberships m WHERE m.college_id=n.college_id AND m.club_id=n.club_id AND m.user_id=? AND m.role='lead')
          AND NOT EXISTS(SELECT 1 FROM notice_reads r WHERE r.college_id=n.college_id AND r.user_id=? AND r.notice_id='booking:'||n.id)) AS n`)
        .bind(account.collegeId,account.id,account.collegeId,account.id,account.collegeId,account.id,account.id)]),
      ]);
      return reply({...page, posterUploads:!!env.BUCKET, externalLeadOnly:account.externalLeadOnly, externalStaffOnly:account.externalStaffOnly,
        unreadNotifications:Number(metadata[3].results[0]?.n??0),
        bookingRole:metadata[0].results[0]?.role, unreadBookingNotices:!!(metadata[1].results.length || metadata[2].results.length)},traceId);
    }
    if (url.pathname === "/api/venues" && request.method === "GET")
      return reply(await studentVenues(env.DB, account, url.searchParams), traceId);
    if (url.pathname === "/api/bookings/availability" && request.method === "GET") {
      const venueId=url.searchParams.get("venueId") || "";
      if(account.externalStaffOnly) {
        assert(await env.DB.prepare(`SELECT 1 FROM workflow_staff s JOIN venue_resources v ON v.college_id=s.college_id AND v.id=?
          WHERE s.college_id=? AND s.user_id=? AND (
            (s.role='resource-admin' AND v.id IN(SELECT value FROM json_each(s.venues))) OR
            (s.role IN('faculty','hod') AND (s.venues='[]' OR v.id IN(SELECT value FROM json_each(s.venues))) AND (
              json_extract(v.data,'$.department') IN(SELECT value FROM json_each(s.departments)) OR
              (s.role='faculty' AND EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=v.college_id AND b.venue_id=v.id
                AND json_extract(b.data,'$.clubId') IN(SELECT value FROM json_each(s.clubs))))
            )))`).bind(venueId,account.collegeId,account.id).first(),403,"PERMISSION","Choose a venue in your assigned scope.");
      }
      const staffOrLead = await env.DB.prepare("SELECT 1 FROM club_memberships WHERE college_id=? AND user_id=? AND role='lead' UNION ALL SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=? LIMIT 1")
        .bind(account.collegeId,account.id,account.collegeId,account.id).first();
      return reply(await availability(env.DB,account,venueId,
        url.searchParams.get("date") || "", !staffOrLead),traceId);
    }
    if (request.method === "GET" && url.pathname.startsWith("/api/data/")) {
      assert(
        env.DATA,
        503,
        "CONFIGURATION",
        "Native data adapter is not configured.",
      );
      const q = url.searchParams,
        n = Math.max(1, Math.min(100, Number(q.get("limit")) || 20)),
        key = q.get("cursor") ?? "";
      const cursor = q.get("createdAt")
        ? { createdAt: q.get("createdAt")!, id: key }
        : undefined;
      const route = url.pathname.slice("/api/data/".length);
      if (route === "feed")
        return reply(await env.DATA.feed(account, cursor, n), traceId);
      if (route === "bookings")
        return reply(
          await env.DATA.clubBookings(account, q.get("clubId") ?? "", key, n),
          traceId,
        );
      if (route === "queue")
        return reply(await env.DATA.queue(account, key, n), traceId);
      if (route === "registrations")
        return reply(
          await env.DATA.registrations(
            account,
            q.get("eventId") ?? "",
            Number(q.get("order") ?? -1),
            key,
            n,
          ),
          traceId,
        );
      if (route === "notifications")
        return reply(await env.DATA.notifications(account, cursor, n), traceId);
    }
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
      return await readAsset(
        env.DB,
        env.BUCKET,
        account,
        asset[1],
        url.searchParams.has("width")
          ? Number(url.searchParams.get("width"))
          : undefined,
      );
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
        }).formData().catch(()=>{throw new HttpError(400,"UPLOAD","The poster form is incomplete. Choose the image again.");}),
        file = form.get("file"),
        eventId = form.get("eventId");
      assert(
        file instanceof File && typeof eventId === "string",
        400,
        "UPLOAD",
        "Choose an event and a poster file.",
      );
      const revision=form.get("revision"),alt=form.get("alt");
      const link=revision!==null || alt!==null ? {revision:Number(revision),alt:typeof alt==="string"?alt.trim():""} : undefined;
      assert(!link || (typeof revision==="string" && /^\d{1,10}$/.test(revision) && typeof alt==="string"),400,"UPLOAD","Reopen this post before attaching the poster.");
      return reply(
        await uploadAsset(env.DB, env.BUCKET, account, eventId, file, id,link),
        traceId,
      );
    }
    if (asset && request.method === "POST")
      return reply(await retireAsset(env.DB, account, asset[1], id,env.BUCKET), traceId);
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
    if (url.pathname === "/api/mutations" && account.externalLeadOnly)
      assert(["createDraft","saveDraft","configureRegistration","setRegistrationState","publish","lifecycle","reply","pin","hide","postUpdate","readNotification"].includes(String(body.operation)),
        403,"PERMISSION","This account has club leadership access only.");
    if (url.pathname === "/api/mutations")
      await limitPosting(env.DB, account, String(body.operation));
    if (
      url.pathname === "/api/mutations" &&
      env.DATA &&
      ["register", "cancelRegistration"].includes(String(body.operation))
    ) {
      assert(
        Array.isArray(body.args) &&
          typeof body.args[0] === "string" &&
          body.args.length === (body.operation === "register" ? 2 : 1),
        400,
        "VALIDATION",
        "Check operation fields.",
      );
      if (body.operation === "register")
        assert(
          typeof body.args[1] === "boolean",
          400,
          "VALIDATION",
          "Acknowledge entry rules.",
        );
      return reply(
        {
          result:
            body.operation === "register"
              ? await env.DATA.register(
                  account,
                  body.args[0],
                  id,
                  body.args[1] as boolean,
                )
              : await env.DATA.cancelRegistration(account, body.args[0], id),
        },
        traceId,
      );
    }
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
    if (url.pathname === "/api/bookings") {
      const lead = await env.DB.prepare("SELECT club_id FROM club_memberships WHERE college_id=? AND user_id=? AND role='lead' LIMIT 2").bind(account.collegeId,account.id).all();
      assert(lead.results.length === 1, 403, "PERMISSION", "Students can view availability. Use a club booking workspace to request a venue.");
      if(!await env.DB.prepare("SELECT 1 FROM mutations WHERE college_id=? AND user_id=? AND id=?").bind(account.collegeId,account.id,id).first())await validateResourceRules(env.DB,account,{venueId:String(body.venueId??""),date:String(body.date??""),start:Number(body.start),end:Number(body.end)});
      const bookingEnv=await workflowSettingsEnv(env.DB,account,env);
      return reply(
        env.DATA
          ? await env.DATA.hold(account, body, id, bookingEnv)
          : await holdBooking(env.DB, account, body, id, bookingEnv),
        traceId,
      );
    }
    if (url.pathname === "/api/bookings/cancel") {
      assert(await env.DB.prepare("SELECT 1 FROM club_memberships WHERE college_id=? AND user_id=? AND role='lead' UNION ALL SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=? LIMIT 1").bind(account.collegeId,account.id,account.collegeId,account.id).first(),403,"PERMISSION","Students can view venue schedules.");
      return reply(
        env.DATA
          ? await env.DATA.cancelHold(account, String(body.bookingId), id, env)
          : await cancelBooking(
              env.DB,
              account,
              String(body.bookingId),
              id,
              env,
            ),
        traceId,
      );
    }
    throw new HttpError(
      404,
      "NOT_FOUND",
      "This server operation was not found.",
    );
  } catch (error) {
    const response = safeFailure(
      error instanceof Error && /CLUB_INACTIVE/.test(error.message)
        ? new HttpError(403,"CLUB_INACTIVE","This club is suspended or archived.")
        : url.pathname.startsWith("/api/admin") && error instanceof Error && /REVISION_CONFLICT|UNIQUE constraint failed/.test(error.message)
        ? new HttpError(409,"REVISION_CONFLICT","The records changed. Refresh and retry.")
        : error instanceof WorkflowError
        ? new HttpError(error.status, error.code, error.message)
        : error,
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

export async function api(request: Request, env: Env): Promise<Response> {
  const started = performance.now();
  let response: Response;
  try {
    response =
      env.DB &&
      request.method === "POST" &&
      new URL(request.url).pathname === "/api/volunteering"
        ? await withVolunteerAdmission(env.DB, () => apiInner(request, env))
        : await apiInner(request, env);
  } catch (e) {
    response = safeFailure(e, crypto.randomUUID(), "volunteering-admission");
    if (response.status === 503) response.headers.set("Retry-After", "1");
  }
  if (!response.headers.has("X-Request-ID"))
    response.headers.set("X-Request-ID", crypto.randomUUID());
  metric({
    operation: request.url.includes("/api/assets")
      ? "assets"
      : request.url.includes("/api/workflow")
        ? "workflow"
        : request.method === "GET"
          ? "read"
          : "mutation",
    requestId: response.headers.get("X-Request-ID") ?? "unknown",
    status: response.status,
    durationMs: performance.now() - started,
  });
  return response;
}
