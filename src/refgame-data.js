// Bank soal game tambahan (asahotak, caklontong, siapakahaku, susunkata, susunkalimat, susunlirik,
// tebakgambar, tebaklogo, tebaklagu, tebaklaguanime, tebaklagukpop, family100). Semuanya offline:
// tidak butuh internet, gambar, atau audio, jadi aman untuk nodejs-mobile / Android.
// Tambah soal baru cukup dengan menambah baris di daftar yang sesuai.
// Jawaban `a` = daftar jawaban yang diterima (yang pertama ditampilkan sebagai kunci).

const ASAHOTAK = [
  { q: 'Apa yang bisa kamu tangkap tetapi tidak bisa kamu lempar?', a: ['pilek', 'flu', 'masuk angin'] },
  { q: 'Apa yang dimiliki semua orang, tetapi hilang kalau dibagikan?', a: ['rahasia'] },
  { q: 'Ayah Budi punya 4 anak: Nana, Nini, Nunu, dan ... siapa nama anak keempat?', a: ['budi'] },
  { q: 'Apa yang ada di tengah-tengah kota Paris?', a: ['r', 'huruf r'] },
  { q: 'Dua ayah dan dua anak masing-masing makan satu telur. Berapa telur yang dimakan?', a: ['3', 'tiga'], hint: 'Ada kakek, ayah, dan cucu' },
  { q: 'Apa yang punya kepala dan ekor tetapi tidak punya badan?', a: ['koin', 'uang logam', 'uang koin'] },
  { q: 'Apa yang bisa berbicara tanpa mulut dan mendengar tanpa telinga?', a: ['gema', 'echo'] },
  { q: 'Apa yang punya tangan tetapi tidak bisa bertepuk?', a: ['jam', 'jam dinding'] },
  { q: 'Apa yang selalu ada di depanmu tetapi tidak bisa kamu lihat?', a: ['masa depan', 'masadepan'] },
  { q: 'Lebih ringan dari bulu, tetapi orang terkuat pun tidak bisa menahannya lebih dari beberapa menit. Apa itu?', a: ['napas', 'nafas'] },
  { q: 'Apa yang punya banyak tuts atau kunci, tetapi tidak bisa membuka pintu?', a: ['piano', 'keyboard'] },
  { q: 'Apa yang turun tetapi tidak pernah naik?', a: ['hujan'] },
  { q: 'Apa yang bisa pecah tanpa dijatuhkan atau disentuh?', a: ['janji'] },
  { q: 'Berapa bulan dalam setahun yang punya 28 hari?', a: ['12', 'dua belas', 'semua', 'semua bulan'], hint: 'Bukan cuma Februari' },
  { q: 'Seorang pelari menyalip pelari nomor 2 dalam lomba. Dia sekarang di posisi berapa?', a: ['2', 'dua', 'kedua'], hint: 'Dia menggantikan posisi yang disalip' },
  { q: 'Kalau kamu punya 3 apel dan mengambil 2, berapa apel yang kamu punya?', a: ['2', 'dua'], hint: 'Yang kamu ambil itulah yang kamu punya' },
  { q: 'Apa yang makin basah kalau makin banyak mengeringkan?', a: ['handuk'] },
  { q: 'Apa yang punya cincin tetapi tidak punya jari?', a: ['telepon', 'telpon', 'hp'], hint: 'Berdering' },
];

