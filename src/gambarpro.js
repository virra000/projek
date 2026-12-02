// Gambar kartu buatan aplikasi Android (bukan stiker), sejenis !iqc dan !nulis. Digambar langsung oleh
// CardRenderer.kt lewat pengubah bawaan (sticker.convert type "card"), hasilnya gambar PNG.
//   tweet / tweetgelap  tangkapan layar tweet      notif  notifikasi ala iOS
//   quote / kutipan     kartu kutipan berwarna      sertifikat  sertifikat penghargaan lucu-lucuan
//   ytkomen             komentar YouTube mode gelap
const sticker = require('./sticker');
const { waiting } = require('./react');

function quotedText(msg) {
  const m = msg.message || {};
  const ci = (m.extendedTextMessage || m.imageMessage || m.videoMessage || {}).contextInfo || {};
  const q = ci.quotedMessage || {};
  return (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '').trim();
}

// Satu fungsi pembuat perintah: argumen dipisah "|", kolom pertama = teks utama (atau teks pesan yang dibalas).
function make(style, usage, example, map, opts = {}) {
  return async ({ sock, msg, args, reply, cfg }) => {
    if (!sticker.converterReady(cfg)) return reply('Fitur ini hanya jalan di aplikasi Bot Roma (butuh pengubah bawaan Android).');
    const parts = args.join(' ').split('|').map((x) => x.trim());
    let text = parts.shift() || '';
    if (!text) text = quotedText(msg);
    if (!text) return reply(`Format: ${cfg.prefix}${usage}\nContoh: ${cfg.prefix}${example}\n(kolom setelah teks boleh dilewati; bisa juga BALAS pesan dengan ${cfg.prefix}${usage.split(' ')[0]})`);
    if (text.length > (opts.max || 400)) return reply(`Teksnya terlalu panjang (maks ${opts.max || 400} huruf).`);
    const extra = Object.assign({ style }, opts.fixed || {}, map(parts.map((x) => x.slice(0, 80))));
    await waiting({ sock, msg, reply }, async (reply) => {
      let png;
      try {
        png = await sticker.convert(cfg, 'card', Buffer.from(text, 'utf8'), false, extra);
      } catch (e) {
        return reply('Gagal: ' + e.message);
      }
      await sock.sendMessage(msg.key.remoteJid, { image: png }, { quoted: msg });
    });
  };
}

const tweetMap = (p) => ({ a: p[0] || '', b: p[1] || '', c: p[2] || '', n1: p[3] || '', n2: p[4] || '' });

const commands = {
  tweet: make('tweet', 'tweet <teks> | <nama> | <@user> | <jam> | <repost> | <suka>', 'tweet Kopi dulu baru hidup | Roma | @roma | 08.15 | 2,1 rb | 40 rb', tweetMap),
  tweetgelap: make('tweet', 'tweetgelap <teks> | <nama> | <@user>', 'tweetgelap Besok libur kan? | Roma', tweetMap, { fixed: { dark: true } }),
  notif: make('notif', 'notif <isi> | <nama aplikasi> | <judul>', 'notif Kamu di mana? | WhatsApp | Doi', (p) => ({ a: p[0] || '', b: p[1] || '' })),
  quote: make('quote', 'quote <kutipan> | <penulis> | <warna 1-7>', 'quote Jangan menyerah | Roma | 3', (p) => ({ a: p[0] || '', n1: (parseInt(p[1], 10) || 0) - 1 }), { max: 300 }),
  sertifikat: make('sertifikat', 'sertifikat <nama> | <alasan> | <tanggal>', 'sertifikat Budi | Juara Tidur Siang | 29 November 2026', (p) => ({ a: p[0] || '', b: p[1] || '' }), { max: 40 }),
  ytkomen: make('ytkomen', 'ytkomen <komentar> | <nama> | <waktu> | <jumlah like>', 'ytkomen Ini keren banget | Roma | 3 jam yang lalu | 2,5 rb', (p) => ({ a: p[0] || '', b: p[1] || '', n1: p[2] || '' })),
};
commands.kutipan = commands.quote;

module.exports = { commands };
