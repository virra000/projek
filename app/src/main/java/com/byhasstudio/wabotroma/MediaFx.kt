package com.byhasstudio.wabotroma

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.media.ExifInterface
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Efek foto untuk perintah tools media di bot (hd, blur, hitamputih, putar, kompres, dst.).
 * Dipanggil oleh StickerConverter untuk permintaan bertipe "imgfx":
 *   <id>.req  JSON {"type":"imgfx","op":"hd|blur|bw|negatif|sepia|terang|gelap|flip|mirror|rotate|small|compress|pixel|unblur|combo|sketch|vignette|duotone|polaroid|glitch|oldphoto|cartoon|tiltshift|crop","arg":N}
 * Fungsi fx() juga dipakai VideoFx untuk memberi efek yang sama ke tiap frame video.
 * Hasilnya selalu JPEG.
 */
object MediaFx {
    private const val MAX_IN = 2048   // sisi terpanjang saat foto dibaca
    private const val MAX_HD = 2048   // batas sisi terpanjang hasil HD

    fun process(input: File, op: String, arg: Int): ByteArray {
        val src = decode(input)
        var out: Bitmap = src
        var quality = 92
        try {
            out = if (op == "compress") {
                quality = 25
                val k = 1280f / maxOf(src.width, src.height)
                if (k >= 1f) src else scaleTo(src, maxOf(1, (src.width * k).toInt()), maxOf(1, (src.height * k).toInt()))
            } else {
                fx(src, op, arg)
            }
            return encode(out, quality)
        } finally {
            if (out !== src && !out.isRecycled) out.recycle()
            if (!src.isRecycled) src.recycle()
        }
    }

    /** Efek untuk satu gambar. Hasilnya bisa bitmap baru atau [src] sendiri. Dipakai juga oleh VideoFx per frame. */
    fun fx(src: Bitmap, op: String, arg: Int): Bitmap = when (op) {
        "hd" -> hd(src)
        "blur" -> blur(src, arg)
        "bw" -> colorFx(src, ColorMatrix().apply { setSaturation(0f) })
        "negatif" -> colorFx(
            src,
            ColorMatrix(floatArrayOf(
                -1f, 0f, 0f, 0f, 255f,
                0f, -1f, 0f, 0f, 255f,
                0f, 0f, -1f, 0f, 255f,
                0f, 0f, 0f, 1f, 0f
            ))
        )
        "sepia" -> colorFx(src, sepiaMatrix())
        "terang" -> colorFx(
            src,
            ColorMatrix(floatArrayOf(
                1.2f, 0f, 0f, 0f, 25f,
                0f, 1.2f, 0f, 0f, 25f,
                0f, 0f, 1.2f, 0f, 25f,
                0f, 0f, 0f, 1f, 0f
            ))
        )
        "gelap" -> colorFx(
            src,
            ColorMatrix(floatArrayOf(
                0.8f, 0f, 0f, 0f, -25f,
                0f, 0.8f, 0f, 0f, -25f,
                0f, 0f, 0.8f, 0f, -25f,
                0f, 0f, 0f, 1f, 0f
            ))
        )
        "flip" -> transform(src, Matrix().apply { postScale(1f, -1f) })
        "mirror" -> transform(src, Matrix().apply { postScale(-1f, 1f) })
        "rotate" -> {
            val deg = if (arg == 90 || arg == 180 || arg == 270) arg else 90
            transform(src, Matrix().apply { postRotate(deg.toFloat()) })
        }
        "small" -> scaleTo(src, maxOf(32, src.width / 2), maxOf(32, src.height / 2))
        "pixel" -> pixelate(src, arg)
        "unblur" -> sharpenTimes(src, if (arg in 1..8) arg else 2)
        "combo" -> {
            val big = hd(src)
            val r = sharpenTimes(big, if (arg in 1..8) arg else 3)
            big.recycle()
            r
        }
        "sketch" -> sketch(src)
        "vignette" -> vignette(src)
        "duotone" -> duotone(src)
        "polaroid" -> polaroid(src)
        "glitch" -> glitch(src)
        "oldphoto" -> oldphoto(src)
        "cartoon" -> cartoon(src)
        "tiltshift" -> tiltshift(src)
        "crop" -> cropRatio(src, arg)
        else -> throw IllegalArgumentException("Efek tidak dikenal")
    }

