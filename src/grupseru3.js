// Seru-seruan grup tahap 3 (murni JavaScript, tanpa data tersimpan, semua cuma buat lucu-lucuan):
//   !makanapa [sarapan|siang|malam|jajan|minum]   bingung makan apa? Romabot yang putuskan
//   !mancing                 mancing ikan, hasil dan ukurannya acak
//   !tembak @orang           "nembak" seseorang, jawabannya dari Romabot
//   !nikah @a [@b]           surat nikah main-main (mas kawin, saksi, tanggal)
//   !namapanggung [@orang]   nama panggung/julukan lucu, tetap seharian
//   !belumpernah             "aku belum pernah ...", yang pernah angkat tangan 🙋
//   !hukuman                 satu anggota acak kena hukuman ringan
//   !hitungcepat             lomba hitung cepat, pertama menjawab benar menang XP
const crypto = require('crypto');
const quiz = require('./quiz');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const WIB = 7 * 3600 * 1000;

function ctxInfo(msg) {
  const m = msg.message || {};
  const c = m.extendedTextMessage || m.imageMessage || m.videoMessage || {};
  return c.contextInfo || {};
}
function targets(msg) {
  const ci = ctxInfo(msg);
  const list = (ci.mentionedJid || []).slice();
  if (!list.length && ci.participant) list.push(ci.participant);
  return list;
}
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
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
function seeded(text, salt) {
  return crypto.createHash('md5').update(`${today()}|${salt}|${text}`).digest().readUInt32BE(0) / 0x100000000;
}
const seededPick = (arr, text, salt) => arr[Math.floor(seeded(text, salt) * arr.length)];

// ---------- !makanapa ----------
const MAKAN = {
  sarapan: ['Nasi uduk', 'Bubur ayam', 'Lontong sayur', 'Roti bakar', 'Nasi kuning', 'Soto ayam', 'Lemper dan teh hangat', 'Telur dadar + nasi hangat'],
  siang: ['Nasi padang', 'Ayam geprek', 'Gado-gado', 'Soto betawi', 'Nasi goreng', 'Mie ayam bakso', 'Pecel lele', 'Rawon', 'Nasi campur', 'Sate ayam', 'Ketoprak'],
  malam: ['Nasi goreng gerobak', 'Sate madura', 'Martabak telur', 'Bakso malang', 'Mie rebus telur', 'Bebek goreng', 'Seblak', 'Roti bakar coklat keju', 'Ayam bakar + lalapan'],
  jajan: ['Cilok', 'Batagor', 'Pisang goreng', 'Cireng', 'Risol mayo', 'Dimsum', 'Tahu crispy', 'Kentang goreng', 'Donat', 'Odading', 'Es krim'],
  minum: ['Es teh manis', 'Kopi susu', 'Boba', 'Es jeruk', 'Teh tarik', 'Es kelapa muda', 'Jus alpukat', 'Matcha latte', 'Wedang jahe', 'Es cincau'],
};
async function makanapa({ sock, msg, args, cfg }) {
  const h = new Date(Date.now() + WIB).getUTCHours();
  const auto = h >= 4 && h < 10 ? 'sarapan' : h < 15 ? 'siang' : h < 22 ? 'malam' : 'jajan';
  const want = (args[0] || '').toLowerCase();
  const kat = MAKAN[want] ? want : (want === 'pagi' ? 'sarapan' : want === 'jajanan' ? 'jajan' : auto);
  if (want && !MAKAN[want] && !['pagi', 'jajanan'].includes(want)) {
    return send(sock, msg, `🍽️ Pilihan: ${Object.keys(MAKAN).join(', ')}\nContoh: ${cfg.prefix}makanapa jajan\nTanpa pilihan, Romabot sesuaikan dengan jam sekarang.`);
  }
  const pilih = pick(MAKAN[kat]);
  const alt = pick(MAKAN[kat].filter((x) => x !== pilih));
  return send(sock, msg, `🍽️ *MAKAN APA HARI INI?* (${kat})\n\nRomabot memutuskan: *${pilih}* 😋\nKalau tidak mau, cadangannya: ${alt}\n\n_Ketik lagi untuk pilihan lain. Keputusan final, dilarang bilang "terserah"!_`);
}

