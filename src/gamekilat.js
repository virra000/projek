// 5 game sederhana yang seru (murni JavaScript, tanpa layanan luar, aman untuk nodejs-mobile).
//   !tikus        (grup)   tangkap tikus: cari ANGKA YANG HILANG dari papan 3x3, tercepat dapat poin (10 ronde)
//   !kapal / !kp  (sendiri) kapal perang: tebak posisi 3 kapal di laut 6x6 dengan 14 tembakan
//   !pig          (sendiri) dadu nekat lawan Romabot: kumpulkan 50 poin, tapi dadu 1 menghanguskan giliranmu
//   !katalarang   (grup)   ada 1 kata terlarang; siapa yang mengetiknya gugur, Romabot terus memancing kalian
//   !ular         (sendiri) snake: kirim urutan langkah w/a/s/d sekaligus, makan 🍎 sebanyak mungkin
// Hadiah koin Roma 🪙 kecil untuk pemenang (kalau fitur koin aktif).
const crypto = require('crypto');

const rnd = (n) => crypto.randomInt(n);
const pick = (a) => a[rnd(a.length)];
const shuffle = (a) => {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};
const ids = (msg) =>
  [msg.key.participant, msg.key.participantAlt, msg.key.participantPn, msg.key.senderPn, msg.key.remoteJid]
    .filter((j) => j && !String(j).endsWith('@g.us'))
    .map(digits)
    .filter(Boolean);
const who = (msg) => ids(msg)[0] || null;
const jidOf = (msg) => msg.key.participant || msg.key.remoteJid;
const out = (sock, chat, text, mentions) =>
  sock.sendMessage(chat, mentions && mentions.length ? { text, mentions } : { text }).catch(() => null);

function coins() {
  try {
    return require('./grupseru6').coins;
  } catch (_) {
    return null;
  }
}
const addCoins = (jid, n) => {
  try {
    const c = coins();
    if (c && n > 0) c.addCoins(jid, n);
  } catch (_) {}
};
const IDLE_MS = 20 * 60 * 1000;

const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];

// =====================================================================================================
// 1. TANGKAP TIKUS
// =====================================================================================================
const tikusGames = new Map(); // chat -> game
const TIKUS_RONDE = 10;

function tikusBoard(pos, icon) {
  const rows = [];
  for (let r = 0; r < 3; r++) {
    const cells = [];
    for (let c = 0; c < 3; c++) {
      const i = r * 3 + c;
      cells.push(i === pos ? icon : NUM[i]);
    }
    rows.push(cells.join('  '));
  }
  return rows.join('\n');
}

function tikusScoreText(g) {
  const list = [...g.scores.entries()].sort((a, b) => b[1] - a[1]);
  if (!list.length) return '(belum ada yang mencetak poin)';
  return list.map(([id, s], i) => `${['🥇', '🥈', '🥉'][i] || '▫️'} @${id} — ${s} poin`).join('\n');
}

function tikusRound(g) {
  if (!tikusGames.has(g.chat) || tikusGames.get(g.chat) !== g) return;
  if (g.round >= TIKUS_RONDE) return tikusFinish(g);
  g.round++;
  g.pos = rnd(9);
  g.gold = rnd(100) < 25;
  g.locked = new Set();
  g.open = true;
  const icon = g.gold ? '🌟' : '🐹';
  const ms = g.gold ? 7000 : 12000;
  out(
    g.sock,
    g.chat,
    `${g.gold ? '🌟 *TIKUS EMAS!* (2 poin, cuma 7 detik)' : '🐹 *Tikus muncul!*'}  Ronde ${g.round}/${TIKUS_RONDE}\n\n${tikusBoard(g.pos, icon)}\n\n` +
      `Satu angka *hilang* karena ketutup ${icon}. Ketik angka itu secepatnya! Salah = keluar dari ronde ini.`
  );
  g.shownAt = Date.now();
  g.timer = later(() => {
    if (!g.open) return;
    g.open = false;
    out(g.sock, g.chat, `💨 Tikusnya kabur! Jawabannya angka *${g.pos + 1}*.`);
    g.next = later(() => tikusRound(g), 2500);
  }, ms);
}