// Teka-teki lawak ala plesetan. e = penjelasan yang ditampilkan setelah dijawab / waktu habis.
const CAKLONTONG = [
  { q: 'Tahu apa yang tidak bisa dimakan?', a: ['tahu diri'], e: 'Tahu diri, bukan tahu goreng.' },
  { q: 'Nasi apa yang tidak bisa dimakan?', a: ['nasib'], e: 'Nasib. Nasi + b.' },
  { q: 'Kunci apa yang tidak bisa membuka pintu?', a: ['kunci jawaban', 'kunci gitar', 'kunci inggris', 'kunci pas'], e: 'Kunci jawaban, kunci gitar, atau kunci inggris, semuanya bukan kunci pintu.' },
  { q: 'Bulan apa yang paling bikin kangen?', a: ['bulan madu'], e: 'Bulan madu, katanya manis terus.' },
  { q: 'Kaki apa yang tidak bisa dipakai berjalan?', a: ['kaki meja', 'kaki kursi', 'kaki lima', 'kaki gunung', 'kaki bukit'], e: 'Kaki meja atau kaki kursi: punya kaki, tapi diam saja.' },
  { q: 'Jalan apa yang tidak punya ujung dan tidak bisa dilewati kendaraan?', a: ['jalan pikiran', 'jalan hidup', 'jalan cerita'], e: 'Jalan pikiran. Mau macet pun tidak ada yang tahu.' },
  { q: 'Gigi apa yang tidak bisa dipakai menggigit?', a: ['gigi gergaji', 'gigi roda', 'gigi sisir', 'gigi persneling'], e: 'Gigi roda atau gigi sisir: banyak giginya, tapi tidak menggigit.' },
  { q: 'Mata apa yang tidak bisa melihat?', a: ['mata pisau', 'mata uang', 'mata air', 'mata angin', 'mata kaki', 'mata pencaharian'], e: 'Mata pisau, mata uang, mata air... banyak mata tapi tidak ada yang melihat.' },
  { q: 'Kepala apa yang tidak punya otak?', a: ['kepala surat', 'kepala sekolah', 'kepala jarum', 'kepala kereta', 'kepala paku'], e: 'Kepala surat, kepala jarum, atau kepala paku. (Kepala sekolah tentu punya otak, ya.)' },
  { q: 'Bunga apa yang tidak punya kelopak dan tidak bisa dicium?', a: ['bunga bank', 'bunga utang', 'bunga tabungan'], e: 'Bunga bank. Yang ini naik tapi tidak harum.' },
  { q: 'Hidung apa yang tidak bisa mencium bau?', a: ['hidung jarum', 'hidung pesawat', 'hidung mobil'], e: 'Hidung pesawat: runcing, ada di depan, tetapi tidak bisa mencium.' },
];

// Siapakah aku: tiga petunjuk, jawab dengan nama.
const SIAPAKAHAKU = [
  { c: ['Aku proklamator kemerdekaan Indonesia.', 'Aku presiden pertama Republik Indonesia.', 'Orang memanggilku Bung ...'], a: ['soekarno', 'sukarno', 'bung karno'] },
  { c: ['Aku wakil presiden pertama Indonesia.', 'Aku dijuluki Bapak Koperasi Indonesia.', 'Aku berasal dari Bukittinggi.'], a: ['mohammad hatta', 'moh hatta', 'bung hatta', 'hatta'] },
  { c: ['Aku pejuang emansipasi wanita dari Jepara.', 'Hari lahirku diperingati setiap 21 April.', 'Kumpulan suratku dibukukan berjudul Habis Gelap Terbitlah Terang.'], a: ['kartini', 'ra kartini', 'raden ajeng kartini'] },
  { c: ['Aku dijuluki Bapak Pendidikan Nasional.', 'Aku mendirikan Taman Siswa.', 'Hari lahirku jadi Hari Pendidikan Nasional.'], a: ['ki hajar dewantara', 'ki hajar', 'hajar dewantara'] },
  { c: ['Aku presiden ketiga Indonesia.', 'Aku ahli pesawat terbang lulusan Jerman.', 'Orang menjulukiku Mr. Crack.'], a: ['bj habibie', 'habibie', 'b j habibie'] },
  { c: ['Aku pahlawan dari Maluku.', 'Nama asliku Thomas Matulessy.', 'Aku memimpin perlawanan di Saparua.'], a: ['pattimura', 'kapitan pattimura'] },
  { c: ['Aku pangeran dari Yogyakarta.', 'Aku memimpin Perang Jawa tahun 1825 sampai 1830.', 'Kudaku terkenal dan namaku jadi nama jalan di banyak kota.'], a: ['diponegoro', 'pangeran diponegoro'] },
  { c: ['Aku mahapatih kerajaan Majapahit.', 'Aku mengucapkan Sumpah Palapa.', 'Cita-citaku menyatukan Nusantara.'], a: ['gajah mada', 'gadjah mada'] },
  { c: ['Aku raja dari Kerajaan Gowa.', 'Aku dijuluki Ayam Jantan dari Timur.', 'Namaku jadi nama bandara di Makassar.'], a: ['sultan hasanuddin', 'hasanuddin'] },
  { c: ['Aku penyair Angkatan 45.', 'Orang menjulukiku Si Binatang Jalang.', 'Puisiku yang terkenal berjudul Aku dan Krawang-Bekasi.'], a: ['chairil anwar', 'chairil'] },
  { c: ['Aku robot kucing dari abad ke-22.', 'Aku takut sama tikus.', 'Aku punya kantong ajaib dan suka dorayaki.'], a: ['doraemon'] },
  { c: ['Aku tinggal di nanas di dasar laut.', 'Aku kuning, berbentuk persegi, dan suka membuat burger kepiting.', 'Sahabatku seekor bintang laut bernama Patrick.'], a: ['spongebob', 'spongebob squarepants', 'sponge bob'] },
  { c: ['Aku Pokemon bertipe listrik.', 'Aku berwarna kuning dengan ekor berbentuk petir.', 'Pelatihku bernama Ash Ketchum.'], a: ['pikachu'] },
  { c: ['Aku pahlawan super dari planet Krypton.', 'Aku bisa terbang dan kelemahanku kriptonit.', 'Nama samaranku Clark Kent.'], a: ['superman'] },
  { c: ['Aku penyihir muda dengan bekas luka berbentuk petir.', 'Aku bersekolah di Hogwarts.', 'Sahabatku Ron dan Hermione.'], a: ['harry potter', 'harry'] },
  { c: ['Aku ninja berambut kuning dari Konoha.', 'Di dalam tubuhku tersegel rubah berekor sembilan.', 'Cita-citaku jadi Hokage.'], a: ['naruto', 'naruto uzumaki'] },
  { c: ['Aku bajak laut bertopi jerami.', 'Tubuhku bisa melar seperti karet.', 'Cita-citaku menjadi Raja Bajak Laut.'], a: ['luffy', 'monkey d luffy', 'monkey d. luffy'] },
];