// ---------- !mancing ----------
const IKAN = [
  [40, 'Sepatu bekas', '👟', 'Lumayan, bisa dijemur dulu.'],
  [30, 'Ikan teri', '🐟', 'Kecil, tapi tetap rezeki.'],
  [28, 'Ikan lele', '🐟', 'Siap jadi pecel lele malam ini.'],
  [24, 'Ikan mas', '🐠', 'Cantik, mau dipelihara atau digoreng?'],
  [18, 'Ikan nila', '🐟', 'Bakar pakai sambal, mantap.'],
  [10, 'Ikan gurame', '🐟', 'Gurame bakar kecap, nih!'],
  [6, 'Ikan kakap', '🐟', 'Besar! Warga sekitar mulai iri.'],
  [3, 'Ikan tuna', '🐟', 'Tuna segar, harganya lumayan.'],
  [2, 'Ubur-ubur', '🪼', 'Dilepas saja, ya.'],
  [1, 'Kotak harta karun', '🧰', 'WOW! Isinya... kenangan. Hore.'],
  [1, 'Hiu mini', '🦈', 'Lari duluuu!'],
];
async function mancing({ sock, msg }) {
  const t = senderJid(msg);
  const total = IKAN.reduce((n, x) => n + x[0], 0);
  let r = Math.random() * total;
  const hasil = IKAN.find((x) => (r -= x[0]) < 0) || IKAN[0];
  const rare = hasil[0] <= 3;
  const kg = hasil[2] === '👟' || hasil[2] === '🧰' ? null : (Math.random() * (hasil[0] <= 10 ? 8 : 2) + 0.2).toFixed(1);
  await send(sock, msg, `🎣 ${tag(t)} melempar kail... *plung*`, [t]);
  await sleep(2000);
  return send(sock, msg, `${rare ? '🌟 *LANGKA!* ' : ''}${hasil[2]} ${tag(t)} dapat *${hasil[1]}*${kg ? ` seberat ${kg} kg` : ''}!\n${hasil[3]}`, [t]);
}

// ---------- !tembak ----------
const TERIMA = ['"Iya, aku mau 🥹"', '"Akhirnya kamu bilang juga! Aku sudah nunggu dari lama."', '"Boleh... tapi traktir bakso dulu ya."', '"Aku juga suka kamu 💕"'];
const TOLAK = ['"Maaf, kita temenan aja ya 🙏"', '"Aku lagi fokus ngejar cita-cita."', '"Kamu baik banget, sampai kayak kakak sendiri."', '"Hmm... aku pikir-pikir dulu ya (jangan ditunggu)."', '"Coba tanya mamaku dulu."'];
async function tembak({ sock, msg, cfg }) {
  const t = targets(msg);
  if (!t.length) return send(sock, msg, `💘 Format: ${cfg.prefix}tembak @orang (atau balas pesannya)`);
  const me = senderJid(msg);
  const target = t[0];
  await send(sock, msg, `💘 ${tag(me)} menembak ${tag(target)}...\n_Semua tegang, jantung berdebar..._ 🥁`, [me, target]);
  await sleep(2500);
  const yes = Math.random() < 0.45;
  return send(sock, msg, `${yes ? '💞 *DITERIMA!*' : '💔 *DITOLAK*'}\n\n${tag(target)} menjawab:\n${pick(yes ? TERIMA : TOLAK)}\n\n_Ini cuma permainan, jangan dimasukkan ke hati ya!_`, [me, target]);
}

