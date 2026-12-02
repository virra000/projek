// Perlindungan: owner, co-owner, dan bot sendiri TIDAK BOLEH terkena tindakan apa pun
// (kick, warn, mute, demote, ban, blacklist, captcha, dst.), baik lewat perintah maupun otomatis.
// Dipakai oleh security.js, group.js, admin.js, dan guardian.js. Murni JavaScript.
const settings = require('./settings');

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
function phone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}

let CFG = {};
function init(cfg) {
  CFG = cfg || {};
}

const MSG = 'Owner dan bot tidak bisa dikenai tindakan ini.';

// Semua nomor/ID milik owner, co-owner, dan bot.
function baseIds(sock) {
  const set = new Set();
  const add = (x) => {
    const d = digits(x);
    if (d) {
      set.add(d);
      set.add(phone(d));
    }
  };
  add(CFG.owner);
  add(CFG.number);
  const co = settings.get('coowners', []);
  if (Array.isArray(co)) co.forEach(add);
  if (sock && sock.user) {
    add(sock.user.id);
    add(sock.user.lid);
  }
  return set;
}

const metaCache = new Map();
async function participantIds(sock, groupJid, d) {
  if (!groupJid || !String(groupJid).endsWith('@g.us')) return [];
  try {
    let c = metaCache.get(groupJid);
    if (!c || Date.now() - c.t > 30000) {
      c = { t: Date.now(), meta: await sock.groupMetadata(groupJid) };
      metaCache.set(groupJid, c);
    }
    const p = (c.meta.participants || []).find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).includes(d));
    return p ? [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits) : [];
  } catch (_) {
    return [];
  }
}

// target: JID atau nomor (string). Mengembalikan true kalau dia owner/co-owner/bot.
async function isProtected(sock, groupJid, target) {
  const d = digits(target);
  if (!d) return false;
  const base = baseIds(sock);
  if (base.has(d) || base.has(phone(d))) return true;
  const ids = await participantIds(sock, groupJid, d); // cocokkan LID <-> nomor lewat daftar anggota
  return ids.some((x) => base.has(x) || base.has(phone(x)));
}

module.exports = { init, isProtected, MSG, baseIds };