// Susun kata: huruf diacak, ada kategori sebagai petunjuk.
const SUSUNKATA = [
  ['Buah', ['semangka', 'durian', 'rambutan', 'manggis', 'jeruk', 'pepaya', 'alpukat', 'nanas', 'mangga', 'salak']],
  ['Hewan', ['harimau', 'jerapah', 'kelinci', 'merpati', 'cicak', 'gajah', 'komodo', 'bebek', 'kambing', 'angsa']],
  ['Kota di Indonesia', ['surabaya', 'bandung', 'semarang', 'medan', 'makassar', 'palembang', 'denpasar', 'pontianak', 'manado', 'padang']],
  ['Negara', ['jepang', 'brasil', 'mesir', 'norwegia', 'thailand', 'argentina', 'filipina', 'portugal', 'singapura', 'kanada']],
  ['Benda sehari-hari', ['payung', 'lemari', 'kulkas', 'bantal', 'gunting', 'sendok', 'jendela', 'kacamata', 'sepatu', 'dompet']],
  ['Profesi', ['dokter', 'petani', 'nelayan', 'pilot', 'arsitek', 'montir', 'penyanyi', 'polisi', 'koki', 'guru']],
];

// Susun kalimat: kata diacak, susun jadi kalimat utuh (tanda baca diabaikan).
const SUSUNKALIMAT = [
  'Saya pergi ke sekolah naik sepeda',
  'Ibu memasak nasi goreng untuk sarapan',
  'Kucing itu tidur di atas sofa',
  'Adik bermain bola di lapangan',
  'Kami belajar bersama di perpustakaan',
  'Ayah membaca koran setiap pagi',
  'Hujan turun deras sejak tadi malam',
  'Burung berkicau di atas pohon mangga',
  'Dia membeli buku baru di toko',
  'Kakak menonton film di bioskop',
  'Nenek menanam bunga di halaman rumah',
  'Kereta api berangkat tepat pukul delapan',
  'Teman saya pandai bermain gitar',
  'Kita harus menjaga kebersihan lingkungan',
  'Pak guru menjelaskan pelajaran dengan sabar',
  'Anak-anak berlari gembira di pantai',
  'Matahari terbit dari arah timur',
  'Aku suka minum teh hangat di sore hari',
  'Warung itu menjual gorengan yang enak',
  'Dia selalu tersenyum kepada semua orang',
];

// Susun lirik: baris lirik lagu daerah/nasional (domain publik) diacak, tebak urutan benar.
const SUSUNLIRIK = [
  { type: 'Lagu daerah (Jawa)', lines: ['Gundul gundul pacul cul, gembelengan', 'Nyunggi nyunggi wakul kul, gembelengan', 'Wakul ngglimpang segane dadi sak latar'] },
  { type: 'Lagu daerah (Jawa)', lines: ['Cublak-cublak suweng, suwenge ting gelenter', 'Mambu ketundhung gudel, pak empo lera-lere', 'Sopo ngguyu ndhelikake, sir-sir pong dhele kopong'] },
  { type: 'Lagu daerah (Jawa)', lines: ['Lir-ilir, lir-ilir, tandure wis sumilir', 'Tak ijo royo-royo, tak sengguh temanten anyar', 'Cah angon, cah angon, penekno blimbing kuwi', 'Lunyu-lunyu penekno, kanggo mbasuh dodotiro'] },
  { type: 'Lagu anak', lines: ['Potong bebek angsa, masak di kuali', 'Nona minta dansa, dansa empat kali', 'Sorong ke kiri, sorong ke kanan'] },
  { type: 'Lagu kebangsaan', lines: ['Indonesia tanah airku, tanah tumpah darahku', 'Di sanalah aku berdiri, jadi pandu ibuku', 'Indonesia kebangsaanku, bangsa dan tanah airku', 'Marilah kita berseru, Indonesia bersatu'] },
  { type: 'Lagu daerah (Maluku)', lines: ['Soleram, soleram', 'Soleram anak yang manis', 'Anak manis janganlah dicium sayang', 'Kalau dicium merahlah pipinya'] },
];

