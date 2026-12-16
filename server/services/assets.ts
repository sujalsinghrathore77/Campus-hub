import {loadScope} from '../data/targeted/scope';
import { posterVariants } from "./posterVariants";
import { commit, priorMutation } from "../db/snapshot";
import { decode as decodePng } from "fast-png";
import {
  decode as decodeWebp,
  parseRiff,
  getWebpInfo,
} from "@stacksjs/ts-webp";
import jpeg from "jpeg-js";
import type { Account, Bucket, Database } from "../types";
import { HttpError, assert } from "../http/errors";
const MAX_BYTES = 8 * 1024 * 1024,
  MAX_PIXELS = 4_000_000;
export function validateImage(
  bytes: Uint8Array,
  mime: string,
): { width: number; height: number } {
  assert(
    bytes.length > 0 && bytes.length <= MAX_BYTES,
    400,
    "UPLOAD_SIZE",
    "Choose a JPEG, PNG or WebP image up to 8 MB.",
  );
  let image: { width: number; height: number };
  try {
    if (mime === "image/png") {
      assert(
        [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) &&
          bytes.length > 24,
        400,
        "IMAGE_TYPE",
        "Image contents do not match PNG.",
      );
      const header = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      const width = header.getUint32(16),
        height = header.getUint32(20);
      assert(
        width * height <= MAX_PIXELS,
        400,
        "IMAGE_DIMENSIONS",
        "Shared posters support up to 4 million pixels.",
      );
      image = decodePng(bytes, { checkCrc: true });
    } else if (mime === "image/jpeg") {
      assert(
        bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
        400,
        "IMAGE_TYPE",
        "Image contents do not match JPEG.",
      );
      image = jpeg.decode(bytes, {
        useTArray: true,
        tolerantDecoding: false,
        maxResolutionInMP: 4,
        maxMemoryUsageInMB: 40,
      });
    } else if (mime === "image/webp") {
      const info = getWebpInfo(parseRiff(bytes));
      assert(
        !info.hasAnimation,
        400,
        "IMAGE_TYPE",
        "Choose a still WebP image.",
      );
      assert(
        info.width * info.height <= MAX_PIXELS,
        400,
        "IMAGE_DIMENSIONS",
        "Shared posters support up to 4 million pixels.",
      );
      image = decodeWebp(bytes);
    } else
      throw new HttpError(
        400,
        "IMAGE_TYPE",
        "Choose a JPEG, PNG or WebP image.",
      );
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(
      400,
      "IMAGE_DECODE",
      "This image could not be decoded. Choose a valid JPEG, PNG or WebP.",
    );
  }
  assert(
    image.width > 0 &&
      image.height > 0 &&
      image.width * image.height <= MAX_PIXELS,
    400,
    "IMAGE_DIMENSIONS",
    "Shared posters support up to 4 million pixels.",
  );
  return { width: image.width, height: image.height };
}
export async function uploadAsset(
  db: Database,
  bucket: Bucket,
  account: Account,
  eventId: string,
  file: File,
  requestId: string,
) {
  const allowed = await db
    .prepare(
      "SELECT 1 FROM events e JOIN club_memberships m ON m.college_id=e.college_id AND m.club_id=e.club_id AND m.user_id=? AND m.role='lead' WHERE e.college_id=? AND e.id=? AND e.status IN ('draft','published')",
    )
    .bind(account.id, account.collegeId, eventId)
    .first();
  assert(
    allowed,
    403,
    "PERMISSION",
    "Only an assigned lead can upload a poster for this club.",
  );
  assert(
    file.size <= MAX_BYTES,
    400,
    "UPLOAD_SIZE",
    "Choose an image up to 8 MB.",
  );
  const bytes = new Uint8Array(await file.arrayBuffer()),
    size = validateImage(bytes, file.type);
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
  const fingerprint = JSON.stringify([
    "uploadAsset",
    eventId,
    file.type,
    digest,
  ]);
  const id = crypto.randomUUID();
  let key = "";
  const variantKeys: string[] = [];
  const variants = posterVariants(bytes, file.type);
  let committed = false;
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const previous = await priorMutation(db, account, requestId, fingerprint);
      if (previous) return previous.result;
      const snapshot = await loadScope(db,account,{eventId}),
        event = snapshot.state.events.find((e) => e.id === eventId);
      assert(
        event &&
          ["draft", "published"].includes(event.details.status) &&
          snapshot.directory.memberships.some(
            (m) =>
              m.clubId === event.details.clubId &&
              m.userId === account.id &&
              m.role === "lead",
          ),
        403,
        "PERMISSION",
        "Only an assigned lead can upload a poster for this club.",
      );
      const recent = await db
        .prepare(
          "SELECT COUNT(*) total FROM poster_assets WHERE college_id=? AND user_id=? AND created_at>?",
        )
        .bind(
          account.collegeId,
          account.id,
          new Date(Date.now() - 3600000).toISOString(),
        )
        .first<{ total: number }>();
      assert(
        Number(recent?.total || 0) < 20,
        429,
        "UPLOAD_LIMIT",
        "Please wait before uploading more posters.",
      );
      key = `${account.collegeId}/${event.details.clubId}/${id}`;
      await bucket.put(key, bytes, {
        httpMetadata: { contentType: file.type },
      });
      for (const v of variants) {
        const vk = key + "/w" + v.variant;
        await bucket.put(vk, v.bytes, {
          httpMetadata: { contentType: v.mime },
        });
        if (!variantKeys.includes(vk)) variantKeys.push(vk);
      }
      const result = {
        id,
        mime: file.type,
        ...size,
        name: "Event poster",
        createdAt: new Date().toISOString(),
      };
      try {
        await commit(
          db,
          snapshot,
          account,
          requestId,
          fingerprint,
          result,
          [
            db
              .prepare(
                "INSERT INTO poster_assets(college_id,id,club_id,user_id,object_key,mime,width,height,size,created_at,status) VALUES(?,?,?,?,?,?,?,?,?,?,'uploaded')",
              )
              .bind(
                account.collegeId,
                id,
                event.details.clubId,
                account.id,
                key,
                file.type,
                size.width,
                size.height,
                bytes.length,
                result.createdAt,
              ),
            ...variants.map((v) =>
              db
                .prepare("INSERT INTO poster_variants VALUES(?,?,?,?,?,?,?,?)")
                .bind(
                  account.collegeId,
                  id,
                  v.variant,
                  key + "/w" + v.variant,
                  v.mime,
                  v.width,
                  v.height,
                  v.bytes.length,
                ),
            ),
          ],
          "uploadAsset",
        );
        committed = true;
        return result;
      } catch (e) {
        if (
          e instanceof Error &&
          /REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(
            e.message,
          )
        )
          continue;
        throw e;
      }
    }
    throw new HttpError(
      409,
      "RETRY_CONFLICT",
      "Another change interrupted this upload. Retry with the same request ID.",
    );
  } finally {
    if (!committed && key) {
      await bucket.delete(key).catch(() => {});
      for (const vk of variantKeys) await bucket.delete(vk).catch(() => {});
    }
  }
}
export async function readAsset(
  db: Database,
  bucket: Bucket,
  account: Account,
  id: string,
  variant?: number,
) {
  const asset = await db
    .prepare(
      "SELECT * FROM poster_assets WHERE college_id=? AND id=? AND status='uploaded'",
    )
    .bind(account.collegeId, id)
    .first<{ club_id: string; object_key: string; mime: string }>();
  assert(asset, 404, "ASSET_NOT_FOUND", "Poster unavailable.");
  const lead = await db
    .prepare(
      "SELECT 1 yes FROM club_memberships WHERE college_id=? AND club_id=? AND user_id=? AND role='lead'",
    )
    .bind(account.collegeId, asset.club_id, account.id)
    .first();
  const visible = await db
    .prepare(
      "SELECT 1 yes FROM events e WHERE NOT EXISTS(SELECT 1 FROM admin_club_state ac WHERE ac.college_id=e.college_id AND ac.club_id=e.club_id AND ac.state IN ('archived','suspended')) AND e.college_id=? AND json_extract(e.data,'$.details.posterId')=? AND (e.status='published' OR EXISTS(SELECT 1 FROM registrations r WHERE r.college_id=e.college_id AND r.event_id=e.id AND r.user_id=? AND r.status!='cancelled')) LIMIT 1",
    )
    .bind(account.collegeId, id, account.id)
    .first();
  assert(lead || visible, 404, "ASSET_NOT_FOUND", "Poster unavailable.");
  const selected = variant
    ? await db
        .prepare(
          "SELECT object_key,mime FROM poster_variants WHERE college_id=? AND asset_id=? AND variant=?",
        )
        .bind(account.collegeId, id, variant)
        .first<{ object_key: string; mime: string }>()
    : null;
  assert(
    !variant || selected,
    404,
    "ASSET_NOT_FOUND",
    "Poster variant unavailable.",
  );
  const object = await bucket.get(selected?.object_key ?? asset.object_key);
  assert(object, 404, "ASSET_NOT_FOUND", "Poster unavailable.");
  return new Response(await object.arrayBuffer(), {
    headers: {
      "Content-Type": selected?.mime ?? asset.mime,
      "Cache-Control": "private, max-age=86400, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
/** Removal retires metadata only. Retention/cleanup is an explicit operator procedure, never a request-side orphan sweep. */
export async function retireAsset(
  db: Database,
  account: Account,
  id: string,
  requestId: string,
) {
  const fingerprint = JSON.stringify(["retireAsset", id]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const previous = await priorMutation(db, account, requestId, fingerprint);
    if (previous) return previous.result;
    const asset = await db
      .prepare("SELECT club_id FROM poster_assets WHERE college_id=? AND id=?")
      .bind(account.collegeId, id)
      .first<{ club_id: string }>();
    const snapshot=await loadScope(db,account,{clubId:asset?.club_id});
    const referenced=await db.prepare("SELECT id FROM events WHERE college_id=? AND json_extract(data,'$.details.posterId')=? LIMIT 1").bind(account.collegeId,id).first();
    assert(
      asset &&
        snapshot.directory.memberships.some(
          (m) =>
            m.clubId === asset.club_id &&
            m.userId === account.id &&
            m.role === "lead",
        ),
      403,
      "PERMISSION",
      "Only an assigned lead can remove this asset.",
    );
    assert(
      !referenced,
      409,
      "ASSET_REFERENCED",
      "This poster is still used by a post or draft.",
    );
    try {
      await commit(
        db,
        snapshot,
        account,
        requestId,
        fingerprint,
        { retired: true },
        [
          db
            .prepare(
              "UPDATE poster_assets SET status='retired' WHERE college_id=? AND id=?",
            )
            .bind(account.collegeId, id),
        ],
        "retireAsset",
      );
      return { retired: true };
    } catch (e) {
      if (
        e instanceof Error &&
        /REVISION_CONFLICT|UNIQUE constraint failed: mutations/.test(e.message)
      )
        continue;
      throw e;
    }
  }
  throw new HttpError(
    409,
    "RETRY_CONFLICT",
    "Another change interrupted cleanup. Retry.",
  );
}
