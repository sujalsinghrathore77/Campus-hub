import {demoPrefix} from "../../config/staticDemo";
import { ApiError, sharedMode, request } from "../shared/runtime";
import type { EventPost, PosterAsset } from "../../data/models";
import { appError } from "../../lib/errors";
const MAX_BYTES = 8 * 1024 * 1024;
export const POSTER_LIMIT_LABEL = "JPEG, PNG or WebP · up to 8 MB";
export const SHARED_POSTER_LIMIT_LABEL = "JPEG, PNG or WebP · stored up to 8 MB and 4 megapixels";
type Attachment = {revision:number;alt:string};
type SharedPoster = PosterAsset & {event?:EventPost};
const uploadKeys = new WeakMap<File, Map<string,string>>();
const preparedFiles = new WeakMap<File, Promise<File>>();
async function prepareSharedPoster(file: File) {
  if (!file.size || file.size>24*1024*1024) throw Error("Choose a JPEG, PNG or WebP file up to 24 MB for resizing.");
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const mime = [137,80,78,71,13,10,26,10].every((value,i)=>header[i]===value) ? "image/png"
    : header[0]===255 && header[1]===216 && header[2]===255 ? "image/jpeg"
    : String.fromCharCode(...header.slice(0,4))==="RIFF" && String.fromCharCode(...header.slice(8,12))==="WEBP" ? "image/webp" : "";
  if (!mime) throw Error("Choose a valid JPEG, PNG or WebP poster. Export HEIC photos as JPEG first.");
  const bitmap=await createImageBitmap(file).catch(()=>{throw Error("This image could not be opened. Export it again as a JPEG, PNG or WebP.");});
  try {
    if (file.size<=MAX_BYTES && bitmap.width*bitmap.height<=4_000_000)
      return file.type===mime ? file : new File([file],file.name,{type:mime});
    const canvas=document.createElement("canvas");
    const context=canvas.getContext("2d");
    if (!context) throw Error("This browser could not resize the poster.");
    let scale=Math.min(1,Math.sqrt(3_800_000/(bitmap.width*bitmap.height)));
    for(let attempt=0;attempt<4;attempt++,scale*=0.7) {
      canvas.width=Math.max(1,Math.floor(bitmap.width*scale));
      canvas.height=Math.max(1,Math.floor(bitmap.height*scale));
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const image=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,mime,0.86));
      if (image && image.size<=MAX_BYTES) return new File([image],file.name,{type:image.type});
    }
    throw Error("This poster could not fit within 8 MB. Choose a smaller image.");
  } finally { bitmap.close(); }
}
function uploadShared(file: File,eventId: string,onProgress?: (percent: number) => void, attachment?:Attachment) {
  let keys = uploadKeys.get(file);
  if (!keys) uploadKeys.set(file,keys=new Map());
  const intent=JSON.stringify([eventId,attachment]);
  const key = keys.get(intent) ?? crypto.randomUUID();
  keys.set(intent,key);
  const form = new FormData();
  form.set("eventId",eventId);
  form.set("file",file);
  if (attachment) {
    form.set("revision",String(attachment.revision));
    form.set("alt",attachment.alt);
  }
  return new Promise<Omit<SharedPoster,"blob">>((resolve,reject)=>{
    const upload = new XMLHttpRequest();
    upload.open("POST","/api/assets");
    upload.responseType="json";
    upload.timeout=45_000;
    upload.setRequestHeader("X-CampusEvent-CSRF","same-origin");
    upload.setRequestHeader("Idempotency-Key",key);
    upload.upload.onprogress = e => { if (e.lengthComputable) onProgress?.(Math.round(e.loaded/e.total*100)); };
    upload.onload = () => {
      if (upload.status>=200 && upload.status<300 && upload.response?.id) return resolve(upload.response);
      const error = upload.response?.error;
      reject(new ApiError(error?.message ?? "The poster could not be uploaded. Try again.",upload.status,
        error?.code ?? "UPLOAD",upload.getResponseHeader("X-Request-ID") ?? ""));
    };
    upload.ontimeout = upload.onerror = () => reject(Error("The upload was interrupted. Try the same file again."));
    upload.send(form);
  });
}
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
  async upload(file: File, eventId?: string, onProgress?: (percent: number) => void, attachment?:Attachment): Promise<SharedPoster> {
    if (sharedMode) {
      if (!eventId)
        throw new Error("Save an event before uploading its poster.");
      let prepared=preparedFiles.get(file);
      if (!prepared) {
        prepared=prepareSharedPoster(file).catch(error=>{preparedFiles.delete(file);throw error;});
        preparedFiles.set(file,prepared);
      }
      const ready=await prepared;
      return {
        ...(await uploadShared(ready,eventId,onProgress,attachment)),
        blob: ready,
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