// Tebak gambar versi emoji (rebus): gabungan emoji membentuk satu kata/istilah.
const TEBAKGAMBAR = [
  { g: '👁️ + ☀️', a: ['matahari'], h: 'Benda langit yang terbit tiap pagi' },
  { g: '🐴 + 🌊', a: ['kuda laut'], h: 'Hewan kecil di laut' },
  { g: '🐐 + ⚫', a: ['kambing hitam'], h: 'Orang yang disalahkan' },
  { g: '🐊 + 🌍', a: ['buaya darat'], h: 'Julukan untuk playboy' },
  { g: '🌸 + 🏦', a: ['bunga bank'], h: 'Tambahan tabungan' },
  { g: '🐔 + 🔥', a: ['ayam bakar'], h: 'Lauk favorit' },
  { g: '🌙 + 🍯', a: ['bulan madu'], h: 'Liburan pengantin baru' },
  { g: '💡 + 🔴', a: ['lampu merah'], h: 'Ada di perempatan jalan' },
  { g: '🪥 + 🦷', a: ['sikat gigi'], h: 'Dipakai tiap pagi dan malam' },
  { g: '🐟 + 🧂', a: ['ikan asin'], h: 'Lauk yang diawetkan' },
  { g: '🍌 + 🍳', a: ['pisang goreng'], h: 'Camilan sore' },
  { g: '☕ + 🥛', a: ['kopi susu'], h: 'Minuman kekinian' },
  { g: '🪟 + 🌍', a: ['jendela dunia'], h: 'Katanya, buku itu ...' },
  { g: '🚌 + 🏫', a: ['bus sekolah'], h: 'Antar jemput pelajar' },
  { g: '🐝 + 🍯', a: ['lebah madu'], h: 'Serangga penghasil manis' },
  { g: '🍎 + 🌳', a: ['pohon apel'], h: 'Tempat buah merah tumbuh' },
  { g: '🌧️ + 🌂', a: ['payung'], h: 'Pelindung dari hujan' },
    { g: '⚽ + 🏆', a: ['piala dunia', 'piala bola'], h: 'Turnamen sepak bola empat tahunan' },
  { g: '🌹 + 💌', a: ['surat cinta'], h: 'Ditulis untuk pujaan hati' },
  { g: '🥶 + 🍦', a: ['es krim', 'es cream', 'ice cream'], h: 'Dingin dan manis' },
  { g: '📱 + 🔋', a: ['baterai hp', 'baterai', 'charger'], h: 'Sumber daya ponsel' },
  { g: '🏠 + 🔑', a: ['kunci rumah'], h: 'Dibawa supaya bisa masuk' },
  ];