    // ---------- Baca foto (hormati arah putar EXIF) ----------

    private fun decode(input: File): Bitmap {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(input.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IllegalArgumentException("Gambar tidak bisa dibaca")
        var sample = 1
        while (bounds.outWidth / sample > MAX_IN || bounds.outHeight / sample > MAX_IN) sample *= 2
        var bmp = BitmapFactory.decodeFile(
            input.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample }
        ) ?: throw IllegalArgumentException("Gambar tidak bisa dibaca")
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
        return bmp
    }

    /** Simpan sebagai JPEG di atas latar putih (JPEG tidak mengenal transparan). */
    private fun encode(b: Bitmap, q: Int): ByteArray {
        val flat = Bitmap.createBitmap(b.width, b.height, Bitmap.Config.ARGB_8888)
        Canvas(flat).apply {
            drawColor(Color.WHITE)
            drawBitmap(b, 0f, 0f, null)
        }
        val bos = ByteArrayOutputStream()
        flat.compress(Bitmap.CompressFormat.JPEG, q, bos)
        flat.recycle()
        return bos.toByteArray()
    }

    // ---------- Efek ----------

    private fun transform(src: Bitmap, m: Matrix): Bitmap =
        Bitmap.createBitmap(src, 0, 0, src.width, src.height, m, true)

    private fun colorFx(src: Bitmap, m: ColorMatrix): Bitmap {
        val o = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        val p = Paint().apply { colorFilter = ColorMatrixColorFilter(m) }
        Canvas(o).apply {
            drawColor(Color.WHITE)
            drawBitmap(src, 0f, 0f, p)
        }
        return o
    }

    /** Ubah ukuran bertahap (turun/naik per 2x) supaya hasilnya halus. */
    private fun scaleTo(src: Bitmap, w: Int, h: Int): Bitmap {
        var cur = src
        var cw = src.width
        var ch = src.height
        while (cw / 2 >= w && ch / 2 >= h) {
            val n = Bitmap.createScaledBitmap(cur, cw / 2, ch / 2, true)
            if (n !== cur && cur !== src) cur.recycle()
            cur = n; cw /= 2; ch /= 2
        }
        while (cw * 2 <= w && ch * 2 <= h) {
            val n = Bitmap.createScaledBitmap(cur, cw * 2, ch * 2, true)
            if (n !== cur && cur !== src) cur.recycle()
            cur = n; cw *= 2; ch *= 2
        }
        if (cw != w || ch != h) {
            val n = Bitmap.createScaledBitmap(cur, w, h, true)
            if (n !== cur && cur !== src) cur.recycle()
            cur = n
        }
        return cur
    }

    /** arg = kekuatan blur 1..10 (bawaan 5). */
    private fun blur(src: Bitmap, arg: Int): Bitmap {
        val s = if (arg in 1..10) arg else 5
        val f = 1 + s * 2
        val w = src.width
        val h = src.height
        val down = scaleTo(src, maxOf(8, w / f), maxOf(8, h / f))
        val up = scaleTo(down, w, h)
        if (down !== src && down !== up) down.recycle()
        return up
    }

    /** arg = ukuran kotak piksel 4..64 (bawaan 16). */
    private fun pixelate(src: Bitmap, arg: Int): Bitmap {
        val bs = if (arg in 4..64) arg else 16
        val small = Bitmap.createScaledBitmap(src, maxOf(1, src.width / bs), maxOf(1, src.height / bs), false)
        val big = Bitmap.createScaledBitmap(small, src.width, src.height, false)
        if (small !== big && small !== src) small.recycle()
        return big
    }

