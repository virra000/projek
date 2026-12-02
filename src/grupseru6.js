// Seru-seruan tahap 6 (murni JavaScript, aman untuk nodejs-mobile). Semuanya bisa dimainkan RAMAI-RAMAI di grup
// maupun SENDIRIAN (di chat pribadi, atau di grup tanpa teman):
//   !ulartangga (!ut)          ular tangga 1-6 pemain; main sendiri = melawan Romabot
//   !mastermind                tebak kode angka rahasia, petunjuk 🟢 / 🟡 (jawab langsung di chat)
//   !simon                     hafalkan urutan warna lalu ketik ulang sebelum waktunya habis
//   !akusiapa                  tebak benda/hewan dari petunjuk yang makin jelas; makin cepat makin banyak koin
//   Koin Roma 🪙: !harian !kerja !dompet !kirim !rampok !topkoin !toko !beli
// Semua cuma buat lucu-lucuan. Koin hanya berlaku di dalam bot.
const crypto = require('crypto');
const persist = require('./persist');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const shuffle = (a) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const WIB = 7 * 3600 * 1000;
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
const dayBefore = (d) => new Date(Date.parse(d) - 86400000).toISOString().slice(0, 10);
const fmt = (n) => Number(n).toLocaleString('id-ID');
const bar = (n, max, len = 10) => {
  const f = Math.max(0, Math.min(len, Math.round((n / max) * len)));
  return '█'.repeat(f) + '░'.repeat(len - f);
};
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
// Untuk pesan dari timer: pakai koneksi yang sedang aktif (bukan socket lama yang mungkin sudah putus)
const say = (jid, text, mentions) =>
  persist.say(jid, mentions && mentions.length ? { text, mentions } : { text }).catch(() => null);
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};
function target(msg) {
  const m = msg.message || {};
  const c = (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
  return (c.mentionedJid && c.mentionedJid[0]) || c.participant || null;
}
const pushName = (msg) => String(msg.pushName || '').trim().slice(0, 20) || 'Seseorang';

// ================= Koin Roma 🪙 =================
// id (nomor) -> { c: koin, jid, day: tanggal !harian terakhir, streak, kerja, rampok, shield, title }
const eco = new Map();
persist.register('koinroma', {
  dump: () => ({ eco }),
  load: (d) => {
    for (const [k, v] of d.eco || []) eco.set(k, v);
  },
});

function acct(jid) {
  const id = digits(jid);
  let a = eco.get(id);
  if (!a) {
    a = { c: 0, jid, title: 0 };
    eco.set(id, a);
  }
  a.jid = jid;
  return a;
}
function addCoins(jid, n) {
  const a = acct(jid);
  a.c = Math.max(0, a.c + n);
  return a.c;
}
const TITLES = [
  ['Rakyat Jelata', 0],
  ['Anak Magang', 300],
  ['Juragan Kecil', 1000],
  ['Sultan Kampung', 3000],
  ['Raja Roma', 10000],
  ['Dewa Koin', 50000],
];
const titleOf = (a) => TITLES[a.title || 0][0];
const rankOf = (id) => [...eco.entries()].sort((x, y) => y[1].c - x[1].c).findIndex(([k]) => k === id) + 1;
const left = (ms) => {
  const m = Math.ceil(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} jam ${m % 60} menit` : `${m} menit`;
};

async function harian({ sock, msg }) {
  const who = senderJid(msg);
  const a = acct(who);
  const t = today();
  if (a.day === t) return send(sock, msg, `🎁 ${tag(who)} sudah ambil hadiah harian hari ini. Datang lagi besok ya!\n🪙 Koinmu: ${fmt(a.c)}`, [who]);
  a.streak = a.day === dayBefore(t) ? (a.streak || 0) + 1 : 1;
  a.day = t;
  const base = rnd(100, 200);
  const bonus = Math.min(a.streak, 7) * 20;
  a.c += base + bonus;
  return send(
    sock,
    msg,
    `🎁 *HADIAH HARIAN*\n\n${tag(who)} dapat *${base}* koin${bonus ? ` + bonus beruntun ${bonus}` : ''}!\n🔥 Beruntun: ${a.streak} hari (bonus naik sampai hari ke-7)\n🪙 Koinmu: *${fmt(a.c)}*`,
    [who]
  );
}

const JOBS = [
  ['jadi kurir paket', 'mengantar 40 paket tanpa nyasar'],
  ['jaga warung', 'menjaga warung sambil scroll HP'],
  ['jadi tukang parkir', 'meniup peluit dengan penuh wibawa'],
  ['jadi barista', 'membuat kopi susu gula aren'],
  ['jadi tukang ojek', 'mengantar penumpang lewat jalan tikus'],
  ['jadi youtuber', 'upload video yang ditonton 3 orang (2 di antaranya ibumu)'],
  ['jadi tukang bakso', 'meracik bakso pakai tangan dingin'],
  ['jadi guru les', 'mengajari anak kecil yang lebih pintar darimu'],
  ['ngedit video', 'render video semalaman sampai kipas laptop berdoa'],
  ['jadi badut ulang tahun', 'bikin anak-anak tertawa (dan satu menangis)'],
  ['nyuci piring hajatan', 'mencuci 300 piring tanpa mengeluh (sedikit)'],
  ['jadi admin olshop', 'membalas "ready kak" ratusan kali'],
];
const KERJA_CD = 60 * 60 * 1000;
async function kerja({ sock, msg }) {
  const who = senderJid(msg);
  const a = acct(who);
  const wait = (a.kerja || 0) + KERJA_CD - Date.now();
  if (wait > 0) return send(sock, msg, `😮‍💨 ${tag(who)} masih capek habis kerja. Istirahat ${left(wait)} lagi.`, [who]);
  a.kerja = Date.now();
  const [job, desc] = pick(JOBS);
  const lucky = Math.random() < 0.12;
  const pay = lucky ? rnd(150, 250) : rnd(40, 100);
  a.c += pay;
  return send(
    sock,
    msg,
    `💼 ${tag(who)} ${job}: ${desc}.\n${lucky ? '🎉 Dapat TIP besar! ' : ''}Gaji: *${pay}* koin\n🪙 Koinmu: *${fmt(a.c)}*\n_Kerja lagi bisa 1 jam lagi._`,
    [who]
  );
}

async function dompet({ sock, msg }) {
  const who = target(msg) || senderJid(msg);
  const a = acct(who);
  const r = rankOf(digits(who));
  return send(
    sock,
    msg,
    `👛 *DOMPET*\n\n${tag(who)}\n🏷️ Gelar: *${titleOf(a)}*\n🪙 Koin: *${fmt(a.c)}*\n🏆 Peringkat: #${r}\n🔥 Beruntun harian: ${a.streak || 0} hari`,
    [who]
  );
}

