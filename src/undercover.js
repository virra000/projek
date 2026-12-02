// UNDERCOVER - game tebak penyusup untuk grup (4-12 pemain). Kata rahasia dikirim lewat chat pribadi bot.
//   !uc buat        buka lobi        !uc join / !uc keluar     ikut / batal
//   !uc mulai       (pembuat lobi) bagikan kata rahasia lewat DM
//   !uc vote <no>   pilih siapa yang dicurigai (nomor dari daftar)      !uc hitung  hitung suara sekarang
//   !uc tebak <kata>  khusus Mr. White yang tersingkir: tebak kata warga
//   !uc kata        kirim ulang kata kamu (balas lewat chat PRIBADI bot, kalau DM tidak masuk)
//   !uc status      lihat pemain & giliran      !uc stop   hentikan game (pembuat lobi / owner)
// Peran: Warga (semua dapat kata yang sama), Undercover (kata mirip tapi beda), Mr. White (tanpa kata).
const PAIRS = [
  ['Kopi', 'Teh'], ['Nasi Goreng', 'Mie Goreng'], ['Motor', 'Sepeda'], ['Bakso', 'Soto'], ['Pantai', 'Danau'],
  ['Harimau', 'Singa'], ['Gitar', 'Ukulele'], ['Sepatu', 'Sandal'], ['Pizza', 'Martabak'], ['Hujan', 'Banjir'],
  ['Dokter', 'Perawat'], ['Pesawat', 'Helikopter'], ['Susu', 'Yogurt'], ['Es Krim', 'Es Teler'], ['Kucing', 'Anjing'],
  ['Pensil', 'Pulpen'], ['Kulkas', 'Freezer'], ['Burger', 'Roti Bakar'], ['Sinetron', 'Drakor'], ['Kereta', 'Bus'],
  ['Masjid', 'Gereja'], ['Ojek Online', 'Taksi'], ['Cilok', 'Siomay'], ['Kacamata', 'Lensa Kontak'], ['Jam Tangan', 'Gelang'],
  ['TikTok', 'Reels'], ['Instagram', 'Facebook'], ['Gunung', 'Bukit'], ['Sabun', 'Shampoo'], ['Kasur', 'Sofa'],
  ['Pacar', 'Gebetan'], ['Guru', 'Dosen'], ['Rendang', 'Gulai'], ['Durian', 'Nangka'], ['Mobil', 'Truk'],
  ['Ayam Geprek', 'Ayam Goreng'], ['Mandi', 'Keramas'], ['Kampus', 'Sekolah'], ['Sultan', 'Raja'], ['Hantu', 'Zombie'],
];

const games = new Map(); // chat -> game
const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function me(sock, msg) {
  if (msg.key.fromMe) {
    const id = String((sock.user && sock.user.id) || '').replace(/:\d+@/, '@');
    return { id, alt: '', num: digits(id) };
  }
  const k = msg.key;
  return { id: k.participant || k.remoteJid, alt: k.participantAlt || '', num: digits(k.participantAlt || k.participant || k.remoteJid) };
}
const isPlayer = (p, w) => p.id === w.id || (w.alt && p.alt === w.alt) || p.num === w.num || digits(p.id) === digits(w.id);
const findP = (g, w) => g.players.find((p) => isPlayer(p, w));
const tag = (p) => '@' + digits(p.id);
const mentionsOf = (ps) => ps.map((p) => p.id);
const alive = (g) => g.players.filter((p) => p.alive);
const list = (g, ps) => ps.map((p, i) => `${i + 1}. ${tag(p)}`).join('\n');
const dmTarget = (p) => p.alt || p.id;

function roles(n) {
  if (n <= 5) return { uc: 1, white: 0 };
  if (n <= 8) return { uc: 1, white: 1 };
  return { uc: 2, white: 1 };
}

async function send(sock, chat, g, text, ps) {
  return sock.sendMessage(chat, { text, mentions: mentionsOf(ps || g.players) });
}