    /** HD: perbesar (maksimal 2x, sisi terpanjang 2048) lalu pertajam. */
    private fun hd(src: Bitmap): Bitmap {
        val maxSide = maxOf(src.width, src.height)
        val k = minOf(2f, MAX_HD.toFloat() / maxSide)
        val big = if (k > 1.05f) scaleTo(src, (src.width * k).toInt(), (src.height * k).toInt()) else src
        val sharp = sharpen(big)
        if (big !== src) big.recycle()
        return sharp
    }

    private fun sh(c: Int, u: Int, d: Int, l: Int, r: Int, s: Int): Int {
        val cc = (c shr s) and 0xFF
        val lap = 4 * cc - ((u shr s) and 0xFF) - ((d shr s) and 0xFF) - ((l shr s) and 0xFF) - ((r shr s) and 0xFF)
        val v = cc + (lap * 0.6f).toInt()
        return if (v < 0) 0 else if (v > 255) 255 else v
    }

    private fun sharpen(src: Bitmap): Bitmap {
        val w = src.width
        val h = src.height
        val px = IntArray(w * h)
        src.getPixels(px, 0, w, 0, 0, w, h)
        val out = IntArray(w * h)
        for (y in 0 until h) {
            for (x in 0 until w) {
                val i = y * w + x
                if (x == 0 || y == 0 || x == w - 1 || y == h - 1) {
                    out[i] = px[i]
                    continue
                }
                val c = px[i]
                val u = px[i - w]
                val d = px[i + w]
                val l = px[i - 1]
                val r = px[i + 1]
                out[i] = (0xFF shl 24) or
                    (sh(c, u, d, l, r, 16) shl 16) or
                    (sh(c, u, d, l, r, 8) shl 8) or
                    sh(c, u, d, l, r, 0)
            }
        }
        val o = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        o.setPixels(out, 0, w, 0, 0, w, h)
        return o
    }

    // ---------- Efek tambahan ----------

    private fun sepiaMatrix(): ColorMatrix = ColorMatrix(floatArrayOf(
        0.393f, 0.769f, 0.189f, 0f, 0f,
        0.349f, 0.686f, 0.168f, 0f, 0f,
        0.272f, 0.534f, 0.131f, 0f, 0f,
        0f, 0f, 0f, 1f, 0f
    ))

    private fun lum(c: Int): Int =
        (((c shr 16) and 0xFF) * 299 + ((c shr 8) and 0xFF) * 587 + (c and 0xFF) * 114) / 1000

    private fun clamp255(v: Int): Int = if (v < 0) 0 else if (v > 255) 255 else v

    private fun pixelsOf(b: Bitmap): IntArray {
        val a = IntArray(b.width * b.height)
        b.getPixels(a, 0, b.width, 0, 0, b.width, b.height)
        return a
    }

    private fun fromPixels(a: IntArray, w: Int, h: Int): Bitmap {
        val o = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        o.setPixels(a, 0, w, 0, 0, w, h)
        return o
    }

    /** Pertajam [n] kali (hasil selalu bitmap baru). */
    private fun sharpenTimes(src: Bitmap, n: Int): Bitmap {
        var cur = sharpen(src)
        for (i in 1 until n) {
            val nx = sharpen(cur)
            cur.recycle()
            cur = nx
        }
        return cur
    }

