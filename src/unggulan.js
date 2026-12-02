// 5 fitur unggulan baru (murni JavaScript, tanpa layanan luar, aman untuk nodejs-mobile).
//   !secretsanta  (grup)  tukar kado rahasia: bot mengundi lalu mengirim nama target lewat chat pribadi
//   !lelang       (grup)  lelang barang pakai koin Roma 🪙: tawar dengan "bid <jumlah>", penawar tertinggi menang
//   !todo         (pribadi per nomor) daftar tugas: tambah, selesai, hapus, bintang prioritas
//   !bracket      (alias !turnamen) bagan turnamen sistem gugur dari daftar nama, otomatis ada BYE
//   !tepat        (grup/pribadi) tebak waktu: ketik "gas" lalu "stop" setepat mungkin di detik yang ditentukan
const crypto = require('crypto');

const rnd = (n) => crypto.randomInt(n);
const shuffle = (a) => {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};
const ids = (msg) =>
  [msg.key.participant, msg.key.participantAlt, msg.key.participantPn, msg.key.senderPn, msg.key.remoteJid]
    .filter((j) => j && !String(j).endsWith('@g.us'))
    .map(digits)
    .filter(Boolean);
const who = (msg) => ids(msg)[0] || null;
const jidOf = (msg) => msg.key.participant || msg.key.remoteJid;
const out = (sock, chat, text, mentions) =>
  sock.sendMessage(chat, mentions && mentions.length ? { text, mentions } : { text }).catch(() => null);
const fmt = (n) => Number(n).toLocaleString('id-ID');
const coins = () => {
  try {
    return require('./grupseru6').coins;
  } catch (_) {
    return null;
  }
};
const settings = () => {
  try {
    return require('./settings');
  } catch (_) {
    return null;
  }
};
const parseAmount = (s) => {
  const m = String(s || '').toLowerCase().replace(/\s/g, '').match(/^([\d.,]+)(k|rb|ribu|jt|juta)?$/);
  if (!m) return NaN;
  let v = Number(m[1].replace(/\./g, '').replace(',', '.'));
  if (m[2] === 'k' || m[2] === 'rb' || m[2] === 'ribu') v *= 1000;
  if (m[2] === 'jt' || m[2] === 'juta') v *= 1e6;
  return Math.round(v);
};

// =====================================================================================================
// 1. SECRET SANTA
// =====================================================================================================
const santaGames = new Map(); // chat -> { starter, note, players: Map(id -> {id,jid}), alias }
const SANTA_MIN = 3;
const SANTA_MAX = 40;

function santaPairs(list) {
  const s = shuffle(list);
  return s.map((p, i) => [p, s[(i + 1) % s.length]]); // satu lingkaran acak: tidak ada yang dapat dirinya sendiri
}

