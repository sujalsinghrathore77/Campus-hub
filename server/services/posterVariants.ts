import { decode, encode, convertIndexedToRgb } from "fast-png";
import jpeg from "jpeg-js";
import { decode as webp } from "@stacksjs/ts-webp";
/** Bounded source was validated before entry. Preserve aspect ratio and transparency. */
export function posterVariants(bytes: Uint8Array, mime: string) {
  let image =
    mime === "image/png"
      ? decode(bytes)
      : mime === "image/jpeg"
        ? jpeg.decode(bytes, {
            useTArray: true,
            tolerantDecoding: false,
            maxResolutionInMP: 4,
            maxMemoryUsageInMB: 40,
          })
        : webp(bytes);
  if ("palette" in image && image.palette) {
    const decoded = image as ReturnType<typeof decode>,
      data = convertIndexedToRgb(decoded);
    image = {
      ...decoded,
      data,
      channels: data.length / (decoded.width * decoded.height),
      depth: 8,
    };
  }
  if ("depth" in image && image.depth < 8) {
    const depth = image.depth,
      stride = Math.ceil((image.width * depth) / 8),
      unpacked = new Uint8Array(image.width * image.height);
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++)
        unpacked[y * image.width + x] =
          (((Number(image.data[y * stride + Math.floor((x * depth) / 8)]) >>
            (8 - depth - ((x * depth) % 8))) &
            ((1 << depth) - 1)) *
            255) /
          ((1 << depth) - 1);
    image = { ...image, data: unpacked, depth: 8 };
  }
  const sample = (i: number) =>
    Math.round(Number(image.data[i]) / ("depth" in image && image.depth === 16 ? 257 : 1));
  const rgba = new Uint8Array(image.width * image.height * 4),
    channels = image.data.length / (image.width * image.height);
  for (let i = 0; i < image.width * image.height; i++) {
    rgba[i * 4] = sample(i * channels);
    rgba[i * 4 + 1] = sample(i * channels + (channels < 3 ? 0 : 1));
    rgba[i * 4 + 2] = sample(i * channels + (channels < 3 ? 0 : 2));
    rgba[i * 4 + 3] =
      channels === 2
        ? sample(i * channels + 1)
        : channels === 4
          ? sample(i * channels + 3)
          : 255;
  }
  return [320, 768].map((max) => {
    const width = Math.min(max, image.width),
      height = Math.max(1, Math.round((image.height * width) / image.width)),
      data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const sx = Math.min(
            image.width - 1,
            Math.floor(((x + 0.5) * image.width) / width),
          ),
          sy = Math.min(
            image.height - 1,
            Math.floor(((y + 0.5) * image.height) / height),
          );
        data.set(
          rgba.subarray(
            (sy * image.width + sx) * 4,
            (sy * image.width + sx) * 4 + 4,
          ),
          (y * width + x) * 4,
        );
      }
    return {
      variant: max,
      width,
      height,
      mime: "image/png",
      bytes: encode({ width, height, data, channels: 4 }),
    };
  });
}
