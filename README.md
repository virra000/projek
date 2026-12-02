# wabotroma

Bot WhatsApp (Node.js + Baileys) yang dibungkus jadi **APK sendiri bernama Bot Roma**, lengkap dengan update otomatis setiap aplikasi dibuka. Terpisah dari aplikasi WaRescue.

## Cara pakai
1. Pastikan repo ini **public** (supaya aplikasi bisa membaca rilis untuk update otomatis).
2. Buka tab **Actions**, jalankan workflow **Build APK** (atau push perubahan ke `main`). Selesai build, APK ada di tab **Releases** (file `app-debug.apk`).
3. Pasang APK, buka **Bot Roma**, isi nomor bot (628xxx), prefix, dan nomor owner, lalu tekan **Start**.
4. Lihat **KODE PAIRING** di panel log, masukkan di WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon..
5. **Dua layar sambungan**: aplikasi punya *Layar 1* dan *Layar 2* (tab di bawah kolom prefix/owner), satu per nomor WhatsApp. Tiap layar punya kolom nomor, tombol Start/Stop sendiri, status (Tersambung / Menunggu kode pairing / dst.), kode pairing besar, dan log sendiri. Menyalakan atau menghentikan satu layar tidak mengganggu layar lain. Prefix dan owner dipakai bersama; tiap nomor punya sesi login, pengaturan grup, dan data sendiri. **Setelah update aplikasi atau HP restart, kalau salah satu nomor sedang menyala maka kedua nomor yang sudah terisi tersambung lagi otomatis.** Tombol cek update dan reset ada di menu titik tiga.
5. Tekan **Izinkan jalan di latar belakang** agar bot tidak dimatikan Android.

Sesi login disimpan di dalam aplikasi, jadi tidak perlu login ulang. Setelah HP restart atau aplikasi diperbarui, bot menyala lagi sendiri kalau sebelumnya dalam keadaan Start.

## Update otomatis
Tiap kali Bot Roma dibuka, aplikasi mengecek GitHub Releases. Kalau ada build yang lebih baru, APK diunduh dan layar pasang muncul. Android mewajibkan kamu menekan **Pasang** sendiri, aplikasi biasa tidak bisa memasang diam-diam. Pertama kali, izinkan Bot Roma memasang aplikasi saat diminta.

Bot ikut di dalam APK, jadi update aplikasi sekaligus memperbarui bot. Tiap push ke `main` otomatis membuat rilis baru.

## Tanda tangan APK
Update hanya bisa menimpa kalau tanda tangannya sama. Secara bawaan workflow membuat keystore tetap di repo (`keystore/wabotroma.jks`) sekali saja. Karena repo public, lebih aman memakai secret: `WABOTROMA_KEYSTORE_BASE64`, `WABOTROMA_KEYSTORE_PASSWORD`, `WABOTROMA_KEY_ALIAS`, `WABOTROMA_KEY_PASSWORD`.

## Sistem bawaan bot
- **Balasan otomatis berdasarkan kata kunci**: bawaan `halo` dan `p`. Owner bisa menambah dan menghapus lewat chat.
- **Anti-hapus**: pesan yang dihapus pengirim (teks, foto, video, suara, stiker, dokumen) dikirim ulang ke nomor owner. Hanya pesan yang diterima saat bot online (cache 1000 pesan terakhir di memori).
- **Anti-spam**: satu perintah atau balasan otomatis per 3 detik per pengirim (owner dikecualikan).
- **Pengaturan permanen**: disimpan di `settings.json` di folder data bot.
- **Balas pesan sendiri**: kalau nomor bot sama dengan nomor owner, bot tetap membalas pesan yang kamu kirim sendiri (perintah dan balasan otomatis). Atur lewat menu titik tiga di pojok kanan atas aplikasi > **Balas pesan sendiri**:
  - **Aktifkan**: hidup/mati.
  - **Berlaku di**: Semua chat, Grup saja, atau Pribadi saja.
  - **Pengecualian**: Tidak ada, **Kecuali...** (semua chat dibalas selain yang ada di daftar), atau **Hanya untuk...** (hanya chat di daftar yang dibalas).
  - **Daftar**: nomor (`628xxx`) untuk chat pribadi, atau ID grup, dipisah koma. Ketik `!id` di grup untuk melihat ID-nya.
  - Perubahan langsung berlaku tanpa restart bot (disimpan di `selfreply.json` di folder data bot).

## Chat AI

Perintah `!ai <pertanyaan>` (alias `!tanya`, `!ask`) menjawab pakai AI dengan **API key milikmu sendiri**, penyedia bebas:
OpenAI, Google Gemini, Anthropic Claude, Groq, OpenRouter, DeepSeek, atau server lain yang kompatibel dengan OpenAI.

Pengaturan: buka aplikasi **Bot Roma** > menu titik tiga > **Pengaturan Chat AI**.

- **Penyedia AI**: pilih salah satu, alamat API dan model terisi otomatis (tetap bisa diedit kalau namanya berubah).
- **API key**: ditempel di sini, disimpan hanya di dalam aplikasi (`ai.json` di folder data bot), tidak masuk repo.
- **Batas per hari**: jumlah pertanyaan per orang per hari (0 = tanpa batas, owner tidak dibatasi). Ada juga jeda 8 detik antar pertanyaan.
- **Instruksi bot**: kepribadian/aturan jawaban (kosong = bawaan).
- Perubahan langsung berlaku tanpa restart bot. Owner bisa cek dengan `!aistatus` (key hanya tampil 4 huruf terakhir).

Cara pakai: `!ai apa itu inflasi?`, atau balas (reply) sebuah pesan dengan `!ai` untuk menjelaskan/merangkumnya. Bot mengingat 4 putaran terakhir per orang per chat selama 30 menit; `!ai reset` untuk mulai topik baru. Hanya teks (foto belum dibaca).

Jalan lokal tanpa APK: `BOT_AI_KEY=... BOT_AI_URL=... BOT_AI_MODEL=... npm start`.

## Keamanan grup

`!keamanan` (admin/owner) menyalakan perlindungan per grup, semuanya MATI secara bawaan. Bot harus jadi admin grup. Admin grup, owner, dan orang di daftar `!percaya` tidak terkena aturan.
Fitur: link, lokasi, katakasar, flood, repeat, mention, forward, caps, nsfw, long, media, stiker, captcha, serta yang baru:

- `judol`: hapus promosi judi online (slot gacor, togel, dll., termasuk tulisan disamarkan seperti `s1ot g4c0r`).
- `virtex`: hapus teks pembuat crash (karakter tak terlihat, tumpukan tanda gabung, teks tanpa spasi sangat panjang).
- `kontak`: hapus kartu kontak (vCard).
- `antiraid`: kalau 8 anggota baru masuk dalam 1 menit (selain ditambahkan admin), grup otomatis ditutup dan admin diberi tahu; buka lagi dengan `!bukagrup`.
- `apk`: hapus file berbahaya dari non-admin (`.apk`, `.exe`, `.bat`, `.jar`, `.scr`, `.msi`, dll.).
- `phishing`: hapus tautan pemendek (bit.ly, s.id, dll.), domain murahan (`.xyz`, `.top`, `.click`, dll.), link `.apk`, dan scam robux/diamond gratis.
- `promosi`: hapus iklan spam (jasa followers/like, pinjol, kerja online gaji besar, investasi cepat untung).
- `emoji`: hapus pesan dengan 15 emoji atau lebih.
- `updgroup` (juga `!updgroup on/off`): umumkan di grup semua perubahan: nama, deskripsi, ikon, reset tautan undangan, tutup/buka grup, siapa boleh ubah info/tambah anggota, persetujuan masuk, pesan sementara, admin baru/diturunkan. Perubahan oleh bot sendiri tidak diumumkan. Kalau aktif, `notifgrup`/`notifadmin` milik owner untuk grup itu tidak dikirim dobel.
- `nomorasing`: anggota baru bernomor di luar Indonesia (+62) otomatis dikeluarkan. Tidak ikut `!keamanan semua on`; orang yang ditambahkan admin atau ada di `!percaya` aman. Hanya jalan kalau nomor telepon aslinya terbaca (bukan ID `@lid`).

