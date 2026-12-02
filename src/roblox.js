// !cproblox <username> : profil Roblox lengkap (foto avatar, username, display name, ID, tanggal dibuat,
// umur akun, verified, banned, deskripsi, teman/pengikut/mengikuti, grup, badge resmi, riwayat username, game buatan).
// Memakai API publik Roblox (tanpa login / API key).
const { waiting } = require('./react');

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const nf = (n) => Number(n || 0).toLocaleString('id-ID');
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

async function api(url, opts) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, Object.assign({ headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctl.signal }, opts));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

// Bagian tambahan tidak boleh menggagalkan perintah: kalau satu API gagal, barisnya dilewati.
const opt = (p) => p.catch(() => null);

function wib(iso) {
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} WIB`;
}

function age(iso) {
  const from = new Date(iso);
  const now = new Date();
  let y = now.getUTCFullYear() - from.getUTCFullYear();
  let m = now.getUTCMonth() - from.getUTCMonth();
  let d = now.getUTCDate() - from.getUTCDate();
  if (d < 0) {
    m--;
    d += new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
  }
  if (m < 0) {
    y--;
    m += 12;
  }
  const days = Math.floor((now - from) / 86400000);
  return `${y} tahun ${m} bulan ${d} hari (${nf(days)} hari)`;
}

async function image(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

// Outfit + animasi + emote yang sedang dipakai, beserta harga tiap item (Robux). Item gratis / tidak dijual
// dihitung 0; item Limited memakai harga rata-rata jual-beli terbaru (RAP) kalau ada.
const ANIM = {
  Idle: 'Diam', Walk: 'Jalan', Run: 'Lari', Jump: 'Lompat', Fall: 'Jatuh', Climb: 'Panjat',
  Swim: 'Renang', Mood: 'Ekspresi', Death: 'Mati', Pose: 'Pose',
};

async function priceOf(aid, fallbackName) {
  try {
    const d = await api(`https://economy.roblox.com/v2/assets/${aid}/details`);
    let price = typeof d.PriceInRobux === 'number' ? d.PriceInRobux : null;
    let note = '';
    if (price === null && (d.IsLimited || d.IsLimitedUnique)) {
      try {
        const r = await api(`https://economy.roblox.com/v1/assets/${aid}/resale-data`);
        if (r && r.recentAveragePrice) {
          price = r.recentAveragePrice;
          note = ' (RAP)';
        }
      } catch (_) {}
    }
    return { name: d.Name || fallbackName || 'Item ' + aid, price, note };
  } catch (_) {
    return { name: fallbackName || 'Item ' + aid, price: null, note: '', failed: true };
  }
}

async function outfit(id) {
  let av = null;
  try {
    av = await api(`https://avatar.roblox.com/v1/users/${id}/avatar`);
  } catch (_) {}
  let assets = [];
  if (av && Array.isArray(av.assets)) {
    assets = av.assets.map((a) => ({ id: a.id, name: a.name, type: (a.assetType && a.assetType.name) || '' }));
  } else {
    const w = await api(`https://avatar.roblox.com/v1/users/${id}/currently-wearing`);
    assets = (w && Array.isArray(w.assetIds) ? w.assetIds : []).map((x) => ({ id: x, name: '', type: '' }));
  }
  const emotes = av && Array.isArray(av.emotes) ? av.emotes.map((e) => ({ id: e.assetId, name: e.assetName, type: 'Emote' })) : [];
  const all = assets.slice(0, 30).concat(emotes.slice(0, 8));
  const priced = await Promise.all(all.map(async (x) => Object.assign({}, x, await priceOf(x.id, x.name))));
  return {
    avatarType: av && av.playerAvatarType,
    items: priced.filter((x) => x.type !== 'Emote' && !/Animation$/.test(x.type)),
    anims: priced.filter((x) => /Animation$/.test(x.type)),
    emotes: priced.filter((x) => x.type === 'Emote'),
  };
}

async function avatarBuf(id) {
  // Avatar seluruh badan dulu, kalau belum siap pakai foto kepala
  for (const u of [
    `https://thumbnails.roblox.com/v1/users/avatar?userIds=${id}&size=420x420&format=Png&isCircular=false`,
    `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${id}&size=420x420&format=Png&isCircular=false`,
  ]) {
    try {
      const j = await api(u);
      const it = j && j.data && j.data[0];
      if (it && it.state === 'Completed' && it.imageUrl) return await image(it.imageUrl);
    } catch (_) {}
  }
  return null;
}

