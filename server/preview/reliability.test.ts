import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { previewDatabase, previewBucket, resetPreview } from "./fixtures";
import { previewStatus } from "./status";
it("retains preview edits and poster bytes on reopen, then resets to today's scenario", async () => {
  const dir = mkdtempSync(join(tmpdir(), "campus-preview-")),
    file = join(dir, "preview.sqlite");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T20:00:00Z"));
  const first = previewDatabase(file);
  try {
    first.connection.exec("UPDATE users SET name='Saved edit' WHERE id='asha'");
    await previewBucket(first).put("poster", new Uint8Array([42]));
    first.close();
    const db = previewDatabase(file);
    try {
      expect(
        db.connection.prepare("SELECT name FROM users WHERE id='asha'").get()
          ?.name,
      ).toBe("Saved edit");
      expect(await previewBucket(db).get("poster")).toBeTruthy();
      vi.setSystemTime(new Date("2027-01-01T20:00:00Z"));
      expect(previewStatus(db, new Set(), 3)).toContain(
        "seeded event is in the past",
      );
      resetPreview(db);
      const page = previewStatus(db, new Set(), 0);
      expect(page).toContain("Stage rehearsal · 2027-01-05");
      const roles = db.connection.prepare("SELECT start_ms,end_ms,deadline_ms FROM volunteer_roles").all();
      expect(roles).toHaveLength(2);
      for (const role of roles) {
        expect(Number(role.deadline_ms)).toBeGreaterThanOrEqual(Date.now() + 86400000);
        for (const ms of [role.start_ms,role.end_ms])
          expect((Number(ms) + 19800000) % 3600000).toBe(0);
      }
      expect(page).not.toContain("seeded event is in the past");
      expect(await previewBucket(db).get("poster")).toBeNull();
      expect(
        db.connection.prepare("SELECT name FROM users WHERE id='asha'").get()
          ?.name,
      ).toBe("Asha");
    } finally {
      db.close();
    }
    const other = join(dir, "foreign.sqlite");
    writeFileSync(other, "unrelated");
    expect(() => previewDatabase(other)).toThrow();
    expect(readFileSync(other, "utf8")).toBe("unrelated");
  } finally {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  }
});
