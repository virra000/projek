// Fitur grup dari Romabot2026: welcome, warn, mute, anti-link, AFK, giveaway, poll.
// Murni JavaScript (aman untuk nodejs-mobile). Welcome dan anti-link MATI secara bawaan,
// admin/owner menyalakannya per grup. Pengaturan disimpan di settings.json ("groups", "afk").
const settings = require('./settings');
const protect = require('./protect');

const MAX_WARN = 3;
// Batas peringatan per grup (diatur !setmaxwarn), bawaan 3
const maxWarn = (jid) => Number((settings.get('groups', {})[jid] || {}).maxwarn) || MAX_WARN;
const LINK_RE = /(https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/)\S+/i;
// Durasi lengkap sampai detik: "1 jam 2 menit 5 detik"
function fmtDur(ms) {
  let s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const seg = [];
  if (h) seg.push(`${h} jam`);
  if (m || h) seg.push(`${m} menit`);
  seg.push(`${s} detik`);
  return seg.join(' ');
}
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

// ---------- Data per grup ----------
function getG(jid) {
  const all = settings.get('groups', {});
  return all[jid] || {};
}
function setG(jid, patch) {
  const all = { ...settings.get('groups', {}) };
  all[jid] = { ...(all[jid] || {}), ...patch };
  settings.set('groups', all);
}

// ---------- Metadata & admin (di-cache 60 detik) ----------
const metaCache = new Map();
async function getMeta(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.t < 60000) return c.meta;
  const meta = await sock.groupMetadata(jid);
  metaCache.set(jid, { t: Date.now(), meta });
  return meta;
}

function senderIds(msg) {
  return [msg.key.participant, msg.key.participantAlt, msg.key.participantPn]
    .filter(Boolean)
    .map(digits);
}

function isAdminMsg(meta, msg) {
  const ids = senderIds(msg);
  return meta.participants.some(
    (p) =>
      p.admin &&
      [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
}

// Pastikan di grup dan pengirim admin/owner. Mengembalikan metadata atau null (sudah membalas).
async function needAdmin({ sock, msg, reply, isOwner }) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) {
    await reply('Perintah ini hanya bisa dipakai di grup.');
    return null;
  }
  let meta;
  try {
    meta = await getMeta(sock, jid);
  } catch (e) {
    await reply('Gagal mengambil data grup, coba lagi.');
    return null;
  }
  if (!isOwner && !isAdminMsg(meta, msg)) {
    await reply('Perintah ini khusus admin grup atau owner.');
    return null;
  }
  return meta;
}

