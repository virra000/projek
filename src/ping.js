// Perintah ping: menampilkan kecepatan respons (ms) dan info lengkap bot & perangkat.
const os = require('os');
const settings = require('./settings');

let waVersion = '-';
try {
  waVersion = require('@whiskeysockets/baileys/package.json').version;
} catch (_) {}

const mb = (b) => (b / 1048576).toFixed(1) + ' MB';

function dur(sec) {
  sec = Math.floor(sec);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return (d ? d + ' hari ' : '') + h + ' jam ' + m + ' menit ' + s + ' detik';
}

function label(ms) {
  if (ms < 400) return 'Cepat';
  if (ms < 1000) return 'Normal';
  if (ms < 2500) return 'Agak lambat';
  return 'Lambat';
}

function wibNow() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} WIB`;
}

// Jeda event loop Node (ms): menunjukkan seberapa sibuk bot saat ini
async function loopLag() {
  const t = process.hrtime.bigint();
  await new Promise((r) => setImmediate(r));
  return Number(process.hrtime.bigint() - t) / 1e6;
}

function safe(fn, fallback) {
  try {
    const v = fn();
    return v === undefined || v === null || v === '' ? fallback : v;
  } catch (_) {
    return fallback;
  }
}

const commands = {
  ping: async ({ sock, msg, cfg }) => {
    const jid = msg.key.remoteJid;
    const ts = Number(
      msg.messageTimestamp && typeof msg.messageTimestamp.toNumber === 'function'
        ? msg.messageTimestamp.toNumber()
        : msg.messageTimestamp
    );
    // Waktu pesan WhatsApp hanya akurat per detik, jadi ini perkiraan kasar
    const masuk = ts ? Math.max(0, Date.now() - ts * 1000) : null;
    const lag = await loopLag();

    // Ukur waktu kirim pesan sampai WhatsApp menerima (round-trip)
    const t0 = Date.now();
    const sent = await sock.sendMessage(jid, { text: 'Mengukur kecepatan...' }, { quoted: msg });
    const rtt = Date.now() - t0;

    const mem = process.memoryUsage();
    const total = safe(() => os.totalmem(), 0);
    const free = safe(() => os.freemem(), 0);
    const cpus = safe(() => os.cpus(), []);
    const load = safe(() => os.loadavg().map((n) => n.toFixed(2)).join(' / '), '-');

    const lines = [
      '*Pong! Bot aktif*',
      '',
      '*Kecepatan*',
      `Kirim ke WhatsApp: *${rtt} ms* (${label(rtt)})`,
      `Pesan sampai ke bot: ${masuk === null ? '-' : '~' + masuk + ' ms'} (perkiraan)`,
      `Jeda proses bot: ${lag.toFixed(1)} ms`,
      '',
      '*Bot*',
      `Aktif sejak: ${dur(process.uptime())}`,
      `Prefix: ${cfg.prefix}`,
      `Chat ini: ${jid.endsWith('@g.us') ? 'grup' : 'pribadi'}`,
      `Balasan otomatis: ${settings.get('autoreply', true) ? 'aktif' : 'mati'}`,
      `Anti-hapus: ${settings.get('antidelete', true) ? 'aktif' : 'mati'}`,
      `Baileys: ${waVersion}`,
      `Node.js: ${process.version}`,
      '',
      '*Memori*',
      `Dipakai bot (RSS): ${mb(mem.rss)}`,
      `Heap: ${mb(mem.heapUsed)} / ${mb(mem.heapTotal)}`,
      total ? `RAM perangkat: ${mb(total - free)} terpakai dari ${mb(total)} (kosong ${mb(free)})` : null,
      '',
      '*Perangkat*',
      `Sistem: ${process.platform} ${process.arch}`,
      cpus.length ? `CPU: ${cpus.length} inti${cpus[0] && cpus[0].model ? ' - ' + cpus[0].model.trim() : ''}` : null,
      load !== '-' ? `Beban CPU (1/5/15 menit): ${load}` : null,
      '',
      `Waktu: ${wibNow()}`,
    ].filter((l) => l !== null);

    const text = lines.join('\n');
    // Ubah pesan "Mengukur..." jadi hasilnya; kalau gagal, kirim pesan baru
    try {
      await sock.sendMessage(jid, { text, edit: sent.key });
    } catch (_) {
      await sock.sendMessage(jid, { text }, { quoted: msg });
    }
  },
};

module.exports = { commands };
