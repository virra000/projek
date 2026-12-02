// Gabungan semua bank soal tebak-tebakan (dipecah beberapa file supaya mudah diedit).
module.exports = Object.assign(
  {},
  require('./tebak-data-1'),
  require('./tebak-data-2'),
  require('./tebak-data-3')
  // Bagian berikutnya: buat src/tebak-data-4.js dst., lalu tambahkan require-nya di sini.
  // Jangan daftarkan file yang belum ada: build (esbuild) gagal kalau file tidak ditemukan.
);
