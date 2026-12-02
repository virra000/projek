// Tools foto & video: hd, blur, hitamputih, negatif, sepia, terang, gelap, balik, cermin, putar, kecil, kompres, pixel,
// unblur, sketsa, vignette, duotone, polaroid, glitch, oldphoto, kartun, tiltshift, crop, combo1-3 (foto atau video),
// serta khusus video: stabil, speed, slowmo, reverse, boomerang, toaudio.
// Pengolahan dikerjakan aplikasi Android (MediaFx.kt untuk foto, VideoFx.kt untuk video) lewat folder <dataDir>/conv,
// sama seperti pembuat stiker, karena bot tidak bisa memakai sharp/ffmpeg di Android.
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');

const { downloadMediaMessage } = baileys;
const normalize =
  typeof baileys.normalizeMessageContent === 'function' ? baileys.normalizeMessageContent : (m) => m;

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
const TIMEOUT_MS = 90000;
const VIDEO_TIMEOUT_MS = 10 * 60 * 1000; // video diolah frame demi frame, bisa beberapa menit
let seq = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const convDir = (cfg) => path.join(cfg.dataDir, 'conv');
const converterReady = (cfg) => fs.existsSync(path.join(convDir(cfg), '.ready'));
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// Cari media (foto/video): dari pesan itu sendiri (media + keterangan perintah) atau dari pesan yang dibalas.
function findKind(msg, kind) {
  const content = normalize(msg.message);
  if (!content) return null;
  if (content[kind]) return msg;

  const ci =
    (content.extendedTextMessage && content.extendedTextMessage.contextInfo) ||
    (content[kind] && content[kind].contextInfo);
  if (!ci || !ci.quotedMessage) return null;
  const quoted = normalize(ci.quotedMessage);
  if (!quoted || !quoted[kind]) return null;
  return {
    key: {
      remoteJid: msg.key.remoteJid,
      id: ci.stanzaId,
      fromMe: false,
      participant: ci.participant,
    },
    message: ci.quotedMessage,
  };
}
const findImage = (msg) => findKind(msg, 'imageMessage');
const findVideo = (msg) => findKind(msg, 'videoMessage');

// Titip foto ke pengolah Android lalu tunggu hasilnya (JPEG).
async function convert(cfg, op, arg, buffer, type = 'imgfx', timeoutMs = TIMEOUT_MS) {
  const dir = convDir(cfg);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, Date.now() + '-fx' + seq++);
  fs.writeFileSync(base + '.in', buffer);
  // .req ditulis paling akhir (lewat rename) sebagai tanda file sudah siap diambil
  fs.writeFileSync(base + '.tmp', JSON.stringify({ type, op, arg }));
  fs.renameSync(base + '.tmp', base + '.req');
  const t0 = Date.now();
  try {
    while (Date.now() - t0 < timeoutMs) {
      if (fs.existsSync(base + '.ok')) return fs.readFileSync(base + '.out');
      if (fs.existsSync(base + '.err')) throw new Error(fs.readFileSync(base + '.err', 'utf8'));
      await sleep(300);
    }
    throw new Error('Pengolahan terlalu lama, coba lagi.');
  } finally {
    for (const ext of ['.in', '.tmp', '.req', '.out', '.ok', '.err']) {
      try {
        fs.unlinkSync(base + ext);
      } catch (_) {}
    }
  }
}

// Ambil angka pertama dari argumen, kalau tidak ada / di luar batas pakai nilai bawaan
function numArg(args, min, max, def) {
  const a = args.find((x) => /^\d+$/.test(x));
  const n = a === undefined ? NaN : parseInt(a, 10);
  if (!isFinite(n) || n < min || n > max) return def;
  return n;
}