async function kirim({ sock, msg, args, cfg }) {
  const who = senderJid(msg);
  const to = target(msg);
  const amt = parseInt(
    (args.find((x) => !String(x).startsWith('@') && /^\d[\d.,]*$/.test(x)) || '').replace(/[.,]/g, ''),
    10
  );
  if (!to || !amt) return send(sock, msg, `Format: *${cfg.prefix}kirim @orang <jumlah>* (atau balas pesannya)\nContoh: ${cfg.prefix}kirim @budi 100`);
  if (digits(to) === digits(who)) return send(sock, msg, 'Kirim ke diri sendiri? Koinnya cuma muter-muter 😅');
  if (amt < 1) return send(sock, msg, 'Jumlah minimal 1 koin.');
  const a = acct(who);
  if (a.c < amt) return send(sock, msg, `Koinmu kurang. Saldo: ${fmt(a.c)} 🪙`);
  a.c -= amt;
  const b = acct(to);
  b.c += amt;
  return send(sock, msg, `💸 ${tag(who)} mengirim *${fmt(amt)}* koin ke ${tag(to)}\nSaldo kamu: ${fmt(a.c)} 🪙`, [who, to]);
}

const ROB_CD = 20 * 60 * 1000;
const SHIELD_MS = 10 * 60 * 1000;
async function rampok({ sock, msg, cfg }) {
  const who = senderJid(msg);
  const to = target(msg);
  if (!to) return send(sock, msg, `Siapa yang mau dirampok? Tag orangnya atau balas pesannya: *${cfg.prefix}rampok @orang*`);
  if (digits(to) === digits(who)) return send(sock, msg, 'Merampok diri sendiri? Dompet kamu sendiri aman kok.');
  const a = acct(who);
  const wait = (a.rampok || 0) + ROB_CD - Date.now();
  if (wait > 0) return send(sock, msg, `🕶️ ${tag(who)} masih bersembunyi dari polisi. Tunggu ${left(wait)} lagi.`, [who]);
  const v = acct(to);
  if (v.c < 50) return send(sock, msg, `${tag(to)} hartanya kurang dari 50 koin. Kasihan, jangan dirampok 😭`, [to]);
  if ((v.shield || 0) > Date.now()) return send(sock, msg, `🛡️ ${tag(to)} baru saja dirampok dan sekarang dijaga satpam. Coba lagi nanti.`, [to]);
  a.rampok = Date.now();
  if (Math.random() < 0.45) {
    const take = Math.max(10, Math.min(300, Math.floor((v.c * rnd(10, 25)) / 100)));
    v.c -= take;
    a.c += take;
    v.shield = Date.now() + SHIELD_MS;
    return send(sock, msg, `🥷 *BERHASIL!* ${tag(who)} merampok ${tag(to)} dan kabur membawa *${fmt(take)}* koin!\n🪙 Koinmu: ${fmt(a.c)}`, [who, to]);
  }
  const fine = Math.min(a.c, rnd(30, 60));
  a.c -= fine;
  v.c += fine;
  return send(sock, msg, `🚔 *GAGAL!* ${tag(who)} ketahuan saat mau merampok ${tag(to)} dan harus ganti rugi *${fine}* koin.\n🪙 Koinmu: ${fmt(a.c)}`, [who, to]);
}

async function topkoin({ sock, msg }) {
  const top = [...eco.values()].filter((a) => a.c > 0).sort((x, y) => y.c - x.c).slice(0, 10);
  if (!top.length) return send(sock, msg, 'Belum ada yang punya koin. Mulai dengan *!harian*!');
  const medal = ['🥇', '🥈', '🥉'];
  return send(
    sock,
    msg,
    `🏆 *ORANG TERKAYA ROMABOT*\n\n` + top.map((a, i) => `${medal[i] || i + 1 + '.'} ${tag(a.jid)} (${titleOf(a)}) - ${fmt(a.c)} 🪙`).join('\n'),
    top.map((a) => a.jid)
  );
}

