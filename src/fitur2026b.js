// Fitur tambahan tahap 2 yang terinspirasi dari Romabot2026.js. Murni JavaScript, tanpa API key dan tanpa internet.
//   !pomodoro [menit] | status | stop   timer pomodoro. TERSIMPAN di folder data bot: tidak hilang saat bot restart / aplikasi di-update
//   !konversisuhu <angka> <c|f|k>        konversi suhu (juga: !suhukonversi)
//   !pujian [@orang]                      kirim pujian (juga: !compliment)
//   !pdkt <nama>                          tips PDKT lucu
//   !roast2 <nama/deskripsi>              roast bercanda yang tidak kasar
//   !goldar <A|B|AB|O>                    sifat golongan darah (kepercayaan populer, seru-seruan)
//   !hitungumur <tgl-bln-thn>             sama dengan !tanggallahir
const persist = require('./persist');
const fitur2026 = require('./fitur2026');

const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const num = (n) => String(Math.round(n * 100) / 100);

function ctxOf(msg) {
  const m = msg.message || {};
  const c = m.ephemeralMessage ? m.ephemeralMessage.message || {} : m;
  return (c.extendedTextMessage && c.extendedTextMessage.contextInfo) || {};
}

// ---------- Pomodoro (tersimpan) ----------
const MAX_MIN = 180;
const sessions = new Map(); // "chat|nomor" -> { chat, jid, mins, endAt }
const timers = new Map();

persist.register('pomodoro', {
  dump: () => ({ sessions }),
  load: (d) => { for (const [k, v] of d.sessions || []) sessions.set(k, v); },
  resume: () => { for (const k of sessions.keys()) arm(k); }, // pasang ulang timer setelah bot (re)connect
});

function arm(key) {
  const s = sessions.get(key);
  if (!s) return;
  clearTimeout(timers.get(key));
  const t = setTimeout(() => finish(key), Math.max(1000, s.endAt - Date.now()));
  if (t.unref) t.unref();
  timers.set(key, t);
}

async function finish(key) {
  const s = sessions.get(key);
  if (!s) return;
  const late = Date.now() - s.endAt > 60000;
  const r = await persist.say(s.chat, {
    text: `🔔 *POMODORO SELESAI!*\n${s.mins} menit sudah berlalu${late ? ' (bot sempat mati/di-update, jadi pengingat ini terlambat)' : ''}.\nWaktunya istirahat 5 menit, @${digits(s.jid)} 🎉`,
    mentions: [s.jid],
  });
  if (r !== null || !persist.sock()) { sessions.delete(key); timers.delete(key); persist.snapshot(); }
}

async function pomodoro({ msg, args, reply, cfg }) {
  const chat = msg.key.remoteJid;
  const jid = msg.key.participant || msg.key.remoteJid;
  const key = chat + '|' + digits(jid);
  const a = (args[0] || '').toLowerCase();
  const cur = sessions.get(key);
  if (a === 'stop' || a === 'batal') {
    if (!cur) return reply('Kamu tidak punya timer pomodoro yang sedang jalan.');
    clearTimeout(timers.get(key)); timers.delete(key); sessions.delete(key); persist.snapshot();
    return reply('⏹️ Timer pomodoro dihentikan.');
  }
  if (a === 'status' || a === 'cek') {
    if (!cur) return reply(`Tidak ada timer. Mulai dengan ${cfg.prefix}pomodoro [menit].`);
    const sisa = Math.max(0, Math.ceil((cur.endAt - Date.now()) / 60000));
    return reply(`⏱️ Sisa waktu pomodoro: sekitar *${sisa} menit* (dari ${cur.mins} menit).`);
  }
  const mins = a ? parseInt(a, 10) : 25;
  if (!mins || mins < 1 || mins > MAX_MIN) return reply(`Format: ${cfg.prefix}pomodoro [1-${MAX_MIN} menit]\nContoh: ${cfg.prefix}pomodoro 25\nLainnya: ${cfg.prefix}pomodoro status / stop`);
  if (cur) return reply(`Kamu sudah punya timer yang jalan. Cek ${cfg.prefix}pomodoro status atau hentikan dengan ${cfg.prefix}pomodoro stop.`);
  sessions.set(key, { chat, jid, mins, endAt: Date.now() + mins * 60000 });
  arm(key);
  persist.snapshot();
  return reply(`⏱️ *POMODORO DIMULAI*\nDurasi: *${mins} menit*. Fokus dulu ya!\nBot akan mengingatkanmu setelah selesai (tetap jalan walau aplikasi di-update).\n\n💡 25 menit fokus, 5 menit istirahat; setelah 4 sesi istirahat 15-30 menit.`);
}

