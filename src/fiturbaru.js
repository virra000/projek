// Fitur tambahan v22:
//   cekresi <kurir> <nomor>  - lacak paket (API BinderByte; key diisi owner lewat !setresikey)
//   setresikey <key>         - (owner) simpan API key BinderByte
//   kurir                    - daftar kode kurir
//   cekip <ip/domain>        - info lokasi IP (ipwho.is, gratis tanpa key)
//   koreksi / parafrase / jelasin5 - olah teks pakai Chat AI (balas pesan atau tulis teksnya)
const settings = require('./settings');
const ai = require('./ai');

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctl.signal });
    const raw = await r.text();
    let j = null;
    try {
      j = JSON.parse(raw);
    } catch (_) {}
    return { status: r.status, ok: r.ok, json: j };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('layanan terlalu lama menjawab');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};


// ---------- Cek resi ----------
// Kode kurir BinderByte + nama lain yang sering diketik orang
const KURIR = {
  jne: 'JNE', pos: 'POS Indonesia', jnt: 'J&T Express', jnt_cargo: 'J&T Cargo', sicepat: 'SiCepat',
  tiki: 'TIKI', anteraja: 'AnterAja', wahana: 'Wahana', ninja: 'Ninja Xpress', lion: 'Lion Parcel',
  pcp: 'PCP Express', jet: 'JET Express', rex: 'REX', first: 'First Logistics', ide: 'ID Express',
  spx: 'Shopee Express', kgx: 'KGXpress', sap: 'SAP Express', jxe: 'JX Express', rpx: 'RPX',
  lex: 'Lazada Express', indah_cargo: 'Indah Cargo', dakota: 'Dakota Cargo',
};
const ALIAS = {
  jt: 'jnt', 'j&t': 'jnt', jntexpress: 'jnt', jtcargo: 'jnt_cargo', jntcargo: 'jnt_cargo',
  posindonesia: 'pos', posind: 'pos', shopee: 'spx', shopeeexpress: 'spx', spxid: 'spx',
  idexpress: 'ide', idx: 'ide', ninjaxpress: 'ninja', lionparcel: 'lion', lazada: 'lex', lel: 'lex',
  indahcargo: 'indah_cargo', dakotacargo: 'dakota', anter: 'anteraja', cepat: 'sicepat',
};
function kodeKurir(s) {
  const k = String(s || '').toLowerCase().replace(/[\s.-]/g, '');
  if (KURIR[k]) return k;
  return ALIAS[k] || null;
}
function resiKey() {
  return String(settings.get('resiKey', '') || process.env.BOT_RESI_KEY || '').trim();
}

const kurir = async ({ reply, cfg }) =>
  reply(
    `*Kode kurir untuk ${cfg.prefix}cekresi*\n` +
      Object.entries(KURIR).map(([k, v]) => `- ${k} = ${v}`).join('\n') +
      `\n\nContoh: ${cfg.prefix}cekresi jne 1234567890`
  );

const cekresi = safe(async ({ args, reply, cfg, isOwner, sock, msg }) => {
  const p = cfg.prefix;
  if (args.length < 2) {
    return reply(`*Lacak paket*\n${p}cekresi <kurir> <nomor resi>\nContoh: ${p}cekresi jnt JP1234567890\nDaftar kurir: ${p}kurir`);
  }
  const code = kodeKurir(args[0]);
  if (!code) return reply(`Kurir "${args[0]}" tidak dikenal. Lihat daftarnya dengan ${p}kurir`);
  const awb = args.slice(1).join('').replace(/[^A-Za-z0-9]/g, '');
  if (awb.length < 6 || awb.length > 40) return reply('Nomor resi tidak valid.');
  const key = resiKey();
  if (!key) {
    return reply(
      isOwner
        ? `API key cek resi belum diisi.\n1. Daftar gratis di binderbyte.com\n2. Salin API key dari dashboard\n3. Kirim ${p}setresikey <apikey> (sebaiknya di chat pribadi bot)`
        : 'Fitur cek resi belum diatur oleh owner.'
    );
  }
  await sock.sendPresenceUpdate('composing', msg.key.remoteJid).catch(() => {});
  const url = `https://api.binderbyte.com/v1/track?api_key=${encodeURIComponent(key)}&courier=${code}&awb=${encodeURIComponent(awb)}`;
  const res = await getJson(url);
  const j = res.json || {};
  if (!res.ok || Number(j.status) !== 200 || !j.data) {
    const why = String(j.message || `HTTP ${res.status}`).split(key).join('***');
    if (res.status === 401 || /api.?key/i.test(why)) return reply('API key cek resi salah atau kuotanya habis. Owner bisa cek di dashboard BinderByte.');
    return reply(`Resi tidak ditemukan (${why}).\nPastikan kurir dan nomornya benar.`);
  }
  const s = j.data.summary || {};
  const d = j.data.detail || {};
  const hist = Array.isArray(j.data.history) ? j.data.history : [];
  let out =
    `📦 *Lacak Paket*\n` +
    `Kurir: ${s.courier || KURIR[code]}${s.service ? ' (' + s.service + ')' : ''}\n` +
    `Resi: ${s.awb || awb}\n` +
    `Status: *${s.status || '-'}*\n` +
    (s.date ? `Update: ${s.date}\n` : '') +
    (d.origin || d.destination ? `Rute: ${d.origin || '?'} ➜ ${d.destination || '?'}\n` : '') +
    (d.receiver ? `Penerima: ${d.receiver}\n` : '');
  if (hist.length) {
    out += `\n*Riwayat (terbaru di atas):*\n`;
    out += hist
      .slice(0, 12)
      .map((h) => `• ${h.date || ''}\n  ${String(h.desc || '').trim()}${h.location ? ' (' + h.location + ')' : ''}`)
      .join('\n');
    if (hist.length > 12) out += `\n…dan ${hist.length - 12} riwayat lama lainnya`;
  }
  return reply(out.trim());
});

