// Keamanan grup dari Romabot2026: anti-lokasi, kata kasar, flood, pesan berulang, mention spam,
// forward, huruf kapital, NSFW, teks panjang, media, stiker spam, slow mode, captcha, blacklist,
// plus perintah admin (kick, tutupgrup, bukagrup, resetlink).
// Semua lapisan MATI secara bawaan; admin/owner menyalakan per grup lewat !keamanan.
// Anti-link ada di group.js (!antilink), di sini hanya ikut ditampilkan di status.
// Murni JavaScript, aman untuk nodejs-mobile. Admin grup dan owner selalu dikecualikan.
const settings = require('./settings');
const protect = require('./protect');

const MAX_WARN = 3;
const LONG_LIMIT = 1500;
const CAPTCHA_MS = 120000;
const RAID_JOINS = 8; // anggota baru dalam RAID_MS dianggap serbuan
const RAID_MS = 60000;
const NEWBIE_MIN = 10; // menit pertama anggota baru yang dibatasi (fitur anggotabaru)
const { BAD_STANDAR, BAD_KETAT, NSFW_RE } = require('./badwords-default');
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

// ---------- Fitur yang bisa dinyalakan ----------
const FEATURES = {
  link: 'hapus tautan (3x peringatan = kick)',
  lokasi: 'hapus kiriman lokasi',
  katakasar: 'hapus kata terlarang (atur dengan !badword)',
  flood: 'pesan terlalu cepat (5 dalam 10 detik)',
  repeat: 'pesan yang sama berulang 3x',
  mention: 'mention 5 orang atau lebih sekaligus',
  forward: 'pesan yang diteruskan (forward)',
  caps: 'teks HURUF BESAR berlebihan',
  nsfw: 'kata-kata konten dewasa',
  long: `teks lebih dari ${LONG_LIMIT} karakter`,
  media: 'foto/video/audio/dokumen dari non-admin',
  stiker: 'spam stiker (5 dalam 10 detik)',
  captcha: 'anggota baru wajib ketik kode verifikasi (2 menit)',
  judol: 'promosi judi online (slot gacor, togel, dll.)',
  virtex: 'teks pembuat error/crash (karakter tak terlihat, zalgo)',
  kontak: 'kiriman kartu kontak (vCard)',
  antiraid: `serbuan anggota baru (${RAID_JOINS} dalam 1 menit): grup otomatis ditutup`,
  antibug: 'pesan "bug" pembuat WhatsApp macet/crash: dihapus, pengirim LANGSUNG dikeluarkan + masuk blacklist',
  apk: 'file berbahaya dari non-admin (.apk, .exe, .bat, .jar, .scr, .msi, dll.)',
  phishing: 'tautan pemendek/mencurigakan (bit.ly, s.id, domain .xyz/.top, link .apk, scam robux gratis)',
  promosi: 'iklan spam: jasa followers/like, pinjol, kerja online gaji besar, investasi cepat untung',
  emoji: 'spam emoji (15 emoji atau lebih dalam satu pesan)',
  updgroup: 'pemberitahuan semua perubahan grup: nama, deskripsi, ikon, tautan undangan, pengaturan, pesan sementara, admin baru/turun',
  wame: 'hapus tautan wa.me / api.whatsapp.com/send (nomor orang lain) (3x peringatan = kick)',
  saluran: 'hapus tautan saluran WhatsApp (whatsapp.com/channel)',
  sekalilihat: 'hapus pesan foto/video sekali lihat dari anggota biasa',
  bot: 'bot lain (ID pesan khas Baileys) langsung dikeluarkan otomatis',
  nomorasing: 'anggota baru bernomor di luar Indonesia (+62) otomatis dikeluarkan (TIDAK ikut "semua", nyalakan terpisah)',
  penipuan: 'modus penipuan: minta kode OTP, "mama minta pulsa", hadiah/undian suruh transfer dulu, klaim bansos/saldo gratis, akun "diblokir"',
  datapribadi: 'kiriman data pribadi (NIK/KTP 16 digit, nomor kartu kredit/debit) dihapus supaya tidak disalahgunakan',
  anggotabaru: `anggota baru ${NEWBIE_MIN} menit pertama hanya boleh kirim teks: tautan, media, stiker, kontak, dan forward dihapus (tanpa peringatan)`,
  statustag: 'pesan "grup ini disebut di status" (spam tag grup lewat status) dari non-admin dihapus',
};
// Fitur yang tidak ikut saat "keamanan semua on" karena bisa mengeluarkan orang yang sebenarnya sah
const OPT_IN = new Set(['nomorasing', 'sekalilihat', 'bot']);

// ---------- Data per grup ----------
const getG = (jid) => settings.get('groups', {})[jid] || {};
function setG(jid, patch) {
  const all = { ...settings.get('groups', {}) };
  all[jid] = { ...(all[jid] || {}), ...patch };
  settings.set('groups', all);
}
const isOn = (g, f) => (f === 'link' ? !!g.antilink : !!(g.sec && g.sec[f]));
function setFeature(jid, f, v) {
  if (f === 'link') return setG(jid, { antilink: v });
  setG(jid, { sec: { ...(getG(jid).sec || {}), [f]: v } });
}

// ---------- Pengirim, owner, admin ----------
function phone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d;
}
function senderIds(msg) {
  return [msg.key.participant, msg.key.participantAlt, msg.key.participantPn]
    .filter(Boolean)
    .map(digits);
}
function ownerOf(msg, cfg) {
  if (msg.key.fromMe) return true;
  if (require('./admin').isCoOwner(msg)) return true;
  const o = phone(cfg.owner);
  if (!o) return false;
  const k = msg.key || {};
  const grp = (k.remoteJid || '').endsWith('@g.us');
  const raw = grp
    ? [k.participant, k.participantAlt, k.participantPn, k.senderPn]
    : [k.remoteJid, k.remoteJidAlt, k.participant, k.participantAlt, k.participantPn, k.senderPn];
  return raw
    .filter((j) => j && !String(j).endsWith('@lid'))
    .map((j) => phone(digits(j)))
    .includes(o);
}

const metaCache = new Map();
async function getMeta(sock, jid) {
  const c = metaCache.get(jid);
  if (c && Date.now() - c.t < 60000) return c.meta;
  const meta = await sock.groupMetadata(jid);
  metaCache.set(jid, { t: Date.now(), meta });
  return meta;
}
const isAdminIds = (meta, ids) =>
  meta.participants.some(
    (p) =>
      p.admin &&
      [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d))
  );

// ---------- Isi pesan ----------
function inner(m) {
  let x = m;
  for (let i = 0; i < 4 && x; i++) {
    const n =
      (x.ephemeralMessage && x.ephemeralMessage.message) ||
      (x.viewOnceMessage && x.viewOnceMessage.message) ||
      (x.viewOnceMessageV2 && x.viewOnceMessageV2.message) ||
      (x.documentWithCaptionMessage && x.documentWithCaptionMessage.message);
    if (!n) break;
    x = n;
  }
  return x || {};
}
function textOf(m) {
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    (m.documentMessage && m.documentMessage.caption) ||
    ''
  );
}
function ctxOf(m) {
  const k = Object.keys(m)[0];
  return (k && m[k] && m[k].contextInfo) || {};
}

// ---------- Deteksi kata kasar: leet (4=a, 1=i, 3=e, 0=o), huruf berulang, dan a.s.u / a s u ----------
const leet = (s) => s.replace(/4|@/g, 'a').replace(/1|!/g, 'i').replace(/3|€/g, 'e').replace(/0/g, 'o').replace(/v/g, 'u');
const dedup = (s) => s.replace(/(.)\1+/g, '$1');
function detectBad(text, list) {
  const set = new Set(list.map((x) => String(x).toLowerCase().trim()).filter(Boolean));
  if (!set.size) return null;
  const t = String(text).toLowerCase();
  const tokens = t.split(/\s+/).filter(Boolean).map((x) => x.replace(/[^a-z0-9@!€]/g, ''));
  for (const raw of tokens) {
    if (!raw) continue;
    // "jancuk!!" / "@su": tanda ! dan @ di pinggir kata dibuang dulu, yang di tengah tetap dianggap huruf (4su, b@bi)
    for (const tok of new Set([raw, raw.replace(/^[!@€]+|[!@€]+$/g, '')])) {
      if (!tok) continue;
      const l = leet(tok);
      for (const v of [tok, dedup(tok), l, dedup(l)]) if (set.has(v)) return v;
    }
  }
  // huruf dipisah tanda baca/spasi ("a.s.u" / "a s u"): hanya dicek kalau seluruh pesan pendek, supaya tidak salah tangkap
  const joined = t.replace(/[\s.\-_*,]+/g, '');
  const l = leet(joined);
  for (const v of [joined, dedup(joined), l, dedup(l)]) if (set.has(v) && t.length <= v.length * 3) return v;
  return null;
}