const secretsanta = async ({ sock, msg, args, reply, cfg }) => {
  if (!isGroup(msg)) return reply('🎅 Secret Santa dimainkan di grup (minimal 3 orang).');
  const chat = msg.key.remoteJid;
  const me = ids(msg);
  const sub = (args[0] || '').toLowerCase();
  const g = santaGames.get(chat);
  if (sub === 'batal' || sub === 'stop') {
    if (!g) return reply('Tidak ada pendaftaran Secret Santa.');
    if (!(g.starter && me.includes(g.starter))) return reply('Hanya pembuka yang bisa membatalkan.');
    santaGames.delete(chat);
    return reply('🛑 Secret Santa dibatalkan.');
  }
  if (sub === 'status' || sub === 'cek') {
    if (!g) return reply(`Belum ada. Buka dengan ${cfg.prefix}secretsanta [catatan: budget, tanggal tukar kado]`);
    return out(sock, chat, `🎅 Terdaftar (${g.players.size}):\n${[...g.players.values()].map((p) => '• @' + p.id).join('\n')}`, [...g.players.values()].map((p) => p.jid));
  }
  if (sub === 'mulai' || sub === 'undi') {
    if (!g) return reply('Belum ada pendaftaran.');
    if (!(g.starter && me.includes(g.starter))) return reply('Hanya pembuka yang bisa memulai undian.');
    if (g.players.size < SANTA_MIN) return reply(`Butuh minimal ${SANTA_MIN} peserta (sekarang ${g.players.size}).`);
    santaGames.delete(chat);
    const pairs = santaPairs([...g.players.values()]);
    let ok = 0;
    const gagal = [];
    for (const [giver, target] of pairs) {
      const r = await sock
        .sendMessage(giver.jid, {
          text:
            `🎅 *SECRET SANTA*\nKamu jadi Santa rahasia untuk: *@${target.id}* (wa.me/${target.id})\n\n` +
            (g.note ? `📌 Catatan: ${g.note}\n\n` : '') +
            `Jangan bocorkan ke siapa pun ya, ssst! 🤫`,
          mentions: [target.jid],
        })
        .catch(() => null);
      if (r) ok++;
      else gagal.push(giver);
    }
    return out(
      sock,
      chat,
      `🎁 *UNDIAN SELESAI!* ${ok}/${pairs.length} peserta sudah dapat nama targetnya lewat chat pribadi.` +
        (gagal.length ? `\n\n⚠️ Gagal kirim ke: ${gagal.map((p) => '@' + p.id).join(', ')}.\nMereka perlu chat bot dulu (kirim "halo" ke bot) lalu minta admin ulang undian.` : '') +
        (g.note ? `\n\n📌 ${g.note}` : ''),
      gagal.map((p) => p.jid)
    );
  }
  if (g) return reply(`Pendaftaran sudah dibuka (${g.players.size} peserta). Ketik *santa* untuk ikut. Pembuka mulai undian: ${cfg.prefix}secretsanta mulai`);
  const note = args.join(' ').slice(0, 200);
  const ng = { starter: me[0] || null, note, players: new Map(), alias: new Map() };
  santaGames.set(chat, ng);
  if (me[0]) {
    ng.players.set(me[0], { id: me[0], jid: jidOf(msg) });
    me.forEach((a) => ng.alias.set(a, me[0]));
  }
  return reply(
    `🎅 *SECRET SANTA DIBUKA!*\n${note ? `📌 ${note}\n` : ''}\n• Ketik *santa* untuk ikut (${SANTA_MIN}-${SANTA_MAX} orang)\n` +
      `• Pembuka mengundi dengan ${cfg.prefix}secretsanta mulai\n• Nama targetmu dikirim bot lewat chat pribadi, tidak ada yang dapat dirinya sendiri 🎁`
  );
};