async function download(sock, target) {
  return downloadMediaMessage(
    target,
    'buffer',
    {},
    { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
  );
}

// opts: { op, label, usage (teks bantuan tambahan), arg(args) => angka, caption(inSize, outSize),
//         video: false = hanya foto (bawaan: foto ATAU video) }
function fx(name, opts) {
  return async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    const jid = msg.key.remoteJid;
    const p = cfg.prefix;

    if (!converterReady(cfg)) {
      return reply('Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengolah gambar bawaan Android).');
    }

    const wantVideo = opts.video !== false;
    const target = findImage(msg);
    const vtarget = !target && wantVideo ? findVideo(msg) : null;
    if (!target && !vtarget) {
      const what = wantVideo ? 'foto atau video' : 'foto';
      return reply(
        `Kirim ${what} dengan keterangan ${p}${name}${opts.usage || ''}, atau balas ${wantVideo ? 'medianya' : 'fotonya'} dengan ${p}${name}${opts.usage || ''}.`
      );
    }
    const isVideo = !!vtarget;

    let buf;
    try {
      buf = await download(sock, isVideo ? vtarget : target);
    } catch (e) {
      return reply(`Gagal mengunduh ${isVideo ? 'video' : 'foto'} dari WhatsApp. Coba kirim ulang.`);
    }
    if (!buf || !buf.length) return reply(`${isVideo ? 'Video' : 'Foto'} kosong, coba kirim ulang.`);
    if (buf.length > (isVideo ? MAX_VIDEO_BYTES : MAX_BYTES)) {
      return reply(`File terlalu besar (maksimal ${isVideo ? 30 : 15} MB).`);
    }

    await reply(
      isVideo
        ? `Sebentar, video lagi diproses (${opts.label}). Bisa 1-3 menit, maksimal video 30 detik...`
        : `Sebentar, foto lagi diproses (${opts.label})...`
    );

    let out;
    try {
      out = isVideo
        ? await convert(cfg, opts.op, opts.arg ? opts.arg(args) : 0, buf, 'vidfx', VIDEO_TIMEOUT_MS)
        : await convert(cfg, opts.op, opts.arg ? opts.arg(args) : 0, buf);
    } catch (e) {
      return reply(`Gagal memproses ${isVideo ? 'video' : 'foto'}: ` + e.message);
    }

    const caption = opts.caption
      ? opts.caption(buf.length, out.length)
      : `Selesai (${opts.label}).`;
    if (isVideo) await sock.sendMessage(jid, { video: out, caption, mimetype: 'video/mp4' }, { quoted: msg });
    else await sock.sendMessage(jid, { image: out, caption }, { quoted: msg });
  };
}

// Perintah khusus video: opts { op, label, usage, arg(args), noteSound }
function vfx(name, opts) {
  return async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    const p = cfg.prefix;
    if (!converterReady(cfg)) {
      return reply('Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengolah video bawaan Android).');
    }
    const vtarget = findVideo(msg);
    if (!vtarget) {
      return reply(`Kirim video dengan keterangan ${p}${name}${opts.usage || ''}, atau balas videonya dengan ${p}${name}${opts.usage || ''}.`);
    }
    let buf;
    try {
      buf = await download(sock, vtarget);
    } catch (e) {
      return reply('Gagal mengunduh video dari WhatsApp. Coba kirim ulang.');
    }
    if (!buf || !buf.length) return reply('Video kosong, coba kirim ulang.');
    if (buf.length > MAX_VIDEO_BYTES) return reply('File terlalu besar (maksimal 30 MB).');
    await reply(`Sebentar, video lagi diproses (${opts.label}). Bisa 1-3 menit, maksimal video 30 detik...`);
    let out;
    try {
      out = await convert(cfg, opts.op, opts.arg ? opts.arg(args) : 0, buf, 'vidfx', VIDEO_TIMEOUT_MS);
    } catch (e) {
      return reply('Gagal memproses video: ' + e.message);
    }
    await sock.sendMessage(
      msg.key.remoteJid,
      { video: out, caption: `Selesai (${opts.label}).${opts.noteSound ? ' ' + opts.noteSound : ''}`, mimetype: 'video/mp4' },
      { quoted: msg }
    );
  };
}

// Rasio crop dari argumen: 16:9, 9x16, 1:1 ... -> lebar*1000+tinggi (bawaan 1:1)
function ratioArg(args) {
  const m = String(args[0] || '').match(/^(\d{1,3})\s*[:x×]\s*(\d{1,3})$/i);
  if (!m) return 1001;
  const a = parseInt(m[1], 10);
  const b = parseInt(m[2], 10);
  return a > 0 && b > 0 && a < 1000 && b < 1000 ? a * 1000 + b : 1001;
}