// Tebak logo: tiga petunjuk tentang tampilan logo, jawab dengan nama mereknya.
const TEBAKLOGO = [
  { c: ['Gambar buah yang digigit di sisi kanan.', 'Biasanya berwarna putih/abu-abu polos.', 'Merek ponsel dan laptop dari Cupertino.'], a: ['apple'] },
  { c: ['Gambar lengkungan seperti tanda centang.', 'Namanya diambil dari dewi kemenangan Yunani.', 'Merek sepatu dan pakaian olahraga.'], a: ['nike'] },
  { c: ['Dua lengkung berwarna kuning keemasan membentuk huruf M.', 'Latar merah.', 'Restoran cepat saji pencipta Big Mac.'], a: ['mcdonalds', "mcdonald's", 'mcd', 'mekdi', 'mcdonald'] },
  { c: ['Gambar putri duyung berekor dua dalam lingkaran hijau.', 'Warna dominan hijau dan putih.', 'Kedai kopi terkenal dari Seattle.'], a: ['starbucks'] },
  { c: ['Tiga garis miring sejajar.', 'Kadang berbentuk segitiga atau bunga.', 'Merek olahraga asal Jerman.'], a: ['adidas'] },
  { c: ['Empat cincin yang saling bertaut berwarna perak.', 'Berjajar mendatar.', 'Merek mobil mewah asal Jerman.'], a: ['audi'] },
  { c: ['Bintang bersudut tiga dalam lingkaran.', 'Biasanya perak.', 'Merek mobil mewah asal Stuttgart, Jerman.'], a: ['mercedes', 'mercedes benz', 'mercedes-benz'] },
  { c: ['Tiga oval yang saling bersilangan.', 'Merah atau perak.', 'Pabrikan mobil terbesar asal Jepang.'], a: ['toyota'] },
  { c: ['Kuda hitam yang meringkik berdiri di atas dua kaki.', 'Latar kuning.', 'Merek mobil sport Italia berwarna merah.'], a: ['ferrari'] },
  { c: ['Banteng emas yang siap menyeruduk.', 'Dalam perisai berlatar hitam.', 'Merek supercar Italia.'], a: ['lamborghini'] },
  { c: ['Buaya hijau kecil di dada kaus.', 'Dari merek Prancis.', 'Kaus polo dengan nama pendiri tenisnya.'], a: ['lacoste'] },
  { c: ['Bulatan hijau dengan tiga lengkung gelombang hitam.', 'Dipakai untuk mendengarkan musik.', 'Aplikasi streaming musik asal Swedia.'], a: ['spotify'] },
  { c: ['Persegi panjang merah dengan segitiga putih di tengah.', 'Segitiga itu simbol tombol putar.', 'Platform video milik Google.'], a: ['youtube'] },
  { c: ['Huruf N besar berwarna merah.', 'Latar hitam.', 'Layanan streaming film dan serial.'], a: ['netflix'] },
  { c: ['Huruf f putih pada latar biru.', 'Didirikan oleh Mark Zuckerberg.', 'Media sosial terbesar di dunia.'], a: ['facebook', 'fb'] },
  { c: ['Gelembung percakapan hijau.', 'Di dalamnya ada gambar gagang telepon putih.', 'Aplikasi chat paling populer di Indonesia.'], a: ['whatsapp', 'wa'] },
  { c: ['Kamera persegi dengan warna gradasi ungu, merah, dan kuning.', 'Berbentuk ikon kamera sederhana.', 'Media sosial berbagi foto dan reels.'], a: ['instagram', 'ig'] },
  { c: ['Huruf G berwarna biru, merah, kuning, dan hijau.', 'Logo teksnya juga berwarna-warni.', 'Mesin pencari paling populer.'], a: ['google'] },
  { c: ['Tas belanja berwarna oranye dengan huruf S.', 'Namanya diambil dari bahasa Inggris untuk berbelanja.', 'Marketplace dengan gratis ongkir.'], a: ['shopee'] },
  { c: ['Kucing besar hitam yang melompat.', 'Siluet hewan di atas teks.', 'Merek sepatu dan pakaian olahraga asal Jerman.'], a: ['puma'] },
  { c: ['Oval biru dengan tulisan putih di tengah.', 'Merek elektronik asal Korea Selatan.', 'Pembuat seri Galaxy.'], a: ['samsung'] },
  { c: ['Burung biru kecil yang menoleh ke kanan.', 'Sekarang logonya diganti huruf X.', 'Platform microblog dengan batas karakter.'], a: ['twitter', 'x'] },
];

