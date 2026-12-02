// Fitur tambahan tahap 2 dari menu referensi:
//   Daftar toko per grup : addlist, updatelist, dellist, list, resetlist (ketik kata kuncinya = bot membalas isinya)
//   Transaksi            : proses, done, batal, listproses, settrx (balas pesan pesanan)
//   toptv / ptvtovideo   : kirim ulang video sebagai video bulat (PTV) atau sebaliknya
//   cekchannel <link>    : info saluran WhatsApp
//   runtime, report, changelog
// Data daftar & transaksi disimpan lewat persist.js sehingga tidak hilang saat bot restart.
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const persist = require('./persist');
const { waiting } = require('./react');

const { downloadMediaMessage } = baileys;
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

const lists = new Map(); // jid grup -> { kunci: isi }
const orders = new Map(); // jid grup -> { idPesan: { text, who, at } }
const tpl = new Map(); // jid grup -> { proses, done, batal }
const lastHit = new Map();

persist.register('daftarlist', {
  dump: () => ({ lists, orders, tpl }),
  load: (d) => {
    for (const [k, v] of d.lists || []) lists.set(k, v);
    for (const [k, v] of d.orders || []) orders.set(k, v);
    for (const [k, v] of d.tpl || []) tpl.set(k, v);
  },
});

const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};

