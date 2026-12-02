// Game seru tambahan (terinspirasi dari menu bot referensi). Murni JavaScript, offline, aman untuk nodejs-mobile.
//   !asahotak !caklontong !siapakahaku !susunkata !susunkalimat !susunlirik
//   !tebakgambar !tebaklogo !tebaklagu !tebaklaguanime !tebaklagukpop     -> kuis, jawab dengan mengetik di chat
//   !family100                                                          -> banyak jawaban, semua orang di chat boleh ikut
//   !gamemode on|off                                                    -> admin grup/owner: matikan/nyalakan game di grup
//   !menugame                                                           -> daftar game ini
// Kuis memakai mesin quiz.js (hint, nyerah, XP, batas waktu, pulih setelah bot putus ikut jalan).
// Bank soal ada di refgame-data.js. Gambar/audio tidak dipakai: semua soal berbentuk teks/emoji.
const quiz = require('./quiz');
const tebak = require('./tebak');
const settings = require('./settings');
const D = require('./refgame-data');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const lastPick = {};
function pickItem(key, list) {
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === lastPick[key]) i = (i + 1) % list.length;
  lastPick[key] = i;
  return list[i];
}
function shuffled(arr, notSame) {
  for (let k = 0; k < 12; k++) {
    const s = arr.slice().sort(() => Math.random() - 0.5);
    if (!notSame || s.join('\u0001') !== arr.join('\u0001')) return s;
  }
  return arr.slice().reverse();
}
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- Pencocok jawaban (dibuat ulang dari resep kalau bot putus) ----------
function refMatcher(spec) {
  if (spec.k === 'order') return (t) => String(t).replace(/\D/g, '') === spec.v;
  if (spec.k === 'sent') {
    const want = norm(spec.v);
    return (t) => norm(t) === want;
  }
  const ms = spec.v.map((a) => tebak.matcher(a));
  return (t) => ms.some((m) => m(t));
}
quiz.registerMatcher('ref', refMatcher);

const any = (variants) => ({ k: 'any', v: variants });

// def: { title, emoji, body, ask, time, reward, answers[], display, hint, spec, onEnd }
function launch(ctx, d) {
  const { cfg } = ctx;
  const text =
    `${d.emoji} *${d.title.toUpperCase()}*\n\n${d.body}\n\n${d.ask || 'Ketik jawabanmu langsung di chat.'} Waktu ${d.time} detik.\n` +
    `Bantuan: ${cfg.prefix}hint`;
  const spec = d.spec || any(d.answers);
  return quiz.startCustom(ctx, {
    title: d.title,
    text,
    display: d.display || d.answers[0],
    match: refMatcher(spec),
    matchSpec: ['ref', spec],
    hintText: d.hint,
    timeoutMs: d.time * 1000,
    reward: d.reward,
    onEnd: d.onEnd,
  });
}

// ---------- Kuis ----------
const commands = {};

commands.asahotak = async (ctx) => {
  const s = pickItem('asahotak', D.ASAHOTAK);
  return launch(ctx, { title: 'Asah Otak', emoji: '🧠', body: s.q, answers: s.a, hint: s.hint, time: 60, reward: 25 });
};

commands.caklontong = async (ctx) => {
  const s = pickItem('caklontong', D.CAKLONTONG);
  const { sock, msg } = ctx;
  const jid = msg.key.remoteJid;
  return launch(ctx, {
    title: 'Cak Lontong', emoji: '🤪', body: `${s.q}\n_(jawabannya bisa nyeleneh, pakai logika plesetan!)_`,
    answers: s.a, time: 60, reward: 25,
    onEnd: () => setTimeout(() => (require('./persist').sock() || sock).sendMessage(jid, { text: `💬 ${s.e}` }).catch(() => {}), 1500),
  });
};

