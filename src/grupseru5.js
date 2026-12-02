// Seru-seruan tahap 5 (murni JavaScript, aman untuk nodejs-mobile):
//   !boss / !serang            raid bos ramai-ramai: satu grup menyerang satu bos bersama, ada MVP
//   !gantung [stop]            hangman ramai-ramai, tebak huruf langsung di chat
//   !tebakbendera              tebak negara dari emoji bendera (XP)
//   !kartu [@orang]            kartu karakter RPG harian (kelas, stat, skill, gelar)
//   !isekai [@orang]           kalau kamu pindah ke dunia lain, jadi apa?
// Semua cuma buat lucu-lucuan.
const crypto = require('crypto');
const quiz = require('./quiz');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const WIB = 7 * 3600 * 1000;
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
const seeded = (text, salt) => crypto.createHash('md5').update(`${today()}|${salt}|${text}`).digest().readUInt32BE(0) / 0x100000000;
const sPick = (arr, text, salt) => arr[Math.floor(seeded(text, salt) * arr.length)];
const sInt = (a, b, text, salt) => a + Math.floor(seeded(text, salt) * (b - a + 1));

const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const say = (sock, jid, text, mentions) =>
  sock.sendMessage(jid, mentions && mentions.length ? { text, mentions } : { text }).catch(() => {});