const setresikey = async ({ args, reply, isOwner, cfg }) => {
  if (!isOwner) return reply('Perintah ini khusus owner.');
  const k = (args[0] || '').trim();
  if (!k) {
    const cur = resiKey();
    return reply(`API key cek resi: ${cur ? '***' + cur.slice(-4) : '(belum diisi)'}\nIsi: ${cfg.prefix}setresikey <apikey>\nHapus: ${cfg.prefix}setresikey hapus`);
  }
  if (/^(hapus|reset|off)$/i.test(k)) {
    settings.set('resiKey', '');
    return reply('API key cek resi dihapus.');
  }
  settings.set('resiKey', k);
  return reply('API key cek resi tersimpan. Coba dengan ' + cfg.prefix + 'cekresi <kurir> <nomor>. Sebaiknya hapus pesan berisi key tadi.');
};

// ---------- Cek IP ----------
const cekip = safe(async ({ args, reply, cfg }) => {
  const q = (args[0] || '').replace(/^https?:\/\//i, '').split('/')[0];
  if (!q) return reply(`Format: ${cfg.prefix}cekip <alamat IP atau domain>\nContoh: ${cfg.prefix}cekip 8.8.8.8`);
  const { json: j } = await getJson('https://ipwho.is/' + encodeURIComponent(q));
  if (!j || j.success === false) return reply('IP/domain tidak ditemukan' + (j && j.message ? ` (${j.message})` : '') + '.');
  const c = j.connection || {};
  return reply(
    `🌐 *Info IP*\nIP: ${j.ip}\nTipe: ${j.type || '-'}\nNegara: ${j.country || '-'} ${j.flag && j.flag.emoji ? j.flag.emoji : ''}\n` +
      `Wilayah: ${[j.city, j.region].filter(Boolean).join(', ') || '-'}\nISP: ${c.isp || c.org || '-'}\n` +
      `Zona waktu: ${(j.timezone && j.timezone.id) || '-'}\n\n_Lokasi IP hanya perkiraan kasar, bukan alamat orang._`
  );
});


// ---------- Screenshot web (image.thum.io, gratis tanpa key) ----------
const ssweb = safe(async ({ args, reply, cfg, sock, msg }) => {
  let u = (args[0] || '').trim();
  if (!u) return reply(`Format: ${cfg.prefix}ssweb <link>\nContoh: ${cfg.prefix}ssweb google.com`);
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const h = new URL(u).hostname;
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return reply('Alamat itu tidak bisa di-screenshot.');
  } catch (_) {
    return reply('Link tidak valid.');
  }
  await reply('Sebentar, lagi ambil screenshot...');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 40000);
  let buf;
  try {
    const r = await fetch('https://image.thum.io/get/width/1280/crop/900/noanimate/' + u, { headers: { 'user-agent': UA }, signal: ctl.signal });
    if (!r.ok) throw new Error('layanan screenshot membalas HTTP ' + r.status);
    buf = Buffer.from(await r.arrayBuffer());
  } catch (e) {
    throw new Error(e && e.name === 'AbortError' ? 'halaman terlalu lama dibuka' : (e && e.message) || e);
  } finally {
    clearTimeout(timer);
  }
  if (!buf || buf.length < 1000) return reply('Gagal mengambil screenshot, coba lagi nanti.');
  return sock.sendMessage(msg.key.remoteJid, { image: buf, caption: `📸 ${u}` }, { quoted: msg });
});

