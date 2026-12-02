// Bot WhatsApp untuk WaRescue (Baileys).
// Config dari environment yang diisi aplikasi: BOT_NUMBER, BOT_PREFIX, BOT_OWNER, BOT_DATA_DIR
require('./polyfill'); // harus pertama, sebelum Baileys dimuat
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  Browsers,
  generateMessageID,
} = require('@whiskeysockets/baileys');
const { handleMessage, getText } = require('./handler');
const fokus = require('./fokus');
const jobs = require('./jobs');
const fotoseru = require('./fotoseru');
const persist = require('./persist');
const { onRevoke } = require('./antidelete');
const store = require('./store');
const settings = require('./settings');
const selfreply = require('./selfreply');
const pending = require('./pending');
const group = require('./group');
const security = require('./security');
const guardian = require('./guardian');
const protect = require('./protect');
const admin = require('./admin');
const ai = require('./ai');
const rvo = require('./rvo');
const promo = require('./promo');
const antiban = require('./antiban');
const antistroll = require('./antistroll');
const grupplus = require('./grupplus');

// libsignal (di dalam Baileys) mencetak seluruh stack trace lewat console untuk setiap
// pesan yang gagal didekripsi ("MessageCounterError", "Bad MAC"). Itu terjadi normal saat
// sinkronisasi pesan lama/offline setelah (re)connect dan tidak menghentikan bot, tapi
// membanjiri log. Disaring di sini dan tidak dicetak lagi (tanpa ringkasan berkala).
const NOISE = [
  /Failed to decrypt message with any known session/,
  /^Session error:/,
  /MessageCounterError/,
  /Bad MAC/,
  /Closing open session in favor of incoming prekey bundle/,
  /Closing session:/,
  /Removing old closed session/,
  /Migrating session to:/,
  /pesan lama tidak bisa didekripsi/, // ringkasan lama (versi sebelumnya), tidak boleh muncul lagi
  /abaikan saja/,
  /Decrypted message with closed session/, // info biasa dari libsignal: pesan BERHASIL didekripsi, bukan error
];
let suppressed = 0;
for (const level of ['log', 'info', 'warn', 'error']) {
  const orig = console[level].bind(console);
  console[level] = (...args) => {
    const first = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].message) || '';
    if (NOISE.some((re) => re.test(first))) {
      suppressed++;
      return;
    }
    orig(...args);
  };
}
const cfg = {
  number: (process.env.BOT_NUMBER || '').replace(/\D/g, ''),
  prefix: process.env.BOT_PREFIX || '.',
  owner: (process.env.BOT_OWNER || '').replace(/\D/g, ''),
  dataDir: process.env.BOT_DATA_DIR || path.join(process.cwd(), 'session'),
};

settings.init(cfg.dataDir);
// Bawaan prefix sekarang titik (.). Sekali saja: kalau owner belum pernah mengatur prefix lewat !setprefix, pakai titik.
if (!settings.get('prefixMigrated', false)) {
  if (!settings.get('prefix', null)) settings.set('prefix', '.');
  settings.set('prefixMigrated', true);
}
admin.applyPrefix(cfg);
selfreply.init(cfg.dataDir);
pending.init(cfg.dataDir);
jobs.init(cfg.dataDir);
store.init(cfg.dataDir); // cache pesan tersimpan di disk
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { try { store.flush(); persist.snapshot(); } catch (_) {} process.exit(0); });
process.on('exit', () => { try { store.flush(); persist.snapshot(); } catch (_) {} });
persist.init(cfg.dataDir); // memulihkan game/absen/poll/captcha yang belum selesai
ai.init(cfg.dataDir);
protect.init(cfg);
rvo.init(cfg);

let reconnectTimer = null;
let currentSock = null;
let retries = 0;
let stopped = false;
let pairingCodes = 0; // kode pairing yang sudah diminta tanpa berhasil tersambung (cegah banjir permintaan ke WhatsApp)
let replacedCount = 0; // berapa kali sesi ini "diganti" perangkat lain secara beruntun

const MAX_PAIRING_CODES = 4;
const REASONS = {
  401: 'tautan dicabut dari HP (logged out)',
  403: 'ditolak WhatsApp (forbidden)',
  405: 'ditolak WhatsApp (versi usang / nomor dibatasi sementara)',
  408: 'koneksi/QR kedaluwarsa (timeout)',
  411: 'data multi-perangkat tidak cocok',
  428: 'koneksi ditutup server',
  440: 'sesi dipakai di tempat lain (connection replaced)',
  500: 'sesi login rusak (bad session)',
  503: 'server WhatsApp sedang sibuk',
  515: 'restart normal setelah penautan',
};
// ---------- Sesi login WhatsApp: dijaga supaya TIDAK perlu ditautkan ulang ----------
// Sesi (folder auth) HANYA dihapus kalau: (1) kamu menekan Reset, atau (2) WhatsApp memang mencabut tautan
// (kode 401 berulang 3x setelah dicoba lagi) -> itu pun dipindah ke auth.dicabut, bukan dihapus.
// Putus jaringan, HP restart, aplikasi dimatikan paksa, update aplikasi, kode 500 "sesi rusak", dan Stop
// tidak pernah menghapus sesi. creds.json dicadangkan otomatis ke creds.backup.json setiap berubah, jadi
// kalau creds.json rusak/kosong karena proses mati saat menulis, otomatis dipulihkan dari cadangan.
const authPath = () => path.join(cfg.dataDir, 'auth');
const credsFile = () => path.join(authPath(), 'creds.json');
const credsBak = () => path.join(cfg.dataDir, 'creds.backup.json');
const MAX_REVOKED = 3; // 401 beruntun yang harus terjadi sebelum sesi dianggap benar-benar dicabut
let revokedCount = 0;
let badSessionCount = 0;
let loggingOut = false; // true hanya saat tombol Reset memutus tautan
let credsFlush = Promise.resolve();

