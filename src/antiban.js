// .antibanwa on/off - perlindungan anti-ban untuk SELURUH sistem bot (owner / bot sendiri saja yang boleh mengatur).
//
// WhatsApp biasanya menandai akun karena pola "robot": kirim banyak pesan sekaligus, tanpa jeda, ke banyak chat,
// atau membalas spam perintah tanpa henti. Saat .antibanwa on, modul ini bekerja di dua titik:
//
//  1. KELUAR  - semua pesan yang dikirim bot (balasan perintah, game, siaran, dst.) lewat sock.sendMessage
//               diberi slot waktu: jeda acak antar pesan (global & per chat), batas pesan per menit,
//               jeda lebih panjang saat bot mengirim ke banyak chat berbeda (mirip siaran), dan indikator
//               "sedang mengetik..." singkat sebelum teks dikirim seperti orang sungguhan.
//  2. MASUK   - pengguna biasa yang membanjiri perintah (spam) diabaikan sementara, jadi bot tidak ikut
//               "membalas spam" yang memicu ban. Owner / bot sendiri tidak pernah dibatasi.
//
// Pengaturan disimpan di settings.json (kunci "antibanwa") sehingga tetap aktif setelah bot restart.
const settings = require('./settings');

const KEY = 'antibanwa';

const LEVELS = {
  normal: {
    gapGlobal: [700, 1500], // jeda antar pesan apa pun (ms, acak)
    gapChat: [1200, 2200], // jeda antar pesan di chat yang sama
    gapBulk: [2500, 5000], // jeda global saat mengirim ke banyak chat berbeda
    perMinute: 25, // batas pesan keluar per menit
    bulkChats: 6, // >= segini chat berbeda dalam 60 dtk dianggap "siaran"
    typingMax: 2000, // lama maksimal "mengetik..."
    floodCmds: 6, // perintah dari 1 orang dalam floodWindow...
    floodWindow: 10_000,
    ignoreMs: 30_000, // ...lalu diabaikan selama ini
  },
  ketat: {
    gapGlobal: [1200, 2500],
    gapChat: [2000, 3500],
    gapBulk: [4000, 8000],
    perMinute: 14,
    bulkChats: 4,
    typingMax: 3200,
    floodCmds: 4,
    floodWindow: 10_000,
    ignoreMs: 60_000,
  },
};

const MAX_WAIT_MS = 90_000; // antrean lebih lama dari ini = ditolak (jangan menahan proses selamanya)

const stats = { delayed: 0, delayMs: 0, rejected: 0, floodDropped: 0, since: Date.now() };

function cfgState() {
  const v = settings.get(KEY, null);
  if (!v || typeof v !== 'object') return { on: false, level: 'normal' };
  return { on: !!v.on, level: LEVELS[v.level] ? v.level : 'normal' };
}
const isOn = () => cfgState().on;
const profile = () => LEVELS[cfgState().level];

const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 1. pesan keluar ----------
let nextGlobal = 0; // waktu paling awal pesan berikut boleh keluar
const nextChat = new Map(); // jid -> waktu paling awal
let slots = []; // jadwal pesan keluar (menaik) untuk batas per menit
let recent = []; // [{t, jid}] untuk deteksi pengiriman ke banyak chat
let pending = 0;

function skipGate(content) {
  // Hapus pesan & reaksi ringan tidak perlu antre; dua-duanya bukan pola spam teks.
  return !content || content.delete || content.react;
}

function plainLength(content) {
  const t = content.text || content.caption || '';
  return String(t).length;
}

// Ambil slot waktu untuk satu pesan. Dipanggil sinkron, jadi urutan slot sama dengan urutan panggilan.
function reserve(jid) {
  const p = profile();
  const now = Date.now();
  recent = recent.filter((r) => now - r.t < 60_000);
  const chats = new Set(recent.map((r) => r.jid));
  chats.add(jid);
  const bulk = chats.size >= p.bulkChats;

  let slot = Math.max(now, nextGlobal, nextChat.get(jid) || 0);

  // batas pesan per menit: kalau penuh, geser sampai pesan tertua keluar dari jendela 60 detik
  slots = slots.filter((s) => s > slot - 60_000);
  if (slots.length >= p.perMinute) slot = Math.max(slot, slots[slots.length - p.perMinute] + 60_000);

  const gapG = bulk ? p.gapBulk : p.gapGlobal;
  nextGlobal = slot + rnd(gapG[0], gapG[1]);
  nextChat.set(jid, slot + rnd(p.gapChat[0], p.gapChat[1]));
  slots.push(slot);
  recent.push({ t: now, jid });
  if (nextChat.size > 500) {
    for (const [k, v] of nextChat) if (v < now) nextChat.delete(k);
  }
  return slot;
}

