// Fitur baru tahap 2029 (murni JavaScript, tanpa layanan luar, aman untuk nodejs-mobile).
// GAME  : artiemoji, rodaroma, duelkoin, tinggirendah   (koin memakai Koin Roma 🪙 dari grupseru6.js)
// TOOLS : cekbmr, tulisbalik, tabelkali, rataangka
const crypto = require('crypto');

const rnd = (n) => crypto.randomInt(n);
const pick = (a) => a[rnd(a.length)];
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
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

function mentionOf(msg) {
  const m = msg.message || {};
  for (const k of Object.keys(m)) {
    const ci = m[k] && typeof m[k] === 'object' ? m[k].contextInfo : null;
    if (!ci) continue;
    if (ci.mentionedJid && ci.mentionedJid[0]) return ci.mentionedJid[0];
    if (ci.participant) return ci.participant;
  }
  return null;
}

// =====================================================================================================
// GAME
// =====================================================================================================

// ---- artiemoji: tebak kata dari emoji ----
const EMOJI = [
  ['👑🦁', ['singa']], ['🌧️☔', ['hujan']], ['🍌🐒', ['monyet']], ['🎂🕯️', ['ulang tahun', 'ultah']],
  ['📚🏫', ['sekolah']], ['🌋🔥', ['gunung berapi', 'gunung api']], ['🚂🛤️', ['kereta', 'kereta api']],
  ['🛫☁️', ['pesawat']], ['🎣🐟', ['memancing', 'mancing']], ['🕌🌙', ['masjid']], ['🏝️🥥', ['pantai']],
  ['🥶⛄', ['salju']], ['🎬🍿', ['bioskop']], ['💍👰', ['nikah', 'pernikahan', 'menikah']],
  ['🦷🪥', ['sikat gigi']], ['🌻☀️', ['bunga matahari']], ['🐝🍯', ['madu']], ['🐄🥛', ['susu']],
  ['⚽🥅', ['gol', 'sepak bola', 'sepakbola']], ['🔑🚪', ['kunci']], ['🍞🧈', ['roti']], ['🐓🍳', ['telur']],
];
const emojiGames = new Map();
const artiemoji = async ({ msg, args, reply, cfg }) => {
  const chat = msg.key.remoteJid;
  const g = emojiGames.get(chat);
  const a = args.join(' ').trim().toLowerCase();
  if (a === 'nyerah' || a === 'stop') {
    if (!g) return reply('Tidak ada soal artiemoji yang berjalan.');
    emojiGames.delete(chat);
    return reply(`Jawabannya: *${g.ans[0]}*`);
  }
  if (a === 'hint' || a === 'petunjuk') {
    if (!g) return reply(`Belum ada soal. Mulai dengan ${cfg.prefix}artiemoji`);
    const w = g.ans[0];
    return reply(`💡 Petunjuk: ${w[0]}${w.slice(1).replace(/[^ ]/g, '_')} (${w.replace(/ /g, '').length} huruf)`);
  }
  if (a) {
    if (!g || Date.now() - g.t > 5 * 60 * 1000) {
      emojiGames.delete(chat);
      return reply(`Belum ada soal. Mulai dengan ${cfg.prefix}artiemoji`);
    }
    if (!g.ans.includes(a)) return reply('❌ Belum tepat. Coba lagi, atau ketik hint.');
    emojiGames.delete(chat);
    const now = addCoins(senderJid(msg), 15);
    return reply(`✅ Benar! *${g.ans[0]}*\n+15 🪙 (saldo ${fmt(now)})`);
  }
  if (g && Date.now() - g.t < 5 * 60 * 1000) return reply(`Soal masih berjalan: ${g.q}\nJawab ${cfg.prefix}artiemoji <jawaban>`);
  const [q, ans] = pick(EMOJI);
  emojiGames.set(chat, { q, ans, t: Date.now() });
  return reply(`🧩 *ARTI EMOJI*\nApa arti: ${q} ?\n\nJawab: ${cfg.prefix}artiemoji <jawaban>\nBantuan: ${cfg.prefix}artiemoji hint | ${cfg.prefix}artiemoji nyerah`);
};

