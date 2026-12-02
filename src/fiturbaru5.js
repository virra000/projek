// Fitur baru tahap 5 (murni JavaScript, aman untuk nodejs-mobile). Tanpa layanan luar.
//   TOOLS HITUNG & TEKS : statistik fpbkpk prima faktorial basis luas hargajual bensin airminum jamtidur ipk
//                         warna hashteks uuid rapikanjson lorem slug balikteks ulangteks selisihtanggal tambahhari anagram
//   CATATAN PINTAR      : utang (buku utang piutang), target (tabungan target), habit (pelacak kebiasaan), ultah (ulang tahun grup)
//   SERU SOLO & KOIN    : dnd namaninja zodiakcocok gachahewan berburu lemparkoin slotkoin hilo
//   SERU DI GRUP        : undian tagacak
//   ADMIN GRUP          : tutupgc bukagc
const crypto = require('crypto');
const persist = require('./persist');
const g6 = require('./grupseru6');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[crypto.randomInt(a.length)];
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const fmt = (n) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const WIB = 7 * 3600 * 1000;
const dayKey = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
const shuffle = (a) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const only = (sock, msg) => send(sock, msg, '👥 Perintah ini hanya bisa dipakai di dalam grup.');

function ctxInfo(msg) {
  const m = msg.message || {};
  return (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
}
function quotedText(msg) {
  const q = ctxInfo(msg).quotedMessage || {};
  return (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '').trim();
}
const textOf = (msg, args) => args.join(' ').trim() || quotedText(msg);
const targets = (msg) => {
  const ci = ctxInfo(msg);
  const l = (ci.mentionedJid || []).slice();
  if (!l.length && ci.participant) l.push(ci.participant);
  return l;
};
const nums = (args) => args.join(' ').replace(/,/g, '.').split(/[\s;]+/).map(Number).filter((x) => Number.isFinite(x) && x !== null);

// "50rb" "1,5jt" "2.500" "75k" -> angka
function money(s) {
  const m = String(s || '').toLowerCase().replace(/rp\.?/g, '').trim().match(/^([\d.,]+)\s*(k|rb|ribu|jt|juta|m|miliar)?$/);
  if (!m) return NaN;
  let v = m[1];
  if (m[2]) v = Number(v.replace(',', '.'));
  else v = Number(v.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));
  const mult = { k: 1e3, rb: 1e3, ribu: 1e3, jt: 1e6, juta: 1e6, m: 1e9, miliar: 1e9 }[m[2]] || 1;
  return Math.round(v * mult);
}
const bar = (p, len = 10) => '█'.repeat(Math.round(Math.max(0, Math.min(1, p)) * len)) + '░'.repeat(len - Math.round(Math.max(0, Math.min(1, p)) * len));

async function groupInfo(sock, msg) {
  const meta = await sock.groupMetadata(msg.key.remoteJid);
  const ids = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
  const has = (p, list) => [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => list.includes(d));
  const me = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
  return {
    meta,
    senderAdmin: meta.participants.some((p) => p.admin && has(p, ids)),
    botAdmin: meta.participants.some((p) => p.admin && has(p, me)),
    members: meta.participants.map((p) => p.phoneNumber || p.id).filter((x) => x && !String(x).endsWith('@lid') && digits(x) !== me[0]),
  };
}
async function needAdmin({ sock, msg, isOwner }, botToo) {
  if (!isGroup(msg)) {
    await only(sock, msg);
    return null;
  }
  const gi = await groupInfo(sock, msg);
  if (!isOwner && !gi.senderAdmin) {
    await send(sock, msg, '🛡️ Perintah ini khusus admin grup.');
    return null;
  }
  if (botToo && !gi.botAdmin) {
    await send(sock, msg, '🤖 Jadikan bot admin grup dulu, baru perintah ini bisa jalan.');
    return null;
  }
  return gi;
}

// =============================================================== TOOLS HITUNG & TEKS
const statistik = async ({ args, reply, cfg }) => {
  const a = nums(args);
  if (a.length < 2) return reply(`Ketik ${cfg.prefix}statistik <angka...>\nContoh: ${cfg.prefix}statistik 80 75 90 60 85`);
  const s = a.slice().sort((x, y) => x - y);
  const n = s.length;
  const mean = a.reduce((x, y) => x + y, 0) / n;
  const med = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const freq = new Map();
  a.forEach((x) => freq.set(x, (freq.get(x) || 0) + 1));
  const top = Math.max(...freq.values());
  const modus = top > 1 ? [...freq].filter(([, c]) => c === top).map(([x]) => fmt(x)).join(', ') + ` (${top}x)` : 'tidak ada';
  const sd = Math.sqrt(a.reduce((x, y) => x + (y - mean) ** 2, 0) / n);
  return reply(
    `📊 *STATISTIK* (${n} data)\n\n• Jumlah: ${fmt(a.reduce((x, y) => x + y, 0))}\n• Rata-rata: ${fmt(mean)}\n• Median: ${fmt(med)}\n• Modus: ${modus}\n• Terkecil: ${fmt(s[0])}\n• Terbesar: ${fmt(s[n - 1])}\n• Jangkauan: ${fmt(s[n - 1] - s[0])}\n• Simpangan baku: ${fmt(sd)}`
  );
};

