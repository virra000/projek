// Fitur dari menu referensi:
//   FUN     : halah hilih heleh holoh huluh alay katabijak pantun jadian randomtag siapakah randomnumber
//   RAMALAN : artinama kecocokannama nohoki ramalanjodoh shio tafsirmimpi zodiak
//   OWNER   : self public onlygroup onlyindo anticall autoread autotyping markonline (pengaturan di settings.json)
// Dimuat paling awal di handler.js, jadi perintah dengan nama sama di modul lain tetap menang.
const settings = require('./settings');

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
function hash(s) {
  let h = 2166136261;
  for (const c of String(s).toLowerCase().replace(/\s+/g, '')) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

// Teks target: argumen, atau pesan yang dibalas
function targetText(msg, args) {
  const t = args.join(' ').trim();
  if (t) return t;
  const m = msg.message || {};
  const ci = (m.extendedTextMessage && m.extendedTextMessage.contextInfo) || {};
  const q = ci.quotedMessage || {};
  return (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) ||
    (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '').trim();
}

async function members(sock, msg) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) return null;
  const meta = await sock.groupMetadata(jid);
  return meta.participants.map((p) => p.phoneNumber || p.id).filter((x) => !String(x).endsWith('@lid'));
}

// ---------- FUN ----------
function vowelCmd(name, v) {
  return async ({ msg, args, reply, cfg }) => {
    const t = targetText(msg, args);
    if (!t) return reply(`Ketik ${cfg.prefix}${name} <teks> atau balas pesan dengan ${cfg.prefix}${name}`);
    return reply(t.replace(/[aiueo]/g, v).replace(/[AIUEO]/g, v.toUpperCase()));
  };
}
const ALAY_MAP = { a: '4', i: '1', e: '3', o: '0', s: '5', g: '9', t: '7', b: '8' };
const QUOTES = [
  'Jangan menunggu waktu yang tepat. Mulailah sekarang, nanti waktunya menyesuaikan.',
  'Gagal itu biasa; berhenti mencoba itulah yang membuatmu benar-benar kalah.',
  'Sabar itu bukan berarti diam, tapi tetap berusaha sambil percaya.',
  'Orang hebat dibentuk oleh masalah, bukan oleh kenyamanan.',
  'Hari ini lebih baik dari kemarin, itu sudah cukup.',
  'Rezeki tidak pernah salah alamat, tapi tetap harus dijemput.',
  'Jangan bandingkan bab satumu dengan bab dua puluh orang lain.',
  'Yang kamu rasa lambat hari ini, kelak jadi alasan kamu bersyukur.',
  'Ilmu itu seperti api: makin dibagi, makin terang.',
  'Kerja keras mengalahkan bakat saat bakat tidak bekerja keras.',
  'Tenang bukan berarti kalah. Kadang itu cara terbaik menang.',
  'Satu langkah kecil setiap hari lebih baik daripada lompatan besar sekali setahun.',
  'Kalau tidak bisa jadi yang terbaik, jadilah yang terus belajar.',
  'Bersyukur membuat yang sedikit terasa cukup.',
];
const PANTUN = [
  'Buah duku buah manggis,\nDimakan enak rasa manisnya.\nJangan ragu jangan menangis,\nSemua indah pada waktunya.',
  'Jalan-jalan ke kota Medan,\nJangan lupa beli kain songket.\nKalau mau jadi orang berpendidikan,\nBelajarlah rajin jangan sampai telat.',
  'Pergi ke pasar membeli ikan,\nPulangnya mampir beli sagu.\nKalau rajin belajar dan berdoa,\nPasti sukses di masa depan.',
  'Kemana kuda berlari,\nKalau bukan ke padang rumput.\nKemana hati mencari,\nKalau bukan ke tempat yang lembut.',
  'Burung camar terbang di laut,\nHinggap sebentar di tepi karang.\nHidup sabar jangan sampai takut,\nHari esok pasti lebih terang.',
  'Makan bubur di pagi hari,\nTambah kerupuk rasanya mantap.\nJangan lupa bersyukur setiap hari,\nBiar hidup tenang dan selamat.',
];

// ---------- RAMALAN ----------
const ARTI = ['pemimpin yang bijaksana', 'pembawa kebahagiaan', 'pemberani dan setia', 'cerdas dan penuh ide',
  'penyabar yang dicintai banyak orang', 'pekerja keras berhati lembut', 'pembawa keberuntungan',
  'ceria dan mudah bergaul', 'pelindung orang-orang tersayang', 'pencari ilmu yang tak kenal lelah'];
