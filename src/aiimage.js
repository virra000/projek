// Fitur AI untuk foto (khusus premium, penguncian ada di handler.js lewat premium.js):
//   !colorize            warnai foto hitam putih / pudar
//
// Memakai API key yang sama dengan Chat AI di aplikasi (menu titik tiga > Pengaturan Chat AI), dibaca dari ai.json.
// Penyedia yang bisa mengedit gambar: OpenAI, Google Gemini, OpenRouter (atau server lain yang meniru OpenAI
// /images/edits). Claude, Groq, dan DeepSeek tidak bisa mengedit gambar.
// Model gambar berbeda dari model chat, jadi diatur terpisah lewat !setimgmodel (owner); kosong = bawaan di bawah.
const ai = require('./ai');
const media = require('./media');
const settings = require('./settings');

const DEFAULT_MODEL = {
  openai: 'gpt-image-1.5',
  gemini: 'gemini-3.1-flash-image',
  openrouter: 'google/gemini-3.1-flash-image',
};
const MAX_IMG_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 180000;
const COOLDOWN_MS = 20000; // jeda antar permintaan per orang (owner dikecualikan)
const DAILY_LIMIT = 20; // permintaan AI foto per orang per hari (owner dikecualikan), karena memakai kuota API owner

const lastUse = new Map();
const usage = new Map(); // orang -> { day, n }
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];
const today = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

// ---------- Penyedia ----------
function providerOf(c) {
  const u = String(c.baseUrl || '').toLowerCase();
  if (c.format === 'anthropic' || /anthropic\.com|groq\.com|deepseek\.com/.test(u)) return 'none';
  if (/generativelanguage\.googleapis\.com/.test(u)) return 'gemini';
  if (/openrouter\.ai/.test(u)) return 'openrouter';
  return 'openai';
}

function hostOf(c) {
  try {
    return new URL(c.baseUrl).host;
  } catch (_) {
    return c.baseUrl || '(kosong)';
  }
}

const modelFor = (prov) => String(settings.get('imgmodel', '') || '').trim() || DEFAULT_MODEL[prov];

// ---------- HTTP ----------
async function http(url, headers, body, c) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { method: 'POST', headers, body, signal: ctl.signal });
    const raw = await r.text();
    let json = null;
    try {
      json = JSON.parse(raw);
    } catch (_) {}
    return { status: r.status, ok: r.ok, json, raw };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('AI terlalu lama mengerjakan fotonya, coba lagi.');
    throw new Error('Tidak bisa menghubungi server AI: ' + ((e && e.message) || e));
  } finally {
    clearTimeout(timer);
  }
}

function apiError(res, c) {
  const detail =
    (res.json && ((res.json.error && (res.json.error.message || res.json.error)) || res.json.message)) ||
    res.raw ||
    '';
  const d = ai.scrub(typeof detail === 'string' ? detail : JSON.stringify(detail), c.apiKey).slice(0, 220);
  if (res.status === 401 || res.status === 403) return `API key ditolak (HTTP ${res.status}). Minta owner memeriksa key-nya (untuk model gambar OpenAI, akun biasanya harus terverifikasi). ${d}`;
  if (res.status === 404) return `Model gambar tidak ditemukan (HTTP 404). Owner bisa ganti dengan !setimgmodel <nama model>. ${d}`;
  if (res.status === 429) return 'Kuota/batas permintaan API sedang habis, coba lagi nanti.';
  return `AI membalas galat HTTP ${res.status}. ${d}`;
}

function mimeOf(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  return 'image/jpeg';
}
const extOf = (m) => (m === 'image/png' ? 'png' : m === 'image/webp' ? 'webp' : 'jpg');