function atomicWrite(file, txt) {
  const tmp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, txt); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file); // rename atomik: file tujuan selalu utuh (lama atau baru), tidak pernah setengah tertulis
}

function readCreds(file) {
  try {
    const txt = fs.readFileSync(file, 'utf8');
    if (!txt || !txt.trim()) return null;
    const o = JSON.parse(txt);
    return o && typeof o === 'object' && o.noiseKey && o.signedIdentityKey ? { txt, registered: !!o.registered } : null;
  } catch (_) { return null; }
}

// Dipanggil sebelum membuka sesi: kalau creds.json hilang/rusak/kosong tetapi cadangan masih ada, pulihkan.
function ensureCreds() {
  try {
    const main = readCreds(credsFile());
    const bak = readCreds(credsBak());
    if (bak && bak.registered && (!main || !main.registered)) {
      atomicWrite(credsFile(), bak.txt);
      console.log(`[${cfg.number}] creds.json rusak/hilang -> sesi login dipulihkan dari cadangan (tidak perlu tautkan ulang).`);
    }
  } catch (e) { console.log(`[${cfg.number}] Gagal memulihkan sesi dari cadangan:`, e.message); }
}

// Setelah creds.json tersimpan dan terbukti utuh, salin ke cadangan (hanya kalau sudah tertaut).
function snapshotCreds() {
  const main = readCreds(credsFile());
  if (!main || !main.registered) return;
  const bak = readCreds(credsBak());
  if (!bak || bak.txt !== main.txt) atomicWrite(credsBak(), main.txt);
}

// Bungkus saveCreds bawaan Baileys: penyimpanan berurutan (tidak saling tabrak) + cadangan otomatis.
function wrapSaveCreds(saveCreds) {
  return () => {
    credsFlush = credsFlush.catch(() => {}).then(() => saveCreds()).then(snapshotCreds)
      .catch((e) => console.log(`[${cfg.number}] Gagal menyimpan sesi:`, e && e.message ? e.message : e));
    return credsFlush;
  };
}

// WhatsApp memang mencabut tautan (401 terkonfirmasi): jangan hapus, pindahkan ke auth.dicabut
// supaya Start berikutnya bisa meminta kode pairing baru dan sesi lama masih ada kalau diperlukan.
function archiveAuth() {
  const dest = path.join(cfg.dataDir, 'auth.dicabut');
  try {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    if (fs.existsSync(authPath())) fs.renameSync(authPath(), path.join(dest, 'auth'));
    if (fs.existsSync(credsBak())) fs.renameSync(credsBak(), path.join(dest, 'creds.backup.json'));
  } catch (e) {
    console.log(`[${cfg.number}] Gagal mengarsipkan sesi lama, dihapus saja:`, e.message);
    wipeAuth();
  }
}

// Hapus total (dipakai tombol Reset atau sesi yang belum pernah tertaut).
function wipeAuth() {
  try { fs.rmSync(authPath(), { recursive: true, force: true }); } catch (e) { console.log(`[${cfg.number}] Gagal hapus sesi:`, e.message); }
  try { fs.rmSync(credsBak(), { force: true }); } catch (_) {}
}

// Slot (layar) tempat sesi ini berjalan: 1 = nomor pertama, 2 = nomor kedua.
// Status tiap slot dibaca runner (main.js) lalu ditampilkan di layar masing-masing.
const slot = String(process.env.BOT_SLOT || '1');
global.__botState = global.__botState || {};
global.__bots = global.__bots || {};
function setState(state, extra) {
  global.__botState[slot] = Object.assign({ number: cfg.number, state, t: Date.now() }, extra || {});
}

// Id pesan yang sudah diproses, supaya pesan yang sama tidak diproses dua kali
// (bisa terjadi karena pesan dari HP sendiri kadang datang lewat dua jalur).
const seen = new Set();
function alreadySeen(msg) {
  const k = (msg.key.remoteJid || '') + '|' + msg.key.id;
  if (seen.has(k)) return true;
  seen.add(k);
  if (seen.size > 1000) seen.delete(seen.values().next().value);
  return false;
}

// Penanda terpisah supaya stiker susulan tidak diperiksa antistroll dua kali (tidak mengganggu alreadySeen)
const stromSet = new Set();
function stromSeen(msg) {
  const k = (msg.key.remoteJid || '') + '|' + msg.key.id;
  if (stromSet.has(k)) return true;
  stromSet.add(k);
  if (stromSet.size > 1000) stromSet.delete(stromSet.values().next().value);
  return false;
}

function msgAgeSec(msg) {
  const t = msg.messageTimestamp;
  const n = Number(t && typeof t.toNumber === 'function' ? t.toNumber() : t);
  return n ? Date.now() / 1000 - n : Infinity;
}

function scheduleRestart(minDelay) {
  if (stopped || reconnectTimer) return; // cegah beberapa koneksi berjalan bersamaan
  const base = Math.min(2000 * 2 ** retries, 60000);
  const delay = Math.max(minDelay || 0, base) + Math.floor(Math.random() * 1000);
  retries++;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (stopped) return;
    start().catch((e) => {
      console.log('Gagal start:', e);
      scheduleRestart();
    });
  }, delay);
}

