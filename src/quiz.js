// Kuis tebak-tebakan + level/XP + papan peringkat. Murni JavaScript, aman untuk nodejs-mobile / Android.
// Kuis: trivia, scramble, tebakemoji, tekateki. (Game singkat lain seperti suit, slot, math, tebakangka ada di games.js.)
// Jenis tebak-tebakan lain (tebakkata, tebakhewan, dst.) ada di tebak.js dan memakai mesin ini lewat startCustom.
// Jawaban cukup diketik biasa di chat (tanpa awalan perintah) selama kuis berjalan.
// XP disimpan di <dataDir>/xp.json. Level = XP dibagi 100, dibulatkan ke bawah, ditambah 1.
const fs = require('fs');
const path = require('path');

const TRIVIA = [
  { q: 'Ibu kota Jepang?', a: ['tokyo', 'tokio'], hint: 'Kota terbesar di Jepang' },
  { q: 'Planet terbesar di tata surya?', a: ['jupiter'], hint: 'Planet ke-5 dari matahari' },
  { q: 'Mata uang Jepang?', a: ['yen'], hint: 'Simbolnya ¥' },
  { q: 'Benua terkecil di dunia?', a: ['australia'], hint: 'Juga sebuah negara' },
  { q: 'Gas terbanyak di atmosfer bumi?', a: ['nitrogen'], hint: 'Kira-kira 78% atmosfer' },
  { q: 'Apa rumus kimia air?', a: ['h2o'], hint: 'Dua hidrogen, satu oksigen' },
  { q: 'Hewan terbesar di dunia?', a: ['paus biru'], hint: 'Hidup di laut' },
  { q: 'Presiden pertama Indonesia?', a: ['soekarno', 'sukarno', 'bung karno'], hint: 'Dijuluki Bung ___' },
  { q: 'Berapa hasil 7 x 8?', a: ['56'], hint: 'Antara 50 dan 60' },
  { q: 'Gunung tertinggi di dunia?', a: ['everest', 'gunung everest'], hint: 'Ada di Pegunungan Himalaya' },
  { q: 'Samudra terluas di dunia?', a: ['pasifik', 'samudra pasifik'], hint: 'Namanya berarti damai' },
  { q: 'Bahasa resmi Brasil?', a: ['portugis'], hint: 'Bukan Spanyol' },
  { q: 'Ibu kota Prancis?', a: ['paris'], hint: 'Ada menara Eiffel' },
  { q: 'Planet terdekat dari matahari?', a: ['merkurius', 'merkuri'], hint: 'Juga nama logam cair' },
  { q: 'Organ tubuh yang memompa darah?', a: ['jantung'], hint: 'Berdetak terus' },
  { q: 'Proklamasi kemerdekaan Indonesia terjadi pada tahun?', a: ['1945'], hint: 'Pertengahan 1940-an' },
  { q: 'Lambang kimia untuk emas?', a: ['au'], hint: 'Dari kata Latin aurum' },
  { q: 'Hewan tercepat di darat?', a: ['cheetah', 'citah'], hint: 'Kucing besar bertutul' },
  { q: 'Berapa jumlah warna pelangi?', a: ['7', 'tujuh'], hint: 'Merah sampai ungu' },
  { q: 'Ibu kota Australia?', a: ['canberra'], hint: 'Bukan Sydney' },
  { q: 'Penulis novel Laskar Pelangi?', a: ['andrea hirata', 'andrea'], hint: 'Nama depannya Andrea' },
  { q: 'Alat musik bambu tradisional dari Jawa Barat?', a: ['angklung'], hint: 'Digoyangkan, bukan dipukul' },
  { q: 'Ibu kota Provinsi Jawa Barat?', a: ['bandung'], hint: 'Dijuluki Kota Kembang' },
  { q: 'Satuan arus listrik?', a: ['ampere', 'amper'], hint: 'Simbolnya A' },
  { q: 'Candi Borobudur berada di kabupaten apa?', a: ['magelang'], hint: 'Di Jawa Tengah' },
  { q: 'Siapa pelukis Mona Lisa?', a: ['leonardo da vinci', 'da vinci', 'leonardo'], hint: 'Seniman asal Italia' },
  { q: 'Berapa pemain satu tim sepak bola di lapangan?', a: ['11', 'sebelas'], hint: 'Termasuk kiper' },
  { q: 'Planet yang dijuluki Planet Merah?', a: ['mars'], hint: 'Planet ke-4' },
  { q: 'Berapa derajat sudut siku-siku?', a: ['90', 'sembilan puluh'], hint: 'Seperempat lingkaran penuh' },
  { q: 'Hewan berkantung yang melompat, asal Australia?', a: ['kanguru'], hint: 'Anaknya disebut joey' },
  { q: 'Berapa akar kuadrat dari 144?', a: ['12', 'dua belas'], hint: 'Lusin' },
  { q: 'Negeri Sakura adalah julukan untuk negara?', a: ['jepang'], hint: 'Bunga sakura mekar di sana' },
  { q: 'Ibu kota Korea Selatan?', a: ['seoul'], hint: 'Dilewati Sungai Han' },
  { q: 'Proses tumbuhan membuat makanan dengan bantuan cahaya matahari?', a: ['fotosintesis'], hint: 'Foto = cahaya' },
  { q: 'Benua terbesar di dunia?', a: ['asia'], hint: 'Indonesia ada di dekatnya' },
  { q: 'Berapa hasil 15 x 15?', a: ['225'], hint: 'Lebih dari 200' },
  { q: 'Ibu kota Thailand?', a: ['bangkok'], hint: 'Kota dengan nama terpanjang di dunia' },
  { q: 'Siapa ilmuwan yang terkenal dengan teori relativitas?', a: ['einstein', 'albert einstein'], hint: 'E = mc²' },
  { q: 'Kerajaan Hindu tertua di Indonesia?', a: ['kutai', 'kutai martadipura'], hint: 'Berada di Kalimantan Timur' },
  { q: 'Pahlawan wanita dari Aceh yang berjuang melawan Belanda?', a: ['cut nyak dhien', 'cut nyak dien'], hint: 'Namanya diawali Cut' },
  { q: 'Satuan dasar massa dalam SI?', a: ['kilogram', 'kg'], hint: 'Ada awalan kilo' },
];