Contoh: `!keamanan judol on`, `!keamanan semua on`, `!percaya add @orang`. Tiga pelanggaran = dikeluarkan.

## Seru terbaru (grupseru5.js)

- `!boss` / `!serang`: bos raksasa muncul, seluruh grup menyerang bersama selama 10 menit (ada critical dan meleset, jeda 6 detik per orang). Bos tumbang = MVP dan peringkat diumumkan, bos kabur kalau waktu habis. HP bos menyesuaikan jumlah anggota.
- `!gantung [stop]`: hangman ramai-ramai, ketik satu huruf atau kata utuh langsung di chat, 7 nyawa.
- `!tebakbendera`: tebak negara dari emoji bendera (XP, bisa `!hint` / `!nyerah`).
- `!kartu [@orang]`: kartu karakter RPG harian (kelas, stat, rank, senjata, skill).
- `!isekai [@orang]`: pindah dunia lain, jadi apa? Berubah tiap hari.

## Seru ramai atau sendiri + Koin Roma (src/grupseru6.js)

Semua game ini bisa dimainkan **ramai-ramai di grup** atau **sendirian** (di chat pribadi, atau di grup tanpa teman). Pemenang dapat **Koin Roma** 🪙 (mata uang khusus di dalam bot, tersimpan lewat `state.json`).
- `!ut` (`!ulartangga`): ular tangga 1-6 pemain. `!ut` buka/ikut lobi, `!ut mulai` mulai, `!ut bot` atau di chat pribadi = lawan Romabot, lalu `!ut` tiap gilirannya (dadu 6 = main lagi, giliran 90 detik tak dijawab = dilewati, 2x berturut-turut = dikeluarkan). `!ut stop` oleh pembuat/owner.
- `!mastermind [3|4|5]`: tebak kode angka rahasia (angka tidak berulang), 🟢 benar posisi, 🟡 benar angka salah posisi. Tebakan diketik langsung di chat, kesempatan dipakai bersama.
- `!simon`: hafalkan urutan warna yang pesannya dihapus bot setelah beberapa detik, lalu ketik ulang (`m b h k u o` atau emojinya). 8 ronde, yang benar duluan dapat poin. Main sendiri: salah = selesai.
- `!akusiapa`: tebak benda/hewan/makanan dari 5 petunjuk yang muncul tiap 20 detik; makin cepat makin besar hadiahnya (50 turun sampai 10).
- Koin: `!harian` (bonus beruntun sampai hari ke-7), `!kerja` (tiap 1 jam), `!dompet [@orang]`, `!kirim @orang <jumlah>`, `!rampok @orang` (45% berhasil, jeda 20 menit, korban dilindungi 10 menit), `!topkoin`, `!toko` dan `!beli <no>` untuk membeli gelar.

## Admin grup tambahan (src/adminplus.js)

Semua per grup dan khusus admin/owner (kecuali yang disebut). Bot harus jadi admin untuk yang mengubah grup. Data (hitungan pesan, jadwal, aturan, filter) tersimpan lewat `state.json`.
- **Keaktifan**: bot menghitung pesan anggota sejak bot ada di grup. `!aktif` (semua boleh) = peringkat teraktif, `!inaktif [hari]` = yang diam N hari, `!kickinaktif [hari]` = keluarkan yang diam (ada daftar konfirmasi dulu lalu ketik ulang dengan `ya`, maksimal 25 orang sekali jalan, ditolak kalau pemantauan belum selama itu; admin, orang di `!percaya`, dan owner tidak pernah ikut), `!statgrup` = ringkasan grup.
- **Jadwal**: `!jadwalgrup tutup 22:00 buka 05:00` (tutup/buka otomatis tiap hari, WIB), `!pengumuman 07:00 [@semua] <teks>` (pengumuman harian, maksimal 5 per grup), `!listpengumuman`, `!hapuspengumuman <no|semua>`.
- **Aturan**: `!setaturan <teks>` (atau balas pesan berisi aturan), `!aturan` (semua boleh), `!hapusaturan`.
- **Filter**: `!filter kata | balasan` = balasan otomatis khusus grup (maks 30, `@user` = menyebut pengirim, jeda 15 detik per kata), `!listfilter`, `!hapusfilter <kata|no|semua>`.
- **Pengaturan grup**: `!pesansementara 24j|7h|90h|off`, `!kunciinfo on/off` (hanya admin boleh ubah nama/ikon/deskripsi), `!approval on/off` (anggota baru perlu disetujui), `!tambahanggota admin|semua`.

## Mute grup & mute bot

Admin grup / owner (bot juga bisa, karena dianggap owner). Bot harus jadi admin grup supaya pesan bisa dihapus.

- `!mute [menit]` (tanpa @orang): seluruh grup dibisukan, semua pesan anggota biasa dihapus selama waktu itu. Tanpa menit = sampai `!unmute`. Admin, owner, dan bot tetap bebas. Maksimal 7 hari. Saat waktu habis bot mengumumkan otomatis.
- `!mute @orang [menit]` (atau balas pesannya): bisukan satu orang. Tanpa menit = sampai `!unmute @orang`.
- `!unmute`: cabut mute grup. `!unmute @orang`: cabut mute satu orang.
- `!mutebot [menit]`: bot didiamkan di grup itu, anggota biasa tidak dilayani (perintah dan balasan otomatis diabaikan; keamanan grup tetap jalan). Admin dan owner tetap dilayani. Tanpa menit = sampai `!unmutebot`.
- `!unmutebot`: bot melayani semua anggota lagi.
- `!listmuted`: status mute grup, status mute bot, dan daftar member yang di-mute.

Beda dengan `!botoff` (khusus owner): `!botoff` mematikan bot total di grup, `!mutebot` bisa dipakai admin dan admin tetap dilayani.

## Perintah
Semua orang: `!ping`, `!menu`, `!owner`, `!daftar`, `!id`, `!stiker`, `!stikeraudio` (atau `!sa`), `!ai`

Khusus owner:
- `!tambah kata kunci | balasan` contoh: `!tambah jam buka | Kami buka jam 08.00-17.00`
- `!hapus kata kunci`
- `!autoreply on|off`
- `!antidelete on|off`
- `!aistatus` (cek pengaturan Chat AI)

Admin grup / owner (di grup, bot perlu jadi admin untuk sebagian): `!welcome`, `!goodbye on|off|set <teks>` (`@user`, `{grup}`), `!antilink`, `!warn`, `!mute`, `!unmute`, `!mutebot`, `!unmutebot`, `!tagall`, `!hidetag`, `!promote @orang`, `!demote @orang`, `!listadmin`, `!linkgrup`, `!setnamagrup <nama>`, `!setdeskripsi <teks>`, `!kick`, `!tutupgrup`, `!bukagrup`, `!keamanan`, `!percaya`. Daftar lengkap: `!adminmenu`.

