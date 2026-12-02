// Game seru ramai-ramai: BOM WAKTU / KENTANG PANAS (murni JavaScript, tanpa koin/ekonomi).
//   !bom            buka pendaftaran (semua ketik "ikut"), lalu bom mulai berpindah-pindah
//   !bom mulai      mulai sebelum waktu pendaftaran habis (hanya pembuka lobi)
//   !bom stop       hentikan permainan (pembuka lobi / admin / owner mengikuti aturan handler)
//   !bom status     lihat siapa yang masih hidup & siapa pegang bom
// Aturan: yang memegang bom HARUS segera mengoper ke pemain lain dengan mengetik "oper @nama"
// (atau balas pesan pemain itu dengan "oper"). Sumbu bom tersembunyi dan acak; yang memegang saat
// meledak (atau kelamaan menahan) gugur. Tiap pemain punya 1 perisai 🛡️ yang otomatis menyelamatkan sekali.
// Tidak boleh langsung mengoper balik ke orang yang baru mengoper ke kamu. Yang terakhir hidup menang.
const crypto = require('crypto');

const rnd = (n) => crypto.randomInt(n);
const pick = (a) => a[rnd(a.length)];
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};

const MIN = 3;
const MAX = 12;
const LOBBY_MS = 45000;
const games = new Map(); // chat -> game

const BENDA = ['💣 Bom', '🧨 Dinamit', '🍠 Kentang panas', '🎂 Kue ulang tahun berapi', '🥚 Telur busuk raksasa', '🔥 Bola api', '🎈 Balon super tegang'];
const LEDAK = ['💥 DUARRR!', '💥 BOOM! Asap di mana-mana!', '💥 KABOOM!', '💥 Meledak berkeping-keping!'];

function ids(msg) {
  return [msg.key.participant, msg.key.participantAlt, msg.key.participantPn, msg.key.senderPn, msg.key.remoteJid]
    .filter((j) => j && !String(j).endsWith('@g.us'))
    .map(digits)
    .filter(Boolean);
}
function ctxInfo(msg) {
  const m = msg.message || {};
  const c = m.ephemeralMessage ? m.ephemeralMessage.message || {} : m;
  return (c.extendedTextMessage || c.imageMessage || c.videoMessage || {}).contextInfo || {};
}

const say = (g, text, mentions) =>
  g.sock.sendMessage(g.chat, mentions && mentions.length ? { text, mentions } : { text }).catch(() => null);
const tag = (g, id) => '@' + id;
const jidOf = (g, id) => g.players.get(id).jid;
const alive = (g) => [...g.players.values()].filter((p) => p.alive);
const aliveIds = (g) => alive(g).map((p) => p.id);
const mentionsOf = (g, idList) => idList.map((i) => jidOf(g, i));
const listText = (g) =>
  alive(g)
    .map((p) => `${p.id === g.holder ? '💣' : '🙂'} ${tag(g, p.id)}${p.shield ? ' 🛡️' : ''}`)
    .join('\n');

function clearTimers(g) {
  for (const k of ['lobbyTimer', 'fuseTimer', 'holdTimer', 'warnTimer', 'nextTimer']) {
    if (g[k]) clearTimeout(g[k]);
    g[k] = null;
  }
}

function holdMs(g) {
  const n = alive(g).length;
  return n > 6 ? 20000 : n > 3 ? 15000 : 11000;
}

function addPlayer(g, msg) {
  const all = ids(msg);
  if (!all.length) return null;
  for (const a of all) if (g.alias.has(a)) return { dup: true, id: g.alias.get(a) };
  const id = all[0];
  g.players.set(id, { id, jid: msg.key.participant || msg.key.remoteJid, alive: true, shield: true });
  for (const a of all) g.alias.set(a, id);
  return { id };
}

function startGame(g) {
  if (g.phase !== 'lobby') return;
  if (g.lobbyTimer) clearTimeout(g.lobbyTimer);
  if (g.players.size < MIN) {
    games.delete(g.chat);
    return say(g, `😕 Pemain kurang (butuh minimal ${MIN}). Permainan dibatalkan.`);
  }
  g.phase = 'play';
  g.round = 0;
  say(
    g,
    `🎮 *BOM WAKTU DIMULAI!* ${g.players.size} pemain, masing-masing punya 1 perisai 🛡️\n\n` +
      `Yang memegang bom harus cepat mengetik *oper @nama* (atau balas pesan pemain itu dengan *oper*).\n` +
      `Sumbunya tersembunyi... jangan sampai kamu yang memegang saat meledak! ⏳`,
    mentionsOf(g, [...g.players.keys()])
  );
  g.nextTimer = later(() => newBomb(g, null), 3000);
}