// ---------- Hari libur nasional (date.nager.at) ----------
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const libur = safe(async ({ args, reply }) => {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  const y = parseInt(args[0], 10) || now.getUTCFullYear();
  if (y < 2000 || y > 2100) return reply('Tahun tidak valid.');
  const { json: j } = await getJson(`https://date.nager.at/api/v3/PublicHolidays/${y}/ID`);
  if (!Array.isArray(j) || !j.length) return reply('Data hari libur tahun itu belum tersedia.');
  const today = now.toISOString().slice(0, 10);
  const lines = j.map((h) => {
    const [, m, d] = h.date.split('-');
    const lewat = h.date < today;
    return `${lewat ? '~' : ''}${+d} ${BULAN[+m - 1]} - ${h.localName || h.name}${lewat ? '~' : ''}`;
  });
  const next = j.find((h) => h.date >= today);
  let extra = '';
  if (next) {
    const days = Math.round((Date.parse(next.date) - Date.parse(today)) / 86400000);
    extra = `\n\n⏳ Berikutnya: *${next.localName || next.name}* ${days === 0 ? 'hari ini!' : `${days} hari lagi`}`;
  }
  return reply(`🗓️ *Hari libur nasional ${y}*\n${lines.join('\n')}${extra}\n\n_Cuti bersama bisa berbeda, cek SKB pemerintah._`);
});

