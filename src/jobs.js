// Jurnal perintah: setiap perintah yang masuk dicatat ke disk sebelum diproses, dan dihapus kalau sudah
// selesai. Kalau bot putus/mati di tengah jalan, sisa catatan dilanjutkan otomatis begitu tersambung lagi:
//   - perintah yang belum sempat dimulai ("queued")  -> dijalankan
//   - perintah yang sedang jalan ("running")         -> diulang kalau termasuk jenis yang aman diulang
//     (unduh, stiker, efek gambar, AI, dll.); selain itu pengirim diberi tahu supaya kirim ulang
const fs = require('fs');
const path = require('path');

const MAX_AGE = 15 * 60 * 1000; // lewat 15 menit dianggap basi, dibuang
const MAX_TRIES = 2; // maksimal diulang 2 kali
const MAX_BYTES = 300 * 1024; // pesan yang terlalu besar tidak dijurnal
const DONE_MAX = 400;

let dir = null;
let doneFile = null;
let resumable = new Set();
let selfResuming = new Set(); // perintah yang menyimpan kemajuannya sendiri (mis. siaran): catatan jurnalnya dibuang diam-diam
const live = new Map(); // kunci -> { entry, interrupted }
let done = []; // kunci perintah yang sudah selesai (supaya pesan kiriman ulang tidak diproses dua kali)
let doneSet = new Set();
let doneTimer = null;
let ctx = null; // { sock, cfg, exec } saat tersambung
let recovering = false;

const keyOf = (msg) => (msg.key.remoteJid || '') + '|' + msg.key.id;
const fname = (k) => k.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 160) + '.json';

// Serialisasi pesan: Buffer/Uint8Array -> base64, Long -> angka
function replacer(k, v) {
  if (v && typeof v === 'object') {
    if (v.type === 'Buffer' && Array.isArray(v.data)) return { __b64: Buffer.from(v.data).toString('base64') };
    if (v instanceof Uint8Array) return { __b64: Buffer.from(v).toString('base64') };
    if (typeof v.low === 'number' && typeof v.high === 'number' && typeof v.unsigned === 'boolean') {
      return v.high * 4294967296 + (v.low >>> 0);
    }
  }
  return v;
}
function reviver(k, v) {
  if (v && typeof v === 'object' && typeof v.__b64 === 'string') return Buffer.from(v.__b64, 'base64');
  return v;
}

function write(entry) {
  if (!dir) return false;
  try {
    const json = JSON.stringify(entry, replacer);
    if (json.length > MAX_BYTES) return false;
    const f = path.join(dir, fname(entry.k));
    fs.writeFileSync(f + '.tmp', json);
    fs.renameSync(f + '.tmp', f);
    return true;
  } catch (e) {
    console.log('Gagal mencatat perintah:', e.message);
    return false;
  }
}

function remove(k) {
  if (!dir) return;
  try {
    fs.unlinkSync(path.join(dir, fname(k)));
  } catch (_) {}
}

function flushDone() {
  doneTimer = null;
  if (!doneFile) return;
  try {
    fs.writeFileSync(doneFile, JSON.stringify(done));
  } catch (_) {}
}
function addDone(k) {
  if (doneSet.has(k)) return;
  done.push(k);
  doneSet.add(k);
  while (done.length > DONE_MAX) doneSet.delete(done.shift());
  if (!doneTimer) {
    doneTimer = setTimeout(flushDone, 2000);
    if (doneTimer.unref) doneTimer.unref();
  }
}

function init(dataDir) {
  dir = path.join(dataDir, 'jobs');
  doneFile = path.join(dir, '_done.json');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (_) {}
  try {
    done = JSON.parse(fs.readFileSync(doneFile, 'utf8'));
    if (!Array.isArray(done)) done = [];
  } catch (_) {
    done = [];
  }
  doneSet = new Set(done);
  // sisa file tmp dari proses yang mati di tengah penulisan
  try {
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.tmp')) fs.unlinkSync(path.join(dir, f));
  } catch (_) {}
}

// Daftar nama perintah yang aman diulang kalau terputus di tengah jalan.
function setResumable(names, self) {
  resumable = new Set(names);
  selfResuming = new Set(self || []);
}

// Pesan ini sudah pernah selesai diproses (mis. dikirim ulang WhatsApp setelah reconnect).
function wasDone(msg) {
  return doneSet.has(keyOf(msg));
}

