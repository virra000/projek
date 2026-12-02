// Fitur dari menu referensi: STICKER (ttp, attp, scircle, smeme, emojimix, stickerinfo, swm, setwm, resetwm, brat2, bratvideo)
// dan MEDIA audio (tupai, nightcore, fast, slow, deep, fat, robot, bass, earrape, blown, tovn, tomp3).
// Pengolahan gambar/suara dikerjakan aplikasi Android lewat folder conv (lihat sticker.js / StickerConverter.kt).
const baileys = require('@whiskeysockets/baileys');
const pino = require('pino');
const sticker = require('./sticker');
const { waiting } = require('./react');
const { addExif } = require('./exif');
const { fixOgg } = require('./oggfix');

// Ogg/Opus mentah dari Android (MediaMuxer) sering tidak bisa diputar WhatsApp. Ditulis ulang baku (header, CRC, durasi),
// lalu dikirim sebagai voice note (ptt) karena Ogg/Opus hanya andal diputar dalam bentuk itu. seconds diisi sendiri.
async function sendOpus(sock, msg, raw, ptt) {
  let buf = raw;
  let seconds = 0;
  try {
    const fx = fixOgg(raw);
    buf = fx.buf;
    seconds = Math.max(1, Math.round(fx.seconds));
  } catch (_) {}
  const content = { audio: buf, mimetype: 'audio/ogg; codecs=opus', ptt };
  if (seconds) content.seconds = seconds;
  return sock.sendMessage(msg.key.remoteJid, content, { quoted: msg });
}

const { downloadMediaMessage } = baileys;
const normalize = typeof baileys.normalizeMessageContent === 'function' ? baileys.normalizeMessageContent : (m) => m;
const MAX_BYTES = 15 * 1024 * 1024;

// Cari media bertipe tertentu: di pesan itu sendiri atau di pesan yang dibalas.
function findKinds(msg, kinds) {
  const content = normalize(msg.message);
  if (!content) return null;
  for (const k of kinds) if (content[k]) return { kind: k, target: msg };
  const holder = content.extendedTextMessage || content.imageMessage || content.videoMessage || content.audioMessage || content.stickerMessage;
  const ci = holder && holder.contextInfo;
  if (!ci || !ci.quotedMessage) return null;
  const q = normalize(ci.quotedMessage);
  if (!q) return null;
  for (const k of kinds) {
    if (q[k]) {
      return {
        kind: k,
        target: { key: { remoteJid: msg.key.remoteJid, id: ci.stanzaId, fromMe: false, participant: ci.participant }, message: ci.quotedMessage },
      };
    }
  }
  return null;
}

function dl(sock, target) {
  return downloadMediaMessage(target, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage });
}

const needApp = (cfg) => !sticker.converterReady(cfg);
const APP_ONLY = 'Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengolah bawaan Android).';

function quotedText(msg) {
  const content = normalize(msg.message) || {};
  const ci = content.extendedTextMessage && content.extendedTextMessage.contextInfo;
  const q = ci && ci.quotedMessage && normalize(ci.quotedMessage);
  return ((q && (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text))) || '').trim();
}

// ---------- ttp / attp: stiker teks berwarna ----------
const COLORS = ['E53935', 'D81B60', '8E24AA', '3949AB', '1E88E5', '00897B', '43A047', 'F4511E', 'FB8C00', '6D4C41'];
function textSticker(animated) {
  const name = animated ? 'attp' : 'ttp';
  return async ({ sock, msg, args, reply, cfg }) => {
    if (needApp(cfg)) return reply(APP_ONLY);
    const text = (args.join(' ').trim() || quotedText(msg)).slice(0, 200);
    if (!text) return reply(`Format: ${cfg.prefix}${name} <teks> (atau balas pesan teks)`);
    return waiting({ sock, msg, reply }, async (reply) => {
      try {
        const fg = COLORS[Math.floor(Math.random() * COLORS.length)];
        const webp = await sticker.convert(cfg, animated ? 'bratvid' : 'brat', Buffer.from(text, 'utf8'), false, { bg: 'FFFFFF', fg });
        await sock.sendMessage(msg.key.remoteJid, { sticker: webp, isAnimated: animated }, { quoted: msg });
      } catch (e) {
        await reply('Gagal membuat stiker: ' + e.message);
      }
    });
  };
}

