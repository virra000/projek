// Penanganan pesan & perintah. Tambah perintah baru di objek `commands`.
const settings = require('./settings');
const sticker = require('./sticker');
const tools = require('./tools');
const games = require('./games');
const fun = require('./fun');
const downloader = require('./downloader');
const pending = require('./pending');
const media = require('./media');
const quiz = require('./quiz');
const tebak = require('./tebak');
const refgame = require('./refgame');
const play = require('./play');
const info = require('./info');
const group = require('./group');
const ownergrup = require('./ownergrup');
const adminTools = require('./admin');
const ai = require('./ai');
const rvo = require('./rvo');
const roblox = require('./roblox');
const seru = require('./seru');
const grupseru = require('./grupseru');
const grupseru2 = require('./grupseru2');
const grupseru3 = require('./grupseru3');
const grupseru4 = require('./grupseru4');
const grupseru5 = require('./grupseru5');
const grupseru6 = require('./grupseru6');
const grupseru7 = require('./grupseru7');
const grupseru8 = require('./grupseru8');
const adminplus = require('./adminplus');
const permainan = require('./permainan');
const berguna = require('./berguna');
const berguna2 = require('./berguna2');
const berguna3 = require('./berguna3');
const fiturbaru5 = require('./fiturbaru5');
const fiturbaru6 = require('./fiturbaru6');
const fiturbaru7 = require('./fiturbaru7');
const ownerplus = require('./ownerplus');
const grupplus = require('./grupplus');
for (const n of grupplus.GAMES) fiturbaru7.GAMES.add(n);
const fitur2026 = require('./fitur2026');
const fitur2026b = require('./fitur2026b');
const barcode = require('./barcode');
const promo = require('./promo');
const menu = require('./menu');
const jobs = require('./jobs');
const fotoseru = require('./fotoseru');
const selfreply = require('./selfreply');
const premium = require('./premium');
const aiimage = require('./aiimage');
const fiturbaru = require('./fiturbaru');
const fiturbaru2 = require('./fiturbaru2');
const fiturbaru3 = require('./fiturbaru3');
const fiturbaru4 = require('./fiturbaru4');
const fiturref = require('./fiturref');
const fiturref2 = require('./fiturref2');
const fiturref3 = require('./fiturref3');
const pinterest = require('./pinterest');
const fitur2027 = require('./fitur2027');
const antiban = require('./antiban');
const antistroll = require('./antistroll');
const sholat = require('./sholat');
const agenda = require('./agenda');
const undercover = require('./undercover');
const pengadilan = require('./pengadilan');
const stikerplus = require('./stikerplus');
const fitur2028 = require('./fitur2028');
const fitur2029 = require('./fitur2029');
const fitur2030 = require('./fitur2030');
const fitur2031 = require('./fitur2031');
const toolspro = require('./toolspro');
const gambarpro = require('./gambarpro');
const pelengkap = require('./pelengkap');
const bomwaktu = require('./bomwaktu');
const gamekilat = require('./gamekilat');
const unggulan = require('./unggulan');
const fokus = require('./fokus');
const toolsbaru = require('./toolsbaru');
const tiktokplus = require('./tiktokplus');

const COOLDOWN_MS = 3000;
const lastUse = new Map();
const lastAuto = new Map();

// Balasan otomatis bawaan untuk tes (bisa diubah owner lewat perintah)
const DEFAULT_RULES = {
  halo: 'Halo juga! Ada yang bisa dibantu?',
  p: 'Ya, ada apa?',
};

function getText(msg) {
  const m = msg.message;
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    ''
  );
}

function senderNumber(msg) {
  const jid = msg.key.participant || msg.key.remoteJid || '';
  return jid.split('@')[0].split(':')[0];
}

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

// Nomor telepon dinormalkan: hanya angka, awalan 0 dianggap 62 (0812... = 62812...)
function phone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}

