package com.byhasstudio.wabotroma

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/** Konfigurasi bot: disimpan di SharedPreferences dan ditulis ke config.json yang dibaca runner Node. */
object BotConfig {
    private const val PREFS = "wabotroma"

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun number(c: Context): String = prefs(c).getString("number", "") ?: ""
    fun prefix(c: Context): String = prefs(c).getString("prefix", ".") ?: "."
    fun owner(c: Context): String = prefs(c).getString("owner", "") ?: ""

    /** Nomor bot kedua (opsional). Kosong = bot hanya jalan di satu nomor. Prefix dan owner dipakai bersama. */
    fun number2(c: Context): String = prefs(c).getString("number2", "") ?: ""

    /** true kalau ada nomor yang terakhir dalam keadaan Start (supaya menyala lagi setelah HP restart / update). */
    fun autostart(c: Context): Boolean = prefs(c).getBoolean("autostart", false)
    fun setAutostart(c: Context, on: Boolean) = prefs(c).edit().putBoolean("autostart", on).apply()

    /**
     * Apakah nomor di layar [slot] (1 atau 2) sedang dinyalakan. Instalasi lama belum punya penanda
     * ini: nomor yang sudah terisi mengikuti status autostart lama, jadi setelah update tetap menyala.
     */
    fun enabled(c: Context, slot: Int): Boolean {
        val key = "enabled$slot"
        val p = prefs(c)
        if (p.contains(key)) return p.getBoolean(key, false)
        val n = if (slot == 2) number2(c) else number(c)
        return autostart(c) && n.isNotBlank()
    }

    /** Nyalakan / matikan satu nomor. Penanda nomor lain ikut ditulis eksplisit supaya tidak berubah diam-diam. */
    fun setEnabled(c: Context, slot: Int, on: Boolean) {
        val other = if (slot == 1) 2 else 1
        val otherOn = enabled(c, other)
        prefs(c).edit()
            .putBoolean("enabled$slot", on)
            .putBoolean("enabled$other", otherOn)
            .putBoolean("autostart", on || otherOn)
            .apply()
    }

    /**
     * Dipanggil saat HP restart / APK diperbarui / aplikasi dibuka: kalau salah satu nomor sedang
     * menyala, SEMUA nomor yang sudah terisi ikut dinyalakan lagi, jadi kedua layar tetap tersambung.
     */
    fun enableAllConfigured(c: Context) {
        if (!autostart(c)) return
        prefs(c).edit()
            .putBoolean("enabled1", number(c).isNotBlank())
            .putBoolean("enabled2", number2(c).isNotBlank())
            .apply()
        rewrite(c)
    }

    /** Hapus semua konfigurasi dan data bot (termasuk sesi login WhatsApp). Bot harus sudah berhenti. */
    fun reset(c: Context) {
        prefs(c).edit().clear().commit()
        File(c.filesDir, "botdata").deleteRecursively()
        File(c.filesDir, "botdata2").deleteRecursively()
        File(c.filesDir, "config.json").delete()
    }

    /**
     * Hapus "ingatan" bot (game, XP, absen, poll, cache pesan, daftar unduhan, pengaturan fitur, dst.)
     * di kedua nomor. TIDAK dihapus: sesi login WhatsApp (auth), nomor/prefix/owner, pengaturan
     * Balas pesan sendiri, dan pengaturan Chat AI. Bot harus sudah berhenti.
     */
    fun clearMemory(c: Context) {
        val keep = setOf("auth", "creds.backup.json", "selfreply.json", "ai.json", "conv")
        for (name in listOf("botdata", "botdata2")) {
            File(c.filesDir, name).listFiles()?.forEach { f ->
                if (f.name !in keep) f.deleteRecursively()
            }
        }
    }

    /**
     * Cadangkan semua data bot (botdata + botdata2, termasuk sesi login WhatsApp) ke satu file zip.
     * Berguna kalau update gagal menimpa aplikasi dan harus pasang ulang. Simpan file zip dengan aman,
     * karena di dalamnya ada sesi login WhatsApp.
     */
    fun backupTo(c: Context, out: OutputStream) {
        ZipOutputStream(out.buffered()).use { zip ->
            for (name in listOf("botdata", "botdata2")) {
                val root = File(c.filesDir, name)
                if (!root.exists()) continue
                root.walkTopDown().filter { it.isFile }.forEach { f ->
                    val rel = name + "/" + f.relativeTo(root).path.replace(File.separatorChar, '/')
                    zip.putNextEntry(ZipEntry(rel))
                    f.inputStream().use { it.copyTo(zip) }
                    zip.closeEntry()
                }
            }
        }
    }

    /** Pulihkan data dari zip hasil backupTo. Bot harus sudah berhenti. Mengembalikan jumlah file yang dipulihkan. */
    fun restoreFrom(c: Context, input: InputStream): Int {
        var n = 0
        val allowed = listOf("botdata", "botdata2")
        ZipInputStream(input.buffered()).use { zip ->
            var e = zip.nextEntry
            while (e != null) {
                val name = e.name.replace('\\', '/')
                val top = name.substringBefore('/')
                if (!e.isDirectory && top in allowed && !name.contains("..")) {
                    val dest = File(c.filesDir, name)
                    // pengaman: pastikan tujuan tetap di dalam folder aplikasi
                    if (dest.canonicalPath.startsWith(c.filesDir.canonicalPath + File.separator)) {
                        dest.parentFile?.mkdirs()
                        dest.outputStream().use { zip.copyTo(it) }
                        n++
                    }
                }
                zip.closeEntry()
                e = zip.nextEntry
            }
        }
        return n
    }

