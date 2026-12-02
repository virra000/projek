// Menempelkan nama pack + author ke stiker WebP (chunk EXIF "sticker-pack-*" yang dibaca WhatsApp).
// Murni JavaScript, tanpa library. Mendukung WebP biasa (VP8 / VP8L / ALPH) dan WebP animasi (VP8X).

const PACK_ID = 'com.byhasstudio.romabot';
// Tampil di WhatsApp: judul pack = PACK_NAME, di bawahnya PACK_AUTHOR.
// Gabungan keduanya terbaca "sticker created by : Romabot". Ubah di sini kalau mau lain.
const PACK_NAME = 'sticker created by :';
const PACK_AUTHOR = 'Romabot';

function exifChunkData(pack, author) {
  const json = Buffer.from(
    JSON.stringify({
      'sticker-pack-id': PACK_ID,
      'sticker-pack-name': pack,
      'sticker-pack-publisher': author,
      emojis: ['🤖']
    }),
    'utf8'
  );
  const head = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  head.writeUInt32LE(json.length, 14);
  return Buffer.concat([head, json]);
}

function parseChunks(buf) {
  const chunks = [];
  let p = 12;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    if (p + 8 + size > buf.length) break;
    chunks.push({ id, data: buf.subarray(p + 8, p + 8 + size) });
    p += 8 + size + (size & 1);
  }
  return chunks;
}

function chunkBytes(id, data) {
  const head = Buffer.alloc(8);
  head.write(id, 0, 'ascii');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, data.length & 1 ? Buffer.from([0]) : Buffer.alloc(0)]);
}

function le24(v) {
  return Buffer.from([v & 255, (v >> 8) & 255, (v >> 16) & 255]);
}

// Buat chunk VP8X untuk WebP satu-frame (VP8/VP8L) yang belum punya.
function makeVp8x(chunks) {
  let width = 0;
  let height = 0;
  let alpha = false;
  for (const c of chunks) {
    if (c.id === 'ALPH') alpha = true;
    if (c.id === 'VP8 ' && c.data.length >= 10) {
      width = c.data.readUInt16LE(6) & 0x3fff;
      height = c.data.readUInt16LE(8) & 0x3fff;
    }
    if (c.id === 'VP8L' && c.data.length >= 5 && c.data[0] === 0x2f) {
      const bits = c.data.readUInt32LE(1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
      if ((bits >> 28) & 1) alpha = true;
    }
  }
  if (!width || !height) return null;
  const flags = 0x08 | (alpha ? 0x10 : 0);
  return Buffer.concat([Buffer.from([flags, 0, 0, 0]), le24(width - 1), le24(height - 1)]);
}

// Nama pack + author yang dipakai semua stiker: bisa diganti owner lewat !setpackauthor.
function current() {
  try {
    const v = require('./settings').get('stickerpack', null);
    if (v && (v.pack || v.author)) return { pack: v.pack || '', author: v.author || '' };
  } catch (_) {}
  return { pack: PACK_NAME, author: PACK_AUTHOR };
}

function addExif(webp, pack, author) {
  try {
    if (pack === undefined && author === undefined) {
      const c = current();
      pack = c.pack;
      author = c.author;
    }
    if (!Buffer.isBuffer(webp)) webp = Buffer.from(webp);
    if (webp.length < 20 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return webp;
    const chunks = parseChunks(webp);
    if (!chunks.length) return webp;

    let vp8x;
    if (chunks[0].id === 'VP8X' && chunks[0].data.length === 10) {
      vp8x = Buffer.from(chunks[0].data);
      vp8x[0] |= 0x08; // bendera EXIF
    } else {
      vp8x = makeVp8x(chunks);
      if (!vp8x) return webp;
    }
    const rest = chunks.filter((c) => c.id !== 'VP8X' && c.id !== 'EXIF');
    const body = Buffer.concat([
      Buffer.from('WEBP', 'ascii'),
      chunkBytes('VP8X', vp8x),
      ...rest.map((c) => chunkBytes(c.id, c.data)),
      chunkBytes('EXIF', exifChunkData(pack, author))
    ]);
    const head = Buffer.alloc(8);
    head.write('RIFF', 0, 'ascii');
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
  } catch (_) {
    return webp; // gagal menempel metadata: kirim stiker apa adanya
  }
}

module.exports = { addExif, current, PACK_NAME, PACK_AUTHOR };