Tambah perintah baru di `src/handler.js` pada objek `commands`.

## Stiker
- `!stiker`: ubah foto, video, atau GIF jadi stiker. Dua cara pakai: kirim fotonya dengan keterangan `!stiker`, atau balas (reply) foto/video yang sudah ada dengan `!stiker`. Foto jadi stiker diam, video/GIF jadi stiker bergerak.
- `!stiker crop`: sama, tapi gambar memenuhi seluruh stiker (bagian pinggir dipotong). Tanpa `crop`, gambar utuh dan sisanya transparan.
- `!stikeraudio`: stiker bersuara asli WhatsApp (fitur beta). Balas video/GIF dengan `!stikeraudio`, atau kirim foto/video dengan keterangan itu sambil membalas audio/VN. Suara dibuat jadi Ogg/Opus oleh Android (butuh Android 10+) lalu ditempel ke field 26 `StickerMessage` lewat `src/soundpatch.js` (Baileys belum mengenal field ini). Kalau gagal, otomatis dikirim sebagai stiker + audio terpisah. `!stikeraudio cek` untuk diagnosis, `!debugpesan` (balas stiker) menampilkan field tak dikenal.
- `!stikeraudio` / `!sa`: stiker bersuara, maksimal 10 detik (lebih panjang dipotong otomatis), gerakan halus (15 fps, turun hanya jika file terlalu besar). Perintah `!stikersuara` sudah dihapus.

Catatan:
- WhatsApp **tidak mendukung suara di dalam stiker**, jadi stiker bersuara dikirim sebagai dua pesan: stiker + audio.
- Stiker bergerak dibatasi 5 detik pertama dari video (batas WhatsApp 500 KB; kualitas diturunkan otomatis kalau kebesaran). Maksimal file masuk 15 MB.
- Konversi dikerjakan oleh `StickerConverter.kt` (fitur bawaan Android: Bitmap, MediaMetadataRetriever, MediaMuxer), karena sharp/ffmpeg tidak jalan di Node Android. Karena itu fitur ini hanya aktif di APK, tidak saat jalan lokal.

## Struktur
- `src/` kode bot (Baileys), dibundle esbuild jadi `dist/bot.js`
- `app/` aplikasi Android (Kotlin): `MainActivity` (layar), `BotService` (menjalankan Node di proses `:bot`), `UpdateChecker` (update otomatis), `StickerConverter` (pengubah stiker), `cpp/` (jembatan JNI ke nodejs-mobile)
- `.github/workflows/build.yml` membangun bot, APK, dan membuat rilis

## Jalan lokal tanpa APK (opsional)
```
npm install
BOT_NUMBER=628xxx BOT_OWNER=628xxx npm start
```

## Catatan
- Hindari modul native (sharp, canvas, dll): tidak jalan di Node Android.

## Musik

- `!play <judul>` (alias `!lagu`): cari lagu lalu kirim audionya. Sumber dicoba berurutan: TikTok → YouTube (langsung) → YouTube (ytdl-core) → Deezer (pratinjau 30 detik). Kalau semua gagal, bot menampilkan alasan gagal tiap sumber.
- `!lirik <judul>` (alias `!lyrics`): cari lirik lagu lewat lrclib.net.

## Seru-seruan (src/fun.js)
`!cekkhodam [nama/@orang]` (hasil tetap untuk satu orang per hari), `!ship @a @b`, `!rate <apa>`, `!apakah`, `!kapankah`, `!siapa` (pilih anggota grup), `!truth`, `!dare`, `!ttt @lawan` (tic-tac-toe 2 pemain di grup, giliran dijawab angka 1-9, `!ttt stop` untuk berhenti).

## Fitur baru: seru-seruan & berguna (src/grupseru4.js, src/berguna3.js)
- **Seru di grup**: `!wordle` (tebak kata 5 huruf ramai-ramai), `!cerita mulai` + `!lanjut` (cerita sambung), `!benarsalah` (fakta atau hoax, XP), `!ramalan [@orang]`, `!peluk` `!tos` `!colek` `!elus` `!semangati @orang`, `!bj` `!hit` `!stand` (blackjack).
- **Berguna**: `!kas` (buku kas, tersimpan di settings.json; mencatat khusus admin), `!absen mulai/selesai` + `!hadir` `!izin` `!sakit`, `!terbilang`, `!romawi`, `!hari` (hari + weton), `!persen`, `!urut`, `!piket`, `!zona`.
- Semua terdaftar di `src/menu.js` (`!menu` kategori *Seru di Grup* dan *Berguna Sehari-hari*).

## Keamanan, prefix, dan menu
- `!keamanan antibug on/off` (juga `!keamanan anti bug on`): antibug khusus satu grup, dinyalakan admin grup. Pesan "bug" langsung dihapus, pengirim dikeluarkan dan masuk blacklist. Saklar global owner tetap `!antibug on/off`; antibug aktif kalau salah satunya nyala.
- `!setprefix <simbol>`: ganti simbol perintah (maks 3 karakter, tersimpan). `!setprefix reset` untuk kembali ke bawaan. Boleh dipakai owner utama atau bot.
- Semua menu (`!menu`, `!adminmenu`, `!ownermenu`, `!publiccmd`, `!admincmd`, `!ownercmd`, `!groupcmd`) kini menampilkan penjelasan tiap perintah, dikirim bertahap supaya tidak kepanjangan.

## Stiker brat & nama pack
- `!brat <teks>` / `!bratvid <teks>`: stiker teks ala brat (latar hijau, huruf kecil, agak buram). Pilih warna: `!brat hitam teksnya` (daftar: `!brat tema`). Tanpa teks, balas pesan teks dengan `!brat`. Digambar oleh `StickerConverter.kt` (Canvas Android), bukan ffmpeg.
- Semua stiker buatan bot otomatis memakai nama pack **"sticker created by :"** dan author **Romabot** (`src/exif.js`, ubah `PACK_NAME` / `PACK_AUTHOR` di sana).

## Daftar perintah per tingkat akses

- `!publiccmd`: daftar ringkas perintah untuk semua orang.
- `!admincmd`: daftar ringkas perintah admin grup (khusus admin grup/owner).
- `!ownercmd`: daftar ringkas perintah owner (khusus owner).
- `!rvo [nomor]`: buka media sekali lihat. BALAS foto/video/audio sekali lihat dengan `!rvo`, atau ketik `!rvo <nomor>` dari `!rvolist`. Dikirim ulang sebagai media biasa di chat itu. Khusus owner & bot.
- `!rvogrup [nomor]`: sama, tapi dikirim diam-diam ke chat nomor sendiri (Pesan ke diri sendiri) dengan keterangan nama pengirim, no. telepon, nama grup, dan jam kirim (WIB). Tidak ada balasan di grup; kalau gagal, pesan galat dikirim ke chat sendiri. Khusus owner & bot.
- `!rvolist`: daftar media sekali lihat tersimpan. `!rvoauto on/off`: nyalakan/matikan penyimpanan otomatis (bawaan ON). `!rvokirim on/off`: kirim otomatis tiap media sekali lihat yang masuk ke chat nomor bot sendiri (bawaan MATI). Unduhan media memakai cara Romabot (langsung dari objek media), lalu minta kirim ulang ke WhatsApp, lalu cara lama.
- Penyimpanan otomatis: tiap media sekali lihat yang masuk (termasuk yang menumpuk saat bot mati dan baru dikirim WhatsApp saat bot tersambung lagi) langsung diunduh ke `<dataDir>/rvo`, jadi tetap bisa dibuka setelah restart. Batas: 14 hari, 300 entri, 200 MB total, 30 MB per file. Media yang tidak pernah dikirim WhatsApp ke bot (misalnya sudah dibuka di HP utama sebelum bot tersambung lagi) tidak bisa dipulihkan.