async function toko({ sock, msg, cfg }) {
  const a = acct(senderJid(msg));
  return send(
    sock,
    msg,
    `🏪 *TOKO GELAR*\nGelarmu: *${titleOf(a)}*  •  🪙 ${fmt(a.c)}\n\n` +
      TITLES.slice(1).map(([n, p], i) => `${i + 1}. ${n} - ${fmt(p)} 🪙${a.title === i + 1 ? ' ✅' : ''}`).join('\n') +
      `\n\nBeli: *${cfg.prefix}beli <nomor>*`
  );
}
async function beli({ sock, msg, args, cfg }) {
  const who = senderJid(msg);
  const a = acct(who);
  const n = parseInt(args[0], 10);
  if (!n || n < 1 || n >= TITLES.length) return send(sock, msg, `Pilih nomor gelar dari *${cfg.prefix}toko*. Contoh: ${cfg.prefix}beli 1`);
  const [name, price] = TITLES[n];
  if (a.title === n) return send(sock, msg, `Kamu sudah bergelar *${name}*.`);
  if (a.c < price) return send(sock, msg, `Koinmu kurang. Butuh ${fmt(price)} 🪙, kamu punya ${fmt(a.c)}.`);
  a.c -= price;
  a.title = n;
  return send(sock, msg, `🎖️ Selamat ${tag(who)}! Sekarang kamu bergelar *${name}*!\n🪙 Sisa koin: ${fmt(a.c)}`, [who]);
}

// ================= !ulartangga (!ut) =================
const LADDER = { 4: 14, 9: 31, 20: 38, 28: 84, 40: 59, 51: 67, 63: 81, 71: 91 };
const SNAKE = { 17: 7, 54: 34, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 99: 78 };
const UT_MAX = 6;
const UT_TURN_MS = 90 * 1000;
const UT_LOBBY_MS = 10 * 60 * 1000;
const utGames = new Map(); // jid -> game

const utName = (p) => (p.bot ? '🤖 Romabot' : tag(p.jid));
const utHumans = (g) => g.players.filter((p) => !p.bot);
const utMentions = (g) => utHumans(g).map((p) => p.jid);
const utView = (g) =>
  g.players.map((p, i) => `${g.phase === 'play' && i === g.turn ? '👉' : '▫️'} ${utName(p)}\n    ${bar(p.pos, 100, 12)} ${p.pos}/100`).join('\n');

function utMove(p) {
  const roll = rnd(1, 6);
  const lines = [`🎲 ${utName(p)} melempar dadu: *${roll}*`];
  let np = p.pos + roll;
  if (np > 100) {
    np = 100 - (np - 100);
    lines.push(`↩️ Kelebihan! Mundur ke kotak ${np}`);
  }
  p.pos = np;
  if (LADDER[np]) {
    lines.push(`🪜 Naik tangga! ${np} ➜ ${LADDER[np]}`);
    p.pos = LADDER[np];
  } else if (SNAKE[np]) {
    lines.push(`🐍 Digigit ular! ${np} ➜ ${SNAKE[np]}`);
    p.pos = SNAKE[np];
  }
  return { lines, roll, win: p.pos === 100, extra: roll === 6 };
}

function utClear(g) {
  clearTimeout(g.timer);
  clearTimeout(g.botTimer);
}

function utArm(jid, g) {
  clearTimeout(g.timer);
  g.timer = later(() => {
    if (utGames.get(jid) !== g) return;
    if (g.phase === 'lobby') {
      utGames.delete(jid);
      say(jid, '⌛ Lobi ular tangga ditutup karena sepi.');
      return;
    }
    const p = g.players[g.turn];
    if (!p || p.bot) return;
    p.skips = (p.skips || 0) + 1;
    let text;
    if (p.skips >= 2) {
      g.players.splice(g.turn, 1);
      if (g.turn >= g.players.length) g.turn = 0;
      text = `💤 ${utName(p)} dua kali tidak bergerak dan dikeluarkan dari permainan.`;
      if (!utHumans(g).length) {
        utGames.delete(jid);
        utClear(g);
        say(jid, text + '\nPermainan dihentikan karena tidak ada pemain.', [p.jid]);
        return;
      }
      if (g.players.length === 1 && !g.players[0].bot) {
        const w = g.players[0];
        say(jid, text, [p.jid]);
        utWin(jid, g, w, true);
        return;
      }
    } else {
      g.turn = (g.turn + 1) % g.players.length;
      text = `⏭️ ${utName(p)} kelamaan, giliran dilewati.`;
    }
    utAnnounceNext(jid, g, text, [p.jid]);
  }, UT_TURN_MS);
}

// Umumkan giliran berikutnya dan atur timer (kalau giliran bot, bot jalan sendiri)
function utAnnounceNext(jid, g, head, extraMentions) {
  const p = g.players[g.turn];
  utArm(jid, g);
  say(jid, `${head ? head + '\n\n' : ''}${utView(g)}\n\n${p.bot ? '🤖 Giliran Romabot...' : `👉 Giliran ${tag(p.jid)}: ketik *!ut* untuk lempar dadu`}`, [...utMentions(g), ...(extraMentions || [])]);
  if (p.bot) g.botTimer = later(() => utBot(jid), 2000);
}

function utBot(jid) {
  const g = utGames.get(jid);
  if (!g || g.phase !== 'play') return;
  const p = g.players[g.turn];
  if (!p || !p.bot) return;
  const r = utMove(p);
  if (r.win) return utWin(jid, g, p, false, r.lines);
  if (!r.extra) g.turn = (g.turn + 1) % g.players.length;
  utAnnounceNext(jid, g, r.lines.join('\n') + (r.extra ? '\n🎉 Dapat 6, Romabot main lagi!' : ''));
}

