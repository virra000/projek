// Tools canggih (murni JavaScript, tanpa layanan luar, aman untuk nodejs-mobile).
//   hmac        HMAC dari teks dengan kunci rahasia (sha1/sha256/sha512)
//   cron        jelaskan ekspresi cron + 5 jadwal jalan berikutnya (WIB)
//   waktudunia  jam sekarang di banyak kota dunia
//   casing      ubah gaya penulisan: camel, snake, kebab, pascal, constant, title
//   analisateks statistik teks: kata, kalimat, waktu baca, kata terbanyak
//   luhn        cek nomor kartu/ID dengan algoritma Luhn (hanya hitung, tidak disimpan)
//   csvjson     CSV -> JSON          jsoncsv  JSON (daftar objek) -> CSV
//   jsonget     ambil nilai dari JSON lewat jalur: data.items[0].nama
//   matriks     determinan, invers, transpos, perkalian matriks
//   hexteks     teks <-> hex
const crypto = require('crypto');

// ---------- util ----------
function ctxInfo(msg) {
  const m = msg.message || {};
  return (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
}
function quotedText(msg) {
  const q = ctxInfo(msg).quotedMessage || {};
  return (
    q.conversation ||
    (q.extendedTextMessage && q.extendedTextMessage.text) ||
    (q.imageMessage && q.imageMessage.caption) ||
    (q.videoMessage && q.videoMessage.caption) ||
    ''
  ).trim();
}
// Isi pesan utuh (baris baru tetap ada) tanpa kata perintahnya
function bodyOf(msg) {
  const m = msg.message || {};
  const t =
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    '';
  return t.replace(/^\s*\S+[ \t]*/, '').trim();
}
const multi = (msg) => bodyOf(msg) || quotedText(msg);
const code = (t) => '```' + t + '```';

// ---------- hmac ----------
const hmac = async ({ args, reply, cfg }) => {
  const alg = (args[0] || '').toLowerCase();
  if (!['sha1', 'sha256', 'sha512', 'md5'].includes(alg) || args.length < 3) {
    return reply(`Pakai: ${cfg.prefix}hmac <sha1|sha256|sha512> <kunci> <teks>\nContoh: ${cfg.prefix}hmac sha256 rahasia halo dunia`);
  }
  const key = args[1];
  const text = args.slice(2).join(' ');
  const h = crypto.createHmac(alg, key).update(text).digest();
  return reply(`🔐 *HMAC-${alg.toUpperCase()}*\nhex:\n${h.toString('hex')}\n\nbase64:\n${h.toString('base64')}`);
};

// ---------- cron ----------
const CRON_RANGES = [
  [0, 59, 'menit'],
  [0, 23, 'jam'],
  [1, 31, 'tanggal'],
  [1, 12, 'bulan'],
  [0, 7, 'hari'],
];
const NAMA_HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const NAMA_BULAN = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function parseCronField(src, [lo, hi, nm]) {
  const set = new Set();
  let star = false;
  for (const part of src.split(',')) {
    const [rng, stepS] = part.split('/');
    const step = stepS === undefined ? 1 : Number(stepS);
    if (!Number.isInteger(step) || step < 1) throw new Error(`langkah "${stepS}" di kolom ${nm} tidak valid`);
    let a, b;
    if (rng === '*') {
      a = lo;
      b = hi;
      if (stepS === undefined) star = true;
    } else if (/^\d+-\d+$/.test(rng)) {
      [a, b] = rng.split('-').map(Number);
    } else if (/^\d+$/.test(rng)) {
      a = Number(rng);
      b = stepS === undefined ? a : hi;
    } else throw new Error(`"${rng}" di kolom ${nm} tidak valid`);
    if (a < lo || b > hi || a > b) throw new Error(`nilai di kolom ${nm} harus ${lo}-${hi}`);
    for (let v = a; v <= b; v += step) set.add(v);
  }
  return { set, star };
}

function parseCron(expr) {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) throw new Error('harus 5 kolom: menit jam tanggal bulan hari');
  const p = f.map((x, i) => parseCronField(x, CRON_RANGES[i]));
  if (p[4].set.has(7)) {
    p[4].set.delete(7);
    p[4].set.add(0);
  }
  return p;
}

