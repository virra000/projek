// Fitur baru tahap 6 (murni JavaScript, tanpa layanan luar):
//   !sambungkata  : game sambung kata ramai-ramai di grup (hadiah koin Roma)
//   !nasib        : nasib/ramalan harian yang tetap sama seharian untuk orang yang sama (hiburan)
//   !tesbalasan   : (owner) kirim 3 pesan uji di chat ini untuk mencari kenapa balasan bot tidak terlihat orang lain
const crypto = require('crypto');
const persist = require('./persist');
const promo = require('./promo');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const tag = (jid) => '@' + digits(jid);
const senderJid = (msg) => msg.key.participant || msg.key.remoteJid;
const say = (jid, text, mentions) =>
  persist.say(jid, mentions && mentions.length ? { text, mentions } : { text }).catch(() => null);
const send = (sock, msg, text, mentions) =>
  sock.sendMessage(msg.key.remoteJid, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
const later = (fn, ms) => {
  const t = setTimeout(fn, ms);
  if (t.unref) t.unref();
  return t;
};
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');
const WIB = 7 * 3600 * 1000;
const dayKey = () => new Date(Date.now() + WIB).toISOString().slice(0, 10);

function addCoins(jid, n) {
  try {
    return require('./grupseru6').coins.addCoins(jid, n);
  } catch (_) {
    return 0;
  }
}

// ================================================================= !sambungkata
// Kata berikutnya harus diawali huruf terakhir kata sebelumnya. Satu kata tidak boleh dipakai dua kali.
// Tiap kata sah = 1 poin. Berakhir kalau 40 detik tidak ada yang menyambung (atau !sambungkata stop).
// Pemenang (poin terbanyak, minimal 3) dapat koin.
const SK_IDLE_MS = 40 * 1000;
const SK_START = ['rumah', 'kucing', 'sekolah', 'bunga', 'mangga', 'pelangi', 'jendela', 'nasi', 'buku', 'kereta', 'laut', 'meja', 'angin', 'kopi'];
const skGames = new Map(); // jid -> { last, used:Set, pts:Map(jid->n), lastBy, timer }

const skNorm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

function skFinish(jid, g, why) {
  clearTimeout(g.timer);
  if (skGames.get(jid) !== g) return;
  skGames.delete(jid);
  const rank = [...g.pts.entries()].sort((a, b) => b[1] - a[1]);
  if (!rank.length) return say(jid, `🔤 *SAMBUNG KATA* selesai (${why}). Belum ada yang menyambung.`);
  const lines = rank.slice(0, 5).map(([j, n], i) => `${['🥇', '🥈', '🥉', '4️⃣', '5️⃣'][i]} ${tag(j)} — ${n} kata`);
  const [wj, wn] = rank[0];
  const prize = wn >= 3 ? Math.min(100, wn * 8) : 0;
  if (prize) addCoins(wj, prize);
  return say(
    jid,
    `🔤 *SAMBUNG KATA SELESAI* (${why})\nTotal ${g.used.size - 1} kata tersambung.\n\n${lines.join('\n')}\n\n` +
      (prize ? `🏆 ${tag(wj)} dapat *${prize}* 🪙` : 'Minimal 3 kata untuk dapat koin.'),
    rank.slice(0, 5).map(([j]) => j)
  );
}
function skArm(jid, g) {
  clearTimeout(g.timer);
  g.timer = later(() => skFinish(jid, g, 'tidak ada yang menyambung'), SK_IDLE_MS);
}

async function sambungkata({ sock, msg, args, cfg }) {
  if (!isGroup(msg)) return send(sock, msg, '👥 Sambung kata dimainkan ramai-ramai di grup.');
  const jid = msg.key.remoteJid;
  const g = skGames.get(jid);
  const sub = String(args[0] || '').toLowerCase();
  if (sub === 'stop' || sub === 'selesai') {
    if (!g) return send(sock, msg, 'Tidak ada permainan sambung kata yang berjalan.');
    return void skFinish(jid, g, 'dihentikan');
  }
  if (g) {
    return send(sock, msg, `🔤 Sedang berjalan. Kata terakhir: *${g.last}*\nSambung dengan kata berawalan *${g.last.slice(-1).toUpperCase()}*. Berhenti: ${cfg.prefix}sambungkata stop`);
  }
  const first = SK_START[crypto.randomInt(SK_START.length)];
  const ng = { last: first, used: new Set([first]), pts: new Map(), lastBy: null, timer: null };
  skGames.set(jid, ng);
  skArm(jid, ng);
  return send(
    sock,
    msg,
    `🔤 *SAMBUNG KATA* 🔤\n\nSambung kata dengan huruf TERAKHIR kata sebelumnya. Ketik langsung di chat, siapa cepat dia dapat!\n\n` +
      `• Minimal 3 huruf, kata tidak boleh diulang\n• Tidak boleh menyambung kata sendiri dua kali berturut-turut\n• Selesai kalau ${SK_IDLE_MS / 1000} detik tidak ada yang menyambung\n• Pemenang (minimal 3 kata) dapat koin 🪙\n\n` +
      `Kata pertama: *${first.toUpperCase()}*\nSambung dengan huruf *${first.slice(-1).toUpperCase()}*`
  );
}

async function skOnMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  const g = skGames.get(jid);
  if (!g) return false;
  const raw = String(text || '').trim();
  if (!raw || /\s/.test(raw) || raw.length > 24) return false; // hanya satu kata
  const w = skNorm(raw);
  if (w.length < 3 || w !== raw.toLowerCase()) return false;
  const who = senderJid(msg);
  if (w[0] !== g.last.slice(-1)) return false; // bukan sambungan: biarkan jadi obrolan biasa
  if (g.used.has(w)) {
    await send(sock, msg, `♻️ Kata *${w}* sudah dipakai, cari yang lain.`);
    return true;
  }
  if (g.lastBy && digits(g.lastBy) === digits(who)) {
    await send(sock, msg, '⏳ Tunggu orang lain menyambung dulu ya.');
    return true;
  }
  g.used.add(w);
  g.last = w;
  g.lastBy = who;
  g.pts.set(who, (g.pts.get(who) || 0) + 1);
  skArm(jid, g);
  try {
    await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } });
  } catch (_) {}
  if (g.used.size % 5 === 1) {
    await send(sock, msg, `🔤 Lanjut dari *${w.toUpperCase()}* → huruf *${w.slice(-1).toUpperCase()}*`);
  }
  return true;
}