const WORDS = [
  'kucing', 'sekolah', 'komputer', 'pelangi', 'matahari', 'burung', 'gunung', 'sepeda', 'jendela',
  'pensil', 'bintang', 'perahu', 'kelinci', 'makanan', 'sungai', 'pantai', 'keluarga', 'belajar',
  'telepon', 'tetangga', 'harimau', 'jerapah', 'durian', 'semangka', 'pesawat', 'kereta', 'lemari',
  'hujan', 'bendera', 'kebun', 'jembatan', 'perpustakaan', 'sepatu', 'payung', 'nelayan', 'petani',
  'guru', 'pelajar', 'senyum', 'persahabatan',
];

const EMOJIS = [
  { e: '🌧️☔', a: ['hujan'] },
  { e: '🌞🏖️', a: ['pantai'] },
  { e: '📚✏️🎒', a: ['sekolah'] },
  { e: '🍚🍳', a: ['nasi goreng'] },
  { e: '🐘', a: ['gajah'] },
  { e: '🍕', a: ['pizza'] },
  { e: '⚽🥅', a: ['gol', 'sepak bola', 'bola'] },
  { e: '🎂🕯️', a: ['ulang tahun', 'ultah', 'kue ulang tahun'] },
  { e: '🚿🧼', a: ['mandi'] },
  { e: '🛏️😴', a: ['tidur'] },
  { e: '🦁👑', a: ['singa', 'raja hutan'] },
  { e: '🌋', a: ['gunung berapi', 'gunung api'] },
  { e: '☕🥐', a: ['sarapan', 'kopi'] },
  { e: '🏥💉', a: ['rumah sakit', 'suntik'] },
  { e: '🎮🕹️', a: ['game', 'main game', 'gaming'] },
  { e: '🐟🎣', a: ['memancing', 'mancing'] },
  { e: '🍉', a: ['semangka'] },
  { e: '🏍️🪖', a: ['motor', 'helm'] },
  { e: '🌽🍿', a: ['popcorn', 'pop corn'] },
  { e: '🚀🌕', a: ['roket', 'luar angkasa', 'bulan'] },
  { e: '🐒🍌', a: ['monyet', 'pisang'] },
  { e: '🌙⭐', a: ['malam', 'bulan', 'langit malam'] },
];

