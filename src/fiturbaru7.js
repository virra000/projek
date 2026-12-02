// Fitur baru tahap 7 (murni JavaScript, tanpa layanan luar, aman untuk nodejs-mobile).
// TOOLS : urlenc urldec caesar rot13 biner debiner ceknik cekplat zakat bunga persamaan fibonacci
//         kabisat bbi pecahan spasiteks zalgo
// GAME  : ranjau (minesweeper), 2048, c4 (connect 4, 2 pemain), jembatan (taruhan koin), reflex (grup), memori
const crypto = require('crypto');
const persist = require('./persist');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const senderIds = (msg) =>
  [msg.key.participant, msg.key.participantAlt, msg.key.participantPn, msg.key.senderPn, msg.key.remoteJid]
    .filter((j) => j && !String(j).endsWith('@g.us'))
    .map(digits)
    .filter(Boolean);
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const rnd = (n) => crypto.randomInt(n);
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};
const say = (jid, content) => persist.say(jid, content).catch(() => null);
const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const fmt = (n) => Number(n).toLocaleString('id-ID');
const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');

function coins() {
  try {
    return require('./grupseru6').coins;
  } catch (_) {
    return null;
  }
}
const balance = (jid) => {
  const c = coins();
  return c ? c.acct(jid).c : 0;
};
const addCoins = (jid, n) => {
  const c = coins();
  return c ? c.addCoins(jid, n) : 0;
};

function mentionOf(msg) {
  const m = msg.message || {};
  for (const k of Object.keys(m)) {
    const ci = m[k] && typeof m[k] === 'object' ? m[k].contextInfo : null;
    if (!ci) continue;
    if (ci.mentionedJid && ci.mentionedJid[0]) return ci.mentionedJid[0];
    if (ci.participant) return ci.participant;
  }
  return null;
}

// =====================================================================================================
// TOOLS
// =====================================================================================================
const tools = {};

tools.urlenc = async ({ args, reply, cfg }) => {
  const t = args.join(' ');
  if (!t) return reply(`Format: ${cfg.prefix}urlenc <teks>`);
  return reply(encodeURIComponent(t));
};
tools.urldec = async ({ args, reply, cfg }) => {
  const t = args.join(' ');
  if (!t) return reply(`Format: ${cfg.prefix}urldec <teks%20ter-encode>`);
  try {
    return reply(decodeURIComponent(t.replace(/\+/g, ' ')));
  } catch (_) {
    return reply('Teks bukan URL-encode yang valid.');
  }
};

function caesar(text, k) {
  const sh = ((k % 26) + 26) % 26;
  return text.replace(/[a-z]/gi, (c) => {
    const b = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - b + sh) % 26) + b);
  });
}
tools.caesar = async ({ args, reply, cfg }) => {
  const k = parseInt(args[0], 10);
  const t = args.slice(1).join(' ');
  if (!Number.isInteger(k) || !t) return reply(`Format: ${cfg.prefix}caesar <geser> <teks>\nContoh: ${cfg.prefix}caesar 3 halo dunia\nUntuk membuka, pakai geser negatif: ${cfg.prefix}caesar -3 kdor gxqld`);
  return reply(caesar(t, k));
};
tools.rot13 = async ({ args, reply, cfg }) => {
  const t = args.join(' ');
  if (!t) return reply(`Format: ${cfg.prefix}rot13 <teks> (dipakai dua kali = kembali ke asal)`);
  return reply(caesar(t, 13));
};

tools.biner = async ({ args, reply, cfg }) => {
  const t = args.join(' ');
  if (!t) return reply(`Format: ${cfg.prefix}biner <teks>`);
  const bits = [...Buffer.from(t, 'utf8')].map((b) => b.toString(2).padStart(8, '0')).join(' ');
  return reply(bits.length > 3000 ? bits.slice(0, 3000) + ' …' : bits);
};
tools.debiner = async ({ args, reply, cfg }) => {
  const raw = args.join('').replace(/[^01]/g, '');
  if (!raw || raw.length % 8) return reply(`Format: ${cfg.prefix}debiner 01001000 01100001 ...\n(jumlah bit harus kelipatan 8)`);
  const bytes = raw.match(/.{8}/g).map((b) => parseInt(b, 2));
  return reply(Buffer.from(bytes).toString('utf8') || '(kosong)');
};

// ---------- ceknik ----------
const PROV = {
  11: 'Aceh', 12: 'Sumatera Utara', 13: 'Sumatera Barat', 14: 'Riau', 15: 'Jambi', 16: 'Sumatera Selatan', 17: 'Bengkulu',
  18: 'Lampung', 19: 'Kepulauan Bangka Belitung', 21: 'Kepulauan Riau', 31: 'DKI Jakarta', 32: 'Jawa Barat', 33: 'Jawa Tengah',
  34: 'DI Yogyakarta', 35: 'Jawa Timur', 36: 'Banten', 51: 'Bali', 52: 'Nusa Tenggara Barat', 53: 'Nusa Tenggara Timur',
  61: 'Kalimantan Barat', 62: 'Kalimantan Tengah', 63: 'Kalimantan Selatan', 64: 'Kalimantan Timur', 65: 'Kalimantan Utara',
  71: 'Sulawesi Utara', 72: 'Sulawesi Tengah', 73: 'Sulawesi Selatan', 74: 'Sulawesi Tenggara', 75: 'Gorontalo', 76: 'Sulawesi Barat',
  81: 'Maluku', 82: 'Maluku Utara', 91: 'Papua Barat', 94: 'Papua', 92: 'Papua Barat Daya', 93: 'Papua Selatan', 95: 'Papua Tengah', 96: 'Papua Pegunungan',
};
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const WIB = 7 * 3600 * 1000;

