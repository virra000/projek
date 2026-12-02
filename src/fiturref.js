// Fitur tambahan dari menu referensi (tahap 1: Tools + Search & Anime):
//   qr <teks>                    - buat kode QR
//   tts [kode bahasa] <teks>     - teks jadi suara (Google TTS, cadangan StreamElements untuk Inggris)
//   tourl                        - kirim/balas foto, video, audio, dokumen -> link (catbox, cadangan uguu & 0x0)
//   waifu / husbu                - gambar anime acak (waifu.pics / nekos.best, ada cadangan)
//   quotesanime                  - kutipan anime acak
//   randomanime                  - info anime acak (Jikan / MyAnimeList)
//   gimage <kata> [jumlah]       - cari foto lewat Pinterest (kata kunci sama -> foto beda terus), cadangan Bing/DuckDuckGo
//   ehex / dhex                  - teks <-> hex   (ebase64 / dbase64 = alias !base64 enc / dec)
//   readmore <teks1> | <teks2>   - pesan dengan "Baca selengkapnya"
//   toviewonce                   - balas foto/video -> dikirim ulang sebagai sekali lihat
//   ipchecker                    - alias !cekip
// Semua yang memakai layanan pihak ketiga dicoba berurutan dengan cadangan, tapi tetap bisa berhenti kalau layanannya berubah.
const media = require('./media');
const berguna2 = require('./berguna2');
const fiturbaru = require('./fiturbaru');
const pinterest = require('./pinterest');

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const MAX_BYTES = 50 * 1024 * 1024;

const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};

async function http(url, opts = {}, timeout = 20000) {
  return fetch(url, { ...opts, headers: { 'user-agent': UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
}
async function getJson(url, timeout) {
  const r = await http(url, { headers: { accept: 'application/json' } }, timeout);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function getBuf(url, headers) {
  const r = await http(url, { headers: headers || {} }, 40000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('file terlalu besar');
  return buf;
}
// Coba beberapa sumber berurutan; kembalikan hasil pertama yang berhasil
async function firstOf(list, what) {
  const errs = [];
  for (const [name, fn] of list) {
    try {
      const r = await fn();
      if (r) return r;
    } catch (e) {
      errs.push(name + ': ' + String((e && e.message) || e).slice(0, 40));
    }
  }
  throw new Error(`${what} gagal di semua layanan (${errs.slice(0, 3).join('; ')}). Coba lagi nanti.`);
}

function quotedText(msg) {
  const m = msg.message || {};
  const ci = (m.extendedTextMessage && m.extendedTextMessage.contextInfo) || {};
  const q = ci.quotedMessage || {};
  return q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '';
}
const textOf = (ctx) => ctx.args.join(' ').trim() || quotedText(ctx.msg).trim();

// ---------- qr ----------
const qr = safe(async (ctx) => {
  const t = textOf(ctx);
  if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}qr <teks atau link>  (atau balas sebuah pesan)`);
  if (t.length > 900) return ctx.reply('Teksnya terlalu panjang untuk QR (maks 900 huruf).');
  const q = encodeURIComponent(t);
  const buf = await firstOf(
    [
      ['qrserver', () => getBuf(`https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=10&data=${q}`)],
      ['quickchart', () => getBuf(`https://quickchart.io/qr?size=600&margin=2&text=${q}`)],
    ],
    'Membuat QR'
  );
  await ctx.sock.sendMessage(ctx.msg.key.remoteJid, { image: buf, caption: '✅ Kode QR siap.' }, { quoted: ctx.msg });
});

// ---------- tts ----------
const LANGS = { id: 'Indonesia', en: 'Inggris', ja: 'Jepang', ko: 'Korea', ar: 'Arab', zh: 'Mandarin', es: 'Spanyol', fr: 'Prancis', de: 'Jerman', pt: 'Portugis', ru: 'Rusia', hi: 'Hindi', th: 'Thailand', ms: 'Melayu', jv: 'Jawa', su: 'Sunda', tr: 'Turki', it: 'Italia', nl: 'Belanda' };
function chunk(text, max = 180) {
  const out = [];
  let cur = '';
  for (const w of text.replace(/\s+/g, ' ').split(' ')) {
    if ((cur + ' ' + w).trim().length > max) {
      if (cur) out.push(cur);
      cur = w.slice(0, max);
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  return out;
}
const tts = safe(async (ctx) => {
  let args = ctx.args.slice();
  let lang = 'id';
  if (args[0] && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(args[0]) && (LANGS[args[0].toLowerCase()] || args[0].includes('-')) && (args.length > 1 || quotedText(ctx.msg))) lang = args.shift().toLowerCase();
  const t = args.join(' ').trim() || quotedText(ctx.msg).trim();
  if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}tts <teks>  (bahasa lain: ${ctx.cfg.prefix}tts en hello)\nKode bahasa: ${Object.keys(LANGS).join(', ')}`);
  if (t.length > 600) return ctx.reply('Teksnya terlalu panjang (maks 600 huruf).');
  const parts = chunk(t);
  const bufs = [];
  for (const [i, p] of parts.entries()) {
    const q = encodeURIComponent(p);
    const list = [
      ['google', () => getBuf(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${q}`, { referer: 'https://translate.google.com/' })],
      ['google2', () => getBuf(`https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${lang}&q=${q}`)],
    ];
    if (lang === 'en') list.push(['streamelements', () => getBuf(`https://api.streamelements.com/kappa/v2/speech?voice=Brian&text=${q}`)]);
    bufs.push(await firstOf(list, `Membuat suara (bagian ${i + 1})`));
  }
  await ctx.sock.sendMessage(ctx.msg.key.remoteJid, { audio: Buffer.concat(bufs), mimetype: 'audio/mpeg' }, { quoted: ctx.msg });
});

