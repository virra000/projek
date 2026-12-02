// Game seru-seruan. Murni JavaScript, status game disimpan di memori (hilang kalau bot restart).
const TTL = 10 * 60 * 1000; // game dianggap kadaluarsa setelah 10 menit
const games = new Map(); // chat id -> { type, ... , at }

require('./persist').register('games', {
  dump: () => ({ games }),
  load: (d) => { for (const [k, v] of d.games || []) games.set(k, v); },
});

const rnd = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rnd(a.length)];

function active(jid) {
  const g = games.get(jid);
  if (!g) return null;
  if (Date.now() - g.at > TTL) {
    games.delete(jid);
    return null;
  }
  return g;
}

const commands = {
  // Suit: batu gunting kertas lawan bot
  suit: async ({ args, reply, cfg }) => {
    const opts = { batu: '🪨', gunting: '✂️', kertas: '📄' };
    const me = (args[0] || '').toLowerCase();
    if (!opts[me]) return reply(`Format: ${cfg.prefix}suit batu|gunting|kertas`);
    const bot = pick(Object.keys(opts));
    const win = { batu: 'gunting', gunting: 'kertas', kertas: 'batu' };
    const hasil = me === bot ? 'Seri!' : win[me] === bot ? 'Kamu menang! 🎉' : 'Kamu kalah, bot menang 😎';
    return reply(`Kamu: ${opts[me]} ${me}\nBot: ${opts[bot]} ${bot}\n\n${hasil}`);
  },

  koin: async ({ reply }) => reply(`Koin dilempar... *${Math.random() < 0.5 ? 'GAMBAR' : 'ANGKA'}*`),

  slot: async ({ reply }) => {
    const s = ['🍒', '🍋', '🍇', '🔔', '⭐', '7️⃣'];
    const r = [pick(s), pick(s), pick(s)];
    const menang = r[0] === r[1] && r[1] === r[2];
    const dua = !menang && (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]);
    return reply(`🎰 ${r.join(' | ')}\n\n${menang ? 'JACKPOT! 🎉' : dua ? 'Hampir! Dua sama.' : 'Belum beruntung, coba lagi.'}`);
  },

  // Tebak angka 1-100, maksimal 8 tebakan
  tebakangka: async ({ msg, reply, cfg }) => {
    games.set(msg.key.remoteJid, { type: 'angka', n: 1 + rnd(100), left: 8, at: Date.now() });
    return reply(`🔢 Aku memikirkan angka 1-100. Kamu punya 8 kesempatan.\nTebak dengan: ${cfg.prefix}tebak <angka>`);
  },

  tebak: async ({ msg, args, reply, cfg }) => {
    const g = active(msg.key.remoteJid);
    if (!g || g.type !== 'angka') return reply(`Belum ada game. Mulai dengan ${cfg.prefix}tebakangka`);
    const t = parseInt(args[0], 10);
    if (!Number.isInteger(t)) return reply(`Format: ${cfg.prefix}tebak <angka>`);
    g.at = Date.now();
    if (t === g.n) {
      games.delete(msg.key.remoteJid);
      return reply(`✅ Benar! Angkanya ${g.n}. Hebat!`);
    }
    g.left--;
    if (g.left <= 0) {
      games.delete(msg.key.remoteJid);
      return reply(`❌ Kesempatan habis. Angkanya adalah ${g.n}.`);
    }
    return reply(`${t < g.n ? 'Terlalu kecil ⬆️' : 'Terlalu besar ⬇️'}. Sisa kesempatan: ${g.left}`);
  },

  // Kuis matematika singkat
  math: async ({ msg, reply, cfg }) => {
    const a = 2 + rnd(30);
    const b = 2 + rnd(30);
    const op = pick(['+', '-', 'x']);
    const ans = op === '+' ? a + b : op === '-' ? a - b : a * b;
    games.set(msg.key.remoteJid, { type: 'math', ans, at: Date.now() });
    return reply(`🧮 Berapa ${a} ${op} ${b} ?\nJawab dengan: ${cfg.prefix}jawab <angka>`);
  },

  jawab: async ({ msg, args, reply, cfg }) => {
    const g = active(msg.key.remoteJid);
    if (!g || g.type !== 'math') return reply(`Belum ada soal. Mulai dengan ${cfg.prefix}math`);
    const t = parseInt(args[0], 10);
    if (!Number.isInteger(t)) return reply(`Format: ${cfg.prefix}jawab <angka>`);
    if (t === g.ans) {
      games.delete(msg.key.remoteJid);
      return reply('✅ Benar! Pintar 👏');
    }
    return reply('❌ Salah, coba lagi.');
  },
};

module.exports = { commands };
