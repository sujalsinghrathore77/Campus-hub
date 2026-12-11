import {demoPrefix} from "../../config/staticDemo";
import { sharedMode, request } from "../shared/runtime";
import type { PosterAsset } from "../../data/models";
import { appError } from "../../lib/errors";
const MAX_BYTES = 8 * 1024 * 1024;
export const POSTER_LIMIT_LABEL = "JPEG, PNG or WebP · up to 8 MB";
export function validatePosterFile(file: Pick<File, "type" | "size">) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw appError(
      "VALIDATION",
      "Choose a JPEG, PNG or WebP image.",
      "posters",
      "validatePosterFile",
    );
  if (file.size === 0 || file.size > MAX_BYTES)
    throw appError(
      "VALIDATION",
      "Choose an image between 1 byte and 8 MB.",
      "posters",
      "validatePosterFile",
    );
}
function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(name, 1);
    } catch {
      reject(
        appError(
          "STORAGE_READ",
          "Poster storage is unavailable. Allow IndexedDB and retry.",
          "posters",
          "open",
        ),
      );
      return;
    }
    let blocked = false;
    request.onupgradeneeded = () =>
      request.result.createObjectStore("posters", { keyPath: "id" });
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      }
    };
    request.onerror = () =>
      reject(
        appError(
          "STORAGE_READ",
          "Poster storage is unavailable. Allow IndexedDB and try again.",
          "posters",
          "open",
        ),
      );
    request.onblocked = () => {
      blocked = true;
      reject(
        appError(
          "STORAGE_READ",
          "Poster storage is busy in another tab. Close that tab and retry.",
          "posters",
          "open",
        ),
      );
    };
  });
}
export class PosterStore {
  constructor(private databaseName = demoPrefix+"campusevent.posters.v1") {}
  private async transact<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await openDatabase(this.databaseName);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("posters", mode);
      const request = action(transaction.objectStore("posters"));
      let value: T;
      request.onsuccess = () => {
        value = request.result;
      };
      transaction.oncomplete = () => {
        db.close();
        resolve(value);
      };
      transaction.onerror = () => {
        db.close();
        reject(
          appError(
            "STORAGE_WRITE",
            "Could not save or load the poster. Please try again.",
            "posters",
            "transaction",
          ),
        );
      };
      transaction.onabort = () => {
        db.close();
        reject(
          appError(
            "STORAGE_WRITE",
            "Poster storage was interrupted. Please try again.",
            "posters",
            "transaction",
          ),
        );
      };
    });
  }
  async get(id: string) {
    if (sharedMode) {
      const response = await fetch(`/api/assets/${encodeURIComponent(id)}`);
      if (!response.ok)
        throw new Error("Poster unavailable. Sign in and refresh to retry.");
      return { id, blob: await response.blob() } as PosterAsset;
    }
    const asset = await this.transact<PosterAsset | undefined>(
      "readonly",
      (s) => s.get(id),
    );
    if (
      asset &&
      (!(asset.blob instanceof Blob) ||
        asset.id !== id ||
        !Number.isFinite(asset.width) ||
        !Number.isFinite(asset.height) ||
        asset.width <= 0 ||
        asset.height <= 0 ||
        typeof asset.name !== "string" ||
        typeof asset.mime !== "string")
    )
      throw appError(
        "STORAGE_CORRUPT",
        "This saved poster could not be read. Its original data was preserved; you can replace the poster.",
        "posters",
        "get",
      );
    return asset;
  }
  put(asset: PosterAsset) {
    return this.transact<IDBValidKey>("readwrite", (s) => s.put(asset));
  }
  async upload(file: File, eventId?: string): Promise<PosterAsset> {
    if (sharedMode) {
      validatePosterFile(file);
      if (!eventId)
        throw new Error("Save an event before uploading its poster.");
      const data = new FormData();
      data.set("eventId", eventId);
      data.set("file", file);
      return {
        ...(await request<Omit<PosterAsset, "blob">>("/api/assets", data)),
        blob: file,
      };
    }
    validatePosterFile(file);
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const isPng = [137, 80, 78, 71, 13, 10, 26, 10].every(
      (v, i) => bytes[i] === v,
    );
    const isJpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const isWebp =
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (
      !(
        (file.type === "image/png" && isPng) ||
        (file.type === "image/jpeg" && isJpeg) ||
        (file.type === "image/webp" && isWebp)
      )
    )
      throw appError(
        "VALIDATION",
        "This file is not a valid JPEG, PNG or WebP image. Its contents do not match the file type.",
        "posters",
        "upload",
      );
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw appError(
        "VALIDATION",
        "This file could not be decoded as an image. Choose a valid JPEG, PNG or WebP.",
        "posters",
        "upload",
      );
    }
    const { width, height } = bitmap;
    bitmap.close();
    if (!width || !height || width * height > 40_000_000)
      throw appError(
        "VALIDATION",
        "Choose an image with at most 40 million pixels.",
        "posters",
        "upload",
      );
    const asset: PosterAsset = {
      id: crypto.randomUUID(),
      blob: file,
      name: file.name,
      mime: file.type,
      width,
      height,
      createdAt: new Date().toISOString(),
    };
    await this.put(asset);
    return asset;
  }
  async removeIfUnreferenced(
    id: string,
    referencedIds: () => Array<string | null>,
  ) {
    if (sharedMode) {
      if (!referencedIds().includes(id))
        await request(`/api/assets/${encodeURIComponent(id)}`, {});
      return;
    }
    if (!referencedIds().includes(id))
      await this.transact<undefined>("readwrite", (s) => s.delete(id));
  }
}
export const posters = new PosterStore();