const SIFAT = ['setia', 'kreatif', 'perfeksionis', 'humoris', 'tenang', 'ambisius', 'penyayang', 'jujur', 'penuh semangat', 'mandiri'];
const SHIO = [
  ['Monyet', 'cerdik, lincah, banyak akal'], ['Ayam', 'rajin, teliti, percaya diri'], ['Anjing', 'setia, jujur, protektif'],
  ['Babi', 'dermawan, santai, tulus'], ['Tikus', 'cerdas, adaptif, hemat'], ['Kerbau', 'sabar, kuat, pekerja keras'],
  ['Macan', 'berani, karismatik, suka tantangan'], ['Kelinci', 'lembut, diplomatis, hati-hati'], ['Naga', 'ambisius, energik, pemimpin'],
  ['Ular', 'bijak, intuitif, misterius'], ['Kuda', 'bebas, ceria, mudah bergaul'], ['Kambing', 'kreatif, penyayang, lembut'],
]; // indeks = tahun % 12
const ZODIAK = [
  ['Capricorn ♑', '22-12', 'disiplin, tekun, realistis'], ['Aquarius ♒', '20-01', 'unik, mandiri, visioner'],
  ['Pisces ♓', '19-02', 'empatik, imajinatif, lembut'], ['Aries ♈', '21-03', 'berani, impulsif, pemimpin'],
  ['Taurus ♉', '20-04', 'sabar, setia, suka kenyamanan'], ['Gemini ♊', '21-05', 'luwes, cerdas, banyak bicara'],
  ['Cancer ♋', '21-06', 'peduli, sensitif, family oriented'], ['Leo ♌', '23-07', 'percaya diri, hangat, dermawan'],
  ['Virgo ♍', '23-08', 'teliti, analitis, rendah hati'], ['Libra ♎', '23-09', 'adil, romantis, diplomatis'],
  ['Scorpio ♏', '23-10', 'intens, misterius, loyal'], ['Sagitarius ♐', '22-11', 'optimis, petualang, jujur'],
];
const MIMPI = {
  ular: 'Ada tantangan/orang yang perlu diwaspadai, tapi bisa juga pertanda rezeki.', air: 'Ketenangan hati atau perubahan emosi.',
  jatuh: 'Rasa cemas atau takut kehilangan kendali.', terbang: 'Keinginan bebas dan pencapaian cita-cita.',
  gigi: 'Kekhawatiran soal diri sendiri atau orang terdekat.', uang: 'Harapan rezeki, atau rasa khawatir soal keuangan.',
  mantan: 'Kenangan lama yang masih membekas.', hujan: 'Berkah, atau pelepasan beban pikiran.',
  kejar: 'Ada masalah yang sedang kamu hindari.', mati: 'Akhir dari suatu fase, bukan harus berarti buruk.',
  rumah: 'Keamanan dan kondisi batinmu.', banjir: 'Emosi yang menumpuk.', ujian: 'Tekanan atau rasa takut gagal.',
  kucing: 'Kemandirian, atau ada yang perlu dijaga.', nikah: 'Komitmen baru atau harapan hubungan.',
};

function zodiacOf(d, m) {
  const val = m * 100 + d;
  const starts = ZODIAK.map((z) => { const [dd, mm] = z[1].split('-').map(Number); return [mm * 100 + dd, z]; });
  // urut dari awal tahun: Capricorn sebelum 20/01 ... lanjut
  let cur = ZODIAK[0];
  for (const [v, z] of starts.slice(1).sort((a, b) => a[0] - b[0])) if (val >= v) cur = z;
  if (val >= 1222) cur = ZODIAK[0];
  return cur;
}

// ---------- OWNER ----------
const flag = (k, def) => !!settings.get(k, def);
function toggle(key, label, def = false) {
  return async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const v = (args[0] || '').toLowerCase();
    if (v !== 'on' && v !== 'off') return reply(`${label} sedang ${flag(key, def) ? 'AKTIF' : 'MATI'}. Pakai: ${cfg.prefix}${key} on/off`);
    settings.set(key, v === 'on');
    return reply(`${label} ${v === 'on' ? 'diaktifkan' : 'dimatikan'}.`);
  };
}

