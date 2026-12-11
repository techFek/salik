package com.salik.tv

import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * https://appassets.androidplatform.net/proxy?u=<http(s) link>&h=<{"User-Agent","Referer","Origin"}>
 *
 * Stream links and .m3u lists in the catalog's local player are fetched natively, so CORS and plain-http
 * links work (the catalog page itself is https). Only the catalog WebView routes this path (HomeActivity);
 * the platform player never does. Range requests are passed on, redirects (http <-> https too) followed.
 */
object StreamProxy {
    private const val TAG = "SalikProxy"
    private val ALLOWED = listOf("User-Agent", "Referer", "Origin")
    private val PASS_BACK = listOf("Content-Range", "Accept-Ranges", "Content-Length", "Last-Modified", "ETag")

    fun handle(request: WebResourceRequest): WebResourceResponse {
        val uri = request.url
        val target = uri.getQueryParameter("u").orEmpty()
        if (!(target.startsWith("http://", true) || target.startsWith("https://", true))) return error(400, "bad url")
        val extra = runCatching { JSONObject(uri.getQueryParameter("h") ?: "{}") }.getOrNull()
        return try {
            var url = URL(target)
            var hops = 0
            var conn: HttpURLConnection
            while (true) {
                conn = url.openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 15_000
                conn.readTimeout = 30_000
                ALLOWED.forEach { k -> extra?.optString(k)?.takeIf { it.isNotEmpty() }?.let { conn.setRequestProperty(k, it.take(500)) } }
                request.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.let { conn.setRequestProperty("Range", it.value) }
                val code = conn.responseCode
                if (code in 300..399 && hops++ < 6) {
                    val loc = conn.getHeaderField("Location")
                    conn.disconnect()
                    if (loc.isNullOrEmpty()) return error(502, "redirect")
                    url = URL(url, loc)
                    if (url.protocol != "http" && url.protocol != "https") return error(502, "redirect")
                    continue
                }
                break
            }
            val code = conn.responseCode
            if (code in 300..399) { conn.disconnect(); return error(502, "too many redirects") }
            val stream: InputStream = (if (code >= 400) conn.errorStream else conn.inputStream) ?: ByteArrayInputStream(ByteArray(0))
            val body = object : FilterInputStream(stream) { override fun close() { runCatching { super.close() }; conn.disconnect() } }
            val type = conn.contentType.orEmpty()
            val mime = type.substringBefore(';').trim().ifEmpty { "application/octet-stream" }
            val charset = Regex("charset=([\\w-]+)", RegexOption.IGNORE_CASE).find(type)?.groupValues?.get(1)
            val headers = mutableMapOf("Cache-Control" to "no-store", "Access-Control-Allow-Origin" to "*")
            PASS_BACK.forEach { h -> conn.getHeaderField(h)?.let { headers[h] = it } }
            val reason = conn.responseMessage?.takeIf { it.isNotBlank() } ?: if (code in 200..299) "OK" else "Error"
            WebResourceResponse(mime, charset, code, reason, headers, body)
        } catch (e: Exception) {
            SalikLog.w(TAG, "${Uri.parse(target).host}: ${e.message}")
            error(502, "proxy error")
        }
    }

    private fun error(code: Int, msg: String) =
        WebResourceResponse("text/plain", "utf-8", code, msg, mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(msg.toByteArray()))
}