// Catat pesan perintah sebelum diproses.
function enqueue(msg) {
  const k = keyOf(msg);
  const t = msg.messageTimestamp;
  const ts = Number(t && typeof t.toNumber === 'function' ? t.toNumber() : t) || Math.floor(Date.now() / 1000);
  const entry = { k, at: Date.now(), state: 'queued', cmd: null, tries: 0, msg: Object.assign({}, msg, { messageTimestamp: ts }) };
  write(entry);
  live.set(k, { entry, interrupted: false });
  return k;
}

// Tandai perintah mulai dijalankan (name = nama perintah).
function running(msg, name) {
  const st = live.get(keyOf(msg));
  if (!st) return;
  st.entry.state = 'running';
  st.entry.cmd = name;
  write(st.entry);
}

// Perintah selesai diproses. Kalau tadi sempat terputus dan bisa diulang, catatannya dipertahankan.
function finish(msg) {
  const k = keyOf(msg);
  const st = live.get(k);
  live.delete(k);
  if (!st) return;
  const keep = st.interrupted && (st.entry.state === 'queued' || resumable.has(st.entry.cmd));
  if (keep) {
    // masih ada koneksi baru? lanjutkan sekarang
    if (ctx) setTimeout(() => recover().catch(() => {}), 1000).unref();
    return;
  }
  remove(k);
  addDone(k);
}

// Koneksi putus / bot dihentikan: semua perintah yang sedang jalan ditandai terputus.
function interruptAll() {
  for (const st of live.values()) st.interrupted = true;
}

function setOpen(sock, cfg, exec) {
  ctx = sock ? { sock, cfg, exec } : null;
}

async function notify(sock, msg, text) {
  try {
    await sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg });
  } catch (_) {}
}

// Lanjutkan semua catatan yang tersisa. Dipanggil tiap bot tersambung.
async function recover() {
  if (!dir || !ctx || recovering) return;
  recovering = true;
  try {
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== '_done.json');
    } catch (_) {}
    const entries = [];
    for (const f of files) {
      try {
        const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'), reviver);
        if (e && e.k && e.msg && e.msg.key) entries.push(e);
      } catch (_) {
        try {
          fs.unlinkSync(path.join(dir, f));
        } catch (_) {}
      }
    }
    entries.sort((a, b) => a.at - b.at);
    for (const e of entries) {
      const cur = ctx;
      if (!cur) break; // putus lagi di tengah pemulihan; sisanya diteruskan di koneksi berikutnya
      if (live.has(e.k)) continue; // masih berjalan; kalau nanti selesai terputus, finish() memanggil recover lagi
      const msg = e.msg;
      const age = Date.now() - e.at;
      const label = e.cmd ? '.' + e.cmd : 'perintah';
      if (age > MAX_AGE) {
        remove(e.k);
        addDone(e.k);
        continue;
      }
      if (e.tries >= MAX_TRIES) {
        remove(e.k);
        addDone(e.k);
        await notify(cur.sock, msg, '⚠️ Permintaanmu tadi gagal diselesaikan karena koneksi bot terus terputus. Coba kirim ulang ya.');
        continue;
      }
      if (e.state === 'running' && selfResuming.has(e.cmd)) {
        remove(e.k);
        addDone(e.k);
        continue;
      }
      if (e.state === 'running' && !resumable.has(e.cmd)) {
        // tidak aman diulang (bisa terkirim dobel); minta pengirim mengulang sendiri
        remove(e.k);
        addDone(e.k);
        await notify(cur.sock, msg, `⚠️ Koneksi bot sempat terputus saat memproses ${label}. Kirim ulang kalau belum selesai.`);
        continue;
      }
      e.tries++;
      write(e);
      live.set(e.k, { entry: e, interrupted: false });
      if (age > 20000) {
        await notify(cur.sock, msg, `🔄 Koneksi sempat terputus. Melanjutkan permintaanmu tadi (${label})...`);
      }
      try {
        await cur.exec(cur.sock, msg, { resumed: true });
      } catch (err) {
        console.log('Gagal melanjutkan perintah:', err && err.message ? err.message : err);
      } finally {
        finish(msg);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  } finally {
    recovering = false;
  }
}

module.exports = { init, setResumable, wasDone, enqueue, running, finish, interruptAll, setOpen, recover, _keyOf: keyOf };