    fun write(c: Context, number: String, prefix: String, owner: String, number2: String = "") {
        prefs(c).edit()
            .putString("number", number)
            .putString("prefix", prefix)
            .putString("owner", owner)
            .putString("number2", number2)
            .apply()
        rewrite(c)
    }

    /** Tulis ulang config.json (dibaca runner Node) dari pengaturan yang tersimpan. */
    fun rewrite(c: Context) {
        val number = number(c)
        val number2 = number2(c)
        val dataDir = File(c.filesDir, "botdata").apply { mkdirs() }
        val obj = JSONObject()
            .put("number", number)
            .put("prefix", prefix(c))
            .put("owner", owner(c))
            .put("dataDir", dataDir.absolutePath)
            .put("entry", File(c.filesDir, "bot.js").absolutePath)
            .put("enabled1", number.isNotBlank() && enabled(c, 1))
        if (number2.isNotBlank()) {
            // Nomor kedua: folder data (sesi login, pengaturan grup, dll.) dan salinan bot sendiri
            val dataDir2 = File(c.filesDir, "botdata2").apply { mkdirs() }
            obj.put("number2", number2)
                .put("dataDir2", dataDir2.absolutePath)
                .put("entry2", File(c.filesDir, "bot2.js").absolutePath)
                .put("enabled2", enabled(c, 2))
            syncSharedSettings(c)
        }
        File(c.filesDir, "config.json").writeText(obj.toString())
    }

    /** Pengaturan dari aplikasi (balas pesan sendiri, Chat AI) berlaku sama untuk kedua nomor. */
    private fun syncSharedSettings(c: Context) {
        val from = File(c.filesDir, "botdata")
        val to = File(c.filesDir, "botdata2").apply { mkdirs() }
        for (name in listOf("selfreply.json", "ai.json")) {
            try {
                val f = File(from, name)
                if (f.exists()) f.copyTo(File(to, name), overwrite = true)
            } catch (_: Exception) {
            }
        }
    }

    /**
     * Pengaturan "Balas pesan sendiri" (berlaku kalau nomor bot = nomor owner).
     * scope : all | group | private   (di chat mana bot boleh membalas pesanmu sendiri)
     * filter: none | except | only    (tidak ada | kecuali daftar | hanya untuk daftar)
     * list  : nomor atau ID grup, dipisah koma
     * Disimpan di botdata/selfreply.json dan dibaca ulang oleh bot tiap pesan, jadi langsung berlaku.
     */
    data class SelfReply(
        val enabled: Boolean = true,
        val scope: String = "all",
        val filter: String = "none",
        val list: String = ""
    )

    private fun selfReplyFile(c: Context) = File(File(c.filesDir, "botdata"), "selfreply.json")

    fun selfReply(c: Context): SelfReply = try {
        val o = JSONObject(selfReplyFile(c).readText())
        SelfReply(
            o.optBoolean("enabled", true),
            o.optString("scope", "all"),
            o.optString("filter", "none"),
            o.optString("list", "")
        )
    } catch (_: Exception) {
        SelfReply()
    }

    /**
     * Pengaturan Chat AI (perintah !ai). Disimpan di botdata/ai.json dan dibaca ulang bot tiap
     * pertanyaan, jadi langsung berlaku. API key hanya disimpan di sini (di dalam aplikasi).
     * format: openai (OpenAI, Gemini, Groq, OpenRouter, DeepSeek, dll.) | anthropic
     */
    data class Ai(
        val enabled: Boolean = true,
        val format: String = "openai",
        val baseUrl: String = "https://api.openai.com/v1",
        val apiKey: String = "",
        val model: String = "gpt-4o-mini",
        val system: String = "",
        val dailyLimit: Int = 30
    )

    private fun aiFile(c: Context) = File(File(c.filesDir, "botdata"), "ai.json")

    fun ai(c: Context): Ai = try {
        val o = JSONObject(aiFile(c).readText())
        val d = Ai()
        Ai(
            o.optBoolean("enabled", d.enabled),
            o.optString("format", d.format),
            o.optString("baseUrl", d.baseUrl),
            o.optString("apiKey", d.apiKey),
            o.optString("model", d.model),
            o.optString("system", d.system),
            o.optInt("dailyLimit", d.dailyLimit)
        )
    } catch (_: Exception) {
        Ai()
    }

    fun saveAi(c: Context, a: Ai) {
        val f = aiFile(c)
        f.parentFile?.mkdirs()
        val o = JSONObject()
            .put("enabled", a.enabled)
            .put("format", a.format)
            .put("baseUrl", a.baseUrl)
            .put("apiKey", a.apiKey)
            .put("model", a.model)
            .put("dailyLimit", a.dailyLimit)
        // Kosong = bot memakai instruksi bawaan
        if (a.system.isNotBlank()) o.put("system", a.system)
        f.writeText(o.toString())
        mirror(c, f)
    }

    fun saveSelfReply(c: Context, s: SelfReply) {
        val f = selfReplyFile(c)
        f.parentFile?.mkdirs()
        f.writeText(
            JSONObject()
                .put("enabled", s.enabled)
                .put("scope", s.scope)
                .put("filter", s.filter)
                .put("list", s.list)
                .toString()
        )
        mirror(c, f)
    }

    /** Salin file pengaturan ke folder data nomor kedua kalau nomor kedua dipakai. */
    private fun mirror(c: Context, f: File) {
        if (number2(c).isBlank()) return
        try {
            val dir2 = File(c.filesDir, "botdata2").apply { mkdirs() }
            f.copyTo(File(dir2, f.name), overwrite = true)
        } catch (_: Exception) {
        }
    }
}