// Daftar efektif per grup: kata buatan admin + daftar bawaan (kecuali dimatikan) - kata yang dibuang admin.
// Tiap kata bawaan ikut dalam bentuk tanpa huruf berulang, supaya "fuuuck" / "asssshole" tetap tertangkap.
const baseCache = { std: null, ketat: null };
function defaultList(mode) {
  if (mode === 'off') return [];
  const key = mode === 'ketat' ? 'ketat' : 'std';
  if (!baseCache[key]) {
    const src = key === 'ketat' ? [...BAD_STANDAR, ...BAD_KETAT] : BAD_STANDAR;
    baseCache[key] = [...new Set(src.flatMap((w) => [w, dedup(w)]))];
  }
  return baseCache[key];
}
const nDefault = (g) => (g.badDefault === 'off' ? 0 : g.badDefault === 'ketat' ? BAD_STANDAR.length + BAD_KETAT.length : BAD_STANDAR.length);
function badList(g) {
  const skip = new Set(g.badExclude || []);
  const mine = (g.badwords || []).flatMap((w) => [w, dedup(String(w).toLowerCase())]);
  return [...mine, ...defaultList(g.badDefault).filter((w) => !skip.has(w))];
}

// ---------- Peringatan bersama (dipakai juga oleh !warn di group.js) ----------
async function warnUser(sock, jid, pjid, reason) {
  if (await protect.isProtected(sock, jid, pjid)) return; // owner, co-owner, dan bot tidak pernah di-warn/kick
  const who = digits(pjid);
  const warns = { ...(getG(jid).warns || {}) };
  const n = (warns[who] || 0) + 1;
  if (n >= MAX_WARN) {
    delete warns[who];
    setG(jid, { warns });
    await sock
      .sendMessage(jid, { text: `🚫 *@${who} dikeluarkan*\nAlasan: ${reason}\n(${MAX_WARN}x peringatan)`, mentions: [pjid] })
      .catch(() => {});
    await sock.groupParticipantsUpdate(jid, [pjid], 'remove').catch(() => {});
  } else {
    warns[who] = n;
    setG(jid, { warns });
    await sock
      .sendMessage(jid, {
        text: `📄 *PERINGATAN*\n@${who}\nAlasan: ${reason}\n${'🟡'.repeat(n)}${'⚪'.repeat(MAX_WARN - n)} ${n}/${MAX_WARN}`,
        mentions: [pjid],
      })
      .catch(() => {});
  }
}

const del = (sock, jid, key) => sock.sendMessage(jid, { delete: key }).catch(() => {});

// ---------- Pelacak (memori) ----------
const flood = new Map(); // jid|id -> [waktu]
const repeat = new Map(); // jid|id -> {text,count,time}
const stickers = new Map(); // jid|id -> [{t,key}]
const slow = new Map(); // jid|id -> waktu terakhir
const captcha = new Map(); // jid|id -> {code,time,ids,pjid}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of flood) if (!v.length || now - v[v.length - 1] > 60000) flood.delete(k);
  for (const [k, v] of repeat) if (now - v.time > 60000) repeat.delete(k);
  for (const [k, v] of stickers) if (!v.length || now - v[v.length - 1].t > 60000) stickers.delete(k);
  for (const [k, v] of slow) if (now - v > 3600000) slow.delete(k);
}, 300000).unref();

// NSFW: dicek pada teks asli, teks leet (b0kep), dan teks tanpa huruf berulang (boooookep). Pola ada di badwords-default.js
function isNsfw(text) {
  const raw = String(text).replace(/[\u200B-\u200F\u2060\uFEFF]/g, '');
  const l = leet(raw.toLowerCase());
  return NSFW_RE.test(raw) || NSFW_RE.test(l) || NSFW_RE.test(dedup(l));
}

// Promosi judi online. Dicek pada teks asli dan teks yang sudah dinormalkan (s1ot g4c0r -> slot gacor).
const JUDOL_RE =
  /\b(slot\s*(gacor|online|maxwin|demo)|gacor\s*maxwin|maxwin|judi\s*(online|bola|slot|togel)|judol|togel|bandar\s*(togel|bola|slot|judi)|situs\s*(slot|judi|togel)|daftar\s*slot|rtp\s*(slot|live)|scatter\s*hitam|sbobet|slot\s*88|link\s*alternatif\s*(slot|judi))\b/i;
function isJudol(text) {
  const t = String(text).replace(/[​-‏⁠﻿]/g, '');
  return JUDOL_RE.test(t) || JUDOL_RE.test(dedup(leet(t.toLowerCase())));
}

// Promosi/iklan spam. Dicek pada teks asli dan teks yang dinormalkan (j4sa f0llowers -> jasa followers).
const PROMO_RE =
  /\b(jasa\s*(fol+ow+e?rs?|likes?|subscribers?|views?|viewers?)|(beli|jual)\s*(fol+ow+e?rs?|subscribers?)|pinjol|pinjaman\s*(online|cepat|tanpa\s*jaminan)|dana\s*cair\s*(cepat|hari\s*ini)|kerja\s*(online|dari\s*rumah)\s*(gaji|bayaran|jutaan)|gaji\s*(harian|jutaan)\s*(online|dari\s*rumah)|modal\s*(kecil|receh|\d+\s*rb)\s*(untung|cuan|profit)|investasi\s*(cepat|bodong|pasti\s*untung)|profit\s*harian|cuan\s*(cepat|harian)|wd\s*(cepat|pasti)\s*(cair|bayar))\b/i;
function isPromo(text) {
  const t = String(text).replace(/[\u200B-\u200F\u2060\uFEFF]/g, '');
  return PROMO_RE.test(t) || PROMO_RE.test(dedup(leet(t.toLowerCase())));
}

