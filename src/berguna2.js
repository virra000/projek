// Fitur berguna tahap 2 (bisa dipakai siapa saja, grup maupun chat pribadi):
//   !bmi <berat kg> <tinggi cm>        indeks massa tubuh
//   !cicilan <pokok> <bunga%/thn> <bulan>   simulasi cicilan (anuitas dan flat)
//   !diskon <harga> <persen> [persen2]  harga setelah diskon (bisa diskon bertingkat)
//   !hitungmundur <tgl-bln[-thn]> [acara]   berapa hari lagi
//   !kalender [bulan] [tahun]           kalender bulan ini / bulan tertentu
//   !base64 enc|dec <teks>              sandi dan baca base64
//   !gayateks <teks>                    teks dengan berbagai gaya huruf
//   !hitungkata [teks]                  hitung kata, huruf, kalimat, waktu baca (bisa balas pesan)
//   !singkat <link>                     pendek-kan tautan (butuh internet)
const WIB = 7 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');
const fmt = (n, d = 2) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: d });
const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const num = (s, first) => {
  const t = String(s == null ? '' : s).replace(/[^\d.,-]/g, '');
  // angka pertama (nominal): titik = pemisah ribuan. Lainnya: koma = desimal.
  return parseFloat(first ? t.replace(/\./g, '').replace(',', '.') : t.replace(',', '.'));
};
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function quotedText(msg) {
  const m = msg.message || {};
  const c = (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
  const q = c.quotedMessage || {};
  return q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '';
}

// ---------- !bmi ----------
async function bmi({ args, reply, cfg }) {
  const kg = num(args[0]);
  let cm = num(args[1]);
  if (cm > 0 && cm < 3) cm *= 100; // 1.70 m -> 170 cm
  if (!(kg >= 10 && kg <= 400) || !(cm >= 50 && cm <= 260)) {
    return reply(`⚖️ Format: ${cfg.prefix}bmi <berat kg> <tinggi cm>\nContoh: ${cfg.prefix}bmi 60 165`);
  }
  const v = kg / Math.pow(cm / 100, 2);
  const kat = v < 18.5 ? 'Kurus' : v < 23 ? 'Normal' : v < 25 ? 'Berat badan berlebih' : v < 30 ? 'Obesitas I' : 'Obesitas II';
  const lo = 18.5 * Math.pow(cm / 100, 2);
  const hi = 22.9 * Math.pow(cm / 100, 2);
  return reply(
    `⚖️ *BMI*\n\nBerat: ${fmt(kg, 1)} kg  •  Tinggi: ${fmt(cm, 1)} cm\nBMI: *${fmt(v, 1)}* (${kat})\nBerat ideal (kisaran normal): ${fmt(lo, 1)}–${fmt(hi, 1)} kg\n\n_Memakai batas Asia-Pasifik. Ini perkiraan kasar, bukan diagnosis. Tanyakan tenaga kesehatan untuk penilaian yang tepat._`
  );
}

// ---------- !cicilan ----------
async function cicilan({ args, reply, cfg }) {
  const pokok = num(args[0], true);
  const bunga = num(args[1]);
  const n = parseInt(args[2], 10);
  if (!(pokok > 0) || !(bunga >= 0) || bunga > 100 || !(n >= 1 && n <= 600)) {
    return reply(`🏦 Format: ${cfg.prefix}cicilan <pokok> <bunga % per tahun> <tenor bulan>\nContoh: ${cfg.prefix}cicilan 10.000.000 12 12`);
  }
  const r = bunga / 100 / 12;
  const ann = r === 0 ? pokok / n : (pokok * r) / (1 - Math.pow(1 + r, -n));
  const flatMonth = pokok / n + (pokok * (bunga / 100) * (n / 12)) / n;
  return reply(
    `🏦 *SIMULASI CICILAN*\n\nPokok: ${rp(pokok)}\nBunga: ${fmt(bunga)}% per tahun  •  Tenor: ${n} bulan\n\n` +
      `*Bunga efektif (anuitas)*\nCicilan/bulan: *${rp(ann)}*\nTotal bayar: ${rp(ann * n)}\nTotal bunga: ${rp(ann * n - pokok)}\n\n` +
      `*Bunga flat*\nCicilan/bulan: *${rp(flatMonth)}*\nTotal bayar: ${rp(flatMonth * n)}\n\n_Simulasi saja, belum termasuk biaya admin/asuransi. Angka resmi ikuti perhitungan pemberi pinjaman._`
  );
}

// ---------- !diskon ----------
async function diskon({ args, reply, cfg }) {
  const harga = num(args[0], true);
  const ds = args.slice(1).map((a) => num(a)).filter((x) => !isNaN(x));
  if (!(harga > 0) || !ds.length || ds.some((d) => d < 0 || d > 100) || ds.length > 3) {
    return reply(`🏷️ Format: ${cfg.prefix}diskon <harga> <persen> [persen2]\nContoh: ${cfg.prefix}diskon 250.000 30\n${cfg.prefix}diskon 250.000 30 10 (diskon bertingkat)`);
  }
  let cur = harga;
  const lines = [];
  for (const d of ds) {
    const cut = (cur * d) / 100;
    cur -= cut;
    lines.push(`Diskon ${fmt(d)}%: -${rp(cut)} → ${rp(cur)}`);
  }
  return reply(`🏷️ *HITUNG DISKON*\n\nHarga awal: ${rp(harga)}\n${lines.join('\n')}\n\n💰 Bayar: *${rp(cur)}*\n✅ Hemat: ${rp(harga - cur)} (${fmt(((harga - cur) / harga) * 100, 1)}%)`);
}

// ---------- !hitungmundur ----------
async function hitungmundur({ args, reply, cfg }) {
  const mt = (args[0] || '').match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}))?$/);
  if (!mt) return reply(`⏳ Format: ${cfg.prefix}hitungmundur <tgl-bln[-thn]> [nama acara]\nContoh: ${cfg.prefix}hitungmundur 25-12 Natal\n${cfg.prefix}hitungmundur 01-01-2027 Tahun Baru`);
  const [d, m] = [Number(mt[1]), Number(mt[2])];
  const now = new Date(Date.now() + WIB);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let y = mt[3] ? Number(mt[3]) : now.getUTCFullYear();
  let target = Date.UTC(y, m - 1, d);
  const chk = new Date(target);
  if (m < 1 || m > 12 || chk.getUTCDate() !== d) return reply('Tanggal tidak valid.');
  if (!mt[3] && target < today) target = Date.UTC(++y, m - 1, d);
  const diff = Math.round((target - today) / 86400000);
  const nama = args.slice(1).join(' ').trim().slice(0, 80) || 'hari H';
  const when = `${HARI[new Date(target).getUTCDay()]}, ${d} ${BULAN[m - 1]} ${y}`;
  const body = diff === 0 ? '🎉 *HARI INI!*' : diff > 0 ? `*${diff} hari lagi* (${Math.floor(diff / 7)} pekan ${diff % 7} hari)` : `sudah lewat *${-diff} hari* yang lalu`;
  return reply(`⏳ *HITUNG MUNDUR*\n\n${nama}\n${when}\n\n${body}`);
}

