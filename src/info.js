// Info & cek cepat dari Romabot2026: cuaca, gempa, kurs, wikipedia, harga kripto.
// Semuanya memakai layanan publik gratis tanpa API key (Open-Meteo, BMKG, open.er-api.com, Aladhan,
// Wikipedia, CoinGecko), jadi bisa saja berhenti bekerja kalau layanannya berubah atau membatasi akses.
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctl.signal });
    if (r.status === 429) throw new Error('layanan sedang membatasi permintaan, coba lagi sebentar');
    if (!r.ok) throw new Error('layanan membalas HTTP ' + r.status);
    return await r.json();
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('layanan terlalu lama menjawab');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Bungkus perintah supaya galat apa pun jadi pesan yang rapi
const safe = (fn) => async (ctx) => {
  try {
    await fn(ctx);
  } catch (e) {
    await ctx.reply('Gagal: ' + ((e && e.message) || e));
  }
};

// 1234567.891 -> "1.234.568" (ribuan pakai titik, desimal pakai koma)
function fmt(n) {
  const abs = Math.abs(n);
  const d = abs >= 100 ? 0 : abs >= 1 ? 2 : 6;
  const parts = n.toFixed(d).split('.');
  const int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = parts[1] ? parts[1].replace(/0+$/, '') : '';
  return frac ? int + ',' + frac : int;
}

async function geocode(name) {
  const j = await getJson(
    'https://geocoding-api.open-meteo.com/v1/search?count=1&language=id&format=json&name=' + encodeURIComponent(name)
  );
  const r = j && j.results && j.results[0];
  if (!r) throw new Error(`kota "${name}" tidak ditemukan`);
  return r;
}

const placeName = (p) => [p.name, p.admin1, p.country].filter(Boolean).join(', ');

