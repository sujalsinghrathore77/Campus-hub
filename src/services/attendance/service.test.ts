import { beforeEach, describe, expect, it } from "vitest";
import { seed, transition, type Action, type Model } from "./service";
describe("local attendance lifecycle", () => {
  let m: Model;
  const update = (a: Action, id = "ushers", role = "lead") => {
    m = transition(m, id, a, role, 1000);
  };
  beforeEach(() => {
    m = seed();
  });
  const setup = () => update({ type: "setup", setup: m.shifts[1].setup });
  it("allows setup, simulated arrivals, spot checks, submission and faculty confirmation", () => {
    setup();
    update({ type: "open" });
    update({ type: "arrive" });
    update({ type: "arrive" });
    update({ type: "round" });
    update({ type: "replies" });
    update({ type: "end" });
    const people = m.shifts[1].people;
    expect(people[0].status).toBe("needs_review");
    expect(people[1].status).toBe("present");
    expect(people[2].timeline.at(-1)).toBe("No check-in");
    update({ type: "submit" });
    expect(() =>
      update({ type: "note", name: people[0].name, text: "Late scan" }),
    ).toThrow(/read-only/);
    update(
      { type: "decision", id: m.requests[0].id, approve: true, reason: "" },
      "ushers",
      "faculty",
    );
    expect(m.shifts[1].phase).toBe("confirmed");
  });
  it("rejects invalid transitions and direct presence commands", () => {
    for (const type of [
      "open",
      "arrive",
      "round",
      "replies",
      "end",
      "submit",
      "mark-present",
    ]) {
      expect(() => update({ type } as Action)).toThrow();
    }
    expect(() =>
      update({ type: "setup", setup: { ...m.shifts[1].setup, rounds: 0 } }),
    ).toThrow(/limits/);
    expect(() => update({ type: "reset" }, "ushers", "student")).toThrow(
      /lead/,
    );
  });
  it("requires faculty for a setup change after check-in opens", () => {
    setup();
    update({ type: "open" });
    update({ type: "setup", setup: { ...m.shifts[1].setup, late: 25 } });
    expect(m.shifts[1].setup.late).toBe(15);
    const d: Action = {
      type: "decision",
      id: m.requests[0].id,
      approve: true,
      reason: "",
    };
    expect(() => update(d)).toThrow(/faculty/);
    update(d, "ushers", "faculty");
    expect(m.shifts[1].setup.late).toBe(25);
    expect(() => update(d, "ushers", "faculty")).toThrow(/already/);
  });
  it("retains notes, and only a faculty decision grants an exception", () => {
    const name = m.shifts[0].people[0].name;
    update({ type: "note", name, text: "Scheduled break" }, "stage");
    update({ type: "excuse", name, text: "Scheduled break" }, "stage");
    const d: Action = {
      type: "decision",
      id: m.requests[0].id,
      approve: false,
      reason: "",
    };
    expect(() => update(d, "stage", "faculty")).toThrow(/reason/);
    update({ ...d, reason: "Insufficient information" }, "stage", "faculty");
    expect(m.shifts[0].people[0].status).toBe("present");
    const task: Action = {
      type: "off-site",
      names: [name],
      purpose: "Collect banners",
      from: "15:00",
      to: "16:00",
      place: "Gate",
    };
    expect(() => update({ ...task, to: "19:00" }, "stage")).toThrow(/inside/);
    update(task, "stage");
    update({ ...d, id: m.requests[1].id, approve: true }, "stage", "faculty");
    expect(m.shifts[0].people[0].status).toBe("off_site");
    update({ type: "reset" }, "stage");
    expect(m).toEqual(seed());
  });
});

it("expiry flags missing replies once and preserves the original model", async () => {
  const { resolveExpired } = await import("./service");
  const m = transition(seed(), "stage", { type: "round" }, "lead", 0);
  const until = m.shifts[0].rounds[0].until;
  expect(resolveExpired(m, until - 1)).toEqual(m);
  const expired = resolveExpired(m, until);
  expect(expired.shifts[0].people[0].status).toBe("needs_review");
  expect(expired.shifts[0].rounds[0].resolved).toBe(true);
  expect(resolveExpired(expired, until + 1)).toEqual(expired);
  expect(m.shifts[0].people[0].status).toBe("present");
});

it("keeps a partial off-site task draft local to the shift and clears it only on sending", () => {
  const form = {
    names: ["Meera Iyer"],
    purpose: "Banners",
    place: "Gate",
    from: "",
    to: "",
  };
  const draft = transition(
    seed(),
    "stage",
    { type: "save-task-draft", form },
    "lead",
  );
  expect(draft.shifts[0].taskDraft).toEqual(form);
  expect(draft.requests).toHaveLength(0);
  expect(() =>
    transition(draft, "stage", { type: "off-site", ...form }, "lead"),
  ).toThrow(/scheduled shift/);
  const sent = transition(
    draft,
    "stage",
    { type: "off-site", ...form, from: "15:15", to: "16:00" },
    "lead",
  );
  expect(sent.shifts[0].taskDraft).toBeUndefined();
  expect(sent.requests[0].status).toBe("sent");
});
