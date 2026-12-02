// Seru-seruan tahap 7 (murni JavaScript, aman untuk nodejs-mobile). Semuanya cuma bercanda:
//   !cekiq !cekaura !cekpelit !cekmager !cekjomblo !cekhoki !cekbaper !cekngantuk !cekkepo !cekpede !cekngegas !cekreceh [@orang]
//   !kerangajaib <pertanyaan>   kerang ajaib menjawab
//   !paling <sifat>             pilih anggota grup yang paling ...
//   !penghargaan                bagi-bagi piala lucu ke anggota acak
//   !gosip                      gosip karangan tentang dua anggota acak
//   !superpower / !hewanku / !profesi / !rapor [@orang]   hasilnya tetap sama per hari
//   !alasan [telat|izin|tugas|chat|nolak]   generator alasan kreatif
//   !mocking <teks>  !vokal <huruf> <teks>  !morse <teks>  (balas pesan juga boleh)
//   !tampar !pukul !cubit @orang   interaksi bercanda (pakai bantal / balon, tanpa kekerasan)
const crypto = require('crypto');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a, r = Math.random()) => a[Math.floor(r * a.length)];
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const WIB = 7 * 3600 * 1000;
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
const bar = (n, len = 10) => '█'.repeat(Math.round((n / 100) * len)) + '░'.repeat(len - Math.round((n / 100) * len));

const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const onlyGroup = (sock, msg) => send(sock, msg, '👥 Fitur ini cuma seru kalau dimainkan di grup. Ajak Romabot ke grupmu, ya!');

