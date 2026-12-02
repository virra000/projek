// 5 tools berguna baru (murni JavaScript, tanpa internet, aman untuk nodejs-mobile).
//   hijriyah  konversi tanggal Masehi <-> Hijriah (hari ini, atau tanggal tertentu)
//   weton     weton Jawa (hari + pasaran, neptu) dan tanggal weton berikutnya
//   ekstrak   ambil semua link / email / nomor HP / angka / hashtag / mention dari teks panjang
//   baris     alat daftar: hapus duplikat, urutkan, balik, acak, beri nomor, bersihkan, hitung, gabung, pisah
//   tagihan   bagi tagihan makan per orang sesuai pesanan masing-masing + pajak, service, diskon, ongkir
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
const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const money = (s) => {
  const m = String(s || '').toLowerCase().replace(/rp\.?/g, '').replace(/\s/g, '').match(/^([\d.,]+)(k|rb|ribu|jt|juta)?$/);
  if (!m) return NaN;
  let v = Number(m[1].replace(/\./g, '').replace(',', '.'));
  if (m[2] === 'k' || m[2] === 'rb' || m[2] === 'ribu') v *= 1000;
  if (m[2] === 'jt' || m[2] === 'juta') v *= 1e6;
  return v;
};

// ---------- tanggal ----------
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BULAN_H = ['Muharram', 'Safar', 'Rabiul Awal', 'Rabiul Akhir', 'Jumadil Awal', 'Jumadil Akhir', 'Rajab', "Sya'ban", 'Ramadhan', 'Syawal', "Dzulqa'dah", 'Dzulhijjah'];