function unwrap(m) {
  m = m || {};
  for (let i = 0; i < 4; i++) {
    const inner =
      (m.ephemeralMessage && m.ephemeralMessage.message) ||
      (m.viewOnceMessage && m.viewOnceMessage.message) ||
      (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message);
    if (!inner) break;
    m = inner;
  }
  return m;
}
function ctxInfo(msg) {
  const m = unwrap(msg.message);
  return (
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo) ||
    (m.imageMessage && m.imageMessage.contextInfo) ||
    (m.videoMessage && m.videoMessage.contextInfo) ||
    {}
  );
}
function textOf(m) {
  m = unwrap(m);
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    ''
  );
}
function wibStamp() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  const bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${d.getUTCDate()} ${bln[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} WIB`;
}

async function groupAdmin(ctx) {
  const { sock, msg, reply, isOwner } = ctx;
  const jid = msg.key.remoteJid;
  if (!String(jid).endsWith('@g.us')) {
    await reply('Perintah ini hanya bisa dipakai di grup.');
    return null;
  }
  const meta = await sock.groupMetadata(jid);
  const ids = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
  const admin = meta.participants.some(
    (p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
  return { jid, meta, admin: !!(admin || isOwner || msg.key.fromMe) };
}
const needAdmin = async (ctx) => {
  const g = await groupAdmin(ctx);
  if (!g) return null;
  if (!g.admin) {
    await ctx.reply('Perintah ini khusus admin grup atau owner.');
    return null;
  }
  return g;
};

// ---------- daftar toko ----------
const splitKV = (args) => {
  const raw = args.join(' ');
  const i = raw.indexOf('|');
  if (i < 0) return null;
  const k = raw.slice(0, i).trim().toLowerCase();
  const v = raw.slice(i + 1).trim();
  return k && v ? { k, v } : null;
};
const getList = (jid) => {
  if (!lists.has(jid)) lists.set(jid, {});
  return lists.get(jid);
};

const addlist = safe(async (ctx) => {
  const g = await needAdmin(ctx);
  if (!g) return;
  const kv = splitKV(ctx.args);
  if (!kv) return ctx.reply(`Format: ${ctx.cfg.prefix}addlist kata kunci | isi balasan`);
  if (kv.k.length > 40) return ctx.reply('Kata kuncinya kebanyakan (maks 40 huruf).');
  if (kv.v.length > 1500) return ctx.reply('Isinya kepanjangan (maks 1500 huruf).');
  const l = getList(g.jid);
  if (l[kv.k]) return ctx.reply(`Kata kunci "${kv.k}" sudah ada. Pakai ${ctx.cfg.prefix}updatelist untuk mengubahnya.`);
  if (Object.keys(l).length >= 200) return ctx.reply('Daftar penuh (maks 200 item).');
  l[kv.k] = kv.v;
  await ctx.reply(`✅ "${kv.k}" ditambahkan. Orang cukup mengetik *${kv.k}* untuk melihat isinya.`);
});
const updatelist = safe(async (ctx) => {
  const g = await needAdmin(ctx);
  if (!g) return;
  const kv = splitKV(ctx.args);
  if (!kv) return ctx.reply(`Format: ${ctx.cfg.prefix}updatelist kata kunci | isi baru`);
  const l = getList(g.jid);
  if (!l[kv.k]) return ctx.reply(`Kata kunci "${kv.k}" belum ada.`);
  l[kv.k] = kv.v.slice(0, 1500);
  await ctx.reply(`✅ "${kv.k}" diperbarui.`);
});
const dellist = safe(async (ctx) => {
  const g = await needAdmin(ctx);
  if (!g) return;
  const k = ctx.args.join(' ').trim().toLowerCase();
  if (!k) return ctx.reply(`Format: ${ctx.cfg.prefix}dellist kata kunci`);
  const l = getList(g.jid);
  if (!l[k]) return ctx.reply(`Kata kunci "${k}" tidak ada.`);
  delete l[k];
  await ctx.reply(`🗑️ "${k}" dihapus.`);
});
const list = safe(async (ctx) => {
  const g = await groupAdmin(ctx);
  if (!g) return;
  const keys = Object.keys(getList(g.jid)).sort();
  if (!keys.length) return ctx.reply(`Daftar grup ini masih kosong. Admin bisa menambah dengan ${ctx.cfg.prefix}addlist kata | isi`);
  await ctx.reply('📋 *Daftar Grup*\n\n' + keys.map((k, i) => `${i + 1}. ${k}`).join('\n') + '\n\n_Ketik kata di atas untuk melihat isinya._');
});
const resetlist = safe(async (ctx) => {
  const g = await needAdmin(ctx);
  if (!g) return;
  lists.set(g.jid, {});
  await ctx.reply('🗑️ Semua daftar grup ini dihapus.');
});

// ---------- transaksi ----------
const DEF_TPL = {
  proses: '⏳ *PESANAN DIPROSES*\n\n🗓️ {waktu}\n👤 Pemesan: {tag}\n📝 Pesanan:\n{pesanan}\n\nMohon ditunggu ya, pesanan sedang dikerjakan.',
  done: '✅ *TRANSAKSI SELESAI*\n\n🗓️ {waktu}\n👤 Pemesan: {tag}\n📝 Pesanan:\n{pesanan}\n\nTerima kasih sudah order! 🙏',
  batal: '❌ *PESANAN DIBATALKAN*\n\n🗓️ {waktu}\n👤 Pemesan: {tag}\n📝 Pesanan:\n{pesanan}',
};
const fillTpl = (t, o) => t.replace(/\{(tag|pesanan|waktu)\}/g, (_, k) => o[k]);

function trx(kind) {
  return safe(async (ctx) => {
    const g = await needAdmin(ctx);
    if (!g) return;
    const ci = ctxInfo(ctx.msg);
    if (!ci.stanzaId || !ci.quotedMessage) return ctx.reply(`Balas pesan pesanan dengan ${ctx.cfg.prefix}${kind === 'done' ? 'done' : kind}.`);
    const who = ci.participant || '';
    const book = orders.get(g.jid) || new Map();
    orders.set(g.jid, book instanceof Map ? book : new Map(Object.entries(book)));
    const store = orders.get(g.jid);
    const prev = store.get(ci.stanzaId);
    const text = (prev && prev.text) || textOf(ci.quotedMessage).trim() || '(tanpa teks)';
    const t = (tpl.get(g.jid) || {})[kind] || DEF_TPL[kind];
    const out = fillTpl(t, { tag: '@' + digits(who || (prev && prev.who)), pesanan: text, waktu: wibStamp() });
    if (kind === 'proses') store.set(ci.stanzaId, { text: text.slice(0, 300), who: who || (prev && prev.who), at: Date.now() });
    else store.delete(ci.stanzaId);
    await ctx.sock.sendMessage(g.jid, { text: out, mentions: who ? [who] : [] }, { quoted: ctx.msg });
  });
}
const listproses = safe(async (ctx) => {
  const g = await groupAdmin(ctx);
  if (!g) return;
  const store = orders.get(g.jid);
  const rows = store ? [...(store instanceof Map ? store.values() : Object.values(store))] : [];
  if (!rows.length) return ctx.reply('Tidak ada pesanan yang sedang diproses.');
  await ctx.sock.sendMessage(
    g.jid,
    {
      text: '⏳ *Pesanan Diproses*\n\n' + rows.map((o, i) => `${i + 1}. @${digits(o.who)} — ${o.text.replace(/\s+/g, ' ').slice(0, 80)}`).join('\n'),
      mentions: rows.map((o) => o.who).filter(Boolean),
    },
    { quoted: ctx.msg }
  );
});
const settrx = safe(async (ctx) => {
  const g = await needAdmin(ctx);
  if (!g) return;
  const raw = ctx.args.join(' ');
  const i = raw.indexOf('|');
  const kind = (i < 0 ? raw : raw.slice(0, i)).trim().toLowerCase();
  if (!['proses', 'done', 'batal'].includes(kind)) {
    return ctx.reply(
      `Format: ${ctx.cfg.prefix}settrx proses | teks pesan\nJenis: proses, done, batal\nIsi boleh pakai {tag} {pesanan} {waktu}\nReset: ${ctx.cfg.prefix}settrx proses | reset`
    );
  }
  const body = i < 0 ? '' : raw.slice(i + 1).trim();
  if (!body) return ctx.reply('Isi pesannya kosong.');
  const cur = tpl.get(g.jid) || {};
  if (body.toLowerCase() === 'reset') delete cur[kind];
  else cur[kind] = body.slice(0, 1000);
  tpl.set(g.jid, cur);
  await ctx.reply(body.toLowerCase() === 'reset' ? `Pesan ${kind} dikembalikan ke bawaan.` : `✅ Pesan ${kind} disimpan.`);
});

// ---------- toptv / ptvtovideo ----------
async function quotedMedia(ctx, wanted) {
  const { sock, msg } = ctx;
  const ci = ctxInfo(msg);
  const q = ci.quotedMessage && unwrap(ci.quotedMessage);
  const vid = q && q.videoMessage;
  if (!vid || (wanted === 'ptv' && vid.ptv) || (wanted === 'video' && !vid.ptv)) return null;
  const fake = { key: { remoteJid: msg.key.remoteJid, id: ci.stanzaId, participant: ci.participant }, message: ci.quotedMessage };
  const buf = await downloadMediaMessage(fake, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage });
  return { buf, vid };
}
const toptv = safe(async (ctx) => {
  await waiting(ctx, async (reply) => {
    const m = await quotedMedia(ctx, 'ptv');
    if (!m) return reply(`Balas sebuah *video biasa* dengan ${ctx.cfg.prefix}toptv.`);
    await ctx.sock.sendMessage(ctx.msg.key.remoteJid, { video: m.buf, ptv: true }, { quoted: ctx.msg });
  });
});
const ptvtovideo = safe(async (ctx) => {
  await waiting(ctx, async (reply) => {
    const m = await quotedMedia(ctx, 'video');
    if (!m) return reply(`Balas sebuah *video bulat* (PTV) dengan ${ctx.cfg.prefix}ptvtovideo.`);
    await ctx.sock.sendMessage(ctx.msg.key.remoteJid, { video: m.buf, mimetype: 'video/mp4' }, { quoted: ctx.msg });
  });
});

// ---------- cekchannel ----------
const cekchannel = safe(async ({ sock, args, reply, cfg }) => {
  const m = args.join(' ').match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/);
  if (!m) return reply(`Format: ${cfg.prefix}cekchannel https://whatsapp.com/channel/xxxx`);
  let meta;
  try {
    meta = await sock.newsletterMetadata('invite', m[1]);
  } catch (_) {
    return reply('Saluran tidak ditemukan atau tidak bisa dibaca.');
  }
  if (!meta) return reply('Saluran tidak ditemukan.');
  const created = meta.creation_time ? new Date(Number(meta.creation_time) * 1000 + 7 * 3600 * 1000).toISOString().slice(0, 10) : '-';
  await reply(
    '📢 *Info Saluran*\n\n' +
      `• Nama: ${meta.name || '-'}\n• ID: ${meta.id || '-'}\n• Pengikut: ${meta.subscribers != null ? meta.subscribers : '-'}\n` +
      `• Status: ${meta.verification === 'VERIFIED' ? 'Terverifikasi ✅' : 'Belum terverifikasi'}\n• Dibuat: ${created}` +
      (meta.description ? `\n\n${String(meta.description).slice(0, 400)}` : '')
  );
});