const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
const fpbkpk = async ({ args, reply, cfg }) => {
  const a = nums(args).map(Math.trunc).filter((x) => x > 0);
  if (a.length < 2 || a.length > 10) return reply(`Ketik ${cfg.prefix}fpbkpk <angka> <angka> ...\nContoh: ${cfg.prefix}fpbkpk 12 18 30`);
  const f = a.reduce(gcd);
  const k = a.reduce((acc, x) => (acc * BigInt(x)) / BigInt(gcdBig(acc, BigInt(x))), 1n);
  return reply(`🔢 *FPB & KPK*\n\nAngka: ${a.join(', ')}\n• FPB: *${f}*\n• KPK: *${k.toString()}*`);
};
function gcdBig(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

const prima = async ({ args, reply, cfg }) => {
  const n = Math.trunc(Number(args[0]));
  if (!Number.isFinite(n) || n < 2 || n > 1e12) return reply(`Ketik ${cfg.prefix}prima <angka 2 - 1.000.000.000.000>`);
  let x = n;
  const f = [];
  for (let d = 2; d * d <= x; d++) {
    while (x % d === 0) {
      f.push(d);
      x /= d;
    }
  }
  if (x > 1) f.push(x);
  const isP = f.length === 1;
  const grp = {};
  f.forEach((p) => (grp[p] = (grp[p] || 0) + 1));
  const fx = Object.entries(grp).map(([p, c]) => (c > 1 ? `${p}^${c}` : p)).join(' × ');
  return reply(isP ? `✅ *${fmt(n)}* adalah bilangan prima.` : `❌ *${fmt(n)}* bukan bilangan prima.\nFaktorisasi prima: ${fx}`);
};

const faktorial = async ({ args, reply, cfg }) => {
  const n = Math.trunc(Number(args[0]));
  if (!Number.isFinite(n) || n < 0 || n > 500) return reply(`Ketik ${cfg.prefix}faktorial <0 - 500>`);
  let r = 1n;
  for (let i = 2n; i <= BigInt(n); i++) r *= i;
  const s = r.toString();
  return reply(`❗ *${n}!* = ${s.length > 300 ? s.slice(0, 40) + `... (${s.length} digit)` : s}`);
};

const basis = async ({ args, reply, cfg }) => {
  const [v, from, to] = args;
  const f = Number(from), t = Number(to);
  const ok = (b) => Number.isInteger(b) && b >= 2 && b <= 36;
  if (!v || !ok(f) || !ok(t)) return reply(`Ketik ${cfg.prefix}basis <angka> <dari> <ke>\nContoh: ${cfg.prefix}basis 255 10 2  (desimal ke biner)\n${cfg.prefix}basis ff 16 10\nBasis 2 sampai 36.`);
  const d = parseInt(v, f);
  if (!Number.isFinite(d) || d.toString(f) !== v.toLowerCase().replace(/^0+(?=.)/, '')) return reply(`"${v}" bukan angka basis ${f} yang valid.`);
  return reply(`🔁 *KONVERSI BASIS*\n\n${v} (basis ${f}) = *${d.toString(t).toUpperCase()}* (basis ${t})\n\n• Biner: ${d.toString(2)}\n• Oktal: ${d.toString(8)}\n• Desimal: ${d}\n• Heksa: ${d.toString(16).toUpperCase()}`);
};

const luas = async ({ args, reply, cfg }) => {
  const k = String(args[0] || '').toLowerCase();
  const a = nums(args.slice(1));
  const p = cfg.prefix;
  const need = (n, ex) => reply(`Ketik ${p}luas ${k} ${ex}`);
  const out = (nm, l, kel) => reply(`📐 *${nm}*\n\n• Luas: *${fmt(l)}*\n• Keliling: *${fmt(kel)}*`);
  switch (k) {
    case 'persegi': return a.length < 1 ? need(1, '<sisi>') : out('Persegi', a[0] ** 2, 4 * a[0]);
    case 'persegipanjang': case 'pp': return a.length < 2 ? need(2, '<panjang> <lebar>') : out('Persegi Panjang', a[0] * a[1], 2 * (a[0] + a[1]));
    case 'lingkaran': return a.length < 1 ? need(1, '<jari-jari>') : out('Lingkaran', Math.PI * a[0] ** 2, 2 * Math.PI * a[0]);
    case 'segitiga': {
      if (a.length === 3) {
        const [x, y, z] = a, s = (x + y + z) / 2, v = s * (s - x) * (s - y) * (s - z);
        if (v <= 0) return reply('Tiga sisi itu tidak bisa membentuk segitiga.');
        return out('Segitiga (3 sisi)', Math.sqrt(v), x + y + z);
      }
      return a.length === 2 ? reply(`📐 *Segitiga*\n\n• Luas: *${fmt((a[0] * a[1]) / 2)}*\n_(alas × tinggi ÷ 2). Beri 3 angka untuk 3 sisi supaya kelilingnya ikut dihitung._`) : need(2, '<alas> <tinggi>  atau  <sisi1> <sisi2> <sisi3>');
    }
    case 'trapesium': return a.length < 4 ? need(4, '<sejajar1> <sejajar2> <tinggi> <kaki-miring-jumlah>  (kaki dijumlah)') : out('Trapesium', ((a[0] + a[1]) * a[2]) / 2, a[0] + a[1] + a[3]);
    case 'jajargenjang': return a.length < 3 ? need(3, '<alas> <tinggi> <sisi-miring>') : out('Jajar Genjang', a[0] * a[1], 2 * (a[0] + a[2]));
    default: return reply(`Bentuk: persegi, persegipanjang, lingkaran, segitiga, trapesium, jajargenjang\nContoh: ${p}luas lingkaran 7`);
  }
};

const hargajual = async ({ args, reply, cfg }) => {
  const modal = money(args[0]), pct = Number(String(args[1] || '').replace('%', '').replace(',', '.')), jml = Number(args[2] || 1);
  if (!Number.isFinite(modal) || !Number.isFinite(pct) || !(jml >= 1)) return reply(`Ketik ${cfg.prefix}hargajual <modal> <untung%> [jumlah]\nContoh: ${cfg.prefix}hargajual 15rb 30 20`);
  const jual = modal * (1 + pct / 100);
  const margin = (pct / (100 + pct)) * 100;
  return reply(`🏷️ *HARGA JUAL*\n\n• Modal/pcs: ${rp(modal)}\n• Untung: ${fmt(pct)}%\n• Harga jual/pcs: *${rp(jual)}*\n• Laba/pcs: ${rp(jual - modal)}\n• Margin: ${fmt(margin)}% dari harga jual${jml > 1 ? `\n\n📦 Untuk ${fmt(jml)} pcs\n• Total modal: ${rp(modal * jml)}\n• Total omzet: ${rp(jual * jml)}\n• Total laba: *${rp((jual - modal) * jml)}*` : ''}`);
};

const bensin = async ({ args, reply, cfg }) => {
  const km = Number(args[0]), kpl = Number(args[1]), h = money(args[2] || '10000');
  if (!(km > 0) || !(kpl > 0) || !(h > 0)) return reply(`Ketik ${cfg.prefix}bensin <jarak km> <km per liter> [harga per liter]\nContoh: ${cfg.prefix}bensin 120 35 10000`);
  const l = km / kpl;
  return reply(`⛽ *BIAYA BENSIN*\n\n• Jarak: ${fmt(km)} km\n• Konsumsi: ${fmt(kpl)} km/liter\n• Butuh: ${fmt(l)} liter\n• Harga: ${rp(h)}/liter\n• Total: *${rp(l * h)}*\n• Pulang-pergi: ${rp(2 * l * h)}`);
};

const airminum = async ({ args, reply, cfg }) => {
  const b = Number(args[0]);
  if (!(b >= 10 && b <= 300)) return reply(`Ketik ${cfg.prefix}airminum <berat badan kg>\nContoh: ${cfg.prefix}airminum 60`);
  const ml = b * 35;
  return reply(`💧 *KEBUTUHAN AIR MINUM*\n\nBerat ${fmt(b)} kg → sekitar *${fmt(ml / 1000)} liter* per hari (±${Math.round(ml / 250)} gelas @250 ml).\n_Perkiraan umum; naik kalau banyak berkeringat atau cuaca panas._`);
};

const jamtidur = async ({ args, reply, cfg }) => {
  const m = String(args[0] || '').match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) return reply(`Ketik ${cfg.prefix}jamtidur <jam bangun>\nContoh: ${cfg.prefix}jamtidur 05:30`);
  const wake = +m[1] * 60 + +m[2];
  const t = (x) => { const v = ((x % 1440) + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
  const rows = [6, 5, 4].map((c) => `• ${c} siklus (${c * 1.5} jam): tidur *${t(wake - c * 90 - 15)}*`);
  return reply(`😴 *JAM TIDUR IDEAL*\n\nKalau mau bangun ${t(wake)}:\n${rows.join('\n')}\n\n_Satu siklus tidur ±90 menit, sudah termasuk ±15 menit untuk terlelap._`);
};

const ipk = async ({ args, reply, cfg }) => {
  const raw = args.join(' ');
  const pairs = [...raw.matchAll(/([A-Ea-e][+-]?|\d(?:[.,]\d+)?)\s*[:=\/]\s*(\d+)/g)];
  const scale = { A: 4, 'A-': 3.7, 'B+': 3.3, B: 3, 'B-': 2.7, 'C+': 2.3, C: 2, 'C-': 1.7, D: 1, E: 0 };
  const rows = pairs.map((m) => ({ n: /^[A-E]/i.test(m[1]) ? scale[m[1].toUpperCase()] : Number(m[1].replace(',', '.')), s: +m[2], l: m[1] })).filter((r) => Number.isFinite(r.n) && r.n <= 4 && r.s > 0);
  if (!rows.length) return reply(`Ketik ${cfg.prefix}ipk <nilai:sks> <nilai:sks> ...\nContoh: ${cfg.prefix}ipk A:3 B+:2 3.5:4 C:3\nNilai huruf A/B/C/D/E atau angka skala 4.`);
  const sks = rows.reduce((x, r) => x + r.s, 0);
  const val = rows.reduce((x, r) => x + r.n * r.s, 0) / sks;
  const pred = val >= 3.5 ? 'Cum laude 🎓' : val >= 3 ? 'Sangat memuaskan' : val >= 2.5 ? 'Memuaskan' : 'Perlu ditingkatkan, semangat! 💪';
  return reply(`🎓 *HITUNG IPK / IPS*\n\n${rows.map((r) => `• ${r.l} × ${r.s} sks`).join('\n')}\n\nTotal ${sks} sks\n• Hasil: *${val.toFixed(2)}*\n• ${pred}`);
};

const warna = async ({ args, reply, cfg }) => {
  const s = args.join(' ').trim();
  let r, g, b;
  let m = s.match(/^#?([0-9a-f]{6})$/i) || s.match(/^#?([0-9a-f]{3})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if ((m = s.match(/^(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})$/)) && [m[1], m[2], m[3]].every((x) => +x <= 255)) {
    [r, g, b] = [+m[1], +m[2], +m[3]];
  } else return reply(`Ketik ${cfg.prefix}warna <#hex atau r g b>\nContoh: ${cfg.prefix}warna #ff8800  /  ${cfg.prefix}warna 255 136 0`);
  const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
  let h = 0;
  if (d) h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = Math.round(((h * 60) + 360) % 360);
  const l = (mx + mn) / 2, sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const hex = '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  return reply(`🎨 *INFO WARNA*\n\n• HEX: ${hex}\n• RGB: ${r}, ${g}, ${b}\n• HSL: ${h}°, ${Math.round(sat * 100)}%, ${Math.round(l * 100)}%\n• Terang: ${Math.round(lum * 100)}% (${lum > 0.5 ? 'warna terang, cocok teks gelap' : 'warna gelap, cocok teks putih'})`);
};

const hashteks = async ({ msg, args, reply, cfg }) => {
  const algo = String(args[0] || '').toLowerCase();
  const t = args.slice(1).join(' ') || quotedText(msg);
  if (!['md5', 'sha1', 'sha256', 'sha512'].includes(algo) || !t) return reply(`Ketik ${cfg.prefix}hashteks <md5|sha1|sha256|sha512> <teks>\nContoh: ${cfg.prefix}hashteks sha256 halo`);
  return reply(`🔐 *${algo.toUpperCase()}*\n\n${crypto.createHash(algo).update(t).digest('hex')}`);
};

const uuid = async ({ args, reply }) => {
  const n = Math.max(1, Math.min(10, Math.trunc(Number(args[0])) || 1));
  return reply('🆔 *UUID*\n\n' + Array.from({ length: n }, () => crypto.randomUUID()).join('\n'));
};

const rapikanjson = async ({ msg, args, reply, cfg }) => {
  const t = textOf(msg, args);
  if (!t) return reply(`Ketik ${cfg.prefix}rapikanjson <json> atau balas pesan berisi JSON.`);
  try {
    return reply('```' + JSON.stringify(JSON.parse(t), null, 2).slice(0, 3500) + '```');
  } catch (e) {
    return reply('❌ JSON tidak valid: ' + e.message.slice(0, 120));
  }
};

const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur'.split(' ');
const lorem = async ({ args, reply }) => {
  const n = Math.max(1, Math.min(5, Math.trunc(Number(args[0])) || 1));
  const para = () => {
    const s = Array.from({ length: 4 + crypto.randomInt(3) }, () => Array.from({ length: 8 + crypto.randomInt(8) }, () => pick(LOREM)).join(' '));
    return s.map((x) => x[0].toUpperCase() + x.slice(1) + '.').join(' ');
  };
  return reply(Array.from({ length: n }, para).join('\n\n'));
};

const slug = async ({ msg, args, reply, cfg }) => {
  const t = textOf(msg, args);
  if (!t) return reply(`Ketik ${cfg.prefix}slug <teks>`);
  return reply(t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || '-');
};
const balikteks = async ({ msg, args, reply, cfg }) => {
  const t = textOf(msg, args);
  return t ? reply([...t].reverse().join('')) : reply(`Ketik ${cfg.prefix}balikteks <teks> atau balas pesan.`);
};
const ulangteks = async ({ args, reply, cfg }) => {
  const n = Math.trunc(Number(args[0]));
  const t = args.slice(1).join(' ');
  if (!(n >= 1) || !t) return reply(`Ketik ${cfg.prefix}ulangteks <jumlah 1-50> <teks>\nContoh: ${cfg.prefix}ulangteks 5 halo`);
  return reply(Array(Math.min(n, 50)).fill(t).join(' ').slice(0, 3000));
};

function parseTgl(s) {
  const m = String(s || '').match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (!m) return null;
  let y = +m[3];
  if (y < 100) y += 2000;
  const d = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
  return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 ? d : null;
}
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const tglStr = (d) => `${HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const selisihtanggal = async ({ args, reply, cfg }) => {
  const a = parseTgl(args[0]), b = args[1] ? parseTgl(args[1]) : new Date(Date.parse(dayKey()));
  if (!a || !b) return reply(`Ketik ${cfg.prefix}selisihtanggal <tgl1> [tgl2]\nFormat: 17-08-2026 (tgl2 kosong = hari ini)`);
  const days = Math.round((b - a) / 864e5);
  const [x, y] = a <= b ? [a, b] : [b, a];
  let yy = y.getUTCFullYear() - x.getUTCFullYear(), mm = y.getUTCMonth() - x.getUTCMonth(), dd = y.getUTCDate() - x.getUTCDate();
  if (dd < 0) { mm--; dd += new Date(Date.UTC(y.getUTCFullYear(), y.getUTCMonth(), 0)).getUTCDate(); }
  if (mm < 0) { yy--; mm += 12; }
  return reply(`📆 *SELISIH TANGGAL*\n\n${tglStr(a)}\n${tglStr(b)}\n\n• *${fmt(Math.abs(days))} hari* (${fmt(Math.abs(days) / 7)} minggu)\n• ${yy} tahun ${mm} bulan ${dd} hari`);
};
const tambahhari = async ({ args, reply, cfg }) => {
  const n = Math.trunc(Number(args[0]));
  const base = args[1] ? parseTgl(args[1]) : new Date(Date.parse(dayKey()));
  if (!Number.isFinite(n) || !base || Math.abs(n) > 100000) return reply(`Ketik ${cfg.prefix}tambahhari <jumlah hari> [tgl]\nContoh: ${cfg.prefix}tambahhari 100  /  ${cfg.prefix}tambahhari -30 17-08-2026`);
  return reply(`📆 *TANGGAL*\n\n${tglStr(base)}\n${n >= 0 ? '+' : '−'} ${Math.abs(n)} hari\n= *${tglStr(new Date(base.getTime() + n * 864e5))}*`);
};

const anagram = async ({ args, reply, cfg }) => {
  const w = args.join('').toLowerCase().replace(/[^a-z]/g, '');
  if (w.length < 3 || w.length > 9) return reply(`Ketik ${cfg.prefix}anagram <kata 3-9 huruf>`);
  const set = new Set();
  let guard = 0;
  while (set.size < Math.min(8, new Set([...w]).size > 1 ? 8 : 0) && guard++ < 200) {
    const s = shuffle([...w]).join('');
    if (s !== w) set.add(s);
  }
  return reply(set.size ? `🔀 *ANAGRAM* "${w}"\n\n${[...set].map((x) => '• ' + x).join('\n')}` : 'Hurufnya sama semua, tidak ada anagram lain 😅');
};

// =============================================================== CATATAN PINTAR (tersimpan)
const utangDB = new Map(); // id pemilik -> [{ id, nama, jml, ket, tipe: 'utang'|'piutang', t, lunas }]
const targetDB = new Map(); // id -> [{ nama, tujuan, terkumpul }]
const habitDB = new Map(); // id -> [{ nama, hari: [yyyy-mm-dd...] }]
const ultahDB = new Map(); // id grup -> { id peserta: { jid, d, m, nama } }
persist.register('fiturbaru5', {
  dump: () => ({ utangDB, targetDB, habitDB, ultahDB }),
  load: (d) => {
    for (const [k, v] of d.utangDB || []) utangDB.set(k, v);
    for (const [k, v] of d.targetDB || []) targetDB.set(k, v);
    for (const [k, v] of d.habitDB || []) habitDB.set(k, v);
    for (const [k, v] of d.ultahDB || []) ultahDB.set(k, v);
  },
});
const mine = (db, msg) => {
  const id = digits(senderJid(msg));
  if (!db.has(id)) db.set(id, []);
  return db.get(id);
};

// utang tambah <nama> <jumlah> [catatan]  (piutang = orang berutang ke kamu)
const utang = async ({ msg, args, reply, cfg }) => {
  const p = cfg.prefix;
  const list = mine(utangDB, msg);
  const sub = String(args[0] || 'list').toLowerCase();
  if (sub === 'list' || sub === 'daftar') {
    const open = list.filter((x) => !x.lunas);
    if (!open.length) return reply(`📒 Buku utang kosong.\nCatat: ${p}utang saya <nama> <jumlah> [ket]  (kamu berutang)\n${p}utang dia <nama> <jumlah> [ket]  (orang berutang ke kamu)`);
    const sum = (t) => open.filter((x) => x.tipe === t).reduce((a, x) => a + x.jml, 0);
    const lines = list.map((x, i) => ({ x, i })).filter(({ x }) => !x.lunas).map(({ x, i }) => `${i + 1}. ${x.tipe === 'utang' ? '🔴 Kamu ke' : '🟢'} *${x.nama}* ${x.tipe === 'utang' ? '' : 'ke kamu '}${rp(x.jml)}${x.ket ? ` _(${x.ket})_` : ''} · ${x.t}`);
    return reply(`📒 *BUKU UTANG*\n\n${lines.join('\n')}\n\n🔴 Utangmu: *${rp(sum('utang'))}*\n🟢 Piutangmu: *${rp(sum('piutang'))}*\n\nLunas: ${p}utang lunas <no>\nHapus: ${p}utang hapus <no|semua>`);
  }
  if (sub === 'saya' || sub === 'dia') {
    const nama = args[1], jml = money(args[2]);
    if (!nama || !(jml > 0)) return reply(`Contoh: ${p}utang ${sub} Budi 50rb makan siang`);
    if (list.length >= 100) return reply('Buku utang sudah penuh (maks 100). Hapus yang lama dulu.');
    list.push({ nama: nama.slice(0, 30), jml, ket: args.slice(3).join(' ').slice(0, 60), tipe: sub === 'saya' ? 'utang' : 'piutang', t: dayKey(), lunas: false });
    return reply(`✅ Tercatat: ${sub === 'saya' ? `kamu berutang ke ${nama}` : `${nama} berutang ke kamu`} ${rp(jml)}.\nLihat: ${p}utang`);
  }
  if (sub === 'lunas' || sub === 'hapus') {
    if (args[1] === 'semua' && sub === 'hapus') { list.length = 0; return reply('🗑️ Semua catatan utang dihapus.'); }
    const i = Math.trunc(Number(args[1])) - 1;
    if (!list[i]) return reply(`Nomor tidak ada. Lihat daftar dengan ${p}utang`);
    if (sub === 'hapus') { const [x] = list.splice(i, 1); return reply(`🗑️ Catatan ${x.nama} dihapus.`); }
    list[i].lunas = true;
    return reply(`🎉 Lunas! Catatan ${list[i].nama} ${rp(list[i].jml)} ditandai selesai.`);
  }
  return reply(`📒 *Buku Utang*\n${p}utang  (lihat)\n${p}utang saya <nama> <jumlah> [ket]\n${p}utang dia <nama> <jumlah> [ket]\n${p}utang lunas <no>\n${p}utang hapus <no|semua>\n\nJumlah boleh 50rb, 1,5jt, 75k.`);
};

const target = async ({ msg, args, reply, cfg }) => {
  const p = cfg.prefix;
  const list = mine(targetDB, msg);
  const sub = String(args[0] || 'list').toLowerCase();
  const show = () => list.length ? list.map((x, i) => `${i + 1}. *${x.nama}*\n   ${bar(x.terkumpul / x.tujuan)} ${Math.min(100, Math.floor((x.terkumpul / x.tujuan) * 100))}%\n   ${rp(x.terkumpul)} / ${rp(x.tujuan)}${x.terkumpul >= x.tujuan ? ' ✅ tercapai!' : ` · kurang ${rp(x.tujuan - x.terkumpul)}`}`).join('\n\n') : '(belum ada target)';
  if (sub === 'list') return reply(`🎯 *TARGET TABUNGAN*\n\n${show()}\n\nBuat: ${p}target baru <nama> <jumlah>\nNabung: ${p}target nabung <no> <jumlah>`);
  if (sub === 'baru') {
    const jml = money(args[args.length - 1]);
    const nama = args.slice(1, -1).join(' ').slice(0, 40);
    if (!nama || !(jml > 0)) return reply(`Contoh: ${p}target baru Beli HP 3jt`);
    if (list.length >= 10) return reply('Maksimal 10 target.');
    list.push({ nama, tujuan: jml, terkumpul: 0 });
    return reply(`🎯 Target *${nama}* dibuat: ${rp(jml)}. Semangat nabung!`);
  }
  if (sub === 'nabung' || sub === 'tarik') {
    const t = list[Math.trunc(Number(args[1])) - 1], jml = money(args[2]);
    if (!t || !(jml > 0)) return reply(`Contoh: ${p}target ${sub} 1 50rb`);
    t.terkumpul = Math.max(0, t.terkumpul + (sub === 'nabung' ? jml : -jml));
    return reply(`${sub === 'nabung' ? '💰' : '💸'} *${t.nama}*\n${bar(t.terkumpul / t.tujuan)} ${Math.min(100, Math.floor((t.terkumpul / t.tujuan) * 100))}%\n${rp(t.terkumpul)} / ${rp(t.tujuan)}${t.terkumpul >= t.tujuan ? '\n🎉 TARGET TERCAPAI!' : ''}`);
  }
  if (sub === 'hapus') {
    const i = Math.trunc(Number(args[1])) - 1;
    if (!list[i]) return reply(`Nomor tidak ada. Lihat dengan ${p}target`);
    const [x] = list.splice(i, 1);
    return reply(`🗑️ Target ${x.nama} dihapus.`);
  }
  return reply(`🎯 ${p}target  (lihat)\n${p}target baru <nama> <jumlah>\n${p}target nabung <no> <jumlah>\n${p}target tarik <no> <jumlah>\n${p}target hapus <no>`);
};

const streak = (days) => {
  const set = new Set(days);
  let n = 0;
  let t = Date.parse(dayKey());
  if (!set.has(new Date(t).toISOString().slice(0, 10))) t -= 864e5;
  while (set.has(new Date(t).toISOString().slice(0, 10))) { n++; t -= 864e5; }
  return n;
};
const habit = async ({ msg, args, reply, cfg }) => {
  const p = cfg.prefix;
  const list = mine(habitDB, msg);
  const sub = String(args[0] || 'list').toLowerCase();
  if (sub === 'list') {
    const t = dayKey();
    if (!list.length) return reply(`🌱 Belum ada kebiasaan.\nTambah: ${p}habit tambah <nama>  (mis. minum air 8 gelas)`);
    return reply(`🌱 *HABIT TRACKER*\n\n${list.map((h, i) => `${i + 1}. ${h.hari.includes(t) ? '✅' : '⬜'} *${h.nama}*  🔥 ${streak(h.hari)} hari`).join('\n')}\n\nCentang hari ini: ${p}habit centang <no>`);
  }
  if (sub === 'tambah') {
    const nama = args.slice(1).join(' ').slice(0, 40);
    if (!nama) return reply(`Contoh: ${p}habit tambah olahraga 15 menit`);
    if (list.length >= 10) return reply('Maksimal 10 kebiasaan.');
    list.push({ nama, hari: [] });
    return reply(`🌱 Kebiasaan *${nama}* ditambahkan. Centang tiap hari dengan ${p}habit centang ${list.length}`);
  }
  if (sub === 'centang' || sub === 'batal' || sub === 'hapus') {
    const i = Math.trunc(Number(args[1])) - 1;
    const h = list[i];
    if (!h) return reply(`Nomor tidak ada. Lihat dengan ${p}habit`);
    if (sub === 'hapus') { list.splice(i, 1); return reply(`🗑️ Kebiasaan ${h.nama} dihapus.`); }
    const t = dayKey();
    if (sub === 'batal') { h.hari = h.hari.filter((x) => x !== t); return reply(`↩️ Centang hari ini untuk *${h.nama}* dibatalkan.`); }
    if (!h.hari.includes(t)) h.hari.push(t);
    h.hari = h.hari.slice(-400);
    const s = streak(h.hari);
    return reply(`✅ *${h.nama}* selesai hari ini!\n🔥 Beruntun: ${s} hari${s >= 7 ? '\n🏅 Seminggu penuh, keren banget!' : ''}`);
  }
  return reply(`🌱 ${p}habit  (lihat)\n${p}habit tambah <nama>\n${p}habit centang <no>\n${p}habit batal <no>\n${p}habit hapus <no>`);
};

// ulang tahun grup
const ultah = async ({ sock, msg, args, reply, cfg, isOwner }) => {
  if (!isGroup(msg)) return only(sock, msg);
  const p = cfg.prefix;
  const gid = msg.key.remoteJid;
  if (!ultahDB.has(gid)) ultahDB.set(gid, {});
  const db = ultahDB.get(gid);
  const sub = String(args[0] || 'next').toLowerCase();
  const me = digits(senderJid(msg));
  const nextOf = (e) => {
    const now = new Date(Date.parse(dayKey()));
    let t = Date.UTC(now.getUTCFullYear(), e.m - 1, e.d);
    if (t < now.getTime()) t = Date.UTC(now.getUTCFullYear() + 1, e.m - 1, e.d);
    return Math.round((t - now.getTime()) / 864e5);
  };
  if (sub === 'set' || sub === 'tambah') {
    const m = String(args[1] || '').match(/^(\d{1,2})[-/.](\d{1,2})$/);
    if (!m || +m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > 31) return reply(`Contoh: ${p}ultah set 17-08  (tanggal-bulan)`);
    db[me] = { jid: senderJid(msg), d: +m[1], m: +m[2], nama: String(msg.pushName || '').slice(0, 20) || me };
    return reply(`🎂 Ulang tahunmu tercatat: ${+m[1]} ${BULAN[+m[2] - 1]}. Nanti dicek lewat ${p}ultah`);
  }
  if (sub === 'hapus') {
    delete db[me];
    return reply('🗑️ Ulang tahunmu dihapus dari daftar grup ini.');
  }
  const all = Object.values(db).map((e) => ({ e, n: nextOf(e) })).sort((a, b) => a.n - b.n);
  if (!all.length) return reply(`🎂 Belum ada yang mencatat ulang tahun di grup ini.\nCatat punyamu: ${p}ultah set 17-08`);
  if (sub === 'list') {
    return send(sock, msg, `🎂 *ULANG TAHUN GRUP*\n\n${all.map(({ e, n }) => `• ${tag(e.jid)} — ${e.d} ${BULAN[e.m - 1]}${n === 0 ? ' 🎉 HARI INI!' : ` (${n} hari lagi)`}`).join('\n')}`, all.map(({ e }) => e.jid));
  }
  const first = all[0];
  const today = all.filter((x) => x.n === 0);
  if (today.length) return send(sock, msg, `🎉🎂 *HARI INI ULANG TAHUN!*\n\n${today.map(({ e }) => tag(e.jid)).join(' ')}\n\nSelamat ulang tahun! Panjang umur, sehat, dan bahagia selalu 🥳\n_Ayo ucapkan di grup!_`, today.map(({ e }) => e.jid));
  return send(sock, msg, `🎂 Ulang tahun berikutnya: ${tag(first.e.jid)}\n${first.e.d} ${BULAN[first.e.m - 1]} — *${first.n} hari lagi*\n\nDaftar lengkap: ${p}ultah list`, [first.e.jid]);
};

// =============================================================== SERU SOLO & KOIN
const dnd = async ({ args, reply, cfg }) => {
  const m = String(args.join('') || '1d20').toLowerCase().match(/^(\d{1,2})d(\d{1,4})([+-]\d{1,4})?$/);
  if (!m) return reply(`Ketik ${cfg.prefix}dnd <NdM[+X]>\nContoh: ${cfg.prefix}dnd 2d6+3  (lempar 2 dadu 6 sisi, tambah 3)`);
  const n = +m[1], s = +m[2], bonus = m[3] ? +m[3] : 0;
  if (n < 1 || s < 2) return reply('Minimal 1 dadu dan 2 sisi.');
  const r = Array.from({ length: n }, () => 1 + crypto.randomInt(s));
  const total = r.reduce((a, b) => a + b, 0) + bonus;
  const note = s === 20 && n === 1 ? (r[0] === 20 ? '\n💥 *CRITICAL HIT!*' : r[0] === 1 ? '\n💀 *CRITICAL FAIL!*' : '') : '';
  return reply(`🎲 *${n}d${s}${bonus ? (bonus > 0 ? '+' : '') + bonus : ''}*\n\n[${r.join(', ')}]${bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)}` : ''}\n= *${total}*${note}`);
};

