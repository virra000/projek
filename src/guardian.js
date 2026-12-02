// Penjaga global (khusus owner): antispam, antivirtex, antibug.
// Beda dengan !keamanan (diatur per grup oleh admin), saklar di sini berlaku untuk SEMUA grup
// (dan antibug/antivirtex juga di chat pribadi) dengan satu perintah owner.
//   !proteksi            lihat status
//   !proteksi on/off     nyalakan/matikan ketiganya
//   !antispam on/off     !antivirtex on/off     !antibug on/off
//   !sanksi warn|kick|hapus   tindakan untuk antispam saja (antibug & antivirtex SELALU langsung kick)
//   !notifadmin on/off   !notifgrup on/off   pemberitahuan di grup (khusus owner, per grup atau 'semua')
// Antispam & antivirtex MATI secara bawaan; ANTIBUG NYALA secara bawaan (matikan dengan !antibug off).
// Owner dan co-owner tidak pernah terkena. Murni JavaScript.
const settings = require('./settings');
const sec = require('./security');

const { digits, phone } = sec;
const KEY = 'gsec';
const FLAGS = {
  antispam: 'banjir pesan (9 pesan/10 dtk), pesan sama berulang, stiker spam, dan iklan sama di 3 grup berbeda',
  antivirtex: 'teks pembuat error/crash (karakter tak terlihat, zalgo, dll.): langsung dikeluarkan',
  antibug: 'pesan "bug" berukuran/berstruktur tidak wajar yang menyalahgunakan kelemahan WhatsApp: langsung dikeluarkan',
};
const ACTIONS = { warn: 'hapus pesan + peringatan, 3x dikeluarkan', kick: 'hapus pesan + langsung dikeluarkan', hapus: 'hapus pesan saja' };

const cfgG = () => ({ antispam: false, antivirtex: false, antibug: true, action: 'warn', ...(settings.get(KEY, {}) || {}) });
const setCfg = (patch) => settings.set(KEY, { ...cfgG(), ...patch });

// Hitungan sejak bot menyala (hanya di memori)
const stats = { antispam: 0, antivirtex: 0, antibug: 0 };

// ---------- Ambang batas ----------
const FLOOD_MAX = 8; // pesan per FLOOD_MS yang masih dianggap wajar
const FLOOD_MS = 10000;
const SAME_MAX = 4; // pesan identik dalam SAME_MS di chat yang sama
const SAME_MS = 30000;
const STICKER_MAX = 6;
const CROSS_GROUPS = 3; // teks identik di sekian grup berbeda dalam CROSS_MS
const CROSS_MS = 180000;
const PENALTY_MS = 10000; // setelah kena, pesan susulan dari orang itu dihapus diam-diam

const bursts = new Map(); // pengirim -> [waktu]
const same = new Map(); // chat|pengirim -> {text,count,time}
const stick = new Map(); // chat|pengirim -> [waktu]
const cross = new Map(); // pengirim|teks -> Map(jid -> waktu)
const penalty = new Map(); // pengirim -> waktu berakhir
const notified = new Map(); // pengirim -> waktu pemberitahuan owner terakhir
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of bursts) if (!v.length || now - v[v.length - 1] > 60000) bursts.delete(k);
  for (const [k, v] of same) if (now - v.time > 60000) same.delete(k);
  for (const [k, v] of stick) if (!v.length || now - v[v.length - 1] > 60000) stick.delete(k);
  for (const [k, v] of cross) {
    for (const [j, t] of v) if (now - t > CROSS_MS) v.delete(j);
    if (!v.size) cross.delete(k);
  }
  for (const [k, v] of penalty) if (v < now) penalty.delete(k);
  for (const [k, v] of notified) if (now - v > 600000) notified.delete(k);
}, 120000).unref();