Penjelasan lengkap tiap perintah ada di `!menu`, `!adminmenu`, dan `!ownermenu`.

## Hapus pesan (nama baru)

- `!del`: hapus 1 pesan, balas pesannya lalu ketik `!del` (dulu `!di`).
- `!delall @orang`: hapus semua pesan orang itu, bisa juga balas pesannya atau `!delall 628xxx` (dulu `!de`).

## Proteksi global owner (antispam, antivirtex, antibug)

Beda dengan `!keamanan` (diatur per grup), perintah ini khusus owner dan berlaku di **semua grup** sekaligus. Semuanya MATI secara bawaan.

- `!proteksi`: lihat status. `!proteksi on` / `!proteksi off`: nyalakan/matikan ketiganya.
- `!antispam on/off`: pesan terlalu cepat (lebih dari 8 per 10 detik), pesan sama berulang (4x/30 detik), stiker spam, dan teks iklan yang sama di 3 grup berbeda.
- `!antivirtex on/off`: teks pembuat error/crash (karakter tak terlihat, zalgo, deretan tanda gabung Arab/Thai/Devanagari, deretan ﷽, satu huruf diulang ratusan kali). Pesan dihapus dan pengirim **langsung dikeluarkan** (di chat pribadi diblokir).
- `!antibug on/off` (NYALA secara bawaan): pesan "bug" dengan ukuran atau struktur tidak wajar (mention ribuan orang, tombol/daftar/pesanan raksasa, kontak/lokasi/dokumen dengan data janggal, isi bersarang dalam). Pesan dihapus, pengirim **langsung dikeluarkan** dan masuk blacklist, owner diberi tahu. Di chat pribadi pengirim diblokir.
- `!sanksi warn|kick|hapus`: tindakan untuk antispam saja (bawaan `warn`: 3x peringatan lalu dikeluarkan). Antivirtex dan antibug selalu langsung kick.

Owner, co-owner, dan orang di daftar `!percaya` tidak terkena. Admin grup tidak terkena antispam/antivirtex, tetapi terkena antibug. Bot harus jadi admin grup agar bisa menghapus pesan dan mengeluarkan anggota. Salah deteksi: cabut dengan `!blacklist del <nomor>`.

## Pemberitahuan grup (khusus owner)

Hanya owner yang bisa menyalakan/mematikan, admin grup tidak bisa. Bawaan MATI.

- `!notifadmin on/off`: umumkan di grup saat seseorang dijadikan atau diturunkan dari admin (siapa pelakunya ikut disebut). `!notifadmin semua on/off` untuk semua grup.
- `!notifgrup on/off`: umumkan saat nama, deskripsi, buka/tutup grup, atau pengaturan grup diubah. `!notifgrup semua on/off` untuk semua grup.

## Daftar perintah grup

`!groupcmd` (admin grup/owner) menampilkan semua perintah yang berhubungan dengan grup: keamanan, kelola grup, hapus pesan, sambutan, dan (hanya untuk owner) pemberitahuan, proteksi global, serta kontrol grup.

## Owner dan bot kebal

Owner, co-owner, dan bot sendiri tidak bisa dikenai tindakan apa pun: `!kick`, `!warn`, `!mute`, `!demote`, `!ban`, `!blacklist`, `!lidbl`, `!scanbl`, `!delall`, juga tindakan otomatis (peringatan keamanan, captcha, blacklist saat masuk grup, antispam/antivirtex/antibug). Perintah yang menyasar mereka dijawab "Owner dan bot tidak bisa dikenai tindakan ini."

## Mode darurat (lockdown)

- `!lockdown`: bot hanya melayani owner utama. Semua orang lain (co-owner, admin, member) diabaikan di grup maupun chat pribadi. Khusus owner utama. (Dulu `!offa`.)
- `!unlock`: batalkan lockdown, bot kembali normal. (Dulu `!ona`.)

## Menu

Semua menu dibuat dari satu katalog di `src/menu.js`, jadi tampilannya seragam. Tambah perintah baru cukup di katalog itu.

- `!menu`: daftar kategori bernomor. `!menu stiker` atau `!menu 2` membuka satu kategori, `!menu semua` menampilkan semuanya.
- `!adminmenu` dan `!ownermenu`: sama, untuk perintah admin grup dan owner.
- `!publiccmd`, `!admincmd`, `!ownercmd`, `!groupcmd`: daftar ringkas nama perintah (groupcmd = semua yang berhubungan dengan grup).
- `!menutebak`: daftar 34 jenis tebak-tebakan.


## Perintah baru
- `!barcode <teks>` (atau balas pesan teks): gambar barcode Code 128. Semua angka dengan jumlah genap dibuat lebih ringkas (Code C).
- `!pengadilan @orang <tuduhan>` (grup; nama lain `!mahkamah`): sidang lucu-lucuan selama 90 detik. Yang di-@ jadi terdakwa, pembuka sidang jadi jaksa, anggota lain jadi juri, bot jadi Hakim Ketua. Juri memberi suara rahasia dengan `!bersalah` atau `!bebas` (boleh berubah pikiran), semua boleh bicara dengan `!saksi <ucapan>`, `!pengadilan bela` untuk jadi pembela, `!keberatan` (hakim yang menerima/menolak, maks 3x). Palu diketok otomatis setelah 90 detik, atau lebih cepat lewat `!pengadilan putusan` (jaksa/owner); `!pengadilan batal`, `!pengadilan status`. Putusan tergantung persentase suara (minimal 3 suara juri, kalau kurang sidang ditunda) dan berisi hukuman konyol yang hanya hiburan, tidak ada yang benar-benar dikeluarkan atau dibisukan. `!pengadilan rekor` menampilkan arsip grup: papan residivis, warga teladan, dan jaksa terganas (tersimpan di pengaturan, tidak hilang saat bot restart; sidang yang sedang berjalan hilang kalau bot restart).
- `!tomedia` (balas stiker; pengganti `!toimg`): stiker foto jadi PNG, stiker video jadi video MP4 biasa (diputar seperti GIF). Stiker bersuara jadi video MP4 yang suaranya ikut (tidak diputar seperti GIF supaya suaranya terdengar). Nama lain: `!tovid`.
- `!brat` dan `!bratvid`: sekarang bawaannya latar putih dengan teks hitam. Tema lain tetap bisa dipilih (`!brat hijau teksnya`).
- `!setpromosi <link saluran>` (owner): semua balasan bot tampil sebagai pesan "Diteruskan" dari saluran itu (ada tombol *Lihat saluran* dan kartu tautan). Judul dan isi kartu bisa diganti: `!setpromosi <link> | judul | isi`. Selalu aktif (wajib); `!setpromosi off` hanya mengembalikan ke saluran bawaan. Pengaturan terpisah untuk tiap nomor bot.

- `!setpackauthor <pack> - <author>` (owner): nama pack & author semua stiker (`reset` = bawaan). `!dpp` di chat pribadi otomatis mengambil foto lawan bicara.
- `!cproblox <username>` (alias `!cekroblox`, `!robloxprofil`): profil Roblox lengkap (avatar, username, display name, ID, verified, banned, tanggal dibuat + umur akun, teman/pengikut/mengikuti, outfit yang dipakai + total harga Robux, grup, badge Roblox, username lama, game buatan, deskripsi, link profil). Memakai API publik Roblox.
- Game grup: `!ngetik` (lomba ngetik), `!tebakroblox` (kuis Roblox), `!rr` (roulette pilih anggota grup, tidak ada yang dikeluarkan), `!gacharoblox` (gacha item avatar). Ngetik dan tebakroblox memberi XP seperti kuis lain (`!hint`, `!nyerah`).