const NINJA_A = ['Hayate', 'Kuro', 'Shiro', 'Akai', 'Raiden', 'Yami', 'Kaze', 'Tsuki', 'Hoshi', 'Ryu', 'Kage', 'Arashi'];
const NINJA_B = ['no Kitsune', 'no Ookami', 'no Tora', 'no Kumo', 'no Tsubame', 'no Kiri', 'no Hi', 'no Kori', 'no Yuki', 'no Tatsu', 'no Washi', 'no Kawa'];
const GELAR = ['Pemburu Bayangan', 'Penjaga Malam', 'Master Mi Instan', 'Ahli Rebahan Legendaris', 'Penakluk Deadline', 'Sang Pembolos Elegan', 'Penunggu Notifikasi', 'Raja Diam-diam Pintar'];
const namaninja = async ({ msg, args, reply, cfg }) => {
  const nama = args.join(' ').trim() || String(msg.pushName || '').trim();
  if (!nama) return reply(`Ketik ${cfg.prefix}namaninja <nama>`);
  const h = crypto.createHash('sha256').update(nama.toLowerCase() + '|ninja').digest();
  return reply(`🥷 *NAMA NINJA*\n\n${nama} → *${NINJA_A[h[0] % 12]} ${NINJA_B[h[1] % 12]}*\nGelar: ${GELAR[h[2] % GELAR.length]}\n_Hasil selalu sama untuk nama yang sama._`);
};

