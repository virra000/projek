// Seru-seruan grup tahap 4 (murni JavaScript, state di memori, hilang saat bot restart):
//   !wordle [stop]              tebak kata 5 huruf ala Wordle, ramai-ramai satu grup (6 kesempatan)
//   !cerita mulai [tema]        cerita sambung: tiap orang menambah satu kalimat lewat !lanjut
//   !lanjut <kalimat>           tambah kalimat ke cerita (tidak boleh dua kali berturut-turut)
//   !cerita selesai             bacakan cerita lengkap
//   !benarsalah                 fakta atau hoax? pertama yang menjawab benar menang XP
//   !ramalan [@orang]           ramalan harian: rejeki, cinta, karier, kesehatan + angka/warna hoki
//   !peluk !tos !colek !elus !semangati @orang   interaksi manis/lucu antar anggota
//   !bj / !hit / !stand         blackjack (21) melawan Romabot
const crypto = require('crypto');
const quiz = require('./quiz');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const WIB = 7 * 3600 * 1000;
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
const seeded = (text, salt) =>
  crypto.createHash('md5').update(`${today()}|${salt}|${text}`).digest().readUInt32BE(0) / 0x100000000;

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
const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const sendJid = (sock, jid, text, mentions) =>
  sock.sendMessage(jid, mentions && mentions.length ? { text, mentions } : { text }).catch(() => {});
const onlyGroup = (sock, msg) => send(sock, msg, '👥 Fitur ini cuma seru kalau dimainkan di grup. Ajak Romabot ke grupmu, ya!');

// ======================= Wordle =======================
const WORDLE_WORDS = [
  'bulan', 'hujan', 'angin', 'pasir', 'tanah', 'bukit', 'sawah', 'kebun', 'pagar', 'jalan', 'lampu', 'kursi',
  'kasur', 'kipas', 'tinta', 'gelas', 'garam', 'bakso', 'tempe', 'sayur', 'mangga', 'jeruk', 'salak', 'nanas',
  'cabai', 'kecap', 'matang', 'manis', 'pedas', 'pahit', 'segar', 'panas', 'hangat', 'gajah', 'zebra', 'panda',
  'katak', 'semut', 'lebah', 'singa', 'udang', 'kodok', 'domba', 'bebek', 'teman', 'kawan', 'cinta', 'rindu',
  'sedih', 'marah', 'canda', 'mimpi', 'tidur', 'makan', 'minum', 'mandi', 'tulis', 'kerja', 'libur', 'siang',
  'malam', 'senja', 'fajar', 'waktu', 'tahun', 'murid', 'kelas', 'ujian', 'nilai', 'pintar', 'rajin', 'malas',
  'bagus', 'indah', 'besar', 'kecil', 'cepat', 'lambat', 'kuat', 'lemah', 'berat', 'tebal', 'tipis', 'dekat',
  'jauh', 'ramai', 'sepi', 'bersih', 'kotor', 'mudah', 'susah', 'benar', 'salah', 'hijau', 'merah', 'putih',
  'hitam', 'bunga', 'pulau', 'danau', 'sungai', 'pantai', 'hutan', 'kayu', 'batu', 'awan', 'petir', 'surga',
  'dunia', 'sapu', 'ember', 'pisau', 'garpu', 'topi', 'sepatu', 'kaos', 'jaket', 'tenda', 'perahu', 'kapal',
  'motor', 'mobil', 'kabel', 'radio', 'layar', 'musik', 'lagu', 'nada', 'drama', 'film', 'komik', 'novel',
].filter((w) => /^[a-z]{5}$/.test(w));
const WORDLE_MAX = 6;
const WORDLE_IDLE_MS = 15 * 60 * 1000;
const wordle = new Map(); // jid -> { word, rows, timer }