## Lanjut otomatis setelah putus / restart

Kalau koneksi WhatsApp putus, bot dihentikan, atau HP restart di tengah pekerjaan, bot melanjutkan sendiri begitu tersambung lagi:

- **Perintah yang terputus** (`src/jobs.js`): setiap perintah dicatat ke folder `jobs/` sebelum diproses dan dihapus kalau sudah selesai. Sisa catatan diproses ulang saat tersambung (maks. 2 kali, maks. 15 menit sejak dikirim).
  - Perintah yang belum sempat dimulai: dijalankan.
  - Perintah berat yang aman diulang (`!play`, `!lirik`, `!download`, stiker, efek gambar, `!ai`, `!barcode`): diulang otomatis, pengirim diberi tahu "Melanjutkan permintaanmu".
  - `!siaran` menyimpan kemajuannya sendiri: kalau putus di tengah jalan, lanjut dari grup terakhir (tidak mengulang dari awal, tidak dobel) dan hasil akhirnya tetap dikirim ke owner.
  - Perintah lain yang putus saat berjalan (mis. kick): tidak diulang supaya tidak terkirim dobel; pengirim diminta mengirim ulang.
  - Daftar perintah yang boleh diulang ada di `jobs.setResumable([...])` di `handler.js`.
- **Sistem yang belum selesai** (`src/persist.js`): game (sambung kata, bom, wordle, kuis/tebak-tebakan, tic-tac-toe, blackjack, cerita sambung, tebak angka), absen, poll, giveaway, captcha anggota baru, dan video yang menunggu jawaban "mau jadi audio?" disimpan ke `state.json` tiap 5 detik. Timernya dipasang ulang pakai koneksi baru.
  - Modul baru yang punya status di memori cukup memanggil `persist.register(nama, { dump, load, resume })`.
- Pengingat (`!ingatkan`) dan media sekali lihat sudah tersimpan sejak dulu.

## !play
Lagu dikirim **penuh**. Urutan: YouTube, lalu TikTok (hanya yang durasinya minimal 90 detik). Pratinjau 30 detik Deezer tidak dipakai lagi; kalau semua sumber gagal, bot memberi tahu alasannya.

## Permainan tebak foto & rangkum chat
- `!tebakfoto` (alias `!tebakgambar`): foto diburamkan (pixel), makin jelas pada detik ke-25 dan ke-50, waktu 80 detik, pertama benar menang XP. Setelah selesai foto aslinya dibuka. Soal diambil dari bank foto owner.
- `!tebakpp` (alias `!tebakprofil`): tebak pemilik foto profil salah satu anggota grup (diburamkan), jawab dengan nama yang tampil di WhatsApp. Nama dikenali dari pesan yang lewat, jadi anggota harus pernah ngobrol sejak bot aktif; anggota yang menyembunyikan fotonya dilewati.
- Owner menambah soal: kirim foto dengan keterangan `!soalfoto <jawaban> | <petunjuk>` (atau balas fotonya). `!daftarsoalfoto`, `!hapussoalfoto <no>`. Maks 150 soal, foto disimpan di folder `tebakfoto` di data bot.
- Memakai `!hint` dan `!nyerah` seperti kuis lain. Butuh pengolah gambar Android (hanya jalan di aplikasi Bot Roma).
- `!rangkum [jumlah]`: rangkuman obrolan terakhir di chat itu lewat Chat AI (butuh API key diisi di aplikasi). Hanya pesan yang diterima bot sejak aktif (maks 1000 pesan di memori).

## Fitur tambahan dari Romabot2026.js

Semuanya tanpa API key dan tanpa internet, dan tampil di `!menu` (kategori *Seru & Alat Tambahan*):

- `!pomodoro [menit]` (juga `status` / `stop`): timer fokus. **Tersimpan di folder data bot (`state.json`)**, jadi tetap jalan setelah bot restart atau aplikasi di-update; kalau selesainya terlewat saat bot mati, pengingat dikirim begitu bot tersambung lagi.
- `!konversisuhu <angka> <c|f|k>`, `!pujian [@orang]`, `!pdkt <nama>`, `!roast2 <nama>`, `!goldar <A|B|AB|O>`, `!hitungumur <tgl-bln-thn>`.

Semua data bot (pengaturan, timer, game, catatan, pengingat) ada di `botdata` / `botdata2`, yang tidak dihapus saat update aplikasi. Hanya tombol Reset yang menghapusnya.

## Premium (src/premium.js, src/aiimage.js)

Dua perintah khusus **pengguna premium**: `!colorize` (AI) dan `!stabil` (stabilisasi video, tetap dikerjakan aplikasi). Owner, co-owner, dan bot sendiri selalu boleh. Orang lain yang belum premium mendapat balasan penolakan beserta kontak owner.

Mengelola premium (khusus owner / bot):
- `!premium` sambil membalas pesan orangnya, atau `!premium 628xxx` (0812... juga dikenali), atau `!premium @orang`.
- `!listpremium`: daftar bernomor.
- `!unpremium 1,2,3`: cabut sesuai nomor di `!listpremium` (boleh juga `1-3`, atau balas/tag/nomor telepon). Nomor urut berubah setelah ada yang dicabut, jadi cek daftar lagi.
- Daftar disimpan di `settings.json` (kunci `premium`) bersama nomor telepon dan ID `@lid` orangnya, jadi tidak hilang saat bot restart dan tetap dikenali walau WhatsApp memakai ID acak.

Fitur AI memakai **API key yang sama dengan Chat AI** di aplikasi (menu titik tiga > Pengaturan Chat AI), tanpa pengaturan baru:
- Penyedia yang bisa mengedit foto: OpenAI (`/images/edits`), Google Gemini (native `generateContent`), OpenRouter. Claude, Groq, dan DeepSeek tidak bisa mengedit foto; bot memberi tahu kalau key di aplikasi dari penyedia itu.
- Model gambar berbeda dari model chat. Bawaan: OpenAI `gpt-image-1.5`, Gemini `gemini-3.1-flash-image`, OpenRouter `google/gemini-3.1-flash-image`. Ganti dengan `!setimgmodel <nama model>` (`!setimgmodel reset` untuk bawaan) kalau nama modelnya berubah.
- `!colorize`: kirim fotonya dengan keterangan itu, atau balas fotonya.
- Karena memakai kuota API owner: jeda 20 detik antar permintaan dan batas 20 permintaan per orang per hari (owner dikecualikan). Ubah `COOLDOWN_MS` / `DAILY_LIMIT` di `src/aiimage.js`. Foto maksimal 8 MB.

## Tools foto dan video

Perintah ini dikerjakan aplikasi Android sendiri (tanpa ffmpeg), jadi hanya jalan di aplikasi **Bot Roma**. Kirim foto/video dengan keterangan perintahnya, atau balas medianya.

