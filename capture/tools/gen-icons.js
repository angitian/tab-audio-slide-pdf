// tools/gen-icons.js — generates icons/icon{16,48,128}.png with zero deps
// (hand-rolled PNG encoder using zlib). Run: node tools/gen-icons.js
'use strict';

const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

// Sample function: dark rounded square + red record dot with a thin white ring.
function samplePixel(x, y, size) {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.42;
  const dx = Math.max(Math.abs(x - cx) - (size / 2 - radius), 0);
  const dy = Math.max(Math.abs(y - cy) - (size / 2 - radius), 0);
  if (dx * dx + dy * dy > radius * radius) return [0, 0, 0, 0]; // outside rounded rect
  const d = Math.hypot(x - cx, y - cy);
  const dotR = size * 0.24;
  const ringR = dotR + size * 0.045;
  if (d <= dotR) return [229, 72, 77, 255]; // red dot
  if (d <= ringR) return [255, 255, 255, 255]; // white ring
  return [31, 36, 48, 255]; // dark background
}

// Render at SS x supersampling, then box-downsample for anti-aliasing.
function makeIcon(size, ss = 4) {
  const big = size * ss;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const [pr, pg, pb, pa] = samplePixel(x * ss + sx + 0.5, y * ss + sy + 0.5, big);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      }
      const i = (y * size + x) * 4;
      const na = a / (ss * ss);
      if (na <= 0) { buf[i + 3] = 0; continue; }
      buf[i] = Math.round(r / a);
      buf[i + 1] = Math.round(g / a);
      buf[i + 2] = Math.round(b / a);
      buf[i + 3] = Math.round(na);
    }
  }
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    buf.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const file = path.join(outDir, `icon${size}.png`);
  fs.writeFileSync(file, makeIcon(size));
  console.log('wrote', file);
}