// ---------- Deteksi "bug" ----------
// Menghitung bobot isi pesan (panjang teks + jumlah elemen), buffer media diabaikan.
// Dibatasi jumlah simpul dan kedalaman supaya pengecekan ini sendiri tidak bisa dibuat macet.
function weigh(root) {
  let w = 0;
  let nodes = 0;
  const stack = [[root, 0]];
  while (stack.length) {
    const [x, d] = stack.pop();
    if (x == null) continue;
    if (d > 30) return { w, deep: true };
    if (++nodes > 20000) return { w, many: true };
    const t = typeof x;
    if (t === 'string') w += x.length;
    else if (t === 'object') {
      if (x instanceof Uint8Array) continue; // thumbnail, kunci media, dst.
      if (Array.isArray(x)) {
        w += x.length * 4;
        for (const e of x) stack.push([e, d + 1]);
      } else {
        for (const k of Object.keys(x)) {
          w += k.length;
          stack.push([x[k], d + 1]);
        }
      }
    }
  }
  return { w };
}

const len = (s) => (typeof s === 'string' ? s.length : 0);
const BUSINESS = [
  'orderMessage', 'productMessage', 'listMessage', 'buttonsMessage', 'templateMessage',
  'interactiveMessage', 'highlyStructuredMessage', 'requestPaymentMessage', 'invoiceMessage',
  'paymentInviteMessage', 'listResponseMessage', 'buttonsResponseMessage', 'interactiveResponseMessage',
];

// Mengembalikan alasan (teks) kalau pesan mencurigakan, atau null kalau wajar.
function bugReason(message) {
  if (!message || typeof message !== 'object') return null;
  const { w, deep, many } = weigh(message);
  if (deep) return 'isi pesan bersarang terlalu dalam';
  if (many) return 'jumlah elemen pesan tidak wajar';
  if (w > 200000) return `ukuran pesan tidak wajar (${w})`;

  const m = sec.inner(message);
  const ctx = sec.ctxOf(m);
  const mentions = (ctx.mentionedJid || []).length + (ctx.groupMentions || []).length;
  if (mentions > 500) return `mention berlebihan (${mentions})`;

  const text = sec.textOf(m);
  if (len(text) > 100000) return 'teks melebihi batas WhatsApp';

  for (const key of BUSINESS) {
    const part = m[key];
    if (part && weigh(part).w > 30000) return `${key} berukuran tidak wajar`;
  }
  const nf = m.interactiveMessage && m.interactiveMessage.nativeFlowMessage;
  if (nf) {
    const btns = nf.buttons || [];
    if (btns.length > 20) return 'terlalu banyak tombol interaktif';
    if (btns.some((b) => len(b && b.buttonParamsJson) > 20000) || len(nf.messageParamsJson) > 20000) {
      return 'parameter tombol interaktif terlalu besar';
    }
  }
  if (m.listMessage) {
    const rows = (m.listMessage.sections || []).reduce((n, s) => n + ((s && s.rows) || []).length, 0);
    if (rows > 200) return 'daftar pilihan terlalu panjang';
  }
  if (m.orderMessage && Number(m.orderMessage.itemCount) > 1000) return 'jumlah item pesanan tidak wajar';

  const loc = m.locationMessage || m.liveLocationMessage;
  if (loc && (len(loc.name) > 2000 || len(loc.address) > 2000 || len(loc.comment) > 2000 || len(loc.caption) > 2000)) {
    return 'lokasi dengan teks terlalu panjang';
  }
  const cards = [m.contactMessage, ...((m.contactsArrayMessage && m.contactsArrayMessage.contacts) || [])].filter(Boolean);
  if ((m.contactsArrayMessage && (m.contactsArrayMessage.contacts || []).length > 50) ||
      cards.some((c) => len(c.vcard) > 20000 || len(c.displayName) > 1000)) {
    return 'kartu kontak tidak wajar';
  }
  const poll = m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3;
  if (poll && ((poll.options || []).length > 12 || weigh(poll).w > 10000)) return 'polling tidak wajar';
  const bm = m.buttonsMessage || m.templateMessage;
  if (bm && ((bm.buttons || bm.hydratedTemplate && bm.hydratedTemplate.hydratedButtons || []).length > 10)) return 'terlalu banyak tombol';
  if (m.groupInviteMessage && (len(m.groupInviteMessage.caption) > 5000 || len(m.groupInviteMessage.groupName) > 2000)) return 'undangan grup tidak wajar';
  if (m.paymentInviteMessage || m.requestPaymentMessage || m.sendPaymentMessage) {
    const pm = m.requestPaymentMessage || m.sendPaymentMessage || m.paymentInviteMessage;
    if (weigh(pm).w > 5000) return 'pesan pembayaran tidak wajar';
  }
  if (m.stickerMessage && (Number(m.stickerMessage.height) > 20000 || Number(m.stickerMessage.width) > 20000)) return 'stiker dengan ukuran tidak wajar';
  if (m.imageMessage && (Number(m.imageMessage.height) > 60000 || Number(m.imageMessage.width) > 60000)) return 'gambar dengan ukuran tidak wajar';
  if (ctx.quotedMessage && weigh(ctx.quotedMessage).w > 100000) return 'kutipan pesan terlalu besar';
  const doc = m.documentMessage;
  if (doc && (Number(doc.pageCount) > 100000 || len(doc.fileName) > 1000)) return 'dokumen dengan data tidak wajar';
  const ad = ctx.externalAdReply;
  if (ad && (len(ad.title) > 5000 || len(ad.body) > 5000 || len(ad.sourceUrl) > 5000)) return 'pratinjau tautan terlalu besar';
  return null;
}

