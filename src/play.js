// !play <judul lagu>: cari lagu di TIKTOK lalu kirim audionya (hanya TikTok, sesuai permintaan).
// Supaya kata kunci sederhana ("ruang sendiri", "bad habits") hampir pasti ketemu:
//   - pencarian dicoba dengan beberapa variasi kata kunci (apa adanya, + "lagu", + "song", + "audio")
//     dan beberapa halaman hasil, sampai ada video yang punya musik;
//   - hasil diurutkan dari yang judul musik/penyanyinya paling cocok, lalu tiap kandidat dicoba diunduh
//     satu per satu (kalau satu gagal lanjut ke berikutnya);
//   - kalau musik aslinya tidak bisa diunduh, audio dari video TikTok-nya dipakai sebagai cadangan.
// Layanan pihak ketiga (tikwm.com), jadi bisa berhenti bekerja kalau situsnya berubah.
// Alasan gagal dicatat di log dan ditampilkan ke pengguna.
//
// !lirik <judul lagu>: cari lirik lewat lrclib.net (gratis, tanpa API key).
const { waiting } = require('./react');

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const MAX_SECONDS = 5 * 60; // video maksimal 5 menit; selalu dikirim UTUH satu video penuh
const MIN_TIKTOK_SECONDS = 55; // TikTok minimal sekitar 1 menit; klip ~30 detik dibuang
const MAX_BYTES = 60 * 1024 * 1024;
const TIMEOUT_MS = 20000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const abs = (u) => (u && u.startsWith('/') ? 'https://www.tikwm.com' + u : u);
const words = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