// ---------- Konversi suhu ----------
async function konversisuhu({ args, reply, cfg }) {
  const v = parseFloat(String(args[0] || '').replace(',', '.'));
  const raw = String(args[1] || '').toLowerCase().replace('°', '');
  const u = raw[0];
  if (isNaN(v) || !['c', 'f', 'k'].includes(u)) return reply(`Format: ${cfg.prefix}konversisuhu <angka> <c|f|k>\nContoh: ${cfg.prefix}konversisuhu 100 c`);
  const c = u === 'c' ? v : u === 'f' ? (v - 32) * 5 / 9 : v - 273.15;
  if (c < -273.15) return reply('Suhu itu di bawah nol mutlak, tidak mungkin ada 😅');
  const lines = [];
  if (u !== 'c') lines.push(`Celsius: ${num(c)}°C`);
  if (u !== 'f') lines.push(`Fahrenheit: ${num(c * 9 / 5 + 32)}°F`);
  if (u !== 'k') lines.push(`Kelvin: ${num(c + 273.15)}K`);
  return reply(`🌡️ *KONVERSI SUHU*\nInput: ${v}°${u.toUpperCase()}\n${lines.join('\n')}`);
}

// ---------- Pujian ----------
const PUJIAN = [
  'Kamu luar biasa! Terus semangat ya! 🌟', 'Senyummu bisa bikin hari jadi lebih cerah! ☀️', 'Kamu orang yang baik hati! 💖',
  'Dunia lebih indah karena ada kamu! 🌈', 'Kamu sering jadi inspirasi buat orang lain! ✨', 'Kemampuanmu menakjubkan! 🏆',
  'Aura kamu positif banget! 💫', 'Siapa pun yang dekat denganmu pasti beruntung! 🍀', 'Kamu pendengar yang baik, itu langka lho! 🎧',
  'Kerja kerasmu kelihatan, bangga banget! 💪',
];
async function pujian({ sock, msg, reply }) {
  const ci = ctxOf(msg);
  const target = (ci.mentionedJid || [])[0] || ci.participant;
  const me = msg.key.participant || msg.key.remoteJid;
  const p = pick(PUJIAN);
  if (target && digits(target) !== digits(me)) {
    return sock.sendMessage(msg.key.remoteJid, { text: `💝 *PUJIAN SPESIAL*\nDari @${digits(me)} untuk @${digits(target)}:\n\n"${p}"`, mentions: [me, target] }, { quoted: msg });
  }
  return sock.sendMessage(msg.key.remoteJid, { text: `💝 *PUJIAN UNTUKMU*\n@${digits(me)}, ${p}`, mentions: [me] }, { quoted: msg });
}

