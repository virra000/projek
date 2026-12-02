// Menyimpan video yang baru diunduh supaya bisa dijadikan audio kalau pengguna membalas
// pertanyaan bot ("Mau dijadikan audio?"). File disimpan di disk (bukan memori) dan dibatasi.
const fs = require('fs');
const path = require('path');
const baileys = require('@whiskeysockets/baileys');

const TTL = 30 * 60 * 1000; // pertanyaan berlaku 30 menit
const MAX = 5; // simpan paling banyak 5 video terakhir
const normalize =
  typeof baileys.normalizeMessageContent === 'function' ? baileys.normalizeMessageContent : (m) => m;

const map = new Map(); // id pesan pertanyaan bot -> { file, jid, at }
let dir = null;
let seq = 0;

// Daftar pertanyaan yang masih berlaku disimpan di disk (index.json), jadi balasan "ya" tetap bisa dilayani
// walau bot sempat putus/restart. File video yang tidak tercatat (sisa lama) dibersihkan.
function writeIndex() {
  if (!dir) return;
  try {
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify([...map]));
  } catch (_) {}
}

function init(dataDir) {
  dir = path.join(dataDir, 'dl');
  try {
    fs.mkdirSync(dir, { recursive: true });
    let saved = [];
    try {
      saved = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    } catch (_) {}
    for (const [id, e] of saved) {
      if (e && e.file && Date.now() - e.at < TTL && fs.existsSync(e.file)) map.set(id, e);
    }
    const keep = new Set([...map.values()].map((e) => path.basename(e.file)).concat('index.json'));
    for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.unlinkSync(path.join(dir, f));
    writeIndex();
  } catch (_) {}
}

function drop(id) {
  const e = map.get(id);
  map.delete(id);
  if (e) {
    try {
      fs.unlinkSync(e.file);
    } catch (_) {}
  }
  writeIndex();
}

function save(questionId, buffer, jid) {
  if (!dir || !questionId) return;
  const file = path.join(dir, Date.now() + '-' + seq++ + '.mp4');
  try {
    fs.writeFileSync(file, buffer);
  } catch (_) {
    return;
  }
  map.set(questionId, { file, jid, at: Date.now() });
  while (map.size > MAX) drop(map.keys().next().value);
  writeIndex();
}

function quotedId(msg) {
  const c = normalize(msg.message);
  if (!c) return null;
  const m = c.extendedTextMessage || c.imageMessage || c.videoMessage;
  return (m && m.contextInfo && m.contextInfo.stanzaId) || null;
}

// Kalau pesan ini membalas pertanyaan bot yang masih berlaku, kembalikan datanya.
function matches(msg) {
  const id = quotedId(msg);
  if (!id) return null;
  const e = map.get(id);
  if (!e) return null;
  if (Date.now() - e.at > TTL) {
    drop(id);
    return null;
  }
  return { id, file: e.file, jid: e.jid };
}

// Ambil dan hapus (hanya sekali pakai)
function take(id) {
  const e = map.get(id);
  if (!e) return null;
  map.delete(id);
  writeIndex();
  return e;
}

module.exports = { init, save, matches, take };
