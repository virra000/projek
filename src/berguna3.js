// Fitur berguna tahap 3 (murni JavaScript, aman untuk nodejs-mobile):
//   !kas [masuk|keluar|riwayat|batal|reset]   buku kas grup/pribadi (tersimpan, tidak hilang saat restart)
//   !absen mulai <judul> / !hadir / !izin / !sakit / !absen / !absen selesai   daftar hadir grup
//   !terbilang <angka>                          angka jadi kata ("dua ratus lima puluh ribu")
//   !romawi <angka|angka romawi>                konversi angka <-> romawi
//   !hari <tgl-bln-thn>                         nama hari + pasaran Jawa (weton) + neptu
//   !persen <p> dari <x> | <a> per <b> | <a> ke <b>   hitung persentase
//   !urut a, b, c                               acak urutan daftar (giliran, presentasi, dll)
//   !piket a, b, c                              jadwal piket bergilir 7 hari ke depan
//   !zona [HH:MM zona]                          jam di berbagai kota (tanpa DST) + konversi jam
const settings = require('./settings');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const WIB = 7 * 3600 * 1000;
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const pad = (n) => String(n).padStart(2, '0');

// ---------- util angka ----------
function rupiah(n) {
  const neg = n < 0;
  const s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + 'Rp ' + s;
}
// "50000", "50.000", "50rb", "50k", "1,5jt", "2jt"
function parseMoney(raw) {
  let s = String(raw || '').toLowerCase().replace(/rp\.?/g, '').replace(/\s+/g, '');
  const m = s.match(/^([\d.,]+)(k|rb|ribu|jt|juta|m)?$/);
  if (!m) return NaN;
  let num = m[1];
  const suf = m[2];
  if (/^\d{1,3}(\.\d{3})+$/.test(num)) num = num.replace(/\./g, '');
  else if (/^\d{1,3}(,\d{3})+$/.test(num)) num = num.replace(/,/g, '');
  else num = num.replace(',', '.');
  let v = Number(num);
  if (!isFinite(v)) return NaN;
  if (suf === 'k' || suf === 'rb' || suf === 'ribu') v *= 1e3;
  else if (suf === 'jt' || suf === 'juta') v *= 1e6;
  else if (suf === 'm') v *= 1e9;
  return v;
}
function parseNum(raw) {
  let s = String(raw || '').replace(/\s+/g, '').replace(/%$/, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  else s = s.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}
const fmt = (n) => {
  const r = Math.round(n * 100) / 100;
  const [a, b] = String(r).split('.');
  return a.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (b ? ',' + b : '');
};

// ---------- admin ----------
async function canManage(sock, msg, isOwner) {
  if (isOwner) return true;
  if (!isGroup(msg)) return true; // chat pribadi: milik sendiri
  try {
    const meta = await sock.groupMetadata(msg.key.remoteJid);
    const ids = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
    return meta.participants.some(
      (p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
    );
  } catch (_) {
    return false;
  }
}

// ======================= Kas =======================
const KAS_MAX = 300;
const kasGet = (jid) => {
  const all = settings.get('kas', {});
  return all[jid] || { entries: [] };
};
const kasSave = (jid, data) => {
  const all = { ...settings.get('kas', {}) };
  all[jid] = data;
  settings.set('kas', all);
};
const kasSaldo = (k) => k.entries.reduce((s, e) => s + (e.type === 'in' ? e.amt : -e.amt), 0);
const tglPendek = (t) => {
  const d = new Date(t + WIB);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`;
};
function kasLines(k, n) {
  const start = Math.max(0, k.entries.length - n);
  return k.entries
    .slice(start)
    .map((e, i) => `${start + i + 1}. ${tglPendek(e.t)} ${e.type === 'in' ? '➕' : '➖'} ${rupiah(e.amt)}${e.note ? ' — ' + e.note : ''}`)
    .join('\n');
}
async function kas({ sock, msg, args, cfg, isOwner }) {
  const jid = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const k = kasGet(jid);
  const label = isGroup(msg) ? 'KAS GRUP' : 'KAS PRIBADI';
  if (!sub || sub === 'lihat' || sub === 'saldo') {
    const body = k.entries.length ? kasLines(k, 8) : '_Belum ada catatan._';
    return send(
      sock,
      msg,
      `💼 *${label}*\n\nSaldo: *${rupiah(kasSaldo(k))}*\n\n${body}\n\n${cfg.prefix}kas masuk <jumlah> [ket] · ${cfg.prefix}kas keluar <jumlah> [ket]\n${cfg.prefix}kas riwayat · ${cfg.prefix}kas batal · ${cfg.prefix}kas reset`
    );
  }
  if (sub === 'riwayat') {
    if (!k.entries.length) return send(sock, msg, 'Belum ada catatan kas.');
    return send(sock, msg, `📒 *RIWAYAT ${label}* (20 terakhir)\n\n${kasLines(k, 20)}\n\nSaldo: *${rupiah(kasSaldo(k))}*`);
  }
  if (!['masuk', 'keluar', 'batal', 'reset'].includes(sub)) {
    return send(sock, msg, `Pilihan: masuk, keluar, riwayat, batal, reset.\nContoh: ${cfg.prefix}kas masuk 50rb iuran Budi`);
  }
  if (!(await canManage(sock, msg, isOwner))) return send(sock, msg, 'Mencatat kas khusus admin grup atau owner. Kamu tetap bisa melihatnya dengan !kas.');
  if (sub === 'reset') {
    if ((args[1] || '').toLowerCase() !== 'ya') return send(sock, msg, `⚠️ Ini akan menghapus SEMUA catatan kas (${k.entries.length} catatan). Yakin? Ketik: ${cfg.prefix}kas reset ya`);
    kasSave(jid, { entries: [] });
    return send(sock, msg, '🧹 Kas dikosongkan.');
  }
  if (sub === 'batal') {
    if (!k.entries.length) return send(sock, msg, 'Tidak ada catatan untuk dibatalkan.');
    const e = k.entries.pop();
    kasSave(jid, k);
    return send(sock, msg, `↩️ Catatan terakhir dibatalkan: ${e.type === 'in' ? 'masuk' : 'keluar'} ${rupiah(e.amt)}${e.note ? ' — ' + e.note : ''}\nSaldo sekarang: *${rupiah(kasSaldo(k))}*`);
  }
  const amt = parseMoney(args[1]);
  if (!(amt > 0)) return send(sock, msg, `Jumlahnya belum benar. Contoh: ${cfg.prefix}kas ${sub} 50rb ${sub === 'masuk' ? 'iuran Budi' : 'beli spidol'}`);
  if (amt > 1e12) return send(sock, msg, 'Jumlahnya terlalu besar.');
  const note = args.slice(2).join(' ').trim().slice(0, 60);
  k.entries.push({ type: sub === 'masuk' ? 'in' : 'out', amt: Math.round(amt), note, t: Date.now() });
  if (k.entries.length > KAS_MAX) k.entries.splice(0, k.entries.length - KAS_MAX);
  kasSave(jid, k);
  return send(sock, msg, `${sub === 'masuk' ? '➕ Kas masuk' : '➖ Kas keluar'} *${rupiah(amt)}*${note ? ' — ' + note : ''}\nSaldo sekarang: *${rupiah(kasSaldo(k))}*`);
}

// ======================= Absen =======================
const ABSEN_EXPIRE = 24 * 3600 * 1000;
const absen = new Map(); // jid -> { judul, list: Map(digits -> {jid, status, note}), t }

require('./persist').register('absen', {
  dump: () => ({ absen }),
  load: (d) => { for (const [k, v] of d.absen || []) absen.set(k, v); },
});
const ST = { hadir: '✅ Hadir', izin: '📝 Izin', sakit: '🤒 Sakit' };
const absenLive = (jid) => {
  const a = absen.get(jid);
  if (a && Date.now() - a.t > ABSEN_EXPIRE) {
    absen.delete(jid);
    return null;
  }
  return a || null;
};
function absenText(a, final) {
  const rows = [...a.list.values()];
  const by = (st) => rows.filter((r) => r.status === st);
  const sect = ['hadir', 'izin', 'sakit']
    .filter((st) => by(st).length)
    .map((st) => `${ST[st]} (${by(st).length})\n${by(st).map((r, i) => `${i + 1}. ${tag(r.jid)}${r.note ? ' — ' + r.note : ''}`).join('\n')}`)
    .join('\n\n');
  return `📋 *${final ? 'ABSEN SELESAI' : 'ABSEN'}: ${a.judul}*\n\n${sect || '_Belum ada yang mengisi._'}\n\nTotal tercatat: ${rows.length}`;
}
async function absenCmd({ sock, msg, args, cfg, isOwner }) {
  if (!isGroup(msg)) return send(sock, msg, '👥 Absen cuma bisa dipakai di grup.');
  const jid = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const a = absenLive(jid);
  if (sub === 'mulai') {
    if (!(await canManage(sock, msg, isOwner))) return send(sock, msg, 'Membuka absen khusus admin grup atau owner.');
    const judul = args.slice(1).join(' ').trim().slice(0, 80) || 'Daftar Hadir';
    absen.set(jid, { judul, list: new Map(), t: Date.now() });
    return send(sock, msg, `📋 *ABSEN DIBUKA: ${judul}*\n\nIsi kehadiran dengan:\n${cfg.prefix}hadir [catatan]\n${cfg.prefix}izin [alasan]\n${cfg.prefix}sakit [catatan]\n\nLihat daftar: ${cfg.prefix}absen · Tutup: ${cfg.prefix}absen selesai`);
  }
  if (sub === 'selesai' || sub === 'tutup') {
    if (!a) return send(sock, msg, 'Tidak ada absen yang sedang dibuka.');
    if (!(await canManage(sock, msg, isOwner))) return send(sock, msg, 'Menutup absen khusus admin grup atau owner.');
    absen.delete(jid);
    return send(sock, msg, absenText(a, true), [...a.list.values()].map((r) => r.jid));
  }
  if (!a) return send(sock, msg, `Belum ada absen. Admin bisa membukanya dengan ${cfg.prefix}absen mulai <judul>`);
  return send(sock, msg, absenText(a, false), [...a.list.values()].map((r) => r.jid));
}
function absenIsi(status) {
  return async ({ sock, msg, args, cfg }) => {
    if (!isGroup(msg)) return send(sock, msg, '👥 Absen cuma bisa dipakai di grup.');
    const a = absenLive(msg.key.remoteJid);
    if (!a) return send(sock, msg, `Belum ada absen yang dibuka. Admin bisa mulai dengan ${cfg.prefix}absen mulai <judul>`);
    const who = senderJid(msg);
    const note = args.join(' ').trim().slice(0, 60);
    const had = a.list.has(digits(who));
    a.list.set(digits(who), { jid: who, status, note });
    a.t = Date.now();
    return send(sock, msg, `${ST[status]} — ${tag(who)} ${had ? 'diperbarui' : 'tercatat'}${note ? ` (${note})` : ''}. Total: ${a.list.size} orang.`, [who]);
  };
}

// ======================= Terbilang =======================
const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
function tigaDigit(n) {
  // n 0..999
  let out = '';
  const r = Math.floor(n / 100);
  const s = n % 100;
  if (r === 1) out += 'seratus ';
  else if (r > 1) out += SATUAN[r] + ' ratus ';
  if (s < 12) out += SATUAN[s] + ' ';
  else if (s < 20) out += SATUAN[s - 10] + ' belas ';
  else out += SATUAN[Math.floor(s / 10)] + ' puluh ' + SATUAN[s % 10] + ' ';
  return out.trim();
}
const SKALA = ['', 'ribu', 'juta', 'miliar', 'triliun', 'kuadriliun'];
function terbilangInt(str) {
  const s = str.replace(/^0+(?=\d)/, '');
  if (s === '0') return 'nol';
  const groups = [];
  for (let i = s.length; i > 0; i -= 3) groups.unshift(Number(s.slice(Math.max(0, i - 3), i)));
  if (groups.length > SKALA.length) return null;
  const parts = [];
  groups.forEach((g, idx) => {
    if (!g) return;
    const scale = groups.length - 1 - idx;
    if (scale === 1 && g === 1) parts.push('seribu');
    else parts.push((tigaDigit(g) + ' ' + SKALA[scale]).trim());
  });
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
async function terbilang({ sock, msg, args, cfg }) {
  let raw = args.join('').replace(/^rp\.?/i, '');
  if (!raw) return send(sock, msg, `Format: ${cfg.prefix}terbilang <angka>\nContoh: ${cfg.prefix}terbilang 1.250.000`);
  let neg = false;
  if (raw.startsWith('-')) { neg = true; raw = raw.slice(1); }
  let intPart = raw;
  let dec = '';
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) {
    [intPart, dec = ''] = raw.replace(/\./g, '').split(',');
  } else if (/^\d+([.,]\d+)?$/.test(raw)) {
    [intPart, dec = ''] = raw.replace(',', '.').split('.');
  } else {
    return send(sock, msg, `Angkanya belum benar. Contoh: ${cfg.prefix}terbilang 1250000`);
  }
  if (intPart.length > 18) return send(sock, msg, 'Angkanya terlalu besar (maksimal 18 digit).');
  const w = terbilangInt(intPart);
  if (w === null) return send(sock, msg, 'Angkanya terlalu besar.');
  const d = dec ? ' koma ' + dec.split('').map((c) => (c === '0' ? 'nol' : SATUAN[Number(c)])).join(' ') : '';
  const shown = (neg ? '-' : '') + fmt(Number(intPart + (dec ? '.' + dec : '')));
  const tail = dec ? '' : ' rupiah';
  return send(sock, msg, `🔢 *${shown}*\n\n_${neg ? 'minus ' : ''}${w}${d}${tail}_`);
}

// ======================= Romawi =======================
const ROM = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
function toRoman(n) {
  let out = '';
  for (const [v, s] of ROM) while (n >= v) { out += s; n -= v; }
  return out;
}
function fromRoman(s) {
  const val = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const a = val[s[i]];
    const b = val[s[i + 1]] || 0;
    n += a < b ? -a : a;
  }
  return toRoman(n) === s ? n : NaN;
}
async function romawi({ sock, msg, args, cfg }) {
  const raw = (args[0] || '').trim();
  if (!raw) return send(sock, msg, `Format: ${cfg.prefix}romawi 2026  atau  ${cfg.prefix}romawi MMXXVI`);
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    if (n < 1 || n > 3999) return send(sock, msg, 'Angka romawi biasa hanya mencakup 1 sampai 3999.');
    return send(sock, msg, `🏛️ ${n} = *${toRoman(n)}*`);
  }
  const up = raw.toUpperCase();
  if (/^[IVXLCDM]+$/.test(up)) {
    const n = fromRoman(up);
    if (!isNaN(n)) return send(sock, msg, `🏛️ ${up} = *${n}*`);
    return send(sock, msg, `"${up}" bukan angka romawi yang penulisannya benar.`);
  }
  return send(sock, msg, `Isi dengan angka 1-3999 atau angka romawi. Contoh: ${cfg.prefix}romawi 49`);
}

// ======================= Hari & weton =======================
const PASARAN = ['Legi', 'Pahing', 'Pon', 'Wage', 'Kliwon'];
const NEPTU_HARI = [5, 4, 3, 7, 8, 6, 9]; // Minggu..Sabtu
const NEPTU_PASARAN = [5, 9, 7, 4, 8];
function parseDate(s) {
  const m = String(s || '').match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (!m) return null;
  let [, d, mo, y] = m.map(Number);
  if (y < 100) y += y > 50 ? 1900 : 2000;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}
async function hari({ sock, msg, args, cfg }) {
  const dt = parseDate(args[0]);
  if (!dt) return send(sock, msg, `Format: ${cfg.prefix}hari 17-08-1945\n(tgl-bln-thn, boleh juga pakai / atau .)`);
  const days = Math.floor(dt.getTime() / 86400000);
  const wd = dt.getUTCDay();
  const ps = (((days + 3) % 5) + 5) % 5; // 1 Jan 1970 = Kamis Wage
  const neptu = NEPTU_HARI[wd] + NEPTU_PASARAN[ps];
  const nowDays = Math.floor((Date.now() + WIB) / 86400000);
  const diff = days - nowDays;
  const rel = diff === 0 ? 'hari ini' : diff > 0 ? `${diff} hari lagi` : `${-diff} hari yang lalu`;
  return send(
    sock,
    msg,
    `📅 *${HARI[wd]} ${PASARAN[ps]}*\n${dt.getUTCDate()} ${BULAN[dt.getUTCMonth()]} ${dt.getUTCFullYear()}\n\nWeton: ${HARI[wd]} ${PASARAN[ps]}\nNeptu: ${NEPTU_HARI[wd]} + ${NEPTU_PASARAN[ps]} = *${neptu}*\nSelisih dari hari ini: ${rel}`
  );
}

// ======================= Persen =======================
async function persen({ sock, msg, args, cfg }) {
  const t = args.join(' ').toLowerCase().replace(/persen|%/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(\S+) (dari|per|ke|jadi) (\S+)$/);
  const usage = `🧮 *HITUNG PERSEN*\n\n${cfg.prefix}persen 20 dari 150   → 20% dari 150\n${cfg.prefix}persen 30 per 120    → 30 adalah berapa % dari 120\n${cfg.prefix}persen 100 ke 125    → naik/turun berapa % (dari 100 jadi 125)`;
  if (!m) return send(sock, msg, usage);
  const a = parseNum(m[1]);
  const b = parseNum(m[3]);
  if (isNaN(a) || isNaN(b)) return send(sock, msg, usage);
  if (m[2] === 'dari') return send(sock, msg, `🧮 ${fmt(a)}% dari ${fmt(b)} = *${fmt((a / 100) * b)}*`);
  if (m[2] === 'per') {
    if (b === 0) return send(sock, msg, 'Pembaginya tidak boleh nol.');
    return send(sock, msg, `🧮 ${fmt(a)} adalah *${fmt((a / b) * 100)}%* dari ${fmt(b)}`);
  }
  if (a === 0) return send(sock, msg, 'Angka awal tidak boleh nol.');
  const ch = ((b - a) / Math.abs(a)) * 100;
  return send(sock, msg, `🧮 Dari ${fmt(a)} ke ${fmt(b)}: ${ch >= 0 ? '📈 naik' : '📉 turun'} *${fmt(Math.abs(ch))}%*\nSelisih: ${fmt(b - a)}`);
}

// ======================= Urut & piket =======================
function items(args) {
  const raw = args.join(' ');
  const parts = /[,|;\n]/.test(raw) ? raw.split(/[,|;\n]+/) : raw.split(/\s+/);
  return parts.map((x) => x.trim()).filter(Boolean).slice(0, 50);
}
async function urut({ sock, msg, args, cfg }) {
  const l = items(args);
  if (l.length < 2) return send(sock, msg, `Format: ${cfg.prefix}urut Andi, Budi, Citra\n(pisahkan dengan koma, atau spasi kalau namanya satu kata)`);
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
  return send(sock, msg, `🎲 *URUTAN ACAK*\n\n${l.map((x, i) => `${i + 1}. ${x}`).join('\n')}`);
}
async function piket({ sock, msg, args, cfg }) {
  let n = 7;
  const a = args.slice();
  if (/^\d+$/.test(a[0] || '') && a.length > 1) n = Math.min(31, Math.max(1, Number(a.shift())));
  const l = items(a);
  if (l.length < 2) return send(sock, msg, `Format: ${cfg.prefix}piket [jumlah hari] Andi, Budi, Citra\nContoh: ${cfg.prefix}piket 5 Andi, Budi, Citra`);
  const base = Date.now() + WIB;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(base + i * 86400000);
    rows.push(`${HARI[d.getUTCDay()]} ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}: *${l[i % l.length]}*`);
  }
  return send(sock, msg, `🧹 *JADWAL PIKET* (${n} hari, mulai hari ini)\n\n${rows.join('\n')}\n\n_Urutan bergilir sesuai daftar._`);
}

// ======================= Zona waktu =======================
const ZONA = [
  ['WIB (Jakarta)', 7, ['wib', 'jakarta']],
  ['WITA (Makassar, Bali)', 8, ['wita', 'makassar', 'bali']],
  ['WIT (Jayapura)', 9, ['wit', 'jayapura']],
  ['Singapura / Kuala Lumpur', 8, ['singapura', 'singapore', 'kl', 'malaysia']],
  ['Bangkok', 7, ['bangkok']],
  ['Beijing / Manila', 8, ['beijing', 'china', 'manila']],
  ['Tokyo / Seoul', 9, ['tokyo', 'jepang', 'seoul', 'korea']],
  ['New Delhi', 5.5, ['delhi', 'india']],
  ['Dubai', 4, ['dubai', 'uae']],
  ['Mekkah / Riyadh', 3, ['mekkah', 'makkah', 'mekah', 'riyadh', 'saudi', 'madinah']],
  ['Istanbul', 3, ['istanbul', 'turki']],
];
const fmtHM = (min) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};
async function zona({ sock, msg, args, cfg }) {
  const t = args.join(' ').toLowerCase().trim();
  const m = t.match(/^(\d{1,2})[:.](\d{2})\s+(.+)$/);
  if (m) {
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    const src = ZONA.find((z) => z[2].includes(m[3].trim()));
    if (hh > 23 || mm > 59 || !src) return send(sock, msg, `Format: ${cfg.prefix}zona 20:00 wib\nZona dikenal: wib, wita, wit, singapura, bangkok, beijing, tokyo, delhi, dubai, mekkah, istanbul`);
    const utcMin = hh * 60 + mm - src[1] * 60;
    return send(sock, msg, `🕒 *${pad(hh)}:${pad(mm)} ${src[0]}* sama dengan:\n\n${ZONA.map((z) => `${z[0]}: *${fmtHM(utcMin + z[1] * 60)}*`).join('\n')}`);
  }
  const utcMin = Math.floor((Date.now() / 60000) % 1440);
  let list = ZONA;
  if (t) {
    list = ZONA.filter((z) => z[2].includes(t));
    if (!list.length) return send(sock, msg, `Zona "${t}" tidak dikenal. Coba: wib, wita, wit, singapura, bangkok, beijing, tokyo, delhi, dubai, mekkah, istanbul`);
  }
  return send(sock, msg, `🌏 *JAM SEKARANG*\n\n${list.map((z) => `${z[0]}: *${fmtHM(utcMin + z[1] * 60)}*`).join('\n')}${t ? '' : `\n\n_Konversi jam: ${cfg.prefix}zona 20:00 wib_`}`);
}

// ======================= Daftar perintah =======================
const commands = {
  kas,
  absen: absenCmd,
  hadir: absenIsi('hadir'),
  izin: absenIsi('izin'),
  sakit: absenIsi('sakit'),
  terbilang,
  romawi,
  hari,
  persen,
  urut,
  piket,
  zona,
};
commands.kaskeluar = (ctx) => kas({ ...ctx, args: ['keluar', ...ctx.args] });
commands.kasmasuk = (ctx) => kas({ ...ctx, args: ['masuk', ...ctx.args] });
commands.weton = hari;
commands.roman = romawi;
commands.percent = persen;
commands.acaklist = urut;
commands.kocok = urut;
commands.jadwalpiket = piket;
commands.worldclock = zona;

module.exports = { commands };
