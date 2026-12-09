import { it, expect, vi } from "vitest";
import { SqliteDatabase } from "../testing/sqlite";
import { consumeRate, PublicReadCache, metric } from "./operations";
it("rate limits atomically per scope without storing identifiers", async () => {
  const db = new SqliteDatabase();
  db.migrate();
  try {
    const r = await Promise.allSettled(
      Array.from({ length: 30 }, () =>
        consumeRate(db, "private-user-or-ip", 10),
      ),
    );
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(10);
    await expect(consumeRate(db, "another-user", 10)).resolves.toBeUndefined();
    expect(
      db.connection
        .prepare("SELECT scope_hash FROM rate_buckets")
        .all()
        .every((r) => String(r.scope_hash).length === 64),
    ).toBe(true);
  } finally {
    db.close();
  }
});
it("public cache isolates colleges, epochs, TTL and returned object mutation", async () => {
  vi.useFakeTimers();
  const cache = new PublicReadCache(2, 1000),
    fn = vi.fn(async () => ({ n: 1 }));
  const a = await cache.get("a", "feed", "1", "first", fn);
  a.n = 9;
  expect((await cache.get("a", "feed", "1", "first", fn)).n).toBe(1);
  expect(fn).toHaveBeenCalledTimes(1);
  await cache.get("b", "feed", "1", "first", fn);
  await cache.get("a", "feed", "2", "first", fn);
  expect(fn).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(1001);
  await cache.get("a", "feed", "2", "first", fn);
  expect(fn).toHaveBeenCalledTimes(4);
  vi.useRealTimers();
});
it("metrics only emit allowed fields", () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  metric({
    operation: "feed",
    requestId: "trace",
    status: 200,
    durationMs: 1,
    secret: "never",
  } as any);
  expect(String(log.mock.calls[0][0])).not.toContain("secret");
  log.mockRestore();
});
