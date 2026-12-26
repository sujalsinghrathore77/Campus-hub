import { SqliteDatabase } from "../testing/sqlite";
import { blankDetails, historicalSrujana } from "../../src/data/communityFixtures";
export const accounts = [
  ["asha", "Asha", "Student", "/home"],
  ["member", "Riya", "Club member", "/home"],
  ["isha", "Isha", "Club lead", "/club/overview"],
  ["faculty", "Prof. Kavya", "Faculty", "/workflow/queue"],
  ["faculty-alt", "Prof. Mehta", "Faculty", "/workflow/queue"],
  ["hod", "Dr. Rao", "HOD", "/workflow/queue"],
  ["resource", "Kiran", "Resource admin", "/workflow/calendar"],
  ["super", "Dr. Sen", "Super admin", "/admin"],
] as const;
const marker = "campusevent_preview_v1";
export function previewDatabase(file?: string) {
  if (process.env.CAMPUS_TEST_POSTGRES_URL)
    throw Error("Preview requires isolated SQLite");
  const db = new SqliteDatabase(file);
  try {
    const c = db.connection;
    const existing = c
      .prepare("SELECT name FROM sqlite_master WHERE type='table' LIMIT 1")
      .get();
    if (
      existing &&
      !c
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
        .get(marker)
    )
      throw Error(
        "Refusing a database that does not belong to Preview College",
      );
    db.migrate();
    if (!existing) {
      c.exec("BEGIN IMMEDIATE");
      try {
        c.exec(
          "CREATE TABLE " +
            marker +
            "(id INTEGER PRIMARY KEY); CREATE TABLE preview_objects(key TEXT PRIMARY KEY, bytes BLOB NOT NULL)",
        );
        seed(db);
        c.exec("COMMIT");
      } catch (error) {
        c.exec("ROLLBACK");
        throw error;
      }
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
export function resetPreview(db: SqliteDatabase) {
  const c = db.connection;
  if (
    !c
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
      .get(marker) ||
    c.prepare("SELECT 1 FROM colleges WHERE id<>'preview' LIMIT 1").get()
  )
    throw Error("Refusing to reset a non-preview database");
  c.exec("PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE");
  try {
    const triggers = c
      .prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger'")
      .all();
    const quote = (name: unknown) =>
      '"' + String(name).replaceAll('"', '""') + '"';
    for (const t of triggers) c.exec("DROP TRIGGER " + quote(t.name));
    for (const t of c
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()) {
      if (t.name !== marker && t.name !== "local_schema_migrations")
        c.exec("DELETE FROM " + quote(t.name));
    }
    for (const t of triggers) c.exec(String(t.sql));
    seed(db);
    if (c.prepare("PRAGMA foreign_key_check").get())
      throw Error("Preview seed integrity check failed");
    c.exec("COMMIT");
  } catch (error) {
    c.exec("ROLLBACK");
    throw error;
  } finally {
    c.exec("PRAGMA foreign_keys=ON");
  }
}
export function previewBucket(db: SqliteDatabase) {
  const c = db.connection;
  return {
    async put(key: string, body: ArrayBuffer | Uint8Array) {
      c.prepare("INSERT OR REPLACE INTO preview_objects VALUES(?,?)").run(
        key,
        new Uint8Array(body),
      );
    },
    async get(key: string) {
      const row = c
        .prepare("SELECT bytes FROM preview_objects WHERE key=?")
        .get(key);
      return row
        ? {
            arrayBuffer: async () =>
              new Uint8Array(row.bytes as Uint8Array).buffer,
          }
        : null;
    },
    async delete(key: string) {
      c.prepare("DELETE FROM preview_objects WHERE key=?").run(key);
    },
  };
}
function seed(db: SqliteDatabase) {
  const now = new Date().toISOString(),
    c = db.connection;
  c.exec(
    "INSERT INTO colleges VALUES('preview','Preview College',1,0); INSERT INTO college_domains VALUES('preview','preview.invalid'); INSERT INTO clubs VALUES('preview','ieee','IEEE Student Branch','IE',1)",
  );
  c.exec("INSERT INTO clubs VALUES('preview','coding','Coding Club','CC',0),('preview','photography','Photography Club','PH',0)");
  for (const [id, name] of accounts) {
    c.prepare("INSERT INTO users VALUES(?,?,?,?)").run(
      id,
      id + "@preview.invalid",
      name,
      now,
    );
    c.prepare("INSERT INTO college_memberships VALUES('preview',?,2,1)").run(
      id,
    );
    c.prepare("INSERT INTO member_profiles VALUES('preview',?,'ISE')").run(id);
  }
  c.exec(
    "INSERT INTO club_memberships VALUES('preview','ieee-lead','ieee','isha','lead'),('preview','ieee-member','ieee','member','member')",
  );
  c.exec("INSERT INTO mentor_assignments VALUES('fixture-asha','preview','asha','faculty','super',CURRENT_DATE,NULL,'PREVIEW001'),('fixture-member','preview','member','faculty','super',CURRENT_DATE,NULL,'PREVIEW002')");
  for (const [id, role] of [
    ["faculty", "faculty"],
    ["faculty-alt", "faculty"],
    ["hod", "hod"],
    ["resource", "resource-admin"],
    ["super", "super-admin"],
  ])
    c.prepare("INSERT INTO workflow_staff VALUES('preview',?,?,?, ?,?)").run(
      id,
      role,
      '["ISE"]',
      role==="faculty"||role==="hod" ? "[]" : '["ana","ana-seminar","mech-seminar","ece-seminar"]',
      '["ieee"]',
    );
  c.prepare(
    "INSERT INTO follows VALUES('preview','asha-ieee',?,?, 'asha','ieee')",
  ).run(now, JSON.stringify({ userId: "asha", clubId: "ieee" }));
  const venue = {
    id: "ana",
    name: "Main Auditorium",
    department: "ISE",
    capacity: 800,
    location: "Test block",
    category: "Halls",
    availability: "Check dates",
    tone: "green",
    approvals: ["Faculty", "HOD", "Resource admin"],
  };
  db.connection
    .prepare(
      `INSERT INTO venue_resources VALUES('preview','ana',?,?,540,1200,30,'["Faculty","HOD","Resource admin"]')`,
    )
    .run(venue.name, JSON.stringify(venue));
  const chain = ["faculty", "hod", "resource-admin"].map((role, i) => ({
    id: role,
    role,
    label: ["Faculty coordinator", "HOD", "Resource admin"][i],
    position: i,
  }));
  db.connection
    .prepare("INSERT INTO workflow_chains VALUES('preview','ana',1,?)")
    .run(JSON.stringify(chain));
  for (const [id,name,capacity,stepCount] of [
    ["ana-seminar","ANA Seminar Hall",120,2],
    ["mech-seminar","Mech Seminar Hall",100,2],
    ["ece-seminar","ECE Seminar Hall",110,3],
  ] as const) {
    const steps=chain.slice(0,stepCount);
    const approvals=venue.approvals.slice(0,stepCount);
    c.prepare("INSERT INTO venue_resources VALUES('preview',?,?,?,540,1200,30,?)")
      .run(id,name,JSON.stringify({...venue,id,name,capacity,approvals}),JSON.stringify(approvals));
    c.prepare("INSERT INTO workflow_chains VALUES('preview',?,1,?)").run(id,JSON.stringify(steps));
  }
  const day = new Date(Date.now() + 19800000 + 7 * 86400000)
      .toISOString()
      .slice(0, 10),
    d = {
      ...blankDetails("ieee", "isha", now),
      status: "published",
      publishedAt: now,
      eventDate: day,
      startTime: "17:00",
      endTime: "20:00",
      venueMode: "external",
      venueName: "Main Auditorium",
      description:
        "A synthetic campus programme for local volunteering review.",
      caption: "Meet the student organisers.",
      entryRules: "Bring your student ID.",
      contact: "Ask the organising club.",
      eligibility: "College students",
      registrationOpensAt: new Date(Date.now() - 86400000).toISOString(),
      registrationClosesAt: new Date(day + "T17:00:00+05:30").toISOString(),
      capacity: 200,
      historicalDemo: false,
    };
  db.connection.prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?)").run(
    "preview",
    "review-event",
    "ieee",
    "isha",
    "published",
    now,
    JSON.stringify({
      id: "review-event",
      type: "event",
      title: "TechFest Opening Night",
      club: "IEEE Student Branch",
      initials: "IE",
      venue: d.venueName,
      date: day,
      time: "17:00",
      details: d,
    }),
  );
  // Reuse the demo artwork for a separate, bookable Preview College performance.
  const performanceDate = new Date(Date.parse(now) + 19800000 + 5 * 86400000).toISOString().slice(0, 10);
  const performance = {
    ...historicalSrujana,
    id: "preview-srujana",
    club: "IEEE Student Branch",
    initials: "IE",
    date: performanceDate,
    time: "15:00",
    details: {
      ...d,
      category: historicalSrujana.details.category,
      posterId: historicalSrujana.details.posterId,
      posterAlt: historicalSrujana.details.posterAlt,
      posterSample: true,
      caption: historicalSrujana.details.caption,
      description: "Preview performance using the original October concert artwork.",
      venueName: "",
      eventDate: performanceDate,
      startTime: "15:00",
      endTime: "17:00",
      registrationClosesAt: new Date(performanceDate + "T15:00:00+05:30").toISOString(),
    },
  };
  c.prepare("INSERT INTO events VALUES('preview',?,'ieee','isha','published',?,?)")
    .run(performance.id, now, JSON.stringify(performance));
  const registration = {
    id: "srujana-example-registration", eventId: performance.id, userId: "member",
    status: "registered", createdAt: now, changedAt: now,
  };
  c.prepare("INSERT INTO registrations(college_id,id,event_id,user_id,status,queue_order,created_at,data) VALUES('preview',?,?,?,'registered',1,?,?)")
    .run(registration.id, performance.id, registration.userId, now, JSON.stringify(registration));
  for (const [i, step] of [
    [0, 0],
    [1, 1],
    [2, 2],
  ]) {
    const date = new Date(Date.now() + 19800000 + (8 + i) * 86400000)
        .toISOString()
        .slice(0, 10),
      b = {
        id: "review-request-" + i,
        ownerId: "isha",
        clubId: "ieee",
        clubName: "IEEE Student Branch",
        venueId: "ana",
        department: "ISE",
        eventName:
          i === 2 ? "Robotics Workshop" : i === 0 ? "TechFest Opening Night" : "Campus forum",
        purpose: "Synthetic staff review fixture.",
        attendees: 100,
        date,
        start: 16,
        end: 18,
        recruit: false,
        status: i === 2 ? "confirmed" : "pending",
        createdAt: i===0?new Date(Date.now()-3*86400000).toISOString():now,
        expiresAt: new Date(Date.now() + 2 * 86400000).toISOString(),
        revision: step + 1,
        chainVersion: 1,
        chain,
        step,
        reminderMinutes: [60, 15],
      };
    db.connection
      .prepare("INSERT INTO booking_requests VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(
        "preview",
        b.id,
        "isha",
        "ana",
        date,
        960,
        1080,
        b.status,
        b.expiresAt,
        JSON.stringify(b),
      );
  }
  const booking = JSON.parse(
    (
      c
        .prepare(
          "SELECT data FROM booking_requests WHERE college_id='preview' AND status='confirmed'",
        )
        .get() as { data: string }
    ).data,
  );
  const details = {
    ...d,
    status: "draft",
    publishedAt: null,
    eventDate: booking.date,
    bookingId: booking.id,
    linkedBookingId: booking.id,
    venueMode: "booking",
    venueState: "confirmed",
    startTime: "16:00",
    endTime: "18:00",
  };
  c.prepare(
    "INSERT INTO events VALUES('preview','workshop','ieee','isha','draft',?,?)",
  ).run(
    now,
    JSON.stringify({
      id: "workshop",
      type: "event",
      title: "Robotics Workshop",
      club: "IEEE Student Branch",
      initials: "IE",
      venue: venue.name,
      date: booking.date,
      time: "16:00",
      details,
    }),
  );
  const rehearsalDay = new Date(Date.parse(now) + 19800000 + 3 * 86400000).toISOString().slice(0,10);
  const rehearsal = {
    ...d, eventDate: rehearsalDay, startTime: "14:00", endTime: "18:00",
    registrationClosesAt: new Date(rehearsalDay + "T14:00:00+05:30").toISOString(),
    publishedAt: new Date(Date.parse(now) - 3600000).toISOString(),
  };
  c.prepare("INSERT INTO events VALUES('preview','live','ieee','isha','published',?,?)").run(
    rehearsal.publishedAt, JSON.stringify({
      id:"live", type:"event", title:"Stage rehearsal", club:"IEEE Student Branch", initials:"IE",
      venue:venue.name, date:rehearsalDay, time:rehearsal.startTime, details:rehearsal,
    }),
  );
  const insertRole = c.prepare(
    "INSERT INTO volunteer_roles(college_id,id,event_id,club_id,title,description,spots,start_ms,end_ms,deadline_ms,status,created_at,updated_at) VALUES('preview',?,?,'ieee',?,?,?,?,?,?,'open',?,?)",
  );
  const deadline = Date.parse(rehearsalDay + "T10:00:00+05:30");
  insertRole.run("stage","live","Stage manager","Coordinate the stage team",2,
    Date.parse(rehearsalDay + "T14:00:00+05:30"),Date.parse(rehearsalDay + "T18:00:00+05:30"),deadline,now,now);
  insertRole.run("event-ushers","review-event","ushers","Welcome event attendees",5,
    Date.parse(day + "T17:00:00+05:30"),Date.parse(day + "T20:00:00+05:30"),deadline,now,now);
  const acceptStageManager = c.prepare(
    "INSERT INTO volunteer_role_applications(college_id,role_id,user_id,status,active_shift,reason,created_at,updated_at,start_ms,end_ms) SELECT college_id,id,?,'accepted',1,'Preview shift',?,?,start_ms,end_ms FROM volunteer_roles WHERE college_id='preview' AND id='stage'",
  );
  for (const user of ["member", "asha"]) acceptStageManager.run(user, now, now);
  return db;
}