// Nomor hari Julian (bilangan bulat) dari tanggal Masehi
function gregToJdn(y, m, d) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
function jdnToGreg(jdn) {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return { d: e - Math.floor((153 * m + 2) / 5) + 1, m: m + 3 - 12 * Math.floor(m / 10), y: 100 * b + d - 4800 + Math.floor(m / 10) };
}
// Kalender Hijriah tabular (sipil). Hasilnya bisa selisih 1 hari dari penetapan resmi Kemenag / rukyat.
function hijriToJdn(y, m, d) {
  return d + Math.ceil(29.5 * (m - 1)) + (y - 1) * 354 + Math.floor((3 + 11 * y) / 30) + 1948439;
}
function jdnToHijri(jdn) {
  const y = Math.floor((30 * (jdn - 1948440) + 10646) / 10631);
  const m = Math.min(12, Math.ceil((jdn - (29 + hijriToJdn(y, 1, 1))) / 29.5) + 1);
  return { y, m, d: jdn - hijriToJdn(y, m, 1) + 1 };
}
const todayWib = () => {
  const t = new Date(Date.now() + 7 * 3600 * 1000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const validDate = (y, m, d) => {
  if (!(y >= 1 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const j = jdnToGreg(gregToJdn(y, m, d));
  return j.y === y && j.m === m && j.d === d;
};
const MONTH_WORDS = { jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, agt: 8, agus: 8, agustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, des: 12, desember: 12 };
// Terima: 17-08-1945, 17/8/1945, 1945-08-17, "17 agustus 1945"
function parseDate(s) {
  const t = String(s || '').trim().toLowerCase();
  let m;
  if ((m = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/))) return { y: +m[3], m: +m[2], d: +m[1] };
  if ((m = t.match(/^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/))) return { y: +m[1], m: +m[2], d: +m[3] };
  if ((m = t.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/)) && MONTH_WORDS[m[2]]) return { y: +m[3], m: MONTH_WORDS[m[2]], d: +m[1] };
  return null;
}
const fmtG = (g) => `${g.d} ${BULAN[g.m - 1]} ${g.y}`;
const fmtH = (h) => `${h.d} ${BULAN_H[h.m - 1]} ${h.y} H`;
const dow = (jdn) => (jdn + 1) % 7; // 0 = Minggu

// ---------- hijriyah ----------
const hijriyah = async ({ args, reply, cfg }) => {
  const p = cfg.prefix;
  const first = (args[0] || '').toLowerCase();
  let jdn;
  let note = '';
  if (!args.length || first === 'hariini' || first === 'today') {
    const t = todayWib();
    jdn = gregToJdn(t.y, t.m, t.d);
  } else if (first === 'h' || first === 'hijriah' || first === 'ke') {
    // !hijriyah h 1 9 1447  -> tanggal Hijriah ke Masehi
    const [d, m, y] = args.slice(1).map((x) => parseInt(x, 10));
    if (!(d >= 1 && d <= 30 && m >= 1 && m <= 12 && y >= 1 && y <= 9999)) {
      return reply(`Pakai: ${p}hijriyah h <tanggal> <bulan 1-12> <tahun>\nContoh: ${p}hijriyah h 1 9 1447 (1 Ramadhan 1447 H)`);
    }
    jdn = hijriToJdn(y, m, d);
    const g = jdnToGreg(jdn);
    return reply(
      `🌙 *${d} ${BULAN_H[m - 1]} ${y} H*\n= ${HARI[dow(jdn)]}, ${fmtG(g)}\n\n_Perhitungan tabular; penetapan resmi (Kemenag/rukyat) bisa berbeda 1 hari._`
    );
  } else {
    const d = parseDate(args.join(' '));
    if (!d || !validDate(d.y, d.m, d.d)) {
      return reply(
        `Pakai:\n• ${p}hijriyah → tanggal Hijriah hari ini\n• ${p}hijriyah 17-08-2026 → Masehi ke Hijriah\n• ${p}hijriyah h 1 9 1447 → Hijriah ke Masehi`
      );
    }
    jdn = gregToJdn(d.y, d.m, d.d);
  }
  const g = jdnToGreg(jdn);
  const h = jdnToHijri(jdn);
  // Hari penting terdekat tahun Hijriah ini / berikutnya
  const events = [
    [1, 1, 'Tahun Baru Islam'],
    [3, 12, 'Maulid Nabi'],
    [7, 27, "Isra Mi'raj"],
    [9, 1, 'Awal Ramadhan'],
    [10, 1, 'Idul Fitri'],
    [12, 10, 'Idul Adha'],
  ];
  const upcoming = [];
  for (const yy of [h.y, h.y + 1]) {
    for (const [m, d, name] of events) {
      const j = hijriToJdn(yy, m, d);
      if (j >= jdn) upcoming.push({ j, name });
    }
  }
  upcoming.sort((a, b) => a.j - b.j);
  const nx = upcoming
    .slice(0, 3)
    .map((e) => `• ${e.name}: ${fmtG(jdnToGreg(e.j))} (${e.j - jdn === 0 ? 'hari ini' : e.j - jdn + ' hari lagi'})`)
    .join('\n');
  note = '\n\n_Perhitungan tabular; penetapan resmi (Kemenag/rukyat) bisa berbeda 1 hari._';
  return reply(`🌙 *Kalender Hijriah*\n${HARI[dow(jdn)]}, ${fmtG(g)}\n= *${fmtH(h)}*\n\n📅 Hari besar berikutnya:\n${nx}${note}`);
};

// ---------- weton ----------
const PASARAN = ['Legi', 'Pahing', 'Pon', 'Wage', 'Kliwon'];
const NEPTU_HARI = [5, 4, 3, 7, 8, 6, 9]; // Minggu..Sabtu
const NEPTU_PAS = [5, 9, 7, 4, 8];
const EPOCH_JDN = 2440588; // 1 Januari 1970 = Kamis Wage
const pasaranOf = (jdn) => (((jdn - EPOCH_JDN + 3) % 5) + 5) % 5;

const weton = async ({ args, reply, cfg }) => {
  let d;
  if (!args.length) d = todayWib();
  else d = parseDate(args.join(' '));
  if (!d || !validDate(d.y, d.m, d.d)) {
    return reply(`Pakai: ${cfg.prefix}weton [tanggal]\nContoh: ${cfg.prefix}weton 17-08-1945\nTanpa tanggal = weton hari ini.`);
  }
  const jdn = gregToJdn(d.y, d.m, d.d);
  const h = dow(jdn);
  const p = pasaranOf(jdn);
  const neptu = NEPTU_HARI[h] + NEPTU_PAS[p];
  const nxt = [];
  const today = todayWib();
  const tj = gregToJdn(today.y, today.m, today.d);
  let j = jdn;
  if (j < tj) j += Math.ceil((tj - j) / 35) * 35; // siklus weton = 35 hari
  for (let i = 0; i < 3; i++) nxt.push(`• ${HARI[dow(j + 35 * i)]} ${PASARAN[pasaranOf(j + 35 * i)]}, ${fmtG(jdnToGreg(j + 35 * i))}`);
  return reply(
    `🔮 *Weton ${fmtG(d)}*\n${HARI[h]} ${PASARAN[p]}\n\nNeptu: ${NEPTU_HARI[h]} (${HARI[h]}) + ${NEPTU_PAS[p]} (${PASARAN[p]}) = *${neptu}*\n\n🔁 Weton ini jatuh lagi (tiap 35 hari):\n${nxt.join('\n')}`
  );
};

// ---------- ekstrak ----------
const EXTRACTORS = {
  link: { name: 'Link', re: /\b(?:https?:\/\/|www\.)[^\s<>"')]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|id|co\.id|go\.id|ac\.id|io|me|xyz|app|dev|info|link|gl|ly)(?:\/[^\s<>"')]*)?/gi, clean: (s) => s.replace(/[.,;:!?]+$/, '') },
  email: { name: 'Email', re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi },
  nomor: { name: 'Nomor HP', re: /(?:\+?62[\s-]?|0)8[\d\s().-]{7,14}\d/g, clean: (s) => s.replace(/[\s().-]/g, '') },
  angka: { name: 'Angka', re: /-?\d+(?:[.,]\d+)*/g },
  hashtag: { name: 'Hashtag', re: /#[A-Za-z0-9_\u00C0-\u024F]+/g },
  mention: { name: 'Mention', re: /@[A-Za-z0-9_.\u00C0-\u024F]+/g },
};
const ALIAS = { url: 'link', tautan: 'link', web: 'link', mail: 'email', hp: 'nomor', telp: 'nomor', telepon: 'nomor', wa: 'nomor', number: 'angka', tag: 'hashtag', tagar: 'hashtag', at: 'mention' };
const ekstrak = async ({ msg, args, reply, cfg }) => {
  const kind = ALIAS[(args[0] || '').toLowerCase()] || (args[0] || '').toLowerCase();
  const ex = EXTRACTORS[kind];
  if (!ex) {
    return reply(
      `Pakai: ${cfg.prefix}ekstrak <jenis> (balas pesan, atau tulis teksnya setelah jenis)\nJenis: ${Object.keys(EXTRACTORS).join(', ')}\nContoh: balas pesan panjang dengan ${cfg.prefix}ekstrak nomor`
    );
  }
  const own = bodyOf(msg).replace(/^\S+\s*/, '');
  const text = own || quotedText(msg);
  if (!text) return reply('Balas pesan yang mau diambil isinya, atau tulis teksnya setelah jenis.');
  const scan = kind === 'link' ? text.replace(EXTRACTORS.email.re, ' ') : text;
  const found = (scan.match(ex.re) || []).map((s) => (ex.clean ? ex.clean(s) : s)).filter(Boolean);
  const uniq = [...new Set(found)];
  if (!uniq.length) return reply(`Tidak ada ${ex.name.toLowerCase()} yang ditemukan.`);
  const shown = uniq.slice(0, 100);
  return reply(`🔎 *${ex.name}* ditemukan: ${uniq.length}${found.length > uniq.length ? ` (dari ${found.length}, duplikat digabung)` : ''}\n\n${shown.map((x, i) => `${i + 1}. ${x}`).join('\n')}${uniq.length > 100 ? '\n…' : ''}`);
};

// ---------- baris ----------
// Urutan alami tanpa Intl/ICU (nodejs-mobile tidak punya data lokal lengkap): angka dibandingkan sebagai angka
const natural = (a, b) => {
  const pa = String(a).toLowerCase().match(/\d+|\D+/g) || [];
  const pb = String(b).toLowerCase().match(/\d+|\D+/g) || [];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (/^\d/.test(x) && /^\d/.test(y)) {
      if (+x !== +y) return +x - +y;
    } else if (x !== y) return x < y ? -1 : 1;
  }
  return pa.length - pb.length;
};
const BARIS_OPS = {
  dedup: (l) => [...new Map(l.map((x) => [x.trim().toLowerCase(), x])).values()],
  urut: (l) => l.slice().sort(natural),
  urutz: (l) => l.slice().sort(natural).reverse(),
  balik: (l) => l.slice().reverse(),
  acak: (l) => {
    const x = l.slice();
    for (let i = x.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [x[i], x[j]] = [x[j], x[i]];
    }
    return x;
  },
  nomor: (l) => l.map((x, i) => `${i + 1}. ${x}`),
  bersih: (l) => l.map((x) => x.replace(/^\s*(?:\d+[.)]|[-*•▪●○])\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean),
  panjang: (l) => l.slice().sort((a, b) => b.length - a.length),
  gabung: (l) => [l.map((x) => x.trim()).filter(Boolean).join(', ')],
  pisah: (l) => l.flatMap((x) => x.split(/\s*[,;]\s*/)).map((x) => x.trim()).filter(Boolean),
};
const BARIS_ALIAS = { unik: 'dedup', hapusduplikat: 'dedup', sort: 'urut', az: 'urut', za: 'urutz', reverse: 'balik', random: 'acak', numbering: 'nomor', rapikan: 'bersih', clean: 'bersih', join: 'gabung', split: 'pisah' };
const baris = async ({ msg, args, reply, cfg }) => {
  const own = bodyOf(msg);
  const opWord = (args[0] || '').toLowerCase();
  const op = BARIS_ALIAS[opWord] || opWord;
  const usage = `Pakai: ${cfg.prefix}baris <alat> lalu daftarnya (satu per baris), atau balas pesan berisi daftar.\nAlat: ${[...Object.keys(BARIS_OPS), 'hitung'].join(', ')}\nContoh: balas daftar dengan ${cfg.prefix}baris urut`;
  if (!BARIS_OPS[op] && op !== 'hitung') return reply(usage);
  let text = own.replace(/^\S+[ \t]*/, ''); // buang kata alat, sisakan daftar
  if (!text.trim()) text = quotedText(msg);
  if (!text.trim()) return reply(usage);
  let lines = text.split(/\r?\n/);
  if (lines.length === 1 && /[;]/.test(lines[0]) && op === 'pisah') lines = [lines[0]];
  if (op === 'hitung') {
    const nonEmpty = lines.map((x) => x.trim()).filter(Boolean);
    const uniq = new Set(nonEmpty.map((x) => x.toLowerCase()));
    return reply(`📋 *Hitung baris*\nBaris: ${lines.length}\nTerisi: ${nonEmpty.length}\nKosong: ${lines.length - nonEmpty.length}\nUnik: ${uniq.size}\nDuplikat: ${nonEmpty.length - uniq.size}\nKarakter: ${text.length}`);
  }
  const src = op === 'bersih' || op === 'pisah' ? lines : lines.map((x) => x.replace(/\s+$/, '')).filter((x) => x.trim());
  if (src.length > 1000) return reply('Daftar terlalu panjang (maks 1000 baris).');
  const res = BARIS_OPS[op](src);
  const out = res.join('\n');
  return reply(`✅ *${op}* (${src.length} → ${res.length} baris)\n\n${out.length > 3500 ? out.slice(0, 3500) + '\n…' : out}`);
};

// ---------- tagihan ----------
// Baris pertama (opsional): pajak10 service5 diskon20rb / diskon10% ongkir15rb bulat
// Baris berikutnya: "Nama: pesanan 25rb, pesanan 10rb". Nama "bersama" / "semua" = dibagi rata ke semua orang.
const tagihan = async ({ msg, reply, cfg }) => {
  const body = bodyOf(msg);
  const lines = body.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const guide = `Pakai (tulis dalam satu pesan):\n${cfg.prefix}tagihan pajak10 service5 diskon20rb ongkir15rb bulat\nAndi: nasi goreng 25rb, es teh 5rb\nBudi: mie ayam 18rb\nbersama: kentang 30rb\n\n• pajak/service = persen, diskon = rupiah (diskon20rb) atau persen (diskon10%)\n• "bersama" dibagi rata ke semua orang, ongkir juga dibagi rata\n• "bulat" = dibulatkan ke atas per 500 per orang`;
  if (!lines.length) return reply(guide);
  let pajak = 0;
  let service = 0;
  let diskonRp = 0;
  let diskonPct = 0;
  let ongkir = 0;
  let bulat = false;
  const people = new Map(); // nama -> subtotal
  const order = [];
  let shared = 0;
  const readMods = (s) => {
    let any = false;
    for (const tok of s.toLowerCase().split(/\s+/)) {
      let m;
      if ((m = tok.match(/^pajak(\d+(?:[.,]\d+)?)%?$/))) { pajak = Number(m[1].replace(',', '.')); any = true; }
      else if ((m = tok.match(/^(?:service|servis)(\d+(?:[.,]\d+)?)%?$/))) { service = Number(m[1].replace(',', '.')); any = true; }
      else if ((m = tok.match(/^diskon(\d+(?:[.,]\d+)?)%$/))) { diskonPct = Number(m[1].replace(',', '.')); any = true; }
      else if ((m = tok.match(/^diskon(.+)$/))) { const v = money(m[1]); if (v >= 0) { diskonRp = v; any = true; } }
      else if ((m = tok.match(/^ongkir(.+)$/))) { const v = money(m[1]); if (v >= 0) { ongkir = v; any = true; } }
      else if (tok === 'bulat') { bulat = true; any = true; }
    }
    return any;
  };
  const sumLine = (rest) => {
    let total = 0;
    for (const seg of rest.split(/[,;+]/)) {
      const ms = [...seg.matchAll(/(\d[\d.,]*)\s*(rb|ribu|k|jt|juta)?(?![a-z\d])/gi)];
      if (!ms.length) continue;
      const last = ms[ms.length - 1];
      const v = money(last[1] + (last[2] || ''));
      if (v > 0) total += v;
    }
    return total;
  };
  for (const ln of lines) {
    const i = ln.indexOf(':');
    if (i < 0) {
      if (!readMods(ln)) return reply(`Baris tidak dikenali: "${ln.slice(0, 40)}"\n\n${guide}`);
      continue;
    }
    const name = ln.slice(0, i).trim();
    const rest = ln.slice(i + 1);
    if (!name) continue;
    const v = sumLine(rest);
    if (!(v > 0)) return reply(`Tidak ada harga di baris "${ln.slice(0, 40)}".\n\n${guide}`);
    if (/^(bersama|semua|shared|rata)$/i.test(name)) shared += v;
    else {
      const key = name.toLowerCase();
      if (!people.has(key)) { people.set(key, { name, sub: 0 }); order.push(key); }
      people.get(key).sub += v;
    }
  }
  const n = order.length;
  if (n < 1) return reply(`Belum ada orang yang ditulis.\n\n${guide}`);
  if (n > 50) return reply('Maksimal 50 orang.');
  const sharedEach = shared / n;
  const subs = order.map((k) => people.get(k).sub + sharedEach);
  const subtotal = subs.reduce((a, b) => a + b, 0);
  const diskon = Math.min(subtotal, diskonRp + (subtotal * diskonPct) / 100);
  const rows = order.map((k, idx) => {
    const sub = subs[idx];
    const dis = subtotal ? (diskon * sub) / subtotal : 0;
    const net = sub - dis;
    const sv = (net * service) / 100;
    const pj = (net * pajak) / 100;
    let tot = net + sv + pj + ongkir / n;
    if (bulat) tot = Math.ceil(tot / 500) * 500;
    return { name: people.get(k).name, sub, dis, sv, pj, tot };
  });
  const grand = rows.reduce((a, r) => a + r.tot, 0);
  const out = [`🧾 *TAGIHAN PER ORANG* (${n} orang)`];
  for (const r of rows) {
    const bits = [];
    if (r.dis) bits.push(`diskon -${rp(r.dis)}`);
    if (r.sv) bits.push(`service ${rp(r.sv)}`);
    if (r.pj) bits.push(`pajak ${rp(r.pj)}`);
    out.push(`\n👤 *${r.name}* → *${rp(r.tot)}*\n   pesanan ${rp(r.sub)}${bits.length ? ' · ' + bits.join(' · ') : ''}`);
  }
  out.push(
    `\n━━━━━━━━━━\nSubtotal: ${rp(subtotal)}${shared ? ` (termasuk bersama ${rp(shared)})` : ''}` +
      (diskon ? `\nDiskon: -${rp(diskon)}` : '') +
      (service ? `\nService ${service}%` : '') +
      (pajak ? `\nPajak ${pajak}%` : '') +
      (ongkir ? `\nOngkir ${rp(ongkir)} dibagi rata` : '') +
      `\n*Total terkumpul: ${rp(grand)}*` +
      (pajak || service ? '\n_Service & pajak dihitung dari pesanan setelah diskon._' : '')
  );
  return reply(out.join('\n'));
};

const commands = { hijriyah, hijri: hijriyah, weton, ekstrak, extract: ekstrak, baris, tagihan, splitbill: tagihan };

module.exports = { commands, _t: { gregToJdn, jdnToGreg, hijriToJdn, jdnToHijri, pasaranOf, parseDate, validDate, BARIS_OPS } };
