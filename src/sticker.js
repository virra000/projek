// Perintah stiker. Bot tidak bisa memakai sharp/ffmpeg di Android, jadi konversi gambar/video
// dititipkan ke aplikasi Android (StickerConverter.kt) lewat folder <dataDir>/conv.
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const { waiting } = require('./react');
const soundpatch = require('./soundpatch');
const { addExif } = require('./exif');
const promo = require('./promo');
const store = require('./store');
const { fixOgg } = require('./oggfix');

const patchOk = soundpatch.install();

const { downloadMediaMessage } = baileys;
const normalize =
  typeof baileys.normalizeMessageContent === 'function' ? baileys.normalizeMessageContent : (m) => m;

const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 150000;
let seq = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const convDir = (cfg) => path.join(cfg.dataDir, 'conv');
const converterReady = (cfg) => fs.existsSync(path.join(convDir(cfg), '.ready'));

// Cari foto/video: bisa dari pesan itu sendiri (kiriman dengan keterangan perintah)
// atau dari pesan yang dibalas (reply).
function findMedia(msg) {
  const content = normalize(msg.message);
  if (!content) return null;
  if (content.imageMessage) return { kind: 'image', msg };
  if (content.videoMessage) return { kind: 'video', msg };

  const ci =
    (content.extendedTextMessage && content.extendedTextMessage.contextInfo) ||
    (content.imageMessage && content.imageMessage.contextInfo) ||
    (content.videoMessage && content.videoMessage.contextInfo);
  if (!ci || !ci.quotedMessage) return null;
  const quoted = normalize(ci.quotedMessage);
  if (!quoted) return null;
  const kind = quoted.imageMessage ? 'image' : quoted.videoMessage ? 'video' : null;
  if (!kind) return null;
  return {
    kind,
    msg: {
      key: {
        remoteJid: msg.key.remoteJid,
        id: ci.stanzaId,
        fromMe: false,
        participant: ci.participant,
      },
      message: ci.quotedMessage,
    },
  };
}

// Titip file ke konverter Android lalu tunggu hasilnya.
// Jenis hasil yang berupa stiker -> otomatis diberi nama pack/author (exif.js)
const STICKER_TYPES = new Set(['image', 'video', 'brat', 'bratvid']);

async function convert(cfg, type, buffer, crop, extra) {
  const dir = convDir(cfg);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, Date.now() + '-' + seq++);
  fs.writeFileSync(base + '.in', buffer);
  // Audio pendamping (mis. suara stiker bersuara untuk !tomedia) dititip sebagai file .aud, bukan di JSON
  const meta = Object.assign({ type, crop: !!crop }, extra || {});
  if (meta.audio) fs.writeFileSync(base + '.aud', meta.audio);
  delete meta.audio;
  // .req ditulis paling akhir (lewat rename) sebagai tanda file sudah siap diambil
  fs.writeFileSync(base + '.tmp', JSON.stringify(meta));
  fs.renameSync(base + '.tmp', base + '.req');
  const t0 = Date.now();
  try {
    while (Date.now() - t0 < TIMEOUT_MS) {
      if (fs.existsSync(base + '.ok')) {
        const out = fs.readFileSync(base + '.out');
        return STICKER_TYPES.has(type) ? addExif(out) : out;
      }
      if (fs.existsSync(base + '.err')) throw new Error(fs.readFileSync(base + '.err', 'utf8'));
      await sleep(300);
    }
    throw new Error('Konversi terlalu lama, coba lagi.');
  } finally {
    for (const ext of ['.in', '.aud', '.vid', '.tmp', '.req', '.out', '.ok', '.err']) {
      try {
        fs.unlinkSync(base + ext);
      } catch (_) {}
    }
  }
}

// Kalau konversi kena "terlalu lama"/"macet" (HP sedang sibuk), coba sekali lagi dengan mode cepat.
const isSlow = (e) => /terlalu lama|macet/i.test((e && e.message) || '');
async function convertRetry(cfg, type, buf, crop, extra) {
  try {
    return await convert(cfg, type, buf, crop, extra);
  } catch (e) {
    if (!isSlow(e)) throw e;
    const fast = Object.assign({}, extra || {});
    delete fast.smooth; // mode cepat (maks 5 detik)
    return await convert(cfg, type, buf, crop, fast);
  }
}