// Tebak lagu: tanpa lirik dan tanpa audio, hanya petunjuk tentang penyanyi, tahun, dan konteks.
const TEBAKLAGU = [
  { c: ['Penyanyi/band: Nidji', 'Rilis: 2008', 'Soundtrack film adaptasi novel Andrea Hirata'], a: ['laskar pelangi'] },
  { c: ['Penyanyi/band: Noah', 'Dirilis sekitar 2012', 'Judulnya menyebut sebagian dari dirimu'], a: ['separuh aku'] },
  { c: ['Penyanyi: Anji', 'Dirilis sekitar 2013', 'Judul hanya tiga huruf, kata ganti orang ketiga'], a: ['dia'] },
  { c: ['Penyanyi: Weird Genius feat. Sara Fajira', 'Rilis: 2019', 'Judulnya kata dari bahasa Jawa'], a: ['lathi'] },
  { c: ['Penyanyi: Iwan Fals', 'Tahun: 1989', 'Judulnya nama seorang laki-laki'], a: ['bento'] },
  { c: ['Band: Dewa 19', 'Album perdana tahun 1992', 'Judulnya perasaan ingin bertemu'], a: ['kangen'] },
  { c: ['Penyanyi: Ebiet G. Ade', 'Tahun: 1979', 'Berisi pesan dari seorang sahabat'], a: ['berita kepada kawan'] },
  { c: ['Pencipta: Gesang', 'Lagu keroncong dari 1940', 'Menyebut nama sungai terkenal di Solo'], a: ['bengawan solo'] },
  { c: ['Pencipta: Ismail Marzuki', 'Lagu nasional tahun 1944', 'Judulnya memuji keindahan pulau-pulau berpohon kelapa'], a: ['rayuan pulau kelapa'] },
  { c: ['Penyanyi: Siti Badriah', 'Rilis: 2018', 'Judulnya kata sifat untuk penampilan menarik dalam bahasa gaul'], a: ['lagi syantik', 'lagi syantik', 'lagi cantik'] },
  { c: ['Penyanyi: Andmesh Kamaleng', 'Rilis: 2018', 'Judulnya menyebut cinta yang melebihi biasa'], a: ['cinta luar biasa'] },
  { c: ['Penyanyi: Tulus', 'Rilis: 2022', 'Judulnya pesan sebelum berpisah di jalan'], a: ['hati hati di jalan', 'hati-hati di jalan'] },
  { c: ['Penyanyi: Tulus', 'Rilis: 2016', 'Judulnya berarti satu warna'], a: ['monokrom'] },
  { c: ['Penyanyi: Didi Kempot', 'Lagu campursari berbahasa Jawa', 'Judulnya menyebut seribu kota'], a: ['sewu kutho', 'sewu kota'] },
  { c: ['Penyanyi: Afgan', 'Rilis: 2008', 'Judulnya menyebut cinta yang tidak biasa-biasa saja'], a: ['bukan cinta biasa'] },
  { c: ['Penyanyi: Afgan', 'Rilis: 2008', 'Judulnya ucapan syukur kepada cinta'], a: ['terima kasih cinta', 'terimakasih cinta'] },
];

const TEBAKLAGUANIME = [
  { c: ['Penyanyi: LiSA', 'Anime: Demon Slayer (Kimetsu no Yaiba)', 'Opening season 1 (2019)'], a: ['gurenge'] },
  { c: ['Penyanyi: TK from Ling tosite sigure', 'Anime: Tokyo Ghoul', 'Opening season 1 (2014)'], a: ['unravel'] },
  { c: ['Penyanyi: YUI', 'Anime: Fullmetal Alchemist: Brotherhood', 'Opening ke-1 (2009), judulnya satu kata bahasa Inggris'], a: ['again'] },
  { c: ['Band: Ikimono-gakari', 'Anime: Naruto Shippuden', 'Opening ke-3 (2008), judulnya nama burung berwarna biru'], a: ['blue bird', 'bluebird'] },
  { c: ['Band: KANA-BOON', 'Anime: Naruto Shippuden', 'Opening ke-16 (2014), judulnya bayangan hitam'], a: ['silhouette'] },
  { c: ['Penyanyi: LiSA', 'Anime: Sword Art Online', 'Opening season 1 (2012)'], a: ['crossing field'] },
  { c: ['Grup: Linked Horizon', 'Anime: Attack on Titan', 'Opening season 1 (2013), judul tentang panah merah/api'], a: ['guren no yumiya', 'gurenno yumiya', 'guren no yumiya'] },
  { c: ['Grup: Linked Horizon', 'Anime: Attack on Titan season 2', 'Judulnya perintah mengorbankan jantung'], a: ['shinzou wo sasageyo', 'shinzo wo sasageyo', 'shinzou o sasageyo'] },
  { c: ['Penyanyi: Eve', 'Anime: Jujutsu Kaisen', 'Opening ke-1 (2020), judul tentang kisah aneh'], a: ['kaikai kitan'] },
  { c: ['Penyanyi: Kenshi Yonezu', 'Anime: Boku no Hero Academia', 'Opening ke-2 (2016), judul tentang isyarat tangan'], a: ['peace sign'] },
  { c: ['Penyanyi: Hiroshi Kitadani', 'Anime: One Piece', 'Opening ke-1 (1999), judulnya "kita!"'], a: ['we are', 'we are!'] },
  { c: ['Penyanyi: Yoko Takahashi', 'Anime: Neon Genesis Evangelion', 'Opening (1995), judul tentang tesis seorang malaikat'], a: ['cruel angel thesis', 'a cruel angels thesis', 'cruel angels thesis', 'zankoku na tenshi no te-ze', 'zankoku na tenshi no thesis'] },
  { c: ['Grup: Seatbelts', 'Anime: Cowboy Bebop', 'Judulnya satu kata, nama kendaraan perang'], a: ['tank', 'tank!'] },
  { c: ['Band: RADWIMPS', 'Film: Kimi no Na wa (Your Name)', 'Judulnya kata Inggris untuk berkilauan'], a: ['sparkle', 'sparkle'] },
  { c: ['Band: Mrs. GREEN APPLE', 'Anime: Fire Force (Enen no Shouboutai)', 'Opening ke-1 (2019), judulnya neraka dalam bahasa Italia'], a: ['inferno'] },
  { c: ['Duo: YOASOBI', 'Anime: Oshi no Ko', 'Opening (2023), judul bahasa Inggris untuk pujaan'], a: ['idol'] },
  { c: ['Penyanyi: Aimer', 'Anime: Demon Slayer: Entertainment District Arc', 'Opening (2021), judul tentang gema perpisahan bunga sakura'], a: ['zankyosanka', 'zankyou sanka', 'zankyo sanka'] },
  { c: ['Band: Official HIGE DANdism', 'Anime: Spy x Family', 'Opening ke-1 (2022), judul tentang kacang campur'], a: ['mixed nuts'] },
];