function fmtDur(sec) {
  sec = Math.round(Number(sec) || 0);
  if (!sec) return '';
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

// fetch dengan batas waktu supaya perintah tidak menggantung kalau server lambat
function xfetch(url, opts = {}) {
  return fetch(url, { ...opts, signal: AbortSignal.timeout(opts.timeout || TIMEOUT_MS) });
}

async function getBuffer(url, headers = {}) {
  const r = await xfetch(url, { headers: { 'user-agent': UA, ...headers }, timeout: 60000 });
  if (!r.ok) throw new Error('unduh gagal (HTTP ' + r.status + ')');
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('file terlalu besar');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('file terlalu besar');
  if (!buf.length) throw new Error('file audio kosong');
  return buf;
}

// ---------- TikTok (sumber tunggal .play) ----------
// tikwm membatasi 1 permintaan per detik, dan tiap perintah / tiap orang di chat bisa mencari bersamaan.
// Jadi SEMUA permintaan ke tikwm lewat satu antrean dengan jeda minimal 1,1 detik, dan hasil pencarian
// disimpan 10 menit (kata kunci yang sama tidak mengetuk server lagi).
const TT_HOSTS = ['https://www.tikwm.com', 'https://tikwm.com'];
const TT_HEADERS = {
  'user-agent': UA,
  accept: 'application/json, text/plain, */*',
  referer: 'https://www.tikwm.com/',
  origin: 'https://www.tikwm.com',
};
let ttGate = Promise.resolve();
let ttLast = 0;
function ttThrottle() {
  const run = ttGate.then(async () => {
    const w = ttLast + 1100 - Date.now();
    if (w > 0) await sleep(w);
    ttLast = Date.now();
  });
  ttGate = run.catch(() => {});
  return run;
}
const ttCache = new Map(); // kunci "kata|cursor" -> { t, res }
const TT_CACHE_MS = 10 * 60 * 1000;
let ttLastOk = null; // info terakhir yang berhasil (host + cara), dipakai .tttest

// Satu halaman hasil pencarian. Urutan percobaan: tiap host, POST lalu GET (kadang salah satunya ditolak
// Cloudflare). Kena batas kecepatan -> tunggu lalu ulangi kombinasi yang sama sekali.
async function tiktokPage(q, cursor) {
  const key = q.toLowerCase() + '|' + (cursor || 0);
  const hit = ttCache.get(key);
  if (hit && Date.now() - hit.t < TT_CACHE_MS) return hit.res;
  const params = { keywords: q, count: '30', cursor: String(cursor || 0), web: '1', hd: '1' };
  let lastErr = 'tidak ada hasil';
  for (const host of TT_HOSTS) {
    for (const method of ['POST', 'GET']) {
      for (let again = 0; again < 2; again++) {
        await ttThrottle();
        let r;
        try {
          const qs = new URLSearchParams(params).toString();
          r =
            method === 'POST'
              ? await xfetch(host + '/api/feed/search', {
                  method: 'POST',
                  headers: { ...TT_HEADERS, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                  body: qs,
                })
              : await xfetch(host + '/api/feed/search?' + qs, { headers: TT_HEADERS });
        } catch (e) {
          lastErr = host.replace('https://', '') + ' ' + method + ': koneksi gagal (' + ((e && e.message) || e) + ')';
          break;
        }
        let j;
        try {
          j = await r.json();
        } catch (_) {
          lastErr = host.replace('https://', '') + ' ' + method + ': balasan bukan JSON (HTTP ' + r.status + ')';
          break;
        }
        if (j && j.code === 0 && j.data && Array.isArray(j.data.videos)) {
          const res = { videos: j.data.videos, next: j.data.cursor, more: !!j.data.hasMore };
          ttCache.set(key, { t: Date.now(), res });
          if (ttCache.size > 200) ttCache.delete(ttCache.keys().next().value);
          ttLastOk = { host: host.replace('https://', ''), method, t: Date.now() };
          return res;
        }
        lastErr = (j && j.msg) || 'respons tidak dikenali';
        if (/limit/i.test(lastErr)) {
          await sleep(1500);
          continue; // ulangi kombinasi yang sama sekali lagi
        }
        break;
      }
    }
  }
  throw new Error(lastErr);
}

// Cadangan kalau tikwm gagal total: layanan pencarian TikTok lain (best effort). Bentuk balasan JSON-nya
// dibaca longgar lalu diubah ke bentuk yang sama dengan tikwm. Gagal = dilewati, tidak pernah merusak perintah.
const TT_ALT = ['https://api.siputzx.my.id/api/s/tiktok?query={q}'];
async function altSearch(q) {
  const errs = [];
  for (const tpl of TT_ALT) {
    try {
      const r = await xfetch(tpl.replace('{q}', encodeURIComponent(q)), { headers: { 'user-agent': UA } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const arr = Array.isArray(j && j.data) ? j.data : Array.isArray(j && j.result) ? j.result : [];
      const vids = arr
        .map((x) => {
          const play = x.play || x.video || x.nowm || x.no_watermark || (x.video_info && x.video_info.url) || '';
          const music = x.music || (x.music_info && x.music_info.play) || x.audio || '';
          return {
            video_id: String(x.id || x.video_id || play),
            title: x.title || x.desc || x.caption || '',
            duration: Number(x.duration || 0),
            play,
            play_count: Number(x.play_count || x.views || 0),
            author: x.author && typeof x.author === 'object' ? x.author : { unique_id: x.author || '', nickname: x.author || '' },
            music_info: { title: (x.music_info && x.music_info.title) || x.music_title || '', author: (x.music_info && x.music_info.author) || '', duration: Number((x.music_info && x.music_info.duration) || 0), play: typeof music === 'string' ? music : '' },
          };
        })
        .filter((v) => v.play || v.music_info.play);
      if (vids.length) return vids;
      errs.push('tanpa hasil');
    } catch (e) {
      errs.push((e && e.message) || String(e));
    }
  }
  throw new Error('layanan cadangan: ' + errs.join(', '));
}

// Cari video TikTok untuk sebuah kata kunci. Mencoba beberapa variasi kata kunci dan 2 halaman
// sampai terkumpul cukup hasil. Mengembalikan daftar video unik (tanpa duplikat).
async function searchTikTok(q, { minResults = 6, pages = 2, variants } = {}) {
  const base = String(q || '').trim();
  const list = variants || [base, base + ' lagu', base + ' song', base + ' audio'];
  const seen = new Set();
  const out = [];
  let lastErr = 'tidak ada hasil';
  for (const kw of list) {
    let cursor = 0;
    for (let pg = 0; pg < pages; pg++) {
      try {
        const res = await tiktokPage(kw, cursor);
        for (const v of res.videos) {
          const id = v.video_id || v.id || v.play || v.title;
          if (id && !seen.has(id)) {
            seen.add(id);
            out.push(v);
          }
        }
        if (!res.more) break;
        cursor = res.next;
      } catch (e) {
        lastErr = (e && e.message) || String(e);
        break;
      }
    }
    if (out.length >= minResults) break;
  }
  if (!out.length) {
    try {
      return await altSearch(base);
    } catch (e2) {
      throw new Error(lastErr + ' | ' + ((e2 && e2.message) || e2));
    }
  }
  return out;
}

// Cek mandiri untuk .tttest: apakah pencarian TikTok, unduhan musik, dan unduhan video benar-benar jalan sekarang.
async function diagnose() {
  const lines = [];
  const t0 = Date.now();
  let videos = null;
  try {
    ttCache.clear();
    videos = await searchTikTok('lagu', { variants: ['lagu'], pages: 1, minResults: 1 });
    lines.push(`✅ Pencarian TikTok: ${videos.length} hasil (${((Date.now() - t0) / 1000).toFixed(1)} dtk)` + (ttLastOk ? ` via ${ttLastOk.host} ${ttLastOk.method}` : ' via cadangan'));
  } catch (e) {
    lines.push('❌ Pencarian TikTok gagal: ' + ((e && e.message) || e));
    return { ok: false, lines };
  }
  const tracks = rankTracks(videos, 'lagu');
  const withMusic = tracks.filter((t) => t.musicUrl);
  lines.push(`${withMusic.length ? '✅' : '❌'} Video yang punya musik: ${withMusic.length} dari ${videos.length}`);
  let okMusic = false;
  for (const t of withMusic.slice(0, 3)) {
    try {
      const b = await getBuffer(t.musicUrl);
      lines.push(`✅ Unduh musik: ${(b.length / 1024).toFixed(0)} KB (${t.title.slice(0, 30)}, ${fmtDur(t.seconds) || '?'})`);
      okMusic = true;
      break;
    } catch (e) {
      lines.push('⚠️ Unduh musik gagal: ' + ((e && e.message) || e));
    }
  }
  let okVideo = false;
  const vt = tracks.find((t) => t.videoUrl);
  if (vt) {
    try {
      const b = await getBuffer(abs(vt.videoUrl));
      lines.push(`✅ Unduh video: ${(b.length / 1024).toFixed(0)} KB`);
      okVideo = true;
    } catch (e) {
      lines.push('⚠️ Unduh video gagal: ' + ((e && e.message) || e));
    }
  }
  return { ok: okMusic || okVideo, lines };
}

// Urutkan kandidat: judul musik/penyanyi paling cocok dulu, lalu yang durasinya wajar (1-5 menit).
// Tidak ada yang dibuang karena terlalu pendek, supaya kata kunci sederhana tidak berakhir "tidak ditemukan".
function rankTracks(videos, q) {
  const qw = words(q);
  const out = [];
  for (const v of videos) {
    const mi = v.music_info || {};
    const url = abs(mi.play || v.music);
    const seconds = Number(mi.duration || v.duration || 0);
    const title = String(mi.title || '').trim();
    const author = String(mi.author || '').trim();
    if (!url && !v.play) continue;
    const musicHay = ' ' + words(title + ' ' + author).join(' ') + ' ';
    const videoHay = ' ' + words(v.title).join(' ') + ' ';
    let score =
      qw.filter((w) => musicHay.includes(' ' + w + ' ')).length * 3 +
      qw.filter((w) => videoHay.includes(' ' + w + ' ')).length;
    if (seconds >= MIN_TIKTOK_SECONDS && seconds <= MAX_SECONDS) score += 1.5; // lebih suka lagu utuh
    score += Math.min(seconds, 240) / 100; // makin panjang makin disukai (maks +2,4), supaya tidak dapat cuplikan pendek
    if (seconds > MAX_SECONDS) score -= 2;
    if (/original sound|suara asli|suara orisinal/i.test(title)) score -= 1; // suara asli kreator, bukan lagu
    score += Math.min(Number(v.play_count || 0), 1e8) / 1e10; // seri: pilih yang lebih populer
    out.push({
      score,
      musicUrl: url,
      videoUrl: v.play || v.wmplay || '',
      title: title || String(v.title || '').trim() || 'Lagu TikTok',
      channel: author || (v.author && (v.author.nickname || v.author.unique_id)) || '',
      seconds,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

async function fromTikTok(q) {
  const videos = await searchTikTok(q);
  const tracks = rankTracks(videos, q);
  if (!tracks.length) throw new Error('hasil ada tapi tidak ada yang berisi musik');
  const errs = [];
  // 1) musik asli, 5 kandidat teratas
  for (const t of tracks.slice(0, 5)) {
    if (!t.musicUrl) continue;
    try {
      const buf = await getBuffer(t.musicUrl);
      return { title: t.title, channel: t.channel, durationText: fmtDur(t.seconds), buf, mimetype: 'audio/mpeg', source: 'TikTok' };
    } catch (e) {
      errs.push(e.message || String(e));
    }
  }
  // 2) cadangan: audio dari video TikTok-nya
  for (const t of tracks.slice(0, 3)) {
    if (!t.videoUrl) continue;
    try {
      const buf = await getBuffer(abs(t.videoUrl));
      return { title: t.title, channel: t.channel, durationText: fmtDur(t.seconds), buf, mimetype: 'audio/mp4', source: 'TikTok (audio video)' };
    } catch (e) {
      errs.push(e.message || String(e));
    }
  }
  throw new Error('unduh gagal semua kandidat' + (errs[0] ? ' (' + errs[0] + ')' : ''));
}

// ---------- YouTube: pencarian ----------
function parseDuration(t) {
  if (!t || !/^\d+(:\d{1,2}){1,2}$/.test(t)) return null;
  return t.split(':').reduce((s, p) => s * 60 + Number(p), 0);
}

function collectVideos(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const x of node) collectVideos(x, out);
    return;
  }
  if (node.videoRenderer && node.videoRenderer.videoId) {
    const v = node.videoRenderer;
    out.push({
      id: v.videoId,
      title: ((v.title && v.title.runs && v.title.runs.map((r) => r.text).join('')) || '').trim(),
      channel: (v.ownerText && v.ownerText.runs && v.ownerText.runs[0] && v.ownerText.runs[0].text) || '',
      seconds: parseDuration(v.lengthText && v.lengthText.simpleText),
      durationText: (v.lengthText && v.lengthText.simpleText) || '',
    });
  }
  for (const k of Object.keys(node)) {
    if (k !== 'videoRenderer') collectVideos(node[k], out);
  }
}

async function ytSearch(q) {
  const r = await xfetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'id', gl: 'ID' } },
      query: q,
      params: 'EgIQAQ==', // hanya video
    }),
  });
  if (!r.ok) throw new Error('pencarian YouTube HTTP ' + r.status);
  const list = [];
  collectVideos(await r.json(), list);
  return list;
}