// Target = orang yang di-mention, atau pengirim pesan yang dibalas
function targetOf(msg) {
  const ci =
    (msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
  const men = ci.mentionedJid && ci.mentionedJid[0];
  return men || ci.participant || null;
}

const del = (sock, msg) =>
  sock.sendMessage(msg.key.remoteJid, { delete: msg.key }).catch(() => {});

// ---------- Mute seluruh grup & mute bot ----------
// !mute [menit]     (tanpa @orang) -> semua pesan non-admin dihapus selama waktu itu; tanpa menit = sampai !unmute
// !mutebot [menit]                 -> bot tidak melayani member biasa di grup ini (admin/owner tetap dilayani)
// Disimpan per grup: muteAll / botMute = waktu berakhir (PERM = tanpa batas waktu).
const PERM = 8.64e15;
const MAX_MUTE_MIN = 10080; // 7 hari
const active = (t) => !!t && t > Date.now();
const fmtLeft = (t) => (t >= PERM ? 'tanpa batas waktu (sampai di-unmute)' : fmtDur(t - Date.now()));

// "10" / "10m" / "10 menit" / "2j" / "2 jam" -> menit. Tidak ada angka -> null (tanpa durasi).
function parseMins(args) {
  const a = (args || []).filter((x) => !String(x).startsWith('@'));
  for (let i = a.length - 1; i >= 0; i--) {
    const m = String(a[i]).toLowerCase().match(/^(\d+)(m|menit|j|jam)?$/);
    if (!m) continue;
    let n = parseInt(m[1], 10);
    let unit = m[2];
    if (!unit && a[i + 1]) unit = String(a[i + 1]).toLowerCase(); // "2 jam"
    if (unit === 'j' || unit === 'jam') n *= 60;
    return Math.min(Math.max(n, 1), MAX_MUTE_MIN);
  }
  return null;
}

function botIsAdmin(meta, sock) {
  const ids = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
  return meta.participants.some(
    (p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
}

// Umumkan otomatis saat waktu mute habis (cadangan: pengecekan waktu tetap jalan walau pengumuman gagal)
function armEnd(sock, jid, field, until, text) {
  if (!until || until >= PERM) return;
  const t = setTimeout(() => {
    if (getG(jid)[field] !== until) return; // sudah diganti / dicabut
    setG(jid, { [field]: 0 });
    sock.sendMessage(jid, { text }).catch(() => {});
  }, Math.max(until - Date.now(), 0) + 500);
  if (t.unref) t.unref();
}

// Dipanggil index.js sebelum pesan diproses. true = pesan non-admin dihapus karena grup di-mute.
async function gate(sock, msg, isOwner) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us') || msg.key.fromMe || isOwner) return false;
  if (!active(getG(jid).muteAll)) return false;
  try {
    if (isAdminMsg(await getMeta(sock, jid), msg)) return false;
  } catch (_) {
    return false;
  }
  await del(sock, msg);
  return true;
}

// Dipanggil handler.js. true = bot sedang di-mute untuk member biasa -> abaikan (tidak melayani).
async function botMuted(sock, msg, isOwner) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us') || msg.key.fromMe || isOwner) return false;
  if (!active(getG(jid).botMute)) return false;
  try {
    return !isAdminMsg(await getMeta(sock, jid), msg);
  } catch (_) {
    return false;
  }
}

// ---------- Hook pesan biasa: mute, anti-link, AFK ----------
async function onMessage({ sock, msg, text, cfg, isOwner }) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us') || msg.key.fromMe) return false;
  const g = getG(jid);
  const ids = senderIds(msg);
  const now = Date.now();

  // Mute: pesan orang yang di-mute dihapus
  if (g.muted) {
    const hit = ids.find((d) => g.muted[d] && g.muted[d] > now);
    if (hit && !isOwner) {
      await del(sock, msg);
      return true;
    }
  }

  // Anti-link: hapus pesan berisi tautan dari non-admin, peringatan 3x lalu keluarkan
  if (g.antilink && LINK_RE.test(text) && !isOwner) {
    let admin = false;
    try {
      admin = isAdminMsg(await getMeta(sock, jid), msg);
    } catch (_) {}
    if (!admin) {
      await del(sock, msg);
      const who = ids[0] || 'x';
      const warns = { ...(g.warns || {}) };
      warns[who] = (warns[who] || 0) + 1;
      if (warns[who] >= maxWarn(jid)) {
        delete warns[who];
        setG(jid, { warns });
        await sock.sendMessage(jid, {
          text: `@${who} dikeluarkan karena mengirim tautan ${maxWarn(jid)}x.`,
          mentions: [msg.key.participant],
        });
        await sock.groupParticipantsUpdate(jid, [msg.key.participant], 'remove').catch(() => {});
      } else {
        setG(jid, { warns });
        await sock.sendMessage(jid, {
          text: `@${who} dilarang kirim tautan di grup ini (${warns[who]}/${maxWarn(jid)}).`,
          mentions: [msg.key.participant],
        });
      }
      return true;
    }
  }

  // AFK: sambut kembali pengirim yang AFK, kabari kalau ada yang me-mention orang AFK
  const afk = settings.get('afk', {});
  const isAfkCmd = text.toLowerCase().startsWith(cfg.prefix + 'afk');
  const me = ids.find((d) => afk[d]);
  if (me && !isAfkCmd) {
    const lama = fmtDur(now - afk[me].since);
    const next = { ...afk };
    delete next[me];
    settings.set('afk', next);
    await sock.sendMessage(jid, { text: `@${me} sudah kembali.\nAlasan AFK: ${afk[me].reason}\nLama AFK: ${lama}`, mentions: [msg.key.participant] }, { quoted: msg });
  }
  const ci = (msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
  const tagged = [...(ci.mentionedJid || []), ci.participant].filter(Boolean).map(digits);
  for (const t of tagged) {
    if (afk[t] && !ids.includes(t)) {
      await sock.sendMessage(jid, { text: `@${t} sedang AFK sudah ${fmtDur(now - afk[t].since)}.\nAlasan: ${afk[t].reason}`, mentions: [t + '@s.whatsapp.net'] }, { quoted: msg });
      break;
    }
  }
  return false;
}

// ---------- Welcome (dipanggil dari event group-participants.update) ----------
const jidOf = (x) => (x && typeof x === 'object' ? x.phoneNumber || x.id : x) || null;

// Catat siapa yang menjadikan/menurunkan admin (disimpan di settings.json, maksimal 100 catatan per grup)
function logAdminChange(ev) {
  const all = { ...settings.get('adminlog', {}) };
  const list = (all[ev.id] || []).slice();
  const by = jidOf(ev.authorPn) || jidOf(ev.author);
  for (const t of ev.participants || []) {
    list.push({ t: Date.now(), action: ev.action, by, target: jidOf(t) });
  }
  all[ev.id] = list.slice(-100);
  settings.set('adminlog', all);
}

async function onParticipants(sock, ev) {
  if (ev && (ev.action === 'promote' || ev.action === 'demote')) {
    try {
      logAdminChange(ev);
    } catch (_) {}
    return;
  }
  if (!ev || (ev.action !== 'add' && ev.action !== 'remove')) return;
  const g = getG(ev.id);
  const leaving = ev.action === 'remove';
  if (!(leaving ? g.goodbye : g.welcome)) return;
  let subject = 'grup ini';
  try {
    subject = (await getMeta(sock, ev.id)).subject;
  } catch (_) {}
  const list = (ev.participants || []).map((p) => (typeof p === 'string' ? p : p.phoneNumber || p.id));
  const tpl = leaving
    ? g.goodbyeText || 'Selamat tinggal @user, sampai jumpa lagi dari *{grup}*.'
    : g.welcomeText || 'Selamat datang @user di *{grup}*! Jangan lupa baca deskripsi grup.';
  for (const jid of list) {
    const text = tpl
      .replace(/@user|\{tag\}/gi, '@' + digits(jid))
      .replace(/\{nomor\}/gi, digits(jid))
      .replace(/\{grup\}/gi, subject);
    await sock.sendMessage(ev.id, { text, mentions: [jid] }).catch(() => {});
  }
}

// ---------- Giveaway & poll (disimpan di memori, hilang kalau bot restart) ----------
const giveaways = new Map();
const polls = new Map();
require('./persist').register('giveaway-poll', {
  dump: () => ({ giveaways, polls }),
  load: (d) => {
    for (const [k, v] of d.giveaways || []) giveaways.set(k, v);
    for (const [k, v] of d.polls || []) polls.set(k, v);
  },
});

const onOff = (v) => (v === 'on' ? true : v === 'off' ? false : null);

const commands = {
  welcome: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const [sub, ...rest] = ctx.args;
    if (sub === 'set') {
      const t = rest.join(' ').trim();
      if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}welcome set Halo @user, selamat datang di {grup}!`);
      setG(jid, { welcomeText: t });
      return ctx.reply('Teks welcome disimpan.');
    }
    const v = onOff((sub || '').toLowerCase());
    if (v === null) return ctx.reply(`Welcome ${getG(jid).welcome ? 'AKTIF' : 'MATI'}. Pakai: welcome on/off, atau welcome set <teks> (@user = nama, {grup} = nama grup)`);
    setG(jid, { welcome: v });
    return ctx.reply(`Welcome ${v ? 'diaktifkan' : 'dimatikan'}.`);
  },

  goodbye: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const [sub, ...rest] = ctx.args;
    if (sub === 'set') {
      const t = rest.join(' ').trim();
      if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}goodbye set Sampai jumpa @user dari {grup}!`);
      setG(jid, { goodbyeText: t });
      return ctx.reply('Teks goodbye disimpan.');
    }
    const v = onOff((sub || '').toLowerCase());
    if (v === null) return ctx.reply(`Goodbye ${getG(jid).goodbye ? 'AKTIF' : 'MATI'}. Pakai: goodbye on/off, atau goodbye set <teks> (@user = nama, {grup} = nama grup)`);
    setG(jid, { goodbye: v });
    return ctx.reply(`Goodbye ${v ? 'diaktifkan' : 'dimatikan'}.`);
  },

  promote: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const t = targetOf(ctx.msg);
    if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}promote @orang  (atau balas pesannya)`);
    try {
      await ctx.sock.groupParticipantsUpdate(ctx.msg.key.remoteJid, [t], 'promote');
      return ctx.sock.sendMessage(ctx.msg.key.remoteJid, { text: `@${digits(t)} sekarang jadi admin.`, mentions: [t] }, { quoted: ctx.msg });
    } catch (_) {
      return ctx.reply('Gagal. Pastikan bot adalah admin grup.');
    }
  },

  demote: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const t = targetOf(ctx.msg);
    if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}demote @orang  (atau balas pesannya)`);
    if (await protect.isProtected(ctx.sock, ctx.msg.key.remoteJid, t)) return ctx.reply(protect.MSG);
    try {
      await ctx.sock.groupParticipantsUpdate(ctx.msg.key.remoteJid, [t], 'demote');
      return ctx.sock.sendMessage(ctx.msg.key.remoteJid, { text: `@${digits(t)} tidak lagi jadi admin.`, mentions: [t] }, { quoted: ctx.msg });
    } catch (_) {
      return ctx.reply('Gagal. Pastikan bot adalah admin grup.');
    }
  },

  listadmin: async ({ sock, msg, reply }) => {
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Hanya di grup.');
    let meta;
    try {
      meta = await getMeta(sock, jid);
    } catch (_) {
      return reply('Gagal mengambil data grup, coba lagi.');
    }
    const admins = meta.participants.filter((p) => p.admin);
    if (!admins.length) return reply('Tidak ada admin.');
    const ids = admins.map((p) => p.phoneNumber || p.id);
    return sock.sendMessage(
      jid,
      { text: `*Admin grup (${admins.length})*\n` + ids.map((j, i) => `${i + 1}. @${digits(j)}`).join('\n'), mentions: ids },
      { quoted: msg }
    );
  },

  // ---- Perintah owner bot: tag admin / owner grup, riwayat perubahan admin ----
  admin: async ({ sock, msg, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Perintah ini hanya bisa dipakai di grup.');
    let meta;
    try {
      meta = await getMeta(sock, jid);
    } catch (e) {
      return reply('Gagal mengambil data grup, coba lagi.');
    }
    const admins = meta.participants.filter((p) => p.admin);
    if (!admins.length) return reply('Tidak ada admin.');
    const ids = admins.map((p) => p.id);
    const lines = admins.map((p, i) => `${i + 1}. @${digits(p.id)}${p.admin === 'superadmin' ? ' 👑 (owner)' : ''}`);
    return sock.sendMessage(
      jid,
      { text: `*Semua admin grup (${admins.length})*\n` + lines.join('\n'), mentions: ids },
      { quoted: msg }
    );
  },

  // Di grup + owner bot: tag owner (pembuat) grup. Selain itu: kontak owner bot seperti biasa.
  owner: async ({ sock, msg, reply, cfg, isOwner }) => {
    const jid = msg.key.remoteJid || '';
    if (isOwner && jid.endsWith('@g.us')) {
      let meta;
      try {
        meta = await getMeta(sock, jid);
      } catch (e) {
        return reply('Gagal mengambil data grup, coba lagi.');
      }
      let owners = meta.participants.filter((p) => p.admin === 'superadmin').map((p) => p.id);
      if (!owners.length && meta.owner) owners = [meta.owner];
      if (!owners.length) return reply('Owner grup tidak diketahui.');
      return sock.sendMessage(
        jid,
        { text: `*Owner grup*\n` + owners.map((o, i) => `${i + 1}. @${digits(o)}`).join('\n'), mentions: owners },
        { quoted: msg }
      );
    }
    return reply(cfg.owner ? `Owner: wa.me/${cfg.owner}` : 'Owner belum diatur.');
  },

  beadminf: async ({ sock, msg, args, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Perintah ini hanya bisa dipakai di grup.');
    const log = (settings.get('adminlog', {})[jid] || []).slice().reverse();
    if (!log.length) {
      return reply(
        'Belum ada perubahan admin yang tercatat di grup ini.\n' +
          'Bot hanya bisa mencatat perubahan yang terjadi saat bot aktif (sejak fitur ini dipasang).'
      );
    }
    const n = Math.min(Math.max(parseInt(args[0], 10) || 20, 1), 50);
    const show = log.slice(0, n);
    const mentions = [];
    const tag = (j) => {
      if (!j) return 'seseorang';
      if (!mentions.includes(j)) mentions.push(j);
      return '@' + digits(j);
    };
    const waktu = (t) => {
      const d = new Date(t + 7 * 3600000);
      const p2 = (x) => String(x).padStart(2, '0');
      return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
    };
    const lines = show.map((e, i) => {
      const aksi = e.action === 'promote' ? 'menjadikan' : 'menurunkan';
      const akhir = e.action === 'promote' ? 'jadi admin' : 'dari admin';
      return `${i + 1}. ${waktu(e.t)} WIB\n   ${tag(e.by)} ${aksi} ${tag(e.target)} ${akhir}`;
    });
    return sock.sendMessage(
      jid,
      {
        text: `*Riwayat perubahan admin* (${show.length} dari ${log.length} catatan, terbaru dulu)\n\n` + lines.join('\n'),
        mentions,
      },
      { quoted: msg }
    );
  },

  linkgrup: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    try {
      const code = await ctx.sock.groupInviteCode(ctx.msg.key.remoteJid);
      return ctx.reply('Tautan undangan grup:\nhttps://chat.whatsapp.com/' + code);
    } catch (_) {
      return ctx.reply('Gagal mengambil tautan. Pastikan bot adalah admin grup.');
    }
  },

  setnamagrup: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const name = ctx.args.join(' ').trim();
    if (!name || name.length > 100) return ctx.reply(`Format: ${ctx.cfg.prefix}setnamagrup <nama baru> (maks 100 huruf)`);
    try {
      await ctx.sock.groupUpdateSubject(ctx.msg.key.remoteJid, name);
      metaCache.delete(ctx.msg.key.remoteJid);
      return ctx.reply('Nama grup diubah.');
    } catch (_) {
      return ctx.reply('Gagal mengubah nama. Pastikan bot adalah admin grup.');
    }
  },

  setdeskripsi: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const desc = ctx.args.join(' ').trim();
    if (!desc || desc.length > 2000) return ctx.reply(`Format: ${ctx.cfg.prefix}setdeskripsi <teks> (maks 2000 huruf)`);
    try {
      await ctx.sock.groupUpdateDescription(ctx.msg.key.remoteJid, desc);
      return ctx.reply('Deskripsi grup diubah.');
    } catch (_) {
      return ctx.reply('Gagal mengubah deskripsi. Pastikan bot adalah admin grup.');
    }
  },

  antilink: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const v = onOff((ctx.args[0] || '').toLowerCase());
    if (v === null) return ctx.reply(`Anti-link ${getG(jid).antilink ? 'AKTIF' : 'MATI'}. Pakai: antilink on/off (bot harus admin supaya bisa menghapus pesan)`);
    setG(jid, { antilink: v });
    return ctx.reply(`Anti-link ${v ? 'diaktifkan' : 'dimatikan'}.`);
  },

  warn: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg, reply, cfg } = ctx;
    const jid = msg.key.remoteJid;
    const t = targetOf(msg);
    if (!t) return reply(`Format: ${cfg.prefix}warn @orang  (atau balas pesannya)`);
    if (await protect.isProtected(sock, jid, t)) return reply(protect.MSG);
    const who = digits(t);
    const warns = { ...(getG(jid).warns || {}) };
    warns[who] = (warns[who] || 0) + 1;
    if (warns[who] >= maxWarn(jid)) {
      delete warns[who];
      setG(jid, { warns });
      await sock.sendMessage(jid, { text: `@${who} sudah ${maxWarn(jid)}x diperingatkan dan dikeluarkan.`, mentions: [t] }, { quoted: msg });
      return sock.groupParticipantsUpdate(jid, [t], 'remove').catch(() => reply('Gagal mengeluarkan. Pastikan bot admin.'));
    }
    setG(jid, { warns });
    return sock.sendMessage(jid, { text: `@${who} diperingatkan (${warns[who]}/${maxWarn(jid)}).`, mentions: [t] }, { quoted: msg });
  },

  resetwarn: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const t = targetOf(ctx.msg);
    if (!t) return ctx.reply(`Format: ${ctx.cfg.prefix}resetwarn @orang`);
    const warns = { ...(getG(jid).warns || {}) };
    delete warns[digits(t)];
    setG(jid, { warns });
    return ctx.reply('Peringatan direset.');
  },

  cekwarn: async ({ msg, reply }) => {
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return reply('Hanya di grup.');
    const warns = getG(jid).warns || {};
    const t = targetOf(msg);
    const ids = t ? [digits(t)] : senderIds(msg);
    const n = ids.map((d) => warns[d]).find((x) => x) || 0;
    return reply(`Peringatan: ${n}/${maxWarn(jid)}`);
  },

  // !mute @orang [menit]  -> member itu dibisukan (pesannya dihapus). Tanpa menit = sampai !unmute
  // !mute [menit]         -> TANPA @orang/balasan: seluruh grup dibisukan, pesan non-admin dihapus
  mute: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const { sock, msg } = ctx;
    const jid = msg.key.remoteJid;
    const p = ctx.cfg.prefix;
    const t = targetOf(msg);
    const mins = parseMins(ctx.args);
    const until = mins ? Date.now() + mins * 60000 : PERM;
    const lama = mins ? `${mins} menit` : 'tanpa batas waktu (sampai !unmute)';

    if (t) {
      if (await protect.isProtected(sock, jid, t)) return ctx.reply(protect.MSG);
      const muted = { ...(getG(jid).muted || {}) };
      muted[digits(t)] = until;
      setG(jid, { muted });
      const warn = botIsAdmin(meta, sock) ? '' : '\n⚠️ Jadikan bot admin grup supaya pesannya bisa dihapus.';
      return sock.sendMessage(jid, { text: `🔇 @${digits(t)} di-mute ${lama}.${warn}`, mentions: [t] }, { quoted: msg });
    }

    setG(jid, { muteAll: until });
    armEnd(sock, jid, 'muteAll', until, '🔊 Mute grup selesai. Semua anggota boleh mengirim pesan lagi.');
    const warn = botIsAdmin(meta, sock) ? '' : '\n⚠️ Bot belum jadi admin grup, jadi pesan belum bisa dihapus. Jadikan bot admin dulu.';
    return ctx.reply(
      `🔇 *GRUP DI-MUTE* ${lama}.\nSemua pesan anggota biasa akan dihapus. Admin dan owner tetap bebas bicara.\n` +
        `Cabut: ${p}unmute${warn}`
    );
  },

  // !unmute @orang -> cabut mute member itu.  !unmute (tanpa @orang) -> cabut mute seluruh grup
  unmute: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const t = targetOf(ctx.msg);
    if (t) {
      const muted = { ...(getG(jid).muted || {}) };
      delete muted[digits(t)];
      setG(jid, { muted });
      return ctx.reply('🔊 Mute dicabut.');
    }
    if (!active(getG(jid).muteAll)) {
      return ctx.reply(`Grup ini tidak sedang di-mute. Untuk membuka mute satu orang: ${ctx.cfg.prefix}unmute @orang`);
    }
    setG(jid, { muteAll: 0 });
    return ctx.reply('🔊 Mute grup dicabut. Semua anggota boleh mengirim pesan lagi.');
  },

  // Bot "didiamkan" di grup ini: tidak melayani member biasa (admin/owner tetap dilayani).
  mutebot: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const mins = parseMins(ctx.args);
    const until = mins ? Date.now() + mins * 60000 : PERM;
    setG(jid, { botMute: until });
    armEnd(ctx.sock, jid, 'botMute', until, '🔔 Mute bot selesai. Romabot melayani semua anggota lagi.');
    return ctx.reply(
      `🤐 *BOT DI-MUTE* ${mins ? mins + ' menit' : 'tanpa batas waktu'}.\n` +
        `Romabot tidak melayani anggota biasa di grup ini (perintah & balasan otomatis diabaikan). Admin dan owner tetap dilayani.\n` +
        `Hidupkan lagi: ${ctx.cfg.prefix}unmutebot`
    );
  },

  unmutebot: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    if (!active(getG(jid).botMute)) return ctx.reply('Bot tidak sedang di-mute di grup ini.');
    setG(jid, { botMute: 0 });
    return ctx.reply('🔔 Bot aktif lagi, Romabot melayani semua anggota.');
  },

  afk: async ({ msg, args, reply }) => {
    const id = senderIds(msg)[0] || digits(msg.key.remoteJid);
    const afk = { ...settings.get('afk', {}) };
    afk[id] = { reason: args.join(' ').trim() || 'tanpa alasan', since: Date.now() };
    settings.set('afk', afk);
    return reply(`Kamu sekarang AFK.\nAlasan: ${afk[id].reason}\nSejak: ${new Date(afk[id].since + 7 * 3600000).toISOString().slice(11, 19)} WIB\nSaat kamu kirim pesan lagi, lama AFK-mu dihitung sampai detik.`);
  },

  giveaway: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const prize = ctx.args.join(' ').trim();
    if (!prize) return ctx.reply(`Format: ${ctx.cfg.prefix}giveaway <hadiah>`);
    if (giveaways.has(jid)) return ctx.reply(`Masih ada giveaway berjalan. Akhiri dulu dengan ${ctx.cfg.prefix}endgiveaway`);
    giveaways.set(jid, { prize, entrants: new Map() });
    return ctx.reply(`🎁 *GIVEAWAY*\nHadiah: ${prize}\n\nKetik *${ctx.cfg.prefix}joinga* untuk ikut!`);
  },

  joinga: async ({ msg, reply }) => {
    const gw = giveaways.get(msg.key.remoteJid);
    if (!gw) return reply('Tidak ada giveaway yang sedang berjalan.');
    const id = senderIds(msg)[0];
    if (gw.entrants.has(id)) return reply('Kamu sudah ikut.');
    gw.entrants.set(id, msg.key.participant);
    return reply(`Kamu ikut giveaway! Peserta: ${gw.entrants.size}`);
  },

  endgiveaway: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const jid = ctx.msg.key.remoteJid;
    const gw = giveaways.get(jid);
    if (!gw) return ctx.reply('Tidak ada giveaway yang sedang berjalan.');
    giveaways.delete(jid);
    const all = [...gw.entrants.values()];
    if (!all.length) return ctx.reply('Giveaway selesai, tidak ada peserta.');
    const w = all[Math.floor(Math.random() * all.length)];
    return ctx.sock.sendMessage(jid, { text: `🎉 Pemenang *${gw.prize}*: @${digits(w)}\n(dari ${all.length} peserta)`, mentions: [w] }, { quoted: ctx.msg });
  },

  poll: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    const parts = ctx.args.join(' ').split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length < 3 || parts.length > 11) return ctx.reply(`Format: ${ctx.cfg.prefix}poll pertanyaan | pilihan 1 | pilihan 2 (maks 10 pilihan)`);
    const [q, ...opts] = parts;
    polls.set(ctx.msg.key.remoteJid, { q, opts, votes: new Map() });
    return ctx.reply(`📊 *${q}*\n${opts.map((o, i) => `${i + 1}. ${o}`).join('\n')}\n\nPilih: ${ctx.cfg.prefix}vote <nomor>`);
  },

  vote: async ({ msg, args, reply }) => {
    const p = polls.get(msg.key.remoteJid);
    if (!p) return reply('Tidak ada poll yang sedang berjalan.');
    const n = parseInt(args[0], 10);
    if (!(n >= 1 && n <= p.opts.length)) return reply(`Pilih nomor 1-${p.opts.length}.`);
    p.votes.set(senderIds(msg)[0], n - 1);
    return reply(`Suaramu untuk "${p.opts[n - 1]}" tercatat.`);
  },

  pollresult: async ({ msg, reply }) => {
    const p = polls.get(msg.key.remoteJid);
    if (!p) return reply('Tidak ada poll yang sedang berjalan.');
    const cnt = p.opts.map(() => 0);
    for (const v of p.votes.values()) cnt[v]++;
    return reply(`📊 *${p.q}* (${p.votes.size} suara)\n` + p.opts.map((o, i) => `${i + 1}. ${o}: ${cnt[i]}`).join('\n'));
  },

  endpoll: async (ctx) => {
    const meta = await needAdmin(ctx);
    if (!meta) return;
    if (!polls.has(ctx.msg.key.remoteJid)) return ctx.reply('Tidak ada poll yang sedang berjalan.');
    await commands.pollresult(ctx);
    polls.delete(ctx.msg.key.remoteJid);
  },
};

commands.hasilpoll = commands.pollresult;
commands.ikutga = commands.joinga;
commands.admins = commands.listadmin;
commands.lmsg = commands.goodbye;
commands.setlmsg = (ctx) => commands.goodbye({ ...ctx, args: ['set', ...ctx.args] });
commands.setwelcome = (ctx) => commands.welcome({ ...ctx, args: ['set', ...ctx.args] });
commands.setwlc = commands.setwelcome;
commands.promoteadmin = commands.promote;
commands.demoteadmin = commands.demote;
commands.linkgc = commands.linkgrup;

module.exports = { commands, onMessage, onParticipants, gate, botMuted, PERM, active, fmtLeft, getG, setG };
