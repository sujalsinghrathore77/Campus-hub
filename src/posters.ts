import type { PosterAsset } from "./models";
const MAX_BYTES = 8 * 1024 * 1024;
export const POSTER_LIMIT_LABEL = "JPEG, PNG or WebP · up to 8 MB";
export function validatePosterFile(file: Pick<File, "type" | "size">) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Choose a JPEG, PNG or WebP image.");
  if (file.size === 0 || file.size > MAX_BYTES)
    throw new Error("Choose an image between 1 byte and 8 MB.");
}
function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("posters", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        new Error(
          "Poster storage is unavailable. Allow IndexedDB and try again.",
        ),
      );
    request.onblocked = () =>
      reject(
        new Error(
          "Poster storage is busy in another tab. Close that tab and retry.",
        ),
      );
  });
}
export class PosterStore {
  constructor(private databaseName = "campusevent.posters.v1") {}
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
          new Error("Could not save or load the poster. Please try again."),
        );
      };
      transaction.onabort = () => {
        db.close();
        reject(new Error("Poster storage was interrupted. Please try again."));
      };
    });
  }
  get(id: string) {
    return this.transact<PosterAsset | undefined>("readonly", (s) => s.get(id));
  }
  put(asset: PosterAsset) {
    return this.transact<IDBValidKey>("readwrite", (s) => s.put(asset));
  }
  async upload(file: File): Promise<PosterAsset> {
    validatePosterFile(file);
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const isPng = [137, 80, 78, 71, 13, 10, 26, 10].every(
      (v, i) => bytes[i] === v,
    );
    const isJpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const isWebp =
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (!(
      (file.type === "image/png" && isPng) ||
      (file.type === "image/jpeg" && isJpeg) ||
      (file.type === "image/webp" && isWebp)
    ))
      throw new Error(
        "This file is not a valid JPEG, PNG or WebP image. Its contents do not match the file type.",
      );
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error(
        "This file could not be decoded as an image. Choose a valid JPEG, PNG or WebP.",
      );
    }
    const { width, height } = bitmap;
    bitmap.close();
    if (!width || !height || width * height > 40_000_000)
      throw new Error("Choose an image with at most 40 million pixels.");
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
    if (!referencedIds().includes(id))
      await this.transact<undefined>("readwrite", (s) => s.delete(id));
  }
}
export const posters = new PosterStore();
