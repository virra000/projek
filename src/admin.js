// Fitur admin & owner tambahan (dari Romabot2026): kontrol bot, ban, co-owner, kelola member/pesan,
// daftar grup, siaran. Murni JavaScript (aman untuk nodejs-mobile).
// Data disimpan di settings.json: "bot" (saklar), "botoff" (grup yang dimatikan), "banned",
// "coowners", "prefix".
const fs = require('fs');
const os = require('os');
const path = require('path');
const settings = require('./settings');
const store = require('./store');
const protect = require('./protect');

const START = Date.now();
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Identitas pengirim ----------
// Semua id milik pengirim (nomor telepon DAN id @lid), dalam bentuk angka saja.
function senderIds(msg) {
  const k = msg.key || {};
  return [k.participant, k.participantAlt, k.participantPn, k.senderPn, k.remoteJid, k.remoteJidAlt]
    .filter((j) => j && !String(j).endsWith('@g.us') && j !== 'status@broadcast')
    .map(digits)
    .filter(Boolean);
}

function phone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}

function listOf(key) {
  const v = settings.get(key, []);
  return Array.isArray(v) ? v : [];
}

const hit = (msg, list) => {
  if (!list.length) return false;
  const ids = senderIds(msg);
  return ids.some((d) => list.includes(d) || list.includes(phone(d)));
};

const isCoOwner = (msg) => hit(msg, listOf('coowners'));
const isBanned = (msg) => hit(msg, listOf('banned'));

// Owner utama saja (bukan co-owner)
function isMainOwner(msg, cfg) {
  if (msg.key && msg.key.fromMe) return true;
  const o = phone(cfg.owner);
  return !!o && senderIds(msg).map(phone).includes(o);
}

// ---------- Saklar bot ----------
// Mengembalikan true kalau pesan ini harus diabaikan (pengirim diban / bot dimatikan).
function blocked(msg, cfg) {
  if (!msg || !msg.key) return false;
  if (isMainOwner(msg, cfg)) return false;
  // Mode lockdown (!lockdown): hanya owner utama yang boleh memakai bot, co-owner pun diabaikan
  if (settings.get('bot', {}).lockdown) return true;
  if (isCoOwner(msg)) return false;
  try { if (require('./fitur2027').modeBlocks(msg)) return true; } catch (_) {}
  if (isBanned(msg)) return true;
  const jid = msg.key.remoteJid || '';
  const bot = settings.get('bot', {});
  if (jid.endsWith('@g.us')) {
    if (bot.groups === false) return true;
    if ((settings.get('botoff', {}) || {})[jid]) return true;
  } else if (bot.pc === false) {
    return true;
  }
  return false;
}

// ---------- Gerbang "bot mati di grup" ----------
// groupOff(jid): true kalau bot dimatikan di grup itu (.botgrup off / .botgrup semua off / .botoff).
// Dipakai index.js supaya SEMUA aktivitas otomatis (welcome, pemberitahuan, antistroll, timer game, pengingat, dll.)
// ikut berhenti di grup itu. Satu-satunya pengecualian: balasan untuk perintah owner/co-owner.
const { AsyncLocalStorage } = require('async_hooks');
const ownerCtx = new AsyncLocalStorage();
function groupOff(jid) {
  if (!jid || !String(jid).endsWith('@g.us')) return false;
  if (settings.get('bot', {}).groups === false) return true;
  return !!(settings.get('botoff', {}) || {})[jid];
}
// Jalankan fn dalam konteks pesan; owner=true berarti pengirimnya owner/co-owner/akun bot sendiri (boleh membalas walau grup dimatikan).
const withCtx = (owner, fn) => ownerCtx.run({ owner: !!owner }, fn);
const ownerContext = () => {
  const c = ownerCtx.getStore();
  return !!(c && c.owner);
};
// true = pengiriman ke chat ini harus DIBUANG (grup mati dan bukan balasan perintah owner)
const muteSend = (jid) => groupOff(jid) && !ownerContext();

function applyPrefix(cfg) {
  const sp = settings.get('prefix', null);
  if (sp && typeof sp === 'string') cfg.prefix = sp;
}

// ---------- Bantuan ----------
const metaCache = new Map();
async function getMeta(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.t < 30000) return c.meta;
  const meta = await sock.groupMetadata(jid);
  metaCache.set(jid, { t: Date.now(), meta });
  return meta;
}

function isAdminMsg(meta, msg) {
  const ids = senderIds(msg);
  return meta.participants.some(
    (p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
}

// Di grup + (admin grup atau owner). Mengembalikan metadata, atau null (sudah membalas).
async function needAdmin({ sock, msg, reply, isOwner }) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) {
    await reply('Perintah ini hanya bisa dipakai di grup.');
    return null;
  }
  let meta;
  try {
    meta = await getMeta(sock, jid);
  } catch (_) {
    await reply('Gagal mengambil data grup, coba lagi.');
    return null;
  }
  if (!isOwner && !isAdminMsg(meta, msg)) {
    await reply('Perintah ini khusus admin grup atau owner.');
    return null;
  }
  return meta;
}

function targetOf(msg) {
  const m = msg.message || {};
  const inner = m.extendedTextMessage || m.imageMessage || m.videoMessage || {};
  const ci = inner.contextInfo || {};
  return (ci.mentionedJid && ci.mentionedJid[0]) || ci.participant || null;
}

// Semua id yang mungkin milik target (lid + nomor telepon kalau bisa dicari dari anggota grup)
async function expandTarget(sock, jid, t) {
  const out = new Set([digits(t)]);
  if (jid && jid.endsWith('@g.us')) {
    try {
      const meta = await getMeta(sock, jid);
      const p = meta.participants.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).includes(digits(t)));
      if (p) [p.id, p.lid, p.phoneNumber].filter(Boolean).forEach((x) => out.add(digits(x)));
    } catch (_) {}
  }
  return [...out].filter(Boolean);
}