const TEBAKLAGUKPOP = [
  { c: ['Grup: BTS', 'Rilis: 2020, lagu bahasa Inggris pertama mereka', 'Judulnya benda peledak, sebutan untuk "keren banget"'], a: ['dynamite'] },
  { c: ['Penyanyi: PSY', 'Rilis: 2012', 'Video musiknya viral dengan tarian kuda, judulnya nama distrik di Seoul'], a: ['gangnam style'] },
  { c: ['Grup: BLACKPINK', 'Rilis: 2019', 'Judulnya tentang membunuh sebuah perasaan'], a: ['kill this love'] },
  { c: ['Grup: BLACKPINK', 'Rilis: 2018', 'Judulnya mirip bunyi senapan, diulang dua kali'], a: ['ddu du ddu du', 'ddu-du ddu-du', 'dduddu dduddu'] },
  { c: ['Grup: BTS', 'Rilis: 2021', 'Judulnya produk olahan susu yang lembut'], a: ['butter'] },
  { c: ['Grup: aespa', 'Rilis: 2021', 'Judulnya berarti tingkat berikutnya'], a: ['next level'] },
  { c: ['Grup: NewJeans', 'Rilis: 2023', 'Judulnya berarti sangat pemalu'], a: ['super shy'] },
  { c: ['Grup: NewJeans', 'Rilis: 2022', 'Judulnya tentang cowok yang digandrungi'], a: ['hype boy'] },
  { c: ['Grup: IVE', 'Rilis: 2022', 'Judulnya menyelam dalam cinta'], a: ['love dive'] },
  { c: ['Grup: TWICE', 'Rilis: 2019', 'Judulnya berarti mewah/menarik, bahasa Inggris'], a: ['fancy'] },
  { c: ['Grup: TWICE', 'Rilis: 2016', 'Judulnya berarti "semangat!"'], a: ['cheer up'] },
  { c: ['Grup: Stray Kids', 'Rilis: 2020', 'Judulnya daftar hidangan di restoran'], a: ['gods menu', "god's menu", 'god menu'] },
  { c: ['Grup: NewJeans', 'Rilis: 2022', 'Judulnya kata Italia untuk menggandakan/sama persis'], a: ['ditto'] },
  { c: ['Grup: BLACKPINK', 'Rilis: 2020', 'Judulnya gadis-gadis yang sakit cinta'], a: ['lovesick girls'] },
  { c: ['Grup: BTS feat. Halsey', 'Rilis: 2019', 'Judulnya anak laki-laki dengan cinta (disingkat)'], a: ['boy with luv'] },
  { c: ['Grup: Girls\' Generation', 'Rilis: 2009', 'Judulnya satu kata bahasa Inggris, seruan kekaguman'], a: ['gee'] },
  { c: ['Grup: Super Junior', 'Rilis: 2009', 'Judulnya kata maaf diulang dua kali'], a: ['sorry sorry'] },
  { c: ['Grup: BIGBANG', 'Rilis: 2012', 'Judulnya bayi yang luar biasa'], a: ['fantastic baby'] },
  { c: ['Grup: Red Velvet', 'Rilis: 2019', 'Judulnya orang dengan gangguan jiwa, bahasa Inggris'], a: ['psycho'] },
  { c: ['Penyanyi: Jennie', 'Rilis: 2024', 'Judulnya kalimat/ucapan yang diulang-ulang'], a: ['mantra'] },
  { c: ['Grup: BLACKPINK', 'Rilis: 2020', 'Judulnya "bagaimana kamu menyukainya?"'], a: ['how you like that'] },
];

