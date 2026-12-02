package com.byhasstudio.wabotroma

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context

/**
 * Pengawas cadangan kedua (terpisah dari rantai alarm): dijadwalkan sistem tiap ~15 menit dan tetap ada setelah HP restart.
 * Kalau rantai alarm sempat putus (mis. dibersihkan penghemat baterai), job ini memasangnya lagi dan memeriksa bot.
 */
class KeepAliveJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        val c = applicationContext
        if (!KeepAlive.wanted(c)) return false
        KeepAlive.arm(c)
        Thread {
            try {
                if (!KeepAlive.paused(c)) KeepAlive.check(c)
            } catch (_: Throwable) {
            } finally {
                jobFinished(params, false)
            }
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true

    companion object {
        private const val JOB_ID = 7301

        fun schedule(c: Context) {
            try {
                val js = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
                if (js.getPendingJob(JOB_ID) != null) return
                val info = JobInfo.Builder(JOB_ID, ComponentName(c, KeepAliveJob::class.java))
                    .setPeriodic(15 * 60 * 1000L)
                    .setPersisted(true)
                    .build()
                js.schedule(info)
            } catch (_: Throwable) {
            }
        }

        fun cancel(c: Context) {
            try {
                (c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).cancel(JOB_ID)
            } catch (_: Throwable) {
            }
        }
    }
}
