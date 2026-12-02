// Seru-seruan grup Romabot (murni JavaScript, tanpa data tersimpan, semua cuma buat lucu-lucuan):
//   !comblang            : Romabot menjodohkan dua anggota grup secara acak + persen kecocokan
//   !juara <topik>      : peringkat 5 anggota paling ... (contoh: !juara paling sabar, alias: !ranking)
//   !botol               : putar botol, satu anggota kena tantangan untuk anggota lain
//   !roast [@orang]      : ledekan ringan yang lucu (tanpa SARA, tanpa fisik)
//   !puji [@orang]       : pujian bikin senyum
//   !gombal [@orang]     : rayuan gombal receh
//   !sultan              : sultan grup hari ini (dan si paling tipis dompetnya)
//   !lempar @orang       : lempar benda random ke seseorang
//   !cek <sifat> [@orang]: cek persen sifat (bucin, jomblo, ngaret, ...), hasil tetap seharian
//   !duel @orang         : adu nasib dua orang, Romabot jadi komentator
//   !spill               : Romabot "membocorkan" rahasia ringan (fiktif) seorang anggota
//   !wyr                 : would you rather, dua pilihan buat diperdebatkan satu grup
//   !tarot               : kartu tarot harian, ramalan ringan dan lucu
//   !kilat               : lomba kilat, siapa pertama mengetik kodenya menang XP
//   !fakta               : fakta unik random
const crypto = require('crypto');
const quiz = require('./quiz');
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ctxInfo(msg) {
  const m = msg.message || {};
  const c = m.extendedTextMessage || m.imageMessage || m.videoMessage || {};
  return c.contextInfo || {};
}

// Orang yang di-@ atau, kalau tidak ada, pengirim pesan yang dibalas.
function targets(msg) {
  const ci = ctxInfo(msg);
  const list = (ci.mentionedJid || []).slice();
  if (!list.length && ci.participant) list.push(ci.participant);
  return list;
}

const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');

// Anggota grup (tanpa bot sendiri). Mengembalikan null kalau bukan di grup / gagal.
async function members(sock, msg) {
  if (!isGroup(msg)) return null;
  try {
    const meta = await sock.groupMetadata(msg.key.remoteJid);
    const me = digits(sock.user && sock.user.id);
    return meta.participants.map((p) => p.id).filter((id) => id && digits(id) !== me);
  } catch (_) {
    return null;
  }
}

const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });

const onlyGroup = (sock, msg) => send(sock, msg, '👥 Fitur ini cuma seru kalau dimainkan di grup. Ajak Romabot ke grupmu, ya!');

