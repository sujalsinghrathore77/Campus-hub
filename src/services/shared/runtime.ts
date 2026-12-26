import {staticBuild} from "../../config/staticDemo";
import {retryDelay,setRequestBusy} from "./busy";
import {exclusiveDemo} from "../persistence/demoData";
import type { CommunityService } from "../communityService";
import type { SharedSession } from "../../../server/types";
import { clubs, demoUsers, memberships } from "../../data/communityFixtures";
import { venues } from "../../data/fixtures";
import { BOOKING_RULES } from "../../features/bookings/bookingCalendar";
import {screenReads} from "./screenReads";
export const sharedMode = !staticBuild &&
  typeof location !== "undefined" && !/^\/demo(?:\/|$)/.test(location.pathname);
// The isolated SQLite preview advances its college revision on booking commits.
export function usesPreviewBookingRefresh() {
  return sharedMode && !!document.querySelector("[data-preview-workspace]") &&
    /^\/(?:$|home(?:\/|$)|book(?:\/|$)|club(?:\/|$)|workflow(?:\/|$)|events(?:\/|$))/.test(location.pathname);
}
export const modeBase = staticBuild ? staticBuild.base.replace(/\/$/,"") :
  typeof location !== "undefined" && /^\/demo(?:\/|$)/.test(location.pathname)
    ? "/demo"
    : "";
