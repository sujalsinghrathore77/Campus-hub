// Local database maintenance only. Hosted setup uses protected Sites runtime configuration.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
const file =
  process.env.CAMPUS_LOCAL_DATABASE || ".local-data/development.sqlite";
mkdirSync(".local-data", { recursive: true });
const db = new DatabaseSync(file);
db.exec("PRAGMA foreign_keys=ON");
try {
  if (process.argv[2] === "migrate") {
    db.exec(
      "CREATE TABLE IF NOT EXISTS local_schema_migrations(name TEXT PRIMARY KEY)",
    );
    for (const name of readdirSync("drizzle")
      .filter((n) => n.endsWith(".sql"))
      .sort())
      if (
        !db
          .prepare("SELECT 1 FROM local_schema_migrations WHERE name=?")
          .get(name)
      ) {
        db.exec("BEGIN");
        try {
          db.exec(readFileSync("drizzle/" + name, "utf8"));
          db.prepare("INSERT INTO local_schema_migrations VALUES(?)").run(name);
          db.exec("COMMIT");
          console.log("Applied", name);
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      }
    console.log("Local migrations are current.");
  } else if (process.argv[2] === "members")
    console.log(
      db
        .prepare(
          "SELECT u.id,u.email,m.college_id,m.active FROM users u JOIN college_memberships m ON m.user_id=u.id",
        )
        .all(),
    );
  else
    throw new Error(
      "Use migrate or members. No production database is changed.",
    );
} finally {
  db.close();
}
