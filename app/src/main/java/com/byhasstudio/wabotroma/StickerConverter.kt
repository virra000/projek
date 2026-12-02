package com.byhasstudio.wabotroma

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.media.ExifInterface
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.os.Build
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer

/**
 * Pengubah foto/video jadi stiker WhatsApp, memakai fitur bawaan Android (tanpa library tambahan).
 *
 * Bot (Node) tidak bisa memakai sharp/ffmpeg, jadi Node menitipkan pekerjaan lewat folder botdata/conv:
 *   <id>.in   file mentah dari WhatsApp
 *   <id>.aud  (opsional, type "tovid") suara stiker bersuara yang digabung ke video hasil
 *   <id>.req  JSON {"type":"image"|"video"|"audio"|"opus"|"brat"|"bratvid"|"toimg"|"tovid"|"audiofull"|"imgfx"|"vidfx"|"loudness","crop":true|false}  (muncul terakhir = tanda siap)
 *             type "card": isi .in = teks utama; "style" tweet|notif|quote|sertifikat|ytkomen + "a","b","dark","n1","n2"; hasil PNG (CardRenderer)
 *             type "nulis": isi .in = teks UTF-8, tambahan "folio" (true/false) dan "date"; hasil PNG kertas bergaris tulisan tangan
 *             type "iqc": isi .in = teks pesan UTF-8, tambahan "time" (mis. 21.20), "battery" (angka), "mine" (true = pesan sendiri, gelembung hijau di kanan); hasil PNG gaya menu tekan-lama WhatsApp iOS
 *             type "brat"/"bratvid": isi .in = teks UTF-8, tambahan "bg" dan "fg" (warna hex)
 *             type "imgfx" (efek foto) memakai tambahan "op" dan "arg", dikerjakan oleh MediaFx
 *             type "loudness": isi .in = audio (Ogg/Opus dst.); hasil JSON {peakDb, rmsDb, shortDb, clipPct, ms} (dipakai .antistroll)
 *             type "vidfx" (efek video: stabil, speed, reverse, dst.) memakai "op" dan "arg", dikerjakan oleh VideoFx; hasil MP4
 * Hasil:
 *   <id>.out + <id>.ok   berhasil
 *   <id>.err             gagal (isinya alasan)
 */
object StickerConverter {
    private const val SIZE = 512
    private const val MAX_MS = 5000L          // stiker animasi maksimal 5 detik
    private const val FX_MAX_MS = 180_000L    // efek suara / tovn maksimal 3 menit
    private const val MAX_STATIC = 95 * 1024  // batas stiker diam WhatsApp 100 KB
    private const val MAX_ANIM = 480 * 1024   // batas stiker animasi WhatsApp 500 KB

    private val running = HashSet<String>() // satu loop per folder (satu per nomor bot)

    @Synchronized
    fun start(dir: File) {
        if (!running.add(dir.absolutePath)) return
        dir.mkdirs()
        dir.listFiles()?.forEach { it.delete() } // buang sisa pekerjaan lama
        File(dir, ".ready").writeText("1")
        Thread({ loop(dir) }, "sticker-converter").apply { isDaemon = true }.start()
    }

    // Dua pekerjaan boleh jalan bersamaan (mis. stiker + audio !stikeraudio), jadi audio yang ringan
    // tidak lagi ikut mengantre di belakang video yang berat (penyebab "Konversi terlalu lama").
    private val inflight = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private val slots = java.util.concurrent.Semaphore(2)

    private fun loop(dir: File) {
        while (true) {
            try {
                val reqs = dir.listFiles { f -> f.name.endsWith(".req") }
                if (reqs.isNullOrEmpty()) {
                    Thread.sleep(250)
                    continue
                }
                var started = false
                for (req in reqs.sortedBy { it.lastModified() }) {
                    if (!inflight.add(req.name)) continue
                    if (!slots.tryAcquire()) { inflight.remove(req.name); break }
                    started = true
                    Thread({
                        try { runLimited(dir, req) }
                        finally { slots.release(); inflight.remove(req.name) }
                    }, "sticker-job").apply { isDaemon = true }.start()
                }
                Thread.sleep(if (started) 100 else 250)
            } catch (_: InterruptedException) {
                return
            } catch (_: Throwable) {
                try { Thread.sleep(1000) } catch (_: InterruptedException) { return }
            }
        }
    }

    // Tiap pekerjaan jalan di thread sendiri dengan batas waktu. Kalau satu pekerjaan macet (mis. decoder video
    // menggantung), pekerjaan itu ditinggalkan dan dilaporkan gagal; antrean di belakangnya tetap jalan
    // (dulu satu pekerjaan macet membuat SEMUA perintah stiker berikutnya "Konversi terlalu lama").
    private val pool = java.util.concurrent.Executors.newCachedThreadPool { r ->
        Thread(r, "sticker-worker").apply { isDaemon = true }
    }

    private fun runLimited(dir: File, req: File) {
        val id = req.name.removeSuffix(".req")
        val type = try { JSONObject(req.readText()).optString("type") } catch (_: Throwable) { "" }
        val long = type in setOf("audiofull", "opusfull", "audiofx", "vidfx", "tovid", "imgfx")
        val limit = if (long) 170_000L else 90_000L
        val f = pool.submit { handle(dir, req) }
        try {
            f.get(limit, java.util.concurrent.TimeUnit.MILLISECONDS)
        } catch (_: java.util.concurrent.TimeoutException) {
            f.cancel(true)
            try { File(dir, "$id.err").writeText("Konversi macet dan dibatalkan, coba lagi.") } catch (_: Throwable) {}
            try { req.delete(); File(dir, "$id.in").delete() } catch (_: Throwable) {}
        } catch (e: InterruptedException) {
            throw e
        } catch (_: Throwable) {
            // kegagalan di dalam handle sudah dicatat sebagai .err oleh handle sendiri
        }
    }

    private fun handle(dir: File, req: File) {
        val id = req.name.removeSuffix(".req")
        val input = File(dir, "$id.in")
        val out = File(dir, "$id.out")
        try {
            val o = JSONObject(req.readText())
            val crop = o.optBoolean("crop", false)
            when (o.getString("type")) {
                "image" -> out.writeBytes(imageToWebp(input, crop, o.optBoolean("circle", false), o.optString("top"), o.optString("bottom")))
                "video" -> out.writeBytes(
                    if (o.optBoolean("smooth", false)) {
                        // Mode mulus (10 detik) bisa sangat lambat di HP biasa: kalau lewat ~55 detik,
                        // otomatis pakai konversi cepat (maks 5 detik) daripada gagal "terlalu lama".
                        try { videoToWebpSmooth(input, crop, o.optLong("maxMs", MAX_MS)) }
                        catch (_: java.util.concurrent.TimeoutException) { videoToWebp(input, crop) }
                    } else videoToWebp(input, crop)
                )
                "audio" -> extractAudio(input, out, o.optLong("maxMs", MAX_MS) * 1000L)
                "audiofull" -> extractAudio(input, out, Long.MAX_VALUE) // suara utuh, tanpa batas 5 detik stiker
                "opus" -> toOpus(input, out, o.optLong("maxMs", MAX_MS), o.optBoolean("fit", false))
                "opusfull" -> toOpus(input, out, FX_MAX_MS) // untuk !tovn: suara utuh, bukan 5 detik stiker
                "audiofx" -> audioFx(input, out, o.optString("op"))
                "loudness" -> out.writeBytes(loudness(input)) // untuk .antistroll: ukur kekerasan suara, hasil JSON
                "brat" -> out.writeBytes(bratSticker(input, o, false))
                "bratvid" -> out.writeBytes(bratSticker(input, o, true))
                "iqc" -> out.writeBytes(iqcImage(input, o))
                "card" -> out.writeBytes(CardRenderer.render(input.readText(Charsets.UTF_8), o))
                "nulis" -> out.writeBytes(nulisImage(input, o))
                "toimg" -> out.writeBytes(webpToPng(input))
                "tovid" -> {
                    // Stiker bersuara: Node menitipkan suaranya sebagai <id>.aud, digabung ke video hasil
                    val aud = File(dir, "$id.aud")
                    if (aud.exists() && aud.length() > 0L) {
                        val vid = File(dir, "$id.vid")
                        try {
                            webpToMp4(input, vid)
                            muxAudioIntoMp4(vid, aud, out)
                        } finally {
                            vid.delete()
                        }
                    } else webpToMp4(input, out)
                }
                "imgfx" -> out.writeBytes(MediaFx.process(input, o.optString("op"), o.optInt("arg", 0)))
                "vidfx" -> VideoFx.process(input, out, o.optString("op"), o.optInt("arg", 0))
                else -> throw IllegalArgumentException("Tipe tidak dikenal")
            }
            File(dir, "$id.ok").writeText("1")
        } catch (t: Throwable) {
            File(dir, "$id.err").writeText(t.message ?: t.javaClass.simpleName)
        } finally {
            req.delete()
            input.delete()
            File(dir, "$id.aud").delete()
        }
    }

