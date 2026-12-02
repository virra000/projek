// Merapikan file Ogg/Opus hasil MediaMuxer Android supaya persis sesuai standar (RFC 7845).
// Dibaca ulang paket Opus-nya, lalu ditulis ulang dengan: OpusHead bersih, OpusTags, nomor halaman
// berurutan, granule position benar, penanda akhir (EOS), dan CRC yang valid.
// Murni JavaScript, tanpa library.
const crypto = require('crypto');

// ---- CRC Ogg (polinomial 0x04C11DB7, tanpa pembalikan bit) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();

function oggCrc(buf) {
  let crc = 0;
  for (let i = 0; i < buf.length; i++) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) & 0xff) ^ buf[i]]) >>> 0;
  return crc >>> 0;
}

// ---- Baca semua paket dari file Ogg ----
function readPackets(buf) {
  const packets = [];
  let cur = [];
  let p = 0;
  while (p + 27 <= buf.length && buf.toString('ascii', p, p + 4) === 'OggS') {
    const nseg = buf[p + 26];
    if (p + 27 + nseg > buf.length) break;
    let pos = p + 27 + nseg;
    for (let i = 0; i < nseg; i++) {
      const l = buf[p + 27 + i];
      if (pos + l > buf.length) return packets;
      cur.push(buf.subarray(pos, pos + l));
      pos += l;
      if (l < 255) {
        packets.push(Buffer.concat(cur));
        cur = [];
      }
    }
    p = pos;
  }
  if (cur.length) packets.push(Buffer.concat(cur));
  return packets;
}

// ---- Lama satu paket Opus (dalam sampel 48 kHz) dari byte TOC ----
function packetSamples(pk) {
  if (!pk.length) return 0;
  const toc = pk[0];
  const config = toc >> 3;
  let frame; // dalam sampel 48 kHz
  if (config < 12) frame = [480, 960, 1920, 2880][config & 3];
  else if (config < 16) frame = config & 1 ? 960 : 480;
  else frame = [120, 240, 480, 960][config & 3];
  const code = toc & 3;
  let n = 1;
  if (code === 1 || code === 2) n = 2;
  else if (code === 3) n = pk.length > 1 ? pk[1] & 0x3f : 1;
  return frame * n;
}

function makePage(serial, seq, granule, type, segPackets) {
  // segPackets: [{buf, complete}] -> tabel segmen
  const lacing = [];
  const bodies = [];
  for (const pk of segPackets) {
    let n = pk.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n); // paket kelipatan 255 diakhiri segmen 0
    bodies.push(pk);
  }
  const body = Buffer.concat(bodies);
  const head = Buffer.alloc(27 + lacing.length);
  head.write('OggS', 0, 'ascii');
  head[4] = 0;
  head[5] = type;
  head.writeBigInt64LE(BigInt(granule), 6);
  head.writeUInt32LE(serial >>> 0, 14);
  head.writeUInt32LE(seq, 18);
  head.writeUInt32LE(0, 22);
  head[26] = lacing.length;
  for (let i = 0; i < lacing.length; i++) head[27 + i] = lacing[i];
  const page = Buffer.concat([head, body]);
  page.writeUInt32LE(oggCrc(page), 22);
  return page;
}

/**
 * Tulis ulang file Ogg/Opus. Kembalikan {buf, seconds, packets, preskip}.
 * Lempar error kalau tidak ada paket Opus yang terbaca.
 */
function fixOgg(input) {
  const all = readPackets(input);
  if (!all.length) throw new Error('Ogg tidak terbaca');

  let preskip = 312;
  let channels = 1;
  let idx = 0;
  if (all[0].length >= 19 && all[0].toString('ascii', 0, 8) === 'OpusHead') {
    channels = all[0][9] || 1;
    const ps = all[0].readUInt16LE(10);
    if (ps > 0 && ps <= 3840) preskip = ps;
    idx = 1;
  }
  if (all[idx] && all[idx].length >= 8 && all[idx].toString('ascii', 0, 8) === 'OpusTags') idx++;
  const audio = all.slice(idx).filter((pk) => pk.length > 0);
  if (!audio.length) throw new Error('tidak ada paket Opus');
  if (channels !== 1 && channels !== 2) channels = 1;

  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'ascii');
  head[8] = 1; // versi
  head[9] = channels;
  head.writeUInt16LE(preskip, 10);
  head.writeUInt32LE(48000, 12); // laju sampel asli (informasi saja)
  head.writeInt16LE(0, 16); // output gain
  head[18] = 0; // mapping family 0

  const vendor = Buffer.from('Romabot', 'utf8');
  const tags = Buffer.alloc(8 + 4 + vendor.length + 4);
  tags.write('OpusTags', 0, 'ascii');
  tags.writeUInt32LE(vendor.length, 8);
  vendor.copy(tags, 12);
  tags.writeUInt32LE(0, 12 + vendor.length);

  const serial = crypto.randomBytes(4).readUInt32LE(0);
  const pages = [];
  let seq = 0;
  pages.push(makePage(serial, seq++, 0, 0x02, [head])); // BOS
  pages.push(makePage(serial, seq++, 0, 0x00, [tags]));

  // Kelompokkan paket audio: tiap halaman maksimal ~20 paket (~400 ms) dan di bawah 255 segmen
  let total = 0;
  let group = [];
  let segs = 0;
  const flush = (last) => {
    if (!group.length) return;
    pages.push(makePage(serial, seq++, total + preskip, last ? 0x04 : 0x00, group));
    group = [];
    segs = 0;
  };
  for (let i = 0; i < audio.length; i++) {
    const pk = audio[i];
    const need = Math.floor(pk.length / 255) + 1;
    if (group.length && (group.length >= 20 || segs + need > 250)) flush(false);
    group.push(pk);
    segs += need;
    total += packetSamples(pk);
    if (i === audio.length - 1) flush(true);
  }
  return { buf: Buffer.concat(pages), seconds: total / 48000, packets: audio.length, preskip };
}

module.exports = { fixOgg, oggCrc, readPackets, packetSamples };
