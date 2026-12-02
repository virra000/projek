// .antistroll on/off - hapus otomatis STIKER BERSUARA yang suaranya terlalu keras (owner / bot saja yang boleh mengatur).
//
// Dibuat untuk melawan penyalahgunaan !stikeraudio: stiker bersuara yang kalau diputar mengeluarkan suara
// sangat besar dan mengganggu seisi grup. Saat .antistroll on, tiap stiker bersuara yang masuk ke grup:
//   1. suaranya diunduh lalu diukur oleh aplikasi Android (StickerConverter.kt, tipe "loudness"),
//   2. kalau terlalu keras (di atas batas dB, atau terpotong/clipping) pesannya LANGSUNG dihapus,
//   3. pengirim diberi peringatan 1/4 ... 4/4, dan pelanggaran ke-5 (lebih dari 4) = dikeluarkan dari grup.
//
// Perintah (owner / bot):
//   .antistroll on | off        nyalakan / matikan (berlaku untuk SEMUA grup tempat bot jadi admin)
//   .antistroll status          lihat status, batas, dan hitungan
//   .antistroll batas <dB>      ubah batas kekerasan (-30 sampai -1, bawaan -9; makin besar makin longgar)
//   .antistroll cek             balas sebuah stiker bersuara untuk melihat hasil ukurnya (untuk mencari batas yang pas)
//   .antistroll reset @orang    hapus peringatan antistroll seseorang (atau balas pesannya)
//
// Bot ADMIN = hapus + warn + kick. Bot BUKAN admin = men-tag SEMUA admin grup + menjelaskan bahaya stikernya. Owner, co-owner, dan bot
// sendiri tidak pernah dikenai tindakan. Pengukuran butuh aplikasi Bot Roma (pengubah bawaan Android).
// Pengaturan di settings.json: "antistroll" (on, batas) dan "antistrollWarns" (peringatan per grup per orang).
const settings = require('./settings');
const protect = require('./protect');
const sticker = require('./sticker');
const sec = require('./security');

const KEY = 'antistroll';
const WARN_KEY = 'antistrollWarns';
const MAX_WARN = 4; // peringatan 1..4; pelanggaran ke-5 (lebih dari 4) = dikeluarkan
const DEFAULT_LIMIT = -9; // dBFS: RMS tertinggi per 400 ms di atas ini dianggap terlalu keras
const MAX_QUEUE = 60; // antrean pengukuran; sisanya diabaikan supaya HP tidak kewalahan saat dibanjiri

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');

const state = () => {
  const v = settings.get(KEY, null);
  const limit = v && Number.isFinite(Number(v.limit)) ? Number(v.limit) : DEFAULT_LIMIT;
  return { on: !!(v && v.on), limit };
};
const isOn = () => state().on;
const setState = (patch) => settings.set(KEY, { ...state(), ...patch });

const stats = { checked: 0, deleted: 0, kicked: 0, notified: 0, failed: 0, skipOwner: 0, noAudio: 0, ok: 0, lastErr: '', since: Date.now() };

// Keras atau tidak. clipping = sampel menempel di batas maksimum (khas suara "earrape").
function verdict(m, limit) {
  const loud = m.shortDb >= limit || (m.peakDb >= -0.3 && m.clipPct >= 1);
  return loud;
}

async function measure(cfg, audio) {
  const out = await sticker.convert(cfg, 'loudness', audio, false);
  return JSON.parse(Buffer.from(out).toString('utf8'));
}

const fmtM = (m) => `puncak ${m.peakDb} dB, kuat tertinggi ${m.shortDb} dB, rata-rata ${m.rmsDb} dB, terpotong ${m.clipPct}%`;

// ID pengirim yang stabil untuk hitungan peringatan: utamakan nomor telepon daripada LID.
function senderKey(msg) {
  const c = [msg.key.participantPn, msg.key.participantAlt, msg.key.participant].filter(Boolean);
  const pn = c.find((x) => String(x).endsWith('@s.whatsapp.net'));
  return digits(pn || c[0]);
}
const senderJids = (msg) => [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean);

// fresh=true: ambil data grup terbaru (lewati cache 60 dtk) supaya status admin bot yang baru berubah langsung terbaca.
async function loadMeta(sock, jid, fresh) {
  if (fresh) {
    try {
      return await sock.groupMetadata(jid);
    } catch (_) {}
  }
  return sec.getMeta(sock, jid);
}

