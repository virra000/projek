// Fitur tambahan yang terinspirasi dari Romabot2026.js. Semuanya murni JavaScript, tanpa API key,
// tanpa pustaka tambahan, jadi aman untuk nodejs-mobile dan tidak bergantung pada internet.
//   !lowercase / !uppercase / !titlecase <teks>   ubah huruf besar-kecil
//   !palindrom <kata>                              cek palindrom
//   !cekpw <password>                              kekuatan password (jangan pakai password aslimu)
//   !tanggallahir <tgl-bln-thn>                    umur, hari lahir, zodiak, hitung mundur ultah
//   !randomwarna                                   warna acak (HEX, RGB, HSL)
//   !mutiara / !motivasi / !katahari               kata-kata penyemangat acak
//   !cekbucin / !cekjones / !cekkaya / !cekstress / !cekwibu / !cekgaya [@orang]   cek seru-seruan
//   !nasib [@orang]                                ramalan nasib hari ini (seru-seruan)
//   !kecocokannama <nama1> & <nama2>               kecocokan dua nama (seru-seruan)
//   !dilema / !whatif                              pertanyaan pemancing obrolan
//   !hitungkalori <pria|wanita> <umur> <tinggi cm> <berat kg> [aktivitas 1-5]   kebutuhan kalori harian
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const pad = (n) => String(n).padStart(2, '0');
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const WIB = 7 * 3600 * 1000;
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// hash sederhana supaya hasil seru-seruan tetap sama untuk orang + perintah + hari yang sama
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);

// Orang yang dimaksud: yang di-@mention, atau yang pesannya di-reply, atau pengirim sendiri
function targetOf(msg) {
  const m = msg.message || {};
  const c = m.ephemeralMessage ? m.ephemeralMessage.message || {} : m;
  const ci = (c.extendedTextMessage && c.extendedTextMessage.contextInfo) || {};
  const mentioned = (ci.mentionedJid || [])[0];
  const jid = mentioned || ci.participant || msg.key.participant || msg.key.remoteJid;
  return jid;
}
const tagOf = (jid) => '@' + digits(jid);