function newBomb(g, from) {
  if (g.phase !== 'play') return;
  const pool = aliveIds(g).filter((i) => i !== from);
  const holder = pick(pool.length ? pool : aliveIds(g));
  g.round++;
  g.holder = holder;
  g.prev = null;
  g.benda = pick(BENDA);
  const fuse = 15000 + rnd(30000);
  armTimers(g, fuse);
  say(
    g,
    `${g.benda} muncul di tangan ${tag(g, holder)}!\nCepat *oper @nama*! (${Math.round(holdMs(g) / 1000)} detik)\n\n${listText(g)}`,
    mentionsOf(g, aliveIds(g))
  );
}

function armTimers(g, fuse) {
  if (g.fuseTimer) clearTimeout(g.fuseTimer);
  if (g.warnTimer) clearTimeout(g.warnTimer);
  g.fuseEnd = Date.now() + fuse;
  g.fuseTimer = later(() => explode(g, 'sumbu habis'), fuse);
  if (fuse > 14000) g.warnTimer = later(() => say(g, '🔥 Sumbunya tinggal sedikit... *tsss...*'), fuse - 6000);
  rearmHold(g);
}
function rearmHold(g) {
  if (g.holdTimer) clearTimeout(g.holdTimer);
  g.holdTimer = later(() => explode(g, 'kelamaan menahan'), holdMs(g));
}

function explode(g, why) {
  if (g.phase !== 'play') return;
  clearTimers(g);
  const p = g.players.get(g.holder);
  g.holder = null; // jeda antar-ronde: tidak ada yang bisa mengoper
  if (!p) return;
  const boom = pick(LEDAK);
  if (p.shield) {
    p.shield = false;
    say(g, `${boom}\n🛡️ Perisai ${tag(g, p.id)} pecah dan menyelamatkannya (${why})! Perisainya sekarang habis.`, [p.jid]);
    g.nextTimer = later(() => newBomb(g, p.id), 3500);
    return;
  }
  p.alive = false;
  const left = alive(g);
  if (left.length <= 1) {
    const w = left[0];
    games.delete(g.chat);
    return say(
      g,
      `${boom}\n☠️ ${tag(g, p.id)} gugur (${why})!\n\n🏆 *PEMENANG: ${w ? tag(g, w.id) : '-'}* — pemain terakhir yang selamat! 🎉\nMain lagi: !bom`,
      [p.jid].concat(w ? [w.jid] : [])
    );
  }
  say(g, `${boom}\n☠️ ${tag(g, p.id)} gugur (${why})! Sisa ${left.length} pemain.`, [p.jid]);
  g.nextTimer = later(() => newBomb(g, p.id), 3500);
}