function tikusFinish(g) {
  tikusGames.delete(g.chat);
  if (g.timer) clearTimeout(g.timer);
  if (g.next) clearTimeout(g.next);
  const list = [...g.scores.entries()].sort((a, b) => b[1] - a[1]);
  if (!list.length) return out(g.sock, g.chat, '🐹 Permainan selesai. Tidak ada yang berhasil menangkap tikus... tikusnya menang! 😹');
  const top = list[0][1];
  const winners = list.filter((e) => e[1] === top).map((e) => e[0]);
  for (const [id, s] of list) addCoins(g.jids.get(id), winners.includes(id) ? 50 : s > 0 ? 10 : 0);
  out(
    g.sock,
    g.chat,
    `🏁 *PERMAINAN TIKUS SELESAI!*\n\n${tikusScoreText(g)}\n\n👑 Juara: ${winners.map((w) => '@' + w).join(', ')} (+50 🪙)`,
    list.map(([id]) => g.jids.get(id)).filter(Boolean)
  );
}

function tikusOnMessage({ sock, msg, text }) {
  const g = tikusGames.get(msg.key.remoteJid);
  if (!g || msg.key.fromMe) return false;
  const t = String(text || '').trim();
  if (!/^[1-9]$/.test(t)) return false;
  g.sock = sock;
  if (!g.open) return false;
  const id = who(msg);
  if (!id) return false;
  if (g.locked.has(id)) return true;
  g.jids.set(id, jidOf(msg));
  if (Number(t) - 1 !== g.pos) {
    g.locked.add(id);
    out(sock, g.chat, `❌ @${id} salah tebak dan keluar dari ronde ini!`, [jidOf(msg)]);
    return true;
  }
  g.open = false;
  if (g.timer) clearTimeout(g.timer);
  const pts = g.gold ? 2 : 1;
  g.scores.set(id, (g.scores.get(id) || 0) + pts);
  const sec = ((Date.now() - g.shownAt) / 1000).toFixed(1);
  out(sock, g.chat, `✅ @${id} menangkap tikus! +${pts} poin (${sec} dtk)\n\n${tikusScoreText(g)}`, [...g.jids.values()]);
  g.next = later(() => tikusRound(g), 2500);
  return true;
}

const tikus = async ({ sock, msg, args, reply, cfg }) => {
  if (!isGroup(msg)) return reply('🐹 Tangkap Tikus dimainkan ramai-ramai di grup.');
  const chat = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const g = tikusGames.get(chat);
  if (sub === 'stop' || sub === 'batal') {
    if (!g) return reply('Tidak ada permainan tikus yang berjalan.');
    return tikusFinish(Object.assign(g, { sock }));
  }
  if (g) return reply(`Permainan tikus masih berjalan (ronde ${g.round}/${TIKUS_RONDE}). Hentikan dengan ${cfg.prefix}tikus stop`);
  const ng = { chat, sock, round: 0, scores: new Map(), jids: new Map(), open: false, locked: new Set(), pos: 0 };
  tikusGames.set(chat, ng);
  await out(
    sock,
    chat,
    `🐹 *TANGKAP TIKUS!* ${TIKUS_RONDE} ronde\n\nPapan 3×3 berisi angka 1-9. Tikus 🐹 menutupi satu angka — ketik *angka yang hilang* paling cepat!\n` +
      `• Benar & tercepat = +1 poin (tikus emas 🌟 = +2)\n• Salah ketik = kamu keluar dari ronde itu\n\nBersiap... 3 detik lagi!`
  );
  ng.next = later(() => tikusRound(ng), 3000);
};
// =====================================================================================================
// 2. KAPAL PERANG (sendiri)
// =====================================================================================================
const kapalGames = new Map(); // chat|user -> game
const K_SIZE = 6;
const K_SHOTS = 14;
const K_COLS = 'ABCDEF';

function kapalPlace() {
  const grid = Array.from({ length: K_SIZE }, () => Array(K_SIZE).fill(0));
  const ships = [];
  for (const len of [3, 2, 2]) {
    for (let tries = 0; tries < 200; tries++) {
      const horiz = rnd(2) === 0;
      const r = rnd(horiz ? K_SIZE : K_SIZE - len + 1);
      const c = rnd(horiz ? K_SIZE - len + 1 : K_SIZE);
      const cells = [];
      for (let i = 0; i < len; i++) cells.push([horiz ? r : r + i, horiz ? c + i : c]);
      if (cells.some(([y, x]) => grid[y][x])) continue;
      const id = ships.length + 1;
      cells.forEach(([y, x]) => (grid[y][x] = id));
      ships.push({ id, cells, hit: 0 });
      break;
    }
  }
  return { grid, ships };
}