function multipart(fields, files) {
  const b = '----rb' + Date.now().toString(16) + Math.random().toString(16).slice(2);
  const parts = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  for (const f of files) {
    parts.push(
      Buffer.from(
        `--${b}\r\nContent-Disposition: form-data; name="${f.name}"; filename="${f.filename}"\r\nContent-Type: ${f.mime}\r\n\r\n`
      ),
      f.data,
      Buffer.from('\r\n')
    );
  }
  parts.push(Buffer.from(`--${b}--\r\n`));
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${b}` };
}

function fromDataUrl(u) {
  const m = String(u || '').match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  return m ? { buf: Buffer.from(m[2], 'base64'), mime: m[1].toLowerCase() } : null;
}

// ---------- Mengedit gambar ----------
// images: [Buffer, ...] (gambar pertama = gambar utama). Mengembalikan { buf, mime }.
async function editImage(c, prov, { prompt, images }) {
  const model = modelFor(prov);
  const files = images.map((data) => ({ data, mime: mimeOf(data) }));

  if (prov === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const parts = [{ text: prompt }, ...files.map((f) => ({ inline_data: { mime_type: f.mime, data: f.data.toString('base64') } }))];
    const res = await http(
      url,
      { 'content-type': 'application/json', 'x-goog-api-key': c.apiKey },
      JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }),
      c
    );
    if (!res.ok) throw new Error(apiError(res, c));
    const cand = res.json && res.json.candidates && res.json.candidates[0];
    const ps = (cand && cand.content && cand.content.parts) || [];
    const img = ps.find((p) => (p.inlineData || p.inline_data || {}).data);
    if (img) {
      const d = img.inlineData || img.inline_data;
      return { buf: Buffer.from(d.data, 'base64'), mime: d.mimeType || d.mime_type || 'image/png' };
    }
    const why = (res.json && res.json.promptFeedback && res.json.promptFeedback.blockReason) || (cand && cand.finishReason) || '';
    const txt = ps.map((p) => p.text).filter(Boolean).join(' ').slice(0, 200);
    throw new Error(`AI tidak mengirim gambar${why ? ` (${why})` : ''}. ${ai.scrub(txt, c.apiKey)}`.trim());
  }

  if (prov === 'openrouter') {
    const base = c.baseUrl.replace(/\/chat\/completions$/, '');
    const content = [
      { type: 'text', text: prompt },
      ...files.map((f) => ({ type: 'image_url', image_url: { url: `data:${f.mime};base64,${f.data.toString('base64')}` } })),
    ];
    const res = await http(
      base + '/chat/completions',
      { 'content-type': 'application/json', authorization: 'Bearer ' + c.apiKey },
      JSON.stringify({ model, modalities: ['image', 'text'], messages: [{ role: 'user', content }] }),
      c
    );
    if (!res.ok) throw new Error(apiError(res, c));
    const msg = res.json && res.json.choices && res.json.choices[0] && res.json.choices[0].message;
    const first = msg && msg.images && msg.images[0];
    const out = first && fromDataUrl(first.image_url && first.image_url.url);
    if (out) return out;
    const txt = typeof (msg && msg.content) === 'string' ? msg.content.slice(0, 200) : '';
    throw new Error(`AI tidak mengirim gambar. ${ai.scrub(txt, c.apiKey)}`.trim());
  }

  // openai (atau server yang meniru OpenAI /images/edits)
  const base = c.baseUrl.replace(/\/(chat\/completions|images\/edits)$/, '');
  const fields = { model, prompt, n: '1' };
  const mp = multipart(
    fields,
    files.map((f, i) => ({ name: 'image[]', filename: `img${i}.${extOf(f.mime)}`, mime: f.mime, data: f.data }))
  );
  const res = await http(base + '/images/edits', { 'content-type': mp.type, authorization: 'Bearer ' + c.apiKey }, mp.body, c);
  if (!res.ok) throw new Error(apiError(res, c));
  const d = res.json && res.json.data && res.json.data[0];
  if (d && d.b64_json) return { buf: Buffer.from(d.b64_json, 'base64'), mime: 'image/png' };
  if (d && d.url) {
    const r = await fetch(d.url);
    if (r.ok) return { buf: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') || 'image/png' };
  }
  throw new Error('AI tidak mengirim gambar. Coba lagi.');
}

// ---------- Perintah ----------
// opts: { label, build(args) => { prompt } }
function aiCmd(name, opts) {
  return async ({ sock, msg, args, reply, cfg, isOwner }) => {
    const p = cfg.prefix;
    const jid = msg.key.remoteJid;
    const c = ai.load();

    if (!c.apiKey) {
      return reply(
        isOwner
          ? 'API key belum diisi. Buka aplikasi Bot Roma > menu titik tiga > *Pengaturan Chat AI*, isi API key lalu Simpan.'
          : 'Fitur AI ini belum diatur oleh owner.'
      );
    }
    const prov = providerOf(c);
    if (prov === 'none') {
      return reply(
        `API key di aplikasi saat ini untuk ${hostOf(c)}, dan penyedia itu tidak bisa mengedit foto.\n` +
          (isOwner
            ? 'Ganti di *Pengaturan Chat AI* ke OpenAI, Google Gemini, atau OpenRouter.'
            : 'Minta owner menggantinya ke OpenAI, Google Gemini, atau OpenRouter.')
      );
    }

    // Foto yang dibutuhkan
    const one = media.findImage(msg);
    if (!one) return reply(`Kirim foto dengan keterangan ${p}${name}, atau balas fotonya dengan ${p}${name}.`);
    const targets = [one];

    // Jeda & batas harian (owner dikecualikan)
    const who = digits(msg.key.participant || jid);
    if (!isOwner) {
      const wait = COOLDOWN_MS - (Date.now() - (lastUse.get(who) || 0));
      if (wait > 0) return reply(`Tunggu ${Math.ceil(wait / 1000)} detik sebelum memakai fitur AI foto lagi.`);
      const u = usage.get(who);
      if ((u && u.day === today() ? u.n : 0) >= DAILY_LIMIT) {
        return reply(`Batas ${DAILY_LIMIT} permintaan AI foto per hari sudah tercapai. Coba lagi besok.`);
      }
      lastUse.set(who, Date.now());
    }

    const imgs = [];
    for (const t of targets) {
      let b;
      try {
        b = await media.download(sock, t);
      } catch (_) {
        return reply('Gagal mengunduh foto dari WhatsApp. Coba kirim ulang.');
      }
      if (!b || !b.length) return reply('Foto kosong, coba kirim ulang.');
      if (b.length > MAX_IMG_BYTES) return reply('Foto terlalu besar (maksimal 8 MB).');
      imgs.push(b);
    }

    await reply(`Sebentar, foto lagi diproses AI (${opts.label}). Bisa sampai 1-2 menit...`);
    try {
      await sock.sendPresenceUpdate('composing', jid).catch(() => {});
      const job = opts.build(args);
      const out = await editImage(c, prov, { ...job, images: imgs });
      if (!isOwner) {
        const u = usage.get(who);
        usage.set(who, { day: today(), n: (u && u.day === today() ? u.n : 0) + 1 });
      }
      await sock.sendMessage(jid, { image: out.buf, caption: `Selesai (${opts.label}).` }, { quoted: msg });
    } catch (e) {
      // Gagal: jangan hitung ke batas harian dan beri jeda ulang
      lastUse.delete(who);
      return reply('Gagal: ' + ai.scrub((e && e.message) || e, c.apiKey));
    } finally {
      sock.sendPresenceUpdate('paused', jid).catch(() => {});
    }
  };
}

const commands = {
  colorize: aiCmd('colorize', {
    label: 'diwarnai',
    build: () => ({
      prompt:
        'Colorize this photo. Add natural, realistic and plausible colors (skin tones, clothing, sky, foliage, objects). ' +
        'Keep the composition, faces, expressions, textures, framing and every detail exactly the same; change only the colors. ' +
        'Do not add or remove anything.',
    }),
  }),
};

commands.warnai = commands.colorize;

// Khusus owner (TIDAK dikunci premium): atur model gambar
const ownerCommands = {
  setimgmodel: async ({ args, reply, isOwner, cfg }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const p = cfg.prefix;
    const c = ai.load();
    const prov = providerOf(c);
    const v = args.join(' ').trim();
    if (/^(reset|bawaan|default)$/i.test(v)) {
      settings.set('imgmodel', '');
      return reply(`Model gambar dikembalikan ke bawaan${DEFAULT_MODEL[prov] ? ': ' + DEFAULT_MODEL[prov] : ''}.`);
    }
    if (v) {
      if (/\s/.test(v) || v.length > 80) return reply('Nama model tidak valid (tanpa spasi, maks 80 karakter).');
      settings.set('imgmodel', v);
      return reply(`Model gambar diatur ke: ${v}`);
    }
    return reply(
      `*Model gambar AI* (colorize)\n` +
        `Penyedia di aplikasi: ${hostOf(c)}${prov === 'none' ? ' (tidak bisa mengedit foto)' : ''}\n` +
        `Model sekarang: ${prov === 'none' ? '-' : modelFor(prov)}${settings.get('imgmodel', '') ? ' (diatur owner)' : ' (bawaan)'}\n\n` +
        `Ganti: ${p}setimgmodel <nama model>\nKembali ke bawaan: ${p}setimgmodel reset`
    );
  },
};

module.exports = { commands, ownerCommands };
