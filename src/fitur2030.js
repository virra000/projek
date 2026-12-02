// Tools canggih (murni JavaScript, tanpa layanan luar, aman untuk nodejs-mobile).
//   ilmiah       kalkulator ilmiah (sqrt, sin, log, pangkat, faktorial, dst.) dengan parser aman, tanpa eval
//   jwtdecode    bedah isi token JWT (header, payload, tanggal kedaluwarsa)
//   kekuatanpw   analisis kekuatan password (entropi, perkiraan waktu bobol, saran)
//   unixtime     ubah unix timestamp <-> tanggal WIB
//   subnet       kalkulator subnet IPv4 (CIDR)
//   palet        palet warna harmonis dari satu warna
//   bandingteks  seberapa mirip dua teks (persen)
//   bedahurl     pecah URL jadi bagian-bagiannya
//   cekregex     uji regex: /pola/flag | teks
const MAXLEN = 400;

function targetText(msg, args) {
  const t = args.join(' ').trim();
  if (t) return t;
  const ci = (msg.message && msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo) || {};
  const q = ci.quotedMessage || {};
  return (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || '').trim();
}
const fmt = (n) => Number(n).toLocaleString('id-ID');

// ---------- ilmiah: parser rekursif ----------
const FN = {
  sqrt: Math.sqrt, akar: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, ln: Math.log, log: Math.log10, log2: Math.log2,
  exp: Math.exp, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sind: (x) => Math.sin((x * Math.PI) / 180), cosd: (x) => Math.cos((x * Math.PI) / 180), tand: (x) => Math.tan((x * Math.PI) / 180),
  round: Math.round, floor: Math.floor, ceil: Math.ceil,
  fakt: (n) => {
    if (n < 0 || n > 170 || Math.floor(n) !== n) throw new Error('faktorial hanya untuk bilangan bulat 0-170');
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  },
};
const CONST = { pi: Math.PI, e: Math.E, phi: (1 + Math.sqrt(5)) / 2 };

function evaluate(src) {
  const s = src.toLowerCase().replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '.').replace(/√/g, 'sqrt').replace(/π/g, 'pi');
  let i = 0;
  const ws = () => { while (s[i] === ' ') i++; };
  const peek = () => { ws(); return s[i]; };
  function num() {
    ws();
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(s.slice(i));
    if (m) { i += m[0].length; return parseFloat(m[0]); }
    const w = /^[a-z][a-z0-9]*/.exec(s.slice(i));
    if (w) {
      i += w[0].length;
      if (w[0] in CONST) return CONST[w[0]];
      if (w[0] in FN) {
        if (peek() !== '(') throw new Error(`setelah ${w[0]} harus pakai tanda kurung`);
        i++;
        const v = expr();
        if (peek() !== ')') throw new Error('kurung belum ditutup');
        i++;
        const r = FN[w[0]](v);
        if (!Number.isFinite(r)) throw new Error('hasil tidak terdefinisi');
        return r;
      }
      throw new Error(`"${w[0]}" tidak dikenal`);
    }
    if (peek() === '(') {
      i++;
      const v = expr();
      if (peek() !== ')') throw new Error('kurung belum ditutup');
      i++;
      return v;
    }
    throw new Error('ekspresi tidak valid');
  }
  function unary() {
    if (peek() === '-') { i++; return -unary(); }
    if (peek() === '+') { i++; return unary(); }
    return pow();
  }
  function pow() {
    let b = postfix();
    if (peek() === '^' || (s[i] === '*' && s[i + 1] === '*')) {
      i += s[i] === '^' ? 1 : 2;
      b = Math.pow(b, unary()); // kanan-asosiatif
    }
    return b;
  }
  function postfix() {
    let v = num();
    while (peek() === '!') { i++; v = FN.fakt(v); }
    while (peek() === '%' && !/^%\s*[\d(a-z.]/.test(s.slice(i))) { i++; v /= 100; }
    return v;
  }
  function term() {
    let v = unary();
    for (;;) {
      const c = peek();
      if (c === '*' && s[i + 1] !== '*') { i++; v *= unary(); }
      else if (c === '/') { i++; v /= unary(); }
      else if (c === '%') { i++; v %= unary(); }
      else return v;
    }
  }
  function expr() {
    let v = term();
    for (;;) {
      const c = peek();
      if (c === '+') { i++; v += term(); }
      else if (c === '-') { i++; v -= term(); }
      else return v;
    }
  }
  const r = expr();
  if (i < s.length && peek() !== undefined) throw new Error('ada karakter yang tidak dikenali: ' + s[i]);
  return r;
}

