package com.byhasstudio.wabotroma

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Dua layar sambungan (Layar 1 dan Layar 2), satu per nomor WhatsApp. Tiap layar punya nomor,
 * Start/Stop, status, kode pairing, dan log sendiri. Prefix dan owner dipakai bersama.
 * Setiap aplikasi dibuka, otomatis cek update ke GitHub Releases.
 * Menu titik tiga di pojok kanan atas: pengaturan, cek update, reset.
 * Setelah update / HP restart, kalau salah satu nomor menyala maka kedua nomor tersambung lagi.
 */
class MainActivity : Activity() {
    companion object {
        private const val MENU_SELF_REPLY = 1
        private const val MENU_AI = 2
        private const val MENU_BG = 3
        private const val MENU_UPDATE = 4
        private const val MENU_RESET = 5
        private const val MENU_CLEAR = 6
        private const val MENU_BACKUP = 7
        private const val MENU_RESTORE = 8
        private const val MENU_AUTOSTART = 9
        private const val REQ_BACKUP = 4101
        private const val REQ_RESTORE = 4102
    }

    /** Isi satu layar sambungan. */
    private class Slot(val index: Int) {
        lateinit var panel: LinearLayout
        lateinit var etNumber: EditText
        lateinit var tvStatus: TextView
        lateinit var tvCode: TextView
        lateinit var btnCopy: Button
        lateinit var tvLog: TextView
        lateinit var scroll: ScrollView
        lateinit var btnStart: Button
        lateinit var btnStop: Button
        var logFrom = 0
    }

    private class LogChunk(val total: Int, val text: String)

    private val slots = listOf(Slot(1), Slot(2))
    private lateinit var etPrefix: EditText
    private lateinit var etOwner: EditText
    private lateinit var tvUpdate: TextView
    private lateinit var tabButtons: List<Button>

    private val handler = Handler(Looper.getMainLooper())
    @Volatile private var polling = false
    @Volatile private var resetting = false
    @Volatile private var restarting = false

    // Status proses menyalakan bot. Node butuh beberapa detik untuk siap, jadi selama itu layar
    // menampilkan "memulai" (bukan "tidak berjalan") dan Start dikirim ulang otomatis kalau perlu.
    private var startedAt = 0L   // kapan Start ditekan (0 = tidak sedang menunggu bot siap)
    private var retries = 0
    private var autoTried = false

    private val poller = object : Runnable {
        override fun run() {
            poll()
            handler.postDelayed(this, 1000)
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun button(text: String, onClick: () -> Unit): Button =
        Button(this).apply {
            this.text = text
            setOnClickListener { onClick() }
        }

    private fun field(hint: String, value: String, type: Int): EditText =
        EditText(this).apply {
            this.hint = hint
            setText(value)
            inputType = type
            setSingleLine(true)
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(12))
        }

        val version = try {
            packageManager.getPackageInfo(packageName, 0).versionName
        } catch (_: Exception) {
            ""
        }
        root.addView(TextView(this).apply {
            text = "Bot Roma  v$version"
            textSize = 20f
        })
        tvUpdate = TextView(this).apply { text = "Mengecek update..." }
        root.addView(tvUpdate)

        // Prefix dan owner dipakai bersama oleh kedua nomor
        etPrefix = field("Prefix", BotConfig.prefix(this), InputType.TYPE_CLASS_TEXT)
        etOwner = field("Nomor owner (628xxx)", BotConfig.owner(this), InputType.TYPE_CLASS_PHONE)
        val shared = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        shared.addView(etPrefix, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        shared.addView(etOwner, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 2f))
        root.addView(shared)

        // Tab untuk pindah antar layar sambungan
        val tabRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val tabLp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        tabButtons = slots.mapIndexed { i, _ -> button("Layar ${i + 1}") { selectTab(i) } }
        tabButtons.forEach { tabRow.addView(it, tabLp) }
        root.addView(tabRow)

        for (sl in slots) {
            buildPanel(sl)
            root.addView(sl.panel, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
            ))
        }