function utWin(jid, g, p, byDefault, lines) {
  utClear(g);
  utGames.delete(jid);
  const humans = utHumans(g);
  let text = `${lines ? lines.join('\n') + '\n\n' : ''}🏁 *${utName(p)} SAMPAI KOTAK 100!* 🎉\n\n`;
  if (p.bot) {
    text += 'Romabot menang kali ini 😎 Coba lagi: *!ut bot*';
  } else {
    const prize = humans.length > 1 ? 60 : 30;
    addCoins(p.jid, prize);
    text += `Hadiah: *${prize}* 🪙 untuk ${tag(p.jid)}${byDefault ? ' (lawan keluar semua)' : ''}`;
    if (humans.length > 1) {
      humans.filter((h) => h !== p).forEach((h) => addCoins(h.jid, 10));
      text += `\nPemain lain dapat 10 🪙 hiburan.`;
    }
  }
  say(jid, text, utMentions(g));
}

async function ulartangga({ sock, msg, args, cfg, isOwner }) {
  const jid = msg.key.remoteJid;
  const who = senderJid(msg);
  const id = digits(who);
  const sub = (args[0] || '').toLowerCase();
  const g = utGames.get(jid);
  const p = cfg.prefix;

  if (sub === 'stop' || sub === 'bubar') {
    if (!g) return send(sock, msg, 'Tidak ada permainan ular tangga di sini.');
    if (!isOwner && g.host !== id) return send(sock, msg, 'Hanya pembuat permainan (atau owner) yang bisa menghentikannya.');
    utClear(g);
    utGames.delete(jid);
    return send(sock, msg, '🛑 Permainan ular tangga dihentikan.');
  }
  if (sub === 'status' || sub === 'info') {
    if (!g) return send(sock, msg, `Belum ada permainan. Mulai dengan *${p}ut*`);
    return send(sock, msg, `🐍🪜 *ULAR TANGGA* (${g.phase === 'lobby' ? 'menunggu pemain' : 'berjalan'})\n\n${utView(g)}`, utMentions(g));
  }
  const solo = sub === 'bot' || sub === 'solo' || sub === 'sendiri';

  // Belum ada permainan: buka lobi (atau langsung main melawan bot)
  if (!g) {
    const ng = { phase: 'lobby', host: id, players: [{ id, jid: who, pos: 0, skips: 0 }], turn: 0, timer: null, botTimer: null };
    utGames.set(jid, ng);
    if (solo || !isGroup(msg)) return utStart(sock, msg, ng, jid, p);
    utArm(jid, ng);
    return send(
      sock,
      msg,
      `🐍🪜 *ULAR TANGGA* 🪜🐍\n\n${tag(who)} membuka permainan! (maks ${UT_MAX} pemain)\n\nIkut: ketik *${p}ut*\nMulai: *${p}ut mulai*  (pemain sendirian akan melawan Romabot)\nSolo langsung: *${p}ut bot*\n\nPemain sekarang:\n${utView(ng)}`,
      [who]
    );
  }

  if (g.phase === 'lobby') {
    if (sub === 'mulai' || sub === 'start') {
      if (!g.players.some((x) => x.id === id)) return send(sock, msg, `Ikut dulu dengan *${p}ut*, baru bisa memulai.`);
      return utStart(sock, msg, g, jid, p);
    }
    if (g.players.some((x) => x.id === id)) return send(sock, msg, `Kamu sudah ikut. Tunggu teman lain, lalu ketik *${p}ut mulai*`);
    if (g.players.length >= UT_MAX) return send(sock, msg, `Lobi penuh (${UT_MAX} pemain). Ketik *${p}ut mulai*`);
    g.players.push({ id, jid: who, pos: 0, skips: 0 });
    utArm(jid, g);
    return send(sock, msg, `✅ ${tag(who)} ikut bermain!\n\n${utView(g)}\n\nMulai: *${p}ut mulai*`, utMentions(g));
  }

  // Sedang berjalan: hanya pemain yang gilirannya boleh melempar dadu
  const cur = g.players[g.turn];
  if (!g.players.some((x) => x.id === id)) return send(sock, msg, `Permainan sedang berjalan. Tunggu selesai, lalu ketik *${p}ut* untuk main berikutnya.\n\n${utView(g)}`, utMentions(g));
  if (!cur || cur.id !== id) {
    return send(sock, msg, cur && cur.bot ? '🤖 Giliran Romabot, sabar ya.' : `Bukan giliranmu. Sekarang giliran ${tag(cur.jid)}.`, cur && !cur.bot ? [cur.jid] : []);
  }
  cur.skips = 0;
  const r = utMove(cur);
  if (r.win) return utWin(jid, g, cur, false, r.lines);
  if (!r.extra) g.turn = (g.turn + 1) % g.players.length;
  const head = r.lines.join('\n') + (r.extra ? `\n🎉 Dapat 6, ${utName(cur)} main lagi!` : '');
  utAnnounceNext(jid, g, head);
}