const ZODIAK = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagitarius', 'capricorn', 'aquarius', 'pisces'];
const ZALIAS = { kepiting: 'cancer', singa: 'leo', kambing: 'capricorn', ikan: 'pisces', banteng: 'taurus', kembar: 'gemini', domba: 'aries', sagittarius: 'sagitarius', timbangan: 'libra', kalajengking: 'scorpio', pembawaair: 'aquarius', perawan: 'virgo' };
const zodiakcocok = async ({ args, reply, cfg }) => {
  const z = (x) => { const s = String(x || '').toLowerCase().replace(/[^a-z]/g, ''); return ZODIAK.includes(s) ? s : ZALIAS[s] || null; };
  const a = z(args[0]), b = z(args[1]);
  if (!a || !b) return reply(`Ketik ${cfg.prefix}zodiakcocok <zodiak1> <zodiak2>\nContoh: ${cfg.prefix}zodiakcocok leo aries`);
  const ia = ZODIAK.indexOf(a), ib = ZODIAK.indexOf(b);
  const elem = (i) => i % 4; // api, tanah, udara, air
  const ea = elem(ia), eb = elem(ib);
  let p = 55 + ((ia * 7 + ib * 7) % 20);
  if (ea === eb) p += 15; else if ((ea + eb) % 2 === 0) p += 10; else p -= 5;
  p = Math.max(35, Math.min(98, p));
  const note = p >= 85 ? 'Cocok banget, kayak sinyal dan kuota 📶' : p >= 70 ? 'Cocok, tinggal saling sabar' : p >= 55 ? 'Lumayan, perlu kompromi' : 'Banyak beda, tapi beda itu seru 😄';
  return reply(`💞 *KECOCOKAN ZODIAK*\n\n${a.toUpperCase()} × ${b.toUpperCase()}\n${bar(p / 100)} *${p}%*\n${note}\n_Cuma hiburan ya!_`);
};

