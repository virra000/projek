// Permainan grup untuk BANYAK ORANG sekaligus (murni JavaScript, state di memori, hilang saat bot restart):
//   !sambungkata [stop]   sambung kata: huruf awal = huruf akhir kata sebelumnya, siapa saja boleh ikut
//   !bom                  bom berantai: oper bom ke teman sebelum meledak (!oper @orang)
//   !oper @orang          oper bom ke orang lain (hanya pemegang bom)
//   !bedaemoji            temukan emoji yang beda di antara puluhan emoji, pertama yang benar menang XP
const quiz = require('./quiz');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');

function targets(msg) {
  const m = msg.message || {};
  const c = (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
  const list = (c.mentionedJid || []).slice();
  if (!list.length && c.participant) list.push(c.participant);
  return list;
}
async function members(sock, msg) {
  try {
    const meta = await sock.groupMetadata(msg.key.remoteJid);
    const me = digits(sock.user && sock.user.id);
    return meta.participants.map((p) => p.id).filter((id) => id && digits(id) !== me);
  } catch (_) {
    return null;
  }
}
const send = (sock, jid, text, mentions, quoted) =>
  sock.sendMessage(jid, mentions && mentions.length ? { text, mentions } : { text }, quoted ? { quoted } : undefined).catch(() => {});
const onlyGroup = (sock, msg) => send(sock, msg.key.remoteJid, '👥 Permainan ini cuma seru kalau dimainkan ramai-ramai di grup!', null, msg);
const same = (a, b) => digits(a) === digits(b);

// ================= Sambung kata =================
const SK_IDLE_MS = 45000;
const SK_MIN = 3;
const SK_MAX = 20;
const START_WORDS = ['rumah', 'bintang', 'kucing', 'sekolah', 'pelangi', 'makanan', 'kopi', 'bunga', 'cerita', 'gunung', 'sepatu', 'jendela', 'senja', 'bulan', 'pantai', 'layangan'];
const sk = new Map(); // jid -> state

function skBoard(g) {
  const rows = [...g.scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (!rows.length) return { text: '_Belum ada yang mencetak poin._', mentions: [] };
  const medal = ['🥇', '🥈', '🥉'];
  return { text: rows.map(([j, p], i) => `${medal[i] || `${i + 1}.`} ${tag(j)} — ${p} kata`).join('\n'), mentions: rows.map((r) => r[0]) };
}

function skEnd(sock, jid, why) {
  const g = sk.get(jid);
  if (!g) return;
  clearTimeout(g.timer);
  sk.delete(jid);
  const b = skBoard(g);
  send(sock, jid, `🏁 *SAMBUNG KATA SELESAI* (${why})\n\nTotal kata: ${g.used.size}\n\n${b.text}\n\n_Main lagi: !sambungkata_`, b.mentions);
}

function skArm(sock, jid) {
  const g = sk.get(jid);
  if (!g) return;
  clearTimeout(g.timer);
  g.exp = Date.now() + SK_IDLE_MS;
  g.timer = setTimeout(() => skEnd(require('./persist').sock() || sock, jid, 'tidak ada yang melanjutkan'), SK_IDLE_MS);
  if (g.timer.unref) g.timer.unref();
}

// Setelah bot (re)connect, jam sepi dimulai ulang supaya permainan lanjut.
require('./persist').register('sambungkata', {
  dump: () => ({ sk }),
  load: (d) => { for (const [k, v] of d.sk || []) sk.set(k, v); },
  resume: (sock) => {
    for (const [jid, g] of [...sk]) {
      if (Date.now() - (g.exp || 0) > 3600 * 1000) sk.delete(jid);
      else skArm(sock, jid);
    }
  },
});

async function sambungkata({ sock, msg, args, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  if (/^(stop|selesai|berhenti)$/i.test(args[0] || '')) {
    if (!sk.has(jid)) return send(sock, jid, 'Tidak ada permainan sambung kata yang berjalan.', null, msg);
    return skEnd(sock, jid, 'dihentikan');
  }
  if (sk.has(jid)) {
    const g = sk.get(jid);
    return send(sock, jid, `🔤 Sambung kata sedang berjalan!\nKata terakhir: *${g.last}* → lanjutkan dengan huruf *${g.last.slice(-1).toUpperCase()}*`, null, msg);
  }
  const first = pick(START_WORDS);
  const g = { last: first, used: new Set([first]), scores: new Map(), lastBy: null, count: 0, timer: null };
  sk.set(jid, g);
  skArm(sock, jid);
  return send(
    sock,
    jid,
    `🔤 *SAMBUNG KATA* (semua boleh ikut!)\n\nAturan:\n• Ketik *satu kata* yang diawali huruf terakhir kata sebelumnya\n• Minimal ${SK_MIN} huruf, tidak boleh kata yang sudah dipakai\n• Tidak boleh dua kali berturut-turut oleh orang yang sama\n• Berhenti sendiri kalau ${SK_IDLE_MS / 1000} detik tidak ada yang lanjut\n\nKata pertama: *${first.toUpperCase()}*\nLanjutkan dengan huruf *${first.slice(-1).toUpperCase()}*!\n\n_Hentikan: ${cfg.prefix}sambungkata stop_`,
    null,
    msg
  );
}

// Dipanggil handler untuk pesan non-perintah. true = pesan dipakai permainan.
async function onMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid || '';
  const g = sk.get(jid);
  if (!g) return false;
  const w = String(text || '').trim().toLowerCase();
  if (!/^[a-z]+$/.test(w) || w.length > SK_MAX) return false; // obrolan biasa, abaikan
  if (w[0] !== g.last.slice(-1)) return false;
  const who = senderJid(msg);
  const react = (emoji) => sock.sendMessage(jid, { react: { text: emoji, key: msg.key } }).catch(() => {});
  if (w.length < SK_MIN) { await react('❌'); return true; }
  if (g.lastBy && same(g.lastBy, who)) { await react('⏳'); return true; }
  if (g.used.has(w)) { await react('♻️'); return true; }
  g.used.add(w);
  g.last = w;
  g.lastBy = who;
  g.count++;
  g.scores.set(who, (g.scores.get(who) || 0) + 1);
  skArm(sock, jid);
  await react('✅');
  if (g.count % 8 === 0) {
    const b = skBoard(g);
    await send(sock, jid, `📊 *Skor sementara* (${g.count} kata)\n\n${b.text}\n\nLanjutkan dengan huruf *${w.slice(-1).toUpperCase()}*`, b.mentions);
  }
  return true;
}

// ================= Bom berantai =================
const bombs = new Map(); // jid -> {holder, timer, warn}
const HUKUM = [
  'kirim stiker paling aneh yang kamu punya 🤪',
  'ketik "aku si paling receh" di grup 3 kali 😆',
  'puji orang di atas pesanmu dengan tulus 💐',
  'ganti status WA jadi "Korban Bom Romabot" selama 1 jam 💣',
  'kirim voice note ketawa 5 detik 😂',
  'traktir es teh virtual untuk seluruh grup 🧋',
];

function defuse(jid) {
  const b = bombs.get(jid);
  if (!b) return;
  clearTimeout(b.timer);
  clearTimeout(b.warn);
  bombs.delete(jid);
}

function bombArm(sock, jid, b, fuse) {
  clearTimeout(b.timer);
  clearTimeout(b.warn);
  b.endAt = Date.now() + fuse;
  const live = () => require('./persist').sock() || sock;
  b.warn = setTimeout(() => send(live(), jid, `🔥 *Sumbu hampir habis!* Bom ada di ${tag(b.holder)}!`, [b.holder]), Math.max(5000, fuse - 10000));
  b.timer = setTimeout(() => {
    const h = b.holder;
    defuse(jid);
    send(live(), jid, `💥 *DUAARR!* Bom meledak di tangan ${tag(h)}!\n\nHukuman: *${pick(HUKUM)}*\n\n_Main lagi: !bom_`, [h]);
  }, fuse);
  if (b.warn.unref) b.warn.unref();
  if (b.timer.unref) b.timer.unref();
}

// Bom yang masih menyala saat bot putus tetap lanjut; sumbunya minimal 15 detik lagi setelah bot kembali.
require('./persist').register('bom', {
  dump: () => ({ bombs }),
  load: (d) => { for (const [k, v] of d.bombs || []) bombs.set(k, v); },
  resume: (sock) => {
    for (const [jid, b] of [...bombs]) {
      if (Date.now() - (b.endAt || 0) > 30 * 60 * 1000) { bombs.delete(jid); continue; }
      bombArm(sock, jid, b, Math.max((b.endAt || 0) - Date.now(), 15000));
      send(sock, jid, `💣 Bot sudah kembali! Bom masih menyala di tangan ${tag(b.holder)}!`, [b.holder]);
    }
  },
});

async function bom({ sock, msg, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  if (bombs.has(jid)) {
    const b = bombs.get(jid);
    return send(sock, jid, `💣 Bom masih aktif di tangan ${tag(b.holder)}!\nCepat oper: *${cfg.prefix}oper @orang*`, [b.holder], msg);
  }
  const m = await members(sock, msg);
  if (!m || m.length < 3) return send(sock, jid, 'Minimal 3 anggota grup supaya bom bisa dioper.', null, msg);
  const holder = pick(m);
  const fuse = rnd(35, 70) * 1000;
  const b = { holder, timer: null, warn: null };
  bombs.set(jid, b);
  bombArm(sock, jid, b, fuse);
  return send(sock, jid, `💣 *BOM BERANTAI*\n\nBom jatuh ke tangan ${tag(holder)}!\nOper ke orang lain sebelum meledak:\n*${cfg.prefix}oper @orang* (atau balas pesannya)\n\n_Sumbunya rahasia... bisa meledak kapan saja 😈_`, [holder]);
}

async function oper({ sock, msg, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  const b = bombs.get(jid);
  if (!b) return send(sock, jid, `Tidak ada bom yang aktif. Mulai dengan ${cfg.prefix}bom`, null, msg);
  const me = senderJid(msg);
  if (!same(b.holder, me)) return send(sock, jid, `Bukan kamu pemegang bomnya! Bom ada di ${tag(b.holder)} 😅`, [b.holder], msg);
  const t = targets(msg)[0];
  if (!t) return send(sock, jid, `Format: ${cfg.prefix}oper @orang (atau balas pesannya)`, null, msg);
  if (same(t, me)) return send(sock, jid, 'Mengoper ke diri sendiri? Tidak bisa, bomnya tetap di tanganmu 😈', null, msg);
  if (same(t, sock.user && sock.user.id)) return send(sock, jid, 'Aku kebal bom! Oper ke manusia ya 🤖', null, msg);
  const m = await members(sock, msg);
  if (m && !m.some((x) => same(x, t))) return send(sock, jid, 'Orang itu tidak ada di grup ini.', null, msg);
  b.holder = t;
  return send(sock, jid, `💣 ${tag(me)} ➜ ${tag(t)}\n_Tik... tik... tik..._`, [me, t]);
}

// ================= Beda emoji =================
const PAIRS = [['🍎', '🍏'], ['😀', '😃'], ['🐶', '🐕'], ['🌕', '🌝'], ['🔵', '🟦'], ['⭐', '🌟'], ['🍊', '🟠'], ['😡', '😠'], ['🐱', '🐈'], ['❤️', '🧡'], ['🌹', '🌺'], ['😂', '🤣'], ['🔴', '🟥'], ['🍋', '🟡']];
const posMatcher = (want) => (text) => {
  const m = String(text).trim().match(/^(\d)\s*[,.\s-]\s*(\d)$/);
  return !!m && `${m[1]},${m[2]}` === want;
};
quiz.registerMatcher('pos', posMatcher);

async function bedaemoji(ctx) {
  const [base, odd] = pick(PAIRS);
  const N = 5;
  const r = rnd(1, N);
  const c = rnd(1, N);
  const rows = [];
  for (let i = 1; i <= N; i++) {
    let line = `${i}  `;
    for (let j = 1; j <= N; j++) line += i === r && j === c ? odd : base;
    rows.push(line);
  }
  const want = `${r},${c}`;
  return quiz.startCustom(ctx, {
    title: 'beda emoji',
    text: `👀 *BEDA EMOJI*\n\nAda SATU emoji yang beda. Kirim posisinya: *baris,kolom*\n(contoh: 2,4)\n\n   1 2 3 4 5\n${rows.join('\n')}\n\nYang pertama benar menang! Waktu 30 detik.`,
    display: want,
    match: posMatcher(want),
    matchSpec: ['pos', want],
    hintText: `Barisnya angka ${r}.`,
    timeoutMs: 30000,
    reward: 10,
  });
}

const commands = { sambungkata, bom, oper, bedaemoji };
commands.sk = sambungkata;
commands.bomb = bom;
commands.kasih = oper;
commands.bedaemoji = bedaemoji;
commands.emojibeda = bedaemoji;

module.exports = { commands, onMessage };