const ilmiah = async ({ msg, args, reply, cfg }) => {
  const t = targetText(msg, args);
  if (!t) {
    return reply(
      `🧮 *Kalkulator ilmiah*\nContoh: ${cfg.prefix}ilmiah sqrt(144)+2^10\n${cfg.prefix}ilmiah sind(30)*100  |  ${cfg.prefix}ilmiah fakt(10)  |  ${cfg.prefix}ilmiah 15% * 200\n\n` +
        `Operator: + - * / ^ % ! ( )\nFungsi: sqrt/akar cbrt abs ln log log2 exp sin cos tan asin acos atan sind cosd tand (derajat) round floor ceil fakt\nKonstanta: pi e phi`
    );
  }
  if (t.length > MAXLEN) return reply('Ekspresinya terlalu panjang.');
  try {
    const r = evaluate(t);
    if (!Number.isFinite(r)) return reply('Hasilnya tidak terdefinisi (mungkin dibagi nol).');
    const out = Math.abs(r) >= 1e15 || (Math.abs(r) < 1e-6 && r !== 0) ? r.toExponential(8) : +r.toPrecision(14);
    return reply(`🧮 ${t}\n= *${typeof out === 'number' ? out.toLocaleString('id-ID', { maximumFractionDigits: 8 }) : out}*`);
  } catch (e) {
    return reply(`❌ ${e.message}`);
  }
};

// ---------- jwtdecode ----------
const wib = (sec) => new Date(sec * 1000 + 7 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' WIB';
const jwtdecode = async ({ msg, args, reply, cfg }) => {
  const t = targetText(msg, args).replace(/^bearer\s+/i, '');
  const p = t.split('.');
  if (p.length < 2) return reply(`Pakai: ${cfg.prefix}jwtdecode <token> (atau balas pesan berisi token)\nHanya membaca isi token, tidak memverifikasi tanda tangan.`);
  try {
    const dec = (x) => JSON.parse(Buffer.from(x.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const h = dec(p[0]);
    const pl = dec(p[1]);
    let extra = '';
    for (const [k, n] of [['iat', 'Dibuat'], ['nbf', 'Berlaku mulai'], ['exp', 'Kedaluwarsa']]) {
      if (typeof pl[k] === 'number') extra += `\n${n}: ${wib(pl[k])}`;
    }
    if (typeof pl.exp === 'number') extra += `\nStatus: ${pl.exp * 1000 < Date.now() ? '⛔ sudah kedaluwarsa' : '✅ masih berlaku'}`;
    return reply(`🔓 *JWT*\n*Header*\n${JSON.stringify(h, null, 2)}\n\n*Payload*\n${JSON.stringify(pl, null, 2)}${extra}\n\n⚠️ Tanda tangan tidak diverifikasi.`);
  } catch (_) {
    return reply('Token tidak valid atau bukan JWT.');
  }
};

// ---------- kekuatanpw ----------
const kekuatanpw = async ({ args, reply, cfg }) => {
  const pw = args.join(' ');
  if (!pw) return reply(`Pakai: ${cfg.prefix}kekuatanpw <password>\n⚠️ Jangan pakai password aslimu di grup. Coba di chat pribadi dengan bot, atau pakai contoh mirip.`);
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/\d/.test(pw)) pool += 10;
  if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
  let bits = pw.length * Math.log2(pool || 1);
  const tips = [];
  if (/^(.)\1+$/.test(pw) || /(.)\1{2,}/.test(pw)) { bits *= 0.7; tips.push('hindari huruf yang sama berulang'); }
  if (/(0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf|zxcv)/i.test(pw)) { bits *= 0.6; tips.push('hindari urutan seperti 1234 / qwerty'); }
  if (/^(password|admin|rahasia|123456|qwerty|bismillah|sayang|indonesia)/i.test(pw)) { bits = Math.min(bits, 20); tips.push('kata umum ini ada di daftar tebakan pertama peretas'); }
  if (pw.length < 12) tips.push('pakai minimal 12 karakter');
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw)) tips.push('campur huruf besar dan kecil');
  if (!/\d/.test(pw)) tips.push('tambahkan angka');
  if (!/[^A-Za-z0-9]/.test(pw)) tips.push('tambahkan simbol');
  const secs = Math.pow(2, bits) / 2 / 1e10; // 10 miliar tebakan/detik
  const human = (x) =>
    x < 1 ? 'kurang dari 1 detik' : x < 60 ? `${Math.round(x)} detik` : x < 3600 ? `${Math.round(x / 60)} menit` : x < 86400 ? `${Math.round(x / 3600)} jam`
      : x < 31557600 ? `${Math.round(x / 86400)} hari` : x < 31557600 * 1e6 ? `${fmt(Math.round(x / 31557600))} tahun` : 'lebih dari sejuta tahun';
  const lvl = bits < 28 ? '🔴 Sangat lemah' : bits < 45 ? '🟠 Lemah' : bits < 60 ? '🟡 Cukup' : bits < 80 ? '🟢 Kuat' : '💪 Sangat kuat';
  return reply(
    `🔐 *Kekuatan password*\nPanjang: ${pw.length} karakter\nEntropi: ±${Math.round(bits)} bit\nNilai: ${lvl}\nPerkiraan dibobol (10 miliar tebakan/detik): ${human(secs)}` +
      (tips.length ? `\n\n💡 Saran:\n` + tips.map((x) => `• ${x}`).join('\n') : '\n\n✨ Sudah bagus!')
  );
};