    private fun webpFormat(): Bitmap.CompressFormat =
        if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY
        else @Suppress("DEPRECATION") Bitmap.CompressFormat.WEBP

    /** Taruh gambar di kanvas 512x512 transparan. crop=false: utuh (ada ruang kosong), crop=true: penuh (dipotong). */
    private fun toCanvas(src: Bitmap, crop: Boolean): Bitmap {
        val out = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val sx = SIZE.toFloat() / src.width
        val sy = SIZE.toFloat() / src.height
        val s = if (crop) maxOf(sx, sy) else minOf(sx, sy)
        val w = src.width * s
        val h = src.height * s
        val l = (SIZE - w) / 2f
        val t = (SIZE - h) / 2f
        Canvas(out).drawBitmap(
            src, null, RectF(l, t, l + w, t + h),
            Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        )
        return out
    }

    // ---------- Foto -> stiker diam ----------

    private fun imageToWebp(input: File, crop0: Boolean, circle: Boolean = false, top: String = "", bottom: String = ""): ByteArray {
        val crop = crop0 || circle || top.isNotBlank() || bottom.isNotBlank()
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(input.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IllegalArgumentException("Gambar tidak bisa dibaca")
        var sample = 1
        while (bounds.outWidth / sample > 2048 || bounds.outHeight / sample > 2048) sample *= 2
        var bmp = BitmapFactory.decodeFile(
            input.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample }
        ) ?: throw IllegalArgumentException("Gambar tidak bisa dibaca")

        // Foto dari kamera sering menyimpan arah putar di EXIF
        try {
            val deg = when (ExifInterface(input.absolutePath)
                .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
            if (deg != 0f) {
                val r = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(deg) }, true)
                bmp.recycle()
                bmp = r
            }
        } catch (_: Throwable) {
        }