// Family 100: tiap jawaban = [jawaban utama, ...variasi]; urutan = dari yang paling banyak dijawab.
const FAMILY100 = [
  { q: 'Sebutkan hewan peliharaan yang paling umum!', a: [['kucing'], ['anjing'], ['ikan', 'ikan hias'], ['burung'], ['kelinci'], ['hamster'], ['ayam']] },
  { q: 'Sebutkan buah yang berwarna merah!', a: [['apel', 'apel merah'], ['stroberi', 'strawberry'], ['semangka'], ['ceri', 'cherry'], ['delima'], ['buah naga', 'naga']] },
  { q: 'Sebutkan alat tulis!', a: [['pensil'], ['pulpen', 'pena', 'bolpoin'], ['penghapus', 'hapusan'], ['penggaris'], ['spidol'], ['rautan', 'serutan'], ['tipe x', 'tipex', 'correction tape']] },
  { q: 'Sebutkan makanan khas Indonesia!', a: [['nasi goreng'], ['rendang'], ['sate'], ['bakso'], ['soto'], ['gado-gado', 'gado gado'], ['martabak']] },
  { q: 'Sebutkan transportasi umum!', a: [['bus', 'bis'], ['kereta', 'kereta api'], ['angkot'], ['ojek', 'ojol'], ['taksi'], ['pesawat'], ['kapal']] },
  { q: 'Sebutkan benda yang ada di dapur!', a: [['kompor'], ['panci'], ['wajan'], ['piring'], ['sendok'], ['pisau'], ['kulkas']] },
  { q: 'Sebutkan aplikasi media sosial!', a: [['instagram', 'ig'], ['tiktok'], ['facebook', 'fb'], ['twitter', 'x'], ['youtube'], ['whatsapp', 'wa'], ['telegram']] },
  { q: 'Sebutkan minuman yang biasa dibeli di warung!', a: [['teh', 'es teh', 'teh manis'], ['kopi'], ['air mineral', 'air putih', 'aqua'], ['es jeruk'], ['susu'], ['jus']] },
  { q: 'Sebutkan pekerjaan yang memakai seragam!', a: [['polisi'], ['tentara'], ['dokter'], ['perawat'], ['satpam'], ['pilot'], ['pramugari']] },
  { q: 'Sebutkan kota di Pulau Jawa!', a: [['jakarta'], ['bandung'], ['surabaya'], ['semarang'], ['yogyakarta', 'jogja'], ['malang'], ['solo', 'surakarta']] },
  { q: 'Sebutkan barang yang dibawa ke sekolah!', a: [['tas'], ['buku'], ['pensil'], ['bekal', 'kotak makan'], ['botol minum', 'tempat minum'], ['topi'], ['uang jajan', 'uang']] },
  { q: 'Sebutkan olahraga yang memakai bola!', a: [['sepak bola', 'bola'], ['basket'], ['voli', 'bola voli'], ['tenis'], ['futsal'], ['golf'], ['bisbol', 'baseball']] },
  { q: 'Sebutkan bumbu dapur!', a: [['bawang merah'], ['bawang putih'], ['cabai', 'cabe'], ['garam'], ['jahe'], ['kunyit'], ['lengkuas']] },
  { q: 'Sebutkan aplikasi bawaan di HP!', a: [['kamera'], ['galeri'], ['jam'], ['kalkulator'], ['pengaturan', 'setting'], ['telepon', 'telpon'], ['pesan', 'sms']] },
  { q: 'Sebutkan hal yang dilakukan sebelum tidur!', a: [['sikat gigi', 'gosok gigi'], ['berdoa', 'doa'], ['cuci muka'], ['main hp', 'scroll', 'main hape'], ['matikan lampu', 'mematikan lampu'], ['membaca', 'baca buku'], ['minum']] },
  { q: 'Sebutkan warna pelangi!', a: [['merah'], ['jingga', 'oranye', 'orange'], ['kuning'], ['hijau'], ['biru'], ['nila', 'biru tua'], ['ungu']] },
  { q: 'Sebutkan hewan yang hidup di laut!', a: [['ikan'], ['paus'], ['hiu'], ['lumba-lumba', 'lumba lumba'], ['penyu'], ['gurita'], ['ubur-ubur', 'ubur ubur']] },
  { q: 'Sebutkan hari dalam seminggu!', a: [['senin'], ['selasa'], ['rabu'], ['kamis'], ['jumat', "jum'at"], ['sabtu'], ['minggu', 'ahad']] },
];

module.exports = { ASAHOTAK, CAKLONTONG, SIAPAKAHAKU, SUSUNKATA, SUSUNKALIMAT, SUSUNLIRIK, TEBAKGAMBAR, TEBAKLOGO, TEBAKLAGU, TEBAKLAGUANIME, TEBAKLAGUKPOP, FAMILY100 };
