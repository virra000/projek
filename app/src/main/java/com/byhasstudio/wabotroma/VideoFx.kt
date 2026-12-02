package com.byhasstudio.wabotroma

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/**
 * Efek video untuk bot, dikerjakan dengan fitur bawaan Android (tanpa ffmpeg).
 * Dipanggil StickerConverter untuk permintaan bertipe "vidfx":
 *   <id>.req  JSON {"type":"vidfx","op":"stabil|speed|reverse|boomerang|compress|<efek foto>","arg":N}
 *   op efek foto = op MediaFx (bw, negatif, sepia, blur, flip, hd, dst.) yang dipakai ke tiap frame.
 *   fps: arg = frame per detik tujuan (1-60), suara tetap.
 *   speed: arg = kecepatan x10 (5 = 0,5x, 20 = 2x).
 * Hasil: MP4 (H.264, 15 fps, sisi terpanjang maksimal 720; compress 480). Maksimal 30 detik.
 * Suara disalin apa adanya, kecuali speed/reverse/boomerang (suara dibuang karena waktunya berubah).
 *
 * Cara kerja: frame diambil satu per satu dengan MediaMetadataRetriever, diolah jadi Bitmap, lalu di-encode.
 * Stabilisasi: gerak antar frame (geser x/y) diukur dari versi kecil tiap frame, jalurnya dihaluskan,
 * lalu tiap frame digeser berlawanan dan diperbesar sedikit supaya tepi hitam tidak terlihat.
 * Yang diredam hanya goyangan geser (atas-bawah/kiri-kanan), bukan putaran.
 */
object VideoFx {
    private const val MAX_SEC = 30
    private const val FPS = 15
    private const val ZOOM = 1.12f

