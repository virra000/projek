// Fitur TikTok baru (memakai pencarian TikTok yang sama dengan .play, jadi kata kunci sederhana pun ketemu):
//   ttvideo <kata kunci>   cari video TikTok lalu kirim videonya (tanpa watermark kalau tersedia)
//   ttacak <kata kunci>    kirim video TikTok ACAK dari hasil pencarian (kata kunci sama, hasil beda-beda)
//   playvn <judul lagu>    sama seperti .play, tapi dikirim sebagai pesan suara (voice note)
//   tttest                 cek mandiri: apakah TikTok bisa dipakai bot sekarang (alias: cektiktok)
//   ttcari <kata kunci>    daftar 8 video TikTok teratas (judul, pembuat, durasi, jumlah tonton) tanpa mengunduh
const { waiting } = require('./react');
const play = require('./play');

const { searchTikTok, getBuffer, fmtDur, words, abs, findSong } = play;
const MAX_VIDEO_SECONDS = 3 * 60; // video lebih dari 3 menit dilewati supaya tidak kebesaran

const compact = (n) => {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + ' jt';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + ' rb';
  return String(n);
};

function relevance(v, qw) {
  const hay = ' ' + words((v.title || '') + ' ' + ((v.author && (v.author.nickname + ' ' + v.author.unique_id)) || '')).join(' ') + ' ';
  return qw.filter((w) => hay.includes(' ' + w + ' ')).length;
}

function usable(videos) {
  return videos.filter((v) => (v.play || v.hdplay || v.wmplay) && (!v.duration || Number(v.duration) <= MAX_VIDEO_SECONDS));
}

function caption(v) {
  const who = (v.author && (v.author.nickname || v.author.unique_id)) || '';
  const bits = [who && '@' + (v.author.unique_id || who), v.duration && fmtDur(v.duration), v.play_count && '▶️ ' + compact(v.play_count)].filter(Boolean);
  const title = String(v.title || '').trim().slice(0, 200);
  return `🎬 *${title || 'Video TikTok'}*\n${bits.join(' • ')}`;
}

async function sendVideo(ctx, v) {
  const { sock, msg } = ctx;
  const urls = [v.play, v.hdplay, v.wmplay].filter(Boolean).map(abs);
  let buf = null;
  let lastErr = '';
  for (const u of urls) {
    try {
      buf = await getBuffer(u);
      break;
    } catch (e) {
      lastErr = (e && e.message) || String(e);
    }
  }
  if (!buf) throw new Error('unduh video gagal (' + lastErr + ')');
  await sock.sendMessage(msg.key.remoteJid, { video: buf, mimetype: 'video/mp4', caption: caption(v) }, { quoted: msg });
}

function makeVideoCmd(random) {
  return async (ctx) => {
    const { args, reply, cfg, sock, msg } = ctx;
    const q = args.join(' ').trim();
    const name = random ? 'ttacak' : 'ttvideo';
    if (!q) return reply(`Format: ${cfg.prefix}${name} <kata kunci>\nContoh: ${cfg.prefix}${name} kucing lucu`);
    await waiting({ sock, msg, reply }, async (reply) => {
      let videos;
      try {
        videos = usable(await searchTikTok(q, { variants: [q, q + ' viral'], minResults: 8 }));
      } catch (e) {
        return reply(`Gagal mencari "${q}" di TikTok: ${(e && e.message) || e}\nCoba lagi sebentar lagi.`);
      }
      if (!videos.length) return reply(`Tidak ada video TikTok yang cocok untuk "${q}". Coba kata kunci lain.`);
      const qw = words(q);
      let order;
      if (random) {
        order = videos.slice().sort(() => Math.random() - 0.5);
      } else {
        order = videos.slice().sort((a, b) => relevance(b, qw) - relevance(a, qw) || Number(b.play_count || 0) - Number(a.play_count || 0));
      }
      let lastErr = '';
      for (const v of order.slice(0, 4)) {
        try {
          return await sendVideo(ctx, v);
        } catch (e) {
          lastErr = (e && e.message) || String(e);
        }
      }
      return reply('Video ketemu tapi gagal diunduh: ' + lastErr);
    });
  };
}

async function playvn(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const q = args.join(' ').trim();
  if (!q) return reply(`Format: ${cfg.prefix}playvn <judul lagu>\nContoh: ${cfg.prefix}playvn ruang sendiri`);
  await waiting({ sock, msg, reply }, async (reply) => {
    const { song, errors } = await findSong(q);
    if (!song) return reply(`Gagal mencari lagu "${q}" di TikTok:\n` + errors.map((e) => '• ' + e).join('\n'));
    await sock.sendMessage(msg.key.remoteJid, { audio: song.buf, mimetype: song.mimetype, ptt: true }, { quoted: msg });
  });
}

async function ttcari(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const q = args.join(' ').trim();
  if (!q) return reply(`Format: ${cfg.prefix}ttcari <kata kunci>\nContoh: ${cfg.prefix}ttcari resep ayam`);
  await waiting({ sock, msg, reply }, async (reply) => {
    let videos;
    try {
      videos = await searchTikTok(q, { variants: [q], pages: 1, minResults: 1 });
    } catch (e) {
      return reply(`Gagal mencari "${q}" di TikTok: ${(e && e.message) || e}`);
    }
    if (!videos.length) return reply(`Tidak ada hasil TikTok untuk "${q}".`);
    const qw = words(q);
    videos = videos.slice().sort((a, b) => relevance(b, qw) - relevance(a, qw) || Number(b.play_count || 0) - Number(a.play_count || 0)).slice(0, 8);
    const lines = videos.map((v, i) => {
      const who = (v.author && (v.author.unique_id || v.author.nickname)) || '?';
      return `${i + 1}. *${String(v.title || 'Tanpa judul').trim().slice(0, 70)}*\n   @${who} • ${fmtDur(v.duration) || '-'} • ▶️ ${compact(v.play_count)}`;
    });
    await sock.sendMessage(msg.key.remoteJid, { text: `🔎 *TikTok: ${q}*\n\n${lines.join('\n')}\n\nKirim videonya: ${cfg.prefix}ttvideo ${q}` }, { quoted: msg });
  });
}

// .tttest: cek apakah TikTok bisa dipakai bot sekarang (pencarian, unduh musik, unduh video)
async function tttest(ctx) {
  const { sock, msg, reply } = ctx;
  await waiting({ sock, msg, reply }, async (reply) => {
    const r = await play.diagnose();
    const head = r.ok ? '🟢 *TikTok bisa dipakai*' : '🔴 *TikTok belum bisa dipakai sekarang*';
    const tail = r.ok ? '' : '\n\nKalau ❌ di pencarian: HP mungkin tidak terhubung internet / TikTok-nya diblokir jaringan, atau layanan tikwm.com sedang down. Coba lagi beberapa menit lagi.';
    await sock.sendMessage(msg.key.remoteJid, { text: head + '\n\n' + r.lines.join('\n') + tail }, { quoted: msg });
  });
}

const commands = { tttest, cektiktok: tttest, ttvideo: makeVideoCmd(false), ttacak: makeVideoCmd(true), playvn, ttcari };

module.exports = { commands, _t: { relevance, usable, compact } };