// ---------- huruf besar / kecil ----------
// Tanpa \p{L}: Node di Android (nodejs-mobile) tidak mendukung Unicode property escapes
const title = (s) => s.toLowerCase().replace(/(^|[\s\-(])([a-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF])/g, (_, a, b) => a + b.toUpperCase());
function caseCmd(fn, name) {
  return async ({ sock, msg, args, cfg }) => {
    const t = args.join(' ');
    if (!t.trim()) return send(sock, msg, `Format: ${cfg.prefix}${name} <teks>`);
    return send(sock, msg, fn(t));
  };
}

// ---------- palindrom ----------
async function palindrom({ sock, msg, args, cfg }) {
  const raw = args.join(' ').trim();
  if (!raw) return send(sock, msg, `Format: ${cfg.prefix}palindrom <kata atau kalimat>\nContoh: ${cfg.prefix}palindrom katak`);
  const clean = raw.toLowerCase().replace(/[^a-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g, '');
  if (!clean) return send(sock, msg, 'Tulis huruf atau angka dulu ya.');
  const ok = clean === [...clean].reverse().join('');
  return send(sock, msg, `${ok ? '✅' : '❌'} "${raw}" ${ok ? 'adalah' : 'bukan'} palindrom.\nDibalik: ${[...raw].reverse().join('')}`);
}

// ---------- kekuatan password ----------
async function cekpw({ sock, msg, args, cfg }) {
  const pw = args.join(' ');
  if (!pw) return send(sock, msg, `Format: ${cfg.prefix}cekpw <password>\nSaran: jangan masukkan password aslimu, cukup contoh dengan pola serupa.`);
  const sets = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const pool = (/[a-z]/.test(pw) ? 26 : 0) + (/[A-Z]/.test(pw) ? 26 : 0) + (/\d/.test(pw) ? 10 : 0) + (/[^A-Za-z0-9]/.test(pw) ? 32 : 0);
  let bits = Math.round(pw.length * Math.log2(Math.max(pool, 2)));
  const weak = /^(1234|password|qwerty|admin|abc|0000|1111|iloveyou|sayang)/i.test(pw) || /(.)\1{3,}/.test(pw);
  if (weak) bits = Math.min(bits, 28);
  const level = bits < 28 ? '🔴 Sangat lemah' : bits < 40 ? '🟠 Lemah' : bits < 60 ? '🟡 Cukup' : bits < 80 ? '🟢 Kuat' : '💪 Sangat kuat';
  const tips = [];
  if (pw.length < 12) tips.push('panjangkan jadi 12+ karakter');
  if (sets < 3) tips.push('campur huruf besar, kecil, angka, dan simbol');
  if (weak) tips.push('hindari pola umum / karakter berulang');
  return send(
    sock,
    msg,
    `🔐 *Kekuatan password*\nPanjang: ${pw.length} karakter\nJenis karakter: ${sets}/4\nPerkiraan: ${bits} bit\nPenilaian: ${level}` +
      (tips.length ? '\n\nSaran: ' + tips.join('; ') + '.' : '')
  );
}

// ---------- tanggal lahir ----------
const ZODIAK = [
  ['Capricorn ♑', 12, 22, 1, 19], ['Aquarius ♒', 1, 20, 2, 18], ['Pisces ♓', 2, 19, 3, 20], ['Aries ♈', 3, 21, 4, 19],
  ['Taurus ♉', 4, 20, 5, 20], ['Gemini ♊', 5, 21, 6, 20], ['Cancer ♋', 6, 21, 7, 22], ['Leo ♌', 7, 23, 8, 22],
  ['Virgo ♍', 8, 23, 9, 22], ['Libra ♎', 9, 23, 10, 22], ['Scorpio ♏', 10, 23, 11, 21], ['Sagitarius ♐', 11, 22, 12, 21],
];
function zodiak(d, m) {
  for (const [n, m1, d1, m2, d2] of ZODIAK) {
    if ((m === m1 && d >= d1) || (m === m2 && d <= d2)) return n;
  }
  return '-';
}
async function tanggallahir({ sock, msg, args, cfg }) {
  const m = (args.join(' ') || '').match(/^(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{4})$/);
  if (!m) return send(sock, msg, `Format: ${cfg.prefix}tanggallahir 17-08-2005`);
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  const birth = new Date(Date.UTC(y, mo - 1, d));
  if (birth.getUTCDate() !== d || birth.getUTCMonth() !== mo - 1) return send(sock, msg, 'Tanggal itu tidak ada di kalender.');
  const now = new Date(Date.now() + WIB);
  const nowD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (birth > nowD) return send(sock, msg, 'Tanggal lahirnya masih di masa depan.');
  let yrs = nowD.getUTCFullYear() - y;
  let mons = nowD.getUTCMonth() - (mo - 1);
  let days = nowD.getUTCDate() - d;
  if (days < 0) {
    mons--;
    days += new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth(), 0)).getUTCDate();
  }
  if (mons < 0) {
    yrs--;
    mons += 12;
  }
  let next = new Date(Date.UTC(nowD.getUTCFullYear(), mo - 1, d));
  if (next < nowD) next = new Date(Date.UTC(nowD.getUTCFullYear() + 1, mo - 1, d));
  const left = Math.round((next - nowD) / 86400000);
  const total = Math.round((nowD - birth) / 86400000);
  return send(
    sock,
    msg,
    `🎂 *${d} ${BULAN[mo - 1]} ${y}*\nHari lahir: ${HARI[birth.getUTCDay()]}\nUmur: ${yrs} tahun ${mons} bulan ${days} hari\nSudah hidup: ${total.toLocaleString('id-ID')} hari\nZodiak: ${zodiak(d, mo)}\n` +
      (left === 0 ? 'Hari ini ulang tahunmu! 🥳' : `Ulang tahun berikutnya: ${left} hari lagi`)
  );
}

