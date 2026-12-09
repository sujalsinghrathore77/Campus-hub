import { it, expect } from "vitest";
import {
  withVolunteerAdmission,
  VOLUNTEER_INFLIGHT,
} from "./volunteerAdmission";
import type { Database } from "../types";
it("bounds pending work, returns typed overload and releases permits on success and failure", async () => {
  const db = {} as Database;
  let done!: () => void;
  const held = new Promise<void>((r) => (done = r)),
    jobs = Array.from({ length: VOLUNTEER_INFLIGHT }, () =>
      withVolunteerAdmission(db, () => held),
    );
  await expect(
    withVolunteerAdmission(db, async () => true),
  ).rejects.toMatchObject({ status: 503, code: "UNAVAILABLE" });
  done();
  await Promise.all(jobs);
  await expect(
    withVolunteerAdmission(db, async () => {
      throw Error("write failed");
    }),
  ).rejects.toThrow("write failed");
  expect(await withVolunteerAdmission(db, async () => true)).toBe(true);
});