const RIDDLES = [
  { q: 'Apa yang naik terus tapi tidak pernah turun?', a: ['umur', 'usia'] },
  { q: 'Makin banyak diambil, makin besar. Apa itu?', a: ['lubang'] },
  { q: 'Punya kota tapi tidak ada rumah, punya sungai tapi tidak ada air. Apa itu?', a: ['peta'] },
  { q: 'Punya gigi tapi tidak bisa menggigit. Apa itu?', a: ['sisir'] },
  { q: 'Punya kaki empat tapi tidak bisa berjalan. Apa itu?', a: ['meja', 'kursi'] },
  { q: 'Apa yang basah ketika dipakai untuk mengeringkan?', a: ['handuk'] },
  { q: 'Apa yang selalu datang tapi tidak pernah tiba?', a: ['besok'] },
  { q: 'Punya leher tapi tidak punya kepala. Apa itu?', a: ['botol'] },
  { q: 'Dipotong akan tumbuh lagi. Apa itu?', a: ['rambut', 'kuku'] },
  { q: 'Punya mata tapi tidak bisa melihat. Apa itu?', a: ['jarum'] },
  { q: 'Tidak punya kaki tapi bisa berlari. Apa itu?', a: ['waktu', 'air', 'sungai'] },
  { q: 'Dua mata, satu hidung, tapi tidak bisa bernapas. Apa itu?', a: ['kacamata'] },
];

const TIMEOUT = { trivia: 60000, scramble: 60000, emoji: 45000, riddle: 60000 };
const TITLE = { trivia: 'Trivia', scramble: 'Scramble', emoji: 'Tebak Emoji', riddle: 'Teka-Teki' };
const REWARD = { trivia: 20, scramble: 25, emoji: 20, riddle: 25 };

const games = new Map(); // id chat -> kuis yang sedang jalan
const lastPick = {};

// ---------- XP & level ----------

let xpFile = null;
let xpData = null;

function loadXp(cfg) {
  if (xpData) return;
  xpFile = path.join(cfg.dataDir, 'xp.json');
  try {
    xpData = JSON.parse(fs.readFileSync(xpFile, 'utf8'));
  } catch (e) {
    xpData = {};
  }
}

function saveXp() {
  try {
    fs.writeFileSync(xpFile, JSON.stringify(xpData));
  } catch (e) {
    console.log('Gagal simpan XP:', e.message);
  }
}

const levelOf = (xp) => Math.floor(xp / 100) + 1;

function addXp(cfg, who, amount) {
  loadXp(cfg);
  const rec = xpData[who.id] || { xp: 0, wins: 0, jid: who.jid };
  const before = levelOf(rec.xp);
  rec.xp += amount;
  rec.wins = (rec.wins || 0) + 1;
  rec.jid = who.jid;
  xpData[who.id] = rec;
  saveXp();
  const after = levelOf(rec.xp);
  return { xp: rec.xp, level: after, up: after > before };
}

function ranking(cfg) {
  loadXp(cfg);
  return Object.entries(xpData)
    .map(([id, r]) => ({ id, ...r }))
    .sort((a, b) => b.xp - a.xp);
}

// ---------- Bantuan ----------

const clean = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
const pick = (type, list) => {
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === lastPick[type]) i = (i + 1) % list.length;
  lastPick[type] = i;
  return list[i];
};

