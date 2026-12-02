// Runner Bot Roma: memuat bot bawaan APK (bot.js) + server status/log lokal di 127.0.0.1:3777.
const http = require('http');
const fs = require('fs');
const path = require('path');
const util = require('util');

const dir = process.env.WABOTROMA_DIR;
function readConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')); } catch (e) { return {}; }
}
const config = readConfig();

// Tiap nomor (slot 1 / 2) punya layar sendiri di aplikasi, jadi tiap baris log diberi tanda slot.
// AsyncLocalStorage menandai semua yang dijalankan sesi itu; kalau tidak tersedia, tanda dicari
// dari nomor yang tertulis di baris log (0 = baris umum, tampil di kedua layar).
let als = null;
try { als = new (require('async_hooks').AsyncLocalStorage)(); } catch (e) { als = null; }

function slotOf(text) {
  const st = als && als.getStore();
  if (st) return st;
  if (config.number && text.includes(config.number)) return 1;
  if (config.number2 && text.includes(config.number2)) return 2;
  return 0;
}

let status = 'Memulai';
let total = 0;
const logs = [];

function push(args) {
  const t = new Date().toTimeString().slice(0, 8);
  const text = args.map(a => (typeof a === 'string' ? a : util.inspect(a))).join(' ');
  const sl = slotOf(text);
  for (const line of text.split('\n')) {
    logs.push({ slot: sl, text: t + ' ' + line });
    total++;
    if (logs.length > 800) logs.shift();
  }
}
for (const k of ['log', 'info', 'warn', 'error']) {
  const orig = console[k].bind(console);
  console[k] = (...a) => { push(a); orig(...a); };
}
process.on('uncaughtException', e => { console.error('Error:', (e && e.stack) || e); });
process.on('unhandledRejection', e => { console.error('Rejection:', (e && e.stack) || e); });

// Satu sesi bot per nomor. Tiap sesi memakai salinan bot sendiri (entry / entry2) supaya
// state-nya terpisah, dan folder data sendiri (dataDir / dataDir2).
const loaded = {}; // slot -> nomor yang dimuat di proses ini

function slotConf(c, slot) {
  return slot === 2
    ? { number: c.number2, entry: c.entry2, dataDir: c.dataDir2 }
    : { number: c.number, entry: c.entry, dataDir: c.dataDir };
}

// Menjalankan sesi sebuah slot. Hasil: 'started' | 'resumed' | 'reload' (nomor berubah, butuh
// restart proses supaya modul bot dimuat ulang dengan nomor baru).
function launchSlot(slot) {
  const c = readConfig();
  const sc = slotConf(c, slot);
  if (!sc.number || !sc.entry || !sc.dataDir) throw new Error('Nomor ke-' + slot + ' belum diisi');
  if (!fs.existsSync(sc.entry)) throw new Error('File bot tidak ditemukan di dalam APK: ' + sc.entry);
  if (loaded[slot] !== undefined) {
    if (loaded[slot] !== sc.number) return 'reload';
    const b = global.__bots && global.__bots[String(slot)];
    if (b) b.start();
    return 'resumed';
  }
  loaded[slot] = sc.number;
  try { fs.mkdirSync(sc.dataDir, { recursive: true }); } catch (e) {}
  process.env.BOT_SLOT = String(slot);
  process.env.BOT_NUMBER = sc.number;
  process.env.BOT_PREFIX = c.prefix || '.';
  process.env.BOT_OWNER = c.owner || '';
  process.env.BOT_DATA_DIR = sc.dataDir;
  const run = () => require(sc.entry); // index.js membaca env di atas saat dimuat
  try {
    if (als) als.run(slot, run); else run();
  } catch (e) {
    delete loaded[slot];
    throw e;
  }
  return 'started';
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('Content-Type', 'application/json');
  const slotParam = parseInt(u.searchParams.get('slot') || '0', 10);
  if (u.pathname === '/status') return res.end(JSON.stringify({ status, slots: global.__botState || {} }));
  if (u.pathname === '/kick') {
    // Jaringan kembali / alarm pengawas Android: tiap nomor menyambung ulang kalau perlu
    const out = {};
    try {
      for (const k of Object.keys(global.__bots || {})) {
        const b = global.__bots[k];
        if (b && typeof b.kick === 'function') out[k] = b.kick();
      }
    } catch (e) { /* abaikan */ }
    return res.end(JSON.stringify({ ok: true, slots: out }));
  }
  if (u.pathname === '/logs') {
    const from = parseInt(u.searchParams.get('from') || '0', 10);
    const first = total - logs.length;
    let entries = logs.slice(Math.max(0, from - first));
    if (slotParam) entries = entries.filter(e => e.slot === slotParam || e.slot === 0);
    return res.end(JSON.stringify({ total, lines: entries.map(e => e.text) }));
  }
  if (u.pathname === '/launch') {
    try {
      const r = launchSlot(slotParam === 2 ? 2 : 1);
      if (status !== 'Error') status = 'Berjalan';
      return res.end(JSON.stringify({ ok: r !== 'reload', reload: r === 'reload' }));
    } catch (e) {
      console.error('Gagal menjalankan nomor ' + slotParam + ': ' + ((e && e.message) || e));
      return res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e) }));
    }
  }
  if (u.pathname === '/stop') {
    // Hentikan satu nomor saja; nomor lainnya tetap tersambung
    const b = global.__bots && global.__bots[String(slotParam)];
    try { if (b) b.stop(); } catch (e) {}
    return res.end(JSON.stringify({ ok: true }));
  }
  if (u.pathname === '/logout') {
    // Putuskan tautan WhatsApp (hapus perangkat tertaut di HP), maksimal 8 detik menunggu
    const f = global.__botLogout;
    const wait = new Promise((r) => setTimeout(r, 8000));
    Promise.race([f ? f() : Promise.resolve(), wait]).then(
      () => res.end(JSON.stringify({ ok: true })),
      () => res.end(JSON.stringify({ ok: false }))
    );
    return;
  }
  res.statusCode = 404; res.end('{}');
});
// Kalau port masih dipegang proses lama yang sedang mati, coba lagi sebentar-sebentar
// (tanpa ini layar tidak bisa membaca status bot walau bot sebenarnya jalan).
let listenTries = 0;
server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE' && listenTries < 30) {
    listenTries++;
    setTimeout(() => server.listen(3777, '127.0.0.1'), 1000);
  } else {
    console.error('Server status gagal:', (e && e.message) || e);
  }
});
server.listen(3777, '127.0.0.1');

// Nomor mana yang dinyalakan saat runner mulai ditentukan aplikasi lewat enabled1 / enabled2
// (config lama tanpa penanda dianggap menyala).
try {
  const first = slotConf(config, 1);
  if (!first.entry || !fs.existsSync(first.entry)) throw new Error('File bot (bot.js) tidak ditemukan di dalam APK');
  process.chdir(path.dirname(first.entry));
  if (first.number && config.enabled1 !== false) {
    console.log('Menjalankan bot nomor 1: ' + first.number);
    launchSlot(1);
  }
  status = 'Berjalan';
} catch (e) {
  status = 'Error';
  console.error((e && e.stack) || e);
}

// Nomor kedua dijalankan terpisah supaya kalau gagal, nomor pertama tetap jalan.
if (config.number2 && config.entry2 && config.dataDir2 && config.enabled2 !== false) {
  setTimeout(() => {
    try {
      console.log('Menjalankan bot nomor 2: ' + config.number2);
      launchSlot(2);
    } catch (e) {
      console.error('Nomor 2 gagal jalan: ' + ((e && e.stack) || e));
    }
  }, 3000);
}
