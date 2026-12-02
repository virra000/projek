// Semua menu bot dibuat dari SATU katalog perintah di bawah, jadi tampilannya seragam dan
// daftarnya tidak pernah beda antar menu. Tambah perintah baru cukup di katalog ini.
//   !menu [kategori|nomor|semua]        perintah untuk semua orang
//   !adminmenu [kategori|nomor|semua]   perintah admin grup (admin grup/owner)
//   !ownermenu [kategori|nomor|semua]   perintah owner (khusus owner)
//   !publiccmd / !admincmd / !ownercmd / !groupcmd   daftar ringkas nama perintah
// Murni JavaScript, aman untuk nodejs-mobile.
const settings = require('./settings');
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0];

// ---------- Katalog ----------
// it(nama perintah (spasi = beberapa), cara tulis, penjelasan, [g = berhubungan dengan grup])
const it = (c, u, d, g) => ({ c, u: u || c, d, g: !!g });
// cat(emoji, nama, catatan, item..., {g: semua item berhubungan dengan grup})
const cat = (e, name, note, items, g) => ({ e, name, note, items, g: !!g });

// Jenis tebak-tebakan dibaca langsung dari bank soal, jadi otomatis ikut kalau ada jenis baru.
function tebakItems() {
  try {
    const D = require('./tebak-data');
    return Object.keys(D).map((k) => it(k, k, `${D[k].title}${D[k].ask ? ': ' + D[k].ask : ''}`));
  } catch (_) {
    return [it('menutebak', 'menutebak', 'daftar semua jenis tebak-tebakan')];
  }
}