// ---------- Penjaga koneksi: bot tidak boleh "tersambung semu" atau macet ----------
// Status yang tidak boleh disambung ulang otomatis oleh penjaga/pengawas (butuh tindakan pengguna: tekan Start)
const NO_AUTO = new Set(['loggedout', 'pairing', 'stopped', 'conflict', 'paused']);
let lastAttemptAt = 0;
let healthTimer = null;
let lastProbeAt = 0;
let probing = false;

function curState() {
  return (global.__botState[slot] || {}).state || '';
}
function curStateAge() {
  return Date.now() - ((global.__botState[slot] || {}).t || Date.now());
}

// Bongkar koneksi lama (kalau ada) lalu sambung ulang segera.
function forceRestart(reason) {
  if (stopped) return;
  console.log(`[${cfg.number}] Penjaga koneksi: ${reason} -> sambung ulang.`);
  const old = currentSock;
  currentSock = null;
  try {
    if (old) {
      old.ev.removeAllListeners();
      old.end(undefined);
    }
  } catch (e) { /* abaikan */ }
  jobs.setOpen(null);
  jobs.interruptAll();
  persist.detach();
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  setState('reconnecting');
  retries = 0;
  scheduleRestart();
}

// Uji apakah koneksi benar-benar hidup (ping ke server WhatsApp, sama seperti keep-alive Baileys).
async function probeConnection() {
  const sock = currentSock;
  if (!sock || probing || typeof sock.query !== 'function') return;
  probing = true;
  lastProbeAt = Date.now();
  try {
    await Promise.race([
      sock.query({ tag: 'iq', attrs: { to: '@s.whatsapp.net', type: 'get', xmlns: 'w:p' }, content: [{ tag: 'ping', attrs: {} }] }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('ping timeout')), 25000)),
    ]);
  } catch (e) {
    if (sock === currentSock && curState() === 'connected') forceRestart('ping gagal (' + (e && e.message) + ')');
  } finally {
    probing = false;
  }
}

function startHealthTimer() {
  if (healthTimer) return;
  healthTimer = setInterval(() => {
    if (stopped) return;
    const st = curState();
    if (NO_AUTO.has(st)) return;
    if (st === 'connected') {
      if (Date.now() - lastProbeAt > 4 * 60 * 1000) probeConnection();
      return;
    }
    // connecting / reconnecting terlalu lama tanpa hasil -> paksa ulang
    if (curStateAge() > 4 * 60 * 1000) forceRestart('macet di status ' + st);
  }, 60 * 1000);
  if (healthTimer.unref) healthTimer.unref();
}

// Dipanggil runner saat jaringan HP kembali / alarm pengawas Android: sambung ulang cepat bila perlu.
function kick() {
  if (stopped) return 'stopped';
  const st = curState();
  if (NO_AUTO.has(st)) return st;
  if (st === 'connected') {
    if (Date.now() - lastProbeAt > 30 * 1000) probeConnection();
    return 'probe';
  }
  if (Date.now() - lastAttemptAt < 75 * 1000) return 'wait'; // beri waktu koneksi yang sedang berjalan
  forceRestart('jaringan kembali / pengawas Android');
  return 'restart';
}

// Ambil nomor revisi WhatsApp Web yang SEDANG berlaku langsung dari web.whatsapp.com (sama seperti
// fetchLatestWaWebVersion milik Baileys, tapi tidak bergantung pada ada/tidaknya fungsi itu di versi Baileys ini).
function fetchWaWebVersion() {
  return new Promise((resolve, reject) => {
    const https = require('https');
    const req = https.get('https://web.whatsapp.com/sw.js', {
      headers: {
        'sec-fetch-site': 'same-origin',
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; if (data.length > 3e6) req.destroy(new Error('terlalu besar')); });
      res.on('end', () => {
        const m = data.match(/\\?"client_revision\\?":\s*(\d+)/);
        if (m) resolve([2, 3000, Number(m[1])]); else reject(new Error('client_revision tidak ditemukan'));
      });
    });
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error('timeout')));
  });
}

// Versi WhatsApp Web yang dikirim bot HARUS yang sedang diterima WhatsApp. Kalau usang, WhatsApp menolak dengan
// kode 405 sebelum kode pairing muncul. Urutan: web.whatsapp.com -> fetchLatestWaWebVersion -> versi tersimpan
// -> terakhir baru konstanta Baileys (fetchLatestBaileysVersion hanya membaca konstanta di repo yang bisa tertinggal).
async function resolveVersion() {
  const cacheFile = path.join(cfg.dataDir, 'wa-version.json');
  const valid = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isInteger(n) && n >= 0);
  const timed = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  const save = (v) => {
    try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify({ version: v, t: Date.now() })); } catch (_) {}
  };
  const sources = [
    ['web.whatsapp.com', () => fetchWaWebVersion()],
    ['Baileys WaWeb', () => (typeof fetchLatestWaWebVersion === 'function' ? fetchLatestWaWebVersion({}).then((r) => (r && !r.error ? r.version : null)) : null)],
  ];
  for (const [name, fn] of sources) {
    try {
      const v = await timed(Promise.resolve(fn()), 10000);
      if (valid(v)) {
        console.log(`[${cfg.number}] Versi WhatsApp Web: ${v.join('.')} (${name})`);
        save(v);
        return v;
      }
    } catch (e) {
      console.log(`[${cfg.number}] Cek versi WhatsApp via ${name} gagal: ${e && e.message}`);
    }
  }
  try {
    const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (valid(c.version)) {
      console.log(`[${cfg.number}] Pakai versi WhatsApp tersimpan: ${c.version.join('.')}`);
      return c.version;
    }
  } catch (_) {}
  try {
    const r = await timed(fetchLatestBaileysVersion(), 8000);
    if (r && valid(r.version)) {
      console.log(`[${cfg.number}] Pakai versi bawaan Baileys: ${r.version.join('.')} (bisa ditolak WhatsApp dengan kode 405 kalau sudah usang)`);
      return r.version;
    }
  } catch (_) {}
  return undefined;
}