function utStart(sock, msg, g, jid, p) {
  if (g.players.filter((x) => !x.bot).length === 1) g.players.push({ id: 'bot', jid: null, bot: true, pos: 0 });
  g.players = shuffle(g.players);
  g.phase = 'play';
  g.turn = 0;
  const first = g.players[0];
  utArm(jid, g);
  if (first.bot) g.botTimer = later(() => utBot(jid), 2000);
  return send(
    sock,
    msg,
    `🐍🪜 *ULAR TANGGA DIMULAI!*\nCapai kotak 100 lebih dulu. 🪜 naik, 🐍 turun, dadu 6 = main lagi. Giliran tak dijawab 90 detik = dilewati.\n\n${utView(g)}\n\n${first.bot ? '🤖 Romabot jalan duluan...' : `👉 Giliran ${tag(first.jid)}: ketik *${p}ut* untuk lempar dadu`}`,
    utMentions(g)
  );
}

// ================= !mastermind =================
const mmGames = new Map(); // jid -> { code, len, rows, max, timer }
const MM_IDLE = 15 * 60 * 1000;
const MM_MAX = { 3: 8, 4: 12, 5: 15 };

function mmScore(code, guess) {
  let bulls = 0;
  let cows = 0;
  for (let i = 0; i < code.length; i++) {
    if (guess[i] === code[i]) bulls++;
    else if (code.includes(guess[i])) cows++;
  }
  return [bulls, cows];
}
function mmArm(jid, g) {
  clearTimeout(g.timer);
  g.timer = later(() => {
    if (mmGames.get(jid) !== g) return;
    mmGames.delete(jid);
    say(jid, `⌛ *MASTERMIND* berhenti karena sepi. Kodenya tadi: *${g.code}*`);
  }, MM_IDLE);
}
const mmView = (g) =>
  `🔐 *MASTERMIND* ${g.len} angka (angka tidak berulang)\n` +
  (g.rows.length ? g.rows.slice(-10).map((r, i) => `${g.rows.length - Math.min(10, g.rows.length) + i + 1}. ${r.guess} ➜ 🟢${r.b} 🟡${r.c}  (${r.name})`).join('\n') : '_Belum ada tebakan._') +
  `\n\nTebakan: ${g.rows.length}/${g.max}`;

async function mastermind({ sock, msg, args, cfg }) {
  const jid = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const g = mmGames.get(jid);
  if (sub === 'stop' || sub === 'nyerah') {
    if (!g) return send(sock, msg, 'Tidak ada Mastermind yang sedang berjalan.');
    clearTimeout(g.timer);
    mmGames.delete(jid);
    return send(sock, msg, `🏳️ Dihentikan. Kodenya: *${g.code}*`);
  }
  if (g) return send(sock, msg, `${mmView(g)}\n\n🟢 = angka benar & posisi benar\n🟡 = angka benar tapi posisi salah\nKetik ${g.len} angka langsung di chat. Berhenti: ${cfg.prefix}mastermind stop`);
  const len = [3, 4, 5].includes(parseInt(sub, 10)) ? parseInt(sub, 10) : 4;
  const code = shuffle([...'0123456789']).slice(0, len).join('');
  const ng = { code, len, rows: [], max: MM_MAX[len], timer: null };
  mmGames.set(jid, ng);
  mmArm(jid, ng);
  return send(
    sock,
    msg,
    `🔐 *MASTERMIND* 🔐\n\nRomabot menyimpan kode rahasia ${len} angka (0-9, tidak ada angka yang sama dua kali).\nTebak dengan mengetik ${len} angka langsung di chat, mis. *${shuffle([...'0123456789']).slice(0, len).join('')}*\n\n🟢 = angka benar & posisi benar\n🟡 = angka benar tapi posisi salah\n\nKesempatan: ${ng.max} tebakan untuk SEMUA pemain. Ramai-ramai atau sendirian boleh!\nPilihan lain: ${cfg.prefix}mastermind 3 / 5`
  );
}

async function mmOnMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  const g = mmGames.get(jid);
  if (!g) return false;
  const t = String(text || '').trim();
  if (!new RegExp(`^\\d{${g.len}}$`).test(t) || new Set(t).size !== g.len) return false;
  const who = senderJid(msg);
  const [b, c] = mmScore(g.code, t);
  g.rows.push({ guess: t, b, c, name: pushName(msg) });
  if (b === g.len) {
    clearTimeout(g.timer);
    mmGames.delete(jid);
    const prize = Math.max(15, 50 - g.rows.length * 3);
    addCoins(who, prize);
    await send(sock, msg, `🎉 *KODE TERPECAHKAN!* 🔓\n\nKodenya *${g.code}*, ditebak ${tag(who)} pada tebakan ke-${g.rows.length}!\nHadiah: *${prize}* 🪙`, [who]);
    return true;
  }
  if (g.rows.length >= g.max) {
    clearTimeout(g.timer);
    mmGames.delete(jid);
    await send(sock, msg, `${mmView(g)}\n\n💀 *Kesempatan habis!* Kodenya: *${g.code}*`);
    return true;
  }
  mmArm(jid, g);
  await send(sock, msg, mmView(g));
  return true;
}

// ================= !simon =================
const COLORS = [['🔴', 'm'], ['🔵', 'b'], ['🟢', 'h'], ['🟡', 'k'], ['🟣', 'u'], ['🟠', 'o']];
const COLOR_BY = new Map();
COLORS.forEach(([e, l], i) => {
  COLOR_BY.set(e, i);
  COLOR_BY.set(l, i);
});
const SIMON_ROUNDS = 8;
const SIMON_ANSWER_MS = 25 * 1000;
const simonGames = new Map(); // jid -> game

function parseColors(text) {
  const out = [];
  for (const ch of String(text || '').toLowerCase().replace(/[\s,.\-]+/g, '').replace(/️/g, '')) {
    if (!COLOR_BY.has(ch)) return null;
    out.push(COLOR_BY.get(ch));
  }
  return out;
}

