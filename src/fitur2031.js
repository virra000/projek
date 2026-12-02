// Game seru tahap 2031 (murni JavaScript, aman untuk nodejs-mobile). Memakai Koin Roma 🪙 (grupseru6.js).
//   hero        RPG petualang solo: berburu monster, naik level, beli senjata & zirah, lawan boss (data tersimpan)
//   balapkuda   balapan kuda ramai-ramai di grup: pasang taruhan, lihat balapan jalan, pemenang dapat ×4
//   labirin     cari jalan keluar labirin acak, gerak lewat w/a/s/d (boleh banyak sekaligus: dddssd)
const crypto = require('crypto');
const persist = require('./persist');

const rnd = (n) => crypto.randomInt(n);
const pick = (a) => a[rnd(a.length)];
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const fmt = (n) => Number(n).toLocaleString('id-ID');
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};

function coins() {
  try {
    return require('./grupseru6').coins;
  } catch (_) {
    return null;
  }
}
const balance = (jid) => {
  const c = coins();
  return c ? c.acct(jid).c : 0;
};
const addCoins = (jid, n) => {
  const c = coins();
  return c ? c.addCoins(jid, n) : 0;
};

// =====================================================================================================
// HERO (RPG)
// =====================================================================================================
const heroes = new Map(); // nomor -> data pahlawan
persist.register('hero', {
  dump: () => ({ heroes }),
  load: (d) => {
    for (const [k, v] of d.heroes || []) heroes.set(k, v);
  },
});

const MONSTERS = [
  ['Slime', '🟢'], ['Tikus Got', '🐀'], ['Goblin', '👺'], ['Serigala', '🐺'], ['Kelelawar Gua', '🦇'], ['Laba-laba Raksasa', '🕷️'],
  ['Skeleton', '💀'], ['Orc', '👹'], ['Zombie', '🧟'], ['Troll', '🧌'], ['Golem Batu', '🗿'], ['Harimau Bayangan', '🐯'],
];
const BOSSES = [['Raja Goblin', '👑'], ['Naga Api', '🐉'], ['Penyihir Kegelapan', '🧙'], ['Hantu Kuno', '👻'], ['Kraken', '🦑']];
const SHOP = [
  { id: 1, t: 'w', name: '🗡️ Pedang Kayu', v: 3, price: 60 },
  { id: 2, t: 'w', name: '⚔️ Pedang Besi', v: 7, price: 200 },
  { id: 3, t: 'w', name: '🔪 Katana Tajam', v: 14, price: 600 },
  { id: 4, t: 'w', name: '🐲 Pedang Naga', v: 25, price: 1800 },
  { id: 5, t: 'a', name: '🧥 Baju Kulit', v: 2, price: 60 },
  { id: 6, t: 'a', name: '🛡️ Baju Besi', v: 5, price: 200 },
  { id: 7, t: 'a', name: '🦾 Zirah Baja', v: 10, price: 600 },
  { id: 8, t: 'a', name: '🐉 Zirah Naga', v: 18, price: 1800 },
];

const need = (lv) => lv * 40;
function getHero(msg) {
  const id = digits(senderJid(msg));
  let h = heroes.get(id);
  if (!h) {
    h = { name: msg.pushName || 'Pahlawan ' + id.slice(-4), lv: 1, xp: 0, hp: 80, mhp: 80, atk: 8, def: 2, w: 0, a: 0, wins: 0, loss: 0, hunt: 0, rest: 0, boss: 0 };
    heroes.set(id, h);
  }
  return h;
}
const bar = (v, m, n = 10) => '🟥'.repeat(Math.max(0, Math.round((v / m) * n))) + '⬜'.repeat(n - Math.max(0, Math.round((v / m) * n)));
const wAtk = (h) => (SHOP.find((s) => s.id === h.w) || { v: 0 }).v;
const aDef = (h) => (SHOP.find((s) => s.id === h.a) || { v: 0 }).v;
const itemName = (id) => (SHOP.find((s) => s.id === id) || { name: '— (belum ada)' }).name;

