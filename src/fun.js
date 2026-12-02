// Paket seru-seruan: cek khodam, ship, rate, tanya-jawab ramalan, pilih anggota grup,
// truth or dare, dan tic-tac-toe 2 pemain. Murni JavaScript, status game di memori.
const crypto = require('crypto');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const pick = (a, r = Math.random()) => a[Math.floor(r * a.length) % a.length];

// Angka acak 0..1 yang SAMA untuk teks yang sama pada hari yang sama (jadi hasilnya terasa "takdir",
// tidak bisa diulang-ulang sampai bagus). salt membedakan jenis perintah.
function seeded(text, salt) {
  const day = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10); // tanggal WIB
  const h = crypto.createHash('sha256').update(`${salt}|${day}|${String(text).toLowerCase().trim()}`).digest();
  return h.readUInt32BE(0) / 0x100000000;
}

function ctxInfo(msg) {
  const m = msg.message || {};
  const c = m.extendedTextMessage || m.imageMessage || m.videoMessage || {};
  return c.contextInfo || {};
}

// Daftar jid yang disebut (@mention) atau, kalau tidak ada, pengirim pesan yang dibalas.
function targets(msg) {
  const ci = ctxInfo(msg);
  const list = (ci.mentionedJid || []).slice();
  if (!list.length && ci.participant) list.push(ci.participant);
  return list;
}

const tag = (jid) => '@' + digits(jid);
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const nameOf = (msg) => msg.pushName || 'Kamu';
const bar = (pct) => '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));

const KHODAM = [
  ['Kucing Oren Naik Motor', 'Suka ngebut tapi lupa rem'],
  ['Pocong Pakai Wi-Fi', 'Hantunya update, sinyalnya full'],
  ['Naga Rebahan', 'Kuat, tapi hanya kalau sudah makan'],
  ['Kuntilanak Ojol', 'Selalu sampai tepat waktu, mukanya agak bikin kaget'],
  ['Harimau Paket Hemat', 'Garang, tapi kuota cepat habis'],
  ['Tuyul Kripto', 'Rajin nyari cuan, sayangnya selalu beli di pucuk'],
  ['Burung Hantu Begadang', 'Pintar jam 2 pagi, bodoh jam 8 pagi'],
  ['Genderuwo Skincare', 'Kulit glowing, aura tetap seram'],
  ['Kuda Lumping Auto Gas', 'Tidak bisa direm, hanya bisa didoakan'],
  ['Kodok Sultan', 'Kecil tapi dompet tebal'],
  ['Macan Putih Kerja Remote', 'Tangguh, rapat tetap dari kasur'],
  ['Kambing Jantan Berdasi', 'Tampil rapi, suka nyundul masalah'],
  ['Ayam Jago Alarm', 'Bangun paling pagi, tidur paling dulu'],
  ['Siluman Kucing Garong', 'Mencuri hati dan lauk di meja makan'],
  ['Naga Emas Diskon 50%', 'Mewah, tapi hanya muncul pas promo'],
  ['Pocong Anak Kos', 'Loncat-loncat cari colokan'],
  ['Elang Sakti Mode Pesawat', 'Tinggi, tapi susah dihubungi'],
  ['Banteng Ketaton', 'Sabar, tapi sekali marah satu RT tahu'],
  ['Kera Sakti Nugas', 'Cerdas dadakan menjelang deadline'],
  ['Kupu-kupu Galau', 'Cantik, tapi mood-nya berubah tiap 5 menit'],
  ['Buaya Darat Insaf', 'Dulu bahaya, sekarang tinggal mancing'],
  ['Ular Kobra Anti Mager', 'Cepat bergerak, kecuali kalau disuruh olahraga'],
  ['Singa Laut Hemat Listrik', 'Raja segala lampu mati'],
  ['Kakek Sakti Beli Pulsa', 'Tahu semua rahasia, kecuali cara isi saldo']
];

const TRUTH = [
  'Siapa orang terakhir yang kamu stalk di media sosial?',
  'Apa kebohongan terbesar yang pernah kamu bilang ke orang tua?',
  'Siapa mantan yang paling susah dilupakan, dan kenapa?',
  'Apa hal paling memalukan yang pernah terjadi di depan umum?',
  'Kalau harus pilih satu orang di grup ini untuk jadi pasangan, siapa?',
  'Apa kebiasaan anehmu yang tidak ada yang tahu?',
  'Pernah suka sama teman sendiri? Siapa?',
  'Apa isi chat terakhirmu yang tidak berani kamu tunjukkan ke siapa pun?',
  'Apa hal yang paling kamu sesali tahun ini?',
  'Siapa di grup ini yang menurutmu paling misterius?'
];