    /** Sketsa pensil: gambar abu-abu dibagi versi negatif yang diburamkan (color dodge). */
    private fun sketch(src: Bitmap): Bitmap {
        val gray = colorFx(src, ColorMatrix().apply { setSaturation(0f) })
        val inv = colorFx(
            gray,
            ColorMatrix(floatArrayOf(
                -1f, 0f, 0f, 0f, 255f,
                0f, -1f, 0f, 0f, 255f,
                0f, 0f, -1f, 0f, 255f,
                0f, 0f, 0f, 1f, 0f
            ))
        )
        val bl = blur(inv, 4)
        val g = pixelsOf(gray)
        val b = pixelsOf(bl)
        val o = IntArray(g.size)
        for (i in g.indices) {
            val gv = g[i] and 0xFF
            val bv = b[i] and 0xFF
            val v = if (bv >= 255) 255 else clamp255(gv * 255 / (255 - bv))
            o[i] = (0xFF shl 24) or (v shl 16) or (v shl 8) or v
        }
        val w = src.width
        val h = src.height
        if (bl !== inv) bl.recycle()
        inv.recycle()
        gray.recycle()
        return fromPixels(o, w, h)
    }

    /** Pinggiran gelap membulat. */
    private fun vignette(src: Bitmap): Bitmap {
        val w = src.width
        val h = src.height
        val o = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(o)
        c.drawBitmap(src, 0f, 0f, null)
        val r = Math.hypot(w / 2.0, h / 2.0).toFloat()
        val p = Paint().apply {
            shader = RadialGradient(
                w / 2f, h / 2f, r,
                intArrayOf(0x00000000, 0x00000000, 0xCC000000.toInt()),
                floatArrayOf(0f, 0.5f, 1f),
                Shader.TileMode.CLAMP
            )
        }
        c.drawRect(0f, 0f, w.toFloat(), h.toFloat(), p)
        return o
    }