const HEWAN = {
  umum: ['🐔 Ayam', '🐟 Ikan Mas', '🐹 Hamster', '🐇 Kelinci', '🐢 Kura-kura', '🦆 Bebek', '🐐 Kambing', '🐑 Domba'],
  langka: ['🦊 Rubah', '🦉 Burung Hantu', '🐧 Penguin', '🦦 Berang-berang', '🦔 Landak', '🦜 Beo Pintar'],
  epik: ['🐼 Panda', '🦁 Singa', '🐯 Harimau', '🦄 Kuda Poni Ajaib', '🐘 Gajah'],
  legenda: ['🐉 Naga Emas', '🦅 Garuda', '🔥 Phoenix', '🐲 Naga Giok'],
};
const gachahewan = async ({ msg, reply }) => {
  const r = crypto.randomInt(1000);
  const tier = r < 8 ? 'legenda' : r < 90 ? 'epik' : r < 350 ? 'langka' : 'umum';
  const label = { umum: '⚪ Umum', langka: '🔵 Langka', epik: '🟣 Epik', legenda: '🟡 LEGENDA' }[tier];
  return reply(`🎰 *GACHA HEWAN*\n\n${pick(HEWAN[tier])}\nRarity: ${label}${tier === 'legenda' ? '\n🎉🎉 Wah, kamu beruntung banget!' : ''}`);
};