export let session: SharedSession | null = null;
function scopeOf(value:SharedSession|null) {
  if (!value) return "";
  return JSON.stringify([value.user.id,value.college.id,value.bookingRole,value.externalLeadOnly,
    value.memberships.map(member=>[member.id,member.clubId,member.role]).sort()]);
}
export const readScope=()=>scopeOf(session);
export function reuseLeadSession(path:string,search:string,value:SharedSession|null) {
  if (!value) return false;
  const leads=value.memberships.filter(m=>m.userId===value.user.id && m.role==="lead");
  if (!leads.length) return false;
  if (/^\/club\/(overview|events|bookings|volunteers)$/.test(path)) return true;
  const editor=/^\/club\/posts\/([^/]+)\/edit$/.exec(path);
  if (!editor) return false;
  if (value.state.events.some(event=>event.id===editor[1] && leads.some(member=>member.clubId===event.details.clubId))) return true;
  const draft=new URLSearchParams(search).get("newDraft");
  return !!draft && leads.some(member=>member.id===draft);
}
if (sharedMode) window.addEventListener("pagehide",()=>screenReads.invalidate());
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId: string,
  ) {
    super(`${message}${requestId ? ` (Reference: ${requestId})` : ""}`);
  }
}
const pendingKeys = new Map<string, string>();
async function requestInner<T>(
  path: string,
  body?: unknown,
  keepKey = false,
  signal?: AbortSignal,
): Promise<T> {
  if(staticBuild)throw Error("Shared services are unavailable in the static demo.");
  const fingerprint =
    body === undefined
      ? ""
      : `${path}:${body instanceof FormData ? String(body.get("eventId")) + String((body.get("file") as File)?.name) + String((body.get("file") as File)?.size) : JSON.stringify(body)}`;
  const key =
    body === undefined
      ? ""
      : (pendingKeys.get(fingerprint) ?? crypto.randomUUID());
  if (key) pendingKeys.set(fingerprint, key);
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 45000);
  try {
    let response: Response;
    let exhaustedBusy=false;
    for(let attempt=0;;attempt++){
      response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      signal: signal ? AbortSignal.any([controller.signal,signal]) : controller.signal,
      headers:
        body === undefined
          ? {}
          : {
              "X-CampusEvent-CSRF": "same-origin",
              "Idempotency-Key": key,
              ...(path==="/api/workflow" && (body as {kind?:string})?.kind==="chain" ? {"X-Campus-Admin-Session":sessionStorage.getItem("campus-admin-session")??""}:{}),
              ...(body instanceof FormData
                ? {}
                : { "Content-Type": "application/json" }),
            },
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
    });
      if(response.status!==503)break;
      if(attempt>=3){exhaustedBusy=true;break;}
      let failure;try{failure=await response.clone().json();}catch{break;}
      if((failure.error?.code??failure.code)!=='UNAVAILABLE')break;
      const wait=retryDelay(response.headers.get('Retry-After'),attempt);
      if(wait===null)break;
      setRequestBusy(fingerprint||path,true);
      await new Promise<void>(resolve=>{
        const finish=()=>{clearTimeout(pause);signal?.removeEventListener("abort",finish);resolve();};
        const pause=setTimeout(finish,wait);
        signal?.addEventListener("abort",finish,{once:true});
        if(signal?.aborted)finish();
      });
    }

    if (!response.headers.get("Content-Type")?.includes("application/json")) {
      const signedOut = response.redirected && /^\/sign-?in$/.test(new URL(response.url).pathname);
      const auth = response.status === 401 || response.status === 403 || signedOut;
      throw new ApiError(
        auth
          ? "Your sign-in session needs attention. Sign in again to continue; your editor text is kept."
          : "The server returned an unexpected response. Retry with the original request.",
        signedOut ? 401 : auth ? response.status : 502,
        "SESSION_RESPONSE",
        response.headers.get("X-Request-ID") ?? "",
      );
    }
    const value = await response.json();
    if (!response.ok) {
      if (response.status < 500 && response.status !== 409)
        pendingKeys.delete(fingerprint);
      throw new ApiError(
        (exhaustedBusy ? "The service is still busy. Your input is kept. Retry this action to check its original result." : value.error?.message ?? value.message) ??
          "The request could not be completed.",
        response.status,
        value.error?.code ?? value.code ?? "REQUEST",
        response.headers.get("X-Request-ID") ?? "",
      );
    }
    if (!keepKey) pendingKeys.delete(fingerprint);
    return value as T;
  } catch (e) {
    if (signal?.aborted) throw new Error("Records took too long to load. Try again.");
    if (e instanceof ApiError) throw e;
    throw new Error(
      "The server could not be reached. Your input is kept. Retry this action to check its original result.",
    );
  } finally {
    clearTimeout(timer);
    setRequestBusy(fingerprint||path,false);
  }
}
const inFlight=new Map<string,Promise<unknown>>();
/** One flight per identical write. Retries retain its original idempotency key. */
export function request<T>(path:string,body?:unknown,keepKey=false,signal?:AbortSignal):Promise<T>{
 if(body===undefined)return requestInner<T>(path,body,keepKey,signal);
 const fingerprint=path+':'+(body instanceof FormData ? String(body.get('eventId'))+String((body.get('file') as File)?.name)+String((body.get('file') as File)?.size) : JSON.stringify(body));
 const existing=inFlight.get(fingerprint);if(existing)return existing as Promise<T>;
 const work=requestInner<T>(path,body,keepKey).finally(()=>{inFlight.delete(fingerprint);});
 inFlight.set(fingerprint,work);return work;
}
let reload: {target:string;controller:AbortController;work:Promise<void>} | null = null;
let loadedCursor: string | null = null;
export function installSession(value: SharedSession, append = false) {
  const previousScope=readScope();
  if (session && (value.user.id!==session.user.id || value.college.id!==session.college.id || value.bookingRole!==session.bookingRole)) append=false;
  if (append && session) {
    for (const key of Object.keys(
      value.state,
    ) as (keyof SharedSession["state"])[]) {
      const next = value.state[key],
        old = session.state[key];
      if (Array.isArray(next) && Array.isArray(old)) {
        const rowKey = (r: unknown) => {
          const row = r as Record<string, unknown>;
          return String(
            row.id ??
              JSON.stringify([
                row.userId,
                row.eventId,
                row.clubId,
                row.blockedUserId,
              ]),
          );
        };
        const merged = new Map(old.map((r: unknown) => [rowKey(r), r]));
        for (const row of next) merged.set(rowKey(row), row);
        (value.state as unknown as Record<string, unknown>)[key] = [
          ...merged.values(),
        ];
      }
    }
  }
  (value as SharedSession & { receivedAt: number }).receivedAt = Date.now();
  if (append && session) {
    const merged = new Map(session.bookings.bookings.map((b) => [b.id, b]));
    for (const b of value.bookings.bookings) merged.set(b.id, b);
    value.bookings.bookings = [...merged.values()];
  }
  if(append&&session){for(const key of ['clubs','memberships','users','venues'] as const){const merged=new Map(session[key].map(r=>[r.id,r]));for(const row of value[key])merged.set(row.id,row as any);(value as any)[key]=[...merged.values()];}}
  session = value;
  if (previousScope!==readScope()) screenReads.invalidate();
  loadedCursor = value.page.nextCursor;
  // Existing presentation selectors receive only the server's safe directory in shared mode.
  clubs.splice(0, clubs.length, ...value.clubs);
  demoUsers.splice(0, demoUsers.length, ...value.users);
  memberships.splice(0, memberships.length, ...value.memberships);
  venues.splice(0, venues.length, ...value.venues);
  for (const v of value.venues)
    BOOKING_RULES.venueHours[v.id] = {
      opens: v.opens,
      closes: v.closes,
      increment: v.increment,
    };
  window.dispatchEvent(new Event("campusevent:community-change"));
}
export function clearSharedSession() {
  screenReads.invalidate();
  reload?.controller.abort();
  reload=null;
  session=null;
  loadedCursor=null;
}
export async function refreshShared(force=false) {
  const target = /\/(?:events|club\/posts)\/([^/]+)/.exec(location.pathname)?.[1]??"";
  const registration = location.pathname.startsWith("/club/posts/") && new URLSearchParams(location.search).has("registration");
  const routeKey = registration ? target + "?registration" : target;
  if (!force && reload?.target===routeKey) return reload.work;
  reload?.controller.abort();
  const controller=new AbortController(), signal=controller.signal;
  const work = (async () => {
    const params = new URLSearchParams(target ? { eventId:target } : {});
    if (registration) params.set("registration","1");
    const initial=await request<SharedSession>(`/api/session?${params}`,undefined,false,signal);
    if(signal.aborted) return;
    installSession(initial);
    const seen=new Set<string>();
    while(!signal.aborted && session?.page.nextDirectoryCursor){
      const cursor=session.page.nextDirectoryCursor;
      if(seen.has(cursor))throw new Error('Directory pagination did not advance.');
      seen.add(cursor);
      const oldPage=session.page;
      const part=await request<SharedSession>('/api/session?'+new URLSearchParams({directoryCursor:cursor,directoryOnly:'1'}),undefined,false,signal);
      if(signal.aborted) return;
      part.page={...oldPage,nextDirectoryCursor:part.page.nextDirectoryCursor};
      installSession(part,true);
    }
  })().catch(error=>{if(!signal.aborted) throw error;});
  reload={target:routeKey,controller,work};
  try {
    await work;
  } finally {
    if(reload?.controller===controller) reload=null;
  }
}
export async function loadMoreShared(detailOffset?: number) {
  const scope=readScope();
  const params = new URLSearchParams();
  if (detailOffset !== undefined){
    if(session?.page.nextDetailCursor)params.set('detailCursor',session.page.nextDetailCursor);
    else params.set('detailOffset',String(detailOffset));
  }
  else if (loadedCursor) params.set("cursor", loadedCursor);
  else return;
  const eventId = /\/(?:events|club\/posts)\/([^/]+)/.exec(
    location.pathname,
  )?.[1];
  if (eventId) params.set("eventId", eventId);
  if (location.pathname.startsWith("/club/posts/") && new URLSearchParams(location.search).has("registration"))
    params.set("registration","1");
  const page=await request<SharedSession>(`/api/session?${params}`);
  if (scope===readScope() && page.state.revision>=Number(session?.state.revision??0)) installSession(page,true);
}
export const hasMoreShared = () => !!loadedCursor;
export const serverNow = () =>
  session
    ? Date.now() +
      (Date.parse(session.serverTime) -
        (session as SharedSession & { receivedAt?: number }).receivedAt! || 0)
    : Date.now();
