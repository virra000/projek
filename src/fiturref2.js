// Fitur dari menu referensi tahap 2 (Sticker, Media & Fun):
//   iqc <teks> [| jam | baterai | kanan] - gambar pesan gaya menu tekan-lama WhatsApp iOS (balas pesan tanpa teks = kutip pesan itu)
//   qcwa [teks]         - sama, gaya gelembung hijau WhatsApp
//   trigger             - stiker/GIF "triggered" dari foto atau foto profil
//   fakereply           - !fakereply @orang | pesan palsu | balasan bot
//   meme                - meme acak (Indonesia dulu, lalu internasional, lalu Pinterest)
//   ppcp                - sepasang foto profil couple dari Pinterest (foto selalu beda)
//   topdf               - foto atau teks (balas) jadi file PDF
// Layanan pihak ketiga dicoba berurutan dengan cadangan, tapi bisa berhenti kalau layanannya berubah.
const fs = require('fs');
const media = require('./media');
const sticker = require('./sticker');
const pinterest = require('./pinterest');
const { addExif } = require('./exif');
const { waiting } = require('./react');
const ref = require('./fiturref');

const { http, getBuf, getJson, firstOf, quotedText, uploadFile } = ref;
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
const isGroupJid = (jid) => String(jid || '').endsWith('@g.us');

const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};

function ctxInfo(msg) {
  const m = msg.message || {};
  return (
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo) ||
    (m.imageMessage && m.imageMessage.contextInfo) ||
    (m.videoMessage && m.videoMessage.contextInfo) ||
    {}
  );
}
const senderJid = (sock, msg) => (msg.key.fromMe ? (sock.user && sock.user.id) || '' : msg.key.participant || msg.key.remoteJid);
const isWebp = (b) => b && b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP';

async function avatarOf(sock, jid) {
  try {
    return await sock.profilePictureUrl(jid, 'image');
  } catch (_) {
    return null;
  }
}