function simonScoreboard(g) {
  const rows = Object.values(g.scores).sort((a, b) => b.pts - a.pts);
  if (!rows.length) return '_Belum ada yang mencetak skor._';
  const medal = ['🥇', '🥈', '🥉'];
  return rows.map((r, i) => `${medal[i] || i + 1 + '.'} ${tag(r.jid)} - ${r.pts} poin`).join('\n');
}
function simonEnd(jid, g, head) {
  clearTimeout(g.timer);
  simonGames.delete(jid);
  const rows = Object.values(g.scores);
  rows.forEach((r) => addCoins(r.jid, r.pts * 8));
  say(jid, `${head}\n\n🏁 *SIMON SELESAI*\n${simonScoreboard(g)}${rows.length ? '\n\nHadiah: 8 🪙 per poin.' : ''}`, rows.map((r) => r.jid));
}

async function simonRound(jid, g) {
  if (simonGames.get(jid) !== g) return;
  g.round++;
  g.seq = Array.from({ length: 2 + g.round }, () => rnd(0, COLORS.length - 1));
  g.phase = 'show';
  g.tried = new Set();
  const showMs = 2500 + g.seq.length * 900;
  const sent = await say(jid, `🧠 *SIMON* ronde ${g.round}/${SIMON_ROUNDS}\n\nHafalkan urutan ini:\n\n${g.seq.map((i) => COLORS[i][0]).join('  ')}\n\n_Hilang dalam ${Math.round(showMs / 1000)} detik..._`);
  g.timer = later(async () => {
    if (simonGames.get(jid) !== g) return;
    const s = persist.sock();
    if (sent && sent.key && s) await s.sendMessage(jid, { delete: sent.key }).catch(() => {});
    g.phase = 'answer';
    await say(jid, `✍️ Ketik urutannya! Kode: ${COLORS.map(([e, l]) => `${e}=${l}`).join(' ')}\nContoh: *${g.seq.map((i) => COLORS[(i + 1) % COLORS.length][1]).join('')}* (atau tempel emojinya). Tiap orang 1 kali, waktu ${SIMON_ANSWER_MS / 1000} detik.`);
    g.timer = later(() => {
      if (simonGames.get(jid) !== g) return;
      simonEnd(jid, g, `⌛ Waktu habis! Tidak ada jawaban benar di ronde ${g.round}.\nUrutannya: ${g.seq.map((i) => COLORS[i][0]).join(' ')}`);
    }, SIMON_ANSWER_MS);
  }, showMs);
}

async function simon({ sock, msg, args, cfg }) {
  const jid = msg.key.remoteJid;
  const g = simonGames.get(jid);
  if ((args[0] || '').toLowerCase() === 'stop') {
    if (!g) return send(sock, msg, 'Tidak ada Simon yang sedang berjalan.');
    clearTimeout(g.timer);
    simonGames.delete(jid);
    return send(sock, msg, '🛑 Simon dihentikan.');
  }
  if (g) return send(sock, msg, `Simon sedang berjalan (ronde ${g.round}/${SIMON_ROUNDS}).\n${simonScoreboard(g)}`);
  const ng = { round: 0, seq: [], phase: 'wait', tried: new Set(), scores: {}, timer: null, solo: !isGroup(msg) };
  simonGames.set(jid, ng);
  await send(sock, msg, `🧠 *SIMON* 🧠\n\nRomabot menampilkan urutan warna, kamu hafalkan, lalu urutannya DIHAPUS. Ketik ulang secepatnya, yang benar DULUAN dapat 1 poin. Makin lama makin panjang (${SIMON_ROUNDS} ronde). Boleh ramai-ramai atau sendiri. Kalau tak ada yang benar, permainan selesai.\n\nSiap-siap...`);
  ng.timer = later(() => simonRound(jid, ng), 3000);
}

async function simonOnMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  const g = simonGames.get(jid);
  if (!g || g.phase !== 'answer') return false;
  const ans = parseColors(text);
  if (!ans || ans.length !== g.seq.length) return false;
  const who = senderJid(msg);
  const id = digits(who);
  if (g.tried.has(id)) return false;
  g.tried.add(id);
  if (ans.every((v, i) => v === g.seq[i])) {
    clearTimeout(g.timer);
    g.phase = 'between';
    const s = g.scores[id] || (g.scores[id] = { jid: who, pts: 0 });
    s.pts++;
    if (g.round >= SIMON_ROUNDS) {
      await send(sock, msg, `✅ ${tag(who)} benar duluan!`, [who]);
      simonEnd(jid, g, `🎉 Semua ronde tuntas, hebat!`);
      return true;
    }
    await send(sock, msg, `✅ ${tag(who)} benar duluan! +1 poin (total ${s.pts})\nRonde berikutnya sebentar lagi...`, [who]);
    g.timer = later(() => simonRound(jid, g), 3000);
    return true;
  }
  if (g.solo) {
    simonEnd(jid, g, `❌ Salah! Urutannya: ${g.seq.map((i) => COLORS[i][0]).join(' ')}`);
    return true;
  }
  await send(sock, msg, `❌ ${tag(who)} salah, jatahmu di ronde ini habis.`, [who]);
  return true;
}

