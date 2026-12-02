// Keamanan & keseruan grup tahap 2 (murni JavaScript, aman untuk nodejs-mobile).
// KEAMANAN (admin/owner, kecuali !lapor & !votekick yang bisa dipakai semua anggota):
//   !panic [off]            tutup grup + nyalakan semua perlindungan sekaligus; "off" mengembalikan seperti semula
//   !auditgrup              periksa keamanan grup, beri skor + saran
//   !lapor (balas pesan)    laporkan pesan ke admin; 3 pelapor berbeda = pesan dihapus otomatis
//   !votekick @orang        anggota patungan suara untuk mengeluarkan orang (admin/owner/bot kebal)
//   !jebakan <kata>|off     kata jebakan: siapa pun (non-admin) yang mengetiknya dikeluarkan (penjaring bot/spammer)
//   !percobaan <menit>|off  anggota baru belum boleh kirim link/media/kontak selama N menit
// FUN: !spy (mata-mata), !kabinet, !tilang, !kursipanas
// Pengaturan per grup disimpan di settings.json -> groups[jid].plus
const crypto = require('crypto');
const settings = require('./settings');
const group = require('./group');
const security = require('./security');
const protect = require('./protect');
const persist = require('./persist');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const rnd = (n) => crypto.randomInt(n);
const pick = (a) => a[rnd(a.length)];
const shuffle = (a) => {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const senderIds = (msg) =>
  [msg.key.participant, msg.key.participantAlt, msg.key.participantPn, msg.key.senderPn].filter(Boolean).map(digits).filter(Boolean);
const dmJid = (msg) => {
  const k = msg.key;
  return [k.participantPn, k.participantAlt, k.participant].find((j) => j && String(j).endsWith('@s.whatsapp.net')) || k.participant;
};
const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const say = (jid, content) => persist.say(jid, content).catch(() => null);
const addCoins = (jid, n) => {
  try {
    return require('./grupseru6').coins.addCoins(jid, n);
  } catch (_) {
    return 0;
  }
};

const getP = (jid) => (group.getG(jid).plus) || {};
const setP = (jid, patch) => group.setG(jid, { plus: { ...getP(jid), ...patch } });

// ---------- target dari tag / balasan ----------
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
function quotedOf(msg) {
  const m = msg.message || {};
  for (const k of Object.keys(m)) {
    const ci = m[k] && typeof m[k] === 'object' ? m[k].contextInfo : null;
    if (ci && ci.stanzaId) return { id: ci.stanzaId, participant: ci.participant, ci };
  }
  return null;
}

// ---------- info grup ----------
async function metaOf(sock, jid) {
  try {
    return await security.getMeta(sock, jid);
  } catch (_) {
    return null;
  }
}
const idsOfP = (p) => [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).filter(Boolean);
function botIsAdmin(sock, meta) {
  const me = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
  return !!meta && meta.participants.some((p) => p.admin && idsOfP(p).some((d) => me.includes(d)));
}
async function isAdminOrOwner(ctx) {
  if (ctx.isOwner) return true;
  const meta = await metaOf(ctx.sock, ctx.msg.key.remoteJid);
  return !!meta && security.isAdminIds(meta, senderIds(ctx.msg));
}
async function needAdmin(ctx) {
  if (!isGroup(ctx.msg)) {
    await ctx.reply('Perintah ini hanya untuk di dalam grup.');
    return false;
  }
  if (await isAdminOrOwner(ctx)) return true;
  await ctx.reply('Perintah ini khusus admin grup atau owner.');
  return false;
}
async function isImmune(sock, jid, targetJid, meta) {
  if (await protect.isProtected(sock, jid, targetJid)) return true;
  return !!meta && security.isAdminIds(meta, [digits(targetJid)]);
}
const tagOf = (j) => '@' + digits(j);

// =====================================================================================================
// KEAMANAN
// =====================================================================================================

// ---------- !panic ----------
const panic = async (ctx) => {
  const { sock, msg, args, reply, cfg } = ctx;
  if (!(await needAdmin(ctx))) return;
  const jid = msg.key.remoteJid;
  const g = group.getG(jid);
  const p = getP(jid);
  const off = /^(off|stop|batal|selesai)$/i.test(args[0] || '');
  const meta = await metaOf(sock, jid);
  if (off) {
    if (!p.panic) return reply('Mode panic sedang tidak aktif.');
    group.setG(jid, { sec: p.panic.sec || {}, antilink: !!p.panic.antilink });
    setP(jid, { panic: null });
    let opened = true;
    try {
      await sock.groupSettingUpdate(jid, 'not_announcement');
    } catch (_) {
      opened = false;
    }
    return reply(`✅ Mode panic selesai. Pengaturan keamanan dikembalikan seperti semula.${opened ? '\nGrup dibuka kembali.' : `\n⚠️ Grup belum bisa dibuka otomatis (bot bukan admin?). Buka manual atau ${cfg.prefix}bukagrup`}`);
  }
  if (p.panic) return reply(`Mode panic sudah aktif. Akhiri dengan ${cfg.prefix}panic off`);
  const prev = { sec: { ...(g.sec || {}) }, antilink: !!g.antilink };
  const sec = { ...(g.sec || {}) };
  for (const k of Object.keys(security.FEATURES)) if (k !== 'link' && !security.OPT_IN.has(k)) sec[k] = true;
  group.setG(jid, { sec, antilink: true });
  setP(jid, { panic: prev });
  let closed = true;
  try {
    await sock.groupSettingUpdate(jid, 'announcement');
  } catch (_) {
    closed = false;
  }
  return reply(
    `🚨 *MODE PANIC AKTIF*\n• Semua perlindungan keamanan dinyalakan (${Object.keys(sec).filter((k) => sec[k]).length} lapisan + anti-link)\n` +
      `• ${closed ? 'Grup ditutup: hanya admin yang bisa kirim pesan' : '⚠️ Grup belum bisa ditutup (jadikan bot admin dulu)'}\n\nSelesai? ketik ${cfg.prefix}panic off`
  );
};

// ---------- !auditgrup ----------
const CORE = ['link', 'katakasar', 'flood', 'repeat', 'mention', 'judol', 'virtex', 'antibug', 'apk', 'phishing', 'promosi', 'captcha', 'antiraid'];
const auditgrup = async (ctx) => {
  const { sock, msg, reply, cfg } = ctx;
  if (!(await needAdmin(ctx))) return;
  const jid = msg.key.remoteJid;
  const meta = await metaOf(sock, jid);
  if (!meta) return reply('Gagal membaca data grup, coba lagi.');
  const g = group.getG(jid);
  const sec = g.sec || {};
  const on = (k) => (k === 'link' ? !!g.antilink : !!sec[k]);
  const p = getP(jid);
  const admins = meta.participants.filter((x) => x.admin).length;
  const total = meta.participants.length;
  let score = 0;
  const good = [];
  const bad = [];
  const botAdmin = botIsAdmin(sock, meta);
  if (botAdmin) { score += 15; good.push('Bot jadi admin (bisa menegakkan aturan)'); } else bad.push('Bot BUKAN admin, semua perlindungan tidak bisa menghapus/mengeluarkan');
  const onCore = CORE.filter(on);
  score += Math.round((onCore.length / CORE.length) * 55);
  if (onCore.length === CORE.length) good.push('Semua perlindungan inti menyala');
  else bad.push(`Perlindungan mati: ${CORE.filter((k) => !on(k)).join(', ')}`);
  if (admins >= 2 && admins <= Math.max(5, Math.ceil(total * 0.1))) { score += 10; good.push(`Jumlah admin wajar (${admins} dari ${total})`); }
  else if (admins < 2) bad.push('Hanya 1 admin: kalau dia off, grup tanpa pengawas');
  else bad.push(`Admin terlalu banyak (${admins} dari ${total}), makin besar risiko akun admin dibajak`);
  if (meta.restrict) { score += 5; good.push('Info grup hanya bisa diubah admin'); } else bad.push(`Info grup bisa diubah semua anggota (kunciinfo: ${cfg.prefix}kunciinfo on)`);
  if (meta.joinApprovalMode) { score += 10; good.push('Persetujuan admin untuk anggota baru menyala'); } else bad.push(`Anggota baru bisa masuk tanpa persetujuan (opsional: ${cfg.prefix}approval on)`);
  if (g.welcome) { score += 5; good.push('Pesan sambutan aktif'); }
  if (p.probation) { score += 5; good.push(`Masa percobaan anggota baru ${p.probation} menit`); }
  else bad.push(`Belum ada masa percobaan anggota baru (${cfg.prefix}percobaan 10)`);
  score = Math.min(100, score);
  const grade = score >= 85 ? '🟢 Sangat aman' : score >= 65 ? '🟡 Cukup aman' : score >= 40 ? '🟠 Rawan' : '🔴 Berbahaya';
  return reply(
    `🛡️ *AUDIT KEAMANAN: ${meta.subject}*\nSkor: *${score}/100* — ${grade}\n\n` +
      (good.length ? '✅ *Sudah bagus*\n' + good.map((x) => '• ' + x).join('\n') + '\n\n' : '') +
      (bad.length ? '⚠️ *Perlu diperbaiki*\n' + bad.map((x) => '• ' + x).join('\n') + '\n\n' : '') +
      `Cara cepat: ${cfg.prefix}keamanan semua on  •  Darurat: ${cfg.prefix}panic`
  );
};

// ---------- !lapor ----------
const reports = new Map(); // `${jid}|${msgId}` -> { by:Set, target, t, alerted }
const REPORT_NEED = 3;
const lapor = async (ctx) => {
  const { sock, msg, reply } = ctx;
  if (!isGroup(ctx.msg)) return reply('Laporan hanya di dalam grup.');
  const q = quotedOf(msg);
  if (!q || !q.participant) return reply('Balas (reply) pesan yang mau kamu laporkan dengan !lapor');
  const jid = msg.key.remoteJid;
  const meta = await metaOf(sock, jid);
  if (!meta) return reply('Gagal membaca data grup.');
  if (await isImmune(sock, jid, q.participant, meta)) return reply('Pesan admin/owner/bot tidak bisa dilaporkan lewat sini. Hubungi admin langsung.');
  const me = digits(senderJid(msg));
  if (senderIds(msg).includes(digits(q.participant))) return reply('Tidak bisa melaporkan pesan sendiri.');
  const key = `${jid}|${q.id}`;
  let r = reports.get(key);
  if (!r) {
    r = { by: new Set(), t: Date.now(), alerted: false };
    reports.set(key, r);
  }
  if ([...r.by].some((d) => senderIds(msg).includes(d))) return reply('Kamu sudah melaporkan pesan ini.');
  r.by.add(me);
  later(() => reports.delete(key), 3600000);
  const meIds = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
  const admins = meta.participants.filter((x) => x.admin && !idsOfP(x).some((d) => meIds.includes(d))).slice(0, 10).map((x) => x.id);
  if (!r.alerted) {
    r.alerted = true;
    await sock.sendMessage(
      jid,
      { text: `🚨 *LAPORAN PESAN*\nPesan dari ${tagOf(q.participant)} dilaporkan oleh ${tagOf(senderJid(msg))}.\nAdmin: ${admins.map(tagOf).join(' ')}\n(${REPORT_NEED} pelapor berbeda = pesan dihapus otomatis)`, mentions: [q.participant, senderJid(msg), ...admins] },
      { quoted: { key: { remoteJid: jid, id: q.id, participant: q.participant }, message: q.ci.quotedMessage || { conversation: '' } } }
    );
  }
  if (r.by.size >= REPORT_NEED) {
    reports.delete(key);
    try {
      await sock.sendMessage(jid, { delete: { remoteJid: jid, fromMe: false, id: q.id, participant: q.participant } });
      return reply(`🗑️ Pesan dihapus setelah ${REPORT_NEED} laporan. Admin tetap bisa menindak ${tagOf(q.participant)}.`);
    } catch (_) {
      return reply('Sudah 3 laporan, tapi bot gagal menghapus (bot harus admin).');
    }
  }
  return reply(`✅ Laporanmu tercatat (${r.by.size}/${REPORT_NEED}).`);
};

// ---------- !votekick ----------
const votes = new Map(); // `${jid}|${targetDigits}` -> { by:Set, t, jid }
const VK_TTL = 10 * 60 * 1000;
const vkNeed = (jid) => Math.min(20, Math.max(3, parseInt(getP(jid).votekick, 10) || 5));
const votekick = async (ctx) => {
  const { sock, msg, args, reply, cfg } = ctx;
  if (!isGroup(msg)) return reply('Votekick hanya di dalam grup.');
  const jid = msg.key.remoteJid;
  if (/^set$/i.test(args[0] || '')) {
    if (!(await needAdmin(ctx))) return;
    const n = parseInt(args[1], 10);
    if (!n || n < 3 || n > 20) return reply(`Format: ${cfg.prefix}votekick set <3-20> (jumlah suara agar orang dikeluarkan)`);
    setP(jid, { votekick: n });
    return reply(`✅ Votekick butuh ${n} suara.`);
  }
  if (/^(off|mati)$/i.test(args[0] || '')) {
    if (!(await needAdmin(ctx))) return;
    setP(jid, { votekickOff: true });
    return reply('🔇 Votekick dimatikan di grup ini. Nyalakan: ' + cfg.prefix + 'votekick on');
  }
  if (/^(on|aktif)$/i.test(args[0] || '')) {
    if (!(await needAdmin(ctx))) return;
    setP(jid, { votekickOff: false });
    return reply('✅ Votekick aktif.');
  }
  if (getP(jid).votekickOff) return reply('Votekick dimatikan admin di grup ini.');
  const t = targetOf(msg);
  if (!t) return reply(`🗳️ Format: ${cfg.prefix}votekick @orang (atau balas pesannya)\nButuh ${vkNeed(jid)} suara berbeda dalam 10 menit. Admin, owner, dan bot kebal.`);
  const meta = await metaOf(sock, jid);
  if (!meta) return reply('Gagal membaca data grup.');
  if (!botIsAdmin(sock, meta)) return reply('Bot harus jadi admin dulu supaya bisa mengeluarkan orang.');
  if (await isImmune(sock, jid, t, meta)) return reply('Admin, owner, dan bot tidak bisa di-votekick.');
  if (senderIds(msg).includes(digits(t))) return reply('Tidak bisa memvote diri sendiri 😄');
  const key = `${jid}|${digits(t)}`;
  let v = votes.get(key);
  if (v && Date.now() - v.t > VK_TTL) v = null;
  if (!v) {
    v = { by: new Set(), t: Date.now() };
    votes.set(key, v);
  }
  const me = digits(senderJid(msg));
  if ([...v.by].some((d) => senderIds(msg).includes(d))) return reply('Kamu sudah memberi suara.');
  v.by.add(me);
  const need = vkNeed(jid);
  if (v.by.size >= need) {
    votes.delete(key);
    try {
      await sock.groupParticipantsUpdate(jid, [t], 'remove');
      return send(sock, msg, `🥾 ${tagOf(t)} dikeluarkan berdasarkan hasil votekick (${need} suara).`, [t]);
    } catch (_) {
      return reply('Suara cukup, tapi bot gagal mengeluarkan (pastikan bot admin).');
    }
  }
  return send(sock, msg, `🗳️ Suara untuk mengeluarkan ${tagOf(t)}: *${v.by.size}/${need}*\nSetuju? ketik ${cfg.prefix}votekick @${digits(t)} juga. (berlaku 10 menit)`, [t]);
};

// ---------- !jebakan ----------
const normWord = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const jebakan = async (ctx) => {
  const { msg, args, reply, cfg } = ctx;
  if (!(await needAdmin(ctx))) return;
  const jid = msg.key.remoteJid;
  const a = (args[0] || '').toLowerCase();
  if (!a || a === 'status') {
    const w = getP(jid).honeypot;
    return reply(`🪤 Kata jebakan: ${w ? `*${w}* (aktif)` : 'belum diatur'}\nAtur: ${cfg.prefix}jebakan <satu kata unik>\nMatikan: ${cfg.prefix}jebakan off\n\nSiapa pun non-admin yang mengetik kata itu akan dihapus pesannya dan dikeluarkan. Cocok untuk menjaring bot/spammer. Pilih kata yang tidak mungkin dipakai orang normal.`);
  }
  if (a === 'off' || a === 'mati') {
    setP(jid, { honeypot: null });
    return reply('🪤 Kata jebakan dimatikan.');
  }
  const w = normWord(a);
  if (w.length < 5) return reply('Kata jebakan minimal 5 huruf/angka supaya tidak kena orang biasa.');
  setP(jid, { honeypot: w });
  return reply(`🪤 Kata jebakan aktif: *${w}*\nKata ini jangan disebut ke anggota. Pastikan bot admin.`);
};

// ---------- !percobaan ----------
const percobaan = async (ctx) => {
  const { msg, args, reply, cfg } = ctx;
  if (!(await needAdmin(ctx))) return;
  const jid = msg.key.remoteJid;
  const a = (args[0] || '').toLowerCase();
  if (!a) {
    const m = getP(jid).probation;
    return reply(`⏳ Masa percobaan anggota baru: ${m ? `*${m} menit*` : 'mati'}\nAtur: ${cfg.prefix}percobaan <1-1440 menit>  •  Matikan: ${cfg.prefix}percobaan off\n\nSelama masa percobaan anggota baru hanya boleh kirim teks biasa: link, foto, video, dokumen, audio, dan kontak otomatis dihapus.`);
  }
  if (a === 'off' || a === 'mati') {
    setP(jid, { probation: 0 });
    return reply('⏳ Masa percobaan dimatikan.');
  }
  const n = parseInt(a, 10);
  if (!n || n < 1 || n > 1440) return reply('Isi 1 sampai 1440 menit.');
  setP(jid, { probation: n });
  return reply(`⏳ Anggota baru wajib masa percobaan *${n} menit* (hanya teks biasa). Berlaku untuk yang masuk mulai sekarang.`);
};

// ---------- penjaga pesan (dipanggil index.js) ----------
const LINK_RE = /(https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/)\S+/i;
const noticeAt = new Map();
async function guard(sock, msg, cfg) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us') || msg.key.fromMe || !msg.message) return false;
  const p = getP(jid);
  if (!p.honeypot && !(p.probation > 0 && p.joined)) return false;
  if (security.ownerOf(msg, cfg)) return false;
  const ids = senderIds(msg);
  const pjid = msg.key.participant;
  if (!pjid) return false;
  const m = security.inner(msg.message);
  const text = security.textOf(m) || '';

  if (p.honeypot && (' ' + text.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ').includes(' ' + p.honeypot + ' ')) {
    const meta = await metaOf(sock, jid);
    if (meta && !(await isImmune(sock, jid, pjid, meta))) {
      await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
      await sock.groupParticipantsUpdate(jid, [pjid], 'remove').catch(() => {});
      await sock.sendMessage(jid, { text: `🪤 ${tagOf(pjid)} mengetik kata jebakan dan dikeluarkan.`, mentions: [pjid] }).catch(() => {});
      return true;
    }
  }

  if (p.probation > 0 && p.joined) {
    const win = p.probation * 60000;
    const now = Date.now();
    const hit = Object.entries(p.joined).find(([d, t]) => ids.includes(d) && now - t < win);
    if (hit) {
      const isMedia = !!(m.imageMessage || m.videoMessage || m.audioMessage || m.documentMessage || m.contactMessage || m.contactsArrayMessage || m.locationMessage || m.liveLocationMessage);
      if (isMedia || LINK_RE.test(text)) {
        await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
        const k = jid + '|' + hit[0];
        if (now - (noticeAt.get(k) || 0) > 60000) {
          noticeAt.set(k, now);
          const left = Math.ceil((win - (now - hit[1])) / 60000);
          await sock.sendMessage(jid, { text: `⏳ ${tagOf(pjid)} masih masa percobaan anggota baru (${left} menit lagi). Belum boleh kirim link/media/kontak.`, mentions: [pjid] }).catch(() => {});
        }
        return true;
      }
    }
  }
  return false;
}

// Catat waktu masuk anggota baru (dipanggil dari event group-participants.update)
async function onParticipants(sock, ev) {
  if (!ev || ev.action !== 'add') return;
  const jid = ev.id;
  const p = getP(jid);
  if (!(p.probation > 0)) return;
  const joined = { ...(p.joined || {}) };
  const now = Date.now();
  for (const [d, t] of Object.entries(joined)) if (now - t > 1440 * 60000) delete joined[d];
  let meta = null;
  try {
    meta = await sock.groupMetadata(jid);
  } catch (_) {}
  for (const x of ev.participants || []) {
    const j = typeof x === 'string' ? x : x.id || x.phoneNumber;
    const all = new Set([digits(j)]);
    if (x && typeof x === 'object') [x.id, x.lid, x.phoneNumber].filter(Boolean).forEach((v) => all.add(digits(v)));
    const found = meta && meta.participants.find((q) => idsOfP(q).some((d) => all.has(d)));
    if (found) idsOfP(found).forEach((d) => all.add(d));
    for (const d of all) if (d) joined[d] = now;
  }
  setP(jid, { joined });
}

// =====================================================================================================
// FUN
// =====================================================================================================

// ---------- !spy ----------
const SPY_PLACES = [
  'Bandara', 'Rumah Sakit', 'Pasar Tradisional', 'Bioskop', 'Sekolah', 'Pantai', 'Masjid', 'Stasiun Kereta', 'Warung Kopi', 'Kebun Binatang',
  'Mall', 'Kantor Polisi', 'Perpustakaan', 'Kolam Renang', 'Salon', 'Bengkel Motor', 'Pom Bensin', 'Gunung', 'Konser Musik', 'Pesta Pernikahan',
  'Kapal Pesiar', 'Restoran Padang', 'Warnet', 'Studio Foto', 'Toko Buku', 'Lapangan Bola', 'Kampus', 'Hotel', 'Supermarket', 'Rumah Hantu',
];
const spyGames = new Map(); // jid -> game
const SPY_TIME = 8 * 60 * 1000;

function spyEnd(jid, g, text, mentions) {
  clearTimeout(g.timer);
  if (spyGames.get(jid) === g) spyGames.delete(jid);
  return say(jid, { text, mentions });
}
async function spyReveal(jid, g, civWin, why) {
  const spy = g.players.get(g.spy);
  const winners = [...g.players.values()].filter((x) => (x.id === g.spy) !== civWin);
  winners.forEach((x) => addCoins(x.jid, 20));
  return spyEnd(
    jid,
    g,
    `🕵️ *PERMAINAN SELESAI* — ${why}\nMata-matanya: *${tagOf(spy.jid)}*\nLokasi rahasia: *${g.place}*\n\n🏆 ${civWin ? 'Warga' : 'Mata-mata'} menang! +20 🪙 untuk: ${winners.map((x) => tagOf(x.jid)).join(' ')}`,
    [spy.jid, ...winners.map((x) => x.jid)]
  );
}
const spy = async (ctx) => {
  const { sock, msg, args, reply, cfg } = ctx;
  if (!isGroup(msg)) return reply('Game mata-mata dimainkan di grup (minimal 3 orang).');
  const p = cfg.prefix;
  const jid = msg.key.remoteJid;
  const me = digits(senderJid(msg));
  const a = (args[0] || '').toLowerCase();
  let g = spyGames.get(jid);
  const mine = (gg) => senderIds(msg).find((d) => gg.players.has(d));

  if (!g) {
    if (a && a !== 'mulaiin') return reply(`Belum ada permainan. Buat lobi dulu: ${p}spy`);
    g = { phase: 'lobby', owner: me, players: new Map(), t: Date.now() };
    g.players.set(me, { id: me, jid: senderJid(msg), dm: dmJid(msg) });
    spyGames.set(jid, g);
    g.timer = later(() => spyGames.get(jid) === g && g.phase === 'lobby' && (spyGames.delete(jid), say(jid, { text: '🕵️ Lobi mata-mata dibatalkan (tidak ada yang memulai).' })), 10 * 60 * 1000);
    return send(sock, msg, `🕵️ *SIAPA MATA-MATANYA?*\nSemua pemain dapat LOKASI RAHASIA lewat chat pribadi bot, kecuali 1 orang: si mata-mata. Bergantian bertanya tentang lokasi tanpa menyebutnya langsung; warga mencari yang tidak tahu, mata-mata menyamar.\n\n` +
      `• Gabung: ${p}spy join  • Mulai (min 3): ${p}spy mulai\n⚠️ Semua pemain harus pernah chat pribadi ke bot dulu supaya bot bisa mengirim lokasi.\n\nPemain: ${tagOf(senderJid(msg))}`, [senderJid(msg)]);
  }

  if (a === 'stop' || a === 'batal') {
    const isAdm = await isAdminOrOwner(ctx);
    if (g.owner !== me && !isAdm) return reply('Hanya pembuat lobi atau admin yang bisa menghentikan.');
    clearTimeout(g.timer);
    spyGames.delete(jid);
    return reply('🕵️ Permainan dihentikan.' + (g.phase === 'play' ? ` Mata-matanya: ${tagOf(g.players.get(g.spy).jid)}, lokasi: ${g.place}.` : ''));
  }

  if (g.phase === 'lobby') {
    if (a === 'join' || a === 'ikut') {
      if (mine(g)) return reply('Kamu sudah ada di lobi.');
      if (g.players.size >= 12) return reply('Lobi penuh (maks 12).');
      g.players.set(me, { id: me, jid: senderJid(msg), dm: dmJid(msg) });
      return send(sock, msg, `✅ ${tagOf(senderJid(msg))} bergabung. Pemain (${g.players.size}): ${[...g.players.values()].map((x) => tagOf(x.jid)).join(' ')}`, [...g.players.values()].map((x) => x.jid));
    }
    if (a === 'keluar') {
      const k = mine(g);
      if (!k) return reply('Kamu tidak ada di lobi.');
      g.players.delete(k);
      return reply('Kamu keluar dari lobi.');
    }
    if (a === 'mulai' || a === 'start') {
      if (g.owner !== me && !(await isAdminOrOwner(ctx))) return reply('Hanya pembuat lobi atau admin yang bisa memulai.');
      if (g.players.size < 3) return reply('Minimal 3 pemain.');
      const list = [...g.players.values()];
      const place = pick(SPY_PLACES);
      const spyP = pick(list);
      const failed = [];
      for (const x of list) {
        const text = x.id === spyP.id
          ? '🕵️ *KAMU MATA-MATA!*\nKamu tidak tahu lokasinya. Dengarkan pertanyaan/jawaban lain, menyamarlah, lalu tebak lokasinya dengan `' + p + 'spy tebak <lokasi>` di grup (benar = menang, salah = kalah).'
          : `📍 Lokasi rahasia: *${place}*\nJangan sebut langsung! Tanyakan hal yang hanya orang di sana tahu, dan cari siapa yang tidak tahu.`;
        const r = await say(x.dm, { text });
        if (!r) failed.push(x);
      }
      if (failed.length) {
        return send(sock, msg, `⚠️ Gagal mengirim lokasi ke: ${failed.map((x) => tagOf(x.jid)).join(' ')}\nSuruh mereka chat pribadi ke bot dulu (ketik apa saja), lalu ${p}spy mulai lagi.`, failed.map((x) => x.jid));
      }
      g.phase = 'play';
      g.place = place;
      g.spy = spyP.id;
      g.votes = new Map();
      clearTimeout(g.timer);
      g.timer = later(() => spyGames.get(jid) === g && spyEnd(jid, g, `⌛ Waktu habis! Mata-matanya tidak ketahuan. *${tagOf(spyP.jid)}* menang, lokasi: *${place}*.`, [spyP.jid]).then(() => addCoins(spyP.jid, 20)), SPY_TIME);
      return send(sock, msg, `🕵️ *MULAI!* Lokasi sudah dikirim lewat chat pribadi.\nPemain (${list.length}): ${list.map((x) => tagOf(x.jid)).join(' ')}\n\nBergiliran tanya-jawab (~${SPY_TIME / 60000} menit). Curiga siapa? ${p}spy tuduh @orang (suara terbanyak > separuh = diadili)\nMata-mata menebak: ${p}spy tebak <lokasi>`, list.map((x) => x.jid));
    }
    return reply(`Lobi: ${[...g.players.values()].map((x) => tagOf(x.jid)).join(' ')}\n${p}spy join • ${p}spy mulai • ${p}spy stop`);
  }

  // fase main
  const k = mine(g);
  if (!k) return reply('Kamu bukan pemain di permainan ini.');
  if (a === 'tebak') {
    if (k !== g.spy) return reply('Hanya mata-mata yang boleh menebak lokasi.');
    const guess = args.slice(1).join(' ').toLowerCase().trim();
    if (!guess) return reply(`Format: ${p}spy tebak <lokasi>`);
    const ok = guess === g.place.toLowerCase() || (guess.length >= 4 && g.place.toLowerCase().includes(guess));
    return spyReveal(jid, g, !ok, ok ? `mata-mata menebak lokasi dengan benar (${g.place})` : `tebakan mata-mata salah ("${guess}")`);
  }
  if (a === 'tuduh') {
    const t = targetOf(msg);
    if (!t) return reply(`Format: ${p}spy tuduh @orang`);
    const tp = [...g.players.values()].find((x) => digits(x.jid) === digits(t) || x.id === digits(t));
    const tid = tp && tp.id;
    if (!tid) return reply('Orang itu bukan pemain.');
    g.votes.set(k, tid);
    const tally = new Map();
    for (const v of g.votes.values()) tally.set(v, (tally.get(v) || 0) + 1);
    const need = Math.floor(g.players.size / 2) + 1;
    const top = [...tally.entries()].sort((x, y) => y[1] - x[1])[0];
    if (top[1] >= need) return spyReveal(jid, g, top[0] === g.spy, `${tagOf(g.players.get(top[0]).jid)} dituduh oleh mayoritas`);
    return send(sock, msg, `🗳️ Suara: ${[...tally.entries()].map(([d, n]) => `${tagOf(g.players.get(d).jid)} ${n}`).join(', ')}\nButuh ${need} suara untuk mengadili.`, [...tally.keys()].map((d) => g.players.get(d).jid));
  }
  return reply(`🕵️ Permainan berjalan. ${p}spy tuduh @orang  •  ${p}spy tebak <lokasi> (khusus mata-mata)  •  ${p}spy stop`);
};

// ---------- !kabinet ----------
const POSTS = [
  'Presiden Grup', 'Wakil Presiden (suka ikut-ikutan)', 'Menteri Urusan Gorengan', 'Menteri Keterlambatan Nasional', 'Menteri Keuangan (Tukang Patungan)',
  'Menteri Pertahanan Wi-Fi', 'Jaksa Agung Gosip', 'Menteri Pariwisata Nongkrong', 'Menteri Kesehatan (Urusan Mager)', 'Kepala Staf Spam Stiker',
  'Duta Besar Typo', 'Menteri Sembako Camilan', 'Kapolri Anti Spoiler', 'Menteri Pendidikan (Contekan)', 'Panglima Baper', 'Menteri Luar Negeri (Pura-pura Sibuk)',
];
const kabinet = async (ctx) => {
  const { sock, msg, reply } = ctx;
  if (!isGroup(msg)) return reply('Kabinet dibentuk di grup.');
  const meta = await metaOf(sock, msg.key.remoteJid);
  if (!meta) return reply('Gagal membaca data grup.');
  const me = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
  const pool = meta.participants.filter((x) => !idsOfP(x).some((d) => me.includes(d)));
  if (pool.length < 3) return reply('Anggota terlalu sedikit untuk membentuk kabinet.');
  const members = shuffle(pool).slice(0, Math.min(POSTS.length, pool.length));
  const posts = POSTS.slice(0, members.length);
  const jids = members.map((x) => x.id);
  return send(sock, msg, `🏛️ *KABINET ${String(meta.subject || 'GRUP').toUpperCase()}*\n_Dilantik hari ini, tidak bisa diganggu gugat (kecuali dikocok ulang)._\n\n` + members.map((x, i) => `${i + 1}. *${posts[i]}*\n   ${tagOf(x.id)}`).join('\n') + '\n\nSelamat bekerja, jangan korupsi gorengan! 🎉', jids);
};

// ---------- !tilang ----------
const PELANGGARAN = [
  ['Mengetik "oke" tanpa titik, padahal lagi marah', 'Pasal 1 Ayat Baper'], ['Read doang tanpa balas (kelas Seen-zoner)', 'Pasal 17 Ayat Gantung'],
  ['Mengirim stiker 14 kali berturut-turut', 'Pasal 8 Ayat Spam'], ['Online jam 3 pagi tapi bilang "udah tidur"', 'Pasal 3 Ayat Begadang'],
  ['Janji "5 menit lagi sampai" padahal belum mandi', 'Pasal 5 Ayat Ngaret'], ['Membalas chat penting dengan "wkwk"', 'Pasal 12 Ayat Cuek'],
  ['Mengganti foto profil tanpa laporan ke grup', 'Pasal 9 Ayat Kepo'], ['Berbicara "gass" tapi tidak pernah berangkat', 'Pasal 21 Ayat PHP'],
  ['Mencuri start voice note 5 menit', 'Pasal 4 Ayat Kuota'], ['Meminjam charger lalu membawa pulang', 'Pasal 2 Ayat Baterai'],
  ['Membocorkan spoiler film di grup', 'Pasal 30 Ayat Sakit Hati'], ['Mengaku "mau diet" sambil pesan gofood 3 porsi', 'Pasal 7 Ayat Kolesterol'],
];
const tilang = async (ctx) => {
  const { sock, msg, reply } = ctx;
  const t = targetOf(msg) || senderJid(msg);
  const [what, pasal] = pick(PELANGGARAN);
  const denda = (rnd(95) + 5) * 1000;
  const no = 'TL-' + String(rnd(1e6)).padStart(6, '0');
  const bayar = pick(['traktir es teh sebungkus', 'traktir bakso satu mangkuk', 'bayar parkir seminggu', 'jadi tukang foto 1 hari', 'nyuci piring di kumpul berikutnya', 'jadi pengisi kuota grup']);
  return send(
    sock, msg,
    `🚔 *SURAT TILANG*\nNo: ${no}\nPelanggar: ${tagOf(t)}\nPelanggaran: ${what}\nDasar hukum: ${pasal}\nDenda: Rp${denda.toLocaleString('id-ID')} _(atau ${bayar})_\nPetugas: ${tagOf(senderJid(msg))}\n\n_Dokumen bercanda, bukan tilang sungguhan._ 😆`,
    [t, senderJid(msg)]
  );
};

// ---------- !kursipanas ----------
const HOT_Q = [
  'Chat siapa yang terakhir kamu stalking?', 'Kebohongan terbesar yang pernah kamu bilang ke orang tua?', 'Siapa di grup ini yang paling bikin kamu kesal tapi tidak berani bilang?',
  'Kebiasaan aneh yang kamu lakukan sendirian?', 'Pernah suka sama teman sendiri? Kalau ya, siapa inisialnya?', 'Aplikasi yang paling malu kalau riwayatnya dibuka orang?',
  'Hal paling memalukan yang pernah terjadi di depan umum?', 'Berapa lama paling lama kamu tidak mandi?', 'Kalau harus hapus satu orang dari grup ini, siapa?',
  'Mantan yang mana yang masih kamu pikirin?', 'Barang apa yang kamu pinjam dan belum dikembalikan sampai sekarang?', 'Apa chat yang paling kamu sesali kirim?',
  'Siapa orang yang paling sering kamu bicarakan di belakang (dengan sayang)?', 'Skill apa yang kamu pura-pura punya?', 'Mimpi teraneh yang pernah kamu alami?',
  'Pernah nangis gara-gara apa yang paling sepele?', 'Lagu apa yang kamu putar kalau lagi galau?', 'Pernah pura-pura sakit supaya tidak masuk? Alasannya?',
];
const kursipanas = async (ctx) => {
  const { sock, msg, reply } = ctx;
  if (!isGroup(msg)) return reply('Kursi panas dimainkan di grup.');
  let t = targetOf(msg);
  if (!t) {
    const meta = await metaOf(sock, msg.key.remoteJid);
    if (!meta) return reply('Gagal membaca data grup.');
    const me = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
    const pool = meta.participants.filter((x) => !idsOfP(x).some((d) => me.includes(d)));
    if (!pool.length) return reply('Tidak ada anggota.');
    t = pick(pool).id;
  }
  return send(sock, msg, `🔥🪑 *KURSI PANAS*\n${tagOf(t)}, kamu terpilih!\n\n❓ ${pick(HOT_Q)}\n\nJawab jujur di grup. Yang menolak kena tilang! 🚔 (${ctx.cfg.prefix}tilang @dia)`, [t]);
};

const commands = { panic, auditgrup, lapor, votekick, jebakan, percobaan, spy, kabinet, tilang, kursipanas };
commands.matamata = spy;
commands.cekkeamanan = auditgrup;

const GAMES = new Set(['spy', 'matamata', 'kursipanas']);
module.exports = { commands, guard, onParticipants, GAMES };
