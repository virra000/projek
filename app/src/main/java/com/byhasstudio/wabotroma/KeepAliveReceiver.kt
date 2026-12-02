package com.byhasstudio.wabotroma

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Alarm watchdog: kalau bot seharusnya menyala tapi mati, nyalakan lagi, lalu pasang alarm berikutnya. */
class KeepAliveReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val c = ctx.applicationContext
        // Pengguna sudah menekan Stop / Reset: rantai alarm berhenti di sini
        if (!KeepAlive.wanted(c)) return
        KeepAlive.arm(c)
        if (KeepAlive.paused(c)) return
        val pr = goAsync()
        Thread {
            try {
                KeepAlive.check(c)
            } catch (_: Throwable) {
            } finally {
                pr.finish()
            }
        }.start()
    }
}
