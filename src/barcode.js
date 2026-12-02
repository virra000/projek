// !barcode <teks>: bikin gambar barcode Code 128. Murni JavaScript (zlib bawaan Node),
// jadi aman di nodejs-mobile / Android.
const zlib = require('zlib');
const baileys = require('@whiskeysockets/baileys');
const normalize =
  typeof baileys.normalizeMessageContent === 'function' ? baileys.normalizeMessageContent : (m) => m;

// Pola Code 128: urutan lebar bar, spasi, bar, spasi, bar, spasi (nilai 0-105), 106 = stop
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const START_C = 105;
const STOP = 106;
const MAX_LEN = 80;

// Daftar nilai simbol (termasuk start, checksum, dan stop). Semua angka genap -> Code C (lebih ringkas),
// selain itu Code B (ASCII 32-126).
function encode(text) {
  const vals = [];
  if (/^\d+$/.test(text) && text.length % 2 === 0) {
    vals.push(START_C);
    for (let i = 0; i < text.length; i += 2) vals.push(parseInt(text.slice(i, i + 2), 10));
  } else {
    vals.push(START_B);
    for (const ch of text) vals.push(ch.charCodeAt(0) - 32);
  }
  let sum = vals[0];
  for (let i = 1; i < vals.length; i++) sum += vals[i] * i;
  vals.push(sum % 103, STOP);
  return vals;
}

// Barisan modul (true = bar hitam)
function modules(vals) {
  const out = [];
  for (const v of vals) {
    let bar = true;
    for (const w of PATTERNS[v]) {
      for (let i = 0; i < Number(w); i++) out.push(bar);
      bar = !bar;
    }
  }
  return out;
}

const CRC = (() => {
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
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// PNG grayscale 8-bit: latar putih, bar hitam
function png(mods) {
  const quiet = 10; // zona kosong di kiri/kanan (dalam modul)
  const total = mods.length + quiet * 2;
  const scale = Math.max(2, Math.min(4, Math.floor(1600 / total)));
  const width = total * scale;
  const pad = 30;
  const barH = 170;
  const height = barH + pad * 2;

  const row = Buffer.alloc(width + 1, 255); // byte pertama = filter 0
  row[0] = 0;
  for (let i = 0; i < mods.length; i++) {
    if (!mods[i]) continue;
    const x0 = 1 + (quiet + i) * scale;
    for (let k = 0; k < scale; k++) row[x0 + k] = 0;
  }
  const blank = Buffer.alloc(width + 1, 255);
  blank[0] = 0;
  const rows = [];
  for (let y = 0; y < height; y++) rows.push(y >= pad && y < pad + barH ? row : blank);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // kedalaman bit
  ihdr[9] = 0; // grayscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function quotedText(msg) {
  const content = normalize(msg.message);
  const ci = content && content.extendedTextMessage && content.extendedTextMessage.contextInfo;
  const q = ci && ci.quotedMessage && normalize(ci.quotedMessage);
  return ((q && (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text))) || '').trim();
}

const commands = {
  barcode: async ({ sock, msg, args, reply, cfg }) => {
    const p = cfg.prefix;
    let text = args.join(' ').trim() || quotedText(msg);
    if (!text) {
      return reply(`Cara pakai:\n${p}barcode teksnya di sini\natau balas pesan teks dengan ${p}barcode.\nContoh: ${p}barcode 8991234567890`);
    }
    if (text.length > MAX_LEN) return reply(`Teks terlalu panjang (maksimal ${MAX_LEN} karakter).`);
    if (/[^\x20-\x7e]/.test(text)) {
      return reply('Barcode hanya bisa huruf, angka, dan tanda baca biasa (tanpa emoji atau huruf beraksen).');
    }
    const img = png(modules(encode(text)));
    await sock.sendMessage(
      msg.key.remoteJid,
      { image: img, mimetype: 'image/png', caption: text },
      { quoted: msg }
    );
  },
};
commands.bar = commands.barcode;

module.exports = { commands, encode, modules, png };
