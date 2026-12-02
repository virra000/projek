// Tambalan protobuf untuk STIKER BERSUARA WhatsApp (fitur beta).
//
// Di WhatsApp, stiker bersuara = StickerMessage biasa yang membawa AudioMessage penuh di field 26
// (Ogg/Opus). Baileys 6.x belum mengenal field itu, jadi:
//   - saat KIRIM: kolom tak dikenal dibuang. Kita tempelkan field 26 sendiri ke hasil encode.
//   - saat TERIMA: kolom tak dikenal dibuang. Kita catat ada field apa saja (untuk !debugpesan).
//
// Semua dilakukan dengan membungkus proto.Message.StickerMessage.encode/decode dan proto.Message.decode,
// jadi tidak perlu mengubah isi node_modules.
const crypto = require('crypto');
const { proto } = require('@whiskeysockets/baileys');

const AUDIO_FIELD = 26; // StickerMessage.audioMessage
const AUDIO_TAG = (AUDIO_FIELD << 3) | 2; // 210

// ---------- Kirim: daftar audio yang harus ditempel ke stiker tertentu ----------
// Kunci = fileEncSha256 stiker (hex). Dipakai karena Baileys membuat ulang objek pesan
// (fromObject) sehingga properti tambahan di objek akan hilang.
const pendingAudio = new Map();
const wrapKeys = new Set(); // stiker yang harus dibungkus field 134 di level atas pesan
let capture = null; // {jid, until} : tangkap pesan masuk yang punya field tak dikenal
const KEEP_MS = 5 * 60 * 1000;

function hex(b) {
  return Buffer.from(b).toString('hex');
}

function attachAudio(stickerMessage, audioMessage, opts) {
  const raw = proto.Message.AudioMessage.encode(proto.Message.AudioMessage.fromObject(audioMessage)).finish();
  const key = hex(stickerMessage.fileEncSha256);
  pendingAudio.set(key, raw);
  if (opts && opts.wrap) wrapKeys.add(key);
  const t = setTimeout(() => {
    pendingAudio.delete(key);
    wrapKeys.delete(key);
  }, KEEP_MS);
  if (t.unref) t.unref();
  return raw.length;
}

// ---------- Terima: baca daftar field tak dikenal ----------
function readVarint(buf, pos) {
  let result = 0;
  let shift = 0;
  while (pos < buf.length) {
    const b = buf[pos++];
    result += (b & 0x7f) * Math.pow(2, shift);
    if (!(b & 0x80)) return [result, pos];
    shift += 7;
    if (shift > 63) break;
  }
  return [null, pos];
}

// Susuri satu pesan protobuf, kembalikan [{field, wire, len}] untuk field yang lolos filter.
function scanFields(buf, start, end, filter) {
  const out = [];
  let pos = start;
  while (pos < end) {
    let tag;
    [tag, pos] = readVarint(buf, pos);
    if (tag === null) break;
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    let len = 0;
    if (wire === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
      len = v === null ? 0 : v;
      if (filter(field)) out.push({ field, wire, value: len });
      continue;
    } else if (wire === 1) {
      len = 8;
    } else if (wire === 5) {
      len = 4;
    } else if (wire === 2) {
      let l;
      [l, pos] = readVarint(buf, pos);
      if (l === null) break;
      len = l;
    } else {
      break;
    }
    if (filter(field)) out.push({ field, wire, len, data: wire === 2 ? buf.subarray(pos, pos + len) : null });
    pos += len;
  }
  return out;
}

function patchDecode(Cls, minField) {
  const orig = Cls.decode;
  if (orig.__soundPatched) return;
  const wrapped = function (reader, length) {
    let unknown = null;
    try {
      let buf = null;
      let pos = 0;
      let end = 0;
      if (reader && reader.buf) {
        // pemanggilan bersarang: protobufjs memberi objek Reader
        buf = reader.buf;
        pos = reader.pos;
        end = length === undefined ? reader.len : reader.pos + length;
      } else if (reader instanceof Uint8Array) {
        // pemanggilan tingkat atas (pesan masuk dari Baileys): yang diberikan Buffer mentah, bukan Reader.
        // Dulu kasus ini dilewati sehingga field 134 (pembungkus stiker bersuara) tidak pernah tercatat.
        buf = reader;
        pos = 0;
        end = length === undefined ? reader.length : Math.min(length, reader.length);
      }
      if (buf) {
        const found = scanFields(buf, pos, end, (f) => f >= minField);
        if (found.length) unknown = found;
      }
    } catch (_) {}
    const obj = orig.call(this, reader, length);
    if (unknown && obj && typeof obj === 'object') {
      Object.defineProperty(obj, '__unk', { value: unknown, enumerable: false, configurable: true });
    }
    return obj;
  };
  wrapped.__soundPatched = true;
  Cls.decode = wrapped;
}

