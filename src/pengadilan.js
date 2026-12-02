// PENGADILAN GRUP - sidang lucu-lucuan di grup: satu anggota "didakwa" atas tuduhan konyol,
// anggota lain jadi juri, bot jadi Hakim Ketua yang ketok palu di akhir.
//   !pengadilan @orang <tuduhan>   (atau balas pesannya) buka sidang selama 90 detik
//   !bersalah / !bebas             suara juri (rahasia sampai palu diketok, boleh berubah pikiran)
//   !saksi <ucapan>                bicara di sidang (sebagai saksi / jaksa / pembela / terdakwa)
//   !pengadilan bela               jadi pembela terdakwa
//   !keberatan                     ajukan keberatan (hakim yang memutuskan, maks 3x)
//   !pengadilan putusan            (jaksa / owner) ketok palu lebih cepat
//   !pengadilan batal              (jaksa / owner) batalkan sidang
//   !pengadilan status             lihat jalannya sidang
//   !pengadilan rekor              papan "residivis" dan jaksa terbaik grup
// Semua hukuman hanya hiburan: tidak ada yang benar-benar dikeluarkan, dibisukan, atau dipotong koinnya.
const settings = require('./settings');

const DURATION_MS = 90 * 1000;
const WARN_MS = 30 * 1000; // pengingat saat sisa waktu segini
const MIN_VOTES = 3;
const MAX_TESTIMONY = 8;
const MAX_OBJECTION = 3;
const REC_KEY = 'pengadilanRekor';

const trials = new Map(); // chat -> sidang yang sedang berjalan

const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const isGroup = (msg) => String(msg.key.remoteJid || '').endsWith('@g.us');

function me(sock, msg) {
  if (msg.key.fromMe) {
    const id = String((sock.user && sock.user.id) || '').replace(/:\d+@/, '@');
    return { id, alt: '', num: digits(id) };
  }
  const k = msg.key;
  return { id: k.participant || k.remoteJid, alt: k.participantAlt || '', num: digits(k.participantAlt || k.participant || k.remoteJid) };
}
const idsOf = (p) => [digits(p.id), digits(p.alt)].filter(Boolean);
const same = (a, b) => { const x = idsOf(a); return idsOf(b).some((d) => x.includes(d)); };
const tag = (p) => '@' + (p.num || digits(p.alt || p.id));
const person = (jid) => ({ id: jid, alt: '', num: digits(jid) });

function ctxInfo(msg) {
  const m = msg.message || {};
  const c = m.extendedTextMessage || m.imageMessage || m.videoMessage || {};
  return c.contextInfo || {};
}
// Orang yang di-@ atau, kalau tidak ada, pengirim pesan yang dibalas.
function targetOf(msg) {
  const ci = ctxInfo(msg);
  const list = (ci.mentionedJid || []).slice();
  if (!list.length && ci.participant) list.push(ci.participant);
  return list[0] || null;
}

const say = (sock, chat, text, people) =>
  sock.sendMessage(chat, { text, mentions: (people || []).map((p) => p.id) });

// ---------- isi cerita ----------
const OPENERS = [
  'Hadirin dimohon berdiri... eh, duduk saja, sambil scroll juga boleh.',
  'Sidang kali ini dijamin lebih seru daripada sinetron jam tujuh.',
  'Palu sudah siap, es teh sudah siap, drama tinggal dimulai.',
  'Demi keadilan dan kuota internet, sidang saya buka!',
  'Tidak ada yang kebal hukum di grup ini, kecuali admin yang lagi tidur.',
];
const OBJ_OK = [
  'Keberatan DITERIMA! Jaksa, tolong kondisikan mulutmu. 🔨',
  'Diterima. Pertanyaannya memang menjebak, seperti tanya "kamu marah?" ke orang yang lagi marah.',
  'Diterima, karena hakim lagi baik hati hari ini.',
  'Keberatan diterima. Catat, panitera: jaksa agak lebay.',
];
const OBJ_NO = [
  'Keberatan DITOLAK! Duduk, atau saya kirim stiker kucing marah. 🔨',
  'Ditolak. Alasannya kurang meyakinkan, kurang drama pula.',
  'Ditolak. Keberatan yang bagus, tapi hakim tidak peduli.',
  'Ditolak mentah-mentah, sementah mi instan yang lupa direbus.',
];

