// Generates Euaggelion PWA icons as raw PNGs (no external deps).
// Design: dark navy background, gold ring, geometric gold "E" monogram.
const zlib = require("zlib");
const fs = require("fs");
const path = require("path");

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function png(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

// Signed distance helpers, in unit space (0..1)
function insideE(x, y) {
  // Geometric E built from 4 bars, centered box 0.26..0.74 x 0.24..0.76
  const L = 0.27, R = 0.73, T = 0.25, B = 0.75;
  const stemW = 0.09;
  const barH = 0.095;
  const midY = 0.485;
  const inStem = x >= L && x <= L + stemW && y >= T && y <= B;
  const inTop = x >= L && x <= R && y >= T && y <= T + barH;
  const inMid = x >= L && x <= R - 0.06 && y >= midY && y <= midY + barH;
  const inBot = x >= L && x <= R && y >= B - barH && y <= B;
  return inStem || inTop || inMid || inBot;
}

function insideRing(x, y, rOuter, rInner, cx = 0.5, cy = 0.5) {
  const dx = x - cx, dy = y - cy;
  const d = Math.sqrt(dx * dx + dy * dy);
  return d <= rOuter && d >= rInner;
}

function render(size, { maskable = false } = {}) {
  const SS = 3; // supersample
  const W = size * SS;
  const rgba = Buffer.alloc(W * W * 4);
  const pad = maskable ? 0.10 : 0.0; // maskable keeps content within inner 80%
  const scale = maskable ? 0.78 : 0.94;
  const cx = 0.5, cy = 0.5;
  const rOuter = 0.47 * scale, rInner = 0.435 * scale;
  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      const x = (px + 0.5) / W, y = (py + 0.5) / W;
      // background: dark navy with subtle gold radial glow at top
      const glow = Math.max(0, 1 - Math.hypot(x - 0.8, y + 0.1) / 1.1);
      let r = 5 + glow * 26, g = 7 + glow * 20, b = 13 + glow * 8;
      let a = 255;
      if (maskable) {
        // full-bleed background
      } else {
        // rounded-corner (app icon style): alpha 0 outside radius 22.5%
        const rx = Math.min(x, 1 - x), ry = Math.min(y, 1 - y);
        const corner = 0.225;
        if (rx < corner && ry < corner) {
          const d = Math.hypot(rx - corner, ry - corner);
          if (d > corner) a = 0;
          else if (d > corner - 1.5 / W) a = Math.round(255 * (corner - d) / (1.5 / W));
        }
      }
      // gold ring
      if (insideRing(x, y, rOuter, rInner)) {
        r = 217; g = 164; b = 65;
      }
      // E monogram
      const ex = (x - cx) / scale + 0.5, ey = (y - cy) / scale + 0.5;
      if (insideE(ex, ey)) {
        r = 245; g = 215; b = 142;
      }
      const i = (py * W + px) * 4;
      rgba[i] = Math.round(Math.min(255, r));
      rgba[i + 1] = Math.round(Math.min(255, g));
      rgba[i + 2] = Math.round(Math.min(255, b));
      rgba[i + 3] = a;
    }
  }
  // downsample SS -> 1
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, alv = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * W + (x * SS + sx)) * 4;
          const av = rgba[i + 3] / 255;
          r += rgba[i] * av; g += rgba[i + 1] * av; b += rgba[i + 2] * av; alv += av;
        }
      }
      const o = (y * size + x) * 4;
      if (alv > 0) { out[o] = Math.round(r / alv); out[o + 1] = Math.round(g / alv); out[o + 2] = Math.round(b / alv); }
      out[o + 3] = Math.round((alv / (SS * SS)) * 255);
    }
  }
  return png(size, size, out);
}

const outDir = path.join(__dirname, "..", "public", "icons");
fs.mkdirSync(outDir, { recursive: true });
for (const [name, size, opts] of [
  ["icon-192.png", 192, {}],
  ["icon-512.png", 512, {}],
  ["icon-maskable-192.png", 192, { maskable: true }],
  ["icon-maskable-512.png", 512, { maskable: true }],
  ["apple-touch-icon.png", 180, {}],
  ["favicon-32.png", 32, {}],
]) {
  fs.writeFileSync(path.join(outDir, name), render(size, opts));
  console.log("wrote", name);
}
