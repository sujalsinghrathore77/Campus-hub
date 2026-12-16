import {staticBuild} from "../../config/staticDemo";
import {retryDelay,setRequestBusy} from "./busy";
import {exclusiveDemo} from "../persistence/demoData";
import type { CommunityService } from "../communityService";
import type { SharedSession } from "../../../server/types";
import { clubs, demoUsers, memberships } from "../../data/communityFixtures";
import { venues } from "../../data/fixtures";
import { BOOKING_RULES } from "../../features/bookings/bookingCalendar";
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
      signal: controller.signal,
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
      await new Promise(resolve=>setTimeout(resolve,wait));
    }

    if (!response.headers.get("Content-Type")?.includes("application/json")) {
      const auth =
        response.status === 401 ||
        response.status === 403 ||
        response.headers.get("Content-Type")?.includes("text/html");
      throw new ApiError(
        auth
          ? "Your sign-in session needs attention. Sign in again to continue; your editor text is kept."
          : "The server returned an unexpected response. Retry with the original request.",
        auth ? 401 : response.status,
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
export function request<T>(path:string,body?:unknown,keepKey=false):Promise<T>{
 if(body===undefined)return requestInner<T>(path,body,keepKey);
 const fingerprint=path+':'+(body instanceof FormData ? String(body.get('eventId'))+String((body.get('file') as File)?.name)+String((body.get('file') as File)?.size) : JSON.stringify(body));
 const existing=inFlight.get(fingerprint);if(existing)return existing as Promise<T>;
 const work=requestInner<T>(path,body,keepKey).finally(()=>{inFlight.delete(fingerprint);});
 inFlight.set(fingerprint,work);return work;
}
let reload: Promise<void> | null = null;
let loadedCursor: string | null = null;
export function installSession(value: SharedSession, append = false) {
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
export async function refreshShared() {
  if (reload) return reload;
  reload = (async () => {
    const eventId = /\/(?:events|club\/posts)\/([^/]+)/.exec(
      location.pathname,
    )?.[1];
    const params = new URLSearchParams(eventId ? { eventId } : {});
    installSession(await request<SharedSession>(`/api/session?${params}`));
    const seen=new Set<string>();
    while(session?.page.nextDirectoryCursor){const cursor=session.page.nextDirectoryCursor;if(seen.has(cursor))throw new Error('Directory pagination did not advance.');seen.add(cursor);const oldPage=session.page;const part=await request<SharedSession>('/api/session?'+new URLSearchParams({directoryCursor:cursor,directoryOnly:'1'}));part.page={...oldPage,nextDirectoryCursor:part.page.nextDirectoryCursor};installSession(part,true);}
  })();
  try {
    await reload;
  } finally {
    reload = null;
  }
}
export async function loadMoreShared(detailOffset?: number) {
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
  installSession(await request<SharedSession>(`/api/session?${params}`), true);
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
          const body = { operation: key, args };
          const value = await request<{ result: unknown }>(
            "/api/mutations",
            body,
            true,
          );
          await refreshShared();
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