// Tiap tingkat putusan punya daftar hukuman (semua bercanda)
const SENT = {
  telak: [
    'Wajib mentraktir es teh seluruh anggota grup (secara imajiner, tapi tetap ditagih).',
    'Dilarang memakai stiker selama 24 jam, kecuali stiker permintaan maaf.',
    'Ganti foto profil jadi foto kucing selama sehari, dan harus bilang "meong" tiap dipanggil.',
    'Menulis puisi permintaan maaf 4 baris dan membacakannya dengan nada penuh penyesalan.',
    'Wajib memuji 3 anggota grup dengan tulus. Tidak boleh sarkas.',
    'Dihukum jadi "juru bicara es batu": setiap bicara harus diawali "dingin... dingin...".',
  ],
  biasa: [
    'Wajib kirim satu fakta random yang bikin satu grup bilang "oh gitu".',
    'Harus menjawab satu pertanyaan konyol dari juri dengan jujur.',
    'Ganti nama di grup jadi "Terpidana" selama satu jam (kalau berani).',
    'Wajib kirim foto makanan terakhir yang dimakan.',
    'Skors ringan: tidak boleh bilang "wkwk" selama 1 jam. Ganti dengan tawa formal "ha. ha. ha."',
    'Wajib bilang "maafkan saya, hadirin" tiap membuka chat berikutnya.',
  ],
  gantung: [
    'Putusan menggantung. Hakim melempar koin... dan koinnya masuk got. Bebas bersyarat: traktir kerupuk.',
    'Hakim bingung, juri bingung, grup bingung. Bebas dengan syarat tidak mengulangi, dan syaratnya juga tidak jelas.',
    'Suara imbang! Hakim memutuskan lewat suit batu-gunting-kertas dengan dirinya sendiri. Hasil: seri. Bebas dengan peringatan.',
  ],
  bebasTipis: [
    'Bebas karena kurang bukti, tapi hakim akan terus mengawasi. 👀',
    'Bebas, namun diminta tidak melakukan hal mencurigakan, terutama di atas jam 10 malam.',
    'Bebas. Hakim cuma minta satu hal: bagi gorengannya.',
  ],
  bebasMurni: [
    'Bebas murni! Nama baik dipulihkan, dan jaksa wajib mengirim stiker permintaan maaf.',
    'Bebas total. Juri kompak bilang terdakwa tidak bersalah, malah curiga ke jaksa.',
    'Bebas, dan terdakwa berhak minta jaksa menyanyikan lagu "maafkan aku" versi akustik.',
  ],
};
const HAKIM_QUOTE = [
  'Hukum itu tegas, tapi es teh itu segar.',
  'Keadilan ditegakkan, kuota dihabiskan.',
  'Yang bersalah akan terungkap, yang kenyang akan tertidur.',
  'Palu sudah diketok, tidak bisa diganggu gugat, kecuali oleh admin.',
  'Sidang ditutup. Silakan kembali ke kehidupan masing-masing.',
];

// ---------- rekor ----------
const recAll = () => settings.get(REC_KEY, {}) || {};
function recUpdate(chat, fn) {
  const all = recAll();
  all[chat] = all[chat] || {};
  fn(all[chat]);
  // jaga ukuran data: simpan maksimal 60 orang per grup (yang paling sering muncul)
  const rows = Object.entries(all[chat]);
  if (rows.length > 60) {
    rows.sort((a, b) => (b[1].b + b[1].f + b[1].j) - (a[1].b + a[1].f + a[1].j));
    all[chat] = Object.fromEntries(rows.slice(0, 60));
  }
  settings.set(REC_KEY, all);
}
const recRow = (grp, p) => (grp[p.num] = grp[p.num] || { id: p.id, b: 0, f: 0, j: 0, jw: 0 });
const gelar = (b) => (b >= 4 ? 'Residivis 🚨' : b >= 2 ? 'Langganan Sidang' : b === 1 ? 'Pernah Tersandung' : 'Warga Bersih ✨');

