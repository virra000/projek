package com.byhasstudio.wabotroma

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.io.File

/** Menyalakan bot lagi setelah HP restart atau APK diperbarui, kalau sebelumnya bot dalam keadaan Start (kedua nomor). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (!BotConfig.autostart(ctx)) return
        if (!File(ctx.filesDir, "config.json").exists()) return
        // Salah satu nomor menyala -> kedua nomor yang terisi ikut tersambung lagi
        try {
            BotConfig.enableAllConfigured(ctx)
        } catch (_: Exception) {
        }
        // Kalau start langsung diblokir sistem, watchdog mencoba lagi sebentar lagi
        KeepAlive.startBot(ctx)
        KeepAliveJob.schedule(ctx)
        KeepAlive.arm(ctx, 60_000L)
    }
}
