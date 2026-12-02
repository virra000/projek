// Chat AI: !ai <pertanyaan>. Bisa dipakai dengan API key AI apa saja.
// Murni JavaScript (memakai fetch bawaan), aman untuk nodejs-mobile.
//
// Konfigurasi dibaca ulang tiap pesan dari BOT_DATA_DIR/ai.json, ditulis oleh aplikasi
// (menu titik tiga > "Pengaturan Chat AI"), jadi langsung berlaku tanpa restart bot.
// API key hanya ada di file itu (di dalam aplikasi), tidak pernah ditulis di repo.
//
//   enabled : true/false
//   format  : "openai" (OpenAI, Gemini, Groq, OpenRouter, DeepSeek, Mistral, dll.) | "anthropic"
//   baseUrl : alamat API, mis. https://api.openai.com/v1
//   apiKey  : kunci API
//   model   : nama model, mis. gpt-4o-mini
//   system  : instruksi/kepribadian bot (boleh kosong)
//   dailyLimit : batas pertanyaan per orang per hari (0 = tanpa batas; owner dikecualikan)
//
// Untuk jalan lokal tanpa APK, bisa juga lewat env: BOT_AI_KEY, BOT_AI_URL, BOT_AI_MODEL, BOT_AI_FORMAT.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  enabled: true,
  format: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  system:
    'Kamu adalah Romabot, asisten di WhatsApp. Jawab dalam bahasa Indonesia kecuali pengguna memakai bahasa lain. ' +
    'Jawab singkat, jelas, dan langsung ke inti. Untuk format, pakai gaya WhatsApp saja (*tebal*, _miring_, daftar dengan tanda -), ' +
    'jangan pakai tabel atau heading markdown.',
  dailyLimit: 30,
};

const COOLDOWN_MS = 8000; // jeda antar pertanyaan per orang (selain jeda umum bot)
const TIMEOUT_MS = 60000;
const MAX_OUT_TOKENS = 700;
const MAX_INPUT_CHARS = 2000;
const HISTORY_MSGS = 8; // 4 putaran tanya-jawab diingat per orang per chat
const HISTORY_TTL_MS = 30 * 60 * 1000;
const CHUNK = 3500; // WhatsApp menolak/memotong teks yang terlalu panjang

let file = null;
const history = new Map(); // "chat|orang" -> { t, msgs: [{role, content}] }
const lastAsk = new Map(); // orang -> waktu
const usage = new Map(); // orang -> { day, n }

function init(dir) {
  file = path.join(dir, 'ai.json');
}

function load() {
  let o = {};
  try {
    o = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {}
  const env = process.env;
  const cfg = { ...DEFAULTS, ...o };
  // Env hanya mengisi yang belum diisi di file (berguna untuk jalan lokal)
  if (!cfg.apiKey && env.BOT_AI_KEY) cfg.apiKey = env.BOT_AI_KEY;
  if (!o.baseUrl && env.BOT_AI_URL) cfg.baseUrl = env.BOT_AI_URL;
  if (!o.model && env.BOT_AI_MODEL) cfg.model = env.BOT_AI_MODEL;
  if (!o.format && env.BOT_AI_FORMAT) cfg.format = env.BOT_AI_FORMAT;
  cfg.apiKey = String(cfg.apiKey || '').trim();
  cfg.baseUrl = String(cfg.baseUrl || '').trim().replace(/\/+$/, '');
  cfg.model = String(cfg.model || '').trim();
  cfg.format = /anthropic|claude/i.test(cfg.format) || /anthropic\.com/i.test(cfg.baseUrl) ? 'anthropic' : 'openai';
  cfg.dailyLimit = Math.max(0, parseInt(cfg.dailyLimit, 10) || 0);
  return cfg;
}

const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

// Hari ini menurut WIB, untuk batas harian
function today() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function quotedText(msg) {
  const m = msg.message || {};
  const ci =
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo) ||
    (m.imageMessage && m.imageMessage.contextInfo) ||
    (m.videoMessage && m.videoMessage.contextInfo) ||
    {};
  const q = ci.quotedMessage;
  if (!q) return '';
  return (
    q.conversation ||
    (q.extendedTextMessage && q.extendedTextMessage.text) ||
    (q.imageMessage && q.imageMessage.caption) ||
    (q.videoMessage && q.videoMessage.caption) ||
    ''
  );
}