// ---------- unixtime ----------
const unixtime = async ({ args, reply, cfg }) => {
  const a = args.join(' ').trim();
  const nowS = Math.floor(Date.now() / 1000);
  if (!a || a === 'now' || a === 'sekarang') return reply(`🕒 Sekarang\nUnix: ${nowS}\nWIB: ${wib(nowS)}`);
  if (/^-?\d{9,13}$/.test(a)) {
    const n = a.length >= 13 ? Math.floor(Number(a) / 1000) : Number(a);
    return reply(`🕒 Unix ${a}\nWIB: ${wib(n)}\nUTC: ${new Date(n * 1000).toISOString().replace('T', ' ').slice(0, 19)}`);
  }
  const m = a.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (m) {
    const ms = Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) - 7 * 3600 * 1000; // input dianggap WIB
    if (!Number.isNaN(ms)) return reply(`🕒 ${a} WIB\nUnix: ${Math.floor(ms / 1000)}\nMilidetik: ${ms}`);
  }
  return reply(`Pakai:\n${cfg.prefix}unixtime (sekarang)\n${cfg.prefix}unixtime 1767225600 (angka → tanggal)\n${cfg.prefix}unixtime 01-01-2026 08:00 (tanggal WIB → angka)`);
};

// ---------- subnet ----------
const ip2n = (s) => {
  const p = s.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
  return ((+p[0] << 24) >>> 0) + (+p[1] << 16) + (+p[2] << 8) + +p[3];
};
const n2ip = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const subnet = async ({ args, reply, cfg }) => {
  const m = (args[0] || '').match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
  const ip = m && ip2n(m[1]);
  const c = m && +m[2];
  if (!m || ip === null || c > 32) return reply(`Pakai: ${cfg.prefix}subnet <ip>/<cidr>\nContoh: ${cfg.prefix}subnet 192.168.1.10/24`);
  const mask = c === 0 ? 0 : (0xffffffff << (32 - c)) >>> 0;
  const net = (ip & mask) >>> 0;
  const bc = (net | (~mask >>> 0)) >>> 0;
  const total = Math.pow(2, 32 - c);
  const hosts = c >= 31 ? (c === 32 ? 1 : 2) : total - 2;
  const first = c >= 31 ? net : net + 1;
  const last = c >= 31 ? bc : bc - 1;
  return reply(
    `🌐 *Subnet ${m[1]}/${c}*\nNetmask: ${n2ip(mask)}\nWildcard: ${n2ip(~mask >>> 0)}\nNetwork: ${n2ip(net)}\nBroadcast: ${n2ip(bc)}\nHost pertama: ${n2ip(first)}\nHost terakhir: ${n2ip(last)}\nJumlah host: ${fmt(hosts)}`
  );
};

