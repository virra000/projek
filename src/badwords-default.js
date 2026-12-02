// Daftar kata kasar BAWAAN untuk fitur keamanan "katakasar" + pola NSFW. Dipakai security.js.
// Dicocokkan per kata utuh, jadi kata biasa seperti "kelas" atau "assalamualaikum" tidak ikut kena.
// Penulisan akal-akalan (4su, a.s.u, asuuu) ditangani otomatis oleh security.js: cukup tulis bentuk dasarnya.
// Aturan menulis kata: huruf kecil a-z saja, tanpa angka, tanpa huruf "v" (security.js mengubah v jadi u).
//
// Ada dua tingkat:
//   STANDAR : umpatan dan kata vulgar yang jelas kasar (aktif otomatis saat katakasar dinyalakan).
//   KETAT   : tambahan hinaan ringan yang sering dipakai bercanda (aktif kalau admin pilih: !badword bawaan ketat).

const STANDAR = [
  // ----- Umpatan umum -----
  'anjing', 'anjg', 'anjrit', 'anjrot', 'anying', 'anjink', 'anjeng', 'anjim', 'ajg', 'asu', 'kirik',
  'bangsat', 'bangsad', 'bgst', 'bgsd', 'bngst', 'bgsat', 'bajingan', 'bajingane', 'bajinguk',
  'brengsek', 'brengsex', 'brengsik', 'keparat', 'biadab', 'bedebah', 'sialan', 'jahanam',
  'bangke', 'bangkai', 'taik', 'tahi', 'berak', 'bacot', 'bacod', 'gembel', 'kampang', 'kunyuk',
  // ----- Menghina kecerdasan -----
  'tolol', 'tll', 'goblok', 'gblk', 'goblog', 'gblg', 'gblok', 'dungu', 'idiot', 'dongo', 'dongok', 'bloon', 'pekok', 'bebal',
  // ----- Vulgar (alat kelamin & aktivitas seksual) -----
  'kontol', 'kntl', 'kontl', 'kntol', 'kentu', 'kentot', 'kentod', 'ngentot', 'ngentod', 'ngentu', 'ngntd', 'entot', 'entod',
  'ngewe', 'ngewi', 'ewean', 'memek', 'mmk', 'mmek', 'meki', 'mekih', 'pepek', 'pepeq', 'kimak', 'kimaq',
  'peler', 'pler', 'burit', 'jembut', 'jembud', 'jmbt', 'coli', 'colmek', 'colmex', 'ngocok', 'ngecrot', 'crot',
  'sange', 'sepong', 'ngisep', 'ngaceng', 'perkosa', 'merkosa', 'cabul', 'mesum', 'bokep', 'ngesex', 'ngeseks',
  'toket', 'tetek', 'bugil', 'telanjang', 'ngangkang', 'cumbu', 'onani',
  // ----- Menghina perempuan / pekerja seks -----
  'jablay', 'lonte', 'lonthe', 'pelacur', 'sundal', 'perek', 'pecun', 'bispak', 'jalang', 'gundik', 'germo', 'mucikari',
  // ----- Daerah: Jawa, Sunda, Betawi, Malaysia, Hokkien -----
  'jancok', 'jancuk', 'jancik', 'jancokk', 'diancok', 'diancuk', 'dancok', 'dancuk', 'jamput', 'damput', 'jncok', 'jncuk', 'jnck',
  'pantek', 'pantex', 'panteq', 'pntk', 'pukimak', 'pukimai', 'pukima', 'cibai', 'chibai', 'lanjiao', 'lanjiau',
  'cocot', 'sontoloyo', 'matamu', 'ndasmu', 'raimu',
  // ----- Bahasa Inggris -----
  'fuck', 'fuk', 'fck', 'fcuk', 'fuckin', 'fucking', 'fucker', 'fuckers', 'fuckup', 'motherfucker', 'mothafucka',
  'shit', 'shitty', 'bullshit', 'shite', 'bitch', 'bitches', 'biatch', 'bastard', 'asshole', 'assholes', 'arsehole',
  'dumbass', 'jackass', 'dipshit', 'dickhead', 'dicks', 'cock', 'cocksucker', 'pussy', 'cunt', 'twat', 'whore',
  'slut', 'sluts', 'skank', 'prick', 'wanker', 'bollocks', 'douche', 'douchebag', 'scumbag', 'cumshot', 'blowjob',
  'handjob', 'jerkoff', 'jackoff', 'dildo', 'porn', 'porno', 'pornhub', 'pedo', 'kys',
  // ----- Kata kebencian (hinaan rasial/kelompok) -----
  'nigger', 'nigga', 'niga', 'faggot', 'fag', 'retard', 'retarded', 'chink', 'spic', 'kike', 'tranny',
];

const KETAT = [
  'babi', 'monyet', 'tai', 'kampret', 'kamfret', 'sompret', 'bodoh', 'bego', 'begok', 'bejat', 'mampus', 'modar', 'modyar',
  'najis', 'laknat', 'sinting', 'sarap', 'edan', 'gila', 'anjay', 'anjir', 'sampah', 'jelek', 'hina', 'kampungan', 'bandel',
  'oon', 'planga', 'plonga', 'sundul', 'jilat', 'tobrut', 'pentil', 'wtf', 'stfu', 'gtfo', 'crap', 'moron', 'imbecile', 'stupid',
  'idiot', 'dumb', 'loser', 'jerk', 'suck', 'sucks', 'damn', 'goddamn', 'hell', 'freak', 'bangor', 'celeng', 'goblokk',
];

const ok = (w) => /^[a-z]+$/.test(w) && !/v/.test(w);
const uniq = (a) => [...new Set(a.map((w) => w.toLowerCase()).filter(ok))];
const BAD_STANDAR = uniq(STANDAR);
const BAD_KETAT = uniq(KETAT).filter((w) => !BAD_STANDAR.includes(w));

// ===== Pola NSFW (teks/keterangan). Dicek pada teks asli, teks leet (b0kep), dan teks tanpa huruf berulang. =====
const NSFW_RE = new RegExp(
  '\\b(' +
    [
      'bokep', 'porn', 'porno', 'pornhub', 'pornstar', 'xxx', 'xvideos?', 'xnxx', 'xhamster', 'redtube', 'youporn', 'onlyfans',
      'hentai', 'rule34', 'bugil', 'telanjang', 'ngentot', 'ngewe', 'colmek', 'ngocok', 'nudes?', 'sepong', 'sange',
      'vcs', 'video\\s*call\\s*sex', 'open\\s*bo', 'pijat\\s*plus', 'esek\\s*esek',
      'pap\\s*(bugil|tt|toket|pepek|memek|kontol|dada)',
      '(video|link|grup|group|channel|situs|web)\\s*(bokep|mesum|dewasa|porno|bugil)',
      'nonton\\s*(bokep|porno)', 'download\\s*(bokep|porno)',
      'sex\\s*(video|chat|bebas|tape|cam)', 'seks\\s*(bebas|video)',
      'jav\\s*(sub|indo|uncensored|hd)', 'cewek\\s*(bispak|panggilan)', 'cewe\\s*(bispak|panggilan)',
      'jasa\\s*(pijat\\s*plus|plus\\s*plus)', 'live\\s*(bugil|sex)', 'tante\\s*girang', 'om\\s*om\\s*senang',
    ].join('|') +
    ')\\b',
  'i'
);

module.exports = { BAD_STANDAR, BAD_KETAT, NSFW_RE };
