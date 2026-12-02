// Mode FOKUS (khusus owner): bot HANYA melayani chat yang diizinkan, chat lain diabaikan total.
//   fokus on        nyalakan; chat tempat perintah diketik langsung jadi satu-satunya chat yang dilayani
//   fokus off       matikan; bot melayani semua chat lagi seperti biasa
//   fokus (status)  lihat status dan daftar chat yang diizinkan
//   izinchat        (diketik di chat/grup lain) tambahkan chat itu ke daftar yang dilayani
//   cabutchat       (diketik di chat yang diizinkan) keluarkan chat itu dari daftar
// Selama mode ini ON, di chat yang TIDAK diizinkan hanya perintah fokus/izinchat dari owner yang diterima.
// Pengaturan tersimpan di settings.json, jadi tetap berlaku setelah bot restart.
const settings = require('./settings');

const KEY = 'fokus';
const CMDS = new Set(['fokus', 'onlyhere', 'hanyadisini', 'izinchat', 'cabutchat']);

function state() {
  const s = settings.get(KEY, null) || {};
  return { on: !!s.on, chats: Array.isArray(s.chats) ? s.chats : [] };
}
function save(s) {
  settings.set(KEY, { on: !!s.on, chats: s.chats });
}

function textOf(msg) {
  const m = msg.message || {};
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    ''
  ).trim();
}

// true = pesan ini harus diabaikan sepenuhnya. Dipanggil paling awal di index.js (processMessage).
function blocks(msg, cfg, isOwner) {
  const s = state();
  if (!s.on) return false;
  const jid = (msg.key && msg.key.remoteJid) || '';
  if (!jid || jid === 'status@broadcast') return false;
  if (s.chats.includes(jid)) return false;
  // Chat belum diizinkan: hanya owner yang mengetik perintah kontrol yang lolos
  if (isOwner) {
    const t = textOf(msg);
    if (t.startsWith(cfg.prefix)) {
      const name = t.slice(cfg.prefix.length).split(/\s+/)[0].toLowerCase();
      if (CMDS.has(name)) return false;
    }
  }
  return true;
}

// true = pesan ini bukan untuk bot (acara grup seperti sambutan juga dilewati)
function blocksJid(jid) {
  const s = state();
  return s.on && !s.chats.includes(jid);
}

const label = (jid) => (String(jid).endsWith('@g.us') ? 'grup ' : 'chat ') + String(jid).split('@')[0];

const commands = {
  fokus: async ({ msg, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid;
    const v = (args[0] || '').toLowerCase();
    const s = state();
    if (v === 'on') {
      save({ on: true, chats: [jid] });
      return reply(
        `🎯 Mode FOKUS aktif.\nMulai sekarang bot hanya melayani chat ini. Chat lain diabaikan.\n\n` +
          `• Mau bot aktif juga di grup/chat lain: ketik ${cfg.prefix}izinchat di sana\n` +
          `• Matikan mode ini: ${cfg.prefix}fokus off`
      );
    }
    if (v === 'off') {
      save({ on: false, chats: [] });
      return reply('Mode FOKUS dimatikan. Bot melayani semua chat lagi.');
    }
    if (!s.on) return reply(`Mode FOKUS: MATI.\nNyalakan di chat yang diinginkan dengan ${cfg.prefix}fokus on`);
    return reply(
      `🎯 Mode FOKUS: AKTIF\nChat yang dilayani (${s.chats.length}):\n` +
        s.chats.map((c, i) => `${i + 1}. ${label(c)}${c === jid ? ' (chat ini)' : ''}`).join('\n') +
        `\n\nTambah chat: ${cfg.prefix}izinchat | Cabut: ${cfg.prefix}cabutchat | Matikan: ${cfg.prefix}fokus off`
    );
  },

  izinchat: async ({ msg, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid;
    const s = state();
    if (!s.on) return reply(`Mode FOKUS sedang mati, bot sudah melayani semua chat. Nyalakan dulu dengan ${cfg.prefix}fokus on`);
    if (s.chats.includes(jid)) return reply('Chat ini sudah diizinkan.');
    s.chats.push(jid);
    save(s);
    return reply(`✅ Chat ini sekarang dilayani bot. Total chat yang dilayani: ${s.chats.length}.`);
  },

  cabutchat: async ({ msg, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const jid = msg.key.remoteJid;
    const s = state();
    if (!s.on) return reply('Mode FOKUS sedang mati, tidak ada yang perlu dicabut.');
    if (!s.chats.includes(jid)) return reply('Chat ini memang belum diizinkan.');
    s.chats = s.chats.filter((c) => c !== jid);
    save(s);
    return reply(
      'Chat ini tidak dilayani lagi.' +
        (s.chats.length ? '' : `\n⚠️ Sekarang tidak ada chat yang dilayani. Di chat mana pun ketik ${cfg.prefix}izinchat untuk menambah, atau ${cfg.prefix}fokus off untuk mematikan mode ini.`)
    );
  },
};
commands.onlyhere = commands.fokus;
commands.hanyadisini = commands.fokus;

module.exports = { commands, blocks, blocksJid, state };
