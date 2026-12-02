// !rvo [N]     : buka media "sekali lihat" (foto/video/audio), kirim ulang sebagai media biasa ke chat ini.
// !rvogrup [N] : sama, tapi dikirim diam-diam ke chat nomor sendiri (Pesan ke diri sendiri),
//                lengkap dengan nama pengirim, nomor telepon, nama grup, dan jam kirimnya.
// !rvolist     : daftar media sekali lihat yang tersimpan (nomor dipakai untuk !rvo N / !rvogrup N).
// !rvoauto on/off : simpan otomatis semua media sekali lihat yang masuk (bawaan: ON).
// Semua khusus owner bot (termasuk co-owner) dan akun bot itu sendiri (isOwner di handler.js).
//
// Cara pakai: BALAS pesan sekali lihat-nya dengan !rvo / !rvogrup, ATAU ketik !rvolist lalu !rvo <nomor>.
//
// Penyimpanan: begitu pesan sekali lihat masuk (termasuk yang menumpuk saat bot mati, yang dikirim
// WhatsApp saat bot tersambung lagi), bot langsung mengunduh medianya dan menyimpannya di
// <dataDir>/rvo supaya tetap bisa dibuka setelah bot mati/restart. Dibatasi umur, jumlah, dan ukuran.
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const store = require('./store');
const settings = require('./settings');

const { downloadMediaMessage, downloadContentFromMessage, BufferJSON } = baileys;
const normalize =
  typeof baileys.normalizeMessageContent === 'function' ? baileys.normalizeMessageContent : (m) => m;

const MAX_BYTES = 50 * 1024 * 1024; // batas media yang dikirim ulang
const KEEP_FILE_MAX = 30 * 1024 * 1024; // media lebih besar dari ini tidak disimpan di penyimpanan
const KEEP_TOTAL_MAX = 200 * 1024 * 1024; // total file tersimpan
const KEEP_ITEMS = 300; // jumlah entri maksimal
const KEEP_DAYS = 14; // umur maksimal entri
const LIST_SHOWN = 15;

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
const TYPES = ['imageMessage', 'videoMessage', 'audioMessage'];

// ---------- Penyimpanan di disk ----------
let dir = null;
let indexFile = null;
const entries = new Map(); // id -> entry

function init(cfg) {
  try {
    dir = path.join(cfg.dataDir, 'rvo');
    fs.mkdirSync(dir, { recursive: true });
    indexFile = path.join(dir, 'index.json');
    entries.clear();
    for (const e of JSON.parse(fs.readFileSync(indexFile, 'utf8'))) entries.set(e.id, e);
  } catch (_) {}
  prune();
}

function persist() {
  if (!indexFile) return;
  try {
    fs.writeFileSync(indexFile, JSON.stringify([...entries.values()]));
  } catch (e) {
    console.log('Gagal simpan daftar sekali lihat:', e.message);
  }
}

const filePath = (e) => (dir && e.file ? path.join(dir, e.file) : null);

function removeEntry(e) {
  entries.delete(e.id);
  const f = filePath(e);
  if (f) {
    try {
      fs.unlinkSync(f);
    } catch (_) {}
  }
}

// Buang yang terlalu lama, terlalu banyak, atau melebihi total ukuran (yang terbaru dipertahankan)
function prune() {
  const list = [...entries.values()].sort((a, b) => b.ts - a.ts);
  const minTs = Date.now() / 1000 - KEEP_DAYS * 86400;
  let total = 0;
  list.forEach((e, i) => {
    const f = filePath(e);
    let size = 0;
    try {
      size = f ? fs.statSync(f).size : 0;
    } catch (_) {
      e.file = null;
    }
    total += size;
    if (e.ts < minTs || i >= KEEP_ITEMS || total > KEEP_TOTAL_MAX) removeEntry(e);
  });
  persist();
}

function revive(e) {
  try {
    return JSON.parse(e.msg, BufferJSON.reviver);
  } catch (_) {
    return null;
  }
}

const sorted = () => [...entries.values()].sort((a, b) => b.ts - a.ts);
const count = () => entries.size;

