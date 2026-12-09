import { it, expect } from "vitest";
import { SqliteDatabase } from "../testing/sqlite";
import { seedTestDatabase } from "../testing/seeds";
import { accountFor } from "../auth/identity";
it("denies uninvited identities on either adapter", async () => {
  const db = new SqliteDatabase();
  db.migrate();
  seedTestDatabase(db);
  try {
    await expect(
      accountFor(db, {
        id: "uninvited",
        email: "uninvited@pilot.test",
        name: "Unknown",
      }),
    ).rejects.toMatchObject({ status: 403 });
  } finally {
    db.close();
  }
});