// Buang kunci API dari teks galat supaya tidak pernah ikut terkirim ke chat
function scrub(text, key) {
  let s = String(text || '');
  if (key) s = s.split(key).join('***');
  return s.replace(/(sk-|AIza|gsk_|xai-)[A-Za-z0-9_\-]{8,}/g, '***');
}

async function post(url, headers, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    const raw = await r.text();
    let j = null;
    try {
      j = JSON.parse(raw);
    } catch (_) {}
    return { status: r.status, ok: r.ok, json: j, raw };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('AI terlalu lama menjawab, coba lagi.');
    throw new Error('Tidak bisa menghubungi server AI: ' + ((e && e.message) || e));
  } finally {
    clearTimeout(timer);
  }
}

function apiError(res, cfg) {
  const detail =
    (res.json && ((res.json.error && (res.json.error.message || res.json.error)) || res.json.message)) ||
    res.raw ||
    '';
  const d = scrub(typeof detail === 'string' ? detail : JSON.stringify(detail), cfg.apiKey).slice(0, 200);
  if (res.status === 401 || res.status === 403) return `API key ditolak (HTTP ${res.status}). Minta owner memeriksa key-nya.`;
  if (res.status === 404) return `Alamat API atau nama model salah (HTTP 404). ${d}`;
  if (res.status === 429) return 'Kuota/batas permintaan API sedang habis, coba lagi nanti.';
  return `AI membalas galat HTTP ${res.status}. ${d}`;
}