const DARE = [
  'Kirim voice note menyanyikan lagu apa saja, minimal 10 detik.',
  'Ganti foto profil jadi foto lucu pilihan grup selama 1 jam.',
  'Kirim chat "aku kangen" ke kontak ke-5 di daftar chatmu.',
  'Ketik pesan berikutnya cuma pakai huruf kapital dan emoji selama 5 menit.',
  'Kirim foto selfie dengan ekspresi paling jelek kamu.',
  'Panggil semua orang di grup dengan sebutan "Kak Sultan" selama 10 menit.',
  'Tulis puisi 4 baris tentang nasi goreng, kirim sekarang.',
  'Kirim stiker paling random di galerimu.',
  'Bicara pakai logat daerah pilihan grup di voice note.',
  'Tag orang yang paling sering kamu chat, lalu bilang terima kasih.'
];

const SHIP_COMMENT = [
  [10, 'Mending temenan dulu deh 😅'],
  [30, 'Masih jauh, tapi siapa tahu 🌱'],
  [50, 'Lumayan! Ada peluang 👀'],
  [70, 'Cocok nih, tinggal gas 🔥'],
  [90, 'Wah, jodoh banget! 💘'],
  [101, 'Takdir! Siapkan undangan 💍']
];

// ---------- Perintah ----------
const commands = {
  cekkhodam: async ({ msg, args, sock }) => {
    const jid = msg.key.remoteJid;
    const t = targets(msg);
    const who = args.filter((a) => !a.startsWith('@')).join(' ').trim();
    const key = t.length ? digits(t[0]) : who || digits(senderJid(msg));
    const label = t.length ? tag(t[0]) : who || nameOf(msg);
    const [nama, sifat] = KHODAM[Math.floor(seeded(key, 'khodam') * KHODAM.length)];
    const power = Math.floor(seeded(key, 'power') * 101);
    const text =
      `🔮 *Cek Khodam*\n\nPemilik: ${label}\nKhodam: *${nama}*\nSifat: ${sifat}\n` +
      `Kekuatan: ${bar(power)} ${power}%\n\n_Berlaku hari ini saja, besok bisa ganti._`;
    return sock.sendMessage(jid, { text, mentions: t.slice(0, 1) }, { quoted: msg });
  },

  ship: async ({ msg, args, sock, cfg }) => {
    const jid = msg.key.remoteJid;
    let t = targets(msg);
    let a, b, la, lb;
    const parts = args.filter((x) => !x.startsWith('@')).join(' ').split(/[|&+]|\sdan\s/i).map((x) => x.trim()).filter(Boolean);
    const isGroupChat = String(jid).endsWith('@g.us');
    if (isGroupChat && parts.length < 2) {
      // Di grup: kedua orang SELALU dipilih ACAK oleh Romabot (meski ada @ atau balasan), kecuali pakai !ship nama1 | nama2
      let pool = null;
      try {
        const meta = await sock.groupMetadata(jid);
        const me = digits(sock.user && sock.user.id);
        pool = meta.participants.map((p) => p.id).filter((id) => id && digits(id) !== me);
      } catch (_) {}
      if (!pool || pool.length < 2) {
        return sock.sendMessage(jid, { text: 'Anggota grup tidak cukup untuk di-ship.' }, { quoted: msg });
      }
      const pair2 = pool.sort(() => Math.random() - 0.5).slice(0, 2);
      t = pair2;
      [a, b] = [digits(pair2[0]), digits(pair2[1])];
      [la, lb] = [tag(pair2[0]), tag(pair2[1])];
    } else if (parts.length >= 2) {
      t = [];
      [a, b] = parts;
      [la, lb] = parts;
    } else if (t.length >= 2) {
      [a, b] = [digits(t[0]), digits(t[1])];
      [la, lb] = [tag(t[0]), tag(t[1])];
    } else if (t.length === 1) {
      a = digits(senderJid(msg));
      b = digits(t[0]);
      la = nameOf(msg);
      lb = tag(t[0]);
    } else {
      return sock.sendMessage(jid, { text: `Format: ${cfg.prefix}ship (dua anggota dipilih acak di grup)\natau ${cfg.prefix}ship nama1 | nama2` }, { quoted: msg });
    }
    const pair = [String(a).toLowerCase(), String(b).toLowerCase()].sort().join('+');
    const pct = Math.floor(seeded(pair, 'ship') * 101);
    const comment = SHIP_COMMENT.find(([lim]) => pct < lim)[1];
    const text = `💞 *Cek Kecocokan*\n\n${la} ❤️ ${lb}\n\n${bar(pct)} *${pct}%*\n${comment}`;
    return sock.sendMessage(jid, { text, mentions: t.slice(0, 2) }, { quoted: msg });
  },

  rate: async ({ msg, args, reply, cfg }) => {
    const what = args.join(' ').trim();
    if (!what) return reply(`Format: ${cfg.prefix}rate <apa saja>\nContoh: ${cfg.prefix}rate ketampananku`);
    const pct = Math.floor(seeded(what + digits(senderJid(msg)), 'rate') * 101);
    const note = pct > 85 ? 'Luar biasa! 🏆' : pct > 60 ? 'Bagus 👍' : pct > 35 ? 'Biasa saja 😐' : 'Perlu usaha lebih 😬';
    return reply(`⭐ *Rating ${what}*\n${bar(pct)} *${pct}/100*\n${note}`);
  },

  apakah: async ({ msg, args, reply, cfg }) => {
    const q = args.join(' ').trim();
    if (!q) return reply(`Format: ${cfg.prefix}apakah <pertanyaan>\nContoh: ${cfg.prefix}apakah aku bakal kaya?`);
    const a = pick(['Ya, pasti! ✅', 'Tidak. ❌', 'Mungkin saja 🤔', 'Kayaknya iya 👀', 'Kayaknya enggak 😬', 'Tanya lagi nanti 🔮', 'Seratus persen iya 💯', 'Jangan berharap terlalu banyak 😅']);
    return reply(`❓ ${q}\n\n🎱 ${a}`);
  },

  kapankah: async ({ msg, args, reply, cfg }) => {
    const q = args.join(' ').trim();
    if (!q) return reply(`Format: ${cfg.prefix}kapankah <pertanyaan>\nContoh: ${cfg.prefix}kapankah aku nikah?`);
    const n = 1 + Math.floor(Math.random() * 30);
    const unit = pick(['hari', 'minggu', 'bulan', 'tahun', 'abad']);
    const extra = pick(['Siapkan diri ya.', 'Jangan lupa berdoa.', 'Sabar, ya.', 'Itu kalau tidak ditunda.']);
    return reply(`⏳ ${q}\n\nJawabannya: *${n} ${unit} lagi*. ${extra}`);
  },

  siapa: async ({ msg, args, sock, cfg }) => {
    const jid = msg.key.remoteJid;
    if (!jid.endsWith('@g.us')) return sock.sendMessage(jid, { text: 'Perintah ini hanya untuk grup.' }, { quoted: msg });
    const q = args.join(' ').trim();
    if (!q) return sock.sendMessage(jid, { text: `Format: ${cfg.prefix}siapa <pertanyaan>\nContoh: ${cfg.prefix}siapa yang paling ganteng?` }, { quoted: msg });
    const meta = await sock.groupMetadata(jid);
    const p = pick(meta.participants);
    return sock.sendMessage(
      jid,
      { text: `👀 Siapa ${q}\n\nJawabannya: ${tag(p.id)} 🎯`, mentions: [p.id] },
      { quoted: msg }
    );
  },

  truth: async ({ reply }) => reply(`🫣 *Truth*\n${pick(TRUTH)}`),
  dare: async ({ reply }) => reply(`😈 *Dare*\n${pick(DARE)}`),

  // Tic-tac-toe 2 pemain
  ttt: async (ctx) => startTtt(ctx),
  tictactoe: async (ctx) => startTtt(ctx)
};

