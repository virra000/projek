// Fitur grup tambahan dari menu referensi:
//   setppgc    - (admin) ganti foto grup: kirim/balas foto dengan perintah ini
//   reqjoin    - (admin) lihat permintaan bergabung; !reqjoin terima semua / tolak semua / terima 1 3
const media = require('./media');

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};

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
  return jid;
}

const setppgc = safe(async (ctx) => {
  const jid = await needAdmin(ctx);
  if (!jid) return;
  const { sock, msg, reply, cfg } = ctx;
  const target = media.findImage(msg);
  if (!target) return reply(`Kirim foto dengan keterangan ${cfg.prefix}setppgc, atau balas sebuah foto dengan ${cfg.prefix}setppgc.\nBot harus jadi admin grup.`);
  const buf = await media.download(sock, target);
  if (!buf || !buf.length) return reply('Fotonya tidak bisa diunduh, coba kirim ulang.');
  await sock.updateProfilePicture(jid, buf);
  await reply('✅ Foto grup diganti.');
});

const reqjoin = safe(async (ctx) => {
  const jid = await needAdmin(ctx);
  if (!jid) return;
  const { sock, args, reply, cfg } = ctx;
  const p = cfg.prefix;
  let list;
  try {
    list = await sock.groupRequestParticipantsList(jid);
  } catch (_) {
    return reply('Gagal membaca permintaan bergabung. Pastikan bot admin dan grup memakai persetujuan admin.');
  }
  list = list || [];
  const sub = String(args[0] || '').toLowerCase();
  if (!sub) {
    if (!list.length) return reply('Tidak ada permintaan bergabung saat ini.');
    return reply(
      `📥 *Permintaan Bergabung (${list.length})*\n\n` +
        list.slice(0, 40).map((r, i) => `${i + 1}. ${digits(r.jid)}`).join('\n') +
        (list.length > 40 ? `\n…dan ${list.length - 40} lainnya` : '') +
        `\n\n${p}reqjoin terima semua / tolak semua\n${p}reqjoin terima 1 3 (pilih nomor urut)`
    );
  }
  const accept = /^(terima|approve|acc|setuju)$/.test(sub);
  const reject = /^(tolak|reject)$/.test(sub);
  if (!accept && !reject) return reply(`Format: ${p}reqjoin | ${p}reqjoin terima semua | ${p}reqjoin tolak 2 4`);
  if (!list.length) return reply('Tidak ada permintaan bergabung saat ini.');
  let pick;
  if (/^(semua|all)$/i.test(args[1] || '')) pick = list;
  else {
    const idx = args.slice(1).map((x) => parseInt(x, 10)).filter((n) => n >= 1 && n <= list.length);
    pick = [...new Set(idx)].map((n) => list[n - 1]);
  }
  if (!pick.length) return reply(`Pilih "semua" atau nomor urut dari ${p}reqjoin.`);
  await sock.groupRequestParticipantsUpdate(jid, pick.map((r) => r.jid), accept ? 'approve' : 'reject');
  await reply(`${accept ? '✅ Diterima' : '🚫 Ditolak'}: ${pick.length} permintaan.`);
});

const commands = { setppgc, reqjoin };
module.exports = { commands };
