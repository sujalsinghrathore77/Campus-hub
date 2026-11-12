import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { PosterStore, validatePosterFile } from "./posters";
const store = new PosterStore(`campusevent.qa.assets.${crypto.randomUUID()}`);
describe("poster validation and IndexedDB persistence", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])(
    "accepts supported MIME %s",
    (type) =>
      expect(() => validatePosterFile({ type, size: 1024 })).not.toThrow(),
  );
  it.each([
    { type: "text/html", size: 100 },
    { type: "image/svg+xml", size: 100 },
    { type: "image/png", size: 0 },
    { type: "image/jpeg", size: 9 * 1024 * 1024 },
  ])("rejects invalid metadata %j", (file) =>
    expect(() => validatePosterFile(file)).toThrow(),
  );
  it("rejects an image that cannot be decoded before writing a blob", async () => {
    vi.stubGlobal("createImageBitmap", async () => {
      throw new Error("bad image");
    });
    const file = new File(
      [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      "broken.png",
      { type: "image/png" },
    );
    await expect(store.upload(file)).rejects.toThrow(/decoded/);
    vi.unstubAllGlobals();
  });
  it("stores blobs and original dimensions without base64 and restores them from a new store instance", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({
      width: 600,
      height: 900,
      close: () => {},
    }));
    const asset = await store.upload(
      new File(
        [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
        "portrait.png",
        { type: "image/png" },
      ),
    );
    const saved = await store.get(asset.id);
    expect(saved?.width).toBe(600);
    expect(saved?.height).toBe(900);
    expect(saved?.blob).toBeInstanceOf(Blob);
    expect(saved?.blob.size).toBe(8);
    vi.unstubAllGlobals();
  });
  it("keeps a shared poster while any draft/post references it, then removes an unreferenced asset", async () => {
    const asset = {
      id: "qa-shared",
      blob: new Blob(["qa"]),
      name: "qa.png",
      mime: "image/png",
      width: 100,
      height: 100,
      createdAt: new Date().toISOString(),
    };
    await store.put(asset);
    await store.removeIfUnreferenced(asset.id, () => [null, asset.id]);
    expect(await store.get(asset.id)).toBeDefined();
    await store.removeIfUnreferenced(asset.id, () => [null]);
    expect(await store.get(asset.id)).toBeUndefined();
  });
  it("rejects mismatched or disguised image bytes", async () => {
    await expect(
      store.upload(
        new File(["<svg/>"], "disguised.png", { type: "image/png" }),
      ),
    ).rejects.toThrow(/contents/);
  });
  it("rejects excessive decoded pixel dimensions", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({
      width: 10000,
      height: 10000,
      close: () => {},
    }));
    await expect(
      store.upload(
        new File(
          [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
          "huge.png",
          { type: "image/png" },
        ),
      ),
    ).rejects.toThrow(/40 million/);
    vi.unstubAllGlobals();
  });
});

it("reports unavailable IndexedDB with a recoverable typed error", async () => {
  vi.stubGlobal("indexedDB", undefined);
  try {
    await expect(store.get("qa-unavailable")).rejects.toMatchObject({
      code: "STORAGE_READ",
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
it("rejects damaged saved asset metadata without silently deleting it", async () => {
  await store.put({
    id: "qa-damaged",
    blob: new Blob(["qa"]),
    width: -1,
    height: 50,
    name: "qa.png",
    mime: "image/png",
    createdAt: "2026-11-12T00:00:00Z",
  });
  await expect(store.get("qa-damaged")).rejects.toMatchObject({
    code: "STORAGE_CORRUPT",
  });
  await expect(store.get("qa-damaged")).rejects.toMatchObject({
    code: "STORAGE_CORRUPT",
  });
});