// Dipasang di index.js menggantikan `sock.sendMessage = (...args) => sendInner(...args)`.
async function wrap(sock, inner, args) {
  if (!isOn()) return inner(...args);
  const jid = args[0];
  const content = args[1] || {};
  if (!jid || skipGate(content) || jid === 'status@broadcast') return inner(...args);

  if (pending >= 80) {
    stats.rejected++;
    throw new Error('Anti-ban: antrean kirim penuh, coba lagi sebentar.');
  }
  const slot = reserve(jid);
  const wait = slot - Date.now();
  if (wait > MAX_WAIT_MS) {
    stats.rejected++;
    throw new Error('Anti-ban: terlalu banyak pesan keluar, ditahan supaya akun aman.');
  }
  pending++;
  try {
    if (wait > 0) {
      stats.delayed++;
      stats.delayMs += wait;
      await sleep(wait);
    }
    // "sedang mengetik..." singkat untuk pesan teks / bercaption, sebanding panjang teks
    const len = plainLength(content);
    if (len > 0 && typeof sock.sendPresenceUpdate === 'function') {
      const p = profile();
      const typing = Math.min(p.typingMax, 350 + len * 18 + rnd(0, 300));
      try {
        await sock.sendPresenceUpdate('composing', jid);
        await sleep(typing);
        await sock.sendPresenceUpdate('paused', jid);
      } catch (_) {}
    }
  } finally {
    pending--;
  }
  return inner(...args);
}

// ---------- 2. perintah masuk (anti flood) ----------
const floodLog = new Map(); // pengirim -> { hits: [t], until, warned }

// Hasil: 'ok' | 'warn' (baru mulai diabaikan, beri tahu sekali) | 'drop' (abaikan diam-diam)
function floodCheck(msg, isOwner) {
  if (!isOn() || isOwner) return 'ok';
  const k = msg.key || {};
  const who = k.participant || k.participantAlt || k.remoteJid || '?';
  const p = profile();
  const now = Date.now();
  let e = floodLog.get(who);
  if (!e) floodLog.set(who, (e = { hits: [], until: 0, warned: false }));
  if (now < e.until) {
    stats.floodDropped++;
    return 'drop';
  }
  e.hits = e.hits.filter((t) => now - t < p.floodWindow);
  e.hits.push(now);
  if (e.hits.length > p.floodCmds) {
    e.until = now + p.ignoreMs;
    e.hits = [];
    stats.floodDropped++;
    return 'warn';
  }
  if (floodLog.size > 2000) {
    for (const [w, v] of floodLog) if (now > v.until && !v.hits.length) floodLog.delete(w);
  }
  return 'ok';
}

function floodNotice(cfg) {
  const p = profile();
  return `⏳ Pelan-pelan ya, terlalu banyak perintah sekaligus. Bot mengabaikan kamu selama ${Math.round(p.ignoreMs / 1000)} detik supaya nomor bot tidak kena ban WhatsApp.`;
}

// ---------- perintah ----------
function statusText(cfg) {
  const s = cfgState();
  const p = LEVELS[s.level];
  const up = Math.max(1, Math.round((Date.now() - stats.since) / 60_000));
  const avg = stats.delayed ? Math.round(stats.delayMs / stats.delayed) : 0;
  return (
    `🛡️ *Anti-Ban WhatsApp*: ${s.on ? '✅ AKTIF' : '❌ MATI'}\n` +
    `Level: *${s.level}*\n\n` +
    `• Jeda antar pesan: ${(p.gapGlobal[0] / 1000).toFixed(1)}–${(p.gapGlobal[1] / 1000).toFixed(1)} dtk (per chat ${(p.gapChat[0] / 1000).toFixed(1)}–${(p.gapChat[1] / 1000).toFixed(1)} dtk)\n` +
    `• Batas pesan keluar: ${p.perMinute}/menit\n` +
    `• Mode siaran (≥${p.bulkChats} chat/menit): jeda ${(p.gapBulk[0] / 1000).toFixed(1)}–${(p.gapBulk[1] / 1000).toFixed(1)} dtk\n` +
    `• Efek "mengetik..." sebelum kirim teks\n` +
    `• Anti spam perintah: >${p.floodCmds} perintah/${p.floodWindow / 1000} dtk = diabaikan ${p.ignoreMs / 1000} dtk (owner bebas)\n\n` +
    `📊 Sejak ${up} menit lalu: ${stats.delayed} pesan ditunda (rata-rata ${avg} ms), ${stats.floodDropped} perintah spam diabaikan, ${stats.rejected} ditolak.\n\n` +
    `Pakai: ${cfg.prefix}antibanwa on | off | ketat | normal | status`
  );
}

const commands = {
  antibanwa: async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner / bot.');
    const a = (args[0] || '').toLowerCase();
    const s = cfgState();
    if (['on', 'aktif', '1', 'nyala'].includes(a)) {
      settings.set(KEY, { on: true, level: s.level });
      return reply(`🛡️ Anti-Ban WhatsApp *AKTIF* (level ${s.level}).\nSemua pesan keluar kini diberi jeda acak, batas per menit, dan efek mengetik. Spam perintah dari member diabaikan sementara.\n\nKetik ${cfg.prefix}antibanwa status untuk detail, atau ${cfg.prefix}antibanwa ketat untuk perlindungan lebih ketat.`);
    }
    if (['off', 'mati', '0', 'nonaktif'].includes(a)) {
      settings.set(KEY, { on: false, level: s.level });
      return reply('Anti-Ban WhatsApp *DIMATIKAN*. Bot kembali mengirim tanpa jeda tambahan (risiko ban lebih tinggi kalau banyak spam).');
    }
    if (a === 'ketat' || a === 'normal') {
      settings.set(KEY, { on: true, level: a });
      return reply(`🛡️ Anti-Ban WhatsApp *AKTIF* dengan level *${a}*.`);
    }
    return reply(statusText(cfg));
  },
};
commands.antiban = commands.antibanwa;

module.exports = { commands, wrap, floodCheck, floodNotice, isOn, stats };