// ---------- Pasang ----------
let installed = false;
function install() {
  if (installed) return true;
  const S = proto && proto.Message && proto.Message.StickerMessage;
  if (!S || typeof S.encode !== 'function') return false;

  const origEncode = S.encode;
  if (!origEncode.__soundPatched) {
    const wrapped = function (m, w) {
      const writer = origEncode.call(this, m, w);
      try {
        if (m && m.fileEncSha256) {
          const raw = pendingAudio.get(hex(m.fileEncSha256));
          if (raw) writer.uint32(AUDIO_TAG).bytes(raw);
        }
      } catch (_) {}
      return writer;
    };
    wrapped.__soundPatched = true;
    S.encode = wrapped;
  }

  // Mode bungkus: Message{134: FutureProof{1: Message{stickerMessage}}}
  const M = proto.Message;
  const origMsgEncode = M.encode;
  if (!origMsgEncode.__soundPatched) {
    const wrappedMsg = function (m, w) {
      try {
        if (m && m.stickerMessage && m.stickerMessage.fileEncSha256 && !m.__wrapping) {
          const key = hex(m.stickerMessage.fileEncSha256);
          if (wrapKeys.has(key)) {
            const inner = Buffer.from(origMsgEncode.call(this, m).finish());
            const wr = origMsgEncode.call(this, {}, w);
            const lenBytes = [];
            let n = inner.length;
            while (n > 127) { lenBytes.push((n & 127) | 128); n = Math.floor(n / 128); }
            lenBytes.push(n);
            const payload = Buffer.concat([Buffer.from([10]), Buffer.from(lenBytes), inner]); // field 1 = Message
            return wr.uint32(134 * 8 + 2).bytes(payload);
          }
        }
      } catch (_) {}
      return origMsgEncode.call(this, m, w);
    };
    wrappedMsg.__soundPatched = true;
    M.encode = wrappedMsg;
  }

  patchDecode(S, 24); // field 24 ke atas di StickerMessage (26 = audio)
  patchDecode(proto.Message, 115); // field level atas yang belum dikenal (134 = pembungkus stiker bersuara)
  installed = true;
  return true;
}

// Uji bolak-balik: stiker palsu + audio palsu -> encode -> cari field 26 di hasilnya.
function selfTest() {
  if (!install()) return { ok: false, why: 'proto.Message.StickerMessage tidak ada' };
  try {
    const enc = crypto.randomBytes(32);
    const sticker = { fileEncSha256: enc, mimetype: 'image/webp', isAnimated: true };
    attachAudio(sticker, { mimetype: 'audio/ogg; codecs=opus', seconds: 1, fileLength: 10 });
    const bytes = proto.Message.encode({ stickerMessage: sticker }).finish();
    const back = proto.Message.decode(bytes);
    const unk = (back.stickerMessage && back.stickerMessage.__unk) || [];
    const f = unk.find((x) => x.field === AUDIO_FIELD);
    pendingAudio.delete(hex(enc));
    return f ? { ok: true, bytes: f.len } : { ok: false, why: 'field 26 tidak muncul di hasil encode' };
  } catch (e) {
    return { ok: false, why: e.message };
  }
}

// Ringkas field tak dikenal untuk ditampilkan di !debugpesan.
function describeUnknown(list) {
  return list
    .map((x) => (x.wire === 0 ? `field ${x.field}: angka ${x.value}` : `field ${x.field}: ${x.len} byte`))
    .join('\n');
}

// Cetak pohon field mentah (untuk melihat struktur stiker bersuara asli).
function dumpTree(buf, depth) {
  depth = depth || 0;
  const lines = [];
  const pad = '  '.repeat(depth);
  let fields;
  try {
    fields = scanFields(buf, 0, buf.length, () => true);
  } catch (_) {
    return [pad + '(tidak terbaca)'];
  }
  for (const f of fields) {
    if (f.wire === 0) lines.push(`${pad}${f.field}: angka ${f.value}`);
    else if (f.wire === 2) {
      let sub = null;
      if (depth < 4 && f.len > 0 && f.len < 100000) {
        const ok = scanFields(f.data, 0, f.data.length, () => true);
        const used = ok.reduce((a, x) => a + 1, 0);
        // dianggap pesan bersarang kalau seluruh isinya terbaca sebagai field yang masuk akal
        if (used > 0 && ok.every((x) => x.field > 0 && x.field < 300)) sub = dumpTree(f.data, depth + 1);
      }
      lines.push(`${pad}${f.field}: ${f.len} byte` + (sub ? ' {' : ''));
      if (sub) lines.push(...sub, pad + '}');
    } else lines.push(`${pad}${f.field}: ${f.wire === 1 ? '8' : '4'} byte`);
  }
  return lines;
}

function setCapture(jid, ms) { capture = jid ? { jid, until: Date.now() + (ms || 300000) } : null; }
function getCapture() { return capture && capture.until > Date.now() ? capture : null; }

module.exports = { scanFields, dumpTree, setCapture, getCapture, install, attachAudio, selfTest, describeUnknown, AUDIO_FIELD };