function status(h, cfg) {
  return (
    `🧙 *${h.name}* — Level ${h.lv}\n❤️ ${h.hp}/${h.mhp} ${bar(h.hp, h.mhp)}\n✨ XP ${h.xp}/${need(h.lv)}\n` +
    `⚔️ Serangan ${h.atk + wAtk(h)} | 🛡️ Pertahanan ${h.def + aDef(h)}\nSenjata: ${itemName(h.w)}\nZirah: ${itemName(h.a)}\n` +
    `🏆 Menang ${h.wins} | 💀 Kalah ${h.loss}\n\n` +
    `${cfg.prefix}hero berburu | istirahat | boss | toko | beli <no>`
  );
}

function fight(h, mlv, mult) {
  const mhp = Math.round((25 + mlv * 16) * mult);
  const matk = Math.round((4 + mlv * 3.2) * (mult > 1 ? 1.1 : 1));
  const mdef = Math.round(mlv * 1.2);
  let hp = h.hp, mh = mhp;
  const log = [];
  let rounds = 0;
  while (hp > 0 && mh > 0 && rounds < 40) {
    rounds++;
    const dmg = Math.max(1, h.atk + wAtk(h) - Math.floor(mdef / 2) + rnd(5) - 2);
    const crit = rnd(100) < 12;
    const d1 = crit ? dmg * 2 : dmg;
    mh -= d1;
    if (rounds <= 3) log.push(`⚔️ Kamu menyerang${crit ? ' (KRITIS!)' : ''}: -${d1}`);
    if (mh <= 0) break;
    const ed = Math.max(1, matk - Math.floor((h.def + aDef(h)) / 2) + rnd(4) - 1);
    hp -= ed;
    if (rounds <= 3) log.push(`💢 Musuh membalas: -${ed}`);
  }
  return { win: mh <= 0 && hp > 0, hp: Math.max(0, hp), rounds, log };
}

function gainXp(h, xp) {
  h.xp += xp;
  let up = 0;
  while (h.xp >= need(h.lv)) {
    h.xp -= need(h.lv);
    h.lv++;
    h.mhp += 15;
    h.atk += 2;
    h.def += 1;
    h.hp = h.mhp;
    up++;
  }
  return up;
}

