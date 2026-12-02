// Fitur baru (murni JavaScript, tanpa layanan luar, aman untuk nodejs-mobile).
// GAME  : tebakwarna, mathrush, kotakmisteri, taruhkoin   (hadiah/taruhan memakai Koin Roma 🪙 dari grupseru6.js)
// TOOLS : hashing, uuidgen, infowarna, selisihhari, ukuranfile
const crypto = require('crypto');

const rnd = (n) => crypto.randomInt(n);
const pick = (a) => a[rnd(a.length)];
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const fmt = (n) => Number(n).toLocaleString('id-ID');

function coins() {
  try {
    return require('./grupseru6').coins;
  } catch (_) {
    return null;
  }
}
const balance = (jid) => {
  const c = coins();
  return c ? c.acct(jid).c : 0;
};
const addCoins = (jid, n) => {
  const c = coins();
  return c ? c.addCoins(jid, n) : 0;
};

const TTL = 5 * 60 * 1000;
const alive = (g) => g && Date.now() - g.t < TTL;

// =====================================================================================================
// GAME
// =====================================================================================================

// ---- tebakwarna: hitung jumlah emoji warna tertentu dalam kotak acak. Siapa cepat dia dapat. ----
const WARNA = ['🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '🟫'];
const NAMA = { '🟥': 'merah', '🟧': 'oranye', '🟨': 'kuning', '🟩': 'hijau', '🟦': 'biru', '🟪': 'ungu', '🟫': 'coklat' };
const warnaGames = new Map();

const tebakwarna = async ({ msg, args, reply, cfg }) => {
  const chat = msg.key.remoteJid;
  const g = warnaGames.get(chat);
  const a = (args[0] || '').toLowerCase();
  if (a === 'nyerah' || a === 'stop') {
    if (!alive(g)) return reply('Tidak ada soal tebakwarna yang sedang berjalan.');
    warnaGames.delete(chat);
    return reply(`Yah menyerah. Jawabannya: ${g.ans} buah ${g.target}.`);
  }
  if (/^\d+$/.test(a)) {
    if (!alive(g)) return reply(`Belum ada soal. Mulai dengan ${cfg.prefix}tebakwarna`);
    if (Number(a) !== g.ans) return reply('❌ Belum tepat, coba hitung lagi.');
    warnaGames.delete(chat);
    const who = senderJid(msg);
    const prize = 10 + g.level * 5;
    const now = addCoins(who, prize);
    return reply(`✅ Benar! Ada ${g.ans} buah ${g.target}.\n+${prize} 🪙 (saldo ${fmt(now)})`);
  }
  if (alive(g)) return reply(`Soal masih berjalan: berapa jumlah ${g.target}? Jawab ${cfg.prefix}tebakwarna <angka>`);
  const level = 1 + rnd(3); // 1 = 5x5, 2 = 6x6, 3 = 7x7 (makin besar makin sulit)
  const size = 4 + level;
  const pal = [...WARNA].sort(() => rnd(3) - 1).slice(0, 3 + level);
  const target = pick(pal);
  let ans = 0;
  const rows = [];
  for (let y = 0; y < size; y++) {
    let r = '';
    for (let x = 0; x < size; x++) {
      const c = pick(pal);
      if (c === target) ans++;
      r += c;
    }
    rows.push(r);
  }
  if (ans === 0) {
    rows[0] = target + rows[0].slice(target.length);
    ans = 1;
  }
  warnaGames.set(chat, { target, ans, level, t: Date.now() });
  return reply(
    `🎨 *TEBAK WARNA*\nHitung ada berapa ${target} (${NAMA[target]}) di kotak ini:\n\n${rows.join('\n')}\n\n` +
      `Jawab: ${cfg.prefix}tebakwarna <angka>  |  Menyerah: ${cfg.prefix}tebakwarna nyerah`
  );
};

// ---- mathrush: soal hitung cepat, jawaban pertama yang benar menang ----
const mathGames = new Map();
const mathrush = async ({ msg, args, reply, cfg }) => {
  const chat = msg.key.remoteJid;
  const g = mathGames.get(chat);
  const a = (args[0] || '').trim();
  if (/^-?\d+$/.test(a)) {
    if (!g || Date.now() - g.t > 60000) {
      mathGames.delete(chat);
      return reply(`Tidak ada soal aktif (batas waktu 60 detik). Mulai dengan ${cfg.prefix}mathrush`);
    }
    if (Number(a) !== g.ans) return reply('❌ Salah, coba lagi!');
    mathGames.delete(chat);
    const secs = ((Date.now() - g.t) / 1000).toFixed(1);
    const prize = Math.max(10, 30 - Math.floor((Date.now() - g.t) / 2000));
    const now = addCoins(senderJid(msg), prize);
    return reply(`⚡ Benar dalam ${secs} detik! ${g.q} = ${g.ans}\n+${prize} 🪙 (saldo ${fmt(now)})`);
  }
  if (g && Date.now() - g.t <= 60000) return reply(`Soal masih berjalan: ${g.q} = ?\nJawab ${cfg.prefix}mathrush <angka>`);
  const ops = [
    () => { const x = 10 + rnd(90), y = 10 + rnd(90); return [`${x} + ${y}`, x + y]; },
    () => { const x = 50 + rnd(100), y = 10 + rnd(40); return [`${x} - ${y}`, x - y]; },
    () => { const x = 3 + rnd(12), y = 3 + rnd(12); return [`${x} × ${y}`, x * y]; },
    () => { const x = 2 + rnd(9), y = 2 + rnd(9), z = 5 + rnd(30); return [`${x} × ${y} + ${z}`, x * y + z]; },
  ];
  const [q, ans] = pick(ops)();
  mathGames.set(chat, { q, ans, t: Date.now() });
  return reply(`🧮 *MATH RUSH*\nBerapa hasil: *${q}* ?\nJawab cepat: ${cfg.prefix}mathrush <angka> (60 detik)`);
};

// ---- kotakmisteri: pilih 1 dari 3 kotak (bayar 20 koin) ----
const kotakmisteri = async ({ msg, args, reply, cfg }) => {
  const COST = 20;
  const n = parseInt(args[0], 10);
  if (!(n >= 1 && n <= 3)) {
    return reply(`🎁 *KOTAK MISTERI*\nAda 3 kotak: 📦1 📦2 📦3. Satu isinya hadiah besar, satu kecil, satu kosong.\nBiaya ${COST} 🪙.\nPilih: ${cfg.prefix}kotakmisteri <1-3>`);
  }
  const who = senderJid(msg);
  if (balance(who) < COST) return reply(`Koinmu kurang. Butuh ${COST} 🪙, saldo ${fmt(balance(who))}. Ambil koin dengan ${cfg.prefix}harian`);
  addCoins(who, -COST);
  const prizes = [0, 10, 50].sort(() => rnd(3) - 1);
  const got = prizes[n - 1];
  const now = addCoins(who, got);
  const show = prizes.map((p, i) => `📦${i + 1}: ${p ? p + ' 🪙' : 'kosong'}${i === n - 1 ? ' ◀' : ''}`).join('\n');
  const head = got >= 50 ? '🎉 JACKPOT!' : got > 0 ? '👍 Lumayan.' : '😅 Zonk!';
  return reply(`${head}\n${show}\n\nSaldo: ${fmt(now)} 🪙`);
};

// ---- taruhkoin: tebak kepala/ekor, menang = taruhan x2 ----
const lastBet = new Map();
const taruhkoin = async ({ msg, args, reply, cfg }) => {
  const MIN = 10, MAX = 500;
  const side = (args[0] || '').toLowerCase();
  const amt = parseInt(args[1], 10);
  const s = side === 'kepala' || side === 'k' ? 'kepala' : side === 'ekor' || side === 'e' ? 'ekor' : null;
  if (!s || !(amt >= MIN)) {
    return reply(`🪙 *TARUH KOIN*\nPakai: ${cfg.prefix}taruhkoin <kepala|ekor> <jumlah>\nMinimal ${MIN}, maksimal ${MAX}. Menang = taruhan dobel.`);
  }
  const who = senderJid(msg);
  if (Date.now() - (lastBet.get(who) || 0) < 4000) return reply('Sabar, tunggu beberapa detik dulu.');
  if (amt > MAX) return reply(`Taruhan maksimal ${MAX} 🪙.`);
  if (balance(who) < amt) return reply(`Koinmu kurang. Saldo ${fmt(balance(who))} 🪙.`);
  lastBet.set(who, Date.now());
  const res = rnd(2) ? 'kepala' : 'ekor';
  if (res === s) {
    const now = addCoins(who, amt);
    return reply(`🪙 Koin mendarat: *${res}*\n✅ Menang +${fmt(amt)} 🪙 (saldo ${fmt(now)})`);
  }
  const now = addCoins(who, -amt);
  return reply(`🪙 Koin mendarat: *${res}*\n❌ Kalah -${fmt(amt)} 🪙 (saldo ${fmt(now)})`);
};

// =====================================================================================================
// TOOLS
// =====================================================================================================
function targetText(msg, args) {
  const t = args.join(' ').trim();
  if (t) return t;
  const ci = (msg.message && msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
  const q = ci.quotedMessage || {};
  return (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || '').trim();
}

const hashing = async ({ msg, args, reply, cfg }) => {
  const algo = (args[0] || '').toLowerCase();
  const ALG = ['md5', 'sha1', 'sha256', 'sha512'];
  if (!ALG.includes(algo)) return reply(`Pakai: ${cfg.prefix}hashing <${ALG.join('|')}> <teks> (atau balas pesan)`);
  const t = targetText(msg, args.slice(1));
  if (!t) return reply(`Teksnya mana? ${cfg.prefix}hashing ${algo} <teks>`);
  return reply(`🔐 *${algo.toUpperCase()}*\n${crypto.createHash(algo).update(t).digest('hex')}`);
};

const uuidgen = async ({ args, reply }) => {
  const n = Math.min(10, Math.max(1, parseInt(args[0], 10) || 1));
  return reply('🆔 *UUID v4*\n' + Array.from({ length: n }, () => crypto.randomUUID()).join('\n'));
};

function parseColor(s) {
  s = String(s || '').trim().toLowerCase();
  let m = s.match(/^#?([0-9a-f]{6})$/);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^#?([0-9a-f]{3})$/);
  if (m) return m[1].split('').map((c) => parseInt(c + c, 16));
  m = s.match(/^(?:rgb\()?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)?$/);
  if (m && [m[1], m[2], m[3]].every((v) => Number(v) <= 255)) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}
const infowarna = async ({ args, reply, cfg }) => {
  const rgb = parseColor(args.join(' '));
  if (!rgb) return reply(`Pakai: ${cfg.prefix}infowarna #ff8800  atau  ${cfg.prefix}infowarna 255 136 0`);
  const [r, g, b] = rgb.map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = Math.round((h * 60 + 360) % 360);
  const l = (mx + mn) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const hex = '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  return reply(`🎨 *Info warna*\nHEX: ${hex}\nRGB: rgb(${rgb.join(', ')})\nHSL: hsl(${h}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`);
};

// Tanggal: dd-mm-yyyy, dd/mm/yyyy, atau yyyy-mm-dd. Dihitung di UTC supaya tidak terpengaruh zona waktu.
function parseDate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  let y, mo, d;
  if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt : null;
}
const selisihhari = async ({ args, reply, cfg }) => {
  const a = parseDate(args[0]);
  let b = args[1] ? parseDate(args[1]) : null;
  if (!a || (args[1] && !b)) return reply(`Pakai: ${cfg.prefix}selisihhari <tanggal> [tanggal kedua]\nContoh: ${cfg.prefix}selisihhari 17-08-2026 (dihitung dari hari ini WIB)\nFormat: dd-mm-yyyy atau yyyy-mm-dd`);
  if (!b) {
    const w = new Date(Date.now() + 7 * 3600 * 1000); // hari ini menurut WIB
    b = new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()));
  }
  const days = Math.round((b - a) / 86400000);
  const abs = Math.abs(days);
  const weeks = Math.floor(abs / 7);
  const txt = days === 0 ? 'Tanggalnya sama (0 hari).' : `${fmt(abs)} hari (${fmt(weeks)} minggu ${abs % 7} hari)\n${days > 0 ? 'Tanggal pertama LEBIH DULU dari tanggal kedua/hari ini.' : 'Tanggal pertama masih AKAN DATANG dari tanggal kedua/hari ini.'}`;
  return reply(`📅 *Selisih hari*\n${txt}`);
};

const UKURAN = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 };
const ukuranfile = async ({ args, reply, cfg }) => {
  const n = parseFloat(String(args[0] || '').replace(',', '.'));
  const u = (args[1] || '').toLowerCase();
  if (!(n >= 0) || !(u in UKURAN)) return reply(`Pakai: ${cfg.prefix}ukuranfile <angka> <b|kb|mb|gb|tb>\nContoh: ${cfg.prefix}ukuranfile 2.5 gb`);
  const bytes = n * UKURAN[u];
  const out = Object.keys(UKURAN).map((k) => `${k.toUpperCase()}: ${+(bytes / UKURAN[k]).toPrecision(6)}`);
  return reply(`💾 *Konversi ukuran* (basis 1024)\n${out.join('\n')}`);
};

const commands = { tebakwarna, mathrush, kotakmisteri, taruhkoin, hashing, uuidgen, infowarna, selisihhari, ukuranfile };

// Nama perintah game: ikut dimatikan oleh !gamemode off
const GAMES = new Set(['tebakwarna', 'mathrush', 'kotakmisteri', 'taruhkoin']);

module.exports = { commands, GAMES };