const CATALOG = {
  public: [
    cat('🏠', 'Umum', '', [
      it('ping', 'ping', 'cek bot aktif + kecepatan respon (ms)'),
      it('statusbot', 'statusbot', 'status bot: respon, uptime, memori'),
            it('ttp', 'ttp <teks>', 'stiker teks berwarna'),
      it('attp', 'attp <teks>', 'stiker teks berwarna animasi'),
      it('scircle', 'scircle', 'foto jadi stiker bulat (kirim/balas foto)'),
      it('smeme', 'smeme <atas> | <bawah>', 'stiker meme dari foto'),
      it('emojimix', 'emojimix 😀+😍', 'gabungkan dua emoji jadi stiker'),
      it('stickerinfo', 'stickerinfo', 'info stiker yang dibalas'),
      it('swm', 'swm <pack> | <author>', 'ganti nama pack stiker yang dibalas'),
      it('tupai nightcore fast slow deep fat robot bass earrape blown', 'tupai / nightcore / fast / slow / deep / fat / robot / bass / earrape / blown', 'efek suara untuk audio/VN/video yang dibalas'),
      it('tovn', 'tovn', 'audio/video jadi voice note'),
      it('tomp3', 'tomp3', 'ambil suara dari video'),
      it('halah', 'halah <teks>', 'ubah semua vokal jadi a (juga hilih, heleh, holoh, huluh)'),
      it('alay', 'alay <teks>', 'ubah teks jadi gaya alay'),
      it('katabijak', 'katabijak', 'kata bijak acak'),
      it('pantun', 'pantun', 'pantun acak'),
      it('randomnumber', 'randomnumber [min] [max]', 'angka acak'),
      it('randomtag', 'randomtag', 'tag satu anggota grup secara acak'),
      it('siapakah', 'siapakah <pertanyaan>', 'pilih anggota grup secara acak'),
      it('jadian', 'jadian', 'pasangkan dua anggota grup secara acak'),
      it('artinama', 'artinama <nama>', 'arti nama (hiburan)'),
      it('kecocokannama', 'kecocokannama nama1 & nama2', 'kecocokan dua nama'),
      it('ramalanjodoh', 'ramalanjodoh <nama>', 'ramalan jodoh'),
      it('nohoki', 'nohoki <nomor>', 'cek nomor hoki'),
      it('shio', 'shio <tahun>', 'cek shio'),
      it('zodiak', 'zodiak <tgl-bln>', 'cek zodiak'),
      it('tafsirmimpi', 'tafsirmimpi <kata>', 'tafsir mimpi singkat'),
      it('menu', 'menu', 'tampilkan menu ini'),
      it('owner', 'owner', 'kontak pemilik bot'),
      it('daftar', 'daftar', 'lihat kata kunci yang dibalas otomatis'),
      it('id', 'id', 'lihat ID chat atau grup ini'),
      it('jam', 'jam', 'tanggal dan jam sekarang (WIB)'),
      it('uptime', 'uptime', 'sudah berapa lama Romabot aktif'),
      it('help', 'help', 'sama dengan !menu'),
      it('publiccmd', 'publiccmd', 'daftar ringkas semua perintah umum beserta penjelasannya'),
      it('adminmenu admincmd', 'adminmenu / admincmd', 'menu / daftar perintah admin grup (khusus admin grup & owner)'),
      it('ownermenu ownercmd', 'ownermenu / ownercmd <kata sandi>', 'menu / daftar perintah owner (khusus owner, pakai kata sandi)'),
      it('groupcmd', 'groupcmd', 'semua perintah yang berhubungan dengan grup (khusus admin grup & owner)'),
    ]),
    cat('🎨', 'Stiker', '', [
      it('stiker', 'stiker [crop]', 'ubah foto/video/GIF jadi stiker (kirim dengan keterangan, atau balas medianya). Tambah crop supaya dipotong memenuhi stiker'),
      it('brat', 'brat <teks>', 'stiker teks ala brat: latar putih, huruf hitam. Coba !brat tema untuk pilihan warna lain, atau balas pesan teks'),
      it('bratvid', 'bratvid <teks>', 'stiker brat animasi, katanya muncul satu per satu'),
      it('tomedia tovid', 'tomedia', 'balas stiker jadi foto/video biasa; stiker bersuara jadi video yang suaranya ikut'),
      it('stikeraudio sa', 'stikeraudio (atau !sa)', 'bikin stiker bersuara ala WhatsApp terbaru, maksimal 10 detik (lebih panjang dipotong otomatis), gerakan halus. Balas video, atau video/foto + balas audio'),
    ]),
    cat('🔖', 'Barcode', '', [
      it('barcode', 'barcode <teks>', 'bikin gambar barcode (Code 128) dari teks atau angka'),
    ]),
    cat('🖼️', 'Tools Foto & Video', 'Kirim foto/video dengan keterangan perintahnya, atau balas medianya. Video maksimal 30 detik.', [
      it('hd', 'hd', 'perbesar dan pertajam foto (video: dipertajam)'),
      it('unblur', 'unblur [1-8]', 'pertajam foto/video yang agak buram'),
      it('combo1 combo2 combo3', 'combo1 / combo2 / combo3', 'HD lalu pertajam berulang, makin besar angka makin kuat (foto)'),
      it('blur', 'blur [1-10]', 'buramkan foto/video'),
      it('hitamputih negatif sepia', 'hitamputih / negatif / sepia', 'ganti nuansa warna foto/video'),
      it('terang gelap', 'terang / gelap', 'atur kecerahan foto/video'),
      it('balik cermin', 'balik / cermin', 'balik atas-bawah / kiri-kanan (foto/video)'),
      it('putar', 'putar [90|180|270]', 'putar foto/video'),
      it('kecil kompres', 'kecil / kompres', 'kecilkan ukuran foto/video atau file'),
      it('pixel', 'pixel [4-64]', 'beri efek pixel'),
      it('crop', 'crop [rasio, mis. 16:9]', 'potong bagian tengah ke rasio tertentu (bawaan 1:1)'),
      it('sketsa sketch', 'sketsa', 'ubah jadi sketsa pensil'),
      it('kartun cartoon', 'kartun', 'efek kartun warna bertingkat + garis tepi'),
      it('vignette', 'vignette', 'pinggiran gelap membulat'),
      it('duotone', 'duotone', 'dua warna biru tua dan merah muda'),
      it('polaroid', 'polaroid', 'bingkai foto polaroid'),
      it('glitch', 'glitch', 'efek glitch digital'),
      it('oldphoto fotolawas', 'oldphoto', 'foto jadul pudar berbintik'),
      it('tiltshift', 'tiltshift', 'atas-bawah buram seperti miniatur'),
    ]),
    cat('🎬', 'Tools Video', 'Kirim video dengan keterangan perintahnya, atau balas videonya. Maksimal 30 detik, hasil MP4. Butuh aplikasi Bot Roma.', [
      it('stabil stabilkan stabilize', 'stabil', '(premium) redam video goyang (anti shake). Yang diredam goyangan geser, tepi dipotong sedikit'),
      it('speed', 'speed [0.25-8]', 'percepat / perlambat video (bawaan 2x, suara hilang)'),
      it('slowmo', 'slowmo', 'slow motion 0,5x (suara hilang)'),
      it('reverse balikvideo', 'reverse', 'putar video mundur (suara hilang)'),
      it('boomerang', 'boomerang', 'video maju lalu mundur berulang (suara hilang)'),
      it('toaudio audio', 'toaudio', 'ambil suara dari video'),
      it('fps framerate', 'fps <1-60>', 'ubah fps video, mis. !fps 60 biar mulus atau !fps 10 biar patah-patah (suara tetap)'),
      it('mulus', 'mulus', 'jadikan video 60 fps (sama dengan !fps 60)'),
    ]),
    cat('💎', 'Premium', 'Khusus pengguna premium (owner yang menambahkan), termasuk !stabil di Tools Video dan !pin (cari foto Pinterest). Foto dikerjakan AI memakai API key owner di aplikasi, jadi ada jeda 20 detik dan batas 20 permintaan per hari.', [
      it('pin pinterest', 'pin <kata kunci> [jumlah]', 'cari foto di Pinterest, bawaan 1 foto; tambah angka untuk lebih banyak, mis. !pin wallpaper aesthetic 3 (maks. 10). Kata kunci sama = foto selalu beda'),
      it('colorize warnai', 'colorize', 'warnai foto hitam putih / pudar (kirim fotonya dengan keterangan, atau balas fotonya)'),
    ]),
    cat('🌤️', 'Info', '', [
      it('cuaca', 'cuaca <kota>', 'cuaca sekarang + prakiraan 3 hari'),
      it('gempa', 'gempa', 'gempa terbaru dari BMKG'),
      it('kurs', 'kurs [jumlah] usd idr', 'cek kurs mata uang'),
      it('wiki', 'wiki <topik>', 'ringkasan dari Wikipedia'),
      it('kripto', 'kripto <koin>', 'harga kripto terkini'),
    ]),
    cat('✨', 'Seru & Alat Tambahan', '', [
      it('lowercase uppercase titlecase', 'lowercase / uppercase / titlecase <teks>', 'ubah huruf besar-kecil'),
      it('palindrom', 'palindrom <kata>', 'cek apakah kata/kalimat palindrom'),
      it('cekpw', 'cekpw <password>', 'nilai kekuatan password (pakai contoh, bukan yang asli)'),
      it('tanggallahir', 'tanggallahir 17-08-2005', 'umur, hari lahir, zodiak, hitung mundur ultah'),
      it('randomwarna', 'randomwarna', 'warna acak (HEX, RGB, HSL)'),
      it('hitungkalori', 'hitungkalori pria 25 170 65 3', 'perkiraan kebutuhan kalori harian'),
      it('mutiara motivasi katahari', 'mutiara / motivasi / katahari', 'kata-kata penyemangat acak'),
      it('cekbucin cekjones cekkaya cekstress cekwibu cekgaya', 'cekbucin [@orang] (juga cekjones, cekkaya, cekstress, cekwibu, cekgaya)', 'cek seru-seruan, hasilnya tetap sama per hari'),
      it('nasib', 'nasib [@orang]', 'ramalan nasib hari ini (seru-seruan)'),
      it('kecocokannama', 'kecocokannama Budi & Ani', 'kecocokan dua nama (seru-seruan)'),
      it('dilema whatif', 'dilema / whatif', 'pertanyaan pemancing obrolan'),
      it('pomodoro', 'pomodoro [menit] / status / stop', 'timer fokus, tetap jalan walau bot restart atau aplikasi di-update'),
      it('konversisuhu suhukonversi', 'konversisuhu 100 c', 'konversi suhu Celsius / Fahrenheit / Kelvin'),
      it('pujian compliment', 'pujian [@orang]', 'kirim pujian manis ke seseorang'),
      it('pdkt', 'pdkt <nama>', 'tips PDKT lucu'),
      it('roast2', 'roast2 <nama>', 'roast bercanda yang tidak kasar'),
      it('goldar cekdarah', 'goldar <A|B|AB|O>', 'sifat golongan darah (seru-seruan)'),
      it('hitungumur', 'hitungumur 17-08-2005', 'sama dengan tanggallahir'),
    ]),
    cat('🎮', 'Game & Alat', '', [
      it('dadu', 'dadu [sisi]', 'lempar dadu'),
      it('pilih', 'pilih a | b | c', 'biar Romabot yang memilihkan salah satu'),
      it('hitung', 'hitung 12*(3+4)', 'kalkulator praktis'),
      it('suit', 'suit batu|gunting|kertas', 'suit melawan Romabot'),
      it('koin', 'koin', 'lempar koin'),
      it('slot', 'slot', 'putar mesin slot'),
      it('tebakangka', 'tebakangka', 'tebak angka 1-100 (jawab: !tebak <angka>)'),
      it('math', 'math', 'kuis hitung cepat (jawab: !jawab <angka>)'),
      it('ttt tictactoe', 'ttt @lawan', 'tic-tac-toe berdua (jawab dengan angka 1-9)'),
      it('cproblox', 'cproblox <username roblox>', 'profil Roblox lengkap: avatar, display name, ID, tanggal dibuat, teman, outfit + total harga Robux, grup, badge, dan lainnya'),
    ]),
    cat('🎭', 'Seru-seruan', '', [
      it('cekkhodam', 'cekkhodam [nama/@orang]', 'intip khodam yang menemanimu hari ini'),
      it('ship', 'ship', 'cek kecocokan: di grup kedua orang SELALU dipilih ACAK oleh Romabot (@ diabaikan). Atau !ship nama1 | nama2'),
      it('rate', 'rate <apa saja>', 'Romabot kasih nilai 0-100'),
      it('apakah kapankah', 'apakah / kapankah <tanya>', 'tanya bola ajaib Romabot'),
      it('siapa', 'siapa <tanya>', 'Romabot menunjuk satu anggota grup sebagai jawabannya'),
      it('truth dare', 'truth / dare', 'tantangan jujur atau berani'),
      it('ngetik', 'ngetik', 'lomba ngetik kalimat, tercepat menang (XP)'),
      it('tebakroblox', 'tebakroblox', 'kuis seputar Roblox (XP)'),
      it('rr', 'rr', 'roulette: Romabot memilih satu anggota grup (cuma lucu-lucuan)'),
      it('gacharoblox', 'gacharoblox', 'tarik gacha item avatar ala Roblox, rarity acak'),
    ]),
    cat('🎉', 'Seru di Grup', 'Paling seru dimainkan ramai-ramai di grup. Semuanya cuma bercanda, jangan baper ya!', [
      it('comblang', 'comblang', 'Romabot menjodohkan dua anggota grup secara acak, lengkap dengan persen kecocokan (alias: !jodohin)'),
      it('juara', 'juara <topik>', 'peringkat 5 anggota paling sesuai topik. Contoh: !juara paling sabar (alias: !ranking)'),
      it('botol', 'botol', 'putar botol: satu anggota kena tantangan dari anggota lain (alias: !spin)'),
      it('roast', 'roast [@orang]', 'ledekan ringan yang lucu, tanpa SARA dan tanpa menyinggung fisik'),
      it('puji', 'puji [@orang]', 'pujian manis biar harimu cerah'),
      it('gombal', 'gombal [@orang]', 'rayuan gombal receh dari Romabot (alias: !rayu)'),
      it('sultan', 'sultan', 'sultan grup hari ini, plus si paling tipis dompetnya (saldo khayalan)'),
      it('lempar', 'lempar @orang', 'lempar benda random ke seseorang (atau balas pesannya)'),
      it('cek', 'cek <sifat> [@orang]', 'cek persen sifat seseorang, mis. !cek bucin @budi. Hasilnya tetap seharian'),
      it('duel', 'duel @lawan', 'adu nasib dua orang, Romabot jadi komentator dan wasitnya'),
      it('spill', 'spill', 'Romabot membocorkan rahasia ringan (karangan) seorang anggota grup'),
      it('wyr', 'wyr', 'would you rather: dua pilihan seru buat didebatkan satu grup'),
      it('tarot', 'tarot', 'kartu tarot harian, ramalan ringan dan lucu'),
      it('kilat', 'kilat', 'lomba kilat: pertama yang mengetik kodenya menang XP'),
      it('fakta', 'fakta', 'fakta unik random (alias: !faktaunik)'),
      it('bagitim', 'bagitim [jumlah]', 'bagi anggota grup jadi beberapa tim acak, bawaan 2 tim (alias: !tim)'),
      it('polling', 'polling tanya | pilihan1 | pilihan2', 'bikin polling bawaan WhatsApp, maksimal 12 pilihan (alias: !vote)'),
      it('cekjodoh', 'cekjodoh @a @b', 'persen kecocokan dua orang, hasil tetap seharian (alias: !jodoh)'),
      it('zodiak', 'zodiak <nama>', 'ramalan zodiak harian, mis. !zodiak leo (alias: !bintang)'),
      it('pantun', 'pantun', 'pantun acak dari Romabot'),
      it('mvp', 'mvp', 'MVP grup hari ini lengkap dengan alasan lucunya'),
      it('arisan', 'arisan', 'kocok urutan arisan seluruh anggota grup'),
      it('makanapa', 'makanapa [sarapan|siang|malam|jajan|minum]', 'bingung makan apa? Romabot yang putuskan (alias: !laper)'),
      it('mancing', 'mancing', 'mancing ikan, hasil dan ukurannya acak, ada yang langka (alias: !fishing)'),
      it('tembak', 'tembak @orang', 'nembak seseorang, jawabannya dari Romabot (alias: !nembak)'),
      it('nikah', 'nikah [@a] [@b]', 'surat nikah main-main, tanpa @ mempelainya dipilih ACAK (alias: !kawin)'),
      it('namapanggung', 'namapanggung [@orang]', 'nama panggung lucu, tetap seharian (alias: !julukan)'),
      it('belumpernah', 'belumpernah', '"aku belum pernah...", yang pernah kirim 🙋 (alias: !neverhaveiever)'),
      it('hukuman', 'hukuman', 'satu anggota acak kena hukuman ringan (alias: !sidang)'),
      it('sambungkata', 'sambungkata [stop]', 'sambung kata ramai-ramai: huruf awal = huruf akhir kata sebelumnya, ada skor (alias: !sk)'),
      it('bom', 'bom', 'bom berantai: oper ke teman sebelum meledak, yang kena dihukum (alias: !bomb)'),
      it('oper', 'oper @orang', 'oper bom ke orang lain (hanya pemegang bom, atau balas pesannya)'),
      it('bedaemoji', 'bedaemoji', 'cari satu emoji yang beda di antara 25 emoji, pertama benar menang XP (alias: !emojibeda)'),
      it('hitungcepat', 'hitungcepat', 'lomba hitung cepat, pertama menjawab benar menang XP (alias: !hitungkilat)'),
      it('wordle', 'wordle [stop]', 'tebak kata 5 huruf ala Wordle, ramai-ramai satu grup, 6 kesempatan (jawab langsung di chat)'),
      it('cerita', 'cerita mulai [tema] / selesai', 'cerita sambung: tiap orang menambah satu kalimat, hasilnya dibacakan Romabot'),
      it('lanjut', 'lanjut <kalimat>', 'tambah kalimat ke cerita sambung, tidak boleh dua kali berturut-turut (alias: !sambung)'),
      it('benarsalah', 'benarsalah', 'fakta atau hoax? ketik benar/salah, pertama yang tepat menang XP (alias: !hoax)'),
      it('ramalan', 'ramalan [@orang]', 'ramalan harian: rejeki, cinta, karier, kesehatan + angka dan warna hoki (alias: !ramal)'),
      it('peluk tos colek elus semangati', 'peluk / tos / colek / elus / semangati @orang', 'interaksi manis dan lucu antar anggota (atau balas pesannya)'),
      it('bj hit stand', 'bj, lalu hit / stand', 'blackjack 21 melawan Romabot (alias: !blackjack)'),
    ], true),
    cat('🤪', 'Lucu-lucuan Grup', 'Semuanya cuma bercanda, jangan baper ya! Hasil cek tetap sama per hari.', [
      it('cekiq cekaura cekpelit cekmager cekjomblo cekhoki cekbaper cekngantuk cekkepo cekpede cekngegas cekreceh', 'cekiq / cekaura / cekpelit / cekmager / cekjomblo / cekhoki / cekbaper / cekngantuk / cekkepo / cekpede / cekngegas / cekreceh [@orang]', 'meter lucu-lucuan, hasilnya tetap sama per hari'),
      it('kerangajaib kerang', 'kerangajaib <pertanyaan>', 'tanya Kerang Ajaib (alias: !kerang)'),
      it('paling', 'paling <sifat>', 'pilih anggota grup yang paling ... (acak)', true),
      it('penghargaan', 'penghargaan', 'bagi-bagi piala lucu ke 5 anggota acak', true),
      it('gosip', 'gosip', 'gosip karangan tentang dua anggota acak', true),
      it('superpower hewanku profesi rapor', 'superpower / hewanku / profesi / rapor [@orang]', 'kekuatan super, hewan jiwa, profesi masa depan, rapor lucu (berubah tiap hari)'),
      it('alasan', 'alasan [telat|izin|tugas|chat|nolak]', 'generator alasan kreatif'),
      it('mocking ejek', 'mocking <teks>', 'teks jadi sPoNgEbOb (alias: !ejek, bisa balas pesan)'),
      it('vokal', 'vokal <a/i/u/e/o> <teks>', 'ganti semua vokal. Contoh: !vokal i selamat pagi'),
      it('morse', 'morse <teks>', 'teks jadi kode morse, atau sebaliknya'),
      it('tampar pukul cubit', 'tampar / pukul / cubit @orang', 'interaksi bercanda (pakai bantal dan balon, tanpa kekerasan)', true),
      it('hack', 'hack [@orang]', '"peretasan" palsu yang lucu: bot pura-pura membobol HP orangnya step by step. Murni bercanda, tidak meretas apa pun', true),
      it('santet', 'santet [@orang]', 'kirim santet bercanda dengan 3 efek receh (sinyal hilang, kuota habis, dll.)', true),
      it('pasanganhari', 'pasanganhari', 'pasangan hari ini + persen kecocokan. Hasil sama sepanjang hari', true),
      it('sialhari', 'sialhari', 'anggota tersial dan paling hoki hari ini. Hasil sama sepanjang hari', true),
    ]),
    cat('🔪', 'Game Mafia', 'Werewolf ala WhatsApp untuk 5-20 pemain di grup. Peran dikirim lewat chat PRIBADI bot, jadi semua pemain harus bisa menerima pesan dari bot (kirim "hai" ke bot dulu kalau perlu). Pemenang dapat 150 Koin Roma 🪙.', [
      it('mafia', 'mafia', 'buka lobi game mafia di grup (kamu jadi host). Lobi ditutup otomatis setelah 10 menit', true),
      it('mafia', 'mafia join', 'ikut main di lobi yang dibuka', true),
      it('mafia', 'mafia mulai', 'host memulai game (minimal 5 pemain). Peran dibagi acak: mafia, 1 polisi, 1 dokter (mulai 6 pemain), sisanya warga', true),
      it('mafia', 'mafia status / mafia batal', 'lihat siapa yang masih hidup / batalkan game (host, admin grup, atau owner)', true),
      it('bunuh', 'bunuh <no>', 'khusus MAFIA, diketik di chat PRIBADI bot saat malam: pilih korban. Boleh ganti pilihan sebelum malam berakhir'),
      it('selidiki', 'selidiki <no>', 'khusus POLISI, di chat pribadi bot saat malam: cek apakah orang itu mafia'),
      it('lindungi', 'lindungi <no>', 'khusus DOKTER, di chat pribadi bot saat malam: lindungi satu orang (boleh diri sendiri) dari serangan mafia'),
      it('eksekusi', 'eksekusi <no>', 'saat siang hari, diketik di GRUP: vote siapa yang dieksekusi (0 = lewati). Suara terbanyak tereksekusi, seri = tidak ada', true),
    ], true),
    cat('📚', 'Referensi Tahap 3', 'Perintah grup memerlukan bot jadi admin. Perintah admin khusus admin grup/owner.', [
      it('me', 'me', 'profil singkat kamu (nama, nomor, peran)'),
      it('stats', 'stats', 'statistik bot: jumlah perintah, uptime, memori'),
      it('readviewonce', 'readviewonce', 'buka media sekali lihat (sama dengan !rvo, KHUSUS owner dan bot)'),
    ]),
    cat('🕹️', 'Seru Terbaru', 'Paling seru ramai-ramai di grup. Semuanya cuma bercanda!', [
      it('boss raid', 'boss', 'panggil bos raksasa, satu grup menyerangnya bersama selama 10 menit (alias: !raid)'),
      it('serang', 'serang', 'serang bos yang sedang muncul, ada critical dan meleset, jeda 6 detik. Bos tumbang = MVP diumumkan'),
      it('gantung hangman', 'gantung [stop]', 'tebak kata ala hangman ramai-ramai: ketik satu huruf atau kata utuh langsung di chat, 7 nyawa (alias: !hangman)'),
      it('tebakbendera bendera', 'tebakbendera', 'tebak negara dari emoji bendera, benar dapat XP (alias: !bendera)'),
      it('kartu rpg', 'kartu [@orang]', 'kartu karakter RPG harian: kelas, stat, rank, senjata, skill (alias: !rpg)'),
      it('isekai', 'isekai [@orang]', 'kalau tertabrak truk-kun dan pindah dunia, kamu jadi apa? berubah tiap hari'),
    ], true),
    cat('🎲', 'Seru Ramai atau Sendiri', 'Bisa dimainkan ramai-ramai di grup, atau sendirian (di chat pribadi / di grup tanpa teman). Pemenang dapat Koin Roma 🪙.', [
      it('ulartangga ut snakeladder', 'ut [mulai | bot | stop]', 'ular tangga 1-6 pemain. !ut = buka/ikut lobi, !ut mulai = mulai, !ut bot = main sendiri lawan Romabot, lalu !ut tiap gilirannya (alias: !ulartangga)'),
      it('mastermind bullcow kodesandi', 'mastermind [3|4|5|stop]', 'tebak kode angka rahasia (angka tidak berulang): 🟢 benar posisi, 🟡 benar angka salah posisi. Ketik tebakan langsung di chat (alias: !bullcow)'),
      it('simon simonsays', 'simon [stop]', 'hafalkan urutan warna 🔴🔵🟢🟡🟣🟠 yang hilang setelah beberapa detik, lalu ketik ulang (m b h k u o). 8 ronde, makin panjang'),
      it('akusiapa siapaaku', 'akusiapa [stop]', 'tebak benda/hewan dari 5 petunjuk yang makin jelas; makin cepat benar makin besar hadiah (alias: !siapaaku)'),
    ]),
    cat('🪙', 'Koin Roma', 'Mata uang khusus di dalam bot, dipakai untuk seru-seruan saja (bukan uang sungguhan).', [
      it('harian daily', 'harian', 'hadiah koin harian, beruntun tiap hari makin besar bonusnya (alias: !daily)'),
      it('kerja work', 'kerja', 'kerja serabutan, gaji acak, bisa lagi tiap 1 jam (alias: !work)'),
      it('dompet saldo wallet', 'dompet [@orang]', 'lihat koin, gelar, dan peringkat (alias: !saldo)'),
      it('kirim transfer kirimkoin', 'kirim @orang <jumlah>', 'kirim koin ke teman (atau balas pesannya) (alias: !transfer)'),
      it('rampok rob begal', 'rampok @orang', 'coba rampok koin teman: 45% berhasil, kalau gagal harus ganti rugi. Jeda 20 menit, korban dilindungi 10 menit (alias: !rob)'),
      it('topkoin kointerkaya', 'topkoin', '10 orang terkaya Romabot'),
      it('toko tokogelar', 'toko', 'daftar gelar yang bisa dibeli dengan koin'),
      it('beli beligelar', 'beli <nomor>', 'beli gelar dari !toko, tampil di !dompet dan !topkoin'),
    ]),
    cat('📸', 'Tebak Foto', 'Foto diburamkan lalu makin jelas tiap 25 detik. Jawab langsung di chat, pertama benar menang XP (pakai !hint / !nyerah seperti kuis lain). Hanya jalan di aplikasi Bot Roma.', [
      it('tebakfoto', 'tebakfoto', 'tebak foto yang diburamkan, soal dari bank foto owner'),
      it('tebakpp', 'tebakpp', 'tebak pemilik foto profil salah satu anggota grup, jawab dengan namanya (alias: !tebakprofil)'),
    ]),
    cat('🧩', 'Tebak-tebakan', 'Jawab dengan mengetik langsung di chat, benar dapat XP. !hint = petunjuk, !nyerah = menyerah.', tebakItems()),
    cat('📦', 'Cek & Info Cepat', 'Bisa dipakai siapa saja, di grup maupun chat pribadi.', [
      it('cekresi resi lacak cekpaket', 'cekresi <kurir> <nomor>', 'lacak paket JNE, J&T, SiCepat, SPX, AnterAja, dll. Kode kurir: !kurir'),
      it('kurir listkurir', 'kurir', 'daftar kode kurir untuk !cekresi'),
      it('resep masak', 'resep [nama masakan]', 'resep masakan bahasa Indonesia + bahan (kosongkan untuk resep acak)'),
      it('libur harilibur', 'libur [tahun]', 'daftar hari libur nasional + hitung mundur ke libur berikutnya'),
      it('ssweb ss', 'ssweb <link>', 'screenshot sebuah halaman web'),
      it('cekdomain whois', 'cekdomain <domain>', 'cek domain sudah terdaftar atau belum, kapan kedaluwarsa'),
      it('cekip ipinfo', 'cekip <ip/domain>', 'perkiraan lokasi & ISP sebuah IP'),
    ]),
    cat('🧪', 'Tools & Anime Baru', 'Beberapa memakai layanan gratis pihak ketiga (ada cadangannya, tapi bisa berhenti kalau layanannya berubah).', [
      it('qr', 'qr <teks/link>', 'buat kode QR (atau balas pesan)'),
      it('tts texttospeech', 'tts [kode bahasa] <teks>', 'teks jadi suara. Contoh: !tts halo semua / !tts en hello'),
      it('tourl', 'tourl', 'kirim/balas foto, video, audio, atau dokumen -> jadi link'),
      it('gimage imagesearch', 'gimage <kata> [jumlah 1-5]', 'cari foto lewat Pinterest, bawaan 1 foto. Kata kunci yang sama selalu dapat foto yang beda'),
      it('waifu randomwaifu', 'waifu', 'gambar waifu anime acak'),
      it('husbu husbando', 'husbu', 'gambar husbu anime acak'),
      it('quotesanime animequote', 'quotesanime', 'kutipan anime acak'),
      it('randomanime', 'randomanime', 'info anime acak (skor, genre, sinopsis)'),
      it('ebase64 dbase64', 'ebase64 / dbase64 <teks>', 'teks <-> base64 (sama seperti !base64 enc / dec)'),
      it('ehex dhex', 'ehex / dhex <teks>', 'teks <-> kode hex'),
      it('readmore', 'readmore teks depan | teks tersembunyi', 'pesan dengan "Baca selengkapnya"'),
      it('toviewonce', 'toviewonce', 'balas foto/video, dikirim ulang sebagai sekali lihat'),
      it('ipchecker', 'ipchecker <ip/domain>', 'sama seperti !cekip'),
    ]),
    cat('🎨', 'Stiker, Meme & PDF Baru', 'Beberapa memakai layanan gratis pihak ketiga (ada cadangannya, tapi bisa berhenti kalau layanannya berubah).', [
      it('iqc quotechat', 'iqc <teks> | jam | baterai | kanan', 'screenshot iPhone realistis: status bar, chat kabur, reaksi, gelembung, menu tekan-lama. Contoh: iqc Halo | 21.20 | 85 | kanan. Balas pesan tanpa teks = kutip pesan itu'),
      it('qcwa', 'qcwa <teks>', 'stiker quote chat gaya gelembung hijau WhatsApp (atau balas pesan)'),
      it('trigger triggered', 'trigger', 'stiker/GIF "triggered" dari foto yang dikirim/dibalas, atau foto profil orang yang di-tag/dibalas'),
      it('fakereply', 'fakereply @orang | pesan dikutip | balasan', 'balasan bot dengan kutipan pesan palsu (hanya untuk bercanda)'),
      it('meme', 'meme', 'meme acak'),
      it('ppcp', 'ppcp [tema]', 'sepasang foto profil couple dari Pinterest, foto selalu beda. Tema contoh: anime, korean'),
      it('topdf pdf', 'topdf', 'kirim/balas foto atau teks, dijadikan file PDF'),
    ]),
    cat('🛠️', 'Tools & Seru Tambahan', 'Gambar tulisan tangan digambar langsung oleh aplikasi Android. !infogempa dan !ytsearch memakai data online.', [
      it('nulis', 'nulis <teks>', 'teks jadi tulisan tangan di buku tulis (atau balas pesan)'),
      it('folio', 'folio <teks>', 'tulisan tangan di kertas folio bergaris margin ganda'),
      it('kodebahasa', 'kodebahasa', 'daftar kode bahasa untuk !translate dan !tts'),
      it('enc encrypt', 'enc sandi | teks', 'kunci teks jadi kode rahasia'),
      it('dec decrypt', 'dec sandi | kode', 'buka kode rahasia dari !enc'),
      it('infogempa', 'infogempa', 'gempa terbaru dari BMKG'),
      it('ytsearch', 'ytsearch <kata kunci>', 'cari video YouTube'),
      it('cekperangkat', 'cekperangkat', 'balas pesan orang: tebak dia pakai Android/iPhone/Web (perkiraan)'),
      it('totag', 'totag', 'balas pesan teks: dikirim ulang dengan mention semua anggota', true),
      it('kickme', 'kickme', 'keluarkan diri sendiri dari grup (bot harus admin)', true),
      it('groupinfo', 'groupinfo', 'sama seperti !infogrup', true),
    ]),
    cat('📎', 'Tools Tambahan 2', '', [
      it('toptv', 'toptv (balas video)', 'kirim ulang video sebagai video bulat (PTV)'),
      it('ptvtovideo', 'ptvtovideo (balas video bulat)', 'ubah video bulat jadi video biasa'),
      it('cekchannel', 'cekchannel <link saluran>', 'info saluran WhatsApp'),
      it('runtime', 'runtime', 'sudah berapa lama bot menyala'),
      it('report', 'report <pesan>', 'kirim laporan/saran ke owner'),
      it('changelog', 'changelog', 'fitur yang baru ditambah'),
    ]),
    cat('🧮', 'Tools Baru', 'Murni hitungan di dalam bot, tanpa internet.', [
      it('ceknik', 'ceknik <16 digit>', 'baca pola NIK: provinsi, tanggal lahir, gender'),
      it('cekplat', 'cekplat B 1234 XYZ', 'daerah asal plat nomor'),
      it('undercover uc', 'uc buat | join | mulai | vote <no> | tebak <kata>', 'game tebak penyusup 4-12 pemain: kata rahasia lewat DM, ada Undercover & Mr. White', true),
      it('pengadilan mahkamah', 'pengadilan @orang <tuduhan> | bela | putusan | batal | status | rekor', 'sidang lucu-lucuan di grup: ada terdakwa, jaksa, pembela, juri, dan hakim Romabot yang ketok palu + hukuman konyol', true),
      it('bersalah bebas', 'bersalah / bebas', 'suara juri di pengadilan (rahasia sampai palu diketok)', true),
      it('saksi', 'saksi <ucapan>', 'bicara di sidang pengadilan (saksi, jaksa, pembela, atau terdakwa)', true),
      it('keberatan', 'keberatan', 'ajukan keberatan di sidang, hakim yang memutuskan', true),
      it('event acara agenda', 'event <judul> | <waktu> | <tempat>', 'bikin acara + RSVP: anggota konfirmasi, bot ingatkan 1 jam sebelum & saat mulai. Waktu: besok 19:00, sabtu 20:00, 05-12 19:30, 2j', true),
      it('ikut mungkin gabisa', 'ikut / mungkin / gabisa [no]', 'konfirmasi kehadiran acara', true),
      it('hapusevent', 'hapusevent <no>', 'hapus acara (pembuat / owner)', true),
      it('jadwalsholat sholat jadwalsolat', 'jadwalsholat <kota>', 'jadwal sholat hari ini + hitung mundur sholat berikutnya (±60 kota Indonesia, tanpa internet)'),
      it('kotasholat', 'kotasholat', 'daftar kota jadwal sholat'),
      it('zakat', 'zakat maal|profesi <jumlah> <harga emas/gram>', 'hitung nisab dan zakat 2,5%'),
      it('bunga', 'bunga <pokok> <% per tahun> <tahun>', 'bunga majemuk vs bunga tunggal'),
      it('persamaan', 'persamaan <a> <b> <c>', 'akar persamaan kuadrat ax²+bx+c=0 + puncak parabola'),
      it('fibonacci', 'fibonacci <n>', 'bilangan Fibonacci ke-n (sampai 500)'),
      it('kabisat', 'kabisat [tahun]', 'cek tahun kabisat'),
      it('bbi', 'bbi <tinggi cm> <L/P>', 'berat badan ideal (Broca + rentang BMI sehat)'),
      it('pecahan', 'pecahan 1/2 + 1/3', 'sederhanakan / hitung pecahan (+ - * :)'),
      it('caesar', 'caesar <geser> <teks>', 'sandi Caesar (geser negatif untuk membuka)'),
      it('rot13', 'rot13 <teks>', 'sandi ROT13'),
      it('biner debiner', 'biner <teks> / debiner <bit>', 'teks ke biner dan sebaliknya'),
      it('urlenc urldec', 'urlenc <teks> / urldec <teks>', 'URL encode / decode'),
      it('spasiteks', 'spasiteks <teks>', 'h a l o  b e g i n i'),
      it('zalgo', 'zalgo <teks>', 't̷e̴k̸s̶ ̷s̵e̸r̷a̸m̶'),
    ]),
    cat('🎭', 'Seru Grup Tahap 8', 'Khusus di grup.', [
      it('spy matamata', 'spy → spy join / mulai / tuduh @orang / tebak <lokasi>', 'Siapa Mata-matanya? Lokasi rahasia dikirim lewat chat pribadi bot (pemain harus pernah chat bot)', true),
      it('kabinet', 'kabinet', 'bentuk kabinet lucu dari anggota grup dengan jabatan ngawur', true),
      it('tilang', 'tilang @orang', 'surat tilang bercanda dengan pelanggaran dan denda ngawur', true),
      it('kursipanas', 'kursipanas [@orang]', 'pilih anggota acak untuk menjawab pertanyaan jujur', true),
    ], true),
    cat('🛡️', 'Keamanan Anggota', 'Bisa dipakai semua anggota (admin kebal).', [
      it('lapor', 'lapor (balas pesan)', 'laporkan pesan ke admin; 3 pelapor berbeda = pesan dihapus', true),
      it('votekick', 'votekick @orang', 'patungan suara untuk mengeluarkan anggota (admin/owner/bot kebal)', true),
    ], true),
    cat('🕹️', 'Game Baru', 'Koin Roma 🪙 didapat dari kemenangan. Bisa dimatikan admin lewat !gamemode off.', [
      it('ranjau minesweeper', 'ranjau → ranjau A3 / ranjau f A3', 'minesweeper 7×7, kotak pertama dijamin aman'),
      it('2048', '2048 → 2048 w/a/s/d', 'geser dan gabungkan angka sampai 2048'),
      it('c4 connect4', 'c4 @lawan → c4 <kolom 1-7>', 'Connect 4 berdua di grup', true),
      it('jembatan', 'jembatan <taruhan> → kiri/kanan/ambil', 'jembatan kaca 6 langkah, pengali sampai ×15 (koin)'),
      it('reflex', 'reflex', 'ramai-ramai: siapa tercepat ketik GAS setelah lampu hijau', true),
      it('bom bomwaktu kentang', 'bom [mulai|status|stop]', 'ramai-ramai: bom/kentang panas dioper-oper, yang memegang saat meledak gugur (3-12 pemain, perisai 🛡️)', true),
      it('tikus', 'tikus [stop]', 'ramai-ramai: tikus 🐹 menutupi satu angka di papan 3x3, ketik angka yang hilang paling cepat (10 ronde, ada tikus emas 🌟)', true),
      it('kapal kp', 'kapal → kapal B3', 'kapal perang solo: tembak 3 kapal tersembunyi di laut 6x6 dengan 14 peluru (boleh banyak koordinat sekaligus)'),
      it('pig', 'pig → lempar / simpan', 'dadu nekat lawan Romabot: kumpulkan 50 poin, tapi dadu 1 menghanguskan giliranmu'),
      it('katalarang', 'katalarang [mulai|status|stop]', 'ramai-ramai: ada 1 kata terlarang, yang keceplosan mengetiknya gugur; Romabot memancing dengan pertanyaan jebakan (3-20 pemain)', true),
      it('ular', 'ular → ular ddsswwa', 'snake: kirim banyak langkah w/a/s/d sekaligus, makan 🍎, rekor tersimpan (ular top)'),
      it('lelang', 'lelang <harga awal> <barang> → bid <jumlah>', 'lelang di grup pakai koin Roma 🪙: penawar tertinggi membayar ke penjual, ditutup bila 40 detik tanpa tawaran baru', true),
      it('tepat', 'tepat [detik] → gas / stop', 'tebak waktu: ketik gas lalu stop tepat di detik target, selisih terkecil menang (+30 🪙)'),
      it('memori', 'memori', 'ingat urutan emoji yang menghilang, makin lama makin panjang'),
      it('tebakwarna', 'tebakwarna → tebakwarna <angka>', 'hitung jumlah kotak warna tertentu, siapa cepat dapat koin'),
      it('mathrush', 'mathrush → mathrush <angka>', 'soal hitung cepat 60 detik, makin cepat makin banyak koin'),
      it('kotakmisteri', 'kotakmisteri <1-3>', 'pilih 1 dari 3 kotak (20 koin): kosong, 10, atau 50 koin'),
      it('taruhkoin', 'taruhkoin <kepala|ekor> <jumlah>', 'tebak lempar koin, menang = taruhan dobel (10-500 koin)'),
      it('artiemoji', 'artiemoji → artiemoji <jawaban> / hint', 'tebak arti kombinasi emoji, hadiah 15 koin'),
      it('rodaroma', 'rodaroma', 'putar roda hadiah (25 koin): bangkrut sampai jackpot 250 koin'),
      it('duelkoin', 'duelkoin @teman <taruhan> → duelkoin terima / tolak', 'adu nasib 50:50 dengan teman di grup', true),
      it('tinggirendah', 'tinggirendah <taruhan> → tinggi / rendah / ambil', 'tebak kartu berikutnya, tiap benar hadiah ×1,4, ambil kapan saja'),
      it('hero petualang', 'hero → hero berburu | boss | istirahat | toko | beli <no>', 'RPG petualang: lawan monster, naik level, beli senjata & zirah, hadiah koin (data tersimpan)'),
      it('balapkuda', 'balapkuda → balapkuda <1-5> <jumlah>', 'balapan 5 kuda ramai-ramai, pasang taruhan lalu tonton balapannya, menang ×4', true),
      it('labirin', 'labirin → labirin dddssd', 'cari jalan keluar labirin acak, gerak w/a/s/d (boleh banyak sekaligus)'),
    ]),
    cat('🧰', 'Berguna Sehari-hari', 'Bisa dipakai siapa saja, di grup maupun chat pribadi.', [
      it('ingatkan', 'ingatkan <waktu> <pesan>', 'pengingat. Waktu: 30m, 2j, 1j30m, 3d, atau jam WIB seperti 14:30 (alias: !remind)'),
      it('daftaringat', 'daftaringat', 'lihat pengingat aktifmu (alias: !pengingat)'),
      it('hapusingat', 'hapusingat <no|semua>', 'batalkan pengingat'),
      it('catat', 'catat <teks>', 'simpan catatan pribadi, maksimal 30 (alias: !note)'),
      it('catatan', 'catatan', 'lihat semua catatanmu (alias: !notes)'),
      it('hapuscatat', 'hapuscatat <no|semua>', 'hapus catatan'),
      it('konversi', 'konversi 10 km mi', 'ubah satuan: panjang, berat, volume, suhu, data, kecepatan, luas (alias: !convert)'),
      it('umur', 'umur 17-08-1995', 'hitung umur lengkap dan hari menuju ulang tahun (alias: !usia)'),
      it('bagirata', 'bagirata <total> <orang> [servis%] [pajak%]', 'bagi tagihan / patungan (alias: !patungan)'),
      it('terjemah', 'terjemah [bahasa] <teks>', 'terjemahkan teks atau balas pesan, mis. !terjemah inggris selamat pagi (alias: !tr)'),
      it('pw', 'pw [panjang]', 'buat kata sandi acak yang kuat, khusus chat pribadi (alias: !sandi)'),
      it('bmi', 'bmi <berat kg> <tinggi cm>', 'hitung indeks massa tubuh dan berat ideal'),
      it('cicilan', 'cicilan <pokok> <bunga%/thn> <bulan>', 'simulasi cicilan bunga efektif dan flat (alias: !kredit)'),
      it('diskon', 'diskon <harga> <persen> [persen2]', 'hitung harga setelah diskon, bisa bertingkat'),
      it('hitungmundur', 'hitungmundur <tgl-bln[-thn]> [acara]', 'berapa hari lagi menuju suatu tanggal (alias: !countdown)'),
      it('kalender', 'kalender [bulan] [tahun]', 'kalender bulan ini atau bulan lain (alias: !cal)'),
      it('base64', 'base64 enc|dec <teks>', 'ubah teks ke base64 atau membacanya kembali (alias: !b64)'),
      it('gayateks', 'gayateks <teks>', '10 gaya huruf keren untuk nama, bio, atau status (alias: !fancy)'),
      it('hitungkata', 'hitungkata [teks]', 'hitung kata, huruf, kalimat, dan waktu baca (bisa balas pesan)'),
      it('singkat', 'singkat <link>', 'pendekkan link panjang (alias: !shortlink)'),
      it('kas kasmasuk kaskeluar', 'kas [masuk|keluar|riwayat|batal|reset]', 'buku kas grup atau pribadi, tersimpan. Contoh: !kas masuk 50rb iuran Budi (mencatat khusus admin di grup). Singkatan: !kasmasuk / !kaskeluar'),
      it('absen', 'absen mulai <judul> / selesai', 'daftar hadir grup (admin yang buka dan tutup), lihat daftar dengan !absen'),
      it('hadir izin sakit', 'hadir / izin / sakit [catatan]', 'isi kehadiranmu saat absen dibuka'),
      it('terbilang', 'terbilang <angka>', 'ubah angka jadi tulisan, mis. 1250000 jadi satu juta dua ratus lima puluh ribu'),
      it('romawi', 'romawi <angka|romawi>', 'konversi angka dan angka romawi dua arah (alias: !roman)'),
      it('hari', 'hari <tgl-bln-thn>', 'nama hari + pasaran Jawa (weton) dan neptu suatu tanggal (alias: !weton)'),
      it('persen', 'persen 20 dari 150 | 30 per 120 | 100 ke 125', 'hitung persentase: bagian, perbandingan, naik/turun'),
      it('urut', 'urut a, b, c', 'acak urutan daftar untuk giliran atau presentasi (alias: !kocok)'),
      it('piket', 'piket [hari] a, b, c', 'jadwal piket bergilir mulai hari ini (alias: !jadwalpiket)'),
      it('zona', 'zona [20:00 wib]', 'jam sekarang di berbagai kota, atau konversi jam antar zona'),
    ]),
    cat('🧰', 'Tools Baru', 'Semua jalan tanpa internet. Teks panjang bisa dibalas langsung (reply) dengan perintahnya.', [
      it('hijriyah hijri', 'hijriyah [17-08-2026] / hijriyah h 1 9 1447', 'kalender Hijriah: hari ini, Masehi ke Hijriah dan sebaliknya, plus hari besar Islam berikutnya (alias: !hijri)'),
      it('weton', 'weton [17-08-1945]', 'weton Jawa (hari + pasaran), neptu, dan tanggal weton jatuh lagi'),
      it('ekstrak extract', 'ekstrak <link|email|nomor|angka|hashtag|mention>', 'ambil semua link/email/nomor HP/angka dari pesan panjang (balas pesannya), duplikat digabung'),
      it('baris', 'baris <dedup|urut|urutz|balik|acak|nomor|bersih|hitung|gabung|pisah>', 'alat untuk daftar (satu item per baris): hapus duplikat, urutkan, beri nomor, rapikan, hitung, gabung/pisah koma. Bisa balas pesan berisi daftar'),
      it('tagihan splitbill', 'tagihan pajak10 service5 diskon20rb → Andi: nasi 25rb, es 5rb', 'bagi tagihan makan per orang sesuai pesanan masing-masing, plus pajak/service/diskon/ongkir dan baris "bersama" dibagi rata (alias: !splitbill)'),
    ]),
    cat('🧮', 'Tools Hitung & Teks', 'Semua jalan tanpa internet. Angka uang boleh ditulis 50rb, 1,5jt, atau 75k.', [
      it('statistik stat', 'statistik 80 75 90 60', 'rata-rata, median, modus, terkecil/terbesar, simpangan baku (alias: !stat)'),
      it('fpbkpk fpb kpk', 'fpbkpk 12 18 30', 'cari FPB dan KPK dari beberapa angka (alias: !fpb, !kpk)'),
      it('prima faktorisasi', 'prima <angka>', 'cek bilangan prima + faktorisasi prima (alias: !faktorisasi)'),
      it('faktorial', 'faktorial <0-500>', 'hitung faktorial, mis. !faktorial 20'),
      it('basis konversibasis', 'basis <angka> <dari> <ke>', 'konversi basis 2-36, mis. !basis 255 10 2 atau !basis ff 16 10 (alias: !konversibasis)'),
      it('luas bangundatar', 'luas <bentuk> <ukuran>', 'luas & keliling persegi, persegipanjang, lingkaran, segitiga, trapesium, jajargenjang, mis. !luas lingkaran 7'),
      it('hargajual margin', 'hargajual <modal> <untung%> [jumlah]', 'hitung harga jual, laba, dan margin untuk jualan, mis. !hargajual 15rb 30 20 (alias: !margin)'),
      it('bensin biayabensin', 'bensin <km> <km/liter> [harga]', 'biaya bensin perjalanan, termasuk pulang-pergi (alias: !biayabensin)'),
      it('airminum minumair', 'airminum <berat kg>', 'perkiraan kebutuhan air minum per hari (alias: !minumair)'),
      it('jamtidur tidurideal', 'jamtidur 05:30', 'jam tidur ideal berdasarkan siklus 90 menit supaya bangun segar (alias: !tidurideal)'),
      it('ipk hitungipk', 'ipk A:3 B+:2 3.5:4', 'hitung IPK/IPS dari nilai huruf atau angka beserta sks (alias: !hitungipk)'),
      it('warna kodewarna', 'warna #ff8800', 'info warna: HEX, RGB, HSL, tingkat terang (alias: !kodewarna)'),
      it('hashing', 'hashing <md5|sha1|sha256|sha512> <teks>', 'hash teks, bisa balas pesan'),
      it('uuidgen', 'uuidgen [jumlah]', 'buat UUID acak (maks 10)'),
      it('infowarna', 'infowarna #ff8800 / 255 136 0', 'ubah warna ke HEX, RGB, dan HSL'),
      it('selisihhari', 'selisihhari <tgl> [tgl kedua]', 'selisih hari antar tanggal (tanpa tanggal kedua = dari hari ini)'),
      it('ukuranfile', 'ukuranfile <angka> <b|kb|mb|gb|tb>', 'konversi ukuran data'),
      it('cekbmr', 'cekbmr pria|wanita <kg> <cm> <umur> [1-5]', 'hitung kebutuhan kalori harian'),
      it('tulisbalik', 'tulisbalik <teks>', 'balik tulisan dari belakang, bisa balas pesan'),
      it('tabelkali', 'tabelkali <angka> [sampai]', 'tabel perkalian'),
      it('rataangka', 'rataangka 80 75 90', 'rata-rata, median, modus, min, maks dari daftar angka'),
      it('ilmiah', 'ilmiah sqrt(144)+2^10', 'kalkulator ilmiah: akar, pangkat, sin/cos/tan, log, faktorial, persen, pi (ketik !ilmiah saja untuk daftar)'),
      it('jwtdecode', 'jwtdecode <token>', 'bedah isi token JWT + cek kedaluwarsa (tanpa verifikasi)'),
      it('kekuatanpw', 'kekuatanpw <password>', 'nilai kekuatan password, perkiraan waktu bobol, dan saran'),
      it('unixtime', 'unixtime [angka | dd-mm-yyyy jam:menit]', 'ubah unix timestamp ↔ tanggal WIB'),
      it('subnet', 'subnet 192.168.1.10/24', 'kalkulator subnet IPv4: netmask, broadcast, rentang host'),
      it('palet', 'palet #ff6a00', 'palet warna harmonis: komplementer, analog, triadik, gradasi'),
      it('bandingteks', 'bandingteks teks 1 | teks 2', 'seberapa mirip dua teks, dalam persen'),
      it('bedahurl', 'bedahurl <link>', 'pecah link jadi domain, path, parameter + peringatan link mencurigakan'),
      it('cekregex', 'cekregex /pola/g | teks', 'uji regex dan lihat semua yang cocok'),
      it('hashteks hash', 'hashteks <md5|sha1|sha256|sha512> <teks>', 'buat hash dari teks (alias: !hash)'),
      it('uuid', 'uuid [jumlah 1-10]', 'buat UUID acak'),
      it('rapikanjson jsonfmt', 'rapikanjson <json>', 'rapikan dan cek JSON, bisa balas pesan (alias: !jsonfmt)'),
      it('lorem loremipsum', 'lorem [paragraf 1-5]', 'teks contoh Lorem Ipsum untuk desain (alias: !loremipsum)'),
      it('slug', 'slug <teks>', 'ubah teks jadi slug URL, mis. halo-dunia'),
      it('hmac', 'hmac <sha256|sha1|sha512> <kunci> <teks>', 'HMAC (tanda tangan teks dengan kunci rahasia), hasil hex & base64'),
      it('cron', 'cron */15 8-17 * * 1-5', 'jelaskan ekspresi cron + 5 jadwal jalan berikutnya (WIB)'),
      it('waktudunia jamdunia', 'waktudunia [kota ...]', 'jam sekarang di kota-kota dunia (tokyo, london, newyork, dst.)'),
      it('casing', 'casing <camel|snake|kebab|pascal|constant|title> <teks>', 'ubah gaya penulisan nama variabel/judul'),
      it('analisateks', 'analisateks <teks>', 'statistik teks: kata, kalimat, waktu baca, kata terbanyak (bisa balas pesan)'),
      it('luhn', 'luhn <nomor>', 'cek checksum Luhn untuk nomor kartu/ID (hanya hitung, tidak disimpan)'),
      it('csvjson', 'csvjson (balas pesan CSV)', 'ubah CSV jadi JSON, tipe angka dikenali otomatis'),
      it('jsoncsv', 'jsoncsv (balas pesan JSON)', 'ubah JSON daftar objek jadi CSV'),
      it('jsonget', 'jsonget data.items[0].nama <json>', 'ambil satu nilai dari JSON lewat jalur'),
      it('matriks', 'matriks <det|inv|trans|kali> 1 2; 3 4', 'determinan, invers, transpos, perkalian matriks sampai 6×6'),
      it('hexteks', 'hexteks <enc|dec> <teks>', 'ubah teks ↔ hex'),
      it('tweet', 'tweet <teks> | <nama> | <@user> | <jam> | <repost> | <suka>', 'gambar tangkapan layar tweet (bisa balas pesan)'),
      it('tweetgelap', 'tweetgelap <teks> | <nama> | <@user>', 'gambar tweet versi mode gelap'),
      it('notif', 'notif <isi> | <aplikasi> | <judul>', 'gambar notifikasi ala iOS'),
      it('quote kutipan', 'quote <kutipan> | <penulis> | <warna 1-7>', 'kartu kutipan berwarna siap dibagikan (alias: !kutipan)'),
      it('sertifikat', 'sertifikat <nama> | <alasan> | <tanggal>', 'sertifikat penghargaan lucu-lucuan'),
      it('ytkomen', 'ytkomen <komentar> | <nama> | <waktu> | <like>', 'gambar komentar YouTube mode gelap'),
      it('patungan', 'patungan <total> <jumlah orang> [pajak10] [service5] [bulat]', 'bagi tagihan ramai-ramai, pajak & service, bisa dibulatkan'),
      it('nabung', 'nabung <target> <bulan> [sudah terkumpul]', 'hitung berapa harus menabung per bulan/minggu/hari'),
      it('kocok', 'kocok <daftar dipisah koma>', 'acak urutan sebuah daftar'),
      it('roda', 'roda <opsi dipisah koma>', 'putar roda, pilih satu dari beberapa opsi'),
      it('giliran', 'giliran [jumlah]', 'acak urutan giliran anggota grup (di grup saja)'),
      it('namaunik', 'namaunik <nama>', 'variasi nama gamertag/username dari sebuah nama'),
      it('jadwalbelajar', 'jadwalbelajar <mapel, ...> | <jam mulai> | <menit>', 'susun jadwal belajar seminggu dari daftar mapel'),
      it('balikteks reversetext', 'balikteks <teks>', 'balik urutan huruf teks, bisa balas pesan (alias: !reversetext)'),
      it('ulangteks repeat', 'ulangteks <jumlah> <teks>', 'ulang teks berkali-kali, maksimal 50 (alias: !repeat)'),
      it('selisihtanggal datediff', 'selisihtanggal 17-08-2026 [tgl2]', 'selisih dua tanggal dalam hari dan tahun-bulan-hari (alias: !datediff)'),
      it('tambahhari tglplus', 'tambahhari <hari> [tgl]', 'tanggal setelah (atau sebelum, pakai minus) sekian hari (alias: !tglplus)'),
      it('anagram', 'anagram <kata>', 'acak huruf sebuah kata jadi beberapa susunan'),
    ]),
    cat('🗒️', 'Catatan Pintar', 'Tersimpan dan tidak hilang walau bot restart. Catatan utang, target, dan habit bersifat pribadi per orang.', [
      it('utang hutang piutang', 'utang [saya|dia|lunas|hapus]', 'buku utang piutang: !utang saya Budi 50rb makan (kamu berutang), !utang dia Ani 1,5jt (Ani berutang), !utang lunas 1 (alias: !hutang, !piutang)'),
      it('target tabungan', 'target [baru|nabung|tarik|hapus]', 'tabungan target dengan bar progres, maks 10 target: !target baru Beli HP 3jt, !target nabung 1 500rb (alias: !tabungan)'),
      it('habit kebiasaan', 'habit [tambah|centang|batal|hapus]', 'pelacak kebiasaan harian lengkap dengan hitungan beruntun: !habit tambah olahraga, !habit centang 1 (alias: !kebiasaan)'),
    ]),
    cat('🏹', 'Seru Solo & Koin', 'Main sendiri, cocok juga di chat pribadi. Memakai Koin Roma 🪙 (lihat !dompet). Cuma seru-seruan, koin tidak berharga di luar bot.', [
      it('dnd rolldadu', 'dnd <NdM[+X]>', 'lempar dadu ala RPG, mis. !dnd 2d6+3 atau !dnd 1d20 (alias: !rolldadu)'),
      it('namaninja namajepang', 'namaninja <nama>', 'nama ninja + gelar lucu, hasil selalu sama untuk nama yang sama (alias: !namajepang)'),
      it('zodiakcocok cekcocokzodiak', 'zodiakcocok leo aries', 'persen kecocokan dua zodiak (alias: !cekcocokzodiak)'),
      it('gachahewan gachapet', 'gachahewan', 'tarik gacha hewan, rarity dari Umum sampai Legenda (alias: !gachapet)'),
      it('berburu hunt', 'berburu', 'berburu ke hutan, hasil dijual jadi koin, bisa lagi tiap 15 menit (alias: !hunt)'),
      it('lemparkoin tkoin', 'lemparkoin <taruhan> <kepala|ekor>', 'taruhan koin 10-1000, menang 2x, ada peluang kalah (alias: !tkoin)'),
      it('slotkoin', 'slotkoin <taruhan 10-500>', 'mesin slot pakai koin: tiga sama 5x, 7️⃣7️⃣7️⃣ 20x, dua sama modal kembali'),
      it('hilo', 'hilo [mulai|naik|turun|stop]', 'tebak kartu berikutnya lebih tinggi atau rendah; makin beruntun makin besar hadiah koin, 8 benar = bonus besar'),
    ]),
    cat('🎊', 'Seru di Grup 2', 'Khusus di grup. Semuanya cuma seru-seruan!', [
      it('undian undi', 'undian <jumlah pemenang> [hadiah]', 'undi pemenang acak dari anggota grup (admin tidak ikut, tambah +admin kalau mau ikut) (alias: !undi)', true),
      it('ultah birthday', 'ultah [set|list|hapus]', 'daftar ulang tahun anggota grup: !ultah set 17-08, !ultah (siapa berikutnya), !ultah list (alias: !birthday)', true),
    ], true),
    cat('🏆', 'Kuis & Level', 'Jawab dengan mengetik langsung di chat, benar dapat XP.', [
      it('trivia', 'trivia', 'kuis pengetahuan umum'),
      it('scramble', 'scramble', 'tebak kata yang hurufnya diacak'),
      it('tebakemoji', 'tebakemoji', 'tebak arti emoji'),
      it('tekateki', 'tekateki', 'teka-teki asah otak'),
      it('tebak jawab', 'tebak <angka> / jawab <angka>', 'jawab permainan !tebakangka (tebak) dan kuis !math (jawab)'),
      it('hint nyerah', 'hint / nyerah', 'minta petunjuk (XP jadi setengah) / menyerah dan akhiri kuis'),
      it('level', 'level', 'cek level dan XP kamu'),
      it('leaderboard', 'leaderboard', '10 peringkat teratas'),
      it('menutebak', 'menutebak', '34 jenis tebak-tebakan lainnya'),
    ]),
    cat('🎮', 'Game Seru Tambahan', 'Jawab dengan mengetik langsung di chat, benar dapat XP. !hint minta petunjuk, !nyerah menyerah.', [
      it('asahotak', 'asahotak', 'teka-teki logika untuk mengasah otak'),
      it('caklontong', 'caklontong', 'teka-teki lawak ala plesetan, jawabannya bisa nyeleneh'),
      it('siapakahaku', 'siapakahaku', 'tebak tokoh (pahlawan, tokoh kartun, dll.) dari 3 petunjuk'),
      it('susunkata', 'susunkata', 'susun huruf acak menjadi satu kata (ada kategorinya)'),
      it('susunkalimat', 'susunkalimat', 'susun kata acak menjadi kalimat yang benar'),
      it('susunlirik', 'susunlirik', 'urutkan baris lirik lagu daerah/nasional, jawab dengan urutan nomor'),
      it('tebakgambar', 'tebakgambar', 'tebak istilah dari gabungan emoji; kalau owner sudah mengisi bank foto (!soalfoto), yang keluar foto asli yang diburamkan'),
      it('tebaklogo', 'tebaklogo', 'tebak merek terkenal dari ciri-ciri logonya'),
      it('tebaklagu', 'tebaklagu', 'tebak lagu Indonesia dari petunjuk penyanyi dan tahun'),
      it('tebaklaguanime', 'tebaklaguanime', 'tebak lagu opening/ending anime dari petunjuk'),
      it('tebaklagukpop', 'tebaklagukpop', 'tebak lagu K-Pop dari petunjuk grup dan tahun'),
      it('family100 fam100', 'family100', 'survei seratus orang: semua anggota chat berebut menjawab, !family100 stop untuk berhenti'),
      it('menugame', 'menugame', 'daftar game seru tambahan'),
    ]),
    cat('🎵', 'Musik & Unduh', 'Setelah video terkirim, balas pertanyaan Romabot dengan "ya" untuk mengubahnya jadi audio.', [
      it('play', 'play <judul lagu>', 'cari lagu di Deezer (cepat, pratinjau 30 detik) lalu kirim audionya (alias: !lagu)'),
      it('playvn', 'playvn <judul lagu>', 'sama seperti play tapi dikirim sebagai pesan suara (voice note)'),
      it('ttvideo', 'ttvideo <kata kunci>', 'cari video TikTok lalu kirim videonya (tanpa watermark kalau ada)'),
      it('ttacak', 'ttacak <kata kunci>', 'kirim video TikTok acak dari hasil pencarian, kata kunci sama hasilnya beda-beda'),
      it('tttest cektiktok', 'tttest', 'cek apakah fitur TikTok (play, ttvideo, dll.) bisa dipakai sekarang: pencarian, unduh musik, unduh video (alias: !cektiktok)'),
      it('ttcari', 'ttcari <kata kunci>', 'daftar 8 video TikTok teratas (pembuat, durasi, jumlah tonton) tanpa mengunduh'),
      it('lirik', 'lirik <judul lagu>', 'cari lirik lagu (alias: !lyrics)'),
      it('download', 'download <link>', 'unduh video/foto dari TikTok, YouTube, X, dan situs lain'),
      it('download', 'download mp3 <link>', 'ambil audionya saja'),
    ]),
    cat('👥', 'Anggota Grup', '', [
      it('infogrup', 'infogrup', 'info lengkap grup ini'),
      it('afk', 'afk [alasan]', 'tandai kamu sedang AFK'),
      it('cekwarn', 'cekwarn [@orang]', 'lihat jumlah peringatan'),
      it('joinga', 'joinga', 'ikut giveaway'),
      it('vote', 'vote <nomor>', 'ikut voting poll'),
      it('pollresult', 'pollresult', 'lihat hasil poll'),
    ], true),
    cat('🤖', 'Chat AI', 'Balas (reply) sebuah pesan dengan !ai untuk merangkum atau menjelaskannya.', [
      it('ai', 'ai <pertanyaan>', 'tanya apa saja ke Romabot AI (alias: !tanya, !ask)'),
      it('ai', 'ai reset', 'mulai topik baru'),
      it('rangkum summary recap', 'rangkum [jumlah] / rangkum <link>', 'rangkum obrolan terakhir (10-300 pesan), balas pesan panjang dengan !rangkum, atau !rangkum <link artikel>'),
    ]),
    cat('✍️', 'AI Teks', 'Butuh Chat AI (API key diisi owner). Bisa tulis teksnya langsung atau balas sebuah pesan.', [
      it('koreksi grammar', 'koreksi <teks>', 'perbaiki ejaan & tata bahasa'),
      it('parafrase rewrite', 'parafrase <teks>', 'tulis ulang kalimat dengan kata lain'),
      it('jelasin5 eli5', 'jelasin5 <topik>', 'jelaskan sesuatu dengan bahasa super simpel'),
      it('artikata arti', 'artikata <kata>', 'arti kata/istilah/bahasa gaul + contoh kalimat'),
      it('suratizin', 'suratizin <keterangan>', 'bikin surat izin sekolah/kerja, mis. !suratizin sakit demam 2 hari, kelas 9B'),
      it('bikincaption', 'bikincaption <topik>', '3 ide caption medsos + hashtag'),
      it('saranbalas balasin', 'saranbalas', 'balas sebuah pesan dengan ini, dapat 3 pilihan balasan'),
      it('puisi', 'puisi <topik>', 'bikin puisi pendek'),
    ]),
  ],

  admin: [
    cat('🚨', 'Keamanan Tambahan', 'Bot harus jadi admin grup. Hanya admin grup dan owner.', [
      it('panic', 'panic / panic off', 'DARURAT: tutup grup + nyalakan semua perlindungan; "off" mengembalikan seperti semula', true),
      it('auditgrup cekkeamanan', 'auditgrup', 'periksa keamanan grup: skor 0-100 + saran perbaikan', true),
      it('jebakan', 'jebakan <kata> / off', 'kata jebakan: yang mengetiknya dikeluarkan (penjaring bot/spammer)', true),
      it('percobaan', 'percobaan <menit> / off', 'anggota baru belum boleh kirim link/media/kontak selama N menit', true),
      it('votekick', 'votekick set <3-20> / on / off', 'atur votekick grup (anggota memakai !votekick @orang)', true),
    ], true),
    cat('🛡️', 'Keamanan', 'Bawaan MATI sampai dinyalakan. Bot harus jadi admin grup.', [
      it('keamanan', 'keamanan [fitur on/off]', 'atur perlindungan grup: judol, virtex, kontak, antiraid, flood, captcha, antibug, apk, phishing, promosi, emoji, nomorasing, updgroup, dll. Tanpa pilihan = lihat status semua fitur'),
      it('keamanan', 'keamanan antibug on/off', 'antibug khusus grup ini: pesan "bug" pembuat WhatsApp macet/crash dihapus, pengirimnya LANGSUNG dikeluarkan + masuk blacklist (bisa juga ditulis !keamanan anti bug on)'),
      it('keamanan', 'keamanan apk on/off', 'hapus file berbahaya dari non-admin (.apk, .exe, .bat, .jar, .scr, .msi, dll.), pengirim diperingatkan'),
      it('keamanan', 'keamanan phishing on/off', 'hapus tautan pemendek/mencurigakan: bit.ly, s.id, domain .xyz/.top/.click, link .apk, scam robux/diamond gratis'),
      it('keamanan', 'keamanan promosi on/off', 'hapus iklan spam: jasa followers/like, pinjol, kerja online gaji besar, investasi cepat untung'),
      it('keamanan', 'keamanan emoji on/off', 'hapus pesan spam emoji (15 emoji atau lebih sekaligus)'),
      it('keamanan', 'keamanan nomorasing on/off', 'anggota baru bernomor di luar Indonesia (+62) otomatis dikeluarkan. Tidak ikut "keamanan semua on", orang yang ditambah admin atau ada di !percaya aman'),
      it('amankan', 'amankan ringan|sedang|ketat|off', 'paket perlindungan sekali ketik. Ringan = bug, virtex, judol, apk, phishing, penipuan, data pribadi. Sedang = ringan + iklan spam, kontak, wa.me/saluran, emoji/flood/berulang, batasan anggota baru, spam tag status. Ketat = sedang + antilink, kata kasar, dewasa, mention massal, forward, caps, captcha, antiraid, updgroup. Tanpa pilihan = lihat penjelasan', true),
      it('keamanan', 'keamanan penipuan on/off', 'hapus pesan modus penipuan: minta kode OTP, "mama minta pulsa", undian/hadiah suruh transfer dulu, klaim bansos/saldo gratis, akun "akan diblokir". Pengirim diperingatkan (3x = kick)'),
      it('keamanan', 'keamanan datapribadi on/off', 'hapus pesan berisi NIK/KTP (16 digit) atau nomor kartu kredit/debit supaya tidak disalahgunakan. Nomor HP tidak ikut dihapus'),
      it('keamanan', 'keamanan anggotabaru on/off', '10 menit pertama anggota baru hanya boleh kirim teks: tautan, media, stiker, kontak, dan forward dihapus (tanpa peringatan, jadi anggota sah tidak kena kick)'),
      it('keamanan', 'keamanan statustag on/off', 'hapus pesan "grup ini disebut di status" (spam tag grup lewat status) dari non-admin, pengirim diperingatkan'),
      it('kickasing', 'kickasing / kickasing ya', 'lihat daftar anggota bernomor luar Indonesia (+62), lalu keluarkan semuanya dengan "kickasing ya". Admin, owner, dan orang di !percaya aman', true),
      it('updgroup', 'updgroup on/off', 'umumkan di grup setiap perubahan: nama, deskripsi, ikon, tautan undangan direset, tutup/buka grup, pengaturan info/tambah anggota, persetujuan masuk, pesan sementara, admin baru/diturunkan (juga bisa !keamanan updgroup on)'),
      it('antilink', 'antilink on/off', 'hapus tautan, 3x peringatan dikeluarkan'),
      it('badword', 'badword add/del/list <kata>', 'daftar kata terlarang buatan admin. Sudah ada 200+ kata kasar bawaan; atur dengan !badword bawaan on/ketat/off, atau !badword buang <kata>'),
      it('slowmode', 'slowmode <detik|off>', 'jeda antar pesan untuk non-admin'),
      it('percaya', 'percaya add/del/list @orang', 'kecualikan orang dari aturan keamanan otomatis'),
    ], true),
    cat('🛠️', 'Admin Grup Tambahan 2', 'Bot harus jadi admin grup untuk tutup/buka. Hanya admin grup dan owner yang bisa memakai.', [
      it('tagacak', 'tagacak <jumlah 1-30> [pesan]', 'tag beberapa anggota acak, cocok buat bagi tugas atau piket', true),
      it('tutupgc', 'tutupgc', 'tutup grup: hanya admin yang bisa mengirim pesan', true),
      it('bukagc', 'bukagc', 'buka grup: semua anggota bisa mengirim pesan', true),
    ], true),
    cat('⚖️', 'Moderasi', '', [
      it('warn', 'warn @orang', 'beri peringatan (3x dikeluarkan)'),
      it('resetwarn', 'resetwarn @orang', 'reset peringatan'),
      it('listwarn', 'listwarn', 'daftar peringatan'),
      it('mute', 'mute @orang [menit]', 'bisukan satu orang: semua pesannya dihapus otomatis selama [menit]. Tanpa menit = sampai !unmute (atau balas pesannya)'),
      it('mute', 'mute [menit]', 'TANPA @orang: bisukan SELURUH grup, semua pesan anggota biasa dihapus selama [menit] (admin, owner, bot tetap bebas). Tanpa menit = sampai !unmute. Bot harus admin'),
      it('unmute', 'unmute @orang', 'cabut mute satu orang'),
      it('unmute', 'unmute', 'tanpa @orang: cabut mute seluruh grup'),
      it('mutebot', 'mutebot [menit]', 'bot didiamkan di grup ini: anggota biasa tidak dilayani (perintah & balasan otomatis diabaikan), admin/owner tetap bisa. Tanpa menit = sampai !unmutebot'),
      it('unmutebot', 'unmutebot', 'bot melayani semua anggota lagi'),
      it('listmuted', 'listmuted', 'status mute grup, status mute bot, dan daftar member yang di-mute beserta sisa waktunya'),
      it('kick', 'kick @orang', 'keluarkan anggota (atau balas pesannya)'),
      it('unwarn', 'unwarn @orang', 'kurangi 1 peringatan'),
      it('setmaxwarn', 'setmaxwarn <1-10>', 'batas peringatan sebelum dikeluarkan (bawaan 3), berlaku untuk !warn dan antilink'),
      it('revoke', 'revoke', 'reset tautan undangan grup lalu kirim tautan baru'),
      it('savekontak', 'savekontak', 'kirim semua anggota grup sebagai file kontak .vcf'),
    ], true),
    cat('🛒', 'Daftar & Transaksi Grup', 'Untuk grup jualan atau catatan. Yang mengubah data khusus admin grup. Data tersimpan walau bot restart.', [
      it('addlist', 'addlist kata | isi', 'tambah item daftar; orang cukup mengetik kata itu untuk melihat isinya', true),
      it('updatelist', 'updatelist kata | isi baru', 'ubah isi item daftar', true),
      it('dellist', 'dellist kata', 'hapus satu item daftar', true),
      it('list', 'list', 'lihat semua kata kunci daftar grup', true),
      it('resetlist', 'resetlist', 'hapus semua daftar grup', true),
      it('proses', 'proses (balas pesanan)', 'tandai pesanan sedang diproses', true),
      it('done', 'done (balas pesanan)', 'tandai transaksi selesai', true),
      it('batal', 'batal (balas pesanan)', 'tandai pesanan dibatalkan', true),
      it('listproses', 'listproses', 'daftar pesanan yang masih diproses', true),
      it('settrx', 'settrx proses/done/batal | teks', 'ubah teks pesan transaksi ({tag} {pesanan} {waktu}; isi reset = bawaan)', true),
    ]),
    cat('🔰', 'Keamanan & Grup Tambahan', 'Bawaan MATI. Bot harus jadi admin grup. Admin grup dan owner tidak terkena aturan.', [
      it('antiwame', 'antiwame on/off', 'hapus tautan wa.me', true),
      it('antilinkchannel', 'antilinkchannel on/off', 'hapus tautan saluran WhatsApp', true),
      it('antisticker', 'antisticker on/off', 'hapus stiker dari anggota biasa', true),
      it('antitagall', 'antitagall on/off', 'hapus pesan mention massal (5 orang atau lebih)', true),
      it('antikontak', 'antikontak on/off', 'hapus kartu kontak', true),
      it('antiluar', 'antiluar on/off', 'anggota baru nomor luar +62 dikeluarkan', true),
      it('antiviewonce', 'antiviewonce on/off', 'hapus pesan sekali lihat dari anggota biasa', true),
      it('antibot', 'antibot on/off', 'bot lain yang ketahuan langsung dikeluarkan', true),
      it('setppgc', 'setppgc (kirim/balas foto)', 'ganti foto grup', true),
      it('reqjoin', 'reqjoin [terima/tolak semua]', 'lihat dan setujui permintaan bergabung', true),
      it('setname setdesc revoke pinmsg', 'setname / setdesc / revoke / pinmsg', 'nama lain dari setnamagrup, setdeskripsi, resetlink, pinpesan', true),
    ], true),
    cat('⚙️', 'Kelola Grup', '', [
      it('gamemode', 'gamemode on/off/status', 'nyalakan atau matikan semua game (kuis, tebak-tebakan, family100, dst.) di grup ini; owner tetap bisa memakainya'),
      it('tutupgrup bukagrup', 'tutupgrup / bukagrup', 'tutup/buka grup (alias: !close / !open)'),
      it('resetlink linkgrup', 'resetlink / linkgrup', 'reset / lihat tautan undangan'),
      it('setnamagrup', 'setnamagrup <nama>', 'ubah nama grup'),
      it('setdeskripsi', 'setdeskripsi <teks>', 'ubah deskripsi grup'),
      it('promote demote', 'promote / demote @orang', 'jadikan / cabut admin'),
      it('listadmin', 'listadmin', 'daftar admin'),
      it('add', 'add 628xxx', 'tambah anggota (bisa banyak, pisah spasi)'),
      it('accall', 'accall', 'terima semua permintaan bergabung'),
      it('tagall hidetag', 'tagall / hidetag [pesan]', 'mention semua anggota (daftar tag dilipat di "Baca selengkapnya"; hidetag tanpa daftar nama)'),
    ], true),
    cat('🧭', 'Keaktifan Anggota', 'Bot menghitung pesan anggota sejak bot ada di grup (data tersimpan walau bot restart). Admin dan orang di !percaya tidak pernah dianggap diam.', [
      it('aktif topaktif', 'aktif [jumlah]', 'anggota paling aktif (boleh dipakai semua anggota) (alias: !topaktif)'),
      it('inaktif sider siders', 'inaktif [hari]', 'daftar anggota yang tidak pernah chat dalam N hari, bawaan 7 (alias: !sider)'),
      it('kickinaktif', 'kickinaktif [hari]', 'keluarkan anggota diam N hari (bawaan 30). Ada daftar konfirmasi dulu, lalu ketik ulang dengan "ya". Maks 25 orang sekali jalan, bot harus admin'),
      it('statgrup statistikgrup', 'statgrup', 'ringkasan grup: anggota, admin, total pesan, teraktif, jadwal'),
    ], true),
    cat('🕙', 'Jadwal & Aturan Grup', 'Semua jam memakai WIB dan berulang tiap hari.', [
      it('jadwalgrup', 'jadwalgrup tutup 22:00 buka 05:00 | off', 'grup ditutup dan dibuka otomatis tiap hari (boleh salah satu saja). Tanpa pilihan = lihat jadwal. Bot harus admin'),
      it('pengumuman', 'pengumuman 07:00 [@semua] <teks>', 'pengumuman otomatis tiap hari pada jam itu, @semua = tag semua anggota. Maks 5 per grup (teks boleh dari pesan yang dibalas)'),
      it('listpengumuman hapuspengumuman', 'listpengumuman / hapuspengumuman <no|semua>', 'lihat / hapus pengumuman terjadwal'),
      it('setaturan aturan rules hapusaturan', 'setaturan <teks> / aturan / hapusaturan', 'simpan aturan grup (atau balas pesan berisi aturan), anggota melihatnya dengan !aturan'),
      it('filter listfilter hapusfilter', 'filter kata | balasan / listfilter / hapusfilter <kata|no|semua>', 'balasan otomatis khusus grup ini (maks 30), @user di balasan = menyebut pengirim. Jeda 15 detik per kata'),
    ], true),
    cat('🔧', 'Pengaturan Grup Lanjutan', 'Bot harus jadi admin grup.', [
      it('pesansementara disappearing', 'pesansementara 24j | 7h | 90h | off', 'atur pesan sementara grup (hilang otomatis)'),
      it('kunciinfo', 'kunciinfo on/off', 'on = hanya admin yang boleh mengubah nama, ikon, dan deskripsi grup'),
      it('approval', 'approval on/off', 'on = anggota baru harus disetujui admin (terima semua: !accall)'),
      it('tambahanggota', 'tambahanggota admin | semua', 'siapa yang boleh menambah anggota'),
    ], true),
    cat('🗑️', 'Hapus Pesan', 'Ketik perintahnya tanpa apa-apa untuk melihat cara pakai.', [
      it('del', 'del', 'hapus 1 pesan: BALAS pesannya lalu ketik !del'),
      it('delall', 'delall @orang', 'hapus SEMUA pesan orang itu (atau balas pesannya / !delall 628xxx)'),
      it('pinpesan', 'pinpesan [1|7|30]', 'sematkan pesan (balas pesannya). !pin sambil membalas pesan tanpa kata kunci juga bisa'),
      it('unpinpesan', 'unpinpesan', 'lepas sematan'),
    ], true),
    cat('🎉', 'Sambutan & Acara', '', [
      it('welcome', 'welcome on/off | set <teks>', 'sambut anggota baru (@user, {grup}). Owner juga bisa dari chat pribadi: bot tanya grup mana'),
      it('goodbye lmsg', 'goodbye|lmsg on/off | set <teks>', 'pesan perpisahan (@user, {grup}). Owner juga bisa dari chat pribadi'),
      it('giveaway endgiveaway', 'giveaway <hadiah> / endgiveaway', 'undi pemenang'),
      it('poll endpoll', 'poll tanya | a | b / endpoll', 'buat / akhiri poll'),
    ], true),
  ],

  owner: [
    cat('🎛️', 'Kontrol Bot', '', [
      it('self', 'self', 'mode self: hanya owner yang dilayani'),
      it('public', 'public', 'mode public: semua orang dilayani'),
      it('onlygroup', 'onlygroup on/off', 'bot hanya melayani di grup'),
      it('onlyindo', 'onlyindo on/off', 'hanya nomor Indonesia (+62)'),
      it('anticall', 'anticall on/off', 'tolak telepon otomatis'),
      it('autoread', 'autoread on/off', 'tandai pesan masuk sudah dibaca'),
      it('autotyping', 'autotyping on/off', 'tampilkan "mengetik..." saat ada pesan'),
      it('markonline', 'markonline on/off', 'status bot selalu online'),
      it('fokus onlyhere hanyadisini', 'fokus on / off / (status)', 'bot HANYA melayani chat tempat kamu mengetik on (pribadi atau grup), chat lain diabaikan total'),
      it('izinchat', 'izinchat', 'ketik di chat/grup lain untuk ikut dilayani saat mode fokus ON'),
      it('cabutchat', 'cabutchat', 'ketik di chat yang diizinkan untuk mencabut izinnya'),
      it('antibanwa', 'antibanwa on/off/ketat/status', 'anti-ban WhatsApp: jeda kirim acak, batas pesan/menit, abaikan spam perintah'),
      it('antistroll', 'antistroll on/off/list/status/batas/cek', 'hapus otomatis stiker bersuara yang berbahaya (bawaan mati, aktifkan per grup dengan mengetik on di grup itu), pengirim di-warn 1-4, lebih dari 4x dikeluarkan. Kalau bot bukan admin, men-tag semua admin + menjelaskan bahaya stikernya'),
    ]),
    cat('💬', 'Balasan Otomatis', '', [
      it('tambah', 'tambah kata | balasan', 'tambah balasan otomatis'),
      it('hapus', 'hapus kata', 'hapus balasan otomatis'),
      it('autoreply', 'autoreply on/off', 'nyalakan/matikan balasan otomatis'),
      it('antidelete', 'antidelete on/off', 'pulihkan pesan yang dihapus'),
      it('cobalt', 'cobalt <alamat server>', 'server unduh untuk situs selain TikTok/YouTube'),
      it('dlapi', 'dlapi | add <alamat {url}> | del <no> | reset', 'kelola API cadangan untuk !download'),
      it('setpromosi', 'setpromosi <link saluran>', 'semua balasan bot tampil diteruskan dari saluran itu (setpromosi off = matikan)'),
    ]),
    cat('🛡️', 'Proteksi Global', 'Berlaku di SEMUA grup, bawaan MATI.', [
      it('proteksi', 'proteksi [on/off]', 'lihat status / nyalakan-matikan ketiganya'),
      it('antispam', 'antispam on/off', 'banjir pesan, pesan sama berulang, stiker spam, iklan di banyak grup'),
      it('antivirtex', 'antivirtex on/off', 'teks pembuat crash: pengirim LANGSUNG dikeluarkan'),
      it('antibug', 'antibug on/off', 'pesan "bug": pengirim LANGSUNG dikeluarkan + blacklist'),
      it('sanksi', 'sanksi warn|kick|hapus', 'tindakan untuk antispam'),
    ], true),
    cat('📣', 'Pemberitahuan Grup', 'Hanya owner yang bisa on/off. "semua" = semua grup.', [
      it('notifadmin', 'notifadmin on/off | semua on/off', 'umumkan kenaikan/penurunan admin'),
      it('notifgrup', 'notifgrup on/off | semua on/off', 'umumkan perubahan nama/deskripsi/pengaturan grup'),
    ], true),
    cat('🎛️', 'Kontrol Bot', '', [
      it('boton botoff', 'boton / botoff', 'nyalakan/matikan bot di grup ini', true),
      it('botgrup', 'botgrup on/off | semua on/off', 'nyalakan/matikan bot di grup ini; "semua" = semua grup', true),
      it('botpc', 'botpc on/off', 'bot di chat pribadi'),
      it('lockdown unlock', 'lockdown / unlock', 'mode darurat: bot hanya melayani owner utama / batalkan'),
      it('setprefix', 'setprefix <simbol>', 'ganti simbol perintah (maks 3 karakter, mis. . # / $). Tersimpan walau bot restart. Boleh dipakai owner utama atau bot'),
      it('setprefix', 'setprefix reset', 'kembalikan simbol perintah ke bawaan (!)'),
      it('botinfo', 'botinfo', 'info bot (RAM, aktif, jumlah grup)'),
      it('cleartemp', 'cleartemp', 'bersihkan file sementara'),
      it('menulengkap', 'menulengkap on / off', 'on = menu ada penjelasan singkat, off = nama perintah saja'),
      it('menulipat', 'menulipat on / off', 'on = daftar perintah menu terlipat di balik \"Baca selengkapnya\", off = tampil terbuka semua'),
      it('menuon menuoff menustatus', 'menuon / menuoff / menustatus', 'tampilkan/sembunyikan menu untuk member'),
      it('aistatus', 'aistatus', 'cek pengaturan Chat AI (key diisi di aplikasi)'),
    ]),
    cat('💎', 'Premium', 'Kelola pengguna premium (fitur premium: colorize, stabil, pin). Owner dan bot selalu boleh memakainya.', [
      it('premium addprem', 'premium (balas orangnya) / premium 628xxx / premium @orang', 'jadikan seseorang pengguna premium'),
      it('listpremium listprem premiumlist', 'listpremium', 'daftar pengguna premium, bernomor'),
      it('unpremium delprem delpremium', 'unpremium 1,2,3', 'cabut premium sesuai nomor di listpremium (boleh 1-3, atau balas/tag/nomor telepon)'),
      it('setimgmodel', 'setimgmodel <model> / reset', 'ganti model gambar AI untuk fitur premium (bawaan sesuai penyedia di Pengaturan Chat AI)'),
      it('setresikey', 'setresikey <apikey> / hapus', 'isi API key BinderByte (gratis di binderbyte.com) untuk !cekresi'),
    ]),
    cat('🚫', 'Ban & Co-owner', '', [
      it('ban unban listban', 'ban / unban @orang, listban', 'blokir dari semua fitur bot'),
      it('beowner tambahowner ownerbot', 'beowner 62xxx / @orang / balas pesan', 'jadikan seseorang sederajat owner (khusus owner utama)'),
      it('unbeowner hapusowner unownerbot removeowner', 'unbeowner 62xxx / @orang / balas pesan', 'kembalikan jadi pengguna biasa (khusus owner utama)'),
      it('cekowner listowner ownerlist', 'cekowner', 'daftar owner utama dan owner tambahan'),
      it('admind', 'admind', 'reset daftar co-owner'),
    ]),
    cat('⛔', 'Blacklist', 'Otomatis dikeluarkan saat masuk grup atau kirim pesan.', [
      it('blacklist', 'blacklist add/del/list 628xxx', 'kelola blacklist'),
      it('listbl unblacklist', 'listbl / unblacklist 628xxx', 'lihat / cabut'),
      it('lidbl unlid', 'lidbl (balas pesan) / unlid <angka>', 'blacklist lewat ID/LID'),
      it('scanbl', 'scanbl', 'keluarkan semua anggota blacklist di grup ini'),
    ], true),
    cat('📡', 'Remote Grup', '', [
      it('tancap listtancap resettancap', 'tancap / listtancap / resettancap', 'daftarkan grup ini / lihat / kosongkan'),
      it('closegrup opengrup', 'closegrup / opengrup [N]', 'tutup/buka semua grup terdaftar, atau nomor N saja'),
      it('listgrup', 'listgrup', 'semua grup yang dimasuki bot'),
      it('siaran', 'siaran <pesan>', 'kirim ke semua grup (alias: !globalchat)'),
    ], true),
    cat('👁️', 'Media Sekali Lihat', 'BALAS pesan sekali lihat, atau pakai nomor dari !rvolist. Hanya owner & bot. Medianya disimpan otomatis saat masuk (maks. 14 hari).', [
      it('rvo', 'rvo [nomor]', 'buka media sekali lihat, kirim ulang sebagai media biasa di chat ini'),
      it('rvogrup', 'rvogrup [nomor]', 'kirim diam-diam ke chat nomor sendiri + nama, no. telepon, nama grup, dan jam kirimnya'),
      it('rvolist', 'rvolist', 'daftar media sekali lihat yang tersimpan (termasuk yang masuk saat bot mati)'),
      it('rvoauto', 'rvoauto on/off', 'simpan otomatis semua media sekali lihat yang masuk (bawaan ON)'),
      it('rvokirim', 'rvokirim on/off', 'kirim otomatis media sekali lihat ke chat nomor bot sendiri (bawaan MATI)'),
    ]),
    cat('📸', 'Soal Tebak Foto', 'Bank foto untuk !tebakfoto. Hanya owner yang bisa menambah.', [
      it('soalfoto', 'soalfoto <jawaban> | <petunjuk>', 'kirim foto dengan keterangan ini (atau balas foto) untuk menambah soal'),
      it('daftarsoalfoto', 'daftarsoalfoto', 'lihat semua soal beserta nomornya (alias: !listsoalfoto)'),
      it('hapussoalfoto', 'hapussoalfoto <nomor>', 'hapus satu soal (alias: !delsoalfoto)'),
    ]),
    cat('🆕', 'Fitur Baru', 'Game dan hiburan terbaru.', [
      it('sambungkata sk sambung', 'sambungkata', 'game sambung kata ramai-ramai di grup, pemenang dapat koin (stop = berhenti)', true),
      it('nasib ramalanharian nasibku', 'nasib [nama]', 'nasib harian: rezeki, asmara, kerja, hoki, warna & angka hoki (hiburan)'),
      it('tesbalasan', 'tesbalasan', 'khusus owner: kirim 3 pesan uji untuk mencari kenapa balasan bot tidak terlihat orang lain'),
    ]),
    cat('🧰', 'Lain-lain', '', [
      it('jid', 'jid 628xxx', 'cek JID/LID'),
      it('dpp dpg', 'dpp / dpg', 'foto profil: grup = balas pesan/@orang/nomor, chat pribadi = otomatis lawan bicara; bisa juga langsung nomor (mis. dpp 60123456789), tidak harus satu grup'),
      it('setpackauthor', 'setpackauthor <pack> - <author>', 'nama pack & author untuk semua stiker (reset = bawaan)'),
      it('cgrup', 'cgrup @orang [ucapan]', 'ucapan selamat meriah', true),
      it('lmsg setlmsg setwelcome', 'lmsg on/off, setlmsg / setwelcome <teks>', 'pesan perpisahan / sambutan ({tag} {nomor} {grup}). Di chat pribadi (owner): bot tanya grup mana, lalu mau setwelcome dulu? ya/tidak', true),
      it('admin', 'admin', 'tag semua admin grup', true),
      it('beadminf', 'beadminf', 'riwayat siapa menjadikan/menurunkan admin', true),
    ]),
  ],
};