// ---------- Utilitas ----------
function idsOf(msg, group) {
  const k = msg.key || {};
  const raw = group
    ? [k.participant, k.participantAlt, k.participantPn, k.senderPn]
    : [k.remoteJid, k.remoteJidAlt, k.participant, k.participantAlt, k.participantPn, k.senderPn];
  return [...new Set(raw.filter(Boolean).map(digits).filter(Boolean))];
}

const del = (sock, jid, key) => sock.sendMessage(jid, { delete: key }).catch(() => {});

async function tell(sock, jid, text, mention) {
  await sock.sendMessage(jid, mention ? { text, mentions: [mention] } : { text }).catch(() => {});
}

async function notifyOwner(sock, cfg, who, text) {
  const o = phone(cfg.owner);
  if (!o) return;
  const now = Date.now();
  if (now - (notified.get(who) || 0) < 300000) return; // jangan membanjiri owner
  notified.set(who, now);
  await sock.sendMessage(o + '@s.whatsapp.net', { text }).catch(() => {});
}

function blacklistAdd(ids) {
  const list = [...settings.get('blacklist', [])];
  let added = false;
  for (const d of ids) {
    if (d.length >= 8 && d.length <= 20 && !list.includes(d)) {
      list.push(d);
      added = true;
    }
  }
  if (added) settings.set('blacklist', list);
}

// ---------- Penindakan ----------
async function act(c, mode, reason, blockPc) {
  const { sock, msg, jid, group, pjid } = c;
  await del(sock, jid, msg.key);
  if (!group && mode === 'kick' && blockPc) await sock.updateBlockStatus(jid, 'block').catch(() => {});
  if (!group || !pjid || mode === 'hapus') return;
  if (mode === 'kick') {
    await tell(sock, jid, `🚫 *@${digits(pjid)} dikeluarkan*\nAlasan: ${reason}`, pjid);
    await sock.groupParticipantsUpdate(jid, [pjid], 'remove').catch(() => {});
  } else {
    await sec.warnUser(sock, jid, pjid, reason);
  }
}

