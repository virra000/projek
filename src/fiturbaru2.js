// Fitur tambahan dari menu referensi (seru-seruan di grup & tools):
//   nulis <teks>      - teks jadi tulisan tangan di buku tulis (gambar digambar aplikasi Android)
//   folio <teks>      - sama, di kertas folio (garis margin ganda + tanggal)
//   kodebahasa        - daftar kode bahasa untuk !translate / !tts
//   enc <sandi> | <teks>   - kunci teks jadi kode rahasia (AES-256-GCM)
//   dec <sandi> | <kode>   - buka kode rahasia dari !enc
//   infogempa         - gempa terbaru dari BMKG (data publik, tanpa key)
//   ytsearch <kata>   - cari video YouTube (judul, channel, durasi, link)
//   cekperangkat      - tebak HP/aplikasi pengirim pesan yang dibalas (perkiraan saja)
//   totag             - (admin) balas sebuah pesan teks, dikirim ulang dengan mention semua anggota
//   kickme            - keluarkan diri sendiri dari grup (bot harus admin; admin grup tidak bisa)
const crypto = require('crypto');
const sticker = require('./sticker');
const play = require('./play');
const { waiting } = require('./react');

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};

function unwrap(m) {
  m = m || {};
  for (let i = 0; i < 4; i++) {
    const inner =
      (m.ephemeralMessage && m.ephemeralMessage.message) ||
      (m.viewOnceMessage && m.viewOnceMessage.message) ||
      (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message);
    if (!inner) break;
    m = inner;
  }
  return m;
}
function ctxInfo(msg) {
  const m = unwrap(msg.message);
  return (
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo) ||
    (m.imageMessage && m.imageMessage.contextInfo) ||
    (m.videoMessage && m.videoMessage.contextInfo) ||
    {}
  );
}
function textOf(m) {
  m = unwrap(m);
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    ''
  );
}
const quotedTextOf = (msg) => {
  const q = ctxInfo(msg).quotedMessage;
  return q ? String(textOf(q)).trim() : '';
};