// ---------- palet ----------
function hexToHsl(hex) {
  const v = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(...v), mn = Math.min(...v), d = mx - mn;
  let h = 0;
  if (d) h = mx === v[0] ? ((v[1] - v[2]) / d) % 6 : mx === v[1] ? (v[2] - v[0]) / d + 2 : (v[0] - v[1]) / d + 4;
  const l = (mx + mn) / 2;
  return [(h * 60 + 360) % 360, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const palet = async ({ args, reply, cfg }) => {
  let h = (args[0] || '').replace('#', '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(h)) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/.test(h)) return reply(`Pakai: ${cfg.prefix}palet <hex>\nContoh: ${cfg.prefix}palet #ff6a00`);
  const [H, S, L] = hexToHsl(h);
  const row = (name, hs) => `${name}: ${hs.map((x) => hslToHex(x, S, L)).join('  ')}`;
  return reply(
    `🎨 *Palet dari #${h.toUpperCase()}*\n${row('Komplementer', [H, H + 180])}\n${row('Analog', [H - 30, H, H + 30])}\n${row('Triadik', [H, H + 120, H + 240])}\n${row('Tetradik', [H, H + 90, H + 180, H + 270])}\n` +
      `Gradasi terang→gelap: ${[0.9, 0.75, 0.6, 0.45, 0.3, 0.15].map((l) => hslToHex(H, S, l)).join('  ')}`
  );
};

// ---------- bandingteks ----------
function lev(a, b) {
  if (a.length > 600 || b.length > 600) return null;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
const bandingteks = async ({ args, reply, cfg }) => {
  const [x, y] = args.join(' ').split('|').map((s) => s.trim());
  if (!x || !y) return reply(`Pakai: ${cfg.prefix}bandingteks teks pertama | teks kedua\nContoh: ${cfg.prefix}bandingteks saya makan nasi | saya makan roti`);
  const d = lev(x.toLowerCase(), y.toLowerCase());
  if (d === null) return reply('Teksnya terlalu panjang (maks 600 karakter per teks).');
  const pct = Math.round((1 - d / Math.max(x.length, y.length)) * 100);
  const wa = new Set(x.toLowerCase().split(/\s+/)), wb = new Set(y.toLowerCase().split(/\s+/));
  const inter = [...wa].filter((w) => wb.has(w)).length;
  const jac = Math.round((inter / new Set([...wa, ...wb]).size) * 100);
  return reply(`🔍 *Kemiripan teks*\nHuruf: *${pct}%* mirip (${d} perubahan huruf)\nKata: ${jac}% sama (${inter} kata kembar)\n${pct >= 90 ? 'Hampir kembar.' : pct >= 60 ? 'Cukup mirip.' : 'Berbeda jauh.'}`);
};

// ---------- bedahurl ----------
const bedahurl = async ({ msg, args, reply, cfg }) => {
  let t = targetText(msg, args).split(/\s+/)[0];
  if (!t) return reply(`Pakai: ${cfg.prefix}bedahurl <link> (atau balas pesan berisi link)`);
  if (!/^[a-z]+:\/\//i.test(t)) t = 'https://' + t;
  let u;
  try { u = new URL(t); } catch (_) { return reply('Link tidak valid.'); }
  const q = [...u.searchParams].slice(0, 15).map(([k, v]) => `  • ${k} = ${v.length > 60 ? v.slice(0, 60) + '…' : v}`).join('\n');
  return reply(
    `🔗 *Bedah URL*\nProtokol: ${u.protocol.replace(':', '')}\nDomain: ${u.hostname}\nPort: ${u.port || '(bawaan)'}\nPath: ${decodeURIComponent(u.pathname)}\n` +
      (q ? `Parameter:\n${q}\n` : 'Parameter: -\n') + `Fragment: ${u.hash ? u.hash.slice(1) : '-'}` +
      (u.username ? '\n⚠️ Link ini memuat nama pengguna sebelum domain, hati-hati penipuan.' : '') +
      (/^xn--|\.xn--/.test(u.hostname) ? '\n⚠️ Domain memakai karakter mirip (punycode), waspada tiruan.' : '')
  );
};

// ---------- cekregex ----------
const cekregex = async ({ args, reply, cfg }) => {
  const raw = args.join(' ');
  const i = raw.indexOf('|');
  const m = i > 0 && raw.slice(0, i).trim().match(/^\/(.+)\/([gimsu]*)$/);
  if (!m) return reply(`Pakai: ${cfg.prefix}cekregex /pola/flag | teks\nContoh: ${cfg.prefix}cekregex /\\d+/g | harga 1500 dan 2500`);
  const text = raw.slice(i + 1).trim().slice(0, 1000);
  if (m[1].length > 120) return reply('Polanya terlalu panjang.');
  try {
    const flags = m[2].includes('g') ? m[2] : m[2] + 'g';
    new RegExp(m[1], flags); // cek sintaks dulu
    // Dijalankan di vm dengan batas waktu supaya pola berbahaya (backtracking tak berujung) tidak membekukan bot
    const out = require('vm').runInNewContext(
      `(function(){var re=new RegExp(P,F),o=[],x;while((x=re.exec(T))&&o.length<20){o.push([x[0],x.index,x.slice(1)]);if(x[0]==='')re.lastIndex++;}return JSON.stringify(o);})()`,
      { P: m[1], F: flags, T: text },
      { timeout: 300 }
    );
    const list = JSON.parse(out).map((r, n) => `#${n + 1} "${r[0]}" di posisi ${r[1]}${r[2].length ? ' grup: ' + r[2].map((g) => `"${g}"`).join(', ') : ''}`);
    return reply(list.length ? `🧪 *Regex* /${m[1]}/${m[2]}\n${list.length} cocok:\n${list.join('\n')}` : '🧪 Tidak ada yang cocok.');
  } catch (e) {
    return reply(/timed out/i.test(e.message) ? '❌ Regex terlalu berat (waktu habis).' : '❌ Regex tidak valid: ' + e.message);
  }
};

const commands = { ilmiah, jwtdecode, kekuatanpw, unixtime, subnet, palet, bandingteks, bedahurl, cekregex };
module.exports = { commands, evaluate };
