import type { Database, Env, Account } from "../types";
import { consumeRate } from "../data/operations";
import { assert } from "./errors";
const POSTING = new Set([
  "createDraft",
  "volunteer:create",
  "volunteer:edit",
  "ask",
  "reply",
  "postUpdate",
  "report",
]);
function ceiling(raw: string | undefined, fallback: number) {
  const n = raw === undefined ? fallback : Number(raw);
  assert(
    Number.isInteger(n) && n >= 1 && n <= 60000,
    503,
    "CONFIGURATION",
    "The server rate policy is invalid.",
  );
  return n;
}
/** Only a trusted edge supplies this IP. Identity/query/body values never select an override. */
export async function limitUnauthenticated(
  db: Database,
  env: Env,
  ip: string | null,
) {
  if (!ip) return;
  let overrides: Record<string, unknown> = {};
  try {
    overrides = JSON.parse(env.CAMPUS_RATE_CAMPUS_IP_LIMITS ?? "{}");
  } catch {
    assert(
      false,
      503,
      "CONFIGURATION",
      "Campus IP rate overrides are invalid.",
    );
  }
  assert(
    overrides &&
      typeof overrides === "object" &&
      !Array.isArray(overrides) &&
      Object.keys(overrides).length <= 100 &&
      Object.entries(overrides).every(
        ([key, value]) =>
          /^[a-fA-F0-9:.]{3,45}$/.test(key) &&
          Number.isInteger(value) &&
          Number(value) >= 1 &&
          Number(value) <= 60000,
      ),
    503,
    "CONFIGURATION",
    "Campus IP rate overrides are invalid.",
  );
  const limit = ceiling(
    Object.hasOwn(overrides, ip)
      ? String(overrides[ip])
      : env.CAMPUS_RATE_UNAUTH_IP_LIMIT,
    6000,
  );
  await consumeRate(db, "ip:unauthenticated:" + ip, limit);
}
export async function limitAuthenticated(
  db: Database,
  a: Account,
  upload: boolean,
) {
  await consumeRate(
    db,
    `user:${a.id}:${upload ? "upload" : "mutation"}`,
    upload ? 5 : 120,
  );
}
export async function limitPosting(
  db: Database,
  a: Account,
  operation: string,
) {
  if(operation==="report")await consumeRate(db, `user:${a.id}:report`, 5);
  if (POSTING.has(operation)) await consumeRate(db, `user:${a.id}:posting`, 20);
}