tools.ceknik = async ({ args, reply, cfg }) => {
  const n = args.join('').replace(/\D/g, '');
  if (n.length !== 16) return reply(`Format: ${cfg.prefix}ceknik <16 digit NIK>\nBot hanya membaca pola angkanya (provinsi, tanggal lahir, gender), tidak mengecek data resmi.`);
  const prov = PROV[parseInt(n.slice(0, 2), 10)];
  let dd = parseInt(n.slice(6, 8), 10);
  const mm = parseInt(n.slice(8, 10), 10);
  const yy = parseInt(n.slice(10, 12), 10);
  const female = dd > 40;
  if (female) dd -= 40;
  const now = new Date(Date.now() + WIB);
  const yyNow = now.getUTCFullYear() % 100;
  const year = yy <= yyNow ? 2000 + yy : 1900 + yy;
  const d = new Date(Date.UTC(year, mm - 1, dd));
  const valid = mm >= 1 && mm <= 12 && d.getUTCDate() === dd && d.getUTCMonth() === mm - 1;
  if (!prov || !valid) return reply('❌ Pola NIK tidak valid (kode provinsi atau tanggal lahir tidak masuk akal).');
  let age = now.getUTCFullYear() - year;
  if (now.getUTCMonth() < mm - 1 || (now.getUTCMonth() === mm - 1 && now.getUTCDate() < dd)) age--;
  return reply(
    `🪪 *Hasil baca pola NIK*\n` +
      `• Provinsi : ${prov} (${n.slice(0, 2)})\n• Kode kab/kota : ${n.slice(2, 4)}, kecamatan : ${n.slice(4, 6)}\n` +
      `• Lahir : ${dd} ${BULAN[mm - 1]} ${year} (${age} tahun)\n• Gender : ${female ? 'Perempuan' : 'Laki-laki'}\n• No. urut : ${n.slice(12)}\n\n` +
      `_Hanya tafsir pola angka, bukan verifikasi data resmi._`
  );
};

// ---------- cekplat ----------
const PLAT = {
  A: 'Banten (Serang, Cilegon, Pandeglang, Lebak)', B: 'DKI Jakarta, Depok, Tangerang, Bekasi', D: 'Bandung & sekitarnya (Jawa Barat)',
  E: 'Cirebon, Indramayu, Majalengka, Kuningan', F: 'Bogor, Cianjur, Sukabumi', T: 'Karawang, Purwakarta, Subang',
  Z: 'Garut, Tasikmalaya, Sumedang, Ciamis, Pangandaran', G: 'Pekalongan, Tegal, Brebes, Batang, Pemalang', H: 'Semarang, Kendal, Salatiga',
  K: 'Pati, Kudus, Jepara, Demak, Blora, Rembang', R: 'Banyumas, Cilacap, Purbalingga, Banjarnegara', AA: 'Magelang, Kebumen, Purworejo, Temanggung',
  AD: 'Surakarta (Solo), Sukoharjo, Klaten, Boyolali', AB: 'DI Yogyakarta', L: 'Surabaya', M: 'Madura (Bangkalan, Sampang, Pamekasan, Sumenep)',
  N: 'Malang, Probolinggo, Pasuruan, Lumajang', P: 'Besuki (Jember, Banyuwangi, Bondowoso, Situbondo)', S: 'Bojonegoro, Tuban, Lamongan, Mojokerto, Jombang',
  W: 'Sidoarjo, Gresik', AE: 'Madiun, Ngawi, Magetan, Ponorogo, Pacitan', AG: 'Kediri, Blitar, Tulungagung, Trenggalek, Nganjuk',
  DK: 'Bali', DR: 'Lombok (NTB bagian barat)', EA: 'Sumbawa (NTB bagian timur)', DH: 'Kupang & Timor (NTT)', EB: 'Flores (NTT)', ED: 'Sumba (NTT)',
  BL: 'Aceh', BB: 'Tapanuli (Sumut)', BK: 'Medan & sekitarnya (Sumut)', BA: 'Sumatera Barat', BM: 'Riau', BP: 'Kepulauan Riau (Batam, Tanjungpinang)',
  BG: 'Sumatera Selatan (Palembang)', BN: 'Bangka Belitung', BH: 'Jambi', BD: 'Bengkulu', BE: 'Lampung',
  KB: 'Kalimantan Barat', KH: 'Kalimantan Tengah', DA: 'Kalimantan Selatan', KT: 'Kalimantan Timur', KU: 'Kalimantan Utara',
  DB: 'Sulawesi Utara (Manado)', DL: 'Kepulauan Sangihe & Talaud', DM: 'Gorontalo', DN: 'Sulawesi Tengah', DT: 'Sulawesi Tenggara',
  DD: 'Sulawesi Selatan (Makassar)', DC: 'Sulawesi Barat', DE: 'Maluku', DG: 'Maluku Utara', PA: 'Papua', PB: 'Papua Barat',
};
tools.cekplat = async ({ args, reply, cfg }) => {
  const t = args.join(' ').toUpperCase().replace(/[^A-Z0-9 ]/g, '');
  const m = t.match(/^\s*([A-Z]{1,2})/);
  if (!m) return reply(`Format: ${cfg.prefix}cekplat <plat nomor>\nContoh: ${cfg.prefix}cekplat B 1234 XYZ`);
  const pref = m[1];
  const area = PLAT[pref] || (pref.length === 2 ? PLAT[pref[0]] : null);
  if (!area) return reply(`Kode wilayah "${pref}" tidak ada di daftar bot.`);
  const suf = (t.match(/[A-Z]{1,3}\s*$/) || [''])[0].trim();
  const warna = /^RF|^RFS/.test(suf) ? '\n• Catatan: akhiran RF = plat dinas/instansi tertentu' : '';
  return reply(`🚗 *Plat ${t}*\n• Kode wilayah: *${pref}*\n• Daerah: ${area}${warna}\n\n_Daftar disederhanakan; satu kode bisa melayani beberapa kabupaten._`);
};