// Semua nomor telepon asli milik pengirim pesan.
// WhatsApp kini sering memakai ID acak "@lid" sebagai pengirim, bukan nomor telepon,
// sehingga owner tidak dikenali. Nomor aslinya ada di field alternatif (participantAlt,
// remoteJidAlt, dst. tergantung versi Baileys), jadi semuanya diperiksa di sini.
function senderPhones(msg) {
  const k = msg.key || {};
  const group = (k.remoteJid || '').endsWith('@g.us');
  const raw = group
    ? [k.participant, k.participantAlt, k.participantPn, k.senderPn]
    : [k.remoteJid, k.remoteJidAlt, k.participant, k.participantAlt, k.participantPn, k.senderPn];
  return raw
    .filter((j) => j && !String(j).endsWith('@lid'))
    .map((j) => phone(String(j).split('@')[0].split(':')[0]))
    .filter(Boolean);
}

// huruf kecil, buang tanda baca, rapikan spasi.
// Catatan: Node di Android (nodejs-mobile) tidak mendukung \p{L}, jadi pakai rentang huruf manual
// (a-z, angka, huruf Latin beraksen, Cyrillic).
function norm(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9À-ɏЀ-ӿ]+/g, ' ')
    .trim();
}

function getRules() {
  return settings.get('rules', DEFAULT_RULES);
}

// Cari kata kunci yang ada di dalam pesan (utamakan yang terpanjang)
function findRule(text) {
  const padded = ' ' + norm(text) + ' ';
  const rules = getRules();
  let bestKey = null;
  let bestLen = 0;
  for (const kw of Object.keys(rules)) {
    const k = norm(kw);
    if (k && padded.includes(' ' + k + ' ') && k.length > bestLen) {
      bestKey = kw;
      bestLen = k.length;
    }
  }
  return bestKey !== null ? rules[bestKey] : null;
}

// Cek apakah pengirim admin grup. Mengembalikan null kalau bukan di grup.
async function isGroupAdmin(sock, msg) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) return null;
  const meta = await sock.groupMetadata(jid);
  const ids = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
  return meta.participants.some(
    (p) =>
      p.admin &&
      [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );
}