function tryPass(g, msg, text) {
  const me = ids(msg).map((a) => g.alias.get(a)).find(Boolean);
  if (!me || !g.holder || me !== g.holder || !g.players.get(me).alive) return false;
  if (!/^[.!#/]?\s*(oper|lempar|kasih|buang|kirim|lempar)\b/i.test(text.trim())) return false;
  const ci = ctxInfo(msg);
  const cands = [...(ci.mentionedJid || []), ci.participant].filter(Boolean).map(digits);
  let to = null;
  for (const c of cands) {
    const id = g.alias.get(c);
    if (id && g.players.get(id).alive) {
      to = id;
      break;
    }
  }
  if (!to) {
    say(g, `❓ ${tag(g, me)} sebut pemain yang masih hidup: *oper @nama* (atau balas pesannya).`, [jidOf(g, me)]);
    return true;
  }
  if (to === me) {
    say(g, `🙃 ${tag(g, me)} tidak bisa mengoper ke diri sendiri!`, [jidOf(g, me)]);
    return true;
  }
  if (g.prev === to) {
    say(g, `🚫 ${tag(g, me)} tidak boleh langsung mengoper balik ke ${tag(g, to)}!`, [jidOf(g, me), jidOf(g, to)]);
    return true;
  }
  g.holder = to;
  g.prev = me;
  rearmHold(g);
  const left = Math.max(0, g.fuseEnd - Date.now());
  const extra = left < 5000 ? '\n😰 Rasanya sebentar lagi meledak!' : '';
  say(g, `${g.benda.split(' ')[0]} ${tag(g, me)} ➜ ${tag(g, to)}! (${Math.round(holdMs(g) / 1000)} detik)${extra}`, [jidOf(g, me), jidOf(g, to)]);
  return true;
}

async function onMessage({ sock, msg, text }) {
  if (!isGroup(msg) || msg.key.fromMe) return false;
  const g = games.get(msg.key.remoteJid);
  if (!g) return false;
  g.sock = sock;
  const t = String(text || '').trim();
  if (g.phase === 'lobby') {
    if (!/^[.!#/]?\s*ikut\b/i.test(t)) return false;
    if (g.players.size >= MAX) {
      say(g, `Pemain sudah penuh (maks ${MAX}).`);
      return true;
    }
    const r = addPlayer(g, msg);
    if (r && !r.dup) say(g, `✅ ${tag(g, r.id)} ikut! (${g.players.size}/${MAX}) Pemain lain ketik *ikut*.`, [jidOf(g, r.id)]);
    return true;
  }
  if (g.phase === 'play') return tryPass(g, msg, t);
  return false;
}

const bom = async ({ sock, msg, args, reply, cfg }) => {
  if (!isGroup(msg)) return reply('💣 Bom Waktu dimainkan ramai-ramai di grup (minimal 3 orang).');
  const chat = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const g = games.get(chat);
  const sender = ids(msg);
  if (sub === 'stop' || sub === 'batal') {
    if (!g) return reply('Tidak ada permainan bom yang berjalan.');
    const owner = g.starter && sender.includes(g.starter);
    if (!owner) return reply('Hanya pembuka permainan yang bisa menghentikannya.');
    clearTimers(g);
    games.delete(chat);
    return reply('🛑 Permainan bom dihentikan.');
  }
  if (sub === 'status' || sub === 'cek') {
    if (!g) return reply(`Belum ada permainan. Mulai dengan ${cfg.prefix}bom`);
    if (g.phase === 'lobby') return reply(`⏳ Pendaftaran dibuka (${g.players.size}/${MAX}). Ketik *ikut*.`);
    return sock.sendMessage(chat, { text: `💣 Ronde ${g.round}. Pemegang bom: ${g.holder ? tag(g, g.holder) : '(bom baru sedang disiapkan)'}\n\n${listText(g)}`, mentions: mentionsOf(g, aliveIds(g)) }, { quoted: msg });
  }
  if (sub === 'mulai') {
    if (!g || g.phase !== 'lobby') return reply(`Tidak ada pendaftaran. Buka dulu dengan ${cfg.prefix}bom`);
    if (!(g.starter && sender.includes(g.starter))) return reply('Hanya pembuka permainan yang bisa memulai lebih awal.');
    g.sock = sock;
    return startGame(g);
  }
  if (g) return reply(g.phase === 'lobby' ? 'Pendaftaran sedang dibuka, ketik *ikut*!' : 'Permainan bom masih berjalan. Lihat: ' + cfg.prefix + 'bom status');
  const ng = { chat, sock, phase: 'lobby', players: new Map(), alias: new Map(), starter: sender[0] || null };
  games.set(chat, ng);
  const r = addPlayer(ng, msg);
  ng.lobbyTimer = later(() => startGame(ng), LOBBY_MS);
  return sock.sendMessage(
    chat,
    {
      text:
        `💣 *BOM WAKTU / KENTANG PANAS*\nBom berpindah-pindah, yang memegangnya saat meledak GUGUR!\n\n` +
        `• Ketik *ikut* untuk bergabung (${MIN}-${MAX} pemain, ${Math.round(LOBBY_MS / 1000)} detik)\n` +
        `• Pegang bom? Ketik *oper @nama* secepatnya\n• Tiap pemain punya 1 perisai 🛡️\n\n` +
        `✅ ${r ? tag(ng, r.id) : ''} ikut. Pembuka bisa mulai lebih awal: ${cfg.prefix}bom mulai`,
      mentions: r ? [jidOf(ng, r.id)] : [],
    },
    { quoted: msg }
  );
};

const commands = { bom, bomwaktu: bom, kentang: bom };
const GAMES = new Set(['bom', 'bomwaktu', 'kentang']);

module.exports = { commands, GAMES, onMessage, _t: { games } };