function wordleScore(guess, word) {
  const res = Array(5).fill('⬛');
  const left = {};
  for (let i = 0; i < 5; i++) {
    if (guess[i] === word[i]) res[i] = '🟩';
    else left[word[i]] = (left[word[i]] || 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (res[i] === '🟩') continue;
    if (left[guess[i]] > 0) {
      res[i] = '🟨';
      left[guess[i]]--;
    }
  }
  return res.join('');
}
function wordleBoard(g) {
  return g.rows.map((r) => `${r.score}  ${r.guess.toUpperCase().split('').join(' ')}`).join('\n');
}
function wordleEnd(jid) {
  const g = wordle.get(jid);
  if (g) clearTimeout(g.timer);
  wordle.delete(jid);
}
function wordleArm(sock, jid, ms = WORDLE_IDLE_MS) {
  const g = wordle.get(jid);
  if (!g) return;
  clearTimeout(g.timer);
  g.exp = Date.now() + ms;
  g.timer = setTimeout(() => {
    if (wordle.get(jid) === g) {
      wordle.delete(jid);
      sendJid(require('./persist').sock() || sock, jid, `⏰ *WORDLE* berhenti karena sepi. Katanya tadi: *${g.word.toUpperCase()}*`);
    }
  }, ms);
  if (g.timer.unref) g.timer.unref();
}
// Dilanjutkan setelah bot (re)connect: jam sepi dimulai ulang supaya permainan tidak mati gara-gara bot sempat putus.
require('./persist').register('wordle', {
  dump: () => ({ wordle }),
  load: (d) => { for (const [k, v] of d.wordle || []) wordle.set(k, v); },
  resume: (sock) => {
    for (const [jid, g] of [...wordle]) {
      if (Date.now() - (g.exp || 0) > 6 * 3600 * 1000) wordle.delete(jid);
      else wordleArm(sock, jid);
    }
  },
});
async function wordleCmd({ sock, msg, args, cfg }) {
  const jid = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const g = wordle.get(jid);
  if (sub === 'stop' || sub === 'nyerah') {
    if (!g) return send(sock, msg, 'Tidak ada Wordle yang sedang berjalan.');
    wordleEnd(jid);
    return send(sock, msg, `🏳️ Wordle dihentikan. Katanya: *${g.word.toUpperCase()}*`);
  }
  if (g) {
    return send(
      sock,
      msg,
      `🔤 *WORDLE* sedang berjalan (${g.rows.length}/${WORDLE_MAX})\n\n${g.rows.length ? wordleBoard(g) : '_Belum ada tebakan._'}\n\nKetik kata 5 huruf langsung di chat. Berhenti: ${cfg.prefix}wordle stop`
    );
  }
  const word = pick(WORDLE_WORDS);
  const ng = { word, rows: [], timer: null };
  wordle.set(jid, ng);
  wordleArm(sock, jid);
  return send(
    sock,
    msg,
    `🔤 *WORDLE ROMABOT*\n\nTebak kata *5 huruf* (bahasa Indonesia). Siapa saja boleh menebak, ${WORDLE_MAX} kesempatan untuk satu grup!\n\n🟩 huruf benar & posisi benar\n🟨 huruf ada tapi posisinya salah\n⬛ huruf tidak ada\n\nKetik tebakanmu langsung di chat (tanpa tanda perintah).`
  );
}
async function onMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  const g = wordle.get(jid);
  if (!g) return false;
  const guess = String(text || '').trim().toLowerCase();
  if (!/^[a-z]{5}$/.test(guess)) return false;
  if (g.rows.some((r) => r.guess === guess)) {
    await send(sock, msg, `Kata *${guess.toUpperCase()}* sudah ditebak tadi, coba kata lain.`);
    return true;
  }
  const who = senderJid(msg);
  g.rows.push({ guess, score: wordleScore(guess, g.word) });
  wordleArm(sock, jid);
  if (guess === g.word) {
    wordleEnd(jid);
    await send(sock, msg, `🎉 *BENAR!* ${tag(who)} menebak *${g.word.toUpperCase()}* di percobaan ke-${g.rows.length}!\n\n${wordleBoard(g)}`, [who]);
    return true;
  }
  if (g.rows.length >= WORDLE_MAX) {
    wordleEnd(jid);
    await send(sock, msg, `😵 *KALAH!* Kesempatan habis. Katanya: *${g.word.toUpperCase()}*\n\n${wordleBoard(g)}\n\n_Main lagi: !wordle_`);
    return true;
  }
  await send(sock, msg, `${wordleBoard(g)}\n\nPercobaan ${g.rows.length}/${WORDLE_MAX}`);
  return true;
}

