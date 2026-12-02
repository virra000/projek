// Seru-seruan grup tahap 2 (murni JavaScript, tanpa data tersimpan, semua cuma buat lucu-lucuan):
//   !bagitim [jumlah]       : bagi anggota grup jadi beberapa tim acak (bawaan 2 tim)
//   !polling pertanyaan | pilihan1 | pilihan2 ... : bikin polling bawaan WhatsApp
//   !cekjodoh @a @b         : persen kecocokan dua orang (hasil tetap seharian)
//   !zodiak <nama zodiak>   : ramalan zodiak harian (tetap seharian)
//   !pantun                 : pantun acak (jenaka / nasihat / cinta)
//   !mvp                    : pemain terbaik grup hari ini (tetap seharian) + alasan lucu
//   !arisan                 : kocok urutan arisan seluruh anggota grup
const crypto = require('crypto');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');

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

function shuffle(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

// Tanggal hari ini (WIB), supaya hasil "harian" tetap sama sampai besok.
const today = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
function seeded(text, salt) {
  const h = crypto.createHash('md5').update(`${today()}|${salt}|${text}`).digest();
  return h.readUInt32BE(0) / 0x100000000;
}

// ---------- !bagitim ----------
const TIM_NAMA = ['🔥 Tim Api', '🌊 Tim Air', '⚡ Tim Petir', '🌿 Tim Daun', '🌙 Tim Bulan', '☀️ Tim Matahari'];

async function bagitim({ sock, msg, args, cfg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  const n = Math.min(6, Math.max(2, parseInt(args[0], 10) || 2));
  if (m.length < n) return send(sock, msg, `Anggota grup kurang untuk dibagi ${n} tim.`);
  const teams = Array.from({ length: n }, () => []);
  shuffle(m).forEach((j, i) => teams[i % n].push(j));
  const body = teams.map((t, i) => `${TIM_NAMA[i]} (${t.length})\n${t.map(tag).join(' ')}`).join('\n\n');
  return send(sock, msg, `🎲 *PEMBAGIAN TIM ACAK*\n\n${body}\n\n_Tidak bisa protes, Romabot sudah mengocok adil! Ulangi: ${cfg.prefix}bagitim ${n}_`, m);
}

// ---------- !polling ----------
async function polling({ sock, msg, args, cfg, reply }) {
  const parts = args.join(' ').split('|').map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) {
    return reply(`📊 Format: ${cfg.prefix}polling pertanyaan | pilihan 1 | pilihan 2 | ...\nContoh: ${cfg.prefix}polling Makan apa malam ini? | Bakso | Nasi goreng | Mie ayam`);
  }
  const [name, ...opts] = parts;
  const values = [...new Set(opts)].slice(0, 12).map((o) => o.slice(0, 100));
  if (values.length < 2) return reply('Butuh minimal 2 pilihan yang berbeda.');
  return sock.sendMessage(msg.key.remoteJid, { poll: { name: name.slice(0, 200), values, selectableCount: 1 } }, { quoted: msg });
}

// ---------- !cekjodoh ----------
const JODOH = [
  [90, 'Serasi banget! Tinggal sebar undangan 💍'],
  [70, 'Cocok, tinggal diseriusin 💘'],
  [50, 'Lumayan, perlu saling sabar 😉'],
  [30, 'Banyak PR, tapi cinta butuh perjuangan 🌱'],
  [0, 'Mending jadi sahabat aja dulu 🫶'],
];

async function cekjodoh({ sock, msg, cfg }) {
  const t = targets(msg);
  if (t.length < 1) {
    return send(sock, msg, `💞 Format: ${cfg.prefix}cekjodoh @orang1 @orang2\n(atau @orang saja untuk dicek denganmu)`);
  }
  const [a, b] = t.length >= 2 ? [t[0], t[1]] : [senderJid(msg), t[0]];
  const key = [digits(a), digits(b)].sort().join('+');
  const pct = Math.floor(seeded(key, 'jodoh') * 101);
  const verdict = JODOH.find(([min]) => pct >= min)[1];
  const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
  return send(sock, msg, `💞 *CEK JODOH*\n\n${tag(a)}  ❤️  ${tag(b)}\n\n[${bar}] *${pct}%*\n${verdict}\n\n_Hasil tetap seharian. Jangan baper ya!_`, [a, b]);
}

// ---------- !zodiak ----------
const ZODIAK = {
  aries: '♈', taurus: '♉', gemini: '♊', cancer: '♋', leo: '♌', virgo: '♍',
  libra: '♎', scorpio: '♏', sagitarius: '♐', capricorn: '♑', aquarius: '♒', pisces: '♓',
};
const ZALIAS = { sagittarius: 'sagitarius', kanker: 'cancer', singa: 'leo', kembar: 'gemini', banteng: 'taurus', domba: 'aries', perawan: 'virgo', timbangan: 'libra', kalajengking: 'scorpio', panah: 'sagitarius', kambing: 'capricorn', pembawaair: 'aquarius', ikan: 'pisces' };
const ZRAMAL = [
  'Rezeki kecil datang tak terduga, siapkan dompet yang rapi. 💰',
  'Hari ini enak banget buat mulai hal yang sudah lama ditunda. 🚀',
  'Hati-hati ngomong di grup, jempolmu lagi licin. 🙊',
  'Ada orang yang diam-diam mengagumimu. Jangan GR dulu. 😏',
  'Energi lagi tinggi, manfaatkan untuk beres-beres atau olahraga ringan. 💪',
  'Sebaiknya jangan debat soal bubur diaduk atau tidak hari ini. 🥣',
  'Kabar baik datang lewat chat, cek HP-mu lebih sering. 📱',
  'Waktunya istirahat. Tidur cukup lebih penting dari scroll sosmed. 😴',
  'Teman lama bakal muncul tiba-tiba. Siapkan jawaban "apa kabar". 👋',
  'Ide kreatifmu hari ini mengalir deras, catat sebelum lupa. 💡',
];
const ZLUCKY = ['biru', 'merah', 'hijau', 'kuning', 'ungu', 'oranye', 'putih', 'hitam', 'pink'];

async function zodiak({ sock, msg, args, cfg }) {
  const raw = (args[0] || '').toLowerCase().replace(/[^a-z]/g, '');
  const z = ZODIAK[raw] ? raw : ZALIAS[raw];
  if (!z) {
    return send(sock, msg, `🔭 Format: ${cfg.prefix}zodiak <nama>\nPilihan: ${Object.keys(ZODIAK).join(', ')}`);
  }
  const r = (salt) => seeded(z, salt);
  const ramal = ZRAMAL[Math.floor(r('ramal') * ZRAMAL.length)];
  const star = (salt) => '⭐'.repeat(1 + Math.floor(r(salt) * 5));
  return send(
    sock,
    msg,
    `${ZODIAK[z]} *ZODIAK ${z.toUpperCase()}* (${today()})\n\n${ramal}\n\n💖 Cinta: ${star('cinta')}\n💼 Karier: ${star('karier')}\n🍀 Hoki: ${star('hoki')}\n🎨 Warna beruntung: ${ZLUCKY[Math.floor(r('warna') * ZLUCKY.length)]}\n🔢 Angka beruntung: ${Math.floor(r('angka') * 99) + 1}\n\n_Cuma hiburan, jangan dijadikan pegangan hidup._`
  );
}

// ---------- !pantun ----------
const PANTUN = [
  'Pergi ke pasar membeli ikan,\nIkan dibeli dimasak gulai.\nKalau mau jadi orang pintar,\nJangan malas membaca, bukan hanya main HP semalaman.',
  'Buah duku buah manggis,\nDimakan enak di pagi hari.\nKalau rindu jangan menangis,\nChat saja, siapa tahu dibalas nanti.',
  'Kalau ada sumur di ladang,\nBoleh kita menumpang mandi.\nKalau ada umur panjang,\nBoleh kita berjumpa lagi.',
  'Jalan-jalan ke kota Medan,\nJangan lupa beli durian.\nKalau mau jadi teman idaman,\nJangan suka baca doang tanpa balasan.',
  'Anak ayam turun sepuluh,\nMati satu tinggal sembilan.\nKalau hati sudah jatuh,\nKata gombal pun terasa nyaman.',
  'Beli kopi di warung Mbok,\nDiminum sambil lihat awan.\nKalau chat cuma di-read doang,\nHati ini sungguh kecewa, kawan.',
  'Burung camar terbang tinggi,\nHinggap sebentar di tepi dermaga.\nJangan lupa bersyukur setiap hari,\nBiar hidup tenang dan bahagia.',
  'Pagi-pagi makan bubur,\nDitemani teh manis hangat.\nKalau hidup ingin makmur,\nRajin menabung dan rajin berhemat.',
  'Ke pasar beli semangka,\nDibelah dua dimakan bersama.\nKalau grup ini ramai selalu,\nSemua anggotanya pasti bahagia.',
  'Makan nasi lauk tempe,\nTambah sambal semakin mantap.\nKalau mau hidup sehat dan sempurna,\nTidur cukup, jangan begadang tiap malam.',
];

async function pantun({ sock, msg }) {
  return send(sock, msg, `📜 *PANTUN ROMABOT*\n\n${pick(PANTUN)}\n\n_Ketik lagi untuk pantun lainnya!_`);
}

// ---------- !mvp ----------
const MVP_ALASAN = [
  'paling sering bikin grup ramai tanpa disuruh',
  'paling sabar menahan diri buat tidak membalas chat mantan',
  'paling jago memberi reaksi "wkwkwk" di waktu yang tepat',
  'paling rajin read tapi tidak balas',
  'paling lihai ganti topik pembicaraan',
  'paling cepat bilang "gas" kalau ada ajakan makan',
  'paling setia nonton grup dari balik layar',
  'paling kuat begadang demi obrolan receh',
];

async function mvp({ sock, msg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  if (!m.length) return send(sock, msg, 'Belum ada anggota yang bisa dipilih.');
  const gid = msg.key.remoteJid;
  const sorted = m.slice().sort();
  const winner = sorted[Math.floor(seeded(gid, 'mvp') * sorted.length)];
  const alasan = MVP_ALASAN[Math.floor(seeded(gid, 'mvp-alasan') * MVP_ALASAN.length)];
  return send(sock, msg, `🏅 *MVP GRUP HARI INI*\n\nSelamat ${tag(winner)}! 🎉\nKamu terpilih karena ${alasan}.\n\n_Gelar ini berlaku sampai besok. Tidak ada hadiah selain kebanggaan 😎_`, [winner]);
}

// ---------- !arisan ----------
async function arisan({ sock, msg, cfg }) {
  const m = await members(sock, msg);
  if (m === null) return onlyGroup(sock, msg);
  if (m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk arisan.');
  const list = shuffle(m);
  const shown = list.slice(0, 30);
  const lines = shown.map((j, i) => `${i + 1}. ${tag(j)}`);
  const rest = list.length > shown.length ? `\n…dan ${list.length - shown.length} anggota lainnya.` : '';
  return send(sock, msg, `🧧 *KOCOKAN ARISAN*\n\nUrutan penerima arisan:\n${lines.join('\n')}${rest}\n\n_Hasil kocokan Romabot final dan tidak bisa ditawar. Ulangi: ${cfg.prefix}arisan_`, shown);
}

const commands = { bagitim, polling, cekjodoh, zodiak, pantun, mvp, arisan };
commands.tim = bagitim;
commands.vote = polling;
commands.jodoh = cekjodoh;
commands.bintang = zodiak;
commands.kocokarisan = arisan;

module.exports = { commands };