// ---------- warna acak ----------
async function randomwarna({ sock, msg }) {
  const r = Math.floor(Math.random() * 256), g = Math.floor(Math.random() * 256), b = Math.floor(Math.random() * 256);
  const hex = '#' + [r, g, b].map((x) => pad(x.toString(16)).toUpperCase()).join('');
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const dd = mx - mn;
    s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
    if (mx === r / 255) h = ((g - b) / 255 / dd + (g < b ? 6 : 0)) * 60;
    else if (mx === g / 255) h = ((b - r) / 255 / dd + 2) * 60;
    else h = ((r - g) / 255 / dd + 4) * 60;
  }
  return send(sock, msg, `🎨 *Warna acak*\nHEX: ${hex}\nRGB: ${r}, ${g}, ${b}\nHSL: ${Math.round(h)}°, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`);
}

// ---------- kata-kata ----------
const MUTIARA = [
  'Orang sabar bukan berarti tidak ingin cepat sampai, tapi tahu bahwa jalannya memang harus dilalui.',
  'Jangan bandingkan bab satu hidupmu dengan bab sepuluh hidup orang lain.',
  'Rezeki tidak pernah salah alamat, yang sering salah hanyalah cara kita menunggunya.',
  'Hari yang berat akan lewat, tapi pelajaran darinya boleh kamu bawa.',
  'Mulai saja dulu. Rapinya bisa menyusul sambil jalan.',
  'Tidak ada kerja keras yang sia-sia, hanya hasil yang belum waktunya terlihat.',
  'Yang paling berharga dari seseorang bukan yang ia punya, tapi yang ia rela bagi.',
  'Kalau lelah, istirahatlah. Jangan berhenti.',
  'Orang yang berani minta maaf lebih dulu bukan yang kalah, tapi yang lebih dewasa.',
  'Kebaikan kecil yang dilakukan terus-menerus lebih kuat daripada kebaikan besar yang sekali saja.',
  'Percayalah pada prosesmu, bahkan saat belum ada yang bertepuk tangan.',
  'Hidup bukan lomba lari, tiap orang punya garis finis dan jalannya sendiri.',
];
const MOTIVASI = [
  'Targetmu hari ini cukup satu: lebih baik dari kemarin walau cuma 1%.',
  'Kamu sudah sejauh ini. Jangan berhenti hanya karena belum kelihatan hasilnya.',
  'Disiplin itu melakukan yang perlu, bahkan saat tidak ingin.',
  'Satu langkah kecil hari ini lebih berguna daripada rencana besar yang tak pernah dimulai.',
  'Gagal itu data, bukan vonis. Catat, perbaiki, coba lagi.',
  'Jangan tunggu siap sempurna. Siap itu dibangun sambil berjalan.',
  'Fokus pada apa yang bisa kamu kendalikan, lepaskan sisanya.',
  'Hari ini kamu bisa memilih: menyerah atau belajar. Pilih belajar.',
  'Tidur cukup, makan teratur, lalu kerjakan satu hal penting. Itu sudah kemenangan.',
  'Mimpi besar dimulai dari jadwal yang kecil dan konsisten.',
];
const lineCmd = (head, list) => async ({ sock, msg }) => send(sock, msg, `${head}\n\n${pick(list)}`);