const hero = async ({ msg, args, reply, cfg }) => {
  const h = getHero(msg);
  const who = senderJid(msg);
  const a = (args[0] || '').toLowerCase();
  const now = Date.now();
  if (!a || a === 'status' || a === 'profil') return reply(status(h, cfg));

  if (a === 'istirahat' || a === 'heal') {
    if (h.hp >= h.mhp) return reply('❤️ HP-mu sudah penuh.');
    const wait = 120000 - (now - h.rest);
    if (wait > 0) return reply(`😴 Masih lelah, istirahat lagi ${Math.ceil(wait / 1000)} detik. Atau bayar 20 🪙: ${cfg.prefix}hero penyembuh`);
    h.hp = h.mhp;
    h.rest = now;
    return reply(`😴 Kamu tidur nyenyak. HP pulih penuh: ❤️ ${h.hp}/${h.mhp}`);
  }
  if (a === 'penyembuh') {
    if (h.hp >= h.mhp) return reply('❤️ HP-mu sudah penuh.');
    if (balance(who) < 20) return reply('Koinmu kurang (butuh 20 🪙).');
    addCoins(who, -20);
    h.hp = h.mhp;
    return reply(`🧪 Ramuan penyembuh diminum (-20 🪙). HP pulih penuh: ❤️ ${h.hp}/${h.mhp}`);
  }

  if (a === 'toko' || a === 'shop') {
    return reply(
      `🏪 *TOKO PAHLAWAN*\n*Senjata (serangan)*\n${SHOP.filter((s) => s.t === 'w').map((s) => `${s.id}. ${s.name} +${s.v} — ${fmt(s.price)} 🪙`).join('\n')}\n` +
        `*Zirah (pertahanan)*\n${SHOP.filter((s) => s.t === 'a').map((s) => `${s.id}. ${s.name} +${s.v} — ${fmt(s.price)} 🪙`).join('\n')}\n\nBeli: ${cfg.prefix}hero beli <nomor>  (saldomu ${fmt(balance(who))} 🪙)`
    );
  }
  if (a === 'beli') {
    const it = SHOP.find((s) => s.id === parseInt(args[1], 10));
    if (!it) return reply(`Nomor barang salah. Lihat daftar: ${cfg.prefix}hero toko`);
    const cur = it.t === 'w' ? h.w : h.a;
    if (cur === it.id) return reply('Barang itu sudah kamu pakai.');
    if (cur && SHOP.find((s) => s.id === cur).v >= it.v) return reply('Kamu sudah punya yang lebih bagus atau sama.');
    if (balance(who) < it.price) return reply(`Koinmu kurang (butuh ${fmt(it.price)} 🪙, saldo ${fmt(balance(who))}).`);
    addCoins(who, -it.price);
    if (it.t === 'w') h.w = it.id;
    else h.a = it.id;
    return reply(`✅ Kamu membeli ${it.name} (+${it.v} ${it.t === 'w' ? 'serangan' : 'pertahanan'}).`);
  }

  if (a === 'berburu' || a === 'boss') {
    const isBoss = a === 'boss';
    const cd = isBoss ? 600000 : 20000;
    const last = isBoss ? h.boss : h.hunt;
    if (now - last < cd) return reply(`⏳ Tunggu ${Math.ceil((cd - (now - last)) / 1000)} detik lagi.`);
    if (h.hp <= 0) return reply(`💀 HP-mu habis. Pulihkan dulu: ${cfg.prefix}hero istirahat`);
    if (isBoss && h.lv < 3) return reply('Boss baru bisa dilawan mulai level 3.');
    if (isBoss) h.boss = now;
    else h.hunt = now;
    const mlv = Math.max(1, h.lv + rnd(3) - 1);
    const [mn, me] = isBoss ? pick(BOSSES) : pick(MONSTERS);
    const r = fight(h, mlv, isBoss ? 1.7 : 1);
    h.hp = r.hp;
    const head = `${me} *${mn}* (Lv ${mlv})${isBoss ? ' 👑 BOSS' : ''}\n${r.log.join('\n')}${r.rounds > 3 ? `\n… (${r.rounds} ronde)` : ''}\n`;
    if (!r.win) {
      h.loss++;
      const lost = Math.min(balance(who), 10 + h.lv);
      if (lost) addCoins(who, -lost);
      return reply(`${head}\n💀 *KALAH!* Kamu pingsan${lost ? ` dan kehilangan ${lost} 🪙` : ''}.\nIstirahat: ${cfg.prefix}hero istirahat`);
    }
    h.wins++;
    const xp = (10 + mlv * 6) * (isBoss ? 4 : 1);
    const gold = (8 + rnd(10) + mlv * 3) * (isBoss ? 5 : 1);
    addCoins(who, gold);
    const up = gainXp(h, xp);
    return reply(`${head}\n🏆 *MENANG!* +${xp} XP, +${gold} 🪙\n❤️ ${h.hp}/${h.mhp}${up ? `\n🎉 NAIK LEVEL! Sekarang Lv ${h.lv} (HP, serangan, pertahanan naik, HP pulih penuh)` : ''}`);
  }
  return reply(`Perintah tidak dikenal.\n${cfg.prefix}hero | berburu | boss | istirahat | penyembuh | toko | beli <no>`);
};

// =====================================================================================================
// BALAP KUDA
// =====================================================================================================
const races = new Map(); // chat -> { bets: Map, t, timer }
const HORSES = ['Kilat', 'Badai', 'Petir', 'Roma', 'Bayu'];
const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
const FINISH = 14;

