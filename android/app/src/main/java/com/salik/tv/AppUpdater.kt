package com.salik.tv

import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * The app updates itself from app-status.json (repo root, branch main):
 *
 *   "apps": { "android":   { "versionName": "1.2.0", "versionCode": 38, "url": "<release .apk>", "sha256": "…" },
 *             "androidtv": { … same, the TV .apk … } }
 *
 * The APK is downloaded from this repository's GitHub releases only, checked (SHA-256 when given, same package,
 * newer versionCode, same signing certificate as the installed app) and handed to the system installer, which asks
 * the user to confirm. Android itself also refuses an APK signed with another key, so nobody else can push an update.
 */
object AppUpdater {
    private const val TAG = "SalikUpdate"
    const val STATUS_URL = "https://raw.githubusercontent.com/techFek/salik/main/app-status.json"
    const val RELEASE_PREFIX = "https://github.com/techFek/salik/releases/download/"

    data class Update(val versionName: String, val versionCode: Long, val url: String, val sha256: String?, val notes: String)

    fun isTv(context: Context): Boolean {
        val ui = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        return ui?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
            context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    }

    fun currentCode(context: Context): Long {
        val pi = context.packageManager.getPackageInfo(context.packageName, 0)
        return if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
    }

    /** Pure: the entry for this device from app-status.json, if it is newer than [currentCode]. */
    fun pick(status: JSONObject, tv: Boolean, currentCode: Long): Update? {
        val apps = status.optJSONObject("apps") ?: return null
        val e = (if (tv) apps.optJSONObject("androidtv") else null) ?: apps.optJSONObject("android") ?: return null
        val code = e.optLong("versionCode", 0L)
        val url = e.optString("url")
        if (code <= currentCode || !isReleaseUrl(url, ".apk")) return null
        val sha = e.optString("sha256").lowercase().takeIf { Regex("^[0-9a-f]{64}$").matches(it) }
        return Update(e.optString("versionName", code.toString()), code, url, sha, e.optString("notes").take(500))
    }

    fun isReleaseUrl(url: String, ext: String): Boolean =
        url.startsWith(RELEASE_PREFIX) && !url.contains("..") && url.substringBefore('?').endsWith(ext, ignoreCase = true)

    /** BLOCKING. */
    fun check(context: Context): Update? {
        val raw = httpGetText("$STATUS_URL?t=${System.currentTimeMillis()}")
        return pick(JSONObject(raw), isTv(context), currentCode(context))
    }

    /** JSON for the catalog's /data/update.json. */
    fun checkJson(context: Context): JSONObject {
        val current = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
        return try {
            val u = check(context)
            JSONObject().put("current", current).put("canInstall", true)
                .put("update", u?.let { JSONObject().put("version", it.versionName).put("notes", it.notes) } ?: JSONObject.NULL)
        } catch (e: Exception) {
            SalikLog.w(TAG, "check failed: ${e.message}")
            JSONObject().put("current", current).put("update", JSONObject.NULL).put("error", e.message ?: "FAILED")
        }
    }

    private fun httpGetText(url: String): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 15_000; conn.readTimeout = 20_000
            conn.setRequestProperty("Cache-Control", "no-cache")
            if (conn.responseCode !in 200..299) throw IllegalStateException("HTTP ${conn.responseCode}")
            return conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally { conn.disconnect() }
    }

    fun updatesDir(context: Context) = File(context.cacheDir, "updates").apply { mkdirs() }

    /** BLOCKING. Downloads and verifies; returns the APK ready to install. [progress] gets 0..100 (or -1 = unknown size). */
    fun download(context: Context, u: Update, progress: (Int) -> Unit): File {
        val dir = updatesDir(context)
        dir.listFiles()?.forEach { it.delete() }
        val part = File(dir, "salik-${u.versionCode}.apk.part")
        val apk = File(dir, "salik-${u.versionCode}.apk")
        var url = URL(u.url)
        var conn: HttpURLConnection
        var hops = 0
        while (true) { // GitHub -> objects.githubusercontent.com (https -> https)
            conn = url.openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 15_000; conn.readTimeout = 30_000
            val code = conn.responseCode
            if (code in 300..399 && hops++ < 5) {
                val next = URL(url, conn.getHeaderField("Location") ?: throw IllegalStateException("redirect"))
                conn.disconnect()
                if (next.protocol != "https") throw IllegalStateException("insecure redirect")
                url = next; continue
            }
            if (code !in 200..299) { conn.disconnect(); throw IllegalStateException("HTTP $code") }
            break
        }
        val digest = MessageDigest.getInstance("SHA-256")
        try {
            val total = conn.contentLengthLong
            var got = 0L
            var last = -2
            conn.inputStream.use { input ->
                part.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n); digest.update(buf, 0, n); got += n
                        val pct = if (total > 0) ((got * 100) / total).toInt() else -1
                        if (pct != last) { last = pct; progress(pct) }
                    }
                }
            }
            if (total > 0 && got != total) throw IllegalStateException("incomplete download")
        } finally { conn.disconnect() }
        val sha = digest.digest().joinToString("") { "%02x".format(it) }
        if (u.sha256 != null && sha != u.sha256) { part.delete(); throw IllegalStateException("SHA-256 mismatch") }
        verifyApk(context, part, u)
        if (!part.renameTo(apk)) throw IllegalStateException("rename failed")
        SalikLog.d(TAG, "downloaded ${u.versionName} (${apk.length()} bytes, sha256=$sha)")
        return apk
    }

    /** Same package, newer version, same signing certificate as this install. */
    private fun verifyApk(context: Context, apk: File, u: Update) {
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else @Suppress("DEPRECATION") PackageManager.GET_SIGNATURES
        val info = pm.getPackageArchiveInfo(apk.path, flags) ?: run { apk.delete(); throw IllegalStateException("not an APK") }
        if (info.packageName != context.packageName) { apk.delete(); throw IllegalStateException("other app") }
        val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
        if (code <= currentCode(context)) { apk.delete(); throw IllegalStateException("not newer") }
        info.applicationInfo?.let { it.sourceDir = apk.path; it.publicSourceDir = apk.path }
        val mine = certs(pm.getPackageInfo(context.packageName, flags))
        val theirs = certs(info)
        if (theirs.isEmpty() || mine.isEmpty() || mine != theirs) { apk.delete(); throw IllegalStateException("signature mismatch") }
    }

    private fun certs(pi: PackageInfo): Set<String> {
        val md = { b: ByteArray -> MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) } }
        return if (Build.VERSION.SDK_INT >= 28) {
            val s = pi.signingInfo ?: return emptySet()
            (if (s.hasMultipleSigners()) s.apkContentsSigners else s.signingCertificateHistory)?.map { md(it.toByteArray()) }?.toSet() ?: emptySet()
        } else {
            @Suppress("DEPRECATION") pi.signatures?.map { md(it.toByteArray()) }?.toSet() ?: emptySet()
        }
    }

    /** Android 8+: Salik needs "install unknown apps" once. */
    fun canInstall(context: Context): Boolean =
        Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

    fun openInstallPermission(activity: Activity): Boolean = runCatching {
        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
    }.isSuccess

    /** Hands the verified APK to the system installer (the user confirms). */
    fun launchInstaller(activity: Activity, apk: File): Boolean = runCatching {
        val uri = FileProvider.getUriForFile(activity, "com.salik.tv.files", apk)
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(i)
    }.onFailure { SalikLog.w(TAG, "installer: ${it.message}") }.isSuccess
}