const commands = {
  ping: async ({ msg, reply }) => {
    const t = msg.messageTimestamp;
    const n = Number(t && typeof t.toNumber === 'function' ? t.toNumber() : t);
    const ms = n ? Math.max(0, Date.now() - n * 1000) : null;
    return reply('Pong! Bot aktif.' + (ms !== null ? `\n⚡ Respon: ${ms} ms` : ''));
  },

  // Semua menu (menu, adminmenu, ownermenu, publiccmd, admincmd, ownercmd, groupcmd) ada di menu.js
  ...menu.commands,

  // Fitur dari menu referensi (fun, ramalan, kontrol bot owner); ditaruh awal supaya perintah lama tidak tertimpa
  ...fitur2027.commands,
  ...stikerplus.commands,

  // Fitur tambahan dari Romabot2026.js (fitur2026.js dan fitur2026b.js). Ditaruh di awal supaya perintah lama
  // yang sudah ada di modul lain (mis. zodiak, motivasi) tidak tertimpa.
  ...fitur2026.commands,
  ...fitur2026b.commands,

  owner: async ({ reply, cfg }) =>
    reply(cfg.owner ? `Owner: wa.me/${cfg.owner}` : 'Owner belum diatur.'),

  // Berguna untuk mengisi daftar "Kecuali" / "Hanya untuk" di pengaturan Balas pesan sendiri
  id: async ({ msg, reply }) => {
    const jid = msg.key.remoteJid || '';
    const isGroup = jid.endsWith('@g.us');
    return reply(`${isGroup ? 'ID grup' : 'ID chat'}: ${jid.split('@')[0]}`);
  },

  daftar: async ({ reply }) => {
    const rules = getRules();
    const keys = Object.keys(rules);
    if (!keys.length) return reply('Belum ada kata kunci.');
    return reply(
      `*Kata kunci balasan otomatis* (${settings.get('autoreply', true) ? 'AKTIF' : 'MATI'})\n` +
        keys.map((k) => `- ${k}`).join('\n')
    );
  },

  tambah: async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const raw = args.join(' ');
    const i = raw.indexOf('|');
    const kw = i >= 0 ? raw.slice(0, i).trim() : '';
    const ans = i >= 0 ? raw.slice(i + 1).trim() : '';
    if (!norm(kw) || !ans) return reply(`Format: ${cfg.prefix}tambah kata kunci | balasan`);
    const rules = { ...getRules() };
    rules[kw.toLowerCase()] = ans;
    settings.set('rules', rules);
    return reply(`Tersimpan. Kalau ada yang mengetik "${kw}", bot akan membalas:\n${ans}`);
  },

  hapus: async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const kw = args.join(' ').trim().toLowerCase();
    if (!kw) return reply(`Format: ${cfg.prefix}hapus kata kunci`);
    const rules = { ...getRules() };
    if (!(kw in rules)) return reply('Kata kunci itu tidak ada. Cek dengan perintah daftar.');
    delete rules[kw];
    settings.set('rules', rules);
    return reply(`Kata kunci "${kw}" dihapus.`);
  },

  autoreply: async ({ args, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const v = (args[0] || '').toLowerCase();
    if (v !== 'on' && v !== 'off') {
      return reply(`Balasan otomatis sedang ${settings.get('autoreply', true) ? 'AKTIF' : 'MATI'}. Pakai: autoreply on/off`);
    }
    settings.set('autoreply', v === 'on');
    return reply(`Balasan otomatis ${v === 'on' ? 'diaktifkan' : 'dimatikan'}.`);
  },

  antidelete: async ({ args, reply, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const v = (args[0] || '').toLowerCase();
    if (v !== 'on' && v !== 'off') {
      return reply(`Anti-hapus sedang ${settings.get('antidelete', true) ? 'AKTIF' : 'MATI'}. Pakai: antidelete on/off`);
    }
    settings.set('antidelete', v === 'on');
    return reply(`Anti-hapus ${v === 'on' ? 'diaktifkan' : 'dimatikan'}.`);
  },

  // Perintah stiker (stiker, stikersuara, dan nama lainnya) ada di sticker.js
  ...sticker.commands,

  // Perintah tambahan (tagall, hidetag, infogrup, dadu, pilih, hitung, jam, uptime) ada di tools.js
  ...tools.commands,
  // !barcode <teks>
  ...barcode.commands,
  // !setpromosi <link saluran>
  ...promo.commands,

  // Game (games.js) dan pengunduh video (downloader.js)
  ...games.commands,
  ...fun.commands,
  // Seru-seruan grup Romabot (comblang, top, botol, roast, puji, gombal, sultan, lempar) ada di grupseru.js
  ...grupseru.commands,
  // Seru-seruan grup tahap 2 (bagitim, polling, cekjodoh, zodiak, pantun, mvp, arisan) ada di grupseru2.js
  ...grupseru2.commands,
  // Seru-seruan grup tahap 3 (makanapa, mancing, tembak, nikah, namapanggung, belumpernah, hukuman, hitungcepat) ada di grupseru3.js
  ...grupseru3.commands,
  // Seru-seruan grup tahap 4 (wordle, cerita/lanjut, benarsalah, ramalan, peluk/tos/colek/elus/semangati, bj/hit/stand) ada di grupseru4.js
  ...grupseru4.commands,
  // Seru-seruan grup tahap 5 (boss/serang, gantung, tebakbendera, kartu, isekai) ada di grupseru5.js
  ...grupseru5.commands,
  // Seru-seruan tahap 6, ramai-ramai atau sendiri (ulartangga, mastermind, simon, akusiapa) + Koin Roma (harian, kerja, dompet, kirim, rampok, topkoin, toko, beli) ada di grupseru6.js
  ...grupseru6.commands,
  // Seru-seruan tahap 7 (cekiq, cekaura, kerangajaib, paling, penghargaan, gosip, superpower, hewanku, profesi, rapor, alasan, mocking, vokal, morse, tampar, pukul, cubit) ada di grupseru7.js
  ...grupseru7.commands,
  // Seru-seruan tahap 8 (mafia/bunuh/selidiki/lindungi/eksekusi, hack, santet, pasanganhari, sialhari) ada di grupseru8.js
  ...grupseru8.commands,
  // Permainan banyak pemain (sambungkata, bom/oper, bedaemoji) ada di permainan.js
  ...permainan.commands,
  // Fitur berguna (ingatkan, catat, konversi, umur, bagirata, terjemah, pw) ada di berguna.js
  ...berguna.commands,
  // Fitur berguna tahap 2 (bmi, cicilan, diskon, hitungmundur, kalender, base64, gayateks, hitungkata, singkat) ada di berguna2.js
  ...berguna2.commands,
  // Fitur berguna tahap 3 (kas, absen/hadir/izin/sakit, terbilang, romawi, hari, persen, urut, piket, zona) ada di berguna3.js
  ...berguna3.commands,
  // Fitur baru tahap 5 (tools hitung & teks, utang/target/habit/ultah, game koin solo, undian, tutupgc/bukagc) ada di fiturbaru5.js
  ...fiturbaru5.commands,
  // Fitur baru tahap 6 (sambungkata, nasib, tesbalasan) ada di fiturbaru6.js
  ...fiturbaru6.commands,
  // Fitur baru tahap 7 (tools: ceknik, cekplat, zakat, bunga, persamaan, caesar, biner, dst.; game: ranjau, 2048, c4, jembatan, reflex, memori) ada di fiturbaru7.js
  ...fiturbaru7.commands,
  // Keamanan & fun grup tahap 2 (panic, auditgrup, lapor, votekick, jebakan, percobaan, spy, kabinet, tilang, kursipanas) ada di grupplus.js
  ...grupplus.commands,
  // Game seru (ngetik, tebakroblox, rr, gacharoblox) dan profil Roblox (cproblox)
  ...seru.commands,
  ...roblox.commands,
  ...downloader.commands,

  // Tools foto (hd, blur, hitamputih, putar, kompres, dst.) ada di media.js
  ...media.commands,

  // Kuis tebak-tebakan, level, dan papan peringkat ada di quiz.js
  ...quiz.commands,

  // 34 jenis tebak-tebakan tambahan (tebakkata, tebakhewan, tebakfilm, dst.) ada di tebak.js
  ...tebak.commands,

  // Game tambahan (asahotak, caklontong, family100, susunkata, tebaklagu, gamemode, dst.) ada di refgame.js
  // Harus setelah quiz/tebak karena membungkus !hint dan !nyerah supaya Family 100 ikut terlayani.
  ...refgame.commands,

  // Putar lagu: play <judul> ada di play.js
  ...play.commands,

  // Info & cek cepat (cuaca, gempa, kurs, wiki, kripto) ada di info.js
  ...info.commands,

  // Fitur grup (welcome, warn, mute, antilink, afk, giveaway, poll) ada di group.js
  ...group.commands,
  // Owner mengatur welcome/lmsg dari chat pribadi (pilih grup, ya/tidak, setwelcome/setlmsg); di dalam grup tetap memakai group.js
  ...ownergrup.commands,

  // Fitur admin/owner tambahan (boton/botoff, ban, co-owner, add, listgrup, siaran, dst.) ada di admin.js
  ...adminTools.commands,
  // beowner / unbeowner / cekowner (owner dinamis) ada di ownerplus.js; ditaruh setelah admin.js supaya menggantikan tambahowner/hapusowner lama
  ...ownerplus.commands,

  // Admin grup tambahan (aktif/inaktif/kickinaktif, jadwalgrup, pengumuman, aturan, filter, pesansementara, kunciinfo, approval) ada di adminplus.js
  ...adminplus.commands,

  // Chat AI (ai, ask, tanya, aistatus) ada di ai.js; API key diatur lewat aplikasi
  ...ai.commands,

  // Buka media sekali lihat (rvo, rvogrup) ada di rvo.js; khusus owner & bot
  ...rvo.commands,

  // Permainan tebak foto (tebakfoto, tebakpp, soalfoto) ada di fotoseru.js
  ...fotoseru.commands,

  // Premium: kelola (premium, listpremium, unpremium) ada di premium.js; fitur AI foto khusus premium
  // (colorize) ada di aiimage.js; !setimgmodel khusus owner
  ...premium.commands,
  ...aiimage.commands,
  ...aiimage.ownerCommands,

  // Fitur v22 (cekresi, kurir, cekip, koreksi, parafrase, jelasin5) ada di fiturbaru.js
  ...fiturbaru.commands,

  // Fitur dari menu referensi (nulis, folio, kodebahasa, enc/dec, infogempa, ytsearch, cekperangkat, totag, kickme) ada di fiturbaru2.js
  ...fiturbaru2.commands,

  // Daftar toko, transaksi, toptv, cekchannel, runtime, report, changelog ada di fiturbaru3.js
  ...fiturbaru3.commands,

  // setppgc & reqjoin ada di fiturbaru4.js
  ...fiturbaru4.commands,

  // Fitur dari menu referensi tahap 1 (qr, tts, tourl, waifu, husbu, quotesanime, randomanime, gimage, ehex/dhex, readmore, toviewonce) ada di fiturref.js
  ...fiturref.commands,
  // Fitur dari menu referensi tahap 2 (iqc, qcwa, trigger, fakereply, meme, ppcp, topdf) ada di fiturref2.js
  ...fiturref2.commands,
  // Fitur menu referensi tahap 3 (kick, unwarn, setmaxwarn, revoke, savekontak, me, stats) ada di fiturref3.js
  ...fiturref3.commands,
  // .antibanwa on/off (owner / bot) ada di antiban.js
  ...antiban.commands,
  // .antistroll on/off (owner / bot): hapus stiker bersuara yang terlalu keras + warn, kick bila lebih dari 4x, ada di antistroll.js
  ...antistroll.commands,
  // !jadwalsholat / !kotasholat (hitung offline) ada di sholat.js
  ...sholat.commands,
  // !event / !ikut / !mungkin / !gabisa / !hapusevent (agenda + RSVP + pengingat) ada di agenda.js
  ...agenda.commands,
  // !undercover / !uc (game tebak penyusup, kata rahasia lewat DM) ada di undercover.js
  ...undercover.commands,
  // !pengadilan (sidang lucu-lucuan: terdakwa, jaksa, pembela, juri, hakim ketok palu) ada di pengadilan.js
  ...pengadilan.commands,
  // Game baru (tebakwarna, mathrush, kotakmisteri, taruhkoin) + tools (hashing, uuidgen, infowarna, selisihhari, ukuranfile) ada di fitur2028.js
  ...fitur2028.commands,
  // Game (artiemoji, rodaroma, duelkoin, tinggirendah) + tools (cekbmr, tulisbalik, tabelkali, rataangka) ada di fitur2029.js
  ...fitur2029.commands,
  // Tools canggih (ilmiah, jwtdecode, kekuatanpw, unixtime, subnet, palet, bandingteks, bedahurl, cekregex) ada di fitur2030.js
  ...fitur2030.commands,
  // Game seru (hero RPG, balapkuda, labirin) ada di fitur2031.js
  ...fitur2031.commands,
  // Tools canggih (hmac, cron, waktudunia, casing, analisateks, luhn, csvjson, jsoncsv, jsonget, matriks, hexteks) ada di toolspro.js
  ...toolspro.commands,
  // Gambar kartu (tweet, tweetgelap, notif, quote, sertifikat, ytkomen) ada di gambarpro.js
  ...gambarpro.commands,
  // Pelengkap sehari-hari (patungan, nabung, kocok, roda, giliran, namaunik, jadwalbelajar) ada di pelengkap.js
  ...pelengkap.commands,
  // Game Bom Waktu / Kentang Panas (!bom) ada di bomwaktu.js
  ...bomwaktu.commands,
  // 5 game seru baru (!tikus, !kapal, !pig, !katalarang, !ular) ada di gamekilat.js
  ...gamekilat.commands,
  // !secretsanta, !lelang, !todo, !bracket, !tepat ada di unggulan.js
  ...unggulan.commands,
  // Tools baru (hijriyah, weton, ekstrak, baris, tagihan) ada di toolsbaru.js
  ...toolsbaru.commands,
  // Fitur TikTok baru (ttvideo, ttacak, playvn, ttcari) ada di tiktokplus.js
  ...tiktokplus.commands,
  // Mode fokus owner (fokus on/off, izinchat, cabutchat): bot hanya melayani chat yang diizinkan, ada di fokus.js
  ...fokus.commands,

};

// !pin <kata kunci> = cari foto Pinterest (premium); !pin sambil membalas pesan tanpa kata kunci = sematkan pesan
commands.pin = pinterest.makePin(adminTools.commands.pinpesan);
commands.pinterest = pinterest.makePin(null);

// Perintah khusus pengguna premium (owner, co-owner, dan bot sendiri selalu boleh). Alias ikut terkunci.
premium.addGated(...Object.keys(aiimage.commands), 'stabil', 'stabilkan', 'stabilize');

// Alias dari menu referensi
commands.brat2 = commands.brat;
// Nama perintah ala menu referensi untuk fitur grup yang sudah ada
if (commands.setnamagrup) commands.setname = commands.setnamagrup;
if (commands.setdeskripsi) commands.setdesc = commands.setdeskripsi;
if (commands.pinpesan) commands.pinmsg = commands.pinpesan;
if (commands.infogrup) commands.groupinfo = commands.infogrup;
commands.encrypt = commands.enc;
commands.decrypt = commands.dec;
commands.bratvideo = commands.bratvid;
commands.readviewonce = commands.rvo;
commands.tomp3 = commands.toaudio;
commands.setwm = adminTools.commands.setpackauthor; // setwm pack | author (owner)
commands.resetwm = async (ctx) => adminTools.commands.setpackauthor({ ...ctx, args: ['reset'] });

// Perintah yang aman diulang otomatis kalau bot terputus di tengah proses (hasilnya hanya dikirim ke pengirim,
// tidak mengubah data grup). Perintah lain yang sedang jalan saat putus cukup diberitahukan ke pengirim.
jobs.setResumable([
  'download', 'dl', 'play', 'lagu', 'lirik', 'lyrics',
  'tomedia', 'tovid', 'brat', 'bratvid', 'stiker', 'stikeraudio', 'sa',
  ...Object.keys(media.commands || {}),
  'iqc', 'tweet', 'tweetgelap', 'notif', 'quote', 'kutipan', 'sertifikat', 'ytkomen', 'nulis', 'folio', 'toptv', 'ptvtovideo', 'setppgc', 'qcwa', 'trigger', 'meme', 'ppcp', 'topdf', 'qr', 'tts', 'tourl', 'waifu', 'husbu', 'randomanime', 'quotesanime', 'gimage', 'toviewonce',
  'ai', 'ask', 'tanya', 'barcode', 'ttp', 'attp', 'scircle', 'smeme', 'emojimix', 'tupai', 'nightcore', 'fast', 'slow', 'deep', 'fat', 'robot', 'bass', 'earrape', 'blown', 'tovn', 'pinterest', 'cekresi', 'resi', 'lacak', 'cekip', '_audio',
], ['siaran', 'globalchat']);

async function handleMessage(sock, msg, cfg, opts = {}) {
  const jid = msg.key.remoteJid;
  if (!jid || jid === 'status@broadcast') return;

  // Hitung keaktifan anggota grup (untuk !aktif / !inaktif), termasuk pesan tanpa teks
  try {
    adminplus.track(msg);
  } catch (_) {}

  const text = getText(msg).trim();
  if (!text) return;

  // Pesan fromMe (dikirim dari akun bot sendiri) selalu dianggap dari owner.
  // Pengirim lain dianggap owner kalau salah satu nomor aslinya cocok dengan BOT_OWNER
  // (termasuk saat WhatsApp memakai ID @lid, nomornya dibaca dari field alternatif).
  const num = msg.key.fromMe ? cfg.number : senderNumber(msg);
  const ownerPhone = phone(cfg.owner);
  const isOwner =
    !!msg.key.fromMe ||
    (!!ownerPhone && senderPhones(msg).includes(ownerPhone)) ||
    adminTools.isCoOwner(msg);
  const reply = (t) => sock.sendMessage(jid, { text: t }, { quoted: msg });

  // Fitur grup: pesan orang yang di-mute, anti-link, dan pemberitahuan AFK
  try {
    if (await group.onMessage({ sock, msg, text, cfg, isOwner })) return;
  } catch (e) {
    console.log('Gagal memproses fitur grup:', e.message);
  }

  // Bot di-mute (!mutebot): member biasa tidak dilayani. Admin, owner, dan bot tetap dilayani.
  try {
    if (await group.botMuted(sock, msg, isOwner)) return;
  } catch (e) {
    console.log('Gagal cek mute bot:', e.message);
  }

  // Balasan "ya" ke pertanyaan bot ("mau dijadikan audio?") setelah unduhan video
  const pq = pending.matches(msg);
  if (pq && /^(ya|iya|y|yes|yoi|mau|boleh|ok|oke|gas|mp3|audio)$/.test(norm(text))) {
    jobs.running(msg, '_audio');
    await downloader.convertToAudio({ sock, msg, reply, cfg }, pq);
    return;
  }

  // Balasan owner di chat pribadi untuk alur .welcome / .lmsg (pilih grup -> ya/tidak -> .setwelcome / .setlmsg)
  try {
    if (await ownergrup.onReply({ sock, msg, text, cfg, isOwner, reply })) return;
  } catch (e) {
    console.log('Gagal memproses atur welcome pribadi:', e.message);
  }

  // Bukan perintah -> cek jawaban kuis dulu, lalu balasan otomatis berdasarkan kata kunci
  if (!text.startsWith(cfg.prefix)) {
    try {
      if (await grupseru4.onMessage({ sock, msg, text })) return;
    } catch (e) {
      console.log('Gagal memproses wordle:', e.message);
    }
    try {
      if (await grupseru5.onMessage({ sock, msg, text })) return;
    } catch (e) {
      console.log('Gagal memproses gantung:', e.message);
    }
    try {
      if (await grupseru6.onMessage({ sock, msg, text })) return;
    } catch (e) {
      console.log('Gagal memproses game seru:', e.message);
    }
    try {
      if (await unggulan.onMessage({ sock, msg, text })) return; // santa, bid lelang, gas/stop tepat waktu
    } catch (e) {
      console.log('Gagal memproses fitur unggulan:', e.message);
    }
    try {
      if (await gamekilat.onMessage({ sock, msg, text })) return; // tikus, dadu nekat, kata terlarang
    } catch (e) {
      console.log('Gagal memproses game kilat:', e.message);
    }
    try {
      if (await bomwaktu.onMessage({ sock, msg, text })) return; // ikut & oper bom
    } catch (e) {
      console.log('Gagal memproses game bom:', e.message);
    }
    try {
      if (await fiturbaru7.onMessage({ sock, msg, text })) return; // reflex & memori emoji
    } catch (e) {
      console.log('Gagal memproses game reflex/memori:', e.message);
    }
    try {
      if (await fiturbaru6.onMessage({ sock, msg, text })) return; // jawaban game sambung kata
    } catch (e) {
      console.log('Gagal memproses sambung kata:', e.message);
    }
    try {
      if (await fiturbaru3.onMessage({ sock, msg, text })) return; // kata kunci daftar grup (!addlist)
    } catch (e) {
      console.log('Gagal memproses daftar grup:', e.message);
    }
    try {
      await adminplus.onMessage({ sock, msg, text }); // filter kata kunci per grup (tidak menghentikan proses lain)
    } catch (e) {
      console.log('Gagal memproses filter grup:', e.message);
    }
    try {
      if (await permainan.onMessage({ sock, msg, text })) return;
    } catch (e) {
      console.log('Gagal memproses permainan grup:', e.message);
    }
    try {
      if (await fun.onMessage({ sock, msg, text })) return;
    } catch (e) {
      console.log('Gagal memproses permainan:', e.message);
    }
    try {
      if (await refgame.onMessage({ sock, msg, text, cfg })) return;
      if (await quiz.onMessage({ sock, msg, text, cfg })) return;
    } catch (e) {
      console.log('Gagal memproses jawaban kuis:', e.message);
    }
    if (!settings.get('autoreply', true)) return;
    // Pesan dari akun sendiri: balasan kata kunci mengikuti pengaturan "Balas pesan sendiri"
    if (msg.key.fromMe && !selfreply.autoAllowed(msg)) return;
    const answer = findRule(text);
    if (!answer) return;
    if (!isOwner) {
      const now = Date.now();
      if (now - (lastAuto.get(num) || 0) < COOLDOWN_MS) return;
      lastAuto.set(num, now);
    }
    await reply(answer);
    return;
  }

  const [name, ...args] = text.slice(cfg.prefix.length).split(/\s+/);
  const cmd = commands[name.toLowerCase()];
  if (!cmd) return;

  // Mode game dimatikan admin grup (!gamemode off): perintah game tidak dijalankan, owner dikecualikan
  if (refgame.isBlocked(name, msg, isOwner) || ((fiturbaru7.GAMES.has(name.toLowerCase()) || fitur2028.GAMES.has(name.toLowerCase()) || fitur2029.GAMES.has(name.toLowerCase()) || fitur2031.GAMES.has(name.toLowerCase()) || bomwaktu.GAMES.has(name.toLowerCase()) || gamekilat.GAMES.has(name.toLowerCase()) || unggulan.GAMES.has(name.toLowerCase())) && refgame.isBlocked('family100', msg, isOwner))) {
    return reply(`🔇 Game dimatikan di grup ini. Admin bisa menyalakannya dengan ${cfg.prefix}gamemode on`);
  }

  // Fitur premium: selain premium/owner ditolak sebelum sempat memakai jeda atau antrean
  if (!isOwner && premium.isGated(name) && !premium.isPremium(msg)) {
    return reply(premium.deniedText(cfg));
  }

  // Menu disembunyikan owner (!menuoff): member tidak mendapat balasan apa pun
  if (!isOwner && settings.get('menuoff', false) && /^(menu\d*|help|publiccmd|menutebak|tebakmenu)$/.test(name.toLowerCase())) return;

  // .antibanwa: member yang membanjiri perintah diabaikan sementara (owner / bot tidak pernah dibatasi)
  const flood = antiban.floodCheck(msg, isOwner);
  if (flood === 'drop') return;
  if (flood === 'warn') return reply(antiban.floodNotice(cfg));

  jobs.running(msg, name.toLowerCase());
  await cmd({ sock, msg, args, reply, cfg, isOwner });
}

module.exports = { handleMessage, commands, getText };