// ---------- cek seru-seruan ----------
const CEK = {
  cekbucin: ['💘', 'Tingkat bucin', (p) => (p < 30 ? 'Santai, masih waras.' : p < 70 ? 'Mulai sering cek HP demi satu notifikasi.' : 'Level dewa. Tolong jaga dompetmu.')],
  cekjones: ['🥀', 'Tingkat jomblo', (p) => (p < 30 ? 'Banyak yang antre, katanya.' : p < 70 ? 'Setengah jomblo, setengah berharap.' : 'Jomblo karatan, tapi tetap berharga!')],
  cekkaya: ['💰', 'Tingkat kekayaan', (p) => (p < 30 ? 'Tabungan masih tahap menabung niat.' : p < 70 ? 'Lumayan, cukup buat traktir sekali-sekali.' : 'Sultan! Traktir satu grup dong.')],
  cekstress: ['😵', 'Tingkat stres', (p) => (p < 30 ? 'Adem, pertahankan.' : p < 70 ? 'Perlu rebahan sebentar.' : 'Tarik napas. Minum air. Istirahat.')],
  cekwibu: ['🎌', 'Tingkat wibu', (p) => (p < 30 ? 'Masih manusia normal.' : p < 70 ? 'Sudah punya folder rahasia.' : 'Wibu sejati, kamar penuh poster.')],
  cekgaya: ['😎', 'Tingkat kekerenan', (p) => (p < 30 ? 'Gaya apa adanya, itu juga gaya.' : p < 70 ? 'Lumayan keren, tinggal percaya diri.' : 'Aura main character!')],
};
function cekCmd(name) {
  const [emo, label, note] = CEK[name];
  return async ({ sock, msg }) => {
    const jid = targetOf(msg);
    const p = hash(name + '|' + digits(jid) + '|' + today()) % 101;
    const bar = '█'.repeat(Math.round(p / 10)) + '░'.repeat(10 - Math.round(p / 10));
    return send(sock, msg, `${emo} *${label}* ${tagOf(jid)}\n${bar} ${p}%\n${note(p)}\n\n_Hasil seru-seruan, bukan penilaian sungguhan._`, [jid]);
  };
}

const NASIB_BAIK = ['Ada kabar baik yang datang tanpa kamu duga.', 'Rencana yang tertunda mulai menemukan jalannya.', 'Seseorang diam-diam sedang mendoakanmu.', 'Rezeki kecil datang, syukuri.'];
const NASIB_BIASA = ['Hari datar, tapi aman. Manfaatkan untuk beres-beres.', 'Jangan terlalu banyak janji hari ini.', 'Sabar sedikit, jawabannya hampir sampai.', 'Cukup kerjakan yang ada di depan mata.'];
const NASIB_HATIHATI = ['Cek ulang sebelum kirim pesan penting.', 'Hindari debat tidak perlu, simpan tenagamu.', 'Jaga barang bawaanmu hari ini.', 'Jangan lupa makan dan minum, jangan telat.'];
async function nasib({ sock, msg }) {
  const jid = targetOf(msg);
  const h = hash('nasib|' + digits(jid) + '|' + today());
  const list = [NASIB_BAIK, NASIB_BIASA, NASIB_HATIHATI];
  const kat = h % 3;
  const label = ['🍀 Beruntung', '🌤️ Biasa saja', '⚠️ Hati-hati'][kat];
  return send(sock, msg, `🔮 *Nasib hari ini* ${tagOf(jid)}\n${label}\n${list[kat][(h >> 3) % list[kat].length]}\n\n_Seru-seruan, bukan ramalan sungguhan._`, [jid]);
}

async function kecocokannama({ sock, msg, args, cfg }) {
  const parts = args.join(' ').split(/\s*(?:&|\+|dan| x )\s*/i).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return send(sock, msg, `Format: ${cfg.prefix}kecocokannama Budi & Ani`);
  const [a, b] = parts;
  const key = [a.toLowerCase(), b.toLowerCase()].sort().join('|');
  const p = hash('nama|' + key) % 101;
  const note = p < 30 ? 'Perlu usaha ekstra.' : p < 60 ? 'Lumayan, bisa dicoba.' : p < 85 ? 'Cocok banget!' : 'Jodoh di aplikasi, katanya 😄';
  return send(sock, msg, `💞 *Kecocokan nama*\n${a} ❤️ ${b}\n${'█'.repeat(Math.round(p / 10))}${'░'.repeat(10 - Math.round(p / 10))} ${p}%\n${note}\n\n_Seru-seruan saja._`);
}

