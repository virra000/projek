// Seru-seruan tahap 8 (murni JavaScript, aman untuk nodejs-mobile). Semuanya cuma bercanda / permainan:
//   !mafia [join|mulai|status|batal]   game Mafia ala Werewolf (5-20 pemain). Peran dikirim lewat chat PRIBADI bot.
//   !bunuh <no>  !selidiki <no>  !lindungi <no>   aksi malam, diketik di chat pribadi bot (mafia / polisi / dokter)
//   !eksekusi <no>                    pemungutan suara siang hari, diketik di grup (0 = lewati)
//   !hack [@orang]                    "peretasan" palsu yang lucu (pura-pura, tidak meretas apa pun)
//   !santet [@orang]                  santet bercanda dengan efek receh
//   !pasanganhari                     pasangan hari ini (hasil sama sepanjang hari)
//   !sialhari                         anggota tersial & paling hoki hari ini (hasil sama sepanjang hari)
const crypto = require('crypto');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const pick = (a) => a[crypto.randomInt(a.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIB = 7 * 3600 * 1000;
const today = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const shuffle = (a) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const seeded = (key) => crypto.createHash('sha1').update(key).digest().readUInt32BE(0) / 0xffffffff;

const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const say = (sock, jid, text, mentions) =>
  sock.sendMessage(jid, mentions && mentions.length ? { text, mentions } : { text }).catch(() => null);
const onlyGroup = (sock, msg) => send(sock, msg, '👥 Fitur ini cuma seru kalau dimainkan di grup. Ajak Romabot ke grupmu, ya!');

function ctxInfo(msg) {
  const m = msg.message || {};
  return (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
}
function targets(msg) {
  const ci = ctxInfo(msg);
  const l = (ci.mentionedJid || []).slice();
  if (!l.length && ci.participant) l.push(ci.participant);
  return l;
}
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
async function members(sock, msg) {
  if (!isGroup(msg)) return null;
  try {
    const meta = await sock.groupMetadata(msg.key.remoteJid);
    const me = digits(sock.user && sock.user.id);
    return meta.participants.map((p) => p.id).filter((id) => id && digits(id) !== me);
  } catch (_) {
    return null;
  }
}

// Semua angka (nomor / ID) yang mungkin milik pengirim pesan, di grup maupun chat pribadi
function senderDigits(msg) {
  const k = msg.key || {};
  return new Set(
    [k.participant, k.participantAlt, k.participantPn, k.senderPn, k.remoteJid, k.remoteJidAlt]
      .filter((j) => j && !String(j).endsWith('@g.us'))
      .map(digits)
      .filter(Boolean)
  );
}
const realJid = (msg) => {
  // utamakan JID nomor telepon (bukan @lid) supaya DM & mention pasti sampai
  const k = msg.key || {};
  const c = [k.participantPn, k.participantAlt, k.participant, k.senderPn].filter(Boolean);
  return c.find((j) => String(j).endsWith('@s.whatsapp.net')) || c[0] || k.remoteJid;
};

// ====================================================================
//  PRANK: !hack
// ====================================================================
const HACK_STEPS = [
  (t) => `💻 Memulai peretasan ${t}...`,
  () => '🔓 Menembus firewall... [████░░░░░░] 40%',
  () => '📂 Mengambil galeri... ditemukan 4.231 foto kucing dan 1 foto mantan',
  () => '🔍 Membaca riwayat pencarian... "cara bilang aku baik-baik saja"',
  () => '💬 Membuka chat... 87 pesan "p" belum dibalas',
  () => '💸 Memeriksa saldo... Rp 3.500, sisa buat gorengan',
  () => '🧠 Mengunduh isi kepala... 90% mikirin makan, 10% mikirin tugas',
  () => '✅ [██████████] 100% Peretasan SELESAI!',
];
const HACK_END = [
  'Hasil akhir: orangnya baik, cuma lagi kurang tidur. Ini cuma bercanda ya, tidak ada yang benar-benar diretas! 😂',
  'Kesimpulan: data paling berharga yang ditemukan adalah stok mie instan. Bercanda doang kok! 😂',
  'Laporan: tidak ada rahasia berbahaya, cuma 12 aplikasi diet yang tidak pernah dibuka. Hanya hiburan! 😂',
];
async function hack({ sock, msg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  let who = targets(msg)[0];
  if (!who) {
    const m = await members(sock, msg);
    who = m && m.length ? pick(m) : senderJid(msg);
  }
  for (const f of HACK_STEPS) {
    await send(sock, msg, f(tag(who)), [who]);
    await sleep(1100);
  }
  return send(sock, msg, pick(HACK_END));
}

// ====================================================================
//  PRANK: !santet
// ====================================================================
const SANTET = [
  'sinyal HP-nya hilang tepat saat lagi seru-serunya',
  'kuota habis persis saat video mau selesai buffering',
  'dichat "p" doang sama gebetan, tanpa lanjutan',
  'sandal jepitnya putus pas lagi jalan di depan banyak orang',
  'ketemu jaringan 4G tapi loading-nya 3G',
  'baterai tinggal 1% dan charger ketinggalan',
  'kentut pelan tapi suaranya kedengaran satu RT',
  'es tehnya jatuh sebelum diminum, tinggal gelasnya',
  'lupa password akun yang baru dibuat kemarin',
  'ditanyain "udah makan?" tapi yang nanya bukan yang diharapkan',
  'notifikasi grup masuk 500 pesan padahal baru ditinggal tidur 5 menit',
  'kursi yang mau diduduki ditarik angin (cuma ilusi, tapi kagetnya nyata)',
];
const SANTET_NOTE = ['Santet bantal, cuma bercanda! 🧸', 'Efek hilang dalam 5 menit, atau kalau sudah dapat traktiran. 😂', 'Tangkal dengan bilang "amit-amit" tiga kali. 🙏'];
async function santet({ sock, msg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  let who = targets(msg)[0];
  if (!who) {
    const m = await members(sock, msg);
    who = m && m.length ? pick(m) : senderJid(msg);
  }
  const me = senderJid(msg);
  await send(sock, msg, `🔮 ${tag(me)} mengirim santet kepada ${tag(who)}...\n_komat-kamit_ 🕯️`, [me, who]);
  await sleep(1500);
  const eff = shuffle(SANTET).slice(0, 3);
  return send(sock, msg, `💥 *SANTET KENA!* ${tag(who)} akan mengalami:\n` + eff.map((e, i) => `${i + 1}. ${e}`).join('\n') + `\n\n${pick(SANTET_NOTE)}`, [who]);
}

// ====================================================================
//  Harian: !pasanganhari, !sialhari (hasil sama sepanjang hari per grup)
// ====================================================================
function orderByDay(list, jid, salt) {
  return list
    .map((id) => ({ id, r: seeded(`${today()}|${jid}|${salt}|${digits(id)}`) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.id);
}
async function pasanganhari({ sock, msg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const m = await members(sock, msg);
  if (!m || m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk dipasangkan.');
  const [a, b] = orderByDay(m, msg.key.remoteJid, 'pair');
  const pct = 50 + Math.floor(seeded(`${today()}|${digits(a)}|${digits(b)}`) * 51);
  const note = pct >= 90 ? 'Takdir banget, tinggal tentuin tanggalnya! 💍' : pct >= 75 ? 'Cocok banget, tinggal pdkt yang serius. 💕' : 'Lumayan, asal rajin traktir. 😂';
  return send(sock, msg, `💞 *PASANGAN HARI INI* (${today()})\n${tag(a)} ❤️ ${tag(b)}\nKecocokan: *${pct}%*\n${note}\n_Hasilnya tetap sama sampai besok, cuma hiburan!_`, [a, b]);
}
async function sialhari({ sock, msg }) {
  if (!isGroup(msg)) return onlyGroup(sock, msg);
  const m = await members(sock, msg);
  if (!m || m.length < 2) return send(sock, msg, 'Anggota grup kurang untuk diundi.');
  const o = orderByDay(m, msg.key.remoteJid, 'luck');
  const sial = o[0];
  const hoki = o[o.length - 1];
  return send(
    sock,
    msg,
    `🍀 *RAMALAN HARI INI* (${today()})\n😭 Tersial: ${tag(sial)} - ${pick(SANTET)}\n🤑 Paling hoki: ${tag(hoki)} - bakal ketemu diskon dan gorengan gratis\n_Cuma hiburan, hasilnya sama sampai besok!_`,
    [sial, hoki]
  );
}

// ====================================================================
//  MAFIA (Werewolf ringan)
// ====================================================================
const games = new Map(); // jid grup -> game
const MIN_P = 5;
const MAX_P = 20;
const LOBBY_MS = 10 * 60 * 1000;
const NIGHT_MS = 75 * 1000;
const VOTE_MS = 100 * 1000;
const WIN_COINS = 150;
const ROLE_NAME = { mafia: '🔪 MAFIA', polisi: '👮 POLISI', dokter: '💉 DOKTER', warga: '🧑‍🌾 WARGA' };

function rolesFor(n) {
  const mafia = n >= 15 ? 4 : n >= 10 ? 3 : n >= 7 ? 2 : 1;
  const arr = Array(mafia).fill('mafia');
  arr.push('polisi');
  if (n >= 6) arr.push('dokter');
  while (arr.length < n) arr.push('warga');
  return shuffle(arr);
}
const alive = (g) => g.players.filter((p) => p.alive);
const listText = (g, onlyAlive = true) =>
  g.players
    .map((p, i) => ({ p, n: i + 1 }))
    .filter((x) => !onlyAlive || x.p.alive)
    .map((x) => `${x.n}. ${tag(x.p.jid)}${x.p.alive ? '' : ' ☠️'}`)
    .join('\n');
const mentionsOf = (g, onlyAlive = true) => g.players.filter((p) => !onlyAlive || p.alive).map((p) => p.jid);
const findByDigits = (g, set) => g.players.find((p) => [...set].some((d) => p.ids.has(d)));
function clearTimer(g) {
  if (g.timer) clearTimeout(g.timer);
  g.timer = null;
}
function setTimer(g, ms, fn) {
  clearTimer(g);
  g.timer = setTimeout(() => {
    fn().catch((e) => console.log('Gagal proses mafia:', e.message));
  }, ms);
  if (g.timer.unref) g.timer.unref();
}
function endGame(g) {
  clearTimer(g);
  games.delete(g.jid);
}
function winner(g) {
  const a = alive(g);
  const m = a.filter((p) => p.role === 'mafia').length;
  if (m === 0) return 'warga';
  if (m >= a.length - m) return 'mafia';
  return null;
}
async function finish(sock, g, side) {
  const winners = g.players.filter((p) => (side === 'mafia') === (p.role === 'mafia'));
  let coinNote = '';
  try {
    const eco = require('./grupseru6').coins;
    winners.forEach((p) => eco.addCoins(p.jid, WIN_COINS));
    coinNote = `\n🪙 Pemenang dapat +${WIN_COINS} koin Roma.`;
  } catch (_) {}
  await say(
    sock,
    g.jid,
    `🏁 *GAME MAFIA SELESAI*\n${side === 'mafia' ? '🔪 *MAFIA MENANG!* Kota sudah dikuasai.' : '🎉 *WARGA MENANG!* Semua mafia berhasil dibasmi.'}\n\n` +
      '*Peran semua pemain:*\n' +
      g.players.map((p) => `${ROLE_NAME[p.role]} ${tag(p.jid)}${p.alive ? '' : ' ☠️'}`).join('\n') +
      coinNote,
    mentionsOf(g, false)
  );
  endGame(g);
}

function nightPrompt(g, p) {
  const a = alive(g);
  const lst = a.map((x) => `${g.players.indexOf(x) + 1}. +${digits(x.jid)}`).join('\n');
  if (p.role === 'mafia') {
    const mates = g.players.filter((x) => x.role === 'mafia' && x !== p).map((x) => `+${digits(x.jid)}`);
    return `🌙 *Malam ${g.day}* - kamu MAFIA${mates.length ? ` (rekan: ${mates.join(', ')})` : ''}\nPilih korban: *!bunuh <no>*\n${lst}`;
  }
  if (p.role === 'polisi') return `🌙 *Malam ${g.day}* - kamu POLISI\nSelidiki satu orang: *!selidiki <no>*\n${lst}`;
  if (p.role === 'dokter') return `🌙 *Malam ${g.day}* - kamu DOKTER\nLindungi satu orang (boleh diri sendiri): *!lindungi <no>*\n${lst}`;
  return null;
}
async function dm(sock, p, text) {
  try {
    await sock.sendMessage(p.dm, { text });
    return true;
  } catch (_) {
    return false;
  }
}

async function startNight(sock, g) {
  g.state = 'night';
  g.night = { kills: new Map(), save: null, check: null };
  await say(
    sock,
    g.jid,
    `🌙 *MALAM ${g.day} TIBA*\nSemua tidur... Mafia, polisi, dan dokter: cek chat PRIBADI bot dan pilih aksimu dalam ${NIGHT_MS / 1000} detik.\n\n*Masih hidup:*\n${listText(g)}`,
    mentionsOf(g)
  );
  for (const p of alive(g)) {
    const t = nightPrompt(g, p);
    if (t) await dm(sock, p, t);
  }
  setTimer(g, NIGHT_MS, () => endNight(sock, g));
}
const nightDone = (g) => {
  const a = alive(g);
  const mafias = a.filter((p) => p.role === 'mafia');
  if (mafias.some((p) => !g.night.kills.has(p))) return false;
  if (a.some((p) => p.role === 'polisi') && !g.night.check) return false;
  if (a.some((p) => p.role === 'dokter') && !g.night.save) return false;
  return true;
};
async function endNight(sock, g) {
  if (g.state !== 'night') return;
  clearTimer(g);
  const tally = new Map();
  for (const t of g.night.kills.values()) tally.set(t, (tally.get(t) || 0) + 1);
  let victim = null;
  if (tally.size) {
    const max = Math.max(...tally.values());
    victim = pick([...tally.entries()].filter(([, c]) => c === max).map(([t]) => t));
  }
  let text = `☀️ *PAGI HARI KE-${g.day}*\n`;
  if (victim && victim !== g.night.save) {
    victim.alive = false;
    text += `😱 ${tag(victim.jid)} ditemukan tewas semalam! Ternyata dia ${ROLE_NAME[victim.role]}.`;
  } else {
    text += '😌 Semalam tidak ada yang tewas.';
  }
  await say(sock, g.jid, text, [victim ? victim.jid : null].filter(Boolean));
  const w = winner(g);
  if (w) return finish(sock, g, w);
  g.state = 'vote';
  g.votes = new Map();
  await say(
    sock,
    g.jid,
    `🗳️ *DISKUSI & PEMUNGUTAN SUARA*\nTentukan siapa yang dicurigai mafia, lalu ketik *!eksekusi <no>* di grup ini (0 = tidak ada yang dieksekusi). Waktu ${VOTE_MS / 1000} detik.\n\n${listText(g)}`,
    mentionsOf(g)
  );
  setTimer(g, VOTE_MS, () => endVote(sock, g));
}
async function endVote(sock, g) {
  if (g.state !== 'vote') return;
  clearTimer(g);
  const tally = new Map();
  for (const t of g.votes.values()) if (t) tally.set(t, (tally.get(t) || 0) + 1);
  let out = null;
  let tie = false;
  if (tally.size) {
    const max = Math.max(...tally.values());
    const top = [...tally.entries()].filter(([, c]) => c === max);
    if (top.length === 1) out = top[0][0];
    else tie = true;
  }
  const rekap = tally.size ? [...tally.entries()].map(([p, c]) => `${tag(p.jid)}: ${c} suara`).join('\n') : 'Tidak ada suara masuk.';
  if (out) {
    out.alive = false;
    await say(sock, g.jid, `⚖️ *HASIL VOTING*\n${rekap}\n\n🪢 ${tag(out.jid)} dieksekusi warga. Ternyata dia ${ROLE_NAME[out.role]}!`, [out.jid]);
  } else {
    await say(sock, g.jid, `⚖️ *HASIL VOTING*\n${rekap}\n\n${tie ? 'Suara seri, tidak ada yang dieksekusi.' : 'Tidak ada yang dieksekusi.'}`, tally.size ? [...tally.keys()].map((p) => p.jid) : []);
  }
  const w = winner(g);
  if (w) return finish(sock, g, w);
  g.day++;
  return startNight(sock, g);
}

async function mafia({ sock, msg, args, cfg, isOwner }) {
  if (!isGroup(msg)) return send(sock, msg, '🔪 Game Mafia dimainkan di grup. Mulai dengan !mafia di grup, peran dikirim lewat chat pribadi.');
  const jid = msg.key.remoteJid;
  const p = cfg.prefix;
  const sub = (args[0] || '').toLowerCase();
  const g = games.get(jid);
  const me = senderJid(msg);

  if (!sub) {
    if (g) return send(sock, msg, `Game mafia sudah ${g.state === 'lobby' ? 'dibuka, ketik ' + p + 'mafia join' : 'berjalan (' + p + 'mafia status)'}.`);
    const ng = { jid, host: me, hostIds: senderDigits(msg), state: 'lobby', players: [], day: 1, timer: null };
    games.set(jid, ng);
    setTimer(ng, LOBBY_MS, async () => {
      if (games.get(jid) === ng && ng.state === 'lobby') {
        games.delete(jid);
        await say(sock, jid, '⌛ Lobi mafia ditutup karena tidak dimulai dalam 10 menit.');
      }
    });
    ng.players.push({ jid: realJid(msg), dm: realJid(msg), ids: senderDigits(msg), alive: true, role: null });
    return send(
      sock,
      msg,
      `🔪 *GAME MAFIA DIBUKA!* (${MIN_P}-${MAX_P} pemain)\nHost: ${tag(me)}\nIkut: *${p}mafia join*\nMulai (host): *${p}mafia mulai*\n\n` +
        'Cara main: peran (mafia/polisi/dokter/warga) dikirim lewat chat PRIBADI bot, jadi pastikan bisa menerima pesan dari bot. Malam hari mafia memilih korban, polisi menyelidiki, dokter melindungi. Siang hari semua voting siapa yang dieksekusi. Warga menang kalau semua mafia habis, mafia menang kalau jumlahnya menyamai warga.\n\n' +
        `Pemain (1): ${tag(me)}`,
      [me]
    );
  }

  if (sub === 'join' || sub === 'ikut') {
    if (!g || g.state !== 'lobby') return send(sock, msg, `Belum ada lobi mafia. Buka dengan ${p}mafia.`);
    if (findByDigits(g, senderDigits(msg))) return send(sock, msg, 'Kamu sudah terdaftar.');
    if (g.players.length >= MAX_P) return send(sock, msg, `Pemain sudah penuh (${MAX_P}).`);
    g.players.push({ jid: realJid(msg), dm: realJid(msg), ids: senderDigits(msg), alive: true, role: null });
    return send(sock, msg, `✅ ${tag(me)} ikut main. Pemain: ${g.players.length}`, [me]);
  }

  if (sub === 'status' || sub === 'cek') {
    if (!g) return send(sock, msg, `Tidak ada game mafia. Buka dengan ${p}mafia.`);
    const st = { lobby: 'menunggu pemain', night: `malam ke-${g.day}`, vote: `siang ke-${g.day} (voting)` }[g.state];
    return send(sock, msg, `🔪 *Mafia: ${st}*\n${g.state === 'lobby' ? g.players.map((x, i) => `${i + 1}. ${tag(x.jid)}`).join('\n') : listText(g, false)}`, mentionsOf(g, false));
  }

  if (sub === 'batal' || sub === 'stop') {
    if (!g) return send(sock, msg, 'Tidak ada game mafia.');
    const canStop = isOwner || [...senderDigits(msg)].some((d) => g.hostIds.has(d));
    let admin = false;
    if (!canStop) {
      try {
        const meta = await sock.groupMetadata(jid);
        const ids = senderDigits(msg);
        admin = meta.participants.some((x) => x.admin && [x.id, x.lid, x.phoneNumber].filter(Boolean).map(digits).some((d) => ids.has(d)));
      } catch (_) {}
    }
    if (!canStop && !admin) return send(sock, msg, 'Hanya host, admin grup, atau owner yang bisa membatalkan.');
    endGame(g);
    return send(sock, msg, '🛑 Game mafia dibatalkan.');
  }

  if (sub === 'mulai' || sub === 'start') {
    if (!g || g.state !== 'lobby') return send(sock, msg, `Belum ada lobi mafia. Buka dengan ${p}mafia.`);
    if (![...senderDigits(msg)].some((d) => g.hostIds.has(d)) && !isOwner) return send(sock, msg, 'Hanya host yang bisa memulai.');
    if (g.players.length < MIN_P) return send(sock, msg, `Minimal ${MIN_P} pemain (sekarang ${g.players.length}).`);
    clearTimer(g);
    const roles = rolesFor(g.players.length);
    g.players.forEach((pl, i) => (pl.role = roles[i]));
    // kirim peran lewat chat pribadi; kalau ada yang gagal, game dibatalkan supaya adil
    const failed = [];
    for (const pl of g.players) {
      const info = {
        mafia: 'Kamu *MAFIA* 🔪. Bunuh warga tiap malam tanpa ketahuan. Menang kalau jumlah mafia menyamai warga.',
        polisi: 'Kamu *POLISI* 👮. Tiap malam selidiki satu orang untuk tahu dia mafia atau bukan.',
        dokter: 'Kamu *DOKTER* 💉. Tiap malam lindungi satu orang dari serangan mafia.',
        warga: 'Kamu *WARGA* 🧑‍🌾. Cari tahu siapa mafia lewat diskusi, lalu voting di grup.',
      }[pl.role];
      const ok = await dm(sock, pl, `🔪 *GAME MAFIA* (${g.players.length} pemain)\n${info}\n\nJangan kasih tahu siapa pun perannya!`);
      if (!ok) failed.push(pl);
      await sleep(400);
    }
    if (failed.length) {
      endGame(g);
      return send(sock, msg, `❌ Gagal kirim peran ke: ${failed.map((x) => tag(x.jid)).join(', ')}.\nMereka perlu chat bot dulu di pribadi (kirim "hai" ke bot), lalu buka ulang ${p}mafia.`, failed.map((x) => x.jid));
    }
    const mafiaN = g.players.filter((x) => x.role === 'mafia').length;
    await send(sock, msg, `🎬 *GAME MAFIA DIMULAI!* ${g.players.length} pemain: ${mafiaN} mafia, 1 polisi${g.players.length >= 6 ? ', 1 dokter' : ''}, sisanya warga.\nPeran sudah dikirim lewat chat pribadi, cek sekarang!`);
    return startNight(sock, g);
  }

  return send(sock, msg, `Pakai: ${p}mafia, ${p}mafia join, ${p}mafia mulai, ${p}mafia status, ${p}mafia batal`);
}

// Aksi malam (diketik di chat pribadi bot)
function nightAction(role, label, store) {
  return async ({ sock, msg, args, cfg }) => {
    if (isGroup(msg)) return send(sock, msg, `🤫 Perintah ini diketik di chat PRIBADI bot supaya rahasia, bukan di grup.`);
    const ids = senderDigits(msg);
    const g = [...games.values()].find((x) => x.state === 'night' && findByDigits(x, ids));
    if (!g) return send(sock, msg, 'Kamu tidak sedang ikut game mafia yang sedang malam hari.');
    const pl = findByDigits(g, ids);
    if (pl.role !== role) return send(sock, msg, `Perintah ini khusus ${ROLE_NAME[role]}.`);
    if (!pl.alive) return send(sock, msg, 'Kamu sudah tewas.');
    const n = parseInt(args[0], 10);
    const target = g.players[n - 1];
    if (!target || !target.alive) return send(sock, msg, `Pilih nomor pemain yang masih hidup. Contoh: ${cfg.prefix}${label} 2`);
    if (role === 'mafia' && target.role === 'mafia') return send(sock, msg, 'Tidak bisa membunuh sesama mafia.');
    if (role === 'mafia') {
      g.night.kills.set(pl, target);
      for (const m of g.players.filter((x) => x.role === 'mafia' && x !== pl && x.alive)) await dm(sock, m, `🔪 Rekanmu memilih korban: nomor ${n}`);
      await send(sock, msg, `🔪 Korban dipilih: ${n}. (Bisa diganti sebelum malam berakhir)`);
    } else if (role === 'polisi') {
      if (g.night.check) return send(sock, msg, 'Kamu sudah menyelidiki malam ini.');
      g.night.check = target;
      await send(sock, msg, `👮 Hasil penyelidikan nomor ${n}: dia ${target.role === 'mafia' ? '*MAFIA* 🔪' : '*bukan mafia* ✅'}.`);
    } else {
      if (g.night.save) return send(sock, msg, 'Kamu sudah memilih malam ini.');
      g.night.save = target;
      await send(sock, msg, `💉 Kamu melindungi nomor ${n} malam ini.`);
    }
    if (nightDone(g)) await endNight(sock, g);
  };
}

async function eksekusi({ sock, msg, args, cfg }) {
  if (!isGroup(msg)) return send(sock, msg, 'Voting eksekusi diketik di grup, bukan di chat pribadi.');
  const g = games.get(msg.key.remoteJid);
  if (!g || g.state !== 'vote') return send(sock, msg, 'Belum waktunya voting (atau tidak ada game mafia).');
  const pl = findByDigits(g, senderDigits(msg));
  if (!pl || !pl.alive) return send(sock, msg, 'Hanya pemain yang masih hidup yang bisa voting.');
  const n = parseInt(args[0], 10);
  if (Number.isNaN(n) || n < 0 || n > g.players.length) return send(sock, msg, `Format: ${cfg.prefix}eksekusi <no> (0 = lewati)`);
  const target = n === 0 ? null : g.players[n - 1];
  if (target && !target.alive) return send(sock, msg, 'Pemain itu sudah tewas.');
  g.votes.set(pl, target);
  await send(sock, msg, `🗳️ ${tag(pl.jid)} ${target ? 'memilih ' + tag(target.jid) : 'melewati suara'}. (${g.votes.size}/${alive(g).length} sudah memilih)`, [pl.jid, target && target.jid].filter(Boolean));
  if (g.votes.size >= alive(g).length) await endVote(sock, g);
}

const commands = {
  hack,
  santet,
  pasanganhari,
  sialhari,
  mafia,
  bunuh: nightAction('mafia', 'bunuh'),
  selidiki: nightAction('polisi', 'selidiki'),
  lindungi: nightAction('dokter', 'lindungi'),
  eksekusi,
};

module.exports = { commands, _games: games, _rolesFor: rolesFor, _winner: winner };