commands.siapakahaku = async (ctx) => {
  const s = pickItem('siapakahaku', D.SIAPAKAHAKU);
  return launch(ctx, {
    title: 'Siapakah Aku', emoji: '🕵️', body: s.c.map((c, i) => `${i + 1}. ${c}`).join('\n'),
    ask: 'Siapa aku? Ketik namanya langsung di chat.', answers: s.a, time: 60, reward: 25,
  });
};

commands.susunkata = async (ctx) => {
  const [cat, words] = pickItem('susunkata', D.SUSUNKATA);
  const w = pickItem('susunkata:' + cat, words);
  const letters = shuffled(w.split(''), true).join(' ').toUpperCase();
  return launch(ctx, {
    title: 'Susun Kata', emoji: '🔤', body: `Kategori: *${cat}*\nHuruf acak: *${letters}* (${w.length} huruf)`,
    ask: 'Susun jadi satu kata, ketik langsung di chat.', answers: [w], hint: `Kategori ${cat}`, time: 60, reward: 20,
  });
};

commands.susunkalimat = async (ctx) => {
  const s = pickItem('susunkalimat', D.SUSUNKALIMAT);
  const words = s.split(' ');
  return launch(ctx, {
    title: 'Susun Kalimat', emoji: '📝', body: shuffled(words, true).map((w) => `[ ${w.toLowerCase()} ]`).join(' '),
    ask: 'Susun jadi kalimat yang benar, ketik langsung di chat.', spec: { k: 'sent', v: s }, display: s,
    hint: `Diawali: ${words.slice(0, 2).join(' ')} ...`, time: 90, reward: 30,
  });
};

commands.susunlirik = async (ctx) => {
  const s = pickItem('susunlirik', D.SUSUNLIRIK);
  const order = shuffled(s.lines.map((_, i) => i), true); // order[k] = indeks baris asli yang tampil di posisi k+1
  const body = order.map((idx, k) => `${k + 1}. ${s.lines[idx]}`).join('\n');
  // jawaban: untuk baris asli ke-1, ke-2, ... tampil di nomor berapa
  const ans = s.lines.map((_, orig) => order.indexOf(orig) + 1).join('');
  return launch(ctx, {
    title: 'Susun Lirik', emoji: '🎼', body: `${s.type}. Urutkan baris lirik ini dari awal sampai akhir:\n\n${body}`,
    ask: `Ketik urutan nomornya (contoh: ${s.lines.map((_, i) => i + 1).join('')}).`, spec: { k: 'order', v: ans }, display: ans,
    hint: `Baris pertama ada di nomor ${ans[0]}`, time: 90, reward: 30,
  });
};

commands.tebakgambar = async (ctx) => {
  // Kalau owner sudah mengisi bank foto (!soalfoto) dan pengolah gambar tersedia, pakai foto asli yang diburamkan.
  try {
    const foto = require('./fotoseru');
    if (foto.photoReady(ctx.cfg)) return foto.tebakfoto(ctx);
  } catch (_) {}
  const s = pickItem('tebakgambar', D.TEBAKGAMBAR);
  return launch(ctx, {
    title: 'Tebak Gambar', emoji: '🖼️', body: `${s.g}\n\nGabungkan gambar-gambar di atas jadi satu kata/istilah.`,
    answers: s.a, hint: s.h, time: 45, reward: 20,
  });
};

commands.tebaklogo = async (ctx) => {
  const s = pickItem('tebaklogo', D.TEBAKLOGO);
  return launch(ctx, {
    title: 'Tebak Logo', emoji: '🏷️', body: `Logo apakah ini?\n${s.c.map((c) => `▸ ${c}`).join('\n')}`,
    ask: 'Ketik nama mereknya langsung di chat.', answers: s.a, time: 60, reward: 25,
  });
};

