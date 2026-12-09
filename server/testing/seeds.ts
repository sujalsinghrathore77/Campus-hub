import type { SqliteDatabase } from "./sqlite";
export function seedTestDatabase(db: SqliteDatabase) {
  const c = db.connection,
    now = new Date().toISOString();
  c.exec(
    `INSERT INTO colleges VALUES('alpha','Test college Alpha',1,0),('beta','Test college Beta',1,0)`,
  );
  for (const [id, email, college, year] of [
    ["lead-a", "lead-a@pilot.test", "alpha", 2],
    ["lead-b", "lead-b@pilot.test", "alpha", 2],
    ["student-a", "student-a@pilot.test", "alpha", 1],
    ["student-b", "student-b@pilot.test", "alpha", 2],
    ["student-c", "student-c@pilot.test", "alpha", 1],
    ["outsider", "outsider@other.test", "beta", 1],
  ] as const) {
    c.prepare("INSERT INTO users VALUES(?,?,?,?)").run(id, email, id, now);
    c.prepare("INSERT INTO college_memberships VALUES(?,?,?,1)").run(
      college,
      id,
      year,
    );
  }
  c.exec(
    `INSERT INTO clubs VALUES('alpha','club-a','Pilot club A','CA',1),('alpha','club-b','Pilot club B','CB',0),('beta','club-other','Other college club','OC',0); INSERT INTO club_memberships VALUES('alpha','lead-membership-a','club-a','lead-a','lead'),('alpha','lead-membership-b','club-b','lead-b','lead')`,
  );
  const venue = {
    id: "ana",
    name: "Pilot seminar room",
    capacity: 120,
    location: "Test block",
    category: "Halls",
    availability: "",
    tone: "green",
    approvals: ["Pilot resource reviewer"],
  };
  c.prepare("INSERT INTO venue_resources VALUES(?,?,?,?,?,?,?,?)").run(
    "alpha",
    "ana",
    venue.name,
    JSON.stringify(venue),
    540,
    1200,
    30,
    JSON.stringify(venue.approvals),
  );
}