// ================= !akusiapa =================
// [jawaban yang diterima..., 5 petunjuk dari samar sampai jelas]
const ITEMS = [
  [['kucing'], 'Aku berkaki empat dan berekor.', 'Aku bisa tidur lebih dari 12 jam sehari.', 'Aku membersihkan badan dengan menjilat.', 'Aku punya kumis panjang dan jago menangkap tikus.', 'Suaraku "meong".'],
  [['gajah'], 'Aku salah satu hewan darat terbesar.', 'Telingaku lebar seperti kipas.', 'Aku punya sepasang gading.', 'Kulitku abu-abu dan tebal.', 'Hidungku panjang namanya belalai.'],
  [['payung'], 'Aku sering tertinggal di tempat umum.', 'Aku bisa dibuka dan ditutup.', 'Rangkaku besi-besi tipis ditutupi kain.', 'Orang memegangku di tangan saat cuaca tertentu.', 'Aku melindungi dari hujan dan panas.'],
  [['cermin'], 'Aku ada di hampir setiap kamar mandi.', 'Aku terbuat dari kaca.', 'Aku tidak punya suara, tapi selalu jujur soal wajahmu.', 'Aku memantulkan cahaya dengan sangat baik.', 'Kalau kamu berdiri di depanku, kamu melihat dirimu sendiri.'],
  [['sepeda'], 'Aku punya dua roda.', 'Aku tidak butuh bensin.', 'Aku berjalan dengan tenaga kaki.', 'Aku punya setang, rantai, dan pedal.', 'Aku dikayuh.'],
  [['bulan'], 'Aku tidak punya cahaya sendiri.', 'Aku menemani malam hari.', 'Bentukku berubah-ubah dari sabit sampai bulat.', 'Aku mengelilingi bumi.', 'Pasang surut air laut dipengaruhi olehku.'],
  [['nasi goreng'], 'Aku makanan yang terkenal di seluruh Indonesia.', 'Bahan utamaku adalah sisa makanan dari hari kemarin.', 'Aku dimasak di wajan dengan api besar.', 'Aku sering ditemani telur ceplok dan kerupuk.', 'Aku nasi yang digoreng dengan bumbu kecap.'],
  [['kulkas', 'kulkasnya', 'lemari es', 'kulkas listrik'], 'Aku selalu menyala 24 jam.', 'Aku butuh listrik untuk hidup.', 'Orang membuka pintuku saat lapar tengah malam.', 'Di dalamku ada lampu yang hanya menyala saat dibuka.', 'Aku menyimpan makanan dan minuman supaya dingin.'],
  [['pesawat', 'pesawat terbang'], 'Aku butuh landasan panjang.', 'Aku punya dua sayap besar.', 'Banyak orang menungguku di bandara.', 'Aku membawa penumpang melintasi benua.', 'Aku terbang di langit.'],
  [['pisang'], 'Aku buah yang tumbuh bergerombol.', 'Warnaku hijau saat muda dan kuning saat matang.', 'Kulitku licin dan bisa membuat orang terpeleset.', 'Monyet sangat menyukaiku.', 'Aku bisa digoreng jadi gorengan.'],
  [['hp', 'handphone', 'ponsel', 'smartphone', 'telepon genggam'], 'Hampir semua orang membawaku ke mana-mana.', 'Aku punya layar dan baterai.', 'Aku sering dicari-cari padahal ada di saku.', 'Orang menggulirku sebelum tidur.', 'Aku dipakai untuk menelepon dan chat WhatsApp.'],
  [['gitar'], 'Aku alat musik.', 'Aku punya leher panjang dan badan berlubang.', 'Aku dimainkan dengan dipetik.', 'Aku punya enam senar.', 'Orang memangkuku saat bernyanyi di pos ronda.'],
  [['lilin'], 'Aku bisa ada di kue ulang tahun.', 'Aku makin pendek saat dipakai.', 'Aku terbuat dari lemak atau parafin.', 'Saat mati lampu, aku sangat berguna.', 'Aku meleleh karena api di atas sumbuku.'],
  [['kamera'], 'Aku punya mata, tapi tidak bisa melihat.', 'Aku merekam kenangan.', 'Aku punya lensa.', 'Orang berkata "cheese" di depanku.', 'Aku dipakai untuk memotret.'],
  [['kunci'], 'Aku kecil tapi sangat penting.', 'Aku sering hilang saat buru-buru.', 'Orang menggantungku di gantungan.', 'Aku punya gerigi.', 'Aku dimasukkan ke lubang untuk membuka pintu.'],
  [['es krim', 'eskrim', 'ice cream'], 'Anak-anak sangat menyukaiku.', 'Aku ada banyak rasa.', 'Aku cepat habis kalau cuaca panas.', 'Aku disajikan dengan kerucut atau cup.', 'Aku makanan beku yang manis.'],
  [['lampu', 'bohlam'], 'Aku ada di setiap rumah.', 'Aku bisa mati dan hidup.', 'Orang menekan tombol untuk menyalakanku.', 'Aku mengusir gelap.', 'Penemuku terkenal bernama Edison.'],
  [['buku'], 'Aku punya banyak halaman.', 'Aku disukai orang yang suka membaca.', 'Aku bisa menyimpan cerita tanpa baterai.', 'Perpustakaan penuh denganku.', 'Aku dibaca, ditulis, dan bisa jadi jendela dunia.'],
  [['sandal', 'sandal jepit'], 'Aku dipakai di kaki.', 'Aku sering ketuker di masjid.', 'Aku lebih santai daripada sepatu.', 'Aku punya tali penjepit di antara jari.', 'Aku alas kaki yang sering dilempar ke maling.'],
  [['jerapah'], 'Aku tinggal di savana Afrika.', 'Tubuhku berbintik-bintik.', 'Aku hewan tertinggi di dunia.', 'Aku makan daun di pucuk pohon.', 'Leherku sangat panjang.'],
  [['ayam'], 'Aku bisa berkokok di pagi hari (kalau jantan).', 'Aku punya dua kaki dan sayap, tapi tidak pandai terbang.', 'Aku bertelur.', 'Aku sering digoreng dan jadi favorit banyak orang.', 'Suaraku "kukuruyuk" atau "petok".'],
  [['jam', 'jam dinding', 'jam tangan'], 'Aku punya angka-angka.', 'Aku selalu berputar tanpa lelah.', 'Aku punya jarum panjang dan pendek.', 'Orang melihatku saat takut terlambat.', 'Aku penunjuk waktu.'],
  [['tas', 'ransel'], 'Aku dibawa ke sekolah dan kantor.', 'Aku punya resleting.', 'Isiku bisa apa saja, dari buku sampai camilan.', 'Aku sering terlalu berat.', 'Aku digendong di punggung atau dijinjing.'],
  [['sapu'], 'Aku ada di sudut rumah.', 'Aku punya gagang panjang.', 'Aku punya banyak helai tipis di ujungnya.', 'Nenek sihir di dongeng menungganginya.', 'Aku dipakai untuk menyapu lantai.'],
];
const AS_STEP_MS = 20 * 1000;
const asGames = new Map(); // jid -> { item, lvl, timer }
const AS_PRIZE = (lvl) => 60 - lvl * 10; // petunjuk 1 = 50, ... petunjuk 5 = 10