function kapalRender(g, reveal) {
  let s = '⬛ ' + [...K_COLS].map((c) => ({ A: '🇦', B: '🇧', C: '🇨', D: '🇩', E: '🇪', F: '🇫' }[c])).join(' ') + '\n';
  for (let y = 0; y < K_SIZE; y++) {
    s += NUM[y] + ' ';
    for (let x = 0; x < K_SIZE; x++) {
      const shot = g.shots[y][x];
      if (shot === 2) s += '💥 ';
      else if (shot === 1) s += '⚪ ';
      else if (reveal && g.grid[y][x]) s += '🚢 ';
      else s += '🌊 ';
    }
    s += '\n';
  }
  return s.trimEnd();
}

function kapalKey(msg) {
  return msg.key.remoteJid + '|' + who(msg);
}

const kapal = async ({ msg, args, reply, cfg }) => {
  const key = kapalKey(msg);
  const p = cfg.prefix;
  const sub = (args[0] || '').toLowerCase();
  let g = kapalGames.get(key);
  if (g && Date.now() - g.at > IDLE_MS) {
    kapalGames.delete(key);
    g = null;
  }
  if (sub === 'stop' || sub === 'nyerah') {
    if (!g) return reply('Kamu belum punya permainan kapal.');
    kapalGames.delete(key);
    return reply(`🏳️ Menyerah! Ini posisi kapalnya:\n\n${kapalRender(g, true)}`);
  }
  if (!g) {
    const pl = kapalPlace();
    g = { ...pl, shots: Array.from({ length: K_SIZE }, () => Array(K_SIZE).fill(0)), left: K_SHOTS, at: Date.now(), jid: jidOf(msg) };
    kapalGames.set(key, g);
    if (!args.length) {
      return reply(
        `🚢 *KAPAL PERANG*\nAda 3 kapal tersembunyi (panjang 3, 2, 2) di laut ${K_SIZE}×${K_SIZE}. Kamu punya *${K_SHOTS} tembakan*!\n\n${kapalRender(g)}\n\n` +
          `Tembak: ${p}kapal B3  (boleh banyak sekaligus: ${p}kapal A1 C4 F6)\nMenyerah: ${p}kapal stop`
      );
    }
  } else if (!args.length) {
    return reply(`🚢 Sisa tembakan: *${g.left}* | Kapal tenggelam: ${g.ships.filter((s) => s.hit === s.cells.length).length}/3\n\n${kapalRender(g)}\n\nTembak: ${p}kapal B3`);
  }
  g.at = Date.now();
  const log = [];
  for (const raw of args.slice(0, 4)) {
    const m = String(raw).toUpperCase().match(/^([A-F])([1-6])$/);
    if (!m) {
      log.push(`❓ "${raw}" bukan koordinat (contoh B3, kolom A-F, baris 1-6)`);
      continue;
    }
    if (g.left <= 0) break;
    const x = K_COLS.indexOf(m[1]);
    const y = Number(m[2]) - 1;
    if (g.shots[y][x]) {
      log.push(`🔁 ${m[0]} sudah pernah ditembak (tidak mengurangi peluru)`);
      continue;
    }
    g.left--;
    const id = g.grid[y][x];
    if (id) {
      g.shots[y][x] = 2;
      const sh = g.ships[id - 1];
      sh.hit++;
      log.push(sh.hit === sh.cells.length ? `💥💥 ${m[0]} — *KAPAL TENGGELAM!* (panjang ${sh.cells.length})` : `💥 ${m[0]} — KENA!`);
    } else {
      g.shots[y][x] = 1;
      log.push(`⚪ ${m[0]} — meleset`);
    }
    if (g.ships.every((s) => s.hit === s.cells.length)) break;
  }
  const sunk = g.ships.every((s) => s.hit === s.cells.length);
  if (sunk) {
    kapalGames.delete(key);
    const prize = 20 + g.left * 6;
    addCoins(g.jid, prize);
    return reply(`${log.join('\n')}\n\n${kapalRender(g, true)}\n\n🏆 *MENANG!* Semua kapal musuh tenggelam dengan sisa ${g.left} tembakan. +${prize} 🪙`);
  }
  if (g.left <= 0) {
    kapalGames.delete(key);
    return reply(`${log.join('\n')}\n\n${kapalRender(g, true)}\n\n💀 *KALAH!* Peluru habis. Itu posisi kapal yang kamu lewatkan.`);
  }
  return reply(`${log.join('\n')}\n\n${kapalRender(g)}\n\nSisa tembakan: *${g.left}* | Tenggelam: ${g.ships.filter((s) => s.hit === s.cells.length).length}/3`);
};

