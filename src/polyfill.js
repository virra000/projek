// Harus dimuat PALING PERTAMA: Node 18 (nodejs-mobile) belum punya globalThis.crypto bawaan,
// padahal Baileys memakainya (globalThis.crypto.subtle).
const nodeCrypto = require('crypto');
if (!globalThis.crypto || !globalThis.crypto.subtle) {
  Object.defineProperty(globalThis, 'crypto', {
    value: nodeCrypto.webcrypto,
    configurable: true,
    writable: true,
  });
}

// Di Android folder /tmp tidak bisa ditulis (EACCES), padahal Baileys menulis file sementara
// (mis. /tmp/sticker...-enc) setiap kali mengunggah media/stiker. Arahkan folder sementara
// ke dalam folder data bot yang pasti bisa ditulis. Harus dilakukan sebelum Baileys dimuat.
const fs = require('fs');
const os = require('os');
const path = require('path');

function pickTmpDir() {
  const base = process.env.BOT_DATA_DIR || path.join(process.cwd(), 'session');
  const candidates = [path.join(base, 'tmp'), path.join(process.cwd(), 'tmp')];
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch (_) {}
  }
  return null;
}

const tmp = pickTmpDir();
if (tmp) {
  process.env.TMPDIR = tmp;
  process.env.TEMP = tmp;
  process.env.TMP = tmp;
  os.tmpdir = () => tmp;
  // Bersihkan sisa file sementara yang tertinggal (lebih dari 1 jam) agar penyimpanan tidak penuh
  try {
    const now = Date.now();
    for (const f of fs.readdirSync(tmp)) {
      const p = path.join(tmp, f);
      try {
        if (now - fs.statSync(p).mtimeMs > 3600000) fs.unlinkSync(p);
      } catch (_) {}
    }
  } catch (_) {}
}