// ---------- keuangan ----------
tools.zakat = async ({ args, reply, cfg }) => {
  const jenis = (args[0] || '').toLowerCase();
  const val = parseFloat(String(args[1] || '').replace(/[^\d.]/g, ''));
  const emas = parseFloat(String(args[2] || '').replace(/[^\d.]/g, ''));
  if (!['maal', 'profesi'].includes(jenis) || !val || !emas) {
    return reply(
      `🕌 *Hitung zakat*\n${cfg.prefix}zakat maal <total harta> <harga emas per gram>\n${cfg.prefix}zakat profesi <gaji sebulan> <harga emas per gram>\n\n` +
        `Contoh: ${cfg.prefix}zakat maal 200000000 1300000\nHarga emas diisi sendiri (cek harga hari ini). Nisab 85 gram emas, kadar 2,5%.`
    );
  }
  const nisab = 85 * emas;
  const limit = jenis === 'maal' ? nisab : nisab / 12;
  const wajib = val >= limit;
  return reply(
    `🕌 *Zakat ${jenis}*\n• Nisab: ${rp(nisab)}${jenis === 'profesi' ? ` (≈ ${rp(limit)}/bulan)` : ''}\n• ${jenis === 'maal' ? 'Total harta' : 'Gaji'}: ${rp(val)}\n` +
      (wajib ? `✅ Mencapai nisab. Zakat 2,5% = *${rp(val * 0.025)}*${jenis === 'profesi' ? ' per bulan' : ''}` : '❌ Belum mencapai nisab, belum wajib zakat.') +
      `\n\n_Perkiraan saja. Syarat haul (maal 1 tahun) dan kondisi pribadi tanyakan ke lembaga zakat/ustaz._`
  );
};

tools.bunga = async ({ args, reply, cfg }) => {
  const num = (s) => parseFloat(String(s || '').replace(/,/g, '.').replace(/[^\d.]/g, ''));
  const P = num(args[0]);
  const r = num(args[1]);
  const y = num(args[2]);
  const n = args[3] ? Math.max(1, Math.round(num(args[3]))) : 12;
  if (!P || !r || !y || P <= 0 || r <= 0 || y <= 0 || y > 100) {
    return reply(
      `💹 *Bunga majemuk*\n${cfg.prefix}bunga <pokok> <bunga % per tahun> <tahun> [kali majemuk per tahun, bawaan 12]\n\nContoh: ${cfg.prefix}bunga 10000000 6 5`
    );
  }
  const A = P * Math.pow(1 + r / 100 / n, n * y);
  const S = P * (1 + (r / 100) * y);
  return reply(
    `💹 *Bunga majemuk*\n• Pokok: ${rp(P)}\n• Bunga: ${r}%/tahun, ${y} tahun, dimajemukkan ${n}x/tahun\n\n` +
      `✅ Saldo akhir: *${rp(A)}*\n• Keuntungan: ${rp(A - P)}\n• Bila bunga tunggal: ${rp(S)} (selisih ${rp(A - S)})`
  );
};

// ---------- matematika ----------
tools.persamaan = async ({ args, reply, cfg }) => {
  const [a, b, c] = args.map((x) => parseFloat(String(x).replace(',', '.')));
  if ([a, b, c].some((x) => !Number.isFinite(x)) || a === 0) {
    return reply(`Format: ${cfg.prefix}persamaan <a> <b> <c>\nUntuk ax² + bx + c = 0 (a tidak boleh 0)\nContoh: ${cfg.prefix}persamaan 1 -3 2`);
  }
  const r = (x) => String(Math.round(x * 1e6) / 1e6);
  const D = b * b - 4 * a * c;
  let out = `📐 *${r(a)}x² ${b < 0 ? '-' : '+'} ${r(Math.abs(b))}x ${c < 0 ? '-' : '+'} ${r(Math.abs(c))} = 0*\nDiskriminan D = ${r(D)}\n`;
  if (D > 0) {
    out += `Dua akar real berbeda:\n• x₁ = ${r((-b + Math.sqrt(D)) / (2 * a))}\n• x₂ = ${r((-b - Math.sqrt(D)) / (2 * a))}`;
  } else if (D === 0) {
    out += `Satu akar kembar:\n• x = ${r(-b / (2 * a))}`;
  } else {
    const re = r(-b / (2 * a));
    const im = r(Math.sqrt(-D) / (2 * Math.abs(a)));
    out += `Akar imajiner:\n• x₁ = ${re} + ${im}i\n• x₂ = ${re} - ${im}i`;
  }
  out += `\nPuncak parabola: (${r(-b / (2 * a))}, ${r(c - (b * b) / (4 * a))})`;
  return reply(out);
};

tools.fibonacci = async ({ args, reply, cfg }) => {
  const n = parseInt(args[0], 10);
  if (!Number.isInteger(n) || n < 1 || n > 500) return reply(`Format: ${cfg.prefix}fibonacci <n>  (1-500)\nContoh: ${cfg.prefix}fibonacci 30`);
  let a = 0n;
  let b = 1n;
  const first = [];
  for (let i = 1; i <= n; i++) {
    if (i <= 15) first.push(a.toString());
    if (i < n) [a, b] = [b, a + b];
  }
  return reply(`🔢 Bilangan Fibonacci ke-${n} (mulai F1=0):\n*${a.toString()}*\n\n15 pertama: ${first.join(', ')}`);
};

tools.kabisat = async ({ args, reply, cfg }) => {
  const y = parseInt(args[0], 10) || new Date(Date.now() + WIB).getUTCFullYear();
  if (y < 1 || y > 9999) return reply(`Format: ${cfg.prefix}kabisat <tahun>`);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  let next = y + 1;
  while (!((next % 4 === 0 && next % 100 !== 0) || next % 400 === 0)) next++;
  return reply(`📅 Tahun ${y} ${leap ? '*adalah* tahun kabisat (366 hari, Februari 29 hari)' : '*bukan* tahun kabisat (365 hari)'}.\nTahun kabisat berikutnya: ${next}`);
};

tools.bbi = async ({ args, reply, cfg }) => {
  const tb = parseFloat(String(args[0] || '').replace(',', '.'));
  const g = (args[1] || '').toLowerCase();
  if (!tb || tb < 100 || tb > 250 || !/^(l|p|pria|wanita|cowok|cewek)$/.test(g)) {
    return reply(`Format: ${cfg.prefix}bbi <tinggi cm> <L/P>\nContoh: ${cfg.prefix}bbi 170 L`);
  }
  const pria = /^(l|pria|cowok)$/.test(g);
  const broca = (tb - 100) * (pria ? 0.9 : 0.85);
  const m = tb / 100;
  return reply(
    `⚖️ *Berat badan ideal* (${pria ? 'laki-laki' : 'perempuan'}, ${tb} cm)\n• Rumus Broca: *${broca.toFixed(1)} kg*\n` +
      `• Rentang sehat (BMI 18,5–24,9): ${(18.5 * m * m).toFixed(1)} – ${(24.9 * m * m).toFixed(1)} kg\n\n_Perkiraan umum, bukan saran medis._`
  );
};