const commands = {
  hd: fx('hd', { op: 'hd', label: 'HD: diperbesar dan dipertajam' }),
  blur: fx('blur', {
    op: 'blur',
    label: 'blur',
    usage: ' [1-10]',
    arg: (a) => numArg(a, 1, 10, 5),
  }),
  hitamputih: fx('hitamputih', { op: 'bw', label: 'hitam putih' }),
  negatif: fx('negatif', { op: 'negatif', label: 'negatif' }),
  sepia: fx('sepia', { op: 'sepia', label: 'sepia' }),
  terang: fx('terang', { op: 'terang', label: 'lebih terang' }),
  gelap: fx('gelap', { op: 'gelap', label: 'lebih gelap' }),
  balik: fx('balik', { op: 'flip', label: 'dibalik atas-bawah' }),
  cermin: fx('cermin', { op: 'mirror', label: 'dicerminkan kiri-kanan' }),
  putar: fx('putar', {
    op: 'rotate',
    label: 'diputar',
    usage: ' [90|180|270]',
    arg: (a) => numArg(a, 90, 270, 90),
  }),
  kecil: fx('kecil', {
    op: 'small',
    label: 'diperkecil setengah',
    caption: (i, o) => `Selesai. Ukuran file: ${kb(i)} menjadi ${kb(o)}.`,
  }),
  kompres: fx('kompres', {
    op: 'compress',
    label: 'dikompres',
    caption: (i, o) => `Selesai dikompres. Ukuran file: ${kb(i)} menjadi ${kb(o)}.`,
  }),
  pixel: fx('pixel', {
    op: 'pixel',
    label: 'pixel',
    usage: ' [4-64]',
    arg: (a) => numArg(a, 4, 64, 16),
  }),
};

// ---- Efek tambahan (foto atau video) ----
commands.unblur = fx('unblur', { op: 'unblur', label: 'dipertajam', usage: ' [1-8]', arg: (a) => numArg(a, 1, 8, 2) });
commands.sketsa = fx('sketsa', { op: 'sketch', label: 'sketsa pensil' });
commands.vignette = fx('vignette', { op: 'vignette', label: 'vignette' });
commands.duotone = fx('duotone', { op: 'duotone', label: 'duotone' });
commands.polaroid = fx('polaroid', { op: 'polaroid', label: 'polaroid' });
commands.glitch = fx('glitch', { op: 'glitch', label: 'glitch' });
commands.oldphoto = fx('oldphoto', { op: 'oldphoto', label: 'foto jadul' });
commands.kartun = fx('kartun', { op: 'cartoon', label: 'kartun' });
commands.tiltshift = fx('tiltshift', { op: 'tiltshift', label: 'tilt-shift' });
commands.crop = fx('crop', { op: 'crop', label: 'dipotong', usage: ' [rasio, mis. 16:9]', arg: ratioArg });
// combo = HD lalu pertajam berulang (versi ringan ala combo1/2/3 Romabot2026). Hanya foto.
commands.combo1 = fx('combo1', { op: 'combo', label: 'combo1: HD + pertajam', arg: () => 3, video: false });
commands.combo2 = fx('combo2', { op: 'combo', label: 'combo2: HD + pertajam kuat', arg: () => 5, video: false });
commands.combo3 = fx('combo3', { op: 'combo', label: 'combo3: HD + pertajam maksimal', arg: () => 7, video: false });