// ---------- Cek domain (RDAP, gratis) ----------
const cekdomain = safe(async ({ args, reply, cfg }) => {
  const d = (args[0] || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return reply(`Format: ${cfg.prefix}cekdomain <domain>\nContoh: ${cfg.prefix}cekdomain tokopedia.com`);
  const { status, json: j } = await getJson('https://rdap.org/domain/' + d);
  if (status === 404) return reply(`🟢 Domain *${d}* sepertinya BELUM terdaftar (bisa jadi masih tersedia).`);
  if (!j || !j.ldhName) return reply('Data domain ini tidak tersedia (ekstensi domainnya mungkin tidak mendukung RDAP).');
  const ev = (a) => ((j.events || []).find((e) => e.eventAction === a) || {}).eventDate;
  const reg = (j.entities || []).find((e) => (e.roles || []).includes('registrar'));
  const regName = reg && reg.vcardArray && ((reg.vcardArray[1] || []).find((v) => v[0] === 'fn') || [])[3];
  return reply(
    `🔎 *${j.ldhName.toLowerCase()}* sudah terdaftar\n` +
      (regName ? `Registrar: ${regName}\n` : '') +
      (ev('registration') ? `Dibuat: ${ev('registration').slice(0, 10)}\n` : '') +
      (ev('expiration') ? `Kedaluwarsa: ${ev('expiration').slice(0, 10)}\n` : '') +
      (j.status && j.status.length ? `Status: ${j.status.slice(0, 3).join(', ')}\n` : '') +
      ((j.nameservers || []).length ? `Nameserver: ${j.nameservers.map((n) => n.ldhName.toLowerCase()).slice(0, 4).join(', ')}` : '')
  );
});


// Terjemah gratis (endpoint Google Translate yang juga dipakai !terjemah). Dipotong per ±1500 karakter.
async function tr(text, tl, sl = 'auto') {
  const parts = [];
  let rest = String(text || '');
  while (rest.length) {
    let cut = rest.length > 1500 ? rest.lastIndexOf('\n', 1500) : rest.length;
    if (cut < 500) cut = Math.min(1500, rest.length);
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  const out = [];
  for (const p of parts) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(p)}`,
        { signal: ctl.signal }
      );
      const j = await r.json();
      out.push((j[0] || []).map((x) => x[0]).join(''));
    } catch (_) {
      out.push(p); // gagal: biarkan teks asli
    } finally {
      clearTimeout(to);
    }
  }
  return out.join('');
}

// ---------- Resep (TheMealDB, gratis; diterjemahkan ke Indonesia) ----------
const resep = safe(async ({ args, reply, cfg, sock, msg }) => {
  const q = args.join(' ').trim();
  let m = null;
  if (q) {
    // Cari pakai nama asli dulu (mis. "rendang"), kalau tidak ada coba versi Inggrisnya
    for (const term of [q, await tr(q, 'en', 'id')]) {
      const { json: j } = await getJson('https://www.themealdb.com/api/json/v1/1/search.php?s=' + encodeURIComponent(term.trim()));
      m = j && j.meals && j.meals[0];
      if (m) break;
    }
  } else {
    const { json: j } = await getJson('https://www.themealdb.com/api/json/v1/1/random.php');
    m = j && j.meals && j.meals[0];
  }
  if (!m) return reply(`Resep "${q}" tidak ketemu. Coba nama masakan lain, atau ketik ${cfg.prefix}resep saja untuk resep acak.`);
  const bahan = [];
  for (let i = 1; i <= 20; i++) {
    const b = (m['strIngredient' + i] || '').trim();
    if (b) bahan.push(`- ${b}${m['strMeasure' + i] && m['strMeasure' + i].trim() ? ' (' + m['strMeasure' + i].trim() + ')' : ''}`);
  }
  await sock.sendPresenceUpdate('composing', msg.key.remoteJid).catch(() => {});
  // Terjemahkan sekaligus dengan penanda supaya bagian-bagiannya bisa dipisah lagi
  const SEP = '\n@@@\n';
  const src = [m.strMeal, bahan.join('\n'), String(m.strInstructions || '').trim().slice(0, 3000), `${m.strArea || '-'} | ${m.strCategory || '-'}`].join(SEP);
  const id = (await tr(src, 'id', 'en')).split(/\n?\s*@@@\s*\n?/);
  const nama = (id[0] || m.strMeal).trim();
  const bahanId = (id[1] || bahan.join('\n')).trim();
  const cara = (id[2] || m.strInstructions || '').trim();
  const [asal, jenis] = (id[3] || `${m.strArea || '-'} | ${m.strCategory || '-'}`).split('|').map((x) => x.trim());
  const text =
    `🍳 *${nama}*${nama.toLowerCase() !== m.strMeal.toLowerCase() ? ` (${m.strMeal})` : ''}\n` +
    `Asal: ${asal || '-'} • Jenis: ${jenis || '-'}\n\n*Bahan:*\n${bahanId}\n\n*Cara memasak:*\n${cara}` +
    (m.strYoutube ? `\n\n▶️ Video: ${m.strYoutube}` : '');
  if (m.strMealThumb) {
    try {
      const r = await fetch(m.strMealThumb);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 1000 && text.length < 1000) return sock.sendMessage(msg.key.remoteJid, { image: buf, caption: text }, { quoted: msg });
      if (buf.length > 1000) await sock.sendMessage(msg.key.remoteJid, { image: buf, caption: `🍳 ${nama}` }, { quoted: msg });
    } catch (_) {}
  }
  const parts = ai.split(text);
  await reply(parts[0]);
  for (const extra of parts.slice(1)) await sock.sendMessage(msg.key.remoteJid, { text: extra });
});

// ---------- Olah teks pakai AI ----------
function quoted(msg) {
  const m = msg.message || {};
  const ci =
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo) ||
    (m.imageMessage && m.imageMessage.contextInfo) ||
    (m.videoMessage && m.videoMessage.contextInfo) ||
    {};
  const q = ci.quotedMessage || {};
  return (
    q.conversation ||
    (q.extendedTextMessage && q.extendedTextMessage.text) ||
    (q.imageMessage && q.imageMessage.caption) ||
    (q.videoMessage && q.videoMessage.caption) ||
    ''
  );
}
const lastAi = new Map();
function aiText(name, instruction, title) {
  return async ({ msg, args, reply, cfg, isOwner, sock }) => {
    const c = ai.load();
    if (!c.enabled || !c.apiKey) return reply('Fitur ini butuh Chat AI, tapi belum diatur oleh owner.');
    const text = (args.join(' ').trim() || quoted(msg).trim()).slice(0, 4000);
    if (!text) return reply(`Tulis teksnya setelah ${cfg.prefix}${name}, atau balas sebuah pesan dengan ${cfg.prefix}${name}.`);
    const who = String(msg.key.participant || msg.key.remoteJid || '');
    if (!isOwner && Date.now() - (lastAi.get(who) || 0) < 8000) return reply('Tunggu sebentar sebelum memakai fitur AI lagi.');
    lastAi.set(who, Date.now());
    try {
      await sock.sendPresenceUpdate('composing', msg.key.remoteJid).catch(() => {});
      const ans = await ai.ask(c, [{ role: 'user', content: `${instruction}\n\n"""\n${text}\n"""` }]);
      if (!ans) return reply('AI tidak memberi jawaban. Coba lagi.');
      const parts = ai.split(`${title}\n\n${ans}`);
      await reply(parts[0]);
      for (const extra of parts.slice(1)) await sock.sendMessage(msg.key.remoteJid, { text: extra });
    } catch (e) {
      return reply('Gagal: ' + ai.scrub((e && e.message) || e, c.apiKey));
    }
  };
}

const commands = {
  ssweb,
  libur,
  cekdomain,
  resep,
  bikincaption: aiText(
    'bikincaption',
    'Buat 3 pilihan caption media sosial (Instagram/TikTok) yang menarik untuk topik/teks berikut, bahasa Indonesia gaul tapi sopan, masing-masing dengan 3-5 hashtag relevan. Beri nomor 1-3.',
    '✨ *Ide caption*'
  ),
  saranbalas: aiText(
    'saranbalas',
    'Ini pesan yang saya terima. Beri 3 pilihan balasan singkat dalam bahasa yang sama: 1) santai, 2) sopan/formal, 3) lucu. Beri label tiap pilihan.',
    '💬 *Saran balasan*'
  ),
  suratizin: aiText(
    'suratizin',
    'Buatkan surat izin tidak masuk (sekolah/kerja, sesuaikan dengan konteks) dalam bahasa Indonesia yang sopan dan rapi berdasarkan keterangan berikut. Pakai placeholder [Nama], [Tanggal], dst. untuk data yang tidak disebutkan. Tanpa markdown heading.',
    '📄 *Surat izin*'
  ),
  artikata: aiText(
    'artikata',
    'Jelaskan arti kata/istilah berikut dalam bahasa Indonesia: arti singkat, jenis kata, 2 contoh kalimat, dan sinonim jika ada. Kalau kata gaul/singkatan, jelaskan juga asal-usulnya singkat.',
    '📖 *Arti kata*'
  ),
  puisi: aiText(
    'puisi',
    'Tulis puisi pendek orisinal (4-12 baris) dalam bahasa Indonesia tentang topik berikut. Kirim puisinya saja dengan judul.',
    '🖋️ *Puisi*'
  ),
  cekresi,
  setresikey,
  kurir,
  cekip,
  koreksi: aiText(
    'koreksi',
    'Perbaiki ejaan, tanda baca, dan tata bahasa teks berikut tanpa mengubah maknanya. Kirim hasil perbaikannya saja, lalu di bawahnya 1-3 poin singkat apa yang diperbaiki.',
    '✍️ *Hasil koreksi*'
  ),
  parafrase: aiText(
    'parafrase',
    'Tulis ulang teks berikut dengan kata-kata berbeda tapi makna sama, dalam bahasa yang sama dengan teksnya. Kirim hasilnya saja.',
    '🔁 *Parafrase*'
  ),
  jelasin5: aiText(
    'jelasin5',
    'Jelaskan isi teks/topik berikut seolah ke anak umur 10 tahun: bahasa Indonesia sederhana, contoh sehari-hari, maksimal 6 kalimat.',
    '🧒 *Penjelasan simpel*'
  ),
};
// !statusbot: ringkasan kesehatan bot (respon, uptime, memori, jumlah perintah)
commands.statusbot = async ({ msg, reply }) => {
  const os = require('os');
  const t = msg.messageTimestamp;
  const n = Number(t && typeof t.toNumber === 'function' ? t.toNumber() : t);
  const ms = n ? Math.max(0, Date.now() - n * 1000) : null;
  const up = Math.floor(process.uptime());
  const d = Math.floor(up / 86400), h = Math.floor((up % 86400) / 3600), m = Math.floor((up % 3600) / 60);
  const mem = process.memoryUsage();
  const mb = (x) => (x / 1048576).toFixed(0) + ' MB';
  let total = 0;
  try { total = Object.keys(require('./handler').commands).length; } catch (_) {}
  return reply(
    '*📊 Status Bot*\n' +
      (ms !== null ? `⚡ Respon: ${ms} ms\n` : '') +
      `⏱️ Aktif: ${d ? d + ' hari ' : ''}${h} jam ${m} menit\n` +
      `🧠 Memori bot: ${mb(mem.rss)}\n` +
      `📱 RAM perangkat bebas: ${mb(os.freemem())} dari ${mb(os.totalmem())}\n` +
      (total ? `🧩 Jumlah perintah: ${total}\n` : '') +
      `🟢 Node ${process.version}`
  );
};
commands.botstatus = commands.statusbot;
commands.resi = cekresi;
commands.lacak = cekresi;
commands.cekpaket = cekresi;
commands.listkurir = kurir;
commands.ipinfo = cekip;
commands.ss = ssweb;
commands.harilibur = libur;
commands.whois = cekdomain;
commands.masak = resep;
commands.arti = commands.artikata;
commands.balasin = commands.saranbalas;
commands.grammar = commands.koreksi;
commands.rewrite = commands.parafrase;
commands.eli5 = commands.jelasin5;

module.exports = { commands, kodeKurir };