    /** Dua warna: bayangan biru tua, cahaya merah muda. */
    private fun duotone(src: Bitmap): Bitmap {
        val a = pixelsOf(src)
        for (i in a.indices) {
            val l = lum(a[i])
            val r = 30 + (225 * l) / 255
            val g = 20 + (90 * l) / 255
            val b = 100 + (60 * l) / 255
            a[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
        }
        return fromPixels(a, src.width, src.height)
    }

    /** Foto polaroid: bingkai krem, bagian bawah lebih tebal. */
    private fun polaroid(src: Bitmap): Bitmap {
        val b = maxOf(8, maxOf(src.width, src.height) / 25)
        val o = Bitmap.createBitmap(src.width + 2 * b, src.height + b + b * 4, Bitmap.Config.ARGB_8888)
        val c = Canvas(o)
        c.drawColor(Color.rgb(250, 248, 240))
        c.drawBitmap(src, b.toFloat(), b.toFloat(), null)
        return o
    }

    /** Glitch: kanal merah/biru bergeser dan beberapa pita baris melompat. */
    private fun glitch(src: Bitmap): Bitmap {
        val w = src.width
        val h = src.height
        val a = pixelsOf(src)
        val o = IntArray(a.size)
        val shift = maxOf(2, w / 50)
        val rnd = java.util.Random(7)
        val rowOff = IntArray(h)
        var y0 = 0
        while (y0 < h) {
            val band = 4 + rnd.nextInt(maxOf(5, h / 14))
            val off = if (rnd.nextInt(4) == 0) rnd.nextInt(shift * 6 + 1) - shift * 3 else 0
            for (y in y0 until minOf(h, y0 + band)) rowOff[y] = off
            y0 += band
        }
        for (y in 0 until h) {
            val row = y * w
            for (x in 0 until w) {
                val sx = (x + rowOff[y]).coerceIn(0, w - 1)
                val r = (a[row + (sx - shift).coerceIn(0, w - 1)] shr 16) and 0xFF
                val g = (a[row + sx] shr 8) and 0xFF
                val b = a[row + (sx + shift).coerceIn(0, w - 1)] and 0xFF
                o[row + x] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
            }
        }
        return fromPixels(o, w, h)
    }

    /** Foto jadul: sepia pudar, bintik, dan pinggiran gelap. */
    private fun oldphoto(src: Bitmap): Bitmap {
        val s = colorFx(src, sepiaMatrix())
        val a = pixelsOf(s)
        val rnd = java.util.Random(11)
        for (i in a.indices) {
            val n = rnd.nextInt(25) - 12
            val c = a[i]
            val r = clamp255(((c shr 16) and 0xFF) * 9 / 10 + 12 + n)
            val g = clamp255(((c shr 8) and 0xFF) * 9 / 10 + 12 + n)
            val b = clamp255((c and 0xFF) * 9 / 10 + 12 + n)
            a[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
        }
        val n = fromPixels(a, src.width, src.height)
        s.recycle()
        val v = vignette(n)
        n.recycle()
        return v
    }

    private fun q48(v: Int): Int = minOf(255, (v / 48) * 48 + 24)

    /** Kartun: warna dibuat bertingkat, garis tepi dihitamkan. */
    private fun cartoon(src: Bitmap): Bitmap {
        val w = src.width
        val h = src.height
        val sm = blur(src, 1)
        val a = pixelsOf(sm)
        val orig = pixelsOf(src)
        val l = IntArray(w * h)
        for (i in l.indices) l[i] = lum(orig[i])
        val o = IntArray(w * h)
        for (y in 0 until h) {
            for (x in 0 until w) {
                val i = y * w + x
                var edge = false
                if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
                    val gx = -l[i - w - 1] + l[i - w + 1] - 2 * l[i - 1] + 2 * l[i + 1] - l[i + w - 1] + l[i + w + 1]
                    val gy = -l[i - w - 1] - 2 * l[i - w] - l[i - w + 1] + l[i + w - 1] + 2 * l[i + w] + l[i + w + 1]
                    edge = Math.abs(gx) + Math.abs(gy) > 200
                }
                if (edge) {
                    o[i] = 0xFF000000.toInt()
                } else {
                    val c = a[i]
                    o[i] = (0xFF shl 24) or (q48((c shr 16) and 0xFF) shl 16) or (q48((c shr 8) and 0xFF) shl 8) or q48(c and 0xFF)
                }
            }
        }
        if (sm !== src) sm.recycle()
        return fromPixels(o, w, h)
    }

    private fun mixCh(p: Int, q: Int, t: Float, s: Int): Int =
        (((p shr s) and 0xFF) * (1f - t) + ((q shr s) and 0xFF) * t).toInt()

    /** Tilt-shift: pita tengah tetap tajam, atas-bawah makin buram. */
    private fun tiltshift(src: Bitmap): Bitmap {
        val w = src.width
        val h = src.height
        val bl = blur(src, 6)
        val a = pixelsOf(src)
        val b = pixelsOf(bl)
        for (y in 0 until h) {
            val d = Math.abs(y - h / 2f) / (h / 2f)
            val t = ((d - 0.25f) / 0.45f).coerceIn(0f, 1f)
            if (t <= 0f) continue
            for (x in 0 until w) {
                val i = y * w + x
                a[i] = (0xFF shl 24) or (mixCh(a[i], b[i], t, 16) shl 16) or (mixCh(a[i], b[i], t, 8) shl 8) or mixCh(a[i], b[i], t, 0)
            }
        }
        if (bl !== src) bl.recycle()
        return fromPixels(a, w, h)
    }

    /** Potong tengah ke rasio tertentu. arg = lebar * 1000 + tinggi (mis. 16009 = 16:9); selain itu 1:1. */
    private fun cropRatio(src: Bitmap, arg: Int): Bitmap {
        var aw = if (arg >= 1000) arg / 1000 else 1
        var ah = if (arg >= 1000) arg % 1000 else 1
        if (aw <= 0 || ah <= 0) { aw = 1; ah = 1 }
        val target = aw.toFloat() / ah
        val cur = src.width.toFloat() / src.height
        var cw = src.width
        var ch = src.height
        if (cur > target) cw = (src.height * target).toInt() else ch = (src.width / target).toInt()
        cw = maxOf(2, minOf(cw, src.width))
        ch = maxOf(2, minOf(ch, src.height))
        return Bitmap.createBitmap(src, (src.width - cw) / 2, (src.height - ch) / 2, cw, ch)
    }
}