function asClues(g) {
  return g.item.slice(1, g.lvl + 1).map((c, i) => `${i + 1}. ${c}`).join('\n');
}
function asArm(jid, g) {
  clearTimeout(g.timer);
  g.timer = later(() => {
    if (asGames.get(jid) !== g) return;
    if (g.lvl >= 5) {
      asGames.delete(jid);
      say(jid, `⌛ Waktu habis! Jawabannya: *${g.item[0][0]}*`);
      return;
    }
    g.lvl++;
    say(jid, `🕵️ *PETUNJUK ${g.lvl}/5* (hadiah ${AS_PRIZE(g.lvl)} 🪙)\n${g.item[g.lvl]}`);
    asArm(jid, g);
  }, g.lvl >= 5 ? AS_STEP_MS + 5000 : AS_STEP_MS);
}

async function akusiapa({ sock, msg, args, cfg }) {
  const jid = msg.key.remoteJid;
  const g = asGames.get(jid);
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'stop' || sub === 'nyerah') {
    if (!g) return send(sock, msg, 'Tidak ada permainan Aku Siapa yang berjalan.');
    clearTimeout(g.timer);
    asGames.delete(jid);
    return send(sock, msg, `🏳️ Dihentikan. Jawabannya: *${g.item[0][0]}*`);
  }
  if (g) return send(sock, msg, `🕵️ *AKU SIAPA?*\n\n${asClues(g)}\n\nKetik jawabanmu langsung di chat. Menyerah: ${cfg.prefix}akusiapa stop`);
  const ng = { item: pick(ITEMS), lvl: 1, timer: null };
  asGames.set(jid, ng);
  asArm(jid, ng);
  return send(
    sock,
    msg,
    `🕵️ *AKU SIAPA?* 🕵️\n\nTebak benda/hewan/makanan dari petunjuk. Petunjuk baru muncul tiap ${AS_STEP_MS / 1000} detik; makin cepat menebak makin besar hadiahnya. Ramai-ramai atau sendiri boleh!\n\n🕵️ *PETUNJUK 1/5* (hadiah ${AS_PRIZE(1)} 🪙)\n${ng.item[1]}\n\nKetik jawabannya langsung di chat.`
  );
}

async function asOnMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  const g = asGames.get(jid);
  if (!g) return false;
  const t = norm(text);
  if (!t || !g.item[0].some((a) => norm(a) === t)) return false;
  clearTimeout(g.timer);
  asGames.delete(jid);
  const who = senderJid(msg);
  const prize = AS_PRIZE(g.lvl);
  addCoins(who, prize);
  await send(sock, msg, `🎉 *BENAR!* Aku adalah *${g.item[0][0]}*!\nDitebak ${tag(who)} pada petunjuk ke-${g.lvl}.\nHadiah: *${prize}* 🪙`, [who]);
  return true;
}

// Dipanggil handler untuk pesan non-perintah
async function onMessage(ctx) {
  for (const fn of [mmOnMessage, simonOnMessage, asOnMessage]) {
    if (await fn(ctx)) return true;
  }
  return false;
}

const commands = {
  ulartangga, mastermind, simon, akusiapa,
  harian, kerja, dompet, kirim, rampok, topkoin, toko, beli,
};
commands.ut = ulartangga;
commands.snakeladder = ulartangga;
commands.bullcow = mastermind;
commands.kodesandi = mastermind;
commands.simonsays = simon;
commands.siapaaku = akusiapa;
commands.daily = harian;
commands.work = kerja;
commands.saldo = dompet;
commands.wallet = dompet;
commands.transfer = kirim;
commands.kirimkoin = kirim;
commands.rob = rampok;
commands.begal = rampok;
commands.kointerkaya = topkoin;
commands.tokogelar = toko;
commands.beligelar = beli;

module.exports = { commands, onMessage, coins: { acct, addCoins } };