// ---- Khusus video ----
commands.stabil = vfx('stabil', {
  op: 'stabil',
  label: 'stabilisasi goyangan',
  noteSound: 'Yang diredam goyangan geser; tepi dipotong sedikit.',
});
commands.speed = vfx('speed', {
  op: 'speed',
  label: 'ubah kecepatan',
  usage: ' [0.25-8]',
  arg: (a) => {
    // terima "2", "2x", "x2", "1,5", "0.5x"
    const m = String(a.join(' ')).replace(',', '.').match(/\d+(?:\.\d+)?/);
    let v = m ? parseFloat(m[0]) : 2;
    if (!isFinite(v) || v <= 0) v = 2;
    v = Math.min(8, Math.max(0.25, v));
    return Math.max(3, Math.min(80, Math.round(v * 10)));
  },
  noteSound: 'Suara dihilangkan.',
});
commands.slowmo = vfx('slowmo', { op: 'speed', label: 'slow motion 0,5x', arg: () => 5, noteSound: 'Suara dihilangkan.' });
commands.reverse = vfx('reverse', { op: 'reverse', label: 'dibalik mundur', noteSound: 'Suara dihilangkan.' });
commands.boomerang = vfx('boomerang', { op: 'boomerang', label: 'boomerang maju-mundur', noteSound: 'Suara dihilangkan.' });


// !fps <1-60>: ubah frame per detik video (mis. 60 biar mulus, 10 biar patah-patah ala GIF). Suara tetap.
// Kalau fps tujuan lebih tinggi dari video aslinya, frame yang kurang diisi frame terdekat (durasi tetap sama).
commands.fps = async (ctx) => {
  const p = ctx.cfg.prefix;
  const n = parseInt(String(ctx.args[0] || '').replace(/fps$/i, ''), 10);
  if (!isFinite(n) || n < 1 || n > 60) {
    return ctx.reply(
      `*Ubah FPS video*\nKirim/balas video dengan ${p}fps <angka 1-60>\nContoh: ${p}fps 60 (mulus), ${p}fps 30, ${p}fps 10 (patah-patah)\n` +
        'Maksimal video 30 detik. Makin tinggi fps, makin lama prosesnya.'
    );
  }
  return vfx('fps', {
    op: 'fps',
    label: `${n} fps`,
    usage: ' <1-60>',
    arg: () => n,
  })(ctx);
};
commands.framerate = commands.fps;
commands.mulus = vfx('mulus', { op: 'fps', label: '60 fps', arg: () => 60 });

// !toaudio: ambil suara dari video (tanpa ubah kualitas)
commands.toaudio = async ({ sock, msg, reply, cfg }) => {
  if (!converterReady(cfg)) return reply('Fitur ini hanya jalan di aplikasi Bot Roma.');
  const vtarget = findVideo(msg);
  if (!vtarget) return reply(`Kirim video dengan keterangan ${cfg.prefix}toaudio, atau balas videonya dengan ${cfg.prefix}toaudio.`);
  let buf;
  try {
    buf = await download(sock, vtarget);
  } catch (e) {
    return reply('Gagal mengunduh video dari WhatsApp. Coba kirim ulang.');
  }
  if (!buf || !buf.length) return reply('Video kosong, coba kirim ulang.');
  if (buf.length > MAX_VIDEO_BYTES) return reply('File terlalu besar (maksimal 30 MB).');
  await reply('Sebentar, suara lagi diambil dari video...');
  let out;
  try {
    out = await convert(cfg, '', 0, buf, 'audiofull', VIDEO_TIMEOUT_MS);
  } catch (e) {
    return reply('Gagal mengambil suara: ' + e.message);
  }
  await sock.sendMessage(msg.key.remoteJid, { audio: out, mimetype: 'audio/mp4', ptt: false }, { quoted: msg });
};

// Nama lain yang sama fungsinya
commands.hdr = commands.hd;
commands.jernih = commands.hd;
commands.bw = commands.hitamputih;
commands.grayscale = commands.hitamputih;
commands.negative = commands.negatif;
commands.brighten = commands.terang;
commands.flip = commands.balik;
commands.mirror = commands.cermin;
commands.rotate = commands.putar;
commands.small = commands.kecil;
commands.compress = commands.kompres;
commands.pixelate = commands.pixel;
commands.sketch = commands.sketsa;
commands.cartoon = commands.kartun;
commands.fotolawas = commands.oldphoto;
commands.stabilkan = commands.stabil;
commands.stabilize = commands.stabil;
commands.balikvideo = commands.reverse;
commands.audio = commands.toaudio;

module.exports = { commands, convert, converterReady, findImage, findVideo, findKind, download };