const lagu = (key, title, emoji, list) => async (ctx) => {
  const s = pickItem(key, list);
  return launch(ctx, {
    title, emoji, body: `Tebak judul lagunya dari petunjuk ini:\n${s.c.map((c) => `▸ ${c}`).join('\n')}`,
    ask: 'Ketik judul lagunya langsung di chat.', answers: s.a, time: 60, reward: 25,
  });
};
commands.tebaklagu = lagu('tebaklagu', 'Tebak Lagu', '🎵', D.TEBAKLAGU);
commands.tebaklaguanime = lagu('tebaklaguanime', 'Tebak Lagu Anime', '🎌', D.TEBAKLAGUANIME);
commands.tebaklagukpop = lagu('tebaklagukpop', 'Tebak Lagu K-Pop', '🇰🇷', D.TEBAKLAGUKPOP);

// ---------- Family 100 ----------
const FAM_MS = 150000; // total waktu, +40 detik tiap ada jawaban benar
const FAM_XP = [20, 15, 12, 10, 8, 6, 5];
const fam = new Map(); // jid -> { q, items:[{names, match[], by, jid}], expires, timer, starter }

const famMatch = (variants) => variants.map((v) => tebak.matcher(v));

function famBoard(g, reveal) {
  const mentions = [];
  const rows = g.items.map((it, i) => {
    if (it.by) {
      mentions.push(it.jid);
      return `${i + 1}. ✅ *${it.names[0]}* — @${it.by} (+${FAM_XP[i] || 5} XP)`;
    }
    return reveal ? `${i + 1}. ❌ ${it.names[0]}` : `${i + 1}. ▫️ ${'_ '.repeat(Math.min(it.names[0].replace(/\s/g, '').length, 12)).trim()} (${it.names[0].length} huruf)`;
  });
  return { text: rows.join('\n'), mentions };
}

function famEnd(sock, jid, why) {
  const g = fam.get(jid);
  if (!g) return;
  clearTimeout(g.timer);
  fam.delete(jid);
  const b = famBoard(g, true);
  const found = g.items.filter((i) => i.by).length;
  (require('./persist').sock() || sock)
    .sendMessage(jid, { text: `🏁 *FAMILY 100 SELESAI* (${why})\n\n${g.q}\n\n${b.text}\n\nTerjawab ${found}/${g.items.length}`, mentions: b.mentions })
    .catch(() => {});
}

function famArm(sock, jid, g, ms) {
  clearTimeout(g.timer);
  g.expires = Date.now() + ms;
  g.timer = setTimeout(() => famEnd(sock, jid, 'waktu habis'), ms);
  if (g.timer.unref) g.timer.unref();
}

commands.family100 = async (ctx) => {
  const { sock, msg, reply, cfg, isOwner } = ctx;
  const jid = msg.key.remoteJid || '';
  if (!jid || jid.endsWith('@broadcast')) return;
  const sub = String((ctx.args && ctx.args[0]) || '').toLowerCase();
  const cur = fam.get(jid);
  if (sub === 'stop' || sub === 'nyerah') {
    if (!cur) return reply('Tidak ada Family 100 yang sedang berjalan di chat ini.');
    if (!isOwner && quiz.identity(msg, cfg).id !== cur.starter) return reply('Hanya yang memulai atau owner yang bisa menghentikan permainan.');
    return famEnd(sock, jid, 'dihentikan');
  }
  if (cur) {
    const b = famBoard(cur, false);
    return sock.sendMessage(jid, { text: `👨‍👩‍👧‍👦 *FAMILY 100* sedang berjalan!\n\n${cur.q}\n\n${b.text}`, mentions: b.mentions }, { quoted: msg });
  }
  if (quiz.current(jid)) return reply(`Masih ada kuis yang berjalan di chat ini. Selesaikan dulu, atau ketik ${cfg.prefix}nyerah.`);
  const s = pickItem('family100', D.FAMILY100);
  const g = {
    q: s.q,
    starter: quiz.identity(msg, cfg).id,
    items: s.a.map((names) => ({ names, match: famMatch(names), by: null, jid: null })),
    timer: null,
    expires: 0,
  };
  fam.set(jid, g);
  famArm(sock, jid, g, FAM_MS);
  const b = famBoard(g, false);
  return reply(
    `👨‍👩‍👧‍👦 *FAMILY 100*\n\n${g.q}\n\n${b.text}\n\n` +
      `Semua orang boleh ikut menjawab, ketik jawabanmu langsung di chat. Waktu ${FAM_MS / 1000} detik (nambah tiap ada yang benar).\n` +
      `Bantuan: ${cfg.prefix}hint • Berhenti: ${cfg.prefix}nyerah`
  );
};
commands.fam100 = commands.family100;

