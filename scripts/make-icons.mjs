// Draws the app's icons as PNGs (client 0004): a rounded square with a hub and its team (the
// host in the middle, white, joined by lines to three lighter developer dots), in blue (normal),
// orange (something waits for you) and grey (offline). Chosen by Alice on 2026-12-30 over speech
// bubbles, a huddle ring and a plain H (the first icon, two figures joined into an H, read badly).
// Run: node scripts/make-icons.mjs. No dependencies: a tiny PNG writer with zlib.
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

/** The icon at (x, y): 4x4 supersampling per pixel for smooth edges. Shapes in a unit square. */
function icon(size, color) {
  const base = hex(color);
  const tint = base.map((c) => Math.round(c + (255 - c) * 0.7)); // the developer dots
  const white = [255, 255, 255];
  const inRounded = (u, v) => {
    const r = 0.22, m = 0.04;
    const cx = Math.min(Math.max(u, m + r), 1 - m - r), cy = Math.min(Math.max(v, m + r), 1 - m - r);
    return (u - cx) ** 2 + (v - cy) ** 2 <= r * r && u >= m && u <= 1 - m && v >= m && v <= 1 - m;
  };
  const disc = (u, v, x, y, r) => (u - x) ** 2 + (v - y) ** 2 <= r * r;
  // Distance from (u, v) to the segment (x1, y1)-(x2, y2): a line with round ends.
  const line = (u, v, x1, y1, x2, y2, w) => {
    const dx = x2 - x1, dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((u - x1) * dx + (v - y1) * dy) / (dx * dx + dy * dy)));
    return (u - x1 - t * dx) ** 2 + (v - y1 - t * dy) ** 2 <= (w / 2) ** 2;
  };
  const team = [[0.5, 0.2], [0.78, 0.68], [0.22, 0.68]];
  const colorAt = (u, v) => {
    if (!inRounded(u, v)) return null;
    if (disc(u, v, 0.5, 0.5, 0.14)) return white;
    if (team.some(([x, y]) => disc(u, v, x, y, 0.09))) return tint;
    if (team.some(([x, y]) => line(u, v, 0.5, 0.5, x, y, 0.06))) return white;
    return base;
  };
  return png(size, (x, y) => {
    let n = 0;
    const sum = [0, 0, 0];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const c = colorAt((x - 0.5 + (i + 0.5) / 4) / size, (y - 0.5 + (j + 0.5) / 4) / size);
      if (c) { n++; sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2]; }
    }
    return n ? [...sum.map((v) => Math.round(v / n)), Math.round((n / 16) * 255)] : [0, 0, 0, 0];
  });
}

writeFileSync("resources/icon.png", icon(256, "#2563eb"));
writeFileSync("resources/tray.png", icon(32, "#2563eb"));
writeFileSync("resources/tray-attention.png", icon(32, "#ea580c"));
writeFileSync("resources/tray-offline.png", icon(32, "#6b7280"));
// The phone app's home-screen icons (client 0007).
writeFileSync("src/mobile/public/icon-192.png", icon(192, "#2563eb"));
writeFileSync("src/mobile/public/icon-512.png", icon(512, "#2563eb"));
console.log("icons written to resources/ and src/mobile/public/");