// ---------- Mengenali & menyimpan pesan sekali lihat ----------
function viewOnceType(msg) {
  const raw = msg && msg.message;
  if (!raw) return null;
  const wrapped = !!(raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension);
  const content = normalize(raw) || {};
  for (const t of TYPES) {
    if (content[t] && (wrapped || content[t].viewOnce)) return t;
  }
  return null;
}

function tsOf(msg) {
  const t = msg && msg.messageTimestamp;
  const n = Number(t && typeof t.toNumber === 'function' ? t.toNumber() : t);
  return n || Math.floor(Date.now() / 1000);
}

const groupCache = new Map();
async function groupMeta(sock, jid) {
  if (!String(jid).endsWith('@g.us')) return null;
  const c = groupCache.get(jid);
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c.meta;
  try {
    const meta = await sock.groupMetadata(jid);
    groupCache.set(jid, { at: Date.now(), meta });
    return meta;
  } catch (_) {
    return c ? c.meta : null;
  }
}

// Dipanggil index.js untuk SETIAP pesan yang masuk (termasuk yang menumpuk saat bot mati).
async function capture(sock, msg) {
  if (!msg || !msg.key || !msg.key.id || msg.key.fromMe) return;
  if (!settings.get('rvoauto', true)) return;
  const type = viewOnceType(msg);
  if (!type || entries.has(msg.key.id)) return;

  const content = normalize(msg.message)[type];
  const e = {
    id: msg.key.id,
    jid: msg.key.remoteJid,
    ts: tsOf(msg),
    name: msg.pushName || '',
    type,
    caption: content.caption || '',
    msg: JSON.stringify(msg, BufferJSON.replacer),
  };
  entries.set(e.id, e);
  persist();

  // Pelengkapi nama grup + nomor pengirim, lalu unduh medianya
  try {
    const meta = await groupMeta(sock, e.jid);
    e.group = String(e.jid).endsWith('@g.us') ? (meta && meta.subject) || '' : 'Chat pribadi';
    e.phone = await senderPhone(sock, msg, null, meta);
    const size = Number(content.fileLength) || 0;
    if (!size || size <= KEEP_FILE_MAX) {
      const buf = await download(sock, msg, content, type);
      if (buf && buf.length && buf.length <= KEEP_FILE_MAX && dir) {
        e.file = e.id.replace(/[^A-Za-z0-9._-]/g, '_') + '.bin';
        fs.writeFileSync(path.join(dir, e.file), buf);
      }
    }
  } catch (err) {
    console.log('Media sekali lihat belum bisa disimpan:', err.message);
  }
  persist();
  prune();
  await autoSend(sock, msg, e, content, type);
}

// Opsional (!rvokirim on): begitu media sekali lihat masuk, langsung dikirim diam-diam ke chat nomor bot sendiri,
// seperti Romabot. Bawaan MATI.
async function autoSend(sock, msg, e, content, type) {
  if (!settings.get('rvokirim', false)) return;
  const own = sock.user && sock.user.id ? digits(sock.user.id) : '';
  if (!own) return;
  const self = own + '@s.whatsapp.net';
  const f = filePath(e);
  let buf = null;
  try {
    buf = f ? fs.readFileSync(f) : null;
  } catch (_) {}
  if (!buf || !buf.length) buf = await download(sock, msg, content, type);
  if (!buf || !buf.length || buf.length > MAX_BYTES) return;
  const cap =
    `👁️ *View Once* dari: wa.me/${digits(e.phone) || '?'}\n📍 ${String(e.jid).endsWith('@g.us') ? 'Grup' : 'DM'}` +
    (e.group && String(e.jid).endsWith('@g.us') ? ` (${e.group})` : '');
  if (type === 'audioMessage') {
    await sock.sendMessage(self, { text: cap });
    await sock.sendMessage(self, buildContent(type, buf, content, ''));
  } else {
    await sock.sendMessage(self, buildContent(type, buf, content, cap));
  }
}

