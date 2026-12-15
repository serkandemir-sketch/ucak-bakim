package com.ucakbakim.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var web: WebView
    private val io = Executors.newSingleThreadExecutor()
    private val ui = Handler(Looper.getMainLooper())
    private val docsDir by lazy { File(filesDir, "docs").apply { mkdirs() } }
    private val prefs by lazy { getSharedPreferences("portal", MODE_PRIVATE) }
    private var pageReady = false
    private val pending = mutableListOf<String>()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/docs/") { path -> serve(path) { FileInputStream(docFile(path) ?: throw IOException("yok")) } }
            .addPathHandler("/") { path -> serve(path) { assets.open(path) } }
            .build()
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            // Arayüz yalnızca uygulamanın kendi sayfasını gösterir; portallar gerçek Chrome'da açılır
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
                request.url.host != WebViewAssetLoader.DEFAULT_DOMAIN
        }
        web.addJavascriptInterface(Bridge(), "AndroidBridge")
        setContentView(web)
        web.loadUrl("https://${WebViewAssetLoader.DEFAULT_DOMAIN}/index.html")
        if (state == null) handleIntent(intent)
    }

    private fun serve(path: String, open: () -> InputStream): WebResourceResponse {
        val mime = when (path.substringAfterLast('.')) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "wasm" -> "application/wasm"
            "pdf" -> "application/pdf"
            else -> "application/octet-stream"
        }
        return try {
            WebResourceResponse(mime, if (mime.startsWith("text/")) "utf-8" else null, open())
        } catch (e: IOException) {
            WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
        }
    }

    private fun docFile(name: String): File? =
        if (Regex("[0-9a-f]{64}\\.pdf").matches(name)) File(docsDir, name) else null

    /* ---------- sayfaya haber verme ---------- */
    private fun js(code: String) = runOnUiThread {
        if (pageReady) web.evaluateJavascript(code, null) else pending.add(code)
    }

    private fun message(text: String) = js("onNativeMessage(${JSONObject.quote(text)})")

    /* ---------- PDF alma ---------- */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    @Suppress("DEPRECATION")
    private fun handleIntent(intent: Intent?) {
        val uris = when (intent?.action) {
            Intent.ACTION_VIEW -> listOfNotNull(intent.data)
            Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> return
        }.filter { it.scheme == "content" }
        importUris(uris)
    }

    private fun importUris(uris: List<Uri>) {
        if (uris.isEmpty()) return
        io.execute {
            deliver(uris.map { uri ->
                { store(displayName(uri)) { contentResolver.openInputStream(uri) ?: throw IOException("açılamadı") } }
            })
        }
    }

    private fun deliver(jobs: List<() -> JSONObject?>) {
        val done = jobs.mapNotNull { job -> try { job() } catch (e: Exception) { null } }
        if (done.isNotEmpty()) js("onNativeImport(${JSONArray(done)})")
        if (done.size < jobs.size) message("${jobs.size - done.size} dosya PDF olarak okunamadı.")
    }

    private fun displayName(uri: Uri): String = try {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
    } catch (e: Exception) { null } ?: uri.lastPathSegment ?: "dokuman.pdf"

    /** Dosyayı uygulamanın özel alanına kopyalar. Adı içeriğinin özeti olduğundan aynı PDF iki kez saklanmaz. */
    private fun store(name: String, open: () -> InputStream): JSONObject? {
        val tmp = File(cacheDir, UUID.randomUUID().toString())
        try {
            val sha = MessageDigest.getInstance("SHA-256")
            open().use { input ->
                tmp.outputStream().use { out ->
                    val buf = ByteArray(65536)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        sha.update(buf, 0, n)
                        out.write(buf, 0, n)
                    }
                }
            }
            val head = ByteArray(1024)
            val n = tmp.inputStream().use { it.read(head) }
            if (n < 5 || !String(head, 0, n, Charsets.ISO_8859_1).contains("%PDF-")) return null
            val id = sha.digest().joinToString("") { "%02x".format(it) }
            val target = File(docsDir, "$id.pdf")
            if (!target.exists() && !tmp.renameTo(target)) tmp.copyTo(target)
            return JSONObject().put("id", id).put("file", target.name).put("name", name)
        } finally {
            tmp.delete()
        }
    }

    /* ---------- portaldan indirileni otomatik alma ---------- */
    private fun downloadAccess(): Boolean =
        if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
        else checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

    private val sizes = mutableMapOf<String, Long>()
    private var scanUntil = 0L
    private val scan = object : Runnable {
        override fun run() {
            io.execute { scanDownloads() }
            if (System.currentTimeMillis() < scanUntil) ui.postDelayed(this, 2000)
        }
    }

    /** Yalnızca portal açıldıktan sonra İndirilenler'e gelen PDF'lere bakar. */
    private fun scanDownloads() {
        val since = prefs.getLong("openedAt", 0)
        @Suppress("DEPRECATION")
        val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val seen = prefs.getStringSet("seen", emptySet()).orEmpty()
        val fresh = dir.listFiles { f -> f.isFile && !f.name.startsWith(".") && f.extension.equals("pdf", true) && f.lastModified() >= since }
            .orEmpty().filter { "${it.path}|${it.lastModified()}" !in seen }
            // Boyutu iki bakışta da aynıysa indirme bitmiştir
            .filter { f -> val len = f.length(); (sizes.put(f.path, len) == len) && len > 0 }
            .sortedBy { it.lastModified() }
        if (fresh.isEmpty()) return
        prefs.edit().putStringSet("seen", seen + fresh.map { "${it.path}|${it.lastModified()}" }).apply()
        deliver(fresh.map { f -> { store(f.name) { FileInputStream(f) } } })
    }

    override fun onResume() {
        super.onResume()
        js("onNativeResume()")
        val opened = prefs.getLong("openedAt", 0)
        if (downloadAccess() && System.currentTimeMillis() - opened < 12 * 3600_000L) {
            scanUntil = System.currentTimeMillis() + 120_000
            ui.removeCallbacks(scan)
            ui.post(scan)
        }
    }

    override fun onPause() {
        ui.removeCallbacks(scan)
        super.onPause()
    }

    override fun onDestroy() {
        io.shutdown()
        web.destroy()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != PICK || resultCode != RESULT_OK || data == null) return
        val clip = data.clipData
        importUris(if (clip != null) (0 until clip.itemCount).map { clip.getItemAt(it).uri } else listOfNotNull(data.data))
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        js("onNativeResume()")
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        web.evaluateJavascript("window.appBack ? appBack() : false") { if (it != "true") moveTaskToBack(true) }
    }

    /* ---------- arayüzün çağırdıkları ---------- */
    inner class Bridge {
        private val index = File(filesDir, "index.json")

        @JavascriptInterface
        fun loadIndex(): String = if (index.exists()) index.readText() else "[]"

        @JavascriptInterface
        fun saveIndex(json: String) {
            val tmp = File(filesDir, "index.tmp")
            tmp.writeText(json)
            if (!tmp.renameTo(index)) index.writeText(json)
        }

        @JavascriptInterface
        fun deleteDoc(name: String) {
            docFile(name)?.delete()
        }

        @JavascriptInterface
        fun hasDownloadAccess(): Boolean = downloadAccess()

        @JavascriptInterface
        fun ready() = runOnUiThread {
            pageReady = true
            pending.forEach { web.evaluateJavascript(it, null) }
            pending.clear()
        }

        @JavascriptInterface
        fun pickFiles() = runOnUiThread {
            val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/pdf").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            try {
                @Suppress("DEPRECATION")
                startActivityForResult(pick, PICK)
            } catch (e: ActivityNotFoundException) {
                message("Telefonda dosya seçici bulunamadı.")
            }
        }

        @JavascriptInterface
        fun openPortal(key: String) = runOnUiThread {
            val url = PORTALS[key] ?: return@runOnUiThread
            // Gömülü tarayıcıyı portallar engelliyor; giriş her zaman gerçek Chrome'da yapılır
            val open = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage("com.android.chrome").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                startActivity(open)
                prefs.edit().putLong("openedAt", System.currentTimeMillis()).remove("seen").apply()
            } catch (e: ActivityNotFoundException) {
                message("Chrome yüklü değil veya devre dışı.")
            }
        }

        @JavascriptInterface
        fun requestDownloadAccess() = runOnUiThread {
            if (Build.VERSION.SDK_INT >= 30) {
                try {
                    startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")))
                } catch (e: ActivityNotFoundException) {
                    startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
                }
            } else if (downloadAccess()) {
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            } else {
                requestPermissions(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE), PERMISSION)
            }
        }
    }

    private companion object {
        const val PICK = 1
        const val PERMISSION = 2
        val PORTALS = mapOf("boeing" to "https://www.myboeingfleet.com/", "airbus" to "https://w3.airbus.com/")
    }
}