function ctxInfo(msg) {
  const m = msg.message || {};
  return (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
}
function targets(msg) {
  const ci = ctxInfo(msg);
  const l = (ci.mentionedJid || []).slice();
  if (!l.length && ci.participant) l.push(ci.participant);
  return l;
}
const whoOrSelf = (msg) => targets(msg)[0] || senderJid(msg);
function quotedText(msg) {
  const q = ctxInfo(msg).quotedMessage || {};
  return q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '';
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
const shuffle = (a) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
// Angka 0..1 yang tetap sama untuk (orang, kunci) di hari yang sama
const seeded = (id, key, salt = '') => {
  const h = crypto.createHash('sha256').update(`${digits(id)}|${key}|${salt}|${today()}`).digest();
  return h.readUInt32BE(0) / 0x100000000;
};

// ---------- cek meter ----------
const METER = {
  cekiq: ['🧠', 'IQ', (p) => `${60 + Math.round(p * 1.1)} poin`, [[90, 'Jenius! Einstein minta tanda tangan 🤓'], [60, 'Otakmu encer, tinggal jangan dipakai buat overthinking'], [30, 'Lumayan, rata-rata manusia berhasil bertahan hidup'], [0, 'Otaknya lagi mode hemat daya 🔋']]],
  cekaura: ["✨", "AURA", (p) => `${p * 10} poin`, [[90, 'Auramu silau, orang sekitar otomatis diam 😎'], [60, 'Aura positif, kamu enak diajak ngobrol'], [30, 'Aura biasa saja, butuh kopi dulu ☕'], [0, 'Auramu lagi buffering... sabar ya']]],
  cekpelit: ['💸', 'KEPELITAN', null, [[90, 'Dompet digembok tiga lapis 🔒'], [60, 'Bayar patungan sambil hitung receh'], [30, 'Normal, tahu kapan harus traktir'], [0, 'Dermawan sejati, traktir terus! 🥳']]],
  cekmager: ['🛌', 'KEMAGERAN', null, [[90, 'Mager tingkat dewa, ambil remote aja nunggu ilham'], [60, 'Rebahan adalah gaya hidup'], [30, 'Mager kalau hujan saja'], [0, 'Rajin banget, jangan bikin kami malu 😅']]],
  cekjomblo: ['💔', 'KEJOMBLOAN', null, [[90, 'Jomblo karatan, sudah dapat sertifikat 🏅'], [60, 'Jomblo, tapi masih ada harapan di notifikasi'], [30, 'Antara jomblo dan HTS...'], [0, 'Aman, ada yang nungguin di rumah 💕']]],
  cekhoki: ['🍀', 'KEBERUNTUNGAN', null, [[90, 'Hoki banget! Beli es krim, dapat hadiah 🍦'], [60, 'Hari yang cukup beruntung'], [30, 'Biasa saja, jangan lupa berdoa'], [0, 'Hati-hati, jangan lupa bawa payung ☂️']]],
  cekbaper: ['🥺', 'KEBAPERAN', null, [[90, 'Dibilang "oke" saja langsung overthinking sampai pagi'], [60, 'Gampang baper kalau di-read doang'], [30, 'Baper sesekali'], [0, 'Hati baja, kebal chat dingin 🛡️']]],
  cekngantuk: ['😴', 'KEANTUKAN', null, [[90, 'Mata tinggal 5 watt, tidur sekarang!'], [60, 'Kuap-kuap terus, tahan dulu'], [30, 'Agak ngantuk, kopi bisa membantu'], [0, 'Segar bugar, begadang juga kuat 🦉']]],
  cekkepo: ['👀', 'KEKEPOAN', null, [[90, 'Kepo level intel, status orang dibaca sampai dasar'], [60, 'Suka nanya "lagi apa?" ke semua orang'], [30, 'Kepo secukupnya'], [0, 'Cuek bebek 🦆']]],
  cekpede: ['😎', 'KEPERCAYAAN DIRI', null, [[90, 'PD maksimal, lagi jerawatan pun tetap fotoan!'], [60, 'Percaya diri, jalan tegak'], [30, 'PD kadang-kadang'], [0, 'Malu-malu kucing 🐱']]],
  cekngegas: ['🔥', 'KENGEGASAN', null, [[90, 'Ngegas terus, klakson pun minder 🏍️'], [60, 'Gampang naik darah kalau lapar'], [30, 'Santai tapi tegas'], [0, 'Sabar seperti es batu di kulkas 🧊']]],
  cekreceh: ['🤣', 'KERECEHAN', null, [[90, 'Receh tingkat dewa, jokes bapak-bapak kalah'], [60, 'Ketawa duluan sebelum jokes selesai'], [30, 'Humor normal'], [0, 'Serius amat, minum es dulu 🍹']]],
};
function meter(name) {
  const [emo, label, fmt, verdicts] = METER[name];
  return async ({ sock, msg }) => {
    const t = whoOrSelf(msg);
    const pct = Math.floor(seeded(t, name) * 101);
    const v = verdicts.find(([min]) => pct >= min)[1];
    const val = fmt ? fmt(pct) : `${pct}%`;
    return send(sock, msg, `${emo} *CEK ${label}*\n\nUntuk: ${tag(t)}\n${bar(pct)} *${val}*\n${v}\n\n_Hasil tetap sama sampai besok, cuma bercanda ya 😄_`, [t]);
  };
}

// ---------- kerang ajaib ----------
const KERANG = ['Ya 🐚', 'Tidak 🐚', 'Mungkin saja 🐚', 'Tanyakan lagi nanti 🐚', 'Pasti!', 'Jangan harap 🙅', 'Tentu saja', 'Hmm, ragu...', 'Coba tanya mantanmu', 'Bisa jadi, kalau ada traktiran', 'Itu rahasia laut dalam 🌊', 'Tidak akan terjadi sebelum gajian'];
async function kerangajaib({ sock, msg, args, cfg }) {
  const q = args.join(' ').trim() || quotedText(msg).trim();
  if (!q) return send(sock, msg, `🐚 Tanya sesuatu ke Kerang Ajaib.\nContoh: ${cfg.prefix}kerangajaib apakah besok libur?`);
  return send(sock, msg, `🐚 *KERANG AJAIB*\n\n❓ ${q.slice(0, 200)}\n\n💬 ${pick(KERANG)}`);
}

// ---------- paling ----------
async function paling({ sock, msg, args, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const s = args.join(' ').trim().slice(0, 40);
  if (!s) return send(sock, msg, `🏅 Format: ${cfg.prefix}paling <sifat>\nContoh: ${cfg.prefix}paling ngaret`);
  const m = await members(sock, msg);
  if (!m || !m.length) return send(sock, msg, 'Gagal membaca anggota grup.');
  const w = pick(m);
  return send(sock, msg, `🏅 Di grup ini, yang *paling ${s}* adalah...\n\n🥁 ...${tag(w)}! 🎉\n\n_Keputusan Romabot mutlak, tidak bisa digugat (cuma bercanda)._`, [w]);
}

// ---------- penghargaan ----------
const PIALA = ['Member Paling Ngilang Pas Dibutuhkan', 'Raja/Ratu Stiker', 'Si Paling Read Doang', 'Pawang Obrolan Tengah Malam', 'Sultan Traktiran Bayangan', 'Pencetus Topik Random', 'Pengirim Voice Note Terpanjang', 'Duta Meme Grup', 'Ahli Typo Bersertifikat', 'Penjaga Keheningan Grup', 'Tukang Ngetawain Chat Sendiri', 'Pembawa Kabar Duluan (Katanya)'];
async function penghargaan({ sock, msg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const m = await members(sock, msg);
  if (!m || m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk berebut piala.');
  const winners = shuffle(m).slice(0, Math.min(5, m.length));
  const pialas = shuffle(PIALA);
  const medal = ['🥇', '🥈', '🥉', '🏅', '🎖️'];
  const lines = winners.map((w, i) => `${medal[i]} ${tag(w)}\n    _${pialas[i]}_`);
  return send(sock, msg, `🏆 *MALAM PENGHARGAAN GRUP* 🏆\n\n${lines.join('\n')}\n\n_Terima kasih, terima kasih. Pidato dilarang lebih dari 3 kalimat!_ 🎤`, winners);
}

// ---------- gosip ----------
const GOSIP = [
  '{a} dan {b} katanya sering kompak diam-diam pesan makanan yang sama 🍜',
  'Kabarnya {a} pernah ketahuan latihan pidato di depan cermin, {b} jadi penontonnya 🪞',
  'Bisik-bisik tetangga: {a} utang senyum ke {b} sejak minggu lalu 😁',
  'Sumber terpercaya bilang {a} dan {b} bikin klub rahasia pecinta rebahan 🛋️',
  '{a} diduga mencuri start mengetik "haha" sebelum {b} selesai cerita 🤭',
  'Beredar kabar {b} suka stalking status {a}, tapi pura-pura tidak lihat 👀',
  'Katanya {a} dan {b} janjian diet mulai besok... besok yang tidak pernah datang 🍰',
];
async function gosip({ sock, msg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const m = await members(sock, msg);
  if (!m || m.length < 2) return send(sock, msg, 'Anggota kurang untuk bergosip 🤫');
  const [a, b] = shuffle(m);
  return send(sock, msg, `🗞️ *INFOTAINMENT GRUP*\n\n${pick(GOSIP).replace(/\{a\}/g, tag(a)).replace(/\{b\}/g, tag(b))}\n\n_100% karangan, jangan dipercaya!_`, [a, b]);
}

// ---------- harian: superpower, hewanku, profesi, rapor ----------
const POWER = ['Bisa menghilang tiap diajak kerja bakti', 'Menemukan colokan di mana saja', 'Tidur di mana pun kapan pun', 'Tahu isi kulkas tanpa membukanya', 'Membuat sinyal naik saat berdiri di pojok kamar', 'Selalu dapat antrean tercepat', 'Bisa bicara dengan kucing (dan dimaki balik)', 'Mengetik 100 kata per menit saat bertengkar', 'Mengubah air putih jadi es teh (di mimpi)', 'Mengingat lagu tapi lupa judulnya, selamanya', 'Memperlambat waktu pas weekend', 'Mendatangkan hujan saat jemuran penuh'];
const HEWAN = [['kucing', '🐱', 'cuek tapi minta dimanja'], ['kerbau', '🐃', 'santai, kuat, pelan tapi pasti'], ['kelinci', '🐰', 'lincah dan gampang kaget'], ['panda', '🐼', 'makan, tidur, makan lagi'], ['musang', '🦦', 'suka main air dan teman-teman'], ['burung hantu', '🦉', 'begadang adalah hobi'], ['kucing garong', '😼', 'datang kalau lapar saja'], ['kuda nil', '🦛', 'lucu, mulutnya lebar kalau ketawa'], ['koala', '🐨', 'tidur 20 jam sehari'], ['lumba-lumba', '🐬', 'ceria dan pintar bergaul'], ['singa', '🦁', 'berwibawa kalau ada penonton'], ['bebek', '🦆', 'tenang di atas, ngebut di bawah']];
const PROFESI = ['Barista yang selalu salah tulis nama', 'Penjual es teh sejuta umat', 'Astronot rebahan di bulan', 'Chef yang jago masak mie instan', 'Detektif pencari remote TV', 'Konsultan galau profesional', 'Pilot pesawat kertas', 'Dokter hewan para kucing tetangga', 'Penulis status "wkwk"', 'Pengamat sinyal ahli', 'Kurir paket yang selalu salah rumah', 'Presiden grup arisan'];
const MAPEL = ['Matematika', 'Bahasa Indonesia', 'Rebahan', 'Mengetik Cepat', 'Berpura-pura Sibuk', 'Tertawa Tanpa Alasan', 'Menghilang Saat Dibutuhkan', 'Gombal'];
const CATATAN = ['Pintar, tapi sering ketiduran.', 'Aktif di grup, nol di kerja bakti.', 'Berbakat bikin suasana ramai.', 'Perlu lebih banyak membalas chat.', 'Murid teladan versi bayangan.', 'Cepat tanggap kalau ada makanan.'];
const daily = (name, emo, title, build) => async ({ sock, msg }) => {
  const t = whoOrSelf(msg);
  return send(sock, msg, `${emo} *${title}*\n\nUntuk: ${tag(t)}\n${build(t)}\n\n_Berubah tiap hari, cuma bercanda 😆_`, [t]);
};
const superpower = daily('superpower', '🦸', 'SUPERPOWER HARI INI', (t) => `Kekuatanmu: *${pick(POWER, seeded(t, 'power'))}*`);
const hewanku = daily('hewanku', '🐾', 'HEWAN JIWAMU', (t) => { const h = pick(HEWAN, seeded(t, 'hewan')); return `Kamu adalah *${h[0]}* ${h[1]}\nSifat: ${h[2]}`; });
const profesi = daily('profesi', '💼', 'PROFESI MASA DEPAN', (t) => `Kamu akan jadi: *${pick(PROFESI, seeded(t, 'profesi'))}*`);
const rapor = daily('rapor', '📒', 'RAPOR LUCU', (t) => {
  const rows = MAPEL.map((m, i) => `• ${m}: *${50 + Math.floor(seeded(t, 'rapor', i) * 51)}*`).join('\n');
  return `${rows}\n\n📝 Catatan wali kelas: ${pick(CATATAN, seeded(t, 'catatan'))}`;
});

// ---------- alasan ----------
const ALASAN = {
  telat: ['Tadi motor saya diajak ngobrol sama genteng, jadi lama.', 'Jam saya tertinggal di zona waktu lain.', 'Ada kucing menyeberang, saya menunggu giliran dia selesai.', 'Alarm saya sudah bunyi, tapi saya yang tidak bangun.', 'Jalanan sepi, saya malah curiga lalu putar balik.'],
  izin: ['Saya harus menemani tanaman saya yang sedang galau.', 'Ada rapat penting dengan kasur.', 'Kulkas butuh dukungan moral hari ini.', 'Perut saya sedang mengadakan konser.', 'Wi-Fi rumah minta ditemani.'],
  tugas: ['Tugasnya sudah selesai, tapi hilang ditelan lupa.', 'Laptop saya sedang cuti.', 'File-nya malu tampil di depan umum.', 'Saya kerjakan, tapi dikerjakan di dunia paralel.', 'Printer saya sedang mogok kerja.'],
  chat: ['Maaf baru balas, HP saya habis baterai dan semangat.', 'Notifikasinya sembunyi di balik status orang.', 'Saya baca, lalu kebanyakan mikir cara balasnya.', 'Kuota saya sedang puasa.', 'Tadi mau balas, malah dicolek kasur.'],
  nolak: ['Aku mau banget, tapi kasurku cemburu.', 'Hari itu aku sudah ada janji dengan rebahan.', 'Dompetku minta cuti.', 'Aku lagi menjalani program anti-keluar-rumah.', 'Jadwalku sudah penuh... penuh pura-pura sibuk.'],
};
async function alasan({ sock, msg, args, cfg }) {
  const k = String(args[0] || '').toLowerCase();
  const key = ALASAN[k] ? k : pick(Object.keys(ALASAN));
  return send(sock, msg, `🙏 *ALASAN (${key})*\n\n"${pick(ALASAN[key])}"\n\n_Jenis: ${Object.keys(ALASAN).join(' / ')}. Contoh: ${cfg.prefix}alasan telat_`);
}

// ---------- teks lucu ----------
const textOf = (args, msg) => (args.join(' ').trim() || quotedText(msg).trim()).slice(0, 800);
async function mocking({ sock, msg, args, cfg }) {
  const t = textOf(args, msg);
  if (!t) return send(sock, msg, `🤡 Format: ${cfg.prefix}mocking <teks> (atau balas pesan)`);
  let n = 0;
  const out = [...t].map((c) => (/[a-z]/i.test(c) ? (n++ % 2 ? c.toUpperCase() : c.toLowerCase()) : c)).join('');
  return send(sock, msg, `🤡 ${out}`);
}
async function vokal({ sock, msg, args, cfg }) {
  const h = String(args[0] || '').toLowerCase();
  const rest = args.slice(1).join(' ').trim() || quotedText(msg).trim();
  if (!/^[aiueo]$/.test(h) || !rest) return send(sock, msg, `🔤 Format: ${cfg.prefix}vokal <a/i/u/e/o> <teks>\nContoh: ${cfg.prefix}vokal i selamat pagi → silimit pigi`);
  const out = rest.slice(0, 800).replace(/[aiueo]/g, h).replace(/[AIUEO]/g, h.toUpperCase());
  return send(sock, msg, `🔤 ${out}`);
}
const MORSE = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
async function morse({ sock, msg, args, cfg }) {
  const t = textOf(args, msg);
  if (!t) return send(sock, msg, `📡 Format: ${cfg.prefix}morse <teks> (atau tempel kode morse untuk diterjemahkan)`);
  if (/^[.\-\/\s]+$/.test(t)) {
    const out = t.split(/\s*\/\s*|\s{3,}/).map((w) => w.trim().split(/\s+/).map((c) => MORSE_REV[c] || '?').join('')).join(' ');
    return send(sock, msg, `📡 ${out}`);
  }
  const out = t.toLowerCase().split(/\s+/).map((w) => [...w].map((c) => MORSE[c]).filter(Boolean).join(' ')).filter(Boolean).join(' / ');
  return send(sock, msg, `📡 ${out || 'Tidak ada huruf yang bisa diubah.'}`);
}

// ---------- interaksi bercanda ----------
const AKSI = {
  tampar: ['🪭', ['{a} menampar {b} pelan pakai bantal empuk 🛏️', '{a} mengibaskan kipas ke arah {b}, wussh! 🪭', '{a} menepuk {b} pakai guling. Pelan, kok 😆']],
  pukul: ['🎈', ['{a} memukul {b} pakai balon, pletak! 🎈', '{a} melempar bantal ke {b}. Kena! 🛏️', '{a} mengetok kepala {b} pakai spons kue 🧽']],
  cubit: ['🤏', ['{a} mencubit pipi {b} gemas 🥹', '{a} menjawil hidung {b}, "tut!" 👃', '{a} mencubit lengan {b} sambil bilang "gemessss" 🤏']],
};
function aksi(name) {
  const [emo, texts] = AKSI[name];
  return async ({ sock, msg, cfg }) => {
    const me = senderJid(msg);
    const t = targets(msg)[0];
    if (!t) return send(sock, msg, `${emo} Tag atau balas pesan orangnya. Contoh: ${cfg.prefix}${name} @budi`);
    if (digits(t) === digits(me)) return send(sock, msg, `${emo} ${tag(me)} ${name} diri sendiri... sudah, sudah, peluk diri dulu 🤗`, [me]);
    return send(sock, msg, `${emo} ${pick(texts).replace('{a}', tag(me)).replace('{b}', tag(t))}`, [me, t]);
  };
}

const commands = {
  kerangajaib, kerang: kerangajaib, paling, penghargaan, gosip, superpower, hewanku, profesi, rapor, alasan,
  mocking, ejek: mocking, vokal, morse,
  tampar: aksi('tampar'), pukul: aksi('pukul'), cubit: aksi('cubit'),
};
for (const k of Object.keys(METER)) commands[k] = meter(k);

module.exports = { commands, METER_NAMES: Object.keys(METER) };
