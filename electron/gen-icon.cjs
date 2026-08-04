// electron/gen-icon.cjs
// 生成 256x256 的 PNG 图标（纯主题色块，避免外部二进制依赖）。
// 产物：electron/assets/icon.png（打包用） + electron/assets/tray.png（托盘用，main.cjs 已支持）
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const W = 256;
const H = 256;
const dir = path.join(__dirname, 'assets');
fs.mkdirSync(dir, { recursive: true });

// 原始 RGBA 像素：桌宠主题紫蓝 (#6366f1)
const raw = Buffer.alloc((W * 4 + 1) * H);
let p = 0;
for (let y = 0; y < H; y++) {
  raw[p++] = 0; // filter type 0 (None)
  for (let x = 0; x < W; x++) {
    raw[p++] = 99;
    raw[p++] = 102;
    raw[p++] = 241;
    raw[p++] = 255;
  }
}

function crc32(buf) {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = t[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const cd = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cd), 0);
  return Buffer.concat([len, cd, crc]);
}

const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // color type RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;
const idat = zlib.deflateSync(raw);
const png = Buffer.concat([
  sig,
  chunk('IHDR', ihdr),
  chunk('IDAT', idat),
  chunk('IEND', Buffer.alloc(0)),
]);

const iconPath = path.join(dir, 'icon.png');
const trayPath = path.join(dir, 'tray.png');
fs.writeFileSync(iconPath, png);
fs.writeFileSync(trayPath, png);
console.log('icon written ->', iconPath, png.length, 'bytes');