// ---------- Pesan yang dibalas / dipilih lewat nomor ----------
function contextOf(msg) {
  const content = normalize(msg.message) || {};
  for (const v of Object.values(content)) {
    if (v && typeof v === 'object' && v.contextInfo) return v.contextInfo;
  }
  return null;
}

function typeOf(content) {
  return content.imageMessage
    ? 'imageMessage'
    : content.videoMessage
    ? 'videoMessage'
    : content.audioMessage
    ? 'audioMessage'
    : null;
}

// Hasil: { error } atau { target, ci, type, content, entry }
function resolve(msg, args) {
  const num = parseInt(args && args[0], 10);
  if (num) {
    const e = sorted()[num - 1];
    if (!e) return { error: 'nonum' };
    const target = revive(e);
    if (!target) return { error: 'download' };
    const content = (normalize(target.message) || {})[e.type] || {};
    return { target, ci: null, type: e.type, content, entry: e };
  }

  const ci = contextOf(msg);
  if (!ci || !ci.quotedMessage) return { error: 'noquote' };
  const entry = ci.stanzaId ? entries.get(ci.stanzaId) : null;
  // Urutan: cache memori (kunci lengkap) -> simpanan disk -> isi kutipan (sering tak bisa diunduh)
  const target =
    (ci.stanzaId && store.get(ci.stanzaId)) ||
    (entry && revive(entry)) || {
      key: {
        remoteJid: msg.key.remoteJid,
        id: ci.stanzaId,
        fromMe: false,
        participant: ci.participant,
      },
      message: ci.quotedMessage,
    };
  const content = normalize(target.message) || {};
  const type = typeOf(content);
  if (!type) return { error: 'nomedia' };
  return { target, ci, type, content: content[type], entry };
}

const MEDIA_KIND = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };
let lastDlError = '';

// Cara unduh ala Romabot: langsung dari objek media (url + mediaKey), tanpa perlu kunci pesan utuh.
async function direct(content, type) {
  const stream = await downloadContentFromMessage(content, MEDIA_KIND[type] || 'image');
  const parts = [];
  for await (const chunk of stream) parts.push(chunk);
  return Buffer.concat(parts);
}