- **Foto atau video** (video maksimal 30 detik, hasil MP4): `!hd`, `!unblur [1-8]`, `!blur`, `!hitamputih`, `!negatif`, `!sepia`, `!terang`, `!gelap`, `!balik`, `!cermin`, `!putar`, `!kecil`, `!kompres`, `!pixel`, `!crop [rasio]`, `!sketsa`, `!kartun`, `!vignette`, `!duotone`, `!polaroid`, `!glitch`, `!oldphoto`, `!tiltshift`.
- **Foto saja**: `!combo1`, `!combo2`, `!combo3` (HD lalu pertajam berulang).
- **Video saja**: `!stabil` (redam goyangan), `!speed [0.25-8]`, `!slowmo`, `!reverse`, `!boomerang`, `!toaudio`.

Catatan video: frame diambil satu per satu lalu di-encode ulang (15 fps, sisi terpanjang maksimal 720), jadi prosesnya bisa 1-3 menit dan menyita pengolah media nomor itu selama berjalan. `!stabil` meredam goyangan geser (atas-bawah/kiri-kanan), bukan putaran, dan memperbesar gambar sekitar 12% supaya tepi hitam tidak terlihat. Suara ikut tersimpan kecuali di `!speed`, `!slowmo`, `!reverse`, dan `!boomerang`.

## Game seru tambahan (v20)

`!asahotak`, `!caklontong`, `!siapakahaku`, `!susunkata`, `!susunkalimat`, `!susunlirik`, `!tebakgambar`, `!tebaklogo`,
`!tebaklagu`, `!tebaklaguanime`, `!tebaklagukpop`, `!family100`, `!menugame`, dan `!gamemode on/off` (admin grup/owner).
Semuanya offline (teks/emoji). Kode di `src/refgame.js`, bank soal di `src/refgame-data.js` (tambah soal cukup menambah baris).

## Hidup terus (v21)

Bot dijaga tetap tersambung walau aplikasi ditutup/di-swipe, layar mati, atau proses dimatikan sistem:
- `BotService` memegang WakeLock + WifiLock selama bot jalan, `stopWithTask=false`, `START_STICKY`.
- `KeepAlive` + `KeepAliveReceiver`: alarm watchdog tiap 3 menit mengecek runner Node (127.0.0.1:3777) dan menyalakan servis lagi kalau mati.
  Kalau Node berhenti sendiri, bot dinyalakan lagi dalam 5 detik (jeda makin panjang kalau terus gagal, maks 5 menit).
- Setelah HP restart / APK diperbarui, `BootReceiver` menyalakan bot lagi.
- Berhenti HANYA kalau tombol Stop (semua layar) atau Reset konfigurasi ditekan (keduanya mematikan penanda autostart dan membatalkan alarm).
- Saat Start, aplikasi meminta izin "tanpa penghemat baterai" (sekali per buka aplikasi) supaya Android tidak membunuh bot.

## Fitur baru (v22)
- `!cekresi <kurir> <nomor>` lacak paket (JNE, J&T, SiCepat, SPX, AnterAja, dll.). Owner isi API key gratis dari binderbyte.com dengan `!setresikey <key>`. Daftar kode: `!kurir`.
- `!rangkum` sekarang juga bisa: balas pesan panjang dengan `!rangkum`, atau `!rangkum <link artikel>` (butuh API key Chat AI).
- `!fps <1-60>` ubah fps video (suara tetap). `!mulus` = 60 fps.
- `!koreksi`, `!parafrase`, `!jelasin5` olah teks pakai Chat AI.
- `!cekip` info IP.
- `!rvo` tetap khusus owner & akun bot: balas media sekali lihat dengan `!rvo`, langsung dikirim ulang di chat itu.
- `!ssweb`, `!libur`, `!cekdomain`, `!resep` (bahasa Indonesia).
- AI teks: `!koreksi`, `!parafrase`, `!jelasin5`, `!artikata`, `!suratizin`, `!bikincaption`, `!saranbalas`, `!puisi`.
- Menu: kategori baru *📦 Cek & Info Cepat* dan *✍️ AI Teks*; `!rangkum` pindah ke *🤖 Chat AI*.
- `!github`, `!npm`, `!debugpesan` dihapus.
- `!pin <kata kunci> [jumlah]` (premium) cari foto Pinterest. `!pin` sambil membalas pesan tanpa kata kunci tetap menyematkan pesan.
- `!play` sekarang mengirim cuplikan 30 detik dari Deezer (lebih stabil); YouTube/TikTok hanya cadangan.

## Fitur baru (v23): tools & seru-seruan
- **🧮 Tools Hitung & Teks** (tanpa internet): `!statistik`, `!fpbkpk`, `!prima`, `!faktorial`, `!basis`, `!luas`, `!hargajual`, `!bensin`, `!airminum`, `!jamtidur`, `!ipk`, `!warna`, `!hashteks`, `!uuid`, `!rapikanjson`, `!lorem`, `!slug`, `!balikteks`, `!ulangteks`, `!selisihtanggal`, `!tambahhari`, `!anagram`.
- **🗒️ Catatan Pintar** (tersimpan, tidak hilang saat bot restart): `!utang` (buku utang piutang), `!target` (tabungan target + bar progres), `!habit` (pelacak kebiasaan + hitungan beruntun).
- **🏹 Seru Solo & Koin**: `!dnd`, `!namaninja`, `!zodiakcocok`, `!gachahewan`, `!berburu`, `!lemparkoin`, `!slotkoin`, `!hilo`. Yang memakai koin terhubung ke Koin Roma (`!dompet`).
- **🎊 Seru di Grup 2**: `!undian` (undi pemenang acak), `!ultah` (daftar ulang tahun anggota grup).
- **🛠️ Admin Grup Tambahan 2**: `!tagacak`, `!tutupgc`, `!bukagc`.
- Semua perintah baru sudah masuk `!menu` / `!adminmenu`, dan angka "Menu Ini" serta "Total Bot" naik otomatis.


## Owner dinamis (beowner)

Owner utama bisa menambah orang yang **sederajat owner** langsung dari chat, tanpa membuka aplikasi:

- `!beowner 62xxxxxxxxxx`, `!beowner @orang`, atau balas pesan orangnya dengan `!beowner`
- `!unbeowner ...` (cara sama) untuk mengembalikan jadi pengguna biasa
- `!cekowner` untuk melihat daftar owner

Orang tersebut bisa memakai semua perintah owner dan kebal dari tindakan bot (kick, warn, ban, dst.). Hanya owner utama (nomor di aplikasi / akun bot) yang boleh mengangkat dan mencabut. Data di `settings.json` (`coowners`, `coownerGroups`). Nama lama `!tambahowner`, `!hapusowner`, `!ownerbot`, `!unownerbot` tetap bisa dipakai.

## Fitur baru (v24.4)

- **Tools**: `ceknik`, `cekplat`, `zakat`, `bunga`, `persamaan`, `fibonacci`, `kabisat`, `bbi`, `pecahan`, `caesar`, `rot13`, `biner`/`debiner`, `urlenc`/`urldec`, `spasiteks`, `zalgo`
- **Game**: `ranjau` (minesweeper), `2048`, `c4` (Connect 4 berdua), `jembatan` (taruhan koin), `reflex` (grup), `memori` (emoji menghilang)

## Keamanan & seru grup tambahan (v24.5)

- **Keamanan** (admin/owner): `!panic` (tutup grup + nyalakan semua perlindungan, `!panic off` mengembalikan), `!auditgrup` (skor 0-100 + saran), `!jebakan <kata>` (siapa pun non-admin yang mengetiknya dikeluarkan), `!percobaan <menit>` (anggota baru belum boleh kirim link/media/kontak)
- **Keamanan** (semua anggota): `!lapor` (balas pesan; 3 pelapor = pesan dihapus), `!votekick @orang` (admin/owner/bot kebal; atur jumlah suara `!votekick set 5`)
- **Seru grup**: `!spy` (Siapa Mata-matanya, lokasi dikirim lewat chat pribadi bot), `!kabinet`, `!tilang @orang`, `!kursipanas`