let starting = false;
async function start() {
  if (starting) return; // cegah dua koneksi dibuat bersamaan (mis. Start ditekan saat sedang menyambung)
  starting = true;
  try {
    await startInner();
  } finally {
    starting = false;
  }
}

async function startInner() {
  if (stopped) return;
  setState('connecting');
  lastAttemptAt = Date.now();
  startHealthTimer();
  await credsFlush.catch(() => {}); // pastikan penyimpanan sesi terakhir (mis. setelah penautan) sudah selesai ditulis
  ensureCreds();
  const { state, saveCreds: rawSaveCreds } = await useMultiFileAuthState(authPath());
  const saveCreds = wrapSaveCreds(rawSaveCreds);
  // Versi WhatsApp Web terbaru. Versi bawaan Baileys bisa usang (WhatsApp lalu menolak penautan dan bot
  // menyambung ulang terus), jadi: coba ambil yang terbaru -> simpan di disk -> kalau gagal pakai simpanan terakhir.
  const version = await resolveVersion();

  // Cache untuk Baileys: hitungan percobaan ulang pesan (supaya pesan yang gagal sampai ke anggota
  // grup dikirim ulang dengan benar) dan metadata grup (daftar anggota/perangkat tidak diambil ulang
  // tiap balasan, jadi balasan ke grup besar sampai ke semua anggota dan lebih cepat).
  const retryMap = new Map();
  const msgRetryCounterCache = {
    get: (k) => retryMap.get(k),
    set: (k, v) => { retryMap.set(k, v); if (retryMap.size > 5000) retryMap.delete(retryMap.keys().next().value); },
    del: (k) => retryMap.delete(k),
    flushAll: () => retryMap.clear(),
  };
  const groupCache = new Map();
  const cachedGroupMetadata = async (jid) => {
    const c = groupCache.get(jid);
    return c && Date.now() - c.t < 5 * 60 * 1000 ? c.m : undefined;
  };

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    msgRetryCounterCache,
    cachedGroupMetadata,
    maxMsgRetryCount: 5,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: !cfg.number,
    // WhatsApp menolak tautan lewat kode pairing kalau nama browser tidak dikenali,
    // jadi pakai identitas browser standar (bukan nama buatan sendiri).
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    keepAliveIntervalMs: 20000, // ping lebih sering supaya koneksi mati cepat ketahuan lalu disambung ulang
    connectTimeoutMs: 60000,
    // Dipakai Baileys untuk mengirim ulang / meminta ulang pesan saat dekripsi gagal.
    getMessage: async (key) => {
      const m = store.get(key.id) || store.getSent(key.id);
      return m ? m.message : undefined;
    },
  });

  currentSock = sock;

  // Catat id setiap pesan yang dikirim bot, supaya saat nomor bot = nomor owner
  // pesan bot sendiri tidak diproses lagi sebagai pesan masuk (mencegah looping).
  const rawSend = sock.sendMessage.bind(sock);
  const sendInner = async (...args) => {
    // Tentukan id pesan lebih dulu dan catat SEBELUM dikirim. Kalau nomor bot = nomor owner,
    // gema pesan bot sendiri kadang tiba sebelum sendMessage selesai; tanpa ini bot bisa
    // memproses balasannya sendiri dan membalas lagi (spam).
    if (!args[2] || !args[2].messageId) {
      const mid = generateMessageID();
      args[2] = { ...(args[2] || {}), messageId: mid };
      selfreply.markSent(mid);
    }
    // Promosi saluran: balasan tampil sebagai pesan diteruskan dari saluran (kalau diatur lewat !setpromosi)
    let res;
    promo.ensure(sock).catch(() => {}); // ambil nama + foto saluran di latar belakang, tidak menahan balasan
    const decorated = promo.decorate(args[1], args[0]);
    if (decorated !== args[1]) {
      const rest = args.slice(2);
      try {
        res = await rawSend(args[0], decorated, ...rest);
      } catch (e1) {
        try {
          // gagal (mis. kartu tautan ditolak): kirim ulang tetap "Diteruskan" dari saluran, tanpa kartu
          res = await rawSend(args[0], promo.decorate(args[1], args[0], true), ...rest);
        } catch (e2) {
          // wajib tetap "Diteruskan" dari saluran: coba sekali lagi setelah jeda, tidak pernah kirim polos
          await new Promise((r) => setTimeout(r, 1500));
          res = await rawSend(args[0], promo.decorate(args[1], args[0], true), ...rest);
        }
      }
    } else {
      res = await rawSend(...args);
    }
    if (res && res.key) {
      selfreply.markSent(res.key.id);
      store.saveSent(res);
      const f = decorated && decorated.contextInfo && decorated.contextInfo.forwardedNewsletterMessageInfo;
      if (f) promo.remember(res.key.id, f.serverMessageId);
    }
    return res;
  };
  // Balasan dikirim LANGSUNG tanpa antrean/jeda buatan (realtime).
  // .antibanwa on: pesan keluar diberi jeda acak + batas per menit (lihat antiban.js). Kalau mati = langsung kirim seperti biasa.
  sock.sendMessage = (...args) => antiban.wrap(sock, sendInner, args);

  // GERBANG "BOT MATI DI GRUP": kalau .botgrup off (atau semua off / .botoff) aktif untuk sebuah grup, semua kiriman bot ke grup itu
  // dibuang (balasan, welcome, pemberitahuan, antistroll, pengingat, timer game, status mengetik, dll.).
  // Yang masih boleh: balasan untuk perintah owner/co-owner (supaya owner bisa menyalakannya lagi).
  const fakeSent = (jid) => ({ key: { remoteJid: jid, fromMe: true, id: 'DIBLOKIR-BOT-MATI' }, message: {}, blocked: true });
  // Lapis kedua: tiap pesan yang SENGAJA dikirim lewat gerbang di atas dicatat id-nya. Kalau ada pesan dari bot di grup yang botnya mati
  // tapi id-nya TIDAK tercatat (bocor lewat jalur lain), langsung dihapus saat itu juga (lihat messages.upsert).
  const sentOk = new Set();
  const noteSent = (id) => {
    sentOk.add(id);
    if (sentOk.size > 3000) sentOk.delete(sentOk.values().next().value);
  };
  const ID_PREFIX = String(generateMessageID()).slice(0, 4); // awalan id buatan Baileys (pesan ketikan manual dari HP punya awalan lain)
  const withId = (jid, opts) => {
    if (!String(jid).endsWith('@g.us')) return opts;
    const o = { ...(opts || {}) };
    if (!o.messageId) o.messageId = generateMessageID();
    selfreply.markSent(o.messageId); // sama seperti sendInner: cegah bot memproses gema pesannya sendiri
    noteSent(o.messageId);
    return o;
  };
  const gateRawSend = sock.sendMessage;
  sock.sendMessage = (jid, content, opts, ...rest) =>
    admin.muteSend(jid) ? Promise.resolve(fakeSent(jid)) : gateRawSend(jid, content, withId(jid, opts), ...rest);
  if (typeof sock.relayMessage === 'function') {
    const rawRelay = sock.relayMessage;
    sock.relayMessage = (jid, message, opts, ...rest) =>
      admin.muteSend(jid) ? Promise.resolve('') : rawRelay.call(sock, jid, message, withId(jid, opts), ...rest);
  }
  if (typeof sock.sendPresenceUpdate === 'function') {
    const rawPresence = sock.sendPresenceUpdate;
    sock.sendPresenceUpdate = (type, toJid, ...rest) => (admin.muteSend(toJid) ? Promise.resolve() : rawPresence.call(sock, type, toJid, ...rest));
  }
  // Pesan bot yang lolos ke grup yang botnya mati: hapus untuk semua orang SEKARANG JUGA.
  // Pesan yang diketik manual owner dari HP tidak disentuh (id-nya bukan buatan bot).
  const killLeak = (msg) => {
    try {
      const jid = msg.key && msg.key.remoteJid;
      if (!msg.key || !msg.key.fromMe || !jid || !jid.endsWith('@g.us')) return;
      if (!admin.groupOff(jid)) return;
      const id = msg.key.id || '';
      if (sentOk.has(id) || !id.startsWith(ID_PREFIX)) return;
      if (msg.message && msg.message.protocolMessage) return; // penghapusan/pesan sistem
      console.log('[botgrup off] pesan bot bocor ke grup yang dimatikan, dihapus:', jid, id);
      gateRawSend(jid, { delete: msg.key }).catch(() => {});
    } catch (_) {}
  };

  // Anggota baru masuk grup -> pesan sambutan (kalau fitur welcome dinyalakan di grup itu),
  // lalu cek blacklist dan captcha (kalau dinyalakan)
  sock.ev.on('group-participants.update', (ev) => {
    if (fokus.blocksJid(ev.id)) return; // mode fokus: grup ini tidak dilayani
    if (admin.groupOff(ev.id)) return; // bot dimatikan di grup ini (.botgrup off): tidak ada welcome/pemberitahuan apa pun
    group.onParticipants(sock, ev).catch((e) => console.log('Gagal welcome:', e.message));
    security.onParticipants(sock, ev).catch((e) => console.log('Gagal cek anggota baru:', e.message));
    grupplus.onParticipants(sock, ev).catch((e) => console.log('Gagal catat anggota baru:', e.message));
    guardian.onParticipants(sock, ev, cfg).catch((e) => console.log('Gagal pemberitahuan admin:', e.message));
    security.onAdminChange(sock, ev, cfg).catch((e) => console.log('Gagal updgroup (admin):', e.message));
  });

  // Perubahan nama/deskripsi/pengaturan grup -> pemberitahuan (kalau owner menyalakan notifgrup)
  sock.ev.on('groups.update', (updates) => {
    updates = (updates || []).filter((u) => !admin.groupOff(u && u.id)); // grup yang botnya dimatikan: tidak ada pemberitahuan
    if (!updates.length) return;
    guardian.onGroupsUpdate(sock, updates, cfg).catch((e) => console.log('Gagal pemberitahuan grup:', e.message));
    security.onGroupsUpdate(sock, updates, cfg).catch((e) => console.log('Gagal updgroup:', e.message));
  });

  // Minta kode pairing SETELAH koneksi siap (saat WhatsApp mengirim QR), bukan pakai timer.
  // Minta terlalu cepat membuat kode tidak valid dan penautan gagal.
  let pairingRequested = false;
  function stopSocketQuiet(sk) {
    if (sk === currentSock) currentSock = null;
    try { sk.ev.removeAllListeners(); sk.end(undefined); } catch (_) {}
    jobs.setOpen(null);
    persist.detach();
  }
  async function requestCode() {
    if (pairingRequested || sock.authState.creds.registered || !cfg.number) return;
    if (pairingCodes >= MAX_PAIRING_CODES) {
      // Meminta kode terus-menerus untuk nomor yang sama membuat WhatsApp membatasi nomor itu sementara.
      setState('paused', { reason: 'Terlalu banyak kode pairing diminta. Tunggu ~10 menit, lalu tekan Start.' });
      console.log(`[${cfg.number}] Sudah ${pairingCodes} kode pairing diminta tanpa berhasil. Dihentikan dulu supaya nomor tidak dibatasi WhatsApp. Tunggu sekitar 10 menit, lalu tekan Start.`);
      stopSocketQuiet(sock);
      return;
    }
    pairingRequested = true;
    pairingCodes++;
    try {
      const raw = await sock.requestPairingCode(cfg.number);
      const code = raw && raw.length === 8 ? raw.slice(0, 4) + '-' + raw.slice(4) : raw;
      setState('pairing', { code, reason: `Kode ke-${pairingCodes}. Masukkan di WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon.` });
      console.log(`KODE PAIRING untuk nomor ${cfg.number}:`, code);
      console.log(`[${cfg.number}] Buka WhatsApp di HP nomor ini > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon, lalu masukkan kode.`);
      console.log(`[${cfg.number}] Kode hanya berlaku sebentar. Kalau muncul KODE PAIRING baru untuk nomor ini, pakai yang terbaru.`);
    } catch (e) {
      pairingRequested = false;
      pairingCodes = Math.max(0, pairingCodes - 1); // permintaan gagal tidak dihitung
      console.log(`[${cfg.number}] Gagal minta kode pairing:`, e.message);
    }
  }

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) requestCode();
    if (connection === 'open') {
      pairingCodes = 0;
      replacedCount = 0;
      revokedCount = 0;
      badSessionCount = 0;
      // retries baru direset kalau koneksi bertahan (bukan langsung putus lagi), supaya tidak ada putaran cepat
      const rt = setTimeout(() => { if (sock === currentSock) retries = 0; }, 30000);
      if (rt.unref) rt.unref();
      setState('connected');
      console.log(`[${cfg.number}] Bot terhubung ke WhatsApp.`);
      console.log(`[${cfg.number}] Media sekali lihat tersimpan: ${rvo.count()}`);
      try { require('./berguna').restore(sock); } catch (e) { console.log('Gagal pasang pengingat:', e.message); }
      try { require('./agenda').start(sock); } catch (e) { console.log('Gagal pasang pengingat acara:', e.message); }
      // Lanjutkan sistem yang belum selesai: game/absen/captcha (pasang ulang timer pakai koneksi baru)
      // lalu perintah yang terputus di tengah jalan
      persist.resume(sock);
      jobs.setOpen(sock, cfg, processMessage);
      setTimeout(() => jobs.recover().catch((e) => console.log('Gagal melanjutkan perintah:', e.message)), 3000).unref();
    }
    if (connection === 'close') {
      if (sock !== currentSock) return; // socket lama yang sudah diganti: abaikan
      const err = lastDisconnect && lastDisconnect.error;
      const code = err && err.output ? err.output.statusCode : 0;
      const why = REASONS[code] || (err && err.message) || 'tidak diketahui';
      console.log(`[${cfg.number}] Koneksi putus, kode: ${code} (${why})`);
      sock.ev.removeAllListeners(); // lepas listener socket lama agar tidak dobel
      currentSock = null; // penting: kalau tidak, tombol Start mengira bot masih jalan dan tidak berbuat apa-apa
      jobs.setOpen(null);
      jobs.interruptAll(); // perintah yang sedang jalan akan dilanjutkan setelah tersambung lagi
      persist.detach();
      if (loggingOut) {
        // Tombol Reset: tautan sengaja diputus, hapus sesi sekarang juga
        wipeAuth();
        setState('loggedout', { reason: 'Tautan diputus dari aplikasi (Reset).' });
      } else if (code === DisconnectReason.loggedOut) {
        revokedCount++;
        if (!sock.authState.creds.registered) {
          // belum pernah tertaut: tidak ada sesi berharga yang perlu dijaga
          wipeAuth();
          pairingCodes = 0;
          setState('loggedout', { reason: 'Penautan ditolak. Tekan Start untuk kode pairing baru.' });
        } else if (revokedCount < MAX_REVOKED) {
          // 401 kadang hanya gangguan sesaat: coba lagi dulu, sesi JANGAN dihapus
          if (!stopped) setState('reconnecting', { reason: `Server menolak sesi (401), memastikan dulu... (${revokedCount}/${MAX_REVOKED})` });
          console.log(`[${cfg.number}] Kode 401, sesi tidak dihapus. Mencoba lagi (${revokedCount}/${MAX_REVOKED}).`);
          scheduleRestart(15000 * revokedCount);
        } else {
          // Sudah ${MAX_REVOKED}x ditolak berturut-turut: WhatsApp benar-benar mencabut tautan (mis. dihapus dari Perangkat tertaut)
          archiveAuth();
          revokedCount = 0;
          pairingCodes = 0;
          setState('loggedout', { reason: 'Tautan dicabut dari HP (dikonfirmasi 3x). Tekan Start untuk kode pairing baru.' });
          console.log(`[${cfg.number}] WhatsApp mencabut tautan ini. Sesi lama diamankan di auth.dicabut. Tekan Start untuk meminta kode pairing baru.`);
        }
      } else if (code === DisconnectReason.badSession) {
        // 500 hampir selalu gangguan sementara / berkas sesi tertulis setengah. JANGAN hapus sesi.
        badSessionCount++;
        ensureCreds(); // kalau creds.json memang rusak, pulihkan dari cadangan
        if (!stopped) setState('reconnecting', { reason: why });
        console.log(`[${cfg.number}] Kode 500, sesi tetap disimpan. Menyambung ulang (${badSessionCount}).`);
        scheduleRestart(Math.min(5000 * badSessionCount, 60000));
      } else if (code === DisconnectReason.connectionReplaced) {
        replacedCount++;
        if (replacedCount >= 2) {
          setState('conflict', { reason: 'Nomor ini sedang dipakai di tempat lain (mis. dua aplikasi/HP dengan sesi yang sama). Tutup yang lain lalu tekan Start.' });
          console.log(`[${cfg.number}] Sesi digantikan perangkat lain berulang kali, dihentikan supaya tidak saling mengusir. Tutup bot lain yang memakai nomor ini, lalu tekan Start.`);
        } else {
          if (!stopped) setState('reconnecting', { reason: why });
          scheduleRestart(45000);
        }
      } else if (code === DisconnectReason.restartRequired) {
        // Normal setelah penautan berhasil: sambung lagi segera, tidak dihitung sebagai kegagalan
        if (!stopped) setState('reconnecting', { reason: why });
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          if (!stopped) start().catch((e) => { console.log('Gagal start:', e); scheduleRestart(); });
        }, 500);
      } else {
        if (!stopped) setState('reconnecting', { reason: why });
        console.log(`[${cfg.number}] Menyambung ulang...`);
        // Belum pernah tertaut: jangan menekan WhatsApp dengan percobaan cepat berulang
        scheduleRestart(sock.authState.creds.registered ? 0 : 5000);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // Tahap 1: saring dan CATAT dulu semua perintah di batch ini ke jurnal, supaya kalau bot mati
    // di tengah jalan, perintah yang belum sempat diproses tidak hilang.
    const todo = [];
    for (const msg of messages) {
      killLeak(msg); // pesan bot yang bocor ke grup yang botnya mati: langsung dihapus
      try { antistroll.rawNote(msg, type); } catch (_) {}
      // Simpan media sekali lihat SEBELUM penyaringan apa pun (termasuk pesan yang menumpuk saat bot mati)
      rvo.capture(sock, msg).catch((e) => console.log('Gagal simpan sekali lihat:', e.message));
      // Pesan sistem grup (ikon diganti, tautan direset, pesan sementara) -> pemberitahuan !updgroup
      if (msg.messageStubType && msgAgeSec(msg) < 120) security.onStub(sock, msg, cfg).catch((e) => console.log('Gagal updgroup (stub):', e.message));
      // 'notify' = pesan baru. 'append' = pesan lama/sinkronisasi, dilewati, KECUALI pesan
      // yang baru saja diketik sendiri dari HP (fromMe, kurang dari 30 detik): itu kadang
      // datang sebagai 'append' sehingga bot tidak membalas pesan sendiri.
      // PENTING: pesan yang masuk saat bot sedang putus (lalu dikirim WhatsApp begitu tersambung lagi)
      // juga datang sebagai 'append', dan di log tampil "Decrypted message with closed session".
      // Dulu semuanya dibuang sehingga perintah yang diketik saat koneksi sempat putus tidak dibalas.
      // Sekarang pesan 'append' tetap diproses selama masih baru: perintah (diawali prefix) sampai
      // 15 menit, pesan biasa hanya 60 detik (supaya tidak membalas obrolan lama).
      // Stiker yang masuk saat bot mati: tetap diperiksa .antistroll (sampai 24 jam ke belakang), lalu dilewati
      // Dipanggil paling awal (sebelum langkah lain yang bisa gagal / menghentikan pesan kosong seperti stiker bersuara)
      if (msg.message && !msg.key.fromMe && (msg.key.remoteJid || '').endsWith('@g.us') && msgAgeSec(msg) < 24 * 3600) {
        try {
          const c0 = msg.message;
          if ((c0.stickerMessage || c0.__unk) && !stromSeen(msg)) {
            try { require('./sticker').indexSound(msg); } catch (_) {}
            if (antistroll.isOn() && !admin.groupOff(msg.key.remoteJid)) antistroll.watch(sock, msg, cfg);
          }
        } catch (_) {}
      }
      if (type !== 'notify') {
        if (type !== 'append') continue;
        const age = msgAgeSec(msg);
        let isCmd = false;
        try { isCmd = (getText(msg) || '').trim().startsWith(cfg.prefix); } catch (_) {}
        const fresh = msg.key.fromMe ? age < 30 || (isCmd && age < 900) : isCmd ? age < 900 : age < 60;
        if (!fresh) continue;
      }
      if (!msg.message) continue; // pesan gagal didekripsi tidak punya isi, lewati
      if (alreadySeen(msg) || jobs.wasDone(msg)) continue;
      fotoseru.note(msg); // catat nama pengirim (untuk !tebakpp)
      try {
        const text = (getText(msg) || '').trim();
        if (text && text.startsWith(cfg.prefix)) jobs.enqueue(msg);
      } catch (_) {}
      todo.push(msg);
      try {
        if (!msg.key.fromMe) {
          if (settings.get('autoread', false) && !admin.groupOff(msg.key.remoteJid)) sock.readMessages([msg.key]).catch(() => {});
          if (settings.get('autotyping', false) && !admin.groupOff(msg.key.remoteJid)) sock.sendPresenceUpdate('composing', msg.key.remoteJid).catch(() => {});
        }
      } catch (_) {}
    }
    // Tahap 2: langsung jalan. Antrean per chat (urutan dalam satu chat terjaga), tapi chat yang
    // berbeda diproses bersamaan, jadi perintah lambat (unduh/AI) tidak membuat perintah lain menunggu.
    const lanes = new Map();
    for (const msg of todo) {
      const k = msg.key.remoteJid || '';
      if (!lanes.has(k)) lanes.set(k, []);
      lanes.get(k).push(msg);
    }
    for (const list of lanes.values()) {
      (async () => {
        for (const msg of list) {
          try {
            await processMessage(sock, msg, {});
          } catch (e) {
            console.log('Error proses pesan:', e && e.message ? e.message : e);
          } finally {
            jobs.finish(msg);
          }
        }
      })();
    }
  });
}