    fun process(input: File, out: File, op: String, arg: Int) {
        val r = MediaMetadataRetriever()
        var last: Bitmap? = null
        try {
            r.setDataSource(input.absolutePath)
            val durMs = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            if (durMs <= 0) throw IllegalArgumentException("Video tidak bisa dibaca")
            if (durMs > MAX_SEC * 1000L) throw IllegalArgumentException("Video terlalu panjang, maksimal $MAX_SEC detik")
            val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
            var vw = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
            var vh = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
            if (rot == 90 || rot == 270) { val t = vw; vw = vh; vh = t }
            if (vw <= 0 || vh <= 0) throw IllegalArgumentException("Ukuran video tidak terbaca")

            val maxSide = if (op == "compress") 480 else 720
            val k = minOf(1f, maxSide.toFloat() / maxOf(vw, vh))
            val dw = maxOf(2, (vw * k).toInt() / 2 * 2)
            val dh = maxOf(2, (vh * k).toInt() / 2 * 2)

            // fps: arg = frame per detik tujuan (1-60); op lain tetap 15 fps
            val fps = if (op == "fps") arg.coerceIn(1, 60) else FPS
            val stepMs = 1000.0 / fps
            val baseCount = maxOf(2, (durMs / stepMs).toInt())
            val maxUs = maxOf(0L, durMs * 1000L - 1000L)
            var count = baseCount
            var timeOf: (Int) -> Long = { i -> minOf(maxUs, (i * stepMs * 1000).toLong()) }
            when (op) {
                "speed" -> {
                    val sp = (if (arg in 2..80) arg else 20) / 10.0
                    count = maxOf(2, (baseCount / sp).toInt())
                    if (sp < 1.0) count = minOf(count, 900) // batasi hasil slow motion (±60 detik)
                    timeOf = { i -> minOf(maxUs, (i * stepMs * sp * 1000).toLong()) }
                }
                "reverse" -> {
                    timeOf = { i -> maxOf(0L, maxUs - (i * stepMs * 1000).toLong()) }
                }
                "boomerang" -> {
                    count = baseCount * 2
                    timeOf = { i ->
                        val j = if (i < baseCount) i else (baseCount * 2 - 1 - i)
                        minOf(maxUs, (j * stepMs * 1000).toLong())
                    }
                }
            }
            val keepAudio = op != "speed" && op != "reverse" && op != "boomerang"

            // Stabilisasi: ukur gerak dulu (lewat pertama), lalu hitung koreksi tiap frame
            var corrX = FloatArray(0)
            var corrY = FloatArray(0)
            if (op == "stabil") {
                val c = stabilCorrections(r, count, timeOf, dw, dh)
                corrX = c[0]
                corrY = c[1]
            }

            val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
            var outW = 0
            var outH = 0

            var lastT = -1L
            val slow = op == "speed" && arg in 2..9
            fun build(i: Int): Bitmap {
                var tUs = timeOf(i)
                // slow motion: frame sumber yang sama dipakai ulang (tidak diambil berkali-kali) supaya
                // tidak kelamaan dan tidak kena batas waktu
                if (slow) tUs = tUs / 33_333L * 33_333L
                val cached = last
                if (slow && cached != null && !cached.isRecycled && tUs == lastT) return cached
                lastT = tUs
                val raw = try {
                    r.getScaledFrameAtTime(tUs, MediaMetadataRetriever.OPTION_CLOSEST, dw, dh)
                } catch (_: Throwable) {
                    null
                }
                if (raw == null) {
                    // frame gagal diambil: pakai ulang frame sebelumnya
                    return last ?: throw IllegalArgumentException("Frame video tidak bisa dibaca")
                }
                var cur: Bitmap = raw
                if (op == "stabil") {
                    val o = Bitmap.createBitmap(dw, dh, Bitmap.Config.ARGB_8888)
                    val m = Matrix()
                    m.postTranslate(-cur.width / 2f, -cur.height / 2f)
                    m.postScale(ZOOM * dw / cur.width, ZOOM * dh / cur.height)
                    m.postTranslate(dw / 2f + corrX[i], dh / 2f + corrY[i])
                    Canvas(o).drawBitmap(cur, m, paint)
                    cur.recycle()
                    cur = o
                } else if (op != "speed" && op != "reverse" && op != "boomerang" && op != "compress" && op != "fps") {
                    val n = MediaFx.fx(cur, if (op == "hd") "unblur" else op, arg)
                    if (n !== cur) {
                        cur.recycle()
                        cur = n
                    }
                }
                if (outW == 0) {
                    // frame pertama menentukan ukuran keluaran (harus genap untuk H.264)
                    outW = maxOf(2, cur.width and 1.inv())
                    outH = maxOf(2, cur.height and 1.inv())
                }
                if (cur.width != outW || cur.height != outH) {
                    val n = Bitmap.createScaledBitmap(cur, outW, outH, true)
                    if (n !== cur) cur.recycle()
                    cur = n
                }
                val prev = last
                last = cur
                if (prev != null && prev !== cur && !prev.isRecycled) prev.recycle()
                return cur
            }

            val first = build(0)
            val bps = (outW.toLong() * outH * fps * (if (op == "compress") 0.05 else 0.1)).toInt()
                .coerceIn(500_000, 6_000_000)
            val fmt = MediaFormat.createVideoFormat("video/avc", outW, outH).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
                setInteger(MediaFormat.KEY_BIT_RATE, bps)
                setInteger(MediaFormat.KEY_FRAME_RATE, fps)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }

            // Jalur suara dari video asli (kalau ada dan waktunya tidak berubah)
            var aex: MediaExtractor? = null
            var aFmt: MediaFormat? = null
            if (keepAudio) {
                try {
                    val ex = MediaExtractor()
                    ex.setDataSource(input.absolutePath)
                    for (t in 0 until ex.trackCount) {
                        val f = ex.getTrackFormat(t)
                        if ((f.getString(MediaFormat.KEY_MIME) ?: "").startsWith("audio/")) {
                            ex.selectTrack(t)
                            aFmt = f
                            break
                        }
                    }
                    if (aFmt != null) aex = ex else ex.release()
                } catch (_: Throwable) {
                    aex = null
                    aFmt = null
                }
            }

            val enc = MediaCodec.createEncoderByType("video/avc")
            var muxer: MediaMuxer? = null
            try {
                enc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                enc.start()
                val mx = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
                muxer = mx
                val info = MediaCodec.BufferInfo()
                var vTrack = -1
                var aTrack = -1
                var started = false
                var n = 0
                var inputDone = false
                var outputDone = false
                while (!outputDone) {
                    if (!inputDone) {
                        val ii = enc.dequeueInputBuffer(10_000)
                        if (ii >= 0) {
                            if (n >= count) {
                                enc.queueInputBuffer(ii, 0, 0, n * 1_000_000L / fps, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                inputDone = true
                            } else {
                                val bmp = if (n == 0) first else build(n)
                                val img = enc.getInputImage(ii)
                                    ?: throw IllegalStateException("Pengubah video perangkat ini tidak didukung")
                                fillImage(img, bmp)
                                enc.queueInputBuffer(ii, 0, outW * outH * 3 / 2, n * 1_000_000L / fps, 0)
                                n++
                            }
                        }
                    }
                    val oi = enc.dequeueOutputBuffer(info, 10_000)
                    if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        vTrack = mx.addTrack(enc.outputFormat)
                        if (aex != null && aFmt != null) {
                            try { aTrack = mx.addTrack(aFmt) } catch (_: Throwable) { aTrack = -1 }
                        }
                        mx.start()
                        started = true
                    } else if (oi >= 0) {
                        val buf = enc.getOutputBuffer(oi)
                        if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) info.size = 0
                        if (buf != null && info.size > 0 && started) {
                            buf.position(info.offset)
                            buf.limit(info.offset + info.size)
                            mx.writeSampleData(vTrack, buf, info)
                        }
                        enc.releaseOutputBuffer(oi, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
                    }
                }
                if (started && aTrack >= 0 && aex != null) {
                    copyAudio(aex, mx, aTrack, count * 1_000_000L / fps)
                }
                if (started) mx.stop()
            } finally {
                try { enc.stop() } catch (_: Throwable) {}
                try { enc.release() } catch (_: Throwable) {}
                try { muxer?.release() } catch (_: Throwable) {}
                try { aex?.release() } catch (_: Throwable) {}
            }
        } finally {
            try { last?.let { if (!it.isRecycled) it.recycle() } } catch (_: Throwable) {}
            try { r.release() } catch (_: Throwable) {}
        }
    }

    // ---------- Stabilisasi ----------

    /** Hitung geser koreksi (piksel pada ukuran keluaran) untuk tiap frame. Mengembalikan [x, y]. */
    private fun stabilCorrections(
        r: MediaMetadataRetriever, count: Int, timeOf: (Int) -> Long, dw: Int, dh: Int
    ): Array<FloatArray> {
        val tw = 160
        val th = maxOf(16, (tw.toFloat() * dh / dw).toInt())
        val rad = 10
        val tx = FloatArray(count)
        val ty = FloatArray(count)
        var prev: IntArray? = null
        var cx = 0f
        var cy = 0f
        for (i in 0 until count) {
            val b = try {
                r.getScaledFrameAtTime(timeOf(i), MediaMetadataRetriever.OPTION_CLOSEST, tw, th)
            } catch (_: Throwable) {
                null
            }
            val cur = if (b != null) gray(b, tw, th) else prev
            b?.recycle()
            val p = prev
            if (p != null && cur != null && cur !== p) {
                val d = matchShift(p, cur, tw, th, rad)
                cx += d[0]
                cy += d[1]
            }
            tx[i] = cx
            ty[i] = cy
            prev = cur
        }
        // Haluskan jalur gerak (rata-rata bergerak ±10 frame); selisihnya = koreksi
        val win = 10
        val scaleX = dw.toFloat() / tw
        val scaleY = dh.toFloat() / th
        val limX = (ZOOM - 1f) / 2f * dw * 0.9f
        val limY = (ZOOM - 1f) / 2f * dh * 0.9f
        val ox = FloatArray(count)
        val oy = FloatArray(count)
        for (i in 0 until count) {
            val a = maxOf(0, i - win)
            val z = minOf(count - 1, i + win)
            var sx = 0f
            var sy = 0f
            for (j in a..z) { sx += tx[j]; sy += ty[j] }
            val m = (z - a + 1).toFloat()
            ox[i] = ((sx / m - tx[i]) * scaleX).coerceIn(-limX, limX)
            oy[i] = ((sy / m - ty[i]) * scaleY).coerceIn(-limY, limY)
        }
        return arrayOf(ox, oy)
    }

    private fun gray(b: Bitmap, w: Int, h: Int): IntArray {
        val s = if (b.width != w || b.height != h) Bitmap.createScaledBitmap(b, w, h, true) else b
        val px = IntArray(w * h)
        s.getPixels(px, 0, w, 0, 0, w, h)
        if (s !== b) s.recycle()
        for (i in px.indices) {
            val c = px[i]
            px[i] = (((c shr 16) and 0xFF) * 299 + ((c shr 8) and 0xFF) * 587 + (c and 0xFF) * 114) / 1000
        }
        return px
    }

    /** Cari pergeseran isi gambar dari frame a ke frame b (kecocokan blok, selisih terkecil). */
    private fun matchShift(a: IntArray, b: IntArray, w: Int, h: Int, rad: Int): IntArray {
        var best = Long.MAX_VALUE
        var bx = 0
        var by = 0
        for (dy in -rad..rad) {
            for (dx in -rad..rad) {
                var sad = 0L
                var y = rad
                while (y < h - rad) {
                    val row = y * w
                    val row2 = (y + dy) * w
                    var x = rad
                    while (x < w - rad) {
                        val d = a[row + x] - b[row2 + x + dx]
                        sad += if (d < 0) -d else d
                        x += 2
                    }
                    y += 2
                }
                // sedikit condong ke gerak kecil supaya adegan diam tidak "melayang"
                sad += (Math.abs(dx) + Math.abs(dy)) * 6L
                if (sad < best) {
                    best = sad
                    bx = dx
                    by = dy
                }
            }
        }
        return intArrayOf(bx, by)
    }

    // ---------- Encode / suara ----------

    private fun copyAudio(ex: MediaExtractor, mx: MediaMuxer, track: Int, maxUs: Long) {
        val buf = ByteBuffer.allocate(1 shl 20)
        val info = MediaCodec.BufferInfo()
        while (true) {
            buf.clear()
            val n = ex.readSampleData(buf, 0)
            if (n < 0) break
            val t = ex.sampleTime
            if (t > maxUs) break
            info.offset = 0
            info.size = n
            info.presentationTimeUs = t
            info.flags = if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0)
                MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
            mx.writeSampleData(track, buf, info)
            ex.advance()
        }
    }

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
}