        var canvas = toCanvas(bmp, crop)
        bmp.recycle()
        if (circle) {
            val o2 = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
            val c2 = Canvas(o2)
            val p2 = Paint(Paint.ANTI_ALIAS_FLAG)
            c2.drawCircle(SIZE / 2f, SIZE / 2f, SIZE / 2f, p2)
            p2.xfermode = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SRC_IN)
            c2.drawBitmap(canvas, 0f, 0f, p2)
            canvas.recycle()
            canvas = o2
        }
        if (top.isNotBlank() || bottom.isNotBlank()) memeText(canvas, top.trim(), bottom.trim())
        try {
            var q = 80
            while (true) {
                val bos = ByteArrayOutputStream()
                canvas.compress(webpFormat(), q, bos)
                val data = bos.toByteArray()
                if (data.size <= MAX_STATIC || q <= 15) return data
                q -= 12
            }
        } finally {
            canvas.recycle()
        }
    }

    // ---------- Video/GIF -> stiker animasi ----------

    private fun videoToWebp(input: File, crop: Boolean): ByteArray {
        val r = MediaMetadataRetriever()
        val frames = ArrayList<Bitmap>()
        try {
            r.setDataSource(input.absolutePath)
            val durMs = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
            var vw = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
            var vh = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
            if (rot == 90 || rot == 270) { val t = vw; vw = vh; vh = t }

            // Kecilkan saat mengambil frame supaya hemat memori (sisi terpanjang 640)
            var dw = 0
            var dh = 0
            if (vw > 0 && vh > 0) {
                val k = 640f / maxOf(vw, vh)
                dw = maxOf(2, (vw * minOf(1f, k)).toInt())
                dh = maxOf(2, (vh * minOf(1f, k)).toInt())
            }

            val totalMs = if (durMs <= 0) 3000L else minOf(durMs, MAX_MS)
            val fps = 8
            val stepMs = 1000L / fps
            val count = maxOf(1, (totalMs / stepMs).toInt())
            var last: Bitmap? = null
            for (i in 0 until count) {
                val us = i * stepMs * 1000L
                val raw = try {
                    if (dw > 0) r.getScaledFrameAtTime(us, MediaMetadataRetriever.OPTION_CLOSEST, dw, dh)
                    else r.getFrameAtTime(us, MediaMetadataRetriever.OPTION_CLOSEST)
                } catch (_: Throwable) {
                    null
                }
                if (raw != null) {
                    last = toCanvas(raw, crop)
                    raw.recycle()
                }
                // frame gagal diambil: pakai ulang frame sebelumnya
                if (last != null) frames.add(if (raw != null) last else last.copy(Bitmap.Config.ARGB_8888, false))
            }
            if (frames.isEmpty()) throw IllegalArgumentException("Video tidak bisa dibaca")

            // Coba kualitas tinggi dulu, turunkan kualitas / jumlah frame sampai muat di batas WhatsApp
            val attempts = listOf(
                50 to 1, 38 to 1, 26 to 1,
                45 to 2, 32 to 2, 22 to 2,
                30 to 3, 20 to 4
            )
            var result = ByteArray(0)
            for ((q, skip) in attempts) {
                val pick = frames.filterIndexed { idx, _ -> idx % skip == 0 }
                result = muxAnimated(pick, q, (stepMs * skip).toInt())
                if (result.size <= MAX_ANIM) return result
            }
            throw IllegalArgumentException("Video terlalu rumit untuk jadi stiker, coba yang lebih pendek atau lebih sederhana")
        } finally {
            frames.forEach { if (!it.isRecycled) it.recycle() }
            try { r.release() } catch (_: Throwable) {}
        }
    }

    // ---------- Video -> stiker animasi HALUS (dipakai !stikeraudio) ----------
    // FPS dijaga tinggi (15, turun ke 12 / 10 hanya kalau terpaksa) dan yang dikorbankan lebih dulu
    // adalah ketajaman gambar, supaya gerakan tidak patah-patah. Frame dikodekan satu per satu
    // (tidak ditumpuk di memori) karena videonya bisa sampai 10 detik.

    private data class Level(val fps: Int, val q: Int, val scale: Float)

    private val SMOOTH_LEVELS = listOf(
        Level(15, 50, 1f), Level(15, 40, 1f), Level(15, 32, 0.8f), Level(15, 26, 0.7f),
        Level(12, 32, 0.8f), Level(12, 26, 0.7f),
        Level(10, 30, 0.7f), Level(10, 22, 0.6f), Level(10, 16, 0.5f)
    )

    private fun encodeFrame(canvas: Bitmap, q: Int, scale: Float): ByteArray {
        var src = canvas
        var tmp: Bitmap? = null
        if (scale < 0.99f) {
            val w = maxOf(16, (SIZE * scale).toInt())
            val small = Bitmap.createScaledBitmap(canvas, w, w, true)
            tmp = Bitmap.createScaledBitmap(small, SIZE, SIZE, true)
            small.recycle()
            src = tmp
        }
        try {
            val bos = ByteArrayOutputStream()
            src.compress(webpFormat(), q, bos)
            return frameChunks(bos.toByteArray())
        } finally {
            tmp?.recycle()
        }
    }

    private fun videoToWebpSmooth(input: File, crop: Boolean, maxMs: Long): ByteArray {
        val deadline = System.currentTimeMillis() + 30_000L
        val r = MediaMetadataRetriever()
        try {
            r.setDataSource(input.absolutePath)
            val durMs = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
            var vw = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
            var vh = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
            if (rot == 90 || rot == 270) { val t = vw; vw = vh; vh = t }
            var dw = 0
            var dh = 0
            if (vw > 0 && vh > 0) {
                val k = 640f / maxOf(vw, vh)
                dw = maxOf(2, (vw * minOf(1f, k)).toInt())
                dh = maxOf(2, (vh * minOf(1f, k)).toInt())
            }
            // lebih dari batas = dipotong otomatis di awal video
            // Video lebih panjang dari batas dipotong di awal (kecepatan normal, tidak dipercepat)
            val srcMs = if (durMs <= 0) 3000L else durMs
            val speed = 1.0
            val totalMs = minOf(srcMs, maxMs)

            fun canvasAt(ms: Long): Bitmap? {
                val raw: Bitmap = (try {
                    if (dw > 0) r.getScaledFrameAtTime((ms * speed).toLong() * 1000L, MediaMetadataRetriever.OPTION_CLOSEST, dw, dh)
                    else r.getFrameAtTime((ms * speed).toLong() * 1000L, MediaMetadataRetriever.OPTION_CLOSEST)
                } catch (_: Throwable) {
                    null
                }) ?: return null
                val c = toCanvas(raw, crop)
                raw.recycle()
                return c
            }

            // Perkiraan ukuran dari beberapa frame contoh, supaya tidak mencoba semua tingkat dari awal
            val samples = ArrayList<Bitmap>()
            for (i in 0 until 6) canvasAt(minOf(totalMs - 1, totalMs * i / 6))?.let { samples.add(it) }
            if (samples.isEmpty()) throw IllegalArgumentException("Video tidak bisa dibaca")
            val estimates = SMOOTH_LEVELS.map { lv ->
                val avg = samples.map { encodeFrame(it, lv.q, lv.scale).size + 40 }.average()
                avg * lv.fps * totalMs / 1000.0
            }
            samples.forEach { it.recycle() }

            var passes = 0
            for ((idx, lv) in SMOOTH_LEVELS.withIndex()) {
                if (estimates[idx] > MAX_ANIM * 1.15 && idx < SMOOTH_LEVELS.lastIndex) continue
                if (++passes > 3) break
                val frameMs = 1000 / lv.fps
                val count = maxOf(1, (totalMs / frameMs).toInt())
                val chunksList = ArrayList<ByteArray>(count)
                var size = 0
                var last: ByteArray? = null
                var tooBig = false
                for (i in 0 until count) {
                    if (System.currentTimeMillis() > deadline) throw java.util.concurrent.TimeoutException()
                    val c = canvasAt(i.toLong() * frameMs)
                    val chunk = if (c != null) {
                        try { encodeFrame(c, lv.q, lv.scale) } finally { c.recycle() }
                    } else last
                    if (chunk == null) continue
                    last = chunk
                    chunksList.add(chunk)
                    size += chunk.size + 24
                    if (size > MAX_ANIM && idx < SMOOTH_LEVELS.lastIndex) { tooBig = true; break }
                }
                if (chunksList.isEmpty()) throw IllegalArgumentException("Video tidak bisa dibaca")
                if (tooBig) continue
                val out = muxChunks(chunksList, frameMs)
                if (out.size <= MAX_ANIM) return out
            }
            throw IllegalArgumentException("Video terlalu rumit untuk jadi stiker 10 detik, coba yang lebih sederhana")
        } finally {
            try { r.release() } catch (_: Throwable) {}
        }
    }

    /** Rakit WebP animasi dari potongan frame yang sudah dikodekan. */
    private fun muxChunks(frames: List<ByteArray>, frameMs: Int): ByteArray {
        val body = ByteArrayOutputStream()
        fourCC(body, "VP8X"); le32(body, 10)
        body.write(0x12); body.write(0); body.write(0); body.write(0)
        le24(body, SIZE - 1); le24(body, SIZE - 1)
        fourCC(body, "ANIM"); le32(body, 6)
        le32(body, 0); le16(body, 0)
        for (chunks in frames) {
            val payload = 16 + chunks.size
            fourCC(body, "ANMF"); le32(body, payload)
            le24(body, 0); le24(body, 0)
            le24(body, SIZE - 1); le24(body, SIZE - 1)
            le24(body, frameMs)
            body.write(0x02)
            body.write(chunks)
            if (payload and 1 == 1) body.write(0)
        }
        val riff = ByteArrayOutputStream()
        fourCC(riff, "RIFF"); le32(riff, 4 + body.size()); fourCC(riff, "WEBP")
        riff.write(body.toByteArray())
        return riff.toByteArray()
    }

    private fun le16(o: ByteArrayOutputStream, v: Int) {
        o.write(v and 0xFF); o.write((v shr 8) and 0xFF)
    }

    private fun le24(o: ByteArrayOutputStream, v: Int) {
        o.write(v and 0xFF); o.write((v shr 8) and 0xFF); o.write((v shr 16) and 0xFF)
    }

    private fun le32(o: ByteArrayOutputStream, v: Int) {
        o.write(v and 0xFF); o.write((v shr 8) and 0xFF); o.write((v shr 16) and 0xFF); o.write((v shr 24) and 0xFF)
    }

    private fun fourCC(o: ByteArrayOutputStream, s: String) {
        o.write(s.toByteArray(Charsets.US_ASCII))
    }

    private fun readLe32(d: ByteArray, p: Int): Int =
        (d[p].toInt() and 0xFF) or ((d[p + 1].toInt() and 0xFF) shl 8) or
            ((d[p + 2].toInt() and 0xFF) shl 16) or ((d[p + 3].toInt() and 0xFF) shl 24)

    /** Ambil potongan isi gambar (ALPH / VP8 / VP8L) dari satu file WebP satu-frame. */
    private fun frameChunks(webp: ByteArray): ByteArray {
        if (webp.size < 20 || String(webp, 0, 4, Charsets.US_ASCII) != "RIFF" ||
            String(webp, 8, 4, Charsets.US_ASCII) != "WEBP"
        ) throw IllegalStateException("Hasil WebP tidak valid")
        val out = ByteArrayOutputStream()
        var p = 12
        while (p + 8 <= webp.size) {
            val cc = String(webp, p, 4, Charsets.US_ASCII)
            val sz = readLe32(webp, p + 4)
            if (sz < 0 || p + 8 + sz > webp.size) break
            if (cc == "ALPH" || cc == "VP8 " || cc == "VP8L") {
                out.write(webp, p, 8 + sz)
                if (sz and 1 == 1) out.write(0)
            }
            p += 8 + sz + (sz and 1)
        }
        return out.toByteArray()
    }

    /** Rakit WebP animasi (VP8X + ANIM + ANMF per frame) langsung dari frame WebP biasa. */
    private fun muxAnimated(frames: List<Bitmap>, quality: Int, frameMs: Int): ByteArray {
        val body = ByteArrayOutputStream()
        // VP8X: animasi + alpha, kanvas 512x512
        fourCC(body, "VP8X"); le32(body, 10)
        body.write(0x12); body.write(0); body.write(0); body.write(0)
        le24(body, SIZE - 1); le24(body, SIZE - 1)
        // ANIM: latar transparan, ulang tanpa henti
        fourCC(body, "ANIM"); le32(body, 6)
        le32(body, 0); le16(body, 0)

        for (bmp in frames) {
            val bos = ByteArrayOutputStream()
            bmp.compress(webpFormat(), quality, bos)
            val chunks = frameChunks(bos.toByteArray())
            val payload = 16 + chunks.size
            fourCC(body, "ANMF"); le32(body, payload)
            le24(body, 0); le24(body, 0)               // posisi X, Y
            le24(body, SIZE - 1); le24(body, SIZE - 1) // lebar-1, tinggi-1
            le24(body, frameMs)                        // durasi frame (ms)
            body.write(0x02)                           // tanpa blend, tanpa dispose
            body.write(chunks)
            if (payload and 1 == 1) body.write(0)
        }

        val riff = ByteArrayOutputStream()
        fourCC(riff, "RIFF"); le32(riff, 4 + body.size()); fourCC(riff, "WEBP")
        riff.write(body.toByteArray())
        return riff.toByteArray()
    }



    // ---------- !iqc: gambar pesan gaya menu tekan-lama WhatsApp iOS (digambar oleh IqcRenderer.kt) ----------

    private fun iqcImage(input: File, o: JSONObject): ByteArray {
        val text = input.readText(Charsets.UTF_8).trim()
        if (text.isEmpty()) throw IllegalArgumentException("Teksnya kosong")
        val time = o.optString("time", "21.20").ifBlank { "21.20" }
        val battery = o.optInt("battery", 70)
        return IqcRenderer.render(text, time, battery, o.optBoolean("mine", false), o.optInt("signal", 4))
    }

    // ---------- !nulis / !folio: teks jadi tulisan tangan di kertas bergaris ----------

    private fun nulisImage(input: File, o: JSONObject): ByteArray {
        val text = input.readText(Charsets.UTF_8).trim()
        if (text.isEmpty()) throw IllegalArgumentException("Teksnya kosong")
        val folio = o.optBoolean("folio", false)
        val date = o.optString("date", "")
        val W = 1080
        val gap = 54f
        val left = if (folio) 170f else 160f
        val right = W - 70f
        val topY = if (folio) 230f else 190f

        val ink = TextPaint(Paint.ANTI_ALIAS_FLAG)
        ink.color = Color.parseColor("#1b3a8c")
        ink.textSize = 40f
        ink.typeface = Typeface.create("cursive", Typeface.NORMAL)

        // bungkus teks per baris (kata tidak dipotong kecuali satu kata lebih lebar dari baris)
        val lines = ArrayList<String>()
        for (para in text.split("\n")) {
            var cur = ""
            for (word in para.split(" ")) {
                val t = if (cur.isEmpty()) word else "$cur $word"
                if (ink.measureText(t) <= right - left) { cur = t; continue }
                if (cur.isNotEmpty()) lines.add(cur)
                var w = word
                while (ink.measureText(w) > right - left && w.length > 1) {
                    var n = ink.breakText(w, true, right - left, null)
                    if (n < 1) n = 1
                    lines.add(w.substring(0, n))
                    w = w.substring(n)
                }
                cur = w
            }
            lines.add(cur)
        }
        val H = maxOf(1500f, topY + gap * (lines.size + 2)).toInt()

        val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(Color.parseColor(if (folio) "#fffefa" else "#fbfbf4"))

        val ruled = Paint(Paint.ANTI_ALIAS_FLAG)
        ruled.color = Color.parseColor("#b7cdea")
        ruled.strokeWidth = 2f
        var y = topY
        while (y < H - 30f) {
            c.drawLine(0f, y, W.toFloat(), y, ruled)
            y += gap
        }
        val margin = Paint(Paint.ANTI_ALIAS_FLAG)
        margin.color = Color.parseColor("#e57373")
        margin.strokeWidth = 3f
        if (folio) {
            c.drawLine(left - 40f, 0f, left - 40f, H.toFloat(), margin)
            c.drawLine(left - 28f, 0f, left - 28f, H.toFloat(), margin)
            c.drawLine(0f, topY - gap, W.toFloat(), topY - gap, margin)
            val hd = TextPaint(ink)
            hd.textSize = 34f
            if (date.isNotBlank()) c.drawText(date, W - 70f - hd.measureText(date), topY - gap - 14f, hd)
            c.drawText("Nama :", left, topY - gap - 14f, hd)
        } else {
            c.drawLine(left - 30f, 0f, left - 30f, H.toFloat(), margin)
        }
        // lubang buku di tepi kiri
        val hole = Paint(Paint.ANTI_ALIAS_FLAG)
        hole.color = Color.parseColor("#dcdcd2")
        var hy = 120f
        while (hy < H - 60f) {
            c.drawCircle(38f, hy, 15f, hole)
            hy += 330f
        }

        for ((i, ln) in lines.withIndex()) {
            val base = topY + gap * (i + 1) - 13f
            // sedikit goyang supaya terlihat ditulis tangan
            val jitter = ((i * 7) % 5 - 2) * 0.6f
            c.save()
            c.rotate(jitter * 0.25f, left, base)
            c.drawText(ln, left + (i % 3) * 1.5f, base + jitter, ink)
            c.restore()
        }

        val bos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, bos)
        return bos.toByteArray()
    }

    // ---------- Stiker brat (teks di latar warna) ----------

    private fun bratPaint(size: Float, fg: Int, blur: Boolean): TextPaint {
        val p = TextPaint(Paint.ANTI_ALIAS_FLAG)
        p.color = fg
        p.typeface = Typeface.create("sans-serif-condensed", Typeface.NORMAL)
        p.textSize = size
        if (blur) p.maskFilter = BlurMaskFilter(2.2f, BlurMaskFilter.Blur.NORMAL)
        return p
    }

    private fun bratLayout(text: String, paint: TextPaint, width: Int): StaticLayout =
        StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setLineSpacing(0f, 0.92f)
            .setJustificationMode(Layout.JUSTIFICATION_MODE_INTER_WORD)
            .build()

    /** Ukuran huruf terbesar yang membuat seluruh teks muat di kanvas (kata terpanjang tidak boleh terpotong). */
    private fun bratFontSize(text: String): Float {
        val w = SIZE - 48
        val maxH = SIZE - 48
        val widest = text.split(Regex("\\s+")).filter { it.isNotEmpty() }
        var size = 320f
        while (size > 14f) {
            val p = bratPaint(size, Color.BLACK, false)
            val fitsWord = widest.all { p.measureText(it) <= w }
            if (fitsWord && bratLayout(text, p, w).height <= maxH) return size
            size -= 2f
        }
        return 14f
    }

    private fun bratBitmap(text: String, size: Float, bg: Int, fg: Int): Bitmap {
        val bmp = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(bg)
        val layout = bratLayout(text, bratPaint(size, fg, true), SIZE - 48)
        c.save()
        c.translate(24f, 20f)
        layout.draw(c)
        c.restore()
        return bmp
    }

    private fun parseHex(v: String?, def: Int): Int =
        try { Color.parseColor("#" + (v ?: "").trimStart('#')) } catch (_: Throwable) { def }

    /** Brat dibuat agak buram (tidak terlalu HD): kecilkan lalu besarkan lagi dengan penghalusan. */
    private fun bratSoft(src: Bitmap): Bitmap {
        val w = src.width
        val h = src.height
        val small = Bitmap.createScaledBitmap(src, maxOf(8, (w * 0.55f).toInt()), maxOf(8, (h * 0.55f).toInt()), true)
        val out = Bitmap.createScaledBitmap(small, w, h, true)
        if (small !== src && small !== out) small.recycle()
        if (src !== out) src.recycle()
        return out
    }

    private fun bratSticker(input: File, o: JSONObject, animated: Boolean): ByteArray {
        val text = input.readText(Charsets.UTF_8).trim()
        if (text.isEmpty()) throw IllegalArgumentException("Teksnya kosong")
        val bg = parseHex(o.optString("bg"), Color.parseColor("#FFFFFF"))
        val fg = parseHex(o.optString("fg"), Color.BLACK)
        val size = bratFontSize(text)

        if (!animated) {
            val bmp = bratSoft(bratBitmap(text, size, bg, fg))
            try {
                var q = 85
                while (true) {
                    val bos = ByteArrayOutputStream()
                    bmp.compress(webpFormat(), q, bos)
                    val data = bos.toByteArray()
                    if (data.size <= MAX_STATIC || q <= 20) return data
                    q -= 15
                }
            } finally {
                bmp.recycle()
            }
        }

        // Animasi: kata muncul satu per satu, kalimat panjang digabung supaya maksimal ~24 gambar
        val words = text.split(Regex("\\s+")).filter { it.isNotEmpty() }
        val step = maxOf(1, Math.ceil(words.size / 24.0).toInt())
        val frames = ArrayList<Bitmap>()
        try {
            var k = step
            while (true) {
                val upto = minOf(k, words.size)
                frames.add(bratSoft(bratBitmap(words.take(upto).joinToString(" "), size, bg, fg)))
                if (upto >= words.size) break
                k += step
            }
            val last = frames.last()
            repeat(3) { frames.add(last.copy(Bitmap.Config.ARGB_8888, false)) } // tahan di kalimat utuh
            var result = ByteArray(0)
            for (q in listOf(75, 55, 40, 28)) {
                result = muxAnimated(frames, q, 450)
                if (result.size <= MAX_ANIM) return result
            }
            throw IllegalArgumentException("Teks terlalu panjang untuk stiker animasi, coba lebih pendek")
        } finally {
            frames.forEach { if (!it.isRecycled) it.recycle() }
        }
    }

    // ---------- Stiker -> foto / video biasa (!toimg) ----------

    /** Stiker diam -> PNG. Bagian transparan diberi latar putih supaya tidak jadi hitam di WhatsApp. */
    private fun webpToPng(input: File): ByteArray {
        val src = BitmapFactory.decodeFile(input.absolutePath)
            ?: throw IllegalArgumentException("Stiker tidak bisa dibaca")
        val flat = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        try {
            val c = Canvas(flat)
            c.drawColor(Color.WHITE)
            c.drawBitmap(src, 0f, 0f, null)
            val bos = ByteArrayOutputStream()
            flat.compress(Bitmap.CompressFormat.PNG, 100, bos)
            return bos.toByteArray()
        } finally {
            src.recycle()
            flat.recycle()
        }
    }

    private class WebpFrame(
        val bmp: Bitmap, val x: Int, val y: Int, val w: Int, val h: Int,
        val durMs: Int, val dispose: Boolean, val blend: Boolean
    )

    private fun readLe24(d: ByteArray, p: Int): Int =
        (d[p].toInt() and 0xff) or ((d[p + 1].toInt() and 0xff) shl 8) or ((d[p + 2].toInt() and 0xff) shl 16)

    /** Baca WebP animasi: ukuran kanvas + tiap frame (dibungkus jadi WebP biasa lalu didekode). */
    private fun parseAnimatedWebp(data: ByteArray, canvas: IntArray): List<WebpFrame> {
        val frames = ArrayList<WebpFrame>()
        var pos = 12
        while (pos + 8 <= data.size) {
            val tag = String(data, pos, 4, Charsets.US_ASCII)
            val size = readLe32(data, pos + 4)
            val body = pos + 8
            if (size < 0 || body + size > data.size) break
            if (tag == "VP8X" && size >= 10) {
                canvas[0] = readLe24(data, body + 4) + 1
                canvas[1] = readLe24(data, body + 7) + 1
            } else if (tag == "ANMF" && size > 16) {
                val fx = readLe24(data, body) * 2
                val fy = readLe24(data, body + 3) * 2
                val fw = readLe24(data, body + 6) + 1
                val fh = readLe24(data, body + 9) + 1
                val dur = readLe24(data, body + 12)
                val flags = data[body + 15].toInt()
                val payload = data.copyOfRange(body + 16, body + size)
                // Bungkus: RIFF + VP8X (ada alpha) + data frame
                val bos = ByteArrayOutputStream()
                fourCC(bos, "RIFF")
                le32(bos, 4 + 18 + payload.size)
                fourCC(bos, "WEBP")
                fourCC(bos, "VP8X")
                le32(bos, 10)
                bos.write(0x10); bos.write(0); bos.write(0); bos.write(0)
                le24(bos, fw - 1)
                le24(bos, fh - 1)
                bos.write(payload)
                val wrapped = bos.toByteArray()
                val bmp = BitmapFactory.decodeByteArray(wrapped, 0, wrapped.size)
                if (bmp != null) {
                    frames.add(WebpFrame(bmp, fx, fy, fw, fh, dur, flags and 1 != 0, flags and 2 == 0))
                }
            }
            pos = body + size + (size and 1)
        }
        return frames
    }

    /** Isi gambar masukan encoder (YUV420) dari bitmap. */
    private fun fillImage(img: android.media.Image, bmp: Bitmap) {
        val w = bmp.width
        val h = bmp.height
        val px = IntArray(w * h)
        bmp.getPixels(px, 0, w, 0, 0, w, h)
        val pl = img.planes
        val yb = pl[0].buffer
        val ub = pl[1].buffer
        val vb = pl[2].buffer
        val yRow = pl[0].rowStride
        val yPix = pl[0].pixelStride
        val uRow = pl[1].rowStride
        val uPix = pl[1].pixelStride
        val vRow = pl[2].rowStride
        val vPix = pl[2].pixelStride
        for (y in 0 until h) {
            for (x in 0 until w) {
                val c = px[y * w + x]
                val r = (c shr 16) and 0xff
                val g = (c shr 8) and 0xff
                val b = c and 0xff
                val yy = ((66 * r + 129 * g + 25 * b + 128) shr 8) + 16
                yb.put(y * yRow + x * yPix, yy.coerceIn(0, 255).toByte())
                if (y % 2 == 0 && x % 2 == 0) {
                    val u = ((-38 * r - 74 * g + 112 * b + 128) shr 8) + 128
                    val v = ((112 * r - 94 * g - 18 * b + 128) shr 8) + 128
                    ub.put((y / 2) * uRow + (x / 2) * uPix, u.coerceIn(0, 255).toByte())
                    vb.put((y / 2) * vRow + (x / 2) * vPix, v.coerceIn(0, 255).toByte())
                }
            }
        }
    }

    /** Stiker animasi -> MP4 (H.264, 15 fps, maksimal 10 detik, latar putih). */
    private fun webpToMp4(input: File, out: File) {
        val canvasSize = IntArray(2)
        val frames = parseAnimatedWebp(input.readBytes(), canvasSize)
        val cw = canvasSize[0]
        val ch = canvasSize[1]
        if (frames.isEmpty() || cw <= 0 || ch <= 0) throw IllegalArgumentException("Stiker animasi tidak bisa dibaca")

        val scale = minOf(1f, 512f / maxOf(cw, ch))
        val vw = maxOf(2, (cw * scale).toInt() / 2 * 2)
        val vh = maxOf(2, (ch * scale).toInt() / 2 * 2)
        val fps = 15
        val frameUs = 1_000_000L / fps

        // Waktu akhir tiap frame (ms)
        val ends = LongArray(frames.size)
        var acc = 0L
        for ((i, f) in frames.withIndex()) {
            acc += maxOf(f.durMs, 20)
            ends[i] = acc
        }
        val totalMs = minOf(acc, 10_000L)
        val total = maxOf(1, (totalMs * fps / 1000).toInt())

        val full = Bitmap.createBitmap(cw, ch, Bitmap.Config.ARGB_8888)
        val fullCanvas = Canvas(full)
        fullCanvas.drawColor(Color.WHITE)
        val video = Bitmap.createBitmap(vw, vh, Bitmap.Config.ARGB_8888)
        val videoCanvas = Canvas(video)
        val white = Paint().apply { color = Color.WHITE; style = Paint.Style.FILL }
        val scalePaint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        var composed = -1

        val fmt = MediaFormat.createVideoFormat("video/avc", vw, vh).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
            setInteger(MediaFormat.KEY_BIT_RATE, 1_500_000)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
        }
        val enc = MediaCodec.createEncoderByType("video/avc")
        var muxer: MediaMuxer? = null
        try {
            enc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            enc.start()
            val mx = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer = mx
            val info = MediaCodec.BufferInfo()
            var track = -1
            var started = false
            var k = 0
            var inputDone = false
            var outputDone = false
            var idx = 0
            while (!outputDone) {
                if (!inputDone) {
                    val ii = enc.dequeueInputBuffer(10_000)
                    if (ii >= 0) {
                        if (k >= total) {
                            enc.queueInputBuffer(ii, 0, 0, k * frameUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inputDone = true
                        } else {
                            val tMs = k * 1000L / fps
                            while (idx < frames.size - 1 && ends[idx] <= tMs) idx++
                            // Susun frame berurutan sampai frame yang sedang tampil
                            while (composed < idx) {
                                if (composed >= 0 && frames[composed].dispose) {
                                    val pf = frames[composed]
                                    fullCanvas.drawRect(pf.x.toFloat(), pf.y.toFloat(), (pf.x + pf.w).toFloat(), (pf.y + pf.h).toFloat(), white)
                                }
                                composed++
                                val f = frames[composed]
                                if (!f.blend) {
                                    fullCanvas.drawRect(f.x.toFloat(), f.y.toFloat(), (f.x + f.w).toFloat(), (f.y + f.h).toFloat(), white)
                                }
                                fullCanvas.drawBitmap(f.bmp, f.x.toFloat(), f.y.toFloat(), null)
                            }
                            videoCanvas.drawColor(Color.WHITE)
                            videoCanvas.drawBitmap(full, null, RectF(0f, 0f, vw.toFloat(), vh.toFloat()), scalePaint)
                            val img = enc.getInputImage(ii)
                                ?: throw IllegalStateException("Pengubah video perangkat ini tidak didukung")
                            fillImage(img, video)
                            enc.queueInputBuffer(ii, 0, vw * vh * 3 / 2, k * frameUs, 0)
                            k++
                        }
                    }
                }
                val oi = enc.dequeueOutputBuffer(info, 10_000)
                if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    track = mx.addTrack(enc.outputFormat)
                    mx.start()
                    started = true
                } else if (oi >= 0) {
                    val buf = enc.getOutputBuffer(oi)
                    if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) info.size = 0
                    if (buf != null && info.size > 0 && started) {
                        buf.position(info.offset)
                        buf.limit(info.offset + info.size)
                        mx.writeSampleData(track, buf, info)
                    }
                    enc.releaseOutputBuffer(oi, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
                }
            }
            mx.stop()
        } finally {
            try { enc.stop() } catch (_: Throwable) {}
            try { enc.release() } catch (_: Throwable) {}
            try { muxer?.release() } catch (_: Throwable) {}
            frames.forEach { if (!it.bmp.isRecycled) it.bmp.recycle() }
            full.recycle()
            video.recycle()
        }
    }

    // ---------- Video -> audio (.m4a) ----------

    /** Salin jalur suara dari video tanpa encode ulang. */
    private fun extractAudio(input: File, out: File, limitUs: Long = MAX_MS * 1000L) {
        val ex = MediaExtractor()
        var mux: MediaMuxer? = null
        var started = false
        try {
            ex.setDataSource(input.absolutePath)
            var idx = -1
            var fmt: MediaFormat? = null
            for (i in 0 until ex.trackCount) {
                val f = ex.getTrackFormat(i)
                if ((f.getString(MediaFormat.KEY_MIME) ?: "").startsWith("audio/")) {
                    idx = i; fmt = f; break
                }
            }
            if (idx < 0 || fmt == null) throw IllegalArgumentException("Video ini tidak punya suara")
            ex.selectTrack(idx)
            mux = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            val track = mux.addTrack(fmt)
            mux.start()
            started = true
            val buf = ByteBuffer.allocate(1 shl 20)
            val info = MediaCodec.BufferInfo()
            while (true) {
                buf.clear()
                val n = ex.readSampleData(buf, 0)
                if (n < 0) break
                val t = ex.sampleTime
                if (t > limitUs) break // bawaan: samakan dengan panjang stiker
                info.offset = 0
                info.size = n
                info.presentationTimeUs = t
                info.flags = if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0)
                    MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                mux.writeSampleData(track, buf, info)
                ex.advance()
            }
        } finally {
            try { if (started) mux?.stop() } catch (_: Throwable) {}
            try { mux?.release() } catch (_: Throwable) {}
            try { ex.release() } catch (_: Throwable) {}
        }
    }

    // ---------- Audio -> Ogg/Opus (syarat stiker bersuara WhatsApp) ----------

    /** Ambil suara dari video/audio, ubah ke mono 48 kHz, lalu encode Opus 32 kbps dalam wadah Ogg. Butuh Android 10+. */
    private fun toOpus(input: File, out: File, limitMs: Long = MAX_MS, fit: Boolean = false) {
        if (Build.VERSION.SDK_INT < 29) {
            throw IllegalStateException("butuh Android 10 ke atas untuk membuat audio Opus")
        }
        var pcm = if (fit) decodeToMono48k(input, 60_000L) else decodeToMono48k(input, limitMs)
        if (fit) {
            // suara lebih panjang dari batas dipercepat (sama seperti videonya) supaya muat di limitMs
            val maxSamples = 48000.0 * limitMs / 1000.0
            if (pcm.size > maxSamples) {
                val factor = minOf(pcm.size / maxSamples, 6.0)
                pcm = AudioFx.resample(pcm, factor)
                if (pcm.size > maxSamples) pcm = pcm.copyOf(maxSamples.toInt())
            }
        }
        if (pcm.isEmpty()) throw IllegalArgumentException("Video ini tidak punya suara")
        encodeOpus(pcm, out)
    }

    private fun encodeOpus(pcm: ShortArray, out: File) {

        val rate = 48000
        val fmt = MediaFormat.createAudioFormat("audio/opus", rate, 1)
        fmt.setInteger(MediaFormat.KEY_BIT_RATE, 32000)
        val enc = MediaCodec.createEncoderByType("audio/opus")
        var mux: MediaMuxer? = null
        var started = false
        try {
            enc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            enc.start()
            val m = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_OGG)
            mux = m
            var track = -1
            val info = MediaCodec.BufferInfo()
            var pos = 0 // posisi sampel PCM yang sudah dimasukkan
            var inDone = false
            var outDone = false
            var idle = 0
            while (!outDone) {
                if (!inDone) {
                    val i = enc.dequeueInputBuffer(10000)
                    if (i >= 0) {
                        val b = enc.getInputBuffer(i)!!
                        b.clear()
                        val n = minOf(pcm.size - pos, b.capacity() / 2)
                        if (n <= 0) {
                            enc.queueInputBuffer(i, 0, 0, pos * 1_000_000L / rate, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inDone = true
                        } else {
                            val bb = b.order(java.nio.ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                            bb.put(pcm, pos, n)
                            enc.queueInputBuffer(i, 0, n * 2, pos * 1_000_000L / rate, 0)
                            pos += n
                        }
                    }
                }
                val o = enc.dequeueOutputBuffer(info, 10000)
                when {
                    o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        track = m.addTrack(enc.outputFormat)
                        m.start()
                        started = true
                    }
                    o >= 0 -> {
                        idle = 0
                        val b = enc.getOutputBuffer(o)!!
                        val isConfig = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
                        if (!isConfig && info.size > 0) {
                            if (!started) throw IllegalStateException("encoder Opus tidak memberi format keluaran")
                            b.position(info.offset)
                            b.limit(info.offset + info.size)
                            m.writeSampleData(track, b, info)
                        }
                        enc.releaseOutputBuffer(o, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outDone = true
                    }
                    else -> if (++idle > 600) throw IllegalStateException("encoder Opus tidak merespons")
                }
            }
        } finally {
            try { if (started) mux?.stop() } catch (_: Throwable) {}
            try { mux?.release() } catch (_: Throwable) {}
            try { enc.stop() } catch (_: Throwable) {}
            try { enc.release() } catch (_: Throwable) {}
        }
        if (out.length() <= 0L) throw IllegalStateException("hasil Opus kosong")
    }

    // ---------- Gabung suara ke video hasil stiker (!tomedia stiker bersuara) ----------

    /** Ubah suara (Ogg/Opus dsb.) jadi AAC lalu gabungkan ke MP4 video. Kalau suara gagal diproses, video tetap dikirim tanpa suara. */
    private fun muxAudioIntoMp4(video: File, audio: File, out: File) {
        var durMs = 10_000L
        try {
            val r = MediaMetadataRetriever()
            try {
                r.setDataSource(video.absolutePath)
                durMs = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: durMs
            } finally {
                try { r.release() } catch (_: Throwable) {}
            }
        } catch (_: Throwable) {
        }
        val m4a = File(out.parentFile, out.name + ".m4a")
        try {
            val pcm = decodeToMono48k(audio, durMs + 200L)
            if (pcm.isEmpty()) throw IllegalStateException("suara kosong")
            encodeAac(pcm, m4a)
            muxVideoAudio(video, m4a, out, durMs * 1000L)
        } catch (_: Throwable) {
            // Suara gagal diproses: kirim videonya saja daripada gagal total
            out.delete()
            video.copyTo(out, overwrite = true)
        } finally {
            m4a.delete()
        }
    }

    private fun encodeAac(pcm: ShortArray, out: File) {
        val rate = 48000
        val fmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1)
        fmt.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        fmt.setInteger(MediaFormat.KEY_BIT_RATE, 64000)
        fmt.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
        val enc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        var mux: MediaMuxer? = null
        var started = false
        try {
            enc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            enc.start()
            val m = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            mux = m
            var track = -1
            val info = MediaCodec.BufferInfo()
            var pos = 0
            var inDone = false
            var outDone = false
            var idle = 0
            while (!outDone) {
                if (!inDone) {
                    val i = enc.dequeueInputBuffer(10000)
                    if (i >= 0) {
                        val b = enc.getInputBuffer(i)!!
                        b.clear()
                        val n = minOf(pcm.size - pos, b.capacity() / 2)
                        if (n <= 0) {
                            enc.queueInputBuffer(i, 0, 0, pos * 1_000_000L / rate, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inDone = true
                        } else {
                            val bb = b.order(java.nio.ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                            bb.put(pcm, pos, n)
                            enc.queueInputBuffer(i, 0, n * 2, pos * 1_000_000L / rate, 0)
                            pos += n
                        }
                    }
                }
                val o = enc.dequeueOutputBuffer(info, 10000)
                when {
                    o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        track = m.addTrack(enc.outputFormat)
                        m.start()
                        started = true
                    }
                    o >= 0 -> {
                        idle = 0
                        val b = enc.getOutputBuffer(o)!!
                        val isConfig = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
                        if (!isConfig && info.size > 0) {
                            if (!started) throw IllegalStateException("encoder AAC tidak memberi format keluaran")
                            b.position(info.offset)
                            b.limit(info.offset + info.size)
                            m.writeSampleData(track, b, info)
                        }
                        enc.releaseOutputBuffer(o, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outDone = true
                    }
                    else -> if (++idle > 600) throw IllegalStateException("encoder AAC tidak merespons")
                }
            }
        } finally {
            try { if (started) mux?.stop() } catch (_: Throwable) {}
            try { mux?.release() } catch (_: Throwable) {}
            try { enc.stop() } catch (_: Throwable) {}
            try { enc.release() } catch (_: Throwable) {}
        }
        if (out.length() <= 0L) throw IllegalStateException("hasil AAC kosong")
    }

    /** Satukan jalur video dari [video] dan jalur suara dari [audio] ke satu MP4. Suara dipotong sepanjang video. */
    private fun muxVideoAudio(video: File, audio: File, out: File, limitUs: Long) {
        val vx = MediaExtractor()
        val ax = MediaExtractor()
        var mux: MediaMuxer? = null
        var started = false
        try {
            vx.setDataSource(video.absolutePath)
            ax.setDataSource(audio.absolutePath)
            fun firstTrack(ex: MediaExtractor, prefix: String): Int {
                for (i in 0 until ex.trackCount) {
                    if ((ex.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: "").startsWith(prefix)) return i
                }
                return -1
            }
            val vi = firstTrack(vx, "video/")
            val ai = firstTrack(ax, "audio/")
            if (vi < 0 || ai < 0) throw IllegalStateException("jalur video/suara tidak ditemukan")
            vx.selectTrack(vi)
            ax.selectTrack(ai)
            val mx = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            mux = mx
            val vt = mx.addTrack(vx.getTrackFormat(vi))
            val at = mx.addTrack(ax.getTrackFormat(ai))
            mx.start()
            started = true
            val buf = ByteBuffer.allocate(1 shl 20)
            val info = MediaCodec.BufferInfo()
            fun copy(ex: MediaExtractor, track: Int, limit: Long) {
                while (true) {
                    buf.clear()
                    val n = ex.readSampleData(buf, 0)
                    if (n < 0) break
                    val t = ex.sampleTime
                    if (t > limit) break
                    info.offset = 0
                    info.size = n
                    info.presentationTimeUs = t
                    info.flags = if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0)
                        MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                    mx.writeSampleData(track, buf, info)
                    ex.advance()
                }
            }
            copy(vx, vt, Long.MAX_VALUE)
            copy(ax, at, limitUs)
        } finally {
            try { if (started) mux?.stop() } catch (_: Throwable) {}
            try { mux?.release() } catch (_: Throwable) {}
            try { vx.release() } catch (_: Throwable) {}
            try { ax.release() } catch (_: Throwable) {}
        }
    }

    /** Teks meme: putih bertepi hitam, atas dan bawah gambar. */
    private fun memeText(bmp: Bitmap, top: String, bottom: String) {
        val c = Canvas(bmp)
        fun draw(text: String, atTop: Boolean) {
            if (text.isEmpty()) return
            val t = text.uppercase()
            var size = 64f
            val fill = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE; typeface = android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT_BOLD, android.graphics.Typeface.BOLD)
            }
            val stroke = TextPaint(fill).apply { color = Color.BLACK; style = Paint.Style.STROKE }
            val w = SIZE - 40
            fun layoutFor(paint: TextPaint): StaticLayout =
                StaticLayout.Builder.obtain(t, 0, t.length, paint, w).setAlignment(Layout.Alignment.ALIGN_CENTER).build()
            fill.textSize = size; stroke.textSize = size; stroke.strokeWidth = size / 7f
            var lay = layoutFor(fill)
            while (lay.height > SIZE / 3 && size > 24f) {
                size -= 4f
                fill.textSize = size; stroke.textSize = size; stroke.strokeWidth = size / 7f
                lay = layoutFor(fill)
            }
            val lay2 = layoutFor(stroke)
            val y = if (atTop) 12f else (SIZE - lay.height - 12f)
            c.save(); c.translate(20f, y); lay2.draw(c); lay.draw(c); c.restore()
        }
        draw(top, true)
        draw(bottom, false)
    }

    /** Efek suara: decode -> ubah PCM -> encode Opus (Ogg). Butuh Android 10+. */
    private fun audioFx(input: File, out: File, op: String) {
        if (Build.VERSION.SDK_INT < 29) throw IllegalStateException("butuh Android 10 ke atas untuk efek suara")
        val pcm = decodeToMono48k(input, FX_MAX_MS)
        if (pcm.isEmpty()) throw IllegalArgumentException("Tidak ada suara di file ini")
        encodeOpus(AudioFx.apply(op, pcm), out)
    }

    /**
     * Ukur kekerasan suara (untuk .antistroll): decode lalu hitung puncak, RMS tertinggi per jendela 400 ms,
     * RMS keseluruhan, dan porsi sampel yang terpotong (clipping). Semua dalam dBFS. Hasil JSON.
     */
    private fun loudness(input: File): ByteArray {
        val pcm = decodeToMono48k(input, 15_000L)
        if (pcm.isEmpty()) throw IllegalArgumentException("Tidak ada suara di file ini")
        val win = 19200 // 400 ms pada 48 kHz
        var peak = 0
        var clipped = 0
        var sumSq = 0.0
        var winSq = 0.0
        var winN = 0
        var maxWinSq = 0.0
        for (s in pcm) {
            val a = kotlin.math.abs(s.toInt())
            if (a > peak) peak = a
            if (a >= 32000) clipped++
            val sq = a.toDouble() * a
            sumSq += sq
            winSq += sq
            if (++winN == win) {
                if (winSq / win > maxWinSq) maxWinSq = winSq / win
                winSq = 0.0
                winN = 0
            }
        }
        // sisa jendela terakhir ikut dihitung kalau cukup panjang (>= 100 ms) atau kalau satu-satunya jendela
        if (winN >= 4800 || maxWinSq == 0.0) {
            val r = winSq / maxOf(winN, 1)
            if (r > maxWinSq) maxWinSq = r
        }
        fun db(v: Double) = if (v <= 0.0) -120.0 else 20.0 * kotlin.math.log10(v / 32768.0)
        fun r1(v: Double) = Math.round(v * 10.0) / 10.0
        val o = JSONObject()
        o.put("peakDb", r1(db(peak.toDouble())))
        o.put("rmsDb", r1(db(Math.sqrt(sumSq / pcm.size))))
        o.put("shortDb", r1(db(Math.sqrt(maxWinSq))))
        o.put("clipPct", r1(clipped * 100.0 / pcm.size))
        o.put("ms", pcm.size / 48)
        return o.toString().toByteArray(Charsets.UTF_8)
    }

    /** Decode jalur suara (maks limitMs) menjadi PCM 16-bit mono 48 kHz. */
    private fun decodeToMono48k(input: File, limitMs: Long = MAX_MS): ShortArray {
        val ex = MediaExtractor()
        var dec: MediaCodec? = null
        try {
            ex.setDataSource(input.absolutePath)
            var idx = -1
            var fmt: MediaFormat? = null
            for (i in 0 until ex.trackCount) {
                val f = ex.getTrackFormat(i)
                if ((f.getString(MediaFormat.KEY_MIME) ?: "").startsWith("audio/")) { idx = i; fmt = f; break }
            }
            if (idx < 0 || fmt == null) return ShortArray(0)
            ex.selectTrack(idx)
            var srcRate = if (fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
            var ch = if (fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2
            val d = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!)
            dec = d
            d.configure(fmt, null, null, 0)
            d.start()

            val raw = ByteArrayOutputStream()
            val info = MediaCodec.BufferInfo()
            var inDone = false
            var outDone = false
            var idle = 0
            while (!outDone) {
                if (!inDone) {
                    val i = d.dequeueInputBuffer(10000)
                    if (i >= 0) {
                        val b = d.getInputBuffer(i)!!
                        b.clear()
                        val n = ex.readSampleData(b, 0)
                        val t = ex.sampleTime
                        if (n < 0 || t > limitMs * 1000L) {
                            d.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inDone = true
                        } else {
                            d.queueInputBuffer(i, 0, n, t, 0)
                            ex.advance()
                        }
                    }
                }
                val o = d.dequeueOutputBuffer(info, 10000)
                when {
                    o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val nf = d.outputFormat
                        if (nf.containsKey(MediaFormat.KEY_SAMPLE_RATE)) srcRate = nf.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        if (nf.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) ch = nf.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    }
                    o >= 0 -> {
                        idle = 0
                        val b = d.getOutputBuffer(o)!!
                        if (info.size > 0) {
                            val bytes = ByteArray(info.size)
                            b.position(info.offset)
                            b.get(bytes)
                            raw.write(bytes)
                        }
                        d.releaseOutputBuffer(o, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outDone = true
                    }
                    else -> if (++idle > 600) throw IllegalStateException("decoder audio tidak merespons")
                }
            }

            val bytes = raw.toByteArray()
            val total = bytes.size / 2
            val frames = total / maxOf(1, ch)
            if (frames <= 0) return ShortArray(0)
            val bb = ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            // gabung semua kanal jadi mono
            val mono = ShortArray(frames)
            for (f in 0 until frames) {
                var sum = 0
                for (c in 0 until ch) sum += bb.get(f * ch + c).toInt()
                mono[f] = (sum / ch).toShort()
            }
            if (srcRate == 48000) return mono
            // ubah ke 48 kHz (interpolasi linear)
            val outLen = (frames.toLong() * 48000L / srcRate).toInt()
            val res = ShortArray(outLen)
            val ratio = srcRate.toDouble() / 48000.0
            for (k in 0 until outLen) {
                val p = k * ratio
                val a = p.toInt()
                val bIdx = minOf(a + 1, frames - 1)
                val fr = p - a
                res[k] = (mono[a] * (1 - fr) + mono[bIdx] * fr).toInt().toShort()
            }
            return res
        } finally {
            try { dec?.stop() } catch (_: Throwable) {}
            try { dec?.release() } catch (_: Throwable) {}
            try { ex.release() } catch (_: Throwable) {}
        }
    }
}