// ---------- jalannya sidang ----------
const voteCount = (t) => Object.keys(t.votes).length;
function roleOf(t, w) {
  if (same(w, t.defendant)) return 'terdakwa';
  if (same(w, t.prosecutor)) return 'jaksa';
  if (t.defender && same(w, t.defender)) return 'pembela';
  return 'saksi';
}

async function finish(sock, chat, t, early) {
  if (trials.get(chat) !== t) return;
  trials.delete(chat);
  clearTimeout(t.timer);
  clearTimeout(t.warn);
  const g = Object.values(t.votes).filter((v) => v === 'b').length;
  const f = Object.values(t.votes).filter((v) => v === 'f').length;
  const total = g + f;
  const people = [t.defendant, t.prosecutor].concat(t.defender ? [t.defender] : []);

  if (total < MIN_VOTES) {
    return say(
      sock, chat,
      `🔨 *SIDANG DITUNDA*\nJuri tidak kuorum: hanya ${total} suara masuk (minimal ${MIN_VOTES}).\n` +
        `Terdakwa ${tag(t.defendant)} pulang dengan selamat, hakim pulang dengan kecewa.`,
      people
    );
  }

  const pct = Math.round((g / total) * 100);
  let title, sentence, guilty = null;
  if (pct >= 80) { title = '⚖️ *BERSALAH TELAK!*'; sentence = pick(SENT.telak); guilty = true; }
  else if (pct >= 60) { title = '⚖️ *BERSALAH!*'; sentence = pick(SENT.biasa); guilty = true; }
  else if (pct > 40) { title = '⚖️ *PUTUSAN MENGGANTUNG*'; sentence = pick(SENT.gantung); guilty = false; }
  else if (pct > 20) { title = '⚖️ *BEBAS (kurang bukti)*'; sentence = pick(SENT.bebasTipis); guilty = false; }
  else { title = '⚖️ *BEBAS MURNI!*'; sentence = pick(SENT.bebasMurni); guilty = false; }

  recUpdate(chat, (grp) => {
    const d = recRow(grp, t.defendant);
    if (guilty) d.b++; else d.f++;
    const j = recRow(grp, t.prosecutor);
    j.j++;
    if (guilty) j.jw++;
  });

  const bar = (n) => '█'.repeat(Math.max(0, Math.round((n / total) * 10))).padEnd(10, '░');
  const text =
    `🔨🔨🔨 *PUTUSAN HAKIM* ${early ? '(palu diketok lebih cepat)' : ''}\n\n` +
    `👤 Terdakwa: ${tag(t.defendant)}\n📣 Jaksa: ${tag(t.prosecutor)}${t.defender ? `\n🛡️ Pembela: ${tag(t.defender)}` : ''}\n` +
    `📜 Dakwaan: _${t.charge}_\n\n` +
    `🗳️ Suara juri (${total}):\n🔴 Bersalah ${g}  ${bar(g)}\n🟢 Bebas     ${f}  ${bar(f)}\n💬 Kesaksian: ${t.talk.length}  •  Keberatan: ${t.objections}\n\n` +
    `${title}\n` +
    `Hukuman (cuma hiburan): ${sentence}\n\n` +
    `_Hakim Roma: "${pick(HAKIM_QUOTE)}"_`;
  return say(sock, chat, text, people);
}

