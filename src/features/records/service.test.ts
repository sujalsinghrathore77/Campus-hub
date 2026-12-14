import { it, expect, vi, afterEach } from "vitest";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
it("acknowledges confirmed results once, records the mentor and preserves verified time", async () => {
  vi.resetModules();
  const bytes = new Map<string, string>();
  vi.stubGlobal("location", { pathname: "/demo/workspace" });
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => bytes.get(k) ?? null,
    setItem: (k: string, v: string) => bytes.set(k, v),
  });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("navigator", {});
  const { initialiseDemoSession } =
    await import("../../services/persistence/demoSession");
  initialiseDemoSession(globalThis.localStorage);
  const { demoWorkspace } =
      await import("../../services/demo/workspaceSession"),
    { record, roster, acknowledge, assign } = await import("./service");
  demoWorkspace.select("faculty");
  expect((await roster()).total).toBe(28);
  await expect(record("student-asha")).rejects.toThrow();
  demoWorkspace.select("hod");
  await assign(["student-asha"], "staff-faculty");
  demoWorkspace.select("faculty");
  const before = await record("student-asha");
  const item = before.pending![0];
  await acknowledge(item.resultId!, "student-asha");
  await acknowledge(item.event_id);
  const audit = JSON.parse(bytes.get("campusevent.mentoring.v1")!).acks;
  expect(audit.length).toBeGreaterThan(1);
  await acknowledge(item.event_id);
  expect(JSON.parse(bytes.get("campusevent.mentoring.v1")!).acks).toEqual(
    audit,
  );
  expect(audit.every((x: any) => x.actor === "staff-faculty" && x.at)).toBe(
    true,
  );
  demoWorkspace.select("student");
  const after = await record();
  expect(after.minutes).toBe(before.minutes);
  expect(after.rows.some((r) => r.status === "Mentor acknowledged")).toBe(true);
  await expect(acknowledge(item.event_id)).rejects.toThrow();
});
