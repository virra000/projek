package com.byhasstudio.wabotroma

import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import java.io.ByteArrayOutputStream
import java.util.Random

/**
 * Gambar ".iqc": tangkapan layar iPhone (mode gelap) saat sebuah pesan WhatsApp ditekan lama.
 * Isinya: bilah status iPhone (jam, sinyal, wifi, baterai), chat yang kabur + redup di belakang,
 * baris reaksi emoji, gelembung pesan asli (ekor, jam, centang biru untuk pesan sendiri),
 * menu konteks kaca (Balas, Teruskan, Salin, ...), dan garis indikator Home.
 */
object IqcRenderer {
    private const val W = 530f
    private const val H = 943f
    private const val K = 2f // pengali kerapatan piksel (hasil 1060 x 1886)

    private fun hex(v: String) = Color.parseColor(v)
    private fun withAlpha(c: Int, a: Int) = (c and 0x00FFFFFF) or (a shl 24)

    private fun tp(size: Float, color: Int, family: String = "sans-serif", bold: Boolean = false): TextPaint {
        val p = TextPaint(Paint.ANTI_ALIAS_FLAG)
        p.color = color
        p.textSize = size
        p.typeface = Typeface.create(family, if (bold) Typeface.BOLD else Typeface.NORMAL)
        return p
    }

