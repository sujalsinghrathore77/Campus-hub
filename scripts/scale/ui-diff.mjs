import fs from "node:fs/promises";
import jpeg from "jpeg-js";
import { encode } from "fast-png";
const dir = process.env.CAMPUS_EVIDENCE_DIR??"../scale-milestone";
await fs.mkdir(dir + "/diff", { recursive: true });
const result = [];
for (const name of ["home", "book", "slot", "volunteer"])
  for (const width of [358, 390]) {
    const a = jpeg.decode(
        await fs.readFile(`${dir}/${process.env.CAMPUS_BEFORE??"before"}/${name}-${width}.jpg`),
      ),
      b = jpeg.decode(await fs.readFile(`${dir}/after/${name}-${width}.jpg`));
    if (
      a.width !== width ||
      b.width !== width ||
      a.height !== 844 ||
      b.height !== 844
    )
      throw new Error(
        `Invalid viewport ${name} ${width}: ${a.width} / ${b.width}`,
      );
    let changed = 0,
      maxDelta = 0;
    const data = new Uint8Array(a.data.length);
    for (let i = 0; i < data.length; i += 4) {
      let delta = 0;
      for (let c = 0; c < 3; c++)
        delta = Math.max(delta, Math.abs(a.data[i + c] - b.data[i + c]));
      if (delta) changed++;
      maxDelta = Math.max(maxDelta, delta);
      data[i] = delta ? 255 : Math.round(a.data[i] * 0.15 + 217);
      data[i + 1] = delta ? 0 : Math.round(a.data[i + 1] * 0.15 + 217);
      data[i + 2] = delta ? 100 : Math.round(a.data[i + 2] * 0.15 + 217);
      data[i + 3] = 255;
    }
    await fs.writeFile(
      `${dir}/diff/${name}-${width}.png`,
      encode({ width, height: 844, data, channels: 4 }),
    );
    result.push({
      screen: name,
      width,
      height: 844,
      changedPixels: changed,
      totalPixels: width * 844,
      maxChannelDelta: maxDelta,
    });
  }
await fs.writeFile(dir + "/ui-freeze.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