// Seluruh alur pemrosesan satu pesan. Dipakai pesan baru dan perintah yang dilanjutkan setelah terputus.
async function processMessage(sock, msg, opts) {
  try {
    // Pesan dihapus pengirim -> pulihkan ke owner
    const proto = msg.message.protocolMessage;
    if (proto && (proto.type === 0 || proto.type === 'REVOKE')) {
      if (settings.get('antidelete', true)) await onRevoke(sock, msg, cfg);
      return;
    }
    store.save(msg);
    try { require('./sticker').indexSound(msg); } catch (_) {} // catat suara stiker bersuara (tahan restart / salinan balasan)
    if (msg.message.__unk || (msg.message.stickerMessage && msg.message.stickerMessage.__unk)) {
      await require('./sticker').onUnknown(sock, msg).catch(() => {});
    }
    // Mode fokus (!fokus on): chat yang belum diizinkan diabaikan total, kecuali perintah fokus/izinchat dari owner
    if (fokus.blocks(msg, cfg, !!msg.key.fromMe || admin.isMainOwner(msg, cfg) || admin.isCoOwner(msg))) return;
    // Pesan dari akun sendiri hanya diproses kalau nomor bot = nomor owner
    // dan lolos pengaturan "Balas pesan sendiri" di aplikasi.
    if (msg.key.fromMe && !selfreply.allowed(msg, cfg)) return;
    // Pengirim diban / bot dimatikan di grup ini -> abaikan (owner tidak terpengaruh)
    if (admin.blocked(msg, cfg)) return;
    // (.antistroll sudah dipanggil lebih awal di messages.upsert)
    // Semua yang di bawah ini jalan dalam konteks pengirim: kalau grup dimatikan (.botgrup off), hanya perintah owner yang boleh dibalas.
    const isOwnerMsg = !!msg.key.fromMe || admin.isMainOwner(msg, cfg) || admin.isCoOwner(msg);
    await admin.withCtx(isOwnerMsg, async () => {
      // Penjaga global owner (antispam/antivirtex/antibug) paling awal; true = sudah ditangani
      if (!opts.resumed && (await guardian.onMessage(sock, msg, cfg))) return;
      // Keamanan grup (dan perintah keamanan) diproses lebih dulu; true = sudah ditangani
      if (!opts.resumed && (await security.onMessage(sock, msg, cfg))) return;
      // Penjaga tambahan: kata jebakan & masa percobaan anggota baru (grupplus.js)
      if (!opts.resumed && (await grupplus.guard(sock, msg, cfg))) return;
      // Grup di-mute (!mute tanpa @orang): pesan non-admin dihapus, admin/owner/bot bebas
      if (!opts.resumed && (await group.gate(sock, msg, security.ownerOf(msg, cfg)))) return;
      await handleMessage(sock, msg, cfg, opts);
    });
  } catch (e) {
    console.log('Error handler:', e.message);
  }
}