    private fun fillP(color: Int) = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color }

    private fun strokeP(color: Int, w: Float) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color; style = Paint.Style.STROKE; strokeWidth = w
        strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }

    private fun blurP(color: Int, radius: Float) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color
        maskFilter = BlurMaskFilter(radius, BlurMaskFilter.Blur.NORMAL)
    }

    /** Bayangan lembut di bawah kartu (gelembung, menu, baris reaksi). */
    private fun shadow(c: Canvas, r: RectF, rad: Float, alpha: Int = 120, blur: Float = 14f, dy: Float = 7f) {
        c.drawRoundRect(RectF(r.left, r.top + dy, r.right, r.bottom + dy), rad, rad, blurP(withAlpha(Color.BLACK, alpha), blur))
    }

    fun render(text: String, time: String, battery: Int, mine: Boolean, signal: Int = 4): ByteArray {
        val bmp = Bitmap.createBitmap((W * K).toInt(), (H * K).toInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.scale(K, K)
        c.drawColor(Color.BLACK)

        val white = Color.WHITE
        val grey = hex("#8e8e93")
        val sepC = hex("#3a3a3c")
        val red = hex("#ff453a")

        drawBackdrop(c, text)
        drawStatusBar(c, time, battery, signal)

        // ---- ukuran gelembung ----
        val textP = tp(16.5f, white)
        val timeP = tp(11f, withAlpha(white, 150))
        val maxTextW = 272
        fun buildLayout(maxLines: Int) = StaticLayout.Builder.obtain(text, 0, text.length, textP, maxTextW)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setLineSpacing(4.5f, 1f)
            .setMaxLines(maxLines)
            .setEllipsize(TextUtils.TruncateAt.END)
            .setEllipsizedWidth(maxTextW)
            .build()

        val checksW = if (mine) 17f else 0f
        val timeW = timeP.measureText(time) + checksW
        val barH = 54f
        val menuLabels = if (mine) listOf("Info", "Balas", "Teruskan", "Salin", "Hapus")
        else listOf("Beri Bintang", "Balas", "Teruskan", "Salin", "Hapus")
        val menuGroup = menuLabels.size * 57.6f
        val menuH = menuGroup + 11f + 58f
        val gapBar = 12f
        val gapMenu = 26f
        val bottomPad = 26f
        val minTop = 70f

        var lines = Int.MAX_VALUE
        var layout = buildLayout(lines)
        var inline: Boolean
        var bubbleH: Float
        var contentW: Float
        while (true) {
            var widest = 0f
            for (i in 0 until layout.lineCount) widest = maxOf(widest, layout.getLineWidth(i))
            val lastW = layout.getLineWidth(layout.lineCount - 1)
            // jam menempel di baris terakhir kalau muat (seperti WhatsApp), kalau tidak turun ke baris baru
            inline = lastW + 10f + timeW <= maxTextW
            contentW = if (inline) maxOf(widest, lastW + 10f + timeW) else maxOf(widest, timeW)
            bubbleH = layout.height + 15f + (if (inline) 0f else 14f)
            val blockH = barH + gapBar + bubbleH + gapMenu + menuH
            if (H - bottomPad - blockH >= minTop || layout.lineCount <= 3) break
            lines = layout.lineCount - 1
            layout = buildLayout(lines)
        }
        val bubbleW = contentW + 24f
        val blockH = barH + gapBar + bubbleH + gapMenu + menuH
        val top = maxOf(minTop, H - bottomPad - blockH)

        // ---- baris reaksi ----
        val barW = 308f
        val barL = if (mine) W - 20f - barW else 20f
        val barR = RectF(barL, top, barL + barW, top + barH)
        shadow(c, barR, barH / 2f, 110, 12f, 6f)
        c.drawRoundRect(barR, barH / 2f, barH / 2f, fillP(hex("#2b2b2e")))
        c.drawRoundRect(barR, barH / 2f, barH / 2f, strokeP(withAlpha(white, 22), 0.8f))
        val em = Paint(Paint.ANTI_ALIAS_FLAG)
        em.textSize = 28f
        val emojis = listOf("👍", "❤️", "😂", "😮", "😢", "🙏")
        val cxs = floatArrayOf(30f, 72f, 115f, 158f, 202f, 245f)
        for (i in emojis.indices) {
            val w = em.measureText(emojis[i])
            c.drawText(emojis[i], barL + cxs[i] - w / 2f, top + 37f, em)
        }
        // tombol "+" bulat abu-abu
        val plusCx = barL + 284f
        c.drawCircle(plusCx, top + barH / 2f, 14f, fillP(hex("#3c3c3f")))
        val plusS = strokeP(hex("#b5b5ba"), 1.9f)
        c.drawLine(plusCx - 6f, top + barH / 2f, plusCx + 6f, top + barH / 2f, plusS)
        c.drawLine(plusCx, top + barH / 2f - 6f, plusCx, top + barH / 2f + 6f, plusS)

        // ---- gelembung pesan ----
        val bTop = top + barH + gapBar
        val bL = if (mine) W - 20f - bubbleW else 20f
        val bR = bL + bubbleW
        val bubC = fillP(if (mine) hex("#144d37") else hex("#262628"))
        val bubRect = RectF(bL, bTop, bR, bTop + bubbleH)
        shadow(c, bubRect, 18f, 90, 12f, 6f)
        c.drawRoundRect(bubRect, 18f, 18f, bubC)
        // ekor di sudut bawah
        fun tx(dx: Float) = if (mine) bR - dx else bL + dx
        val bb = bTop + bubbleH
        val tail = Path()
        tail.moveTo(tx(6f), bb - 22f)
        tail.lineTo(tx(6f), bb)
        tail.quadTo(tx(0f), bb + 1.5f, tx(-10.5f), bb)
        tail.quadTo(tx(1f), bb - 6f, tx(2f), bb - 22f)
        tail.close()
        c.drawPath(tail, bubC)
        c.save()
        c.translate(bL + 12f, bTop + 7f)
        layout.draw(c)
        c.restore()
        // jam (+ centang biru untuk pesan sendiri)
        val timeBase = bb - 8f
        val timeX = bR - 11f - timeW
        c.drawText(time, timeX, timeBase, timeP)
        if (mine) {
            val ck = strokeP(hex("#53bdeb"), 1.4f)
            val cx0 = bR - 11f - 14f
            val cy0 = timeBase - 3.6f
            for (off in floatArrayOf(0f, 4.6f)) {
                val p = Path()
                p.moveTo(cx0 + off, cy0)
                p.lineTo(cx0 + off + 2.6f, cy0 + 3f)
                p.lineTo(cx0 + off + 8f, cy0 - 3.6f)
                c.drawPath(p, ck)
            }
        }

        // ---- menu konteks ----
        val mW = 356f
        val mL = if (mine) W - 17f - mW else 17f
        val mTop = bb + gapMenu
        val itemH = menuGroup / menuLabels.size
        val panel = hex("#1e1e20")
        val g1 = RectF(mL, mTop, mL + mW, mTop + menuGroup)
        val lTop = mTop + menuGroup + 11f
        val g2 = RectF(mL, lTop, mL + mW, lTop + 58f)
        shadow(c, g1, 20f, 130, 18f, 8f)
        shadow(c, g2, 20f, 130, 18f, 8f)
        c.drawRoundRect(g1, 20f, 20f, fillP(panel))
        c.drawRoundRect(g2, 20f, 20f, fillP(panel))
        c.drawRoundRect(g1, 20f, 20f, strokeP(withAlpha(white, 16), 0.8f))
        c.drawRoundRect(g2, 20f, 20f, strokeP(withAlpha(white, 16), 0.8f))

        val lp = tp(18f, white)
        val sepP = fillP(sepC)
        val iconX = mL + mW - 38f
        for (i in menuLabels.indices) {
            val y0 = mTop + itemH * i
            val cy = y0 + itemH / 2f
            val last = i == menuLabels.lastIndex
            val colr = if (last) hex("#ff5a4f") else white
            lp.color = colr
            c.drawText(menuLabels[i], mL + 19f, cy + 6.5f, lp)
            if (i > 0) {
                if (last) c.drawRect(mL, y0 - 3f, mL + mW, y0 + 3f, fillP(hex("#0d0d0f"))) // pemisah tebal sebelum "Hapus"
                else c.drawRect(mL, y0, mL + mW, y0 + 0.9f, sepP)
            }
            drawMenuIcon(c, menuLabels[i], iconX, cy, strokeP(colr, 1.7f), panel)
        }
        c.drawText("Lainnya...", mL + 19f, lTop + 58f / 2f + 6.5f, tp(18f, white))
        // ikon tiga titik di kanan "Lainnya..."
        val dot = fillP(white)
        for (d in -1..1) c.drawCircle(iconX + d * 8f, lTop + 29f, 1.7f, dot)

        // garis indikator Home
        c.drawRoundRect(RectF(W / 2f - 67f, H - 12f, W / 2f + 67f, H - 7f), 2.5f, 2.5f, fillP(withAlpha(white, 235)))

        val bos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, bos)
        return bos.toByteArray()
    }

    // ---------- latar: chat WhatsApp yang kabur dan diredupkan ----------
    private fun drawBackdrop(c: Canvas, seedText: String) {
        val rnd = Random(seedText.hashCode().toLong())
        val soft = 6f
        // bilah judul chat
        c.drawRect(0f, 0f, W, 104f, fillP(hex("#18181a")))
        c.drawCircle(60f, 74f, 19f, blurP(hex("#4a4a4e"), soft))
        c.drawRoundRect(RectF(88f, 61f, 196f, 73f), 6f, 6f, blurP(hex("#8a8a90"), soft))
        c.drawRoundRect(RectF(88f, 79f, 148f, 88f), 4f, 4f, blurP(hex("#4c4c50"), soft))
        c.drawRoundRect(RectF(22f, 66f, 34f, 82f), 4f, 4f, blurP(hex("#7a7a80"), soft))
        c.drawCircle(446f, 74f, 12f, blurP(hex("#6a6a70"), soft))
        c.drawCircle(492f, 74f, 12f, blurP(hex("#6a6a70"), soft))
        // chip tanggal
        c.drawRoundRect(RectF(212f, 124f, 318f, 146f), 11f, 11f, blurP(hex("#2c2c2e"), soft))
        // gelembung-gelembung chat acak (tetap sama untuk teks yang sama)
        var y = 164f
        var side = rnd.nextBoolean()
        while (y < 840f) {
            val w = 110f + rnd.nextInt(190)
            val h = 36f + rnd.nextInt(44)
            val x = if (side) W - 20f - w else 20f
            c.drawRoundRect(RectF(x, y, x + w, y + h), 18f, 18f, blurP(if (side) hex("#0f4a34") else hex("#2a2a2c"), soft))
            val lw = w - 34f
            c.drawRoundRect(RectF(x + 14f, y + 12f, x + 14f + lw, y + 20f), 4f, 4f, blurP(withAlpha(Color.WHITE, 70), soft))
            if (h > 56f) c.drawRoundRect(RectF(x + 14f, y + 28f, x + 14f + lw * 0.6f, y + 36f), 4f, 4f, blurP(withAlpha(Color.WHITE, 60), soft))
            y += h + 14f + rnd.nextInt(14)
            if (rnd.nextInt(3) != 0) side = !side
        }
        // kolom ketik di bawah
        c.drawRect(0f, H - 86f, W, H, fillP(hex("#18181a")))
        c.drawRoundRect(RectF(58f, H - 72f, 452f, H - 34f), 19f, 19f, blurP(hex("#2a2a2c"), soft))
        c.drawCircle(30f, H - 53f, 12f, blurP(hex("#6a6a70"), soft))
        c.drawCircle(486f, H - 53f, 12f, blurP(hex("#6a6a70"), soft))
        // redupkan seperti saat menu ditekan lama
        c.drawRect(0f, 0f, W, H, fillP(withAlpha(Color.BLACK, 100)))
    }

    // ---------- bilah status iPhone ----------
    private fun drawStatusBar(c: Canvas, time: String, battery: Int, signal: Int) {
        val white = Color.WHITE
        val tm = tp(17f, white, "sans-serif-medium", true)
        c.drawText(time, 68f - tm.measureText(time) / 2f, 29f, tm)

        // sinyal seluler: 4 batang
        val bar = fillP(white)
        val barOff = fillP(withAlpha(white, 90))
        val hs = floatArrayOf(4.5f, 7f, 9.5f, 12f)
        for (i in hs.indices) {
            val x = 372f + i * 5f
            c.drawRoundRect(RectF(x, 28f - hs[i], x + 3.2f, 28f), 1f, 1f, if (i < signal.coerceIn(1, 4)) bar else barOff)
        }
        // wifi
        val wf = strokeP(white, 2.1f)
        wf.strokeCap = Paint.Cap.BUTT
        for (r in floatArrayOf(4.2f, 8f, 11.8f)) c.drawArc(RectF(425f - r, 28f - r, 425f + r, 28f + r), 228f, 84f, false, wf)
        c.drawCircle(425f, 26.6f, 1.6f, fillP(white))
        // baterai dengan angka di dalam
        val b = battery.coerceIn(1, 100)
        val body = RectF(452f, 13f, 487f, 29f)
        c.drawRoundRect(body, 5f, 5f, fillP(withAlpha(white, 70)))
        val fillW = 33f * b / 100f
        c.drawRoundRect(RectF(453f, 14f, 453f + fillW, 28f), 4f, 4f, fillP(if (b <= 20) hex("#ff453a") else white))
        c.drawRoundRect(RectF(489f, 18f, 491.4f, 24f), 1.2f, 1.2f, fillP(withAlpha(white, 100)))
        val bt = tp(11.5f, hex("#111111"), "sans-serif-medium", true)
        val bs = b.toString()
        c.drawText(bs, 469.5f - bt.measureText(bs) / 2f, 25.3f, bt)
    }

    // ---------- ikon menu bergaya SF Symbols ----------
    private fun drawMenuIcon(c: Canvas, label: String, cx: Float, cy: Float, stroke: Paint, panel: Int) {
        when (label) {
            "Beri Bintang" -> {
                val path = Path()
                for (j in 0 until 10) {
                    val r = if (j % 2 == 0) 11.5f else 5.4f
                    val a = Math.toRadians(-90.0 + j * 36.0)
                    val px = cx + (r * Math.cos(a)).toFloat()
                    val py = cy + 1f + (r * Math.sin(a)).toFloat()
                    if (j == 0) path.moveTo(px, py) else path.lineTo(px, py)
                }
                path.close()
                c.drawPath(path, stroke)
            }
            "Balas", "Teruskan" -> {
                c.save()
                if (label == "Teruskan") c.scale(-1f, 1f, cx, cy)
                val path = Path()
                path.moveTo(cx - 2f, cy - 9f); path.lineTo(cx - 11f, cy); path.lineTo(cx - 2f, cy + 9f)
                path.moveTo(cx - 11f, cy); path.lineTo(cx, cy)
                path.quadTo(cx + 11f, cy, cx + 11f, cy + 10f)
                c.drawPath(path, stroke)
                c.restore()
            }
            "Salin" -> {
                c.drawRoundRect(RectF(cx - 9f, cy - 11f, cx + 3f, cy + 6f), 2.5f, 2.5f, stroke)
                val front = RectF(cx - 4f, cy - 6f, cx + 9f, cy + 11f)
                c.drawRoundRect(front, 2.5f, 2.5f, fillP(panel))
                c.drawRoundRect(front, 2.5f, 2.5f, stroke)
            }
            "Info" -> {
                c.drawCircle(cx, cy, 10.5f, stroke)
                c.drawCircle(cx, cy - 4.6f, 1.2f, fillP(stroke.color))
                c.drawLine(cx, cy - 1f, cx, cy + 5.6f, stroke)
            }
            "Hapus" -> {
                c.drawLine(cx - 10f, cy - 7f, cx + 10f, cy - 7f, stroke)
                c.drawRect(cx - 3.5f, cy - 11f, cx + 3.5f, cy - 7f, stroke)
                c.drawRoundRect(RectF(cx - 8f, cy - 5f, cx + 8f, cy + 11f), 3f, 3f, stroke)
                c.drawLine(cx - 3f, cy - 1f, cx - 3f, cy + 7f, stroke)
                c.drawLine(cx + 3f, cy - 1f, cx + 3f, cy + 7f, stroke)
            }
        }
    }
}
