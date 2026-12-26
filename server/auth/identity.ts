import type { Account, Database, Identity } from "../types";
import { assert, HttpError } from "../http/errors";
/** Only Sites dispatch may reach the hosted Worker. Never expose it on a separate public Worker URL.
 * The local server strips inbound identity headers before injecting its explicitly labelled test identity.
 */
export function sitesIdentity(request: Request): Identity {
  const id = request.headers.get("oai-authenticated-user-id"),
    email = request.headers.get("oai-authenticated-user-email");
  assert(
    id && email,
    401,
    "AUTH_REQUIRED",
    "Sign in to continue with your shared account.",
  );
  let name =
    request.headers.get("oai-authenticated-user-full-name") || "Student";
  if (
    request.headers.get("oai-authenticated-user-full-name-encoding") ===
    "percent-encoded-utf-8"
  ) {
    try {
      name = decodeURIComponent(name);
    } catch {
      name = "Student";
    }
  }
  return { id, email: email.trim().toLowerCase(), name: name.slice(0, 120) };
}
export const isPersonalGmail = (email: string) => /^[^@\s]+@gmail\.com$/.test(email);
export const gmailStaffRoles = ["faculty","hod","resource-admin"] as const;
export async function accountFor(
  db: Database,
  identity: Identity,
  domainAlreadyChecked = false,
  inviteRequired = false,
  allowAitRegistration = false,
): Promise<Account> {
  assert(!await db.prepare("SELECT 1 FROM account_deletions WHERE user_id=?").bind(identity.id).first(),403,"ACCOUNT_DELETED","This account has been deleted. Contact your college organiser if you need help.");
  const member = await db
    .prepare(
      `SELECT c.id collegeId,c.name collegeName,c.pilot,m.year,u.name,u.email FROM college_memberships m JOIN users u ON u.id=m.user_id JOIN colleges c ON c.id=m.college_id WHERE m.user_id=? AND m.active=1 ORDER BY c.id LIMIT 1`,
    )
    .bind(identity.id)
    .first<{
      collegeId: string;
      collegeName: string;
      pilot: number;
      year: number;
      name: string;
      email: string;
    }>();
  if(member){
    if (inviteRequired && isPersonalGmail(identity.email)) {
      assert(identity.email===member.email.toLowerCase(),403,"COLLEGE_ACCESS_REQUIRED","Use the invited Google account.");
      const access = await db.prepare(`SELECT
        (SELECT s.role FROM workflow_staff s WHERE s.college_id=? AND s.user_id=? AND
          (s.role='super-admin' OR (s.role IN ('faculty','hod','resource-admin') AND EXISTS(
            SELECT 1 FROM admin_invites i WHERE i.college_id=s.college_id AND i.email=? AND i.role=s.role
            AND i.state='accepted' AND i.scope IN(SELECT value FROM json_each(CASE WHEN s.role='resource-admin' THEN s.venues ELSE s.departments END))
          )))) AS staff,
        EXISTS(SELECT 1 FROM club_memberships m JOIN clubs c ON c.college_id=m.college_id AND c.id=m.club_id
          LEFT JOIN admin_club_state s ON s.college_id=c.college_id AND s.club_id=c.id
          LEFT JOIN club_reviews r ON r.college_id=c.college_id AND r.club_id=c.id
          WHERE m.college_id=? AND m.user_id=? AND m.role='lead' AND COALESCE(s.state,r.decision,'pending') NOT IN ('archived','suspended')
          AND EXISTS(SELECT 1 FROM admin_invites i WHERE i.college_id=m.college_id AND i.scope=m.club_id
            AND i.email=? AND i.role='lead' AND i.state='accepted')) AS lead`)
        .bind(member.collegeId,identity.id,identity.email,member.collegeId,identity.id,identity.email).first<{staff:string|null;lead:number}>();
      if(access?.staff && access.staff!=="super-admin")
        return {...identity,...member,email:identity.email,pilot:!!member.pilot,externalStaffOnly:true};
      if (!access?.staff) {
        assert(access?.lead,403,"COLLEGE_ACCESS_REQUIRED","Your invited campus access is no longer active.");
        assert(!await db.prepare("SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=?")
          .bind(member.collegeId,identity.id).first(),403,"COLLEGE_ACCESS_REQUIRED","Contact your college organiser about your existing access.");
        return {...identity,...member,email:identity.email,pilot:!!member.pilot,externalLeadOnly:true};
      }
    }
    const configured=await db.prepare('SELECT 1 FROM college_settings WHERE college_id=?').bind(member.collegeId).first();
    if (inviteRequired) assert(identity.email === member.email.toLowerCase(), 403, "COLLEGE_ACCESS_REQUIRED", "Use the Google account associated with your Campus Hub access.");
    if (configured && !domainAlreadyChecked) {
      const allowed = await db.prepare("SELECT 1 FROM college_domains WHERE college_id=? AND domain=?")
        .bind(member.collegeId,identity.email.split("@")[1]??"").first();
      const existingStaff = !allowed && inviteRequired && await db.prepare(
        "SELECT 1 FROM workflow_staff WHERE college_id=? AND user_id=?",
      ).bind(member.collegeId,identity.id).first();
      assert(allowed || existingStaff,403,"COLLEGE_ACCESS_REQUIRED","Use your authorised college account.");
    }
    return {...identity,...member,email:identity.email,pilot:!!member.pilot};
  }
  const disabled = await db
    .prepare(
      "SELECT 1 FROM college_memberships WHERE user_id=? AND active=0 LIMIT 1",
    )
    .bind(identity.id)
    .first();
  assert(
    !disabled,
    403,
    "COLLEGE_ACCESS_REQUIRED",
    "Your college access is disabled. Contact the pilot operator.",
  );
  assert(!inviteRequired || !isPersonalGmail(identity.email),403,"COLLEGE_ACCESS_REQUIRED","Use the exact invited Google account.");
  const domain = identity.email.split("@")[1] || "";
  const invitation = await db
    .prepare(
      `SELECT c.id collegeId,c.name collegeName,c.pilot,COALESCE(i.year,0) year FROM colleges c LEFT JOIN invitations i ON i.college_id=c.id AND i.email=? AND (i.expires_at IS NULL OR i.expires_at>?) LEFT JOIN college_domains d ON d.college_id=c.id AND d.domain=? WHERE CASE WHEN ? = 1 THEN (i.email IS NOT NULL AND (d.domain IS NOT NULL OR NOT EXISTS(SELECT 1 FROM college_settings s WHERE s.college_id=c.id))) OR (d.domain IS NOT NULL AND EXISTS(SELECT 1 FROM admin_invites ai WHERE ai.college_id=c.id AND ai.email=? AND ai.state='pending' AND (ai.role<>'lead' OR ai.updated_at>?))) ELSE (i.email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM college_settings s WHERE s.college_id=c.id)) OR d.domain IS NOT NULL END ORDER BY c.id LIMIT 1`,
    )
    .bind(identity.email, new Date().toISOString(), domain, Number(inviteRequired), identity.email, new Date(Date.now()-7*86400000).toISOString())
    .first<{
      collegeId: string;
      collegeName: string;
      pilot: number;
      year: number;
    }>();
  const invited = invitation ?? (inviteRequired && allowAitRegistration && /^[^@\s]+$/.test(identity.email.split("@")[0]) &&
    identity.email.split("@").length === 2 && domain === "acharya.ac.in"
    ? await db.prepare(`SELECT c.id collegeId,c.name collegeName,c.pilot,0 year FROM colleges c
      JOIN college_domains d ON d.college_id=c.id AND d.domain=? WHERE c.id=?`)
      .bind(domain, "acharya-institute-of-technology")
      .first<{ collegeId: string; collegeName: string; pilot: number; year: number }>()
    : null);
  if (!invited)
    throw new HttpError(
      403,
      "COLLEGE_ACCESS_REQUIRED",
      inviteRequired ? "Use your AIT Google account or contact your college organiser about existing access." : "Ask the college organiser to configure your permitted account.",
    );
  if (inviteRequired) {
    const existing = await db.prepare("SELECT id FROM users WHERE lower(email)=?").bind(identity.email).first<{id:string}>();
    assert(!existing || existing.id === identity.id,403,"COLLEGE_ACCESS_REQUIRED","Contact your college organiser about your existing account.");
  }
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO users(id,email,name,created_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING`,
      )
      .bind(identity.id, identity.email, identity.name, now),
    db
      .prepare(
        `INSERT INTO college_memberships(college_id,user_id,year,active) SELECT ?,?,?,1 WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND lower(email)=?) ON CONFLICT(college_id,user_id) DO NOTHING`,
      )
      .bind(invited.collegeId, identity.id, invited.year,identity.id,identity.email),
  ]);
  // New members get no club assignment or lead role.
  return inviteRequired ? accountFor(db, identity, domainAlreadyChecked, true) : { ...identity, ...invited, pilot: !!invited.pilot };
}
export function safeReturnTo(path: string): string {
  try {
    const u = new URL(path, "https://campus.local");
    return u.origin === "https://campus.local" &&
      !/^\/(signin-with-chatgpt|signout-with-chatgpt|callback)/.test(u.pathname)
      ? u.pathname + u.search + u.hash
      : "/";
  } catch {
    return "/";
  }
}
