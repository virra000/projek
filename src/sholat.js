// !jadwalsholat <kota>  - jadwal sholat hari ini + hitung mundur sholat berikutnya (dihitung offline, tanpa internet/API)
// !kotasholat           - daftar kota yang didukung
// Metode: Kemenag RI (Subuh 20°, Isya 18°, Ashar mazhab Syafi'i) + ihtiyath 2 menit, rumus astronomi PrayTimes.
const WIB = 7 * 3600 * 1000;

// nama: [lintang, bujur, zona (7 WIB, 8 WITA, 9 WIT)]
const CITIES = {
  'banda aceh': [5.55, 95.32, 7], medan: [3.59, 98.67, 7], padang: [-0.95, 100.35, 7], pekanbaru: [0.51, 101.45, 7],
  batam: [1.05, 104.03, 7], jambi: [-1.61, 103.61, 7], palembang: [-2.98, 104.76, 7], bengkulu: [-3.8, 102.26, 7],
  'bandar lampung': [-5.43, 105.26, 7], lampung: [-5.43, 105.26, 7], pangkalpinang: [-2.13, 106.11, 7],
  jakarta: [-6.21, 106.85, 7], bogor: [-6.6, 106.8, 7], depok: [-6.4, 106.82, 7], tangerang: [-6.18, 106.63, 7],
  bekasi: [-6.24, 106.99, 7], bandung: [-6.91, 107.61, 7], cirebon: [-6.71, 108.56, 7], serang: [-6.12, 106.15, 7],
  semarang: [-6.97, 110.42, 7], solo: [-7.57, 110.82, 7], surakarta: [-7.57, 110.82, 7], yogyakarta: [-7.8, 110.36, 7],
  jogja: [-7.8, 110.36, 7], purwokerto: [-7.42, 109.23, 7], tegal: [-6.87, 109.14, 7], surabaya: [-7.25, 112.75, 7],
  malang: [-7.98, 112.63, 7], kediri: [-7.82, 112.01, 7], jember: [-8.17, 113.7, 7], pontianak: [-0.03, 109.33, 7],
  'palangka raya': [-2.21, 113.92, 7], banjarmasin: [-3.32, 114.59, 8], balikpapan: [-1.27, 116.83, 8],
  samarinda: [-0.5, 117.15, 8], tarakan: [3.3, 117.63, 8], makassar: [-5.15, 119.43, 8], manado: [1.47, 124.84, 8],
  palu: [-0.9, 119.87, 8], kendari: [-3.97, 122.51, 8], gorontalo: [0.54, 123.06, 8], denpasar: [-8.65, 115.22, 8],
  bali: [-8.65, 115.22, 8], mataram: [-8.58, 116.12, 8], kupang: [-10.17, 123.61, 8], ambon: [-3.7, 128.18, 9],
  ternate: [0.79, 127.38, 9], jayapura: [-2.53, 140.72, 9], sorong: [-0.88, 131.26, 9], manokwari: [-0.86, 134.06, 9],
  merauke: [-8.49, 140.4, 9],
};

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const fix = (x, n) => x - n * Math.floor(x / n);
const sin = (d) => Math.sin(rad(d));
const cos = (d) => Math.cos(rad(d));

function julian(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + (2 - A + Math.floor(A / 4)) - 1524.5;
}

function sunPos(jd) {
  const D = jd - 2451545;
  const g = fix(357.529 + 0.98560028 * D, 360);
  const q = fix(280.459 + 0.98564736 * D, 360);
  const L = fix(q + 1.915 * sin(g) + 0.02 * sin(2 * g), 360);
  const e = 23.439 - 0.00000036 * D;
  const RA = fix(deg(Math.atan2(cos(e) * sin(L), cos(L))) / 15, 24);
  return { decl: deg(Math.asin(sin(e) * sin(L))), eqt: q / 15 - RA };
}