// ======================= Cerita sambung =======================
const CERITA_MAX = 40;
const CERITA_IDLE_MS = 30 * 60 * 1000;
const cerita = new Map(); // jid -> { tema, lines: [{who, text}], t }

require('./persist').register('cerita', {
  dump: () => ({ cerita }),
  load: (d) => { for (const [k, v] of d.cerita || []) cerita.set(k, v); },
});

const ceritaLive = (jid) => {
  const c = cerita.get(jid);
  if (c && Date.now() - c.t > CERITA_IDLE_MS) {
    cerita.delete(jid);
    return null;
  }
  return c || null;
};
async function ceritaCmd({ sock, msg, args, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const c = ceritaLive(jid);
  if (sub === 'mulai') {
    if (c) return send(sock, msg, `📖 Masih ada cerita yang berjalan (${c.lines.length} kalimat). Lanjutkan dengan ${cfg.prefix}lanjut, atau akhiri dengan ${cfg.prefix}cerita selesai.`);
    const tema = args.slice(1).join(' ').trim().slice(0, 80);
    const awal = pick([
      'Pada suatu malam yang aneh, lampu seluruh kota mendadak padam...',
      'Tidak ada yang tahu kenapa grup ini tiba-tiba ditutup pintunya dari dalam...',
      'Pagi itu, sebuah amplop misterius tergeletak di depan pintu...',
      'Seekor kucing berjalan masuk ke kelas sambil membawa peta harta karun...',
      'Di ujung gang sempit itu, ada warung yang hanya buka jam 3 pagi...',
    ]);
    cerita.set(jid, { tema, lines: [{ who: null, text: awal }], t: Date.now() });
    return send(sock, msg, `📖 *CERITA SAMBUNG*${tema ? `\nTema: _${tema}_` : ''}\n\n${awal}\n\nSiapa saja bisa meneruskan: ${cfg.prefix}lanjut <satu kalimat>\n(Tidak boleh dua kali berturut-turut ya!) Selesai: ${cfg.prefix}cerita selesai`);
  }
  if (sub === 'selesai' || sub === 'stop' || sub === 'baca') {
    if (!c) return send(sock, msg, `Belum ada cerita. Mulai dengan ${cfg.prefix}cerita mulai [tema]`);
    if (c.lines.length < 3) return send(sock, msg, 'Ceritanya masih terlalu pendek, tambah dulu beberapa kalimat lewat !lanjut.');
    cerita.delete(jid);
    const who = [...new Set(c.lines.map((l) => l.who).filter(Boolean))];
    return send(
      sock,
      msg,
      `📚 *CERITA JADI!*${c.tema ? ` — _${c.tema}_` : ''}\n\n${c.lines.map((l) => l.text).join(' ')}\n\n✍️ Penulis: ${who.map(tag).join(', ') || '-'}\n_TAMAT_ 🎬`,
      who
    );
  }
  if (!c) return send(sock, msg, `📖 *CERITA SAMBUNG*\n\nBikin cerita ramai-ramai, satu kalimat per orang.\n${cfg.prefix}cerita mulai [tema]  →  mulai\n${cfg.prefix}lanjut <kalimat>      →  sambung cerita\n${cfg.prefix}cerita selesai      →  bacakan hasilnya`);
  return send(sock, msg, `📖 *Cerita saat ini* (${c.lines.length} kalimat)\n\n${c.lines.map((l) => l.text).join(' ')}\n\nLanjutkan dengan ${cfg.prefix}lanjut <kalimat>`);
}
async function lanjut({ sock, msg, args, cfg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const jid = msg.key.remoteJid;
  const c = ceritaLive(jid);
  if (!c) return send(sock, msg, `Belum ada cerita. Mulai dengan ${cfg.prefix}cerita mulai [tema]`);
  const text = args.join(' ').trim();
  if (!text) return send(sock, msg, `Format: ${cfg.prefix}lanjut <satu kalimat>`);
  if (text.length > 200) return send(sock, msg, 'Kalimatnya kepanjangan, maksimal 200 huruf ya.');
  const who = senderJid(msg);
  const last = c.lines[c.lines.length - 1];
  if (last.who && digits(last.who) === digits(who)) return send(sock, msg, 'Giliran orang lain dulu, ya! Kamu baru saja menambah kalimat 😄');
  c.lines.push({ who, text });
  c.t = Date.now();
  if (c.lines.length >= CERITA_MAX) {
    cerita.delete(jid);
    const ws = [...new Set(c.lines.map((l) => l.who).filter(Boolean))];
    return send(sock, msg, `📚 *CERITA JADI!* (sudah ${CERITA_MAX} kalimat)\n\n${c.lines.map((l) => l.text).join(' ')}\n\n✍️ Penulis: ${ws.map(tag).join(', ')}\n_TAMAT_ 🎬`, ws);
  }
  return send(sock, msg, `✍️ Kalimat ke-${c.lines.length} dari ${tag(who)} masuk!\n\n_...${text}_\n\nSiapa yang melanjutkan?`, [who]);
}

// ======================= Benar atau salah =======================
const BS = [
  ['Madu yang disimpan dengan baik hampir tidak pernah basi.', true],
  ['Tembok Besar China terlihat jelas dengan mata telanjang dari Bulan.', false],
  ['Gurita punya tiga jantung.', true],
  ['Petir tidak pernah menyambar tempat yang sama dua kali.', false],
  ['Secara botani, pisang termasuk buah beri (berry).', true],
  ['Manusia hanya memakai 10% otaknya.', false],
  ['Indonesia punya lebih dari 17.000 pulau.', true],
  ['Kelelawar adalah hewan buta.', false],
  ['Jerapah dan manusia sama-sama punya 7 ruas tulang leher.', true],
  ['Lidah manusia punya area terpisah untuk tiap rasa, misalnya manis hanya di ujung lidah.', false],
  ['Ibu kota Australia adalah Canberra.', true],
  ['Kecoa bisa bertahan hidup beberapa hari tanpa kepala.', true],
  ['Sidik jari koala sangat mirip dengan sidik jari manusia.', true],
  ['Rambut dan kuku terus tumbuh setelah seseorang meninggal.', false],
  ['Komodo di alam liar hanya ditemukan di Indonesia.', true],
  ['Bunglon berganti warna terutama untuk menyamar dari pemangsa.', false],
  ['Es mengapung di air karena massa jenisnya lebih kecil daripada air cair.', true],
  ['Mencabut satu uban akan membuat tumbuh dua uban baru.', false],
  ['Cahaya Matahari butuh sekitar 8 menit untuk sampai ke Bumi.', true],
  ['Kentang berasal dari Indonesia.', false],
  ['Venus adalah planet terpanas di tata surya.', true],
  ['Semut bernapas dengan paru-paru.', false],
  ['Pulau Jawa adalah pulau terluas di Indonesia.', false],
  ['Hiu termasuk ikan bertulang rawan.', true],
  ['Lumba-lumba termasuk golongan ikan.', false],
  ['Kilat terlihat lebih dulu daripada suara guntur terdengar.', true],
  ['Tomat secara botani adalah buah.', true],
  ['Memotong rambut membuatnya tumbuh lebih cepat atau lebih tebal.', false],
  ['Samudra Pasifik adalah samudra terluas di Bumi.', true],
  ['Matahari mengelilingi Bumi.', false],
];
async function benarsalah(ctx) {
  const [stmt, val] = pick(BS);
  const want = val ? 'benar' : 'salah';
  const yes = ['benar', 'bener', 'betul', 'fakta', 'ya', 'iya', 'true'];
  const no = ['salah', 'hoax', 'hoaks', 'bohong', 'tidak', 'nggak', 'false'];
  return quiz.startCustom(ctx, {
    title: 'benar atau salah',
    text: `🕵️ *FAKTA ATAU HOAX?*\n\n"${stmt}"\n\nKetik *benar* atau *salah*. Pertama yang menjawab tepat menang! Waktu 30 detik.`,
    display: want.toUpperCase(),
    match: (t) => {
      const x = String(t).trim().toLowerCase();
      return (val ? yes : no).includes(x);
    },
    hintText: 'Pikirkan baik-baik, cuma ada dua kemungkinan 😄',
    timeoutMs: 30000,
    reward: 8,
  });
}

// ======================= Ramalan harian =======================
const RAMALAN = {
  rejeki: ['💰 Rejeki', [
    ['Dompet agak seret, tahan godaan checkout.', 'Hati-hati pengeluaran kecil yang diam-diam menumpuk.'],
    ['Biasa saja, cukup untuk jajan dan bayar kewajiban.', 'Ada rezeki kecil, jangan lupa disyukuri.'],
    ['Stabil. Cocok buat mulai menabung sedikit demi sedikit.', 'Ada peluang tambahan, asal mau bergerak.'],
    ['Kabar baik soal uang mungkin mampir hari ini.', 'Usaha kecilmu mulai kelihatan hasilnya.'],
    ['Rezeki nomplok! Tapi jangan langsung habis dibelanjakan.', 'Hari yang sangat bagus untuk urusan uang.'],
  ]],
  cinta: ['💘 Cinta', [
    ['Sebaiknya fokus ke diri sendiri dulu hari ini.', 'Jangan baper berlebihan, balasan chat bukan segalanya.'],
    ['Santai saja, tidak ada drama berarti.', 'Ngobrol ringan lebih baik daripada kode-kodean.'],
    ['Ada yang diam-diam memperhatikanmu.', 'Cocok untuk menyapa duluan.'],
    ['Suasana hati hangat, hubungan makin dekat.', 'Satu pesan manis bisa mengubah harinya.'],
    ['Aura cintamu bersinar, jangan sia-siakan!', 'Hari terbaik untuk berani bilang yang sebenarnya.'],
  ]],
  karier: ['💼 Karier/Sekolah', [
    ['Banyak rintangan kecil, tarik napas dan kerjakan satu per satu.', 'Jangan menunda tugas, nanti menumpuk.'],
    ['Lancar kalau fokus. Matikan notifikasi sebentar.', 'Hari yang cukup netral, kerjakan yang wajib dulu.'],
    ['Ide segarmu layak didengar, sampaikan saja.', 'Kerja sama tim berjalan mulus.'],
    ['Ada pujian atau kabar baik dari atasan/guru.', 'Hasil kerja kerasmu mulai diperhatikan.'],
    ['Waktunya bersinar! Ambil kesempatan yang datang.', 'Semua urusan terasa dimudahkan hari ini.'],
  ]],
  sehat: ['🍀 Kesehatan', [
    ['Badan minta istirahat, jangan begadang dulu.', 'Perbanyak minum air putih, ya.'],
    ['Cukup bugar, tapi jangan lupa makan teratur.', 'Sempatkan peregangan sebentar.'],
    ['Energi lumayan. Jalan kaki sebentar pasti enak.', 'Tidur cukup malam ini akan sangat membantu.'],
    ['Fit dan semangat sepanjang hari.', 'Mood bagus, badan ikut enak.'],
    ['Prima! Kamu bisa mengerjakan apa saja hari ini.', 'Tenaga penuh, manfaatkan sebaik-baiknya.'],
  ]],
};
const WARNA = ['Merah', 'Biru', 'Hijau', 'Kuning', 'Ungu', 'Oranye', 'Putih', 'Hitam', 'Pink', 'Cokelat', 'Abu-abu', 'Tosca'];
async function ramalan({ sock, msg }) {
  const t = targets(msg)[0] || senderJid(msg);
  const key = digits(t);
  const lines = Object.entries(RAMALAN).map(([k, [label, lv]]) => {
    const r = seeded(key, 'ramalan-' + k);
    const star = Math.min(4, Math.floor(r * 5));
    const txt = lv[star][Math.floor(seeded(key, 'ramalan-t-' + k) * 2)];
    return `${label}  ${'⭐'.repeat(star + 1)}${'▫️'.repeat(4 - star)}\n_${txt}_`;
  });
  const angka = 1 + Math.floor(seeded(key, 'ramalan-angka') * 99);
  const warna = WARNA[Math.floor(seeded(key, 'ramalan-warna') * WARNA.length)];
  const jam = String(Math.floor(seeded(key, 'ramalan-jam') * 24)).padStart(2, '0') + ':00';
  return send(
    sock,
    msg,
    `🔮 *RAMALAN HARIAN* ${tag(t)}\n\n${lines.join('\n\n')}\n\n🎯 Angka hoki: *${angka}*\n🎨 Warna hoki: *${warna}*\n⏰ Jam beruntung: *${jam} WIB*\n\n_Cuma hiburan, jangan dipercaya serius. Berlaku sampai tengah malam WIB._`,
    [t]
  );
}

// ======================= Interaksi (peluk, tos, ...) =======================
const AKSI = {
  peluk: ['🤗', [
    '{a} memeluk {b} erat-erat. Hangatnya sampai ke hati~',
    '{a} merentangkan tangan lalu memeluk {b}. Pelukan paling nyaman sedunia!',
    '{a} memberi pelukan beruang untuk {b} 🐻',
  ]],
  tos: ['🙌', [
    '{a} dan {b} tos kompak! *PLAK!* Mantap!',
    '{a} mengajak {b} tos tinggi. Tim paling solid!',
    '*PLAK!* {a} tos {b}. Satu grup ikut bangga!',
  ]],
  colek: ['👉', [
    '{a} mencolek {b} pelan-pelan. Woy, jangan melamun!',
    '{a} colek-colek {b}: "Halo, masih hidup?"',
    '{a} mencolek bahu {b} sambil pura-pura tidak tahu.',
  ]],
  elus: ['🫶', [
    '{a} mengelus kepala {b}. Anak baik, anak baik~',
    '{a} menepuk-nepuk kepala {b}: "Sudah, sudah, kamu hebat."',
    '{a} mengelus {b} penuh sayang 🥹',
  ]],
  semangati: ['💪', [
    '{a} menyemangati {b}: "Kamu pasti bisa! Satu langkah lagi!"',
    '{a} menepuk punggung {b}: "Pelan-pelan juga tidak apa, yang penting jalan terus."',
    '{a} berteriak untuk {b}: "SEMANGAAAT! Kami semua di belakangmu!" 📣',
  ]],
};
function aksi(name) {
  const [emo, texts] = AKSI[name];
  return async ({ sock, msg, cfg }) => {
    const me = senderJid(msg);
    const t = targets(msg)[0];
    if (!t) return send(sock, msg, `${emo} Tag atau balas pesan orangnya. Contoh: ${cfg.prefix}${name} @budi`);
    if (digits(t) === digits(me)) {
      return send(sock, msg, `${emo} ${tag(me)} ${name === 'peluk' ? 'memeluk dirinya sendiri' : name + ' diri sendiri'}... tidak apa-apa, kamu pantas disayangi 🥺`, [me]);
    }
    return send(sock, msg, `${emo} ${pick(texts).replace('{a}', tag(me)).replace('{b}', tag(t))}`, [me, t]);
  };
}

// ======================= Blackjack =======================
const BJ_IDLE_MS = 5 * 60 * 1000;
const bj = new Map(); // `${jid}|${digits}` -> { deck, p, d, t }

require('./persist').register('blackjack', {
  dump: () => ({ bj }),
  load: (d) => { for (const [k, v] of d.bj || []) bj.set(k, v); },
});
const SUITS = ['♠️', '♥️', '♦️', '♣️'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
function newDeck() {
  const d = [];
  for (const s of SUITS) for (const r of RANKS) d.push({ r, s });
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
function bjTotal(hand) {
  let sum = 0;
  let aces = 0;
  for (const c of hand) {
    if (c.r === 'A') { aces++; sum += 11; } else if ('JQK'.includes(c.r) || c.r === '10') sum += 10; else sum += Number(c.r);
  }
  while (sum > 21 && aces > 0) { sum -= 10; aces--; }
  return sum;
}
const bjShow = (hand) => hand.map((c) => `${c.r}${c.s}`).join(' ');
const bjKey = (msg) => `${msg.key.remoteJid}|${digits(senderJid(msg))}`;
function bjLive(msg) {
  const k = bjKey(msg);
  const g = bj.get(k);
  if (g && Date.now() - g.t > BJ_IDLE_MS) {
    bj.delete(k);
    return null;
  }
  return g || null;
}
async function bjStart({ sock, msg, cfg }) {
  if (bjLive(msg)) return bjStatus(sock, msg, cfg, 'Kamu masih punya permainan yang berjalan:');
  const deck = newDeck();
  const g = { deck, p: [deck.pop(), deck.pop()], d: [deck.pop(), deck.pop()], t: Date.now() };
  bj.set(bjKey(msg), g);
  if (bjTotal(g.p) === 21) return bjFinish(sock, msg, g, 'natural');
  return bjStatus(sock, msg, cfg, '🃏 *BLACKJACK*');
}
function bjStatus(sock, msg, cfg, head) {
  const g = bjLive(msg);
  const who = senderJid(msg);
  return send(
    sock,
    msg,
    `${head}\n\n${tag(who)}: ${bjShow(g.p)}  = *${bjTotal(g.p)}*\nBandar: ${g.d[0].r}${g.d[0].s} 🂠\n\n${cfg.prefix}hit = ambil kartu · ${cfg.prefix}stand = berhenti`,
    [who]
  );
}
async function bjHit({ sock, msg, cfg }) {
  const g = bjLive(msg);
  if (!g) return send(sock, msg, `Belum ada permainan. Mulai dengan ${cfg.prefix}bj`);
  g.t = Date.now();
  g.p.push(g.deck.pop());
  if (bjTotal(g.p) > 21) return bjFinish(sock, msg, g, 'bust');
  if (bjTotal(g.p) === 21) return bjStand({ sock, msg, cfg });
  return bjStatus(sock, msg, cfg, '🃏 Kartu baru!');
}
async function bjStand({ sock, msg, cfg }) {
  const g = bjLive(msg);
  if (!g) return send(sock, msg, `Belum ada permainan. Mulai dengan ${cfg.prefix}bj`);
  while (bjTotal(g.d) < 17) g.d.push(g.deck.pop());
  return bjFinish(sock, msg, g, 'stand');
}
function bjFinish(sock, msg, g, how) {
  bj.delete(bjKey(msg));
  const p = bjTotal(g.p);
  const d = bjTotal(g.d);
  const who = senderJid(msg);
  let verdict;
  if (how === 'bust') verdict = '💥 *BUST!* Kartumu lewat dari 21. Bandar menang.';
  else if (how === 'natural' && bjTotal(g.d) !== 21) verdict = '🎉 *BLACKJACK!* 21 langsung, kamu menang!';
  else if (d > 21) verdict = '🎉 Bandar bust! Kamu menang!';
  else if (p > d) verdict = '🎉 Kamu menang!';
  else if (p < d) verdict = '😔 Bandar menang.';
  else verdict = '🤝 Seri.';
  return send(
    sock,
    msg,
    `🃏 *BLACKJACK — HASIL*\n\n${tag(who)}: ${bjShow(g.p)}  = *${p}*\nBandar: ${bjShow(g.d)}  = *${d}*\n\n${verdict}\n\n_Main lagi: !bj_`,
    [who]
  );
}

// ======================= Daftar perintah =======================
const commands = {
  wordle: wordleCmd,
  cerita: ceritaCmd,
  lanjut,
  benarsalah,
  ramalan,
  peluk: aksi('peluk'),
  tos: aksi('tos'),
  colek: aksi('colek'),
  elus: aksi('elus'),
  semangati: aksi('semangati'),
  bj: bjStart,
  hit: bjHit,
  stand: bjStand,
};
commands.sambung = lanjut;
commands.factcheck = benarsalah;
commands.hoax = benarsalah;
commands.ramal = ramalan;
commands.hug = commands.peluk;
commands.highfive = commands.tos;
commands.blackjack = bjStart;
commands['21'] = bjStart;

module.exports = { commands, onMessage };