// Ubah angka id (nomor/lid) jadi JID yang bisa di-mention, pakai data anggota grup bila ada
function jidFor(meta, d) {
  const p = meta && meta.participants.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).includes(d));
  return p ? p.id : d + '@s.whatsapp.net';
}

const onOff = (v) => (v === 'on' ? true : v === 'off' ? false : null);

function wib(t) {
  const d = new Date(t + 7 * 3600000);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function dur(ms) {
  let s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const seg = [];
  if (d) seg.push(`${d} hari`);
  if (d || h) seg.push(`${h} jam`);
  if (d || h || m) seg.push(`${m} menit`);
  seg.push(`${s} detik`);
  return seg.join(' ');
}

const mb = (b) => (b / 1048576).toFixed(1) + ' MB';

// Kirim teks panjang dalam beberapa pesan
async function sendLong(sock, jid, msg, lines, mentions) {
  let buf = '';
  const parts = [];
  for (const l of lines) {
    if ((buf + '\n' + l).length > 3200) {
      parts.push(buf);
      buf = l;
    } else buf = buf ? buf + '\n' + l : l;
  }
  if (buf) parts.push(buf);
  for (const p of parts) {
    await sock.sendMessage(jid, { text: p, mentions: mentions || [] }, { quoted: msg });
  }
}


// ---------- Bantuan tambahan ----------
const https = require('https');
function fetchBuf(url, hops) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 3) {
          res.resume();
          return resolve(fetchBuf(res.headers.location, (hops || 0) + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('HTTP ' + res.statusCode));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      })
      .on('error', reject);
  });
}

async function sendPhoto(sock, msg, reply, whoList, caption) {
  const list = Array.isArray(whoList) ? whoList : [whoList];
  let url = null;
  let used = list[0];
  for (const w of list) {
    for (const kind of ['image', 'preview']) {
      try {
        url = await sock.profilePictureUrl(w, kind);
      } catch (_) {}
      if (url) break;
    }
    if (url) {
      used = w;
      break;
    }
  }
  if (!url) return reply('Foto profil tidak ada atau disembunyikan.');
  try {
    const buf = await fetchBuf(url);
    return sock.sendMessage(msg.key.remoteJid, { image: buf, caption, mentions: used.endsWith('@g.us') ? [] : [used] }, { quoted: msg });
  } catch (_) {
    return reply('Gagal mengunduh foto profil.');
  }
}

// !closegrup / !opengrup [nomor] : tutup/buka grup terdaftar (semua atau satu nomor)
async function tancapSet({ sock, args, reply, isOwner, cfg }, close) {
  if (!isOwner) return reply('Perintah ini khusus owner.');
  const l = listOf('tancap');
  if (!l.length) return reply(`Belum ada grup terdaftar. Ketik ${cfg.prefix}tancap di grup yang mau dikontrol.`);
  let targets = l;
  if (args[0]) {
    const n = parseInt(args[0], 10);
    if (!n || n < 1 || n > l.length) return reply(`Nomor tidak valid. Lihat daftar dengan ${cfg.prefix}listtancap (1-${l.length}).`);
    targets = [l[n - 1]];
  }
  let ok = 0;
  const gagal = [];
  for (const g of targets) {
    try {
      await sock.groupSettingUpdate(g, close ? 'announcement' : 'not_announcement');
      ok++;
    } catch (_) {
      gagal.push(g.split('@')[0]);
    }
    await sleep(1000);
  }
  return reply(`${close ? 'Ditutup' : 'Dibuka'}: ${ok} grup${gagal.length ? `\nGagal (bot bukan admin?): ${gagal.length} grup` : ''}.`);
}

// ---------- Perintah ----------
// ===== Siaran yang bisa dilanjutkan =====
// Kemajuan siaran (grup ke berapa) disimpan, jadi kalau bot putus atau restart di tengah jalan siaran
// lanjut dari grup terakhir, tidak mengulang dari awal dan tidak mengirim dobel.
let siaranJob = null;
let siaranActive = false;
async function siaranRun(job) {
  if (siaranActive) return;
  siaranActive = true;
  const P = require('./persist');
  try {
    while (job.idx < job.targets.length) {
      if (Date.now() - job.t > 6 * 3600 * 1000) break; // terlalu lama putus, hentikan
      const sock = P.sock();
      if (!sock) {
        await sleep(2000); // sedang putus: tunggu tersambung
        continue;
      }
      try {
        await sock.sendMessage(job.targets[job.idx], { text: `📢 *SIARAN*\n\n${job.text}` });
        job.ok++;
      } catch (_) {
        if (!P.sock() || P.sock() !== sock) continue; // gagal karena koneksi putus: ulangi grup yang sama
        job.gagal++;
      }
      job.idx++;
      await sleep(3000 + Math.floor(Math.random() * 2500));
    }
  } finally {
    siaranActive = false;
  }
  const j = job;
  siaranJob = null;
  const sisa = j.targets.length - j.idx;
  await P.say(j.chat, { text: `Siaran selesai. Berhasil: ${j.ok}, gagal: ${j.gagal}${sisa > 0 ? `, belum terkirim: ${sisa}` : ''}.` });
}
require('./persist').register('siaran', {
  dump: () => ({ siaranJob }),
  load: (d) => { siaranJob = d.siaranJob || null; },
  resume: (sock) => {
    if (!siaranJob || siaranActive) return;
    if (Date.now() - siaranJob.t > 6 * 3600 * 1000) { siaranJob = null; return; }
    sock.sendMessage(siaranJob.chat, { text: `🔄 Bot kembali. Melanjutkan siaran dari grup ke-${siaranJob.idx + 1} dari ${siaranJob.targets.length}...` }).catch(() => {});
    siaranRun(siaranJob).catch((e) => console.log('Siaran gagal:', e.message));
  },
});