// ---- rodaroma: putar roda hadiah (25 koin) ----
const WHEEL = [
  ['💥 BANGKRUT', 0, 32], ['10 🪙', 10, 25], ['25 🪙', 25, 20], ['50 🪙', 50, 15], ['100 🪙', 100, 7], ['💎 250 🪙 JACKPOT', 250, 1],
];
const lastSpin = new Map();
const rodaroma = async ({ msg, reply, cfg }) => {
  const COST = 25;
  const who = senderJid(msg);
  if (Date.now() - (lastSpin.get(who) || 0) < 5000) return reply('Rodanya masih berputar, tunggu sebentar.');
  if (balance(who) < COST) return reply(`Koinmu kurang. Biaya ${COST} 🪙, saldo ${fmt(balance(who))}. Ambil koin dengan ${cfg.prefix}harian`);
  lastSpin.set(who, Date.now());
  addCoins(who, -COST);
  let r = rnd(100);
  let hit = WHEEL[0];
  for (const w of WHEEL) {
    if (r < w[2]) { hit = w; break; }
    r -= w[2];
  }
  const now = addCoins(who, hit[1]);
  return reply(`🎡 *RODA ROMA* (-${COST} 🪙)\nRoda berhenti di: *${hit[0]}*\nSaldo: ${fmt(now)} 🪙`);
};

// ---- duelkoin: adu nasib 50:50 melawan teman ----
const duels = new Map(); // chat -> { from, to, bet, t }
const duelkoin = async ({ msg, args, reply, cfg, sock }) => {
  const chat = msg.key.remoteJid;
  const me = senderJid(msg);
  const a = (args[0] || '').toLowerCase();
  const d = duels.get(chat);
  const live = d && Date.now() - d.t < 2 * 60 * 1000;
  if (a === 'terima' || a === 'tolak') {
    if (!live) return reply('Tidak ada tantangan duel yang menunggu.');
    if (digits(me) !== digits(d.to)) return reply('Tantangan ini bukan untukmu.');
    duels.delete(chat);
    if (a === 'tolak') return reply('Tantangan duel ditolak. 🏳️');
    if (balance(d.from) < d.bet) return reply('Penantang sudah tidak punya cukup koin. Duel batal.');
    if (balance(me) < d.bet) return reply(`Koinmu kurang untuk menerima (butuh ${fmt(d.bet)} 🪙).`);
    const win = rnd(2) ? d.from : me;
    const lose = win === d.from ? me : d.from;
    addCoins(win, d.bet);
    addCoins(lose, -d.bet);
    const m = [win, lose];
    return sock.sendMessage(
      chat,
      { text: `⚔️ *DUEL KOIN* ⚔️\nPemenang: @${digits(win)} +${fmt(d.bet)} 🪙\nKalah: @${digits(lose)} -${fmt(d.bet)} 🪙`, mentions: m },
      { quoted: msg }
    );
  }
  const target = mentionOf(msg);
  const bet = parseInt(args.find((x) => /^\d+$/.test(x) && x.length < 7), 10);
  if (!chat.endsWith('@g.us')) return reply('Duel hanya bisa dipakai di grup.');
  if (!target || !(bet >= 10)) {
    return reply(`⚔️ *DUEL KOIN*\nTantang temanmu: ${cfg.prefix}duelkoin @teman <taruhan>\nMinimal 10, maksimal 1000 🪙. Teman menjawab ${cfg.prefix}duelkoin terima / tolak.`);
  }
  if (digits(target) === digits(me)) return reply('Tidak bisa menantang diri sendiri.');
  if (bet > 1000) return reply('Taruhan maksimal 1000 🪙.');
  if (balance(me) < bet) return reply(`Koinmu kurang. Saldo ${fmt(balance(me))} 🪙.`);
  duels.set(chat, { from: me, to: target, bet, t: Date.now() });
  return sock.sendMessage(
    chat,
    { text: `⚔️ @${digits(me)} menantang @${digits(target)} duel ${fmt(bet)} 🪙!\n@${digits(target)}, ketik *${cfg.prefix}duelkoin terima* atau *${cfg.prefix}duelkoin tolak* (2 menit).`, mentions: [me, target] },
    { quoted: msg }
  );
};

