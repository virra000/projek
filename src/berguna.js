// Fitur berguna untuk semua orang (aman dipakai di grup maupun chat pribadi):
//   !ingatkan <waktu> <pesan>   pengingat. Waktu: 10m, 2j, 1j30m, 3d, atau jam WIB seperti 14:30
//   !daftaringat / !hapusingat <no>   lihat / batalkan pengingatmu
//   !catat <teks>  !catatan  !hapuscatat <no|semua>   catatan pribadi (per nomor)
//   !konversi <angka> <dari> <ke>   panjang, berat, volume, suhu, data, kecepatan, luas
//   !umur <tanggal lahir>       umur lengkap + hitung mundur ulang tahun
//   !bagirata <total> <orang> [servis%] [pajak%]   patungan / bagi tagihan
//   !terjemah [bahasa] <teks>   terjemahan (bisa balas pesan); bahasa bawaan Indonesia
//   !pw [panjang]               pembuat kata sandi acak (di chat pribadi saja)
const crypto = require('crypto');
const settings = require('./settings');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const WIB = 7 * 3600 * 1000;
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const fmtNum = (n) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: 6 });
const pad = (n) => String(n).padStart(2, '0');

function fmtWib(ms) {
  const d = new Date(ms + WIB);
  return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`;
}

function fmtDur(ms) {
  let s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  return [d && `${d} hari`, h && `${h} jam`, m && `${m} menit`, !d && !h && !m && `${s} detik`].filter(Boolean).join(' ');
}

// ================= Pengingat =================
const MAX_REMIND_MS = 24 * 86400 * 1000; // batas setTimeout aman (~24 hari)
const MAX_PER_USER = 10;
const timers = new Map(); // id -> Timeout
const live = { sock: null };

const loadR = () => settings.get('reminders', []) || [];
const saveR = (list) => settings.set('reminders', list);

function parseDuration(tokens) {
  // contoh: ["1j30m"], ["2", "jam"], ["10m"]
  const joined = tokens.join('');
  const re = /(\d+)(hari|d|jam|j|h|menit|mnt|m|detik|dtk|s)/gi;
  let total = 0, used = 0, mt;
  while ((mt = re.exec(joined))) {
    const n = parseInt(mt[1], 10);
    const u = mt[2].toLowerCase();
    const mult = /^(hari|d)$/.test(u) ? 86400 : /^(jam|j|h)$/.test(u) ? 3600 : /^(menit|mnt|m)$/.test(u) ? 60 : 1;
    total += n * mult * 1000;
    used += mt[0].length;
  }
  return used && used === joined.length ? total : null;
}

function fire(r) {
  timers.delete(r.id);
  saveR(loadR().filter((x) => x.id !== r.id));
  const sock = live.sock;
  if (!sock) return;
  const late = Date.now() - r.at > 120000 ? ' _(terlambat karena bot sempat mati)_' : '';
  sock.sendMessage(r.chat, { text: `⏰ *PENGINGAT*\n@${digits(r.who)}, ini pengingatmu:\n\n${r.text}${late}`, mentions: [r.who] }).catch(() => {});
}

function schedule(r) {
  if (timers.has(r.id)) clearTimeout(timers.get(r.id));
  const wait = Math.max(0, Math.min(r.at - Date.now(), MAX_REMIND_MS));
  const t = setTimeout(() => (r.at - Date.now() > 1000 ? schedule(r) : fire(r)), wait);
  if (t.unref) t.unref();
  timers.set(r.id, t);
}

// Dipanggil index.js tiap bot terhubung: pasang ulang semua pengingat tersimpan.
function restore(sock) {
  live.sock = sock;
  for (const r of loadR()) schedule(r);
}

async function ingatkan({ msg, args, reply, cfg }) {
  const p = cfg.prefix;
  if (args.length < 2) {
    return reply(`⏰ Format: ${p}ingatkan <waktu> <pesan>\nContoh:\n${p}ingatkan 30m minum obat\n${p}ingatkan 1j30m rapat zoom\n${p}ingatkan 14:30 jemput adik (jam WIB)\n\nLihat: ${p}daftaringat  •  Batalkan: ${p}hapusingat <no>`);
  }
  let at = null, rest = null;
  if (/^\d{1,2}[:.]\d{2}$/.test(args[0])) {
    const [h, mi] = args[0].split(/[:.]/).map(Number);
    if (h > 23 || mi > 59) return reply('Jam tidak valid. Contoh: 14:30');
    const now = new Date(Date.now() + WIB);
    let target = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, mi) - WIB;
    if (target <= Date.now() + 5000) target += 86400000;
    at = target;
    rest = args.slice(1);
  } else {
    // ambil token awal yang membentuk durasi (mis. "1j30m" atau "2 jam")
    for (let n = Math.min(3, args.length - 1); n >= 1; n--) {
      const d = parseDuration(args.slice(0, n));
      if (d) { at = Date.now() + d; rest = args.slice(n); break; }
    }
  }
  const text = (rest || []).join(' ').trim().slice(0, 500);
  if (!at || !text) return reply(`Waktunya tidak terbaca. Contoh: ${p}ingatkan 30m minum obat`);
  if (at - Date.now() < 5000) return reply('Waktunya terlalu dekat, minimal 5 detik.');
  if (at - Date.now() > MAX_REMIND_MS) return reply('Maksimal pengingat 24 hari ke depan.');
  const who = senderJid(msg);
  if (loadR().filter((r) => digits(r.who) === digits(who)).length >= MAX_PER_USER) {
    return reply(`Kamu sudah punya ${MAX_PER_USER} pengingat aktif. Hapus dulu dengan ${p}hapusingat <no>.`);
  }
  const r = { id: crypto.randomBytes(4).toString('hex'), chat: msg.key.remoteJid, who, at, text };
  saveR([...loadR(), r]);
  schedule(r);
  return reply(`✅ Siap! Aku ingatkan *${fmtDur(at - Date.now())}* lagi (${fmtWib(at)}):\n${text}`);
}

async function daftaringat({ msg, reply, cfg }) {
  const mine = loadR().filter((r) => digits(r.who) === digits(senderJid(msg))).sort((a, b) => a.at - b.at);
  if (!mine.length) return reply(`Kamu belum punya pengingat aktif. Buat dengan ${cfg.prefix}ingatkan 30m minum obat`);
  return reply(`⏰ *PENGINGATMU*\n\n${mine.map((r, i) => `${i + 1}. ${fmtWib(r.at)}\n   ${r.text}`).join('\n')}\n\nBatalkan: ${cfg.prefix}hapusingat <no>`);
}

async function hapusingat({ msg, args, reply, cfg }) {
  const mine = loadR().filter((r) => digits(r.who) === digits(senderJid(msg))).sort((a, b) => a.at - b.at);
  const n = parseInt(args[0], 10);
  if (!mine.length) return reply('Kamu tidak punya pengingat aktif.');
  if (/^semua$/i.test(args[0] || '')) {
    for (const r of mine) { clearTimeout(timers.get(r.id)); timers.delete(r.id); }
    saveR(loadR().filter((r) => !mine.includes(r)));
    return reply('🗑️ Semua pengingatmu dibatalkan.');
  }
  if (!n || n < 1 || n > mine.length) return reply(`Format: ${cfg.prefix}hapusingat <no> (lihat nomor di ${cfg.prefix}daftaringat) atau ${cfg.prefix}hapusingat semua`);
  const r = mine[n - 1];
  clearTimeout(timers.get(r.id));
  timers.delete(r.id);
  saveR(loadR().filter((x) => x.id !== r.id));
  return reply(`🗑️ Pengingat dibatalkan: ${r.text}`);
}

// ================= Catatan pribadi =================
const MAX_NOTES = 30;
const notesOf = (msg) => (settings.get('notes', {}) || {})[digits(senderJid(msg))] || [];
function saveNotes(msg, list) {
  const all = { ...(settings.get('notes', {}) || {}) };
  if (list.length) all[digits(senderJid(msg))] = list;
  else delete all[digits(senderJid(msg))];
  settings.set('notes', all);
}

async function catat({ msg, args, reply, cfg }) {
  const text = args.join(' ').trim().slice(0, 500);
  if (!text) return reply(`📝 Format: ${cfg.prefix}catat <teks>\nLihat: ${cfg.prefix}catatan  •  Hapus: ${cfg.prefix}hapuscatat <no|semua>`);
  const list = notesOf(msg);
  if (list.length >= MAX_NOTES) return reply(`Catatanmu penuh (${MAX_NOTES}). Hapus dulu dengan ${cfg.prefix}hapuscatat <no>.`);
  saveNotes(msg, [...list, { t: text, at: Date.now() }]);
  return reply(`📝 Tersimpan sebagai catatan no. ${list.length + 1}.${isGroup(msg) ? '\n_Tips: catatan lebih aman dibuka di chat pribadi dengan bot._' : ''}`);
}

async function catatan({ msg, reply }) {
  const list = notesOf(msg);
  if (!list.length) return reply('Kamu belum punya catatan. Tambah dengan !catat <teks>');
  return reply(`📒 *CATATANMU* (${list.length}/${MAX_NOTES})\n\n${list.map((n, i) => `${i + 1}. ${n.t}\n   _${fmtWib(n.at)}_`).join('\n')}`);
}

async function hapuscatat({ msg, args, reply, cfg }) {
  const list = notesOf(msg);
  if (!list.length) return reply('Kamu tidak punya catatan.');
  if (/^semua$/i.test(args[0] || '')) { saveNotes(msg, []); return reply('🗑️ Semua catatanmu dihapus.'); }
  const n = parseInt(args[0], 10);
  if (!n || n < 1 || n > list.length) return reply(`Format: ${cfg.prefix}hapuscatat <no> atau ${cfg.prefix}hapuscatat semua`);
  const [gone] = list.splice(n - 1, 1);
  saveNotes(msg, list);
  return reply(`🗑️ Catatan dihapus: ${gone.t}`);
}

// ================= Konversi satuan =================
// Nilai = pengali ke satuan dasar tiap kelompok
const UNITS = {
  panjang: { base: 'm', u: { mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, in: 0.0254, ft: 0.3048, kaki: 0.3048, yd: 0.9144, mi: 1609.344, mil: 1609.344 } },
  berat: { base: 'kg', u: { mg: 1e-6, g: 0.001, gram: 0.001, kg: 1, ons: 0.1, kwintal: 100, ton: 1000, oz: 0.028349523, lb: 0.45359237 } },
  volume: { base: 'l', u: { ml: 0.001, cc: 0.001, l: 1, liter: 1, gal: 3.785411784, galon: 3.785411784, cup: 0.2365882365, floz: 0.0295735296, sdm: 0.015, sdt: 0.005 } },
  data: { base: 'b', u: { b: 1, kb: 1024, mb: 1048576, gb: 1073741824, tb: 1099511627776 } },
  kecepatan: { base: 'm/s', u: { 'm/s': 1, ms: 1, 'km/h': 1 / 3.6, kmh: 1 / 3.6, kph: 1 / 3.6, mph: 0.44704, knot: 0.514444, kn: 0.514444 } },
  luas: { base: 'm2', u: { m2: 1, cm2: 0.0001, km2: 1e6, ha: 10000, are: 100, acre: 4046.8564224, ft2: 0.09290304 } },
};
const TEMP = ['c', 'f', 'k'];

function findUnit(name) {
  const k = name.toLowerCase().replace(/²/g, '2').replace(/^derajat/, '').replace(/°/g, '');
  if (TEMP.includes(k)) return { g: 'suhu', k };
  for (const [g, def] of Object.entries(UNITS)) if (k in def.u) return { g, k, f: def.u[k] };
  return null;
}

function toTemp(v, from, to) {
  const c = from === 'c' ? v : from === 'f' ? ((v - 32) * 5) / 9 : v - 273.15;
  return to === 'c' ? c : to === 'f' ? (c * 9) / 5 + 32 : c + 273.15;
}

async function konversi({ args, reply, cfg }) {
  const p = cfg.prefix;
  let parts = args.join(' ').replace(/,/g, '.').match(/^\s*(-?\d+(?:\.\d+)?)\s*([^\s\d][^\s]*)\s+(?:ke|to|jadi|>)?\s*([^\s]+)\s*$/i);
  if (!parts) {
    return reply(`🔄 Format: ${p}konversi <angka> <dari> <ke>\nContoh:\n${p}konversi 10 km mi\n${p}konversi 100 c f\n${p}konversi 2.5 gb mb\n\nKelompok: ${Object.keys(UNITS).join(', ')}, suhu (c/f/k)\nSatuan panjang: ${Object.keys(UNITS.panjang.u).join(', ')}`);
  }
  const v = parseFloat(parts[1]);
  const a = findUnit(parts[2]);
  const b = findUnit(parts[3]);
  if (!a || !b) return reply('Satuan tidak dikenal. Ketik !konversi tanpa isi untuk daftar satuan.');
  if (a.g !== b.g) return reply(`Beda jenis satuan: ${parts[2]} (${a.g}) tidak bisa diubah ke ${parts[3]} (${b.g}).`);
  const res = a.g === 'suhu' ? toTemp(v, a.k, b.k) : (v * a.f) / b.f;
  const label = (u) => (a.g === 'suhu' ? (u === 'k' ? 'K' : '°' + u.toUpperCase()) : u);
  return reply(`🔄 *KONVERSI*\n${fmtNum(v)} ${label(a.k)} = *${fmtNum(res)} ${label(b.k)}*`);
}

// ================= Umur =================
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

async function umur({ args, reply, cfg }) {
  const mt = args.join(' ').trim().match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/);
  if (!mt) return reply(`🎂 Format: ${cfg.prefix}umur <tgl-bln-thn>\nContoh: ${cfg.prefix}umur 17-08-1995`);
  const [d, m, y] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  const now = new Date(Date.now() + WIB);
  const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const birth = Date.UTC(y, m - 1, d);
  const chk = new Date(birth);
  if (m < 1 || m > 12 || chk.getUTCDate() !== d || chk.getUTCMonth() !== m - 1 || birth > t) return reply('Tanggal lahir tidak valid.');
  let yy = now.getUTCFullYear() - y;
  let mm = now.getUTCMonth() + 1 - m;
  let dd = now.getUTCDate() - d;
  if (dd < 0) { mm--; dd += new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate(); }
  if (mm < 0) { yy--; mm += 12; }
  let next = Date.UTC(now.getUTCFullYear(), m - 1, d);
  if (next < t) next = Date.UTC(now.getUTCFullYear() + 1, m - 1, d);
  const left = Math.round((next - t) / 86400000);
  const days = Math.round((t - birth) / 86400000);
  return reply(
    `🎂 *UMURMU*\n\nLahir: ${HARI[chk.getUTCDay()]}, ${d} ${BULAN[m - 1]} ${y}\nUmur: *${yy} tahun ${mm} bulan ${dd} hari*\nTotal: ${fmtNum(days)} hari (${fmtNum(Math.floor(days / 7))} pekan)\n\n` +
      (left === 0 ? '🎉 *Selamat ulang tahun hari ini!* 🥳' : `Ulang tahun berikutnya ${yy + 1} tahun: *${left} hari lagi*`)
  );
}

// ================= Bagi rata =================
const rp = (n) => 'Rp' + Math.ceil(n).toLocaleString('id-ID');

async function bagirata({ args, reply, cfg }) {
  const nums = args.map((a, i) => {
    const t = String(a).replace(/[^\d.,]/g, '');
    return parseFloat(i === 0 ? t.replace(/\./g, '').replace(',', '.') : t.replace(',', '.'));
  });
  const [total, orang] = nums;
  const servis = nums[2] || 0;
  const pajak = nums[3] || 0;
  if (!(total > 0) || !(orang >= 1) || orang > 500 || servis < 0 || pajak < 0 || servis > 100 || pajak > 100) {
    return reply(`🧾 Format: ${cfg.prefix}bagirata <total> <jumlah orang> [servis%] [pajak%]\nContoh: ${cfg.prefix}bagirata 250000 4\n${cfg.prefix}bagirata 450.000 5 5 10`);
  }
  const sv = (total * servis) / 100;
  const tx = ((total + sv) * pajak) / 100;
  const all = total + sv + tx;
  return reply(
    `🧾 *BAGI RATA*\n\nTagihan: ${rp(total)}\n` + (servis ? `Servis ${servis}%: ${rp(sv)}\n` : '') + (pajak ? `Pajak ${pajak}%: ${rp(tx)}\n` : '') +
      `Total: *${rp(all)}*\nJumlah orang: ${orang}\n\n💸 Per orang: *${rp(all / orang)}*\n_(dibulatkan ke atas)_`
  );
}

// ================= Terjemah =================
const LANG = {
  id: 'id', indonesia: 'id', en: 'en', inggris: 'en', ar: 'ar', arab: 'ar', ja: 'ja', jepang: 'ja', ko: 'ko', korea: 'ko',
  zh: 'zh-CN', mandarin: 'zh-CN', china: 'zh-CN', es: 'es', spanyol: 'es', fr: 'fr', prancis: 'fr', de: 'de', jerman: 'de',
  ru: 'ru', rusia: 'ru', nl: 'nl', belanda: 'nl', th: 'th', thai: 'th', tr: 'tr', turki: 'tr', ms: 'ms', melayu: 'ms',
  pt: 'pt', portugis: 'pt', it: 'it', italia: 'it', hi: 'hi', hindi: 'hi', jw: 'jw', jawa: 'jw', su: 'su', sunda: 'su', vi: 'vi', vietnam: 'vi',
};

function quotedText(msg) {
  const m = msg.message || {};
  const c = (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
  const q = c.quotedMessage || {};
  return q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '';
}

async function terjemah({ msg, args, reply, cfg }) {
  let target = 'id';
  let words = args.slice();
  if (words[0] && LANG[words[0].toLowerCase()]) { target = LANG[words.shift().toLowerCase()]; }
  const text = (words.join(' ').trim() || quotedText(msg)).slice(0, 1500);
  if (!text) {
    return reply(`🌐 Format: ${cfg.prefix}terjemah [bahasa] <teks>  (atau balas sebuah pesan)\nContoh: ${cfg.prefix}terjemah inggris selamat pagi\n${cfg.prefix}terjemah jepang aku lapar\n\nBahasa: ${[...new Set(Object.keys(LANG).filter((k) => k.length > 2))].join(', ')}\nTanpa bahasa = ke Indonesia.`);
  }
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    const r = await fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(to));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const out = (j[0] || []).map((x) => x[0]).join('').trim();
    if (!out) throw new Error('hasil kosong');
    return reply(`🌐 *TERJEMAHAN* (${j[2] || '?'} → ${target})\n\n${out}`);
  } catch (e) {
    return reply('Gagal menerjemahkan sekarang (' + (e && e.message ? e.message : e) + '). Coba lagi sebentar lagi.');
  }
}

// ================= Kata sandi =================
async function pw({ msg, args, reply, cfg }) {
  if (isGroup(msg)) return reply(`🔐 Demi keamanan, minta kata sandi lewat *chat pribadi* ke bot saja (${cfg.prefix}pw), jangan di grup.`);
  const n = Math.min(64, Math.max(8, parseInt(args[0], 10) || 14));
  const sets = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%^&*-_+=?'];
  const all = sets.join('');
  const chars = sets.map((s) => s[crypto.randomInt(s.length)]); // minimal satu dari tiap jenis
  while (chars.length < n) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return reply(`🔐 *KATA SANDI ACAK* (${n} karakter)\n\n\`${chars.join('')}\`\n\n_Disalin lalu hapus chat ini. Jangan dipakai di banyak akun._`);
}

const commands = { ingatkan, daftaringat, hapusingat, catat, catatan, hapuscatat, konversi, umur, bagirata, terjemah, pw };
commands.remind = ingatkan;
commands.pengingat = daftaringat;
commands.note = catat;
commands.notes = catatan;
commands.convert = konversi;
commands.usia = umur;
commands.patungan = bagirata;
commands.split = bagirata;
commands.tr = terjemah;
commands.translate = terjemah;
commands.sandi = pw;
commands.password = pw;

module.exports = { commands, restore };