function check(g) {
  const bad = alive(g).filter((p) => p.role !== 'warga').length;
  const civ = alive(g).length - bad;
  if (bad === 0) return 'warga';
  if (bad >= civ) return 'penyusup';
  return null;
}

function reveal(g) {
  const roleName = { warga: 'Warga', undercover: 'Undercover', white: 'Mr. White' };
  return g.players.map((p) => `• ${tag(p)} — ${roleName[p.role]}${p.role === 'white' ? '' : ` (${p.word})`}${p.alive ? '' : ' ☠️'}`).join('\n');
}

async function finish(sock, chat, g, winner, extra = '') {
  games.delete(chat);
  const head = winner === 'warga' ? '🎉 *WARGA MENANG!* Semua penyusup berhasil ditemukan.' : winner === 'white' ? '⚪ *MR. WHITE MENANG!* Dia menebak kata warga dengan benar.' : '🕵️ *PENYUSUP MENANG!* Mereka berhasil menyamar sampai akhir.';
  return send(sock, chat, g, `${head}${extra}\n\nKata warga: *${g.civ}* • Kata undercover: *${g.uc}*\n\n${reveal(g)}`);
}

async function tally(sock, chat, g) {
  const al = alive(g);
  const counts = new Map();
  for (const v of Object.values(g.votes)) counts.set(v, (counts.get(v) || 0) + 1);
  g.votes = {};
  if (!counts.size) return send(sock, chat, g, 'Belum ada yang vote. Ketik .uc vote <no>', al);
  const max = Math.max(...counts.values());
  const top = [...counts.entries()].filter(([, c]) => c === max).map(([i]) => i);
  if (top.length > 1) {
    g.round++;
    return send(sock, chat, g, `🤝 Suara seri (${top.map((i) => tag(g.players[i])).join(', ')}) — tidak ada yang tersingkir. Diskusi lagi, lalu vote ulang!\n\n${list(g, al)}`, al);
  }
  const out = g.players[top[0]];
  out.alive = false;
  const roleName = { warga: 'seorang *Warga* 😇', undercover: '*UNDERCOVER* 🕵️', white: '*MR. WHITE* ⚪' }[out.role];
  await send(sock, chat, g, `🗳️ ${tag(out)} tersingkir dengan ${max} suara.\nDia ternyata ${roleName}!`);
  if (out.role === 'white' && g.players.some((p) => p.alive && p.role === 'warga')) {
    g.guess = out;
    return send(sock, chat, g, `⚪ ${tag(out)}, ini kesempatan terakhirmu! Tebak kata warga dengan *.uc tebak <kata>* — kalau benar, kamu MENANG!`, [out]);
  }
  return afterElim(sock, chat, g);
}

async function afterElim(sock, chat, g) {
  const w = check(g);
  if (w) return finish(sock, chat, g, w);
  g.round++;
  const al = alive(g);
  const order = shuffle(al);
  return send(sock, chat, g, `➡️ *Ronde ${g.round}*\nUrutan bicara (1 kalimat petunjuk, jangan sebut kata langsung):\n${order.map((p, i) => `${i + 1}. ${tag(p)}`).join('\n')}\n\nSetelah semua bicara: *.uc vote <no>*\n${list(g, al)}`, al);
}

const HELP = (p) => `🕵️ *UNDERCOVER*\nTebak siapa penyusup di antara kalian!\n\n• ${p}uc buat — buka lobi\n• ${p}uc join / keluar\n• ${p}uc mulai — bagikan kata lewat DM (4-12 pemain)\n• ${p}uc vote <no> • ${p}uc hitung\n• ${p}uc tebak <kata> (Mr. White)\n• ${p}uc kata — kata kamu (di chat pribadi bot)\n• ${p}uc status • ${p}uc stop`;