// ================================================================= !nasib
const NASIB = {
  rezeki: ['seret dulu, jangan boros', 'biasa saja, cukup buat jajan', 'ada rezeki kecil dari arah tak terduga', 'lancar, ada saja yang membayar', 'deras! tapi jangan lupa nabung'],
  asmara: ['fokus ke diri sendiri dulu', 'ada yang diam-diam memperhatikanmu', 'rawan salah paham, baca chat dua kali', 'hangat, saatnya bilang terima kasih', 'chat lama bisa dibalas lagi'],
  kerja: ['pelan tapi pasti', 'ada tugas dadakan, tarik napas', 'idemu didengar hari ini', 'hati-hati typo di pesan penting', 'hasil kerjamu mulai kelihatan'],
};
const WARNA = ['merah', 'biru', 'hijau', 'kuning', 'ungu', 'hitam', 'putih', 'oranye', 'pink', 'cokelat'];
const SARAN = ['minum air putih lebih banyak', 'jangan nunda pekerjaan', 'kabari orang yang kamu sayang', 'istirahat sebentar tanpa HP', 'coba hal kecil yang baru', 'rapikan meja atau kamarmu', 'jangan terlalu mikirin omongan orang', 'makan tepat waktu'];

function seeded(seed) {
  const h = crypto.createHash('sha256').update(seed).digest();
  let i = 0;
  return (n) => h[i++ % h.length] % n;
}

async function nasib({ msg, args, reply }) {
  const who = senderJid(msg);
  const nama = args.join(' ').trim().slice(0, 30);
  const r = seeded(dayKey() + '|' + digits(who) + '|' + nama.toLowerCase());
  const bintang = (n) => '⭐'.repeat(n) + '☆'.repeat(5 - n);
  const rz = r(5), as = r(5), kr = r(5), hk = r(5);
  const out =
    `🔮 *NASIB HARI INI*${nama ? ` untuk ${nama}` : ''}\n📅 ${dayKey()}\n\n` +
    `💰 Rezeki  ${bintang(rz + 1)}\n   _${NASIB.rezeki[rz]}_\n` +
    `💘 Asmara  ${bintang(as + 1)}\n   _${NASIB.asmara[as]}_\n` +
    `💼 Kerja   ${bintang(kr + 1)}\n   _${NASIB.kerja[kr]}_\n` +
    `🍀 Hoki    ${bintang(hk + 1)}\n\n` +
    `🎨 Warna hoki: *${WARNA[r(WARNA.length)]}*\n🔢 Angka hoki: *${r(9) + 1}${r(10)}*\n💡 Saran: ${SARAN[r(SARAN.length)]}\n\n_Hiburan semata. Hasilnya tetap sama seharian._`;
  return reply(out);
}

// ================================================================= !tesbalasan (owner)
// Mengirim 3 pesan berbeda ke chat ini supaya terlihat jenis balasan mana yang tidak sampai ke orang lain:
//   A = polos, B = hanya label "Diteruskan dari saluran", C = balasan bot biasa (label + kartu tautan).
async function tesbalasan({ sock, msg, reply, isOwner }) {
  if (!isOwner) return reply('Perintah ini khusus owner.');
  const jid = msg.key.remoteJid;
  const results = [];
  const tryMsg = async (name, fn) => {
    try {
      await fn();
      results.push(`${name}: terkirim`);
    } catch (e) {
      results.push(`${name}: GAGAL (${e && e.message ? e.message : e})`);
    }
  };
  await tryMsg('A', () => sock.sendMessage(jid, { __nopromo: true, text: '🧪 TES A: pesan POLOS (tanpa label).' }));
  const fi = promo.forwardInfo();
  await tryMsg('B', () =>
    sock.sendMessage(jid, { __nopromo: true, text: '🧪 TES B: hanya label "Diteruskan dari saluran".', contextInfo: fi || undefined })
  );
  await tryMsg('C', () => sock.sendMessage(jid, { text: '🧪 TES C: balasan bot biasa (label + kartu tautan).' }));
  return reply(
    `🧪 Selesai. Status kirim dari bot:\n${results.join('\n')}\n\n` +
      'Sekarang tanya anggota grup (atau cek dari HP lain): pesan TES mana yang terlihat?\n' +
      '• Semua terlihat → penyebab bukan label, kemungkinan sesi/versi Baileys.\n' +
      '• Hanya A (atau A+B) → label/kartu yang bikin pesan tidak sampai, kabari saya hasilnya.'
  );
}

const commands = { sambungkata, nasib, tesbalasan };
commands.sk = sambungkata;
commands.sambung = sambungkata;
commands.ramalanharian = nasib;
commands.nasibku = nasib;

async function onMessage(ctx) {
  return skOnMessage(ctx);
}

module.exports = { commands, onMessage };