// =====================================================================================================
// 3. DADU NEKAT (PIG) lawan Romabot
// =====================================================================================================
const pigGames = new Map(); // chat|user -> game
const PIG_TARGET = 50;
const DIE = ['', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];
const dice = () => rnd(6) + 1;

function pigStatus(g) {
  return `📊 Kamu *${g.me}* | Romabot *${g.bot}* (target ${PIG_TARGET})`;
}

function pigBotTurn(g) {
  const lines = [];
  let sub = 0;
  for (;;) {
    const d = dice();
    if (d === 1) {
      lines.push(`🤖 Romabot lempar 🎲 ${DIE[d]} → *HANGUS!* 😹 (${sub} poin lenyap)`);
      return lines;
    }
    sub += d;
    lines.push(`🤖 Romabot lempar 🎲 ${DIE[d]} (giliran: ${sub})`);
    // Romabot berhenti kalau cukup banyak, atau kalau simpanan sudah cukup untuk menang
    if (sub >= 16 || g.bot + sub >= PIG_TARGET) {
      g.bot += sub;
      lines.push(`🤖 Romabot *simpan* ${sub} poin.`);
      return lines;
    }
  }
}

function pigAct(g, key, act) {
  g.at = Date.now();
  const lines = [];
  if (act === 'roll') {
    const d = dice();
    if (d === 1) {
      lines.push(`🎲 ${DIE[d]} → *HANGUS!* 💥 ${g.sub} poin giliran ini hilang.`);
      g.sub = 0;
    } else {
      g.sub += d;
      lines.push(`🎲 ${DIE[d]}  | poin giliran ini: *${g.sub}* (total jika disimpan: ${g.me + g.sub})`);
      if (g.me + g.sub >= PIG_TARGET) {
        // otomatis menang saat sudah cukup, tidak perlu menyimpan
        g.me += g.sub;
        pigGames.delete(key);
        addCoins(g.jid, 40);
        lines.push(`\n🏆 *KAMU MENANG!* ${g.me} poin mengalahkan Romabot (${g.bot}). +40 🪙`);
        return lines.join('\n');
      }
      lines.push('➡️ *lempar* lagi atau *simpan*?');
      return lines.join('\n');
    }
  } else {
    if (g.sub === 0) return '😅 Belum ada poin untuk disimpan. Ketik *lempar* dulu!';
    g.me += g.sub;
    lines.push(`💾 Kamu simpan ${g.sub} poin → total *${g.me}*.`);
    g.sub = 0;
    if (g.me >= PIG_TARGET) {
      pigGames.delete(key);
      addCoins(g.jid, 40);
      lines.push(`\n🏆 *KAMU MENANG!* +40 🪙`);
      return lines.join('\n');
    }
  }
  // giliran Romabot
  lines.push('', ...pigBotTurn(g));
  if (g.bot >= PIG_TARGET) {
    pigGames.delete(key);
    lines.push(`\n${pigStatus(g)}\n💀 *Romabot menang!* Coba lagi, lebih berani tapi tahu kapan berhenti.`);
    return lines.join('\n');
  }
  lines.push(`\n${pigStatus(g)}\n➡️ Giliranmu: *lempar* atau *simpan*?`);
  return lines.join('\n');
}

