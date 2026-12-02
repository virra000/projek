// Fitur dari menu referensi tahap 3:
//   kick @orang        - (admin) keluarkan anggota
//   unwarn @orang      - (admin) kurangi 1 peringatan
//   setmaxwarn <1-10>  - (admin) batas peringatan sebelum dikeluarkan (bawaan 3)
//   revoke             - (admin) reset tautan undangan grup, kirim tautan baru
//   savekontak         - (admin) kirim semua anggota grup sebagai file kontak .vcf
//   me                 - profil singkat kamu
//   stats              - statistik bot
//   readviewonce       - sama dengan !rvo
const os = require('os');
const group = require('./group');
const protect = require('./protect');

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};
function target(msg) {
  const m = msg.message || {};
  const c = (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
  return (c.mentionedJid && c.mentionedJid[0]) || c.participant || null;
}

async function needAdmin(ctx) {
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
  if (!(admin || isOwner || msg.key.fromMe)) {
    await reply('Perintah ini khusus admin grup atau owner.');
    return null;
  }
  return { jid, meta };
}

const kick = safe(async (ctx) => {
  const a = await needAdmin(ctx);
  if (!a) return;
  const { sock, msg, reply, cfg } = ctx;
  const t = target(msg);
  if (!t) return reply(`Format: ${cfg.prefix}kick @orang (atau balas pesannya)\nBot harus jadi admin grup.`);
  if (await protect.isProtected(sock, a.jid, t)) return reply(protect.MSG);
  const res = await sock.groupParticipantsUpdate(a.jid, [t], 'remove');
  const st = res && res[0] && String(res[0].status || '');
  if (st && st !== '200') return reply('Gagal mengeluarkan. Pastikan bot admin dan orangnya bukan admin.');
  await sock.sendMessage(a.jid, { text: `👢 @${digits(t)} dikeluarkan dari grup.`, mentions: [t] }, { quoted: msg });
});

const unwarn = safe(async (ctx) => {
  const a = await needAdmin(ctx);
  if (!a) return;
  const { msg, reply, cfg, sock } = ctx;
  const t = target(msg);
  if (!t) return reply(`Format: ${cfg.prefix}unwarn @orang`);
  const who = digits(t);
  const warns = { ...(group.getG(a.jid).warns || {}) };
  if (!warns[who]) return reply('Orang itu tidak punya peringatan.');
  warns[who] -= 1;
  if (warns[who] <= 0) delete warns[who];
  group.setG(a.jid, { warns });
  await sock.sendMessage(a.jid, { text: `✅ Peringatan @${who} dikurangi 1 (sisa ${warns[who] || 0}).`, mentions: [t] }, { quoted: msg });
});

const setmaxwarn = safe(async (ctx) => {
  const a = await needAdmin(ctx);
  if (!a) return;
  const { args, reply, cfg } = ctx;
  const n = parseInt(args[0], 10);
  if (!(n >= 1 && n <= 10)) {
    return reply(`Format: ${cfg.prefix}setmaxwarn <1-10>\nSaat ini: ${Number(group.getG(a.jid).maxwarn) || 3}`);
  }
  group.setG(a.jid, { maxwarn: n });
  await reply(`✅ Batas peringatan diubah jadi ${n}x sebelum dikeluarkan (berlaku untuk !warn dan antilink).`);
});

const revoke = safe(async (ctx) => {
  const a = await needAdmin(ctx);
  if (!a) return;
  const { sock, reply } = ctx;
  let code;
  try {
    code = await sock.groupRevokeInvite(a.jid);
  } catch (_) {
    return reply('Gagal mereset tautan. Pastikan bot jadi admin grup.');
  }
  await reply(`✅ Tautan grup direset. Tautan lama tidak berlaku lagi.\nTautan baru: https://chat.whatsapp.com/${code}`);
});

const savekontak = safe(async (ctx) => {
  const a = await needAdmin(ctx);
  if (!a) return;
  const { sock, msg, reply } = ctx;
  const ps = a.meta.participants.map((p) => p.phoneNumber || p.id).map(digits).filter((d) => d.length >= 8 && d.length <= 15);
  if (!ps.length) return reply('Nomor anggota tidak terbaca (grup memakai ID tersembunyi).');
  const name = String(a.meta.subject || 'Grup').replace(/[\r\n;,]/g, ' ').slice(0, 40);
  const vcf = ps.map((n, i) => `BEGIN:VCARD\nVERSION:3.0\nFN:${name} ${i + 1}\nTEL;type=CELL;waid=${n}:+${n}\nEND:VCARD`).join('\n');
  await sock.sendMessage(a.jid, { document: Buffer.from(vcf, 'utf8'), mimetype: 'text/vcard', fileName: `${name}.vcf`, caption: `📇 ${ps.length} kontak anggota. Buka file ini lalu simpan ke kontak HP.` }, { quoted: msg });
});

const me = safe(async (ctx) => {
  const { msg, reply, isOwner, cfg } = ctx;
  const jid = msg.key.participant || msg.key.remoteJid;
  let role = isOwner ? 'Owner bot' : 'Pengguna';
  if (String(msg.key.remoteJid).endsWith('@g.us') && !isOwner) {
    try {
      const meta = await ctx.sock.groupMetadata(msg.key.remoteJid);
      const mine = [jid, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
      const p = meta.participants.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).some((d) => mine.includes(d)));
      if (p && p.admin) role = 'Admin grup';
    } catch (_) {}
  }
  await reply(`👤 *PROFILMU*\n\nNama: ${msg.pushName || '-'}\nNomor: ${digits(msg.key.fromMe ? cfg.number : jid)}\nPeran: ${role}`);
});

const stats = safe(async ({ reply, cfg }) => {
  let total = 0;
  try {
    total = Object.keys(require('./handler').commands).length;
  } catch (_) {}
  const up = process.uptime();
  const d = Math.floor(up / 86400), h = Math.floor((up % 86400) / 3600), m = Math.floor((up % 3600) / 60);
  const mem = Math.round(process.memoryUsage().rss / 1048576);
  await reply(`📊 *STATISTIK BOT*\n\nPerintah: ${total}\nPrefix: ${cfg.prefix}\nAktif: ${d}h ${h}j ${m}m\nMemori: ${mem} MB\nNode: ${process.version}`);
});

const commands = { kick, unwarn, setmaxwarn, revoke, savekontak, me, stats };
module.exports = { commands };
