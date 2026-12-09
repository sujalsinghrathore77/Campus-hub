import { beforeEach, afterEach, it, expect } from "vitest";
import { SqliteDatabase } from "../testing/sqlite";
import { seedTestDatabase } from "../testing/seeds";
import {
  limitAuthenticated,
  limitUnauthenticated,
  limitPosting,
} from "./ratePolicy";
import type { Account } from "../types";
let db: SqliteDatabase;
const a = (id: string) => ({ id }) as Account;
beforeEach(() => {
  db = new SqliteDatabase();
  db.migrate();
  seedTestDatabase(db);
});
afterEach(() => db.close());
it("keeps different authenticated users independent and retains upload and posting abuse quotas", async () => {
  for (let n = 0; n < 120; n++)
    await limitAuthenticated(db, a("student-a"), false);
  await expect(
    limitAuthenticated(db, a("student-a"), false),
  ).rejects.toMatchObject({ status: 429 });
  for (let n = 0; n < 50; n++)
    await limitAuthenticated(db, a("separate-user-" + n), false);
  for (let n = 0; n < 5; n++)
    await limitAuthenticated(db, a("student-a"), true);
  await expect(
    limitAuthenticated(db, a("student-a"), true),
  ).rejects.toMatchObject({ status: 429 });
  await limitAuthenticated(db, a("student-b"), true);
  for (let n = 0; n < 20; n++)
    await limitPosting(db, a("student-a"), n % 2 ? "reply" : "ask");
  await expect(
    limitPosting(db, a("student-a"), "postUpdate"),
  ).rejects.toMatchObject({ status: 429 });
  await limitPosting(db, a("student-b"), "ask");
});
it("applies only the protected exact-IP override and fails invalid server configuration visibly", async () => {
  const env = {
    DB: db,
    CAMPUS_RATE_UNAUTH_IP_LIMIT: "2",
    CAMPUS_RATE_CAMPUS_IP_LIMITS: '{"198.19.1.1":4}',
  };
  for (let n = 0; n < 4; n++) await limitUnauthenticated(db, env, "198.19.1.1");
  await expect(
    limitUnauthenticated(db, env, "198.19.1.1"),
  ).rejects.toMatchObject({ status: 429 });
  for (let n = 0; n < 2; n++) await limitUnauthenticated(db, env, "198.19.1.2");
  await expect(
    limitUnauthenticated(db, env, "198.19.1.2"),
  ).rejects.toMatchObject({ status: 429 });
  await expect(
    limitUnauthenticated(
      db,
      { DB: db, CAMPUS_RATE_UNAUTH_IP_LIMIT: "invalid" },
      "198.19.2.1",
    ),
  ).rejects.toMatchObject({ status: 503 });
  await expect(
    limitUnauthenticated(
      db,
      { DB: db, CAMPUS_RATE_CAMPUS_IP_LIMITS: '{"*":999999}' },
      "198.19.2.1",
    ),
  ).rejects.toMatchObject({ status: 503 });
});