const pig = async ({ msg, args, reply, cfg }) => {
  const key = kapalKey(msg);
  const sub = (args[0] || '').toLowerCase();
  let g = pigGames.get(key);
  if (g && Date.now() - g.at > IDLE_MS) {
    pigGames.delete(key);
    g = null;
  }
  if (sub === 'stop' || sub === 'nyerah') {
    if (!g) return reply('Kamu belum punya permainan dadu nekat.');
    pigGames.delete(key);
    return reply('🏳️ Dadu nekat dihentikan.');
  }
  if (g && /^(lempar|roll|gas)$/.test(sub)) return reply(pigAct(g, key, 'roll'));
  if (g && /^(simpan|hold|aman)$/.test(sub)) return reply(pigAct(g, key, 'hold'));
  if (g) return reply(`🎲 Permainan berjalan. ${pigStatus(g)} | giliran ini: ${g.sub}\nKetik *lempar* atau *simpan* (boleh pakai ${cfg.prefix}pig lempar).`);
  g = { me: 0, bot: 0, sub: 0, at: Date.now(), jid: jidOf(msg) };
  pigGames.set(key, g);
  return reply(
    `🎲 *DADU NEKAT* vs Romabot — duluan ${PIG_TARGET} poin menang!\n\n` +
      `• *lempar*: dadu keluar 2-6 = poin giliran bertambah, boleh lempar terus\n• Dadu *1* = HANGUS, semua poin giliran itu lenyap & giliran pindah\n` +
      `• *simpan*: amankan poin giliran ke total, lalu giliran Romabot\n\nKetik *lempar* untuk mulai! (atau ${cfg.prefix}pig lempar)`
  );
};

function pigOnMessage({ msg, text }) {
  if (msg.key.fromMe) return null;
  const t = String(text || '').trim().toLowerCase();
  if (!/^(lempar|simpan)$/.test(t)) return null;
  const key = kapalKey(msg);
  const g = pigGames.get(key);
  if (!g || Date.now() - g.at > IDLE_MS) return null;
  return pigAct(g, key, t === 'lempar' ? 'roll' : 'hold');
}

// =====================================================================================================
// 4. KATA TERLARANG (grup)
// =====================================================================================================
const kataGames = new Map(); // chat -> game
const K_MIN = 3;
const K_MAX = 20;
const K_LOBBY = 40000;
const K_DURASI = 180000;
const TERLARANG = ['iya', 'tidak', 'gak', 'nggak', 'aku', 'kamu', 'oke', 'udah', 'kok', 'dong', 'banget', 'sih', 'bisa', 'mau', 'apa', 'kenapa', 'emang', 'ih'];
const UMPAN = [
  '{n} kamu lapar nggak sekarang? 🍜',
  'Siapa di sini yang suka begadang? Jawab jujur ya 👀',
  '{n} besok mau main lagi nggak?',
  'Kalian udah makan belum? 🍚',
  '{n} kamu pernah ditolak gebetan? ceritain dong 😏',
  'Menurut kalian {n} itu orangnya baik apa nyebelin?',
  '{n} bisa nggak jawab pertanyaan ini tanpa ngetik kata terlarang?',
  'Siapa yang masih melek jam segini? 🌙',
  '{n} pernah bohong ke orang tua? hayo 😈',
  'Kalian setuju nggak kalau nasi lebih enak dari mi? 🍚🍜',
  '{n} lagi mikirin apa sih sekarang?',
  'Hari ini ada yang bikin kalian kesel nggak?',
  '{n} jujur deh, kamu capek ya?',
  'Siapa yang ngerasa dirinya paling lucu di grup ini? 🤡',
];
const GUGUR = ['kena jebakan Romabot! 🪤', 'keceplosan! 🙊', 'tidak bisa menahan diri! 😹', 'langsung tumbang! 💀', 'terlalu polos... 🥴'];

const collapse = (s) => s.replace(/(.)\1+/g, '$1');
function hasWord(text, word) {
  const target = collapse(word);
  const tokens = String(text || '').toLowerCase().match(/[a-z]+/g) || [];
  return tokens.some((t) => collapse(t) === target);
}

function kataClear(g) {
  for (const k of ['lobbyTimer', 'endTimer', 'baitTimer']) {
    if (g[k]) clearTimeout(g[k]);
    g[k] = null;
  }
}
const kataAlive = (g) => [...g.players.values()].filter((p) => p.alive);
const kataTag = (p) => '@' + p.id;