async function getJson(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('layanan terlalu lama menjawab');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

function wibDate() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const bulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${d.getUTCDate()} ${bulan[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// ---------- nulis / folio ----------
function makeNulis(folio) {
  const label = folio ? 'folio' : 'nulis';
  return safe(async ({ sock, msg, args, reply, cfg }) => {
    if (!sticker.converterReady(cfg)) return reply('Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
    let text = args.join(' ').trim();
    if (!text) text = quotedTextOf(msg);
    if (!text) return reply(`Format: ${cfg.prefix}${label} <teks>\nAtau BALAS sebuah pesan dengan ${cfg.prefix}${label}`);
    if (text.length > 600) return reply('Teksnya terlalu panjang (maks 600 huruf).');
    await waiting({ sock, msg, reply }, async (reply) => {
      let png;
      try {
        png = await sticker.convert(cfg, 'nulis', Buffer.from(text, 'utf8'), false, { folio, date: wibDate() });
      } catch (e) {
        return reply('Gagal: ' + e.message);
      }
      await sock.sendMessage(msg.key.remoteJid, { image: png, caption: folio ? 'Selesai ditulis di kertas folio ✍️' : 'Selesai ditulis ✍️' }, { quoted: msg });
    });
  });
}

// ---------- kodebahasa ----------
const BAHASA = [
  ['id', 'Indonesia'], ['en', 'Inggris'], ['jv', 'Jawa'], ['su', 'Sunda'], ['ms', 'Melayu'], ['ar', 'Arab'],
  ['zh-CN', 'Mandarin (sederhana)'], ['zh-TW', 'Mandarin (tradisional)'], ['ja', 'Jepang'], ['ko', 'Korea'],
  ['th', 'Thailand'], ['vi', 'Vietnam'], ['hi', 'Hindi'], ['tl', 'Tagalog'], ['ru', 'Rusia'], ['de', 'Jerman'],
  ['fr', 'Prancis'], ['es', 'Spanyol'], ['pt', 'Portugis'], ['it', 'Italia'], ['nl', 'Belanda'], ['tr', 'Turki'],
  ['pl', 'Polandia'], ['uk', 'Ukraina'], ['sv', 'Swedia'], ['el', 'Yunani'], ['he', 'Ibrani'], ['fa', 'Persia'],
  ['bn', 'Bengali'], ['ur', 'Urdu'], ['ta', 'Tamil'], ['my', 'Myanmar'], ['km', 'Khmer'], ['la', 'Latin'],
];
const kodebahasa = async ({ reply, cfg }) =>
  reply(
    '🌐 *Kode Bahasa*\n\n' +
      BAHASA.map(([k, n]) => `• ${k} = ${n}`).join('\n') +
      `\n\nContoh: ${cfg.prefix}translate en selamat pagi`
  );

// ---------- enc / dec ----------
function splitPass(args) {
  const raw = args.join(' ');
  const i = raw.indexOf('|');
  if (i < 0) return null;
  const pass = raw.slice(0, i).trim();
  const body = raw.slice(i + 1).trim();
  return pass && body ? { pass, body } : null;
}
const keyOf = (pass, salt) => crypto.scryptSync(pass, salt, 32);
const enc = safe(async ({ args, reply, cfg, msg }) => {
  const a = splitPass(args);
  if (!a) return reply(`Format: ${cfg.prefix}enc sandi | teks rahasia\nBuka dengan: ${cfg.prefix}dec sandi | kode`);
  const salt = crypto.randomBytes(8);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyOf(a.pass, salt), iv);
  const ct = Buffer.concat([c.update(a.body, 'utf8'), c.final()]);
  const code = Buffer.concat([salt, iv, c.getAuthTag(), ct]).toString('base64url');
  await reply('🔐 *Kode rahasia:*\n' + code + `\n\nBuka dengan ${cfg.prefix}dec sandi | kode`);
});
const dec = safe(async ({ args, reply, cfg }) => {
  const a = splitPass(args);
  if (!a) return reply(`Format: ${cfg.prefix}dec sandi | kode`);
  let out;
  try {
    const buf = Buffer.from(a.body.replace(/\s+/g, ''), 'base64url');
    const salt = buf.subarray(0, 8);
    const iv = buf.subarray(8, 20);
    const tag = buf.subarray(20, 36);
    const d = crypto.createDecipheriv('aes-256-gcm', keyOf(a.pass, salt), iv);
    d.setAuthTag(tag);
    out = Buffer.concat([d.update(buf.subarray(36)), d.final()]).toString('utf8');
  } catch (_) {
    return reply('Gagal membuka: sandi salah atau kodenya rusak.');
  }
  await reply('🔓 *Isi:*\n' + out);
});

// ---------- infogempa (BMKG) ----------
const infogempa = safe(async ({ sock, msg, reply }) => {
  const j = await getJson('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json');
  const g = j && j.Infogempa && j.Infogempa.gempa;
  if (!g) throw new Error('data gempa kosong');
  const cap =
    '🌋 *Gempa Terbaru (BMKG)*\n\n' +
    `• Waktu: ${g.Tanggal} ${g.Jam}\n• Magnitudo: ${g.Magnitude}\n• Kedalaman: ${g.Kedalaman}\n` +
    `• Lokasi: ${g.Wilayah}\n• Koordinat: ${g.Lintang} ${g.Bujur}\n` +
    (g.Potensi ? `• Potensi: ${g.Potensi}\n` : '') +
    (g.Dirasakan ? `• Dirasakan: ${g.Dirasakan}\n` : '');
  const jid = msg.key.remoteJid;
  if (g.Shakemap) {
    try {
      await sock.sendMessage(jid, { image: { url: 'https://data.bmkg.go.id/DataMKG/TEWS/' + g.Shakemap }, caption: cap }, { quoted: msg });
      return;
    } catch (_) {}
  }
  await reply(cap);
});

// ---------- ytsearch ----------
const ytsearch = safe(async ({ args, reply, cfg, msg }) => {
  const q = args.join(' ').trim() || quotedTextOf(msg);
  if (!q) return reply(`Format: ${cfg.prefix}ytsearch <kata kunci>`);
  const list = (await play.ytSearch(q)).slice(0, 8);
  if (!list.length) return reply('Tidak ada hasil.');
  await reply(
    `🔎 *YouTube: ${q}*\n\n` +
      list.map((v, i) => `${i + 1}. *${v.title}*\n   ${v.channel} • ${v.durationText || '-'}\n   https://youtu.be/${v.id}`).join('\n\n')
  );
});

// ---------- cekperangkat ----------
function guessDevice(id) {
  id = String(id || '');
  if (!id) return null;
  if (id.startsWith('BAE5') && id.length === 16) return 'Bot (Baileys)';
  if (id.length > 21) return 'Android';
  if (id.startsWith('3A')) return 'iPhone (iOS)';
  if (id.startsWith('3EB0')) return 'WhatsApp Web / Desktop';
  return 'Tidak dikenali';
}
const cekperangkat = async ({ msg, reply }) => {
  const ci = ctxInfo(msg);
  if (!ci.stanzaId) return reply('Balas pesan orang yang mau dicek dengan perintah ini.');
  await reply(`📱 Perkiraan perangkat pengirim pesan itu: *${guessDevice(ci.stanzaId)}*\n(Hanya tebakan dari pola ID pesan, bisa meleset.)`);
};

// ---------- totag (admin) ----------
async function adminMeta(ctx) {
  const { sock, msg, reply, isOwner } = ctx;
  const jid = msg.key.remoteJid;
  if (!String(jid).endsWith('@g.us')) {
    await reply('Perintah ini hanya bisa dipakai di grup.');
    return null;
  }
  const meta = await sock.groupMetadata(jid);
  const ids = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
  const admin = meta.participants.some(
    (p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
  return { meta, admin: admin || isOwner || msg.key.fromMe, ids };
}
const totag = safe(async (ctx) => {
  const r = await adminMeta(ctx);
  if (!r) return;
  if (!r.admin) return ctx.reply('Perintah ini khusus admin grup atau owner.');
  const text = quotedTextOf(ctx.msg);
  if (!text) return ctx.reply(`Balas sebuah pesan teks dengan ${ctx.cfg.prefix}totag, nanti dikirim ulang dengan mention semua anggota.`);
  await ctx.sock.sendMessage(ctx.msg.key.remoteJid, { text, mentions: r.meta.participants.map((p) => p.id) }, { quoted: ctx.msg });
});

// ---------- kickme ----------
const kickme = safe(async (ctx) => {
  const r = await adminMeta(ctx);
  if (!r) return;
  if (r.admin) return ctx.reply('Admin grup tidak bisa dikeluarkan lewat perintah ini 😄');
  const me = (ctx.msg.key.participant || '');
  await ctx.sock.groupParticipantsUpdate(ctx.msg.key.remoteJid, [me], 'remove');
});

const commands = {
  nulis: makeNulis(false),
  folio: makeNulis(true),
  kodebahasa,
  enc,
  dec,
  infogempa,
  ytsearch,
  cekperangkat,
  totag,
  kickme,
};

module.exports = { commands };
