// Permainan tebak foto untuk grup.
//   !tebakfoto  : foto diburamkan (pixel) lalu makin jelas tiap 25 detik. Soalnya dari bank foto milik owner.
//   !tebakpp    : tebak pemilik foto profil salah satu anggota grup (diburamkan juga).
//   !soalfoto <jawaban> | <petunjuk>   (owner, kirim/balas foto) : tambah soal ke bank
//   !daftarsoalfoto, !hapussoalfoto <no> (owner)
// Mesin kuisnya memakai quiz.js (hadiah XP, !hint, !nyerah, batas waktu). Pengaburan foto dikerjakan
// pengolah gambar Android lewat media.convert (op "pixel"), jadi hanya jalan di aplikasi Bot Roma.
const fs = require('fs');
const path = require('path');
const https = require('https');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const quiz = require('./quiz');
const media = require('./media');
const tebak = require('./tebak');
const persist = require('./persist');

const { downloadMediaMessage } = baileys;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const digits = (j) => String(j || '').split('@')[0].split(':')[0];
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

const MAX_BANK = 150;
const MAX_PHOTO = 8 * 1024 * 1024;
const GAME_MS = 80000; // waktu menjawab
const REVEAL_AT = [25000, 50000]; // foto makin jelas pada detik ke-25 dan ke-50

quiz.registerMatcher('tebak', tebak.matcher); // jaga-jaga: pencocok jawaban ikut pulih setelah restart

// ---------- Nama anggota (untuk !tebakpp) ----------
// WhatsApp tidak memberi daftar nama lewat metadata grup, jadi nama (pushName) dicatat dari pesan yang lewat.
const names = new Map(); // "grup|nomor" -> { n: nama, t: waktu }
const NAMES_MAX = 4000;
persist.register('namaanggota', {
  dump: () => ({ names }),
  load: (d) => { for (const [k, v] of d.names || []) names.set(k, v); },
});

function note(msg) {
  try {
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us') || msg.key.fromMe || !msg.pushName) return;
    const who = digits(msg.key.participant);
    if (!who) return;
    const k = jid + '|' + who;
    const cur = names.get(k);
    if (cur && cur.n === msg.pushName && Date.now() - cur.t < 3600000) return;
    names.delete(k);
    names.set(k, { n: String(msg.pushName).slice(0, 40), t: Date.now(), p: msg.key.participant });
    if (names.size > NAMES_MAX) names.delete(names.keys().next().value);
  } catch (_) {}
}

// ---------- Bank soal foto ----------
const bankDir = (cfg) => path.join(cfg.dataDir, 'tebakfoto');
const indexFile = (cfg) => path.join(bankDir(cfg), 'index.json');
function loadBank(cfg) {
  try {
    const l = JSON.parse(fs.readFileSync(indexFile(cfg), 'utf8'));
    return Array.isArray(l) ? l : [];
  } catch (_) {
    return [];
  }
}
function saveBank(cfg, list) {
  fs.mkdirSync(bankDir(cfg), { recursive: true });
  fs.writeFileSync(indexFile(cfg), JSON.stringify(list));
}

let lastPick = -1;
const pick = (n) => {
  let i = Math.floor(Math.random() * n);
  if (n > 1 && i === lastPick) i = (i + 1) % n;
  lastPick = i;
  return i;
};