// Urutan: (1) unduh langsung dari objek media, (2) minta WhatsApp kirim ulang medianya lalu unduh lagi,
// (3) cara lama lewat pesan utuh. Galat terakhir dicatat supaya pesan gagal bisa menyebut penyebabnya.
async function download(sock, target, content, type) {
  lastDlError = '';
  const c = content || (type && (normalize(target.message) || {})[type]);
  const note = (e) => {
    lastDlError = (e && e.message) || String(e);
  };
  if (c && type) {
    try {
      const b = await direct(c, type);
      if (b && b.length) return b;
    } catch (e) {
      note(e);
    }
    try {
      const upd = await sock.updateMediaMessage(target);
      const c2 = (normalize(upd.message) || {})[type];
      if (c2) {
        const b = await direct(c2, type);
        if (b && b.length) return b;
      }
    } catch (e) {
      note(e);
    }
  }
  try {
    return await downloadMediaMessage(
      target,
      'buffer',
      {},
      { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
    );
  } catch (e) {
    note(e);
    return null;
  }
}

function buildContent(type, buf, content, caption) {
  if (type === 'imageMessage') return { image: buf, caption };
  if (type === 'videoMessage') return { video: buf, caption, gifPlayback: !!content.gifPlayback };
  return { audio: buf, mimetype: content.mimetype || 'audio/mp4', ptt: !!content.ptt };
}

// ---------- Info pengirim ----------
function waktuWib(ts) {
  const d = new Date((ts || Date.now() / 1000) * 1000 + 7 * 3600 * 1000); // WIB = UTC+7
  const p = (x) => String(x).padStart(2, '0');
  const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} WIB, ${d.getUTCDate()} ${
    bulan[d.getUTCMonth()]
  } ${d.getUTCFullYear()}`;
}

// Nomor telepon asli pengirim. WhatsApp sering memakai ID acak "@lid", jadi nomornya dicari
// dari field alternatif di kunci pesan, lalu dari daftar anggota grup.
async function senderPhone(sock, orig, ci, groupMetaData) {
  const k = (orig && orig.key) || {};
  const isGroup = String(k.remoteJid || '').endsWith('@g.us');
  const raw = isGroup
    ? [k.participantAlt, k.participantPn, k.senderPn, k.participant, ci && ci.participant]
    : [k.remoteJidAlt, k.senderPn, k.remoteJid, k.participant, ci && ci.participant];
  for (const j of raw) {
    if (j && !String(j).endsWith('@lid')) {
      const d = digits(j);
      if (d) return d;
    }
  }
  const lid = digits(k.participant || (ci && ci.participant));
  if (groupMetaData && lid) {
    const p = groupMetaData.participants.find((x) => [x.id, x.lid].filter(Boolean).map(digits).includes(lid));
    if (p && p.phoneNumber) return digits(p.phoneNumber);
    if (p && p.id && !String(p.id).endsWith('@lid')) return digits(p.id);
  }
  return lid ? `${lid} (ID tersembunyi)` : '(tidak diketahui)';
}

function myChat(sock, cfg) {
  const own = sock.user && sock.user.id ? digits(sock.user.id) : cfg.number;
  return own ? own + '@s.whatsapp.net' : null;
}

const NOT_OWNER = 'Perintah ini khusus owner bot.';
const USAGE = (cfg, name) =>
  `Balas pesan foto/video/audio "sekali lihat" dengan ${cfg.prefix}${name}, ` +
  `atau lihat daftarnya dengan ${cfg.prefix}rvolist lalu ketik ${cfg.prefix}${name} <nomor>.`;

const ERR = {
  noquote: (cfg, name) => USAGE(cfg, name),
  nomedia: () => 'Pesan yang dibalas bukan foto, video, atau audio.',
  nonum: (cfg) => `Nomor itu tidak ada. Cek daftar dengan ${cfg.prefix}rvolist.`,
  download: (cfg, name, detail) =>
    'Gagal membuka media. Biasanya karena pesan itu masuk saat penyimpanan otomatis mati, sudah kedaluwarsa di WhatsApp, atau tidak pernah sampai ke bot.' +
    (detail ? `\nPenyebab: ${String(detail).slice(0, 120)}` : ''),
  big: () => 'Media terlalu besar (maksimal 50 MB).',
};

// Ambil bahan untuk kedua perintah: { q, buf } atau { error }
async function prepare(sock, msg, args) {
  const q = resolve(msg, args);
  if (q.error) return { error: q.error };
  let buf = null;
  const f = q.entry && filePath(q.entry);
  if (f) {
    try {
      buf = fs.readFileSync(f);
    } catch (_) {}
  }
  if (!buf || !buf.length) {
    buf = await download(sock, q.target, q.content, q.type);
  }
  if (!buf || !buf.length) return { error: 'download', detail: lastDlError };
  if (buf.length > MAX_BYTES) return { error: 'big' };
  return { q, buf };
}

const kindName = { imageMessage: 'foto', videoMessage: 'video', audioMessage: 'audio' };

const commands = {
  rvo: async ({ sock, msg, args, reply, cfg, isOwner }) => {
    if (!isOwner) return reply(NOT_OWNER);
    const r = await prepare(sock, msg, args);
    if (r.error) return reply(ERR[r.error](cfg, 'rvo', r.detail));
    const { q, buf } = r;
    return sock.sendMessage(
      msg.key.remoteJid,
      buildContent(q.type, buf, q.content, q.content.caption || ''),
      { quoted: msg }
    );
  },

  rvogrup: async ({ sock, msg, args, reply, cfg, isOwner }) => {
    if (!isOwner) return reply(NOT_OWNER);
    const self = myChat(sock, cfg);
    if (!self) return reply('Nomor bot belum terbaca, coba lagi sebentar lagi.');

    // Sukses tidak membalas apa pun di chat/grup asal (diam-diam); galat dikirim ke chat sendiri.
    const fail = (text) => sock.sendMessage(self, { text: `*!rvogrup gagal*\n${text}` });

    const r = await prepare(sock, msg, args);
    if (r.error) return fail(ERR[r.error](cfg, 'rvogrup', r.detail));
    const { q, buf } = r;

    const chat = (q.target.key && q.target.key.remoteJid) || msg.key.remoteJid;
    const isGroup = String(chat).endsWith('@g.us');
    const e = q.entry || {};
    let meta = null;
    if (isGroup && !e.group) meta = await groupMeta(sock, chat);

    const nama = q.target.pushName || e.name || '(tidak diketahui)';
    const nomor = e.phone || (await senderPhone(sock, q.target, q.ci, meta));
    const grup = isGroup ? e.group || (meta && meta.subject) || '(nama grup tidak terbaca)' : 'Chat pribadi';
    const ts = e.ts || (q.target.messageTimestamp ? tsOf(q.target) : 0);
    const jam = ts ? waktuWib(ts) : '(tidak diketahui)';

    const info =
      '*Media sekali lihat*\n' +
      `Nama: ${nama}\n` +
      `No. telepon: ${nomor}\n` +
      `Grup: ${grup}\n` +
      `Jam: ${jam}`;
    const caption = q.content.caption ? `${info}\n\nKeterangan: ${q.content.caption}` : info;

    if (q.type === 'audioMessage') {
      // Audio tidak punya caption: kirim info dulu, lalu audionya
      await sock.sendMessage(self, { text: info });
      return sock.sendMessage(self, buildContent(q.type, buf, q.content, ''));
    }
    return sock.sendMessage(self, buildContent(q.type, buf, q.content, caption));
  },

  rvolist: async ({ reply, cfg, isOwner }) => {
    if (!isOwner) return reply(NOT_OWNER);
    const list = sorted();
    const status = settings.get('rvoauto', true) ? 'AKTIF' : 'MATI';
    if (!list.length) return reply(`Belum ada media sekali lihat tersimpan. Penyimpanan otomatis: ${status}.`);
    const lines = list.slice(0, LIST_SHOWN).map((e, i) => {
      const who = e.name || e.phone || '(tidak diketahui)';
      const where = e.group || (String(e.jid).endsWith('@g.us') ? 'grup' : 'Chat pribadi');
      const ok = e.file ? '' : ' ⚠️ belum tersimpan';
      return `${i + 1}. ${who} • ${where} • ${waktuWib(e.ts)} • ${kindName[e.type]}${ok}`;
    });
    return reply(
      `*Media sekali lihat tersimpan* (${list.length}, penyimpanan otomatis ${status})\n` +
        lines.join('\n') +
        `\n\nBuka: ${cfg.prefix}rvo <nomor> atau ${cfg.prefix}rvogrup <nomor>\n` +
        `Disimpan maksimal ${KEEP_DAYS} hari.`
    );
  },

  rvokirim: async ({ args, reply, cfg, isOwner }) => {
    if (!isOwner) return reply(NOT_OWNER);
    const v = (args[0] || '').toLowerCase();
    if (v !== 'on' && v !== 'off') {
      return reply(
        `Kirim otomatis media sekali lihat ke chat nomor bot sedang ${settings.get('rvokirim', false) ? 'AKTIF' : 'MATI'}. Pakai: ${cfg.prefix}rvokirim on/off`
      );
    }
    settings.set('rvokirim', v === 'on');
    return reply(`Kirim otomatis media sekali lihat ${v === 'on' ? 'diaktifkan' : 'dimatikan'}.`);
  },

  rvoauto: async ({ args, reply, cfg, isOwner }) => {
    if (!isOwner) return reply(NOT_OWNER);
    const v = (args[0] || '').toLowerCase();
    if (v !== 'on' && v !== 'off') {
      return reply(
        `Penyimpanan otomatis media sekali lihat sedang ${settings.get('rvoauto', true) ? 'AKTIF' : 'MATI'}. Pakai: ${cfg.prefix}rvoauto on/off`
      );
    }
    settings.set('rvoauto', v === 'on');
    return reply(`Penyimpanan otomatis media sekali lihat ${v === 'on' ? 'diaktifkan' : 'dimatikan'}.`);
  },
};

module.exports = { commands, init, capture, count };