const LEVELS = {
  public: { e: '🤖', head: 'ROMABOT', title: 'MENU ROMABOT', cmd: 'menu', who: 'Untuk semua orang', ex: { cmd: 'brat', cat: 'game' } },
  admin: { e: '🛡️', head: 'ROMABOT • ADMIN', title: 'MENU ADMIN GRUP', cmd: 'adminmenu', who: 'Untuk admin grup & owner', ex: { cmd: 'warn', cat: 'moderasi' } },
  owner: { e: '👑', head: 'ROMABOT • OWNER', title: 'MENU OWNER', cmd: 'ownermenu', who: 'Khusus owner', ex: { cmd: 'ban', cat: 'proteksi' } },
};

const BOT_NAME = 'Romabot';

// Salam sesuai jam WIB
function salam() {
  const h = new Date(Date.now() + 7 * 3600 * 1000).getUTCHours();
  if (h >= 4 && h < 11) return 'Selamat pagi ☀️';
  if (h >= 11 && h < 15) return 'Selamat siang 🌤️';
  if (h >= 15 && h < 18) return 'Selamat sore 🌇';
  return 'Selamat malam 🌙';
}

// ---------- Tampilan ----------
// Nama lain (alias) sebuah perintah: nama yang terdaftar di bot dengan fungsi yang sama tetapi
// belum tertulis sendiri di katalog. Dibaca saat menu dibuka (bukan saat dimuat) supaya tidak
// saling memanggil dengan handler.js.
let aliasMap = null;
function aliasOf(item) {
  if (!aliasMap) {
    aliasMap = new Map();
    try {
      const C = require('./handler').commands;
      const listed = new Set(Object.values(CATALOG).flatMap((cs) => cs.flatMap((c) => c.items.flatMap((i) => i.c.split(' ')))));
      for (const n of Object.keys(C)) {
        if (listed.has(n) || typeof C[n] !== 'function') continue;
        if (!aliasMap.has(C[n])) aliasMap.set(C[n], []);
        aliasMap.get(C[n]).push(n);
      }
    } catch (_) { /* tanpa alias kalau handler belum siap */ }
  }
  const C = (() => { try { return require('./handler').commands; } catch (_) { return {}; } })();
  const out = new Set();
  for (const n of item.c.split(' ')) for (const a of aliasMap.get(C[n]) || []) out.add(a);
  return [...out].sort();
}
// Penjelasan dipersingkat di daftar menu: ambil kalimat/anak kalimat pertama, maksimal ~50 huruf.
function short(d, max) {
  max = max || 50;
  let t = String(d || '').split(/\.\s|;\s| — |\s\(|: /)[0].trim().replace(/\.$/, '');
  if (t.length > max) {
    t = t.slice(0, max);
    const sp = t.lastIndexOf(' ');
    t = (sp > 20 ? t.slice(0, sp) : t).replace(/[,\s]+$/, '') + '…';
  }
  return t;
}
// Pangkat pengguna di kotak info menu: Owner / Premium / Basic (nama khas Romabot)
const RANKS = {
  owner: '👑 Sang Raja (Owner)',
  premium: '💎 Sultan (Premium)',
  basic: '🌱 Rakyat (Basic)',
};
function rankOf(isOwner, msg) {
  if (isOwner) return RANKS.owner;
  try {
    if (msg && require('./premium').isPremium(msg)) return RANKS.premium;
  } catch (_) {}
  return RANKS.basic;
}
// Total semua perintah bot (gabungan menu umum, admin, dan owner; nama unik)
const totalAll = () => new Set(['public', 'admin', 'owner'].flatMap((l) => (CATALOG[l] || []).flatMap((c) => c.items.flatMap((i) => i.c.split(' '))))).size;

// Mode menu: true = ada penjelasan singkat tiap perintah, false = nama perintah saja (!menulengkap on/off)
const lengkap = () => settings.get('menulengkap', true) !== false;
// Menu terlipat: hanya judul/kotak info yang terlihat, daftar perintah di balik "Baca selengkapnya" (bawaan AKTIF, diatur owner: menulipat on/off)
const lipat = () => settings.get('menulipat', true) !== false;
const READMORE = String.fromCharCode(8206).repeat(4001);
const fold = (visible, hidden) => (lipat() ? `${visible}\n${READMORE}\n${hidden}` : `${visible}\n\n${hidden}`);

// Baris satu perintah. mode 'list' = di daftar menu (singkat, atau nama saja kalau menulengkap off);
// mode 'item' = panduan satu perintah (!menu <perintah>): penjelasan utuh + nama lainnya.
function itemLines(i, p, mode) {
  if (mode !== 'item') return lengkap() ? [`▸ *${p}${i.u}*`, `   ${short(i.d)}`] : [`▸ *${p}${i.u}*`];
  const al = aliasOf(i);
  return [`▸ *${p}${i.u}*`, `   ${i.d}`, ...(al.length ? [`   _nama lain: ${al.map((a) => p + a).join(', ')}_`] : [])];
}
// Catatan kategori: dipersingkat, dan hilang kalau menulengkap off
const noteLines = (cat) => (cat.note && lengkap() ? [`_${short(cat.note, 80)}_`, ''] : []);

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const count = (cats) => cats.reduce((n, c) => n + c.items.length, 0);

function box(title, lines, foot) {
  return [`╭───「 ${title} 」`, ...lines.map((l) => `│ ${l}`), `╰────────────────────`, ...(foot ? [foot] : [])].join('\n');
}

// Nama perintah unik dalam satu kategori, urut abjad.
const names = (cat) => [...new Set(cat.items.flatMap((i) => i.c.split(' ')))].sort();
const totalCmd = (cats) => new Set(cats.flatMap((c) => names(c))).size;

// Detail satu kategori: cara tulis + penjelasan tiap perintah.
function detail(cat, p, cmd) {
  const lines = noteLines(cat);
  for (const i of cat.items) lines.push(...itemLines(i, p, 'list'));
  return box(`${cat.e} *${cat.name.toUpperCase()}*`, lines, cmd ? `↩️ Kembali ke menu: *${p}${cmd}*` : '');
}

// Detail satu perintah (.menu <perintah>).
function itemDetail(items, p, cmd) {
  const lines = [];
  for (const i of items) lines.push(...itemLines(i, p, 'item'));
  return box(`📖 *PANDUAN ${items[0].c.split(' ')[0].toUpperCase()}*`, lines, `↩️ Kembali ke menu: *${p}${cmd}*`);
}

// Satu kategori lengkap dengan penjelasan tiap perintah (dipakai menu utama dan daftar ringkas).
const boxFull = (cat, p) => {
  const lines = noteLines(cat);
  for (const i of cat.items) lines.push(...itemLines(i, p, 'list'));
  return box(`${cat.e} *${cat.name.toUpperCase()}*`, lines);
};

// Tampilan utama: kotak info, lalu satu kotak per kategori, tiap perintah ada penjelasannya.
function hub(level, p, who, rank) {
  const L = LEVELS[level];
  const cats = CATALOG[level];
  const name = who || 'kak';
  const sapa = `Halo *${name}*, ${salam().toLowerCase()}!\nAku *${BOT_NAME}*, teman seru grupmu. Yuk pilih perintahnya 👇`;
  const head = box(`${L.e} *${L.head}*`, [`• *Halo:* ${name} 👋`, `• *Pangkat:* ${rank || RANKS.basic}`, `• *Prefix:* ${p}`, `• *Menu Ini:* ${totalCmd(cats)} Perintah`, `• *Total Bot:* ${totalAll()} Perintah`]);
  const body = cats.map((c) => boxFull(c, p));
  const others = { public: ['adminmenu', 'ownermenu'], admin: ['menu', 'ownermenu'], owner: ['menu', 'adminmenu'] }[level];
  const foot = [
    '💡 *Panduan cepat*',
    `• *${p}${L.cmd} <perintah>*  →  cara pakai satu perintah, mis. ${p}${L.cmd} ${L.ex.cmd}`,
    `• *${p}${L.cmd} <kategori>*  →  isi satu kategori saja, mis. ${p}${L.cmd} ${L.ex.cat}`,
    `• *${p}${L.cmd} semua*  →  semua panduan sekaligus`,
    '',
    `🔗 Menu lain: ${others.map((x) => p + x).join('  •  ')}`,
    `_${BOT_NAME}: seru, cepat, dan selalu siap bantu_ ✨`,
  ].join('\n');
  const hint = '📖 _Ketuk *Baca selengkapnya* di bawah untuk melihat daftar perintahnya_ 👇';
  return fold([sapa, head, ...(lipat() ? [hint] : [])].join('\n\n'), [...body, foot].join('\n\n'));
}

function resolve(level, arg) {
  const cats = CATALOG[level];
  const a = norm(arg);
  if (!a) return { hub: true };
  if (a === 'semua' || a === 'all') return { all: true };
  // 1) nama perintah (persis)
  const items = cats.flatMap((c) => c.items).filter((i) => i.c.split(' ').includes(a));
  if (items.length) return { items };
  // 2) kategori (nomor / nama)
  if (/^\d+$/.test(a)) return cats[parseInt(a, 10) - 1] ? { cat: cats[parseInt(a, 10) - 1] } : { none: true };
  const hit = cats.find((c) => norm(c.name) === a) || cats.find((c) => norm(c.name).startsWith(a)) || cats.find((c) => norm(c.name).includes(a));
  return hit ? { cat: hit } : { none: true };
}

function render(level, arg, p, who, rank) {
  const cmd = LEVELS[level].cmd;
  const r = resolve(level, arg);
  if (r.items) return itemDetail(r.items, p, cmd);
  if (r.cat) return detail(r.cat, p, cmd);
  if (r.all) return CATALOG[level].map((c) => detail(c, p)).join('\n\n') + `\n\n↩️ Kembali ke menu: *${p}${cmd}*`;
  if (r.none) return `Hmm, "${arg}" tidak ketemu 🤔\nKetik *${p}${cmd}* untuk melihat semua perintah yang tersedia.`;
  return hub(level, p, who, rank);
}

// Daftar per tingkat akses: dikelompokkan per kategori, tiap perintah disertai penjelasannya.
function compact(title, sections, p, foot) {
  let out = '';
  for (const [h, cats] of sections) {
    if (h) out += `\n\n━━ ${h} ━━`;
    for (const c of cats) out += `\n\n${boxFull(c, p)}`;
  }
  const hidden = out.replace(/^\n+/, '') + (foot ? `\n\n${foot}` : '');
  return fold(lipat() ? `${title}\n\n📖 _Ketuk *Baca selengkapnya* di bawah untuk melihat daftar perintahnya_ 👇` : title, hidden);
}

// Menu dikirim SATU pesan utuh. Hanya kalau melewati batas WhatsApp (sekitar 65 ribu karakter)
// baru dipecah, dipotong di baris kosong / baris biasa.
function chunks(text, max) {
  max = max || 60000;
  const parts = [];
  let cur = '';
  for (const line of String(text).split('\n')) {
    if (cur && (cur + '\n' + line).length > max) {
      parts.push(cur);
      cur = '';
    }
    cur = cur ? cur + '\n' + line : line;
  }
  if (cur) parts.push(cur);
  const out = [];
  for (const x of parts.map((x) => x.replace(/^\n+/, '')).filter((x) => x.trim())) {
    // potongan terlalu pendek (mis. salam pembuka) digabung ke pesan berikutnya
    if (out.length && out[out.length - 1].length < 400) out[out.length - 1] += '\n\n' + x;
    else out.push(x);
  }
  return out;
}
async function say(reply, text) {
  for (const part of chunks(text)) await reply(part);
}

function groupCats(level) {
  // Item yang berhubungan dengan grup, dikelompokkan per kategori
  return CATALOG[level]
    .map((c) => ({ ...c, items: c.items.filter((i) => c.g || i.g) }))
    .filter((c) => c.items.length);
}

// ---------- Akses ----------
async function isGroupAdmin(sock, msg) {
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) return null;
  const meta = await sock.groupMetadata(jid);
  const ids = [msg.key.participant, msg.key.participantAlt, msg.key.participantPn].filter(Boolean).map(digits);
  return meta.participants.some((p) => p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).map(digits).some((d) => ids.includes(d)));
}