        setContentView(root)
        selectTab(0)

        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }

        // Update otomatis setiap aplikasi dibuka
        checkUpdate(false)
    }

    /** Susun satu layar sambungan: nomor, Start/Stop, status, kode pairing, log. */
    private fun buildPanel(sl: Slot) {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val saved = if (sl.index == 1) BotConfig.number(this) else BotConfig.number2(this)
        sl.etNumber = field("Nomor bot ${sl.index} (628xxx)", saved, InputType.TYPE_CLASS_PHONE)
        box.addView(sl.etNumber)

        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        sl.btnStart = button("Start") { startSlot(sl) }
        sl.btnStop = button("Stop") { stopSlot(sl) }
        row.addView(sl.btnStart, lp)
        row.addView(sl.btnStop, lp)
        box.addView(row)

        sl.tvStatus = TextView(this).apply {
            text = "Status: -"
            textSize = 16f
            setPadding(0, dp(8), 0, dp(4))
        }
        box.addView(sl.tvStatus)

        // Kode pairing muncul besar di sini (bisa ditekan lama untuk disalin)
        sl.tvCode = TextView(this).apply {
            textSize = 28f
            typeface = android.graphics.Typeface.create(android.graphics.Typeface.MONOSPACE, android.graphics.Typeface.BOLD)
            setTextIsSelectable(true)
            setPadding(0, dp(4), 0, dp(8))
            visibility = View.GONE
        }
        box.addView(sl.tvCode)
        sl.btnCopy = button("Salin kode") { copyCode(sl) }.apply { visibility = View.GONE }
        box.addView(sl.btnCopy)

        sl.tvLog = TextView(this).apply {
            typeface = android.graphics.Typeface.MONOSPACE
            textSize = 11f
            setTextIsSelectable(true)
        }
        sl.scroll = ScrollView(this).apply { addView(sl.tvLog) }
        box.addView(sl.scroll, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
        ))
        sl.panel = box
    }

    /** Tampilkan kode pairing beserta tombol salin (null = sembunyikan). */
    private fun setCode(sl: Slot, code: String?) {
        if (code.isNullOrEmpty()) {
            sl.tvCode.visibility = View.GONE
            sl.btnCopy.visibility = View.GONE
        } else {
            sl.tvCode.text = code
            sl.tvCode.visibility = View.VISIBLE
            sl.btnCopy.visibility = View.VISIBLE
        }
    }

    /** Salin kode pairing ke clipboard supaya tinggal ditempel di WhatsApp. */
    private fun copyCode(sl: Slot) {
        val code = sl.tvCode.text.toString().trim()
        if (code.isEmpty()) return
        val cm = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
        cm.setPrimaryClip(android.content.ClipData.newPlainText("Kode pairing", code))
        Toast.makeText(this, "Kode $code disalin", Toast.LENGTH_SHORT).show()
    }

    private fun selectTab(i: Int) {
        slots.forEachIndexed { j, sl ->
            sl.panel.visibility = if (j == i) View.VISIBLE else View.GONE
            tabButtons[j].isEnabled = j != i
        }
    }

    // Menu di pojok kanan atas (titik tiga)
    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(0, MENU_SELF_REPLY, 0, "Balas pesan sendiri")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_AI, 1, "Pengaturan Chat AI")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_BG, 2, "Izinkan jalan di latar belakang")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_AUTOSTART, 2, "Izin Autostart (Xiaomi/Oppo/Vivo/dll)")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_UPDATE, 3, "Cek update sekarang")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_BACKUP, 4, "Cadangkan data bot")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_RESTORE, 4, "Pulihkan data bot")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_CLEAR, 4, "Hapus data bot (ingatan)")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        menu.add(0, MENU_RESET, 5, "Reset konfigurasi")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        when (item.itemId) {
            MENU_SELF_REPLY -> showSelfReplyDialog()
            MENU_AI -> showAiDialog()
            MENU_BG -> askBackground()
            MENU_AUTOSTART -> openAutostart()
            MENU_UPDATE -> checkUpdate(true)
            MENU_BACKUP -> startBackup()
            MENU_RESTORE -> confirmRestore()
            MENU_CLEAR -> confirmClearMemory()
            MENU_RESET -> confirmReset()
            else -> return super.onOptionsItemSelected(item)
        }
        return true
    }

    /**
     * Pengaturan Chat AI: pilih penyedia (mengisi alamat API dan model otomatis, tetap bisa diedit),
     * isi API key, batas pertanyaan per hari. Disimpan ke ai.json, langsung berlaku tanpa restart bot.
     */
    private fun showAiDialog() {
        val cur = BotConfig.ai(this)

        // nama, format, alamat API, model
        class Preset(val name: String, val format: String, val url: String, val model: String)
        val presets = listOf(
            Preset("Pilih penyedia (isi otomatis)...", "", "", ""),
            Preset("OpenAI", "openai", "https://api.openai.com/v1", "gpt-4o-mini"),
            Preset("Google Gemini", "openai", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash"),
            Preset("Anthropic Claude", "anthropic", "https://api.anthropic.com", "claude-haiku-5-5"),
            Preset("Groq", "openai", "https://api.groq.com/openai/v1", "llama-3.3-70b-versatile"),
            Preset("OpenRouter", "openai", "https://openrouter.ai/api/v1", "openai/gpt-4o-mini"),
            Preset("DeepSeek", "openai", "https://api.deepseek.com/v1", "deepseek-chat")
        )

        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), dp(8))
        }

        fun label(t: String) = TextView(this).apply {
            text = t
            textSize = 14f
            setTypeface(null, android.graphics.Typeface.BOLD)
            setPadding(0, dp(14), 0, dp(4))
        }

        fun note(t: String) = TextView(this).apply {
            text = t
            textSize = 12f
        }

        val swEnable = Switch(this).apply {
            text = "Aktifkan Chat AI (!ai)"
            isChecked = cur.enabled
        }
        box.addView(swEnable)

        box.addView(label("Penyedia AI"))
        val spPreset = android.widget.Spinner(this).apply {
            adapter = android.widget.ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                presets.map { it.name }
            )
        }
        box.addView(spPreset)

        var format = cur.format
        box.addView(label("Alamat API"))
        val etUrl = EditText(this).apply {
            hint = "https://api.openai.com/v1"
            setText(cur.baseUrl)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        box.addView(etUrl)

        box.addView(label("Model"))
        val etModel = EditText(this).apply {
            hint = "contoh: gpt-4o-mini"
            setText(cur.model)
            inputType = InputType.TYPE_CLASS_TEXT
        }
        box.addView(etModel)

        // Pilihan penyedia mengisi alamat, model, dan format. Panggilan pertama (otomatis saat dialog
        // dibuka) dilewati supaya isian yang sudah tersimpan tidak tertimpa.
        var firstCall = true
        spPreset.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: android.widget.AdapterView<*>?, v: View?, pos: Int, id: Long) {
                if (firstCall) {
                    firstCall = false
                    return
                }
                val pr = presets.getOrNull(pos) ?: return
                if (pr.url.isEmpty()) return
                format = pr.format
                etUrl.setText(pr.url)
                etModel.setText(pr.model)
            }

            override fun onNothingSelected(p: android.widget.AdapterView<*>?) {}
        }

        box.addView(label("API key"))
        val hasKey = cur.apiKey.isNotBlank()
        val etKey = EditText(this).apply {
            hint = if (hasKey) "Sudah tersimpan (***${cur.apiKey.takeLast(4)}). Kosongkan untuk tetap memakai key ini" else "Tempel API key di sini"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        box.addView(etKey)
        box.addView(note("Key hanya disimpan di dalam aplikasi ini, tidak dikirim ke mana pun selain server AI yang dipilih."))

        box.addView(label("Batas pertanyaan per orang per hari"))
        val etLimit = EditText(this).apply {
            hint = "30 (0 = tanpa batas, owner tidak dibatasi)"
            setText(cur.dailyLimit.toString())
            inputType = InputType.TYPE_CLASS_NUMBER
        }
        box.addView(etLimit)

        box.addView(label("Instruksi / kepribadian bot (opsional)"))
        val etSystem = EditText(this).apply {
            hint = "Kosongkan untuk memakai bawaan"
            setText(cur.system)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            minLines = 3
        }
        box.addView(etSystem)
        box.addView(note("Setelah disimpan, coba kirim !ai halo ke bot. Owner bisa cek dengan !aistatus."))

        AlertDialog.Builder(this)
            .setTitle("Pengaturan Chat AI")
            .setView(ScrollView(this).apply { addView(box) })
            .setPositiveButton("Simpan") { _, _ ->
                val key = etKey.text.toString().trim().ifEmpty { cur.apiKey }
                BotConfig.saveAi(
                    this,
                    BotConfig.Ai(
                        swEnable.isChecked,
                        format,
                        etUrl.text.toString().trim(),
                        key,
                        etModel.text.toString().trim(),
                        etSystem.text.toString().trim(),
                        etLimit.text.toString().toIntOrNull() ?: 30
                    )
                )
                Toast.makeText(this, "Pengaturan Chat AI tersimpan", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    /**
     * Pengaturan Balas pesan sendiri: aktif/mati, berlaku di (semua/grup/pribadi),
     * dan pengecualian (tidak ada / kecuali... / hanya untuk...) dengan daftar nomor atau ID grup.
     */
    private fun showSelfReplyDialog() {
        val cur = BotConfig.selfReply(this)

        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), dp(8))
        }

        fun label(t: String) = TextView(this).apply {
            text = t
            textSize = 14f
            setTypeface(null, android.graphics.Typeface.BOLD)
            setPadding(0, dp(14), 0, dp(4))
        }

        val swEnable = Switch(this).apply {
            text = "Aktifkan balas pesan sendiri"
            isChecked = cur.enabled
        }
        box.addView(swEnable)
        box.addView(TextView(this).apply {
            text = "Hanya jalan kalau nomor bot sama dengan nomor owner. Perubahan langsung berlaku, tidak perlu restart bot."
            textSize = 12f
        })

        val scopes = listOf("all" to "Semua chat", "group" to "Grup saja", "private" to "Pribadi saja")
        box.addView(label("Berlaku di"))
        val rgScope = RadioGroup(this)
        scopes.forEachIndexed { i, (key, name) ->
            rgScope.addView(RadioButton(this).apply {
                id = 100 + i
                text = name
                isChecked = key == cur.scope
            })
        }
        box.addView(rgScope)

        val filters = listOf(
            "none" to "Tidak ada",
            "except" to "Kecuali...",
            "only" to "Hanya untuk..."
        )
        box.addView(label("Pengecualian"))
        val rgFilter = RadioGroup(this)
        filters.forEachIndexed { i, (key, name) ->
            rgFilter.addView(RadioButton(this).apply {
                id = 200 + i
                text = name
                isChecked = key == cur.filter
            })
        }
        box.addView(rgFilter)

        val etList = EditText(this).apply {
            hint = "Nomor (628xxx) atau ID grup, pisah dengan koma"
            setText(cur.list)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            minLines = 2
            isEnabled = cur.filter == "except" || cur.filter == "only"
        }
        box.addView(etList)
        box.addView(TextView(this).apply {
            text = "Chat pribadi: tulis nomornya. Grup: ketik !id di grup itu untuk melihat ID-nya, lalu tulis di sini."
            textSize = 12f
        })
        rgFilter.setOnCheckedChangeListener { _, checkedId ->
            etList.isEnabled = checkedId != 200
        }

        AlertDialog.Builder(this)
            .setTitle("Balas pesan sendiri")
            .setView(ScrollView(this).apply { addView(box) })
            .setPositiveButton("Simpan") { _, _ ->
                val scope = scopes.getOrNull(rgScope.checkedRadioButtonId - 100)?.first ?: "all"
                val filter = filters.getOrNull(rgFilter.checkedRadioButtonId - 200)?.first ?: "none"
                BotConfig.saveSelfReply(
                    this,
                    BotConfig.SelfReply(swEnable.isChecked, scope, filter, etList.text.toString().trim())
                )
                Toast.makeText(this, "Pengaturan tersimpan", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    override fun onResume() {
        super.onResume()
        if (KeepAlive.wanted(this)) KeepAlive.arm(this)
        handler.post(poller)
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(poller)
    }

    private fun checkUpdate(force: Boolean) {
        tvUpdate.text = "Mengecek update..."
        Thread {
            val msg = UpdateChecker.checkAndUpdate(applicationContext, force)
            runOnUiThread { tvUpdate.text = msg }
        }.start()
    }

    private fun cleanNum(s: String): String = s.filter { it.isDigit() }

    /** Start satu layar. Nomor lain yang sedang tersambung tidak terganggu. */
    private fun startSlot(sl: Slot) {
        val n1 = cleanNum(slots[0].etNumber.text.toString())
        val n2 = cleanNum(slots[1].etNumber.text.toString())
        val mine = if (sl.index == 1) n1 else n2
        if (mine.length < 8) {
            Toast.makeText(this, "Isi nomor bot ${sl.index} dulu (format 628xxx)", Toast.LENGTH_SHORT).show()
            return
        }
        if (n1.isNotEmpty() && n1 == n2) {
            Toast.makeText(this, "Nomor di kedua layar harus berbeda", Toast.LENGTH_SHORT).show()
            return
        }
        val prefix = etPrefix.text.toString().ifBlank { "." }
        val owner = cleanNum(etOwner.text.toString())
        BotConfig.write(
            this,
            if (n1.length >= 8) n1 else "",
            prefix,
            owner,
            if (n2.length >= 8) n2 else ""
        )
        BotConfig.setEnabled(this, sl.index, true)
        BotConfig.rewrite(this)
        // Bot dijaga tetap hidup (watchdog) sampai tombol Stop atau Reset ditekan
        KeepAlive.arm(this)
        askBatteryOnce()

        sl.logFrom = 0
        sl.tvLog.text = ""
        sl.tvStatus.text = "Status: memulai..."
        // Cegah tekan berulang: sekali tekan sudah cukup
        pauseStartButton(sl, 2500)

        Thread {
            var reload = false
            var needService = false
            try {
                // Kalau bot sudah jalan (mis. layar lain sedang tersambung), cukup nyalakan nomor ini
                val r = JSONObject(httpPost("http://127.0.0.1:3777/launch?slot=${sl.index}", 6000))
                reload = r.optBoolean("reload", false)
            } catch (_: Exception) {
                needService = true // bot belum jalan: nyalakan servisnya
            }
            runOnUiThread {
                if (reload) restartService() else if (needService) beginStart()
            }
        }.start()
    }

    /** Mulai menunggu bot siap, dan kirim perintah start ke service. */
    private fun beginStart() {
        startedAt = System.currentTimeMillis()
        retries = 0
        for (sl in slots) {
            if (BotConfig.enabled(this, sl.index)) sl.tvStatus.text = "Status: memulai bot..."
        }
        sendStart()
    }

    /** Nomor berubah saat bot sedang jalan: proses bot dimulai ulang supaya memuat nomor baru. */
    private fun restartService() {
        restarting = true
        startedAt = 0L
        Thread {
            KeepAlive.pause(applicationContext, 45_000L)
            stopService(Intent(this, BotService::class.java))
            try {
                Thread.sleep(2500)
            } catch (_: InterruptedException) {
            }
            runOnUiThread {
                restarting = false
                beginStart()
            }
        }.start()
    }

    /** Aman dikirim berkali-kali: service hanya menjalankan Node sekali. */
    private fun sendStart() {
        try {
            startForegroundService(Intent(this, BotService::class.java))
        } catch (e: Exception) {
            Toast.makeText(this, "Gagal start: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun pauseStartButton(sl: Slot, ms: Long) {
        sl.btnStart.isEnabled = false
        handler.postDelayed({ sl.btnStart.isEnabled = true }, ms)
    }

    /** Stop satu layar saja. Kalau kedua layar sudah berhenti, servis bot ikut dimatikan. */
    private fun stopSlot(sl: Slot) {
        BotConfig.setEnabled(this, sl.index, false)
        BotConfig.rewrite(this)
        val anyOn = BotConfig.enabled(this, 1) || BotConfig.enabled(this, 2)
        sl.tvStatus.text = "Status: berhenti"
        setCode(sl, null)
        pauseStartButton(sl, 2000)
        Thread {
            try {
                httpPost("http://127.0.0.1:3777/stop?slot=${sl.index}", 4000)
            } catch (_: Exception) {
            }
            if (!anyOn) {
                runOnUiThread {
                    startedAt = 0L
                    KeepAlive.cancel(applicationContext)
                    stopService(Intent(this, BotService::class.java))
                }
            }
        }.start()
    }

    /** Dipanggil saat runner Node belum menjawab (masih booting, atau memang mati). */
    private fun onBotNotUp() {
        val now = System.currentTimeMillis()
        if (startedAt == 0L) {
            // Ada nomor yang terakhir dalam keadaan Start tapi sekarang mati: nyalakan lagi otomatis
            // (sekali per buka aplikasi). Kedua nomor yang terisi ikut dinyalakan.
            if (!autoTried && BotConfig.autostart(this) &&
                java.io.File(filesDir, "config.json").exists()
            ) {
                autoTried = true
                BotConfig.enableAllConfigured(this)
                beginStart()
            } else {
                for (sl in slots) {
                    sl.tvStatus.text = "Status: bot tidak berjalan"
                    setCode(sl, null)
                }
            }
            return
        }
        val elapsed = now - startedAt
        if (elapsed > 45_000L) {
            startedAt = 0L
            for (sl in slots) sl.tvStatus.text = "Status: bot gagal menyala, coba tekan Start sekali lagi"
            return
        }
        for (sl in slots) {
            if (BotConfig.enabled(this, sl.index)) sl.tvStatus.text = "Status: memulai bot... (${elapsed / 1000} dtk)"
        }
        // Kalau proses bot sempat mati di awal, kirim Start lagi sendiri (menggantikan tekan Start berulang)
        if (retries < 3 && elapsed > (retries + 1) * 10_000L) {
            retries++
            sendStart()
        }
    }

    /** Reset butuh dua kali konfirmasi karena tidak bisa dibatalkan. */
    /** Cadangkan data bot ke file zip pilihan pengguna (misalnya folder Download). */
    private fun startBackup() {
        val stamp = java.text.SimpleDateFormat("yyyyMMdd-HHmm", java.util.Locale.US).format(java.util.Date())
        val i = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/zip")
            .putExtra(Intent.EXTRA_TITLE, "BotRoma-backup-$stamp.zip")
        try {
            startActivityForResult(i, REQ_BACKUP)
        } catch (_: Exception) {
            Toast.makeText(this, "Tidak bisa membuka pemilih file", Toast.LENGTH_LONG).show()
        }
    }

    private fun confirmRestore() {
        AlertDialog.Builder(this)
            .setTitle("Pulihkan data bot?")
            .setMessage(
                "Pilih file zip hasil Cadangkan data bot. Bot akan dihentikan, lalu data di aplikasi ini DIGANTI dengan isi cadangan " +
                    "(termasuk sesi login WhatsApp). Setelah itu tekan Mulai."
            )
            .setNegativeButton("Batal", null)
            .setPositiveButton("Pilih file") { _, _ ->
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                try {
                    startActivityForResult(i, REQ_RESTORE)
                } catch (_: Exception) {
                    Toast.makeText(this, "Tidak bisa membuka pemilih file", Toast.LENGTH_LONG).show()
                }
            }
            .show()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) return
        when (requestCode) {
            REQ_BACKUP -> Thread {
                val msg = try {
                    contentResolver.openOutputStream(uri)?.use { BotConfig.backupTo(applicationContext, it) }
                    "Cadangan tersimpan. Simpan file zip-nya dengan aman (berisi sesi login WhatsApp)."
                } catch (e: Exception) {
                    "Gagal mencadangkan: ${e.message}"
                }
                runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }
            }.start()
            REQ_RESTORE -> {
                resetting = true
                startedAt = 0L
                autoTried = true
                for (sl in slots) {
                    sl.btnStart.isEnabled = false
                    sl.tvStatus.text = "Status: memulihkan data..."
                }
                Thread {
                    KeepAlive.pause(applicationContext, 120_000L)
                    stopService(Intent(this, BotService::class.java))
                    try {
                        Thread.sleep(2500)
                    } catch (_: InterruptedException) {
                    }
                    val msg = try {
                        val n = contentResolver.openInputStream(uri)?.use { BotConfig.restoreFrom(applicationContext, it) } ?: 0
                        if (n > 0) "Data dipulihkan ($n file). Tekan Mulai untuk menjalankan bot." else "File zip tidak berisi data bot"
                    } catch (e: Exception) {
                        "Gagal memulihkan: ${e.message}"
                    }
                    runOnUiThread {
                        for (sl in slots) {
                            sl.tvStatus.text = "Status: $msg"
                            sl.btnStart.isEnabled = true
                        }
                        resetting = false
                        Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
                    }
                }.start()
            }
        }
    }

    /** Hapus ingatan/data bot saja. Tautan WhatsApp, nomor, owner, dan pengaturan app tetap. */
    private fun confirmClearMemory() {
        AlertDialog.Builder(this)
            .setTitle("Hapus data bot?")
            .setMessage(
                "Bot akan dihentikan, lalu data yang diingat bot dihapus: game, XP, absen, poll, pengaturan fitur grup, " +
                    "cache pesan, dan sisa tugas. Tautan WhatsApp, nomor, owner, Balas pesan sendiri, dan pengaturan Chat AI tidak ikut terhapus. " +
                    "Setelah itu tekan Mulai untuk menjalankan bot lagi."
            )
            .setNegativeButton("Batal", null)
            .setPositiveButton("Hapus") { _, _ -> doClearMemory() }
            .show()
    }

    private fun doClearMemory() {
        resetting = true
        startedAt = 0L
        autoTried = true
        for (sl in slots) {
            sl.btnStart.isEnabled = false
            sl.tvStatus.text = "Status: menghapus data bot..."
        }
        Thread {
            KeepAlive.pause(applicationContext, 120_000L)
            stopService(Intent(this, BotService::class.java))
            try {
                Thread.sleep(2500)
            } catch (_: InterruptedException) {
            }
            BotConfig.clearMemory(applicationContext)
            runOnUiThread {
                for (sl in slots) {
                    sl.tvLog.text = ""
                    sl.logFrom = 0
                    setCode(sl, null)
                    sl.tvStatus.text = "Status: data bot dihapus, tekan Mulai untuk menjalankan lagi"
                    sl.btnStart.isEnabled = true
                }
                resetting = false
                Toast.makeText(this, "Data bot dihapus", Toast.LENGTH_LONG).show()
            }
        }.start()
    }

    private fun confirmReset() {
        AlertDialog.Builder(this)
            .setTitle("Reset konfigurasi?")
            .setMessage(
                "Bot akan dihentikan, lalu nomor (kedua nomor), prefix, owner, balasan otomatis, dan semua pengaturan dihapus. " +
                    "Tautan WhatsApp juga diputus, jadi kamu harus menautkan ulang dengan kode pairing."
            )
            .setNegativeButton("Batal", null)
            .setPositiveButton("Lanjut") { _, _ ->
                AlertDialog.Builder(this)
                    .setTitle("Yakin sekali?")
                    .setMessage("Ini tidak bisa dibatalkan. Semua data bot di aplikasi ini akan hilang.")
                    .setNegativeButton("Batal", null)
                    .setPositiveButton("Ya, reset sekarang") { _, _ -> doReset() }
                    .show()
            }
            .show()
    }

    private fun doReset() {
        resetting = true
        startedAt = 0L
        autoTried = true
        for (sl in slots) {
            sl.btnStart.isEnabled = false
            sl.tvStatus.text = "Status: mereset..."
        }
        BotConfig.setAutostart(this, false)
        Thread {
            // 1. Putuskan tautan WhatsApp lewat bot yang sedang jalan (kalau bot mati, dilewati)
            try {
                httpPost("http://127.0.0.1:3777/logout", 12000)
            } catch (_: Exception) {
            }
            // 2. Hentikan bot dan beri waktu prosesnya mati sebelum file dihapus
            KeepAlive.cancel(applicationContext)
            stopService(Intent(this, BotService::class.java))
            try {
                Thread.sleep(2000)
            } catch (_: InterruptedException) {
            }
            // 3. Hapus semua konfigurasi dan sesi
            BotConfig.reset(applicationContext)
            runOnUiThread {
                for (sl in slots) {
                    sl.etNumber.setText("")
                    sl.tvLog.text = ""
                    sl.logFrom = 0
                    setCode(sl, null)
                    sl.tvStatus.text = "Status: konfigurasi direset, tautan WhatsApp diputus"
                    sl.btnStart.isEnabled = true
                }
                tabButtons.forEachIndexed { i, b -> b.text = "Layar ${i + 1}" }
                etPrefix.setText(".")
                etOwner.setText("")
                resetting = false
                Toast.makeText(this, "Konfigurasi direset", Toast.LENGTH_LONG).show()
            }
        }.start()
    }

    private fun httpPost(url: String, readTimeoutMs: Int): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.requestMethod = "POST"
        conn.connectTimeout = 1500
        conn.readTimeout = readTimeoutMs
        return try {
            conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private var batteryAsked = false

    /** Sekali per buka aplikasi: kalau belum diizinkan jalan di latar belakang, jelaskan dan arahkan ke pengaturannya. */
    private fun askBatteryOnce() {
        if (batteryAsked) return
        try {
            val pm = getSystemService(android.os.PowerManager::class.java)
            if (pm.isIgnoringBatteryOptimizations(packageName)) return
        } catch (_: Exception) {
            return
        }
        batteryAsked = true
        AlertDialog.Builder(this)
            .setTitle("Biar bot hidup terus")
            .setMessage(
                "Supaya bot tetap tersambung walau aplikasi ditutup atau layar mati, izinkan Bot Roma berjalan di latar belakang " +
                    "(tanpa penghemat baterai). Bot baru berhenti kalau kamu menekan Stop atau Reset konfigurasi."
            )
            .setNegativeButton("Nanti", null)
            .setNeutralButton("Autostart HP") { _, _ -> openAutostart() }
            .setPositiveButton("Izinkan") { _, _ -> askBackground() }
            .show()
    }

    private fun askBackground() {
        try {
            startActivity(
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                    .setData(Uri.parse("package:$packageName"))
            )
        } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    /**
     * Banyak HP (Xiaomi, Oppo, Vivo, Realme, Huawei, Samsung, Asus...) punya pengelola aplikasi sendiri yang mematikan
     * aplikasi latar belakang walau penghemat baterai Android sudah diizinkan. Buka halaman autostart merek HP ini.
     */
    private fun openAutostart() {
        val candidates = listOf(
            "com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity",
            "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
            "com.oppo.safe" to "com.oppo.safe.permission.startup.StartupAppListActivity",
            "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
            "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity",
            "com.huawei.systemmanager" to "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
            "com.samsung.android.lool" to "com.samsung.android.sm.battery.ui.BatteryActivity",
            "com.asus.mobilemanager" to "com.asus.mobilemanager.autostart.AutoStartActivity",
            "com.transsion.phonemaster" to "com.cyin.himgr.autostart.AutoStartActivity",
            "com.letv.android.letvsafe" to "com.letv.android.letvsafe.AutobootManageActivity"
        )
        for ((pkg, cls) in candidates) {
            try {
                startActivity(Intent().setClassName(pkg, cls))
                Toast.makeText(this, "Aktifkan Bot Roma di daftar ini, dan kunci aplikasi di recent apps.", Toast.LENGTH_LONG).show()
                return
            } catch (_: Exception) {
            }
        }
        Toast.makeText(this, "Halaman khusus tidak ada di HP ini. Buka info aplikasi: izinkan jalan di latar belakang & tanpa batasan baterai.", Toast.LENGTH_LONG).show()
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(Uri.parse("package:$packageName")))
        } catch (_: Exception) {
        }
    }

    private fun httpGet(url: String): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 1500
        conn.readTimeout = 1500
        return try {
            conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    /** Ambil status dan log terbaru tiap layar dari runner Node (127.0.0.1:3777). */
    private fun poll() {
        if (polling || resetting || restarting) return
        polling = true
        val froms = slots.map { it.logFrom }
        Thread {
            try {
                val st = JSONObject(httpGet("http://127.0.0.1:3777/status"))
                val runner = st.optString("status")
                val states = st.optJSONObject("slots")
                val chunks = slots.mapIndexed { i, sl ->
                    val lg = JSONObject(httpGet("http://127.0.0.1:3777/logs?from=${froms[i]}&slot=${sl.index}"))
                    val arr = lg.optJSONArray("lines")
                    val sb = StringBuilder()
                    if (arr != null) for (k in 0 until arr.length()) sb.append(arr.getString(k)).append('\n')
                    LogChunk(lg.optInt("total"), sb.toString())
                }
                runOnUiThread {
                    startedAt = 0L // bot sudah menjawab: siap
                    slots.forEachIndexed { i, sl ->
                        showState(sl, runner, states?.optJSONObject(sl.index.toString()))
                        applyLog(sl, chunks[i])
                    }
                }
            } catch (_: Exception) {
                runOnUiThread { onBotNotUp() }
            } finally {
                polling = false
            }
        }.start()
    }

    /** Tampilkan status sambungan satu layar (dan kode pairing kalau sedang menunggu). */
    private fun showState(sl: Slot, runner: String, o: JSONObject?) {
        val state = o?.optString("state").orEmpty()
        val code = o?.optString("code").orEmpty()
        val text = when (state) {
            "connected" -> "Tersambung"
            "pairing" -> "Menunggu kode pairing dimasukkan di WhatsApp"
            "connecting" -> "Menyambung..."
            "reconnecting" -> "Koneksi putus, menyambung ulang..."
            "loggedout" -> "Sesi keluar. Tekan Start untuk kode pairing baru"
            "conflict" -> "Nomor dipakai di tempat lain. Tutup yang lain, lalu tekan Start"
            "paused" -> "Dijeda: terlalu banyak kode pairing. Tunggu ~10 menit, lalu tekan Start"
            "stopped" -> "Berhenti"
            else -> when {
                runner == "Error" -> "Error, lihat log"
                BotConfig.enabled(this, sl.index) -> "Menunggu dijalankan..."
                else -> "Belum dijalankan"
            }
        }
        val reason = o?.optString("reason").orEmpty()
        sl.tvStatus.text = "Status: $text" +
            if (reason.isNotEmpty() && (state == "reconnecting" || state == "connecting")) "\n($reason)" else ""
        if (state == "pairing" && code.isNotEmpty()) {
            setCode(sl, code)
        } else {
            setCode(sl, null)
        }
        tabButtons[sl.index - 1].text = "Layar ${sl.index}" + if (state == "connected") "  \u25CF" else ""
    }

    private fun applyLog(sl: Slot, chunk: LogChunk) {
        if (chunk.total < sl.logFrom) {
            // Runner di-restart: mulai dari awal lagi
            sl.tvLog.text = ""
            sl.logFrom = 0
        } else {
            if (chunk.text.isNotEmpty()) {
                sl.tvLog.append(chunk.text)
                if (sl.tvLog.text.length > 20000) sl.tvLog.text = sl.tvLog.text.takeLast(15000)
                sl.scroll.post { sl.scroll.fullScroll(View.FOCUS_DOWN) }
            }
            sl.logFrom = chunk.total
        }
    }
}