// ---------- pemancing obrolan ----------
const DILEMA = [
  'Pilih mana: bisa terbang tapi hanya setinggi 1 meter, atau bisa menghilang tapi hanya 5 detik?',
  'Pilih mana: tidak pernah macet seumur hidup, atau tidak pernah telat sinyal seumur hidup?',
  'Pilih mana: makan satu menu favorit selamanya, atau tidak pernah makan menu yang sama dua kali?',
  'Pilih mana: libur seminggu tanpa HP, atau punya HP tanpa batas kuota selamanya?',
  'Pilih mana: kerja dari rumah selamanya, atau kerja di kafe favorit tapi harus pakai seragam?',
  'Pilih mana: bisa bicara semua bahasa, atau bisa bermain semua alat musik?',
];
const WHATIF = [
  'Bagaimana kalau besok semua orang tiba-tiba jujur seratus persen seharian?',
  'Bagaimana kalau kamu bisa kembali ke satu hari di masa lalu, hari yang mana?',
  'Bagaimana kalau kamu punya uang tanpa batas tapi cuma bisa dipakai untuk orang lain?',
  'Bagaimana kalau internet mati total selama sebulan, apa yang pertama kamu lakukan?',
  'Bagaimana kalau kamu bisa membaca pikiran satu orang selama sehari, siapa?',
  'Bagaimana kalau setiap orang bisa melihat angka "mood" di atas kepala orang lain?',
];

// ---------- kalori harian ----------
async function hitungkalori({ sock, msg, args, cfg }) {
  const [jk, umurS, tinggiS, beratS, aktS] = args;
  const umur = Number(umurS), tinggi = Number(tinggiS), berat = Number(beratS);
  const akt = Number(aktS || 2);
  if (!/^(pria|laki|cowok|wanita|perempuan|cewek)/i.test(jk || '') || !(umur > 0) || !(tinggi > 0) || !(berat > 0) || !(akt >= 1 && akt <= 5)) {
    return send(
      sock,
      msg,
      `Format: ${cfg.prefix}hitungkalori <pria|wanita> <umur> <tinggi cm> <berat kg> [aktivitas 1-5]\nContoh: ${cfg.prefix}hitungkalori pria 25 170 65 3\n\nAktivitas: 1 jarang bergerak, 2 ringan, 3 sedang, 4 aktif, 5 sangat aktif.`
    );
  }
  const pria = /^(pria|laki|cowok)/i.test(jk);
  const bmr = 10 * berat + 6.25 * tinggi - 5 * umur + (pria ? 5 : -161);
  const f = [1.2, 1.375, 1.55, 1.725, 1.9][akt - 1];
  const tdee = Math.round(bmr * f);
  return send(
    sock,
    msg,
    `🍽️ *Perkiraan kebutuhan kalori*\nBMR: ${Math.round(bmr)} kkal/hari\nKebutuhan harian: *${tdee} kkal*\nTurun berat perlahan: ± ${tdee - 400} kkal\nNaik berat perlahan: ± ${tdee + 300} kkal\n\n_Perkiraan umum (rumus Mifflin-St Jeor), bukan saran medis. Tanyakan ke ahli gizi untuk kebutuhan khususmu._`
  );
}

const commands = {
  lowercase: caseCmd((t) => t.toLowerCase(), 'lowercase'),
  uppercase: caseCmd((t) => t.toUpperCase(), 'uppercase'),
  titlecase: caseCmd(title, 'titlecase'),
  palindrom: palindrom,
  palindrome: palindrom,
  cekpw,
  tanggallahir,
  randomwarna,
  mutiara: lineCmd('💎 *Kata mutiara*', MUTIARA),
  katamutiara: lineCmd('💎 *Kata mutiara*', MUTIARA),
  motivasi: lineCmd('🔥 *Motivasi*', MOTIVASI),
  katahari: lineCmd('🌅 *Kata hari ini*', MUTIARA.concat(MOTIVASI)),
  nasib,
  kecocokannama,
  dilema: lineCmd('🤔 *Dilema*', DILEMA),
  whatif: lineCmd('💭 *Bagaimana kalau...*', WHATIF),
  hitungkalori,
};
for (const k of Object.keys(CEK)) commands[k] = cekCmd(k);

module.exports = { commands };
