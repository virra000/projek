// Menyimpan status sistem yang masih berjalan (game, absen, poll, giveaway, captcha, dst.) ke disk
// supaya tidak hilang saat bot putus/restart, lalu menyambungkannya lagi begitu bot terhubung.
//
// Cara pakai di sebuah modul:
//   persist.register('nama', {
//     dump: () => ({ games }),                 // objek berisi Map/Set/data biasa yang mau disimpan
//     load: (d) => { for (const [k, v] of d.games || []) games.set(k, v); },   // dipanggil saat bot mulai
//     resume: (sock) => { ... },               // dipanggil TIAP bot (re)connect: pasang ulang timer pakai sock baru
//   });
// Map dan Set disimpan apa adanya. Timer (setTimeout) dan fungsi tidak ikut disimpan; pasang ulang di resume().
const fs = require('fs');
const path = require('path');

const regs = new Map(); // nama -> { dump, load, resume }
let file = null;
let stored = {};
let lastJson = '';
let liveSock = null;
let ticker = null;

function replacer(k, v) {
  if (v instanceof Map) return { __t: 'Map', v: [...v] };
  if (v instanceof Set) return { __t: 'Set', v: [...v] };
  if (typeof v === 'function') return undefined;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const n = v.constructor && v.constructor.name;
    if (n === 'Timeout' || n === 'Immediate') return undefined; // timer tidak bisa disimpan
  }
  return v;
}

function reviver(k, v) {
  if (v && typeof v === 'object' && v.__t === 'Map' && Array.isArray(v.v)) return new Map(v.v);
  if (v && typeof v === 'object' && v.__t === 'Set' && Array.isArray(v.v)) return new Set(v.v);
  return v;
}

function loadOne(name, reg) {
  if (!(name in stored)) return;
  try {
    reg.load(stored[name] || {});
  } catch (e) {
    console.log(`Gagal memulihkan status "${name}":`, e.message);
  }
}

function register(name, reg) {
  regs.set(name, reg);
  if (file) loadOne(name, reg); // modul yang baru dimuat setelah init()
}

function init(dataDir) {
  file = path.join(dataDir, 'state.json');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch (_) {}
  try {
    stored = JSON.parse(fs.readFileSync(file, 'utf8'), reviver) || {};
  } catch (_) {
    stored = {};
  }
  lastJson = '';
  for (const [name, reg] of regs) loadOne(name, reg);
  if (!ticker) {
    ticker = setInterval(() => snapshot(), 5000);
    if (ticker.unref) ticker.unref();
  }
}

// Tulis status terbaru ke disk (hanya kalau ada perubahan).
function snapshot() {
  if (!file) return;
  const out = {};
  for (const [name, reg] of regs) {
    try {
      out[name] = reg.dump();
    } catch (e) {
      console.log(`Gagal menyimpan status "${name}":`, e.message);
    }
  }
  let json;
  try {
    json = JSON.stringify(out, replacer);
  } catch (e) {
    console.log('Gagal menyimpan status:', e.message);
    return;
  }
  if (json === lastJson) return;
  try {
    fs.writeFileSync(file + '.tmp', json);
    fs.renameSync(file + '.tmp', file);
    lastJson = json;
  } catch (e) {
    console.log('Gagal menulis state.json:', e.message);
  }
}

// Dipanggil index.js setiap bot (re)connect, dengan socket yang BARU.
function resume(sock) {
  liveSock = sock;
  for (const [name, reg] of regs) {
    if (typeof reg.resume !== 'function') continue;
    try {
      reg.resume(sock);
    } catch (e) {
      console.log(`Gagal melanjutkan "${name}":`, e.message);
    }
  }
}

// Socket yang sedang aktif (null kalau sedang putus). Pakai ini di timer, bukan socket lama.
const sock = () => liveSock;
function detach() {
  liveSock = null;
  snapshot();
}

// Kirim pesan lewat socket yang sedang aktif; kalau lagi putus, tunggu sampai tersambung (maks 2 menit).
async function say(jid, content, opts) {
  const deadline = Date.now() + 120000;
  while (!liveSock && Date.now() < deadline) await new Promise((r) => setTimeout(r, 2000));
  if (!liveSock) return null;
  return liveSock.sendMessage(jid, content, opts).catch(() => null);
}

module.exports = { register, init, snapshot, resume, sock, detach, say, _replacer: replacer, _reviver: reviver };