function santaOnMessage({ sock, msg, text }) {
  const g = santaGames.get(msg.key.remoteJid);
  if (!g || msg.key.fromMe || !isGroup(msg)) return false;
  if (!/^[.!#/]?\s*santa\s*$/i.test(String(text || ''))) return false;
  const all = ids(msg);
  if (!all.length) return false;
  if (all.some((a) => g.alias.has(a))) return true;
  if (g.players.size >= SANTA_MAX) {
    out(sock, msg.key.remoteJid, `Peserta sudah penuh (maks ${SANTA_MAX}).`);
    return true;
  }
  const p = { id: all[0], jid: jidOf(msg) };
  g.players.set(p.id, p);
  all.forEach((a) => g.alias.set(a, p.id));
  out(sock, msg.key.remoteJid, `🎅 @${p.id} ikut! (${g.players.size} peserta)`, [p.jid]);
  return true;
}

// =====================================================================================================
// 2. LELANG (koin Roma)
// =====================================================================================================
const lelangGames = new Map(); // chat -> auction
const END_MS = 40000;

function lelangEnd(a) {
  if (lelangGames.get(a.chat) !== a) return;
  lelangGames.delete(a.chat);
  if (a.timer) clearTimeout(a.timer);
  const c = coins();
  if (!a.top) return out(a.sock, a.chat, `🔨 Lelang *${a.item}* ditutup tanpa penawar. Barang tidak terjual.`);
  let balance = 0;
  try {
    balance = c ? c.acct(a.top.jid).c : 0;
  } catch (_) {}
  if (!c || balance < a.top.amount) {
    return out(a.sock, a.chat, `🔨 Lelang *${a.item}* batal: @${a.top.id} tidak punya cukup koin (${fmt(balance)} 🪙) untuk membayar ${fmt(a.top.amount)} 🪙.`, [a.top.jid]);
  }
  c.addCoins(a.top.jid, -a.top.amount);
  c.addCoins(a.seller.jid, a.top.amount);
  return out(
    a.sock,
    a.chat,
    `🔨 *TERJUAL!* *${a.item}* untuk @${a.top.id} seharga *${fmt(a.top.amount)} 🪙*\nUang diterima penjual @${a.seller.id}. Selamat! 🎉`,
    [a.top.jid, a.seller.jid]
  );
}

const minRaise = (a) => Math.max(5, Math.ceil((a.top ? a.top.amount : a.start) * 0.1));

const lelang = async ({ sock, msg, args, reply, cfg }) => {
  if (!isGroup(msg)) return reply('🔨 Lelang dilakukan di grup.');
  if (!coins()) return reply('Fitur koin belum siap, lelang belum bisa dipakai.');
  const chat = msg.key.remoteJid;
  const a = lelangGames.get(chat);
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'stop' || sub === 'batal') {
    if (!a) return reply('Tidak ada lelang berjalan.');
    if (!ids(msg).includes(a.seller.id)) return reply('Hanya penjual yang bisa membatalkan lelang.');
    clearTimeout(a.timer);
    lelangGames.delete(chat);
    return reply('🛑 Lelang dibatalkan penjual.');
  }
  if (sub === 'status' || sub === 'cek') {
    if (!a) return reply(`Tidak ada lelang. Mulai: ${cfg.prefix}lelang <harga awal> <nama barang>`);
    return reply(`🔨 *${a.item}* | penjual @${a.seller.id}\nTawaran tertinggi: ${a.top ? `${fmt(a.top.amount)} 🪙 oleh @${a.top.id}` : `belum ada (harga awal ${fmt(a.start)} 🪙)`}\nTawaran berikutnya minimal ${fmt((a.top ? a.top.amount : a.start - minRaise(a)) + minRaise(a))} 🪙`);
  }
  if (a) return reply(`Masih ada lelang *${a.item}*. Ketik *bid <jumlah>* untuk menawar, atau ${cfg.prefix}lelang status.`);
  const start = parseAmount(args[0]);
  const item = args.slice(1).join(' ').trim().slice(0, 80);
  if (!(start >= 10 && start <= 1e6) || !item) {
    return reply(`Pakai: ${cfg.prefix}lelang <harga awal> <nama barang>\nContoh: ${cfg.prefix}lelang 100 Gelar Sultan Sehari\n(harga awal 10 - 1.000.000 koin; penawar tertinggi membayar ke kamu)`);
  }
  const id = who(msg);
  const na = { chat, sock, item, start, seller: { id, jid: jidOf(msg) }, top: null };
  lelangGames.set(chat, na);
  na.timer = later(() => lelangEnd(na), END_MS + 20000);
  return out(
    sock,
    chat,
    `🔨 *LELANG DIBUKA!*\n🎁 Barang: *${item}*\n👤 Penjual: @${id}\n💰 Harga awal: *${fmt(start)} 🪙*\n\n` +
      `Ketik *bid <jumlah>* (contoh: bid ${fmt(start + minRaise(na))}) atau cukup *bid* untuk naik minimal. Lelang ditutup bila tidak ada tawaran baru ${Math.round(END_MS / 1000)} detik.`,
    [na.seller.jid]
  );
};

function lelangOnMessage({ sock, msg, text }) {
  const a = lelangGames.get(msg.key.remoteJid);
  if (!a || msg.key.fromMe || !isGroup(msg)) return false;
  const m = String(text || '').trim().match(/^[.!#/]?\s*bid(?:\s+(\S+))?\s*$/i);
  if (!m) return false;
  a.sock = sock;
  const id = who(msg);
  if (!id) return false;
  const jid = jidOf(msg);
  if (id === a.seller.id) {
    out(sock, a.chat, 'Penjual tidak boleh menawar barangnya sendiri 😹');
    return true;
  }
  const floor = a.top ? a.top.amount + minRaise(a) : a.start;
  const amount = m[1] ? parseAmount(m[1]) : floor;
  if (!(amount > 0)) return false;
  if (amount < floor) {
    out(sock, a.chat, `⬆️ Tawaran minimal *${fmt(floor)} 🪙*.`);
    return true;
  }
  const c = coins();
  let bal = 0;
  try {
    bal = c.acct(jid).c;
  } catch (_) {}
  if (bal < amount) {
    out(sock, a.chat, `💸 @${id} koinmu kurang (punya ${fmt(bal)} 🪙, menawar ${fmt(amount)} 🪙).`, [jid]);
    return true;
  }
  if (a.top && a.top.id === id) {
    out(sock, a.chat, 'Kamu sudah jadi penawar tertinggi, tunggu yang lain 😎');
    return true;
  }
  a.top = { id, jid, amount };
  clearTimeout(a.timer);
  a.timer = later(() => lelangEnd(a), END_MS);
  out(sock, a.chat, `💰 @${id} menawar *${fmt(amount)} 🪙* untuk ${a.item}!\n⏳ Tawaran berikutnya minimal ${fmt(amount + minRaise(a))} 🪙.`, [jid]);
  return true;
}

// =====================================================================================================
// 3. TODO (per nomor, tersimpan di pengaturan bot)
// =====================================================================================================
const TODO_MAX = 30;
function todoLoad(id) {
  const s = settings();
  const all = s ? s.get('todo_lists', {}) : {};
  return { s, all, list: all[id] || [] };
}
function todoSave(t, id, list) {
  t.all[id] = list;
  if (t.s) t.s.set('todo_lists', t.all);
}
function todoText(list) {
  if (!list.length) return '📝 Daftar tugasmu kosong. Tambah: todo tambah <tugas>';
  const order = list.map((x, i) => ({ ...x, n: i + 1 })).sort((a, b) => Number(a.done) - Number(b.done) || Number(b.star) - Number(a.star) || a.n - b.n);
  const open = list.filter((x) => !x.done).length;
  return `📝 *TO-DO LIST* (${open} belum, ${list.length - open} selesai)\n\n` + order.map((x) => `${x.done ? '✅' : x.star ? '⭐' : '⬜'} ${x.n}. ${x.done ? '~' + x.t + '~' : x.t}`).join('\n');
}

const todo = async ({ msg, args, reply, cfg }) => {
  const id = who(msg);
  if (!id) return reply('Tidak bisa mengenali nomormu.');
  const p = cfg.prefix;
  const sub = (args[0] || '').toLowerCase();
  const t = todoLoad(id);
  const list = t.list.slice();
  const idx = () => {
    const n = parseInt(args[1], 10);
    return n >= 1 && n <= list.length ? n - 1 : -1;
  };
  if (!sub || sub === 'list' || sub === 'lihat') return reply(todoText(list));
  if (['tambah', 'add', 'baru'].includes(sub)) {
    const txt = args.slice(1).join(' ').trim().slice(0, 120);
    if (!txt) return reply(`Pakai: ${p}todo tambah <tugas>\nBanyak sekaligus: pisahkan dengan titik koma (;)`);
    const items = txt.split(';').map((x) => x.trim()).filter(Boolean);
    if (list.length + items.length > TODO_MAX) return reply(`Maksimal ${TODO_MAX} tugas. Hapus yang sudah selesai: ${p}todo bersih`);
    items.forEach((x) => list.push({ t: x, done: false, star: false }));
    todoSave(t, id, list);
    return reply(`➕ ${items.length} tugas ditambahkan.\n\n${todoText(list)}`);
  }
  if (['selesai', 'done', 'centang'].includes(sub)) {
    const i = idx();
    if (i < 0) return reply(`Pakai: ${p}todo selesai <nomor>`);
    list[i].done = !list[i].done;
    todoSave(t, id, list);
    return reply(`${list[i].done ? '✅ Selesai!' : '↩️ Dibuka lagi.'}\n\n${todoText(list)}`);
  }
  if (['bintang', 'star', 'penting'].includes(sub)) {
    const i = idx();
    if (i < 0) return reply(`Pakai: ${p}todo bintang <nomor>`);
    list[i].star = !list[i].star;
    todoSave(t, id, list);
    return reply(todoText(list));
  }
  if (['hapus', 'del', 'delete'].includes(sub)) {
    const i = idx();
    if (i < 0) return reply(`Pakai: ${p}todo hapus <nomor>`);
    const [x] = list.splice(i, 1);
    todoSave(t, id, list);
    return reply(`🗑️ "${x.t}" dihapus.\n\n${todoText(list)}`);
  }
  if (['bersih', 'clear'].includes(sub)) {
    const left = list.filter((x) => !x.done);
    todoSave(t, id, left);
    return reply(`🧹 ${list.length - left.length} tugas selesai dibersihkan.\n\n${todoText(left)}`);
  }
  return reply(`📝 *TODO*\n${p}todo → lihat\n${p}todo tambah <tugas; tugas2>\n${p}todo selesai <no>\n${p}todo bintang <no>\n${p}todo hapus <no>\n${p}todo bersih`);
};

// =====================================================================================================
// 4. BRACKET TURNAMEN
// =====================================================================================================
const bracket = async ({ args, reply, cfg }) => {
  let raw = args.join(' ');
  let urut = false;
  if (/^(urut|seed)\b/i.test(raw)) {
    urut = true;
    raw = raw.replace(/^(urut|seed)\s*/i, '');
  }
  const parts = /[,;|\n]/.test(raw) ? raw.split(/[,;|\n]+/) : raw.split(/\s+/);
  const names = parts.map((x) => x.trim()).filter(Boolean);
  if (names.length < 3 || names.length > 32) {
    return reply(`Pakai: ${cfg.prefix}bracket nama1, nama2, nama3, ... (3-32 peserta)\nSusunan diacak. Pakai "${cfg.prefix}bracket urut a, b, c" agar urutan dipertahankan.`);
  }
  const list = urut ? names : shuffle(names);
  let size = 1;
  while (size < list.length) size *= 2;
  const byes = size - list.length;
  // BYE dibagi rata ke peserta teratas supaya tidak ada pasangan BYE vs BYE
  const slots = [];
  const byePlayers = list.slice(0, byes);
  const normal = list.slice(byes);
  byePlayers.forEach((n) => slots.push(n, 'BYE'));
  for (let i = 0; i < normal.length; i += 2) slots.push(normal[i], normal[i + 1]);
  const babak = (n, total) => (n === total ? 'FINAL' : n === total - 1 ? 'SEMIFINAL' : n === total - 2 && total > 3 ? 'PEREMPAT FINAL' : `BABAK ${n}`);
  const total = Math.log2(size);
  let txt = `🏆 *BAGAN TURNAMEN* (${list.length} peserta${byes ? `, ${byes} BYE` : ''})\n\n*${babak(1, total)}*\n`;
  let no = 1;
  for (let i = 0; i < slots.length; i += 2) {
    const a = slots[i];
    const b = slots[i + 1];
    txt += `M${no++}: ${a} vs ${b}${b === 'BYE' ? ' → ' + a + ' lolos otomatis' : ''}\n`;
  }
  let prev = size / 2;
  let first = 1;
  for (let r = 2; r <= total; r++) {
    txt += `\n*${babak(r, total)}*\n`;
    const cnt = prev / 2;
    for (let i = 0; i < cnt; i++) txt += `M${no++}: Pemenang M${first + i * 2} vs Pemenang M${first + i * 2 + 1}\n`;
    first += prev;
    prev = cnt;
  }
  return reply(txt.trimEnd() + '\n\nSelamat bertanding! 🔥');
};

// =====================================================================================================
// 5. TEPAT WAKTU
// =====================================================================================================
const tepatGames = new Map(); // chat -> game
const TEPAT_WINDOW = 60000;

function tepatEnd(g) {
  if (tepatGames.get(g.chat) !== g) return;
  tepatGames.delete(g.chat);
  clearTimeout(g.timer);
  const done = [...g.players.values()].filter((p) => p.result !== undefined).sort((a, b) => Math.abs(a.result - g.target) - Math.abs(b.result - g.target));
  const dnf = [...g.players.values()].filter((p) => p.result === undefined && p.startAt);
  if (!done.length) return out(g.sock, g.chat, `⏱️ Selesai. Tidak ada yang menekan *stop*${dnf.length ? ' (lupa berhenti semua 😹)' : ''}.`);
  const medal = ['🥇', '🥈', '🥉'];
  const lines = done.map((p, i) => `${medal[i] || '▫️'} @${p.id}: ${p.result.toFixed(2)} dtk (selisih ${Math.abs(p.result - g.target).toFixed(2)})`);
  const best = done[0];
  const c = coins();
  if (c) {
    try {
      c.addCoins(best.jid, 30);
    } catch (_) {}
  }
  return out(
    g.sock,
    g.chat,
    `⏱️ *HASIL TEPAT WAKTU* — target ${g.target} detik\n\n${lines.join('\n')}${dnf.length ? `\n\n💤 Lupa berhenti: ${dnf.map((p) => '@' + p.id).join(', ')}` : ''}\n\n👑 Juara: @${best.id} (+30 🪙)`,
    [...done, ...dnf].map((p) => p.jid)
  );
}

const tepat = async ({ sock, msg, args, reply, cfg }) => {
  const chat = msg.key.remoteJid;
  const sub = (args[0] || '').toLowerCase();
  const g = tepatGames.get(chat);
  if (sub === 'stop' || sub === 'batal') {
    if (!g) return reply('Tidak ada permainan tepat waktu.');
    g.sock = sock;
    return tepatEnd(g);
  }
  if (g) return reply('Ronde masih berjalan. Ketik *gas* untuk mulai timer-mu, lalu *stop* di waktu yang tepat.');
  let target = parseInt(args[0], 10);
  if (!(target >= 3 && target <= 30)) target = 5 + rnd(11);
  const ng = { chat, sock, target, players: new Map() };
  tepatGames.set(chat, ng);
  ng.timer = later(() => tepatEnd(ng), TEPAT_WINDOW);
  return reply(
    `⏱️ *TEPAT WAKTU!* Target: *${target} detik*\n\n1️⃣ Ketik *gas* → timer pribadimu mulai\n2️⃣ Hitung dalam hati, ketik *stop* tepat di detik ke-${target}\n` +
      `Yang selisihnya paling kecil menang! Tanpa jam, tanpa curang 😎 (waktu ronde ${Math.round(TEPAT_WINDOW / 1000)} detik, ${cfg.prefix}tepat stop untuk menutup)`
  );
};

function tepatOnMessage({ sock, msg, text }) {
  const g = tepatGames.get(msg.key.remoteJid);
  if (!g || msg.key.fromMe) return false;
  const t = String(text || '').trim().toLowerCase().replace(/^[.!#/]\s*/, '');
  if (t !== 'gas' && t !== 'stop') return false;
  g.sock = sock;
  const id = who(msg);
  if (!id) return false;
  let p = g.players.get(id);
  if (t === 'gas') {
    if (p && p.startAt) return true;
    p = { id, jid: jidOf(msg), startAt: Date.now() };
    g.players.set(id, p);
    out(sock, g.chat, `▶️ @${id} timer jalan! Ketik *stop* di detik ke-${g.target}.`, [p.jid]);
    return true;
  }
  if (!p || !p.startAt || p.result !== undefined) return false; // "stop" biasa tidak diganggu
  p.result = (Date.now() - p.startAt) / 1000;
  out(sock, g.chat, `⏹️ @${id}: ${p.result.toFixed(2)} detik (target ${g.target}, selisih ${Math.abs(p.result - g.target).toFixed(2)})`, [p.jid]);
  return true;
}

// =====================================================================================================
async function onMessage({ sock, msg, text }) {
  if (!msg || !msg.key) return false;
  if (tepatOnMessage({ sock, msg, text })) return true;
  if (isGroup(msg)) {
    if (lelangOnMessage({ sock, msg, text })) return true;
    if (santaOnMessage({ sock, msg, text })) return true;
  }
  return false;
}

const commands = { secretsanta, santa: secretsanta, lelang, todo, bracket, turnamen: bracket, tepat };
const GAMES = new Set(['lelang', 'tepat']);

module.exports = { commands, GAMES, onMessage, _t: { santaPairs, parseAmount } };
