// Fitur admin grup tambahan (murni JavaScript, aman untuk nodejs-mobile). Semuanya per grup, bawaan tidak aktif
// sampai admin memakainya. Perintah kelola khusus admin grup / owner; bot harus jadi admin untuk yang mengubah grup.
//   Keaktifan anggota   !aktif (!topaktif), !inaktif (!sider), !kickinaktif, !statgrup
//   Jadwal otomatis     !jadwalgrup tutup 22:00 buka 05:00   |   !pengumuman 07:00 [@semua] teks (+ listpengumuman, hapuspengumuman)
//   Aturan grup         !setaturan, !aturan, !hapusaturan
//   Balasan kata kunci  !filter kata | balasan, !listfilter, !hapusfilter
//   Pengaturan grup     !pesansementara, !kunciinfo, !approval, !tambahanggota
// Data (hitungan pesan, jadwal, aturan, filter) disimpan lewat persist.js jadi tidak hilang saat bot restart.
const persist = require('./persist');
const settings = require('./settings');

const WIB = 7 * 3600 * 1000;
const DAY = 86400000;
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const phone = (s) => {
  let d = digits(s);
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
};
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
const nowMin = () => {
  const d = new Date(Date.now() + WIB);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9À-ɏЀ-ӿ]+/g, ' ').trim();
const dateStr = (t) => new Date(t + WIB).toISOString().slice(0, 10);

// ---------- Data ----------
const act = new Map(); // grup -> { since, m: { id: [jumlah pesan, terakhir, jid] } }
const sched = new Map(); // grup -> { close, open, fired: { close, open } }
const ann = new Map(); // grup -> [{ id, time, text, all, last }]
const rules = new Map(); // grup -> teks aturan
const filters = new Map(); // grup -> { kata: balasan }
const confirmKick = new Map(); // grup -> { days, at }
const filterLast = new Map(); // "grup|kata" -> waktu terakhir dibalas

let ticker = null;
persist.register('adminplus', {
  dump: () => ({ act, sched, ann, rules, filters }),
  load: (d) => {
    for (const [k, v] of d.act || []) act.set(k, v);
    for (const [k, v] of d.sched || []) sched.set(k, v);
    for (const [k, v] of d.ann || []) ann.set(k, v);
    for (const [k, v] of d.rules || []) rules.set(k, v);
    for (const [k, v] of d.filters || []) filters.set(k, v);
  },
  resume: () => {
    clearInterval(ticker);
    ticker = setInterval(tick, 20000);
    if (ticker.unref) ticker.unref();
  },
});

