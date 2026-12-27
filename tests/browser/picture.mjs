// Stand-in pictures in the sizes of the real ones: one flat colour per address, so that screenshots can be told apart.
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

const SIZES = { mqdefault: [320, 180], hqdefault: [480, 360], sddefault: [640, 480], maxresdefault: [1280, 720] };
const made = new Map();

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function png(width, height, [r, g, b]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** YouTube thumbnails by their name; photos of people are upright. */
export function picture(url) {
  const [width, height] = SIZES[url.pathname.match(/\/([a-z]+)\.jpg$/)?.[1]] ?? (url.hostname === 'i.ytimg.com' ? SIZES.hqdefault : [330, 440]);
  const shade = createHash('sha1').update(url.href).digest()[0] % 32; // 32 colours are enough, and each is made once
  const name = `${width}x${height} ${shade}`;
  if (!made.has(name)) made.set(name, png(width, height, [60 + shade * 4, 90 + (shade * 37) % 90, 200 - shade * 4]));
  return made.get(name);
}