async function onBug(c, reason) {
  const { sock, msg, jid, group, pjid, ids, cfg } = c;
  stats.antibug++;
  await del(sock, jid, msg.key);
  blacklistAdd(ids);
  let kicked = false;
  if (group && pjid) {
    await tell(sock, jid, `🛡️ *@${digits(pjid)} dikeluarkan*\nMengirim pesan berbahaya (antibug): ${reason}`, pjid);
    try {
      await sock.groupParticipantsUpdate(jid, [pjid], 'remove');
      kicked = true;
    } catch (_) {}
  } else if (!group) {
    await sock.updateBlockStatus(jid, 'block').catch(() => {});
  }
  await notifyOwner(
    sock,
    cfg,
    ids[0] || jid,
    `🛡️ *ANTIBUG*\nPesan berbahaya dari ${ids[0] || jid}${group ? ` di grup ${jid.split('@')[0]}` : ' (chat pribadi)'}\n` +
      `Alasan: ${reason}\nPesan dihapus, nomor masuk blacklist${group ? (kicked ? ', dikeluarkan dari grup' : ', GAGAL dikeluarkan (bot bukan admin?)') : ', chat diblokir'}.\n` +
      `Salah deteksi? Cabut dengan !blacklist del <nomor>.`
  );
}

// Pengecualian untuk antispam/antivirtex: admin grup dan orang "dipercaya" tidak ditindak.
async function exempt(c) {
  const g = (settings.get('groups', {}) || {})[c.jid] || {};
  if ((g.trusted || []).some((d) => c.ids.includes(d) || c.ids.includes(phone(d)))) return true;
  if (!c.group) return false;
  try {
    return sec.isAdminIds(await sec.getMeta(c.sock, c.jid), c.ids);
  } catch (_) {
    return true; // tidak bisa memastikan -> jangan menindak
  }
}

// ---------- Pintu masuk ----------
// true = pesan sudah ditangani (jangan diproses lagi).
async function inspect(sock, msg, cfg) {
  const g = cfgG();
  const jid = msg.key.remoteJid || '';
  // antibug juga bisa dinyalakan per grup lewat !keamanan antibug on (admin grup), selain saklar global owner
  const bugOn = g.antibug || (jid.endsWith('@g.us') && sec.groupAntibug(jid));
  if (!g.antispam && !g.antivirtex && !bugOn) return false;
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@broadcast') || jid.endsWith('@newsletter') || !msg.message) return false;
  if (sec.ownerOf(msg, cfg)) return false;

  const group = jid.endsWith('@g.us');
  const ids = idsOf(msg, group);
  if (!ids.length) return false;
  const who = ids[0];
  const c = { sock, msg, cfg, jid, group, ids, pjid: group ? msg.key.participant : null };
  const trusted = (((settings.get('groups', {}) || {})[jid] || {}).trusted || []).some((d) => ids.includes(d) || ids.includes(phone(d)));
  if (trusted) return false;

  // 1) antibug: yang paling berbahaya, diperiksa dulu dan tidak mengecualikan admin grup
  if (bugOn) {
    const why = bugReason(msg.message);
    if (why) {
      await onBug(c, why);
      return true;
    }
  }

  const m = sec.inner(msg.message);
  const text = sec.textOf(m);

  // 2) antivirtex
  if (g.antivirtex && text && sec.isVirtex(text)) {
    if (await exempt(c)) return false;
    stats.antivirtex++;
    await act(c, 'kick', 'Teks pembuat error (virtex)', true);
    await notifyOwner(
      sock,
      cfg,
      who,
      `🛡️ *ANTIVIRTEX*\nTeks pembuat error dari ${who}${group ? ` di grup ${jid.split('@')[0]}` : ' (chat pribadi)'}.\n` +
        `Pesan dihapus, ${group ? 'pengirim dikeluarkan (kalau bot admin)' : 'chat diblokir'}.`
    );
    return true;
  }

  // 3) antispam
  if (g.antispam) {
    const now = Date.now();
    if ((penalty.get(who) || 0) > now) {
      await del(sock, jid, msg.key);
      return true;
    }
    let reason = null;

    const arr = (bursts.get(who) || []).filter((t) => now - t < FLOOD_MS);
    arr.push(now);
    bursts.set(who, arr);
    if (arr.length > FLOOD_MAX) reason = 'Spam (pesan terlalu cepat)';

    const k = jid + '|' + who;
    if (!reason && m.stickerMessage) {
      const st = (stick.get(k) || []).filter((t) => now - t < FLOOD_MS);
      st.push(now);
      stick.set(k, st);
      if (st.length >= STICKER_MAX) reason = 'Spam stiker';
    }
    if (!reason && text.length > 3) {
      const t = text.toLowerCase().replace(/\s+/g, ' ').trim();
      const r = same.get(k);
      if (r && r.text === t && now - r.time < SAME_MS) {
        r.count++;
        r.time = now;
        if (r.count >= SAME_MAX) reason = 'Spam (pesan sama berulang)';
      } else {
        same.set(k, { text: t, count: 1, time: now });
      }
      if (!reason && group && t.length >= 20) {
        const ck = who + '|' + t.slice(0, 200);
        const seen = cross.get(ck) || new Map();
        seen.set(jid, now);
        cross.set(ck, seen);
        if ([...seen.values()].filter((x) => now - x < CROSS_MS).length >= CROSS_GROUPS) reason = 'Spam iklan di banyak grup';
      }
    }

    if (reason) {
      if (await exempt(c)) return false;
      stats.antispam++;
      bursts.delete(who);
      stick.delete(k);
      same.delete(k);
      penalty.set(who, now + PENALTY_MS);
      await act(c, g.action, reason);
      return true;
    }
  }
  return false;
}