const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
tools.pecahan = async ({ args, reply, cfg }) => {
  const parseF = (s) => {
    const m = String(s).match(/^(-?\d+)(?:\/(\d+))?$/);
    if (!m) return null;
    const d = m[2] === undefined ? 1 : parseInt(m[2], 10);
    return d ? [parseInt(m[1], 10), d] : null;
  };
  const show = ([n, d]) => {
    const g = gcd(n, d) || 1;
    n /= g;
    d /= g;
    if (d < 0) { n = -n; d = -d; }
    const whole = Math.trunc(n / d);
    const rem = Math.abs(n % d);
    const mixed = d !== 1 && Math.abs(n) > d ? ` = ${whole} ${rem}/${d}` : '';
    return `${d === 1 ? n : `${n}/${d}`}${mixed}  (≈ ${Math.round((n / d) * 1e6) / 1e6})`;
  };
  const usage = `Format:\n• ${cfg.prefix}pecahan 12/18  (sederhanakan)\n• ${cfg.prefix}pecahan 1/2 + 1/3  (operator: + - * :)`;
  if (args.length === 1) {
    const f = parseF(args[0]);
    return f ? reply(`➗ ${args[0]} → ${show(f)}`) : reply(usage);
  }
  if (args.length !== 3) return reply(usage);
  const a = parseF(args[0]);
  const b = parseF(args[2]);
  const op = args[1];
  if (!a || !b || !['+', '-', '*', 'x', ':', '/'].includes(op)) return reply(usage);
  let res;
  if (op === '+') res = [a[0] * b[1] + b[0] * a[1], a[1] * b[1]];
  else if (op === '-') res = [a[0] * b[1] - b[0] * a[1], a[1] * b[1]];
  else if (op === '*' || op === 'x') res = [a[0] * b[0], a[1] * b[1]];
  else {
    if (b[0] === 0) return reply('Tidak bisa dibagi nol.');
    res = [a[0] * b[1], a[1] * b[0]];
  }
  return reply(`➗ ${args[0]} ${op} ${args[2]} = ${show(res)}`);
};

// ---------- teks ----------
tools.spasiteks = async ({ args, reply, cfg }) => {
  const t = args.join(' ');
  if (!t) return reply(`Format: ${cfg.prefix}spasiteks <teks>`);
  return reply([...t.slice(0, 200)].join(' '));
};
tools.zalgo = async ({ args, reply, cfg }) => {
  const t = args.join(' ').slice(0, 120);
  if (!t) return reply(`Format: ${cfg.prefix}zalgo <teks>`);
  const up = ['̍', '̎', '̄', '̅', '̿', '̑', '̆', '̐', '͒', '͗', '͑', '̇', '̈', '̊', '͂', '̓', '̈́', '͊', '͋', '͌'];
  const mid = ['̕', '̛', '̀', '́', '͘', '̡', '̢', '̧', '̨', '̴', '̵', '̶'];
  const dn = ['̖', '̗', '̘', '̙', '̜', '̝', '̞', '̟', '̠', '̤', '̥', '̦', '̩', '̪', '̫', '̬', '̭', '̮', '̯', '̰', '̱', '̲', '̳'];
  const pick = (a) => a[rnd(a.length)];
  return reply([...t].map((c) => (c === ' ' ? c : c + pick(up) + pick(up) + pick(mid) + pick(dn) + pick(dn))).join(''));
};

// =====================================================================================================
// GAME 1: RANJAU (minesweeper)
// =====================================================================================================
const MS_N = 7;
const MS_MINES = 7;
const MS_TTL = 30 * 60 * 1000;
const msGames = new Map(); // `${chat}:${user}` -> game
const KEYCAP = (i) => `${i}️⃣`;
const COLS = 'ABCDEFG';
const FULL = 'ＡＢＣＤＥＦＧ';
const msKey = (msg) => `${msg.key.remoteJid}:${digits(senderJid(msg))}`;

function msNew() {
  const mk = () => Array.from({ length: MS_N }, () => Array(MS_N).fill(false));
  return { mine: null, open: mk(), flag: mk(), over: false, t: Date.now(), opened: 0 };
}
function msNeighbors(r, c) {
  const out = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr;
      const cc = c + dc;
      if ((dr || dc) && rr >= 0 && cc >= 0 && rr < MS_N && cc < MS_N) out.push([rr, cc]);
    }
  }
  return out;
}
function msPlace(g, sr, sc) {
  g.mine = Array.from({ length: MS_N }, () => Array(MS_N).fill(false));
  const banned = new Set([sr * MS_N + sc, ...msNeighbors(sr, sc).map(([r, c]) => r * MS_N + c)]);
  let placed = 0;
  while (placed < MS_MINES) {
    const i = rnd(MS_N * MS_N);
    const r = Math.floor(i / MS_N);
    const c = i % MS_N;
    if (banned.has(i) || g.mine[r][c]) continue;
    g.mine[r][c] = true;
    placed++;
  }
}
const msCount = (g, r, c) => msNeighbors(r, c).filter(([a, b]) => g.mine[a][b]).length;
function msFlood(g, r, c) {
  const stack = [[r, c]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (g.open[a][b] || g.flag[a][b]) continue;
    g.open[a][b] = true;
    g.opened++;
    if (msCount(g, a, b) === 0) stack.push(...msNeighbors(a, b));
  }
}
function msRender(g, reveal) {
  let s = '⬜' + FULL + '\n';
  for (let r = 0; r < MS_N; r++) {
    s += KEYCAP(r + 1);
    for (let c = 0; c < MS_N; c++) {
      if (reveal && g.mine && g.mine[r][c]) s += g.flag[r][c] ? '🚩' : '💣';
      else if (g.flag[r][c]) s += '🚩';
      else if (!g.open[r][c]) s += '🟦';
      else {
        const n = msCount(g, r, c);
        s += n ? KEYCAP(n) : '⬜';
      }
    }
    s += '\n';
  }
  return s.trimEnd();
}
function parseCell(s) {
  const m = String(s || '').toUpperCase().match(/^([A-G])([1-7])$|^([1-7])([A-G])$/);
  if (!m) return null;
  return m[1] ? [parseInt(m[2], 10) - 1, COLS.indexOf(m[1])] : [parseInt(m[3], 10) - 1, COLS.indexOf(m[4])];
}