function cronMatch(p, d) {
  // d = Date yang sudah digeser ke WIB, dibaca lewat getUTC*
  if (!p[0].set.has(d.getUTCMinutes()) || !p[1].set.has(d.getUTCHours()) || !p[3].set.has(d.getUTCMonth() + 1)) return false;
  const domOk = p[2].set.has(d.getUTCDate());
  const dowOk = p[4].set.has(d.getUTCDay());
  // aturan cron baku: kalau tanggal & hari sama-sama dibatasi, cukup salah satu cocok
  if (!p[2].star && !p[4].star) return domOk || dowOk;
  return domOk && dowOk;
}

const wib = (t) => {
  const d = new Date(t + 7 * 3600000);
  const z = (n) => String(n).padStart(2, '0');
  return `${NAMA_HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${NAMA_BULAN[d.getUTCMonth() + 1]} ${d.getUTCFullYear()} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())} WIB`;
};

function describeCron(expr) {
  const f = expr.trim().split(/\s+/);
  const [mi, ja, tg, bl, hr] = f;
  const z = (n) => String(n).padStart(2, '0');
  const out = [];
  if (/^\d+$/.test(mi) && /^\d+$/.test(ja)) out.push(`pukul ${z(ja)}:${z(mi)}`);
  else if (mi.startsWith('*/') && ja === '*') out.push(`setiap ${mi.slice(2)} menit`);
  else if (mi === '*' && ja === '*') out.push('setiap menit');
  else if (/^\d+$/.test(mi) && ja === '*') out.push(`menit ke-${mi} setiap jam`);
  else out.push(`menit [${mi}] jam [${ja}]`);
  if (tg !== '*') out.push(`tanggal ${tg}`);
  if (bl !== '*') out.push(`bulan ${bl}`);
  if (hr !== '*') out.push(`hari ${hr.replace(/\d/g, (d) => NAMA_HARI[Number(d) % 7])}`);
  return out.join(', ');
}

const cron = async ({ args, reply, cfg }) => {
  const expr = args.join(' ');
  if (!expr) return reply(`Pakai: ${cfg.prefix}cron <menit jam tanggal bulan hari>\nContoh: ${cfg.prefix}cron */15 8-17 * * 1-5\n(hari 0=Minggu ... 6=Sabtu, waktu dihitung WIB)`);
  let p;
  try {
    p = parseCron(expr);
  } catch (e) {
    return reply('❌ Ekspresi cron salah: ' + e.message);
  }
  const runs = [];
  let t = Math.floor(Date.now() / 60000) * 60000 + 60000;
  const limit = t + 366 * 86400000;
  for (; t <= limit && runs.length < 5; t += 60000) {
    if (cronMatch(p, new Date(t + 7 * 3600000))) runs.push(t);
  }
  return reply(
    `⏰ *CRON* \`${expr}\`\nArtinya: ${describeCron(expr)}\n\n` +
      (runs.length ? 'Jalan berikutnya:\n' + runs.map((r, i) => `${i + 1}. ${wib(r)}`).join('\n') : 'Tidak ada jadwal dalam 1 tahun ke depan.')
  );
};

// ---------- waktudunia ----------
const ZONES = {
  jakarta: ['Jakarta (WIB)', 'Asia/Jakarta'],
  makassar: ['Makassar (WITA)', 'Asia/Makassar'],
  jayapura: ['Jayapura (WIT)', 'Asia/Jayapura'],
  singapura: ['Singapura', 'Asia/Singapore'],
  kualalumpur: ['Kuala Lumpur', 'Asia/Kuala_Lumpur'],
  bangkok: ['Bangkok', 'Asia/Bangkok'],
  tokyo: ['Tokyo', 'Asia/Tokyo'],
  seoul: ['Seoul', 'Asia/Seoul'],
  beijing: ['Beijing', 'Asia/Shanghai'],
  delhi: ['New Delhi', 'Asia/Kolkata'],
  dubai: ['Dubai', 'Asia/Dubai'],
  mekkah: ['Mekkah', 'Asia/Riyadh'],
  istanbul: ['Istanbul', 'Europe/Istanbul'],
  moskow: ['Moskow', 'Europe/Moscow'],
  kairo: ['Kairo', 'Africa/Cairo'],
  london: ['London', 'Europe/London'],
  paris: ['Paris', 'Europe/Paris'],
  amsterdam: ['Amsterdam', 'Europe/Amsterdam'],
  berlin: ['Berlin', 'Europe/Berlin'],
  newyork: ['New York', 'America/New_York'],
  chicago: ['Chicago', 'America/Chicago'],
  losangeles: ['Los Angeles', 'America/Los_Angeles'],
  saopaulo: ['São Paulo', 'America/Sao_Paulo'],
  sydney: ['Sydney', 'Australia/Sydney'],
  auckland: ['Auckland', 'Pacific/Auckland'],
};
const DEFAULT_ZONES = ['jakarta', 'tokyo', 'mekkah', 'london', 'newyork', 'losangeles', 'sydney'];

