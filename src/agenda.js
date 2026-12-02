// Agenda & RSVP untuk grup/chat: bikin acara, anggota konfirmasi hadir, bot kirim pengingat otomatis.
//   !event <judul> | <waktu> | <tempat>   buat acara. Waktu: "besok 19:00", "sabtu 20:00", "05-12 19:30", "2026-12-05 19:30", "2j", "30m", "20:00"
//   !event                               daftar acara yang akan datang di chat ini
//   !event <no>                          kartu acara + siapa saja yang ikut
//   !ikut [no]  !mungkin [no]  !gabisa [no]   konfirmasi kehadiran (tanpa no = acara terdekat)
//   !hapusevent <no>                     hapus (pembuat acara / owner)
// Pengingat otomatis: 1 jam sebelum (mention yang ikut & mungkin) dan saat acara mulai. Waktu = WIB.
const settings = require('./settings');

const WIB = 7 * 3600 * 1000;
const KEY = 'events';
const DAYS = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', "jum'?at", 'sabtu'];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const pad = (n) => String(n).padStart(2, '0');
const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const load = () => settings.get(KEY, []) || [];
const save = (l) => settings.set(KEY, l);

// ---------- waktu ----------
// Hasil: ms epoch atau null. `now` bisa diganti untuk tes.
function parseWhen(str, now = Date.now()) {
  let s = ' ' + String(str || '').toLowerCase().trim().replace(/\s+/g, ' ') + ' ';
  if (!s.trim()) return null;
  // relatif: 2j, 30m, 1j30m, 2 jam, 3 hari
  const rel = s.trim().match(/^((?:\d+\s*(?:hari|jam|menit|d|j|h|m)\s*)+)$/);
  if (rel) {
    let ms = 0;
    for (const m of rel[1].matchAll(/(\d+)\s*(hari|jam|menit|d|j|h|m)/g)) {
      const n = +m[1], u = m[2];
      ms += n * (u === 'hari' || u === 'd' ? 86400000 : u === 'jam' || u === 'j' || u === 'h' ? 3600000 : 60000);
    }
    return ms > 0 ? now + ms : null;
  }
  // jam
  let hh = 19, mm = 0, hasTime = false;
  const tm = s.match(/\b(\d{1,2})[:.](\d{2})\b/) || s.match(/\bjam (\d{1,2})\b()/);
  if (tm) { hh = +tm[1]; mm = tm[2] ? +tm[2] : 0; hasTime = true; if (hh > 23 || mm > 59) return null; s = s.replace(tm[0], ' '); }
  const loc = new Date(now + WIB);
  let y = loc.getUTCFullYear(), mo = loc.getUTCMonth(), d = loc.getUTCDate();
  let dateSet = false;
  let m;
  if ((m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; dateSet = true; }
  else if ((m = s.match(/\b(\d{1,2})[-\/](\d{1,2})(?:[-\/](\d{2,4}))?\b/))) {
    d = +m[1]; mo = +m[2] - 1; dateSet = true;
    if (m[3]) y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  } else if (/\blusa\b/.test(s)) { d += 2; dateSet = true; }
  else if (/\bbesok\b/.test(s)) { d += 1; dateSet = true; }
  else if (/\bhari ini\b/.test(s)) { dateSet = true; }
  else {
    for (let i = 0; i < DAYS.length; i++) {
      if (new RegExp('\\b' + DAYS[i] + '\\b').test(s)) {
        d += (i - loc.getUTCDay() + 7) % 7;
        dateSet = true;
        break;
      }
    }
  }
  if (!dateSet && !hasTime) return null;
  let t = Date.UTC(y, mo, d, hh, mm) - WIB;
  if (isNaN(t)) return null;
  if (t <= now) {
    // jam saja / nama hari yang sudah lewat hari ini -> geser ke berikutnya
    if (!/\d{4}-|\d[-\/]\d/.test(s) && !/\bhari ini\b/.test(s)) t += /\b(senin|selasa|rabu|kamis|jum'?at|sabtu|minggu)\b/.test(s) ? 7 * 86400000 : 86400000;
  }
  return t > now ? t : null;
}

function fmtDate(ms) {
  const d = new Date(ms + WIB);
  return `${HARI[d.getUTCDay()]}, ${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} • ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`;
}

function fmtLeft(ms) {
  let s = Math.round(ms / 60000);
  if (s <= 0) return 'sedang/baru berlangsung';
  const d = Math.floor(s / 1440); s -= d * 1440;
  const h = Math.floor(s / 60); const m = s - h * 60;
  return [d && `${d} hari`, h && `${h} jam`, m && !d && `${m} menit`].filter(Boolean).join(' ') + ' lagi';
}

// ---------- kartu ----------
const mention = (jids) => jids.map((j) => '@' + digits(j)).join(' ');
function card(ev, cfg) {
  const by = (st) => Object.keys(ev.rsvp).filter((j) => ev.rsvp[j] === st);
  const a = by('ikut'), b = by('mungkin'), c = by('gabisa');
  const text =
    `📅 *ACARA #${ev.n}*\n*${ev.title}*\n\n` +
    `🗓️ ${fmtDate(ev.at)}\n` +
    (ev.place ? `📍 ${ev.place}\n` : '') +
    `⏳ ${fmtLeft(ev.at - Date.now())}\n` +
    `👤 Dibuat @${digits(ev.by)}\n\n` +
    `✅ *Ikut (${a.length})*${a.length ? ': ' + mention(a) : ''}\n` +
    `🤔 *Mungkin (${b.length})*${b.length ? ': ' + mention(b) : ''}\n` +
    `❌ *Gabisa (${c.length})*${c.length ? ': ' + mention(c) : ''}\n\n` +
    `Konfirmasi: ${cfg.prefix}ikut ${ev.n} • ${cfg.prefix}mungkin ${ev.n} • ${cfg.prefix}gabisa ${ev.n}`;
  return { text, mentions: [ev.by, ...a, ...b, ...c] };
}

// ---------- data ----------
const upcoming = (chat) => load().filter((e) => e.chat === chat && !e.done).sort((x, y) => x.at - y.at);
const meJid = (sock, msg) => (msg.key.fromMe ? String((sock.user && sock.user.id) || '').replace(/:\d+@/, '@') : msg.key.participant || msg.key.remoteJid);

function pick(chat, arg) {
  const n = parseInt(arg, 10);
  const list = upcoming(chat);
  if (!isNaN(n)) return load().find((e) => e.chat === chat && e.n === n) || null;
  return list[0] || null;
}

// ---------- perintah ----------
async function sendCard({ sock, msg }, ev, cfg) {
  const c = card(ev, cfg);
  return sock.sendMessage(msg.key.remoteJid, { text: c.text, mentions: c.mentions }, { quoted: msg });
}

const commands = {
  event: async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    const chat = msg.key.remoteJid;
    const raw = args.join(' ').trim();
    if (!raw || /^\d+$/.test(raw)) {
      if (/^\d+$/.test(raw)) {
        const ev = pick(chat, raw);
        return ev ? sendCard(ctx, ev, cfg) : reply('Acara itu tidak ditemukan.');
      }
      const list = upcoming(chat);
      if (!list.length) return reply(`Belum ada acara.\n\nBuat: ${cfg.prefix}event Nongkrong | sabtu 19:00 | Kafe Roma\nWaktu: besok 19:00, 05-12 20:00, 2j, 30m, dll.`);
      return reply('📅 *Acara mendatang*\n\n' + list.map((e) => `*#${e.n}* ${e.title}\n   🗓️ ${fmtDate(e.at)} (${fmtLeft(e.at - Date.now())})\n   ✅ ${Object.values(e.rsvp).filter((v) => v === 'ikut').length} ikut`).join('\n\n') + `\n\nLihat detail: ${cfg.prefix}event <no>`);
    }
    const [title, when, ...rest] = raw.split('|').map((x) => x.trim());
    if (!title || !when) return reply(`Format: ${cfg.prefix}event <judul> | <waktu> | <tempat (opsional)>\nContoh: ${cfg.prefix}event Buka bersama | sabtu 17:30 | Rumah Roma`);
    const at = parseWhen(when);
    if (!at) return reply(`Waktunya tidak terbaca ("${when}"). Contoh: besok 19:00 • sabtu 20:00 • 05-12 19:30 • 2026-12-05 19:30 • 2j • 30m`);
    if (title.length > 80) return reply('Judul terlalu panjang (maks 80 huruf).');
    const all = load();
    if (all.filter((e) => e.chat === chat && !e.done).length >= 15) return reply('Terlalu banyak acara aktif di chat ini (maks 15). Hapus yang lama dengan ' + cfg.prefix + 'hapusevent <no>.');
    const n = all.filter((e) => e.chat === chat).reduce((m, e) => Math.max(m, e.n), 0) + 1;
    const ev = { chat, n, title, at, place: rest.join(' | ').slice(0, 80), by: meJid(sock, msg), rsvp: {}, r1h: false, done: false };
    ev.rsvp[ev.by] = 'ikut';
    save([...all, ev]);
    return sendCard(ctx, ev, cfg);
  },
  hapusevent: async ({ sock, msg, args, reply, isOwner, cfg }) => {
    const chat = msg.key.remoteJid;
    const ev = pick(chat, args[0]);
    if (!args[0] || !ev) return reply(`Format: ${cfg.prefix}hapusevent <no>`);
    if (!isOwner && digits(ev.by) !== digits(meJid(sock, msg))) return reply('Hanya pembuat acara atau owner yang bisa menghapus.');
    save(load().filter((e) => !(e.chat === chat && e.n === ev.n)));
    return reply(`🗑️ Acara #${ev.n} "${ev.title}" dihapus.`);
  },
};
for (const [name, st, emo] of [['ikut', 'ikut', '✅'], ['mungkin', 'mungkin', '🤔'], ['gabisa', 'gabisa', '❌']]) {
  commands[name] = async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    const chat = msg.key.remoteJid;
    const ev = pick(chat, args[0]);
    if (!ev || ev.done) return reply(`Tidak ada acara aktif. Buat dengan ${cfg.prefix}event <judul> | <waktu>`);
    const who = meJid(sock, msg);
    const all = load();
    const cur = all.find((e) => e.chat === chat && e.n === ev.n);
    cur.rsvp[who] = st;
    save(all);
    await sock.sendMessage(chat, { text: `${emo} @${digits(who)} ${st === 'ikut' ? 'ikut' : st === 'mungkin' ? 'mungkin ikut' : 'tidak bisa ikut'} di *${cur.title}* (#${cur.n})`, mentions: [who] }, { quoted: msg });
    return sendCard(ctx, cur, cfg);
  };
}
commands.acara = commands.event;
commands.agenda = commands.event;