async function openTrial(ctx) {
  const { sock, msg, args, cfg } = ctx;
  const chat = msg.key.remoteJid;
  const p = cfg.prefix;
  const w = me(sock, msg);
  const jid = targetOf(msg);
  if (!jid) return ctx.reply(`Siapa yang mau disidang?\nContoh: ${p}pengadilan @temanmu mencuri start di grup\n(atau balas pesannya dengan ${p}pengadilan <tuduhan>)`);
  const defendant = person(jid);
  const botNum = digits(sock.user && sock.user.id);
  if (defendant.num === botNum) return ctx.reply('Hakim tidak boleh didakwa. Bot kebal hukum, itu pasal pertama di buku saya. 😎');
  if (same(w, defendant)) return ctx.reply('Mendakwa diri sendiri? Itu bukan pengadilan, itu curhat. 😅');
  const charge = args.join(' ').replace(/@\d+/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (charge.length < 3) return ctx.reply(`Dakwaannya apa? Contoh: ${p}pengadilan @temanmu membalas chat cuma "oke"`);

  const t = {
    defendant, prosecutor: w, defender: null, charge,
    votes: {}, talk: [], objections: 0, objUsed: 0, startedAt: Date.now(), timer: null, warn: null,
  };
  trials.set(chat, t);
  t.timer = setTimeout(() => { finish(sock, chat, t, false).catch(() => {}); }, DURATION_MS);
  t.warn = setTimeout(() => {
    if (trials.get(chat) !== t) return;
    say(sock, chat, `⏳ *30 detik lagi!* Juri, segera ketik *${p}bersalah* atau *${p}bebas*. Sudah ${voteCount(t)} suara masuk.`).catch(() => {});
  }, DURATION_MS - WARN_MS);
  if (t.warn.unref) t.warn.unref();
  if (t.timer.unref) t.timer.unref();

  return say(
    sock, chat,
    `🏛️ *PENGADILAN GRUP DIBUKA!*\n_${pick(OPENERS)}_\n\n` +
      `🔨 Hakim Ketua: Romabot\n👤 Terdakwa: ${tag(defendant)}\n📣 Jaksa Penuntut: ${tag(w)}\n📜 Dakwaan: _${charge}_\n\n` +
      `🗳️ Juri (semua anggota lain): ketik *${p}bersalah* atau *${p}bebas*. Suara rahasia sampai palu diketok, boleh berubah pikiran.\n` +
      `🗣️ Bicara di sidang: *${p}saksi <ucapan>*\n🛡️ Mau jadi pembela? *${p}pengadilan bela*\n✋ *${p}keberatan* kalau ada yang tidak adil\n\n` +
      `⏳ Palu diketok dalam 90 detik.\n_Semua hukuman cuma hiburan, bukan untuk merundung._`,
    [defendant, w]
  );
}

const HELP = (p) =>
  `🏛️ *PENGADILAN GRUP*\nSidang lucu-lucuan: satu orang didakwa, grup jadi juri, bot jadi hakim.\n\n` +
  `• ${p}pengadilan @orang <tuduhan> — buka sidang (90 detik)\n• ${p}bersalah / ${p}bebas — suara juri (rahasia)\n` +
  `• ${p}saksi <ucapan> — bicara di sidang\n• ${p}pengadilan bela — jadi pembela\n• ${p}keberatan — ajukan keberatan\n` +
  `• ${p}pengadilan putusan / batal — jaksa atau owner\n• ${p}pengadilan status • ${p}pengadilan rekor\n\n` +
  `_Contoh: ${p}pengadilan @temanmu membalas chat cuma "oke"_`;

function statusText(t, p) {
  const left = Math.max(0, Math.round((t.startedAt + DURATION_MS - Date.now()) / 1000));
  return (
    `🏛️ *Sidang berjalan*\n👤 Terdakwa: ${tag(t.defendant)}\n📣 Jaksa: ${tag(t.prosecutor)}\n🛡️ Pembela: ${t.defender ? tag(t.defender) : '(belum ada, ketik ' + p + 'pengadilan bela)'}\n` +
    `📜 Dakwaan: _${t.charge}_\n🗳️ Suara masuk: ${voteCount(t)} (hasil dirahasiakan)\n💬 Kesaksian: ${t.talk.length}\n⏳ Sisa waktu: ${left} detik`
  );
}

async function showRecord(ctx) {
  const { sock, msg, cfg } = ctx;
  const chat = msg.key.remoteJid;
  const grp = recAll()[chat] || {};
  const rows = Object.values(grp);
  if (!rows.length) return ctx.reply(`Belum ada riwayat sidang di grup ini. Mulai dengan ${cfg.prefix}pengadilan @orang <tuduhan>`);
  const tags = (r) => '@' + digits(r.id);
  const bad = rows.filter((r) => r.b > 0).sort((a, b) => b.b - a.b || a.f - b.f).slice(0, 5);
  const pro = rows.filter((r) => r.jw > 0).sort((a, b) => b.jw - a.jw).slice(0, 3);
  const free = rows.filter((r) => r.f > 0 && r.b === 0).sort((a, b) => b.f - a.f).slice(0, 3);
  const lines = ['📚 *ARSIP PENGADILAN GRUP*'];
  if (bad.length) lines.push('\n🚨 *Papan Residivis*', ...bad.map((r, i) => `${i + 1}. ${tags(r)} — ${r.b}x bersalah, ${r.f}x bebas • ${gelar(r.b)}`));
  if (free.length) lines.push('\n✨ *Warga Teladan (selalu bebas)*', ...free.map((r) => `• ${tags(r)} — ${r.f}x bebas`));
  if (pro.length) lines.push('\n📣 *Jaksa Terganas*', ...pro.map((r) => `• ${tags(r)} — ${r.jw} dakwaan terbukti (dari ${r.j} sidang)`));
  const mentions = [...bad, ...free, ...pro].map((r) => r.id);
  return sock.sendMessage(chat, { text: lines.join('\n'), mentions }, { quoted: msg });
}

const commands = {
  pengadilan: async (ctx) => {
    const { sock, msg, args, reply, cfg, isOwner } = ctx;
    const p = cfg.prefix;
    if (!isGroup(msg)) return reply('🏛️ Pengadilan cuma seru kalau dimainkan di grup. Ajak Romabot ke grupmu, ya!');
    const chat = msg.key.remoteJid;
    const sub = (args[0] || '').toLowerCase();
    const t = trials.get(chat);
    const w = me(sock, msg);

    if (sub === 'help' || sub === 'menu') return reply(HELP(p));
    if (sub === 'rekor' || sub === 'arsip') return showRecord(ctx);
    if (sub === 'status') return t ? reply(statusText(t, p)) : reply(`Tidak ada sidang yang berjalan. Buka dengan ${p}pengadilan @orang <tuduhan>`);

    if (sub === 'bela') {
      if (!t) return reply('Tidak ada sidang yang berjalan.');
      if (t.defender) return reply(`Pembela sudah ada: ${tag(t.defender)}`);
      if (same(w, t.defendant)) return reply('Terdakwa tidak boleh membela diri lewat jalur pembela, pakai ' + p + 'saksi saja.');
      if (same(w, t.prosecutor)) return reply('Jaksa tidak bisa merangkap pembela. Ini bukan sinetron plot twist.');
      t.defender = w;
      delete t.votes[digits(w.alt || w.id)]; // pembela tidak ikut jadi juri
      return say(sock, chat, `🛡️ ${tag(w)} resmi menjadi *pembela* ${tag(t.defendant)}! "Saya akan membela sampai titik darah penghabisan, atau sampai kuota habis."`, [w, t.defendant]);
    }
    if (sub === 'putusan' || sub === 'ketok') {
      if (!t) return reply('Tidak ada sidang yang berjalan.');
      if (!isOwner && !same(w, t.prosecutor)) return reply('Hanya jaksa atau owner yang boleh meminta palu diketok lebih cepat.');
      return finish(sock, chat, t, true);
    }
    if (sub === 'batal' || sub === 'stop') {
      if (!t) return reply('Tidak ada sidang yang berjalan.');
      if (!isOwner && !same(w, t.prosecutor)) return reply('Hanya jaksa atau owner yang boleh membatalkan sidang.');
      trials.delete(chat);
      clearTimeout(t.timer);
      clearTimeout(t.warn);
      return reply('🔨 Sidang dibatalkan. Terdakwa bebas demi... entah demi apa, pokoknya bebas.');
    }

    if (t) return reply(`Masih ada sidang berjalan di grup ini.\n\n${statusText(t, p)}`);
    return openTrial({ ...ctx, args: args });
  },

  bersalah: async (ctx) => castVote(ctx, 'b'),
  bebas: async (ctx) => castVote(ctx, 'f'),

  saksi: async ({ sock, msg, args, reply, cfg }) => {
    if (!isGroup(msg)) return reply('Kesaksian hanya berlaku di sidang grup.');
    const chat = msg.key.remoteJid;
    const t = trials.get(chat);
    if (!t) return reply(`Tidak ada sidang yang berjalan. Buka dengan ${cfg.prefix}pengadilan @orang <tuduhan>`);
    const text = args.join(' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) return reply(`Mau bersaksi apa? Contoh: ${cfg.prefix}saksi saya lihat sendiri dia ngetik "oke" doang`);
    if (t.talk.length >= MAX_TESTIMONY) return reply('Ruang sidang penuh kesaksian. Hakim sudah pusing, cukup ya. 🔨');
    const w = me(sock, msg);
    const role = roleOf(t, w);
    t.talk.push({ num: w.num });
    const label = { terdakwa: '🗣️ Terdakwa berkilah', jaksa: '📣 Jaksa menegaskan', pembela: '🛡️ Pembela berargumen', saksi: '👁️ Saksi bersaksi' }[role];
    return say(sock, chat, `${label} (${tag(w)}):\n"${text}"`, [w]);
  },

  keberatan: async ({ sock, msg, reply }) => {
    if (!isGroup(msg)) return reply('Keberatan hanya berlaku di sidang grup.');
    const chat = msg.key.remoteJid;
    const t = trials.get(chat);
    if (!t) return reply('Tidak ada sidang yang berjalan.');
    if (t.objUsed >= MAX_OBJECTION) return reply('Hakim sudah menolak semua keberatan lanjutan. Batas keberatan: 3 kali. ✋');
    t.objUsed++;
    const w = me(sock, msg);
    const ok = Math.random() < 0.5;
    if (ok) t.objections++;
    return say(sock, chat, `✋ *KEBERATAN YANG MULIA!* (${tag(w)})\n🔨 ${pick(ok ? OBJ_OK : OBJ_NO)}`, [w]);
  },
};
commands.mahkamah = commands.pengadilan;

async function castVote({ sock, msg, reply }, v) {
  if (!isGroup(msg)) return reply('Suara juri hanya berlaku di sidang grup.');
  const chat = msg.key.remoteJid;
  const t = trials.get(chat);
  if (!t) return reply('Tidak ada sidang yang berjalan.');
  const w = me(sock, msg);
  if (same(w, t.defendant)) return reply('Terdakwa tidak boleh jadi juri di perkaranya sendiri. Nice try. 😏');
  if (t.defender && same(w, t.defender)) return reply('Pembela tidak ikut memberi suara. Kamu sudah berpihak, Bos.');
  const key = digits(w.alt || w.id);
  const changed = key in t.votes && t.votes[key] !== v;
  t.votes[key] = v;
  return reply(changed ? '🗳️ Kamu berubah pikiran, suara diperbarui (rahasia).' : '🗳️ Suara diterima (rahasia sampai palu diketok).');
}

module.exports = { commands, _trials: trials };