// Hasil: jam desimal waktu setempat
function compute(y, m, d, lat, lng, tz) {
  const jd = julian(y, m, d) - lng / (15 * 24);
  const { decl, eqt } = sunPos(jd + 0.5);
  const mid = fix(12 - eqt, 24);
  const angle = (a, ccw) => {
    const t = (1 / 15) * deg(Math.acos((-sin(a) - sin(decl) * sin(lat)) / (cos(decl) * cos(lat))));
    return mid + (ccw ? -t : t);
  };
  const asrAngle = -deg(Math.atan(1 / (1 + Math.tan(rad(Math.abs(lat - decl))))));
  const asrT = (1 / 15) * deg(Math.acos((-sin(asrAngle) - sin(decl) * sin(lat)) / (cos(decl) * cos(lat))));
  const off = tz - lng / 15;
  const ih = 2 / 60; // ihtiyath Kemenag
  return {
    Imsak: angle(20, true) + off - 10 / 60 + ih,
    Subuh: angle(20, true) + off + ih,
    Terbit: angle(0.833, true) + off - ih,
    Dzuhur: mid + off + ih,
    Ashar: mid + asrT + off + ih,
    Maghrib: angle(0.833, false) + off + ih,
    Isya: angle(18, false) + off + ih,
  };
}

const hm = (h) => {
  const t = Math.round(fix(h, 24) * 60) % 1440;
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
};

function findCity(q) {
  q = q.toLowerCase().trim().replace(/^(kota|kab\.?|kabupaten)\s+/, '');
  if (!q) q = 'jakarta';
  if (CITIES[q]) return [q, CITIES[q]];
  const hit = Object.keys(CITIES).find((k) => k.startsWith(q)) || Object.keys(CITIES).find((k) => k.includes(q));
  return hit ? [hit, CITIES[hit]] : null;
}

const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const ZONE = { 7: 'WIB', 8: 'WITA', 9: 'WIT' };

function jadwal(cityQ, nowMs = Date.now()) {
  const f = findCity(cityQ);
  if (!f) return null;
  const [name, [lat, lng, tz]] = f;
  const local = new Date(nowMs + tz * 3600 * 1000);
  const y = local.getUTCFullYear(), m = local.getUTCMonth() + 1, d = local.getUTCDate();
  const t = compute(y, m, d, lat, lng, tz);
  const nowH = local.getUTCHours() + local.getUTCMinutes() / 60 + local.getUTCSeconds() / 3600;
  const order = ['Subuh', 'Dzuhur', 'Ashar', 'Maghrib', 'Isya'];
  let next = order.find((k) => t[k] > nowH);
  let diff;
  if (next) diff = (t[next] - nowH) * 60;
  else { // setelah Isya -> Subuh besok
    const tm = new Date(local.getTime() + 86400000);
    const t2 = compute(tm.getUTCFullYear(), tm.getUTCMonth() + 1, tm.getUTCDate(), lat, lng, tz);
    next = 'Subuh'; diff = (t2.Subuh + 24 - nowH) * 60;
  }
  return { name, tz, t, next, mins: Math.round(diff), date: `${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}` };
}

const dur = (mins) => (mins >= 60 ? `${Math.floor(mins / 60)} jam ${mins % 60} menit` : `${mins} menit`);

const commands = {
  jadwalsholat: async ({ args, reply, cfg }) => {
    const r = jadwal(args.join(' '));
    if (!r) return reply(`Kota "${args.join(' ')}" belum ada. Ketik ${cfg.prefix}kotasholat untuk daftar kota.\nContoh: ${cfg.prefix}jadwalsholat bandung`);
    const z = ZONE[r.tz];
    const row = (k, e) => `${e} ${k.padEnd(8)} : *${hm(r.t[k])}*`;
    return reply(
      `🕌 *Jadwal Sholat ${title(r.name)}*\n📅 ${r.date} (${z})\n\n` +
      [row('Imsak', '🌙'), row('Subuh', '🌅'), row('Terbit', '☀️'), row('Dzuhur', '🌞'), row('Ashar', '🌤️'), row('Maghrib', '🌇'), row('Isya', '🌃')].join('\n') +
      `\n\n⏳ Berikutnya: *${r.next}* dalam ${dur(r.mins)}\n_Perhitungan Kemenag RI (Subuh 20°, Isya 18°) + ihtiyath 2 menit; bisa beda ±1-2 menit dari jadwal resmi._`
    );
  },
  kotasholat: async ({ reply, cfg }) => reply(`📍 *Kota jadwal sholat*\n${Object.keys(CITIES).map(title).sort().join(', ')}\n\nContoh: ${cfg.prefix}jadwalsholat surabaya`),
};
commands.sholat = commands.jadwalsholat;
commands.jadwalsolat = commands.jadwalsholat;

module.exports = { commands, jadwal, compute, hm };