// ---------- PDKT ----------
const PDKT = [
  'Mulai dari hal kecil: balas storynya dengan komentar yang nyambung, bukan cuma emoji.',
  'Cari tahu hobinya, lalu ajak ngobrol soal itu. Orang senang kalau diajak bahas hal favoritnya.',
  'Jangan spam chat. Satu pesan yang menarik lebih baik daripada sepuluh "p".',
  'Ajak jalan santai dulu (ngopi/makan), tanpa tekanan. Bukan langsung nembak.',
  'Jadi pendengar yang baik. Ingat detail kecil yang dia ceritakan dan sebut lagi nanti.',
  'Bercandalah secukupnya, tapi tetap sopan dan tahu batas.',
  'Perhatikan sinyalnya: kalau dia nyaman dan balasnya antusias, lanjut. Kalau cuek terus, hormati dan mundur dengan elegan.',
  'Rapi dan wangi itu modal dasar. Percaya diri jauh lebih menarik daripada gombalan.',
];
async function pdkt({ args, reply, cfg }) {
  const nama = args.join(' ').trim();
  if (!nama) return reply(`Format: ${cfg.prefix}pdkt <nama>\nContoh: ${cfg.prefix}pdkt Rina`);
  const tips = [...PDKT].sort(() => Math.random() - 0.5).slice(0, 5);
  return reply(`💌 *TIPS PDKT: ${nama.toUpperCase().slice(0, 40)}*\n\n${tips.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\n_Semoga berhasil! 🍀 Yang penting saling nyaman dan saling menghargai._`);
}

// ---------- Roast bercanda ----------
const ROAST = [
  (n) => `${n} itu orangnya konsisten: janji "5 menit lagi" selalu berarti 1 jam lagi.`,
  (n) => `Kalau ada lomba tidur, ${n} pasti juara, tapi telat datang ke lombanya.`,
  (n) => `Baterai HP ${n} lebih sering sekarat daripada semangat kerjanya.`,
  (n) => `${n} bilang "sebentar lagi sampai" padahal baru mau mandi.`,
  (n) => `Mantan terakhir ${n} aja bilang: "Aku nggak ditinggalin, cuma di-read doang."`,
  (n) => `Kalau ${n} jadi sinyal WiFi, pasti sering hilang pas lagi dibutuhin.`,
  (n) => `Rencana ${n} itu rapi banget... di kepala. Eksekusinya masih loading.`,
  (n) => `${n} paling jago ngecek chat: dibuka, dibaca, nggak dibalas.`,
];
async function roast2({ args, reply, cfg }) {
  const nama = args.join(' ').trim().slice(0, 40);
  if (!nama) return reply(`Format: ${cfg.prefix}roast2 <nama atau deskripsi>\nContoh: ${cfg.prefix}roast2 Budi`);
  const r = [...ROAST].sort(() => Math.random() - 0.5).slice(0, 4).map((f, i) => `${i + 1}. ${f(nama)}`);
  return reply(`🔥 *ROAST: ${nama.toUpperCase()}*\n\n${r.join('\n')}\n\n_Cuma bercanda ya! 😂_`);
}

// ---------- Golongan darah ----------
const GOLDAR = {
  A: ['rapi, teliti, dan bertanggung jawab', 'cenderung perfeksionis dan gampang cemas', 'cocok dengan A dan O'],
  B: ['kreatif, santai, dan fleksibel', 'kadang susah diatur dan moodnya naik turun', 'cocok dengan B dan AB'],
  AB: ['unik, rasional, dan pandai bergaul', 'kadang sulit ditebak dan plin-plan', 'cocok dengan AB dan B'],
  O: ['percaya diri, tegas, dan pemimpin alami', 'bisa keras kepala dan tidak sabaran', 'cocok dengan O dan A'],
};
async function goldar({ args, reply, cfg }) {
  const g = String(args[0] || '').toUpperCase().replace(/[+-]$/, '');
  if (!GOLDAR[g]) return reply(`Format: ${cfg.prefix}goldar <A|B|AB|O>\nContoh: ${cfg.prefix}goldar O`);
  const [plus, minus, cocok] = GOLDAR[g];
  return reply(`🩸 *GOLONGAN DARAH ${g}*\n\n✅ Kelebihan: ${plus}\n⚠️ Kekurangan: ${minus}\n💞 Kecocokan: ${cocok}\n\n_Ini cuma kepercayaan populer untuk seru-seruan, bukan sains._`);
}

const commands = {
  pomodoro,
  konversisuhu,
  suhukonversi: konversisuhu,
  pujian,
  compliment: pujian,
  pdkt,
  roast2,
  goldar,
  cekdarah: goldar,
};
if (fitur2026.commands.tanggallahir) commands.hitungumur = fitur2026.commands.tanggallahir;

module.exports = { commands };