// Siapa pengirim pesan ini. Pesan dari akun bot sendiri (fromMe) memakai nomor bot.
function identity(msg, cfg) {
  if (msg.key.fromMe) {
    const n = String(cfg.number || '').replace(/\D/g, '') || 'bot';
    return { id: n, jid: n + '@s.whatsapp.net' };
  }
  const jid = msg.key.participant || msg.key.remoteJid || '';
  return { id: jid.split('@')[0].split(':')[0], jid };
}

// Contoh: "jakarta" -> "j _ _ k _ _ a"; huruf pertama dan setiap huruf ke-3 dibuka
function pattern(word) {
  return String(word)
    .split('')
    .map((c, i) => (c === ' ' ? ' ' : i === 0 || i % 3 === 0 ? c : '_'))
    .join(' ');
}

function scrambleWord(w) {
  for (let k = 0; k < 10; k++) {
    const s = w.split('').sort(() => Math.random() - 0.5).join('');
    if (s !== w) return s;
  }
  return w.split('').reverse().join('');
}

// onEnd (opsional, tidak ikut disimpan ke disk) dipanggil begitu kuis berakhir: dijawab, menyerah, atau waktu habis.
function fireEnd(g) {
  if (g && typeof g.onEnd === 'function') {
    const f = g.onEnd;
    g.onEnd = null;
    try {
      f();
    } catch (_) {}
  }
}

function endGame(jid) {
  const g = games.get(jid);
  if (g && g.timer) clearTimeout(g.timer);
  games.delete(jid);
  fireEnd(g);
}

// Kuis yang sedang berjalan di chat ini (atau null)
function current(jid) {
  const g = games.get(jid);
  return g && Date.now() < (g.expires || 0) ? g : null;
}

// Kuis bawaan memakai tabel di atas; kuis tambahan (tebak.js) membawa judul, waktu, dan hadiahnya sendiri.
const timeoutOf = (g) => g.timeoutMs || TIMEOUT[g.type];
const titleOf = (g) => g.title || TITLE[g.type];
const rewardOf = (g) => g.reward || REWARD[g.type];

function arm(sock, jid, g, ms) {
  const wait = ms === undefined ? timeoutOf(g) : ms;
  clearTimeout(g.timer);
  g.expires = Date.now() + wait;
  g.timer = setTimeout(() => {
    if (games.get(jid) !== g) return;
    games.delete(jid);
    (require('./persist').sock() || sock).sendMessage(jid, { text: `⏱️ Waktu habis! Jawabannya: *${g.display}*` }).catch(() => {});
    fireEnd(g);
  }, wait);
  if (g.timer.unref) g.timer.unref();
}

// ---------- Pulih setelah bot putus ----------
// Fungsi pencocok jawaban tidak bisa disimpan; kuis tambahan menyimpan resepnya (matchSpec) dan dibuat ulang di sini.
const matchers = {};
function registerMatcher(name, factory) {
  matchers[name] = factory;
}

require('./persist').register('kuis', {
  dump: () => ({ games }),
  load: (d) => { for (const [k, v] of d.games || []) games.set(k, v); },
  resume: (sock) => {
    for (const [jid, g] of [...games]) {
      if (g.matchSpec && matchers[g.matchSpec[0]]) g.match = matchers[g.matchSpec[0]](g.matchSpec[1]);
      else if (g.type === 'custom' && !g.answers) { games.delete(jid); continue; }
      const left = (g.expires || 0) - Date.now();
      if (left > 0) {
        arm(sock, jid, g, left);
      } else {
        games.delete(jid);
        // waktunya habis saat bot putus: kabari kalau barusan saja
        if (-left < 5 * 60 * 1000) sock.sendMessage(jid, { text: `⏱️ Waktu habis! Jawabannya: *${g.display}*` }).catch(() => {});
      }
    }
  },
});

// ---------- Mulai kuis ----------

// true (dan membalas) kalau di chat ini masih ada kuis yang berjalan; kuis yang sudah kedaluwarsa dibersihkan.
async function busy({ reply, cfg }, jid) {
  const cur = games.get(jid);
  if (cur && Date.now() < cur.expires) {
    await reply(`Masih ada kuis *${titleOf(cur)}* yang berjalan di chat ini. Selesaikan dulu, atau ketik ${cfg.prefix}nyerah.`);
    return true;
  }
  if (cur) endGame(jid);
  return false;
}

