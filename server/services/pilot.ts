import type { Database } from "../types";
import { assert } from "../http/errors";
export interface PilotConfig {
  id: string;
  name: string;
  invites: string[];
  clubs: { id: string; name: string; initials: string }[];
  domains?: string[];
}
/** Controlled deployment configuration, not a client request or a migration seed. No lead assignments. */
export async function ensurePilot(db: Database, raw: string | undefined) {
  if (!raw) return;
  let config: PilotConfig;
  try {
    config = JSON.parse(raw);
  } catch {
    assert(false, 503, "CONFIGURATION", "Pilot configuration is invalid.");
  }
  assert(
    config!.id &&
      config!.name &&
      Array.isArray(config!.invites) &&
      config!.invites.length > 0 &&
      config!.invites.every((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) &&
      Array.isArray(config!.clubs),
    503,
    "CONFIGURATION",
    "An explicit pilot college and invited accounts are required.",
  );
  const statements = [
    db
      .prepare(
        "INSERT INTO colleges(id,name,pilot,revision) VALUES(?,?,1,0) ON CONFLICT(id) DO NOTHING",
      )
      .bind(config!.id, config!.name),
  ];
  for (const email of config!.invites)
    statements.push(
      db
        .prepare(
          "INSERT INTO invitations(college_id,email,year) VALUES(?,?,0) ON CONFLICT(college_id,email) DO NOTHING",
        )
        .bind(config!.id, email.toLowerCase()),
    );
  for (const club of config!.clubs) {
    assert(
      /^[\w-]{1,100}$/.test(club.id) && club.name.length <= 120,
      503,
      "CONFIGURATION",
      "A pilot club has invalid configuration.",
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO clubs(college_id,id,name,initials,verified) VALUES(?,?,?,?,0) ON CONFLICT(college_id,id) DO NOTHING",
        )
        .bind(config!.id, club.id, club.name, club.initials.slice(0, 3)),
    );
  }
  const managed=await db.prepare("SELECT 1 FROM college_settings WHERE college_id=?").bind(config!.id).first();
  for (const domain of managed ? [] : config!.domains ?? []) {
    assert(
      /^[a-z0-9.-]+\.[a-z]+$/.test(domain),
      503,
      "CONFIGURATION",
      "Invalid permitted college domain.",
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO college_domains(college_id,domain) VALUES(?,?) ON CONFLICT(college_id,domain) DO NOTHING",
        )
        .bind(config!.id, domain),
    );
  }
  await db.batch(statements);
}
