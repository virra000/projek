// Promosi saluran: semua balasan bot tampil sebagai pesan "Diteruskan" dari sebuah saluran WhatsApp
// (ada tombol "Lihat saluran"), plus kartu tautan di atas teks. Diatur owner lewat !setpromosi.
const settings = require('./settings');

const SERVER_ID_BASE = 100;
const CARD = false; // jangan dinyalakan lagi: kartu tautan bikin balasan bot tidak terlihat orang lain
// Jenis pesan yang tidak boleh disentuh (reaksi, hapus, teruskan, edit, polling, tombol, dll.)
const SKIP = [
  // hanya jenis yang MEMANG tidak punya tempat untuk label diteruskan
  'react', 'delete', 'forward', 'pin', 'disappearingMessagesInitiatedByMe', 'limitSharing',
  'sharePhoneNumber', 'requestPhoneNumber',
  // stiker, gambar, video, audio, dokumen, dll. SEMUA tetap diberi label "Diteruskan dari saluran" (wajib)
];
// Pesan bertombol/daftar: tetap diberi label diteruskan, tapi tanpa kartu tautan (supaya tidak ditolak)
const STRUCTURED = ['buttons', 'sections', 'templateButtons', 'listReply', 'buttonReply', 'product'];

// SALURAN BAWAAN: dipakai SELALU kalau owner belum mengatur lewat !setpromosi.
// Isi jid dengan ID saluran (angka@newsletter) supaya semua balasan otomatis tampil "Diteruskan" dari saluran ini.
const DEFAULT_PROMO = {
  jid: '',          // dibiarkan kosong: ID numerik diambil otomatis dari link saat bot terhubung, lalu disimpan
  name: 'Romabot Official',
  link: 'https://whatsapp.com/channel/0029Vb9zhG8IXnlhav75ir1Z',
  title: '',
  body: '',
};
const DEFAULT_CODE = (DEFAULT_PROMO.link.match(/channel\/([A-Za-z0-9_-]+)/) || [])[1];

// serverMessageId tiap pesan yang dikirim, supaya pesan yang DIEDIT bot (mis. !ping) memakai id yang sama
// dan tetap tampil "Diteruskan" dari saluran.
const sids = new Map();
function remember(msgId, sid) {
  if (!msgId || !sid) return;
  sids.set(msgId, sid);
  if (sids.size > 300) sids.delete(sids.keys().next().value);
}

// ID numerik saluran bawaan (angka@newsletter): dari DEFAULT_PROMO.jid, atau hasil pencarian lewat link yang disimpan.
const defaultJid = () => DEFAULT_PROMO.jid || (settings.get('promoDefaultJid', null) || {}).jid || '';
const get = () => {
  const saved = settings.get('promo', null);
  if (saved && saved.jid) return saved;
  const jid = defaultJid();
  return jid ? Object.assign({}, DEFAULT_PROMO, { jid }) : null;
};

let resolving = null;
let resolveFail = 0;
async function resolveDefault(sock) {
  if (defaultJid() || !DEFAULT_CODE || resolving || Date.now() - resolveFail < 30000) return;
  resolving = sock.newsletterMetadata('invite', DEFAULT_CODE)
    .then((meta) => {
      if (meta && meta.id) settings.set('promoDefaultJid', { jid: meta.id, name: (typeof meta.name === 'string' ? meta.name : meta.name && meta.name.text) || DEFAULT_PROMO.name });
      else resolveFail = Date.now();
    })
    .catch(() => { resolveFail = Date.now(); })
    .finally(() => { resolving = null; });
  await Promise.race([resolving, new Promise((r) => setTimeout(r, 6000))]);
}

// Data asli saluran (nama + foto profil) diambil langsung dari WhatsApp lalu disimpan sementara.
const live = { key: '', name: '', thumb: null, at: 0, busy: null };
const TTL = 60 * 60 * 1000;
const RETRY = 2 * 60 * 1000;

async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

async function load(sock, p) {
  let meta = null;
  const m = p.link && String(p.link).match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
  try { meta = await sock.newsletterMetadata('jid', p.jid); } catch (e) {}
  if (!meta && m) { try { meta = await sock.newsletterMetadata('invite', m[1]); } catch (e) {} }
  if (!meta) return null;
  const nm = typeof meta.name === 'string' ? meta.name : (meta.name && meta.name.text) || (meta.thread_metadata && meta.thread_metadata.name && meta.thread_metadata.name.text) || '';
  const pic = meta.picture || (meta.thread_metadata && (meta.thread_metadata.picture || meta.thread_metadata.preview)) || null;
  let url = '';
  if (typeof pic === 'string') url = pic.startsWith('http') ? pic : 'https://mmg.whatsapp.net' + pic;
  else if (pic) url = pic.url || (pic.direct_path || pic.directPath ? 'https://mmg.whatsapp.net' + (pic.direct_path || pic.directPath) : '');
  let thumb = null;
  if (url) { try { thumb = await download(url); } catch (e) {} }
  return { name: nm, thumb };
}

// Dipanggil sebelum kirim pesan: pastikan nama + foto saluran sudah terambil (tidak menahan lama).
async function ensure(sock) {
  const saved = settings.get('promo', null);
  if (!(saved && saved.jid)) await resolveDefault(sock);
  const p = get();
  if (!p) return;
  const fresh = live.key === p.jid && Date.now() - live.at < (live.name ? TTL : RETRY);
  if (fresh) return;
  if (!live.busy) {
    live.busy = load(sock, p)
      .then((r) => {
        live.key = p.jid;
        live.at = Date.now();
        if (r) { live.name = r.name || live.name; live.thumb = r.thumb || live.thumb; }
        else if (live.key !== p.jid) { live.name = ''; live.thumb = null; }
      })
      .catch(() => { live.key = p.jid; live.at = Date.now(); })
      .finally(() => { live.busy = null; });
  }
  await Promise.race([live.busy, new Promise((r) => setTimeout(r, 5000))]);
}