function kataStart(g) {
  if (g.phase !== 'lobby') return;
  if (g.lobbyTimer) clearTimeout(g.lobbyTimer);
  if (g.players.size < K_MIN) {
    kataClear(g);
    kataGames.delete(g.chat);
    return out(g.sock, g.chat, `😕 Pemain kurang (minimal ${K_MIN}). Permainan kata terlarang dibatalkan.`);
  }
  g.phase = 'play';
  g.word = pick(TERLARANG);
  const jids = [...g.players.values()].map((p) => p.jid);
  out(
    g.sock,
    g.chat,
    `🚫 *KATA TERLARANG DIMULAI!* ${g.players.size} pemain, ${Math.round(K_DURASI / 60000)} menit\n\n` +
      `Kata terlarang: *"${g.word.toUpperCase()}"*\nSiapa pun yang mengetik kata itu (ejaan dipanjangin pun kena: "${g.word}${g.word.slice(-1).repeat(2)}") langsung GUGUR!\n` +
      `Ngobrol seperti biasa... kalau bisa 😈 Romabot akan memancing kalian.`,
    jids
  );
  g.endTimer = later(() => kataEnd(g, true), K_DURASI);
  g.baitTimer = later(() => kataBait(g), 15000);
}

function kataBait(g) {
  if (g.phase !== 'play') return;
  const alive = kataAlive(g);
  const t = pick(alive);
  const text = pick(UMPAN).replace('{n}', kataTag(t));
  out(g.sock, g.chat, '🎣 ' + text, [t.jid]);
  g.baitTimer = later(() => kataBait(g), 18000 + rnd(10000));
}

function kataEnd(g, byTime) {
  if (g.phase !== 'play') return;
  g.phase = 'done';
  kataClear(g);
  kataGames.delete(g.chat);
  const alive = kataAlive(g);
  for (const p of alive) addCoins(p.jid, Math.max(15, Math.round(150 / Math.max(1, alive.length))));
  out(
    g.sock,
    g.chat,
    alive.length
      ? `🏁 *SELESAI!* ${byTime ? 'Waktu habis.' : ''} Kata terlarang tadi: *"${g.word.toUpperCase()}"*\n\n👑 Bertahan sampai akhir:\n${alive.map((p) => '• ' + kataTag(p)).join('\n')}\n\nHadiah koin dibagi rata 🪙`
      : `🏁 *SELESAI!* Semua pemain gugur. Romabot menang telak 😈 (kata tadi: "${g.word}")`,
    alive.map((p) => p.jid)
  );
}