const COOLDOWN_HUNT = 15 * 60 * 1000;
const buruan = [['🐗 babi hutan', 40, 90], ['🦌 rusa', 60, 120], ['🐇 kelinci', 15, 40], ['🦃 kalkun liar', 25, 60], ['🐻 beruang', 120, 220]];
const berburu = async ({ sock, msg, reply }) => {
  const who = senderJid(msg);
  const a = g6.coins.acct(who);
  const left = (a.hunt || 0) + COOLDOWN_HUNT - Date.now();
  if (left > 0) return reply(`🏹 Kamu masih capek. Berburu lagi ${Math.ceil(left / 60000)} menit lagi.`);
  a.hunt = Date.now();
  if (crypto.randomInt(100) < 25) return reply('🏹 Seharian di hutan, pulang dengan tangan kosong. Buruannya kabur 😅');
  const [nm, lo, hi] = pick(buruan);
  const gain = lo + crypto.randomInt(hi - lo + 1);
  const total = g6.coins.addCoins(who, gain);
  return reply(`🏹 *BERBURU*\n\nKamu dapat ${nm}! Dijual *+${gain}* koin 🪙\nKoinmu: *${fmt(total)}*\n_Bisa berburu lagi tiap 15 menit._`);
};

const betArg = (a, str, max) => {
  if (String(str).toLowerCase() === 'all') return Math.min(a.c, max);
  const n = Math.trunc(Number(str));
  return Number.isFinite(n) ? n : NaN;
};
const lemparkoin = async ({ msg, args, reply, cfg }) => {
  const who = senderJid(msg);
  const a = g6.coins.acct(who);
  const sisi = String(args[1] || '').toLowerCase();
  const bet = betArg(a, args[0], 1000);
  if (!(bet >= 10) || !['kepala', 'ekor'].includes(sisi)) return reply(`🪙 Ketik ${cfg.prefix}lemparkoin <taruhan> <kepala|ekor>\nContoh: ${cfg.prefix}lemparkoin 100 kepala\nTaruhan 10-1000 koin, menang dapat 2x. Koinmu: ${fmt(a.c)}`);
  if (bet > 1000) return reply('Taruhan maksimal 1.000 koin.');
  if (bet > a.c) return reply(`Koinmu kurang. Koinmu: ${fmt(a.c)} 🪙 (cari lewat !harian atau !kerja)`);
  const hasil = crypto.randomInt(100) < 48 ? sisi : sisi === 'kepala' ? 'ekor' : 'kepala';
  const menang = hasil === sisi;
  const total = g6.coins.addCoins(who, menang ? bet : -bet);
  return reply(`🪙 Koin berputar... mendarat di *${hasil.toUpperCase()}*!\n${menang ? `🎉 Menang *+${fmt(bet)}* koin` : `💸 Kalah *−${fmt(bet)}* koin`}\nKoinmu: *${fmt(total)}*\n_Cuma seru-seruan, koin hanya berlaku di bot._`);
};