function getBuf(url, hops = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'Mozilla/5.0' }, timeout: 20000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 3) {
        res.resume();
        return resolve(getBuf(res.headers.location, hops + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode));
      }
      const chunks = [];
      let n = 0;
      res.on('data', (c) => {
        n += c.length;
        if (n > MAX_PHOTO) req.destroy(new Error('terlalu besar'));
        else chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

// ---------- Mesin permainan foto ----------
// levels: ukuran kotak pixel dari paling kabur ke paling jelas (4..64). Foto asli dibuka saat permainan selesai.
async function runPhotoGame(ctx, o) {
  const { sock, msg, cfg } = ctx;
  const jid = msg.key.remoteJid;
  const render = (lv) => media.convert(cfg, 'pixel', lv, o.buf);
  const first = await render(o.levels[0]);

  let g = null;
  const ended = { done: false };
  const reveal = async () => {
    if (ended.done) return;
    ended.done = true;
    await sleep(900);
    const live = persist.sock() || sock;
    live.sendMessage(jid, { image: o.buf, caption: o.revealCaption, mentions: o.mentions || [] }).catch(() => {});
  };

  await quiz.startCustom(ctx, {
    title: o.title,
    text: o.text,
    image: first,
    display: o.answer,
    match: tebak.matcher(o.answer),
    matchSpec: ['tebak', o.answer],
    hintText: o.hint,
    timeoutMs: GAME_MS,
    reward: o.reward || 30,
    onEnd: reveal,
  });
  g = quiz.current(jid);
  if (!g) return; // gagal mulai (mis. masih ada kuis lain)

  // Foto makin jelas seiring waktu (kalau bot restart di tengah, tahap ini dilewati)
  o.levels.slice(1).forEach((lv, i) => {
    const t = setTimeout(async () => {
      if (ended.done || quiz.current(jid) !== g) return;
      try {
        const img = await render(lv);
        if (ended.done || quiz.current(jid) !== g) return;
        await (persist.sock() || sock).sendMessage(jid, { image: img, caption: `🔎 Petunjuk ${i + 1}: foto dibuat lebih jelas. Hadiah XP tetap, cepat tebak!` });
      } catch (_) {}
    }, REVEAL_AT[i] || 30000 * (i + 1));
    if (t.unref) t.unref();
  });
}

function needConverter(ctx) {
  if (media.converterReady(ctx.cfg)) return false;
  ctx.reply('Permainan foto hanya jalan di aplikasi Bot Roma (butuh pengolah gambar bawaan Android).');
  return true;
}

// ---------- !tebakfoto ----------
async function tebakfoto(ctx) {
  const { reply, cfg } = ctx;
  if (needConverter(ctx)) return;
  const bank = loadBank(cfg);
  if (!bank.length) {
    return reply(`Bank soal foto masih kosong. Owner bisa menambah: kirim foto dengan keterangan ${cfg.prefix}soalfoto <jawaban> | <petunjuk>`);
  }
  const item = bank[pick(bank.length)];
  let buf;
  try {
    buf = fs.readFileSync(path.join(bankDir(cfg), item.file));
  } catch (_) {
    return reply('Foto soal tidak ditemukan, coba lagi.');
  }
  await reply('📸 Menyiapkan foto...');
  try {
    await runPhotoGame(ctx, {
      buf,
      answer: item.answer,
      hint: item.hint,
      title: 'Tebak Foto',
      levels: [64, 32, 16],
      text:
        `📸 *TEBAK FOTO*\n\nFoto ini sengaja diburamkan. Apa/siapa ini?\n\n` +
        `Ketik jawabanmu langsung di chat. Waktu ${GAME_MS / 1000} detik, foto makin jelas tiap 25 detik.\nBantuan: ${cfg.prefix}hint`,
      revealCaption: `📸 Jawabannya: *${item.answer}*`,
      reward: 30,
    });
  } catch (e) {
    return reply('Gagal menyiapkan foto: ' + e.message);
  }
}

// ---------- !tebakpp ----------
async function tebakpp(ctx) {
  const { sock, msg, reply, cfg } = ctx;
  const jid = msg.key.remoteJid;
  if (!jid.endsWith('@g.us')) return reply('Tebak foto profil dimainkan di grup.');
  if (needConverter(ctx)) return;

  let meta;
  try {
    meta = await sock.groupMetadata(jid);
  } catch (_) {
    return reply('Gagal mengambil data grup, coba lagi.');
  }
  const member = new Set();
  for (const p of meta.participants || []) [p.id, p.lid, p.phoneNumber].filter(Boolean).forEach((x) => member.add(digits(x)));
  const me = digits(sock.user && sock.user.id);

  const cand = [...names.entries()]
    .filter(([k, v]) => k.startsWith(jid + '|') && member.has(k.split('|')[1]) && k.split('|')[1] !== me && norm(v.n).length >= 3)
    .map(([k, v]) => ({ id: k.split('|')[1], n: v.n, p: v.p }));
  if (cand.length < 3) {
    return reply('Belum cukup nama anggota yang dikenal bot. Biarkan anggota ngobrol dulu sebentar, lalu coba lagi.');
  }
  await reply('👤 Mencari foto profil anggota...');
  for (let tries = 0; tries < 8 && cand.length; tries++) {
    const c = cand.splice(Math.floor(Math.random() * cand.length), 1)[0];
    let buf;
    try {
      const url = await sock.profilePictureUrl((c.p && c.p.includes('@') ? c.p : c.id + '@s.whatsapp.net'), 'image');
      if (!url) continue;
      buf = await getBuf(url);
    } catch (_) {
      continue; // fotonya disembunyikan / tidak ada, coba orang lain
    }
    if (!buf || buf.length < 2000) continue;
    const jidTag = c.p && c.p.includes('@') ? c.p : c.id + '@s.whatsapp.net';
    try {
      await runPhotoGame(ctx, {
        buf,
        answer: c.n,
        hint: `Nama diawali huruf *${String(c.n).trim()[0].toUpperCase()}*, ${String(c.n).replace(/\s/g, '').length} huruf.`,
        title: 'Tebak Foto Profil',
        levels: [40, 20, 10],
        text:
          `👤 *TEBAK FOTO PROFIL*\n\nIni foto profil salah satu anggota grup ini. Siapa dia?\n\n` +
          `Tulis *namanya* (nama yang tampil di WhatsApp) langsung di chat. Waktu ${GAME_MS / 1000} detik, foto makin jelas tiap 25 detik.\nBantuan: ${cfg.prefix}hint`,
        revealCaption: `👤 Itu foto profil @${c.id}! (${c.n})`,
        mentions: [jidTag],
        reward: 30,
      });
    } catch (e) {
      return reply('Gagal menyiapkan foto: ' + e.message);
    }
    return;
  }
  return reply('Tidak menemukan foto profil yang bisa dipakai (banyak anggota menyembunyikan fotonya). Coba lagi nanti.');
}

// ---------- Kelola bank soal (owner) ----------
function ownerOnly(ctx) {
  if (!ctx.isOwner) {
    ctx.reply('Perintah ini khusus owner.');
    return true;
  }
  return false;
}

async function soalfoto(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  if (ownerOnly(ctx)) return;
  const [answerRaw, ...hintParts] = args.join(' ').split('|');
  const answer = (answerRaw || '').trim();
  const hint = hintParts.join('|').trim();
  if (!answer || norm(answer).length < 2) {
    return reply(`Format: kirim foto dengan keterangan (atau balas foto dengan)\n${cfg.prefix}soalfoto <jawaban> | <petunjuk (boleh kosong)>\nContoh: ${cfg.prefix}soalfoto Monas | Ikon Jakarta`);
  }
  const target = media.findImage(msg);
  if (!target) return reply('Kirim fotonya dengan keterangan perintah ini, atau balas sebuah foto.');
  const bank = loadBank(cfg);
  if (bank.length >= MAX_BANK) return reply(`Bank penuh (maks ${MAX_BANK} soal). Hapus dulu dengan ${cfg.prefix}hapussoalfoto <no>.`);
  let buf;
  try {
    buf = await downloadMediaMessage(target, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage });
  } catch (_) {
    return reply('Gagal mengunduh foto, coba kirim ulang.');
  }
  if (!buf || !buf.length) return reply('Foto kosong, coba kirim ulang.');
  if (buf.length > MAX_PHOTO) return reply('Foto terlalu besar (maks 8 MB).');
  const file = Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.jpg';
  try {
    fs.mkdirSync(bankDir(cfg), { recursive: true });
    fs.writeFileSync(path.join(bankDir(cfg), file), buf);
    bank.push({ id: file, file, answer: answer.slice(0, 60), hint: hint.slice(0, 120), at: Date.now() });
    saveBank(cfg, bank);
  } catch (e) {
    return reply('Gagal menyimpan soal: ' + e.message);
  }
  return reply(`✅ Soal foto ditambahkan (#${bank.length}): *${answer}*${hint ? `\nPetunjuk: ${hint}` : ''}\nMain dengan ${cfg.prefix}tebakfoto`);
}

async function daftarsoalfoto(ctx) {
  const { reply, cfg } = ctx;
  if (ownerOnly(ctx)) return;
  const bank = loadBank(cfg);
  if (!bank.length) return reply('Bank soal foto kosong.');
  return reply(`📸 *Bank soal foto* (${bank.length}/${MAX_BANK})\n\n` + bank.map((b, i) => `${i + 1}. ${b.answer}${b.hint ? ' — ' + b.hint : ''}`).join('\n'));
}

async function hapussoalfoto(ctx) {
  const { args, reply, cfg } = ctx;
  if (ownerOnly(ctx)) return;
  const bank = loadBank(cfg);
  const n = parseInt(args[0], 10);
  if (!Number.isInteger(n) || n < 1 || n > bank.length) return reply(`Format: ${cfg.prefix}hapussoalfoto <nomor> (lihat nomor di ${cfg.prefix}daftarsoalfoto)`);
  const [gone] = bank.splice(n - 1, 1);
  try {
    fs.unlinkSync(path.join(bankDir(cfg), gone.file));
  } catch (_) {}
  saveBank(cfg, bank);
  return reply(`🗑️ Soal "${gone.answer}" dihapus. Sisa ${bank.length} soal.`);
}

const commands = { tebakfoto, tebakpp, soalfoto, daftarsoalfoto, hapussoalfoto };
// !tebakgambar sekarang ada di refgame.js: pakai foto (tebakfoto) kalau bank foto terisi, kalau tidak versi emoji.
commands.tebakprofil = tebakpp;
commands.tebakfp = tebakpp;
commands.listsoalfoto = daftarsoalfoto;
commands.delsoalfoto = hapussoalfoto;

// true kalau game foto bisa jalan sekarang: pengolah gambar siap dan bank soal foto owner tidak kosong
const photoReady = (cfg) => media.converterReady(cfg) && loadBank(cfg).length > 0;

module.exports = { commands, note, photoReady, tebakfoto };