// ---------- Perintah owner ----------
const mark = (v) => (v ? '✅ AKTIF' : '❌ mati');
function status(p) {
  const g = cfgG();
  return (
    '🛡️ *PROTEKSI GLOBAL* (semua grup)\n' +
    Object.keys(FLAGS).map((k) => `${mark(g[k])} *${k}* - ${FLAGS[k]}`).join('\n') +
    `\n\nSanksi antispam: *${g.action}* (${ACTIONS[g.action]})\n` +
    'Antivirtex: pesan dihapus, pengirim LANGSUNG dikeluarkan.\n' +
    'Antibug: pesan dihapus, pengirim LANGSUNG dikeluarkan + masuk blacklist. Owner diberi tahu.\n' +
    `Tertangani sejak bot menyala: spam ${stats.antispam}, virtex ${stats.antivirtex}, bug ${stats.antibug}\n\n` +
    `${p}proteksi on/off - ketiganya sekaligus\n${p}antispam on/off, ${p}antivirtex on/off, ${p}antibug on/off\n` +
    `${p}sanksi warn|kick|hapus (khusus antispam)\n` +
    'Admin grup dan orang di daftar !percaya tidak terkena antispam/antivirtex. Antibug tidak mengecualikan admin. ' +
    'Bot harus jadi admin grup agar bisa menghapus pesan dan mengeluarkan anggota. Untuk aturan per grup, pakai !keamanan.'
  );
}

const commands = {};
function toggle(name) {
  return async ({ args, reply, cfg }) => {
    const v = (args[0] || '').toLowerCase();
    if (v !== 'on' && v !== 'off') return reply(`${name} sedang ${mark(cfgG()[name])}. Pakai: ${cfg.prefix}${name} on/off\n${FLAGS[name]}`);
    setCfg({ [name]: v === 'on' });
    return reply(`${name} ${v === 'on' ? 'DINYALAKAN untuk semua grup' : 'dimatikan'}.`);
  };
}
for (const k of Object.keys(FLAGS)) commands[k] = toggle(k);

commands.proteksi = async ({ args, reply, cfg }) => {
  const [a, b] = args.map((s) => s.toLowerCase());
  if (!a) return reply(status(cfg.prefix));
  if (a === 'on' || a === 'off') {
    setCfg({ antispam: a === 'on', antivirtex: a === 'on', antibug: a === 'on' });
    return reply(`Antispam, antivirtex, dan antibug ${a === 'on' ? 'DINYALAKAN' : 'dimatikan'} untuk semua grup.`);
  }
  if (FLAGS[a] && (b === 'on' || b === 'off')) return commands[a]({ args: [b], reply, cfg });
  return reply(`Format: ${cfg.prefix}proteksi on/off, atau ${cfg.prefix}proteksi antispam|antivirtex|antibug on/off`);
};