async function botAdmin(sock, jid, fresh) {
  const meta = await loadMeta(sock, jid, fresh);
  const ids = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
  return meta.participants.some(
    (p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
}

// Tambah peringatan secara sinkron (tanpa await di antara baca dan simpan, jadi aman walau banyak stiker sekaligus).
function addWarn(jid, who) {
  const all = { ...(settings.get(WARN_KEY, {}) || {}) };
  const g = { ...(all[jid] || {}) };
  g[who] = (g[who] || 0) + 1;
  const n = g[who];
  if (n > MAX_WARN) delete g[who];
  all[jid] = g;
  settings.set(WARN_KEY, all);
  return n;
}

async function act(sock, msg, m, limit) {
  const jid = msg.key.remoteJid;
  const who = senderKey(msg);
  const tag = senderJids(msg)[0];
  if (!who || !tag) return;
  // hapus dulu secepatnya
  await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
  stats.deleted++;
  const n = addWarn(jid, who);
  const why = `suara stikernya terlalu keras (${m.shortDb} dB, batas ${limit} dB)`;
  if (n > MAX_WARN) {
    stats.kicked++;
    await sock
      .sendMessage(jid, {
        text: `🚫 *ANTI-STROLL*\n@${digits(tag)} dikeluarkan.\nAlasan: ${why}, sudah lebih dari ${MAX_WARN}x melanggar.`,
        mentions: [tag],
      })
      .catch(() => {});
    await sock.groupParticipantsUpdate(jid, [tag], 'remove').catch(() => {});
    return;
  }
  await sock
    .sendMessage(jid, {
      text:
        `🔇 *ANTI-STROLL*\n@${digits(tag)} stikernya dihapus: ${why}.\n` +
        `${'🟡'.repeat(n)}${'⚪'.repeat(MAX_WARN - n)} peringatan ${n}/${MAX_WARN}\n` +
        `Pelanggaran lebih dari ${MAX_WARN}x = dikeluarkan dari grup.`,
      mentions: [tag],
    })
    .catch(() => {});
}

// ---------- Hook pesan masuk (dipanggil index.js) ----------
// Tidak menahan pemrosesan pesan: pengukuran jalan di latar belakang, satu per satu.
let chain = Promise.resolve();
let queued = 0;

const lastTypes = new Map(); // jid -> [{t, keys, unk}]
function noteType(msg) {
  try {
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us') || !msg.message) return;
    const keys = Object.keys(msg.message).filter((k) => k !== 'messageContextInfo');
    if (keys.length === 1 && (keys[0] === 'conversation' || keys[0] === 'extendedTextMessage')) return; // teks biasa: abaikan
    const unk = (msg.message.__unk || []).map((u) => u.field + (u.wire === 2 ? ':' + u.len + 'B' : '')).join(',');
    const arr = lastTypes.get(jid) || [];
    arr.push({ t: Date.now(), keys: keys.join(','), unk, fromMe: !!msg.key.fromMe });
    while (arr.length > 6) arr.shift();
    lastTypes.set(jid, arr);
  } catch (_) {}
}

// Catatan paling awal: dipanggil untuk SEMUA pesan masuk dari WhatsApp, sebelum penyaringan apa pun (index.js)
const rawTypes = new Map(); // jid -> [{t, type, info}]
function rawNote(msg, type) {
  try {
    const jid = (msg.key && msg.key.remoteJid) || '';
    if (!jid.endsWith('@g.us')) return;
    let info;
    if (!msg.message) {
      info = 'TANPA ISI (gagal didekripsi?)' + (msg.messageStubType ? ' stub=' + msg.messageStubType : '');
    } else {
      const keys = Object.keys(msg.message).filter((k) => k !== 'messageContextInfo');
      if (keys.length === 1 && (keys[0] === 'conversation' || keys[0] === 'extendedTextMessage')) return;
      const unk = (msg.message.__unk || []).map((u) => u.field + (u.wire === 2 ? ':' + u.len + 'B' : '')).join(',');
      info = (keys.join(',') || '(kosong)') + (unk ? ' [tak dikenal ' + unk + ']' : '');
    }
    const arr = rawTypes.get(jid) || [];
    arr.push({ t: Date.now(), type: type || '?', info, me: !!(msg.key && msg.key.fromMe) });
    while (arr.length > 6) arr.shift();
    rawTypes.set(jid, arr);
  } catch (_) {}
}

function watch(sock, msg, cfg) {
  noteType(msg);
  try {
    if (!isOn()) return;
    const jid = msg.key.remoteJid || '';
    if (!jid.endsWith('@g.us')) return;
    const raw = sticker.soundOf(msg, false); // null = stiker biasa / bukan stiker: tidak ada yang dikerjakan
    if (msg.key.fromMe) {
      if (raw) {
        stats.skipOwner++;
        console.log('[antistroll] dilewati: stiker bersuara ini dikirim dari akun bot sendiri (owner/bot tidak pernah diperiksa)');
      }
      return;
    }
    if (!raw) {
      // stiker masuk tapi suaranya tidak terbaca = stiker biasa, atau suaranya dibuang WhatsApp / tidak tertangkap
      if (sticker.findSticker(msg)) {
        stats.noAudio++;
        sticker.noteSticker(msg);
        console.log('[antistroll] stiker masuk tanpa suara terbaca:', jid, senderKey(msg));
      }
      return;
    }
    if (queued >= MAX_QUEUE) return;
    queued++;
    chain = chain
      .then(() => check(sock, msg, cfg, raw))
      .catch((e) => console.log('[antistroll] gagal:', (e && e.message) || e))
      .then(() => {
        queued--;
      });
  } catch (_) {}
}

// Bot BUKAN admin: tidak bisa menghapus/mengeluarkan, jadi men-tag SEMUA admin grup + menjelaskan bahaya stikernya (maks 1x per 60 dtk per grup).
const lastNotice = new Map();
async function notifyAdmins(sock, msg, m, limit) {
  const jid = msg.key.remoteJid;
  if (Date.now() - (lastNotice.get(jid) || 0) < 60_000) return;
  const meta = await loadMeta(sock, jid, true); // data terbaru, bukan cache
  const me = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(digits);
  const admins = meta.participants.filter(
    (p) => p.admin && ![p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => me.includes(d))
  );
  if (!admins.length) {
    console.log('[antistroll] bot bukan admin, tapi tidak ada admin lain di daftar grup untuk di-tag');
    return;
  }
  const tag = senderJids(msg)[0];
  const adminJids = admins.map((a) => a.id);
  const text =
    `⚠️ *ANTI-STROLL: STIKER BERBAHAYA TERDETEKSI*\n` +
    `Admin: ${admins.map((a) => '@' + digits(a.id)).join(' ')}\n\n` +
    (tag ? `@${digits(tag)}` : 'Seorang anggota') +
    ` mengirim stiker bersuara dengan suara SANGAT KERAS (${m.shortDb} dB, batas ${limit} dB).\n\n` +
    `❗ *Kenapa stiker ini berbahaya:*\n` +
    `• Suara yang mendadak sangat keras bisa merusak pendengaran, apalagi kalau diputar lewat headset/earphone.\n` +
    `• Mengagetkan dan mengganggu seisi grup (biasa dipakai untuk iseng/trolling "earrape").\n` +
    `• Stiker semacam ini sering dipakai untuk menyebar konten meresahkan atau dewasa 18+.\n` +
    `• Jangan diputar atau diklik, dan jangan disimpan.\n\n` +
    `Bot belum jadi admin sehingga tidak bisa menghapus atau mengeluarkan pengirim. ` +
    `Mohon admin segera menghapus stikernya dan menindak pengirim, atau jadikan bot admin supaya otomatis dihapus + di-warn.`;
  const content = { text, mentions: [...adminJids, ...(tag ? [tag] : [])] };
  let sent = false;
  try {
    await sock.sendMessage(jid, content, { quoted: msg });
    sent = true;
  } catch (e) {
    console.log('[antistroll] gagal kirim tag admin (dengan kutipan):', (e && e.message) || e);
  }
  if (!sent) {
    try {
      await sock.sendMessage(jid, content); // coba lagi tanpa mengutip stiker
      sent = true;
    } catch (e) {
      console.log('[antistroll] gagal kirim tag admin:', (e && e.message) || e);
    }
  }
  if (sent) {
    lastNotice.set(jid, Date.now()); // hitung jeda 60 dtk hanya kalau pesan benar-benar terkirim
    stats.notified++;
  } else {
    stats.failed++;
  }
}

async function check(sock, msg, cfg, raw) {
  const jid = msg.key.remoteJid;
  if (!isOn() || !sticker.converterReady(cfg)) return;
  for (const j of senderJids(msg)) {
    if (await protect.isProtected(sock, jid, j)) {
      stats.skipOwner++;
      console.log('[antistroll] dilewati: pengirim owner/co-owner/bot, tidak diperiksa');
      return;
    }
  }
  let m;
  try {
    const audio = await sticker.downloadStickerAudio(raw);
    if (!audio || !audio.length) return;
    m = await measure(cfg, audio);
  } catch (e) {
    stats.failed++;
    stats.lastErr = String((e && e.message) || e).slice(0, 120);
    console.log('[antistroll] gagal mengukur suara stiker:', (e && e.message) || e);
    return; // gagal ukur = jangan menghukum
  }
  stats.checked++;
  const { limit } = state();
  console.log('[antistroll] diukur:', jid, senderKey(msg), fmtM(m), 'batas', limit);
  if (!verdict(m, limit)) return;
  const asAdmin = await botAdmin(sock, jid, true).catch(() => false); // data grup terbaru
  console.log('[antistroll] stiker keras terdeteksi:', jid, senderKey(msg), fmtM(m), asAdmin ? '(bot admin: hapus+warn)' : '(bot bukan admin: lapor admin)');
  if (asAdmin) await act(sock, msg, m, limit);
  else await notifyAdmins(sock, msg, m, limit);
}

// ---------- Perintah ----------
function targetOf(msg) {
  const mm = msg.message || {};
  for (const k of Object.keys(mm)) {
    const ci = mm[k] && typeof mm[k] === 'object' ? mm[k].contextInfo : null;
    if (!ci) continue;
    if (ci.mentionedJid && ci.mentionedJid[0]) return ci.mentionedJid[0];
    if (ci.participant) return ci.participant;
  }
  return null;
}

function statusText(cfg, jid) {
  const s = state();
  const up = Math.max(1, Math.round((Date.now() - stats.since) / 60_000));
  return (
    `🔇 *Anti-Stroll*: ${s.on ? '✅ AKTIF' : '❌ MATI'}\n` +
    `Batas kekerasan: *${s.limit} dB* (makin besar angkanya makin longgar)\n\n` +
    `• Stiker bersuara yang terlalu keras langsung dihapus\n` +
    `• Peringatan 1/${MAX_WARN} sampai ${MAX_WARN}/${MAX_WARN}, pelanggaran ke-${MAX_WARN + 1} (lebih dari ${MAX_WARN}) = dikeluarkan\n` +
    `• Bot ADMIN: hapus + warn + kick. Bot BUKAN admin: men-tag semua admin + penjelasan bahaya stiker (maks 1x/menit)\n• Owner, co-owner, dan bot tidak pernah dikenai tindakan\n\n` +
    `📊 Sejak ${up} menit lalu: ${stats.checked} stiker diukur, ${stats.deleted} dihapus, ${stats.kicked} dikeluarkan, ${stats.notified} dilaporkan ke admin, ${stats.failed} gagal diukur.\n` +
    `🔎 Dilewati: ${stats.skipOwner} stiker dari owner/bot sendiri, ${stats.noAudio} stiker masuk tanpa suara terbaca.${stats.lastErr ? '\nGalat ukur terakhir: ' + stats.lastErr : ''}\n\n` +
    `Versi kode: antistroll-v10 (tag semua admin saat bot bukan admin)\n` +
    (() => {
      const a = rawTypes.get(jid) || [];
      if (!a.length) return 'Pesan mentah dari WhatsApp (non-teks) di chat ini: belum ada yang sampai ke bot.\n';
      return 'Pesan mentah dari WhatsApp (non-teks) di chat ini:\n' + a.map((x) => '• ' + Math.round((Date.now() - x.t) / 1000) + ' dtk lalu [' + x.type + ']: ' + x.info + (x.me ? ' (dari bot)' : '')).join('\n') + '\n';
    })() +
    (() => {
      const a = lastTypes.get(jid) || [];
      if (!a.length) return 'Pesan non-teks terakhir di chat ini: belum ada.\n';
      return 'Pesan non-teks terakhir di chat ini (jenis yang diterima bot):\n' + a.map((x) => '• ' + Math.round((Date.now() - x.t) / 1000) + ' dtk lalu: ' + x.keys + (x.unk ? ' [field tak dikenal ' + x.unk + ']' : '') + (x.fromMe ? ' (dari bot)' : '')).join('\n') + '\n';
    })() +
    (sticker.lastStickerInfo(jid) ? `Struktur stiker terakhir di chat ini:\n${sticker.lastStickerInfo(jid)}\n\n` : `Belum ada stiker masuk di chat ini sejak bot hidup.\n\n`) +
    `Pakai: ${cfg.prefix}antistroll on | off | status | batas <dB> | cek (balas stiker) | reset @orang`
  );
}

const commands = {
  antistroll: async (ctx) => {
    const { sock, msg, args, reply, isOwner, cfg } = ctx;
    if (!isOwner) return reply('Perintah ini khusus owner / bot.');
    const a = (args[0] || '').toLowerCase();
    const p = cfg.prefix;
    if (['on', 'aktif', '1', 'nyala'].includes(a)) {
      setState({ on: true });
      const note = sticker.converterReady(cfg)
        ? ''
        : '\n\n⚠️ Pengubah bawaan Android belum siap, jadi suara belum bisa diukur. Fitur ini hanya jalan di aplikasi Bot Roma.';
      return reply(
        `🔇 Anti-Stroll *AKTIF*.\nStiker bersuara yang suaranya terlalu keras akan langsung dihapus, pengirim diberi peringatan (maks ${MAX_WARN}x), lalu dikeluarkan kalau melanggar lagi.\n` +
          `Kalau bot admin: dihapus + warn + kick. Kalau bot bukan admin: hanya memberi tahu semua admin grup. Ketik ${p}antistroll status untuk detail.${note}`
      );
    }
    if (['off', 'mati', '0', 'nonaktif'].includes(a)) {
      setState({ on: false });
      return reply('Anti-Stroll *DIMATIKAN*. Stiker bersuara tidak lagi diperiksa.');
    }
    if (a === 'batas') {
      const v = parseFloat(String(args[1] || '').replace(',', '.'));
      if (!(v >= -30 && v <= -1)) {
        return reply(`Format: ${p}antistroll batas <-30 sampai -1>\nSekarang: ${state().limit} dB (bawaan ${DEFAULT_LIMIT}). Angka lebih kecil = lebih ketat.\nTips: balas stiker dengan ${p}antistroll cek untuk melihat angka ukurnya.`);
      }
      setState({ limit: v });
      return reply(`✅ Batas Anti-Stroll diubah jadi *${v} dB*.`);
    }
    if (a === 'cek') {
      if (!sticker.converterReady(cfg)) return reply('Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
      let raw = sticker.soundOf(msg, true);
      let fb = false;
      if (!raw && sticker.findSticker(msg)) {
        raw = sticker.lastSoundIn(msg.key.remoteJid);
        fb = !!raw;
      }
      if (!raw) {
        if (!sticker.findSticker(msg)) return reply(`Balas sebuah stiker bersuara dengan ${p}antistroll cek.`);
        return reply(
          'Stikernya ketemu, tapi suaranya tidak ada di catatan bot. Kemungkinan: stiker biasa (tanpa suara), atau stiker bersuara yang dibuat/dikirim SEBELUM update ini terpasang.\n' +
            `Buat ulang stikernya dengan ${p}stikeraudio (atau kirim ulang stiker bersuaranya) sekarang, lalu balas dengan ${p}antistroll cek.\n\n` +
            sticker.soundDebug(msg)
        );
      }
      try {
        const audio = await sticker.downloadStickerAudio(raw);
        const m = await measure(cfg, audio);
        const { limit } = state();
        return reply(
          `🔎 *Hasil ukur suara stiker*${fb ? '\n(stiker yang dibalas tidak membawa suara, memakai stiker bersuara terakhir di chat ini)' : ''}\n• ${fmtM(m)}\n• Lama: ${(m.ms / 1000).toFixed(1)} dtk\n\n` +
            `Batas sekarang ${limit} dB → ${verdict(m, limit) ? '🔊 TERLALU KERAS (akan dihapus)' : '✅ masih wajar'}` +
            (fb ? '\n\n⚠️ Angka di atas BUKAN dari stiker yang Anda balas (stikernya tidak membawa suara yang terbaca bot).\n' + sticker.soundDebug(msg) : '')
        );
      } catch (e) {
        return reply('Gagal mengukur suara: ' + ((e && e.message) || e));
      }
    }
    if (a === 'reset') {
      const t = targetOf(msg);
      if (!t) return reply(`Format: ${p}antistroll reset @orang (atau balas pesannya)`);
      const jid = msg.key.remoteJid;
      const all = { ...(settings.get(WARN_KEY, {}) || {}) };
      const g = { ...(all[jid] || {}) };
      delete g[digits(t)];
      all[jid] = g;
      settings.set(WARN_KEY, all);
      return sock.sendMessage(jid, { text: `✅ Peringatan Anti-Stroll @${digits(t)} dihapus.`, mentions: [t] }, { quoted: msg });
    }
    return reply(statusText(cfg, msg.key.remoteJid));
  },
};

module.exports = { rawNote, commands, watch, isOn, stats };