// Dipasang di sock.sendMessage (index.js). Mengembalikan isi pesan yang sama kalau promosi mati
// atau jenis pesannya tidak cocok.
function decorate(content, jid, lite) {
  const p = get();
  if (content && typeof content === 'object' && content.__nopromo) {
    // dipakai !tesbalasan: kirim apa adanya (tanpa label/kartu)
    const plain = Object.assign({}, content);
    delete plain.__nopromo;
    return plain;
  }
  if (!p || !p.jid || !content || typeof content !== 'object') return content;
  const to = String(jid || '');
  if (to.endsWith('@newsletter') || to === 'status@broadcast') return content;
  if (SKIP.some((k) => k in content)) return content;
  const kind = 'text' in content ? 'text' : 'other';
  if (STRUCTURED.some((k) => k in content)) lite = true;

  const ci = Object.assign({}, content.contextInfo, {
    isForwarded: true,
    forwardingScore: 1,
    forwardedNewsletterMessageInfo: {
      newsletterJid: p.jid,
      newsletterName: (live.key === p.jid && live.name) || p.name || 'Saluran',
      serverMessageId:
        (content.edit && content.edit.id && sids.get(content.edit.id)) ||
        SERVER_ID_BASE + Math.floor(Math.random() * 900),
      contentType: 1,
    },
  });
  // Kartu tautan (externalAdReply) DIMATIKAN: hasil !tesbalasan membuktikan pesan dengan kartu itu tidak
  // sampai ke anggota lain, sedangkan label "Diteruskan dari saluran" + tombol "Lihat saluran" sampai normal.
  if (CARD && kind === 'text' && !lite && !ci.externalAdReply && p.link) {
    ci.externalAdReply = {
      title: p.title || (live.key === p.jid && live.name) || p.name || 'Saluran',
      body: p.body || 'Ketuk untuk membuka saluran',
      mediaType: 1,
      sourceUrl: p.link,
      thumbnail: live.key === p.jid && live.thumb ? live.thumb : undefined,
      showAdAttribution: false,
      renderLargerThumbnail: false,
    };
  }
  return Object.assign({}, content, { contextInfo: ci });
}

// Hanya bagian "Diteruskan dari saluran" (tanpa kartu tautan), untuk pesan yang dikirim lewat relayMessage
// (stiker bersuara). null kalau saluran belum diatur.
function forwardInfo() {
  const p = get();
  if (!p || !p.jid) return null;
  return {
    isForwarded: true,
    forwardingScore: 1,
    forwardedNewsletterMessageInfo: {
      newsletterJid: p.jid,
      newsletterName: (live.key === p.jid && live.name) || p.name || 'Saluran',
      serverMessageId: SERVER_ID_BASE + Math.floor(Math.random() * 900),
      contentType: 1,
    },
  };
}

const commands = {
  setpromosi: async ({ sock, args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const p = cfg.prefix;
    const raw = args.join(' ').trim();
    const cur = get();

    if (!raw) {
      return reply(
        (cur
          ? `Promosi saluran AKTIF\n• Saluran: ${cur.name}\n• Link: ${cur.link}\n`
          : 'Promosi saluran belum diatur.\n') +
          `\nPakai:\n${p}setpromosi <link saluran>\n${p}setpromosi <link> | judul kartu | isi kartu\n${p}setpromosi off (matikan)\n\n` +
          'Contoh link: https://whatsapp.com/channel/0029Vaxxxxxxxx'
      );
    }
    if (/^(off|mati|hapus|reset)$/i.test(raw)) {
      settings.set('promo', null);
      return reply('Pengaturan saluran dikembalikan ke saluran bawaan. Balasan bot tetap tampil diteruskan dari saluran (wajib).');
    }

    const [head, title, body] = raw.split('|').map((s) => s.trim());
    const first = head.split(/\s+/)[0];
    let jid = null;
    let name = head.split(/\s+/).slice(1).join(' ');
    let link = null;

    if (/^\d+@newsletter$/.test(first)) {
      // Cadangan: kalau pencarian lewat link gagal, owner bisa memberi ID saluran langsung
      jid = first;
      link = '';
    } else {
      const m = first.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
      if (!m) return reply(`Link saluran tidak dikenali. Contoh: https://whatsapp.com/channel/0029Vaxxxxxxxx\nAtau pakai ID: ${p}setpromosi 120363xxxxxxxxxx@newsletter Nama Saluran`);
      link = 'https://whatsapp.com/channel/' + m[1];
      try {
        const meta = await sock.newsletterMetadata('invite', m[1]);
        jid = meta && meta.id;
        name = (meta && meta.name) || name;
      } catch (e) {
        return reply(
          'Gagal membaca saluran dari link itu (' + (e && e.message ? e.message : e) + ').\n' +
            `Cek linknya, atau pakai ID saluran: ${p}setpromosi 120363xxxxxxxxxx@newsletter Nama Saluran`
        );
      }
      if (!jid) return reply('Saluran tidak ditemukan. Cek lagi linknya.');
    }

    const saved = { jid, name: name || 'Saluran', link, title: title || '', body: body || '' };
    settings.set('promo', saved);
    return reply(
      `Promosi saluran diaktifkan.\n• Saluran: ${saved.name}\n• Semua balasan bot sekarang tampil sebagai pesan diteruskan dari saluran ini.\nMatikan dengan ${p}setpromosi off`
    );
  },
};
commands.promosi = commands.setpromosi;

module.exports = { commands, decorate, ensure, forwardInfo, remember };