function zoneTime(tz, date) {
  const dtf = new Intl.DateTimeFormat('id-ID', {
    timeZone: tz,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return dtf.format(date).replace(/\./g, ':');
}

const waktudunia = async ({ args, reply, cfg }) => {
  const want = args.length ? args.map((a) => a.toLowerCase().replace(/[^a-z]/g, '')) : DEFAULT_ZONES;
  const keys = want.filter((k) => ZONES[k]);
  if (!keys.length) {
    return reply(`Kota tidak dikenal. Pilihan: ${Object.keys(ZONES).join(', ')}\nContoh: ${cfg.prefix}waktudunia tokyo london newyork`);
  }
  const now = new Date();
  try {
    const rows = keys.map((k) => `• ${ZONES[k][0]}: ${zoneTime(ZONES[k][1], now)}`);
    return reply('🌍 *JAM DUNIA*\n' + rows.join('\n') + (args.length ? '' : `\n\nKota lain: ${cfg.prefix}waktudunia <kota> (${Object.keys(ZONES).length} kota tersedia)`));
  } catch (e) {
    return reply('Perangkat ini belum mendukung data zona waktu.');
  }
};

// ---------- casing ----------
function words(s) {
  return String(s)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-./]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const STYLES = {
  camel: (w) => w.map((x, i) => (i ? cap(x) : x.toLowerCase())).join(''),
  pascal: (w) => w.map(cap).join(''),
  snake: (w) => w.map((x) => x.toLowerCase()).join('_'),
  kebab: (w) => w.map((x) => x.toLowerCase()).join('-'),
  constant: (w) => w.map((x) => x.toUpperCase()).join('_'),
  title: (w) => w.map(cap).join(' '),
  sentence: (w) => cap(w.join(' ').toLowerCase()),
  dot: (w) => w.map((x) => x.toLowerCase()).join('.'),
};

const casing = async ({ msg, args, reply, cfg }) => {
  const style = (args[0] || '').toLowerCase();
  const text = args.slice(1).join(' ') || quotedText(msg);
  if (!STYLES[style] || !text) {
    return reply(`Pakai: ${cfg.prefix}casing <gaya> <teks> (atau balas pesan)\nGaya: ${Object.keys(STYLES).join(', ')}\nContoh: ${cfg.prefix}casing snake namaPenggunaBaru`);
  }
  return reply(code(STYLES[style](words(text))));
};

// ---------- analisateks ----------
const STOP = new Set('yang dan di ke dari untuk dengan itu ini pada atau juga tidak ada akan saya aku kamu dia kita kami mereka sudah bisa lebih karena dalam adalah the a an of to in is and for on'.split(' '));

const analisateks = async ({ msg, args, reply, cfg }) => {
  const t = multi(msg) || args.join(' ');
  if (!t) return reply(`Ketik ${cfg.prefix}analisateks <teks> atau balas pesan berisi teks.`);
  // Tanpa \p{L}\p{N}: Node di Android (nodejs-mobile) tidak mendukung Unicode property escapes
  const ws = (t.toLowerCase().match(/[0-9a-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF']+/g) || []);
  const sentences = t.split(/[.!?…]+\s|\n+/).filter((x) => x.trim()).length;
  const freq = new Map();
  for (const w of ws) if (w.length > 2 && !STOP.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const mins = ws.length / 200;
  const baca = mins < 1 ? `${Math.max(1, Math.round(mins * 60))} detik` : `${mins.toFixed(1)} menit`;
  return reply(
    `📊 *ANALISA TEKS*\n` +
      `Karakter: ${t.length} (tanpa spasi ${t.replace(/\s/g, '').length})\n` +
      `Kata: ${ws.length}, unik: ${new Set(ws).size}\n` +
      `Kalimat/baris: ${sentences}\n` +
      `Rata-rata panjang kata: ${ws.length ? (ws.join('').length / ws.length).toFixed(1) : 0} huruf\n` +
      `Waktu baca: ± ${baca}\n` +
      (top.length ? `Kata terbanyak: ${top.map(([w, n]) => `${w} (${n})`).join(', ')}` : '')
  );
};

// ---------- luhn ----------
const luhn = async ({ args, reply, cfg }) => {
  const n = args.join('').replace(/[\s-]/g, '');
  if (!/^\d{6,30}$/.test(n)) return reply(`Pakai: ${cfg.prefix}luhn <nomor>\nHanya angka (6-30 digit). Dihitung di perangkat, tidak disimpan.`);
  const sum = (digits) => {
    let s = 0;
    let dbl = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = Number(digits[i]);
      if (dbl) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      s += d;
      dbl = !dbl;
    }
    return s;
  };
  const ok = sum(n) % 10 === 0;
  const check = (10 - (sum(n.slice(0, -1) + '0') % 10)) % 10;
  return reply(
    `🔢 *LUHN*\nPanjang: ${n.length} digit\nHasil: ${ok ? '✅ lolos checksum' : '❌ tidak lolos checksum'}` +
      (ok ? '' : `\nDigit terakhir yang cocok: ${check}`) +
      `\n\n(Ini hanya cek format angka, bukan bukti nomor itu aktif/asli.)`
  );
};

// ---------- csv <-> json ----------
function parseCsv(text) {
  const first = text.split('\n')[0];
  const delim = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cur);
      cur = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      cur = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}
const autoType = (v) => (v !== '' && /^-?\d+(\.\d+)?$/.test(v) && v.length < 16 ? Number(v) : v === 'true' ? true : v === 'false' ? false : v);

const csvjson = async ({ msg, reply, cfg }) => {
  const t = quotedText(msg) || bodyOf(msg);
  if (!t) return reply(`Balas pesan berisi CSV dengan ${cfg.prefix}csvjson, atau tulis CSV di bawah perintah (baris pertama = nama kolom).`);
  const rows = parseCsv(t);
  if (rows.length < 2) return reply('CSV butuh minimal 2 baris (judul kolom + 1 data).');
  const head = rows[0].map((h) => h.trim());
  const data = rows.slice(1, 201).map((r) => Object.fromEntries(head.map((h, i) => [h || 'kolom' + (i + 1), autoType((r[i] || '').trim())])));
  const j = JSON.stringify(data, null, 2);
  return reply(`📄 *CSV → JSON* (${data.length} baris)\n${code(j.slice(0, 3400))}` + (j.length > 3400 ? '\n(dipotong, terlalu panjang)' : ''));
};

const jsoncsv = async ({ msg, args, reply, cfg }) => {
  const t = quotedText(msg) || bodyOf(msg) || args.join(' ');
  if (!t) return reply(`Balas pesan berisi JSON (daftar objek) dengan ${cfg.prefix}jsoncsv`);
  let arr;
  try {
    arr = JSON.parse(t);
  } catch (e) {
    return reply('❌ JSON tidak valid: ' + e.message.slice(0, 100));
  }
  if (!Array.isArray(arr) || !arr.length || typeof arr[0] !== 'object') return reply('JSON harus berupa daftar objek, mis. [{"a":1},{"a":2}]');
  const cols = [...new Set(arr.slice(0, 500).flatMap((o) => Object.keys(o || {})))];
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const csv = [cols.join(','), ...arr.slice(0, 500).map((o) => cols.map((c) => esc(o && o[c])).join(','))].join('\n');
  return reply(`📄 *JSON → CSV* (${Math.min(arr.length, 500)} baris)\n${code(csv.slice(0, 3400))}`);
};

// ---------- jsonget ----------
const jsonget = async ({ msg, args, reply, cfg }) => {
  const usage = `Pakai: ${cfg.prefix}jsonget <jalur> lalu JSON di baris bawah (atau balas pesan JSON)\nContoh: ${cfg.prefix}jsonget data.items[0].nama`;
  const path = args[0];
  const src = quotedText(msg) || bodyOf(msg).replace(/^\S+\s*/, '');
  if (!path || !src) return reply(usage);
  let obj;
  try {
    obj = JSON.parse(src);
  } catch (e) {
    return reply('❌ JSON tidak valid: ' + e.message.slice(0, 100));
  }
  const parts = path.replace(/\[(\d+|"[^"]*"|'[^']*')\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (const raw of parts) {
    const k = raw.replace(/^["']|["']$/g, '');
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, k)) {
      return reply(`❌ Jalur "${path}" tidak ditemukan (berhenti di "${k}").`);
    }
    cur = cur[k];
  }
  const out = typeof cur === 'object' ? JSON.stringify(cur, null, 2) : String(cur);
  return reply(`🎯 *${path}*\n${code(out.slice(0, 3400))}`);
};

// ---------- matriks ----------
function parseMatrix(s) {
  const m = s
    .split(';')
    .map((r) => r.trim().split(/[\s,]+/).filter(Boolean).map(Number))
    .filter((r) => r.length);
  if (!m.length || m.some((r) => r.length !== m[0].length || r.some((x) => !Number.isFinite(x)))) throw new Error('bentuk matriks tidak valid');
  if (m.length > 6 || m[0].length > 6) throw new Error('maksimal 6×6');
  return m;
}
const fmtN = (x) => String(Math.round(x * 1e6) / 1e6).replace(/^-0$/, '0');
const showM = (m) => m.map((r) => '[ ' + r.map(fmtN).join('  ') + ' ]').join('\n');

function det(m) {
  const n = m.length;
  const a = m.map((r) => r.slice());
  let d = 1;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    if (Math.abs(a[p][i]) < 1e-12) return 0;
    if (p !== i) {
      [a[p], a[i]] = [a[i], a[p]];
      d = -d;
    }
    d *= a[i][i];
    for (let r = i + 1; r < n; r++) {
      const f = a[r][i] / a[i][i];
      for (let c = i; c < n; c++) a[r][c] -= f * a[i][c];
    }
  }
  return d;
}
function inverse(m) {
  const n = m.length;
  const a = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    if (Math.abs(a[p][i]) < 1e-12) return null;
    [a[p], a[i]] = [a[i], a[p]];
    const pv = a[i][i];
    for (let c = 0; c < 2 * n; c++) a[i][c] /= pv;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = a[r][i];
      for (let c = 0; c < 2 * n; c++) a[r][c] -= f * a[i][c];
    }
  }
  return a.map((r) => r.slice(n));
}

const matriks = async ({ args, reply, cfg }) => {
  const op = (args[0] || '').toLowerCase();
  const rest = args.slice(1).join(' ');
  const usage =
    `Pakai: ${cfg.prefix}matriks <det|inv|trans|kali> <matriks>\n` +
    `Baris dipisah titik koma. Contoh:\n${cfg.prefix}matriks det 1 2; 3 4\n${cfg.prefix}matriks inv 2 0; 0 4\n${cfg.prefix}matriks kali 1 2; 3 4 x 5 6; 7 8`;
  if (!['det', 'inv', 'trans', 'kali'].includes(op) || !rest) return reply(usage);
  try {
    if (op === 'kali') {
      const [x, y] = rest.split(/\s+x\s+|\|/i);
      if (!y) return reply(usage);
      const A = parseMatrix(x);
      const B = parseMatrix(y);
      if (A[0].length !== B.length) return reply(`❌ Kolom A (${A[0].length}) harus sama dengan baris B (${B.length}).`);
      const C = A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
      return reply(`✖️ *A × B*\n${code(showM(C))}`);
    }
    const A = parseMatrix(rest);
    if (op === 'trans') return reply(`🔄 *Transpos*\n${code(showM(A[0].map((_, j) => A.map((r) => r[j]))))}`);
    if (A.length !== A[0].length) return reply('❌ Determinan/invers hanya untuk matriks persegi.');
    if (op === 'det') return reply(`📐 *Determinan* = ${fmtN(det(A))}`);
    const inv = inverse(A);
    return reply(inv ? `📐 *Invers*\n${code(showM(inv))}` : '❌ Matriks singular (determinan 0), tidak punya invers.');
  } catch (e) {
    return reply('❌ ' + e.message);
  }
};

// ---------- hexteks ----------
const hexteks = async ({ msg, args, reply, cfg }) => {
  const mode = (args[0] || '').toLowerCase();
  const text = args.slice(1).join(' ') || quotedText(msg);
  if (!['enc', 'dec'].includes(mode) || !text) return reply(`Pakai: ${cfg.prefix}hexteks <enc|dec> <teks>\nContoh: ${cfg.prefix}hexteks enc Halo\n${cfg.prefix}hexteks dec 48616c6f`);
  if (mode === 'enc') return reply(code(Buffer.from(text, 'utf8').toString('hex').replace(/(..)/g, '$1 ').trim().slice(0, 3400)));
  const h = text.replace(/0x|[\s,:-]/gi, '');
  if (!/^[0-9a-f]+$/i.test(h) || h.length % 2) return reply('❌ Hex tidak valid (harus pasangan 2 digit 0-9 a-f).');
  return reply(code(Buffer.from(h, 'hex').toString('utf8').slice(0, 3400)));
};

const commands = { hmac, cron, waktudunia, jamdunia: waktudunia, casing, analisateks, luhn, csvjson, jsoncsv, jsonget, matriks, hexteks };

module.exports = { commands, _t: { parseCron, cronMatch, det, inverse, parseCsv, words, STYLES } };