commands.sanksi = async ({ args, reply, cfg }) => {
  const v = (args[0] || '').toLowerCase();
  if (!ACTIONS[v]) {
    const cur = cfgG().action;
    return reply(`Sanksi sekarang: *${cur}*\n` + Object.keys(ACTIONS).map((k) => `- ${cfg.prefix}sanksi ${k}: ${ACTIONS[k]}`).join('\n'));
  }
  setCfg({ action: v });
  return reply(`Sanksi antispam diganti: *${v}* (${ACTIONS[v]}). Antivirtex dan antibug tetap langsung kick.`);
};
commands.gsec = commands.proteksi;

// ---------- Pemberitahuan grup (khusus owner yang bisa atur) ----------
// notifadmin: kenaikan/penurunan status admin. notifgrup: perubahan nama, deskripsi, dan pengaturan grup.
// Disimpan di settings.json "gnotif": { all: {admin,info}, "<jid grup>": {admin,info} }.
const NOTIF = {
  notifadmin: ['admin', 'pemberitahuan saat seseorang dijadikan/diturunkan dari admin'],
  notifgrup: ['info', 'pemberitahuan saat nama, deskripsi, atau pengaturan grup diubah'],
};
function notifOn(jid, kind) {
  const all = settings.get('gnotif', {}) || {};
  const own = all[jid];
  if (own && typeof own[kind] === 'boolean') return own[kind];
  return !!(all.all && all.all[kind]);
}
function setNotif(jid, kind, v) {
  const all = { ...(settings.get('gnotif', {}) || {}) };
  all[jid] = { ...(all[jid] || {}), [kind]: v };
  settings.set('gnotif', all);
}
function setNotifAll(kind, v) {
  const all = { ...(settings.get('gnotif', {}) || {}) };
  for (const k of Object.keys(all)) if (k !== 'all' && all[k]) delete all[k][kind]; // semua grup ikut pengaturan umum
  all.all = { ...(all.all || {}), [kind]: v };
  settings.set('gnotif', all);
}

function notifCmd(name) {
  const [kind, desc] = NOTIF[name];
  return async ({ args, reply, cfg, jid }) => {
    const p = cfg.prefix;
    const a = (args[0] || '').toLowerCase();
    const b = (args[1] || '').toLowerCase();
    const isGroup = jid.endsWith('@g.us');
    if (a === 'semua' || a === 'all') {
      if (b !== 'on' && b !== 'off') return reply(`Format: ${p}${name} semua on/off`);
      setNotifAll(kind, b === 'on');
      return reply(`${name} ${b === 'on' ? 'DINYALAKAN' : 'dimatikan'} untuk SEMUA grup.`);
    }
    if (a === 'on' || a === 'off') {
      if (!isGroup) return reply(`Pakai di dalam grup, atau ${p}${name} semua on/off untuk semua grup.`);
      setNotif(jid, kind, a === 'on');
      return reply(`${name} ${a === 'on' ? 'DINYALAKAN' : 'dimatikan'} untuk grup ini.`);
    }
    const here = isGroup ? `Grup ini: ${notifOn(jid, kind) ? '✅ AKTIF' : '❌ mati'}\n` : '';
    const gl = (settings.get('gnotif', {}) || {}).all;
    return reply(
      `*${name}* - ${desc}\n${here}Pengaturan umum: ${gl && gl[kind] ? '✅ AKTIF' : '❌ mati'}\n` +
        `${p}${name} on/off (grup ini), ${p}${name} semua on/off (semua grup)\nKhusus owner; admin grup tidak bisa mengubahnya.`
    );
  };
}
for (const k of Object.keys(NOTIF)) commands[k] = notifCmd(k);

const jidOf = (x) => (x && typeof x === 'object' ? x.phoneNumber || x.id : x) || null;
const tagOf = (j, mentions) => {
  if (!j) return 'seseorang';
  if (!mentions.includes(j)) mentions.push(j);
  return '@' + digits(j);
};