const ranjau = async ({ msg, args, reply, cfg, sock }) => {
  const p = cfg.prefix;
  const key = msKey(msg);
  let g = msGames.get(key);
  if (g && Date.now() - g.t > MS_TTL) {
    msGames.delete(key);
    g = null;
  }
  const a0 = (args[0] || '').toLowerCase();
  if (a0 === 'stop' || a0 === 'nyerah') {
    if (!g) return reply('Tidak ada permainan ranjau yang sedang berjalan.');
    msGames.delete(key);
    return reply(`🏳️ Menyerah. Ranjaunya ada di sini:\n${msRender(g, true)}`);
  }
  if (!g || a0 === 'baru' || a0 === 'start' || !a0) {
    if (g && !a0) return reply(`💣 *RANJAU* (${MS_N}×${MS_N}, ${MS_MINES} ranjau)\n${msRender(g)}\n\nBuka: ${p}ranjau A3 • Bendera: ${p}ranjau f A3 • Menyerah: ${p}ranjau stop`);
    g = msNew();
    msGames.set(key, g);
    return reply(
      `💣 *RANJAU* — buka semua kotak aman tanpa menginjak ${MS_MINES} ranjau!\n${msRender(g)}\n\n` +
        `• Buka kotak: ${p}ranjau A3\n• Pasang/cabut bendera: ${p}ranjau f A3\n• Menyerah: ${p}ranjau stop\nKotak pertama dijamin aman. Menang dapat 🪙 koin Roma.`
    );
  }
  const flagMode = ['f', 'flag', 'bendera'].includes(a0);
  const cell = parseCell(flagMode ? args[1] : a0);
  if (!cell) return reply(`Tulis koordinat kolom A–G dan baris 1–7, contoh: ${p}ranjau B4`);
  const [r, c] = cell;
  g.t = Date.now();
  if (flagMode) {
    if (g.open[r][c]) return reply('Kotak itu sudah terbuka.');
    g.flag[r][c] = !g.flag[r][c];
    return reply(msRender(g));
  }
  if (g.open[r][c]) return reply('Kotak itu sudah terbuka.');
  if (g.flag[r][c]) return reply(`Kotak itu berbendera 🚩. Cabut dulu: ${p}ranjau f ${args[0].toUpperCase()}`);
  if (!g.mine) msPlace(g, r, c);
  if (g.mine[r][c]) {
    g.open[r][c] = true;
    msGames.delete(key);
    return reply(`💥 *DUAR!* Kamu menginjak ranjau.\n${msRender(g, true)}\n\nCoba lagi: ${p}ranjau`);
  }
  msFlood(g, r, c);
  if (g.opened >= MS_N * MS_N - MS_MINES) {
    msGames.delete(key);
    const prize = 40;
    addCoins(senderJid(msg), prize);
    return reply(`🎉 *MENANG!* Semua kotak aman terbuka.\n${msRender(g, true)}\n\n+${prize} 🪙 koin Roma`);
  }
  return reply(msRender(g));
};

// =====================================================================================================
// GAME 2: 2048
// =====================================================================================================
const g48 = new Map(); // `${chat}:${user}` -> { b, score, won, t }
const G48_TTL = 60 * 60 * 1000;
const rot = (b) => b[0].map((_, i) => b.map((row) => row[i]).reverse()); // putar 90° searah jarum jam

function slideLeft(b) {
  let gain = 0;
  const out = b.map((row) => {
    const t = row.filter(Boolean);
    for (let i = 0; i < t.length - 1; i++) {
      if (t[i] === t[i + 1]) {
        t[i] *= 2;
        gain += t[i];
        t.splice(i + 1, 1);
      }
    }
    while (t.length < 4) t.push(0);
    return t;
  });
  return { b: out, gain };
}
function g48Move(b, dir) {
  // putar supaya arah apa pun jadi "kiri", lalu putar balik
  const turns = { left: 0, down: 1, right: 2, up: 3 }[dir];
  let x = b;
  for (let i = 0; i < turns; i++) x = rot(x);
  const res = slideLeft(x);
  let y = res.b;
  for (let i = 0; i < (4 - turns) % 4; i++) y = rot(y);
  return { b: y, gain: res.gain };
}
const g48Same = (a, b) => a.every((row, i) => row.every((v, j) => v === b[i][j]));
function g48Spawn(b) {
  const empty = [];
  b.forEach((row, i) => row.forEach((v, j) => !v && empty.push([i, j])));
  if (!empty.length) return;
  const [i, j] = empty[rnd(empty.length)];
  b[i][j] = rnd(10) === 0 ? 4 : 2;
}
const g48Alive = (b) => ['left', 'right', 'up', 'down'].some((d) => !g48Same(g48Move(b, d).b, b));
const g48Render = (g) =>
  '```\n' +
  g.b.map((row) => row.map((v) => (v ? String(v) : '·').padStart(5)).join('')).join('\n') +
  `\n\`\`\`\nSkor: *${fmt(g.score)}* • Terbesar: ${Math.max(...g.b.flat())}`;
const DIRS = { w: 'up', a: 'left', s: 'down', d: 'right', atas: 'up', kiri: 'left', bawah: 'down', kanan: 'right', up: 'up', left: 'left', down: 'down', right: 'right' };