function kataOnMessage({ sock, msg, text }) {
  const g = kataGames.get(msg.key.remoteJid);
  if (!g || !isGroup(msg) || msg.key.fromMe) return false;
  g.sock = sock;
  const t = String(text || '').trim();
  if (g.phase === 'lobby') {
    if (!/^[.!#/]?\s*gabung\b/i.test(t)) return false;
    const all = ids(msg);
    if (!all.length) return false;
    if (all.some((a) => g.alias.has(a))) return true;
    if (g.players.size >= K_MAX) {
      out(sock, g.chat, `Pemain sudah penuh (maks ${K_MAX}).`);
      return true;
    }
    const p = { id: all[0], jid: jidOf(msg), alive: true };
    g.players.set(p.id, p);
    all.forEach((a) => g.alias.set(a, p.id));
    out(sock, g.chat, `✅ ${kataTag(p)} gabung! (${g.players.size}/${K_MAX}) Yang lain ketik *gabung*.`, [p.jid]);
    return true;
  }
  if (g.phase !== 'play') return false;
  const all = ids(msg);
  const pid = all.map((a) => g.alias.get(a)).find(Boolean);
  const p = pid && g.players.get(pid);
  if (!p || !p.alive) return false;
  if (!hasWord(t, g.word)) return false;
  p.alive = false;
  const left = kataAlive(g);
  out(sock, g.chat, `💀 ${kataTag(p)} ${pick(GUGUR)} dia mengetik kata terlarang *"${g.word.toUpperCase()}"*.\nSisa pemain: ${left.length}`, [p.jid]);
  if (left.length <= 1) kataEnd(g, false);
  return false; // pesan tetap diteruskan ke fitur lain
}

const katalarang = async ({ sock, msg, args, reply, cfg }) => {
  if (!isGroup(msg)) return reply('🚫 Kata Terlarang dimainkan ramai-ramai di grup (minimal 3 orang).');
  const chat = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const g = kataGames.get(chat);
  const me = ids(msg);
  if (sub === 'stop' || sub === 'batal') {
    if (!g) return reply('Tidak ada permainan kata terlarang.');
    if (!(g.starter && me.includes(g.starter))) return reply('Hanya pembuka permainan yang bisa menghentikannya.');
    kataClear(g);
    kataGames.delete(chat);
    return reply('🛑 Permainan kata terlarang dihentikan.');
  }
  if (sub === 'status' || sub === 'cek') {
    if (!g) return reply(`Belum ada permainan. Mulai dengan ${cfg.prefix}katalarang`);
    if (g.phase === 'lobby') return reply(`⏳ Pendaftaran dibuka (${g.players.size}/${K_MAX}). Ketik *gabung*.`);
    const alive = kataAlive(g);
    return sock.sendMessage(chat, { text: `🚫 Masih hidup (${alive.length}/${g.players.size}):\n${alive.map((p) => '• ' + kataTag(p)).join('\n')}`, mentions: alive.map((p) => p.jid) }, { quoted: msg });
  }
  if (sub === 'mulai') {
    if (!g || g.phase !== 'lobby') return reply(`Tidak ada pendaftaran. Buka dulu dengan ${cfg.prefix}katalarang`);
    if (!(g.starter && me.includes(g.starter))) return reply('Hanya pembuka permainan yang bisa memulai lebih awal.');
    g.sock = sock;
    return kataStart(g);
  }
  if (g) return reply(g.phase === 'lobby' ? 'Pendaftaran sedang dibuka, ketik *gabung*!' : `Permainan masih berjalan. Lihat: ${cfg.prefix}katalarang status`);
  const ng = { chat, sock, phase: 'lobby', players: new Map(), alias: new Map(), starter: me[0] || null };
  kataGames.set(chat, ng);
  const first = { id: me[0], jid: jidOf(msg), alive: true };
  if (first.id) {
    ng.players.set(first.id, first);
    me.forEach((a) => ng.alias.set(a, first.id));
  }
  ng.lobbyTimer = later(() => kataStart(ng), K_LOBBY);
  return out(
    sock,
    chat,
    `🚫 *KATA TERLARANG!*\nRomabot akan memilih satu kata rahasia terlarang. Yang keceplosan mengetiknya GUGUR, yang bertahan 3 menit menang!\n\n` +
      `• Ketik *gabung* (${K_MIN}-${K_MAX} pemain, ${Math.round(K_LOBBY / 1000)} detik)\n• Romabot akan memancing kalian dengan pertanyaan jebakan 🎣\n\n` +
      `✅ ${first.id ? kataTag(first) : ''} gabung. Pembuka bisa mulai lebih awal: ${cfg.prefix}katalarang mulai`,
    first.id ? [first.jid] : []
  );
};

// =====================================================================================================
// 5. ULAR (snake, sendiri)
// =====================================================================================================
const ularGames = new Map(); // chat|user -> game
const U_SIZE = 8;
const DIRS = { w: [-1, 0], s: [1, 0], a: [0, -1], d: [0, 1] };

function ularFood(g) {
  const free = [];
  for (let y = 0; y < U_SIZE; y++) for (let x = 0; x < U_SIZE; x++) if (!g.body.some(([by, bx]) => by === y && bx === x)) free.push([y, x]);
  return free.length ? pick(free) : null;
}

function ularRender(g) {
  let s = '';
  for (let y = 0; y < U_SIZE; y++) {
    for (let x = 0; x < U_SIZE; x++) {
      if (g.body[0][0] === y && g.body[0][1] === x) s += g.dead ? '😵' : '🟢';
      else if (g.body.some(([by, bx]) => by === y && bx === x)) s += '🟩';
      else if (g.food && g.food[0] === y && g.food[1] === x) s += '🍎';
      else s += '⬜';
    }
    s += '\n';
  }
  return s.trimEnd();
}

function ularBest() {
  try {
    return require('./settings').get('ular_best', {});
  } catch (_) {
    return {};
  }
}

const ular = async ({ msg, args, reply, cfg }) => {
  const key = kapalKey(msg);
  const p = cfg.prefix;
  const first = (args[0] || '').toLowerCase();
  let g = ularGames.get(key);
  if (g && Date.now() - g.at > IDLE_MS) {
    ularGames.delete(key);
    g = null;
  }
  if (first === 'stop' || first === 'nyerah') {
    if (!g) return reply('Kamu belum punya permainan ular.');
    ularGames.delete(key);
    return reply(`🏳️ Ular berhenti. Skor akhir: ${g.score} 🍎`);
  }
  if (first === 'top' || first === 'rekor') {
    const best = Object.entries(ularBest()).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return reply(best.length ? `🐍 *REKOR ULAR*\n${best.map(([n, s], i) => `${i + 1}. wa.me/${n} — ${s} 🍎`).join('\n')}` : 'Belum ada rekor ular. Jadilah yang pertama!');
  }
  const moveStr = args.join('').toLowerCase().replace(/[^wasd]/g, '');
  if (!g) {
    g = { body: [[4, 3], [4, 2], [4, 1]], dir: 'd', food: null, score: 0, at: Date.now(), jid: jidOf(msg), dead: false };
    g.food = ularFood(g);
    ularGames.set(key, g);
    if (!moveStr) {
      return reply(
        `🐍 *ULAR* — makan 🍎 sebanyak mungkin, jangan nabrak badan sendiri!\n\n${ularRender(g)}\n\n` +
          `Kirim *banyak langkah sekaligus*: ${p}ular ddsssaa\n(w=atas, a=kiri, s=bawah, d=kanan, maks 12 langkah, tembus dinding muncul di sisi seberang)\n` +
          `Berhenti: ${p}ular stop | Rekor: ${p}ular top`
      );
    }
  } else if (!moveStr) {
    return reply(`🐍 Skor: ${g.score} 🍎\n\n${ularRender(g)}\n\nLanjut: ${p}ular wasd...`);
  }
  g.at = Date.now();
  const opposite = { w: 's', s: 'w', a: 'd', d: 'a' };
  let ate = 0;
  let ignored = 0;
  for (const m of moveStr.slice(0, 12)) {
    if (m === opposite[g.dir]) {
      ignored++;
      continue; // tidak boleh balik arah langsung
    }
    g.dir = m;
    const [dy, dx] = DIRS[m];
    const head = [(g.body[0][0] + dy + U_SIZE) % U_SIZE, (g.body[0][1] + dx + U_SIZE) % U_SIZE];
    const eat = g.food && head[0] === g.food[0] && head[1] === g.food[1];
    const tail = eat ? g.body : g.body.slice(0, -1);
    if (tail.some(([y, x]) => y === head[0] && x === head[1])) {
      g.dead = true;
      g.body.unshift(head);
      g.body.pop();
      break;
    }
    g.body.unshift(head);
    if (eat) {
      g.score++;
      ate++;
      g.food = ularFood(g);
      if (!g.food) break;
    } else g.body.pop();
  }
  if (g.dead || !g.food) {
    ularGames.delete(key);
    const id = who(msg);
    let rekor = '';
    try {
      const st = require('./settings');
      const best = st.get('ular_best', {});
      if (id && g.score > (best[id] || 0)) {
        best[id] = g.score;
        st.set('ular_best', best);
        rekor = '\n🏅 *REKOR BARU pribadi!*';
      }
    } catch (_) {}
    const prize = Math.min(60, g.score * 4);
    addCoins(g.jid, prize);
    return reply(
      `${g.dead ? '💥 Ular menabrak dirinya sendiri!' : '👑 Papan penuh, kamu SEMPURNA!'}\n\n${ularRender(g)}\n\nSkor akhir: *${g.score}* 🍎${prize ? ` (+${prize} 🪙)` : ''}${rekor}\nMain lagi: ${p}ular`
    );
  }
  return reply(
    `${ate ? `🍎 Makan ${ate} apel! ` : ''}${ignored ? `(${ignored} langkah balik arah diabaikan) ` : ''}\n${ularRender(g)}\n\nSkor: *${g.score}* | Lanjut: ${p}ular wasd...`.trim()
  );
};

// =====================================================================================================
async function onMessage({ sock, msg, text }) {
  if (!msg || !msg.key) return false;
  const r = pigOnMessage({ msg, text });
  if (r) {
    await sock.sendMessage(msg.key.remoteJid, { text: r }, { quoted: msg }).catch(() => null);
    return true;
  }
  if (isGroup(msg)) {
    if (tikusOnMessage({ sock, msg, text })) return true;
    if (kataOnMessage({ sock, msg, text })) return true;
  }
  return false;
}

const commands = { tikus, kapal, kp: kapal, pig, katalarang, ular };
const GAMES = new Set(['tikus', 'kapal', 'kp', 'pig', 'katalarang', 'ular']);

module.exports = { commands, GAMES, onMessage, _t: { hasWord, kapalPlace, tikusBoard } };