// ---------- tourl ----------
const KINDS = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];
const EXT = { imageMessage: 'jpg', videoMessage: 'mp4', audioMessage: 'mp3', documentMessage: 'bin', stickerMessage: 'webp' };
function findAny(msg) {
  for (const k of KINDS) {
    const t = media.findKind(msg, k);
    if (t) return { target: t, kind: k };
  }
  return null;
}
async function uploadFile(buf, name, mime) {
  const form = () => {
    const f = new FormData();
    f.append('reqtype', 'fileupload');
    f.append('fileToUpload', new Blob([buf], { type: mime }), name);
    return f;
  };
  const form2 = (field) => {
    const f = new FormData();
    f.append(field, new Blob([buf], { type: mime }), name);
    return f;
  };
  return firstOf(
    [
      ['catbox', async () => {
        const r = await http('https://catbox.moe/user/api.php', { method: 'POST', body: form() }, 60000);
        const t = (await r.text()).trim();
        if (!/^https?:\/\//.test(t)) throw new Error(t.slice(0, 40) || 'HTTP ' + r.status);
        return t;
      }],
      ['uguu', async () => {
        const r = await http('https://uguu.se/upload', { method: 'POST', body: form2('files[]') }, 60000);
        const j = await r.json();
        const u = j && j.files && j.files[0] && j.files[0].url;
        if (!u) throw new Error('tanpa link');
        return u;
      }],
      ['0x0', async () => {
        const r = await http('https://0x0.st', { method: 'POST', body: form2('file') }, 60000);
        const t = (await r.text()).trim();
        if (!/^https?:\/\//.test(t)) throw new Error(t.slice(0, 40) || 'HTTP ' + r.status);
        return t;
      }],
    ],
    'Upload'
  );
}
const tourl = safe(async (ctx) => {
  const f = findAny(ctx.msg);
  if (!f) return ctx.reply(`Kirim atau BALAS foto / video / audio / dokumen dengan ${ctx.cfg.prefix}tourl untuk dijadikan link.`);
  const buf = await media.download(ctx.sock, f.target);
  if (buf.length > 40 * 1024 * 1024) return ctx.reply('File terlalu besar (maks 40 MB).');
  const content = f.target.message && f.target.message[f.kind];
  const mime = (content && content.mimetype) || 'application/octet-stream';
  const name = (content && content.fileName) || `romabot-${Date.now()}.${EXT[f.kind]}`;
  const url = await uploadFile(buf, name, mime);
  await ctx.reply(`🔗 *Link file*\n${url}\n\n_Link dari layanan pihak ketiga, bisa kedaluwarsa._`);
});

// ---------- Anime ----------
async function sendImg(ctx, url, caption) {
  const buf = await getBuf(url);
  await ctx.sock.sendMessage(ctx.msg.key.remoteJid, { image: buf, caption }, { quoted: ctx.msg });
}
const waifu = safe(async (ctx) => {
  const url = await firstOf(
    [
      ['waifu.pics', async () => (await getJson('https://api.waifu.pics/sfw/waifu')).url],
      ['nekos.best', async () => (await getJson('https://nekos.best/api/v2/waifu')).results[0].url],
    ],
    'Waifu'
  );
  await sendImg(ctx, url, '💖 Waifu acak');
});
const husbu = safe(async (ctx) => {
  const url = await firstOf(
    [
      ['nekos.best', async () => (await getJson('https://nekos.best/api/v2/husbando')).results[0].url],
      ['waifu.im', async () => (await getJson('https://api.waifu.im/search?included_tags=maid&is_nsfw=false&gif=false')).images[0].url],
    ],
    'Husbu'
  );
  await sendImg(ctx, url, '💙 Husbu acak');
});
const quotesanime = safe(async (ctx) => {
  const q = await firstOf(
    [
      ['animechan', async () => {
        const j = await getJson('https://api.animechan.io/v1/quotes/random');
        const d = j.data || j;
        return { text: d.content || d.quote, who: d.character && (d.character.name || d.character), anime: d.anime && (d.anime.name || d.anime) };
      }],
      ['animechan2', async () => {
        const d = await getJson('https://animechan.vercel.app/api/random');
        return { text: d.quote, who: d.character, anime: d.anime };
      }],
    ],
    'Kutipan anime'
  );
  if (!q.text) throw new Error('kutipan kosong');
  await ctx.reply(`💬 *"${q.text}"*\n\n— ${q.who || '?'}${q.anime ? ' (' + q.anime + ')' : ''}`);
});
const randomanime = safe(async (ctx) => {
  const a = await firstOf([['jikan', async () => (await getJson('https://api.jikan.moe/v4/random/anime', 25000)).data]], 'Anime acak');
  const img = a.images && a.images.jpg && a.images.jpg.large_image_url;
  const syn = String(a.synopsis || 'Belum ada sinopsis.').replace(/\s+/g, ' ');
  const text =
    `🎌 *${a.title}*${a.title_japanese ? ' (' + a.title_japanese + ')' : ''}\n` +
    `Tipe: ${a.type || '-'} · Episode: ${a.episodes || '?'} · Skor: ${a.score || '-'}\n` +
    `Tayang: ${(a.aired && a.aired.string) || '-'}\n` +
    `Genre: ${(a.genres || []).map((g) => g.name).join(', ') || '-'}\n\n` +
    (syn.length > 600 ? syn.slice(0, 600) + '…' : syn) +
    (a.url ? `\n\n${a.url}` : '');
  if (img) {
    try {
      const buf = await getBuf(img);
      return void (await ctx.sock.sendMessage(ctx.msg.key.remoteJid, { image: buf, caption: text }, { quoted: ctx.msg }));
    } catch (_) {}
  }
  await ctx.reply(text);
});

// ---------- gimage ----------
async function bingImages(q) {
  const r = await http(`https://www.bing.com/images/search?q=${encodeURIComponent(q)}&form=HDRSC3&first=1&safeSearch=Moderate`, { headers: { 'accept-language': 'id,en;q=0.8' } }, 20000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const html = await r.text();
  const out = [];
  const re = /murl&quot;:&quot;(https?:[^&]+?)&quot;/g;
  let m;
  while ((m = re.exec(html)) && out.length < 20) out.push(m[1].replace(/\\u0026/g, '&'));
  if (!out.length) throw new Error('tidak ada hasil');
  return out;
}
async function ddgImages(q) {
  const page = await (await http(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`)).text();
  const vqd = (page.match(/vqd=["']?([\d-]+)/) || [])[1];
  if (!vqd) throw new Error('token tidak ada');
  const j = await getJson(`https://duckduckgo.com/i.js?l=id-id&o=json&q=${encodeURIComponent(q)}&vqd=${vqd}&f=,,,,,&p=1`);
  const out = (j.results || []).map((x) => x.image).filter(Boolean).slice(0, 20);
  if (!out.length) throw new Error('tidak ada hasil');
  return out;
}
// Cari foto: Pinterest dulu (kata kunci sama -> foto selalu beda, tidak mengulang), Bing/DuckDuckGo sebagai cadangan.
const lastImg = new Map();
const gimage = safe(async (ctx) => {
  const a = ctx.args.slice();
  let n = 1;
  if (a.length > 1 && /^\d$/.test(a[a.length - 1])) n = Math.min(5, Math.max(1, parseInt(a.pop(), 10)));
  const q = (a.join(' ').trim() || quotedText(ctx.msg).trim()).slice(0, 100);
  if (!q) return ctx.reply(`Format: ${ctx.cfg.prefix}gimage <kata pencarian> [jumlah 1-5]\nContoh: ${ctx.cfg.prefix}gimage kucing lucu 3`);
  const who = String(ctx.msg.key.participant || ctx.msg.key.remoteJid);
  if (!ctx.isOwner && Date.now() - (lastImg.get(who) || 0) < 8000) return ctx.reply('Tunggu beberapa detik sebelum mencari lagi.');
  lastImg.set(who, Date.now());
  const jid = ctx.msg.key.remoteJid;
  const sock = ctx.sock;

  let photos = [];
  try {
    photos = await pinterest.pickPhotos(q, n);
  } catch (_) {}
  if (photos.length) {
    for (const [i, ph] of photos.entries()) {
      const cap = `🖼️ ${q}${photos.length > 1 ? ` (${i + 1}/${photos.length})` : ''}${ph.title ? '\n' + ph.title.slice(0, 120) : ''}`;
      await sock.sendMessage(jid, { image: ph.buf, caption: cap }, i === 0 ? { quoted: ctx.msg } : {});
    }
    return;
  }

  // Cadangan kalau Pinterest sedang menolak
  const urls = await firstOf([['bing', () => bingImages(q)], ['duckduckgo', () => ddgImages(q)]], 'Pencarian gambar');
  let sent = 0;
  for (const u of shuffleArr(urls)) {
    if (sent >= n) break;
    try {
      const buf = await getBuf(u);
      if (buf.length < 3000) continue;
      await sock.sendMessage(jid, { image: buf, caption: sent === 0 ? `🖼️ ${q}` : undefined }, sent === 0 ? { quoted: ctx.msg } : {});
      sent++;
    } catch (_) {}
  }
  if (!sent) throw new Error('gambar ditemukan tapi tidak ada yang bisa diunduh, coba kata lain');
});
function shuffleArr(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- hex, readmore, toviewonce ----------
const ehex = async (ctx) => {
  const t = textOf(ctx);
  if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}ehex <teks>`);
  return ctx.reply('🔡 *HEX*\n\n' + Buffer.from(t, 'utf8').toString('hex'));
};
const dhex = async (ctx) => {
  const t = textOf(ctx).replace(/\s+/g, '').replace(/^0x/i, '');
  if (!t || t.length % 2 || !/^[0-9a-fA-F]+$/.test(t)) return ctx.reply(`Format: ${ctx.cfg.prefix}dhex <kode hex>  (hanya 0-9 a-f, jumlah huruf genap)`);
  return ctx.reply('🔡 *Hasil*\n\n' + Buffer.from(t, 'hex').toString('utf8'));
};
const MORE = '\u200e'.repeat(4001);
const readmore = async (ctx) => {
  const t = textOf(ctx);
  const [a, ...rest] = t.split('|');
  if (!t || !rest.length) return ctx.reply(`Format: ${ctx.cfg.prefix}readmore teks depan | teks tersembunyi`);
  return ctx.reply(a.trim() + MORE + rest.join('|').trim());
};
const toviewonce = safe(async (ctx) => {
  const img = media.findImage(ctx.msg);
  const vid = !img && media.findVideo(ctx.msg);
  const target = img || vid;
  if (!target) return ctx.reply(`Balas foto atau video dengan ${ctx.cfg.prefix}toviewonce.`);
  const buf = await media.download(ctx.sock, target);
  const jid = ctx.msg.key.remoteJid;
  await ctx.sock.sendMessage(jid, img ? { image: buf, viewOnce: true } : { video: buf, viewOnce: true }, { quoted: ctx.msg });
});

const commands = {
  qr, tts, tourl, waifu, husbu, quotesanime, randomanime, gimage, ehex, dhex, readmore, toviewonce,
  ebase64: (ctx) => berguna2.commands.base64({ ...ctx, args: ['enc', ...ctx.args] }),
  dbase64: (ctx) => berguna2.commands.base64({ ...ctx, args: ['dec', ...ctx.args] }),
  ipchecker: (ctx) => fiturbaru.commands.cekip(ctx),
};
commands.husbando = husbu;
commands.randomwaifu = waifu;
commands.animequote = quotesanime;
commands.texttospeech = tts;
commands.imagesearch = gimage;

module.exports = { commands, uploadFile, http, getBuf, getJson, firstOf, quotedText };