async function ask(cfg, messages) {
  if (cfg.format === 'anthropic') {
    const base = cfg.baseUrl || 'https://api.anthropic.com';
    const url = /\/messages$/.test(base) ? base : base.replace(/\/v1$/, '') + '/v1/messages';
    const res = await post(
      url,
      { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
      { model: cfg.model, max_tokens: MAX_OUT_TOKENS, system: cfg.system || undefined, messages }
    );
    if (!res.ok) throw new Error(apiError(res, cfg));
    const t = ((res.json && res.json.content) || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    return t.trim();
  }
  const url = /\/chat\/completions$/.test(cfg.baseUrl) ? cfg.baseUrl : cfg.baseUrl + '/chat/completions';
  const msgs = cfg.system ? [{ role: 'system', content: cfg.system }, ...messages] : messages;
  const res = await post(
    url,
    { authorization: 'Bearer ' + cfg.apiKey },
    { model: cfg.model, messages: msgs, max_tokens: MAX_OUT_TOKENS }
  );
  if (!res.ok) throw new Error(apiError(res, cfg));
  const c = res.json && res.json.choices && res.json.choices[0];
  const t = c && c.message && c.message.content;
  return (typeof t === 'string' ? t : '').trim();
}

function split(text) {
  const out = [];
  let rest = text;
  while (rest.length > CHUNK) {
    let cut = rest.lastIndexOf('\n', CHUNK);
    if (cut < CHUNK / 2) cut = rest.lastIndexOf(' ', CHUNK);
    if (cut < CHUNK / 2) cut = CHUNK;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

async function chat({ msg, args, reply, cfg: botCfg, isOwner, sock }) {
  const p = botCfg.prefix;
  const c = load();
  if (!c.enabled) return reply('Fitur Chat AI sedang dimatikan oleh owner.');
  if (!c.apiKey) {
    return reply(
      isOwner
        ? `Chat AI belum diatur. Buka aplikasi Bot Roma > menu titik tiga > *Pengaturan Chat AI*, isi API key lalu Simpan.`
        : 'Chat AI belum diatur oleh owner.'
    );
  }

  const jid = msg.key.remoteJid || '';
  const who = digits(msg.key.participant || jid);
  const hkey = jid + '|' + who;

  if (/^(reset|hapus|clear|baru)$/i.test(args[0] || '') && args.length === 1) {
    history.delete(hkey);
    return reply('Percakapan AI direset. Mulai topik baru dengan ' + p + 'ai <pertanyaan>.');
  }

  let q = args.join(' ').trim();
  const quoted = quotedText(msg).trim();
  if (!q && !quoted) {
    return reply(
      `*Chat AI*\n${p}ai <pertanyaan> - tanya apa saja\n` +
        `Balas (reply) sebuah pesan dengan ${p}ai untuk menanyakan/merangkum pesan itu.\n` +
        `${p}ai reset - mulai percakapan baru`
    );
  }
  if (q.length > MAX_INPUT_CHARS) return reply(`Pertanyaan terlalu panjang (maks ${MAX_INPUT_CHARS} karakter).`);
  if (!q) q = 'Jelaskan atau rangkum pesan ini.';
  const content = quoted ? `Pesan yang dibalas:\n"""\n${quoted.slice(0, MAX_INPUT_CHARS)}\n"""\n\n${q}` : q;

  if (!isOwner) {
    const now = Date.now();
    if (now - (lastAsk.get(who) || 0) < COOLDOWN_MS) {
      return reply(`Tunggu ${Math.ceil((COOLDOWN_MS - (now - lastAsk.get(who))) / 1000)} detik sebelum bertanya lagi.`);
    }
    if (c.dailyLimit) {
      const u = usage.get(who);
      const used = u && u.day === today() ? u.n : 0;
      if (used >= c.dailyLimit) return reply(`Batas ${c.dailyLimit} pertanyaan AI per hari sudah tercapai. Coba lagi besok.`);
    }
    lastAsk.set(who, now);
  }

  const h = history.get(hkey);
  const prev = h && Date.now() - h.t < HISTORY_TTL_MS ? h.msgs : [];
  const messages = [...prev, { role: 'user', content }];

  try {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    const answer = await ask(c, messages);
    if (!answer) return reply('AI tidak memberi jawaban. Coba ulangi dengan kalimat lain.');

    if (!isOwner && c.dailyLimit) {
      const u = usage.get(who);
      usage.set(who, { day: today(), n: (u && u.day === today() ? u.n : 0) + 1 });
    }
    history.set(hkey, { t: Date.now(), msgs: [...messages, { role: 'assistant', content: answer }].slice(-HISTORY_MSGS) });
    if (history.size > 500) history.delete(history.keys().next().value);

    const parts = split(answer);
    await reply(parts[0]);
    for (const extra of parts.slice(1)) await sock.sendMessage(jid, { text: extra });
  } catch (e) {
    return reply('Gagal: ' + scrub((e && e.message) || e, c.apiKey));
  } finally {
    sock.sendPresenceUpdate('paused', jid).catch(() => {});
  }
}

// Khusus owner: cek status tanpa menampilkan key utuh
async function status({ reply, isOwner }) {
  if (!isOwner) return reply('Perintah ini khusus owner.');
  const c = load();
  let host = c.baseUrl;
  try {
    host = new URL(c.baseUrl).host;
  } catch (_) {}
  const key = c.apiKey ? '***' + c.apiKey.slice(-4) : '(belum diisi)';
  return reply(
    `*Status Chat AI*\nAktif: ${c.enabled ? 'ya' : 'tidak'}\nFormat: ${c.format}\nServer: ${host}\nModel: ${c.model}\n` +
      `API key: ${key}\nBatas harian: ${c.dailyLimit || 'tanpa batas'} per orang`
  );
}

// !rangkum [jumlah]: ringkas obrolan terakhir di chat ini (dari pesan yang diterima bot sejak aktif).
async function rangkum({ msg, args, reply, cfg: botCfg, isOwner, sock }) {
  const c = load();
  if (!c.enabled) return reply('Fitur Chat AI sedang dimatikan oleh owner.');
  if (!c.apiKey) return reply('Chat AI belum diatur oleh owner, jadi belum bisa merangkum.');
  const jid = msg.key.remoteJid || '';
  const who = digits(msg.key.participant || jid);

  // Mode 1: balas (reply) sebuah pesan panjang -> rangkum pesan itu
  // Mode 2: !rangkum <link> -> ambil isi halaman web lalu dirangkum
  const quoted = quotedText(msg).trim();
  const url = (args.join(' ').match(/https?:\/\/\S+/i) || [])[0];
  if (quoted || url) {
    if (!isOwner) {
      const now = Date.now();
      if (now - (lastAsk.get(who) || 0) < COOLDOWN_MS) return reply('Tunggu sebentar sebelum meminta rangkuman lagi.');
      lastAsk.set(who, now);
    }
    let src = quoted;
    let title = 'pesan';
    if (url) {
      try {
        src = await pageText(url);
        title = 'halaman';
      } catch (e) {
        return reply('Gagal membuka link: ' + ((e && e.message) || e));
      }
      if (src.length < 200) return reply('Isi halaman terlalu sedikit atau tidak bisa dibaca bot (mungkin butuh login / dibuat dengan JavaScript).');
    }
    if (src.length < 80) return reply('Pesannya terlalu pendek untuk dirangkum.');
    const prompt =
      `Rangkum teks berikut dalam bahasa Indonesia santai, pakai poin-poin pendek (maksimal 8 poin), ` +
      `lalu satu kalimat kesimpulan. Jangan mengarang di luar isi teks.\n\n"""\n${src.slice(0, 12000)}\n"""`;
    try {
      await sock.sendPresenceUpdate('composing', jid).catch(() => {});
      const answer = await ask(c, [{ role: 'user', content: prompt }]);
      if (!answer) return reply('AI tidak memberi jawaban. Coba lagi.');
      const parts = split(`📝 *Rangkuman ${title}*${url ? '\n' + url : ''}\n\n${answer}`);
      await reply(parts[0]);
      for (const extra of parts.slice(1)) await sock.sendMessage(jid, { text: extra });
    } catch (e) {
      return reply('Gagal: ' + scrub((e && e.message) || e, c.apiKey));
    } finally {
      sock.sendPresenceUpdate('paused', jid).catch(() => {});
    }
    return;
  }

  const n = Math.min(300, Math.max(10, parseInt(args[0], 10) || 100));

  const lines = require('./store')
    .all()
    .filter((m) => m.key && m.key.remoteJid === jid && m.message)
    .map((m) => {
      const t = textOfStored(m);
      return t ? `${m.pushName || (m.key.fromMe ? 'Bot' : digits(m.key.participant) || 'Anggota')}: ${t.replace(/\s+/g, ' ').slice(0, 300)}` : null;
    })
    .filter((l) => l && !l.includes(': ' + botCfg.prefix))
    .slice(-n);
  if (lines.length < 5) {
    return reply('Belum cukup obrolan yang tercatat untuk dirangkum. Bot hanya mengingat pesan yang masuk sejak bot aktif.');
  }

  if (!isOwner) {
    const now = Date.now();
    if (now - (lastAsk.get(who) || 0) < COOLDOWN_MS) return reply('Tunggu sebentar sebelum meminta rangkuman lagi.');
    if (c.dailyLimit) {
      const u = usage.get(who);
      const used = u && u.day === today() ? u.n : 0;
      if (used >= c.dailyLimit) return reply(`Batas ${c.dailyLimit} pertanyaan AI per hari sudah tercapai. Coba lagi besok.`);
    }
    lastAsk.set(who, now);
  }

  const prompt =
    `Berikut ${lines.length} pesan terakhir dari sebuah chat WhatsApp. Buat rangkuman singkat dalam bahasa Indonesia santai: ` +
    `topik utama, keputusan atau kesimpulan, dan hal yang perlu ditindaklanjuti (sebut nama orangnya kalau ada). ` +
    `Gunakan poin-poin pendek, maksimal 10 poin. Jangan mengarang di luar isi obrolan.\n\n"""\n${lines.join('\n').slice(0, MAX_INPUT_CHARS * 3)}\n"""`;
  try {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});
    const answer = await ask(c, [{ role: 'user', content: prompt }]);
    if (!answer) return reply('AI tidak memberi jawaban. Coba lagi.');
    if (!isOwner && c.dailyLimit) {
      const u = usage.get(who);
      usage.set(who, { day: today(), n: (u && u.day === today() ? u.n : 0) + 1 });
    }
    const parts = split(`📝 *Rangkuman ${lines.length} pesan terakhir*\n\n${answer}`);
    await reply(parts[0]);
    for (const extra of parts.slice(1)) await sock.sendMessage(jid, { text: extra });
  } catch (e) {
    return reply('Gagal: ' + scrub((e && e.message) || e, c.apiKey));
  } finally {
    sock.sendPresenceUpdate('paused', jid).catch(() => {});
  }
}

// Ambil teks bersih dari sebuah halaman web (tanpa script/style/tag HTML)
async function pageText(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, {
      headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' },
      signal: ctl.signal,
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const html = (await r.text()).slice(0, 800000);
    const body = (html.match(/<article[\s\S]*?<\/article>/i) || [html])[0];
    return body
      .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>|<\/h\d>|<\/li>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .trim();
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('halaman terlalu lama dibuka');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Teks dari satu pesan tersimpan (percakapan / teks panjang / keterangan foto atau video)
function textOfStored(m) {
  const x = m.message || {};
  return (
    x.conversation ||
    (x.extendedTextMessage && x.extendedTextMessage.text) ||
    (x.imageMessage && x.imageMessage.caption) ||
    (x.videoMessage && x.videoMessage.caption) ||
    ''
  );
}

const commands = {
  ai: chat,
  aistatus: status,
  rangkum,
};
commands.summary = rangkum;
commands.recap = rangkum;
commands.ask = chat;
commands.tanya = chat;
commands.gpt = chat;

module.exports = { init, commands, load, scrub, ask, split };