// ---------- Tic-tac-toe ----------
const TTL = 15 * 60 * 1000;
const boards = new Map(); // chat id -> {ids:{X:Set,O:Set}, jid:{X,O}, cells, turn, at}

require('./persist').register('ttt', {
  dump: () => ({ boards }),
  load: (d) => { for (const [k, v] of d.boards || []) boards.set(k, v); },
});
const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

function draw(cells) {
  const e = { X: '❌', O: '⭕' };
  const n = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
  const c = cells.map((v, i) => e[v] || n[i]);
  return `${c[0]}${c[1]}${c[2]}\n${c[3]}${c[4]}${c[5]}\n${c[6]}${c[7]}${c[8]}`;
}
const winner = (cells) => {
  for (const [a, b, c] of LINES) if (cells[a] && cells[a] === cells[b] && cells[a] === cells[c]) return cells[a];
  return cells.every(Boolean) ? 'seri' : null;
};

// Kumpulkan semua bentuk ID (nomor / @lid) milik satu anggota grup, supaya cocok apa pun yang dipakai WhatsApp.
async function idsOf(sock, groupJid, jid) {
  const set = new Set([digits(jid)]);
  try {
    const meta = await sock.groupMetadata(groupJid);
    const me = digits(jid);
    const p = meta.participants.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).includes(me));
    if (p) [p.id, p.lid, p.phoneNumber].filter(Boolean).forEach((x) => set.add(digits(x)));
  } catch (_) {}
  return set;
}