const cmd2048 = async ({ msg, args, reply, cfg }) => {
  const p = cfg.prefix;
  const key = msKey(msg);
  let g = g48.get(key);
  if (g && Date.now() - g.t > G48_TTL) {
    g48.delete(key);
    g = null;
  }
  const a0 = (args[0] || '').toLowerCase();
  const finish = (why) => {
    g48.delete(key);
    const prize = Math.min(80, Math.floor(g.score / 150));
    if (prize) addCoins(senderJid(msg), prize);
    return `${why}\nSkor akhir: *${fmt(g.score)}*${prize ? ` → +${prize} 🪙` : ''}`;
  };
  if (a0 === 'stop' || a0 === 'nyerah') {
    if (!g) return reply('Tidak ada permainan 2048 yang sedang berjalan.');
    return reply(finish('🏳️ Selesai.'));
  }
  if (!g || a0 === 'baru' || a0 === 'start') {
    g = { b: Array.from({ length: 4 }, () => Array(4).fill(0)), score: 0, won: false, t: Date.now() };
    g48Spawn(g.b);
    g48Spawn(g.b);
    g48.set(key, g);
    return reply(`🔢 *2048* — gabungkan angka sama sampai 2048!\n${g48Render(g)}\n\nGeser: ${p}2048 w (atas) / a (kiri) / s (bawah) / d (kanan)\nBerhenti: ${p}2048 stop`);
  }
  const dir = DIRS[a0];
  if (!dir) return reply(`${g48Render(g)}\n\nGeser: ${p}2048 w / a / s / d (atau atas/kiri/bawah/kanan)`);
  const res = g48Move(g.b, dir);
  if (g48Same(res.b, g.b)) return reply(`Tidak ada yang bergeser ke arah itu.\n${g48Render(g)}`);
  g.b = res.b;
  g.score += res.gain;
  g.t = Date.now();
  g48Spawn(g.b);
  let note = '';
  if (!g.won && g.b.flat().includes(2048)) {
    g.won = true;
    addCoins(senderJid(msg), 100);
    note = '\n🎉 *2048 TERCAPAI!* +100 🪙 — lanjut terus kalau mau.';
  }
  if (!g48Alive(g.b)) return reply(`${g48Render(g)}\n${finish('💀 *Game over*, tidak ada gerakan tersisa.')}`);
  return reply(g48Render(g) + note);
};

// =====================================================================================================
// GAME 3: CONNECT 4 (2 pemain)
// =====================================================================================================
const c4Games = new Map(); // chat -> game
const C4_TTL = 15 * 60 * 1000;
const C4R = 6;
const C4C = 7;
const C4E = ['⚪', '🔴', '🟡'];

function c4Render(g) {
  let s = [1, 2, 3, 4, 5, 6, 7].map(KEYCAP).join('') + '\n';
  for (let r = 0; r < C4R; r++) s += g.b[r].map((v) => C4E[v]).join('') + '\n';
  return s.trimEnd();
}
function c4Win(b, r, c, who) {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let n = 1;
    for (const sgn of [1, -1]) {
      let rr = r + dr * sgn;
      let cc = c + dc * sgn;
      while (rr >= 0 && rr < C4R && cc >= 0 && cc < C4C && b[rr][cc] === who) {
        n++;
        rr += dr * sgn;
        cc += dc * sgn;
      }
    }
    if (n >= 4) return true;
  }
  return false;
}
const c4Is = (g, i, msg) => senderIds(msg).some((d) => g.ids[i].includes(d));

const c4 = async ({ sock, msg, args, reply, cfg }) => {
  const p = cfg.prefix;
  if (!isGroup(msg)) return reply('Connect 4 dimainkan berdua di grup.');
  const chat = msg.key.remoteJid;
  let g = c4Games.get(chat);
  if (g && Date.now() - g.t > C4_TTL) {
    c4Games.delete(chat);
    g = null;
  }
  const a0 = (args[0] || '').toLowerCase();
  if (a0 === 'stop' || a0 === 'nyerah') {
    if (!g) return reply('Tidak ada permainan Connect 4 di grup ini.');
    const who = [0, 1].find((i) => c4Is(g, i, msg));
    if (who === undefined) return reply('Hanya pemain yang bisa menghentikan permainan.');
    c4Games.delete(chat);
    const win = 1 - who;
    return send(sock, msg, `🏳️ @${digits(g.jid[who])} menyerah. *@${digits(g.jid[win])}* menang!`, g.jid);
  }
  if (/^[1-7]$/.test(a0)) {
    if (!g) return reply(`Belum ada permainan. Mulai dengan ${p}c4 @lawan`);
    const turn = g.turn;
    if (!c4Is(g, turn, msg)) {
      return c4Is(g, 1 - turn, msg) ? reply('Bukan giliranmu.') : reply('Kamu bukan pemain di permainan ini.');
    }
    const c = parseInt(a0, 10) - 1;
    let r = C4R - 1;
    while (r >= 0 && g.b[r][c]) r--;
    if (r < 0) return reply('Kolom itu penuh, pilih kolom lain.');
    const who = turn + 1;
    g.b[r][c] = who;
    g.t = Date.now();
    g.moves++;
    if (c4Win(g.b, r, c, who)) {
      c4Games.delete(chat);
      addCoins(g.jid[turn], 25);
      return send(sock, msg, `🏆 *@${digits(g.jid[turn])} MENANG!* (${C4E[who]} empat berderet)\n${c4Render(g)}\n+25 🪙`, g.jid);
    }
    if (g.moves >= C4R * C4C) {
      c4Games.delete(chat);
      return reply(`🤝 *Seri!* Papan penuh.\n${c4Render(g)}`);
    }
    g.turn = 1 - turn;
    return send(sock, msg, `${c4Render(g)}\n\nGiliran ${C4E[g.turn + 1]} @${digits(g.jid[g.turn])} → ${p}c4 <1-7>`, g.jid);
  }
  if (g) return send(sock, msg, `${c4Render(g)}\n\nGiliran ${C4E[g.turn + 1]} @${digits(g.jid[g.turn])} → ${p}c4 <1-7>`, g.jid);
  const t = mentionOf(msg);
  if (!t) return reply(`🔴🟡 *CONNECT 4* — sambung 4 bola berderet (mendatar, tegak, atau miring).\nMulai: ${p}c4 @lawan (atau balas pesan lawan dengan ${p}c4)\nJalan: ${p}c4 <kolom 1-7> • Menyerah: ${p}c4 stop`);
  const me = senderJid(msg);
  if (digits(t) === digits(me) || senderIds(msg).includes(digits(t))) return reply('Tidak bisa melawan diri sendiri 😄');
  if (digits(t) === digits(cfg.number)) return reply('Bot tidak ikut main, ajak temanmu.');
  g = {
    b: Array.from({ length: C4R }, () => Array(C4C).fill(0)),
    jid: [me, t],
    ids: [senderIds(msg), [digits(t)]],
    turn: 0,
    moves: 0,
    t: Date.now(),
  };
  c4Games.set(chat, g);
  return send(sock, msg, `🔴🟡 *CONNECT 4*\n🔴 @${digits(me)}  vs  🟡 @${digits(t)}\n\n${c4Render(g)}\n\nGiliran 🔴 @${digits(me)} → ${p}c4 <1-7>`, g.jid);
};

