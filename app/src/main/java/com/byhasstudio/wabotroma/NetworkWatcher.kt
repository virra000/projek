package com.byhasstudio.wabotroma

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import java.net.HttpURLConnection
import java.net.URL

/**
 * Memantau jaringan HP (Wi-Fi <-> data seluler, sinyal hilang lalu kembali). Begitu internet tersedia lagi,
 * bot disuruh memeriksa/menyambung ulang WhatsApp saat itu juga, tanpa menunggu jeda reconnect atau alarm pengawas.
 * Berjalan di proses :bot (dipasang BotService).
 */
object NetworkWatcher {
    private var cb: ConnectivityManager.NetworkCallback? = null
    private val handler = Handler(Looper.getMainLooper())
    private var pending: Runnable? = null

    @Synchronized
    fun start(c: Context) {
        if (cb != null) return
        try {
            val cm = c.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) = schedule()
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) schedule()
                }
            }
            cm.registerDefaultNetworkCallback(callback)
            cb = callback
        } catch (_: Throwable) {
        }
    }

    @Synchronized
    fun stop(c: Context) {
        try {
            cb?.let { (c.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(it) }
        } catch (_: Throwable) {
        }
        cb = null
        pending?.let { handler.removeCallbacks(it) }
        pending = null
    }

    // Digabung: banyak event jaringan beruntun hanya menghasilkan satu panggilan, 3 detik setelah yang terakhir.
    private fun schedule() {
        pending?.let { handler.removeCallbacks(it) }
        val r = Runnable { Thread { kick() }.start() }
        pending = r
        handler.postDelayed(r, 3000)
    }

    fun kick() {
        try {
            val conn = URL("http://127.0.0.1:3777/kick").openConnection() as HttpURLConnection
            conn.connectTimeout = 2000
            conn.readTimeout = 4000
            try {
                conn.responseCode
            } finally {
                conn.disconnect()
            }
        } catch (_: Throwable) {
        }
    }
}