// ---------- runtime, report, changelog ----------
const runtime = async ({ reply }) => {
  let s = Math.floor(process.uptime());
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60); s %= 60;
  await reply(`⏱️ Bot sudah menyala selama ${d ? d + ' hari ' : ''}${h} jam ${m} menit ${s} detik.`);
};
const report = safe(async ({ sock, msg, args, reply, cfg }) => {
  const text = args.join(' ').trim();
  if (!text) return reply(`Format: ${cfg.prefix}report pesan laporan/saran untuk owner`);
  if (!cfg.owner) return reply('Nomor owner belum diatur.');
  const from = digits(msg.key.participant || msg.key.remoteJid);
  const where = String(msg.key.remoteJid).endsWith('@g.us') ? 'grup' : 'chat pribadi';
  await sock.sendMessage(String(cfg.owner).replace(/\D/g, '') + '@s.whatsapp.net', { text: `📩 *Laporan dari ${from}* (${where})\n\n${text.slice(0, 1000)}` });
  await reply('Laporanmu sudah diteruskan ke owner. Terima kasih! 🙏');
});
const changelog = async ({ reply }) =>
  reply(
    '📝 *Perubahan Terbaru*\n\n' +
      '• Baru (seru grup): game *mafia* (peran lewat chat pribadi), hack, santet, pasanganhari, sialhari\n' +
      '• Baru (keamanan): amankan ringan/sedang/ketat, kickasing, dan fitur keamanan penipuan, datapribadi, anggotabaru, statustag\n' +
      '• Baru (keamanan): panic, auditgrup, lapor, votekick, jebakan, percobaan anggota baru\n' +
      '• Baru (seru grup): spy (mata-mata), kabinet, tilang, kursipanas\n' +
      '• Baru: *beowner / unbeowner* — owner utama bisa menjadikan orang sederajat owner lewat nomor, tag, atau balas pesan\n' +
      '• Baru: tools (ceknik, cekplat, zakat, bunga, persamaan, fibonacci, bbi, pecahan, caesar, biner, dst.)\n' +
      '• Baru: game (ranjau, 2048, c4, jembatan, reflex, memori)\n' +
      '• Baru: tools hitung & teks (statistik, fpbkpk, prima, basis, luas, hargajual, bensin, ipk, warna, hashteks, uuid, dst.)\n' +
      '• Baru: catatan pintar (utang, target, habit, ultah)\n' +
      '• Baru: seru solo & koin (dnd, berburu, lemparkoin, slotkoin, hilo, gachahewan, namaninja, zodiakcocok)\n' +
      '• Baru: undian & ultah grup, admin tagacak/tutupgc/bukagc\n' +
      '• iqc: gambar pesan gaya menu tekan-lama WhatsApp iOS (menggantikan qc)\n' +
      '• nulis & folio: tulisan tangan di kertas\n' +
      '• enc/dec, kodebahasa, infogempa, ytsearch, cekperangkat, totag, kickme\n' +
      '• addlist/list/dellist/updatelist/resetlist: daftar toko per grup\n' +
      '• proses/done/batal/listproses/settrx: catatan transaksi\n' +
      '• toptv, ptvtovideo, cekchannel, runtime, report'
  );

// ---------- pemicu daftar: ketik kata kuncinya ----------
async function onMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  if (!String(jid).endsWith('@g.us') || msg.key.fromMe) return false;
  const l = lists.get(jid);
  if (!l) return false;
  const k = String(text || '').trim().toLowerCase();
  if (!k || k.length > 40 || !Object.prototype.hasOwnProperty.call(l, k)) return false;
  const now = Date.now();
  const hk = jid + '|' + k;
  if (now - (lastHit.get(hk) || 0) < 5000) return true;
  lastHit.set(hk, now);
  await sock.sendMessage(jid, { text: l[k] }, { quoted: msg });
  return true;
}

const commands = {
  addlist, updatelist, dellist, list, resetlist,
  proses: trx('proses'), done: trx('done'), batal: trx('batal'), listproses, settrx,
  toptv, ptvtovideo, cekchannel, runtime, report, changelog,
};

module.exports = { commands, onMessage };