// Dipanggil handler untuk pesan biasa. true = pesan dipakai sebagai jawaban Family 100.
async function onMessage({ sock, msg, text, cfg }) {
  const jid = msg.key.remoteJid || '';
  const g = fam.get(jid);
  if (!g) return false;
  if (Date.now() > g.expires) { famEnd(sock, jid, 'waktu habis'); return false; }
  const t = String(text || '').trim();
  if (!t) return false;
  const idx = g.items.findIndex((it) => !it.by && it.match.some((m) => m(t)));
  if (idx < 0) return false;
  const who = quiz.identity(msg, cfg);
  const it = g.items[idx];
  it.by = who.id;
  it.jid = who.jid;
  const xp = FAM_XP[idx] || 5;
  const r = quiz.addXp(cfg, who, xp);
  const left = g.items.filter((i) => !i.by).length;
  if (left === 0) {
    clearTimeout(g.timer);
    fam.delete(jid);
    const b = famBoard(g, true);
    await sock.sendMessage(jid, { text: `🎉 *FAMILY 100 TUNTAS!* Semua jawaban ketemu.\n\n${g.q}\n\n${b.text}`, mentions: b.mentions }, { quoted: msg });
    return true;
  }
  famArm(sock, jid, g, Math.min(FAM_MS, Math.max(g.expires - Date.now(), 0) + 40000));
  const b = famBoard(g, false);
  let head = `✅ @${who.id} benar! *${it.names[0]}* (+${xp} XP, total ${r.xp} XP)`;
  if (r.up) head += `\n⬆️ Naik ke level ${r.level}!`;
  await sock.sendMessage(jid, { text: `${head}\n\n${g.q}\n\n${b.text}\n\nSisa ${left} jawaban.`, mentions: [...new Set([who.jid, ...b.mentions])] }, { quoted: msg });
  return true;
}

// !hint dan !nyerah: kalau Family 100 sedang jalan di chat ini, dialah yang dilayani; selain itu kuis biasa.
commands.hint = async (ctx) => {
  const g = fam.get(ctx.msg.key.remoteJid || '');
  if (!g) return quiz.commands.hint(ctx);
  const open = g.items.map((it, i) => ({ it, i })).filter((x) => !x.it.by);
  const pick = open[Math.floor(Math.random() * open.length)];
  const w = pick.it.names[0];
  return ctx.reply(`💡 Jawaban nomor ${pick.i + 1} diawali huruf *${w[0].toUpperCase()}* (${w.length} huruf).`);
};
commands.bantu = commands.hint;
commands.nyerah = async (ctx) => {
  if (fam.get(ctx.msg.key.remoteJid || '')) return commands.family100({ ...ctx, args: ['stop'] });
  return quiz.commands.nyerah(ctx);
};
commands.menyerah = commands.nyerah;

// ---------- Mode game per grup ----------
const GAME_EXTRA = [
  'trivia', 'scramble', 'tebakemoji', 'tekateki', 'tebakangka', 'tebak', 'jawab', 'math', 'suit', 'slot', 'koin',
  'sambungkata', 'sk', 'bom', 'oper', 'kasih', 'bedaemoji', 'emojibeda', 'tebakbendera', 'bendera', 'menutebak', 'tebakmenu',
];
const GAME_NAMES = new Set([
  'asahotak', 'caklontong', 'siapakahaku', 'susunkata', 'susunkalimat', 'susunlirik', 'tebakgambar', 'tebaklogo',
  'tebaklagu', 'tebaklaguanime', 'tebaklagukpop', 'family100', 'fam100', ...GAME_EXTRA, ...Object.keys(tebak.commands),
]);

