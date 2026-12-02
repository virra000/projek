// Game seru-seruan untuk grup:
//   !ngetik        : lomba ngetik, siapa pertama mengetik kalimat persis menang
//   !tebakroblox   : kuis seputar Roblox
//   !rr            : roulette, bot memilih satu anggota grup (cuma lucu-lucuan, tidak ada yang dikeluarkan)
//   !gacharoblox   : tarik gacha item avatar ala Roblox (acak rarity)
// Ngetik & tebakroblox memakai mesin kuis quiz.js: jawab dengan mengetik biasa di chat, XP ikut bertambah.
const quiz = require('./quiz');

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
let last = {};
function pick(key, arr) {
  let i = Math.floor(Math.random() * arr.length);
  if (arr.length > 1 && i === last[key]) i = (i + 1) % arr.length;
  last[key] = i;
  return arr[i];
}

// ---------- !ngetik ----------
const KALIMAT = [
  'kucing hitam melompat di atas pagar tua',
  'hari ini hujan deras tapi semangat tetap membara',
  'romabot siap menemani grup kalian setiap hari',
  'siapa cepat dia dapat siapa lambat gigit jari',
  'sambil minum es teh manis kita main bareng',
  'jangan lupa makan siang biar tidak masuk angin',
  'ayam goreng mang udin selalu antre panjang',
  'pelan pelan asal selamat sampai tujuan',
  'dua puluh tiga burung kenari terbang ke selatan',
  'kopi pahit membuat mata melek sepanjang malam',
  'tikus kecil mencuri keju di dapur nenek',
  'main game boleh asal tugas sekolah selesai',
  'bulan purnama bersinar terang di atas kampung',
  'sepeda motor merah melaju kencang di jalan raya',
  'tekan tombol cepat sebelum waktu habis',
];

async function ngetik(ctx) {
  const target = pick('ngetik', KALIMAT);
  const want = norm(target);
  return quiz.startCustom(ctx, {
    title: 'lomba ngetik',
    text:
      `⌨️ *LOMBA NGETIK*\n\nKetik kalimat ini PERSIS (huruf besar/kecil bebas):\n\n` +
      `» ${target}\n\nYang pertama benar menang! Waktu 30 detik.`,
    display: target,
    match: (text) => norm(text) === want,
    hintText: 'Tidak perlu tanda baca, yang penting kata dan urutannya sama.',
    timeoutMs: 30000,
    reward: 20,
  });
}

// ---------- !tebakroblox ----------
const ROBLOX = [
  { q: 'Mata uang di Roblox disebut apa?', a: ['robux'] },
  { q: 'Bahasa pemrograman yang dipakai di Roblox Studio?', a: ['lua', 'luau'] },
  { q: 'Aplikasi resmi untuk membuat game Roblox?', a: ['roblox studio', 'studio'] },
  { q: 'Pendiri Roblox bernama David ... (nama belakang)?', a: ['baszucki'] },
  { q: 'Pemain baru yang masih culun sering dipanggil?', a: ['noob'] },
  { q: 'Suara karakter Roblox saat mati yang sangat terkenal (tiga huruf)?', a: ['oof'] },
  { q: 'Tipe avatar Roblox klasik dengan 6 bagian tubuh?', a: ['r6'] },
  { q: 'Tipe avatar Roblox modern dengan 15 bagian tubuh?', a: ['r15'] },
  { q: 'Game Roblox tempat memburu buah iblis di lautan?', a: ['blox fruits'] },
  { q: 'Game Roblox bermain keluarga/rumah/kota yang sangat ramai, awalan "Brook..."?', a: ['brookhaven'] },
  { q: 'Game Roblox memelihara hewan peliharaan, "Adopt ..."?', a: ['adopt me'] },
  { q: 'Game Roblox naik menara penuh rintangan, "Tower of ..."?', a: ['hell'] },
  { q: 'Gerakan joget/ekspresi di Roblox disebut?', a: ['emote'] },
  { q: 'Langganan berbayar Roblox yang memberi Robux bulanan?', a: ['premium', 'roblox premium'] },
  { q: 'Toko tempat membeli item avatar di Roblox?', a: ['katalog', 'catalog', 'avatar shop'] },
  { q: 'Warna kepala avatar noob klasik?', a: ['kuning', 'yellow'] },
  { q: 'Item langka yang jumlahnya terbatas dan bisa dijual lagi disebut?', a: ['limited'] },
  { q: 'Tempat berkumpul pemain bikin tim di Roblox disebut?', a: ['grup', 'group'] },
  { q: 'Kotak teks untuk mengobrol saat bermain disebut?', a: ['chat'] },
  { q: 'Game horor Roblox populer: kamu menyusuri hotel dan membuka satu per satu ... (nama game, bahasa Inggris untuk "pintu-pintu")', a: ['doors'] },
];

