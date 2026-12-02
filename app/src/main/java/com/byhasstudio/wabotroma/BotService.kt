package com.byhasstudio.wabotroma

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.Process
import android.net.wifi.WifiManager
import android.system.Os
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.io.File

/** Berjalan di proses ":bot". Saat service dihentikan, proses dimatikan supaya Node bersih. */
class BotService : Service() {
    companion object {
        const val CHANNEL = "wabotroma_bot"
        private val lock = Any()
        private var started = false
    }

    // Kunci agar CPU dan Wi-Fi tidak tidur selama bot berjalan (dilepas saat service berhenti)
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Harus secepat mungkin: Android mewajibkan startForeground dipanggil sesaat setelah service dimulai.
        try {
            createChannel()
            val open = PendingIntent.getActivity(
                this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
            )
            val notif = NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle("Bot Roma")
                .setContentText("Bot WhatsApp sedang berjalan")
                .setOngoing(true)
                .setContentIntent(open)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .build()
            val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
            ServiceCompat.startForeground(this, 2, notif, type)
        } catch (e: Exception) {
            writeStatus("foreground-gagal: ${e.message}")
        }

        acquireLocks()
        NetworkWatcher.start(this) // internet kembali -> WhatsApp disambung ulang saat itu juga
        // Rantai alarm watchdog: kalau proses ini mati, KeepAliveReceiver menyalakan bot lagi
        KeepAlive.arm(this)
        launchOnce()
        return START_STICKY
    }

    /** Aman dipanggil berkali-kali: Node hanya dijalankan sekali per proses. */
    private fun launchOnce() {
        synchronized(lock) {
            if (started) return
            started = true
        }
        // Semua kerja berat (salin bot, mulai Node) di thread sendiri supaya service langsung siap.
        // Stack 4 MB dibutuhkan Node.
        KeepAlive.markStarted(this)
        Thread(null, { runNode() }, "node-main", 4 * 1024 * 1024).start()
    }

    private fun runNode() {
        try {
            // Salin runner dan bot dari dalam APK tiap start, jadi bot selalu sama dengan versi APK terpasang
            val runner = File(filesDir, "runner.js")
            assets.open("main.js").use { i -> runner.outputStream().use { i.copyTo(it) } }
            val bot = File(filesDir, "bot.js")
            assets.open("bot.js").use { i -> bot.outputStream().use { i.copyTo(it) } }
            // Salinan kedua untuk nomor kedua: file berbeda supaya Node memuatnya sebagai modul
            // terpisah (state tiap nomor tidak bercampur)
            bot.copyTo(File(filesDir, "bot2.js"), overwrite = true)
        } catch (e: Exception) {
            failed("bot-missing: ${e.message}")
            return
        }
        try {
            Os.setenv("WABOTROMA_DIR", filesDir.absolutePath, true)
            Os.setenv("HOME", filesDir.absolutePath, true)
        } catch (_: Throwable) {
        }
        // Pengubah foto/video jadi stiker (dipakai perintah stiker di bot)
        try {
            StickerConverter.start(File(File(filesDir, "botdata"), "conv"))
            StickerConverter.start(File(File(filesDir, "botdata2"), "conv")) // nomor kedua
        } catch (_: Throwable) {
            // kalau gagal, bot tetap jalan; hanya fitur stiker yang tidak aktif
        }
        try {
            NodeBridge.startNode(arrayOf("node", File(filesDir, "runner.js").absolutePath))
            // Node berhenti sendiri: matikan service supaya Start berikutnya mulai bersih
            failed("node-berhenti")
        } catch (t: Throwable) {
            failed("node-missing: ${t.message}")
        }
    }

    /** Gagal menyalakan bot: catat alasannya, lalu hentikan service (proses ikut dimatikan di onDestroy). */
    private fun failed(reason: String) {
        writeStatus(reason)
        synchronized(lock) { started = false }
        // Bot berhenti sendiri (bukan karena Stop): minta watchdog menyalakannya lagi, dengan jeda yang makin panjang
        // kalau terus gagal. Kalau pengguna sudah menekan Stop/Reset, watchdog tidak melakukan apa-apa.
        KeepAlive.arm(this, KeepAlive.restartDelayAfterExit(this))
        stopSelf()
    }

    private fun writeStatus(text: String) {
        try {
            File(filesDir, "bot-status.txt").writeText(text)
        } catch (_: Exception) {
        }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel(CHANNEL, "Bot WhatsApp", NotificationManager.IMPORTANCE_LOW)
            )
        }
    }

    /** Aplikasi di-swipe dari recent apps: pastikan watchdog tetap berjalan kalau sistem ikut mematikan proses bot. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        KeepAlive.arm(this, 3_000L)
    }

    @Suppress("DEPRECATION")
    private fun acquireLocks() {
        try {
            if (wakeLock == null) {
                wakeLock = (getSystemService(POWER_SERVICE) as PowerManager)
                    .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wabotroma:bot")
                    .apply { setReferenceCounted(false) }
            }
            if (wakeLock?.isHeld == false) wakeLock?.acquire()
        } catch (_: Throwable) {
        }
        try {
            if (wifiLock == null) {
                wifiLock = (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager)
                    .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "wabotroma:wifi")
                    .apply { setReferenceCounted(false) }
            }
            if (wifiLock?.isHeld == false) wifiLock?.acquire()
        } catch (_: Throwable) {
        }
    }

    private fun releaseLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Throwable) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Throwable) {
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        releaseLocks()
        NetworkWatcher.stop(this)
        Process.killProcess(Process.myPid())
    }
}
