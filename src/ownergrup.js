// Atur welcome / pesan perpisahan (lmsg) dari CHAT PRIBADI oleh owner.
//
// Alur (contoh welcome; lmsg sama persis):
//   1. Owner di chat pribadi: .welcome on     -> bot kirim daftar grup bernomor "mau diaktifkan di grup mana?"
//   2. Owner BALAS pesan itu dengan nomor (1 / 1,3 / semua / sebagian nama grup)
//        -> welcome diaktifkan di grup itu, lalu bot tanya "mau .setwelcome dulu untuk grup itu?"
//   3. Owner BALAS pesan itu dengan: ya / tidak
//        tidak -> selesai, pakai teks bawaan
//        ya    -> bot minta teks. Owner BALAS dengan: .setwelcome Halo @user, selamat datang di {grup}!
//   Selain itu: .welcome off (pilih grup untuk mematikan), .setwelcome <teks> (pilih grup untuk menyimpan teks).
// Kalau perintahnya diketik DI DALAM grup, perintah lama (khusus admin grup) tetap jalan seperti biasa.
const settings = require('./settings');
const group = require('./group');
const persist = require('./persist');

const TTL = 30 * 60 * 1000; // pertanyaan bot berlaku 30 menit
const MAX_LIST = 60; // daftar grup yang ditampilkan
const MAX_STATE = 20; // simpan paling banyak 20 pertanyaan yang menunggu jawaban

// id pesan bot -> { step: 'pick' | 'ask' | 'text', kind: 'welcome' | 'lmsg', on, text, groups, chat, at }
const st = new Map();
persist.register('ownergrup', {
  dump: () => ({ st }),
  load: (d) => {
    for (const [k, v] of d.st || []) if (v && Date.now() - v.at < TTL) st.set(k, v);
  },
});

const KIND = {
  welcome: { flag: 'welcome', textKey: 'welcomeText', label: 'Welcome', setCmd: 'setwelcome', sample: 'Halo @user, selamat datang di {grup}!' },
  lmsg: { flag: 'goodbye', textKey: 'goodbyeText', label: 'Pesan perpisahan (lmsg)', setCmd: 'setlmsg', sample: 'Selamat tinggal @user, sampai jumpa dari {grup}!' },
};

const isGroupJid = (jid) => String(jid || '').endsWith('@g.us');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function quotedId(msg) {
  const m = msg.message || {};
  const x = m.extendedTextMessage || m.imageMessage || m.videoMessage;
  return (x && x.contextInfo && x.contextInfo.stanzaId) || null;
}

async function listGroups(sock) {
  const all = await sock.groupFetchAllParticipating();
  return Object.values(all || {})
    .map((g) => ({ id: g.id, subject: g.subject || g.id }))
    .sort((a, b) => a.subject.localeCompare(b.subject, 'id'));
}

// Kirim pertanyaan dan catat supaya balasan owner ke pesan ini dikenali.
async function ask(sock, msg, text, state) {
  const q = await sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg });
  if (q && q.key && q.key.id) {
    st.set(q.key.id, { ...state, chat: msg.key.remoteJid, at: Date.now() });
    while (st.size > MAX_STATE) st.delete(st.keys().next().value);
  }
}

async function startPick(ctx, kind, extra, title) {
  const { sock, msg, reply } = ctx;
  let groups;
  try {
    groups = await listGroups(sock);
  } catch (_) {
    return reply('Gagal mengambil daftar grup, coba lagi sebentar lagi.');
  }
  if (!groups.length) return reply('Bot belum ada di grup mana pun.');
  const shown = groups.slice(0, MAX_LIST);
  const more = groups.length > shown.length ? `\n…dan ${groups.length - shown.length} grup lain (ketik sebagian nama grupnya untuk mencarinya)` : '';
  return ask(
    sock,
    msg,
    `${title}\n\n` +
      shown.map((g, i) => `${i + 1}. ${g.subject}`).join('\n') +
      more +
      '\n\n↩️ *Balas pesan ini* dengan nomor grupnya.\nBoleh beberapa: 1,3 · semua grup: semua · atau sebagian nama grup.',
    { step: 'pick', kind, groups: groups.map((g) => g.id), names: groups.map((g) => g.subject), ...extra }
  );
}