// ---- tinggirendah: tebak kartu berikutnya lebih tinggi/rendah, bisa ambil hadiah kapan saja ----
const HL = new Map(); // chat|user -> { card, bet, streak, t }
const NAMAKARTU = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUIT = ['♠️', '♥️', '♦️', '♣️'];
const draw = () => 1 + rnd(13);
const show = (v) => `🃏 ${NAMAKARTU[v]}${pick(SUIT)}`;
const mult = (s) => Math.round(Math.pow(1.4, s) * 100) / 100;
const tinggirendah = async ({ msg, args, reply, cfg }) => {
  const key = msg.key.remoteJid + '|' + digits(senderJid(msg));
  const who = senderJid(msg);
  const a = (args[0] || '').toLowerCase();
  const g = HL.get(key);
  const live = g && Date.now() - g.t < 5 * 60 * 1000;
  if (['tinggi', 'rendah', 'ambil'].includes(a)) {
    if (!live) {
      HL.delete(key);
      return reply(`Belum ada permainan. Mulai dengan ${cfg.prefix}tinggirendah <taruhan>`);
    }
    if (a === 'ambil') {
      if (g.streak === 0) return reply(`Tebak dulu minimal sekali. Ketik ${cfg.prefix}tinggirendah tinggi atau rendah.`);
      HL.delete(key);
      const pay = Math.floor(g.bet * mult(g.streak));
      const now = addCoins(who, pay);
      return reply(`💰 Kamu ambil hadiah: +${fmt(pay)} 🪙 (×${mult(g.streak)})\nSaldo: ${fmt(now)} 🪙`);
    }
    const next = draw();
    if (next === g.card) {
      g.t = Date.now();
      return reply(`${show(next)}\nSama! Seri, coba tebak lagi dari kartu ini.`);
    }
    const ok = a === 'tinggi' ? next > g.card : next < g.card;
    if (!ok) {
      HL.delete(key);
      return reply(`${show(next)}\n❌ Salah! Taruhan ${fmt(g.bet)} 🪙 hangus.`);
    }
    g.card = next;
    g.streak++;
    g.t = Date.now();
    return reply(
      `${show(next)}\n✅ Benar! Beruntun ${g.streak}× → hadiah sekarang ${fmt(Math.floor(g.bet * mult(g.streak)))} 🪙\n` +
        `Lanjut: ${cfg.prefix}tinggirendah tinggi / rendah\nAmbil hadiah: ${cfg.prefix}tinggirendah ambil`
    );
  }
  const bet = parseInt(a, 10);
  if (!(bet >= 10)) {
    return reply(`🃏 *TINGGI RENDAH*\nMulai: ${cfg.prefix}tinggirendah <taruhan> (10–300 🪙)\nTebak kartu berikutnya lebih tinggi atau rendah. Tiap benar hadiahnya ×1,4, ambil kapan saja sebelum salah!\nUrutan kartu: A paling rendah, K paling tinggi.`);
  }
  if (live) return reply(`Permainanmu masih jalan (taruhan ${fmt(g.bet)} 🪙, beruntun ${g.streak}×).\nKetik ${cfg.prefix}tinggirendah tinggi / rendah / ambil`);
  if (bet > 300) return reply('Taruhan maksimal 300 🪙.');
  if (balance(who) < bet) return reply(`Koinmu kurang. Saldo ${fmt(balance(who))} 🪙.`);
  addCoins(who, -bet);
  const card = draw();
  HL.set(key, { card, bet, streak: 0, t: Date.now() });
  return reply(`🃏 *TINGGI RENDAH* (taruhan ${fmt(bet)} 🪙)\nKartu sekarang: ${show(card)}\nKartu berikutnya lebih...\n${cfg.prefix}tinggirendah tinggi  |  ${cfg.prefix}tinggirendah rendah`);
};

// =====================================================================================================
// TOOLS
// =====================================================================================================

