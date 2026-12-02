package com.byhasstudio.wabotroma

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.text.TextPaint
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Gambar kartu (bukan stiker) yang digambar langsung dengan Canvas Android, dipanggil lewat
 * StickerConverter type "card". JSON: {"style":"tweet|notif|quote|sertifikat|ytkomen", "a","b","c" (teks tambahan),
 * "dark":true|false, "n1","n2" (angka tampilan)}. Isi .in = teks utama (UTF-8). Hasil PNG.
 */
object CardRenderer {
    private val PALETTES = listOf(
        intArrayOf(0xFF667EEA.toInt(), 0xFF764BA2.toInt()),
        intArrayOf(0xFFF7971E.toInt(), 0xFFFFD200.toInt()),
        intArrayOf(0xFF11998E.toInt(), 0xFF38EF7D.toInt()),
        intArrayOf(0xFFEB3349.toInt(), 0xFFF45C43.toInt()),
        intArrayOf(0xFF2193B0.toInt(), 0xFF6DD5ED.toInt()),
        intArrayOf(0xFF0F2027.toInt(), 0xFF2C5364.toInt()),
        intArrayOf(0xFFDA22FF.toInt(), 0xFF9733EE.toInt())
    )

    fun render(text: String, o: JSONObject): ByteArray {
        val t = text.trim()
        if (t.isEmpty()) throw IllegalArgumentException("Teksnya kosong")
        val bmp = when (o.optString("style")) {
            "tweet" -> tweet(t, o)
            "notif" -> notif(t, o)
            "quote" -> quote(t, o)
            "sertifikat" -> sertifikat(t, o)
            "ytkomen" -> ytkomen(t, o)
            else -> throw IllegalArgumentException("Gaya kartu tidak dikenal")
        }
        val bos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, bos)
        bmp.recycle()
        return bos.toByteArray()
    }

    // ---------- alat bantu ----------

    private fun paint(size: Float, color: Int, bold: Boolean = false, face: Typeface? = null): TextPaint {
        val p = TextPaint(Paint.ANTI_ALIAS_FLAG)
        p.textSize = size
        p.color = color
        p.typeface = face ?: Typeface.create(Typeface.DEFAULT, if (bold) Typeface.BOLD else Typeface.NORMAL)
        return p
    }

    private fun fill(color: Int): Paint {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = color
        p.style = Paint.Style.FILL
        return p
    }

    /** Bungkus teks per baris; kata yang lebih lebar dari baris dipotong. */
    private fun wrap(text: String, p: Paint, maxW: Float, maxLines: Int = 60): List<String> {
        val lines = ArrayList<String>()
        for (para in text.split("\n")) {
            var cur = ""
            for (word in para.split(" ")) {
                val t = if (cur.isEmpty()) word else "$cur $word"
                if (p.measureText(t) <= maxW) { cur = t; continue }
                if (cur.isNotEmpty()) lines.add(cur)
                var w = word
                while (p.measureText(w) > maxW && w.length > 1) {
                    var n = p.breakText(w, true, maxW, null)
                    if (n < 1) n = 1
                    lines.add(w.substring(0, n))
                    w = w.substring(n)
                }
                cur = w
            }
            lines.add(cur)
        }
        if (lines.size > maxLines) {
            val cut = ArrayList(lines.subList(0, maxLines))
            cut[maxLines - 1] = cut[maxLines - 1].trimEnd().take(40) + "…"
            return cut
        }
        return lines
    }

    private fun colorFor(name: String): Int {
        val pal = intArrayOf(0xFFE57373.toInt(), 0xFF64B5F6.toInt(), 0xFF81C784.toInt(), 0xFFFFB74D.toInt(), 0xFFBA68C8.toInt(), 0xFF4DB6AC.toInt(), 0xFFF06292.toInt())
        return pal[Math.abs(name.hashCode()) % pal.size]
    }

    private fun avatar(c: Canvas, cx: Float, cy: Float, r: Float, name: String) {
        c.drawCircle(cx, cy, r, fill(colorFor(name)))
        val p = paint(r * 1.05f, Color.WHITE, true)
        p.textAlign = Paint.Align.CENTER
        val ch = name.trim().firstOrNull { it.isLetterOrDigit() }?.uppercaseChar()?.toString() ?: "?"
        c.drawText(ch, cx, cy + r * 0.37f, p)
    }

    // ---------- tweet ----------
    private fun tweet(text: String, o: JSONObject): Bitmap {
        val dark = o.optBoolean("dark", false)
        val name = o.optString("a", "Roma").ifBlank { "Roma" }
        val handle = o.optString("b", "").ifBlank { "@" + name.lowercase().filter { it.isLetterOrDigit() }.take(14).ifBlank { "roma" } }
        val bg = if (dark) Color.BLACK else Color.WHITE
        val fg = if (dark) Color.parseColor("#e7e9ea") else Color.parseColor("#0f1419")
        val gray = Color.parseColor("#71767b")
        val W = 1080
        val pad = 60f
        val body = paint(50f, fg)
        val lines = wrap(text, body, W - 2 * pad, 18)
        val lineH = 68f
        val top = 170f
        val H = (top + lines.size * lineH + 250f).toInt()
        val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(bg)
        avatar(c, pad + 48f, 100f, 48f, name)
        c.drawText(name.take(24), pad + 120f, 92f, paint(44f, fg, true))
        c.drawText(handle.take(26), pad + 120f, 140f, paint(38f, gray))
        var y = top + 50f
        for (l in lines) { c.drawText(l, pad, y, body); y += lineH }
        y += 20f
        val jam = o.optString("c", "").ifBlank { "09.41 · 29 Nov 2026" }
        c.drawText(jam, pad, y, paint(36f, gray))
        y += 30f
        c.drawRect(pad, y, W - pad, y + 2f, fill(if (dark) Color.parseColor("#2f3336") else Color.parseColor("#eff3f4")))
        y += 70f
        val num = paint(38f, fg, true)
        val lab = paint(38f, gray)
        var x = pad
        val rt = o.optString("n1", "1,2 rb")
        val lk = o.optString("n2", "15,8 rb")
        c.drawText(rt, x, y, num); x += num.measureText(rt) + 12f
        c.drawText("Repost", x, y, lab); x += lab.measureText("Repost") + 50f
        c.drawText(lk, x, y, num); x += num.measureText(lk) + 12f
        c.drawText("Suka", x, y, lab)
        return bmp
    }

    // ---------- notifikasi ala iOS ----------
    private fun notif(text: String, o: JSONObject): Bitmap {
        val app = o.optString("a", "Pesan").ifBlank { "Pesan" }
        val title = o.optString("b", "").ifBlank { "Roma" }
        val W = 1080
        val m = 40f
        val bodyP = paint(40f, Color.parseColor("#1c1c1e"))
        val lines = wrap(text, bodyP, W - 2 * m - 60f, 4)
        val cardH = 190f + lines.size * 52f
        val H = (cardH + 2 * 120f).toInt()
        val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val pal = PALETTES[Math.abs(app.hashCode()) % PALETTES.size]
        val bgp = Paint(Paint.ANTI_ALIAS_FLAG)
        bgp.shader = LinearGradient(0f, 0f, W.toFloat(), H.toFloat(), pal[0], pal[1], Shader.TileMode.CLAMP)
        c.drawRect(0f, 0f, W.toFloat(), H.toFloat(), bgp)
        val top = 120f
        val card = RectF(m, top, W - m, top + cardH)
        c.drawRoundRect(card, 56f, 56f, fill(Color.argb(235, 245, 245, 247)))
        val icon = RectF(m + 30f, top + 30f, m + 30f + 70f, top + 30f + 70f)
        c.drawRoundRect(icon, 18f, 18f, fill(colorFor(app)))
        val ip = paint(42f, Color.WHITE, true)
        ip.textAlign = Paint.Align.CENTER
        c.drawText(app.trim().take(1).uppercase(), icon.centerX(), icon.centerY() + 15f, ip)
        c.drawText(app.take(22).uppercase(), m + 120f, top + 78f, paint(30f, Color.parseColor("#6c6c70")))
        val st = paint(30f, Color.parseColor("#6c6c70"))
        st.textAlign = Paint.Align.RIGHT
        c.drawText("sekarang", W - m - 30f, top + 78f, st)
        c.drawText(title.take(28), m + 30f, top + 140f, paint(42f, Color.parseColor("#1c1c1e"), true))
        var y = top + 195f
        for (l in lines) { c.drawText(l, m + 30f, y, bodyP); y += 52f }
        return bmp
    }

    // ---------- kartu kutipan ----------
    private fun quote(text: String, o: JSONObject): Bitmap {
        val author = o.optString("a", "")
        val S = 1080
        val bmp = Bitmap.createBitmap(S, S, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val idx = o.optInt("n1", -1).let { if (it in PALETTES.indices) it else Math.abs(text.hashCode()) % PALETTES.size }
        val pal = PALETTES[idx]
        val bgp = Paint(Paint.ANTI_ALIAS_FLAG)
        bgp.shader = LinearGradient(0f, 0f, S.toFloat(), S.toFloat(), pal[0], pal[1], Shader.TileMode.CLAMP)
        c.drawRect(0f, 0f, S.toFloat(), S.toFloat(), bgp)
        val serif = Typeface.create(Typeface.SERIF, Typeface.BOLD)
        val big = paint(260f, Color.argb(70, 255, 255, 255), true, serif)
        c.drawText("“", 70f, 330f, big)
        var size = 78f
        var lines: List<String>
        var p: TextPaint
        while (true) {
            p = paint(size, Color.WHITE, true, serif)
            lines = wrap(text, p, S - 220f, 30)
            if (lines.size * (size * 1.3f) <= 640f || size <= 34f) break
            size -= 4f
        }
        val lineH = size * 1.3f
        p.textAlign = Paint.Align.CENTER
        var y = 520f - lines.size * lineH / 2f + size
        for (l in lines) { c.drawText(l, S / 2f, y, p); y += lineH }
        if (author.isNotBlank()) {
            val ap = paint(44f, Color.argb(230, 255, 255, 255), false, Typeface.create(Typeface.SERIF, Typeface.ITALIC))
            ap.textAlign = Paint.Align.CENTER
            c.drawText("— " + author.take(30), S / 2f, 930f, ap)
        }
        return bmp
    }

    // ---------- sertifikat ----------
    private fun sertifikat(text: String, o: JSONObject): Bitmap {
        val alasan = o.optString("a", "").ifBlank { "Penghargaan Teman Terbaik" }
        val tanggal = o.optString("b", "").ifBlank { "29 November 2026" }
        val W = 1600
        val H = 1130
        val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(Color.parseColor("#fffdf5"))
        val gold = Color.parseColor("#b8860b")
        val b1 = Paint(Paint.ANTI_ALIAS_FLAG)
        b1.style = Paint.Style.STROKE; b1.color = gold; b1.strokeWidth = 14f
        c.drawRect(40f, 40f, W - 40f, H - 40f, b1)
        b1.strokeWidth = 4f
        c.drawRect(75f, 75f, W - 75f, H - 75f, b1)
        val serif = Typeface.create(Typeface.SERIF, Typeface.BOLD)
        val tp = paint(112f, gold, true, serif); tp.textAlign = Paint.Align.CENTER
        c.drawText("SERTIFIKAT", W / 2f, 280f, tp)
        val sp = paint(42f, Color.parseColor("#555555")); sp.textAlign = Paint.Align.CENTER
        c.drawText("diberikan dengan bangga kepada", W / 2f, 370f, sp)
        var ns = 130f
        val cursive = Typeface.create("cursive", Typeface.BOLD)
        var np = paint(ns, Color.parseColor("#1b3a8c"), true, cursive)
        while (np.measureText(text) > W - 300f && ns > 50f) { ns -= 6f; np = paint(ns, Color.parseColor("#1b3a8c"), true, cursive) }
        np.textAlign = Paint.Align.CENTER
        c.drawText(text.take(40), W / 2f, 530f, np)
        c.drawRect(300f, 560f, W - 300f, 564f, fill(gold))
        val rp = paint(46f, Color.parseColor("#333333")); rp.textAlign = Paint.Align.CENTER
        var y = 660f
        for (l in wrap(alasan, rp, W - 400f, 3)) { c.drawText(l, W / 2f, y, rp); y += 64f }
        val dp = paint(38f, Color.parseColor("#555555"))
        c.drawText(tanggal, 190f, H - 170f, dp)
        c.drawRect(170f, H - 150f, 520f, H - 147f, fill(Color.parseColor("#555555")))
        c.drawText("Tanggal", 190f, H - 105f, paint(30f, Color.parseColor("#888888")))
        val sg = paint(38f, Color.parseColor("#555555")); sg.textAlign = Paint.Align.RIGHT
        c.drawText("Roma Bot", W - 190f, H - 170f, sg)
        c.drawRect(W - 520f, H - 150f, W - 170f, H - 147f, fill(Color.parseColor("#555555")))
        val sg2 = paint(30f, Color.parseColor("#888888")); sg2.textAlign = Paint.Align.RIGHT
        c.drawText("Penyelenggara", W - 190f, H - 105f, sg2)
        return bmp
    }

    // ---------- komentar YouTube ----------
    private fun ytkomen(text: String, o: JSONObject): Bitmap {
        val name = o.optString("a", "Roma").ifBlank { "Roma" }
        val W = 1080
        val pad = 50f
        val fg = Color.parseColor("#f1f1f1")
        val gray = Color.parseColor("#aaaaaa")
        val body = paint(44f, fg)
        val lines = wrap(text, body, W - 2 * pad - 130f, 14)
        val H = (150f + lines.size * 60f + 170f).toInt()
        val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(Color.parseColor("#0f0f0f"))
        avatar(c, pad + 45f, 110f, 45f, name)
        val x0 = pad + 120f
        val handle = "@" + name.lowercase().filter { it.isLetterOrDigit() }.take(16).ifBlank { "roma" }
        c.drawText(handle, x0, 100f, paint(36f, fg, true))
        val hw = paint(36f, fg, true).measureText(handle)
        c.drawText(o.optString("b", "").ifBlank { "2 jam yang lalu" }, x0 + hw + 20f, 100f, paint(32f, gray))
        var y = 160f
        for (l in lines) { c.drawText(l, x0, y, body); y += 60f }
        y += 40f
        val lk = o.optString("n1", "1,4 rb")
        c.drawText("👍  $lk", x0, y, paint(38f, fg))
        c.drawText("👎", x0 + 280f, y, paint(38f, fg))
        c.drawText("Balas", x0 + 420f, y, paint(36f, fg, true))
        return bmp
    }
}