// Dipakai tebak.js untuk memulai kuis tambahan lewat mesin yang sama (hint, nyerah, XP, batas waktu ikut jalan).
// def: { title, text, display, answers, match, hintText, timeoutMs, reward }
async function startCustom(ctx, def) {
  const { sock, msg, reply, cfg } = ctx;
  const jid = msg.key.remoteJid || '';
  if (!jid || jid.endsWith('@broadcast')) return;
  if (await busy(ctx, jid)) return;
  const who = identity(msg, cfg);
  const g = {
    type: 'custom',
    starter: who.id,
    hinted: false,
    title: def.title,
    timeoutMs: def.timeoutMs,
    reward: def.reward,
    display: def.display,
    hintText: def.hintText,
    answers: def.answers || [clean(def.display)],
    match: def.match,
    matchSpec: def.matchSpec,
  };
  g.onEnd = def.onEnd;
  games.set(jid, g);
  arm(sock, jid, g);
  // def.image (Buffer): soal berupa foto, def.text jadi keterangannya
  if (def.image) return sock.sendMessage(jid, { image: def.image, caption: def.text }, { quoted: msg });
  return reply(def.text);
}

async function start(ctx, type) {
  const { sock, msg, reply, cfg } = ctx;
  const jid = msg.key.remoteJid || '';
  if (!jid || jid.endsWith('@broadcast')) return;

  if (await busy(ctx, jid)) return;

  const who = identity(msg, cfg);
  const g = { type, starter: who.id, hinted: false };
  let text;

  if (type === 'trivia') {
    const s = pick('trivia', TRIVIA);
    g.answers = s.a.map(clean);
    g.display = s.a[0];
    g.hintText = s.hint;
    text = `🎯 *TRIVIA*\n\n${s.q}\n\nKetik jawabanmu langsung di chat. Waktu 60 detik.\nBantuan: ${cfg.prefix}hint`;
  } else if (type === 'scramble') {
    const w = pick('scramble', WORDS);
    g.answers = [clean(w)];
    g.display = w;
    text = `🔤 *SCRAMBLE*\n\nKata acak: *${scrambleWord(w).toUpperCase()}*\n\nTebak kata aslinya, ketik langsung di chat. Waktu 60 detik.\nBantuan: ${cfg.prefix}hint`;
  } else if (type === 'emoji') {
    const s = pick('emoji', EMOJIS);
    g.answers = s.a.map(clean);
    g.display = s.a[0];
    text = `🤔 *TEBAK EMOJI*\n\n${s.e}\n\nApa artinya? Ketik jawabanmu langsung di chat. Waktu 45 detik.\nBantuan: ${cfg.prefix}hint`;
  } else {
    const s = pick('riddle', RIDDLES);
    g.answers = s.a.map(clean);
    g.display = s.a[0];
    text = `🧩 *TEKA-TEKI*\n\n${s.q}\n\nKetik jawabanmu langsung di chat. Waktu 60 detik.\nBantuan: ${cfg.prefix}hint`;
  }

  games.set(jid, g);
  arm(sock, jid, g);
  return reply(text);
}

// ---------- Jawaban ----------

async function win(ctx, g, amount) {
  const { sock, msg, cfg } = ctx;
  const jid = msg.key.remoteJid;
  const who = identity(msg, cfg);
  endGame(jid);
  const r = addXp(cfg, who, amount);
  let text =
    `🎉 Benar, @${who.id}!\nJawaban: *${g.display}*\n` +
    `+${amount} XP (total ${r.xp} XP, level ${r.level})`;
  if (r.up) text += `\n⬆️ Naik ke level ${r.level}!`;
  await sock.sendMessage(jid, { text, mentions: [who.jid] }, { quoted: msg });
}

