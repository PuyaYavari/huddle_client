// Draws the app's icons as PNGs (client 0004): a rounded square with a white "H" (two people
// side by side joined by a bar), in blue (normal), orange (something waits for you) and grey
// (offline). Run: node scripts/make-icons.mjs. No dependencies: a tiny PNG writer with zlib.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) {
    c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Coverage of the shape at (x, y) in a unit square, with 4x4 supersampling for smooth edges. */
function icon(size, color) {
  const [cr, cg, cb] = hex(color);
  const inRounded = (u, v) => {
    const r = 0.22, m = 0.04;
    const cx = Math.min(Math.max(u, m + r), 1 - m - r), cy = Math.min(Math.max(v, m + r), 1 - m - r);
    return (u - cx) ** 2 + (v - cy) ** 2 <= r * r && u >= m && u <= 1 - m && v >= m && v <= 1 - m;
  };
  const inH = (u, v) => {
    const head = (hx) => (u - hx) ** 2 + (v - 0.3) ** 2 <= 0.075 ** 2;
    const leg = (hx) => Math.abs(u - hx) <= 0.07 && v >= 0.4 && v <= 0.8;
    const bar = u >= 0.3 && u <= 0.7 && Math.abs(v - 0.56) <= 0.055;
    return head(0.3) || head(0.7) || leg(0.3) || leg(0.7) || bar;
  };
  return png(size, (x, y) => {
    let bg = 0, fg = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const u = (x - 0.5 + (i + 0.5) / 4) / size, v = (y - 0.5 + (j + 0.5) / 4) / size;
      if (inRounded(u, v)) { bg++; if (inH(u, v)) fg++; }
    }
    const a = bg / 16, f = bg ? fg / bg : 0;
    return [Math.round(cr + (255 - cr) * f), Math.round(cg + (255 - cg) * f), Math.round(cb + (255 - cb) * f), Math.round(a * 255)];
  });
}

writeFileSync("resources/icon.png", icon(256, "#2563eb"));
writeFileSync("resources/tray.png", icon(32, "#2563eb"));
writeFileSync("resources/tray-attention.png", icon(32, "#ea580c"));
writeFileSync("resources/tray-offline.png", icon(32, "#6b7280"));
console.log("icons written to resources/");