// ---------- scircle / smeme: stiker dari foto ----------
function imageSticker(name, extraOf, usage) {
  return async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    if (needApp(cfg)) return reply(APP_ONLY);
    const m = findKinds(msg, ['imageMessage']);
    if (!m) return reply(`Kirim/balas foto dengan ${cfg.prefix}${name}${usage || ''}`);
    const extra = extraOf(args);
    if (!extra) return reply(`Format: ${cfg.prefix}${name}${usage || ''}`);
    return waiting({ sock, msg, reply }, async (reply) => {
      try {
        const buf = await dl(sock, m.target);
        if (!buf || !buf.length) return reply('Foto kosong, coba kirim ulang.');
        if (buf.length > MAX_BYTES) return reply('File terlalu besar (maksimal 15 MB).');
        const webp = await sticker.convert(cfg, 'image', buf, true, extra);
        await sock.sendMessage(msg.key.remoteJid, { sticker: webp }, { quoted: msg });
      } catch (e) {
        await reply('Gagal membuat stiker: ' + e.message);
      }
    });
  };
}

// ---------- emojimix ----------
// Tanpa \p{Extended_Pictographic}: Node di Android (nodejs-mobile) tidak mendukung Unicode property escapes,
// jadi emoji dikenali lewat rentang kode manual (pasangan surrogate + simbol umum), tanpa flag u.
const EMO1 = '(?:[\\u00A9\\u00AE\\u203C-\\u3299]|\\uD83C[\\uDC00-\\uDFFF]|\\uD83D[\\uDC00-\\uDFFF]|\\uD83E[\\uDC00-\\uDFFF])\\uFE0F?';
const EMOJI_RE = new RegExp('(' + EMO1 + '(?:\\u200D' + EMO1 + ')*)', 'g');
async function emojimix({ sock, msg, args, reply, cfg }) {
  if (needApp(cfg)) return reply(APP_ONLY);
  let list;
  try { list = args.join(' ').match(EMOJI_RE); } catch (_) { list = null; }
  if (!list || list.length < 2) return reply(`Format: ${cfg.prefix}emojimix 😀+😍\n(dua emoji)`);
  return waiting({ sock, msg, reply }, async (reply) => {
    try {
      const q = encodeURIComponent(list[0] + '_' + list[1]);
      const r = await fetch(
        'https://tenor.googleapis.com/v2/featured?key=AIzaSyACvEq5cnT7AcHtYWHk8gZBj-tJ8rQc4Vs&contentfilter=high&media_filter=png_transparent&component=proactive&collection=emoji_kitchen_v5&q=' + q,
        { signal: AbortSignal.timeout(20000) }
      );
      const j = await r.json();
      const url = j && j.results && j.results[0] && j.results[0].media_formats && j.results[0].media_formats.png_transparent && j.results[0].media_formats.png_transparent.url;
      if (!url) return reply('Kombinasi emoji itu tidak tersedia. Coba emoji lain.');
      const img = Buffer.from(await (await fetch(url, { signal: AbortSignal.timeout(20000) })).arrayBuffer());
      const webp = await sticker.convert(cfg, 'image', img, false);
      await sock.sendMessage(msg.key.remoteJid, { sticker: webp }, { quoted: msg });
    } catch (e) {
      await reply('Gagal membuat emojimix: ' + (e.message || e));
    }
  });
}