const SLOT = ['🍒', '🍋', '🍉', '🔔', '⭐', '7️⃣'];
const slotkoin = async ({ msg, args, reply, cfg }) => {
  const who = senderJid(msg);
  const a = g6.coins.acct(who);
  const bet = betArg(a, args[0], 500);
  if (!(bet >= 10)) return reply(`🎰 Ketik ${cfg.prefix}slotkoin <taruhan 10-500>\nTiga sama = 5x (7️⃣ = 20x), dua sama = kembali modal. Koinmu: ${fmt(a.c)}`);
  if (bet > 500) return reply('Taruhan maksimal 500 koin.');
  if (bet > a.c) return reply(`Koinmu kurang. Koinmu: ${fmt(a.c)} 🪙`);
  const r = [0, 0, 0].map(() => pick(SLOT));
  let mult = 0;
  if (r[0] === r[1] && r[1] === r[2]) mult = r[0] === '7️⃣' ? 20 : 5;
  else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) mult = 1;
  const delta = bet * mult - bet;
  const total = g6.coins.addCoins(who, delta);
  return reply(`🎰 [ ${r.join(' | ')} ]\n${mult >= 5 ? `🎉 JACKPOT! *+${fmt(delta)}* koin` : mult === 1 ? '😐 Dua sama, modal kembali' : `💸 Zonk *−${fmt(bet)}* koin`}\nKoinmu: *${fmt(total)}*`);
};

