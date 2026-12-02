// Balas pesan sendiri: pesan yang dikirim dari akun bot itu sendiri (fromMe).
// Pengaturan ditulis aplikasi (menu pojok kanan atas) ke BOT_DATA_DIR/selfreply.json
// dan dibaca ulang tiap pesan, jadi perubahan langsung berlaku tanpa restart bot.
const fs = require('fs');
const pending = require('./pending');
const path = require('path');

const DEFAULTS = { enabled: true, scope: 'all', filter: 'none', list: '' };
const sent = new Set();
const lastLog = new Map();
let file = null;

function init(dir) {
  file = path.join(dir, 'selfreply.json');
}

// Catat id pesan yang dikirim bot sendiri supaya tidak dibalas lagi (cegah looping)
function markSent(id) {
  if (!id) return;
  sent.add(id);
  if (sent.size > 500) sent.delete(sent.values().next().value);
}

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    return { ...DEFAULTS };
  }
}

// Bentuk pembanding untuk nomor / ID grup (0812... dianggap 62812...)
function forms(s) {
  const base = String(s).trim().toLowerCase().split('@')[0].split(':')[0].replace(/[^a-z0-9-]/g, '');
  let digits = base.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  return [base, digits].filter(Boolean);
}

// Nomor telepon dinormalkan: hanya angka, awalan 0 dianggap 62 (0812... = 62812...)
function phone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}

function mask(s) {
  const d = String(s || '');
  return d.length > 4 ? '***' + d.slice(-4) : d || '(kosong)';
}

function parseList(list) {
  return String(list || '')
    .split(/[,\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function textOf(msg) {
  const m = msg.message || {};
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    ''
  ).trim();
}

// id pesan yang dikutip (di-reply) oleh sebuah pesan
function quotedId(msg) {
  const m = msg.message || {};
  const c = m.ephemeralMessage ? m.ephemeralMessage.message || {} : m;
  const x = c.extendedTextMessage || c.imageMessage || c.videoMessage || c.audioMessage || c.stickerMessage;
  return (x && x.contextInfo && x.contextInfo.stanzaId) || null;
}

// Pesan ini membalas (reply) pesan yang dikirim bot sendiri?
function repliesToBot(msg) {
  const q = quotedId(msg);
  return !!q && sent.has(q);
}

// Alasan pesan dari akun sendiri TIDAK diproses (null = boleh diproses).
// Pesan fromMe yang BUKAN balasan otomatis bot pasti diketik pemilik akun dari HP-nya,
// jadi selalu diproses (perintah, jawaban game/kuis, balasan "ya" ke pertanyaan bot, dst.).
// Hanya balasan otomatis kata kunci yang masih mengikuti pengaturan di aplikasi (lihat autoAllowed).
function why(msg) {
  if (!msg.key.fromMe) return 'bukan pesan dari akun sendiri';
  if (sent.has(msg.key.id)) return 'BOT_SENDIRI'; // balasan bot sendiri, sengaja diabaikan
  const jid = msg.key.remoteJid || '';
  if (!jid || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return 'chat status/broadcast/channel';
  return null;
}

// Balasan otomatis kata kunci untuk pesan dari akun sendiri: ikut pengaturan "Balas pesan sendiri".
// Membalas pesan bot sendiri selalu boleh. Nomor bot/owner tidak perlu cocok, karena pesan
// fromMe memang selalu dari pemilik akun.
function autoAllowed(msg) {
  if (!msg.key.fromMe) return true;
  if (repliesToBot(msg)) return true;
  const c = load();
  if (!c.enabled) return false;
  const jid = msg.key.remoteJid || '';
  const group = jid.endsWith('@g.us');
  if (c.scope === 'group' && !group) return false;
  if (c.scope === 'private' && group) return false;
  if (c.filter === 'none') return true;
  const targets = forms(jid);
  const inList = parseList(c.list).some((e) => forms(e).some((f) => targets.includes(f)));
  return c.filter === 'only' ? inList : !inList;
}

// Apakah pesan yang dikirim dari akun ini sendiri (fromMe) boleh diproses bot?
// Kalau tidak, alasannya dicatat di log (maksimal sekali per 5 detik per alasan)
// supaya gampang dicari kenapa bot tidak membalas.
function allowed(msg, cfg) {
  const reason = why(msg);
  if (reason === null) return true;
  if (reason !== 'BOT_SENDIRI') {
    const now = Date.now();
    if (now - (lastLog.get(reason) || 0) > 5000) {
      lastLog.set(reason, now);
      console.log('Pesan sendiri dilewati: ' + reason);
    }
  }
  return false;
}

module.exports = { init, markSent, allowed, autoAllowed };