## Keamanan & seru grup baru (v24.6)

- **Paket keamanan sekali ketik** (admin/owner): `!amankan ringan` (bug, virtex, judol, apk, phishing, penipuan, data pribadi), `!amankan sedang` (ringan + iklan spam, kontak, wa.me/saluran, emoji/flood/berulang, anggota baru, tag status), `!amankan ketat` (sedang + antilink, kata kasar, dewasa, mention massal, forward, caps, captcha, antiraid, updgroup), `!amankan off`. Tanpa pilihan = penjelasan paket.
- **Fitur baru di `!keamanan <fitur> on/off`**: `penipuan` (minta kode OTP, "mama minta pulsa", undian/hadiah suruh transfer, klaim bansos/saldo gratis, akun "diblokir"), `datapribadi` (hapus pesan berisi NIK/KTP 16 digit atau nomor kartu; nomor HP aman), `anggotabaru` (10 menit pertama anggota baru hanya boleh teks, tanpa peringatan sehingga anggota sah tidak ikut ter-kick), `statustag` (spam "grup ini disebut di status").
- **`!kickasing`**: lihat daftar anggota bernomor luar Indonesia (+62), lalu `!kickasing ya` untuk mengeluarkan semuanya. Admin, owner, dan orang di `!percaya` aman; nomor yang disembunyikan WhatsApp (ID @lid) tidak bisa dicek.
- **Game Mafia** (5-20 pemain): `!mafia` (buka lobi), `!mafia join`, `!mafia mulai`, `!mafia status`, `!mafia batal`. Peran (mafia, polisi, dokter mulai 6 pemain, warga) dikirim lewat chat **pribadi** bot, jadi semua pemain harus bisa menerima pesan dari bot. Malam: mafia `!bunuh <no>`, polisi `!selidiki <no>`, dokter `!lindungi <no>` (diketik di chat pribadi bot). Siang: semua `!eksekusi <no>` di grup (0 = lewati). Pemenang dapat 150 Koin Roma. Game berjalan di memori, jadi hilang kalau bot restart di tengah permainan.
- **Lucu-lucuan**: `!hack [@orang]` (peretasan palsu step by step), `!santet [@orang]` (santet bantal dengan efek receh), `!pasanganhari`, `!sialhari` (hasil sama sepanjang hari).


## Anti-ban & iqc (v24.7)

- `.antibanwa on|off|ketat|normal|status` (owner / bot saja, tersimpan di settings.json). Saat aktif: semua pesan keluar diberi jeda acak (global & per chat), batas pesan per menit, jeda lebih panjang saat kirim ke banyak chat (mode siaran), efek "mengetik..." sebelum teks, dan member yang spam perintah diabaikan sementara (owner bebas). Kode: `src/antiban.js`.
- `.iqc <teks> | jam | baterai | kanan`: screenshot iPhone realistis (status bar, chat kabur, reaksi, gelembung, menu tekan-lama). `kanan` = pesan sendiri (hijau + centang biru). Renderer: `IqcRenderer.kt`.
- `.jadwalsholat <kota>` / `.kotasholat`: jadwal sholat + hitung mundur, dihitung offline (metode Kemenag). Kode: `src/sholat.js`.
- `.event <judul> | <waktu> | <tempat>`, `.ikut` / `.mungkin` / `.gabisa`, `.hapusevent`: agenda + RSVP, bot ingatkan 1 jam sebelum & saat mulai. Kode: `src/agenda.js`.
- `.uc buat|join|mulai|vote|tebak`: game Undercover 4-12 pemain (kata rahasia lewat DM, ada Mr. White). Kode: `src/undercover.js`.


## Tools canggih (toolspro.js)
`!hmac`, `!cron` (jelaskan + 5 jadwal berikutnya WIB), `!waktudunia`, `!casing`, `!analisateks`, `!luhn`, `!csvjson`, `!jsoncsv`, `!jsonget`, `!matriks` (det/inv/trans/kali), `!hexteks`. Semua murni JavaScript, tanpa layanan luar.

## Perbaikan !stikeraudio / !sa ("Konversi terlalu lama")
- Konverter Android kini menjalankan 2 pekerjaan bersamaan (stiker + audio tidak saling antre).
- Mode video mulus dibatasi 30 detik (dulu 55) lalu otomatis pindah ke mode cepat.
- Bot menjalankan konversi audio bersamaan dengan stiker, dan mencoba ulang sekali dengan mode cepat bila kena "terlalu lama"; batas tunggu naik jadi 150 detik.

## Gambar kartu (gambarpro.js + CardRenderer.kt)
Sejenis `!iqc` / `!nulis` (hasil gambar, bukan stiker), digambar langsung oleh aplikasi Android: `!tweet`, `!tweetgelap`, `!notif`, `!quote` (alias `!kutipan`), `!sertifikat`, `!ytkomen`. Kolom dipisah `|`, bisa juga balas pesan.

## Pelengkap sehari-hari (pelengkap.js)
`!patungan`, `!nabung`, `!kocok`, `!roda`, `!giliran` (grup), `!namaunik`, `!jadwalbelajar`. Murni JavaScript.

## Fitur unggulan: Secret Santa, Lelang, Todo, Bracket, Tepat Waktu (unggulan.js)
- `!secretsanta [catatan]` (grup): peserta ketik `santa`, pembuka `!secretsanta mulai` mengundi lingkaran acak (tidak ada yang dapat dirinya sendiri); nama target dikirim lewat chat pribadi. `status` / `batal`.
- `!lelang <harga awal> <barang>` (grup): tawar dengan `bid <jumlah>` atau `bid` saja (naik minimal 10%). Ditutup bila 40 detik tanpa tawaran baru; pemenang membayar koin ke penjual. `!lelang status|stop`.
- `!todo` (pribadi per nomor, tersimpan): `tambah a; b`, `selesai <no>`, `bintang <no>`, `hapus <no>`, `bersih`.
- `!bracket a, b, c, ...` (alias `!turnamen`): bagan gugur 3-32 peserta, diacak, BYE otomatis; `!bracket urut ...` mempertahankan urutan.
- `!tepat [detik]`: semua ketik `gas` lalu `stop` di detik target; selisih terkecil menang (+30 koin).

## Koneksi anti-putus (APK)
- **Penjaga koneksi WhatsApp (src/index.js):** tiap menit status dicek; saat tersambung bot mengirim ping ke server WhatsApp tiap 4 menit, dan kalau ping gagal atau status macet (connecting/reconnecting) lebih dari 4 menit, koneksi dibongkar lalu disambung ulang otomatis. Keep-alive Baileys dipercepat jadi 20 detik.
- **Pemantau jaringan (NetworkWatcher.kt):** begitu internet HP kembali (ganti Wi-Fi/data, sinyal hilang lalu ada), runner `/kick` memeriksa dan menyambung ulang saat itu juga.
- **Pengawas ganda:** alarm tiap 3 menit (KeepAlive) kini juga menyuruh bot memeriksa koneksi, ditambah job cadangan tiap ~15 menit (KeepAliveJob, tahan HP restart) yang memasang ulang rantai alarm kalau sempat putus.
- **Autostart pabrikan HP:** menu ⋮ > *Izin Autostart* membuka halaman Xiaomi/Oppo/Vivo/Realme/Huawei/Samsung/Asus/Infinix dsb. Aktifkan juga *Izinkan jalan di latar belakang* dan kunci aplikasi di recent apps.
- Bot hanya berhenti kalau kamu menekan Stop / Reset konfigurasi, atau sesi WhatsApp dikeluarkan dari HP (logout).