function frame(pos) {
  return pos.map((p, i) => `${NUM[i]} ${'┈'.repeat(Math.min(p, FINISH))}🐎${'┈'.repeat(Math.max(0, FINISH - p))}🏁 ${HORSES[i]}`).join('\n');
}

async function runRace(sock, chat, race) {
  races.delete(chat);
  const bets = [...race.bets.values()];
  const say = (text, mentions) => sock.sendMessage(chat, mentions ? { text, mentions } : { text }).catch(() => null);
  if (!bets.length) return say('🏇 Balapan dibatalkan, tidak ada yang pasang taruhan.');
  const pos = [0, 0, 0, 0, 0];
  await say(`🏇 *BALAPAN DIMULAI!* ${bets.length} taruhan masuk.\n\n${frame(pos)}`);
  let winners = [];
  while (!winners.length) {
    for (let i = 0; i < 5; i++) pos[i] += 1 + rnd(3);
    const top = Math.max(...pos);
    if (top >= FINISH) winners = pos.map((p, i) => (p === top ? i : -1)).filter((i) => i >= 0);
    else {
      await new Promise((r) => later(r, 2200));
      await say(frame(pos));
    }
  }
  const win = pick(winners);
  pos[win] = FINISH;
  const paid = bets.filter((b) => b.horse === win);
  const lines = paid.map((b) => {
    addCoins(b.jid, b.amt * 4);
    return `• @${digits(b.jid)} +${fmt(b.amt * 3)} 🪙`;
  });
  await new Promise((r) => later(r, 1500));
  await say(
    `${frame(pos)}\n\n🏆 *Pemenang: ${NUM[win]} ${HORSES[win]}!*\n` +
      (paid.length ? `Yang menang (bayaran ×4):\n${lines.join('\n')}` : 'Tidak ada yang menebak dengan benar. Taruhan hangus 😅'),
    paid.map((b) => b.jid)
  );
}

const balapkuda = async ({ sock, msg, args, reply, cfg }) => {
  const chat = msg.key.remoteJid;
  if (!isGroup(msg)) return reply('Balapan kuda hanya bisa dimainkan di grup.');
  const who = senderJid(msg);
  const horse = parseInt(args[0], 10);
  const amt = parseInt(args[1], 10);
  let race = races.get(chat);
  if (!args.length) {
    if (race) {
      const left = Math.max(0, Math.ceil((60000 - (Date.now() - race.t)) / 1000));
      return reply(`🏇 Balapan sedang buka taruhan (${left} detik lagi, ${race.bets.size} taruhan).\nPasang: ${cfg.prefix}balapkuda <1-5> <jumlah>`);
    }
    race = { bets: new Map(), t: Date.now(), timer: null };
    race.timer = later(() => runRace(sock, chat, race), 60000);
    races.set(chat, race);
    return reply(
      `🏇 *BALAP KUDA DIBUKA!* (taruhan ditutup 60 detik lagi)\n${HORSES.map((n, i) => `${NUM[i]} ${n}`).join('   ')}\n\n` +
        `Pasang: ${cfg.prefix}balapkuda <nomor kuda> <jumlah>\nContoh: ${cfg.prefix}balapkuda 3 50\nMinimal 10, maksimal 500 🪙. Kuda menang = bayaran ×4!`
    );
  }
  if (!race) return reply(`Belum ada balapan. Buka dengan ${cfg.prefix}balapkuda`);
  if (!(horse >= 1 && horse <= 5) || !(amt >= 10)) return reply(`Format: ${cfg.prefix}balapkuda <1-5> <jumlah, min 10>`);
  if (amt > 500) return reply('Taruhan maksimal 500 🪙.');
  const key = digits(who);
  if (race.bets.has(key)) return reply('Kamu sudah memasang taruhan di balapan ini.');
  if (balance(who) < amt) return reply(`Koinmu kurang. Saldo ${fmt(balance(who))} 🪙.`);
  addCoins(who, -amt);
  race.bets.set(key, { jid: who, horse: horse - 1, amt });
  return reply(`✅ Taruhan ${fmt(amt)} 🪙 di ${NUM[horse - 1]} ${HORSES[horse - 1]} tercatat.`);
};

