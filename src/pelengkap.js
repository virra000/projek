// Perintah pelengkap sehari-hari (murni JavaScript, tanpa layanan luar).
//   patungan      bagi tagihan ramai-ramai (pajak, service, pembulatan)
//   nabung        hitung target tabungan per bulan/minggu
//   kocok         acak urutan sebuah daftar
//   roda          putar roda, pilih satu dari beberapa opsi
//   giliran       acak urutan giliran anggota grup
//   namaunik      variasi nama panggilan/gamertag dari sebuah nama
//   jadwalbelajar susun jadwal belajar seminggu dari daftar mapel
const crypto = require('crypto');

const rnd = (n) => crypto.randomInt(n);
const shuffle = (a) => {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};
const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const num = (s) => {
  if (s === undefined) return NaN;
  const t = String(s).toLowerCase().replace(/rp\.?/g, '').replace(/\s/g, '');
  const m = t.match(/^([\d.,]+)(k|rb|ribu|jt|juta)?$/);
  if (!m) return NaN;
  let v = Number(m[1].replace(/\./g, '').replace(',', '.'));
  if (m[2] === 'k' || m[2] === 'rb' || m[2] === 'ribu') v *= 1000;
  if (m[2] === 'jt' || m[2] === 'juta') v *= 1e6;
  return v;
};
const items = (args) => {
  const raw = args.join(' ');
  const parts = /[,;|\n]/.test(raw) ? raw.split(/[,;|\n]+/) : raw.split(/\s+/);
  return parts.map((x) => x.trim()).filter(Boolean);
};

// ---------- patungan ----------
const patungan = async ({ args, reply, cfg }) => {
  const total = num(args[0]);
  const orang = parseInt(args[1], 10);
  if (!(total > 0) || !(orang >= 2 && orang <= 100)) {
    return reply(`Pakai: ${cfg.prefix}patungan <total> <jumlah orang> [pajak10] [service5] [bulat]\nContoh: ${cfg.prefix}patungan 250rb 5 pajak10 service5 bulat\n(total boleh pakai rb/k/jt; "bulat" = dibulatkan ke atas per 500)`);
  }
  let pajak = 0;
  let service = 0;
  let bulat = false;
  for (const a of args.slice(2)) {
    const t = a.toLowerCase();
    let m;
    if ((m = t.match(/^pajak(\d+(?:[.,]\d+)?)%?$/))) pajak = Number(m[1].replace(',', '.'));
    else if ((m = t.match(/^(?:service|servis)(\d+(?:[.,]\d+)?)%?$/))) service = Number(m[1].replace(',', '.'));
    else if (t === 'bulat') bulat = true;
  }
  const pj = (total * pajak) / 100;
  const sv = (total * service) / 100;
  const semua = total + pj + sv;
  let per = semua / orang;
  if (bulat) per = Math.ceil(per / 500) * 500;
  const kumpul = per * orang;
  return reply(
    `🧾 *PATUNGAN*\nTotal tagihan: ${rp(total)}\n` +
      (pajak ? `Pajak ${pajak}%: ${rp(pj)}\n` : '') +
      (service ? `Service ${service}%: ${rp(sv)}\n` : '') +
      `Total akhir: ${rp(semua)}\n\n👥 ${orang} orang → *${rp(per)} / orang*` +
      (bulat && kumpul - semua > 0.5 ? `\nTerkumpul ${rp(kumpul)} (lebih ${rp(kumpul - semua)} karena dibulatkan)` : '')
  );
};

// ---------- nabung ----------
const nabung = async ({ args, reply, cfg }) => {
  const target = num(args[0]);
  const bulan = parseFloat(String(args[1] || '').replace(',', '.'));
  const sudah = args[2] ? num(args[2]) : 0;
  if (!(target > 0) || !(bulan > 0) || bulan > 600 || !(sudah >= 0)) {
    return reply(`Pakai: ${cfg.prefix}nabung <target> <bulan> [sudah terkumpul]\nContoh: ${cfg.prefix}nabung 5jt 10 500rb`);
  }
  const sisa = Math.max(0, target - sudah);
  const perBulan = sisa / bulan;
  const perMinggu = sisa / (bulan * 4.345);
  const perHari = sisa / (bulan * 30.44);
  return reply(
    `🐷 *TARGET TABUNGAN*\nTarget: ${rp(target)}${sudah ? `\nSudah terkumpul: ${rp(sudah)} (sisa ${rp(sisa)})` : ''}\nWaktu: ${bulan} bulan\n\n` +
      `Per bulan: *${rp(perBulan)}*\nPer minggu: ${rp(perMinggu)}\nPer hari: ${rp(perHari)}`
  );
};

// ---------- kocok & roda ----------
const kocok = async ({ args, reply, cfg }) => {
  const list = items(args);
  if (list.length < 2) return reply(`Pakai: ${cfg.prefix}kocok <daftar dipisah koma>\nContoh: ${cfg.prefix}kocok Ani, Budi, Citra, Dedi`);
  return reply('🔀 *HASIL KOCOKAN*\n' + shuffle(list.slice(0, 60)).map((x, i) => `${i + 1}. ${x}`).join('\n'));
};