// Tautan pemendek, domain murahan yang sering dipakai phishing, link .apk, dan scam robux/free item.
const SHORT_HOSTS = ['bit.ly', 'tinyurl.com', 's.id', 'cutt.ly', 'rb.gy', 'is.gd', 'shorturl.at', 'shorturl.asia', 'ow.ly', 'tiny.cc', 'bit.do', 'goo.gl', 'rebrand.ly', 'v.gd', 't.ly', 'clck.ru', 'qr.ae'];
const BAD_TLD_RE = /\.(xyz|top|click|icu|buzz|cfd|sbs|zip|cyou|quest|monster|tk|ml|ga|cf|gq)$/i;
const SCAM_RE = /(free[-_\s]?robux|robux[-_\s]?(gratis|free|generator|hack)|rbx[-_\s]?(gratis|free)|roblox[-_\s]?(free|gratis|generator)|diamond[-_\s]?(gratis|free|generator)|whatsapp[-_]?(gold|plus|pink|mod))/i;
function isPhishing(text) {
  const t = String(text).replace(/[\u200B-\u200F\u2060\uFEFF]/g, '');
  for (const h of SHORT_HOSTS) {
    if (new RegExp('(^|[^a-z0-9.-])' + h.replace(/\./g, '\\.') + '/\\S', 'i').test(t)) return true;
  }
  const urls = t.match(/(?:https?:\/\/|www\.)[^\s<>"')]+/gi) || [];
  for (const u of urls) {
    const host = u.replace(/^(https?:\/\/)?(www\.)?/i, '').split(/[/?#:]/)[0].toLowerCase();
    if (BAD_TLD_RE.test(host) || /\.apk(\?|#|$)/i.test(u) || SCAM_RE.test(u)) return true;
  }
  return false;
}

// Spam emoji: hitung emoji (pasangan surrogate 1F300-1FAFF + simbol 2600-27BF). Tanpa flag "u" untuk nodejs-mobile.
const EMOJI_RE = /[\uD83C-\uD83E][\uDC00-\uDFFF]|[\u2600-\u27BF]/g;
const EMOJI_LIMIT = 15;
const countEmoji = (text) => (String(text).match(EMOJI_RE) || []).length;

// File berbahaya yang dikirim sebagai dokumen
const BAD_FILE_RE = /\.(apk|xapk|apks|exe|bat|cmd|scr|msi|jar|vbs|ps1|hta|lnk|pif|com|dmg|iso)$/i;
const isBadFile = (d) => !!d && (BAD_FILE_RE.test(String(d.fileName || '').trim()) || d.mimetype === 'application/vnd.android.package-archive');

// Virtex: banyak karakter tak terlihat/pengatur arah, tumpukan tanda gabung (zalgo), atau blok aksara Jawa.
// Dibuat tanpa flag "u" karena nodejs-mobile tidak mendukung semuanya.
const INVISIBLE_RE = /[​-‏‪-‮⁠-⁯﻿]/g;
const ZALGO_RE = /[^̀-ͯ҃-҉][̀-ͯ҃-҉]{8,}/;
const JAVA_RE = /[ꦀ-꧟]/g;
// Pola tambahan (ditulis dengan \u supaya terbaca): tumpukan tanda gabung Arab/Thai/Devanagari,
// deretan "﷽" (ligatur Basmalah), dan satu karakter yang diulang ratusan kali.
const MARKS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]{8,}|[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]{6,}|[\u0900-\u0903\u093A-\u094F\u0951-\u0957]{8,}/;
const BASMALA_RE = /\uFDFD/g;
function isVirtex(text) {
  const t = String(text);
  if (ZALGO_RE.test(t) || MARKS_RE.test(t)) return true;
  if ((t.match(BASMALA_RE) || []).length >= 10) return true;
  if (/(\S)\1{299,}/.test(t)) return true;
  if (t.length < 30) return false;
  if ((t.match(INVISIBLE_RE) || []).length >= 30) return true;
  if ((t.match(JAVA_RE) || []).length >= 50) return true;
  return /\S{600,}/.test(t); // satu "kata" sangat panjang tanpa spasi
}

// ---------- Modus penipuan ----------
// Pola penipuan yang sering muncul di grup WhatsApp Indonesia. Tanpa flag "u" (aman untuk nodejs-mobile).
const PENIPUAN_RE = [
  /\b(kirim|berikan|sebutkan|share|bagikan|minta)\w*\s+(kode|code)\s*(otp|verifikasi|sms|konfirmasi|login)\b/i,
  /\b(kode|code)\s*(otp|verifikasi|sms|konfirmasi|login)\b.{0,40}\b(kirim|berikan|sebutkan|share|bagikan)/i,
  /\b(mama|mamah|mami|papa|ayah|ibu|bapak)\s+(minta|butuh)\s+(pulsa|transfer|tolong\s+isi|dikirim)/i,
  /\b(selamat|anda|kamu)\b.{0,40}\b(menang|terpilih|mendapat(kan)?|beruntung)\b.{0,40}\b(hadiah|undian|mobil|motor|iphone|jutaan|juta)/i,
  /\b(transfer|bayar|kirim)\w*\s+(dulu|biaya\s+(admin|pajak|pengiriman|administrasi))\b.{0,50}\b(hadiah|cair|klaim|pencairan)/i,
  /\b(klaim|cairkan|ambil)\s+(hadiah|saldo|bantuan|bansos|dana)\b.{0,40}\b(klik|link|tautan|daftar|sekarang)/i,
  /\b(dana\s*kaget|saldo\s*(dana|gopay|ovo|shopeepay|linkaja))\b.{0,40}\b(gratis|klik|link|klaim|bagi)/i,
  /\b(bansos|bantuan\s+(pemerintah|sosial|langsung\s+tunai))\b.{0,40}\b(klik|link|daftar\s+di|cair|tautan)/i,
  /\b(akun|rekening|kartu|m-?banking|dana|gopay|ovo)\b.{0,25}\b(anda|kamu|mu)?\s*(akan\s+)?(diblokir|dibekukan|ditangguhkan|dinonaktifkan)\b.{0,60}\b(klik|link|verifikasi|segera|hubungi)/i,
  /\b(undangan|lampiran)\s+(pernikahan|nikah|resi|paket)\b.{0,30}\.apk\b/i,
];
const isPenipuan = (text) => PENIPUAN_RE.some((re) => re.test(String(text)));

// ---------- Data pribadi (NIK / nomor kartu) ----------
function luhn(d) {
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}
// NIK: 2 digit provinsi, 2 kabupaten, 2 kecamatan, tanggal lahir (perempuan +40), bulan, tahun, 4 nomor urut
const NIK_RE = /^(1[1-9]|21|[37][1-6]|5[1-3]|6[1-5]|[89][12])\d{2}\d{2}(0[1-9]|[12]\d|3[01]|4[1-9]|5\d|6[01])(0[1-9]|1[0-2])\d{2}\d{4}$/;
// Mengembalikan 'NIK/KTP', 'nomor kartu', atau null. Nomor HP (62xxx, maks 13 digit) tidak pernah dianggap kartu.
function dataPribadi(text) {
  const cands = String(text).match(/\d(?:[ .-]?\d){12,18}/g) || [];
  for (const c of cands) {
    const d = c.replace(/\D/g, '');
    if (/^(\d)\1+$/.test(d)) continue;
    if (d.length === 16 && NIK_RE.test(d)) return 'NIK/KTP';
    const okLen = d.length === 15 ? /^3[47]/.test(d) : d.length >= 16 && d.length <= 19;
    if (okLen && /^[3-6]/.test(d) && luhn(d)) return 'nomor kartu';
  }
  return null;
}

// ---------- Anggota baru (anggotabaru) ----------
const NEWBIE_MS = NEWBIE_MIN * 60000;
const NEWJOIN_KEY = 'newjoin';
function markNewbie(jid, ids) {
  const now = Date.now();
  const all = {};
  const cur = settings.get(NEWJOIN_KEY, {}) || {};
  for (const [k, t] of Object.entries(cur)) if (now - t < NEWBIE_MS) all[k] = t;
  for (const d of ids) {
    all[jid + '|' + d] = now;
    all[jid + '|' + phone(d)] = now;
  }
  settings.set(NEWJOIN_KEY, all);
}
function isNewbie(jid, ids) {
  const cur = settings.get(NEWJOIN_KEY, {}) || {};
  const now = Date.now();
  return ids.some((d) => cur[jid + '|' + d] && now - cur[jid + '|' + d] < NEWBIE_MS);
}
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|id|co|me|link|xyz|top|site|online|click|info|io|gl|ly|cc|ru|vip|bet|shop|store)\b)/i;
const newbieNote = new Map(); // jid|id -> waktu pemberitahuan terakhir

const joins = new Map(); // jid -> [waktu anggota baru]
const raidCooldown = new Map(); // jid -> waktu terakhir grup ditutup karena serbuan

// Orang yang dipercaya admin (tidak terkena aturan otomatis), disimpan per grup
const isTrusted = (g, ids) => (g.trusted || []).some((d) => ids.includes(d) || ids.includes(phone(d)));

// ---------- Penegakan ----------
async function enforce(sock, msg, cfg) {
  const jid = msg.key.remoteJid;
  const g = getG(jid);
  const sec = g.sec || {};
  const bl = settings.get('blacklist', []);
  const hasCaptcha = [...captcha.keys()].some((k) => k.startsWith(jid + '|'));
  if (!Object.values(sec).some(Boolean) && !g.slow && !bl.length && !hasCaptcha) return false;

  let meta;
  try {
    meta = await getMeta(sock, jid);
  } catch (_) {
    return false;
  }
  const ids = senderIds(msg);
  const pjid = msg.key.participant;
  if (!pjid || isAdminIds(meta, ids) || isTrusted(g, ids)) return false;

  const m = inner(msg.message);
  const text = textOf(m);
  const now = Date.now();
  const who = ids[0];
  const k = jid + '|' + who;
  const drop = () => del(sock, jid, msg.key);

  // Blacklist global: langsung dikeluarkan
  if (ids.some((d) => bl.includes(d) || bl.includes(phone(d)))) {
    await drop();
    if (!(await protect.isProtected(sock, jid, pjid))) await sock.groupParticipantsUpdate(jid, [pjid], 'remove').catch(() => {});
    return true;
  }

  // Captcha anggota baru: selain kode yang benar, pesan dihapus
  const cap = [...captcha.entries()].find(([ck, v]) => ck.startsWith(jid + '|') && v.ids.some((d) => ids.includes(d)));
  if (cap) {
    const [ck, v] = cap;
    if (text.trim().toUpperCase().replace(/\s/g, '') === v.code) {
      captcha.delete(ck);
      await sock.sendMessage(jid, { text: `✅ @${who} berhasil verifikasi.`, mentions: [pjid] }).catch(() => {});
    } else {
      await drop();
      await sock.sendMessage(jid, { text: `🔐 @${who} ketik kode ini untuk verifikasi: *${v.code}*`, mentions: [pjid] }).catch(() => {});
    }
    return true;
  }

  // Anggota baru: NEWBIE_MIN menit pertama hanya teks biasa (tanpa tautan, media, stiker, kontak, forward)
  if (sec.anggotabaru && isNewbie(jid, ids)) {
    const ctx0 = ctxOf(m);
    const media = m.imageMessage || m.videoMessage || m.documentMessage || m.audioMessage || m.stickerMessage || m.contactMessage || m.contactsArrayMessage;
    if (media || LINK_RE.test(text) || ctx0.isForwarded || ctx0.forwardingScore > 0) {
      await drop();
      if (now - (newbieNote.get(k) || 0) > 120000) {
        newbieNote.set(k, now);
        await sock.sendMessage(jid, { text: `🆕 @${who} anggota baru belum boleh kirim tautan, media, stiker, atau forward selama ${NEWBIE_MIN} menit pertama. Teks biasa boleh kok!`, mentions: [pjid] }).catch(() => {});
      }
      return true;
    }
  }

  // Slow mode
  if (g.slow > 0) {
    const last = slow.get(k) || 0;
    slow.set(k, now);
    if (now - last < g.slow * 1000) {
      await drop();
      return true;
    }
  }

  if (sec.lokasi && (m.locationMessage || m.liveLocationMessage)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Mengirim lokasi');
    return true;
  }

  if (sec.katakasar && text && detectBad(text, badList(g))) {
    await drop();
    await warnUser(sock, jid, pjid, 'Kata terlarang');
    return true;
  }

  if (sec.nsfw && text && isNsfw(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Konten dewasa');
    return true;
  }

  if (sec.judol && text && isJudol(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Promosi judi online');
    return true;
  }

  if (sec.promosi && text && isPromo(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Iklan/promosi spam');
    return true;
  }

  if (sec.phishing && text && isPhishing(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Tautan mencurigakan (phishing/pemendek)');
    return true;
  }

  if (sec.apk) {
    const doc = m.documentMessage || (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message && m.documentWithCaptionMessage.message.documentMessage);
    if (isBadFile(doc)) {
      await drop();
      await warnUser(sock, jid, pjid, 'Mengirim file berbahaya (' + (doc.fileName || 'apk/exe') + ')');
      return true;
    }
  }

  if (sec.emoji && text && countEmoji(text) >= EMOJI_LIMIT) {
    await drop();
    await warnUser(sock, jid, pjid, 'Spam emoji');
    return true;
  }

  if (sec.virtex && text && isVirtex(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Teks pembuat error (virtex)');
    return true;
  }

  if (sec.wame && text && /(wa\.me\/|api\.whatsapp\.com\/send)/i.test(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Tautan wa.me');
    return true;
  }

  if (sec.saluran && text && /whatsapp\.com\/channel\//i.test(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Tautan saluran WhatsApp');
    return true;
  }

  {
    const raw = msg.message || {};
    if (sec.sekalilihat && (raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension)) {
      await drop();
      return true;
    }
  }

  if (sec.bot && /^BAE5[0-9A-F]{12}$/.test(String(msg.key.id || ''))) {
    await drop();
    if (!(await protect.isProtected(sock, jid, pjid))) {
      await sock.groupParticipantsUpdate(jid, [pjid], 'remove').catch(() => {});
      await sock.sendMessage(jid, { text: `🤖 @${who} terdeteksi bot lain, langsung dikeluarkan.`, mentions: [pjid] }).catch(() => {});
    }
    return true;
  }

  if (sec.kontak && (m.contactMessage || m.contactsArrayMessage)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Mengirim kartu kontak');
    return true;
  }

  if (sec.penipuan && text && isPenipuan(text)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Pesan bermodus penipuan');
    return true;
  }

  if (sec.datapribadi && text) {
    const kind = dataPribadi(text);
    if (kind) {
      await drop();
      await sock.sendMessage(jid, { text: `🔒 Pesan @${who} dihapus: berisi ${kind}. Jangan bagikan data pribadi di grup ya.`, mentions: [pjid] }).catch(() => {});
      return true;
    }
  }

  if (sec.statustag) {
    const raw = msg.message || {};
    if (Object.keys(raw).concat(Object.keys(m)).some((x) => /groupStatusMention/i.test(x))) {
      await drop();
      await warnUser(sock, jid, pjid, 'Spam tag grup lewat status');
      return true;
    }
  }

  const ctx = ctxOf(m);

  if (sec.mention && (ctx.mentionedJid || []).length >= 5) {
    await drop();
    await warnUser(sock, jid, pjid, `Mention massal (${ctx.mentionedJid.length} orang)`);
    return true;
  }

  if (sec.forward && (ctx.forwardingScore > 0 || ctx.isForwarded)) {
    await drop();
    await warnUser(sock, jid, pjid, 'Pesan diteruskan (forward)');
    return true;
  }

  if (sec.caps && text.length > 20) {
    const letters = text.replace(/[^a-zA-Z]/g, '');
    if (letters.length > 10 && text.replace(/[^A-Z]/g, '').length / letters.length > 0.8) {
      await drop();
      await warnUser(sock, jid, pjid, 'HURUF BESAR berlebihan');
      return true;
    }
  }

  if (sec.long && text.length > LONG_LIMIT) {
    await drop();
    await warnUser(sock, jid, pjid, `Teks terlalu panjang (${text.length} karakter)`);
    return true;
  }

  if (sec.media) {
    const viewOnce = !!(msg.message.viewOnceMessage || msg.message.viewOnceMessageV2 || (m.imageMessage && m.imageMessage.viewOnce) || (m.videoMessage && m.videoMessage.viewOnce));
    const ptt = m.audioMessage && m.audioMessage.ptt;
    if ((m.imageMessage || m.videoMessage || m.documentMessage || ptt) && !viewOnce) {
      await drop();
      await warnUser(sock, jid, pjid, 'Kirim media tidak diizinkan di grup ini');
      return true;
    }
  }

  if (sec.stiker && m.stickerMessage) {
    const arr = (stickers.get(k) || []).filter((e) => now - e.t < 10000);
    arr.push({ t: now, key: msg.key });
    stickers.set(k, arr);
    if (arr.length >= 5) {
      stickers.delete(k);
      await Promise.all(arr.map((e) => del(sock, jid, e.key)));
      await warnUser(sock, jid, pjid, 'Spam stiker');
      return true;
    }
  }

  if (sec.flood) {
    const arr = (flood.get(k) || []).filter((t) => now - t < 10000);
    arr.push(now);
    flood.set(k, arr);
    if (arr.length > 5) {
      await drop();
      if (arr.length === 6) await warnUser(sock, jid, pjid, 'Flood pesan');
      return true;
    }
  }

  if (sec.repeat && text.length > 3) {
    const t = text.toLowerCase();
    const r = repeat.get(k);
    if (r && r.text === t && now - r.time < 30000) {
      r.count++;
      r.time = now;
      if (r.count >= 3) {
        repeat.delete(k);
        await drop();
        await warnUser(sock, jid, pjid, 'Spam pesan yang sama');
        return true;
      }
    } else {
      repeat.set(k, { text: t, count: 1, time: now });
    }
  }
  return false;
}

// ---------- Anggota baru: blacklist & captcha ----------
function captchaArm(sock, jid, key, code, pjid, ms) {
  setTimeout(async () => {
    const c = captcha.get(key);
    if (c && c.code === code) {
      captcha.delete(key);
      await warnUser(require('./persist').sock() || sock, jid, pjid, 'Tidak verifikasi captcha dalam 2 menit');
    }
  }, ms).unref();
}

// Captcha yang belum dijawab tetap dihitung walau bot sempat putus; yang waktunya habis saat bot mati
// diberi sisa waktu singkat (30 detik) setelah bot kembali, supaya anggota tidak langsung ditendang tanpa kesempatan.
require('./persist').register('captcha', {
  dump: () => ({ captcha }),
  load: (d) => { for (const [k, v] of d.captcha || []) captcha.set(k, v); },
  resume: (sock) => {
    for (const [key, c] of [...captcha]) {
      if (!c.pjid || Date.now() - c.time > 30 * 60 * 1000) { captcha.delete(key); continue; }
      captchaArm(sock, key.split('|')[0], key, c.code, c.pjid, Math.max(c.time + CAPTCHA_MS - Date.now(), 30000));
    }
  },
});
async function onParticipants(sock, ev) {
  if (!ev || ev.action !== 'add') return;
  const jid = ev.id;
  const g = getG(jid);
  const bl = settings.get('blacklist', []);

  // Anti-raid: terlalu banyak anggota baru dalam semenit -> grup ditutup sementara.
  // Penambahan oleh admin (author = admin) tidak dihitung.
  if (g.sec && g.sec.antiraid) {
    let byAdmin = false;
    if (typeof ev.author === 'string' && ev.author) {
      try {
        byAdmin = isAdminIds(await getMeta(sock, jid), [digits(ev.author)]);
      } catch (_) {}
    }
    if (!byAdmin) {
      const now = Date.now();
      const arr = (joins.get(jid) || []).filter((t) => now - t < RAID_MS);
      for (let i = 0; i < (ev.participants || []).length; i++) arr.push(now);
      joins.set(jid, arr);
      if (arr.length >= RAID_JOINS && now - (raidCooldown.get(jid) || 0) > 10 * 60000) {
        raidCooldown.set(jid, now);
        joins.delete(jid);
        let closed = true;
        try {
          await sock.groupSettingUpdate(jid, 'announcement');
        } catch (_) {
          closed = false;
        }
        await sock
          .sendMessage(jid, {
            text:
              `🚨 *SERBUAN ANGGOTA BARU TERDETEKSI*\n${arr.length} anggota masuk dalam 1 menit.\n` +
              (closed
                ? 'Grup ditutup sementara (hanya admin yang bisa kirim pesan). Admin: periksa anggota baru, keluarkan yang mencurigakan dengan !kick, lalu buka lagi dengan !bukagrup.'
                : 'Bot tidak bisa menutup grup. Jadikan bot admin agar perlindungan ini bekerja.'),
          })
          .catch(() => {});
      }
    }
  }

  // Penambahan oleh admin grup dianggap disengaja (tidak kena nomorasing)
  let authorAdmin = false;
  if (g.sec && g.sec.nomorasing && typeof ev.author === 'string' && ev.author) {
    try {
      authorAdmin = isAdminIds(await getMeta(sock, jid), [digits(ev.author)]);
    } catch (_) {}
  }

  for (const p of ev.participants || []) {
    const pjid = typeof p === 'string' ? p : p.phoneNumber || p.id;
    const ids = (typeof p === 'string' ? [p] : [p.id, p.phoneNumber, p.lid]).filter(Boolean).map(digits);
    if (await protect.isProtected(sock, jid, pjid)) continue; // owner/co-owner/bot: tanpa blacklist & captcha
    if (ids.some((d) => bl.includes(d) || bl.includes(phone(d)))) {
      await sock.sendMessage(jid, { text: `🚫 @${digits(pjid)} ada di daftar blacklist dan dikeluarkan.`, mentions: [pjid] }).catch(() => {});
      await sock.groupParticipantsUpdate(jid, [pjid], 'remove').catch(() => {});
      continue;
    }
    // Nomor asing: hanya bisa dinilai kalau nomor telepon aslinya diketahui (bukan ID @lid). Ditambahkan admin / orang dipercaya = aman.
    if (g.sec && g.sec.nomorasing && !authorAdmin && !String(pjid).endsWith('@lid')) {
      const n = phone(digits(pjid));
      if (n && !n.startsWith('62') && !isTrusted(g, ids)) {
        await sock.sendMessage(jid, { text: `🌍 @${digits(pjid)} memakai nomor di luar Indonesia dan dikeluarkan (fitur nomorasing).`, mentions: [pjid] }).catch(() => {});
        await sock.groupParticipantsUpdate(jid, [pjid], 'remove').catch(() => {});
        continue;
      }
    }
    if (g.sec && g.sec.anggotabaru) markNewbie(jid, ids);
    if (g.sec && g.sec.captcha) {
      const code = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
      const key = jid + '|' + ids[0];
      captcha.set(key, { code, time: Date.now(), ids, pjid });
      await sock.sendMessage(jid, { text: `🔐 Selamat datang @${digits(pjid)}!\nKetik kode ini dalam 2 menit untuk verifikasi: *${code}*`, mentions: [pjid] }).catch(() => {});
      captchaArm(sock, jid, key, code, pjid, CAPTCHA_MS);
    }
  }
}

// ---------- Pemberitahuan perubahan grup (!updgroup) ----------
// Per grup, dinyalakan admin/owner. Mencakup: nama, deskripsi, ikon, reset tautan, tutup/buka grup,
// siapa boleh ubah info / tambah anggota, persetujuan masuk, pesan sementara, admin baru / diturunkan.
// Perubahan yang dilakukan bot sendiri tidak diumumkan (sudah dijawab perintahnya).
const updOn = (jid) => !!((getG(jid).sec || {}).updgroup);
const pnOf = (x) => (x && typeof x === 'object' ? x.phoneNumber || x.id : x) || null;
const seenUpd = new Map(); // jid|jenis -> waktu: cegah pengumuman ganda (event & stub bisa datang dua-duanya)
function dupUpd(jid, kind) {
  const now = Date.now();
  for (const [k, t] of seenUpd) if (now - t > 15000) seenUpd.delete(k);
  const key = jid + '|' + kind;
  if (seenUpd.has(key)) return true;
  seenUpd.set(key, now);
  return false;
}
const isBotNum = (by, cfg) => !!by && digits(by) === phone(cfg.number);
const ephText = (sec) => (!sec ? 'dimatikan' : sec >= 7776000 ? '90 hari' : sec >= 604800 ? '7 hari' : sec >= 86400 ? '24 jam' : sec + ' detik');
async function sendUpd(sock, jid, lines, mentions) {
  if (!lines.length) return;
  await sock.sendMessage(jid, { text: '📣 *Perubahan grup*\n' + lines.join('\n'), mentions: mentions || [] }).catch(() => {});
}

// event groups.update: nama, deskripsi, tutup/buka, dll.
async function onGroupsUpdate(sock, updates, cfg) {
  for (const u of updates || []) {
    if (!u || !u.id || !String(u.id).endsWith('@g.us') || !updOn(u.id)) continue;
    const by = pnOf(u.authorPn) || pnOf(u.author);
    if (isBotNum(by, cfg)) continue;
    const mentions = [];
    const oleh = by ? ' oleh @' + digits(by) : '';
    if (by) mentions.push(by);
    const L = [];
    const add = (kind, text) => { if (!dupUpd(u.id, kind)) L.push(text); };
    if (typeof u.subject === 'string') add('subject', `✏️ Nama grup diubah jadi *${u.subject}*${oleh}`);
    if (typeof u.desc === 'string') add('desc', `📝 Deskripsi grup diubah${oleh}`);
    if (typeof u.announce === 'boolean') add('announce', u.announce ? `🔒 Grup ditutup (hanya admin yang bisa kirim pesan)${oleh}` : `🔓 Grup dibuka (semua anggota bisa kirim pesan)${oleh}`);
    if (typeof u.restrict === 'boolean') add('restrict', u.restrict ? `🔒 Info grup hanya bisa diubah admin${oleh}` : `🔓 Info grup bisa diubah semua anggota${oleh}`);
    if (typeof u.memberAddMode === 'boolean') add('addmode', u.memberAddMode ? `➕ Semua anggota boleh menambah anggota${oleh}` : `➕ Hanya admin yang boleh menambah anggota${oleh}`);
    if (typeof u.joinApprovalMode === 'boolean') add('approval', u.joinApprovalMode ? `✅ Anggota baru perlu persetujuan admin${oleh}` : `✅ Anggota baru tidak perlu persetujuan admin${oleh}`);
    if (typeof u.ephemeralDuration === 'number') add('ephemeral', `⏳ Pesan sementara: ${ephText(u.ephemeralDuration)}${oleh}`);
    await sendUpd(sock, u.id, L, mentions);
  }
}

// event group-participants.update: admin baru / diturunkan
async function onAdminChange(sock, ev, cfg) {
  if (!ev || (ev.action !== 'promote' && ev.action !== 'demote') || !updOn(ev.id)) return;
  const by = pnOf(ev.authorPn) || pnOf(ev.author);
  if (isBotNum(by, cfg)) return;
  const mentions = [];
  const tag = (j) => { if (j && !mentions.includes(j)) mentions.push(j); return j ? '@' + digits(j) : 'seseorang'; };
  const who = (ev.participants || []).map((p) => tag(pnOf(p))).join(', ');
  const oleh = by ? ' oleh ' + tag(by) : '';
  if (dupUpd(ev.id, ev.action + who)) return;
  await sock
    .sendMessage(ev.id, { text: ev.action === 'promote' ? `👑 *Admin baru*\n${who} dijadikan admin${oleh}.` : `⬇️ *Admin diturunkan*\n${who} diturunkan dari admin${oleh}.`, mentions })
    .catch(() => {});
}

// Pesan sistem WhatsApp (stub): ikon grup, reset tautan undangan, pesan sementara.
// Nomor jenis: 22 = ganti ikon, 23 = reset tautan, 67 = pesan sementara (nama enum juga diterima).
const STUB = { icon: [22, 'GROUP_CHANGE_ICON'], link: [23, 'GROUP_CHANGE_INVITE_LINK'], eph: [67, 'CHANGE_EPHEMERAL_SETTING'] };
const stubIs = (st, k) => STUB[k].includes(st);
async function onStub(sock, msg, cfg) {
  const jid = msg.key && msg.key.remoteJid;
  const st = msg.messageStubType;
  if (!jid || !String(jid).endsWith('@g.us') || st === undefined || st === null || !updOn(jid)) return;
  const by = msg.key.participantPn || msg.key.participantAlt || msg.key.participant || msg.participant;
  if (msg.key.fromMe || isBotNum(by, cfg)) return;
  const mentions = by ? [by] : [];
  const oleh = by ? ' oleh @' + digits(by) : '';
  const L = [];
  if (stubIs(st, 'icon') && !dupUpd(jid, 'icon')) L.push(`🖼️ Ikon grup diubah${oleh}`);
  else if (stubIs(st, 'link') && !dupUpd(jid, 'link')) L.push(`🔗 Tautan undangan grup direset${oleh}`);
  else if (stubIs(st, 'eph') && !dupUpd(jid, 'ephemeral')) {
    const sec = parseInt((msg.messageStubParameters || [])[0], 10) || 0;
    L.push(`⏳ Pesan sementara: ${ephText(sec)}${oleh}`);
  }
  await sendUpd(sock, jid, L, mentions);
}

// ---------- Perintah ----------
async function guard(c, needGroup = true) {
  if (needGroup && !c.jid.endsWith('@g.us')) {
    await c.reply('Perintah ini hanya bisa dipakai di grup.');
    return null;
  }
  let meta = null;
  if (c.jid.endsWith('@g.us')) {
    try {
      meta = await getMeta(c.sock, c.jid);
    } catch (_) {
      await c.reply('Gagal mengambil data grup, coba lagi.');
      return null;
    }
  }
  if (!c.isOwner && !(meta && isAdminIds(meta, senderIds(c.msg)))) {
    await c.reply('Perintah ini khusus admin grup atau owner.');
    return null;
  }
  return meta || {};
}

function targetOf(msg) {
  const ci = ctxOf(inner(msg.message));
  return (ci.mentionedJid && ci.mentionedJid[0]) || ci.participant || null;
}

const onOff = (v) => (v === 'on' ? true : v === 'off' ? false : null);

const commands = {
  keamanan: async (c) => {
    if (!(await guard(c))) return;
    const p = c.cfg.prefix;
    const g = getG(c.jid);
    const al = c.args.map((s) => s.toLowerCase());
    if (al[0] === 'anti' && al[1] === 'bug') al.splice(0, 2, 'antibug');
    const [f, v] = al;
    if (!f) {
      return c.reply(
        '🛡️ *KEAMANAN GRUP*\n' +
          Object.keys(FEATURES).map((k) => `${isOn(g, k) ? '✅' : '❌'} *${k}* - ${FEATURES[k]}`).join('\n') +
          `\n${g.slow ? '✅' : '❌'} *slowmode* - jeda antar pesan${g.slow ? ` (${g.slow} detik)` : ''}\n\n` +
          `Nyalakan: ${p}keamanan <fitur> on/off\nSemua sekaligus: ${p}keamanan semua on/off\n` +
          `Lainnya: ${p}slowmode <detik|off>, ${p}badword add/del/list <kata>, ${p}kick @orang,\n` +
          `${p}percaya add/del/list (orang yang dikecualikan), ${p}tutupgrup, ${p}bukagrup, ${p}resetlink, ${p}blacklist (owner)\n` +
          'Admin grup dan owner tidak terkena aturan ini. Bot harus jadi admin agar bisa menghapus pesan dan mengeluarkan anggota.'
      );
    }
    const on = onOff(v);
    if (on === null) return c.reply(`Format: ${p}keamanan <fitur> on/off`);
    if (f === 'semua' || f === 'all') {
      for (const k of Object.keys(FEATURES)) if (!on || !OPT_IN.has(k)) setFeature(c.jid, k, on);
      return c.reply(`Semua fitur keamanan ${on ? 'DINYALAKAN' : 'DIMATIKAN'}.` + (on ? `\nCatatan: *nomorasing* tidak ikut (bisa mengeluarkan orang asing yang sah). Nyalakan sendiri: ${p}keamanan nomorasing on` : ''));
    }
    if (!FEATURES[f]) return c.reply('Fitur tidak dikenal. Ketik ' + p + 'keamanan untuk daftarnya.');
    setFeature(c.jid, f, on);
    const extra = f === 'katakasar' && on ? `\n${nDefault(g)} kata bawaan sudah aktif${g.badDefault === 'off' ? ' (SAAT INI dimatikan: ' + p + 'badword bawaan on)' : ''}. Tambah kata sendiri: ${p}badword add <kata>` : '';
    return c.reply(`${f} ${on ? 'dinyalakan' : 'dimatikan'}.${extra}`);
  },

  updgroup: async (c) => {
    if (!(await guard(c))) return;
    const p = c.cfg.prefix;
    const v = (c.args[0] || '').toLowerCase();
    const on = onOff(v);
    if (on === null) {
      return c.reply(
        `📣 *updgroup* - ${FEATURES.updgroup}\nStatus grup ini: ${updOn(c.jid) ? '✅ AKTIF' : '❌ mati'}\nPakai: ${p}updgroup on/off\n` +
          'Perubahan oleh bot sendiri tidak diumumkan. Kalau ini aktif, pemberitahuan owner (notifgrup/notifadmin) untuk grup ini tidak dikirim dua kali.'
      );
    }
    setFeature(c.jid, 'updgroup', on);
    return c.reply(`updgroup ${on ? 'DINYALAKAN: setiap perubahan nama, deskripsi, ikon, tautan, pengaturan, dan admin akan diumumkan di grup ini.' : 'dimatikan.'}`);
  },

  slowmode: async (c) => {
    if (!(await guard(c))) return;
    const a = (c.args[0] || '').toLowerCase();
    if (a === 'off' || a === '0') {
      setG(c.jid, { slow: 0 });
      return c.reply('Slow mode dimatikan.');
    }
    const n = parseInt(a, 10);
    if (!(n >= 1 && n <= 3600)) return c.reply(`Format: ${c.cfg.prefix}slowmode <detik 1-3600|off>`);
    setG(c.jid, { slow: n });
    return c.reply(`Slow mode aktif: satu pesan per ${n} detik untuk non-admin.`);
  },

  badword: async (c) => {
    if (!(await guard(c))) return;
    const p = c.cfg.prefix;
    const [sub, ...rest] = c.args;
    const s = (sub || '').toLowerCase();
    const word = rest.join(' ').toLowerCase().trim();
    const g = getG(c.jid);
    const list = [...(g.badwords || [])];
    const nBase = nDefault(g) - (g.badExclude || []).length;
    if (s === 'list') {
      return c.reply(
        `*Kata terlarang buatan admin:*\n${list.length ? list.map((w) => '- ' + w).join('\n') : '(kosong)'}\n\n` +
          `Daftar bawaan: *${g.badDefault === 'off' ? 'MATI' : g.badDefault === 'ketat' ? 'KETAT' : 'STANDAR'}* (${Math.max(0, nBase)} kata aktif)` +
          `${(g.badExclude || []).length ? `\nDibuang dari bawaan: ${g.badExclude.join(', ')}` : ''}`
      );
    }
    if (s === 'bawaan') {
      const v = word;
      if (v === 'on' || v === 'standar') setG(c.jid, { badDefault: 'standar' });
      else if (v === 'off') setG(c.jid, { badDefault: 'off' });
      else if (v === 'ketat') setG(c.jid, { badDefault: 'ketat' });
      else {
        return c.reply(
          `Daftar bawaan saat ini: *${g.badDefault === 'off' ? 'MATI' : g.badDefault === 'ketat' ? 'KETAT' : 'STANDAR'}*\n` +
            `${p}badword bawaan on   - standar (umpatan & kata vulgar yang jelas kasar)\n` +
            `${p}badword bawaan ketat - standar + hinaan ringan (bodoh, babi, monyet, dll.)\n` +
            `${p}badword bawaan off  - hanya kata buatan admin`
        );
      }
      return c.reply(`Daftar bawaan: *${v === 'off' ? 'MATI' : v === 'ketat' ? 'KETAT' : 'STANDAR'}*. Pastikan fitur nyala: ${p}keamanan katakasar on`);
    }
    if (s === 'buang' || s === 'pulihkan') {
      if (!word) return c.reply(`Format: ${p}badword ${s} <kata>`);
      const ex = new Set(g.badExclude || []);
      for (const w of [word, word.replace(/(.)\1+/g, '$1')]) (s === 'buang' ? ex.add(w) : ex.delete(w));
      setG(c.jid, { badExclude: [...ex] });
      return c.reply(s === 'buang' ? `"${word}" dibuang dari daftar bawaan (tidak lagi dihapus di grup ini).` : `"${word}" dipulihkan ke daftar bawaan.`);
    }
    if ((s !== 'add' && s !== 'del') || !word) {
      return c.reply(`Format:\n${p}badword add/del <kata>\n${p}badword list\n${p}badword bawaan on/ketat/off\n${p}badword buang/pulihkan <kata bawaan>`);
    }
    if (s === 'add') {
      if (!list.includes(word)) list.push(word);
      setG(c.jid, { badwords: list });
      return c.reply(`"${word}" ditambahkan (${list.length} kata buatan admin). Pesan berisi kata ini akan dihapus kalau fitur katakasar menyala.`);
    }
    setG(c.jid, { badwords: list.filter((w) => w !== word) });
    return c.reply(`"${word}" dihapus dari daftar.`);
  },

  kick: async (c) => {
    if (!(await guard(c))) return;
    const t = targetOf(c.msg);
    if (!t) return c.reply(`Format: ${c.cfg.prefix}kick @orang (atau balas pesannya)`);
    if (await protect.isProtected(c.sock, c.jid, t)) return c.reply(protect.MSG);
    try {
      await c.sock.groupParticipantsUpdate(c.jid, [t], 'remove');
      return c.reply('Anggota dikeluarkan.');
    } catch (_) {
      return c.reply('Gagal mengeluarkan. Pastikan bot adalah admin grup.');
    }
  },

  tutupgrup: async (c) => {
    if (!(await guard(c))) return;
    try {
      await c.sock.groupSettingUpdate(c.jid, 'announcement');
      return c.reply('Grup ditutup: hanya admin yang bisa kirim pesan.');
    } catch (_) {
      return c.reply('Gagal. Pastikan bot adalah admin grup.');
    }
  },

  bukagrup: async (c) => {
    if (!(await guard(c))) return;
    try {
      await c.sock.groupSettingUpdate(c.jid, 'not_announcement');
      return c.reply('Grup dibuka: semua anggota bisa kirim pesan.');
    } catch (_) {
      return c.reply('Gagal. Pastikan bot adalah admin grup.');
    }
  },

  resetlink: async (c) => {
    if (!(await guard(c))) return;
    try {
      await c.sock.groupRevokeInvite(c.jid);
      return c.reply('Link undangan grup direset. Link lama tidak berlaku lagi.');
    } catch (_) {
      return c.reply('Gagal. Pastikan bot adalah admin grup.');
    }
  },

  // Daftar orang yang dipercaya di grup ini: tidak terkena aturan keamanan otomatis
  percaya: async (c) => {
    if (!(await guard(c))) return;
    const [sub, ...rest] = c.args;
    const list = [...(getG(c.jid).trusted || [])];
    if (sub === 'list') return c.reply(list.length ? '*Orang yang dipercaya:*\n' + list.map((n) => '- ' + n).join('\n') : 'Daftar kosong.');
    const t = targetOf(c.msg);
    const num = t ? digits(t) : phone(rest.join(''));
    if ((sub !== 'add' && sub !== 'del') || !num || num.length < 6) {
      return c.reply(`Format: ${c.cfg.prefix}percaya add @orang (atau 628xxx), ${c.cfg.prefix}percaya del @orang, ${c.cfg.prefix}percaya list`);
    }
    const next = sub === 'add' ? (list.includes(num) ? list : [...list, num]) : list.filter((n) => n !== num);
    setG(c.jid, { trusted: next });
    return c.reply(sub === 'add' ? `${num} dipercaya: tidak terkena aturan keamanan otomatis di grup ini.` : `${num} dihapus dari daftar dipercaya.`);
  },

  // Daftar nomor terlarang global (khusus owner): otomatis dikeluarkan saat masuk atau kirim pesan
  blacklist: async (c) => {
    if (!c.isOwner) return c.reply('Perintah ini khusus owner.');
    const [sub, ...rest] = c.args;
    const list = [...settings.get('blacklist', [])];
    if (sub === 'list') return c.reply(list.length ? '*Blacklist:*\n' + list.map((n) => '- ' + n).join('\n') : 'Blacklist kosong.');
    const num = phone(rest.join(''));
    if ((sub !== 'add' && sub !== 'del') || num.length < 8) return c.reply(`Format: ${c.cfg.prefix}blacklist add/del 628xxx atau ${c.cfg.prefix}blacklist list`);
    if (sub === 'add' && (await protect.isProtected(c.sock, c.jid, num))) return c.reply(protect.MSG);
    const next = sub === 'add' ? (list.includes(num) ? list : [...list, num]) : list.filter((n) => n !== num);
    settings.set('blacklist', next);
    return c.reply(sub === 'add' ? `${num} masuk blacklist.` : `${num} dihapus dari blacklist.`);
  },
};
// ---------- !amankan: paket perlindungan sekali ketik ----------
const PRESET = {
  ringan: ['antibug', 'virtex', 'judol', 'apk', 'phishing', 'penipuan', 'datapribadi'],
};
PRESET.sedang = [...PRESET.ringan, 'promosi', 'kontak', 'wame', 'saluran', 'emoji', 'flood', 'repeat', 'anggotabaru', 'statustag'];
PRESET.ketat = [...PRESET.sedang, 'link', 'katakasar', 'nsfw', 'mention', 'forward', 'caps', 'long', 'captcha', 'antiraid', 'updgroup'];
const PRESET_NOTE = {
  ringan: 'Hanya yang paling berbahaya (bug, virtex, judol, file apk, phishing, penipuan, data pribadi). Hampir tidak mengganggu obrolan.',
  sedang: 'Ringan + iklan spam, kontak, tautan wa.me/saluran, spam emoji/flood/pesan berulang, batasan anggota baru, spam tag status. Cocok untuk kebanyakan grup.',
  ketat: 'Sedang + antilink (3x = kick), kata kasar, konten dewasa, mention massal, forward, huruf kapital, teks panjang, captcha anggota baru, antiraid, pemberitahuan perubahan grup. Untuk grup yang sering diserbu.',
};
commands.amankan = async (c) => {
  if (!(await guard(c))) return;
  const p = c.cfg.prefix;
  const lv = (c.args[0] || '').toLowerCase();
  if (lv === 'off' || lv === 'mati') {
    for (const k of Object.keys(FEATURES)) if (!OPT_IN.has(k)) setFeature(c.jid, k, false);
    return c.reply('🔓 Semua perlindungan otomatis DIMATIKAN (kecuali nomorasing, bot, sekalilihat yang diatur terpisah lewat ' + p + 'keamanan).');
  }
  if (!PRESET[lv]) {
    const g = getG(c.jid);
    const onN = Object.keys(FEATURES).filter((k) => isOn(g, k)).length;
    return c.reply(
      '🛡️ *AMANKAN GRUP (paket sekali ketik)*\n' +
        ['ringan', 'sedang', 'ketat'].map((k) => `*${p}amankan ${k}* (${PRESET[k].length} fitur)\n${PRESET_NOTE[k]}`).join('\n\n') +
        `\n\n*${p}amankan off* matikan semua.\nSaat ini ${onN} fitur menyala. Detail satu per satu: ${p}keamanan\n` +
        'Paket hanya MENYALAKAN fiturnya (yang sudah nyala dibiarkan). Admin grup, owner, dan orang di !percaya tidak terkena aturan.'
    );
  }
  for (const k of PRESET[lv]) setFeature(c.jid, k, true);
  return c.reply(`🛡️ Paket *${lv.toUpperCase()}* dinyalakan (${PRESET[lv].length} fitur):\n${PRESET[lv].join(', ')}\n\nLihat/ubah satu per satu: ${p}keamanan\nBot harus jadi admin agar bisa menghapus pesan dan mengeluarkan anggota.`);
};
commands.proteksigrup = commands.amankan;

// ---------- !kickasing: keluarkan semua anggota bernomor luar Indonesia ----------
commands.kickasing = async (c) => {
  const meta = await guard(c);
  if (!meta) return;
  const g = getG(c.jid);
  const p = c.cfg.prefix;
  const list = [];
  let unknown = 0;
  for (const m of meta.participants || []) {
    if (m.admin) continue;
    const raw = m.phoneNumber || (String(m.id).endsWith('@lid') ? null : m.id);
    if (!raw) {
      unknown++;
      continue;
    }
    const n = phone(digits(raw));
    if (!n || n.startsWith('62')) continue;
    const ids = [m.id, m.lid, m.phoneNumber].filter(Boolean).map(digits);
    if (isTrusted(g, ids)) continue;
    if (await protect.isProtected(c.sock, c.jid, raw)) continue;
    list.push({ jid: m.id, n });
  }
  if (!list.length) {
    return c.reply('✅ Tidak ada anggota bernomor luar Indonesia (admin, owner, dan orang di !percaya tidak dihitung).' + (unknown ? `\n(${unknown} anggota nomornya disembunyikan WhatsApp sehingga tidak bisa dicek)` : ''));
  }
  if ((c.args[0] || '').toLowerCase() !== 'ya') {
    return c.reply(
      `🌍 *${list.length} anggota bernomor luar Indonesia:*\n` +
        list.slice(0, 40).map((x) => '- +' + x.n).join('\n') +
        (list.length > 40 ? `\n...dan ${list.length - 40} lainnya` : '') +
        `\n\nKeluarkan semuanya: *${p}kickasing ya*\nAman? Masukkan dulu ke daftar dipercaya: ${p}percaya add <nomor>` +
        (unknown ? `\n(${unknown} anggota nomornya disembunyikan WhatsApp, tidak ikut dicek)` : '')
    );
  }
  let ok = 0;
  for (const x of list) {
    try {
      await c.sock.groupParticipantsUpdate(c.jid, [x.jid], 'remove');
      ok++;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 1200));
  }
  return c.reply(ok ? `✅ ${ok} dari ${list.length} anggota luar Indonesia dikeluarkan.` : 'Gagal mengeluarkan. Pastikan bot sudah jadi admin grup.');
};

commands.security = commands.keamanan;
commands.open = commands.bukagrup;
commands.close = commands.tutupgrup;
commands.lockgrup = commands.tutupgrup;
commands.unlockgrup = commands.bukagrup;
commands.badwords = commands.badword;
commands.revoke = commands.resetlink;

// Nama perintah ala menu referensi: !antisticker on/off dst. = !keamanan <fitur> on/off
// (tanpa on/off: tampilkan status fitur itu)
const ANTI_ALIAS = {
  antisticker: 'stiker', antitagall: 'mention', antiluar: 'nomorasing', antiwame: 'wame',
  antilinkchannel: 'saluran', antiviewonce: 'sekalilihat', antibot: 'bot', antikontak: 'kontak',
};
for (const [name, feat] of Object.entries(ANTI_ALIAS)) {
  commands[name] = async (c) => {
    const v = String((c.args && c.args[0]) || '').toLowerCase();
    if (v !== 'on' && v !== 'off') {
      if (!(await guard(c))) return;
      return c.reply(`${name}: ${isOn(getG(c.jid), feat) ? '✅ AKTIF' : '❌ mati'}\n${FEATURES[feat]}\nPakai: ${c.cfg.prefix}${name} on/off`);
    }
    return commands.keamanan({ ...c, args: [feat, v] });
  };
}

// ---------- Pintu masuk dari index.js: true = pesan sudah ditangani, jangan diproses lagi ----------
async function onMessage(sock, msg, cfg) {
  const jid = msg.key.remoteJid || '';
  if (!jid || !msg.message || jid === 'status@broadcast') return false;
  const m = inner(msg.message);
  const text = textOf(m).trim();
  const isOwner = ownerOf(msg, cfg);

  if (text.startsWith(cfg.prefix)) {
    const [name, ...args] = text.slice(cfg.prefix.length).split(/\s+/);
    const fn = commands[name.toLowerCase()];
    if (fn) {
      const reply = (t) => sock.sendMessage(jid, { text: t }, { quoted: msg });
      try {
        await fn({ sock, msg, args, cfg, isOwner, jid, reply });
      } catch (e) {
        console.log('Gagal perintah keamanan:', e.message);
      }
      return true;
    }
  }
  if (!jid.endsWith('@g.us') || msg.key.fromMe || isOwner) return false;
  return enforce(sock, msg, cfg);
}

const groupAntibug = (jid) => !!((getG(jid).sec || {}).antibug);
module.exports = { PRESET, isPenipuan, dataPribadi, FEATURES, OPT_IN, updOn, onGroupsUpdate, onAdminChange, onStub, isPromo, isPhishing, countEmoji, isBadFile, groupAntibug, onMessage, onParticipants, detectBad, badList, isNsfw, warnUser, isVirtex, ownerOf, isAdminIds, getMeta, inner, textOf, ctxOf, phone, digits };
