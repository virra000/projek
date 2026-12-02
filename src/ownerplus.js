// Owner dinamis: owner utama bisa menjadikan orang lain "sederajat owner" (co-owner) langsung dari chat.
//   !beowner 62xxx | @orang | (balas pesannya)    jadikan sederajat owner
//   !unbeowner 62xxx | @orang | (balas pesannya)  kembalikan jadi biasa
//   !cekowner                                     daftar owner
// Co-owner memakai semua perintah owner (isOwner di handler.js) dan kebal dari tindakan bot (protect.js).
// Yang boleh mengangkat/mencabut hanya OWNER UTAMA (nomor di aplikasi atau akun bot), supaya co-owner tidak
// bisa saling menendang atau mengangkat orang tanpa sepengetahuan owner utama.
// Data: settings.json -> "coowners" (daftar id datar, dipakai admin.js/protect.js) dan "coownerGroups"
// (satu orang bisa punya beberapa id: nomor telepon + LID, supaya pencabutan lewat nomor pun tuntas).
const settings = require('./settings');
const admin = require('./admin');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
function phone(s) {
  let d = digits(s);
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}
const listOf = (k) => {
  const v = settings.get(k, []);
  return Array.isArray(v) ? v : [];
};

// Target dari tag (@mention) atau balasan pesan, pada jenis pesan apa pun.
function targetOf(msg) {
  const m = msg.message || {};
  for (const k of Object.keys(m)) {
    const ci = m[k] && typeof m[k] === 'object' ? m[k].contextInfo : null;
    if (!ci) continue;
    if (ci.mentionedJid && ci.mentionedJid[0]) return ci.mentionedJid[0];
    if (ci.participant) return ci.participant;
  }
  return null;
}

// Kumpulkan semua id milik target (nomor + LID) dari daftar anggota grup bila bisa.
async function expand(sock, chat, t) {
  const out = new Set([phone(t)]);
  if (chat && chat.endsWith('@g.us')) {
    try {
      const meta = await sock.groupMetadata(chat);
      const p = meta.participants.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).includes(digits(t)));
      if (p) [p.id, p.lid, p.phoneNumber].filter(Boolean).forEach((x) => out.add(phone(x)));
    } catch (_) {}
  }
  return [...out].filter(Boolean);
}

// Tentukan target: tag/balasan dulu, kalau tidak ada baru nomor yang diketik.
async function resolve(sock, msg, args) {
  const chat = msg.key.remoteJid;
  const t = targetOf(msg);
  if (t) return { jid: t, ids: await expand(sock, chat, t), shown: phone(t) };
  const num = phone(args.join(''));
  if (num.length < 8 || num.length > 15) return null;
  const ids = [num];
  let jid = num + '@s.whatsapp.net';
  try {
    const r = await sock.onWhatsApp(jid);
    if (Array.isArray(r) && r[0]) {
      if (r[0].exists === false) return { none: true, shown: num };
      if (r[0].jid) jid = r[0].jid;
      if (r[0].lid) ids.push(phone(r[0].lid));
    }
  } catch (_) {}
  return { jid, ids: [...new Set(ids)], shown: num };
}

const isMain = (ctx) => admin.isMainOwner(ctx.msg, ctx.cfg);
const say = (ctx, text, mentions) =>
  ctx.sock.sendMessage(ctx.msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: ctx.msg });

const usage = (p, c) =>
  `Format:\n• ${p}${c} 628xxxxxxxxxx\n• ${p}${c} @orang\n• balas pesan orangnya dengan ${p}${c}`;

const commands = {
  beowner: async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    if (!isMain(ctx)) return reply('Perintah ini khusus owner utama.');
    const r = await resolve(sock, msg, args);
    if (!r) return reply(usage(cfg.prefix, 'beowner'));
    if (r.none) return reply(`Nomor ${r.shown} tidak terdaftar di WhatsApp.`);
    const main = phone(cfg.owner);
    const botNum = phone(cfg.number);
    if (r.ids.includes(main) || r.ids.includes(botNum)) return reply('Itu owner utama / akun bot sendiri, sudah pasti owner.');
    const groups = listOf('coownerGroups');
    const flat = new Set(listOf('coowners'));
    const known = groups.find((g) => g.ids.some((i) => r.ids.includes(i))) || (r.ids.some((i) => flat.has(i)) ? {} : null);
    if (known) return reply(`${r.shown} sudah jadi owner.`);
    r.ids.forEach((i) => flat.add(i));
    groups.push({ p: r.shown, ids: r.ids });
    settings.set('coowners', [...flat]);
    settings.set('coownerGroups', groups);
    return say(
      ctx,
      `👑 *@${digits(r.jid)}* sekarang sederajat owner.\nBisa memakai semua perintah owner dan kebal dari tindakan bot.\nCabut dengan ${cfg.prefix}unbeowner`,
      [r.jid]
    );
  },

  unbeowner: async (ctx) => {
    const { sock, msg, args, reply, cfg } = ctx;
    if (!isMain(ctx)) return reply('Perintah ini khusus owner utama.');
    const r = await resolve(sock, msg, args);
    if (!r) return reply(usage(cfg.prefix, 'unbeowner'));
    if (r.none) return reply(`Nomor ${r.shown} tidak terdaftar di WhatsApp.`);
    const groups = listOf('coownerGroups');
    const hit = groups.filter((g) => g.ids.some((i) => r.ids.includes(i)));
    const drop = new Set([...r.ids, ...hit.flatMap((g) => g.ids)]);
    const flat = listOf('coowners');
    const next = flat.filter((d) => !drop.has(d) && !drop.has(phone(d)));
    if (!hit.length && next.length === flat.length) return reply('Orang itu bukan owner tambahan.');
    settings.set('coowners', next);
    settings.set('coownerGroups', groups.filter((g) => !hit.includes(g)));
    return say(ctx, `✅ *@${digits(r.jid)}* kembali jadi pengguna biasa.`, [r.jid]);
  },

  cekowner: async ({ reply, cfg, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const groups = listOf('coownerGroups');
    const grouped = new Set(groups.flatMap((g) => g.ids));
    const loose = listOf('coowners').filter((d) => !grouped.has(d) && !grouped.has(phone(d)));
    const rows = [...groups.map((g) => g.p), ...loose];
    return reply(
      `👑 *Owner utama:* ${cfg.owner || '(belum diatur)'}\n\n` +
        (rows.length
          ? `*Sederajat owner (${rows.length}):*\n` + rows.map((d, i) => `${i + 1}. ${d}`).join('\n')
          : 'Belum ada owner tambahan.') +
        `\n\nTambah: ${cfg.prefix}beowner  |  Cabut: ${cfg.prefix}unbeowner`
    );
  },
};

// Nama lama ikut memakai logika baru supaya data tetap konsisten
commands.tambahowner = commands.beowner;
commands.ownerbot = commands.beowner;
commands.hapusowner = commands.unbeowner;
commands.unownerbot = commands.unbeowner;
commands.removeowner = commands.unbeowner;
commands.listowner = commands.cekowner;
commands.ownerlist = commands.cekowner;

module.exports = { commands, targetOf, resolve };