const mutations = new Set([
  "createDraft",
  "saveDraft",
  "configureRegistration",
  "setRegistrationState",
  "publish",
  "lifecycle",
  "applyVolunteer",
  "setInterest",
  "setSaved",
  "setFollow",
  "register",
  "cancelRegistration",
  "ask",
  "deleteQuestion",
  "reply",
  "pin",
  "report",
  "hide",
  "postUpdate",
  "readNotification",
  "setCompany",
  "requestConnection",
  "respondConnection",
  "blockUser",
]);
type AsyncMethods =
  | "createDraft"
  | "saveDraft"
  | "configureRegistration"
  | "setRegistrationState"
  | "publish"
  | "lifecycle"
  | "applyVolunteer"
  | "setInterest"
  | "setSaved"
  | "setFollow"
  | "register"
  | "cancelRegistration"
  | "ask"
  | "deleteQuestion"
  | "reply"
  | "pin"
  | "report"
  | "hide"
  | "postUpdate"
  | "readNotification"
  | "setCompany"
  | "requestConnection"
  | "respondConnection"
  | "blockUser"
  | "connectionDetails";
type Facade = {
  [K in keyof CommunityService]: K extends AsyncMethods
    ? CommunityService[K] extends (...args: infer A) => infer R
      ? (...args: A) => R | Promise<R>
      : never
    : CommunityService[K];
};
export function communityFacade(
  local: CommunityService,
  factory: (s: SharedSession) => CommunityService,
): Facade {
  return new Proxy(local, {
    get(target, key) {
      if (!sharedMode && mutations.has(String(key)))return (...args:unknown[])=>exclusiveDemo(()=>Reflect.get(target,key,target).apply(target,args));
      if (!sharedMode)
        return Reflect.get(target, key, target) instanceof Function
          ? Reflect.get(target, key, target).bind(target)
          : Reflect.get(target, key, target);
      if (mutations.has(String(key)))
        return async (...args: unknown[]) => {
          const scope = readScope();
          const body = { operation: key, args };
          const value = await request<{ result: unknown }>(
            "/api/mutations",
            body,
            true,
          );
          if ((key === "createDraft" || key === "saveDraft" || key === "configureRegistration" || key === "setRegistrationState" || key === "publish") && session && scope === readScope()) {
            const event = value.result as SharedSession["state"]["events"][number];
            // Install the committed server response before revalidating the feed.
            const events = session.state.events;
            installSession({...session,state:{...session.state,events:events.some(row=>row.id===event.id)
              ? events.map(row=>row.id===event.id ? {...row,...event} : row) : [event,...events]}});
            window.dispatchEvent(new Event("campusevent:post-committed"));
          } else await refreshShared(true);
          acknowledge("/api/mutations", body);
          return value.result;
        };
      if (key === "connectionDetails")
        return async (id: string) =>
          (
            await request<{ result: string }>(
              `/api/connections/${encodeURIComponent(id)}`,
            )
          ).result;
      if (key === "switchUser")
        return () => {
          throw new Error("Shared account roles are assigned on the server.");
        };
      if (!session) throw new Error("Sign in to load your shared account.");
      const service = factory(session),
        value = Reflect.get(service, key, service);
      return value instanceof Function ? value.bind(service) : value;
    },
  }) as Facade;
}

export function acknowledge(path: string, body: unknown) {
  pendingKeys.delete(`${path}:${JSON.stringify(body)}`);
}