// Terjemahkan jawaban owner ("1,3" / "semua" / sebagian nama) menjadi daftar indeks grup.
function parsePick(text, names) {
  const t = norm(text);
  if (!t) return [];
  if (/^(semua|all|semuanya)$/.test(t)) return names.map((_, i) => i);
  if (/^[\d\s,;.]+$/.test(String(text).trim())) {
    const out = new Set();
    for (const n of String(text).split(/[\s,;.]+/).filter(Boolean)) {
      const i = parseInt(n, 10) - 1;
      if (i >= 0 && i < names.length) out.add(i);
    }
    return [...out];
  }
  const out = [];
  names.forEach((n, i) => {
    if (norm(n).includes(t)) out.push(i);
  });
  return out;
}

const listNames = (names) => names.map((n) => `• ${n}`).join('\n');

// ---------- Perintah ----------
function privateCmd(kind) {
  const K = KIND[kind];
  const orig = (name) => group.commands[name];
  // `welcome on|off|set ...` dan `lmsg on|off|set ...`
  const main = async (ctx) => {
    const jid = ctx.msg.key.remoteJid;
    if (isGroupJid(jid)) return orig(kind === 'welcome' ? 'welcome' : 'goodbye')(ctx);
    if (!ctx.isOwner) return ctx.reply('Di chat pribadi, perintah ini khusus owner. Admin grup bisa memakainya langsung di dalam grup.');
    const p = ctx.cfg.prefix;
    const sub = (ctx.args[0] || '').toLowerCase();
    if (sub === 'on' || sub === 'off') {
      return startPick(
        ctx,
        kind,
        { on: sub === 'on' },
        `${sub === 'on' ? '🟢' : '🔴'} *${K.label} ${sub.toUpperCase()}* — mau ${sub === 'on' ? 'diaktifkan' : 'dimatikan'} di grup mana?`
      );
    }
    if (sub === 'set') return setText(ctx, kind, ctx.args.slice(1).join(' ').trim());
    return ctx.reply(
      `*${K.label}* (khusus owner, dari chat pribadi)\n` +
        `${p}${kind} on  → pilih grup yang mau diaktifkan\n` +
        `${p}${kind} off → pilih grup yang mau dimatikan\n` +
        `${p}${K.setCmd} <teks> → pilih grup lalu simpan teksnya (@user = nama, {grup} = nama grup)`
    );
  };
  const set = async (ctx) => {
    const jid = ctx.msg.key.remoteJid;
    if (isGroupJid(jid)) return orig(K.setCmd)(ctx);
    if (!ctx.isOwner) return ctx.reply('Di chat pribadi, perintah ini khusus owner. Admin grup bisa memakainya langsung di dalam grup.');
    return setText(ctx, kind, ctx.args.join(' ').trim());
  };
  return { main, set };
}

async function setText(ctx, kind, text) {
  const K = KIND[kind];
  if (!text) {
    return ctx.reply(`Format: ${ctx.cfg.prefix}${K.setCmd} ${K.sample}\n(@user = nama anggota, {grup} = nama grup, {nomor} = nomor). Setelah itu bot menanyakan grup mana.`);
  }
  return startPick(ctx, kind, { text }, `✏️ Teks ${K.label} akan disimpan. Untuk grup mana?`);
}

const w = privateCmd('welcome');
const l = privateCmd('lmsg');
const commands = {
  welcome: w.main,
  setwelcome: w.set,
  setwlc: w.set,
  lmsg: l.main,
  goodbye: l.main,
  setlmsg: l.set,
};

// ---------- Balasan owner ke pertanyaan bot ----------
const YES = /^(ya|iya|y|yes|yoi|mau|boleh|ok|oke|gas)$/;
const NO = /^(tidak|tdk|gak|ga|nggak|enggak|no|n|nope|skip|batal)$/;