async function tebakroblox(ctx) {
  const it = pick('roblox', ROBLOX);
  const answers = it.a.map(norm);
  return quiz.startCustom(ctx, {
    title: 'tebak roblox',
    text: `🎮 *TEBAK ROBLOX*\n\n${it.q}\n\nKetik jawabanmu langsung di chat. Waktu 30 detik.\nBantuan: ${ctx.cfg.prefix}hint`,
    display: it.a[0],
    match: (text) => {
      const u = norm(text);
      return !!u && answers.includes(u);
    },
    timeoutMs: 30000,
    reward: 15,
  });
}

// ---------- !rr ----------
async function rr({ sock, msg, reply }) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) return reply('Game ini hanya untuk grup.');
  let meta;
  try {
    meta = await sock.groupMetadata(jid);
  } catch (_) {
    return reply('Gagal mengambil daftar anggota grup, coba lagi.');
  }
  const me = String((sock.user && sock.user.id) || '').split(':')[0].split('@')[0];
  const pool = meta.participants
    .map((p) => p.id)
    .filter((id) => id && !String(id).startsWith(me));
  if (pool.length < 2) return reply('Anggota grup kurang untuk dimainkan.');
  const victim = pool[Math.floor(Math.random() * pool.length)];
  const tag = '@' + String(victim).split('@')[0].split(':')[0];
  const dor = Math.floor(Math.random() * 6) === 0;
  await sock.sendMessage(jid, { text: '🔫 Bot mengisi 1 peluru, memutar revolver... *krek krek krek*' }, { quoted: msg });
  await new Promise((r) => setTimeout(r, 2500));
  const text = dor
    ? `💥 *DOR!* ${tag} kena tembak! 😵\n(cuma bercanda, tidak ada yang dikeluarkan)`
    : `😮‍💨 *klik...* ${tag} selamat kali ini! Pelurunya kosong.`;
  return sock.sendMessage(jid, { text, mentions: [victim] }, { quoted: msg });
}

// ---------- !gacharoblox ----------
const RARITY = [
  { name: '⚪ Common', w: 55, items: ['Topi Beanie Polos', 'Kaos Merah Klasik', 'Celana Jeans Biru', 'Kacamata Bulat'] },
  { name: '🟢 Uncommon', w: 25, items: ['Jaket Hoodie Hitam', 'Sepatu Sneakers Neon', 'Rambut Pirang Spiky', 'Tas Ransel Kecil'] },
  { name: '🔵 Rare', w: 12, items: ['Sayap Malaikat Mini', 'Topi Bajak Laut', 'Pedang Laser Biru', 'Jubah Penyihir'] },
  { name: '🟣 Epic', w: 6, items: ['Mahkota Emas Raja', 'Armor Ksatria Perak', 'Sayap Naga Ungu', 'Headphone Gaming RGB'] },
  { name: '🟡 Legendary', w: 1.8, items: ['Dominus Emas', 'Topi Kerucut Pelangi', 'Topeng Bayangan Api'] },
  { name: '🔴 MYTHIC', w: 0.2, items: ['Korblox Deathspeaker', 'Headless Horseman'] },
];

async function gacha({ msg, reply }) {
  const total = RARITY.reduce((n, r) => n + r.w, 0);
  let x = Math.random() * total;
  let rar = RARITY[0];
  for (const r of RARITY) {
    if (x < r.w) {
      rar = r;
      break;
    }
    x -= r.w;
  }
  const item = rar.items[Math.floor(Math.random() * rar.items.length)];
  const who = String(msg.pushName || 'Kamu');
  const hype = rar.w < 2 ? '\n🎉🎉🎉 GILA, BERUNTUNG BANGET!' : rar.w < 7 ? '\n🔥 Lumayan nih!' : '';
  return reply(`🎰 *GACHA ROBLOX*\n\n${who} menarik gacha...\n\nDapat: *${item}*\nRarity: ${rar.name}${hype}\n\n_(item virtual, hanya buat seru-seruan)_`);
}

const commands = { ngetik, tebakroblox, rr, gacharoblox: gacha };
commands.lombangetik = ngetik;
commands.kuisroblox = tebakroblox;
commands.roulette = rr;
commands.gacha = gacha;

module.exports = { commands };