// ---------- Pembantu ----------
const metaCache = new Map();
async function getMeta(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.t < 30000) return c.meta;
  const meta = await sock.groupMetadata(jid);
  metaCache.set(jid, { t: Date.now(), meta });
  return meta;
}
const idsOf = (p) => [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits);
function senderIds(msg) {
  return [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
}
const isAdminMsg = (meta, msg) => {
  const ids = senderIds(msg);
  return meta.participants.some((p) => p.admin && idsOf(p).some((d) => ids.includes(d)));
};
function botIds(sock) {
  return [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
}
const botIsAdmin = (meta, sock) => {
  const ids = botIds(sock);
  return meta.participants.some((p) => p.admin && idsOf(p).some((d) => ids.includes(d)));
};

// Pastikan di grup dan pengirim admin/owner. Mengembalikan metadata, atau null (sudah membalas).
async function needAdmin({ sock, msg, reply, isOwner }, needBot) {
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
  if (needBot && !botIsAdmin(meta, sock)) {
    await reply('Jadikan bot admin grup dulu supaya bisa menjalankan perintah ini.');
    return null;
  }
  return meta;
}
async function needGroup({ msg, reply }) {
  if (!String(msg.key.remoteJid || '').endsWith('@g.us')) {
    await reply('Perintah ini hanya bisa dipakai di grup.');
    return false;
  }
  return true;
}
const onOff = (v) => (/^(on|aktif|nyala|hidup|1|ya)$/i.test(v || '') ? true : /^(off|mati|nonaktif|0|tidak)$/i.test(v || '') ? false : null);
const mentionTag = (p) => '@' + digits(p.id);
function quotedText(msg) {
  const m = msg.message || {};
  const ci = (m.extendedTextMessage || {}).contextInfo || {};
  const q = ci.quotedMessage || {};
  return q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || '';
}
// Teks setelah nama perintah, dengan baris baru dan spasi aslinya (args dari handler sudah dipecah per spasi)
function argText(msg) {
  const m = msg.message || {};
  const t = m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) || '';
  return t.replace(/^\s*\S+[ \t]*/, '').trim();
}
const parseTime = (s) => {
  const m = String(s || '').match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
};
const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

// ================= Keaktifan anggota =================
// Dipanggil handler untuk SETIAP pesan grup (termasuk foto/stiker tanpa teks)
function track(msg) {
  const jid = msg.key && msg.key.remoteJid;
  if (!jid || !jid.endsWith('@g.us') || msg.key.fromMe || !msg.message) return;
  if (msg.message.protocolMessage || msg.message.reactionMessage) return;
  let g = act.get(jid);
  if (!g) {
    g = { since: Date.now(), m: {} };
    act.set(jid, g);
  }
  const now = Date.now();
  for (const who of [msg.key.participant, msg.key.participantAlt, msg.key.participantPn]) {
    const id = digits(who);
    if (!id) continue;
    const r = g.m[id] || (g.m[id] = [0, 0, who]);
    r[0]++;
    r[1] = now;
    r[2] = who;
  }
}
function memberStat(g, p) {
  let c = 0;
  let last = 0;
  for (const d of idsOf(p)) {
    const r = g.m[d];
    if (r) {
      c = Math.max(c, r[0]);
      last = Math.max(last, r[1]);
    }
  }
  return { c, last };
}
const trackedDays = (g) => Math.floor((Date.now() - g.since) / DAY);

function protectedIds(jid, cfg) {
  const gs = settings.get('groups', {})[jid] || {};
  return [...(gs.trusted || []).map(phone), phone(cfg && cfg.owner)].filter(Boolean);
}
function inactiveList(meta, g, days, sock, cfg, jid) {
  const cut = Date.now() - days * DAY;
  const skip = protectedIds(jid, cfg);
  const bots = botIds(sock);
  return meta.participants
    .filter((p) => !p.admin && !idsOf(p).some((d) => bots.includes(d) || skip.includes(d) || skip.includes(phone(d))))
    .map((p) => ({ p, ...memberStat(g, p) }))
    .filter((x) => x.last < cut)
    .sort((a, b) => a.last - b.last);
}
function parseDays(args, def) {
  const n = parseInt((args.find((a) => /^\d+$/.test(a)) || ''), 10);
  return Math.min(Math.max(n || def, 1), 90);
}

async function aktif(ctx) {
  const { sock, msg, reply, args } = ctx;
  if (!(await needGroup(ctx))) return;
  const jid = msg.key.remoteJid;
  const g = act.get(jid);
  if (!g || !Object.keys(g.m).length) return reply('Belum ada data. Bot baru menghitung pesan sejak bot ada di grup ini.');
  let meta;
  try {
    meta = await getMeta(sock, jid);
  } catch (_) {
    return reply('Gagal mengambil data grup, coba lagi.');
  }
  const n = Math.min(Math.max(parseInt(args[0], 10) || 10, 3), 25);
  const rows = meta.participants.map((p) => ({ p, ...memberStat(g, p) })).filter((x) => x.c > 0).sort((a, b) => b.c - a.c).slice(0, n);
  const total = meta.participants.reduce((s, p) => s + memberStat(g, p).c, 0);
  const medal = ['🥇', '🥈', '🥉'];
  return sock.sendMessage(
    jid,
    {
      text:
        `📊 *ANGGOTA PALING AKTIF*\n_Dihitung sejak ${dateStr(g.since)} (${trackedDays(g)} hari), total ${total} pesan_\n\n` +
        rows.map((x, i) => `${medal[i] || i + 1 + '.'} ${mentionTag(x.p)} - ${x.c} pesan`).join('\n'),
      mentions: rows.map((x) => x.p.id),
    },
    { quoted: msg }
  );
}

async function inaktif(ctx) {
  const { sock, msg, reply, args, cfg } = ctx;
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const jid = msg.key.remoteJid;
  const g = act.get(jid);
  if (!g) return reply('Belum ada data. Bot baru menghitung pesan sejak bot ada di grup ini.');
  const days = parseDays(args, 7);
  const list = inactiveList(meta, g, days, sock, cfg, jid);
  const note = trackedDays(g) < days ? `\n⚠️ Bot baru memantau ${trackedDays(g)} hari, jadi daftar ini = belum ada pesan sejak pemantauan dimulai (${dateStr(g.since)}).` : '';
  if (!list.length) return reply(`✅ Semua anggota biasa sudah pernah mengirim pesan dalam ${days} hari terakhir.${note}`);
  const shown = list.slice(0, 40);
  return sock.sendMessage(
    jid,
    {
      text:
        `😴 *ANGGOTA DIAM ${days}+ HARI* (${list.length} orang)${note}\n\n` +
        shown.map((x, i) => `${i + 1}. ${mentionTag(x.p)} ${x.last ? '- terakhir ' + dateStr(x.last) : '- belum terlihat'}`).join('\n') +
        (list.length > shown.length ? `\n…dan ${list.length - shown.length} lainnya` : '') +
        `\n\nAdmin dan orang di !percaya tidak dihitung. Keluarkan: ${cfg.prefix}kickinaktif ${days}`,
      mentions: shown.map((x) => x.p.id),
    },
    { quoted: msg }
  );
}

async function kickinaktif(ctx) {
  const { sock, msg, reply, args, cfg } = ctx;
  const meta = await needAdmin(ctx, true);
  if (!meta) return;
  const jid = msg.key.remoteJid;
  const g = act.get(jid);
  if (!g) return reply('Belum ada data aktivitas di grup ini.');
  const days = parseDays(args, 30);
  if (trackedDays(g) < days) {
    return reply(`Bot baru memantau grup ini ${trackedDays(g)} hari, belum cukup untuk menilai ${days} hari. Coba angka yang lebih kecil, atau tunggu dulu supaya tidak salah mengeluarkan orang yang sebenarnya aktif.`);
  }
  const list = inactiveList(meta, g, days, sock, cfg, jid);
  if (!list.length) return reply(`Tidak ada anggota biasa yang diam ${days}+ hari.`);
  const batch = list.slice(0, 25);
  const pend = confirmKick.get(jid);
  const confirmed = args.some((a) => /^(ya|yes|ok|gas)$/i.test(a)) && pend && pend.days === days && Date.now() - pend.at < 3 * 60000;
  if (!confirmed) {
    confirmKick.set(jid, { days, at: Date.now() });
    return sock.sendMessage(
      jid,
      {
        text:
          `⚠️ *${batch.length} anggota* akan dikeluarkan (diam ${days}+ hari${list.length > batch.length ? `, dari ${list.length} orang, maksimal 25 sekali jalan` : ''}):\n\n` +
          batch.map((x, i) => `${i + 1}. ${mentionTag(x.p)}`).join('\n') +
          `\n\nSetuju? Ketik *${cfg.prefix}kickinaktif ${days} ya* dalam 3 menit.`,
        mentions: batch.map((x) => x.p.id),
      },
      { quoted: msg }
    );
  }
  confirmKick.delete(jid);
  await reply(`Mengeluarkan ${batch.length} anggota, sebentar...`);
  let ok = 0;
  for (let i = 0; i < batch.length; i += 5) {
    const ids = batch.slice(i, i + 5).map((x) => x.p.id);
    try {
      await sock.groupParticipantsUpdate(jid, ids, 'remove');
      ok += ids.length;
    } catch (_) {}
    await sleep(1500);
  }
  metaCache.delete(jid);
  return reply(`✅ Selesai: ${ok} dari ${batch.length} anggota dikeluarkan.`);
}

async function statgrup(ctx) {
  const { sock, msg, reply } = ctx;
  if (!(await needGroup(ctx))) return;
  const jid = msg.key.remoteJid;
  let meta;
  try {
    meta = await getMeta(sock, jid);
  } catch (_) {
    return reply('Gagal mengambil data grup, coba lagi.');
  }
  const g = act.get(jid);
  const admins = meta.participants.filter((p) => p.admin).length;
  const rows = g ? meta.participants.map((p) => ({ p, ...memberStat(g, p) })) : [];
  const total = rows.reduce((s, x) => s + x.c, 0);
  const silent = rows.filter((x) => !x.c).length;
  const top = rows.filter((x) => x.c).sort((a, b) => b.c - a.c).slice(0, 3);
  const sc = sched.get(jid);
  return sock.sendMessage(
    jid,
    {
      text:
        `📈 *STATISTIK GRUP*\n*${meta.subject}*\n\n👥 Anggota: ${meta.participants.length} (admin ${admins})\n` +
        (g ? `💬 Pesan terhitung: ${total} sejak ${dateStr(g.since)}\n😴 Belum pernah chat: ${silent} orang\n` : '') +
        (top.length ? `🔥 Teraktif: ${top.map((x) => `${mentionTag(x.p)} (${x.c})`).join(', ')}\n` : '') +
        (sc ? `🕙 Jadwal: ${sc.close ? 'tutup ' + sc.close : ''} ${sc.open ? 'buka ' + sc.open : ''}\n` : '') +
        `📢 Pengumuman terjadwal: ${(ann.get(jid) || []).length}  •  Filter: ${Object.keys(filters.get(jid) || {}).length}`,
      mentions: top.map((x) => x.p.id),
    },
    { quoted: msg }
  );
}

// ================= Jadwal tutup/buka grup + pengumuman harian =================
async function doSched(jid, kind, time) {
  const sock = persist.sock();
  if (!sock) return;
  try {
    await sock.groupSettingUpdate(jid, kind === 'close' ? 'announcement' : 'not_announcement');
    sock.sendMessage(jid, { text: kind === 'close' ? `🌙 Grup ditutup otomatis sesuai jadwal (pukul ${time}). Selamat beristirahat!` : `☀️ Grup dibuka otomatis sesuai jadwal (pukul ${time}). Selamat beraktivitas!` }).catch(() => {});
  } catch (_) {
    sock.sendMessage(jid, { text: `⚠️ Jadwal ${kind === 'close' ? 'tutup' : 'buka'} grup (${time}) gagal dijalankan. Pastikan bot masih jadi admin.` }).catch(() => {});
  }
}
async function doAnn(jid, a) {
  const sock = persist.sock();
  if (!sock) return;
  let mentions;
  if (a.all) {
    try {
      mentions = (await getMeta(sock, jid)).participants.map((p) => p.id);
    } catch (_) {}
  }
  sock.sendMessage(jid, mentions ? { text: `📢 *PENGUMUMAN*\n\n${a.text}`, mentions } : { text: `📢 *PENGUMUMAN*\n\n${a.text}` }).catch(() => {});
}
function tick() {
  if (!persist.sock()) return;
  const day = today();
  const mins = nowMin();
  for (const [jid, s] of sched) {
    for (const kind of ['close', 'open']) {
      const time = s[kind];
      if (!time) continue;
      const tm = toMin(time);
      if (mins >= tm && mins < tm + 5 && s.fired[kind] !== day) {
        s.fired[kind] = day;
        doSched(jid, kind, time);
      }
    }
  }
  for (const [jid, list] of ann) {
    for (const a of list) {
      const tm = toMin(a.time);
      if (mins >= tm && mins < tm + 5 && a.last !== day) {
        a.last = day;
        doAnn(jid, a);
      }
    }
  }
}

async function jadwalgrup(ctx) {
  const { msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const jid = msg.key.remoteJid;
  const p = cfg.prefix;
  const cur = sched.get(jid);
  const sub = (args[0] || '').toLowerCase();
  if (!args.length) {
    return reply(
      cur ? `🕙 *Jadwal grup* (WIB)\n${cur.close ? `Tutup: ${cur.close}\n` : ''}${cur.open ? `Buka: ${cur.open}\n` : ''}\nMatikan: ${p}jadwalgrup off` : `Belum ada jadwal.\nContoh: ${p}jadwalgrup tutup 22:00 buka 05:00\nBisa juga hanya salah satu: ${p}jadwalgrup tutup 23:30`
    );
  }
  if (/^(off|hapus|mati|reset)$/.test(sub)) {
    sched.delete(jid);
    return reply('Jadwal tutup/buka grup dihapus.');
  }
  const next = { close: cur && cur.close, open: cur && cur.open };
  for (let i = 0; i < args.length; i++) {
    const w = args[i].toLowerCase();
    if (!/^(tutup|close|buka|open)$/.test(w)) continue;
    const t = parseTime(args[i + 1]);
    if (!t) return reply(`Jam tidak valid setelah "${w}". Contoh: ${p}jadwalgrup tutup 22:00 buka 05:00`);
    next[/^(tutup|close)$/.test(w) ? 'close' : 'open'] = t;
  }
  if (!next.close && !next.open) return reply(`Format: ${p}jadwalgrup tutup 22:00 buka 05:00`);
  // Jam yang sudah lewat hari ini dianggap sudah dijalankan supaya tidak langsung terpicu
  const day = today();
  const mins = nowMin();
  const fired = {};
  for (const k of ['close', 'open']) if (next[k] && mins >= toMin(next[k])) fired[k] = day;
  sched.set(jid, { ...next, fired });
  const warn = botIsAdmin(meta, ctx.sock) ? '' : '\n⚠️ Bot belum jadi admin, jadikan admin supaya jadwal bisa berjalan.';
  return reply(`✅ Jadwal tersimpan (WIB, tiap hari):\n${next.close ? `🌙 Tutup: ${next.close}\n` : ''}${next.open ? `☀️ Buka: ${next.open}\n` : ''}${warn}`);
}

async function pengumuman(ctx) {
  const { msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const jid = msg.key.remoteJid;
  const p = cfg.prefix;
  const time = parseTime(args[0]);
  let body = argText(msg).replace(/^\S+[ \t]*/, ''); // buang jam
  const all = /^@?(semua|all|everyone)(\s|$)/i.test(body);
  if (all) body = body.replace(/^\S+[ \t]*/, '');
  const text = body.trim() || quotedText(msg).trim();
  if (!time || !text) {
    return reply(`Pengumuman harian otomatis (WIB).\nFormat: ${p}pengumuman 07:00 teks pengumuman\nTag semua anggota: ${p}pengumuman 07:00 @semua teks\nLihat: ${p}listpengumuman  •  Hapus: ${p}hapuspengumuman <no>`);
  }
  const list = ann.get(jid) || [];
  if (list.length >= 5) return reply('Maksimal 5 pengumuman terjadwal per grup. Hapus dulu dengan !hapuspengumuman.');
  const id = (list.reduce((m, a) => Math.max(m, a.id), 0) || 0) + 1;
  list.push({ id, time, text: text.slice(0, 700), all, last: nowMin() >= toMin(time) ? today() : '' });
  ann.set(jid, list);
  return reply(`✅ Pengumuman #${id} tersimpan: tiap hari pukul ${time} WIB${all ? ' (tag semua)' : ''}.`);
}
async function listpengumuman(ctx) {
  const { msg, reply } = ctx;
  if (!(await needGroup(ctx))) return;
  const list = ann.get(msg.key.remoteJid) || [];
  if (!list.length) return reply('Belum ada pengumuman terjadwal.');
  return reply('📢 *Pengumuman terjadwal* (WIB)\n\n' + list.map((a, i) => `${i + 1}. ${a.time}${a.all ? ' (tag semua)' : ''} - ${a.text.slice(0, 80)}${a.text.length > 80 ? '…' : ''}`).join('\n'));
}
async function hapuspengumuman(ctx) {
  const { msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const jid = msg.key.remoteJid;
  const list = ann.get(jid) || [];
  if (/^(semua|all)$/i.test(args[0] || '')) {
    ann.delete(jid);
    return reply('Semua pengumuman terjadwal dihapus.');
  }
  const n = parseInt(args[0], 10);
  if (!n || n < 1 || n > list.length) return reply(`Pilih nomor dari ${cfg.prefix}listpengumuman, atau tulis "semua".`);
  list.splice(n - 1, 1);
  ann.set(jid, list);
  return reply('Pengumuman dihapus.');
}

// ================= Aturan grup =================
async function setaturan(ctx) {
  const { msg, args, reply } = ctx;
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const text = (argText(msg) || quotedText(msg).trim()).slice(0, 2000);
  if (!text) return reply(`Tulis aturannya: ${ctx.cfg.prefix}setaturan <teks>\nAtau balas pesan berisi aturan lalu ketik ${ctx.cfg.prefix}setaturan`);
  rules.set(msg.key.remoteJid, text);
  return reply(`✅ Aturan grup tersimpan. Anggota bisa melihatnya dengan ${ctx.cfg.prefix}aturan`);
}
async function aturan(ctx) {
  const { msg, reply, cfg } = ctx;
  if (!(await needGroup(ctx))) return;
  const t = rules.get(msg.key.remoteJid);
  return reply(t ? `📜 *ATURAN GRUP*\n\n${t}` : `Admin belum mengatur aturan grup. (Admin: ${cfg.prefix}setaturan <teks>)`);
}
async function hapusaturan(ctx) {
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const had = rules.delete(ctx.msg.key.remoteJid);
  return ctx.reply(had ? 'Aturan grup dihapus.' : 'Belum ada aturan yang tersimpan.');
}

// ================= Filter kata kunci per grup =================
const FILTER_MAX = 30;
const FILTER_CD = 15 * 1000;
async function filter(ctx) {
  const { msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const raw = argText(msg);
  const i = raw.indexOf('|');
  const kw = norm(i >= 0 ? raw.slice(0, i) : '');
  const ans = i >= 0 ? raw.slice(i + 1).trim() : '';
  if (!kw || !ans) {
    return reply(`Balasan otomatis khusus grup ini.\nFormat: ${cfg.prefix}filter kata | balasan\nContoh: ${cfg.prefix}filter wifi | Password wifi: roma123\nDi balasan, tulis @user untuk menyebut pengirimnya.\nLihat: ${cfg.prefix}listfilter  •  Hapus: ${cfg.prefix}hapusfilter kata`);
  }
  const jid = msg.key.remoteJid;
  const cur = { ...(filters.get(jid) || {}) };
  if (!(kw in cur) && Object.keys(cur).length >= FILTER_MAX) return reply(`Maksimal ${FILTER_MAX} filter per grup.`);
  cur[kw] = ans.slice(0, 1000);
  filters.set(jid, cur);
  return reply(`✅ Filter tersimpan. Kalau ada yang menulis "${kw}", bot membalas:\n${cur[kw]}`);
}
async function listfilter(ctx) {
  if (!(await needGroup(ctx))) return;
  const keys = Object.keys(filters.get(ctx.msg.key.remoteJid) || {});
  return ctx.reply(keys.length ? '🔎 *Filter grup ini*\n\n' + keys.map((k, i) => `${i + 1}. ${k}`).join('\n') : 'Belum ada filter di grup ini.');
}
async function hapusfilter(ctx) {
  const { msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx);
  if (!meta) return;
  const jid = msg.key.remoteJid;
  const cur = { ...(filters.get(jid) || {}) };
  const keys = Object.keys(cur);
  const q = args.join(' ').trim();
  if (/^(semua|all)$/i.test(q)) {
    filters.delete(jid);
    return reply('Semua filter dihapus.');
  }
  const kw = /^\d+$/.test(q) ? keys[parseInt(q, 10) - 1] : norm(q);
  if (!kw || !(kw in cur)) return reply(`Filter tidak ditemukan. Lihat daftar: ${cfg.prefix}listfilter`);
  delete cur[kw];
  filters.set(jid, cur);
  return reply(`Filter "${kw}" dihapus.`);
}
// Dipanggil handler untuk pesan non-perintah di grup. Tidak menghentikan pemrosesan lain.
async function onMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us') || msg.key.fromMe) return false;
  const f = filters.get(jid);
  if (!f) return false;
  const padded = ' ' + norm(text) + ' ';
  let best = null;
  for (const k of Object.keys(f)) if (padded.includes(' ' + k + ' ') && (!best || k.length > best.length)) best = k;
  if (!best) return false;
  const ck = jid + '|' + best;
  if (Date.now() - (filterLast.get(ck) || 0) < FILTER_CD) return false;
  filterLast.set(ck, Date.now());
  const who = msg.key.participant || msg.key.participantAlt;
  const body = f[best].replace(/@user/gi, who ? '@' + digits(who) : 'kamu');
  await sock.sendMessage(jid, who && /@user/i.test(f[best]) ? { text: body, mentions: [who] } : { text: body }, { quoted: msg });
  return false;
}

// ================= Pengaturan grup =================
async function pesansementara(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx, true);
  if (!meta) return;
  const v = (args[0] || '').toLowerCase().replace(/\s+/g, '');
  const map = { off: 0, mati: 0, '0': 0, '24j': 86400, '24': 86400, '1h': 86400, '1hari': 86400, '7h': 604800, '7': 604800, '7hari': 604800, '90h': 7776000, '90': 7776000, '90hari': 7776000 };
  if (!(v in map)) return reply(`Pesan sementara: ${cfg.prefix}pesansementara 24j | 7h | 90h | off\n(24 jam, 7 hari, 90 hari, atau matikan)`);
  if (typeof sock.groupToggleEphemeral !== 'function') return reply('Versi WhatsApp library bot ini belum mendukung fitur tersebut.');
  try {
    await sock.groupToggleEphemeral(msg.key.remoteJid, map[v]);
  } catch (e) {
    return reply('Gagal mengubah pesan sementara: ' + (e.message || e));
  }
  return reply(map[v] ? `⏳ Pesan sementara aktif: pesan hilang setelah ${v.replace('h', ' hari').replace('j', ' jam')}.` : '⏳ Pesan sementara dimatikan.');
}
async function kunciinfo(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx, true);
  if (!meta) return;
  const v = onOff(args[0]);
  if (v === null) return reply(`Pakai: ${cfg.prefix}kunciinfo on/off\non = hanya admin yang boleh mengubah nama, ikon, dan deskripsi grup.`);
  try {
    await sock.groupSettingUpdate(msg.key.remoteJid, v ? 'locked' : 'unlocked');
  } catch (e) {
    return reply('Gagal: ' + (e.message || e));
  }
  return reply(v ? '🔒 Info grup dikunci: hanya admin yang bisa mengubah nama, ikon, dan deskripsi.' : '🔓 Info grup dibuka: semua anggota bisa mengubahnya.');
}
async function approval(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx, true);
  if (!meta) return;
  const v = onOff(args[0]);
  if (v === null) return reply(`Pakai: ${cfg.prefix}approval on/off\non = anggota baru harus disetujui admin dulu.`);
  if (typeof sock.groupJoinApprovalMode !== 'function') return reply('Versi WhatsApp library bot ini belum mendukung fitur tersebut.');
  try {
    await sock.groupJoinApprovalMode(msg.key.remoteJid, v ? 'on' : 'off');
  } catch (e) {
    return reply('Gagal: ' + (e.message || e));
  }
  return reply(v ? '✅ Persetujuan admin untuk anggota baru AKTIF. Terima semua dengan !accall.' : '✅ Persetujuan admin untuk anggota baru dimatikan.');
}
async function tambahanggota(ctx) {
  const { sock, msg, args, reply, cfg } = ctx;
  const meta = await needAdmin(ctx, true);
  if (!meta) return;
  const v = (args[0] || '').toLowerCase();
  if (!/^(admin|semua|all)$/.test(v)) return reply(`Pakai: ${cfg.prefix}tambahanggota admin | semua\nadmin = hanya admin yang boleh menambah anggota.`);
  if (typeof sock.groupMemberAddMode !== 'function') return reply('Versi WhatsApp library bot ini belum mendukung fitur tersebut.');
  try {
    await sock.groupMemberAddMode(msg.key.remoteJid, v === 'admin' ? 'admin_add' : 'all_member_add');
  } catch (e) {
    return reply('Gagal: ' + (e.message || e));
  }
  return reply(v === 'admin' ? '✅ Sekarang hanya admin yang bisa menambah anggota.' : '✅ Semua anggota bisa menambah anggota.');
}

const commands = {
  aktif, inaktif, kickinaktif, statgrup,
  jadwalgrup, pengumuman, listpengumuman, hapuspengumuman,
  setaturan, aturan, hapusaturan,
  filter, listfilter, hapusfilter,
  pesansementara, kunciinfo, approval, tambahanggota,
};
commands.topaktif = aktif;
commands.sider = inaktif;
commands.siders = inaktif;
commands.statistikgrup = statgrup;
commands.rules = aturan;
commands.setrules = setaturan;
commands.addfilter = filter;
commands.delfilter = hapusfilter;
commands.disappearing = pesansementara;

// untuk pengujian
module.exports = { commands, track, onMessage, tick, _state: { act, sched, ann, rules, filters } };
