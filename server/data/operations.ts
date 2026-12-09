import type { Database } from "../types";
import { HttpError } from "../http/errors";
export async function hashedScope(value: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  )
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
/** Atomic fixed-window limiter. Raw IPs and account identifiers are never stored. */
export async function consumeRate(
  db: Database,
  scope: string,
  limit: number,
  windowMs = 60000,
  now = Date.now(),
) {
  const hash = await hashedScope(scope),
    bucket = Math.floor(now / windowMs);
  const row = await db
    .prepare(
      "INSERT INTO rate_buckets(scope_hash,bucket,n) VALUES(?,?,1) ON CONFLICT(scope_hash,bucket) DO UPDATE SET n=rate_buckets.n+1 RETURNING n",
    )
    .bind(hash, bucket)
    .first<{ n: number }>();
  if (Number(row?.n ?? limit + 1) > limit)
    throw new HttpError(
      429,
      "RATE_LIMIT",
      "Too many requests. Please wait and retry.",
    );
}
export type Metric = {
  operation: string;
  requestId: string;
  status: number;
  durationMs: number;
  code?: string;
  queueDepth?: number;
  jobDurationMs?: number;
};
/** Allowlist prevents input, SQL, identifiers, emails, IPs and secrets entering logs. */
export function metric(value: Metric) {
  console.info(
    JSON.stringify({
      type: "campus_metric",
      operation: value.operation,
      requestId: value.requestId,
      status: value.status,
      durationMs: Math.round(value.durationMs * 100) / 100,
      ...(value.code ? { code: value.code } : {}),
      ...(value.queueDepth !== undefined
        ? { queueDepth: value.queueDepth }
        : {}),
      ...(value.jobDurationMs !== undefined
        ? { jobDurationMs: value.jobDurationMs }
        : {}),
    }),
  );
}
export class PublicReadCache {
  private items = new Map<string, { expires: number; value: unknown }>();
  constructor(
    private max = 500,
    private ttlMs = 3000,
  ) {}
  async get<T>(
    college: string,
    kind: "feed" | "availability",
    epoch: string,
    key: string,
    load: () => Promise<T>,
  ): Promise<T> {
    const k = JSON.stringify([college, kind, epoch, key]),
      row = this.items.get(k);
    if (row && row.expires > Date.now()) return structuredClone(row.value) as T;
    const value = await load();
    if (this.items.size >= this.max)
      this.items.delete(this.items.keys().next().value!);
    this.items.set(k, {
      expires: Date.now() + this.ttlMs,
      value: structuredClone(value),
    });
    return value;
  }
  invalidate(college: string) {
    for (const key of this.items.keys())
      if (JSON.parse(key)[0] === college) this.items.delete(key);
  }
}