const roda = async ({ args, reply, cfg }) => {
  const list = items(args);
  if (list.length < 2) return reply(`Pakai: ${cfg.prefix}roda <opsi dipisah koma>\nContoh: ${cfg.prefix}roda bakso, nasi goreng, mie ayam`);
  const l = list.slice(0, 30);
  const win = l[rnd(l.length)];
  return reply(`🎡 *RODA BERPUTAR...*\n${l.map((x) => (x === win ? `👉 ${x}` : `   ${x}`)).join('\n')}\n\n🎯 Terpilih: *${win}*`);
};

// ---------- giliran (grup) ----------
const giliran = async ({ sock, msg, args, reply }) => {
  const jid = msg.key.remoteJid;
  if (!String(jid).endsWith('@g.us')) return reply('👥 Perintah ini hanya bisa dipakai di dalam grup.');
  let meta;
  try {
    meta = await sock.groupMetadata(jid);
  } catch (e) {
    return reply('Gagal membaca daftar anggota grup, coba lagi.');
  }
  const me = String((sock.user && sock.user.id) || '').split('@')[0].split(':')[0];
  let ids = meta.participants.map((p) => p.id || p.jid).filter((j) => j && String(j).split('@')[0].split(':')[0] !== me);
  const n = parseInt(args[0], 10);
  ids = shuffle(ids);
  if (n >= 1) ids = ids.slice(0, Math.min(n, 50));
  else ids = ids.slice(0, 50);
  const text = '🎲 *URUTAN GILIRAN*\n' + ids.map((j, i) => `${i + 1}. @${String(j).split('@')[0]}`).join('\n');
  return sock.sendMessage(jid, { text, mentions: ids }, { quoted: msg });
};

// ---------- namaunik ----------
const LEET = { a: '4', e: '3', i: '1', o: '0', s: '5', t: '7' };
const SMALLCAP = { a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ' };
const namaunik = async ({ args, reply, cfg }) => {
  const nama = args.join(' ').trim().slice(0, 20);
  if (!nama) return reply(`Pakai: ${cfg.prefix}namaunik <nama>\nContoh: ${cfg.prefix}namaunik Roma`);
  const low = nama.toLowerCase();
  const clean = low.replace(/[^a-z0-9]/g, '') || low;
  const SUF = ['xd', 'ofc', 'gg', 'yt', 'real', 'official', 'ez', 'pro'];
  const PRE = ['im', 'its', 'mr', 'the', 'kak'];
  const out = [
    `Gamer: ${PRE[rnd(PRE.length)]}${clean}${rnd(90) + 10}`,
    `Leet: ${[...clean].map((c) => LEET[c] || c).join('')}`,
    `Estetik: ✧ ${[...nama].join(' ')} ✧`,
    `Kecil: ${[...low].map((c) => SMALLCAP[c] || c).join('')}`,
    `Username: ${clean}_${SUF[rnd(SUF.length)]}`,
    `Terbalik: ${[...nama].reverse().join('')}`,
    `Singkat: ${nama.slice(0, 3)}${rnd(900) + 100}`,
  ];
  return reply('✨ *VARIASI NAMA*\n' + out.join('\n'));
};

// ---------- jadwalbelajar ----------
const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const jadwalbelajar = async ({ args, reply, cfg }) => {
  const raw = args.join(' ');
  const [daftar, opsi] = raw.split('|').map((x) => x.trim());
  const mapel = items([daftar || '']).slice(0, 12);
  if (mapel.length < 1) {
    return reply(`Pakai: ${cfg.prefix}jadwalbelajar <mapel, mapel, ...> | <mulai jam> | <menit per sesi>\nContoh: ${cfg.prefix}jadwalbelajar mtk, ipa, inggris, ips | 19 | 45\n(Minggu otomatis libur)`);
  }
  const bits = (opsi || '').split('|').map((x) => x.trim());
  const [jamS, menitS] = raw.split('|').slice(1).map((x) => x.trim());
  let jam = parseInt(jamS, 10);
  if (!(jam >= 0 && jam <= 22)) jam = 19;
  let menit = parseInt(menitS, 10);
  if (!(menit >= 15 && menit <= 180)) menit = 45;
  void bits;
  const z = (n) => String(n).padStart(2, '0');
  const mulai = jam * 60;
  const lines = [];
  let k = 0;
  for (let h = 0; h < 6; h++) {
    const a = mapel[k++ % mapel.length];
    const b = mapel.length > 1 ? mapel[k++ % mapel.length] : null;
    const sesi = [a, b].filter(Boolean);
    const rows = sesi.map((m, i) => {
      const s = mulai + i * (menit + 10);
      const e = s + menit;
      return `  ${z(Math.floor(s / 60) % 24)}.${z(s % 60)}–${z(Math.floor(e / 60) % 24)}.${z(e % 60)} ${m}`;
    });
    lines.push(`*${HARI[h]}*\n${rows.join('\n')}`);
  }
  lines.push('*Minggu*\n  Libur / ulang materi yang belum paham 😴');
  return reply(`📚 *JADWAL BELAJAR*\n(2 sesi × ${menit} menit, jeda 10 menit)\n\n${lines.join('\n\n')}`);
};

const commands = { patungan, nabung, kocok, roda, giliran, namaunik, jadwalbelajar };

module.exports = { commands, _t: { num, items } };