// Dipanggil runner (tombol Reset di aplikasi): keluar dari WhatsApp supaya perangkat tertaut
// ikut terhapus di HP. Gagal (mis. belum pernah tertaut) tidak masalah, data lokal tetap dihapus aplikasi.
// Bisa ada beberapa sesi (multi nomor) di satu proses: tiap sesi menambahkan logout-nya
// ke rantai, jadi tombol Reset memutus tautan semua nomor sekaligus.
const prevLogout = global.__botLogout;
global.__botLogout = () => Promise.all([
  prevLogout ? Promise.resolve().then(prevLogout).catch(() => {}) : null,
  (async () => {
    loggingOut = true; // dari sini sesi sengaja dihapus (tombol Reset)
    stopped = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    try {
      if (currentSock) await currentSock.logout();
    } catch (e) {
      console.log(`[${cfg.number}] Logout gagal:`, e && e.message ? e.message : e);
    }
  })(),
]);

// Kontrol per nomor dari runner: Stop hanya memutus nomor ini (tanpa logout, sesi tetap
// tersimpan), Start menyambungkannya lagi tanpa mengganggu nomor lainnya.
global.__bots[slot] = {
  number: cfg.number,
  kick,
  start() {
    if (!stopped && currentSock) return; // sudah jalan
    stopped = false;
    retries = 0;
    pairingCodes = 0;
    replacedCount = 0;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    return start().catch((e) => {
      console.log(`[${cfg.number}] Gagal start:`, e && e.message ? e.message : e);
      scheduleRestart();
    });
  },
  stop() {
    stopped = true;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    const sock = currentSock;
    currentSock = null;
    jobs.setOpen(null);
    jobs.interruptAll();
    persist.detach();
    try {
      if (sock) {
        sock.ev.removeAllListeners();
        sock.end(undefined);
      }
    } catch (e) { /* abaikan */ }
    setState('stopped');
    console.log(`[${cfg.number}] Dihentikan dari aplikasi.`);
  },
};

process.on('unhandledRejection', (e) => console.log('Unhandled:', e && e.message ? e.message : e));
process.on('uncaughtException', (e) => console.log('Uncaught:', e && e.message ? e.message : e));

start().catch((e) => {
  console.log('Gagal start:', e);
  scheduleRestart();
});