// Kartu tinggi-rendah: tebak kartu berikutnya lebih tinggi atau lebih rendah, beruntun makin besar hadiahnya
const hiloGame = new Map(); // chat|id -> { kartu, streak, t }
const RANK = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUIT = ['♠️', '♥️', '♦️', '♣️'];
const draw = () => ({ r: crypto.randomInt(13), s: pick(SUIT) });
const showC = (c) => `🂠 *${RANK[c.r]}${c.s}*`;
const hilo = async ({ msg, args, reply, cfg }) => {
  const who = senderJid(msg);
  const key = msg.key.remoteJid + '|' + digits(who);
  const p = cfg.prefix;
  const sub = String(args[0] || '').toLowerCase();
  let g = hiloGame.get(key);
  if (g && Date.now() - g.t > 10 * 60 * 1000) { hiloGame.delete(key); g = null; }
  if (!g || sub === 'mulai' || sub === 'baru') {
    if (g && !sub) return;
    g = { kartu: draw(), streak: 0, t: Date.now() };
    hiloGame.set(key, g);
    return reply(`🃏 *HI-LO*\n\nKartu sekarang: ${showC(g.kartu)}\nKartu berikutnya lebih *tinggi* atau *rendah*?\n\n${p}hilo naik   atau   ${p}hilo turun\n${p}hilo stop  = ambil hadiah\n_Urutan: 2 terendah … K, A tertinggi. Kartu sama = bebas, lanjut._`);
  }
  if (sub === 'stop' || sub === 'ambil') {
    hiloGame.delete(key);
    if (!g.streak) return reply('🃏 Game dihentikan tanpa hadiah.');
    const prize = g.streak * 15;
    const tot = g6.coins.addCoins(who, prize);
    return reply(`🃏 Kamu berhenti di tebakan ke-${g.streak} dan membawa pulang *+${prize}* koin 🪙\nKoinmu: *${fmt(tot)}*`);
  }
  const naik = ['naik', 'tinggi', 'high', 'atas', 'n'].includes(sub), turun = ['turun', 'rendah', 'low', 'bawah', 't'].includes(sub);
  if (!naik && !turun) return reply(`Ketik ${p}hilo naik / ${p}hilo turun / ${p}hilo stop`);
  const next = draw();
  g.t = Date.now();
  const old = g.kartu;
  g.kartu = next;
  if (next.r === old.r) return reply(`🃏 ${showC(old)} → ${showC(next)}\n🤝 Sama persis! Tidak dihitung, lanjut tebak lagi.`);
  const benar = naik ? next.r > old.r : next.r < old.r;
  if (!benar) {
    hiloGame.delete(key);
    return reply(`🃏 ${showC(old)} → ${showC(next)}\n💥 Salah! Beruntun berhenti di ${g.streak}, hadiah hangus.\nMain lagi: ${p}hilo mulai`);
  }
  g.streak++;
  if (g.streak >= 8) {
    hiloGame.delete(key);
    const prize = 300;
    const tot = g6.coins.addCoins(who, prize);
    return reply(`🃏 ${showC(old)} → ${showC(next)}\n🏆 *8 BENAR BERUNTUN!* Bonus penuh *+${prize}* koin 🪙\nKoinmu: *${fmt(tot)}*`);
  }
  return reply(`🃏 ${showC(old)} → ${showC(next)}\n✅ Benar! Beruntun: *${g.streak}* (hadiah sekarang ${g.streak * 15} koin)\n\nKartu sekarang ${showC(next)}\n${p}hilo naik / ${p}hilo turun / ${p}hilo stop`);
};

// =============================================================== SERU DI GRUP
const undian = async ({ sock, msg, args, reply, cfg, isOwner }) => {
  if (!isGroup(msg)) return only(sock, msg);
  const n = Math.trunc(Number(args[0]));
  const hadiah = args.slice(1).filter((x) => x !== '+admin').join(' ').trim() || 'hadiah spesial';
  if (!(n >= 1 && n <= 10)) return reply(`Ketik ${cfg.prefix}undian <jumlah pemenang 1-10> [hadiah]\nContoh: ${cfg.prefix}undian 3 pulsa 10rb`);
  const gi = await groupInfo(sock, msg);
  const pool = gi.members.filter((m) => !gi.meta.participants.some((p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).includes(digits(m))) || args.includes('+admin'));
  const cand = pool.length >= n ? pool : gi.members;
  const win = shuffle(cand).slice(0, Math.min(n, cand.length));
  return send(sock, msg, `🎁 *UNDIAN* — ${hadiah}\n\n${win.map((w, i) => `${['🥇', '🥈', '🥉'][i] || '🏅'} ${tag(w)}`).join('\n')}\n\nSelamat para pemenang! 🎉\n_Pemenang dipilih acak oleh Romabot (admin tidak ikut kecuali dipakai "+admin")._`, win);
};

// =============================================================== ADMIN GRUP
const tagacak = async (ctx) => {
  const { sock, msg, args, cfg } = ctx;
  const gi = await needAdmin(ctx, false);
  if (!gi) return;
  const n = Math.trunc(Number(args[0]));
  if (!(n >= 1 && n <= 30)) return send(sock, msg, `Ketik ${cfg.prefix}tagacak <jumlah 1-30> [pesan]\nContoh: ${cfg.prefix}tagacak 5 ayo bantu piket`);
  const w = shuffle(gi.members).slice(0, n);
  return send(sock, msg, `🎯 ${args.slice(1).join(' ') || 'Kalian terpilih!'}\n\n${w.map(tag).join(' ')}`, w);
};
const lockGroup = (close) => async (ctx) => {
  const { sock, msg } = ctx;
  const gi = await needAdmin(ctx, true);
  if (!gi) return;
  try {
    await sock.groupSettingUpdate(msg.key.remoteJid, close ? 'announcement' : 'not_announcement');
    return send(sock, msg, close ? '🔒 Grup ditutup: hanya admin yang bisa mengirim pesan.' : '🔓 Grup dibuka: semua anggota bisa mengirim pesan.');
  } catch (e) {
    return send(sock, msg, '⚠️ Gagal mengubah pengaturan grup: ' + String(e.message || e).slice(0, 100));
  }
};

const commands = {
  statistik, stat: statistik,
  fpbkpk, fpb: fpbkpk, kpk: fpbkpk,
  prima, faktorisasi: prima,
  faktorial,
  basis, konversibasis: basis,
  luas, bangundatar: luas,
  hargajual, margin: hargajual,
  bensin, biayabensin: bensin,
  airminum, minumair: airminum,
  jamtidur, tidurideal: jamtidur,
  ipk, hitungipk: ipk,
  warna, kodewarna: warna,
  hashteks, hash: hashteks,
  uuid,
  rapikanjson, jsonfmt: rapikanjson,
  lorem, loremipsum: lorem,
  slug,
  balikteks, reversetext: balikteks,
  ulangteks, repeat: ulangteks,
  selisihtanggal, datediff: selisihtanggal,
  tambahhari, tglplus: tambahhari,
  anagram,
  utang, hutang: utang, piutang: utang,
  target, tabungan: target,
  habit, kebiasaan: habit,
  ultah, birthday: ultah,
  dnd, rolldadu: dnd,
  namaninja, namajepang: namaninja,
  zodiakcocok, cekcocokzodiak: zodiakcocok,
  gachahewan, gachapet: gachahewan,
  berburu, hunt: berburu,
  lemparkoin, tkoin: lemparkoin,
  slotkoin,
  hilo,
  undian, undi: undian,
  tagacak,
  tutupgc: lockGroup(true),
  bukagc: lockGroup(false),
};

module.exports = { commands };