// =====================================================================================================
// GAME 4: JEMBATAN KACA (taruhan koin Roma)
// =====================================================================================================
const JB_MULT = [1.3, 1.8, 2.6, 4, 7, 15];
const JB_TTL = 10 * 60 * 1000;
const jbGames = new Map(); // user digits -> { bet, step, t, chat }
const jbBar = (step) => JB_MULT.map((m, i) => (i < step ? '🟩' : i === step ? '⬜' : '▫️')).join('');

const jembatan = async ({ msg, args, reply, cfg }) => {
  const p = cfg.prefix;
  if (!coins()) return reply('Fitur koin belum siap.');
  const who = senderJid(msg);
  const key = digits(who);
  let g = jbGames.get(key);
  if (g && Date.now() - g.t > JB_TTL) {
    jbGames.delete(key);
    g = null; // taruhan hangus karena ditinggal
  }
  const a0 = (args[0] || '').toLowerCase();
  if (g && ['kiri', 'kanan', 'l', 'r', 'k', 'ka'].includes(a0)) {
    g.t = Date.now();
    const safe = rnd(2) === 0 ? 'kiri' : 'kanan';
    const pick = a0 === 'kiri' || a0 === 'l' || a0 === 'k' ? 'kiri' : 'kanan';
    if (pick !== safe) {
      jbGames.delete(key);
      return reply(`💥 Kaca ${pick} pecah! Kamu jatuh di langkah ${g.step + 1}.\n(Yang aman: ${safe})\n-${fmt(g.bet)} 🪙\nSaldo: ${fmt(balance(who))} 🪙`);
    }
    g.step++;
    if (g.step >= JB_MULT.length) {
      jbGames.delete(key);
      const win = Math.floor(g.bet * JB_MULT[JB_MULT.length - 1]);
      addCoins(who, win);
      return reply(`🏁 *SAMPAI SEBERANG!* ${jbBar(g.step)}\n+${fmt(win)} 🪙 (×${JB_MULT[JB_MULT.length - 1]})\nSaldo: ${fmt(balance(who))} 🪙`);
    }
    const cur = Math.floor(g.bet * JB_MULT[g.step - 1]);
    return reply(`✅ Aman! ${jbBar(g.step)}\nPotensi tarik sekarang: *${fmt(cur)}* 🪙 (×${JB_MULT[g.step - 1]})\nLangkah berikut ×${JB_MULT[g.step]}: ${p}jembatan kiri | kanan\nAtau ambil: ${p}jembatan ambil`);
  }
  if (g && (a0 === 'ambil' || a0 === 'tarik' || a0 === 'cashout')) {
    if (g.step === 0) return reply(`Belum melangkah. Pilih ${p}jembatan kiri | kanan dulu.`);
    jbGames.delete(key);
    const win = Math.floor(g.bet * JB_MULT[g.step - 1]);
    addCoins(who, win);
    return reply(`💰 Kamu berhenti di langkah ${g.step} dan membawa *${fmt(win)}* 🪙 (untung ${fmt(win - g.bet)}).\nSaldo: ${fmt(balance(who))} 🪙`);
  }
  if (g) return reply(`🌉 Sedang jalan: ${jbBar(g.step)} (taruhan ${fmt(g.bet)} 🪙)\nPilih: ${p}jembatan kiri | kanan${g.step ? ` | ambil (${fmt(Math.floor(g.bet * JB_MULT[g.step - 1]))} 🪙)` : ''}`);
  const bet = parseInt(a0, 10);
  if (!bet) {
    return reply(
      `🌉 *JEMBATAN KACA* — 6 langkah, tiap langkah ada kaca kiri/kanan, hanya satu yang kuat.\nPengali: ${JB_MULT.map((m) => '×' + m).join(' ')}\n\n` +
        `Mulai: ${p}jembatan <taruhan 10-500>\nLangkah: ${p}jembatan kiri | kanan\nAmbil hadiah kapan saja: ${p}jembatan ambil\nSaldo kamu: ${fmt(balance(who))} 🪙`
    );
  }
  if (bet < 10 || bet > 500) return reply('Taruhan 10 sampai 500 koin.');
  if (balance(who) < bet) return reply(`Koin tidak cukup. Saldo: ${fmt(balance(who))} 🪙 (ambil ${p}harian dulu).`);
  addCoins(who, -bet);
  jbGames.set(key, { bet, step: 0, t: Date.now() });
  return reply(`🌉 Taruhan ${fmt(bet)} 🪙 dipasang.\n${jbBar(0)}\nLangkah 1 (×${JB_MULT[0]}): ${p}jembatan kiri | kanan`);
};

// =====================================================================================================
// GAME 5: REFLEX (grup, siapa paling cepat ketik GAS)
// =====================================================================================================
const rfGames = new Map(); // chat -> { phase, early:Set, at, timers }
const normWord = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