// ---------- !nikah ----------
const MAHAR = ['seperangkat alat tulis dan 1 pack mie instan', 'emas 24 karat (emas-emasan)', 'segelas es teh manis', 'saldo e-wallet Rp1.000', 'satu loyang martabak telur', 'password WiFi rumah', 'sekarung cinta dan sebungkus kerupuk', 'pulsa 5 ribu'];
async function nikah({ sock, msg, cfg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  let t = targets(msg);
  // Tanpa @: Romabot memilih dua mempelai secara ACAK dari anggota grup
  if (!t.length) {
    if (m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk dinikahkan.');
    t = m.slice().sort(() => Math.random() - 0.5).slice(0, 2);
  }
  const a = t.length >= 2 ? t[0] : senderJid(msg);
  const b = t.length >= 2 ? t[1] : t[0];
  if (digits(a) === digits(b)) return send(sock, msg, 'Menikah dengan diri sendiri? Self-love memang penting, tapi pilih dua orang berbeda ya 😄');
  const saksi = m.filter((x) => digits(x) !== digits(a) && digits(x) !== digits(b)).sort(() => Math.random() - 0.5).slice(0, 2);
  const d = new Date(Date.now() + WIB);
  const tgl = `${d.getUTCDate()}-${d.getUTCMonth() + 1}-${d.getUTCFullYear()}`;
  return send(
    sock,
    msg,
    `💍 *SURAT NIKAH ROMABOT* 💍\n\nDengan ini resmi dinikahkan:\n${tag(a)}  ❤️  ${tag(b)}\n\n📜 Mas kawin: ${pick(MAHAR)}\n📅 Tanggal: ${tgl}\n` +
      (saksi.length ? `🧑‍⚖️ Saksi: ${saksi.map(tag).join(' dan ')}\n` : '') +
      `\n_SAH? SAH! 🎉 (Sah di grup ini saja, tidak berlaku di KUA.)_`,
    [a, b, ...saksi]
  );
}

// ---------- !namapanggung ----------
const DEPAN = ['Sultan', 'Pangeran', 'Bos', 'Kapten', 'Raden', 'Mas', 'Mbak', 'Abang', 'Tuan', 'Nona', 'Master', 'Juragan'];
const TENGAH = ['Kopi', 'Mie Instan', 'Rebahan', 'Sambal', 'Kuota', 'Gorengan', 'Wifi', 'Begadang', 'Cilok', 'Receh', 'Boba', 'Senja'];
const BELAKANG = ['dari Planet Mars', 'Si Paling Santuy', 'Penguasa Grup', 'Anti Galau', 'Sang Legenda', 'Tukang Ghosting', 'Jago Tidur', 'Raja Typo', 'Pawang Chat', 'Si Paling Sabar'];
async function namapanggung({ sock, msg }) {
  const t = targets(msg)[0] || senderJid(msg);
  const k = digits(t);
  const nama = `${seededPick(DEPAN, k, 'n1')} ${seededPick(TENGAH, k, 'n2')} ${seededPick(BELAKANG, k, 'n3')}`;
  return send(sock, msg, `🎤 *NAMA PANGGUNG*\n\n${tag(t)} hari ini bernama:\n✨ *${nama}* ✨\n\n_Berlaku sampai besok. Mau ganti? Tunggu besok ya!_`, [t]);
}

// ---------- !belumpernah ----------
const BELUM = [
  'ketiduran waktu lagi telepon-teleponan',
  'salah kirim chat ke orang yang salah',
  'pura-pura sibuk biar tidak dibalas chatnya',
  'nangis gara-gara nonton film animasi',
  'makan mie instan jam 3 pagi',
  'stalking mantan lewat akun palsu',
  'bilang "5 menit lagi" padahal belum berangkat',
  'ketawa sendiri lihat chat lama',
  'lupa naruh HP padahal lagi dipegang',
  'pura-pura paham padahal bingung',
  'nge-read chat tapi lupa membalas berhari-hari',
  'ganti foto profil cuma biar dilihat seseorang',
  'login game cuma buat daily reward lalu keluar',
  'bangun siang padahal sudah pasang 5 alarm',
];
async function belumpernah({ sock, msg }) {
  return send(sock, msg, `🙈 *AKU BELUM PERNAH...*\n\n_...${pick(BELUM)}._\n\nYang *PERNAH*, kirim emoji 🙋 sekarang juga! Jujur ya, Romabot tidak akan bilang siapa-siapa 🤫`);
}

// ---------- !hukuman ----------
const HUKUMAN = [
  'ganti status WA jadi "Aku Anak Baik" selama 1 jam 😇',
  'kirim stiker paling aneh yang kamu punya ke grup 🤪',
  'kasih pujian ke 3 orang di grup, yang tulus ya 💐',
  'bikin pantun 4 baris tentang grup ini 📜',
  'tulis "Aku sayang kalian semua" tiga kali dengan huruf kapital 💖',
  'ceritakan satu kebiasaan anehmu 🙈',
  'ketik semua pesanmu tanpa huruf "a" selama 10 menit 🔤',
  'traktir es teh virtual untuk semua anggota 🧋',
  'kirim voice note ketawa selama 5 detik 😂',
  'pasang foto profil kucing selama sehari 🐱',
];
async function hukuman({ sock, msg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  if (!m.length) return send(sock, msg, 'Belum ada anggota yang bisa dihukum.');
  const korban = pick(m);
  return send(sock, msg, `⚖️ *SIDANG ROMABOT*\n\nTerdakwa: ${tag(korban)}\nVonis: *${pick(HUKUMAN)}*\n\n_Hukuman ringan dan cuma bercanda. Banding? Ditolak 🔨_`, [korban]);
}

// ---------- !hitungcepat ----------
async function hitungcepat(ctx) {
  const ops = [
    () => { const a = rnd(12, 99), b = rnd(12, 99); return [`${a} + ${b}`, a + b]; },
    () => { const a = rnd(50, 150), b = rnd(10, 49); return [`${a} - ${b}`, a - b]; },
    () => { const a = rnd(3, 15), b = rnd(3, 12); return [`${a} × ${b}`, a * b]; },
    () => { const a = rnd(2, 12), b = rnd(2, 12), c = rnd(5, 30); return [`${a} × ${b} + ${c}`, a * b + c]; },
  ];
  const [soal, jawab] = pick(ops)();
  const want = String(jawab);
  return quiz.startCustom(ctx, {
    title: 'hitung cepat',
    text: `🧮 *HITUNG CEPAT*\n\nBerapa hasil dari:\n\n» *${soal}* = ?\n\nYang pertama menjawab benar menang! Waktu 20 detik.`,
    display: want,
    match: (text) => String(text).trim() === want,
    hintText: `Hasilnya ${want.length} digit.`,
    timeoutMs: 20000,
    reward: 10,
  });
}

const commands = { makanapa, mancing, tembak, nikah, namapanggung, belumpernah, hukuman, hitungcepat };
commands.laper = makanapa;
commands.fishing = mancing;
commands.nembak = tembak;
commands.kawin = nikah;
commands.julukan = namapanggung;
commands.neverhaveiever = belumpernah;
commands.sidang = hukuman;
commands.hitungkilat = hitungcepat;

module.exports = { commands };