async function startTtt({ msg, sock, reply, cfg, args }) {
  const jid = msg.key.remoteJid;
  if (!jid.endsWith('@g.us')) return reply('Tic-tac-toe dimainkan di grup (butuh 2 orang).');
  const cur = boards.get(jid);
  if (cur && Date.now() - cur.at < TTL) {
    if (args[0] && /^(stop|selesai|nyerah)$/i.test(args[0])) {
      boards.delete(jid);
      return reply('Permainan dihentikan.');
    }
    return reply(`Masih ada permainan berjalan di grup ini. Ketik ${cfg.prefix}ttt stop untuk menghentikan.`);
  }
  const t = targets(msg);
  if (!t.length) return reply(`Format: ${cfg.prefix}ttt @lawan (atau balas pesan lawanmu dengan ${cfg.prefix}ttt)`);
  const x = senderJid(msg);
  const o = t[0];
  const xs = await idsOf(sock, jid, x);
  const os = await idsOf(sock, jid, o);
  if ([...os].some((d) => xs.has(d))) return reply('Tidak bisa main lawan diri sendiri 😄');
  const g = { ids: { X: xs, O: os }, jid: { X: x, O: o }, cells: Array(9).fill(null), turn: 'X', at: Date.now() };
  boards.set(jid, g);
  return sock.sendMessage(
    jid,
    {
      text: `🎮 *Tic-Tac-Toe*\n${tag(x)} ❌  vs  ${tag(o)} ⭕\n\n${draw(g.cells)}\n\nGiliran ${tag(x)} ❌. Ketik angka 1-9 untuk memilih kotak.`,
      mentions: [x, o]
    },
    { quoted: msg }
  );
}

// Dipanggil handler untuk pesan non-perintah: langkah permainan berupa angka 1-9.
async function onMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  const g = boards.get(jid);
  if (!g) return false;
  if (Date.now() - g.at > TTL) {
    boards.delete(jid);
    return false;
  }
  if (!/^[1-9]$/.test(text.trim())) return false;
  const me = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
  if (!me.some((d) => g.ids[g.turn].has(d))) return false; // bukan giliran orang ini
  const i = Number(text.trim()) - 1;
  if (g.cells[i]) {
    await sock.sendMessage(jid, { text: 'Kotak itu sudah terisi, pilih yang lain.' }, { quoted: msg });
    return true;
  }
  g.cells[i] = g.turn;
  g.at = Date.now();
  const w = winner(g.cells);
  if (w) {
    boards.delete(jid);
    const body =
      w === 'seri'
        ? 'Hasilnya *SERI* 🤝'
        : `🏆 *${tag(g.jid[w])}* ${w === 'X' ? '❌' : '⭕'} menang!`;
    await sock.sendMessage(jid, { text: `${draw(g.cells)}\n\n${body}`, mentions: [g.jid.X, g.jid.O] }, { quoted: msg });
    return true;
  }
  g.turn = g.turn === 'X' ? 'O' : 'X';
  await sock.sendMessage(
    jid,
    { text: `${draw(g.cells)}\n\nGiliran ${tag(g.jid[g.turn])} ${g.turn === 'X' ? '❌' : '⭕'}`, mentions: [g.jid[g.turn]] },
    { quoted: msg }
  );
  return true;
}

module.exports = { commands, onMessage, _test: { winner, seeded } };