// ---------- Cuaca ----------
const WMO = {
  0: 'Cerah', 1: 'Cerah berawan', 2: 'Berawan sebagian', 3: 'Mendung',
  45: 'Berkabut', 48: 'Berkabut tebal',
  51: 'Gerimis ringan', 53: 'Gerimis', 55: 'Gerimis lebat', 56: 'Gerimis beku', 57: 'Gerimis beku lebat',
  61: 'Hujan ringan', 63: 'Hujan sedang', 65: 'Hujan lebat', 66: 'Hujan beku', 67: 'Hujan beku lebat',
  71: 'Salju ringan', 73: 'Salju', 75: 'Salju lebat', 77: 'Butiran salju',
  80: 'Hujan sesaat ringan', 81: 'Hujan sesaat', 82: 'Hujan sesaat lebat',
  85: 'Salju sesaat', 86: 'Salju sesaat lebat',
  95: 'Badai petir', 96: 'Badai petir dan es', 99: 'Badai petir dan es lebat',
};
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const cuaca = safe(async ({ args, reply, cfg }) => {
  const q = args.join(' ').trim();
  if (!q) return reply(`Format: ${cfg.prefix}cuaca <nama kota>\nContoh: ${cfg.prefix}cuaca depok`);
  const p = await geocode(q);
  const j = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}` +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=3'
  );
  const c = j.current;
  const d = j.daily;
  if (!c || !d) throw new Error('data cuaca tidak tersedia');
  let text =
    `🌤️ *Cuaca ${placeName(p)}*\n\n` +
    `${WMO[c.weather_code] || 'Tidak diketahui'}, ${Math.round(c.temperature_2m)}°C ` +
    `(terasa ${Math.round(c.apparent_temperature)}°C)\n` +
    `Kelembapan: ${c.relative_humidity_2m}%\nAngin: ${Math.round(c.wind_speed_10m)} km/jam\n\n*Prakiraan*\n`;
  for (let i = 0; i < d.time.length; i++) {
    const day = HARI[new Date(d.time[i] + 'T00:00:00Z').getUTCDay()];
    const rain = d.precipitation_probability_max && d.precipitation_probability_max[i];
    text +=
      `${day}: ${WMO[d.weather_code[i]] || '-'}, ${Math.round(d.temperature_2m_min[i])}-${Math.round(d.temperature_2m_max[i])}°C` +
      (rain != null ? `, peluang hujan ${rain}%` : '') +
      '\n';
  }
  return reply(text.trim());
});

// ---------- Gempa terkini (BMKG) ----------
const gempa = safe(async ({ sock, msg, reply }) => {
  const j = await getJson('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json');
  const g = j && j.Infogempa && j.Infogempa.gempa;
  if (!g) throw new Error('data gempa tidak tersedia');
  const caption =
    `🌋 *Gempa Terkini (BMKG)*\n\n` +
    `Waktu: ${g.Tanggal}, ${g.Jam}\n` +
    `Magnitudo: ${g.Magnitude}\nKedalaman: ${g.Kedalaman}\n` +
    `Lokasi: ${g.Wilayah}\nKoordinat: ${g.Lintang}, ${g.Bujur}\n` +
    `Potensi: ${g.Potensi}` +
    (g.Dirasakan ? `\nDirasakan: ${g.Dirasakan}` : '');
  if (g.Shakemap) {
    try {
      const r = await fetch('https://data.bmkg.go.id/DataMKG/TEWS/' + g.Shakemap, { headers: { 'user-agent': UA } });
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        return sock.sendMessage(msg.key.remoteJid, { image: buf, caption }, { quoted: msg });
      }
    } catch (_) {
      // peta gagal diunduh: kirim teksnya saja
    }
  }
  return reply(caption);
});

// ---------- Kurs ----------
const kurs = safe(async ({ args, reply }) => {
  const a = args.slice();
  let amount = 1;
  if (a.length && /^\d+([.,]\d+)?$/.test(a[0])) amount = parseFloat(a.shift().replace(',', '.'));
  const from = (a[0] || 'usd').toUpperCase();
  const to = (a[1] || 'idr').toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    throw new Error('pakai kode mata uang 3 huruf, contoh: kurs 100 usd idr');
  }
  const j = await getJson('https://open.er-api.com/v6/latest/' + from);
  if (!j || j.result !== 'success') throw new Error(`mata uang ${from} tidak dikenal`);
  const rate = j.rates && j.rates[to];
  if (!rate) throw new Error(`mata uang ${to} tidak dikenal`);
  return reply(
    `💱 *Kurs*\n${fmt(amount)} ${from} = *${fmt(amount * rate)} ${to}*\n\n` +
      `1 ${from} = ${fmt(rate)} ${to}\nDiperbarui: ${j.time_last_update_utc || '-'}`
  );
});

// ---------- Wikipedia ----------
const wiki = safe(async ({ sock, msg, args, reply, cfg }) => {
  const q = args.join(' ').trim();
  if (!q) return reply(`Format: ${cfg.prefix}wiki <topik>\nContoh: ${cfg.prefix}wiki candi borobudur`);
  const s = await getJson(
    'https://id.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=' + encodeURIComponent(q)
  );
  const hit = s && s.query && s.query.search && s.query.search[0];
  if (!hit) throw new Error(`tidak ada artikel untuk "${q}"`);
  const sum = await getJson(
    'https://id.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(hit.title.replace(/ /g, '_'))
  );
  let extract = String(sum.extract || '').trim();
  if (!extract) throw new Error('artikel tidak punya ringkasan');
  if (extract.length > 900) extract = extract.slice(0, 900).replace(/\s+\S*$/, '') + '...';
  const link = sum.content_urls && sum.content_urls.desktop && sum.content_urls.desktop.page;
  const text = `📖 *${sum.title || hit.title}*\n\n${extract}` + (link ? `\n\n${link}` : '');
  const img = sum.thumbnail && sum.thumbnail.source;
  if (img) {
    try {
      const r = await fetch(img, { headers: { 'user-agent': UA } });
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        return sock.sendMessage(msg.key.remoteJid, { image: buf, caption: text }, { quoted: msg });
      }
    } catch (_) {
      // gambar gagal diunduh: kirim teksnya saja
    }
  }
  return reply(text);
});

// ---------- Harga kripto (CoinGecko) ----------
const COINS = {
  btc: 'bitcoin', eth: 'ethereum', bnb: 'binancecoin', sol: 'solana', xrp: 'ripple', doge: 'dogecoin',
  ada: 'cardano', usdt: 'tether', trx: 'tron', ton: 'the-open-network', dot: 'polkadot', ltc: 'litecoin',
  shib: 'shiba-inu', avax: 'avalanche-2', link: 'chainlink',
};

const kripto = safe(async ({ args, reply, cfg }) => {
  const q = args.join(' ').trim().toLowerCase();
  if (!q) return reply(`Format: ${cfg.prefix}kripto <koin>\nContoh: ${cfg.prefix}kripto btc`);
  let id = COINS[q];
  if (!id) {
    const s = await getJson('https://api.coingecko.com/api/v3/search?query=' + encodeURIComponent(q));
    const c = s && s.coins && s.coins[0];
    if (!c) throw new Error(`koin "${q}" tidak ditemukan`);
    id = c.id;
  }
  const j = await getJson(
    `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=idr,usd&include_24hr_change=true`
  );
  const v = j && j[id];
  if (!v) throw new Error('harga tidak tersedia');
  const ch = v.usd_24h_change;
  return reply(
    `🪙 *${id}*\n\nUSD: $${fmt(v.usd)}\nIDR: Rp${fmt(v.idr)}` +
      (typeof ch === 'number' ? `\nPerubahan 24 jam: ${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%` : '') +
      '\n\n_Harga hanya perkiraan dan bukan saran investasi._'
  );
});

const commands = { cuaca, gempa, kurs, wiki, kripto };

// Nama lain yang sama fungsinya
commands.weather = cuaca;
commands.wikipedia = wiki;
commands.crypto = kripto;
commands.koin = kripto;

module.exports = { commands };
