// Pengunduh universal: !download <link>. Situs dikenali otomatis dari link:
//   TikTok  -> API tikwm.com (POST + header browser, anti 403)        YouTube -> @distube/ytdl-core      X/Twitter -> api.fxtwitter.com
//   Lainnya -> server cobalt (kalau diatur owner), lalu link file langsung / tag og:video di halaman.
// Semuanya bergantung pada layanan pihak ketiga, jadi bisa saja berhenti bekerja kalau situsnya berubah.
// Setelah video terkirim, bot menawarkan menjadikannya audio (balas pesan bot dengan "ya").
const fs = require('fs');
const settings = require('./settings');
const pending = require('./pending');
const sticker = require('./sticker');
const { react, waiting } = require('./react');

const MAX_BYTES = 60 * 1024 * 1024; // batas ukuran file yang dikirim
const MAX_YT_SECONDS = 15 * 60; // video YouTube maksimal 15 menit
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

function getUrl(args) {
  const m = args.join(' ').match(/https?:\/\/\S+/i);
  return m ? m[0] : null;
}

const UA_DESK = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Unduh file. Kalau server menolak (403/401/429/503, biasanya karena tidak ada referer atau dianggap bot),
// coba lagi dengan beberapa kombinasi header lain sebelum menyerah.
async function getBuffer(url, extra) {
  let origin = '';
  try {
    origin = new URL(url).origin + '/';
  } catch (_) {}
  const tries = [
    { 'user-agent': UA },
    { 'user-agent': UA_DESK, referer: 'https://www.tiktok.com/', accept: '*/*' },
    { 'user-agent': UA, referer: origin, accept: '*/*' },
    { 'user-agent': UA_DESK, referer: 'https://www.tikwm.com/', accept: '*/*' },
  ];
  let lastStatus = 0;
  let lastErr = null;
  for (const h of tries) {
    let r;
    try {
      r = await fetch(url, { headers: { ...h, ...(extra || {}) }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
    } catch (e) {
      lastErr = e;
      continue;
    }
    if (!r.ok) {
      lastStatus = r.status;
      if ([401, 403, 429, 451, 503].includes(r.status)) {
        await sleep(400);
        continue;
      }
      throw new Error('unduh gagal (HTTP ' + r.status + ')');
    }
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_BYTES) throw new Error('file terlalu besar (maks 60 MB)');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('file terlalu besar (maks 60 MB)');
    return buf;
  }
  if (!lastStatus && lastErr) throw new Error('unduh gagal (' + String(lastErr.message || lastErr).slice(0, 50) + ')');
  throw new Error('unduh gagal (HTTP ' + (lastStatus || '?') + ')');
}

async function streamToBuffer(stream) {
  const chunks = [];
  let size = 0;
  for await (const c of stream) {
    size += c.length;
    if (size > MAX_BYTES) {
      stream.destroy();
      throw new Error('file terlalu besar (maks 60 MB)');
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

// Bentuk hasil semua sumber: { caption, items: [{ kind: 'video'|'audio'|'image', buf, mimetype }] }
const video = (buf) => ({ kind: 'video', buf, mimetype: 'video/mp4' });
const audioItem = (buf, mimetype) => ({ kind: 'audio', buf, mimetype: mimetype || 'audio/mpeg' });
const image = (buf) => ({ kind: 'image', buf });

// ---------- TikTok ----------
// Link pendek (vm.tiktok.com, vt.tiktok.com, tiktok.com/t/...) diikuti dulu sampai link aslinya.
async function resolveTikTok(url) {
  try {
    const u = new URL(url);
    if (!(/^(vm|vt)\./i.test(u.hostname) || /^\/t\//.test(u.pathname))) return url;
    const r = await fetch(url, { headers: { 'user-agent': UA_DESK }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    return r.url || url;
  } catch (_) {
    return url;
  }
}

// API tikwm. Dikirim lewat POST dengan header seperti browser (GET polos sering ditolak 403 oleh Cloudflare),
// dicoba di dua alamat, dan kalau kena batas "1 request/detik" ditunggu lalu diulang.
async function tikwmData(url) {
  let lastErr = new Error('link TikTok tidak bisa dibaca');
  for (const host of ['https://www.tikwm.com', 'https://tikwm.com']) {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(host + '/api/', {
          method: 'POST',
          headers: {
            'user-agent': UA_DESK,
            'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
            accept: 'application/json, text/javascript, */*; q=0.01',
            origin: host,
            referer: host + '/',
            'x-requested-with': 'XMLHttpRequest',
          },
          body: 'url=' + encodeURIComponent(url) + '&count=12&cursor=0&web=1&hd=1',
          signal: AbortSignal.timeout(25000),
        });
        if (!r.ok) throw new Error('layanan TikTok menolak (HTTP ' + r.status + ')');
        let j;
        try {
          j = await r.json();
        } catch (_) {
          throw new Error('balasan layanan TikTok bukan JSON');
        }
        if (j && j.code === 0 && j.data) return { data: j.data, host };
        const m = String((j && j.msg) || '');
        lastErr = new Error(m || 'link TikTok tidak bisa dibaca');
        if (/limit|second|too many/i.test(m)) {
          await sleep(1400);
          continue;
        }
        break; // alasan lain (link salah/video dihapus): ulang tidak membantu di alamat ini
      } catch (e) {
        lastErr = e;
        await sleep(600);
      }
    }
  }
  throw lastErr;
}

// Coba beberapa alamat file berurutan sampai ada yang bisa diunduh.
async function firstBuffer(urls) {
  let lastErr = new Error('file tidak bisa diunduh');
  const seen = new Set();
  for (const u of urls) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    try {
      return await getBuffer(u);
    } catch (e) {
      lastErr = e;
      if (/terlalu besar/.test(String(e.message))) throw e;
    }
  }
  throw lastErr;
}

async function fromTikTok(url, audio) {
  url = await resolveTikTok(url);
  const { data: d, host } = await tikwmData(url);
  const abs = (u) => (u && u.startsWith('/') ? host + u : u);
  const caption = [d.title, d.author && '— ' + (d.author.nickname || d.author.unique_id)].filter(Boolean).join('\n');
  if (audio) {
    const m = [d.music, d.music_info && d.music_info.play].map(abs).filter(Boolean);
    if (!m.length) throw new Error('musik tidak tersedia');
    return { caption: '', items: [audioItem(await firstBuffer(m))] };
  }
  if (Array.isArray(d.images) && d.images.length) {
    // Slideshow foto: maksimal 10 gambar
    const items = [];
    for (const img of d.images.slice(0, 10)) items.push(image(await firstBuffer([img])));
    return { caption, items };
  }
  const vids = [d.hdplay, d.play, d.wmplay].map(abs).filter(Boolean);
  if (!vids.length) throw new Error('video tidak ditemukan');
  return { caption, items: [video(await firstBuffer(vids))] };
}

// ---------- YouTube ----------
async function fromYouTube(url, audio) {
  let ytdl;
  try {
    ytdl = require('@distube/ytdl-core');
  } catch (e) {
    throw new Error('ytdl-core gagal dimuat: ' + String((e && e.message) || e).slice(0, 80));
  }
  if (!ytdl.validateURL(url)) throw new Error('link YouTube tidak valid');
  const info = await ytdl.getInfo(url);
  const v = info.videoDetails;
  if (Number(v.lengthSeconds) > MAX_YT_SECONDS) throw new Error('video terlalu panjang (maks 15 menit)');
  if (audio) {
    const fmts = ytdl.filterFormats(info.formats, 'audioonly');
    // m4a (container mp4) paling aman diputar di WhatsApp
    const f = fmts.find((x) => x.container === 'mp4') || ytdl.chooseFormat(info.formats, { quality: 'highestaudio' });
    const buf = await streamToBuffer(ytdl.downloadFromInfo(info, { format: f }));
    return { caption: '', items: [audioItem(buf, 'audio/mp4')] };
  }
  // itag 18 = MP4 360p lengkap dengan suara (satu file, tanpa perlu ffmpeg)
  let f;
  try {
    f = ytdl.chooseFormat(info.formats, { quality: '18' });
  } catch (_) {
    f = ytdl.chooseFormat(info.formats, { filter: 'audioandvideo', quality: 'lowest' });
  }
  const buf = await streamToBuffer(ytdl.downloadFromInfo(info, { format: f }));
  return { caption: v.title + '\n— ' + ((v.author && v.author.name) || ''), items: [video(buf)] };
}

// YouTube langsung lewat klien resmi (tanpa pustaka; sama seperti !play). Dicoba lebih dulu.
function ytId(url) {
  const m = url.match(/(?:youtu\.be\/|v=|\/shorts\/|\/live\/|\/embed\/|\/v\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
async function fromYouTubeDirect(url, audio) {
  const id = ytId(url);
  if (!id) throw new Error('link YouTube tidak valid');
  const play = require('./play');
  if (audio) return { caption: '', items: [audioItem(await play.ytDirectAudio(id), 'audio/mp4')] };
  const v = await play.ytDirectVideo(id);
  if (v.sec > MAX_YT_SECONDS) throw new Error('video terlalu panjang (maks 15 menit)');
  return { caption: v.title + (v.author ? '\n— ' + v.author : ''), items: [video(v.buf)] };
}

// ---------- X / Twitter ----------
async function fromTwitter(url) {
  const m = url.match(/status(?:es)?\/(\d+)/);
  if (!m) throw new Error('link X/Twitter tidak valid');
  const r = await fetch('https://api.fxtwitter.com/status/' + m[1], { headers: { 'user-agent': UA } });
  const j = await r.json();
  const t = j && j.tweet;
  if (!t) throw new Error('tweet tidak ditemukan');
  const media = t.media || {};
  const vids = media.videos || [];
  const photos = media.photos || [];
  const caption = t.text || '';
  if (vids.length) return { caption, items: [video(await getBuffer(vids[0].url))] };
  if (photos.length) {
    const items = [];
    for (const p of photos.slice(0, 10)) items.push(image(await getBuffer(p.url)));
    return { caption, items };
  }
  throw new Error('tweet ini tidak berisi video atau foto');
}

// ---------- Server cobalt (diatur owner) ----------
async function fromCobalt(url, audio, baseUrl) {
  const base = baseUrl || String(settings.get('cobalt', '')).split(/[,\s]+/).filter(Boolean)[0] || '';
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'user-agent': UA };
  const key = settings.get('cobaltkey', '');
  if (key) headers.Authorization = 'Api-Key ' + key;
  const r = await fetch(base.replace(/\/+$/, '') + '/', {
    method: 'POST',
    headers,
    body: JSON.stringify({ url, videoQuality: '480', downloadMode: audio ? 'audio' : 'auto' }),
  });
  const j = await r.json();
  if (j.status === 'error') throw new Error((j.error && j.error.code) || 'server menolak link ini');
  const list =
    j.status === 'picker'
      ? (j.picker || []).slice(0, 10).map((x) => ({ url: x.url, kind: x.type === 'photo' ? 'image' : 'video' }))
      : [{ url: j.url, kind: null, filename: j.filename }];
  if (!list.length || !list[0].url) throw new Error('tidak ada file untuk diunduh');
  const items = [];
  for (const it of list) {
    const name = (it.filename || it.url.split('?')[0]).toLowerCase();
    const kind =
      it.kind ||
      (audio || /\.(mp3|m4a|ogg|opus|wav)$/.test(name) ? 'audio' : /\.(jpe?g|png|webp)$/.test(name) ? 'image' : 'video');
    const buf = await getBuffer(it.url);
    items.push(kind === 'audio' ? audioItem(buf, /\.m4a$/.test(name) ? 'audio/mp4' : 'audio/mpeg') : kind === 'image' ? image(buf) : video(buf));
  }
  return { caption: '', items };
}

// ---------- Link file langsung / tag og:video di halaman ----------
function metaContent(html, names) {
  for (const n of names) {
    const a = new RegExp('<meta[^>]+(?:property|name)=["\']' + n + '["\'][^>]*content=["\']([^"\']+)["\']', 'i').exec(html);
    const b = new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]*(?:property|name)=["\']' + n + '["\']', 'i').exec(html);
    const v = (a && a[1]) || (b && b[1]);
    if (v) return v.replace(/&amp;/g, '&');
  }
  return null;
}

async function fromPage(url) {
  const clean = url.split('?')[0].toLowerCase();
  if (/\.(mp4|webm|mov|mkv)$/.test(clean)) return { caption: '', items: [video(await getBuffer(url))] };
  if (/\.(mp3|m4a|ogg|opus|wav)$/.test(clean)) return { caption: '', items: [audioItem(await getBuffer(url))] };
  if (/\.(jpe?g|png|webp)$/.test(clean)) return { caption: '', items: [image(await getBuffer(url))] };

  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'id,en;q=0.8' }, redirect: 'follow' });
  if (!r.ok) throw new Error('halaman tidak bisa dibuka (HTTP ' + r.status + ')');
  const html = (await r.text()).slice(0, 2 * 1024 * 1024);
  const v = metaContent(html, ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream']);
  const title = metaContent(html, ['og:title', 'twitter:title']) || '';
  if (v) return { caption: title, items: [video(await getBuffer(new URL(v, url).href))] };
  throw new Error(
    'tidak menemukan video di link ini. Situsnya mungkin butuh login atau belum didukung' +
      (settings.get('cobalt', '') ? '' : ' (owner bisa memasang server cobalt: cobalt <alamat server>)')
  );
}

// ---------- API pengunduh cadangan (bisa diatur owner lewat !dlapi) ----------
// Setiap API ditulis sebagai alamat dengan {url} sebagai tempat link. Bentuk balasan JSON tiap layanan
// berbeda-beda, jadi balasannya dibaca secara umum: dicari semua link media di dalamnya.
const DEFAULT_APIS = [
  'https://api.siputzx.my.id/api/d/tiktok?url={url}',
  'https://api.siputzx.my.id/api/d/igdl?url={url}',
  'https://api.siputzx.my.id/api/d/ytmp4?url={url}',
  'https://api.siputzx.my.id/api/d/ytmp3?url={url}',
  'https://api.siputzx.my.id/api/d/fb?url={url}',
  'https://api.siputzx.my.id/api/d/twitter?url={url}',
  'https://api.ryzumi.vip/api/downloader/aio?url={url}',
];
const SKIP_KEY = /thumb|cover|avatar|poster|icon|profile|banner|preview|logo|author|user/i;
const AUDIO_KEY = /audio|mp3|music|m4a|sound/i;
const VIDEO_KEY = /video|mp4|hd|nowm|play|download|dl|url|link|src/i;

function collectLinks(node, key, out, depth) {
  if (depth > 6 || node == null) return;
  if (typeof node === 'string') {
    if (/^https?:\/\//i.test(node) && !SKIP_KEY.test(key)) out.push({ url: node, key: key || '' });
    return;
  }
  if (Array.isArray(node)) {
    for (const x of node.slice(0, 30)) collectLinks(x, key, out, depth + 1);
    return;
  }
  if (typeof node === 'object') for (const k of Object.keys(node)) collectLinks(node[k], k, out, depth + 1);
}

function classify(l) {
  const u = l.url.split('?')[0].toLowerCase();
  if (/\.(jpe?g|png|webp)$/.test(u) || /image|photo|slide|picture/i.test(l.key)) return 'image';
  if (/\.(mp3|m4a|ogg|opus|wav|aac)$/.test(u) || AUDIO_KEY.test(l.key)) return 'audio';
  if (/\.(mp4|webm|mov|mkv)$/.test(u) || VIDEO_KEY.test(l.key)) return 'video';
  return null;
}

async function fromAggregator(tpl, url, audio) {
  const r = await fetch(tpl.replace('{url}', encodeURIComponent(url)), {
    headers: { 'user-agent': UA, accept: 'application/json' },
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  let j;
  try { j = await r.json(); } catch (_) { throw new Error('balasan bukan JSON'); }
  const links = [];
  collectLinks(j, '', links, 0);
  const seen = new Set();
  const uniq = links.filter((l) => (seen.has(l.url) ? false : seen.add(l.url)));
  const want = audio ? 'audio' : 'video';
  let pick = uniq.filter((l) => classify(l) === want);
  if (!pick.length && audio) pick = uniq.filter((l) => classify(l) === 'video'); // nanti diambil suaranya
  if (pick.length) {
    // utamakan link yang namanya mengandung hd/nowm, lalu coba berurutan
    pick.sort((a, b) => (/hd|nowm/i.test(b.key) ? 1 : 0) - (/hd|nowm/i.test(a.key) ? 1 : 0));
    let lastErr;
    for (const l of pick.slice(0, 4)) {
      try {
        const buf = await getBuffer(l.url);
        const kind = classify(l);
        return { caption: '', items: [kind === 'audio' ? audioItem(buf, /\.m4a/.test(l.url) ? 'audio/mp4' : 'audio/mpeg') : video(buf)] };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('file tidak bisa diunduh');
  }
  const imgs = uniq.filter((l) => classify(l) === 'image');
  if (!audio && imgs.length) {
    const items = [];
    for (const l of imgs.slice(0, 10)) items.push(image(await getBuffer(l.url)));
    return { caption: '', items };
  }
  throw new Error('tidak ada link media di balasan');
}

const hostOf = (u) => new URL(u).hostname.toLowerCase();
const isTikTok = (h) => h.includes('tiktok.com');
const isYouTube = (h) => h.includes('youtube.com') || h.includes('youtu.be') || h.includes('youtube-nocookie.com');
const isTwitter = (h) => /(^|\.)(x|twitter|fixupx|vxtwitter|fxtwitter)\.com$/.test(h);

// Coba sumber satu per satu sampai ada yang berhasil. Tiap sumber dicoba maksimal 2x (jaringan seluler sering goyah).
async function fetchMedia(url, audio, cfg) {
  const host = hostOf(url);
  const attempts = []; // [nama, fungsi]
  if (isTikTok(host)) attempts.push(['TikTok', () => fromTikTok(url, audio)]);
  else if (isYouTube(host)) { attempts.push(['YouTube langsung', () => fromYouTubeDirect(url, audio)]); attempts.push(['YouTube ytdl', () => fromYouTube(url, audio)]); }
  else if (isTwitter(host)) attempts.push(['X', () => fromTwitter(url.replace(/\/\/(?:www\.|mobile\.)?(?:fixupx|vxtwitter|fxtwitter)\.com/i, '//x.com'))]);
  for (const c of String(settings.get('cobalt', '')).split(/[,\s]+/).filter(Boolean)) {
    attempts.push(['cobalt', () => fromCobalt(url, audio, c)]);
  }
  const apis = settings.get('dlapis', null) || DEFAULT_APIS;
  for (const tpl of apis) {
    // API bawaan khusus satu situs hanya dicoba kalau cocok; API buatan owner dicoba untuk semua link
    attempts.push([new URL(tpl.replace('{url}', 'x')).hostname, () => fromAggregator(tpl, url, audio)]);
  }
  attempts.push(['halaman', () => fromPage(url)]);

  const errors = [];
  let res = null;
  for (const [name, fn] of attempts) {
    for (let t = 0; t < 2 && !res; t++) {
      try {
        res = await fn();
        if (!res || !res.items || !res.items.length) { res = null; throw new Error('kosong'); }
      } catch (e) {
        if (t === 1 || /tidak valid|terlalu panjang|terlalu besar|tidak ditemukan/i.test(String(e.message))) {
          errors.push(`${name}: ${String(e.message || e).slice(0, 60)}`);
          break;
        }
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    if (res) break;
    if (errors.length >= 12) break;
  }
  if (!res) throw new Error('semua sumber gagal.\n' + errors.slice(-5).join('\n'));

  // Minta audio tapi sumbernya hanya video: ambil suaranya lewat pengubah bawaan aplikasi
  if (audio && !res.items.some((i) => i.kind === 'audio')) {
    const v = res.items.find((i) => i.kind === 'video');
    if (!v) throw new Error('link ini tidak punya video untuk diambil audionya');
    res = { caption: '', items: [audioItem(await sticker.convert(cfg, 'audio', v.buf, false), 'audio/mp4')] };
  }
  return res;
}

// ---------- Perintah ----------
// `download <link>`; `download mp3 <link>` untuk audio saja.
async function universal(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const url = getUrl(args);
  if (!url) return reply(`Format: ${cfg.prefix}download <link>\nAudio saja: ${cfg.prefix}download mp3 <link>`);
  try {
    new URL(url);
  } catch (_) {
    return reply('Link tidak valid.');
  }
  const audio = /^(mp3|audio)$/i.test(args[0] || '');
  const jid = msg.key.remoteJid;

  await waiting({ sock, msg, reply }, async (reply) => {
    let res;
    try {
      res = await fetchMedia(url, audio, cfg);
    } catch (e) {
      return reply('Gagal: ' + (e.message || e));
    }
    for (const [i, it] of res.items.entries()) {
      const cap = i === 0 && res.caption ? res.caption : undefined;
      if (it.kind === 'audio') await sock.sendMessage(jid, { audio: it.buf, mimetype: it.mimetype }, { quoted: msg });
      else if (it.kind === 'image') await sock.sendMessage(jid, { image: it.buf, caption: cap }, { quoted: msg });
      else await sock.sendMessage(jid, { video: it.buf, mimetype: it.mimetype, caption: cap }, { quoted: msg });
    }
    // Tawarkan jadi audio (hanya kalau pengubah audio tersedia, yaitu di aplikasi Bot Roma)
    const vid = res.items.find((i) => i.kind === 'video');
    if (vid && sticker.converterReady(cfg)) {
      const q = await sock.sendMessage(
        jid,
        { text: '🎵 Mau dijadikan audio (MP3) juga?\nBalas pesan ini dengan *ya*.' },
        { quoted: msg }
      );
      if (q && q.key) pending.save(q.key.id, vid.buf, jid);
    }
  });
}

// Dipanggil handler saat pengguna membalas pertanyaan bot dengan "ya"
async function convertToAudio({ sock, msg, reply, cfg }, q) {
  const e = pending.take(q.id);
  if (!e) return;
  await waiting({ sock, msg, reply }, async (reply) => {
    try {
      const buf = fs.readFileSync(e.file);
      const audio = await sticker.convert(cfg, 'audio', buf, false);
      await sock.sendMessage(msg.key.remoteJid, { audio, mimetype: 'audio/mp4' }, { quoted: msg });
    } catch (err) {
      await reply('Gagal mengambil audio: ' + (err.message || err));
    } finally {
      try {
        fs.unlinkSync(e.file);
      } catch (_) {}
    }
  });
}

// Owner: atur server cobalt untuk situs yang tidak dikenali
async function setCobalt({ args, reply, isOwner, cfg }) {
  if (!isOwner) return reply('Perintah ini khusus owner.');
  const [u, key] = args;
  if (!u) {
    return reply(
      `Server cobalt sekarang: ${settings.get('cobalt', '') || '(belum diatur)'}\n` +
        `Pakai: ${cfg.prefix}cobalt <alamat server> [api key]\nHapus: ${cfg.prefix}cobalt off`
    );
  }
  if (u.toLowerCase() === 'off') {
    settings.set('cobalt', '');
    settings.set('cobaltkey', '');
    return reply('Server cobalt dihapus.');
  }
  if (!/^https?:\/\//i.test(u)) return reply('Alamat harus diawali http:// atau https://');
  settings.set('cobalt', u);
  settings.set('cobaltkey', key || '');
  return reply('Server cobalt disimpan.');
}

// Owner: kelola API pengunduh cadangan. !dlapi | !dlapi add <alamat dengan {url}> | !dlapi del <nomor> | !dlapi reset
async function dlApi({ args, reply, isOwner, cfg }) {
  if (!isOwner) return reply('Perintah ini khusus owner.');
  const cur = settings.get('dlapis', null) || DEFAULT_APIS;
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'add') {
    const u = args[1] || '';
    if (!/^https?:\/\/.+\{url\}/i.test(u)) return reply(`Format: ${cfg.prefix}dlapi add https://contoh.com/api?url={url}\n({url} = tempat link yang diunduh)`);
    settings.set('dlapis', [u, ...cur.filter((x) => x !== u)]);
    return reply('API ditambahkan di urutan pertama.');
  }
  if (sub === 'del') {
    const n = parseInt(args[1], 10);
    if (!n || n < 1 || n > cur.length) return reply(`Pakai: ${cfg.prefix}dlapi del <nomor>`);
    settings.set('dlapis', cur.filter((_, i) => i !== n - 1));
    return reply('API dihapus.');
  }
  if (sub === 'reset') {
    settings.set('dlapis', null);
    return reply('Daftar API dikembalikan ke bawaan.');
  }
  return reply(
    '*API pengunduh cadangan* (dicoba berurutan setelah sumber utama)\n' +
      cur.map((x, i) => `${i + 1}. ${x}`).join('\n') +
      `\n\n${cfg.prefix}dlapi add <alamat {url}>\n${cfg.prefix}dlapi del <nomor>\n${cfg.prefix}dlapi reset`
  );
}

const commands = {
  dlapi: dlApi,
  download: universal,
  dl: universal,
  cobalt: setCobalt,
};

module.exports = { commands, convertToAudio };