// Dipanggil handler untuk pesan biasa (bukan perintah). true = pesan sudah dipakai sebagai jawaban kuis.
async function onMessage(ctx) {
  const { msg, text } = ctx;
  const jid = msg.key.remoteJid || '';
  const g = games.get(jid);
  if (!g) return false;
  if (Date.now() > g.expires) {
    endGame(jid);
    return false;
  }
  const c = clean(text);
  if (!c) return false;
  if (!(g.match ? g.match(text) : g.answers.includes(c))) return false;
  const base = rewardOf(g);
  await win(ctx, g, g.hinted ? Math.floor(base / 2) : base);
  return true;
}

// ---------- Perintah ----------

const commands = {
  trivia: (ctx) => start(ctx, 'trivia'),
  scramble: (ctx) => start(ctx, 'scramble'),
  tebakemoji: (ctx) => start(ctx, 'emoji'),
  tekateki: (ctx) => start(ctx, 'riddle'),

  hint: async ({ msg, reply }) => {
    const g = games.get(msg.key.remoteJid || '');
    if (!g || Date.now() > g.expires) return reply('Tidak ada kuis yang sedang berjalan di chat ini.');
    g.hinted = true;
    return reply(
      `💡 ${g.hintText ? g.hintText + '\n' : ''}Pola jawaban: ${pattern(g.display)}\n(Hadiah XP jadi setengahnya)`
    );
  },

  nyerah: async ({ msg, reply, cfg, isOwner }) => {
    const jid = msg.key.remoteJid || '';
    const g = games.get(jid);
    if (!g || Date.now() > g.expires) return reply('Tidak ada kuis yang sedang berjalan di chat ini.');
    if (!isOwner && identity(msg, cfg).id !== g.starter) {
      return reply('Hanya yang memulai kuis atau owner yang bisa menyerah.');
    }
    endGame(jid);
    return reply(`Kuis berakhir. Jawabannya: *${g.display}*`);
  },

  level: async ({ sock, msg, cfg }) => {
    const who = identity(msg, cfg);
    const list = ranking(cfg);
    const idx = list.findIndex((r) => r.id === who.id);
    const jid = msg.key.remoteJid;
    if (idx < 0) {
      return sock.sendMessage(
        jid,
        { text: `@${who.id} belum punya XP. Menangkan kuis dulu, misalnya ${cfg.prefix}trivia.`, mentions: [who.jid] },
        { quoted: msg }
      );
    }
    const r = list[idx];
    const lv = levelOf(r.xp);
    return sock.sendMessage(
      jid,
      {
        text:
          `*Level @${who.id}*\n` +
          `Level: ${lv}\nXP: ${r.xp} (${100 - (r.xp % 100)} XP lagi ke level ${lv + 1})\n` +
          `Kuis dimenangkan: ${r.wins || 0}\nPeringkat: #${idx + 1} dari ${list.length}`,
        mentions: [who.jid],
      },
      { quoted: msg }
    );
  },

  leaderboard: async ({ sock, msg, cfg }) => {
    const top = ranking(cfg).slice(0, 10);
    const jid = msg.key.remoteJid;
    if (!top.length) {
      return sock.sendMessage(jid, { text: `Belum ada yang punya XP. Mulai dengan ${cfg.prefix}trivia.` }, { quoted: msg });
    }
    const medal = ['🥇', '🥈', '🥉'];
    const lines = top.map((r, i) => `${medal[i] || i + 1 + '.'} @${r.id} - level ${levelOf(r.xp)} (${r.xp} XP)`);
    return sock.sendMessage(
      jid,
      { text: '🏆 *Papan Peringkat*\n\n' + lines.join('\n'), mentions: top.map((r) => r.jid).filter(Boolean) },
      { quoted: msg }
    );
  },
};

// Nama lain yang sama fungsinya
commands.acak = commands.scramble;
commands.emoji = commands.tebakemoji;
commands.riddle = commands.tekateki;
commands.bantu = commands.hint;
commands.menyerah = commands.nyerah;
commands.xp = commands.level;
commands.profil = commands.level;
commands.lb = commands.leaderboard;
commands.top = commands.leaderboard;
commands.peringkat = commands.leaderboard;

module.exports = { commands, onMessage, startCustom, registerMatcher, current, addXp, identity };