function shuffle(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

// Target: orang yang di-@/dibalas, kalau tidak ada pakai pengirim sendiri.
function whoOrSelf(msg) {
  const t = targets(msg);
  return t.length ? t[0] : senderJid(msg);
}

// ---------- !comblang ----------
const COMBLANG = [
  [90, 'Jodoh dari sananya! Tinggal cari tanggal baik 💍'],
  [70, 'Cocok banget, jangan disia-siakan 💘'],
  [50, 'Lumayan nih, coba PDKT dulu 😉'],
  [30, 'Perlu usaha ekstra, tapi bukan mustahil 🌱'],
  [0, 'Mending temenan dulu aja, ya 🫶'],
];

async function comblang({ sock, msg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  if (m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk dicomblangin.');
  const [a, b] = shuffle(m);
  const pct = Math.floor(Math.random() * 101);
  const verdict = COMBLANG.find(([min]) => pct >= min)[1];
  const heart = '❤️'.repeat(Math.max(1, Math.round(pct / 20)));
  return send(
    sock,
    msg,
    `💌 *COMBLANG ROMABOT*\n\nHari ini Romabot menjodohkan:\n${tag(a)}  💞  ${tag(b)}\n\nKecocokan: *${pct}%* ${heart}\n${verdict}\n\n_Hasil acak, jangan baper ya!_`,
    [a, b]
  );
}

// ---------- !juara ----------
const MEDALS = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];

async function juara({ sock, msg, args, cfg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  const topic = args.join(' ').trim().slice(0, 60);
  if (!topic) {
    return send(sock, msg, `🏆 Format: ${cfg.prefix}juara <topik>\nContoh: ${cfg.prefix}juara paling sabar\n${cfg.prefix}juara yang sering ngilang`);
  }
  if (m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk dibuat juara.');
  const picked = shuffle(m).slice(0, Math.min(5, m.length));
  const lines = picked.map((j, i) => `${MEDALS[i]} ${tag(j)}`);
  return send(sock, msg, `🏆 *TOP ${picked.length} ${topic.toUpperCase()}*\n\n${lines.join('\n')}\n\n_Ini murni keputusan Romabot, tidak bisa diganggu gugat 😎_`, picked);
}

// ---------- !botol ----------
const TANTANGAN = [
  'kirim voice note bilang "aku sayang kamu" ke grup 🎙️',
  'ganti nama WhatsApp jadi "Budak Romabot" selama 1 jam 🏷️',
  'ceritakan kejadian paling memalukan dalam hidupmu 🙈',
  'kirim foto terakhir di galeri (yang aman, ya!) 🖼️',
  'puji semua anggota yang sedang online, satu-satu 💐',
  'nyanyi satu bait lagu pilihan grup lewat voice note 🎤',
  'pasang foto profil lucu pilihan grup selama 1 jam 🤡',
  'tulis puisi cinta untuk Romabot, minimal 4 baris 📝',
  'chat gebetan/teman lama dengan "kangen deh" (screenshot buktinya) 😳',
  'jawab jujur: siapa anggota grup yang paling kamu kagumi? 👀',
];

async function botol({ sock, msg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  if (m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk main putar botol.');
  const [a, b] = shuffle(m);
  await send(sock, msg, '🍾 Romabot memutar botol... *wuuuss wuuuss wuuuss*');
  await sleep(2500);
  return send(sock, msg, `🍾 Botol berhenti!\n\n${tag(a)} kena tantangan dari ${tag(b)}:\n\n👉 *${pick(TANTANGAN)}*\n\n_Berani nolak? Yang kabur wajib traktir es teh 🧋_`, [a, b]);
}

// ---------- !roast ----------
const ROAST = [
  'janji "5 menit lagi" tapi 5 menitnya versi pindah galaksi 🚀',
  'baca chat cuma sekilas, balasnya nunggu bulan purnama 🌕',
  'ngakunya sibuk, tapi online terus di jam yang sama tiap hari 👀',
  'semangat ngajak main, tapi pas jadwalnya tiba malah ilang 🫥',
  'paling jago bilang "gas!" tapi yang jalan duluan selalu orang lain 🛵',
  'storage penuh gara-gara nyimpen meme yang nggak pernah dikirim 📱',
  'ketawa duluan sebelum ceritanya selesai, ceritanya pun nggak lucu 😂',
  'ngaku mau diet, pesen gorengan lagi malam ini 🍟',
  'ngomong "ntar aku kabarin" artinya nggak akan ada kabar 📵',
  'ikut grup ini cuma buat baca, nge-chat setahun sekali 🦗',
];

async function roast({ sock, msg }) {
  const t = whoOrSelf(msg);
  return send(sock, msg, `🔥 *ROAST ROMABOT*\n\n${tag(t)} itu tipe orang yang ${pick(ROAST)}\n\n_Tenang, ini cuma bercanda. Peluk jauh dari Romabot 🤗_`, [t]);
}

// ---------- !puji ----------
const PUJI = [
  'senyumnya bikin hari orang lain jadi lebih baik 🌞',
  'orangnya asik banget, grup jadi hidup kalau ada dia 🔥',
  'diam-diam pendengar yang baik, dan itu langka banget 💛',
  'punya selera humor yang bikin ketagihan 😆',
  'kalau lagi serius, hasilnya selalu juara 🏆',
  'baiknya tulus, bukan cuma pas ada maunya 🌷',
  'kehadirannya bikin suasana lebih adem 🍃',
  'pintar, rendah hati, dan tetap keren. Paket lengkap! ✨',
];

async function puji({ sock, msg }) {
  const t = whoOrSelf(msg);
  return send(sock, msg, `🌟 *PUJIAN DARI ROMABOT*\n\n${tag(t)} ${pick(PUJI)}\n\n_Pujian ini dikirim dengan penuh cinta 💖_`, [t]);
}

// ---------- !gombal ----------
const GOMBAL = [
  'Kamu itu kayak WiFi, tanpa kamu hidupku nggak ada sinyal 📶',
  'Kamu ngutang ya? Soalnya kamu terus ada di pikiranku 💭',
  'Kamu kok bikin aku nyangkut terus, kamu lem ya? 🧴',
  'Aku bukan bot biasa, tapi tetap saja hatiku ter-update gara-gara kamu 💾',
  'Bumi itu bulat, jadi sejauh apa pun kamu pergi, kita pasti ketemu lagi 🌍',
  'Kamu itu seperti kopi, bikin aku melek terus mikirin kamu ☕',
  'Kamu tahu bedanya kamu sama kalkulator? Kalkulator bikin hitungan beres, kamu bikin hatiku berantakan 🧮',
  'Kalau kamu jadi notifikasi, kamu satu-satunya yang nggak akan aku matikan 🔔',
  'Capek ya muter-muter di pikiranku seharian? Istirahat sini 😴',
  'Aku nggak butuh Roblox buat main, cukup kamu yang bikin hariku seru 🎮',
];

async function gombal({ sock, msg }) {
  const t = whoOrSelf(msg);
  return send(sock, msg, `💘 *GOMBAL ROMABOT*\n\nBuat ${tag(t)}:\n\n"${pick(GOMBAL)}"\n\n_Dilarang baper tanpa izin Romabot!_`, [t]);
}

// ---------- !sultan ----------
const rupiah = (n) => 'Rp' + n.toLocaleString('id-ID');

async function sultan({ sock, msg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  if (m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk menentukan sultan.');
  const [rich, poor] = shuffle(m);
  const kaya = (Math.floor(Math.random() * 900) + 100) * 1_000_000_000;
  const miskin = Math.floor(Math.random() * 20) * 1000 + 500;
  return send(
    sock,
    msg,
    `👑 *SULTAN GRUP HARI INI*\n\n💰 Terkaya: ${tag(rich)}\n   Saldo: *${rupiah(kaya)}*\n\n🥲 Paling tipis dompetnya: ${tag(poor)}\n   Saldo: *${rupiah(miskin)}*\n\n_Angka khayalan, jangan dipakai pinjam-meminjam ya 😆_`,
    [rich, poor]
  );
}

// ---------- !lempar ----------
const BENDA = [
  ['sandal jepit', '🩴'],
  ['bantal guling', '🛏️'],
  ['sebungkus kerupuk', '🍘'],
  ['bola basket', '🏀'],
  ['gorengan hangat', '🍤'],
  ['gelas es teh', '🧋'],
  ['boneka beruang', '🧸'],
  ['bunga mawar', '🌹'],
  ['kardus Indomie', '📦'],
  ['kodok karet', '🐸'],
];
const AKIBAT = ['Tepat sasaran! 🎯', 'Meleset tipis, tapi nyaris! 😅', 'Ditangkap dengan gaya keren! 🤩', 'Kena kepala, tapi nggak sakit kok 🙈', 'Langsung dibalas dengan lemparan balik! 🔄'];

async function lempar({ sock, msg, cfg }) {
  const t = targets(msg);
  if (!t.length) return send(sock, msg, `🎯 Format: ${cfg.prefix}lempar @orang\n(atau balas pesannya lalu ketik ${cfg.prefix}lempar)`);
  const [nama, emoji] = pick(BENDA);
  const me = senderJid(msg);
  return send(sock, msg, `${emoji} ${tag(me)} melempar *${nama}* ke ${tag(t[0])}!\n\n${pick(AKIBAT)}`, [me, t[0]]);
}

// ---------- !cek <sifat> ----------
// Angka acak 0..1 yang sama untuk orang+sifat yang sama pada hari yang sama (WIB).
function seeded(text, salt) {
  const day = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const h = crypto.createHash('sha256').update(`${salt}|${day}|${String(text).toLowerCase().trim()}`).digest();
  return h.readUInt32BE(0) / 0x100000000;
}
const bar = (pct) => '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
const CEK = [
  [90, 'Level dewa, sudah tidak ada obatnya 😱'],
  [70, 'Tinggi banget, teman-temanmu pasti sudah hafal 😆'],
  [50, 'Lumayan, ada bakatnya nih 😏'],
  [30, 'Masih aman, tapi tetap waspada 😅'],
  [0, 'Hampir nol, bersih banget! 😇'],
];

async function cek({ sock, msg, args, cfg }) {
  const sifat = args.filter((a) => !a.startsWith('@')).join(' ').trim().slice(0, 40);
  if (!sifat) return send(sock, msg, `📊 Format: ${cfg.prefix}cek <sifat> [@orang]\nContoh: ${cfg.prefix}cek bucin @budi\n${cfg.prefix}cek ngaret`);
  const t = whoOrSelf(msg);
  const pct = Math.floor(seeded(digits(t) + '|' + sifat, 'cek') * 101);
  const verdict = CEK.find(([min]) => pct >= min)[1];
  return send(sock, msg, `📊 *CEK ${sifat.toUpperCase()}*\n\nUntuk: ${tag(t)}\n${bar(pct)} *${pct}%*\n${verdict}\n\n_Hasilnya tetap sampai besok, jadi jangan coba ulang-ulang 😎_`, [t]);
}

// ---------- !duel ----------
const JURUS = ['jurus tendangan sandal', 'serangan lempar bantal', 'tatapan maut sejuta watt', 'jurus kibasan rambut', 'pukulan angin bohong-bohongan', 'jurus rebahan tingkat dewa', 'serangan gombal mematikan', 'lemparan kerupuk sakti'];

async function duel({ sock, msg, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const t = targets(msg);
  if (!t.length) return send(sock, msg, `⚔️ Format: ${cfg.prefix}duel @lawan\n(atau balas pesan lawanmu lalu ketik ${cfg.prefix}duel)`);
  const a = senderJid(msg);
  const b = t[0];
  if (digits(a) === digits(b)) return send(sock, msg, 'Duel melawan diri sendiri? Itu namanya galau 😅');
  await send(sock, msg, `⚔️ *DUEL DIMULAI!*\n${tag(a)} 🆚 ${tag(b)}\n\nRomabot jadi wasit...`, [a, b]);
  await sleep(2000);
  const [menang, kalah] = Math.random() < 0.5 ? [a, b] : [b, a];
  return send(sock, msg, `💥 ${tag(menang)} menyerang dengan *${pick(JURUS)}*!\n\n🏆 Pemenang: ${tag(menang)}\n🤕 Kalah: ${tag(kalah)}\n\n_Yang kalah wajib bilang "kamu hebat" ke pemenang di grup!_`, [menang, kalah]);
}

// ---------- !spill ----------
const RAHASIA = [
  'diam-diam sudah 3 kali mengetik "kangen", lalu dihapus lagi 🫣',
  'sering buka keranjang belanja online, tapi cuma buat ngecek harga 🛒',
  'punya playlist rahasia berisi lagu galau yang tidak pernah dibagikan 🎧',
  'pernah pura-pura sibuk padahal cuma rebahan seharian 🛌',
  'diam-diam sering baca ulang chat lama sambil senyum-senyum 📱',
  'punya folder galeri isi screenshot meme yang tidak pernah dikirim 🖼️',
  'sering berjanji mau olahraga besok, besoknya lagi dan lagi 🏃',
  'pernah salah kirim chat, lalu langsung pura-pura hilang sinyal 📵',
  'aslinya penakut, tapi di grup paling berani ngomong 🦁',
  'suka nyanyi keras-keras di kamar mandi dengan gaya penyanyi konser 🎤',
];

async function spill({ sock, msg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  if (m.length < 1) return send(sock, msg, 'Anggota grup kurang untuk dispill.');
  const t = pick(m);
  return send(sock, msg, `🫢 *SPILL ROMABOT*\n\nRahasia kecil tentang ${tag(t)}:\n\nKabarnya ${pick(RAHASIA)}\n\n_(100% karangan Romabot, jangan dipercaya, apalagi dijadikan bahan ribut)_`, [t]);
}

// ---------- !wyr ----------
const WYR = [
  ['makan mi instan seumur hidup', 'tidak boleh makan mi instan seumur hidup'],
  ['punya kekuatan terbang', 'punya kekuatan menghilang'],
  ['liburan ke gunung', 'liburan ke pantai'],
  ['bisa baca pikiran orang', 'bisa kembali ke masa lalu'],
  ['selalu tepat waktu tapi sering kesepian', 'selalu telat tapi punya banyak teman'],
  ['HP mati total sehari penuh', 'WiFi mati total sehari penuh'],
  ['punya uang 1 miliar tapi tanpa teman', 'hidup biasa saja dengan teman yang banyak'],
  ['hanya boleh bicara lewat nyanyian', 'hanya boleh bicara lewat bisikan'],
  ['tinggal di Roblox selamanya', 'tinggal di dunia nyata dengan kekuatan Roblox'],
  ['punya hewan peliharaan naga kecil', 'punya robot asisten pribadi'],
];

async function wyr({ sock, msg }) {
  const [a, b] = pick(WYR);
  return send(sock, msg, `🤔 *WOULD YOU RATHER*\n\nLebih pilih mana?\n\n🅰️ ${a}\n🅱️ ${b}\n\nBalas dengan *A* atau *B* beserta alasanmu, lalu debatkan bareng satu grup! 🔥`);
}

// ---------- !tarot ----------
const TAROT = [
  ['🌞 Matahari', 'Hari ini penuh energi positif. Kabar baik bisa datang tiba-tiba!'],
  ['🌙 Bulan', 'Jangan buru-buru ambil keputusan. Tidur dulu, besok lebih jernih.'],
  ['⭐ Bintang', 'Harapanmu sedang dekat. Tetap semangat dan sabar sedikit lagi.'],
  ['🎡 Roda Takdir', 'Nasib sedang berputar. Hal yang bikin pusing akan segera berganti.'],
  ['💘 Kekasih', 'Ada kejutan manis dari orang terdekat. Peka-peka ya!'],
  ['🃏 Si Badut', 'Hari baru yang seru. Berani coba hal baru, siapa tahu cocok!'],
  ['🛡️ Kekuatan', 'Kamu lebih kuat dari yang kamu kira. Hadapi saja hari ini.'],
  ['🍀 Keberuntungan', 'Peluang kecil bisa jadi besar. Jangan lewatkan kesempatan hari ini.'],
  ['☕ Istirahat', 'Tubuhmu minta rehat. Santai sebentar, jangan dipaksa terus.'],
  ['🚀 Perjalanan', 'Langkah kecil hari ini bisa membawamu jauh. Mulai saja dulu!'],
];

async function tarot({ sock, msg }) {
  const t = senderJid(msg);
  const [nama, arti] = TAROT[Math.floor(seeded(digits(t), 'tarot') * TAROT.length)];
  return send(sock, msg, `🔮 *TAROT HARIAN*\n\nKartu untuk ${tag(t)}:\n\n*${nama}*\n${arti}\n\n_Cuma hiburan. Kartu yang sama berlaku sampai besok._`, [t]);
}

// ---------- !kilat ----------
async function kilat(ctx) {
  const abj = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += abj[Math.floor(Math.random() * abj.length)];
  const want = code.toLowerCase();
  return quiz.startCustom(ctx, {
    title: 'lomba kilat',
    text: `⚡ *LOMBA KILAT*\n\nKetik kode ini secepat kilat:\n\n» *${code}*\n\nYang pertama benar menang! Waktu 20 detik.`,
    display: code,
    match: (text) => String(text).trim().toLowerCase() === want,
    hintText: 'Kodenya 5 karakter, huruf besar/kecil bebas.',
    timeoutMs: 20000,
    reward: 10,
  });
}

// ---------- !fakta ----------
const FAKTA = [
  'Madu hampir tidak pernah basi. Madu yang ditemukan di makam kuno pun masih bisa dimakan. 🍯',
  'Gurita punya tiga jantung dan darahnya berwarna biru. 🐙',
  'Secara botani, pisang termasuk buah beri (berry), sedangkan stroberi bukan. 🍌',
  'Satu hari di Venus lebih lama daripada satu tahun di Venus. 🪐',
  'Kucing tidak bisa merasakan rasa manis. 🐱',
  'Indonesia punya lebih dari 17.000 pulau. 🏝️',
  'Sidik lidah setiap orang unik, sama seperti sidik jari. 👅',
  'Kedipan mata kita membantu menjaga mata tetap lembap dan bersih. 👀',
  'Roblox pertama kali dirilis untuk umum pada tahun 2006. 🎮',
  'Jantung udang terletak di bagian kepalanya. 🦐',
  'Kupu-kupu merasakan rasa lewat kakinya. 🦋',
  'Air panas bisa membeku lebih cepat daripada air dingin dalam kondisi tertentu. Fenomena ini disebut efek Mpemba. ❄️',
];

async function fakta({ sock, msg }) {
  return send(sock, msg, `💡 *FAKTA UNIK*\n\n${pick(FAKTA)}\n\n_Ketik lagi untuk fakta lainnya!_`);
}

const commands = { comblang, juara, botol, roast, puji, gombal, sultan, lempar, cek, duel, spill, wyr, tarot, kilat, fakta };
commands.jodohin = comblang;
commands.ranking = juara;
commands.toplist = juara;
commands.spin = botol;
commands.rayu = gombal;
commands.faktaunik = fakta;
commands.wouldyourather = wyr;

module.exports = { commands };