// =====================================================================================================
// LABIRIN
// =====================================================================================================
const mazes = new Map(); // chat|nomor -> { grid, x, y, moves, t }
const N = 9;
function makeMaze() {
  const g = Array.from({ length: N }, () => Array(N).fill(1));
  const st = [[1, 1]];
  g[1][1] = 0;
  while (st.length) {
    const [x, y] = st[st.length - 1];
    const nb = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => [x + dx, y + dy, dx / 2, dy / 2]).filter(([nx, ny]) => nx > 0 && ny > 0 && nx < N - 1 && ny < N - 1 && g[ny][nx] === 1);
    if (!nb.length) { st.pop(); continue; }
    const [nx, ny, hx, hy] = pick(nb);
    g[y + hy][x + hx] = 0;
    g[ny][nx] = 0;
    st.push([nx, ny]);
  }
  return g;
}
function drawMaze(m) {
  return m.grid.map((row, y) => row.map((c, x) => (x === m.x && y === m.y ? '🟩' : x === N - 2 && y === N - 2 ? '🚪' : c ? '⬛' : '⬜')).join('')).join('\n');
}
const DIR = { w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };

const labirin = async ({ msg, args, reply, cfg }) => {
  const key = msg.key.remoteJid + '|' + digits(senderJid(msg));
  const a = (args.join('') || '').toLowerCase();
  const m = mazes.get(key);
  const live = m && Date.now() - m.t < 15 * 60 * 1000;
  if (a === 'nyerah' || a === 'stop') {
    mazes.delete(key);
    return reply(live ? '🏳️ Kamu menyerah dari labirin.' : 'Tidak ada labirin yang sedang kamu mainkan.');
  }
  if (a && /^[wasd]+$/.test(a)) {
    if (!live) return reply(`Belum ada labirin. Mulai dengan ${cfg.prefix}labirin`);
    let steps = 0;
    for (const c of a.slice(0, 40)) {
      const [dx, dy] = DIR[c];
      if (m.grid[m.y + dy][m.x + dx] !== 0) break; // menabrak tembok, berhenti
      m.x += dx;
      m.y += dy;
      steps++;
      m.moves++;
      if (m.x === N - 2 && m.y === N - 2) break;
    }
    m.t = Date.now();
    if (m.x === N - 2 && m.y === N - 2) {
      mazes.delete(key);
      const prize = Math.max(10, 40 - Math.floor(m.moves / 2));
      const now = addCoins(senderJid(msg), prize);
      return reply(`🎉 *KELUAR DARI LABIRIN!* dalam ${m.moves} langkah\n+${prize} 🪙 (saldo ${fmt(now)})`);
    }
    return reply(`${drawMaze(m)}\n${steps < Math.min(a.length, 40) ? '💥 Menabrak tembok! ' : ''}Langkah: ${m.moves}\nLanjut: ${cfg.prefix}labirin <w/a/s/d>`);
  }
  if (live) return reply(`${drawMaze(m)}\nLabirinmu masih berjalan. Gerak: ${cfg.prefix}labirin <w/a/s/d>`);
  const nm = { grid: makeMaze(), x: 1, y: 1, moves: 0, t: Date.now() };
  mazes.set(key, nm);
  return reply(
    `🧭 *LABIRIN*\n${drawMaze(nm)}\n🟩 = kamu, 🚪 = pintu keluar\nGerak: w=atas, s=bawah, a=kiri, d=kanan.\nBoleh banyak sekaligus: ${cfg.prefix}labirin ddssdd (berhenti kalau menabrak tembok)\nMenyerah: ${cfg.prefix}labirin nyerah`
  );
};

const commands = { hero, petualang: hero, balapkuda, labirin };
const GAMES = new Set(['hero', 'petualang', 'balapkuda', 'labirin']);

module.exports = { commands, GAMES, _t: { fight, gainXp, need } };
