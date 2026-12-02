package com.byhasstudio.wabotroma

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Update otomatis tiap aplikasi dibuka: membaca rilis terbaru di GitHub (dibuat otomatis oleh
 * workflow build.yml tiap ada perubahan di-push), membandingkan nomor build di tag rilis
 * ("build-N") dengan versionCode yang terpasang, mengunduh APK baru, lalu menawarkan pemasangan.
 *
 * Catatan: Android mewajibkan pengguna menekan "Pasang" sendiri; aplikasi biasa tidak bisa
 * memasang APK secara diam-diam. Repo harus public supaya rilisnya bisa dibaca tanpa token.
 *
 * Pengaman sebelum pasang: isi APK dicek (nama paket, versionCode, tanda tangan sama dengan yang terpasang).
 */
object UpdateChecker {
    private const val API_URL = "https://api.github.com/repos/virra000/projek/releases/latest"
    private const val PREFS = "wabotroma_update"
    private const val KEY_OFFERED_TAG = "offered_tag"
    private const val KEY_OFFERED_AT = "offered_at"
    private const val CHANNEL = "update"
    private const val NOTIF_ID = 3
    private const val REOFFER_COOLDOWN_MS = 10 * 60 * 1000L
    private val buildNumberRe = Regex("(\\d+)\\s*$")

    /**
     * Panggil dari thread latar belakang (bukan main thread).
     * @param force true untuk tombol "Cek update sekarang": tawarkan lagi walau baru ditawarkan.
     * @return ringkasan hasil dalam bahasa Indonesia untuk ditampilkan di layar.
     */
    @Synchronized
    fun checkAndUpdate(ctx: Context, force: Boolean = false): String {
        try {
            val json = fetch(API_URL)
                ?: return "Gagal cek update (belum ada rilis, repo masih private, atau tidak ada internet)"
            val obj = JSONObject(json)
            val tag = obj.optString("tag_name")
            if (tag.isBlank()) return "Rilis terbaru tidak punya tag"
            val assets = obj.optJSONArray("assets") ?: return "Rilis terbaru tidak punya file APK"

            var apkUrl: String? = null
            for (i in 0 until assets.length()) {
                val a = assets.getJSONObject(i)
                if (a.optString("name").endsWith(".apk")) {
                    apkUrl = a.optString("browser_download_url")
                    break
                }
            }
            if (apkUrl.isNullOrBlank()) return "Rilis terbaru tidak punya file APK"

            val current = currentVersionCode(ctx)
            val remoteBuild = buildNumberRe.find(tag)?.groupValues?.get(1)?.toLongOrNull()
            if (remoteBuild != null && remoteBuild <= current) {
                clearDownloads(ctx)
                return "Sudah versi terbaru"
            }

            val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val now = System.currentTimeMillis()
            val sameTagOffered = prefs.getString(KEY_OFFERED_TAG, null) == tag
            if (!force && sameTagOffered && now - prefs.getLong(KEY_OFFERED_AT, 0L) < REOFFER_COOLDOWN_MS) {
                return "Update $tag baru saja ditawarkan"
            }

            val apkFile = downloadIfNeeded(ctx, apkUrl, tag) ?: return "Gagal mengunduh update"

            val archive = archiveInfo(ctx, apkFile)
            if (archive == null) {
                apkFile.delete()
                return "File update rusak, akan dicoba lagi nanti"
            }
            if (archive.packageName != ctx.packageName) {
                apkFile.delete()
                return "File update bukan Bot Roma"
            }
            if (archive.longVersionCode <= current) {
                apkFile.delete()
                return "Sudah versi terbaru"
            }
            prefs.edit().putString(KEY_OFFERED_TAG, tag).putLong(KEY_OFFERED_AT, now).apply()
            if (!sameSigner(ctx, archive)) return notifySignerMismatch(ctx, tag)

            return promptInstall(ctx, apkFile, tag, openSettingsIfNeeded = true)
        } catch (_: Exception) {
            return "Gagal mengecek update"
        }
    }

    private fun currentVersionCode(ctx: Context): Long =
        try {
            ctx.packageManager.getPackageInfo(ctx.packageName, 0).longVersionCode
        } catch (_: Exception) {
            0L
        }

    @Suppress("DEPRECATION")
    private fun archiveInfo(ctx: Context, apk: File): PackageInfo? =
        try {
            ctx.packageManager.getPackageArchiveInfo(apk.absolutePath, PackageManager.GET_SIGNING_CERTIFICATES)
        } catch (_: Exception) {
            null
        }

