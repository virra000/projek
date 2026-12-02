// Pengaturan yang tersimpan di BOT_DATA_DIR/settings.json (tidak hilang saat bot restart).
const fs = require('fs');
const path = require('path');

let file = null;
let data = {};

function init(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {}
  file = path.join(dir, 'settings.json');
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    data = {};
  }
}

function get(key, def) {
  return key in data ? data[key] : def;
}

function set(key, value) {
  data[key] = value;
  if (!file) return;
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  } catch (e) {
    console.log('Gagal simpan pengaturan:', e.message);
  }
}

module.exports = { init, get, set };