// ---------- !kalender ----------
async function kalender({ args, reply }) {
  const now = new Date(Date.now() + WIB);
  let m = now.getUTCMonth() + 1;
  let y = now.getUTCFullYear();
  if (args[0]) {
    const idx = BULAN.findIndex((b) => b.toLowerCase().startsWith(String(args[0]).toLowerCase().slice(0, 3)));
    const n = parseInt(args[0], 10);
    if (n >= 1 && n <= 12) m = n;
    else if (idx >= 0) m = idx + 1;
    else return reply('Format: !kalender [bulan] [tahun]\nContoh: !kalender 12 2026  atau  !kalender agustus');
  }
  if (args[1]) {
    y = parseInt(args[1], 10);
    if (!(y >= 1900 && y <= 2200)) return reply('Tahun tidak valid (1900–2200).');
  }
  const first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Senin = 0
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const isNow = y === now.getUTCFullYear() && m === now.getUTCMonth() + 1;
  let out = `${BULAN[m - 1].toUpperCase()} ${y}\nSn Sl Rb Km Jm Sb Mg\n`;
  let line = '   '.repeat(first);
  for (let d = 1; d <= days; d++) {
    line += pad(d) + (isNow && d === now.getUTCDate() ? '*' : ' ');
    if ((first + d) % 7 === 0) { out += line.trimEnd() + '\n'; line = ''; }
  }
  if (line.trim()) out += line.trimEnd() + '\n';
  return reply('📅 *KALENDER*\n```' + out.trimEnd() + '```' + (isNow ? `\n_Hari ini: ${HARI[now.getUTCDay()]}, ${now.getUTCDate()} ${BULAN[m - 1]} ${y} (ditandai tanda *)_` : ''));
}

// ---------- !base64 ----------
async function base64({ msg, args, reply, cfg }) {
  const mode = (args[0] || '').toLowerCase();
  const text = (args.slice(1).join(' ') || quotedText(msg)).slice(0, 3000);
  if (!/^(enc|encode|dec|decode|sandi|baca)$/.test(mode) || !text) {
    return reply(`🔡 Format:\n${cfg.prefix}base64 enc <teks>  → ubah ke base64\n${cfg.prefix}base64 dec <kode>  → baca kembali\n(bisa juga balas sebuah pesan)`);
  }
  if (/^(enc|encode|sandi)$/.test(mode)) return reply(`🔡 *BASE64*\n\n${Buffer.from(text, 'utf8').toString('base64')}`);
  const clean = text.replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean)) return reply('Itu bukan kode base64 yang valid.');
  const out = Buffer.from(clean.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  if (/�/.test(out)) return reply('Hasilnya bukan teks biasa (mungkin data biner).');
  return reply(`🔡 *HASIL BACA BASE64*\n\n${out}`);
}

