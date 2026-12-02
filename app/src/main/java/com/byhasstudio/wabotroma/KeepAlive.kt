package com.byhasstudio.wabotroma

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Menjaga bot tetap hidup terus: kalau proses bot mati (dibunuh sistem, Node berhenti sendiri, aplikasi
 * di-swipe dari recent apps, dsb.) bot dinyalakan lagi otomatis. Satu-satunya yang menghentikannya:
 * tombol Stop (semua layar) dan Reset konfigurasi, karena keduanya mematikan penanda autostart.
 *
 * Cara kerja: alarm watchdog tiap beberapa menit (KeepAliveReceiver, berjalan di proses utama) mengecek runner
 * Node di 127.0.0.1:3777. Kalau tidak menjawab, servis dinyalakan lagi. Alarm yang sama dipakai untuk
 * restart cepat saat Node berhenti sendiri (dengan jeda yang makin panjang kalau terus gagal).
 */
object KeepAlive {
    const val ACTION = "com.byhasstudio.wabotroma.KEEPALIVE"
    private const val WATCHDOG_MS = 3 * 60 * 1000L
    private const val ALERT_CHANNEL = "wabotroma_alert"

    private fun sp(c: Context) = c.getSharedPreferences("keepalive", Context.MODE_PRIVATE)

    /** true = pengguna ingin bot menyala (ada layar yang Start dan belum di-Stop/Reset). */
    fun wanted(c: Context): Boolean = BotConfig.autostart(c) && File(c.filesDir, "config.json").exists()

    private fun pending(c: Context): PendingIntent = PendingIntent.getBroadcast(
        c, 7, Intent(c, KeepAliveReceiver::class.java).setAction(ACTION),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    /** Pasang alarm pengecekan berikutnya. Aman dipanggil dari proses mana pun. */
    fun arm(c: Context, delayMs: Long = WATCHDOG_MS) {
        try {
            val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            KeepAliveJob.schedule(c) // pengawas cadangan; tidak melakukan apa-apa kalau sudah terjadwal
            val at = SystemClock.elapsedRealtime() + delayMs
            val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
            if (exact) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending(c))
            } else {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending(c))
            }
        } catch (_: Throwable) {
        }
    }

    /** Dipanggil saat pengguna menekan Stop / Reset: hentikan rantai alarm. */
    fun cancel(c: Context) {
        try {
            (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pending(c))
        } catch (_: Throwable) {
        }
        sp(c).edit().putInt("fails", 0).apply()
        KeepAliveJob.cancel(c)
    }

    /** Jeda watchdog selama aplikasi sendiri sengaja mematikan/memulai ulang bot (ganti nomor, pulihkan data, dsb.). */
    fun pause(c: Context, ms: Long = 45_000L) {
        sp(c).edit().putLong("pauseUntil", System.currentTimeMillis() + ms).apply()
    }

    fun paused(c: Context): Boolean = System.currentTimeMillis() < sp(c).getLong("pauseUntil", 0L)

    /** Nyalakan servis bot. Kalau sistem melarang start dari latar belakang, tampilkan notifikasi "ketuk untuk menyalakan". */
    fun startBot(c: Context): Boolean {
        return try {
            c.startForegroundService(Intent(c, BotService::class.java))
            true
        } catch (_: Throwable) {
            notifyTapToStart(c)
            false
        }
    }

    private fun notifyTapToStart(c: Context) {
        try {
            val nm = c.getSystemService(NotificationManager::class.java)
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(NotificationChannel(ALERT_CHANNEL, "Bot terhenti", NotificationManager.IMPORTANCE_HIGH))
            }
            val open = PendingIntent.getActivity(c, 1, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            val n = NotificationCompat.Builder(c, ALERT_CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle("Bot Roma terhenti")
                .setContentText("Ketuk untuk menyalakan lagi. Agar tidak terulang, izinkan aplikasi berjalan di latar belakang (menu ⋮ > Latar belakang).")
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
            nm.notify(3, n)
        } catch (_: Throwable) {
        }
    }

    private fun ping(): Boolean = try {
        val conn = URL("http://127.0.0.1:3777/status").openConnection() as HttpURLConnection
        conn.connectTimeout = 2000
        conn.readTimeout = 3000
        try {
            conn.responseCode == 200
        } finally {
            conn.disconnect()
        }
    } catch (_: Throwable) {
        false
    }

    /** Dijalankan dari thread terpisah oleh KeepAliveReceiver. */
    fun check(c: Context) {
        if (ping()) {
            sp(c).edit().putInt("fails", 0).apply()
            // Runner hidup, tapi koneksi WhatsApp bisa saja macet: minta bot memeriksanya (aman, bot yang menentukan)
            NetworkWatcher.kick()
            return
        }
        val fails = sp(c).getInt("fails", 0) + 1
        sp(c).edit().putInt("fails", fails).apply()
        if (fails >= 4) {
            // Servis terlihat hidup tapi runner tidak menjawab beberapa kali berturut-turut: mulai ulang bersih
            sp(c).edit().putInt("fails", 0).apply()
            try {
                c.stopService(Intent(c, BotService::class.java))
                Thread.sleep(3000)
            } catch (_: Throwable) {
            }
        }
        startBot(c)
    }

    // ---- Dipakai proses :bot (BotService) untuk jeda restart bertingkat saat Node berhenti sendiri ----
    private fun botSp(c: Context) = c.getSharedPreferences("keepalive_bot", Context.MODE_PRIVATE)

    fun markStarted(c: Context) {
        botSp(c).edit().putLong("startedAt", System.currentTimeMillis()).apply()
    }

    /** Hitung jeda sebelum dinyalakan lagi: 5 detik, lalu makin panjang kalau gagal terus (maks 5 menit). */
    fun restartDelayAfterExit(c: Context): Long {
        val p = botSp(c)
        val ranMs = System.currentTimeMillis() - p.getLong("startedAt", 0L)
        val quick = if (ranMs > 2 * 60_000L) 0 else p.getInt("quick", 0) + 1
        p.edit().putInt("quick", quick).apply()
        return minOf(5_000L shl minOf(quick, 6), 5 * 60_000L)
    }
}