// ---------- qc / qcwa ----------
const COLORS = {
  hitam: '#1b1429', gelap: '#1b1429', putih: '#ffffff', merah: '#d32f2f', biru: '#1976d2', hijau: '#2e7d32',
  kuning: '#fbc02d', pink: '#ec407a', ungu: '#7b1fa2', orange: '#ef6c00', oren: '#ef6c00', abu: '#616161', coklat: '#6d4c41',
};
async function quotly(items, bg) {
  const body = JSON.stringify({ type: 'quote', format: 'webp', backgroundColor: bg, width: 512, height: 768, scale: 2, messages: items });
  return firstOf(
    ['https://bot.lyo.su/quote/generate', 'https://quotly.netorare.codes/generate'].map((u) => [
      new URL(u).hostname,
      async () => {
        const r = await http(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body }, 30000);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        const b64 = j && j.result && j.result.image;
        if (!b64) throw new Error('tanpa gambar');
        return Buffer.from(b64, 'base64');
      },
    ]),
    'Membuat quote'
  );
}
function makeQc(defaultBg, label) {
  return safe(async (ctx) => {
    const { sock, msg, reply, cfg } = ctx;
    const args = ctx.args.slice();
    let bg = defaultBg;
    if (args[0] && COLORS[args[0].toLowerCase()] && !defaultBg.wa) {
      bg = COLORS[args.shift().toLowerCase()];
    }
    const ci = ctxInfo(msg);
    const qText = quotedText(msg).trim();
    let text = args.join(' ').trim();
    let from = senderJid(sock, msg);
    let name = msg.pushName || digits(from);
    if (!text && qText) {
      text = qText;
      from = ci.participant || from;
      name = digits(from);
    }
    if (!text) return reply(`Format: ${cfg.prefix}${label} <teks>\nAtau BALAS sebuah pesan dengan ${cfg.prefix}${label}${label === 'qc' ? '\nPilihan warna: ' + ['hitam', 'putih', 'merah', 'biru', 'hijau', 'kuning', 'pink', 'ungu', 'orange'].join(', ') + ` (contoh: ${cfg.prefix}qc merah halo)` : ''}`);
    if (text.length > 300) return reply('Teksnya terlalu panjang (maks 300 huruf).');
    await waiting({ sock, msg, reply }, async (reply) => {
      const photo = await avatarOf(sock, from);
      const item = {
        entities: [],
        avatar: true,
        from: { id: parseInt(digits(from).slice(-9), 10) || 1, name, ...(photo ? { photo: { url: photo } } : {}) },
        text,
        replyMessage: {},
      };
      let buf;
      try {
        buf = await quotly([item], typeof bg === 'string' ? bg : bg.color);
      } catch (e) {
        return reply('Gagal: ' + e.message);
      }
      const jid = msg.key.remoteJid;
      if (isWebp(buf)) return void (await sock.sendMessage(jid, { sticker: addExif(buf) }, { quoted: msg }));
      if (sticker.converterReady(cfg)) {
        const webp = await sticker.convert(cfg, 'image', buf, false);
        return void (await sock.sendMessage(jid, { sticker: webp }, { quoted: msg }));
      }
      await sock.sendMessage(jid, { image: buf }, { quoted: msg });
    });
  });
}
// ---------- iqc: gambar gaya menu tekan-lama WhatsApp iOS (digambar langsung oleh aplikasi Android) ----------
const iqc = safe(async (ctx) => {
  const { sock, msg, reply, cfg } = ctx;
  if (!sticker.converterReady(cfg)) return reply('Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
  // Format: iqc <teks> | <jam> | <baterai> | kanan   (semua setelah teks boleh dilewati, urutannya bebas)
  //   contoh: iqc Halo bro | 21.20 | 85        iqc Oke siap | kanan  (kanan = pesan sendiri: gelembung hijau + centang biru)
  const parts = ctx.args.join(' ').split('|').map((x) => x.trim());
  let text = parts.shift() || '';
  let customTime = '';
  let battery = 0;
  let mine = false;
  for (const o of parts) {
    const t = o.toLowerCase();
    const tm = o.match(/^(\d{1,2})[.:](\d{2})$/);
    if (tm && +tm[1] < 24 && +tm[2] < 60) customTime = String(+tm[1]).padStart(2, '0') + '.' + tm[2];
    else if (/^\d{1,3}%?$/.test(t)) battery = Math.min(100, Math.max(1, parseInt(t, 10)));
    else if (/^(kanan|right|me|saya|aku|out|keluar)$/.test(t)) mine = true;
  }
  if (!text) text = quotedText(msg).trim();
  if (!text) return reply(`Format: ${cfg.prefix}iqc <teks>\nAtau BALAS sebuah pesan dengan ${cfg.prefix}iqc\n\nOpsional (pisah dengan |): jam, baterai, kanan\nContoh: ${cfg.prefix}iqc Halo bro | 21.20 | 85 | kanan`);
  if (text.length > 300) return reply('Teksnya terlalu panjang (maks 300 huruf).');
  // Tidak diisi = acak supaya tiap gambar kelihatan alami (jam, baterai, kekuatan sinyal)
  const rint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const time = customTime || String(rint(0, 23)).padStart(2, '0') + '.' + String(rint(0, 59)).padStart(2, '0');
  if (!battery) battery = rint(8, 100);
  const signal = rint(2, 4);
  await waiting({ sock, msg, reply }, async (reply) => {
    let png;
    try {
      png = await sticker.convert(cfg, 'iqc', Buffer.from(text, 'utf8'), false, { time, battery, mine, signal });
    } catch (e) {
      return reply('Gagal: ' + e.message);
    }
    await sock.sendMessage(msg.key.remoteJid, { image: png }, { quoted: msg });
  });
});
const qcwa = makeQc({ wa: true, color: '#d9fdd3' }, 'qcwa');

// ---------- trigger ----------
const trigger = safe(async (ctx) => {
  const { sock, msg, reply, cfg } = ctx;
  await waiting({ sock, msg, reply }, async (reply) => {
    let imgUrl = null;
    const target = media.findImage(msg);
    if (target) {
      const buf = await media.download(sock, target);
      imgUrl = await uploadFile(buf, `trigger-${Date.now()}.jpg`, 'image/jpeg');
    } else {
      const ci = ctxInfo(msg);
      const men = ci.mentionedJid && ci.mentionedJid[0];
      const who = men || ci.participant || senderJid(sock, msg);
      imgUrl = await avatarOf(sock, who);
      if (!imgUrl) return reply(`Foto profilnya tidak bisa diambil. Kirim/balas sebuah foto dengan ${cfg.prefix}trigger.`);
    }
    const q = encodeURIComponent(imgUrl);
    let gif;
    try {
      gif = await firstOf(
        [
          ['popcat', () => getBuf(`https://api.popcat.xyz/triggered?image=${q}`)],
          ['some-random-api', () => getBuf(`https://some-random-api.com/canvas/overlay/triggered?avatar=${q}`)],
        ],
        'Efek trigger'
      );
    } catch (e) {
      return reply('Gagal: ' + e.message);
    }
    const jid = msg.key.remoteJid;
    if (sticker.converterReady(cfg)) {
      try {
        const webp = await sticker.convert(cfg, 'video', gif, false);
        return void (await sock.sendMessage(jid, { sticker: webp, isAnimated: true }, { quoted: msg }));
      } catch (_) {}
    }
    await sock.sendMessage(jid, { video: gif, gifPlayback: true, mimetype: 'video/gif', caption: '😡 TRIGGERED' }, { quoted: msg });
  });
});

// ---------- fakereply ----------
const fakereply = safe(async (ctx) => {
  const { sock, msg, reply, cfg } = ctx;
  const jid = msg.key.remoteJid;
  const ci = ctxInfo(msg);
  const target = (ci.mentionedJid && ci.mentionedJid[0]) || ci.participant || null;
  const raw = ctx.args.filter((a) => !a.startsWith('@')).join(' ');
  const [fake, answer] = raw.split('|').map((x) => x.trim()).filter(Boolean);
  if (!fake || !answer || (!target && isGroupJid(jid))) {
    return reply(`Format: ${cfg.prefix}fakereply @orang | pesan yang dikutip | balasan bot\nContoh: ${cfg.prefix}fakereply @628123 | aku ganteng | iya banget\n(di grup wajib tag orangnya atau balas pesannya)`);
  }
  if (fake.length > 300 || answer.length > 600) return reply('Teksnya terlalu panjang.');
  const who = target || jid;
  const quoted = {
    key: { remoteJid: jid, fromMe: false, id: 'FAKE' + Date.now().toString(36).toUpperCase(), ...(isGroupJid(jid) ? { participant: who } : {}) },
    message: { conversation: fake },
  };
  await sock.sendMessage(jid, { text: answer, mentions: target ? [target] : [] }, { quoted: quoted });
});

// ---------- meme ----------
const meme = safe(async (ctx) => {
  const { sock, msg } = ctx;
  const url = await firstOf(
    [
      ['candaan', async () => (await getJson('https://candaan-api.vercel.app/api/image/random')).data.url],
      ['meme-api', async () => (await getJson('https://meme-api.com/gimme')).url],
    ],
    'Meme'
  ).catch(() => null);
  let buf = null;
  if (url) {
    try {
      buf = await getBuf(url);
    } catch (_) {}
  }
  if (!buf) {
    const ph = await pinterest.pickPhotos('meme lucu indonesia', 1);
    if (!ph.length) throw new Error('semua sumber meme sedang tidak bisa dibuka, coba lagi nanti');
    buf = ph[0].buf;
  }
  await sock.sendMessage(msg.key.remoteJid, { image: buf, caption: '😂 Meme acak' }, { quoted: msg });
});

// ---------- ppcp ----------
const PP_QUERIES = ['pp couple aesthetic', 'pp couple anime', 'pp couple korean', 'ppcp couple matching', 'pp couple kartun', 'pp couple hitam putih'];
const ppcp = safe(async (ctx) => {
  const { sock, msg, args } = ctx;
  const extra = args.join(' ').trim().slice(0, 40);
  const q = extra ? `pp couple ${extra}` : PP_QUERIES[Math.floor(Math.random() * PP_QUERIES.length)];
  const photos = await pinterest.pickPhotos(q, 2);
  if (photos.length < 2) throw new Error('foto couple belum ketemu (Pinterest sedang menolak?), coba lagi nanti');
  const jid = msg.key.remoteJid;
  await sock.sendMessage(jid, { image: photos[0].buf, caption: '👦 Cowok' }, { quoted: msg });
  await sock.sendMessage(jid, { image: photos[1].buf, caption: '👧 Cewek' });
});

// ---------- topdf (tanpa library) ----------
function jpegInfo(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let p = 2;
  while (p + 9 < buf.length) {
    if (buf[p] !== 0xff) {
      p++;
      continue;
    }
    const m = buf[p + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7), comps: buf[p + 9] };
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      p += 2;
      continue;
    }
    p += 2 + buf.readUInt16BE(p + 2);
  }
  return null;
}
function buildPdf(objs) {
  // objs: [Buffer|string] isi objek 1..n (tanpa "n 0 obj")
  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offs = [];
  let pos = parts[0].length;
  objs.forEach((o, i) => {
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o, 'latin1'), Buffer.from('\nendobj\n')]);
    offs.push(pos);
    pos += b.length;
    parts.push(b);
  });
  let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  x += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(x, 'latin1'));
  return Buffer.concat(parts);
}
function imagePdf(jpg, info) {
  const PW = 595, PH = 842, M = 24;
  const portrait = info.h >= info.w;
  const pw = portrait ? PW : PH, ph = portrait ? PH : PW;
  const sc = Math.min((pw - 2 * M) / info.w, (ph - 2 * M) / info.h, 1 * 10);
  const w = info.w * sc, h = info.h * sc;
  const x = (pw - w) / 2, y = (ph - h) / 2;
  const cs = info.comps === 1 ? '/DeviceGray' : '/DeviceRGB';
  const content = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im0 Do Q`;
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${info.w} /Height ${info.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`),
      jpg,
      Buffer.from('\nendstream'),
    ]),
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]);
}
function textPdf(text) {
  const MAXC = 80, LINES = 52;
  const lines = [];
  for (const raw of String(text).replace(/\r/g, '').replace(/\t/g, '    ').split('\n')) {
    let l = raw;
    if (!l) lines.push('');
    while (l.length) {
      let cut = l.length > MAXC ? l.lastIndexOf(' ', MAXC) : l.length;
      if (cut <= 0) cut = Math.min(MAXC, l.length);
      lines.push(l.slice(0, cut).trimEnd());
      l = l.slice(cut).trimStart();
    }
  }
  const pages = [];
  for (let i = 0; i < lines.length; i += LINES) pages.push(lines.slice(i, i + LINES));
  if (!pages.length) pages.push(['']);
  const esc = (s) => Buffer.from(s, 'latin1').toString('latin1').replace(/[^\x20-\x7e\xa0-\xff]/g, '?').replace(/([\\()])/g, '\\$1');
  const n = pages.length;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'];
  pages.forEach((pg, i) => {
    const body = 'BT /F1 10 Tf 12 TL 50 792 Td\n' + pg.map((l) => `(${esc(l)}) Tj T*`).join('\n') + '\nET';
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  });
  return buildPdf(objs);
}
const topdf = safe(async (ctx) => {
  const { sock, msg, reply, cfg } = ctx;
  const jid = msg.key.remoteJid;
  const target = media.findImage(msg);
  if (target) {
    const buf = await media.download(sock, target);
    const info = jpegInfo(buf);
    if (!info || ![1, 3].includes(info.comps)) return reply('Fotonya bukan JPEG biasa, jadi tidak bisa dijadikan PDF. Coba kirim sebagai foto (bukan dokumen).');
    const pdf = imagePdf(buf, info);
    return void (await sock.sendMessage(jid, { document: pdf, mimetype: 'application/pdf', fileName: 'Romabot.pdf' }, { quoted: msg }));
  }
  const t = ctx.args.join(' ').trim() || quotedText(msg).trim();
  if (!t) return reply(`Kirim atau BALAS foto dengan ${cfg.prefix}topdf.\nUntuk teks: ${cfg.prefix}topdf <teks> atau balas sebuah pesan teks.`);
  if (t.length > 20000) return reply('Teksnya terlalu panjang (maks 20.000 huruf).');
  await sock.sendMessage(jid, { document: textPdf(t), mimetype: 'application/pdf', fileName: 'Romabot.pdf' }, { quoted: msg });
});

const commands = { iqc, qcwa, trigger, fakereply, meme, ppcp, topdf };
commands.quotechat = iqc;
commands.triggered = trigger;
commands.pdf = topdf;

module.exports = { commands, jpegInfo, imagePdf, textPdf };
