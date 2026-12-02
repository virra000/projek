// Cache pesan (dibatasi) supaya pesan yang dihapus bisa dipulihkan dan pesan yang gagal didekripsi
// bisa dikirim ulang. Disimpan ke disk (store.json di folder data bot) supaya tidak hilang saat
// bot restart. Dihapus lewat menu "Hapus data bot" di aplikasi.
const fs = require('fs');
const path = require('path');
let B = null;
try {
  B = require('@whiskeysockets/baileys').BufferJSON || null; // supaya Buffer (kunci media, thumbnail) ikut tersimpan
} catch (_) {}
const MAX = 1000;
const cache = new Map();

// Log ringan: hanya kunci pesan (bukan isinya), supaya bisa menyimpan jauh lebih banyak.
// Dipakai !de untuk menghapus pesan seseorang di grup.
const KEY_MAX = 6000;
const keyLog = [];

function save(msg) {
  if (!msg || !msg.key || !msg.key.id) return;
  cache.set(msg.key.id, msg);
  markDirty();
  if (cache.size > MAX) cache.delete(cache.keys().next().value);
  const k = msg.key;
  if (!k.fromMe && k.remoteJid && k.remoteJid.endsWith('@g.us')) {
    keyLog.push({
      remoteJid: k.remoteJid,
      id: k.id,
      participant: k.participant,
      participantAlt: k.participantAlt,
      participantPn: k.participantPn,
      senderPn: k.senderPn,
      t: Date.now(),
    });
    if (keyLog.length > KEY_MAX) keyLog.splice(0, keyLog.length - KEY_MAX);
  }
}

// Pesan yang DIKIRIM bot, disimpan terpisah (tidak ikut antidelete). Dipakai Baileys untuk
// mengirim ulang pesan saat HP penerima gagal mendekripsi dan meminta ulang (retry);
// tanpa ini pesan tertahan di "Menunggu pesan ini".
const SENT_MAX = 800;
const sentCache = new Map();
function saveSent(res) {
  if (!res || !res.key || !res.key.id || !res.message) return;
  sentCache.set(res.key.id, res);
  markDirty();
  if (sentCache.size > SENT_MAX) sentCache.delete(sentCache.keys().next().value);
}
function getSent(id) {
  return sentCache.get(id);
}

// Indeks suara stiker bersuara: AudioMessage mentah (protobuf, kecil) disimpan per id pesan dan per hash stiker.
// WhatsApp membuang suara dari salinan stiker yang dibalas/diteruskan, dan stiker buatan bot sendiri dikirim lewat
// relayMessage (tidak masuk cache biasa), jadi suaranya dicatat di sini dan ikut tersimpan ke disk (tahan restart).
const SND_MAX = 600;
const sounds = new Map(); // kunci -> base64
function saveSound(keys, raw) {
  if (!raw || !raw.length) return;
  const b64 = Buffer.from(raw).toString('base64');
  let changed = false;
  for (const k of keys) {
    if (!k) continue;
    if (sounds.get(k) !== b64) {
      sounds.delete(k);
      sounds.set(k, b64);
      changed = true;
    }
  }
  while (sounds.size > SND_MAX) sounds.delete(sounds.keys().next().value);
  if (changed) markDirty();
}
function getSound(key) {
  const v = key && sounds.get(key);
  return v ? Buffer.from(v, 'base64') : null;
}

// ---------- simpan / muat dari disk ----------
let file = null;
let dirty = false;
let timer = null;

function markDirty() {
  dirty = true;
}

function flush() {
  if (!file || !dirty) return;
  try {
    let out = { cache: [...cache], sent: [...sentCache], keys: keyLog, sounds: [...sounds] };
    let json = JSON.stringify(out, B ? B.replacer : undefined);
    if (json.length > 20 * 1024 * 1024) {
      // terlalu besar: simpan separuh terbaru saja
      out = { cache: [...cache].slice(-300), sent: [...sentCache].slice(-300), keys: keyLog.slice(-2000), sounds: [...sounds] };
      json = JSON.stringify(out, B ? B.replacer : undefined);
    }
    fs.writeFileSync(file + '.tmp', json);
    fs.renameSync(file + '.tmp', file);
    dirty = false;
  } catch (e) {
    console.log('Gagal menyimpan store.json:', e.message);
  }
}

function init(dataDir) {
  file = path.join(dataDir, 'store.json');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch (_) {}
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'), B ? B.reviver : undefined) || {};
    for (const [k, v] of d.cache || []) cache.set(k, v);
    for (const [k, v] of d.sent || []) sentCache.set(k, v);
    for (const k of d.keys || []) keyLog.push(k);
    for (const [k, v] of d.sounds || []) sounds.set(k, v);
  } catch (_) {
    // belum ada / rusak: mulai kosong
  }
  if (!timer) {
    timer = setInterval(flush, 10000);
    if (timer.unref) timer.unref();
  }
}

function keysOf(jid) {
  return keyLog.filter((k) => k.remoteJid === jid);
}

function get(id) {
  return cache.get(id);
}

function all() {
  return [...cache.values()];
}

module.exports = { init, flush, save, get, all, keysOf, saveSent, getSent, saveSound, getSound };