// Dipanggil dari event group-participants.update (hanya promote/demote)
async function onParticipants(sock, ev, cfg) {
  if (!ev || (ev.action !== 'promote' && ev.action !== 'demote')) return;
  if (!notifOn(ev.id, 'admin') || sec.updOn(ev.id)) return;
  const mentions = [];
  const by = jidOf(ev.authorPn) || jidOf(ev.author);
  if (by && digits(by) === phone(cfg.number)) return; // perubahan oleh bot sendiri sudah dijawab perintahnya
  const who = (ev.participants || []).map((p) => tagOf(jidOf(p), mentions)).join(', ');
  const text = ev.action === 'promote'
    ? `👑 *Admin baru*\n${who} dijadikan admin${by ? ' oleh ' + tagOf(by, mentions) : ''}.`
    : `⬇️ *Admin diturunkan*\n${who} diturunkan dari admin${by ? ' oleh ' + tagOf(by, mentions) : ''}.`;
  await sock.sendMessage(ev.id, { text, mentions }).catch(() => {});
}

// Dipanggil dari event groups.update (nama, deskripsi, buka/tutup grup, siapa boleh ubah info)
async function onGroupsUpdate(sock, updates, cfg) {
  for (const u of updates || []) {
    if (!u || !u.id || !u.id.endsWith('@g.us') || !notifOn(u.id, 'info') || sec.updOn(u.id)) continue; // updgroup (per grup) sudah mengumumkan
    const mentions = [];
    const by = jidOf(u.authorPn) || jidOf(u.author);
    if (by && digits(by) === phone(cfg.number)) continue;
    const oleh = by ? ' oleh ' + tagOf(by, mentions) : '';
    const lines = [];
    if (typeof u.subject === 'string') lines.push(`✏️ Nama grup diubah jadi *${u.subject}*${oleh}`);
    if (typeof u.desc === 'string') lines.push(`📝 Deskripsi grup diubah${oleh}`);
    if (typeof u.announce === 'boolean') lines.push(u.announce ? `🔒 Grup ditutup (hanya admin yang bisa kirim pesan)${oleh}` : `🔓 Grup dibuka (semua anggota bisa kirim pesan)${oleh}`);
    if (typeof u.restrict === 'boolean') lines.push(u.restrict ? `🔒 Info grup hanya bisa diubah admin${oleh}` : `🔓 Info grup bisa diubah semua anggota${oleh}`);
    if (typeof u.memberAddMode === 'boolean') lines.push(u.memberAddMode ? `➕ Semua anggota boleh menambah anggota${oleh}` : `➕ Hanya admin yang boleh menambah anggota${oleh}`);
    if (typeof u.joinApprovalMode === 'boolean') lines.push(u.joinApprovalMode ? `✅ Anggota baru perlu persetujuan admin${oleh}` : `✅ Anggota baru tidak perlu persetujuan admin${oleh}`);
    if (!lines.length) continue;
    await sock.sendMessage(u.id, { text: '📣 *Perubahan grup*\n' + lines.join('\n'), mentions }).catch(() => {});
  }
}

async function onMessage(sock, msg, cfg) {
  const jid = msg.key.remoteJid || '';
  const m = sec.inner(msg.message || {});
  const text = sec.textOf(m).trim();
  const isOwner = sec.ownerOf(msg, cfg);

  if (text.startsWith(cfg.prefix)) {
    const [name, ...args] = text.slice(cfg.prefix.length).split(/\s+/);
    const fn = commands[name.toLowerCase()];
    if (fn) {
      const reply = (t) => sock.sendMessage(jid, { text: t }, { quoted: msg });
      if (!isOwner) {
        await reply('Perintah ini khusus owner.');
        return true;
      }
      try {
        await fn({ sock, msg, args, reply, cfg, isOwner, jid });
      } catch (e) {
        console.log('Gagal perintah proteksi:', e.message);
      }
      return true;
    }
  }
  try {
    return await inspect(sock, msg, cfg);
  } catch (e) {
    console.log('Gagal memeriksa pesan (proteksi):', e.message);
    return false;
  }
}

module.exports = { onMessage, onParticipants, onGroupsUpdate, commands, bugReason, weigh };