const offList = () => {
  const v = settings.get('gamemode_off', []);
  return Array.isArray(v) ? v : [];
};

// true = perintah game ini dimatikan di grup ini (owner tidak pernah diblokir)
function isBlocked(name, msg, isOwner) {
  if (isOwner) return false;
  const jid = msg.key.remoteJid || '';
  return jid.endsWith('@g.us') && GAME_NAMES.has(String(name).toLowerCase()) && offList().includes(jid);
}

function senderIsAdmin(meta, msg) {
  const ids = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
  return meta.participants.some((p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d)));
}

commands.gamemode = async ({ sock, msg, args, reply, cfg, isOwner }) => {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) return reply('Mode game hanya berlaku di grup. Di chat pribadi game selalu aktif.');
  const off = offList().includes(jid);
  const a = String(args[0] || '').toLowerCase();
  if (!a || a === 'status' || a === 'cek') {
    return reply(`🎮 Mode game di grup ini: *${off ? 'MATI' : 'AKTIF'}*\nAdmin grup/owner bisa mengubah: ${cfg.prefix}gamemode on | off`);
  }
  if (!['on', 'off', 'aktif', 'mati'].includes(a)) return reply(`Format: ${cfg.prefix}gamemode on | off | status`);
  if (!isOwner) {
    let meta;
    try { meta = await sock.groupMetadata(jid); } catch (_) { return reply('Gagal membaca data grup, coba lagi.'); }
    if (!senderIsAdmin(meta, msg)) return reply('Hanya admin grup atau owner yang bisa mengubah mode game.');
  }
  const on = a === 'on' || a === 'aktif';
  const list = offList().filter((j) => j !== jid);
  if (!on) list.push(jid);
  settings.set('gamemode_off', list);
  if (!on) {
    const g = fam.get(jid);
    if (g) famEnd(sock, jid, 'mode game dimatikan');
  }
  return reply(on ? '🎮 Mode game *AKTIF*. Selamat bermain!' : `🔇 Mode game *MATI*. Perintah game dinonaktifkan di grup ini.\nNyalakan lagi: ${cfg.prefix}gamemode on`);
};

commands.menugame = async ({ reply, cfg }) => {
  const p = cfg.prefix;
  return reply(
    `╭──「 🎮 *GAME SERU TAMBAHAN* 」\n│ Jawab dengan mengetik langsung di chat, benar dapat XP.\n│ ${p}hint = bantuan, ${p}nyerah = menyerah\n╰──────────────\n\n` +
      [
        ['asahotak', 'teka-teki logika'],
        ['caklontong', 'teka-teki lawak ala plesetan'],
        ['siapakahaku', 'tebak tokoh dari 3 petunjuk'],
        ['susunkata', 'susun huruf acak jadi kata'],
        ['susunkalimat', 'susun kata acak jadi kalimat'],
        ['susunlirik', 'urutkan baris lirik lagu daerah/nasional'],
        ['tebakgambar', 'tebak gabungan emoji'],
        ['tebaklogo', 'tebak merek dari ciri logonya'],
        ['tebaklagu', 'tebak lagu Indonesia dari petunjuk'],
        ['tebaklaguanime', 'tebak lagu anime'],
        ['tebaklagukpop', 'tebak lagu K-Pop'],
        ['family100', 'survei 100 orang, semua boleh ikut menjawab'],
        ['gamemode', 'admin: nyalakan/matikan game di grup'],
      ].map(([c, d]) => `▸ *${p}${c}*\n   ${d}`).join('\n') +
      `\n\n🧩 Lebih banyak: ${p}menutebak, ${p}trivia, ${p}scramble`
  );
};

module.exports = { commands, onMessage, isBlocked };