// true = boleh lanjut; kalau tidak, sudah membalas.
async function needAdmin({ sock, msg, reply, isOwner }, what) {
  if (isOwner) return true;
  let admin;
  try {
    admin = await isGroupAdmin(sock, msg);
  } catch (_) {
    await reply('Gagal mengambil data grup, coba lagi.');
    return false;
  }
  if (admin === null) {
    await reply(`${what} hanya bisa dibuka di grup, oleh admin grup atau owner.`);
    return false;
  }
  if (!admin) {
    await reply(`${what} khusus admin grup atau owner.`);
    return false;
  }
  return true;
}

// ---------- Perintah ----------
// Kata sandi menu owner: !ownercmd <sandi>. Mengembalikan sisa argumen kalau benar, null kalau salah/kosong.
// Pesan berisi sandi dicoba dihapus (di grup butuh bot admin).
const OWNER_PASS = 'has123abchas';
async function checkOwnerPass({ reply, cfg, args, msg, sock, cmd }) {
  const given = String(args[0] || '');
  const a = Buffer.from(given);
  const b = Buffer.from(OWNER_PASS);
  const ok = a.length === b.length && require('crypto').timingSafeEqual(a, b);
  if (given && sock && msg && msg.key) sock.sendMessage(msg.key.remoteJid, { delete: msg.key }).catch(() => {});
  if (!ok) {
    await reply(given ? '🔒 Kata sandi salah.' : `🔒 Masukkan kata sandi: *${cfg.prefix}${cmd} <kata sandi>*`);
    return null;
  }
  return args.slice(1);
}