const onlyGroup = (sock, msg) => send(sock, msg, '👥 Fitur ini cuma seru kalau dimainkan di grup. Ajak Romabot ke grupmu, ya!');
function target(msg) {
  const m = msg.message || {};
  const c = (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
  return (c.mentionedJid && c.mentionedJid[0]) || c.participant || null;
}
async function memberCount(sock, jid) {
  try {
    return (await sock.groupMetadata(jid)).participants.length;
  } catch (_) {
    return 10;
  }
}
const bar = (n, max, len = 10) => {
  const f = Math.max(0, Math.min(len, Math.round((n / max) * len)));
  return '█'.repeat(f) + '░'.repeat(len - f);
};

// ================= !boss / !serang =================
const BOSSES = [
  ['Naga Mager', '🐉'], ['Raja Kecoa Terbang', '🪳'], ['Golem Tugas Menumpuk', '🗿'], ['Hantu Mantan', '👻'],
  ['Kraken Wi-Fi Lemot', '🦑'], ['Monster Senin Pagi', '👹'], ['Ratu Nyamuk', '🦟'], ['Robot Rebahan', '🤖'],
  ['Singa Deadline', '🦁'], ['Tuyul Saldo Tipis', '👺'],
];
const HIT = ['menebas', 'menendang', 'melempar sandal ke', 'menyemburkan api ke', 'menyetrum', 'menjitak', 'membanting', 'menembakkan meme ke'];
const BOSS_MS = 10 * 60 * 1000;
const HIT_CD = 6000;
const bosses = new Map(); // jid -> state

function bossStatus(b) {
  const left = Math.max(0, Math.ceil((b.endsAt - Date.now()) / 60000));
  const top = Object.values(b.dmg).sort((x, y) => y.total - x.total).slice(0, 3);
  return (
    `${b.emoji} *${b.name}*\n❤️ ${b.hp}/${b.max}\n${bar(b.hp, b.max, 12)}\n⏳ Sisa waktu ±${left} menit` +
    (top.length ? '\n\n🏅 Penyerang teratas:\n' + top.map((t, i) => `${i + 1}. ${tag(t.jid)} - ${t.total} damage`).join('\n') : '')
  );
}
const bossMentions = (b) => Object.values(b.dmg).slice(0, 20).map((d) => d.jid);

async function boss({ sock, msg, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  const cur = bosses.get(jid);
  if (cur) return send(sock, msg, bossStatus(cur) + `\n\nSerang dengan *${cfg.prefix}serang*!`, bossMentions(cur));
  const n = await memberCount(sock, jid);
  const max = Math.max(300, Math.min(1500, n * 40));
  const [name, emoji] = pick(BOSSES);
  const b = { name, emoji, hp: max, max, dmg: {}, last: {}, endsAt: Date.now() + BOSS_MS, timer: null };
  b.timer = setTimeout(() => {
    if (bosses.get(jid) !== b) return;
    bosses.delete(jid);
    say(sock, jid, `${emoji} *${name}* kabur membawa sisa ${b.hp} HP... Kalian kurang kompak! Panggil bos baru dengan ${cfg.prefix}boss`);
  }, BOSS_MS);
  if (b.timer.unref) b.timer.unref();
  bosses.set(jid, b);
  return send(sock, msg, `🚨 *BOS MUNCUL!* 🚨\n\n${emoji} *${name}*\n❤️ ${max} HP\n⏳ Waktu 10 menit\n\nSemua anggota, ketik *${cfg.prefix}serang* berkali-kali! (jeda ${HIT_CD / 1000} detik per orang)\nCek status: ${cfg.prefix}boss`);
}

async function serang({ sock, msg, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  const b = bosses.get(jid);
  if (!b) return send(sock, msg, `Belum ada bos di grup ini. Panggil dengan *${cfg.prefix}boss* 👹`);
  const who = senderJid(msg);
  const id = digits(who);
  const now = Date.now();
  const wait = (b.last[id] || 0) + HIT_CD - now;
  if (wait > 0) return send(sock, msg, `⏱️ ${tag(who)} masih mengatur napas, tunggu ${Math.ceil(wait / 1000)} detik lagi.`, [who]);
  b.last[id] = now;
  const r = Math.random();
  let dmg;
  let line;
  if (r < 0.1) {
    dmg = 0;
    line = `💨 ${tag(who)} menyerang tapi MELESET!`;
  } else if (r > 0.9) {
    dmg = Math.round(rnd(15, 45) * 2.5);
    line = `💥 *CRITICAL!* ${tag(who)} ${pick(HIT)} ${b.name}: *${dmg}* damage!`;
  } else {
    dmg = rnd(15, 45);
    line = `⚔️ ${tag(who)} ${pick(HIT)} ${b.name}: *${dmg}* damage`;
  }
  const d = b.dmg[id] || (b.dmg[id] = { jid: who, total: 0, hits: 0 });
  d.total += dmg;
  d.hits++;
  b.hp = Math.max(0, b.hp - dmg);
  if (b.hp > 0) return send(sock, msg, `${line}\n${b.emoji} ${bar(b.hp, b.max, 12)} ${b.hp}/${b.max}`, [who]);

  clearTimeout(b.timer);
  bosses.delete(jid);
  const rank = Object.values(b.dmg).sort((x, y) => y.total - x.total);
  const medal = ['🥇', '🥈', '🥉'];
  const text =
    `🎉 *${b.name} TUMBANG!* ${b.emoji}💀\n\nPukulan terakhir: ${tag(who)}\n👑 MVP: ${tag(rank[0].jid)} (${rank[0].total} damage)\n\n` +
    rank.slice(0, 5).map((x, i) => `${medal[i] || i + 1 + '.'} ${tag(x.jid)} - ${x.total} damage, ${x.hits}x serang`).join('\n') +
    `\n\nKompak banget! Bos baru? ${cfg.prefix}boss`;
  return send(sock, msg, text, rank.slice(0, 5).map((x) => x.jid).concat(who));
}

// ================= !gantung =================
const WORDS = [
  ['KUCING', 'hewan'], ['HARIMAU', 'hewan'], ['KANGURU', 'hewan'], ['BUNGLON', 'hewan'], ['PENGUIN', 'hewan'], ['ORANGUTAN', 'hewan'],
  ['RENDANG', 'makanan'], ['GUDEG', 'makanan'], ['MARTABAK', 'makanan'], ['BAKSO', 'makanan'], ['SEBLAK', 'makanan'], ['KLEPON', 'makanan'],
  ['JAKARTA', 'kota'], ['BANDUNG', 'kota'], ['SURABAYA', 'kota'], ['YOGYAKARTA', 'kota'], ['PONTIANAK', 'kota'], ['MAKASSAR', 'kota'],
  ['ROBLOX', 'game'], ['MINECRAFT', 'game'], ['FORTNITE', 'game'], ['AVATAR', 'game'], ['OBBY', 'game'], ['SERVER', 'game'],
  ['KEYBOARD', 'benda'], ['PAYUNG', 'benda'], ['KACAMATA', 'benda'], ['SEPATU', 'benda'], ['LEMARI', 'benda'], ['CHARGER', 'benda'],
  ['GURU', 'profesi'], ['DOKTER', 'profesi'], ['PILOT', 'profesi'], ['PETANI', 'profesi'], ['ARSITEK', 'profesi'], ['PROGRAMMER', 'profesi'],
  ['GITAR', 'musik'], ['PIANO', 'musik'], ['ANGKLUNG', 'musik'],
  ['BULAN', 'alam'], ['PELANGI', 'alam'], ['GUNUNG', 'alam'], ['SAMUDRA', 'alam'], ['VULKANIK', 'alam'],
];
const LIVES = 7;
const HANG_MS = 10 * 60 * 1000;
const hangs = new Map();

const hangView = (h) =>
  `🪢 *GANTUNG*  (${h.cat})\n\n${[...h.word].map((c) => (h.got.has(c) ? c : '_')).join(' ')}\n\n` +
  `❤️ ${'❤️'.repeat(h.lives)}${'🖤'.repeat(LIVES - h.lives)}\n` +
  `❌ Salah: ${h.bad.size ? [...h.bad].join(' ') : '-'}`;

function hangTimer(sock, jid, h) {
  clearTimeout(h.timer);
  h.timer = setTimeout(() => {
    if (hangs.get(jid) !== h) return;
    hangs.delete(jid);
    say(sock, jid, `⌛ Waktu habis. Jawabannya: *${h.word}*`);
  }, HANG_MS);
  if (h.timer.unref) h.timer.unref();
}

async function gantung({ sock, msg, args, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  const cur = hangs.get(jid);
  if ((args[0] || '').toLowerCase() === 'stop') {
    if (!cur) return send(sock, msg, 'Tidak ada permainan gantung yang berjalan.');
    clearTimeout(cur.timer);
    hangs.delete(jid);
    return send(sock, msg, `Permainan dihentikan. Jawabannya: *${cur.word}*`);
  }
  if (cur) return send(sock, msg, hangView(cur) + `\n\nKetik satu huruf, atau tebak kata utuh. Berhenti: ${cfg.prefix}gantung stop`);
  const [word, cat] = pick(WORDS);
  const h = { word, cat, got: new Set(), bad: new Set(), lives: LIVES, timer: null };
  hangs.set(jid, h);
  hangTimer(sock, jid, h);
  return send(sock, msg, hangView(h) + `\n\nKetik *satu huruf* (a-z) langsung di chat, atau tebak kata utuhnya. Salah ${LIVES}x kalah. Ramai-ramai boleh!`);
}

// Dipanggil handler untuk pesan non-perintah
async function onMessage({ sock, msg, text }) {
  if (!isGroup(msg)) return false;
  const jid = msg.key.remoteJid;
  const h = hangs.get(jid);
  if (!h) return false;
  const t = String(text || '').trim().toUpperCase();
  const who = senderJid(msg);
  const win = async (by) => {
    clearTimeout(h.timer);
    hangs.delete(jid);
    await send(sock, msg, `🎉 *BENAR!* Katanya *${h.word}*\nDitebak oleh ${tag(by)} 👏`, [by]);
    return true;
  };
  if (/^[A-Z]$/.test(t)) {
    if (h.got.has(t) || h.bad.has(t)) return false;
    if (h.word.includes(t)) {
      h.got.add(t);
      if ([...h.word].every((c) => h.got.has(c))) return win(who);
      await send(sock, msg, `✅ Ada huruf *${t}*!\n\n${hangView(h)}`);
    } else {
      h.bad.add(t);
      h.lives--;
      if (h.lives <= 0) {
        clearTimeout(h.timer);
        hangs.delete(jid);
        await send(sock, msg, `💀 *KALAH!* Nyawa habis. Jawabannya: *${h.word}*`);
        return true;
      }
      await send(sock, msg, `❌ Tidak ada huruf *${t}*.\n\n${hangView(h)}`);
    }
    hangTimer(sock, jid, h);
    return true;
  }
  if (/^[A-Z]{3,20}$/.test(t) && t.length === h.word.length) {
    if (t === h.word) return win(who);
    h.lives--;
    if (h.lives <= 0) {
      clearTimeout(h.timer);
      hangs.delete(jid);
      await send(sock, msg, `💀 *KALAH!* Tebakan kata salah dan nyawa habis. Jawabannya: *${h.word}*`);
      return true;
    }
    await send(sock, msg, `❌ Bukan *${t}*. Nyawa berkurang.\n\n${hangView(h)}`);
    hangTimer(sock, jid, h);
    return true;
  }
  return false;
}

// ================= !tebakbendera =================
const flag = (cc) => String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
// [kode, nama, ...nama lain yang diterima]
const NEGARA = [
  ['ID', 'indonesia'], ['JP', 'jepang'], ['KR', 'korea selatan', 'korea'], ['US', 'amerika serikat', 'amerika', 'usa'], ['GB', 'inggris', 'britania raya', 'uk'],
  ['FR', 'prancis', 'perancis'], ['DE', 'jerman'], ['IT', 'italia'], ['ES', 'spanyol'], ['BR', 'brasil', 'brazil'], ['AR', 'argentina'],
  ['MX', 'meksiko'], ['CA', 'kanada'], ['AU', 'australia'], ['IN', 'india'], ['CN', 'tiongkok', 'cina', 'china'], ['RU', 'rusia'],
  ['TR', 'turki'], ['SA', 'arab saudi'], ['EG', 'mesir'], ['ZA', 'afrika selatan'], ['NG', 'nigeria'], ['TH', 'thailand'], ['VN', 'vietnam'],
  ['MY', 'malaysia'], ['SG', 'singapura'], ['PH', 'filipina'], ['NL', 'belanda'], ['PT', 'portugal'], ['CH', 'swiss'], ['SE', 'swedia'],
  ['NO', 'norwegia'], ['GR', 'yunani'], ['NZ', 'selandia baru'], ['PK', 'pakistan'], ['BD', 'bangladesh'], ['UA', 'ukraina'], ['PL', 'polandia'],
  ['CO', 'kolombia'], ['KE', 'kenya'], ['PS', 'palestina'], ['IE', 'irlandia'], ['CU', 'kuba'], ['PE', 'peru'],
];
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
function flagMatcher(answer) {
  const row = NEGARA.find((r) => r[1] === answer) || [null, answer];
  const ok = new Set(row.slice(1).map(norm));
  return (text) => ok.has(norm(text));
}
quiz.registerMatcher('bendera', flagMatcher);
async function tebakbendera(ctx) {
  const [cc, name] = pick(NEGARA);
  const text = `🚩 *TEBAK BENDERA*\n\n${flag(cc)}\n\nBendera negara apa ini?\nKetik jawabanmu langsung di chat. Waktu 40 detik.\nBantuan: ${ctx.cfg.prefix}hint`;
  return quiz.startCustom(ctx, {
    title: 'Tebak Bendera',
    text,
    display: name,
    match: flagMatcher(name),
    matchSpec: ['bendera', name],
    hintText: `Huruf awalnya ${name[0].toUpperCase()}, ${name.length} huruf`,
    timeoutMs: 40000,
    reward: 15,
  });
}

// ================= !kartu =================
const KELAS = [
  ['Ksatria', '🛡️'], ['Penyihir', '🧙'], ['Pemanah', '🏹'], ['Ninja', '🥷'], ['Tabib', '🧪'], ['Bard', '🎸'],
  ['Barbar', '🪓'], ['Alkemis', '⚗️'], ['Pawang Naga', '🐲'], ['Gamer Sejati', '🎮'], ['Pedagang Keliling', '🛒'], ['Raja Rebahan', '🛏️'],
];
const GELAR = ['si Pemberani', 'sang Pelupa Charger', 'Penakluk Kasur', 'si Paling Online', 'Pembawa Sial yang Lucu', 'Legenda Kampung', 'si Hemat Kuota', 'Master Typo', 'Penjaga Grup', 'Dewa Slow Respon'];
const SENJATA = ['Pedang Kayu Berkilau', 'Sandal Jepit Legendaris', 'Tongkat Wi-Fi', 'Kipas Angin Sakti', 'Panci Pusaka', 'Busur Pelangi', 'Sapu Terbang Bekas', 'Keyboard Mekanik Bertuah', 'Payung Anti Hujan Dunia'];
const SKILL = ['Tidur Kilat', 'Seranan Lapar Mata', 'Teriak Nyaring', 'Kabur Tanpa Jejak', 'Ngeles Tingkat Dewa', 'Tendangan Salto Gagal', 'Gombalan Maut', 'Jurus Seribu Alasan', 'Pukulan Meme'];
const STATS = [['❤️ HP', 'hp', 50, 999], ['⚔️ ATK', 'atk', 10, 99], ['🛡️ DEF', 'def', 10, 99], ['🧠 INT', 'int', 10, 99], ['🍀 LUK', 'luk', 10, 99]];
async function kartu({ sock, msg }) {
  const who = target(msg) || senderJid(msg);
  const id = digits(who);
  const [kelas, ek] = sPick(KELAS, id, 'kelas');
  const vals = STATS.map(([, k, lo, hi]) => sInt(lo, hi, id, 'st' + k));
  const total = vals.slice(1).reduce((a, b) => a + b, 0);
  const rank = total > 340 ? 'SSS 🌟' : total > 290 ? 'S' : total > 240 ? 'A' : total > 190 ? 'B' : total > 140 ? 'C' : 'D (rakyat jelata)';
  const lvl = sInt(1, 99, id, 'lvl');
  const lines = STATS.map(([lab, k, , hi], i) => `${lab.padEnd(7)} ${bar(vals[i], hi)} ${vals[i]}`);
  return send(
    sock,
    msg,
    `🃏 *KARTU KARAKTER* 🃏\n\n${tag(who)} ${sPick(GELAR, id, 'gelar')}\n${ek} Kelas: *${kelas}*  •  Lv. ${lvl}\nRank: *${rank}*\n\n${lines.join('\n')}\n\n🗡️ Senjata: ${sPick(SENJATA, id, 'senjata')}\n✨ Skill: ${sPick(SKILL, id, 'skill')}\n\n_Kartu ini berubah tiap hari. Cuma lucu-lucuan!_`,
    [who]
  );
}

// ================= !isekai =================
const DUNIA = ['dunia penuh naga yang suka ngutang', 'kerajaan para kucing', 'dunia di mana semua orang jago parkour', 'kota melayang di atas awan', 'hutan berisi slime pemalas', 'dunia di mana Wi-Fi gratis dan kencang', 'negeri para penyihir kuliner', 'dunia Roblox versi nyata'];
const ISEKAI_ROLE = ['Raja Iblis yang ternyata baik hati', 'Pahlawan yang takut ketinggian', 'Slime paling mengesankan', 'Penjaga warung di perbatasan', 'Penyihir tingkat dewa tapi lupa mantra', 'Naga peliharaan seorang putri', 'Tukang bangunan bersertifikat dewa', 'Vending machine berjiwa', 'Putri yang kabur dari istana', 'Ksatria dengan armor dari kardus'];
const CHEAT = ['bisa teleport asal tidak ada yang melihat', 'tidak pernah kehabisan kuota', 'bisa bicara dengan ayam', 'kebal terhadap spoiler', 'semua serangan musuh berubah jadi pujian', 'bisa rebahan di mana saja tanpa pegal', 'selalu dapat parkir terbaik'];
const AKHIR = ['hidup bahagia membuka kedai nasi goreng', 'jadi presiden para slime', 'menikahi tuan putri/pangeran yang kaya', 'pulang ke dunia asal tapi bawa oleh-oleh naga', 'jadi guru sihir paling malas sedunia', 'malah betah dan tidak mau pulang'];
async function isekai({ sock, msg }) {
  const who = target(msg) || senderJid(msg);
  const id = digits(who);
  return send(
    sock,
    msg,
    `🌀 *ISEKAI!* 🌀\n\n${tag(who)} tertabrak truk-kun dan terbangun di ${sPick(DUNIA, id, 'dunia')}.\n\n🎭 Peran: *${sPick(ISEKAI_ROLE, id, 'role')}*\n🔮 Skill curang: ${sPick(CHEAT, id, 'cheat')}\n🏁 Akhir cerita: ${sPick(AKHIR, id, 'akhir')}\n\n_Berubah tiap hari. Cuma karangan Romabot!_`,
    [who]
  );
}

const commands = { boss, serang, gantung, tebakbendera, kartu, isekai };
commands.raid = boss;
commands.hangman = gantung;
commands.bendera = tebakbendera;
commands.rpg = kartu;

module.exports = { commands, onMessage };
