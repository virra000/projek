// Pengguna premium: fitur tertentu (colorize, stabil, pin) hanya untuk mereka.
// Owner, co-owner, dan bot sendiri selalu boleh. Daftar disimpan di settings.json (kunci "premium"),
// jadi tidak hilang saat bot restart.
//
//   !premium (balas pesan orangnya)   |  !premium 628xxx  |  !premium @orang
//   !listpremium                      -> daftar bernomor
//   !unpremium 1,2,3                  -> cabut sesuai nomor di daftar (boleh juga 1-3, atau balas/tag/nomor telepon)
//
// Satu entri menyimpan semua id milik orang itu (nomor telepon DAN id @lid), karena WhatsApp kini sering
// memakai id acak @lid sebagai pengirim.
const settings = require('./settings');

const KEY = 'premium';
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

// Awalan 0 dianggap 62 (0812... = 62812...)
function phone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}

function load() {
  const v = settings.get(KEY, []);
  return Array.isArray(v) ? v.filter((e) => e && Array.isArray(e.ids) && e.ids.length) : [];
}
const save = (list) => settings.set(KEY, list);

// ---------- Perintah yang dikunci ----------
const gated = new Set();
function addGated(...names) {
  names.forEach((n) => gated.add(String(n).toLowerCase()));
}
const isGated = (name) => gated.has(String(name).toLowerCase());

// Semua id milik pengirim pesan (nomor telepon dan @lid), angka saja
function senderIds(msg) {
  const k = msg.key || {};
  return [k.participant, k.participantAlt, k.participantPn, k.senderPn, k.remoteJid, k.remoteJidAlt]
    .filter((j) => j && !String(j).endsWith('@g.us') && j !== 'status@broadcast')
    .map(digits)
    .filter(Boolean);
}

function isPremium(msg) {
  const list = load();
  if (!list.length) return false;
  const ids = senderIds(msg);
  return list.some((e) => ids.some((d) => e.ids.includes(d) || e.ids.includes(phone(d))));
}

function deniedText(cfg) {
  const p = cfg.prefix;
  return (
    `🔒 Fitur ini khusus pengguna *premium*.\n` +
    `Fitur premium: ${p}colorize, ${p}stabil, ${p}pin\n` +
    (cfg.owner ? `Mau jadi premium? Hubungi owner: wa.me/${cfg.owner}` : 'Mau jadi premium? Hubungi owner bot.')
  );
}

// ---------- Mencari target perintah ----------
function targetOf(msg) {
  const m = msg.message || {};
  const inner = m.extendedTextMessage || m.imageMessage || m.videoMessage || {};
  const ci = inner.contextInfo || {};
  return (ci.mentionedJid && ci.mentionedJid[0]) || ci.participant || null;
}

// Kumpulkan semua id target (lid + nomor telepon, kalau bisa dicari dari anggota grup)
async function expand(sock, chatJid, t) {
  const ids = new Set([digits(t)]);
  let ph = /@s\.whatsapp\.net$/.test(t) ? digits(t) : '';
  if (chatJid && chatJid.endsWith('@g.us')) {
    try {
      const meta = await sock.groupMetadata(chatJid);
      const p = meta.participants.find((x) =>
        [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).includes(digits(t))
      );
      if (p) {
        [p.id, p.lid, p.phoneNumber].filter(Boolean).forEach((x) => ids.add(digits(x)));
        const pn = [p.phoneNumber, p.id].find((x) => x && /@s\.whatsapp\.net$/.test(x));
        if (pn) ph = digits(pn);
      }
    } catch (_) {}
  }
  return { ids: [...ids].filter(Boolean), phone: ph, jid: t };
}

async function resolve(sock, msg, args) {
  const t = targetOf(msg);
  if (t) return expand(sock, msg.key.remoteJid, t);
  const num = phone(args.join(''));
  if (num.length >= 8 && num.length <= 15) {
    return { ids: [num], phone: num, jid: num + '@s.whatsapp.net' };
  }
  return null;
}

const label = (e) => (e.phone ? e.phone : `ID ${e.ids[0]} (nomor belum diketahui)`);