// ---------- pengingat otomatis ----------
const live = { sock: null, timer: null };
function tick() {
  const sock = live.sock;
  if (!sock) return;
  const now = Date.now();
  const all = load();
  let changed = false;
  for (const ev of all) {
    if (ev.done) continue;
    const going = Object.keys(ev.rsvp).filter((j) => ev.rsvp[j] !== 'gabisa');
    if (now >= ev.at) {
      ev.done = true; changed = true;
      if (now - ev.at < 30 * 60000) sock.sendMessage(ev.chat, { text: `🚀 *ACARA DIMULAI*\n*${ev.title}*${ev.place ? '\n📍 ' + ev.place : ''}\n\n${mention(going)}`, mentions: going }).catch(() => {});
    } else if (!ev.r1h && ev.at - now <= 3600000) {
      ev.r1h = true; changed = true;
      sock.sendMessage(ev.chat, { text: `⏰ *1 JAM LAGI*\n*${ev.title}*\n🗓️ ${fmtDate(ev.at)}${ev.place ? '\n📍 ' + ev.place : ''}\n\n${mention(going)}`, mentions: going }).catch(() => {});
    }
  }
  const keep = all.filter((e) => !(e.done && now - e.at > 3 * 86400000)); // buang acara lama
  if (changed || keep.length !== all.length) save(keep);
}
// Dipanggil index.js tiap bot terhubung.
function start(sock) {
  live.sock = sock;
  if (!live.timer) {
    live.timer = setInterval(() => { try { tick(); } catch (e) { console.log('Gagal pengingat acara:', e.message); } }, 30000);
    if (live.timer.unref) live.timer.unref();
  }
}

module.exports = { commands, start, parseWhen, tick, _live: live };