const commands = {
  halah: vowelCmd('halah', 'a'),
  hilih: vowelCmd('hilih', 'i'),
  heleh: vowelCmd('heleh', 'e'),
  holoh: vowelCmd('holoh', 'o'),
  huluh: vowelCmd('huluh', 'u'),
  alay: async ({ msg, args, reply, cfg }) => {
    const t = targetText(msg, args);
    if (!t) return reply(`Ketik ${cfg.prefix}alay <teks> atau balas pesan dengan ${cfg.prefix}alay`);
    return reply(t.split('').map((c, i) => {
      const l = c.toLowerCase();
      if (ALAY_MAP[l] && i % 2 === 0) return ALAY_MAP[l];
      return /[a-z]/i.test(c) ? (i % 2 ? c.toUpperCase() : c.toLowerCase()) : c;
    }).join(''));
  },
  katabijak: async ({ reply }) => reply(`💡 *Kata Bijak*\n\n"${pick(QUOTES)}"`),
  pantun: async ({ reply }) => reply(`📜 *Pantun*\n\n${pick(PANTUN)}`),
  randomnumber: async ({ args, reply }) => {
    let a = parseInt(args[0], 10), b = parseInt(args[1], 10);
    if (!isFinite(a)) { a = 1; b = 100; } else if (!isFinite(b)) { b = a; a = 1; }
    if (a > b) [a, b] = [b, a];
    return reply(`🎲 Angka acak (${a}–${b}): *${a + Math.floor(Math.random() * (b - a + 1))}*`);
  },
  randomtag: async ({ sock, msg, reply }) => {
    const m = await members(sock, msg);
    if (!m) return reply('Perintah ini hanya untuk grup.');
    const j = pick(m);
    return sock.sendMessage(msg.key.remoteJid, { text: `🎯 Terpilih: @${digits(j)}`, mentions: [j] }, { quoted: msg });
  },
  siapakah: async ({ sock, msg, args, reply, cfg }) => {
    const m = await members(sock, msg);
    if (!m) return reply('Perintah ini hanya untuk grup.');
    const j = pick(m);
    const q = args.join(' ').replace(/\?$/, '');
    return sock.sendMessage(msg.key.remoteJid, { text: `🔮 Siapakah ${q || 'yang dimaksud'}? Jawabannya: @${digits(j)}`, mentions: [j] }, { quoted: msg });
  },
  jadian: async ({ sock, msg, reply }) => {
    const m = await members(sock, msg);
    if (!m || m.length < 2) return reply('Perintah ini hanya untuk grup (minimal 2 anggota).');
    const a = pick(m);
    const b = pick(m.filter((x) => x !== a));
    return sock.sendMessage(msg.key.remoteJid, {
      text: `💘 *Jadian hari ini*\n@${digits(a)} ❤️ @${digits(b)}\nCocok: ${hash(digits(a) + digits(b)) % 101}%`,
      mentions: [a, b],
    }, { quoted: msg });
  },

  artinama: async ({ args, reply, cfg }) => {
    const n = args.join(' ').trim();
    if (!n) return reply(`Format: ${cfg.prefix}artinama <nama>`);
    const h = hash(n);
    return reply(`📛 *Arti nama ${n}*\nKamu adalah ${ARTI[h % ARTI.length]}.\nSifat: ${SIFAT[h % SIFAT.length]}, ${SIFAT[(h >>> 3) % SIFAT.length]}, ${SIFAT[(h >>> 6) % SIFAT.length]}.\n_(hanya hiburan)_`);
  },
  kecocokannama: async ({ args, reply, cfg }) => {
    const [a, b] = args.join(' ').split(/\s*[&|+x]\s*|\s+dan\s+/i);
    if (!a || !b) return reply(`Format: ${cfg.prefix}kecocokannama nama1 & nama2`);
    const p = hash([a.trim(), b.trim()].map((x) => x.toLowerCase()).sort().join('|')) % 101;
    return reply(`💞 *Kecocokan nama*\n${a.trim()} & ${b.trim()}: *${p}%*\n${p > 80 ? 'Wah, jodoh banget!' : p > 50 ? 'Lumayan cocok, tinggal usaha.' : 'Perlu banyak sabar ya 😅'}\n_(hanya hiburan)_`);
  },
  ramalanjodoh: async ({ args, reply, cfg }) => {
    const n = args.join(' ').trim();
    if (!n) return reply(`Format: ${cfg.prefix}ramalanjodoh <namamu>`);
    const h = hash(n);
    const ciri = ['berkacamata', 'tinggi', 'humoris', 'pendiam tapi perhatian', 'suka musik', 'rajin ibadah', 'pandai masak', 'sporty'];
    const kapan = ['bulan depan', '3 bulan lagi', 'tahun depan', 'sebentar lagi', 'saat kamu berhenti mencari'];
    return reply(`🔮 *Ramalan jodoh ${n}*\nCiri: ${ciri[h % ciri.length]} dan ${ciri[(h >>> 4) % ciri.length]}\nBertemu: ${kapan[(h >>> 8) % kapan.length]}\n_(hanya hiburan)_`);
  },
  nohoki: async ({ args, reply, cfg }) => {
    const n = args.join('').replace(/\D/g, '');
    if (n.length < 5) return reply(`Format: ${cfg.prefix}nohoki <nomor>`);
    const h = hash(n) % 101;
    return reply(`🍀 *Nomor hoki ${n}*\nSkor: *${h}/100*\n${h > 75 ? 'Sangat hoki!' : h > 45 ? 'Lumayan hoki.' : 'Kurang hoki, tapi jangan percaya mentah-mentah 😄'}\n_(hanya hiburan)_`);
  },
  shio: async ({ args, reply, cfg }) => {
    const y = parseInt(args[0], 10);
    if (!y || y < 1900 || y > 2100) return reply(`Format: ${cfg.prefix}shio <tahun lahir>, contoh ${cfg.prefix}shio 2005`);
    const [s, t] = SHIO[y % 12];
    return reply(`🐾 *Shio ${y}*: ${s}\nSifat: ${t}.\n_(hanya hiburan)_`);
  },
  zodiak: async ({ args, reply, cfg }) => {
    const m = (args[0] || '').match(/^(\d{1,2})[-\/.](\d{1,2})/);
    const d = m && +m[1], mo = m && +m[2];
    if (!m || d < 1 || d > 31 || mo < 1 || mo > 12) return reply(`Format: ${cfg.prefix}zodiak <tanggal-bulan>, contoh ${cfg.prefix}zodiak 17-08`);
    const z = zodiacOf(d, mo);
    return reply(`✨ *Zodiak ${String(d).padStart(2, '0')}-${String(mo).padStart(2, '0')}*: ${z[0]}\nSifat: ${z[2]}.\n_(hanya hiburan)_`);
  },
  tafsirmimpi: async ({ args, reply, cfg }) => {
    const t = args.join(' ').toLowerCase();
    if (!t) return reply(`Format: ${cfg.prefix}tafsirmimpi <kata kunci mimpi>, mis. ular, air, terbang`);
    const hit = Object.keys(MIMPI).filter((k) => t.includes(k));
    if (!hit.length) return reply(`Belum ada tafsir untuk "${t}". Coba: ${Object.keys(MIMPI).join(', ')}.`);
    return reply('🌙 *Tafsir mimpi*\n' + hit.map((k) => `• ${k}: ${MIMPI[k]}`).join('\n') + '\n_(hanya hiburan)_');
  },

  // ----- owner: kontrol bot -----
  self: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    settings.set('mode', 'self');
    return reply('Mode SELF: hanya owner yang dilayani.');
  },
  public: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    settings.set('mode', 'public');
    return reply('Mode PUBLIC: semua orang dilayani.');
  },
  onlygroup: toggle('onlygroup', 'Mode hanya grup'),
  onlyindo: toggle('onlyindo', 'Mode hanya nomor Indonesia (+62)'),
  anticall: toggle('anticall', 'Anti telepon (tolak panggilan otomatis)'),
  autoread: toggle('autoread', 'Auto baca pesan'),
  autotyping: toggle('autotyping', 'Auto mengetik'),
  markonline: toggle('markonline', 'Status selalu online'),
};

// Dipakai admin.blocked(): true = pesan ini diabaikan (owner dan co-owner tidak pernah sampai sini)
function modeBlocks(msg) {
  if (settings.get('mode', 'public') === 'self') return true;
  const jid = (msg.key && msg.key.remoteJid) || '';
  if (settings.get('onlygroup', false) && !jid.endsWith('@g.us')) return true;
  if (settings.get('onlyindo', false)) {
    const k = msg.key || {};
    const raw = jid.endsWith('@g.us') ? [k.participant, k.participantAlt, k.participantPn] : [jid, k.remoteJidAlt, k.participantAlt];
    const phones = raw.filter((j) => j && !String(j).endsWith('@lid')).map((j) => digits(j));
    if (phones.length && !phones.some((p) => p.startsWith('62') || p.startsWith('08'))) return true;
  }
  return false;
}

module.exports = { commands, modeBlocks };