// ---------- stickerinfo / swm ----------
function readExifJson(buf) {
  try {
    let p = 12;
    while (p + 8 <= buf.length) {
      const id = buf.toString('ascii', p, p + 4);
      const size = buf.readUInt32LE(p + 4);
      if (id === 'EXIF') {
        const d = buf.subarray(p + 8, p + 8 + size);
        const s = d.toString('utf8');
        const a = s.indexOf('{');
        const b = s.lastIndexOf('}');
        if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
      }
      p += 8 + size + (size & 1);
    }
  } catch (_) {}
  return null;
}
async function stickerinfo({ sock, msg, reply, cfg }) {
  const m = findKinds(msg, ['stickerMessage']);
  if (!m) return reply(`Balas sebuah stiker dengan ${cfg.prefix}stickerinfo`);
  let buf;
  try { buf = await dl(sock, m.target); } catch (e) { return reply('Gagal mengunduh stiker.'); }
  const st = (normalize(m.target.message) || {}).stickerMessage || {};
  const ex = readExifJson(buf);
  const anim = buf.includes(Buffer.from('ANIM'));
  return reply(
    '*ℹ️ Info stiker*\n' +
      `Ukuran file: ${(buf.length / 1024).toFixed(1)} KB\n` +
      (st.width && st.height ? `Resolusi: ${st.width}x${st.height}\n` : '') +
      `Animasi: ${anim ? 'ya' : 'tidak'}\n` +
      `Pack: ${(ex && ex['sticker-pack-name']) || '-'}\n` +
      `Author: ${(ex && ex['sticker-pack-publisher']) || '-'}`
  );
}
// !swm pack | author  (balas stiker) -> kirim ulang stiker dengan nama pack/author baru
async function swm({ sock, msg, args, reply, cfg }) {
  const m = findKinds(msg, ['stickerMessage']);
  const raw = args.join(' ');
  const [pack, author] = raw.split('|').map((x) => x.trim());
  if (!m || !pack) return reply(`Balas stiker dengan ${cfg.prefix}swm pack | author\nContoh: ${cfg.prefix}swm Punyaku | Romabot`);
  try {
    const buf = await dl(sock, m.target);
    const out = addExif(buf, pack, author || '');
    const anim = buf.includes(Buffer.from('ANIM'));
    await sock.sendMessage(msg.key.remoteJid, { sticker: out, isAnimated: anim }, { quoted: msg });
  } catch (e) {
    await reply('Gagal mengganti nama stiker: ' + (e.message || e));
  }
}

// ---------- efek audio ----------
function findAudioLike(msg) {
  return findKinds(msg, ['audioMessage', 'videoMessage']);
}
function audioFx(name, op, label) {
  return async ({ sock, msg, reply, cfg }) => {
    if (needApp(cfg)) return reply(APP_ONLY);
    const m = findAudioLike(msg);
    if (!m) return reply(`Balas audio / voice note / video dengan ${cfg.prefix}${name}`);
    return waiting({ sock, msg, reply }, async (reply) => {
      try {
        const buf = await dl(sock, m.target);
        if (!buf || !buf.length) return reply('File kosong, coba kirim ulang.');
        if (buf.length > MAX_BYTES * 2) return reply('File terlalu besar (maksimal 30 MB).');
        const out = await sticker.convert(cfg, 'audiofx', buf, false, { op });
        await sendOpus(sock, msg, out, true);
      } catch (e) {
        await reply(`Gagal memberi efek ${label}: ` + (e.message || e));
      }
    });
  };
}
// !tovn: audio/video -> voice note
async function tovn({ sock, msg, reply, cfg }) {
  if (needApp(cfg)) return reply(APP_ONLY);
  const m = findAudioLike(msg);
  if (!m) return reply(`Balas audio atau video dengan ${cfg.prefix}tovn`);
  return waiting({ sock, msg, reply }, async (reply) => {
    try {
      const buf = await dl(sock, m.target);
      const out = await sticker.convert(cfg, 'opusfull', buf, false);
      await sendOpus(sock, msg, out, true);
    } catch (e) {
      await reply('Gagal mengubah ke voice note: ' + (e.message || e));
    }
  });
}

const commands = {
  ttp: textSticker(false),
  attp: textSticker(true),
  scircle: imageSticker('scircle', () => ({ circle: true })),
  smeme: imageSticker(
    'smeme',
    (args) => {
      const t = args.join(' ');
      if (!t.trim()) return null;
      const [top, bottom] = t.split('|').map((x) => x.trim());
      return bottom === undefined ? { top: '', bottom: top } : { top, bottom };
    },
    ' <teks atas> | <teks bawah>'
  ),
  emojimix,
  stickerinfo,
  swm,
  tupai: audioFx('tupai', 'tupai', 'tupai'),
  nightcore: audioFx('nightcore', 'nightcore', 'nightcore'),
  fast: audioFx('fast', 'fast', 'cepat'),
  slow: audioFx('slow', 'slow', 'lambat'),
  deep: audioFx('deep', 'deep', 'suara berat'),
  fat: audioFx('fat', 'fat', 'gendut'),
  robot: audioFx('robot', 'robot', 'robot'),
  bass: audioFx('bass', 'bass', 'bass'),
  earrape: audioFx('earrape', 'earrape', 'earrape'),
  blown: audioFx('blown', 'blown', 'blown'),
  tovn,
};

module.exports = { commands };
