// Tebak-tebakan tambahan (34 jenis, ±1000 soal) dari Romabot2026. Murni JavaScript, aman untuk nodejs-mobile / Android.
// Mesinnya memakai kuis di quiz.js: jawab dengan mengetik biasa di chat, XP & level ikut bertambah,
// !hint memberi pola jawaban (XP jadi setengah), !nyerah mengakhiri kuis. Bank soal ada di tebak-data*.js.
const quiz = require('./quiz');
const DATA = require('./tebak-data');

const lastPick = {};

function pickItem(cmd, items) {
  let i = Math.floor(Math.random() * items.length);
  if (items.length > 1 && i === lastPick[cmd]) i = (i + 1) % items.length;
  lastPick[cmd] = i;
  return items[i];
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();

// Aturan cocok: jawaban pendek (<=3 huruf) harus persis sama; satu kata boleh hampir sama;
// beberapa kata: semua kata jawaban harus ada di jawaban pengirim (urutan bebas, "lumba-lumba" = "lumba lumba").
function matcher(answer) {
  const ca = norm(String(answer).replace(/-/g, ' '));
  const caWords = ca.split(' ').filter(Boolean);
  return (text) => {
    const ua = norm(String(text).replace(/-/g, ' '));
    if (!ua) return false;
    if (ca.length <= 3) return ua === ca;
    if (ua === ca) return true;
    const uaWords = ua.split(' ').filter(Boolean);
    if (caWords.length === 1) return uaWords.length === 1 && ua.includes(ca) && ca.length >= ua.length * 0.8;
    return caWords.every((w) => uaWords.includes(w));
  };
}

quiz.registerMatcher('tebak', matcher);

const fill = (line, item) => line.replace(/\{(\w+)\}/g, (_, k) => (item[k] === undefined ? '' : String(item[k])));

function startGame(cmd) {
  const g = DATA[cmd];
  return async (ctx) => {
    const item = pickItem(cmd, g.items);
    const answer = String(item[g.ans]);
    const body = g.lines.map((l) => fill(l, item)).join('\n');
    const text =
      `${g.emoji} *${g.title.toUpperCase()}*\n\n${body}\n\n${g.ask}\n` +
      `Ketik jawabanmu langsung di chat. Waktu ${g.time} detik.\nBantuan: ${ctx.cfg.prefix}hint`;
    return quiz.startCustom(ctx, {
      title: g.title,
      text,
      display: answer,
      match: matcher(answer),
      matchSpec: ['tebak', answer],
      hintText: g.hintField ? item[g.hintField] : undefined,
      timeoutMs: g.time * 1000,
      reward: g.time >= 60 ? 25 : g.time >= 45 ? 20 : 15,
    });
  };
}

const commands = {};
for (const cmd of Object.keys(DATA)) commands[cmd] = startGame(cmd);

// Nama lama dari Romabot2026 dan singkatan, supaya kebiasaan lama tetap jalan
const ALIAS = {
  tebaksport: 'tebakolahraga', tebakprovince: 'tebakprovinsi', tebakng: 'tebaknegara',
  tebakgames: 'tebakgame', tebakangka2: 'tebakangkalogika', tebakmasak: 'tebakmasakan',
};
for (const [a, c] of Object.entries(ALIAS)) commands[a] = commands[c];

// Daftar semua jenis tebak-tebakan
commands.menutebak = async ({ reply, cfg }) => {
  const p = cfg.prefix;
  const keys = Object.keys(DATA);
  return reply(
    `╭──「 🧩 *TEBAK-TEBAKAN* 」\n` +
      `│ ${keys.length} jenis. Jawab dengan mengetik langsung di chat.\n` +
      `│ ${p}hint = bantuan, ${p}nyerah = menyerah\n` +
      `╰──────────────\n\n` +
      keys.map((c) => `▸ *${p}${c}*\n   ${DATA[c].title}${DATA[c].ask ? ': ' + DATA[c].ask : ''}`).join('\n') +
      `\n\n🏆 Kuis lain: ${p}trivia, ${p}scramble, ${p}tebakemoji, ${p}tekateki, ${p}tebakangka\n📖 Kembali ke ${p}menu`
  );
};
commands.tebakmenu = commands.menutebak;

module.exports = { commands, matcher };