const commands = {
  // ===== Kontrol bot (owner) =====
  boton: async ({ msg, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Perintah ini hanya bisa dipakai di grup.');
    const off = { ...settings.get('botoff', {}) };
    delete off[jid];
    settings.set('botoff', off);
    return reply('Bot diaktifkan di grup ini.');
  },

  botoff: async ({ msg, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Perintah ini hanya bisa dipakai di grup.');
    settings.set('botoff', { ...settings.get('botoff', {}), [jid]: true });
    return reply('Bot dinonaktifkan di grup ini. Hanya owner yang masih bisa memakai perintah. Nyalakan lagi dengan boton.');
  },

  // botgrup on/off  -> nyalakan/matikan bot di GRUP INI saja (kalau dipakai di grup)
  // botgrup semua on/off -> semua grup sekaligus (di chat pribadi, on/off langsung berlaku ke semua grup)
  botgrup: async ({ msg, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    const inGroup = jid.endsWith('@g.us');
    const all = /^(semua|all)$/i.test(args[0] || '');
    const v = onOff(((all ? args[1] : args[0]) || '').toLowerCase());
    const bot = settings.get('bot', {});
    if (inGroup && !all) {
      const off = { ...settings.get('botoff', {}) };
      if (v === null) {
        return reply(`Bot di grup ini: ${off[jid] ? 'MATI (dibiarkan)' : 'AKTIF'}.\nPakai: ${cfg.prefix}botgrup on/off\nSemua grup: ${cfg.prefix}botgrup semua on/off`);
      }
      if (v) delete off[jid]; else off[jid] = true;
      settings.set('botoff', off);
      return reply(v ? '✅ Bot diaktifkan di grup ini.' : '⛔ Bot dinonaktifkan di grup ini: semua aktivitas bot (balasan, welcome, pemberitahuan, antistroll, pengingat, game, dll.) berhenti total. Hanya owner yang masih bisa memakai perintah. Nyalakan lagi dengan ' + cfg.prefix + 'botgrup on');
    }
    if (v === null) return reply(`Bot di SEMUA grup: ${bot.groups === false ? 'MATI' : 'AKTIF'}.\nPakai: ${cfg.prefix}botgrup semua on/off (atau botgrup on/off di dalam grup untuk grup itu saja)`);
    settings.set('bot', { ...bot, groups: v });
    return reply(`Bot di semua grup ${v ? 'diaktifkan' : 'dinonaktifkan (owner tetap bisa)'}.`);
  },

  botpc: async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const v = onOff((args[0] || '').toLowerCase());
    const bot = { ...settings.get('bot', {}) };
    if (v === null) return reply(`Bot di chat pribadi: ${bot.pc === false ? 'MATI' : 'AKTIF'}.\nPakai: ${cfg.prefix}botpc on/off`);
    bot.pc = v;
    settings.set('bot', bot);
    return reply(`Bot di chat pribadi ${v ? 'diaktifkan' : 'dinonaktifkan (owner tetap bisa)'}.`);
  },

  setprefix: async ({ msg, args, reply, cfg }) => {
    // Owner utama atau bot sendiri (pesan dari akun bot) boleh mengganti prefix
    if (!isMainOwner(msg, cfg)) return reply('Perintah ini khusus owner utama atau bot.');
    const x = (args[0] || '').trim();
    if (!x) return reply(`Prefix sekarang: *${cfg.prefix}*\nGanti: ${cfg.prefix}setprefix <simbol>  (contoh: ${cfg.prefix}setprefix !)\nKembali ke bawaan: ${cfg.prefix}setprefix reset`);
    if (['reset', 'default', 'bawaan'].includes(x.toLowerCase())) {
      const def = '.';
      cfg.prefix = def;
      settings.set('prefix', def);
      return reply(`Prefix dikembalikan ke bawaan: *${def}*\nContoh: ${def}menu`);
    }
    if (x.length > 3 || /\s/.test(x)) return reply('Prefix maksimal 3 karakter tanpa spasi, contoh: . # / $ ! ~');
    if (/^[a-z0-9]+$/i.test(x)) return reply('Prefix sebaiknya simbol (. # / $ ! ~ dll), bukan huruf atau angka, supaya obrolan biasa tidak terbaca sebagai perintah.');
    cfg.prefix = x;
    settings.set('prefix', x);
    return reply(`✅ Prefix diganti menjadi: *${x}*\nContoh: ${x}menu\nTersimpan, tetap berlaku setelah bot restart. Lupa prefix? Ketik *${x}setprefix reset*`);
  },

  botinfo: async ({ sock, reply, cfg, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const mem = process.memoryUsage();
    let groups = '-';
    try {
      groups = Object.keys(await sock.groupFetchAllParticipating()).length;
    } catch (_) {}
    const bot = settings.get('bot', {});
    return reply(
      '*INFO BOT*\n' +
        `Aktif: ${dur(Date.now() - START)}\n` +
        `RAM bot: ${mb(mem.rss)} (heap ${mb(mem.heapUsed)})\n` +
        `RAM perangkat: ${mb(os.totalmem() - os.freemem())} / ${mb(os.totalmem())}\n` +
        `Node: ${process.version} (${process.platform}/${process.arch})\n` +
        `Prefix: ${cfg.prefix}\n` +
        `Jumlah grup: ${groups}\n` +
        `Bot di semua grup: ${bot.groups === false ? 'MATI' : 'AKTIF'}, di chat pribadi: ${bot.pc === false ? 'MATI' : 'AKTIF'}\n` +
        `Grup yang dimatikan: ${Object.keys(settings.get('botoff', {})).length}\n` +
        `User diban: ${listOf('banned').length}, co-owner: ${listOf('coowners').length}`
    );
  },

  cleartemp: async ({ reply, cfg, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const dir = path.join(cfg.dataDir, 'conv');
    let n = 0;
    let size = 0;
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith('.')) continue;
        const fp = path.join(dir, f);
        try {
          const st = fs.statSync(fp);
          // jangan hapus file yang baru dibuat (mungkin sedang dipakai konversi)
          if (!st.isFile() || Date.now() - st.mtimeMs < 120000) continue;
          size += st.size;
          fs.unlinkSync(fp);
          n++;
        } catch (_) {}
      }
    } catch (_) {}
    return reply(`Selesai. ${n} file sementara dihapus (${mb(size)}).`);
  },

  // ===== Ban & co-owner (owner) =====
  ban: async ({ sock, msg, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const t = targetOf(msg);
    const num = t ? null : phone(args.join(''));
    if (!t && (!num || num.length < 6)) return reply(`Format: ${cfg.prefix}ban @orang (atau balas pesannya / nomor 628xxx)`);
    const ids = t ? await expandTarget(sock, msg.key.remoteJid, t) : [num];
    if (ids.some((d) => phone(cfg.owner) === phone(d)) || (await protect.isProtected(sock, msg.key.remoteJid, t || num))) return reply(protect.MSG);
    const list = new Set(listOf('banned'));
    ids.forEach((d) => list.add(d));
    settings.set('banned', [...list]);
    return reply(`Diban dari semua fitur bot: ${ids.join(', ')}`);
  },

  unban: async ({ sock, msg, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const t = targetOf(msg);
    const num = t ? null : phone(args.join(''));
    if (!t && (!num || num.length < 6)) return reply(`Format: ${cfg.prefix}unban @orang (atau balas pesannya / nomor 628xxx)`);
    const ids = t ? await expandTarget(sock, msg.key.remoteJid, t) : [num];
    const next = listOf('banned').filter((d) => !ids.includes(d) && !ids.includes(phone(d)));
    settings.set('banned', next);
    return reply('Ban dicabut.');
  },

  listban: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const l = listOf('banned');
    return reply(l.length ? `*User diban (${l.length})*\n` + l.map((d, i) => `${i + 1}. ${d}`).join('\n') : 'Tidak ada user yang diban.');
  },

  tambahowner: async ({ sock, msg, args, reply, cfg }) => {
    if (!isMainOwner(msg, cfg)) return reply('Perintah ini khusus owner utama.');
    const t = targetOf(msg);
    const num = t ? null : phone(args.join(''));
    if (!t && (!num || num.length < 6)) return reply(`Format: ${cfg.prefix}tambahowner @orang (atau balas pesannya / nomor 628xxx)`);
    const ids = t ? await expandTarget(sock, msg.key.remoteJid, t) : [num];
    const list = new Set(listOf('coowners'));
    ids.forEach((d) => list.add(d));
    settings.set('coowners', [...list]);
    return reply(`Co-owner ditambahkan: ${ids.join(', ')}\nCo-owner bisa memakai semua perintah owner.`);
  },

  hapusowner: async ({ sock, msg, args, reply, cfg }) => {
    if (!isMainOwner(msg, cfg)) return reply('Perintah ini khusus owner utama.');
    const t = targetOf(msg);
    const num = t ? null : phone(args.join(''));
    if (!t && (!num || num.length < 6)) return reply(`Format: ${cfg.prefix}hapusowner @orang (atau balas pesannya / nomor 628xxx)`);
    const ids = t ? await expandTarget(sock, msg.key.remoteJid, t) : [num];
    settings.set('coowners', listOf('coowners').filter((d) => !ids.includes(d) && !ids.includes(phone(d))));
    return reply('Co-owner dihapus.');
  },

  listowner: async ({ reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const l = listOf('coowners');
    return reply(
      `*Owner utama:* ${cfg.owner || '(belum diatur)'}\n` +
        (l.length ? `*Co-owner (${l.length})*\n` + l.map((d, i) => `${i + 1}. ${d}`).join('\n') : 'Belum ada co-owner.')
    );
  },

  // ===== Daftar grup & siaran (owner) =====
  listgrup: async ({ sock, msg, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    let all;
    try {
      all = Object.values(await sock.groupFetchAllParticipating());
    } catch (_) {
      return reply('Gagal mengambil daftar grup, coba lagi.');
    }
    if (!all.length) return reply('Bot belum ada di grup mana pun.');
    all.sort((a, b) => String(a.subject).localeCompare(String(b.subject)));
    const me = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
    const off = settings.get('botoff', {});
    const lines = [`*DAFTAR GRUP (${all.length})*`];
    all.forEach((g, i) => {
      const mine = (g.participants || []).find((p) => [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => me.includes(d)));
      lines.push(
        `${i + 1}. ${g.subject || '(tanpa nama)'}\n   ${(g.participants || []).length} anggota, bot ${mine && mine.admin ? 'admin' : 'bukan admin'}${off[g.id] ? ', bot DIMATIKAN' : ''}`
      );
    });
    return sendLong(sock, msg.key.remoteJid, msg, lines);
  },

  siaran: async ({ sock, msg, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const m = msg.message || {};
    const ci = (m.extendedTextMessage && m.extendedTextMessage.contextInfo) || {};
    const quoted = ci.quotedMessage;
    const text = args.join(' ').trim() || (quoted && (quoted.conversation || (quoted.extendedTextMessage && quoted.extendedTextMessage.text))) || '';
    if (!text) return reply(`Format: ${cfg.prefix}siaran <pesan> (atau balas pesan teks dengan ${cfg.prefix}siaran)`);
    let all;
    try {
      all = Object.keys(await sock.groupFetchAllParticipating());
    } catch (_) {
      return reply('Gagal mengambil daftar grup, coba lagi.');
    }
    const off = settings.get('botoff', {});
    const targets = all.filter((g) => !off[g]);
    if (!targets.length) return reply('Tidak ada grup tujuan.');
    if (siaranJob) return reply(`Masih ada siaran berjalan (${siaranJob.idx}/${siaranJob.targets.length}). Tunggu selesai dulu.`);
    await reply(`Mengirim siaran ke ${targets.length} grup (jeda beberapa detik per grup agar aman). Kalau bot putus di tengah jalan, siaran dilanjutkan otomatis dari grup terakhir.`);
    siaranJob = { text, targets, idx: 0, ok: 0, gagal: 0, chat: msg.key.remoteJid, t: Date.now() };
    return siaranRun(siaranJob);
  },

  // ===== Kelola member & pesan (admin/owner) =====
  add: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg, args, reply, cfg } = ctx;
    const nums = [...new Set(args.join(' ').split(/[\s,]+/).map(phone).filter((n) => n.length >= 8 && n.length <= 15))];
    if (!nums.length) return reply(`Format: ${cfg.prefix}add 628xxx [628yyy ...] (bisa banyak, pisah spasi)`);
    const ok = [];
    const gagal = [];
    for (const n of nums) {
      try {
        const res = await sock.groupParticipantsUpdate(msg.key.remoteJid, [n + '@s.whatsapp.net'], 'add');
        const st = String((res && res[0] && res[0].status) || '200');
        if (st === '200') ok.push(n);
        else if (st === '409') gagal.push(`${n} (sudah ada di grup)`);
        else if (st === '403') gagal.push(`${n} (privasi: harus undang lewat tautan)`);
        else if (st === '408') gagal.push(`${n} (baru keluar dari grup)`);
        else gagal.push(`${n} (kode ${st})`);
      } catch (_) {
        gagal.push(`${n} (gagal, pastikan bot admin)`);
      }
      if (nums.length > 1) await sleep(1500);
    }
    return reply(
      (ok.length ? `Berhasil ditambahkan: ${ok.join(', ')}\n` : '') + (gagal.length ? `Gagal:\n- ${gagal.join('\n- ')}` : '')
    );
  },

  // !del = hapus SATU pesan (yang kamu balas)
  del: async (ctx) => {
    const { sock, msg, reply, cfg } = ctx;
    const p = cfg.prefix;
    const jid = msg.key.remoteJid || '';
    const ci = (msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
    if (!ci.stanzaId) {
      return reply(
        `*${p}del - hapus 1 pesan*\n` +
          `Cara pakai: BALAS (reply) pesan yang mau dihapus, lalu ketik ${p}del\n` +
          `Hanya menghapus pesan yang kamu balas itu saja.\n\n` +
          `Mau hapus SEMUA pesan seseorang? Pakai ${p}delall @orang\n` +
          `(Admin/owner saja. Bot harus jadi admin grup untuk menghapus pesan orang lain.)`
      );
    }
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const key = { remoteJid: jid, fromMe: false, id: ci.stanzaId, participant: ci.participant };
    try {
      await sock.sendMessage(jid, { delete: key });
    } catch (_) {
      try {
        await sleep(800);
        await sock.sendMessage(jid, { delete: key });
      } catch (_2) {
        return reply('Gagal menghapus. Pastikan bot adalah admin grup.');
      }
    }
    await sock.sendMessage(jid, { delete: msg.key }).catch(() => {}); // rapikan perintahnya juga
  },

  // !delall = hapus SEMUA pesan terbaru seseorang (dari catatan bot, sampai ±6000 pesan grup terakhir)
  delall: async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    const p = cfg.prefix;
    const jid = msg.key.remoteJid || '';
    const ci = (msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
    const t = targetOf(msg);
    const num = !t ? phone(args.join('')) : '';
    if (!t && num.length < 8) {
      return reply(
        `*${p}delall - hapus SEMUA pesan seseorang*\n` +
          `Cara pakai (pilih salah satu):\n` +
          `• ${p}delall @orang  → tag orangnya\n` +
          `• balas pesan orang itu dengan ${p}delall\n` +
          `• ${p}delall 628xxx  → pakai nomornya\n\n` +
          `Menghapus semua pesan orang itu yang masih tercatat di bot (pesan yang masuk sejak bot aktif, maksimal ±6000 pesan terakhir di semua grup), termasuk pesan yang kamu balas.\n` +
          `Cuma mau hapus 1 pesan? Pakai ${p}del (balas pesannya).\n` +
          `Khusus admin/owner. Bot harus jadi admin grup.`
      );
    }
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const ids = t ? await expandTarget(sock, jid, t) : await expandTarget(sock, jid, num + '@s.whatsapp.net');
    if (ids.some((d) => phone(cfg.owner) === phone(d)) || (await protect.isProtected(sock, jid, t || num))) return reply('Pesan owner dan bot tidak bisa dihapus lewat perintah ini.');
    await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});

    const list = store.keysOf(jid).filter((k) => [k.participant, k.participantAlt, k.participantPn, k.senderPn].filter(Boolean).map(digits).some((d) => ids.includes(d)));
    const keys = list.map((k) => ({ remoteJid: jid, fromMe: false, id: k.id, participant: k.participant }));
    if (ci.stanzaId && ci.participant && ids.includes(digits(ci.participant)) && !keys.some((k) => k.id === ci.stanzaId)) {
      keys.push({ remoteJid: jid, fromMe: false, id: ci.stanzaId, participant: ci.participant });
    }
    if (!keys.length) {
      return reply('Tidak ada pesan orang itu yang tercatat di bot (hanya pesan yang masuk sejak bot aktif yang bisa dihapus).');
    }
    let ok = 0;
    let gagal = 0;
    for (const key of keys) {
      let done = false;
      for (let i = 0; i < 2 && !done; i++) {
        try {
          await sock.sendMessage(jid, { delete: key });
          done = true;
        } catch (_) {
          await sleep(700);
        }
      }
      if (done) ok++;
      else gagal++;
      await sleep(350);
    }
    return reply(`Selesai: ${ok} pesan dihapus${gagal ? `, ${gagal} gagal (pastikan bot admin grup)` : ''}.`);
  },

  pinpesan: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg, args, reply, cfg } = ctx;
    const ci = (msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
    if (!ci.stanzaId) return reply(`Balas pesan yang mau disematkan dengan ${cfg.prefix}pinpesan [1|7|30 hari]`);
    const days = [1, 7, 30].includes(parseInt(args[0], 10)) ? parseInt(args[0], 10) : 7;
    try {
      await sock.sendMessage(msg.key.remoteJid, {
        pin: { remoteJid: msg.key.remoteJid, fromMe: false, id: ci.stanzaId, participant: ci.participant },
        type: 1,
        time: days * 86400,
      });
      return reply(`Pesan disematkan ${days} hari.`);
    } catch (_) {
      return reply('Gagal menyematkan pesan. Pastikan bot admin dan versi WhatsApp mendukung.');
    }
  },

  unpinpesan: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg, reply, cfg } = ctx;
    const ci = (msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
    if (!ci.stanzaId) return reply(`Balas pesan yang mau dilepas sematannya dengan ${cfg.prefix}unpinpesan`);
    try {
      await sock.sendMessage(msg.key.remoteJid, {
        pin: { remoteJid: msg.key.remoteJid, fromMe: false, id: ci.stanzaId, participant: ci.participant },
        type: 2,
      });
      return reply('Sematan dilepas.');
    } catch (_) {
      return reply('Gagal melepas sematan.');
    }
  },

  // Terima semua permintaan bergabung
  accall: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg, reply } = ctx;
    const jid = msg.key.remoteJid;
    let list;
    try {
      list = await sock.groupRequestParticipantsList(jid);
    } catch (_) {
      return reply('Gagal mengambil daftar permintaan. Pastikan bot adalah admin grup.');
    }
    if (!list || !list.length) return reply('Tidak ada permintaan bergabung yang menunggu.');
    const ids = list.map((x) => x.jid || x.phone_number || x.id).filter(Boolean);
    try {
      await sock.groupRequestParticipantsUpdate(jid, ids, 'approve');
      return reply(`${ids.length} permintaan bergabung diterima.`);
    } catch (_) {
      return reply('Gagal menerima permintaan. Pastikan bot adalah admin grup.');
    }
  },

  // ===== Daftar warn / mute (admin/owner) =====
  listwarn: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg } = ctx;
    const jid = msg.key.remoteJid;
    const g = settings.get('groups', {})[jid] || {};
    const entries = Object.entries(g.warns || {}).filter(([, n]) => n > 0);
    if (!entries.length) return ctx.reply('Tidak ada peringatan aktif di grup ini.');
    const mentions = [];
    const lines = ['*Peringatan aktif*'];
    entries.forEach(([d, n], i) => {
      const j = jidFor(meta, d);
      mentions.push(j);
      lines.push(`${i + 1}. @${digits(j)} - ${n}x`);
    });
    return sock.sendMessage(jid, { text: lines.join('\n'), mentions }, { quoted: msg });
  },

  listmuted: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg } = ctx;
    const jid = msg.key.remoteJid;
    const g = settings.get('groups', {})[jid] || {};
    const now = Date.now();
    const PERM = 8.64e15;
    const left = (t) => (t >= PERM ? 'tanpa batas waktu' : `sisa ${dur(t - now)}`);
    const entries = Object.entries(g.muted || {}).filter(([, t]) => t > now);
    const mentions = [];
    const lines = [];
    lines.push(g.muteAll > now ? `🔇 Grup di-mute: ${left(g.muteAll)}` : '🔊 Grup tidak di-mute');
    lines.push(g.botMute > now ? `🤐 Bot di-mute: ${left(g.botMute)}` : '🔔 Bot tidak di-mute');
    if (entries.length) {
      lines.push('', '*Member di-mute*');
      entries.forEach(([d, t], i) => {
        const j = jidFor(meta, d);
        mentions.push(j);
        lines.push(`${i + 1}. @${digits(j)} - ${left(t)}`);
      });
    } else {
      lines.push('', 'Tidak ada member yang sedang di-mute.');
    }
    return sock.sendMessage(jid, { text: lines.join('\n'), mentions }, { quoted: msg });
  },

  // ===== Lockdown & menu (owner) =====
  lockdown: async ({ msg, reply, cfg }) => {
    if (!isMainOwner(msg, cfg)) return reply('Perintah ini khusus owner utama.');
    settings.set('bot', { ...settings.get('bot', {}), lockdown: true });
    return reply(`🔐 LOCKDOWN aktif: bot hanya melayani owner utama (co-owner dan semua orang lain diabaikan).\nBatalkan dengan ${cfg.prefix}unlock`);
  },

  unlock: async ({ msg, reply, cfg }) => {
    if (!isMainOwner(msg, cfg)) return reply('Perintah ini khusus owner utama.');
    const bot = { ...settings.get('bot', {}) };
    delete bot.lockdown;
    settings.set('bot', bot);
    return reply('🔓 Lockdown dibatalkan. Bot kembali normal.');
  },

  menuon: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    settings.set('menuoff', false);
    return reply('Menu diaktifkan: semua member bisa membuka menu.');
  },

  menuoff: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    settings.set('menuoff', true);
    return reply('Menu disembunyikan dari member. Owner tetap bisa membukanya.');
  },

  menustatus: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    return reply(`Menu untuk member: ${settings.get('menuoff', false) ? 'DISEMBUNYIKAN' : 'AKTIF'}`);
  },

  admind: async ({ msg, reply, cfg }) => {
    if (!isMainOwner(msg, cfg)) return reply('Perintah ini khusus owner utama.');
    const n = listOf('coowners').length;
    settings.set('coowners', []);
    settings.set('coownerGroups', []);
    return reply(`Semua co-owner dihapus (${n} orang).`);
  },

  // ===== Blacklist tambahan (owner) =====
  listbl: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const l = listOf('blacklist');
    return reply(l.length ? `*Blacklist (${l.length})*\n` + l.map((d, i) => `${i + 1}. ${d}`).join('\n') : 'Blacklist kosong.');
  },

  unblacklist: async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const nums = args.join(' ').split(/[\s,]+/).map(phone).filter((n) => n.length >= 6);
    if (!nums.length) return reply(`Format: ${cfg.prefix}unblacklist 628xxx[, 628yyy ...]`);
    const before = listOf('blacklist');
    const next = before.filter((d) => !nums.includes(d) && !nums.includes(phone(d)));
    settings.set('blacklist', next);
    return reply(`${before.length - next.length} nomor dihapus dari blacklist.`);
  },

  // Balas pesan seseorang di grup dengan !lidbl -> id (LID) dan nomornya masuk blacklist
  lidbl: async ({ sock, msg, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const t = targetOf(msg);
    if (!t) return reply(`Balas (reply) pesan orangnya, atau tag @orang, lalu ketik ${cfg.prefix}lidbl`);
    const ids = await expandTarget(sock, msg.key.remoteJid, t);
    if (ids.some((d) => phone(cfg.owner) === phone(d)) || (await protect.isProtected(sock, msg.key.remoteJid, t))) return reply(protect.MSG);
    const list = new Set(listOf('blacklist'));
    ids.forEach((d) => list.add(d));
    settings.set('blacklist', [...list]);
    return reply(`Masuk blacklist: ${ids.join(', ')}\nOtomatis dikeluarkan kalau masuk grup atau kirim pesan.`);
  },

  unlid: async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const x = (args[0] || '').replace(/\D/g, '');
    if (!x) return reply(`Format: ${cfg.prefix}unlid <angka LID>`);
    settings.set('blacklist', listOf('blacklist').filter((d) => d !== x));
    return reply('Dihapus dari blacklist.');
  },

  // Cari semua anggota blacklist di grup ini lalu keluarkan
  scanbl: async ({ sock, msg, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Perintah ini hanya bisa dipakai di grup.');
    const bl = listOf('blacklist');
    if (!bl.length) return reply('Blacklist kosong.');
    let meta;
    try {
      meta = await sock.groupMetadata(jid);
    } catch (_) {
      return reply('Gagal mengambil data grup, coba lagi.');
    }
    let found = meta.participants.filter(
      (p) => !p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => bl.includes(d) || bl.includes(phone(d)))
    );
    const keep = [];
    for (const p of found) if (!(await protect.isProtected(sock, jid, p.phoneNumber || p.id))) keep.push(p); // owner/co-owner/bot dilewati
    found = keep;
    if (!found.length) return reply('Tidak ada anggota blacklist di grup ini.');
    let ok = 0;
    for (const p of found) {
      try {
        await sock.groupParticipantsUpdate(jid, [p.id], 'remove');
        ok++;
      } catch (_) {}
      await sleep(1200);
    }
    return reply(`${found.length} anggota blacklist ditemukan, ${ok} dikeluarkan${ok < found.length ? ' (sisanya gagal, pastikan bot admin)' : ''}.`);
  },

  // Cek JID/LID dari nomor
  jid: async ({ sock, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const nums = [...new Set(args.join(' ').split(/[\s,]+/).map(phone).filter((n) => n.length >= 6))];
    if (!nums.length) return reply(`Format: ${cfg.prefix}jid 628xxx[, 1xxx, 84xxx]`);
    let res = [];
    try {
      res = await sock.onWhatsApp(...nums.map((n) => n + '@s.whatsapp.net'));
    } catch (_) {
      return reply('Gagal mengecek nomor, coba lagi.');
    }
    const lines = nums.map((n) => {
      const r = (res || []).find((x) => digits(x.jid) === n);
      if (!r || !r.exists) return `${n}: tidak terdaftar di WhatsApp`;
      return `${n}: ${r.jid}${r.lid ? `\n   LID: ${r.lid}` : ''}`;
    });
    return reply('*Hasil cek JID*\n' + lines.join('\n'));
  },

  // ===== Remote grup "tancap" (owner) =====
  tancap: async ({ msg, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Perintah ini hanya bisa dipakai di grup.');
    const l = listOf('tancap');
    if (l.includes(jid)) return reply('Grup ini sudah terdaftar.');
    settings.set('tancap', [...l, jid]);
    return reply(`Grup ini didaftarkan (nomor ${l.length + 1}). Kontrol dari mana saja: ${cfg.prefix}closegrup / ${cfg.prefix}opengrup [nomor], lihat daftar: ${cfg.prefix}listtancap`);
  },

  listtancap: async ({ sock, msg, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const l = listOf('tancap');
    if (!l.length) return reply('Belum ada grup yang didaftarkan. Ketik tancap di grup yang mau dikontrol.');
    const lines = ['*Grup terdaftar (tancap)*'];
    for (let i = 0; i < l.length; i++) {
      let name = l[i].split('@')[0];
      try {
        name = (await getMeta(sock, l[i])).subject;
      } catch (_) {}
      lines.push(`${i + 1}. ${name}`);
    }
    return sendLong(sock, msg.key.remoteJid, msg, lines);
  },

  resettancap: async ({ reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    settings.set('tancap', []);
    return reply('Semua data tancap dihapus.');
  },

  closegrup: async (ctx) => tancapSet(ctx, true),
  opengrup: async (ctx) => tancapSet(ctx, false),

  // ===== Lain-lain =====
  // Ucapan selamat meriah untuk anggota
  cgrup: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg, args, reply, cfg } = ctx;
    const t = targetOf(msg);
    if (!t) return reply(`Format: ${cfg.prefix}cgrup @orang [ucapan]\nContoh: ${cfg.prefix}cgrup @budi selamat ulang tahun!`);
    const words = args.filter((a) => !a.startsWith('@')).join(' ').trim() || 'Selamat ya!';
    return sock.sendMessage(
      msg.key.remoteJid,
      {
        text: `🎉🎊🥳🎉🎊🥳🎉🎊🥳\n\n✨ *${words.toUpperCase()}* ✨\n\nuntuk @${digits(t)} 🎈\n\n🎉🎊🥳🎉🎊🥳🎉🎊🥳`,
        mentions: [t],
      },
      { quoted: msg }
    );
  },

  // Foto profil seseorang / grup. Bisa langsung pakai nomor (!dpp 60123456789), tidak harus satu grup
  // dengan targetnya: nomor dicek ke WhatsApp dulu lalu fotonya diambil.
  dpp: async ({ sock, msg, args, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    const isGroup = jid.endsWith('@g.us');
    let num = phone(args.filter((a) => !a.startsWith('@')).join(''));
    // Rapikan nomor Indonesia: 0812.. / +62812.. / +62 0812.. -> 62812.. . Nomor negara lain (+60, +81, +1, dst.)
    // dipakai apa adanya, jadi harus lengkap dengan kode negara.
    if (num.startsWith('620')) num = '62' + num.slice(3);
    const hasNum = num.length >= 8 && num.length <= 15;
    const alts = [];
    if (hasNum) {
      // Nomor yang diketik menang atas pesan yang dibalas / tag
      alts.push(num + '@s.whatsapp.net');
      try {
        const r = await sock.onWhatsApp(num + '@s.whatsapp.net');
        const x = Array.isArray(r) ? r[0] : null;
        if (x && x.exists === false) return reply('Nomor ' + num + ' tidak terdaftar di WhatsApp.');
        if (x && x.jid && !alts.includes(x.jid)) alts.unshift(x.jid);
        if (x && x.lid && !alts.includes(x.lid)) alts.push(x.lid);
      } catch (_) {} // pengecekan gagal: tetap coba ambil foto langsung
    } else if (isGroup) {
      // Grup tanpa nomor: balas pesan orangnya / tag @orang
      const t = targetOf(msg);
      if (!t) return reply('Balas pesan orangnya, tag @orang, atau tulis nomornya (contoh: .dpp 60123456789).');
      alts.push(t);
    } else {
      // Chat pribadi tanpa nomor: otomatis lawan bicara
      alts.push(jid);
      const k = msg.key || {};
      for (const a of [k.remoteJidAlt, k.senderPn]) if (a) alts.push(a);
    }
    const shown = alts.find((x) => x.endsWith('@s.whatsapp.net')) || alts[0];
    return sendPhoto(sock, msg, reply, alts, 'Foto profil @' + digits(shown));
  },

  setpackauthor: async ({ args, reply, cfg, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const raw = args.join(' ').trim();
    const cur = require('./exif').current();
    if (!raw) {
      return reply(
        `Pack stiker sekarang: ${cur.pack}\nAuthor: ${cur.author}\n\n` +
          `Ganti: ${cfg.prefix}setpackauthor <pack> - <author>\nContoh: ${cfg.prefix}setpackauthor Stiker Roma - Romabot\n` +
          `Kembali ke bawaan: ${cfg.prefix}setpackauthor reset`
      );
    }
    if (/^(reset|bawaan|default)$/i.test(raw)) {
      settings.set('stickerpack', null);
      const d = require('./exif').current();
      return reply(`Dikembalikan ke bawaan.\nPack: ${d.pack}\nAuthor: ${d.author}`);
    }
    const parts = raw.split(/\s+[-–—]\s+|\s*\|\s*/);
    if (parts.length < 2 || !parts[0].trim() || !parts.slice(1).join(' ').trim()) {
      return reply(`Format: ${cfg.prefix}setpackauthor <pack> - <author>\nKiri nama pack, kanan author. Contoh: ${cfg.prefix}setpackauthor Stiker Roma - Romabot`);
    }
    const pack = parts[0].trim().slice(0, 60);
    const author = parts.slice(1).join(' - ').trim().slice(0, 60);
    settings.set('stickerpack', { pack, author });
    return reply(`Berlaku untuk semua stiker berikutnya.\nPack: ${pack}\nAuthor: ${author}`);
  },

  dpg: async ({ sock, msg, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Perintah ini hanya bisa dipakai di grup.');
    return sendPhoto(sock, msg, reply, jid, 'Foto profil grup');
  },
};

commands.onbot = commands.boton;
commands.offbot = commands.botoff;
commands.pin = commands.pinpesan;
commands.unpin = commands.unpinpesan;
commands.listmute = commands.listmuted;
commands.delpesan = commands.del;
commands.hapuspesan = commands.del;
commands.hapus1 = commands.del;
commands.hapussemua = commands.delall;
commands.hapussemuapesan = commands.delall;
commands.deleteall = commands.delall;
commands.ownerbot = commands.tambahowner;
commands.unownerbot = commands.hapusowner;
commands.removeowner = commands.hapusowner;
commands.globalchat = commands.siaran;
commands.listblacklist = commands.listbl;

module.exports = { commands, blocked, applyPrefix, isCoOwner, isMainOwner, groupOff, withCtx, ownerContext, muteSend };