// Dipanggil handler SEBELUM perintah diproses. Mengembalikan true kalau pesan ini sudah ditangani.
async function onReply({ sock, msg, text, cfg, isOwner, reply }) {
  if (!isOwner) return false;
  const id = quotedId(msg);
  if (!id) return false;
  const s = st.get(id);
  if (!s) return false;
  if (Date.now() - s.at > TTL) {
    st.delete(id);
    return false;
  }
  if (s.chat !== msg.key.remoteJid) return false;
  const K = KIND[s.kind];
  const isCmd = text.startsWith(cfg.prefix);

  if (s.step === 'pick') {
    if (isCmd) return false; // owner mengetik perintah lain: biarkan jalan
    const idx = parsePick(text, s.names);
    if (!idx.length) {
      await reply('Grup tidak ditemukan. Balas dengan nomor dari daftar (mis. 2 atau 1,3), kata "semua", atau sebagian nama grup.');
      return true;
    }
    st.delete(id);
    const ids = idx.map((i) => s.groups[i]);
    const names = idx.map((i) => s.names[i]);
    if (s.text !== undefined) {
      for (const g of ids) group.setG(g, { [K.textKey]: s.text });
      await reply(`✅ Teks ${K.label} disimpan untuk:\n${listNames(names)}\n\nIsi: ${s.text}\n\nStatus ${K.label} di tiap grup tidak diubah (nyalakan dengan ${cfg.prefix}${s.kind} on).`);
      return true;
    }
    for (const g of ids) group.setG(g, { [K.flag]: !!s.on });
    if (!s.on) {
      await reply(`🔴 ${K.label} dimatikan di:\n${listNames(names)}`);
      return true;
    }
    await ask(
      sock,
      msg,
      `🟢 ${K.label} diaktifkan di:\n${listNames(names)}\n\nMau ${cfg.prefix}${K.setCmd} dulu (atur teksnya) untuk grup itu?\n↩️ *Balas pesan ini* dengan: *ya* / *tidak*`,
      { step: 'ask', kind: s.kind, groups: ids, names }
    );
    return true;
  }

  if (s.step === 'ask') {
    if (isCmd) return false;
    const t = norm(text);
    if (NO.test(t)) {
      st.delete(id);
      await reply(`Oke, ${K.label} dipakai dengan teks bawaan. Kapan saja mau ubah: ${cfg.prefix}${K.setCmd} <teks>`);
      return true;
    }
    if (YES.test(t)) {
      st.delete(id);
      await ask(
        sock,
        msg,
        `Siap. *Balas pesan ini* dengan teksnya, contoh:\n\n${cfg.prefix}${K.setCmd} ${K.sample}\n\n@user = menyebut anggota · {grup} = nama grup · {nomor} = nomor anggota\nBerlaku untuk:\n${listNames(s.names)}`,
        { step: 'text', kind: s.kind, groups: s.groups, names: s.names }
      );
      return true;
    }
    await reply('Jawab dengan *ya* atau *tidak* ya (balas pesan pertanyaan tadi).');
    return true;
  }

  if (s.step === 'text') {
    // Terima "<prefix>setwelcome teks", "<prefix>setlmsg teks", atau langsung teksnya saja.
    const body = text.replace(/^[^\s\w]?(setwelcome|setwlc|setlmsg|welcome\s+set|lmsg\s+set|goodbye\s+set)\b\s*/i, '').trim();
    if (!body) {
      await reply(`Teksnya kosong. Contoh: ${cfg.prefix}${K.setCmd} ${K.sample}`);
      return true;
    }
    st.delete(id);
    for (const g of s.groups) group.setG(g, { [K.textKey]: body });
    await reply(`✅ Teks ${K.label} disimpan untuk:\n${listNames(s.names)}\n\nIsi: ${body}`);
    return true;
  }
  return false;
}

module.exports = { commands, onReply };
