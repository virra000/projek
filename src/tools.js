// Perintah tambahan: grup & seru-seruan. Semua murni JavaScript (tanpa pustaka tambahan),
// jadi aman dijalankan di nodejs-mobile / Android.
const START = Date.now();

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

async function getGroup(sock, msg) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) return null;
  return sock.groupMetadata(jid);
}

function isAdmin(meta, msg) {
  const ids = [msg.key.participant, msg.key.participantAlt].filter(Boolean).map(digits);
  if (!ids.length) return false;
  return meta.participants.some(
    (p) =>
      p.admin &&
      [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
}

// Hanya owner atau admin grup yang boleh tagall/hidetag
async function adminGroup(ctx) {
  const { sock, msg, reply, isOwner } = ctx;
  let meta;
  try {
    meta = await getGroup(sock, msg);
  } catch (e) {
    await reply('Gagal mengambil data grup, coba lagi.');
    return null;
  }
  if (!meta) {
    await reply('Perintah ini hanya bisa dipakai di grup.');
    return null;
  }
  if (!isOwner && !isAdmin(meta, msg)) {
    await reply('Perintah ini khusus admin grup atau owner.');
    return null;
  }
  return meta;
}

function wib(ts) {
  const d = new Date(ts + 7 * 3600 * 1000); // WIB = UTC+7
  const p = (n) => String(n).padStart(2, '0');
  const hari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][d.getUTCDay()];
  const bulan = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ][d.getUTCMonth()];
  return {
    tanggal: `${hari}, ${d.getUTCDate()} ${bulan} ${d.getUTCFullYear()}`,
    jam: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`,
  };
}

// Kalkulator aman: hanya angka dan operator dasar yang diizinkan
function safeCalc(expr) {
  const s = String(expr).replace(/,/g, '.').replace(/x/gi, '*').replace(/\^/g, '**').trim();
  if (!s || s.length > 100 || !/^[0-9+\-*/().%\s]+$/.test(s)) return null;
  try {
    const v = Function('"use strict"; return (' + s + ');')();
    return typeof v === 'number' && isFinite(v) ? v : null;
  } catch (_) {
    return null;
  }
}

const commands = {
  // Mention semua anggota grup
  tagall: async (ctx) => {
    const meta = await adminGroup(ctx);
    if (!meta) return;
    const { sock, msg, args } = ctx;
    const note = args.join(' ').trim();
    const ids = meta.participants.map((p) => p.id);
    // Daftar @user disembunyikan di balik "Baca selengkapnya" (karakter tak terlihat memaksa WhatsApp melipat teks)
    const readMore = String.fromCharCode(8206).repeat(4001);
    const text =
      (note ? note + '\n\n' : '') +
      '*Panggilan untuk semua anggota* (' + ids.length + ')\n' +
      'Ketuk "Baca selengkapnya" untuk melihat daftar tag.' +
      readMore + '\n' +
      ids.map((id) => '@' + digits(id)).join('\n');
    return sock.sendMessage(msg.key.remoteJid, { text, mentions: ids }, { quoted: msg });
  },

  // Mention semua anggota tanpa menampilkan daftar nama
  hidetag: async (ctx) => {
    const meta = await adminGroup(ctx);
    if (!meta) return;
    const { sock, msg, args } = ctx;
    const text = args.join(' ').trim() || '.';
    return sock.sendMessage(
      msg.key.remoteJid,
      { text, mentions: meta.participants.map((p) => p.id) },
      { quoted: msg }
    );
  },

  infogrup: async ({ sock, msg }) => {
    const jid = msg.key.remoteJid;
    let meta;
    try {
      meta = await getGroup(sock, msg);
    } catch (e) {
      return sock.sendMessage(jid, { text: 'Gagal mengambil data grup, coba lagi.' }, { quoted: msg });
    }
    if (!meta) return sock.sendMessage(jid, { text: 'Perintah ini hanya bisa dipakai di grup.' }, { quoted: msg });

    const parts = meta.participants || [];
    const mentions = [];
    const tag = (id) => {
      if (!id) return '-';
      if (!mentions.includes(id)) mentions.push(id);
      return '@' + digits(id);
    };
    const tgl = (t) => {
      if (!t) return '-';
      const w = wib(Number(t) * 1000);
      return `${w.tanggal}, ${w.jam} WIB`;
    };
    const umur = (t) => {
      if (!t) return '';
      const hari = Math.floor((Date.now() - Number(t) * 1000) / 86400000);
      if (hari < 1) return ' (hari ini)';
      const th = Math.floor(hari / 365);
      const bl = Math.floor((hari % 365) / 30);
      const hr = (hari % 365) % 30;
      const seg = [];
      if (th) seg.push(`${th} tahun`);
      if (bl) seg.push(`${bl} bulan`);
      if (hr) seg.push(`${hr} hari`);
      return ` (${seg.join(' ')} lalu)`;
    };
    const onoff = (v) => (v ? 'Ya' : 'Tidak');

    // Owner = pembuat grup (superadmin); admin = admin biasa
    const owners = parts.filter((x) => x.admin === 'superadmin');
    const admins = parts.filter((x) => x.admin === 'admin');
    const ownerIds = owners.map((x) => x.id);
    if (!ownerIds.length && meta.owner) ownerIds.push(meta.owner);
    const total = parts.length;
    const biasa = total - owners.length - admins.length;

    // Bot sendiri: admin atau bukan
    let botAdmin = '-';
    try {
      const me = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
      const mine = parts.find((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).some((d) => me.includes(d)));
      botAdmin = mine ? (mine.admin ? 'Ya' : 'Tidak') : '-';
    } catch (_) {}

    // Permintaan bergabung (hanya bisa dilihat kalau bot admin)
    let pending = null;
    try {
      const req = await sock.groupRequestParticipantsList(jid);
      pending = Array.isArray(req) ? req.length : null;
    } catch (_) {}

    const L = [];
    L.push(`*INFO GRUP*`);
    L.push(`━━━━━━━━━━━━━━━`);
    L.push(`*Nama:* ${meta.subject || '-'}`);
    L.push(`*ID grup:* ${jid.split('@')[0]}`);
    if (meta.isCommunity) L.push(`*Jenis:* Komunitas`);
    else if (meta.isCommunityAnnounce) L.push(`*Jenis:* Grup pengumuman komunitas`);
    L.push(`*Dibuat:* ${tgl(meta.creation)}${umur(meta.creation)}`);
    if (meta.subjectOwner) L.push(`*Nama terakhir diubah oleh:* ${tag(meta.subjectOwner)}${meta.subjectTime ? ' pada ' + tgl(meta.subjectTime) : ''}`);
    L.push('');
    L.push(`*ANGGOTA*`);
    L.push(`Total: *${total}* orang`);
    L.push(`• Owner: ${owners.length || (meta.owner ? 1 : 0)}`);
    L.push(`• Admin: ${admins.length}`);
    L.push(`• Member biasa: ${biasa < 0 ? 0 : biasa}`);
    if (meta.size && meta.size !== total) L.push(`• Ukuran menurut WhatsApp: ${meta.size}`);
    if (pending !== null) L.push(`• Menunggu persetujuan masuk: ${pending}`);
    L.push('');
    L.push(`*OWNER (pembuat grup)*`);
    if (ownerIds.length) ownerIds.forEach((id, i) => L.push(`${i + 1}. ${tag(id)}`));
    else L.push('-');
    L.push('');
    L.push(`*ADMIN (${admins.length})*`);
    if (admins.length) admins.forEach((x, i) => L.push(`${i + 1}. ${tag(x.id)}`));
    else L.push('Tidak ada admin selain owner.');
    L.push('');
    L.push(`*PENGATURAN GRUP*`);
    L.push(`• Yang boleh kirim pesan: ${meta.announce ? 'Hanya admin' : 'Semua anggota'}`);
    L.push(`• Yang boleh ubah info grup: ${meta.restrict ? 'Hanya admin' : 'Semua anggota'}`);
    L.push(`• Yang boleh tambah anggota: ${meta.memberAddMode === false ? 'Hanya admin' : 'Semua anggota'}`);
    L.push(`• Persetujuan admin untuk masuk: ${onoff(meta.joinApprovalMode)}`);
    const eph = Number(meta.ephemeralDuration || 0);
    L.push(`• Pesan sementara: ${eph ? (eph >= 86400 ? Math.round(eph / 86400) + ' hari' : Math.round(eph / 3600) + ' jam') : 'Mati'}`);
    L.push(`• Bot jadi admin: ${botAdmin}`);
    L.push('');
    L.push(`*DESKRIPSI*`);
    L.push(meta.desc ? meta.desc : '(kosong)');
    if (meta.desc && meta.descOwner) L.push(`_Diubah oleh ${tag(meta.descOwner)}${meta.descTime ? ' pada ' + tgl(meta.descTime) : ''}_`);

    return sock.sendMessage(jid, { text: L.join('\n'), mentions }, { quoted: msg });
  },

  dadu: async ({ args, reply }) => {
    const sisi = Math.min(Math.max(parseInt(args[0], 10) || 6, 2), 1000);
    return reply(`Dadu ${sisi} sisi: *${1 + Math.floor(Math.random() * sisi)}*`);
  },

  // pilih apel | jeruk | mangga   (atau dipisah koma)
  pilih: async ({ args, reply, cfg }) => {
    const raw = args.join(' ');
    const opsi = raw.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
    if (opsi.length < 2) return reply(`Format: ${cfg.prefix}pilih opsi 1 | opsi 2 | opsi 3`);
    return reply(`Bot memilih: *${opsi[Math.floor(Math.random() * opsi.length)]}*`);
  },

  hitung: async ({ args, reply, cfg }) => {
    const expr = args.join(' ');
    if (!expr) return reply(`Format: ${cfg.prefix}hitung 12*(3+4)  (bisa + - * / % ^ dan kurung)`);
    const v = safeCalc(expr);
    if (v === null) return reply('Rumus tidak valid. Pakai angka dan + - * / % ^ ( ) saja.');
    return reply(`${expr} = *${Math.round(v * 1e10) / 1e10}*`);
  },

  jam: async ({ reply }) => {
    const t = wib(Date.now());
    return reply(`${t.tanggal}\nPukul ${t.jam} WIB`);
  },

  uptime: async ({ reply }) => {
    const s = Math.floor((Date.now() - START) / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return reply(`Bot sudah aktif selama ${h} jam ${m} menit ${s % 60} detik.`);
  },

  // ping lengkap (ms, memori, perangkat) ada di ping.js dan menggantikan ping sederhana di handler.js
  ...require('./ping').commands,
};

commands.tag = commands.tagall;
commands.everyone = commands.tagall;
commands.group = commands.infogrup;
commands.calc = commands.hitung;
commands.kalkulator = commands.hitung;
commands.roll = commands.dadu;

module.exports = { commands };
