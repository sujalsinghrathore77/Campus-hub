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
export async function accountFor(
  db: Database,
  identity: Identity,
  domainAlreadyChecked = false,
): Promise<Account> {
  assert(!await db.prepare("SELECT 1 FROM account_deletions WHERE user_id=?").bind(identity.id).first(),403,"ACCOUNT_DELETED","This account has been deleted. Contact your college organiser if you need help.");
  const member = await db
    .prepare(
      `SELECT c.id collegeId,c.name collegeName,c.pilot,m.year FROM college_memberships m JOIN colleges c ON c.id=m.college_id WHERE m.user_id=? AND m.active=1 ORDER BY c.id LIMIT 1`,
    )
    .bind(identity.id)
    .first<{
      collegeId: string;
      collegeName: string;
      pilot: number;
      year: number;
    }>();
  if(member){
    const configured=await db.prepare('SELECT 1 FROM college_settings WHERE college_id=?').bind(member.collegeId).first();
    if(configured && !domainAlreadyChecked)assert(await db.prepare('SELECT 1 FROM college_domains WHERE college_id=? AND domain=?').bind(member.collegeId,identity.email.split('@')[1]??'').first(),403,'COLLEGE_ACCESS_REQUIRED','Use your college email. Other accounts cannot sign in.');
    return {...identity,...member,pilot:!!member.pilot};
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
  const domain = identity.email.split("@")[1] || "";
  const invited = await db
    .prepare(
      `SELECT c.id collegeId,c.name collegeName,c.pilot,COALESCE(i.year,0) year FROM colleges c LEFT JOIN invitations i ON i.college_id=c.id AND i.email=? AND (i.expires_at IS NULL OR i.expires_at>?) LEFT JOIN college_domains d ON d.college_id=c.id AND d.domain=? WHERE (i.email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM college_settings s WHERE s.college_id=c.id)) OR d.domain IS NOT NULL ORDER BY c.id LIMIT 1`,
    )
    .bind(identity.email, new Date().toISOString(), domain)
    .first<{
      collegeId: string;
      collegeName: string;
      pilot: number;
      year: number;
    }>();
  if (!invited)
    throw new HttpError(
      403,
      "COLLEGE_ACCESS_REQUIRED",
      "This shared pilot is invitation-only. Ask the college organiser to configure your permitted account; your local demo data remains separate.",
    );
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO users(id,email,name,created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name`,
      )
      .bind(identity.id, identity.email, identity.name, now),
    db
      .prepare(
        `INSERT INTO college_memberships(college_id,user_id,year,active) VALUES(?,?,?,1) ON CONFLICT(college_id,user_id) DO NOTHING`,
      )
      .bind(invited.collegeId, identity.id, invited.year),
  ]);
  // New members get no club assignment or lead role.
  return { ...identity, ...invited, pilot: !!invited.pilot };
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