const commands = {
  cproblox: async ({ sock, msg, args, reply, cfg }) => {
    const name = (args[0] || '').replace(/^@/, '').trim();
    if (!name) return reply(`Format: ${cfg.prefix}cproblox <username roblox>\nContoh: ${cfg.prefix}cproblox Builderman`);
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) return reply('Username Roblox hanya huruf, angka, dan _ (3-20 karakter).');

    return waiting({ sock, msg, reply }, async (reply) => {
      let found;
      try {
        found = await api('https://users.roblox.com/v1/usernames/users', {
          method: 'POST',
          headers: { 'user-agent': UA, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ usernames: [name], excludeBannedUsers: false }),
        });
      } catch (e) {
        return reply('Gagal menghubungi Roblox (' + e.message + '). Coba lagi sebentar.');
      }
      const hit = found && found.data && found.data[0];
      if (!hit) return reply(`Username *${name}* tidak ditemukan di Roblox.`);
      const id = hit.id;

      const [u, friends, followers, following, groups, badges, history, games, avatar, wear] = await Promise.all([
        opt(api(`https://users.roblox.com/v1/users/${id}`)),
        opt(api(`https://friends.roblox.com/v1/users/${id}/friends/count`)),
        opt(api(`https://friends.roblox.com/v1/users/${id}/followers/count`)),
        opt(api(`https://friends.roblox.com/v1/users/${id}/followings/count`)),
        opt(api(`https://groups.roblox.com/v2/users/${id}/groups/roles`)),
        opt(api(`https://accountinformation.roblox.com/v1/users/${id}/roblox-badges`)),
        opt(api(`https://users.roblox.com/v1/users/${id}/username-history?limit=10&sortOrder=Desc`)),
        opt(api(`https://games.roblox.com/v2/users/${id}/games?accessFilter=Public&limit=10&sortOrder=Desc`)),
        avatarBuf(id),
        opt(outfit(id)),
      ]);

      const L = [];
      L.push('🎮 *PROFIL ROBLOX*', '');
      L.push(`👤 Username: *${(u && u.name) || hit.name}*`);
      L.push(`✨ Display name: ${(u && u.displayName) || hit.displayName || '-'}`);
      L.push(`🆔 User ID: ${id}`);
      if (u && u.hasVerifiedBadge !== undefined) L.push(`✅ Verified: ${u.hasVerifiedBadge ? 'Ya' : 'Tidak'}`);
      if (u && u.isBanned !== undefined) L.push(`🚫 Banned: ${u.isBanned ? 'YA' : 'Tidak'}`);
      if (u && u.created) {
        L.push(`📅 Dibuat: ${wib(u.created)}`);
        L.push(`⏳ Umur akun: ${age(u.created)}`);
      }
      L.push('');
      L.push('📊 *Sosial*');
      L.push(`• Teman: ${friends ? nf(friends.count) : '-'}`);
      L.push(`• Pengikut: ${followers ? nf(followers.count) : '-'}`);
      L.push(`• Mengikuti: ${following ? nf(following.count) : '-'}`);

      if (wear && wear.items) {
        const line = (i, label) =>
          `• ${label ? label + ': ' : ''}${i.name} — ${i.price ? nf(i.price) + ' R$' + i.note : i.failed ? 'harga tak terbaca' : 'gratis / tidak dijual'}`;
        const sum = (arr) => arr.reduce((n, i) => n + (i.price || 0), 0);
        const everything = wear.items.concat(wear.anims, wear.emotes);
        L.push('', `👕 *Outfit dipakai* (${wear.items.length} item${wear.avatarType ? ', ' + wear.avatarType : ''})`);
        wear.items.slice(0, 12).forEach((i) => L.push(line(i)));
        if (wear.items.length > 12) L.push(`• ...dan ${wear.items.length - 12} item lain`);
        if (wear.anims.length) {
          L.push('', `🕺 *Animasi avatar* (${wear.anims.length})`);
          wear.anims.forEach((i) => L.push(line(i, ANIM[i.type.replace(/Animation$/, '')] || i.type)));
        }
        if (wear.emotes.length) {
          L.push('', `💃 *Emote* (${wear.emotes.length})`);
          wear.emotes.forEach((i) => L.push(line(i)));
        }
        L.push('', `💰 *Total outfit: ${nf(sum(wear.items))} Robux*`);
        if (wear.anims.length || wear.emotes.length) {
          L.push(`💰 *Total animasi + emote: ${nf(sum(wear.anims) + sum(wear.emotes))} Robux*`);
          L.push(`🧾 *Semuanya: ${nf(sum(everything))} Robux*`);
        }
        const free = everything.filter((i) => !i.price && !i.failed).length;
        L.push(`_Harga katalog saat ini; ${free} item gratis/tidak dijual dihitung 0. Item Limited memakai harga RAP._`);
      }

      const gl = groups && Array.isArray(groups.data) ? groups.data : null;
      if (gl) {
        L.push('', `👥 *Grup* (${nf(gl.length)})`);
        gl.slice(0, 5).forEach((g) => L.push(`• ${g.group.name} — ${g.role.name}`));
        if (gl.length > 5) L.push(`• ...dan ${gl.length - 5} grup lain`);
      }

      const bl = Array.isArray(badges) ? badges : null;
      if (bl && bl.length) L.push('', `🏅 *Badge Roblox* (${bl.length})`, bl.map((b) => b.name).join(', '));

      const hl = history && Array.isArray(history.data) ? history.data : null;
      if (hl && hl.length) L.push('', '📝 *Username sebelumnya*', hl.map((h) => h.name).join(', '));

      const gm = games && Array.isArray(games.data) ? games.data : null;
      if (gm && gm.length) {
        L.push('', `🕹️ *Game buatan* (${gm.length}${gm.length >= 10 ? '+' : ''})`);
        gm.slice(0, 5).forEach((g) => L.push(`• ${g.name}${g.placeVisits ? ` — ${nf(g.placeVisits)} kunjungan` : ''}`));
      }

      let desc = u && String(u.description || '').trim();
      if (desc) {
        if (desc.length > 300) desc = desc.slice(0, 300).replace(/\s+\S*$/, '') + '...';
        L.push('', '📖 *Deskripsi*', desc);
      }
      L.push('', `🔗 https://www.roblox.com/users/${id}/profile`);

      const caption = L.join('\n');
      if (avatar) return sock.sendMessage(msg.key.remoteJid, { image: avatar, caption }, { quoted: msg });
      return reply(caption);
    });
  },
};
commands.robloxprofil = commands.cproblox;
commands.cekroblox = commands.cproblox;

module.exports = { commands };