const reflex = async ({ msg, reply, cfg }) => {
  const chat = msg.key.remoteJid;
  if (!isGroup(msg)) return reply('Reflex seru dimainkan ramai-ramai di grup.');
  const old = rfGames.get(chat);
  if (old && Date.now() - old.start < 60000) return reply('Ronde reflex masih berjalan.');
  const g = { phase: 'wait', early: new Set(), start: Date.now(), at: 0, timers: [] };
  rfGames.set(chat, g);
  await reply('🚦 *REFLEX!* Tunggu sampai lampu HIJAU 🟢 lalu ketik *GAS* secepatnya.\n⚠️ Ketik sebelum hijau = *didiskualifikasi*.\nBersiap...');
  g.timers.push(
    later(async () => {
      if (rfGames.get(chat) !== g) return;
      g.phase = 'go';
      g.at = Date.now();
      await say(chat, { text: '🟢🟢🟢 *KETIK "GAS" SEKARANG!* 🟢🟢🟢' });
      g.timers.push(
        later(() => {
          if (rfGames.get(chat) !== g) return;
          rfGames.delete(chat);
          say(chat, { text: '⌛ Tidak ada yang menjawab. Ronde selesai.' });
        }, 15000)
      );
    }, 3000 + rnd(6000))
  );
};

async function rfOnMessage({ sock, msg, text }) {
  const chat = msg.key.remoteJid;
  const g = rfGames.get(chat);
  if (!g || normWord(text) !== 'gas' || msg.key.fromMe) return false;
  const who = senderJid(msg);
  const id = digits(who);
  if (g.phase === 'wait') {
    if (!g.early.has(id)) {
      g.early.add(id);
      await send(sock, msg, `🙈 @${id} terlalu cepat! Didiskualifikasi dari ronde ini.`, [who]);
    }
    return true;
  }
  if (g.phase === 'go') {
    if (g.early.has(id)) return true;
    g.phase = 'done';
    g.timers.forEach(clearTimeout);
    rfGames.delete(chat);
    const ms = Date.now() - g.at;
    const prize = 15;
    addCoins(who, prize);
    await send(sock, msg, `🏆 *@${id}* tercepat! ⚡ ±${ms} ms (termasuk jeda jaringan)\n+${prize} 🪙`, [who]);
    return true;
  }
  return false;
}

// =====================================================================================================
// GAME 6: MEMORI EMOJI
// =====================================================================================================
const MEM_SET = ['🍎', '🍌', '🍇', '🍒', '🍉', '🍓', '🚗', '⚽', '🐶', '🐱', '🌙', '⭐'];
const memGames = new Map(); // `${chat}:${user}` -> { level, seq, phase, t }
const MEM_TTL = 5 * 60 * 1000;
const cleanEmoji = (s) => [...String(s || '').replace(/[\s️‍,]/g, '')];

async function memRound(chat, who, g) {
  g.seq = Array.from({ length: 3 + g.level }, () => MEM_SET[rnd(MEM_SET.length)]);
  g.phase = 'show';
  g.t = Date.now();
  const shown = await say(chat, { text: `🧠 *MEMORI* — level ${g.level}\nIngat urutan ini (hilang dalam ${2 + g.level} detik):\n\n${g.seq.join(' ')}`, mentions: [who] });
  later(async () => {
    if (memGames.get(g.key) !== g) return;
    if (shown && shown.key) await say(chat, { delete: shown.key });
    g.phase = 'ask';
    g.t = Date.now();
    await say(chat, { text: `✍️ @${digits(who)}, ketik urutannya sekarang! (${g.seq.length} emoji, tanpa perintah)`, mentions: [who] });
  }, (2 + g.level) * 1000);
}

const memori = async ({ msg, args, reply, cfg }) => {
  const chat = msg.key.remoteJid;
  const who = senderJid(msg);
  const key = `${chat}:${digits(who)}`;
  const a0 = (args[0] || '').toLowerCase();
  const g = memGames.get(key);
  if (a0 === 'stop') {
    if (!g) return reply('Tidak ada permainan memori yang berjalan.');
    memGames.delete(key);
    return reply(`🏳️ Selesai di level ${g.level}.`);
  }
  if (g && Date.now() - g.t < MEM_TTL) return reply('Permainan memorimu masih berjalan. Ketik urutan emojinya, atau ' + cfg.prefix + 'memori stop.');
  const ng = { key, level: 1, seq: [], phase: 'show', t: Date.now(), who, chat };
  memGames.set(key, ng);
  await reply(`🧠 Siap? Bot akan menampilkan urutan emoji lalu menghapusnya. Ketik ulang urutannya. Tiap level makin panjang, hadiah koin makin besar!`);
  return memRound(chat, who, ng);
};

async function memOnMessage({ sock, msg, text }) {
  const chat = msg.key.remoteJid;
  const key = `${chat}:${digits(senderJid(msg))}`;
  const g = memGames.get(key);
  if (!g || g.phase !== 'ask') return false;
  const got = cleanEmoji(text);
  if (!got.length || !got.every((e) => MEM_SET.includes(e))) return false; // bukan jawaban, abaikan
  const who = senderJid(msg);
  if (got.join('') === g.seq.join('')) {
    const prize = g.level * 4;
    addCoins(who, prize);
    g.level++;
    g.phase = 'show';
    await send(sock, msg, `✅ Benar! +${prize} 🪙 → lanjut level ${g.level}...`);
    later(() => memRound(chat, who, g), 2000);
  } else {
    memGames.delete(key);
    await send(sock, msg, `❌ Salah. Urutan yang benar:\n${g.seq.join(' ')}\nKamu berhenti di level ${g.level}.`);
  }
  return true;
}

// =====================================================================================================
async function onMessage(ctx) {
  if (isGroup(ctx.msg) && (await rfOnMessage(ctx))) return true;
  return memOnMessage(ctx);
}

const commands = {
  ...tools,
  ranjau,
  minesweeper: ranjau,
  '2048': cmd2048,
  c4,
  connect4,
  jembatan,
  reflex,
  memori,
};
function connect4(ctx) {
  return c4(ctx);
}

// Nama perintah game: ikut dimatikan oleh !gamemode off
const GAMES = new Set(['ranjau', 'minesweeper', '2048', 'c4', 'connect4', 'jembatan', 'reflex', 'memori']);

module.exports = { commands, onMessage, GAMES };