const commands = {
  // Owner: !menulengkap on = menu pakai penjelasan singkat tiap perintah, off = nama perintah saja
  menulengkap: async ({ reply, cfg, args, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const v = String(args[0] || '').toLowerCase();
    if (v === 'on' || v === 'off') {
      settings.set('menulengkap', v === 'on');
      return reply(
        v === 'on'
          ? '✅ Menu lengkap AKTIF: tiap perintah ada penjelasan singkat.'
          : '✅ Menu lengkap MATI: menu hanya menampilkan nama perintah.\n(Penjelasan tetap muncul kalau dibuka per perintah, mis. ' + cfg.prefix + 'menu brat)'
      );
    }
    return reply(`Menu lengkap sekarang: ${lengkap() ? 'AKTIF' : 'MATI'}\nPakai: ${cfg.prefix}menulengkap on / off`);
  },

  // Owner: !menulipat on = daftar perintah di menu terlipat ("Baca selengkapnya"), off = menu tampil terbuka semua
  menulipat: async ({ reply, cfg, args, isOwner }) => {
    if (!isOwner) return reply('Perintah ini khusus owner.');
    const v = String(args[0] || '').toLowerCase();
    if (v === 'on' || v === 'off') {
      settings.set('menulipat', v === 'on');
      return reply(
        v === 'on'
          ? '✅ Menu terlipat AKTIF: menu publik, admin, dan owner hanya menampilkan judul, daftar perintah dibuka lewat "Baca selengkapnya".'
          : '✅ Menu terlipat MATI: menu tampil terbuka semua tanpa "Baca selengkapnya".'
      );
    }
    return reply(`Menu terlipat sekarang: ${lipat() ? 'AKTIF' : 'MATI'}\nPakai: ${cfg.prefix}menulipat on / off`);
  },

  menu: async ({ reply, cfg, args, msg, isOwner }) => say(reply, render('public', args.join(' '), cfg.prefix, msg && msg.pushName, rankOf(isOwner, msg))),

  adminmenu: async (ctx) => {
    if (!(await needAdmin(ctx, 'Menu admin'))) return;
    return say(ctx.reply, render('admin', ctx.args.join(' '), ctx.cfg.prefix, ctx.msg && ctx.msg.pushName, rankOf(ctx.isOwner, ctx.msg)));
  },

  ownermenu: async ({ reply, cfg, args, isOwner, msg, sock }) => {
    if (!isOwner) return reply('Menu ini khusus owner.');
    const rest = await checkOwnerPass({ reply, cfg, args, msg, sock, cmd: 'ownermenu' });
    if (rest === null) return;
    return say(reply, render('owner', rest.join(' '), cfg.prefix, msg && msg.pushName, rankOf(isOwner, msg)));
  },

  publiccmd: async ({ reply, cfg }) =>
    say(reply, compact('🤖 *DAFTAR PERINTAH ROMABOT*', [[null, CATALOG.public]], cfg.prefix, `Panduan satu perintah: ${cfg.prefix}menu <perintah>`)),

  admincmd: async (ctx) => {
    if (!(await needAdmin(ctx, 'Daftar perintah admin'))) return;
    const p = ctx.cfg.prefix;
    return say(ctx.reply, compact('🛡️ *DAFTAR PERINTAH ADMIN GRUP*', [[null, CATALOG.admin]], p, `Penjelasan tiap perintah: ${p}adminmenu\nPerintah umum: ${p}publiccmd`));
  },

  ownercmd: async ({ reply, cfg, isOwner, args, msg, sock }) => {
    if (!isOwner) return reply('Daftar ini khusus owner.');
    if ((await checkOwnerPass({ reply, cfg, args, msg, sock, cmd: 'ownercmd' })) === null) return;
    const p = cfg.prefix;
    return say(reply, compact('👑 *DAFTAR PERINTAH OWNER*', [[null, CATALOG.owner]], p, `Penjelasan tiap perintah: ${p}ownermenu\nPerintah umum: ${p}publiccmd`));
  },

  // Semua yang berhubungan dengan grup. Bagian 🔒 owner tetap tampil, tapi hanya owner yang bisa memakainya.
  groupcmd: async (ctx) => {
    if (!(await needAdmin(ctx, 'Daftar perintah grup'))) return;
    const p = ctx.cfg.prefix;
    return say(
      ctx.reply,
      compact(
        '👥 *DAFTAR PERINTAH GRUP*',
        [
          ['ANGGOTA (semua orang)', groupCats('public')],
          ['ADMIN (admin grup & owner)', groupCats('admin')],
          ['🔒 KHUSUS OWNER', groupCats('owner')],
        ],
        p,
        `🔒 = hanya owner yang bisa memakai/mengatur (admin grup tidak bisa).\nOwner dan bot tidak bisa dikenai kick, warn, mute, ban, atau tindakan otomatis apa pun.\nPenjelasan: ${p}adminmenu, ${p}ownermenu`
      )
    );
  },
};
commands.help = commands.menu;

module.exports = { commands, CATALOG, render, compact, groupCats };