const commands = {
  undercover: async (ctx) => {
    const { sock, msg, args, reply, cfg, isOwner } = ctx;
    const chat = msg.key.remoteJid;
    const sub = (args[0] || '').toLowerCase();
    const p = cfg.prefix;
    const w = me(sock, msg);

    // kata via chat pribadi
    if (sub === 'kata') {
      const mine = [...games.values()].find((g) => g.started && findP(g, w));
      if (!mine) return reply('Kamu tidak sedang ikut game Undercover yang berjalan.');
      const pl = findP(mine, w);
      return reply(wordText(pl));
    }
    if (!chat.endsWith('@g.us')) return reply('Undercover dimainkan di grup ya. Di chat pribadi hanya bisa pakai ' + p + 'uc kata.');
    let g = games.get(chat);

    if (!sub || sub === 'help' || sub === 'menu') return reply(HELP(p));

    if (sub === 'buat' || sub === 'lobi') {
      if (g) return reply('Sudah ada game di grup ini. ' + (g.started ? 'Ketik ' + p + 'uc status' : 'Ketik ' + p + 'uc join'));
      g = { host: w, players: [{ id: w.id, alt: w.alt, alive: true }], started: false, round: 0, votes: {}, guess: null };
      games.set(chat, g);
      return send(sock, chat, g, `🕵️ *LOBI UNDERCOVER DIBUKA* oleh ${tag(g.players[0])}\nKetik *${p}uc join* untuk ikut (4-12 pemain). Pembuat lobi mulai dengan *${p}uc mulai*.\n\nPastikan kamu sudah pernah chat bot ini supaya DM kata rahasia masuk.`);
    }
    if (!g) return reply(`Belum ada game. Ketik ${p}uc buat`);

    if (sub === 'join') {
      if (g.started) return reply('Game sudah berjalan.');
      if (findP(g, w)) return reply('Kamu sudah ikut.');
      if (g.players.length >= 12) return reply('Lobi penuh (maks 12).');
      g.players.push({ id: w.id, alt: w.alt, alive: true });
      return send(sock, chat, g, `✅ ${tag(g.players[g.players.length - 1])} ikut! (${g.players.length} pemain)\n${list(g, g.players)}`);
    }
    if (sub === 'keluar') {
      if (g.started) return reply('Game sudah berjalan, tidak bisa keluar.');
      const i = g.players.findIndex((x) => isPlayer(x, w));
      if (i < 0) return reply('Kamu tidak ada di lobi.');
      const [gone] = g.players.splice(i, 1);
      if (!g.players.length) { games.delete(chat); return reply('Lobi kosong, ditutup.'); }
      if (isPlayer(gone, g.host)) g.host = { id: g.players[0].id, alt: g.players[0].alt, num: digits(g.players[0].id) };
      return reply(`${tag(gone)} keluar. Sisa ${g.players.length} pemain.`);
    }
    if (sub === 'stop') {
      if (!isOwner && !isPlayer({ id: g.host.id, alt: g.host.alt }, w)) return reply('Hanya pembuat lobi atau owner yang bisa menghentikan.');
      games.delete(chat);
      return reply('🛑 Game Undercover dihentikan.');
    }
    if (sub === 'status') {
      const al = alive(g);
      return send(sock, chat, g, g.started ? `🕵️ *Ronde ${g.round}* — hidup ${al.length}/${g.players.length}\n${list(g, al)}\nVote masuk: ${Object.keys(g.votes).length}/${al.length}` : `Lobi (${g.players.length} pemain):\n${list(g, g.players)}`);
    }
    if (sub === 'mulai') {
      if (g.started) return reply('Sudah dimulai.');
      if (!isPlayer({ id: g.host.id, alt: g.host.alt }, w) && !isOwner) return reply('Hanya pembuat lobi yang bisa memulai.');
      if (g.players.length < 4) return reply('Minimal 4 pemain. Sekarang ' + g.players.length + '.');
      const [a, b] = PAIRS[Math.floor(Math.random() * PAIRS.length)];
      const flip = Math.random() < 0.5;
      g.civ = flip ? a : b; g.uc = flip ? b : a;
      const r = roles(g.players.length);
      const order = shuffle(g.players.map((_, i) => i));
      order.forEach((idx, k) => {
        const pl = g.players[idx];
        pl.role = k < r.uc ? 'undercover' : k < r.uc + r.white ? 'white' : 'warga';
        pl.word = pl.role === 'warga' ? g.civ : pl.role === 'undercover' ? g.uc : '';
      });
      g.started = true; g.round = 0;
      const failed = [];
      for (const pl of g.players) {
        try { await sock.sendMessage(dmTarget(pl), { text: wordText(pl) }); } catch (_) { failed.push(pl); }
      }
      let note = `🕵️ *UNDERCOVER DIMULAI!* ${g.players.length} pemain: ${r.uc} Undercover${r.white ? ', 1 Mr. White' : ''}, sisanya Warga.\nKata rahasia sudah dikirim lewat DM.`;
      if (failed.length) note += `\n\n⚠️ DM gagal ke ${failed.map(tag).join(', ')}. Chat bot ini secara pribadi lalu ketik *${p}uc kata*.`;
      await send(sock, chat, g, note);
      return afterElim(sock, chat, g);
    }
    if (!g.started) return reply('Game belum dimulai.');

    if (sub === 'vote') {
      if (g.guess) return reply('Tunggu Mr. White menebak dulu.');
      const voter = findP(g, w);
      if (!voter || !voter.alive) return reply('Kamu tidak ikut / sudah tersingkir.');
      const al = alive(g);
      const n = parseInt(args[1], 10);
      if (!n || n < 1 || n > al.length) return reply(`Pilih nomor 1-${al.length}:\n${list(g, al)}`);
      const target = al[n - 1];
      if (target === voter) return reply('Tidak bisa vote diri sendiri 😅');
      g.votes[g.players.indexOf(voter)] = g.players.indexOf(target);
      await send(sock, chat, g, `🗳️ ${tag(voter)} memilih ${tag(target)} (${Object.keys(g.votes).length}/${al.length})`, [voter, target]);
      if (Object.keys(g.votes).length >= al.length) {
        const counts = {};
        for (const v of Object.values(g.votes)) counts[v] = (counts[v] || 0) + 1;
        g.votes = Object.fromEntries(Object.entries(g.votes)); // dipakai tally
        return tally(sock, chat, g);
      }
      return;
    }
    if (sub === 'hitung') {
      if (g.guess) return reply('Tunggu Mr. White menebak dulu.');
      if (!isOwner && !isPlayer({ id: g.host.id, alt: g.host.alt }, w)) return reply('Hanya pembuat lobi yang bisa menghitung paksa.');
      return tally(sock, chat, g);
    }
    if (sub === 'tebak') {
      if (!g.guess || !isPlayer(g.guess, w)) return reply('Hanya Mr. White yang baru tersingkir yang bisa menebak.');
      const guess = args.slice(1).join(' ');
      if (!guess) return reply(`Format: ${p}uc tebak <kata>`);
      const white = g.guess; g.guess = null;
      if (norm(guess) === norm(g.civ)) return finish(sock, chat, g, 'white');
      await send(sock, chat, g, `❌ Tebakan "${guess}" salah!`);
      return afterElim(sock, chat, g);
    }
    return reply(HELP(p));
  },
};
commands.uc = commands.undercover;

function wordText(pl) {
  if (pl.role === 'white') return '⚪ *Kamu MR. WHITE!*\nKamu tidak punya kata. Dengarkan petunjuk orang lain dan menyamarlah. Kalau tersingkir, tebak kata warga untuk menang!';
  return `🕵️ *Kata rahasiamu: ${pl.word}*\nBerikan petunjuk 1 kalimat tanpa menyebut kata ini langsung. Ada yang katanya beda... cari penyusupnya!`;
}

module.exports = { commands, _games: games, PAIRS };
