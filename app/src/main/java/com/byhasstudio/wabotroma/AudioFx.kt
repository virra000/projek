package com.byhasstudio.wabotroma

import kotlin.math.PI
import kotlin.math.sin

/**
 * Efek suara sederhana pada PCM 16-bit mono 48 kHz (tanpa ffmpeg).
 * Ubah kecepatan dilakukan dengan resample, jadi nada ikut berubah (fast/tupai/nightcore = tinggi, slow/deep/fat = rendah).
 */
object AudioFx {
    fun apply(op: String, pcm: ShortArray): ShortArray = when (op) {
        "tupai" -> resample(pcm, 1.6)
        "nightcore" -> resample(pcm, 1.25)
        "fast" -> resample(pcm, 1.5)
        "slow" -> resample(pcm, 0.75)
        "deep" -> resample(pcm, 0.8)
        "fat" -> bass(resample(pcm, 0.7), 2.0f)
        "robot" -> robot(pcm)
        "bass" -> bass(pcm, 3.0f)
        "earrape" -> gain(pcm, 12f)
        "blown" -> bass(gain(pcm, 4f), 1.5f)
        else -> throw IllegalArgumentException("Efek tidak dikenal")
    }

    private fun clip(v: Float): Short = v.coerceIn(-32768f, 32767f).toInt().toShort()

    fun resample(pcm: ShortArray, factor: Double): ShortArray {
        val n = (pcm.size / factor).toInt()
        if (n <= 1) return pcm
        val out = ShortArray(n)
        for (k in 0 until n) {
            val p = k * factor
            val a = p.toInt().coerceAtMost(pcm.size - 1)
            val b = minOf(a + 1, pcm.size - 1)
            val f = (p - a).toFloat()
            out[k] = clip(pcm[a] * (1 - f) + pcm[b] * f)
        }
        return out
    }

    private fun gain(pcm: ShortArray, g: Float): ShortArray = ShortArray(pcm.size) { clip(pcm[it] * g) }

    /** Perkuat frekuensi rendah (low-pass satu kutub ~200 Hz ditambahkan ke sinyal asli). */
    private fun bass(pcm: ShortArray, amount: Float): ShortArray {
        val alpha = 0.025f // ~200 Hz pada 48 kHz
        var lp = 0f
        val out = ShortArray(pcm.size)
        for (i in pcm.indices) {
            lp += alpha * (pcm[i] - lp)
            out[i] = clip(pcm[i] * 0.7f + lp * amount)
        }
        return out
    }

    /** Suara robot: modulasi cincin 70 Hz dicampur sinyal asli. */
    private fun robot(pcm: ShortArray): ShortArray {
        val w = 2.0 * PI * 70.0 / 48000.0
        return ShortArray(pcm.size) { i -> clip((pcm[i] * (0.35f + 0.65f * sin(w * i).toFloat()))) }
    }
}