function wib(t) {
  const d = new Date(t + 7 * 3600000);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

// ---------- Perintah owner ----------
const commands = {
  premium: async ({ sock, msg, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const p = cfg.prefix;
    const t = await resolve(sock, msg, args);
    if (!t) {
      return reply(
        `*Tambah pengguna premium*\n` +
          `${p}premium (balas pesan orangnya)\n${p}premium 628xxx\n${p}premium @orang\n\n` +
          `Lihat daftar: ${p}listpremium\nCabut: ${p}unpremium 1,2,3`
      );
    }
    const list = load();
    const idx = list.findIndex((e) => e.ids.some((d) => t.ids.includes(d)));
    if (idx >= 0) {
      // Sudah ada: gabungkan id baru (misalnya sekarang ketahuan nomor teleponnya)
      const e = list[idx];
      e.ids = [...new Set([...e.ids, ...t.ids])];
      if (!e.phone && t.phone) e.phone = t.phone;
      save(list);
      return reply(`${label(e)} sudah premium (nomor ${idx + 1} di daftar).`);
    }
    const entry = { ids: t.ids, phone: t.phone, at: Date.now() };
    list.push(entry);
    save(list);
    const jid = msg.key.remoteJid;
    return sock.sendMessage(
      jid,
      {
        text:
          `✅ @${digits(t.jid)} sekarang *premium* (nomor ${list.length} di daftar).\n` +
          `Fitur terbuka: ${p}colorize, ${p}stabil, ${p}pin (cari foto Pinterest)`,
        mentions: [t.jid],
      },
      { quoted: msg }
    );
  },

  listpremium: async ({ reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const list = load();
    if (!list.length) return reply(`Belum ada pengguna premium. Tambah dengan ${cfg.prefix}premium (balas pesan orangnya / nomor / @tag).`);
    return reply(
      `*Pengguna premium (${list.length})*\n` +
        list.map((e, i) => `${i + 1}. ${label(e)} - sejak ${wib(e.at || Date.now())}`).join('\n') +
        `\n\nCabut: ${cfg.prefix}unpremium 1,2,3 (sesuai nomor di atas)`
    );
  },

  unpremium: async ({ sock, msg, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const p = cfg.prefix;
    const list = load();
    if (!list.length) return reply('Belum ada pengguna premium.');

    const remove = new Set(); // indeks (mulai 0) dari daftar saat ini
    const bad = [];

    const t = targetOf(msg);
    if (t) {
      const x = await expand(sock, msg.key.remoteJid, t);
      list.forEach((e, i) => {
        if (e.ids.some((d) => x.ids.includes(d))) remove.add(i);
      });
      if (!remove.size) return reply('Orang itu tidak ada di daftar premium.');
    } else {
      const tokens = args.join(' ').split(/[\s,;]+/).filter(Boolean);
      if (!tokens.length) {
        return reply(
          `Format: ${p}unpremium 1,2,3 (nomor dari ${p}listpremium), atau ${p}unpremium 1-3, ` +
            `atau balas/tag/nomor telepon orangnya.\nLihat daftar dulu: ${p}listpremium`
        );
      }
      for (const tok of tokens) {
        let m;
        if ((m = tok.match(/^(\d{1,4})-(\d{1,4})$/))) {
          let a = parseInt(m[1], 10);
          let b = parseInt(m[2], 10);
          if (a > b) [a, b] = [b, a];
          if (a < 1 || b > list.length) bad.push(tok);
          else for (let n = a; n <= b; n++) remove.add(n - 1);
        } else if (/^\d{1,4}$/.test(tok)) {
          const n = parseInt(tok, 10);
          if (n < 1 || n > list.length) bad.push(tok);
          else remove.add(n - 1);
        } else if (phone(tok).length >= 8) {
          const ph = phone(tok);
          const i = list.findIndex((e) => e.ids.includes(ph) || e.phone === ph);
          if (i < 0) bad.push(tok);
          else remove.add(i);
        } else {
          bad.push(tok);
        }
      }
      if (!remove.size) {
        return reply(`Nomor tidak valid: ${bad.join(', ')}. Lihat daftar dengan ${p}listpremium (nomor 1-${list.length}).`);
      }
    }

    const gone = [...remove].sort((a, b) => a - b);
    const text = gone.map((i) => `${i + 1}. ${label(list[i])}`).join('\n');
    save(list.filter((_, i) => !remove.has(i)));
    return reply(
      `Premium dicabut dari:\n${text}\n\nSisa ${list.length - gone.length} pengguna premium. Nomor urut daftar berubah, cek lagi dengan ${p}listpremium.` +
        (bad.length ? `\n(Dilewati karena tidak valid: ${bad.join(', ')})` : '')
    );
  },
};

commands.addprem = commands.premium;
commands.premiumlist = commands.listpremium;
commands.listprem = commands.listpremium;
commands.delprem = commands.unpremium;
commands.delpremium = commands.unpremium;

module.exports = { commands, addGated, isGated, isPremium, deniedText };