## Game kilat: Tikus, Kapal, Pig, Kata Terlarang, Ular (gamekilat.js)
- `!tikus` (grup): papan 3×3, tikus 🐹 menutupi satu angka; ketik angka yang hilang paling cepat. 10 ronde, tikus emas 🌟 bernilai 2 poin (7 detik). Salah ketik = keluar dari ronde itu. `!tikus stop`.
- `!kapal` / `!kp` (sendiri): 3 kapal tersembunyi (3, 2, 2) di laut 6×6, 14 peluru. `!kapal B3` atau banyak sekaligus `!kapal A1 C4 F6`; `!kapal stop`.
- `!pig` (sendiri): dadu nekat lawan Romabot, duluan 50 poin. Ketik `lempar` / `simpan` (tanpa prefix juga boleh); dadu 1 menghanguskan poin giliran.
- `!katalarang` (grup, 3-20 pemain): ketik `gabung`; satu kata terlarang diumumkan saat mulai, yang mengetiknya gugur (huruf dipanjangin ikut kena). Romabot memancing dengan pertanyaan jebakan selama 3 menit. `!katalarang mulai|status|stop`.
- `!ular` (sendiri): snake 8×8 tembus dinding, kirim banyak langkah sekaligus `!ular ddsswwa` (w/a/s/d, maks 12). `!ular top` = rekor, `!ular stop`.
- Semua ikut aturan `!gamemode off`; hadiah koin Roma 🪙 kecil untuk pemenang. Selama `!tikus` berjalan, pesan angka 1-9 di grup itu dipakai untuk menjawab.

## Game: Bom Waktu / Kentang Panas (bomwaktu.js)
`!bom` (alias `!bomwaktu`, `!kentang`): 3-12 pemain di grup ketik `ikut`, lalu bom diopor dengan `oper @nama` (atau balas pesan pemain). Sumbu acak tersembunyi; pemegang saat meledak gugur, tiap pemain punya 1 perisai. `!bom mulai` / `!bom status` / `!bom stop`.


## Perbaikan koneksi & tools baru (v25.3.3.10)
- **Tidak lagi "menyambung ulang" terus**: alasan putus sekarang tampil di log dan di layar status (mis. `kode 428 (koneksi ditutup server)`). Sesi yang dicabut dari HP (401) dicoba ulang 3x dulu; hanya kalau tetap ditolak sesi dipindah ke `auth.dicabut` (tidak dihapus) lalu **Start** meminta kode pairing baru. Kode 500 (sesi rusak) tidak lagi menghapus sesi, bot cukup menyambung ulang. Sesi yang diganti perangkat lain (440) dan terlalu banyak kode pairing (>4 tanpa berhasil) membuat bot berhenti dan menunggu kamu menekan Start, supaya nomor tidak dibatasi WhatsApp. Versi WhatsApp terbaru diambil dan disimpan (`wa-version.json`); kalau gagal dipakai versi tersimpan, bukan versi bawaan yang usang.
- **Tools baru** (tanpa internet): `!hijriyah`, `!weton`, `!ekstrak`, `!baris`, `!tagihan` (lihat `!menu`, kategori *Tools Baru*).

## Sesi login tahan banting (tidak perlu tautkan ulang)
- Sesi WhatsApp **hanya** dihapus oleh tombol **Reset konfigurasi**. Stop, HP restart, aplikasi dimatikan paksa, update aplikasi, putus jaringan, dan "Hapus data bot" tidak menghapusnya.
- `creds.json` dicadangkan otomatis ke `creds.backup.json` setiap berubah (ditulis atomik). Kalau creds.json kosong/rusak karena proses mati saat menulis, otomatis dipulihkan dari cadangan saat bot menyala.
- Kode 500 (sesi rusak) tidak lagi menghapus sesi. Kode 401 dicoba ulang 3x sebelum dianggap dicabut; itu pun sesi dipindah ke `auth.dicabut`, bukan dihapus.

## .play dari TikTok + fitur TikTok baru
- `.play <judul lagu>` (alias `.lagu`) sekarang **hanya mencari ke TikTok**. Supaya kata kunci sederhana pasti ketemu: pencarian dicoba dengan variasi kata kunci (apa adanya, + "lagu", + "song", + "audio") dan beberapa halaman; hasil diurutkan dari judul musik/penyanyi yang paling cocok; lima kandidat dicoba diunduh satu per satu; kalau musiknya tidak bisa diunduh, audio dari videonya dipakai. Kena batas 1 permintaan/detik dari layanan otomatis dicoba lagi.
- Baru: `.playvn <judul>` (lagu sebagai voice note), `.ttvideo <kata kunci>` (cari & kirim video TikTok), `.ttacak <kata kunci>` (video acak dari hasil pencarian), `.ttcari <kata kunci>` (daftar 8 video teratas). Kode ada di `src/tiktokplus.js`; semuanya sudah masuk menu *Musik & Unduh*.
- Catatan: layanan pencarian TikTok yang dipakai (tikwm.com) pihak ketiga, jadi kalau mereka berubah atau down, perintah ini ikut terpengaruh; alasan gagalnya tampil di chat dan log.
- **Ketahanan TikTok**: semua permintaan ke tikwm lewat satu antrean (jeda min. 1,1 detik, tidak kena batas walau banyak orang memakai bersamaan), hasil pencarian disimpan 10 menit, tiap host (`www.tikwm.com`, `tikwm.com`) dicoba lewat POST lalu GET, dan kalau tikwm mati total dipakai layanan pencarian cadangan. **`.tttest`** (alias `.cektiktok`) mengecek langsung dari bot apakah pencarian, unduh musik, dan unduh video TikTok sedang berfungsi.

## Anti-Stroll (v25.3.3.14)
- `.antistroll on|off|status|batas <dB>|cek|reset @orang` (owner / bot saja, tersimpan di settings.json). Saat aktif, tiap **stiker bersuara** yang masuk ke grup diukur kekerasan suaranya (aplikasi Android mendekode suaranya, tipe `loudness` di `StickerConverter.kt`). Kalau terlalu keras (RMS tertinggi per 400 ms di atas batas, bawaan **-9 dB**, atau suara terpotong/clipping) pesannya **langsung dihapus** dan pengirim diberi peringatan **1/4 sampai 4/4**; pelanggaran ke-5 (lebih dari 4) = **dikeluarkan** dan hitungannya diulang dari nol.
- `.antistroll cek` (balas stiker bersuara) menampilkan angka ukurnya, untuk mencari `batas` yang pas. `batas` -30 sampai -1: makin kecil makin ketat.
- **Bot admin** = hapus + warn + kick seperti di atas. **Bot bukan admin** = tidak menghapus/mengeluarkan, hanya mengirim pemberitahuan yang men-tag semua admin grup bahwa ada stiker bersuara meresahkan (18+), maksimal 1x per menit per grup. Owner, co-owner, dan bot sendiri tidak pernah dikenai tindakan. Peringatan Anti-Stroll terpisah dari `!warn` / `!setmaxwarn`. Gagal mengukur (mis. file rusak) = stiker dibiarkan, tidak ada hukuman. Pengukuran jalan di latar belakang (maks 20 antrean) sehingga tidak menahan perintah lain. Kode: `src/antistroll.js`.
