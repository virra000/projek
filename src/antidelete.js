// Sistem anti-hapus: pesan yang dihapus pengirim dikirim ulang ke owner (teks maupun media).
const pino = require('pino');
const { getContentType, downloadMediaMessage } = require('@whiskeysockets/baileys');
const store = require('./store');

async function onRevoke(sock, revokeMsg, cfg) {
  if (!cfg.owner) return;
  const proto = revokeMsg.message.protocolMessage;
  if (!proto || !proto.key || proto.key.fromMe) return;

  const old = store.get(proto.key.id);
  if (!old || !old.message) return;

  const target = cfg.owner + '@s.whatsapp.net';
  const chat = old.key.remoteJid;
  const sender = old.key.participant || chat;
  const header =
    '*Pesan dihapus*\n' +
    `Dari: @${sender.split('@')[0].split(':')[0]}\n` +
    `Chat: ${chat.endsWith('@g.us') ? 'grup' : 'pribadi'}`;
  const mentions = [sender];

  const type = getContentType(old.message);
  const content = old.message[type] || {};

  if (type === 'conversation' || type === 'extendedTextMessage') {
    const text = type === 'conversation' ? old.message.conversation : content.text;
    await sock.sendMessage(target, { text: `${header}\n\n${text}`, mentions });
    return;
  }

  const mediaTypes = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'];
  if (!mediaTypes.includes(type)) {
    await sock.sendMessage(target, { text: `${header}\n\n(jenis pesan: ${type})`, mentions });
    return;
  }

  let buf;
  try {
    buf = await downloadMediaMessage(old, 'buffer', {}, {
      logger: pino({ level: 'silent' }),
      reuploadRequest: sock.updateMediaMessage,
    });
  } catch (e) {
    await sock.sendMessage(target, { text: `${header}\n\n(media gagal diunduh: ${e.message})`, mentions });
    return;
  }

  const caption = `${header}${content.caption ? '\n\n' + content.caption : ''}`;
  if (type === 'imageMessage') {
    await sock.sendMessage(target, { image: buf, caption, mentions });
  } else if (type === 'videoMessage') {
    await sock.sendMessage(target, { video: buf, caption, mentions });
  } else if (type === 'documentMessage') {
    await sock.sendMessage(target, {
      document: buf,
      mimetype: content.mimetype || 'application/octet-stream',
      fileName: content.fileName || 'file',
      caption,
      mentions,
    });
  } else {
    // audio dan stiker tidak punya caption: kirim info dulu, lalu medianya
    await sock.sendMessage(target, { text: header, mentions });
    if (type === 'audioMessage') {
      await sock.sendMessage(target, { audio: buf, mimetype: content.mimetype || 'audio/mp4', ptt: !!content.ptt });
    } else {
      await sock.sendMessage(target, { sticker: buf });
    }
  }
}

module.exports = { onRevoke };