// Pilih video yang durasinya wajar dan judulnya paling cocok (hasil pertama YouTube sering klip/reaksi)
function pickYouTube(results, q) {
  const qw = words(q);
  let best = null;
  let bestScore = -1;
  for (const v of results.slice(0, 8)) {
    if (!v.seconds || v.seconds > MAX_SECONDS || v.seconds < 60) continue;
    const hay = ' ' + words(v.title + ' ' + v.channel).join(' ') + ' ';
    let score = qw.filter((w) => hay.includes(' ' + w + ' ')).length;
    if (/\b(official|audio|lyrics?|lirik)\b/i.test(v.title)) score += 0.5;
    if (/\b(reaction|cover|karaoke|tutorial|live)\b/i.test(v.title) && !/\b(reaction|cover|karaoke|tutorial|live)\b/i.test(q)) score -= 1;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

// ---------- 2. YouTube: langsung lewat klien resmi YouTube (tanpa pustaka) ----------
// Tautan unduhan googlevideo terikat ke klien yang membuatnya: User-Agent unduhan HARUS sama dengan
// klien itu, kalau tidak dijawab HTTP 403. Beberapa klien dicoba berurutan; yang 403 dilewati.
const CLIENTS = [
  {
    name: 'ANDROID_VR', num: '28', ver: '1.60.19',
    ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    extra: { deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' },
  },
  {
    name: 'IOS', num: '5', ver: '19.45.4',
    ua: 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)',
    extra: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.1.0.22B83' },
  },
  {
    name: 'ANDROID', num: '3', ver: '20.10.38',
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip',
    extra: { androidSdkVersion: 30, osName: 'Android', osVersion: '11' },
  },
];

async function ytPlayer(videoId, c) {
  const r = await xfetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': c.ua,
      'x-youtube-client-name': c.num,
      'x-youtube-client-version': c.ver,
    },
    body: JSON.stringify({
      context: { client: { clientName: c.name, clientVersion: c.ver, ...c.extra, hl: 'en', gl: 'US' } },
      videoId,
      contentCheckOk: true,
      racyCheckOk: true,
    }),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const ps = j.playabilityStatus || {};
  if (ps.status && ps.status !== 'OK') throw new Error('ditolak: ' + (ps.reason || ps.status));
  const fmts = ((j.streamingData && j.streamingData.adaptiveFormats) || []).filter(
    (f) => f.url && /^audio\/mp4/.test(f.mimeType || '')
  );
  if (!fmts.length) throw new Error('tidak ada format audio langsung');
  fmts.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  // bitrate tertinggi yang ukurannya masih aman dikirim lewat WhatsApp
  const f = fmts.find((x) => Number(x.contentLength || 0) <= MAX_BYTES) || fmts[fmts.length - 1];
  const total = Number(f.contentLength || 0);
  if (!total) throw new Error('ukuran audio tidak diketahui');
  if (total > MAX_BYTES) throw new Error('file terlalu besar');
  return { url: f.url, total };
}

// Unduh per potongan 4 MB. Cara 1: header Range. Kalau 403, cara 2: parameter &range= di URL.
async function ytDownload(url, total, ua) {
  const CHUNK = 4 * 1024 * 1024;
  const headers = { 'user-agent': ua, accept: '*/*', 'accept-language': 'en-US,en;q=0.9' };
  async function run(mode) {
    const parts = [];
    for (let start = 0; start < total; start += CHUNK) {
      const end = Math.min(start + CHUNK, total) - 1;
      const res =
        mode === 'header'
          ? await xfetch(url, { headers: { ...headers, range: `bytes=${start}-${end}` }, timeout: 60000 })
          : await xfetch(url + (url.includes('?') ? '&' : '?') + `range=${start}-${end}`, { headers, timeout: 60000 });
      if (!res.ok && res.status !== 206) throw new Error('unduh audio gagal (HTTP ' + res.status + ')');
      parts.push(Buffer.from(await res.arrayBuffer()));
    }
    return Buffer.concat(parts);
  }
  try {
    return await run('header');
  } catch (e) {
    if (!/HTTP 403/.test(String(e.message))) throw e;
    return await run('query');
  }
}

async function ytDirectAudio(videoId) {
  const errs = [];
  for (const c of CLIENTS) {
    try {
      const { url, total } = await ytPlayer(videoId, c);
      const buf = await ytDownload(url, total, c.ua);
      if (!buf.length) throw new Error('file audio kosong');
      if (buf.length < total) throw new Error('audio terpotong (' + buf.length + ' dari ' + total + ' byte)');
      return buf;
    } catch (e) {
      const m = String((e && e.message) || e).slice(0, 80);
      console.log(`[play] klien ${c.name} gagal: ${m}`);
      errs.push(`${c.name}: ${m}`);
    }
  }
  throw new Error(errs.join('; '));
}

// Video lengkap dengan suara (format gabungan, biasanya MP4 360p/720p) lewat klien resmi YouTube.
async function ytPlayerVideo(videoId, c) {
  const r = await xfetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': c.ua, 'x-youtube-client-name': c.num, 'x-youtube-client-version': c.ver },
    body: JSON.stringify({
      context: { client: { clientName: c.name, clientVersion: c.ver, ...c.extra, hl: 'en', gl: 'US' } },
      videoId, contentCheckOk: true, racyCheckOk: true,
    }),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const ps = j.playabilityStatus || {};
  if (ps.status && ps.status !== 'OK') throw new Error('ditolak: ' + (ps.reason || ps.status));
  const sd = j.streamingData || {};
  const muxed = (sd.formats || []).filter((f) => f.url && /^video\/mp4/.test(f.mimeType || '') && /mp4a/.test(f.mimeType || ''));
  if (!muxed.length) throw new Error('tidak ada format video+suara langsung');
  muxed.sort((a, b) => (b.height || 0) - (a.height || 0));
  const LIMIT = 55 * 1024 * 1024;
  const f = muxed.find((x) => Number(x.contentLength || 0) <= LIMIT) || muxed[muxed.length - 1];
  const total = Number(f.contentLength || 0);
  if (!total) throw new Error('ukuran video tidak diketahui');
  if (total > LIMIT) throw new Error('file terlalu besar');
  return { url: f.url, total, title: (j.videoDetails && j.videoDetails.title) || '', author: (j.videoDetails && j.videoDetails.author) || '', sec: Number(j.videoDetails && j.videoDetails.lengthSeconds) || 0 };
}

async function ytDirectVideo(videoId) {
  const errs = [];
  for (const c of CLIENTS) {
    try {
      const { url, total, title, author, sec } = await ytPlayerVideo(videoId, c);
      const buf = await ytDownload(url, total, c.ua);
      if (buf.length < total) throw new Error('video terpotong');
      return { buf, title, author, sec };
    } catch (e) {
      const m = String((e && e.message) || e).slice(0, 80);
      errs.push(`${c.name}: ${m}`);
    }
  }
  throw new Error(errs.join('; '));
}

async function fromYouTubeDirect(song) {
  const buf = await ytDirectAudio(song.id);
  return { title: song.title, channel: song.channel, durationText: song.durationText, buf, mimetype: 'audio/mp4', source: 'YouTube' };
}

// ---------- 3. YouTube: ytdl-core (cadangan) ----------
async function streamToBuffer(stream) {
  const chunks = [];
  let size = 0;
  for await (const c of stream) {
    size += c.length;
    if (size > MAX_BYTES) {
      stream.destroy();
      throw new Error('file terlalu besar');
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function fromYouTubeCore(song) {
  let ytdl;
  try {
    ytdl = require('@distube/ytdl-core');
  } catch (e) {
    throw new Error('ytdl-core gagal dimuat: ' + String((e && e.message) || e).slice(0, 80));
  }
  const info = await ytdl.getInfo('https://www.youtube.com/watch?v=' + song.id);
  const fmts = ytdl.filterFormats(info.formats, 'audioonly');
  const f = fmts.find((x) => x.container === 'mp4') || ytdl.chooseFormat(info.formats, { quality: 'highestaudio' });
  const buf = await streamToBuffer(ytdl.downloadFromInfo(info, { format: f }));
  return { title: song.title, channel: song.channel, durationText: song.durationText, buf, mimetype: 'audio/mp4', source: 'YouTube' };
}

// ---------- 4. Deezer (pratinjau 30 detik, API resmi) ----------
async function fromDeezer(q) {
  const r = await xfetch('https://api.deezer.com/search?limit=8&q=' + encodeURIComponent(q), { headers: { 'user-agent': UA } });
  if (!r.ok) throw new Error('Deezer HTTP ' + r.status);
  const j = await r.json();
  const list = ((j && j.data) || []).filter((t) => t.preview);
  if (!list.length) throw new Error('tidak ada hasil');
  const qw = words(q);
  list.sort((a, b) => {
    const sc = (t) => {
      const hay = ' ' + words(t.title + ' ' + ((t.artist && t.artist.name) || '')).join(' ') + ' ';
      return qw.filter((w) => hay.includes(' ' + w + ' ')).length;
    };
    return sc(b) - sc(a);
  });
  const t = list[0];
  const buf = await getBuffer(t.preview);
  return {
    title: t.title,
    channel: (t.artist && t.artist.name) || '',
    durationText: '30 detik',
    buf,
    mimetype: 'audio/mpeg',
    source: 'Deezer',
  };
}

// .play memakai Deezer saja (cepat, API resmi, pratinjau 30 detik). Dicoba sekali lagi kalau gagal sesaat.
async function findSong(q) {
  const errors = [];
  for (let i = 0; i < 2; i++) {
    try {
      return { song: await fromDeezer(q), errors };
    } catch (e) {
      const msg = String((e && e.message) || e).slice(0, 140);
      console.log(`[play] Deezer gagal (percobaan ${i + 1}): ${msg}`);
      if (!errors.includes('Deezer: ' + msg)) errors.push('Deezer: ' + msg);
      if (/tidak ada hasil/.test(msg)) break;
      if (i === 0) await sleep(1500);
    }
  }
  return { song: null, errors };
}

async function play(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const q = args.join(' ').trim();
  if (!q) return reply(`Format: ${cfg.prefix}play <judul lagu>\nContoh: ${cfg.prefix}play ed sheeran perfect`);
  const jid = msg.key.remoteJid;

  // `reply` di dalam waiting menandai proses gagal (reaksi ❌), jadi hanya dipakai untuk pesan galat.
  await waiting({ sock, msg, reply }, async (reply) => {
    const { song, errors } = await findSong(q);
    if (!song) {
      return reply(
        `Gagal mencari lagu "${q}" di Deezer:\n` +
          errors.map((e) => '• ' + e).join('\n') +
          '\n\nCoba tulis judul + penyanyi.'
      );
    }

    const meta = [song.channel, song.durationText].filter(Boolean).join(' • ');
    await sock.sendMessage(
      jid,
      { text: `🎵 *${song.title}*\n${meta ? meta + '\n' : ''}Sumber: ${song.source}` },
      { quoted: msg }
    );
    await sock.sendMessage(jid, { audio: song.buf, mimetype: song.mimetype, ptt: false }, { quoted: msg });
  });
}

// ---------- Fitur baru: !lirik ----------
async function lirik(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const q = args.join(' ').trim();
  if (!q) return reply(`Format: ${cfg.prefix}lirik <judul lagu>\nContoh: ${cfg.prefix}lirik ed sheeran perfect`);

  await waiting({ sock, msg, reply }, async (reply) => {
    let list;
    try {
      const r = await xfetch('https://lrclib.net/api/search?q=' + encodeURIComponent(q), {
        headers: { 'user-agent': 'wabotroma (https://github.com/byhasstudio/wabotroma)' },
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      list = await r.json();
    } catch (e) {
      return reply('Gagal mencari lirik: ' + (e.message || e));
    }
    const t = (Array.isArray(list) ? list : []).find((x) => x.plainLyrics && x.plainLyrics.trim());
    if (!t) return reply(`Lirik "${q}" tidak ditemukan. Coba tulis judul + penyanyi.`);

    let text = t.plainLyrics.trim();
    const MAX = 3500; // batas aman satu pesan WhatsApp
    if (text.length > MAX) text = text.slice(0, MAX).replace(/\n[^\n]*$/, '') + '\n…(dipotong)';
    const head = `🎤 *${t.trackName}*\n${t.artistName}${t.duration ? ' • ' + fmtDur(t.duration) : ''}\n\n`;
    await sock.sendMessage(msg.key.remoteJid, { text: head + text }, { quoted: msg });
  });
}

// Catatan: !putar sudah dipakai untuk memutar foto (media.js), jadi tidak dipakai di sini.
const commands = { play, lagu: play, lirik, lyrics: lirik };

module.exports = { commands, ytDirectAudio, ytDirectVideo, ytSearch, findSong, diagnose, searchTikTok, getBuffer, fmtDur, words, abs, xfetch };