    private fun signerDigests(info: PackageInfo?): Set<String> {
        val sigs = info?.signingInfo?.apkContentsSigners ?: return emptySet()
        val md = MessageDigest.getInstance("SHA-256")
        return sigs.map { s -> md.digest(s.toByteArray()).joinToString("") { "%02x".format(it) } }.toSet()
    }

    @Suppress("DEPRECATION")
    private fun sameSigner(ctx: Context, archive: PackageInfo): Boolean {
        val installed = try {
            signerDigests(
                ctx.packageManager.getPackageInfo(ctx.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            )
        } catch (_: Exception) {
            emptySet()
        }
        val incoming = signerDigests(archive)
        if (installed.isEmpty() || incoming.isEmpty()) return true
        return installed == incoming
    }

    private fun updatesDir(ctx: Context) = File(ctx.cacheDir, "updates").apply { mkdirs() }

    private fun clearDownloads(ctx: Context) {
        updatesDir(ctx).listFiles()?.forEach { it.delete() }
    }

    private fun fetch(urlStr: String): String? {
        val conn = URL(urlStr).openConnection() as HttpURLConnection
        conn.setRequestProperty("Accept", "application/vnd.github+json")
        conn.setRequestProperty("User-Agent", "BotRoma-Updater")
        conn.connectTimeout = 15_000
        conn.readTimeout = 15_000
        return try {
            if (conn.responseCode != 200) return null
            conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    /** APK per rilis disimpan dengan nama berisi tag; kalau sudah terunduh utuh, tidak diunduh ulang. */
    private fun downloadIfNeeded(ctx: Context, urlStr: String, tag: String): File? {
        val dir = updatesDir(ctx)
        val dest = File(dir, "BotRoma-${tag.replace(Regex("[^A-Za-z0-9._-]"), "_")}.apk")
        dir.listFiles()?.filter { it.name != dest.name }?.forEach { it.delete() }
        if (dest.exists() && dest.length() > 0) return dest

        // Unduh ke file sementara dulu; kalau koneksi putus, APK rusak tidak pernah dipasang.
        val part = File(dir, "BotRoma-update.apk.part")
        val conn = URL(urlStr).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = true
        conn.setRequestProperty("User-Agent", "BotRoma-Updater")
        conn.connectTimeout = 15_000
        conn.readTimeout = 30_000
        return try {
            if (conn.responseCode !in 200..299) return null
            conn.inputStream.use { input ->
                part.outputStream().use { output -> input.copyTo(output) }
            }
            if (dest.exists()) dest.delete()
            if (part.renameTo(dest)) dest else null
        } catch (e: Exception) {
            part.delete()
            null
        } finally {
            conn.disconnect()
        }
    }

    private fun promptInstall(ctx: Context, apkFile: File, tag: String, openSettingsIfNeeded: Boolean): String {
        if (Build.VERSION.SDK_INT >= 26 && !ctx.packageManager.canRequestPackageInstalls()) {
            val permIntent = Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
                .setData(Uri.parse("package:${ctx.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            notifyAction(ctx, "Izin pasang update dibutuhkan", "Ketuk untuk mengizinkan Bot Roma memasang update $tag", permIntent)
            if (openSettingsIfNeeded) safeStart(ctx, permIntent)
            return "Update $tag tersedia. Izinkan Bot Roma memasang aplikasi, lalu buka aplikasi lagi"
        }

        val uri: Uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", apkFile)
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        notifyAction(ctx, "Update Bot Roma siap dipasang", "Ketuk untuk memasang versi $tag", installIntent)
        safeStart(ctx, installIntent)
        return "Update $tag siap dipasang"
    }

    private fun notifySignerMismatch(ctx: Context, tag: String): String {
        val infoIntent = Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            .setData(Uri.parse("package:${ctx.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        notifyAction(
            ctx,
            "Update $tag tidak bisa menimpa versi ini",
            "Tanda tangan APK berbeda. Hapus Bot Roma lalu pasang APK terbaru dari Releases (sesi login akan hilang).",
            infoIntent
        )
        return "Update $tag memakai tanda tangan berbeda. Hapus aplikasi lalu pasang ulang dari Releases"
    }

    private fun safeStart(ctx: Context, intent: Intent) {
        try {
            ctx.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    private fun notifyAction(ctx: Context, title: String, text: String, intent: Intent) {
        try {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "Update Bot Roma", NotificationManager.IMPORTANCE_DEFAULT)
            )
            val pi = PendingIntent.getActivity(
                ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val notif = Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build()
            nm.notify(NOTIF_ID, notif)
        } catch (_: Exception) {
        }
    }
}
