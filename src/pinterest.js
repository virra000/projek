// !pin <kata kunci> (premium): cari foto di Pinterest, kirim beberapa hasil acak.
// !pin [1|7|30] sambil membalas pesan TANPA kata kunci tetap = sematkan pesan (sama dengan !pinpesan).
// Tanpa API key: memakai endpoint pencarian web Pinterest; cadangannya membaca link i.pinimg.com dari halaman pencarian.
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const DEFAULT_SEND = 1; // tanpa angka jumlah = kirim 1 foto
const lastUse = new Map();

async function fetchText(url, headers = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'id-ID,id;q=0.9,en;q=0.8', ...headers }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

// Cara 1: API pencarian yang dipakai situs Pinterest sendiri. `bookmark` = penanda halaman berikutnya.
async function viaResource(q, bookmark) {
  const options = { query: q, scope: 'pins', page_size: 50 };
  if (bookmark) options.bookmarks = [bookmark];
  const data = JSON.stringify({ options, context: {} });
  const url =
    'https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=' +
    encodeURIComponent('/search/pins/?q=' + q) +
    '&data=' + encodeURIComponent(data);
  const raw = await fetchText(url, { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest', 'x-pinterest-pws-handler': 'www/search/[scope].js' });
  const j = JSON.parse(raw);
  const rr = (j && j.resource_response) || {};
  const res = (rr.data && rr.data.results) || [];
  const pins = res
    .map((p) => {
      const im = p.images || {};
      const best = im.orig || im['736x'] || im['474x'];
      return best && best.url ? { url: best.url, title: (p.grid_title || p.title || '').trim(), id: p.id } : null;
    })
    .filter(Boolean);
  return { pins, bookmark: rr.bookmark || null };
}

// Cara 2: baca link gambar dari HTML halaman pencarian
async function viaHtml(q) {
  const html = await fetchText('https://id.pinterest.com/search/pins/?q=' + encodeURIComponent(q));
  const set = new Set();
  for (const m of html.matchAll(/https:\/\/i\.pinimg\.com\/(?:originals|736x|474x)\/[a-f0-9/]+\.(?:jpg|jpeg|png|webp)/gi)) {
    set.add(m[0].replace(/\/(474x|236x)\//, '/736x/'));
  }
  return [...set].map((url) => ({ url, title: '' }));
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function download(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://www.pinterest.com/' }, signal: ctl.signal });
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 2000 && b.length < 8 * 1024 * 1024 ? b : null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// ---------- Pilih foto: kata kunci sama -> foto selalu beda ----------
// Hasil pencarian per kata kunci disimpan sebagai "kolam" (beberapa halaman Pinterest). Setiap pencarian
// mengambil foto acak yang BELUM pernah dikirim untuk kata kunci itu. Kalau kolam hampir habis, halaman
// Pinterest berikutnya diambil; kalau semua sudah pernah terkirim, catatannya diulang dari awal.
const POOL_TTL = 3 * 60 * 60 * 1000;
const MAX_POOLS = 40;
const pools = new Map(); // kata kunci -> { pins, bookmark, done, seen:Set(url), at }
const keyOf = (q) => String(q).toLowerCase().replace(/\s+/g, ' ').trim();

async function fillPool(q, p, need) {
  let guard = 0;
  while (p.pins.filter((x) => !p.seen.has(x.url)).length < need && !p.done && guard++ < 3) {
    try {
      const r = await viaResource(q, p.bookmark);
      const have = new Set(p.pins.map((x) => x.url));
      for (const x of r.pins) if (!have.has(x.url)) p.pins.push(x);
      p.bookmark = r.bookmark;
      if (!r.pins.length || !r.bookmark || r.bookmark === '-end-') p.done = true;
    } catch (_) {
      break;
    }
  }
  if (!p.pins.length) {
    // cadangan: baca langsung dari halaman pencarian
    try {
      p.pins = await viaHtml(q);
    } catch (_) {}
    p.done = true;
  }
}

// Mengembalikan [{ buf, title }] (bisa kurang dari n kalau banyak gambar gagal diunduh)
async function pickPhotos(q, n) {
  const k = keyOf(q);
  let p = pools.get(k);
  if (!p || Date.now() - p.at > POOL_TTL) {
    p = { pins: [], bookmark: null, done: false, seen: new Set(), at: Date.now() };
    pools.set(k, p);
    while (pools.size > MAX_POOLS) pools.delete(pools.keys().next().value);
  }
  await fillPool(q, p, n * 3);
  if (!p.pins.length) return [];
  let fresh = p.pins.filter((x) => !p.seen.has(x.url));
  if (fresh.length < n) {
    // semua sudah pernah terkirim: ulangi catatan, tapi jangan kirim foto yang sama dua kali berturut-turut
    const last = p.last || new Set();
    p.seen = new Set(last);
    fresh = p.pins.filter((x) => !p.seen.has(x.url));
    if (fresh.length < n) fresh = p.pins.slice();
  }
  const out = [];
  const sentNow = new Set();
  for (const pin of shuffle(fresh)) {
    if (out.length >= n) break;
    p.seen.add(pin.url);
    const buf = await download(pin.url);
    if (!buf) continue;
    out.push({ buf, title: pin.title });
    sentNow.add(pin.url);
  }
  p.last = sentNow;
  return out;
}

function makePin(pinpesan) {
  return async (ctx) => {
    const { sock, msg, args, reply, cfg, isOwner } = ctx;
    const p = cfg.prefix;
    const m = msg.message || {};
    const hasQuote = !!((m.extendedTextMessage && m.extendedTextMessage.contextInfo) || {}).stanzaId;

    // Balas pesan + tanpa kata kunci (atau hanya angka hari) -> sematkan pesan seperti dulu
    if (pinpesan && hasQuote && (!args.length || (args.length === 1 && /^\d+$/.test(args[0])))) return pinpesan(ctx);

    // Jumlah foto opsional di akhir: !pin kucing lucu 3
    let n = DEFAULT_SEND;
    const a = args.slice();
    if (a.length > 1 && /^\d{1,2}$/.test(a[a.length - 1])) n = Math.min(10, Math.max(1, parseInt(a.pop(), 10)));
    const q = a.join(' ').trim().slice(0, 100);
    if (!q) {
      return reply(
        `📌 *Cari foto Pinterest* (premium)\n${p}pin <kata kunci> [jumlah 1-10]\nContoh: ${p}pin wallpaper anime (1 foto)\n${p}pin outfit hijab 3 (3 foto)\n\n` +
          `Sematkan pesan: balas pesannya dengan ${p}pinpesan`
      );
    }
    // Fitur premium (owner, co-owner, bot selalu boleh). Dicek di sini, bukan lewat addGated,
    // supaya admin non-premium tetap bisa memakai !pin untuk menyematkan pesan.
    const premium = require('./premium');
    if (!isOwner && !premium.isPremium(msg)) return reply(premium.deniedText(cfg));
    const who = String(msg.key.participant || msg.key.remoteJid);
    if (!isOwner && Date.now() - (lastUse.get(who) || 0) < 15000) return reply('Tunggu 15 detik sebelum mencari lagi.');
    lastUse.set(who, Date.now());

    await reply(`🔎 Mencari \"${q}\" di Pinterest...`);
    const photos = await pickPhotos(q, n);
    if (!photos.length) return reply('Tidak ada hasil, atau Pinterest sedang memblokir pencarian. Coba kata kunci lain atau ulangi nanti.');
    for (const [i, ph] of photos.entries()) {
      const cap = `📌 ${q}${n > 1 ? ` (${i + 1}/${photos.length})` : ''}${ph.title ? '\n' + ph.title.slice(0, 150) : ''}`;
      await sock.sendMessage(msg.key.remoteJid, { image: ph.buf, caption: cap }, i === 0 ? { quoted: msg } : {});
    }
  };
}

module.exports = { makePin, pickPhotos };