async function makeSticker({ sock, msg, args, reply, cfg }, withSound) {
  const jid = msg.key.remoteJid;
  const p = cfg.prefix;

  if (!converterReady(cfg)) {
    return reply('Fitur stiker hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
  }

  const media = findMedia(msg);
  if (!media) {
    return reply(
      `Kirim foto/video dengan keterangan ${p}${withSound ? 'stikersuara' : 'stiker'}, ` +
        `atau balas foto/video dengan ${p}${withSound ? 'stikersuara' : 'stiker'}.\n` +
        `Tambahkan kata *crop* supaya gambar memenuhi stiker (dipotong).`
    );
  }
  if (withSound && media.kind !== 'video') {
    return reply('Stiker bersuara butuh video (foto tidak punya suara). Pakai video atau GIF.');
  }

  const crop = args.some((a) => /^(crop|penuh)$/i.test(a));
  // Penanda proses lewat reaksi ⏳ → ✅ (❌ kalau gagal), bukan balasan "Sebentar..."
  return waiting({ sock, msg, reply }, async (reply) => {
    let buf;
    try {
      buf = await downloadMediaMessage(
        media.msg,
        'buffer',
        {},
        { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
      );
    } catch (e) {
      return reply('Gagal mengunduh media dari WhatsApp. Coba kirim ulang.');
    }
    if (!buf || !buf.length) return reply('Media kosong, coba kirim ulang.');
    if (buf.length > MAX_BYTES) return reply('File terlalu besar (maksimal 15 MB).');

    let webp;
    try {
      webp = await convert(cfg, media.kind, buf, crop);
    } catch (e) {
      return reply('Gagal membuat stiker: ' + e.message);
    }

    await sock.sendMessage(jid, { sticker: webp, isAnimated: media.kind === 'video' }, { quoted: msg });

    if (withSound) {
      // WhatsApp tidak mendukung suara di dalam stiker, jadi suaranya dikirim sebagai pesan audio terpisah.
      try {
        const audio = await convert(cfg, 'audio', buf, false);
        await sock.sendMessage(jid, { audio, mimetype: 'audio/mp4', ptt: false }, { quoted: msg });
      } catch (e) {
        await reply('Stikernya sudah jadi, tapi suaranya gagal diambil: ' + e.message);
      }
    }
  });
}

// ---------- !stikeraudio: stiker yang suaranya menyatu (fitur baru WhatsApp) ----------

// Cari audio/VN yang dibalas (kalau ada). Dipakai kalau suara mau diganti/digabung dari audio terpisah.
function findQuotedAudio(msg) {
  const content = normalize(msg.message);
  if (!content) return null;
  const ci =
    (content.extendedTextMessage && content.extendedTextMessage.contextInfo) ||
    (content.imageMessage && content.imageMessage.contextInfo) ||
    (content.videoMessage && content.videoMessage.contextInfo);
  if (!ci || !ci.quotedMessage) return null;
  const quoted = normalize(ci.quotedMessage);
  if (!quoted || !quoted.audioMessage) return null;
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

// Daftar kolom StickerMessage yang dikenal library Baileys terpasang (untuk diagnosis).
function stickerFields() {
  const S = baileys.proto && baileys.proto.Message && baileys.proto.Message.StickerMessage;
  if (!S) return { all: [] };
  return { all: Object.keys(S.prototype).filter((k) => !k.startsWith('_') && typeof S.prototype[k] !== 'function') };
}

// Lama audio Ogg dari granule position halaman terakhir (Opus selalu 48 kHz).
function oggSeconds(buf) {
  try {
    const i = buf.lastIndexOf('OggS');
    if (i < 0) return 0;
    const granule = Number(buf.readBigUInt64LE(i + 6));
    return granule > 0 ? granule / 48000 : 0;
  } catch (_) {
    return 0;
  }
}


// ---------- Diagnosis stiker bersuara (!stikeraudio tes) ----------
// Bedah file Ogg/Opus: apakah kepala, jumlah kanal, pre-skip, dan lama (granule) masuk akal.
function oggInfo(buf) {
  try {
    let p = 0;
    let pages = 0;
    let head = '';
    let tagsSeen = false;
    let lastGranule = 0;
    let eos = false;
    let serials = new Set();
    let preskip = 0;
    while (p + 27 <= buf.length && buf.toString('ascii', p, p + 4) === 'OggS') {
      const type = buf[p + 5];
      const granule = Number(buf.readBigInt64LE(p + 6));
      serials.add(buf.readUInt32LE(p + 14));
      const nseg = buf[p + 26];
      let body = 0;
      for (let i = 0; i < nseg; i++) body += buf[p + 27 + i];
      const start = p + 27 + nseg;
      if (pages === 0 && buf.toString('ascii', start, start + 8) === 'OpusHead') {
        const ch = buf[start + 9];
        preskip = buf.readUInt16LE(start + 10);
        const rate = buf.readUInt32LE(start + 12);
        const map = buf[start + 18];
        head = `OpusHead: ${ch} kanal, pre-skip ${preskip}, rate ${rate}, mapping ${map}`;
      }
      if (buf.toString('ascii', start, start + 8) === 'OpusTags') tagsSeen = true;
      if (granule >= 0) lastGranule = granule;
      if (type & 4) eos = true;
      pages++;
      p = start + body;
    }
    const secs = lastGranule > 0 ? (lastGranule - preskip) / 48000 : 0;
    return (
      `Ogg: ${pages} halaman, ${head || 'OpusHead TIDAK ditemukan'}, OpusTags ${tagsSeen ? 'ada' : 'TIDAK ada'}, ` +
      `penanda akhir ${eos ? 'ada' : 'TIDAK ada'}, aliran ${serials.size}, lama ${secs.toFixed(2)} dtk`
    );
  } catch (e) {
    return 'Ogg tidak terbaca: ' + e.message;
  }
}

// Jumlah frame dan total durasi (ms) stiker WebP animasi.
function webpAnim(buf) {
  try {
    let p = 12;
    let frames = 0;
    let ms = 0;
    while (p + 8 <= buf.length) {
      const id = buf.toString('ascii', p, p + 4);
      const size = buf.readUInt32LE(p + 4);
      if (id === 'ANMF') {
        frames++;
        ms += buf.readUIntLE(p + 8 + 12, 3);
      }
      p += 8 + size + (size & 1);
    }
    return { frames, ms };
  } catch (_) {
    return { frames: 0, ms: 0 };
  }
}

// Stiker bersuara maksimal 10 detik; video/audio yang lebih panjang dipotong otomatis (tanpa dipercepat)
const SOUND_MAX_MS = 10000;

async function makeSoundSticker({ sock, msg, args, reply, cfg }) {
  const jid = msg.key.remoteJid;
  const p = cfg.prefix;

  // !stikeraudio cek -> diagnosis tambalan
  if (args[0] && /^(cek|info)$/i.test(args[0])) {
    const t = soundpatch.selfTest();
    const f = stickerFields();
    return reply(
      `Tambalan stiker bersuara: ${patchOk ? 'terpasang' : 'GAGAL dipasang'}\n` +
        `Uji encode field 26: ${t.ok ? 'lolos (' + t.bytes + ' byte)' : 'gagal: ' + t.why}\n` +
        `Pengubah Android: ${converterReady(cfg) ? 'siap' : 'belum siap'}\n\n` +
        `Kolom StickerMessage di Baileys ini:\n${f.all.join(', ') || '(tidak terbaca)'}`
    );
  }

  if (!converterReady(cfg)) {
    return reply('Fitur stiker hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
  }

  const media = findMedia(msg);
  const audioMsg = findQuotedAudio(msg);
  if (!media) {
    return reply(
      `Cara pakai ${p}stikeraudio:\n` +
        `(juga bisa diketik ${p}sa) Maksimal 10 detik, yang lebih panjang otomatis dipotong (tidak dipercepat).\n` +
        `1. Balas video/GIF dengan ${p}stikeraudio (suara diambil dari video itu), atau\n` +
        `2. Kirim foto/video dengan keterangan ${p}stikeraudio sambil membalas audio/VN (suara dari audio itu).\n` +
        `Tambahkan kata *crop* supaya gambar memenuhi stiker, *tes* untuk laporan diagnosis, *polos* untuk bentuk tanpa pembungkus.`
    );
  }
  if (media.kind === 'image' && !audioMsg) {
    return reply('Foto tidak punya suara. Balas audio/VN sambil mengirim foto ini, atau pakai video.');
  }

  const crop = args.some((a) => /^(crop|penuh)$/i.test(a));
  const diag = args.some((a) => /^(tes|uji|diag)$/i.test(a));
  return waiting({ sock, msg, reply }, async (reply) => {
    const dl = (m) =>
      downloadMediaMessage(m, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage });

    let visual, soundSrc;
    try {
      visual = await dl(media.msg);
      soundSrc = audioMsg ? await dl(audioMsg) : visual;
    } catch (e) {
      return reply('Gagal mengunduh media dari WhatsApp. Coba kirim ulang.');
    }
    if (!visual || !visual.length) return reply('Media kosong, coba kirim ulang.');
    if (visual.length > MAX_BYTES || soundSrc.length > MAX_BYTES) return reply('File terlalu besar (maksimal 15 MB).');

    // Audio (Ogg/Opus, syarat stiker bersuara) dikerjakan bersamaan dengan stikernya, bukan menunggu giliran.
    let opus = null;
    let opusErr = '';
    let opusFixed = false;
    const opusJob = convert(cfg, 'opus', soundSrc, false, { maxMs: SOUND_MAX_MS }).then(
      (b) => ({ b }),
      (e) => ({ e })
    );

    let webp;
    try {
      webp = await convertRetry(cfg, media.kind, visual, crop, media.kind === 'video' ? { smooth: true, maxMs: SOUND_MAX_MS } : undefined);
    } catch (e) {
      await opusJob;
      return reply('Gagal membuat stiker: ' + e.message);
    }

    const oj = await opusJob;
    if (oj.b) opus = oj.b;
    else opusErr = oj.e.message;
    // Tulis ulang Ogg/Opus dari Android supaya header, durasi, penanda akhir, dan CRC-nya baku.
    // Kalau gagal, pakai file asli apa adanya.
    if (opus) {
      try {
        const fx = fixOgg(opus);
        opus = fx.buf;
        opusFixed = true;
      } catch (e) {
        opusErr = 'perapian Ogg gagal: ' + e.message;
      }
    }

    if (opus && patchOk) {
      try {
        const upOpt = { upload: sock.waUploadToServer };
        const prepared = await baileys.prepareWAMessageMedia(
          { sticker: webp, isAnimated: media.kind === 'video' },
          upOpt
        );
        const seconds = Math.max(1, Math.round(oggSeconds(opus) || 5));
        // seconds diisi sendiri supaya Baileys tidak mencoba menghitung lewat library tambahan
        const audioPrepared = await baileys.prepareWAMessageMedia(
          { audio: opus, mimetype: 'audio/ogg; codecs=opus', ptt: false, seconds },
          upOpt
        );
        const stickerMessage = prepared.stickerMessage;
        const audioMessage = Object.assign({}, audioPrepared.audioMessage, { seconds, ptt: false });
        // bawaan: bungkus field 134 (sesuai stiker asli). Kata 'polos' = field 26 saja tanpa pembungkus.
        const wrap = !args.some((a) => /^polos$/i.test(a));
        soundpatch.attachAudio(stickerMessage, audioMessage, { wrap });
        // Tampil "Diteruskan" dari saluran, sama seperti semua balasan bot lain
        await promo.ensure(sock).catch(() => {});
        const fwd = promo.forwardInfo();
        if (fwd) stickerMessage.contextInfo = Object.assign({}, stickerMessage.contextInfo, fwd);
        const full = baileys.generateWAMessageFromContent(
          jid,
          { stickerMessage },
          { userJid: sock.user.id, quoted: msg }
        );
        await sock.relayMessage(jid, full.message, { messageId: full.key.id });
        // Catat suaranya (id pesan + hash stiker) supaya .antistroll cek / .tomedia bisa membacanya walau dibalas, diteruskan, atau bot restart
        try {
          const rawAudio = Buffer.from(baileys.proto.Message.AudioMessage.encode(baileys.proto.Message.AudioMessage.fromObject(audioMessage)).finish());
          store.saveSound(soundKeys(stickerMessage, full.key.id, jid), rawAudio);
        } catch (_) {}
        if (diag) {
          const anim = webpAnim(webp);
          const aSec = oggSeconds(opus);
          await reply(
            'Hasil uji stiker bersuara:\n' +
              `Bentuk: ${wrap ? 'dibungkus field 134' : 'polos (field 26)'}\n` +
              `Ogg dirapikan ulang: ${opusFixed ? 'ya' : 'tidak (pakai file asli)'}\n` +
              `Stiker: ${webp.length} byte, ${anim.frames} frame, ${anim.ms} ms\n` +
              `Audio: ${opus.length} byte, ${aSec.toFixed(2)} dtk, selisih ${Math.round(aSec * 1000 - anim.ms)} ms\n` +
              oggInfo(opus) + '\n\n' +
              'Audio yang sama dikirim sebagai pesan suara di bawah. Coba putar: kalau yang ini bisa, ' +
              'berarti file audionya benar dan masalahnya di cara menempel ke stiker.'
          );
          await sock.sendMessage(jid, { audio: opus, mimetype: 'audio/ogg; codecs=opus', ptt: false, seconds }, { quoted: msg });
        }
        return;
      } catch (e) {
        opusErr = 'gagal kirim: ' + e.message;
      }
    }

    // Cadangan: stiker biasa + audio terpisah (stiker biasa + audio)
    await sock.sendMessage(jid, { sticker: webp, isAnimated: media.kind === 'video' }, { quoted: msg });
    try {
      const audio = await convert(cfg, 'audio', soundSrc, false, { maxMs: SOUND_MAX_MS });
      await sock.sendMessage(jid, { audio, mimetype: 'audio/mp4', ptt: false }, { quoted: msg });
    } catch (e) {
      opusErr += ' / audio cadangan gagal: ' + e.message;
    }
    return reply(
      'Stiker bersuara asli gagal dibuat (' + (opusErr || (patchOk ? 'tidak diketahui' : 'tambalan tidak terpasang')) + '), ' +
        'jadi dikirim sebagai stiker + audio terpisah. Cek dengan ' + p + 'stikeraudio cek'
    );
  });
}

// ---------- !debugpesan: lihat struktur pesan yang dibalas (untuk diagnosis) ----------
// Hanya nama kolom + jenis/nilai pendek. URL, kunci media, dan isi biner TIDAK ditampilkan.
function describe(v, depth) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  if (typeof v === 'string') return `teks(${v.length})`;
  if (v instanceof Uint8Array || (v && v.type === 'Buffer')) return `bytes(${v.length || (v.data && v.data.length) || 0})`;
  if (typeof v === 'object' && typeof v.toNumber === 'function') return String(v.toNumber());
  if (Array.isArray(v)) return `daftar(${v.length})`;
  if (typeof v === 'object') {
    if (depth <= 0) return '{...}';
    const lines = [];
    for (const k of Object.keys(v)) {
      if (v[k] === null || v[k] === undefined) continue;
      const val = v[k];
      if (typeof val === 'object' && !(val instanceof Uint8Array) && !Array.isArray(val) && typeof val.toNumber !== 'function' && val.type !== 'Buffer') {
        lines.push(`${k}:\n` + describe(val, depth - 1).split('\n').map((l) => '  ' + l).join('\n'));
      } else if (k === 'mimetype') {
        lines.push(`${k}: ${val}`);
      } else {
        lines.push(`${k}: ${describe(val, depth - 1)}`);
      }
    }
    return lines.join('\n');
  }
  return typeof v;
}

// Dipanggil index.js untuk pesan masuk yang punya field tak dikenal Baileys (mode tangkap).
async function onUnknown(sock, msg) {
  const cap = soundpatch.getCapture();
  if (!cap || cap.jid !== msg.key.remoteJid) return;
  const m = msg.message;
  const parts = [];
  if (m.__unk) {
    for (const u of m.__unk) {
      parts.push(`Level atas, field ${u.field}:` + (u.data ? '\n' + soundpatch.dumpTree(u.data, 1).join('\n') : ' ' + (u.value ?? u.len)));
    }
  }
  const st = m.stickerMessage;
  if (st && st.__unk) {
    for (const u of st.__unk) {
      parts.push(`stickerMessage, field ${u.field}:` + (u.data ? '\n' + soundpatch.dumpTree(u.data, 1).join('\n') : ' ' + (u.value ?? u.len)));
    }
  }
  if (!parts.length) return;
  soundpatch.setCapture(null);
  await sock.sendMessage(msg.key.remoteJid, { text: 'Struktur mentah pesan masuk:\n' + parts.join('\n').slice(0, 3500) }, { quoted: msg });
}

async function debugPesan({ msg, reply, cfg, args }) {
  if (args && /^tangkap$/i.test(args[0] || '')) {
    soundpatch.setCapture(msg.key.remoteJid, 5 * 60 * 1000);
    return reply('Mode tangkap aktif 5 menit. Kirim stiker bersuara ASLI (jangan di-reply) ke chat ini, nanti strukturnya saya tampilkan.');
  }
  const content = msg.message;
  const ci =
    content &&
    ((content.extendedTextMessage && content.extendedTextMessage.contextInfo) ||
      (content.imageMessage && content.imageMessage.contextInfo) ||
      (content.videoMessage && content.videoMessage.contextInfo));
  if (!ci || !ci.quotedMessage) {
    return reply(`Balas pesan dengan ${cfg.prefix}debugpesan, atau ketik ${cfg.prefix}debugpesan tangkap lalu kirim stiker bersuara asli ke chat ini.`);
  }
  const f = stickerFields();
  const unk = [];
  const qm = ci.quotedMessage;
  if (qm.__unk) unk.push('Level pesan:\n' + soundpatch.describeUnknown(qm.__unk));
  if (qm.stickerMessage && qm.stickerMessage.__unk) {
    unk.push('Dalam stickerMessage:\n' + soundpatch.describeUnknown(qm.stickerMessage.__unk));
  }
  const out =
    'Struktur pesan yang dibalas:\n' +
    describe(ci.quotedMessage, 5) +
    '\n\nField tak dikenal Baileys (kemungkinan suara): ' +
    (unk.length ? '\n' + unk.join('\n') : 'tidak ada') +
    '\n\nKolom StickerMessage di Baileys: ' +
    (f.all.join(', ') || '(tidak terbaca)');
  return reply(out.slice(0, 3500));
}


// ---------- !brat / !bratvid: stiker teks ala "brat" ----------
const BRAT_THEMES = {
  hijau: { bg: '8ACE00', fg: '000000' },
  putih: { bg: 'FFFFFF', fg: '000000' },
  hitam: { bg: '1A1A1A', fg: 'FFFFFF' },
  pink: { bg: 'FFB6C1', fg: '5C1A2E' },
  biru: { bg: 'AEE4F8', fg: '0A3550' },
  mint: { bg: 'B7F5D8', fg: '1A4A35' },
  kuning: { bg: 'FFF3A3', fg: '4A3800' },
  ungu: { bg: 'D8B4FE', fg: '3B0764' },
  peach: { bg: 'FECBA1', fg: '7C2D12' }
};
const BRAT_MAX = 250;

async function makeBrat({ sock, msg, args, reply, cfg }, animated) {
  const p = cfg.prefix;
  const cmd = animated ? 'bratvid' : 'brat';
  if (args[0] && /^(tema|theme|warna)$/i.test(args[0])) {
    return reply(`Tema ${p}${cmd}: ${Object.keys(BRAT_THEMES).join(', ')}\nContoh: ${p}${cmd} hitam aku lagi capek`);
  }
  if (!converterReady(cfg)) {
    return reply('Fitur stiker hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
  }

  let words = args.slice();
  let theme = BRAT_THEMES.putih; // bawaan: latar putih, teks hitam
  if (words.length > 1 && BRAT_THEMES[words[0].toLowerCase()]) theme = BRAT_THEMES[words.shift().toLowerCase()];
  let text = words.join(' ').trim();

  // Tanpa teks: pakai isi pesan yang dibalas
  if (!text) {
    const content = normalize(msg.message);
    const ci = content && content.extendedTextMessage && content.extendedTextMessage.contextInfo;
    const q = ci && ci.quotedMessage && normalize(ci.quotedMessage);
    text = (q && (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || '')) || '';
    text = text.trim();
  }
  if (!text) {
    return reply(
      `Cara pakai:\n${p}${cmd} teksnya di sini\n${p}${cmd} hitam teksnya (pilih tema, lihat: ${p}${cmd} tema)\n` +
        `atau balas pesan teks dengan ${p}${cmd}.` + (animated ? '\n(Kata muncul satu per satu.)' : '')
    );
  }
  if (text.length > BRAT_MAX) return reply(`Teks terlalu panjang (maksimal ${BRAT_MAX} huruf).`);

  return waiting({ sock, msg, reply }, async (reply) => {
    let webp;
    try {
      webp = await convert(cfg, animated ? 'bratvid' : 'brat', Buffer.from(text.toLowerCase(), 'utf8'), false, theme);
    } catch (e) {
      return reply('Gagal membuat stiker brat: ' + e.message);
    }
    await sock.sendMessage(msg.key.remoteJid, { sticker: webp, isAnimated: animated }, { quoted: msg });
  });
}

// ---------- !tomedia: stiker (foto/video/bersuara) -> foto/video biasa ----------
// Stiker dari pesan itu sendiri atau dari pesan yang dibalas.
function findSticker(msg) {
  const content = normalize(msg.message);
  if (!content) return null;
  if (content.stickerMessage) return { sticker: content.stickerMessage, msg };
  const ci =
    (content.extendedTextMessage && content.extendedTextMessage.contextInfo) ||
    (content.imageMessage && content.imageMessage.contextInfo) ||
    (content.videoMessage && content.videoMessage.contextInfo);
  if (!ci || !ci.quotedMessage) return null;
  const quoted = normalize(ci.quotedMessage);
  if (!quoted || !quoted.stickerMessage) return null;
  return {
    sticker: quoted.stickerMessage,
    msg: {
      key: {
        remoteJid: msg.key.remoteJid,
        id: ci.stanzaId,
        fromMe: false,
        participant: ci.participant,
      },
      message: ci.quotedMessage,
    },
  };
}

// File WebP animasi: header VP8X dengan bit animasi (0x02)
function isAnimatedWebp(buf) {
  return buf.length > 21 && buf.toString('ascii', 12, 16) === 'VP8X' && (buf[20] & 0x02) !== 0;
}

// Suara stiker bersuara WhatsApp = AudioMessage di field 26 StickerMessage (dibuang Baileys, dicatat soundpatch di __unk).
// Dua kemungkinan letak: langsung di stickerMessage, atau dibungkus Message{134:{1:Message{26:stickerMessage}}}.
function findStickerAudio(found) {
  try {
    const A = soundpatch.AUDIO_FIELD;
    const st = found.sticker;
    const direct = st && st.__unk && st.__unk.find((x) => x.field === A && x.data);
    if (direct) return direct.data;
    const m = found.msg && found.msg.message;
    const wrap = m && m.__unk && m.__unk.find((x) => x.field === 134 && x.data);
    if (wrap) {
      const one = (buf, f) => {
        const r = soundpatch.scanFields(buf, 0, buf.length, (x) => x === f).find((x) => x.wire === 2 && x.data);
        return r ? r.data : null;
      };
      const inner = one(wrap.data, 1); // Message
      const stk = inner && one(inner, 26); // stickerMessage
      const a = stk ? one(stk, A) : null; // audioMessage
      if (a) return a;
    }
    // Cadangan: WhatsApp bisa menaruh suara di nomor field lain. Cari AudioMessage di SEMUA field tak dikenal
    // (di stiker maupun di level atas pesan, termasuk yang bersarang).
    const looksAudio = (buf) => {
      try {
        const am = baileys.proto.Message.AudioMessage.decode(buf);
        const mt = String(am.mimetype || '');
        return mt.startsWith('audio') && (am.directPath || am.url) && am.mediaKey && am.mediaKey.length ? true : false;
      } catch (_) {
        return false;
      }
    };
    const dig = (buf, depth) => {
      if (!buf || depth > 4) return null;
      let fields;
      try {
        fields = soundpatch.scanFields(buf, 0, buf.length, () => true);
      } catch (_) {
        return null;
      }
      for (const x of fields) {
        if (x.wire !== 2 || !x.data || !x.data.length) continue;
        if (looksAudio(x.data)) return x.data;
        const r = dig(x.data, depth + 1);
        if (r) return r;
      }
      return null;
    };
    const lists = [(st && st.__unk) || [], (m && m.__unk) || []];
    for (const l of lists) {
      for (const x of l) {
        if (x.wire !== 2 || !x.data) continue;
        if (looksAudio(x.data)) return x.data;
        const r = dig(x.data, 1);
        if (r) return r;
      }
    }
    return null;
  } catch (_) {
    return null;
  }
}

async function downloadStickerAudio(raw) {
  const am = baileys.proto.Message.AudioMessage.decode(raw);
  const stream = await baileys.downloadContentFromMessage(am, 'audio');
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

// Audio mentah (protobuf AudioMessage) dari pesan stiker bersuara, atau null kalau stikernya biasa.
// Untuk .antistroll: allowQuoted=false hanya memeriksa stiker di pesan itu sendiri (bukan stiker yang dibalas).
// allowQuoted=true juga memeriksa stiker yang dibalas. WhatsApp sering membuang suara dari salinan stiker di dalam
// balasan, jadi kalau tidak ketemu di sana, dicari di pesan ASLI yang disimpan bot (store.js, hanya di memori).
function ownAudio(m) {
  const c = normalize(m.message);
  // Stiker bersuara yang dibungkus field 134 tidak punya stickerMessage di tingkat atas, itu ditangani findStickerAudio
  return findStickerAudio({ sticker: (c && c.stickerMessage) || null, msg: m });
}
function quotedOf(msg) {
  const c = normalize(msg.message);
  const ci =
    c &&
    ((c.extendedTextMessage && c.extendedTextMessage.contextInfo) ||
      (c.imageMessage && c.imageMessage.contextInfo) ||
      (c.videoMessage && c.videoMessage.contextInfo));
  if (!ci || !ci.quotedMessage) return null;
  return {
    key: { remoteJid: msg.key.remoteJid, id: ci.stanzaId, fromMe: false, participant: ci.participant },
    message: ci.quotedMessage,
  };
}
function storedAudio(id) {
  try {
    const o = id && store.get(id);
    return o && o.message ? ownAudio(o) : null;
  } catch (_) {
    return null;
  }
}

// ---- Indeks suara (tahan restart, tahan salinan yang suaranya dibuang WhatsApp) ----
const hx = (b) => (b && b.length ? Buffer.from(b).toString('hex') : null);
function soundKeys(stk, id, jid) {
  const k = [];
  if (jid) k.push('last:' + jid);
  if (id) k.push('id:' + id);
  if (stk) {
    const a = hx(stk.fileSha256);
    const b = hx(stk.fileEncSha256);
    if (a) k.push('sha:' + a);
    if (b) k.push('enc:' + b);
  }
  return k;
}
// Catat suara stiker bersuara: dari pesan masuk/keluar apa pun, dan dari stiker buatan bot sendiri.
function rememberSound(msg, raw) {
  try {
    const c = normalize(msg.message);
    let stk = c && c.stickerMessage;
    if (!stk && msg.message) {
      // dibungkus field 134: hash stiker ada di dalam bungkusan, tidak terbaca Baileys -> cukup id pesan
      stk = null;
    }
    store.saveSound(soundKeys(stk, msg.key && msg.key.id, msg.key && msg.key.remoteJid), raw || ownAudio(msg));
  } catch (_) {}
}
// Catatan struktur mentah tiap stiker yang masuk (di memori), untuk diagnosis .antistroll cek
const stickerInfo = new Map();
function noteSticker(msg) {
  try {
    const c = normalize(msg.message);
    if (!c || !c.stickerMessage) return;
    const st = c.stickerMessage;
    const lines = ['jenis pesan: ' + Object.keys(msg.message).join(','), 'kolom stiker terisi: ' + Object.keys(st).filter((k) => st[k] !== null && st[k] !== undefined && st[k] !== '' && !(Array.isArray(st[k]) && !st[k].length)).join(',')];
    const dump = (label, list) => {
      if (!list || !list.length) return;
      for (const u of list) {
        lines.push(label + ' field ' + u.field + ': ' + (u.wire === 0 ? 'angka ' + u.value : u.len + ' byte'));
        if (u.data && u.len < 100000) {
          try { lines.push(...soundpatch.dumpTree(u.data, 1).slice(0, 12)); } catch (_) {}
        }
      }
    };
    dump('stiker', st.__unk);
    dump('level atas', msg.message.__unk);
    if (lines.length === 2) lines.push('tidak ada field tak dikenal (tidak ada data suara yang ikut terkirim)');
    const txt = lines.join('\n').slice(0, 1500);
    stickerInfo.set(msg.key.id, txt);
    stickerInfo.set('last:' + msg.key.remoteJid, txt);
    if (stickerInfo.size > 300) stickerInfo.delete(stickerInfo.keys().next().value);
  } catch (e) {
    try { stickerInfo.set('last:' + msg.key.remoteJid, 'galat mencatat struktur: ' + ((e && e.message) || e)); } catch (_) {}
  }
}
function indexSound(msg) {
  try {
    noteSticker(msg);
    const raw = ownAudio(msg);
    if (raw) rememberSound(msg, raw);
  } catch (_) {}
}
function indexedAudio(found) {
  try {
    const stk = found && found.sticker;
    const id = found && found.msg && found.msg.key && found.msg.key.id;
    for (const k of soundKeys(stk, id, null)) {
      const r = store.getSound(k);
      if (r) return r;
    }
  } catch (_) {}
  return null;
}
// Cadangan .antistroll cek: stiker bersuara terakhir yang tercatat di chat ini + info diagnosa
function lastSoundIn(jid) {
  try { return store.getSound('last:' + jid); } catch (_) { return null; }
}
function soundDebug(msg) {
  try {
    const q = quotedOf(msg);
    const qc = q && normalize(q.message);
    const stk = qc && qc.stickerMessage;
    const types = q && q.message ? Object.keys(q.message).join(',') : '-';
    const keys = soundKeys(stk, q && q.key.id, null);
    const raw = (q && stickerInfo.get(q.key.id)) || '';
    const info = raw ? '\n\nStruktur stiker saat masuk:\n' + raw : '\n\n(Struktur stiker ini tidak tercatat: stiker masuk sebelum bot dijalankan ulang.)';
    return `Info: id dibalas ${q ? q.key.id : '-'}, jenis ${types}, hash stiker ${stk && stk.fileSha256 ? 'ada' : 'tidak ada'}, tercatat ${keys.filter((k) => store.getSound(k)).length}/${keys.length}, suara terakhir chat ${lastSoundIn(msg.key.remoteJid) ? 'ada' : 'tidak ada'}${info}`;
  } catch (e) { return 'Info: ' + e.message; }
}
// Mencari suara untuk stiker (di pesan itu sendiri atau yang dibalas): salinan asli -> cache -> indeks suara
function soundOf(msg, allowQuoted) {
  try {
    const own = ownAudio(msg);
    if (own) return own;
    const c = normalize(msg.message);
    if (!allowQuoted) {
      // stiker biasa tanpa suara terbaca (mis. setelah restart): coba indeks lewat hash/id-nya
      return c && c.stickerMessage ? indexedAudio({ sticker: c.stickerMessage, msg }) : null;
    }
    const q = quotedOf(msg);
    if (!q) return null;
    const qc = normalize(q.message);
    return ownAudio(q) || storedAudio(q.key.id) || indexedAudio({ sticker: qc && qc.stickerMessage, msg: q });
  } catch (_) {
    return null;
  }
}

// !tomedia: stiker (foto/video) -> foto/video biasa. Stiker bersuara -> video biasa DENGAN suaranya.
async function makeToMedia({ sock, msg, reply, cfg }) {
  const p = cfg.prefix;
  if (!converterReady(cfg)) {
    return reply('Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
  }
  const found = findSticker(msg);
  if (!found) {
    return reply(`Balas stiker (foto, video, atau stiker bersuara) dengan ${p}tomedia untuk dijadikan foto/video biasa.`);
  }
  return waiting({ sock, msg, reply }, async (reply) => {
    let buf;
    try {
      buf = await downloadMediaMessage(
        found.msg,
        'buffer',
        {},
        { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
      );
    } catch (e) {
      return reply('Gagal mengunduh stiker dari WhatsApp. Coba kirim ulang.');
    }
    if (!buf || !buf.length) return reply('Stiker kosong, coba kirim ulang.');

    const animated = !!found.sticker.isAnimated || isAnimatedWebp(buf);
    // Suara ikut dibawa kalau stikernya bersuara
    let audio = null;
    let audioFailed = false;
    if (animated) {
      const raw = findStickerAudio(found) || storedAudio(found.msg && found.msg.key && found.msg.key.id) || indexedAudio(found);
      if (raw) {
        try {
          audio = await downloadStickerAudio(raw);
          if (!audio || !audio.length) throw new Error('kosong');
        } catch (e) {
          audio = null;
          audioFailed = true;
        }
      }
    }
    let out;
    try {
      out = await convert(cfg, animated ? 'tovid' : 'toimg', buf, false, audio ? { audio } : undefined);
    } catch (e) {
      return reply('Gagal mengubah stiker: ' + e.message);
    }
    if (animated) {
      // gifPlayback membisukan video, jadi hanya dipakai kalau memang tidak ada suara
      const payload = { video: out, mimetype: 'video/mp4', gifPlayback: !audio };
      if (audioFailed) payload.caption = '(stiker ini bersuara, tapi suaranya gagal diambil)';
      await sock.sendMessage(msg.key.remoteJid, payload, { quoted: msg });
    } else {
      await sock.sendMessage(msg.key.remoteJid, { image: out, mimetype: 'image/png' }, { quoted: msg });
    }
  });
}

const commands = {
  tomedia: (ctx) => makeToMedia(ctx),
  brat: (ctx) => makeBrat(ctx, false),
  bratvid: (ctx) => makeBrat(ctx, true),
  stiker: (ctx) => makeSticker(ctx, false),
  stikeraudio: (ctx) => makeSoundSticker(ctx),
};
// Nama lain yang sama fungsinya
commands.tovid = commands.tomedia;
commands.sticker = commands.stiker;
commands.s = commands.stiker;
commands.stikervid = commands.stiker;
commands.stikergif = commands.stiker;
commands.stickeraudio = commands.stikeraudio;
commands.sa = commands.stikeraudio;

function lastStickerInfo(jid) { return stickerInfo.get('last:' + jid) || ''; }
module.exports = { noteSticker, lastStickerInfo, lastSoundIn, soundDebug, commands, convert, converterReady, onUnknown, soundOf, downloadStickerAudio, findSticker, indexSound };