// ---------- !gayateks ----------
const range = (up, lo, dig) => (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 65 && c <= 90 && up != null) return String.fromCodePoint(up + c - 65);
  if (c >= 97 && c <= 122 && lo != null) return String.fromCodePoint(lo + c - 97);
  if (c >= 48 && c <= 57 && dig != null) return String.fromCodePoint(dig + c - 48);
  return ch;
};
const circled = (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 65 && c <= 90) return String.fromCodePoint(0x24b6 + c - 65);
  if (c >= 97 && c <= 122) return String.fromCodePoint(0x24d0 + c - 97);
  if (c === 48) return '⓪';
  if (c >= 49 && c <= 57) return String.fromCodePoint(0x2460 + c - 49);
  return ch;
};
const italic = (ch) => (ch === 'h' ? 'ℎ' : range(0x1d434, 0x1d44e, null)(ch));
const SMALLCAPS = { a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ' };
const STYLES = [
  ['Tebal', range(0x1d400, 0x1d41a, 0x1d7ce)],
  ['Miring', italic],
  ['Tebal miring', range(0x1d468, 0x1d482, null)],
  ['Tulisan tangan', range(0x1d4d0, 0x1d4ea, null)],
  ['Gotik tebal', range(0x1d56c, 0x1d586, null)],
  ['Mesin ketik', range(0x1d670, 0x1d68a, 0x1d7f6)],
  ['Sans tebal', range(0x1d5d4, 0x1d5ee, 0x1d7ec)],
  ['Bulat', circled],
  ['Lebar', (ch) => (ch === ' ' ? '　' : range(0xff21, 0xff41, 0xff10)(ch))],
  ['Kapital kecil', (ch) => SMALLCAPS[ch.toLowerCase()] || ch],
];

async function gayateks({ msg, args, reply, cfg }) {
  const text = (args.join(' ') || quotedText(msg)).slice(0, 120);
  if (!text) return reply(`🔤 Format: ${cfg.prefix}gayateks <teks>\nContoh: ${cfg.prefix}gayateks Romabot Keren`);
  const lines = STYLES.map(([name, f]) => `*${name}*\n${Array.from(text).map(f).join('')}`);
  return reply(`🔤 *GAYA TEKS*\n\n${lines.join('\n\n')}\n\n_Salin gaya yang kamu suka. Cocok untuk nama, bio, atau status._`);
}

// ---------- !hitungkata ----------
async function hitungkata({ msg, args, reply, cfg }) {
  const text = (args.join(' ') || quotedText(msg)).trim();
  if (!text) return reply(`📏 Format: ${cfg.prefix}hitungkata <teks>  (atau balas sebuah pesan)`);
  const words = text.split(/\s+/).filter(Boolean).length;
  const chars = Array.from(text).length;
  const noSpace = Array.from(text.replace(/\s/g, '')).length;
  const sentences = (text.match(/[^.!?]+[.!?]*/g) || []).filter((s) => s.trim()).length;
  const sec = Math.max(1, Math.round((words / 200) * 60));
  return reply(`📏 *HITUNG KATA*\n\nKata: *${fmt(words, 0)}*\nHuruf (dengan spasi): ${fmt(chars, 0)}\nHuruf (tanpa spasi): ${fmt(noSpace, 0)}\nKalimat: ${sentences}\nWaktu baca: sekitar ${sec >= 60 ? Math.round(sec / 60) + ' menit' : sec + ' detik'}`);
}

// ---------- !singkat ----------
async function singkat({ args, reply, cfg }) {
  let url = (args[0] || '').trim();
  if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (!/^https?:\/\/[^\s.]+\.[^\s]{2,}$/i.test(url) || url.length > 2000) {
    return reply(`🔗 Format: ${cfg.prefix}singkat <link>\nContoh: ${cfg.prefix}singkat https://contoh.com/halaman/panjang`);
  }
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    const r = await fetch('https://is.gd/create.php?format=simple&url=' + encodeURIComponent(url), { signal: ctl.signal }).finally(() => clearTimeout(to));
    const t = (await r.text()).trim();
    if (!r.ok || !/^https?:\/\//.test(t)) throw new Error(t.slice(0, 80) || 'HTTP ' + r.status);
    return reply(`🔗 *LINK PENDEK*\n\n${t}\n\n_Asli: ${url.slice(0, 100)}${url.length > 100 ? '…' : ''}_`);
  } catch (e) {
    return reply('Gagal memendekkan link (' + (e && e.message ? e.message : e) + '). Coba lagi nanti.');
  }
}

const commands = { bmi, cicilan, diskon, hitungmundur, kalender, base64, gayateks, hitungkata, singkat };
commands.kredit = cicilan;
commands.countdown = hitungmundur;
commands.cal = kalender;
commands.b64 = base64;
commands.fontteks = gayateks;
commands.fancy = gayateks;
commands.wordcount = hitungkata;
commands.shortlink = singkat;
commands.pendekkan = singkat;

module.exports = { commands };
