// Penanda proses lama lewat reaksi emoji di pesan perintah: ⏳ saat berjalan, ✅ saat selesai, ❌ saat gagal.
// (Menggantikan balasan "Sebentar..." / "Sedang mengunduh..." supaya chat tidak penuh.)
async function react(sock, msg, emoji) {
  try {
    await sock.sendMessage(msg.key.remoteJid, { react: { text: emoji, key: msg.key } });
  } catch (_) {
    // reaksi hanya pemanis; gagal mengirimnya tidak boleh menggagalkan perintah
  }
}

// Jalankan fn dengan reaksi ⏳ lalu ✅. Kalau fn membalas lewat `reply` (artinya pesan galat/penolakan)
// atau melempar galat, reaksinya jadi ❌. fn menerima `reply` yang sudah dibungkus.
async function waiting({ sock, msg, reply }, fn) {
  let failed = false;
  const wrapped = (...a) => {
    failed = true;
    return reply(...a);
  };
  await react(sock, msg, '⏳');
  try {
    await fn(wrapped);
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    await react(sock, msg, failed ? '❌' : '✅');
  }
}

module.exports = { react, waiting };