// cekbmr <pria|wanita> <berat kg> <tinggi cm> <umur> [aktivitas 1-5]  -> kebutuhan kalori harian (Mifflin-St Jeor)
const cekbmr = async ({ args, reply, cfg }) => {
  const g = (args[0] || '').toLowerCase();
  const [w, h, u] = [args[1], args[2], args[3]].map((x) => parseFloat(String(x || '').replace(',', '.')));
  const lv = parseInt(args[4], 10) || 2;
  if (!['pria', 'wanita', 'p', 'w', 'l', 'cowok', 'cewek'].includes(g) || !(w > 0 && h > 0 && u > 0)) {
    return reply(
      `🔥 *Hitung kebutuhan kalori*\nPakai: ${cfg.prefix}cekbmr <pria|wanita> <berat kg> <tinggi cm> <umur> [aktivitas 1-5]\n` +
        `Contoh: ${cfg.prefix}cekbmr pria 65 170 20 3\n\nAktivitas: 1 jarang gerak, 2 ringan (bawaan), 3 sedang, 4 aktif, 5 sangat aktif`
    );
  }
  const male = ['pria', 'p', 'l', 'cowok'].includes(g);
  const bmr = 10 * w + 6.25 * h - 5 * u + (male ? 5 : -161);
  const f = [1.2, 1.375, 1.55, 1.725, 1.9][Math.min(5, Math.max(1, lv)) - 1];
  const tdee = bmr * f;
  return reply(
    `🔥 *Kebutuhan kalori*\nBMR (istirahat total): ${fmt(Math.round(bmr))} kkal\nKebutuhan harian: *${fmt(Math.round(tdee))} kkal*\n` +
      `Turun berat ±0,5 kg/minggu: ${fmt(Math.round(tdee - 500))} kkal\nNaik berat ±0,5 kg/minggu: ${fmt(Math.round(tdee + 500))} kkal\n_(perkiraan umum, bukan saran medis)_`
  );
};

const tulisbalik = async ({ msg, args, reply, cfg }) => {
  let t = args.join(' ').trim();
  if (!t) {
    const ci = (msg.message && msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
    const q = ci.quotedMessage || {};
    t = (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || '').trim();
  }
  if (!t) return reply(`Pakai: ${cfg.prefix}tulisbalik <teks> (atau balas pesan)`);
  return reply([...t].reverse().join(''));
};

const tabelkali = async ({ args, reply, cfg }) => {
  const n = parseInt(args[0], 10);
  const to = Math.min(20, Math.max(1, parseInt(args[1], 10) || 10));
  if (!Number.isFinite(n) || Math.abs(n) > 100000) return reply(`Pakai: ${cfg.prefix}tabelkali <angka> [sampai]\nContoh: ${cfg.prefix}tabelkali 7`);
  return reply(`✖️ *Tabel perkalian ${n}*\n` + Array.from({ length: to }, (_, i) => `${n} × ${i + 1} = ${fmt(n * (i + 1))}`).join('\n'));
};

const rataangka = async ({ args, reply, cfg }) => {
  const nums = args.join(' ').split(/[\s,;]+/).map((x) => parseFloat(x.replace(',', '.'))).filter((x) => Number.isFinite(x));
  if (nums.length < 2) return reply(`Pakai: ${cfg.prefix}rataangka <angka dipisah spasi/koma>\nContoh: ${cfg.prefix}rataangka 80 75 90 85`);
  const s = [...nums].sort((a, b) => a - b);
  const sum = nums.reduce((x, y) => x + y, 0);
  const mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  const cnt = new Map();
  nums.forEach((x) => cnt.set(x, (cnt.get(x) || 0) + 1));
  const top = Math.max(...cnt.values());
  const modus = top === 1 ? '-' : [...cnt].filter(([, c]) => c === top).map(([x]) => x).join(', ');
  const r = (x) => +x.toFixed(4);
  return reply(
    `📊 *Statistik ${nums.length} angka*\nJumlah: ${r(sum)}\nRata-rata: ${r(sum / nums.length)}\nMedian: ${r(mid)}\nModus: ${modus}\nTerkecil: ${s[0]} | Terbesar: ${s[s.length - 1]}\nSelisih (rentang): ${r(s[s.length - 1] - s[0])}`
  );
};

const commands = { artiemoji, rodaroma, duelkoin, tinggirendah, cekbmr, tulisbalik, tabelkali, rataangka };
const GAMES = new Set(['artiemoji', 'rodaroma', 'duelkoin', 'tinggirendah']);

module.exports = { commands, GAMES };
