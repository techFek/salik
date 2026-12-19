package com.salik.tv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.concurrent.Executors

class MainActivity : Activity() {

    companion object {
        private const val TAG = "SalikTV"
        const val EXTRA_URL = "com.salik.tv.URL"
        const val EXTRA_LIBRARY_KEY = "com.salik.tv.LIBRARY_KEY"

    }

    private val chromeFullVersion: String by lazy {
        Regex("Chrome/([\\d.]+)").find(WebSettings.getDefaultUserAgent(this))?.groupValues?.get(1) ?: "141.0.0.0"
    }
    private val chromeMajor: String get() = chromeFullVersion.substringBefore('.')

    private val desktopUa: String get() =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
            "(KHTML, like Gecko) Chrome/$chromeMajor.0.0.0 Safari/537.36"

    private val tvUa = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.0 TV Safari/537.36"
    private var tvMode = false
    private var webViewDead = false

    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var backend: SalikBackend
    private var bridge: ExtensionBridge? = null
    private var genderDetector: GenderDetector? = null
    private var cursor: TvCursor? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var documentStartSupported = false
    private var spoofJs = ""
    private var diagJs = ""
    private var extensionBundle = ""
    private val io = Executors.newSingleThreadExecutor()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        SalikLog.init(this)
        backend = SalikBackend.get(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WebView.setWebContentsDebuggingEnabled((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)

        root = FrameLayout(this)
        webView = WebView(this)
        root.addView(webView, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        setContentView(root)
        if (TvCursor.isTv(this)) cursor = TvCursor(this, root, webView).also { it.enabled = settings.getBoolean("tvCursor", true) }

        spoofJs = assets.open("salik/spoof.js").bufferedReader().use { it.readText() }
        diagJs = assets.open("salik/diag.js").bufferedReader().use { it.readText() }
        extensionBundle = ExtensionBridge.buildBundle(this)

        configureWebView()
        installScripts()

        if (savedInstanceState != null) {
            if (savedInstanceState.getBoolean("tvMode")) setTvMode(true)
            webView.restoreState(savedInstanceState)
        } else {
            val start = intent.getStringExtra(EXTRA_URL) ?: SalikConfig.START_URL
            updateMixedContent(Uri.parse(start))
            val tv = youTubeTvUrl(start)
            if (tv != null) { setTvMode(true); webView.loadUrl(tv) } else webView.loadUrl(start)
        }
        io.execute { runCatching { backend.library() } }
    }

    /**
     * web.stremio.com (https) has to reach the streaming server on the user's PC over plain http
     * (http://192.168.1.23:11470). Allowed only on Stremio pages and only when such a server is set.
     */
    private fun updateMixedContent(u: Uri) {
        val stremio = u.host?.let { it == "stremio.com" || it.endsWith(".stremio.com") } == true
        val mode = if (stremio && SalikConfig.stremioStreamingUrl(this) != null) WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            else WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        if (webView.settings.mixedContentMode != mode) webView.settings.mixedContentMode = mode
    }

    private fun isYouTube(u: Uri) = u.host?.let { it == "youtube.com" || it.endsWith(".youtube.com") } == true

    /** The youtube.com/tv address for [url] when YouTube should open as TV (signed in that way, or already /tv). */
    private fun youTubeTvUrl(url: String): String? {
        val u = Uri.parse(url)
        if (!isYouTube(u)) return null
        if (u.path?.startsWith("/tv") == true) return url
        if (!settings.getBoolean("youtubeTv", false)) return null
        val id = u.getQueryParameter("v") ?: Regex("/shorts/([\\w-]+)").find(u.path ?: "")?.groupValues?.get(1)
        return if (id != null) "https://www.youtube.com/tv#/watch?v=$id" else "https://www.youtube.com/tv#/"
    }

    /** YouTube's Google sign-in from the desktop site (blocked in WebViews) -> switch to YouTube TV and sign in by code. */
    private fun isYouTubeGoogleSignIn(u: Uri): Boolean =
        u.host == "accounts.google.com" &&
            (u.getQueryParameter("continue")?.contains("youtube.com") == true || u.getQueryParameter("service") == "youtube")

    private fun setTvMode(on: Boolean) {
        if (tvMode == on) return
        tvMode = on
        if (on) cursor?.hide()
        webView.settings.userAgentString = if (on) tvUa else desktopUa
        applyUaMetadata()
        SalikLog.d(TAG, "YouTube TV mode = $on")
    }

    private fun switchToYouTubeTv(from: Uri) {
        SalikLog.d(TAG, "Google sign-in blocked in WebView -> YouTube TV sign-in by code ($from)")
        settings.edit().putBoolean("youtubeTv", true).apply()
        setTvMode(true)
        webView.stopLoading()
        webView.loadUrl("https://www.youtube.com/tv#/")
        Toast.makeText(this, Lang.t(this,
            "سجّل الدخول من «يوتيوب للتلفزيون»: سيظهر رمز، أدخله في youtube.com/activate من هاتفك",
            "Sign in through YouTube for TV: enter the code shown at youtube.com/activate on your phone"), Toast.LENGTH_LONG).show()
    }

    private var signInHelp: AlertDialog? = null

    /** "Continue with Google" on any other platform: Google blocks it in WebViews, so say what to do instead of showing its error page. */
    private fun explainGoogleSignIn() {
        if (isFinishing || isDestroyed || signInHelp?.isShowing == true) return
        SalikLog.d(TAG, "Google sign-in blocked in WebView -> explained (page ${webView.url?.substringBefore('?')})")
        signInHelp = AlertDialog.Builder(this)
            .setTitle(Lang.t(this, "الدخول بحساب جوجل لا يعمل داخل التطبيقات", "Google sign-in doesn't work inside apps"))
            .setMessage(Lang.t(this,
                "لا تسمح جوجل بتسجيل الدخول من داخل التطبيقات مثل سالك. سجّل الدخول في هذه الصفحة بالبريد وكلمة المرور بدلًا منه.\n\n" +
                    "إن أنشأت حسابك بجوجل وليست له كلمة مرور: افتح موقع المنصة من متصفح هاتفك، واختر «نسيت كلمة المرور» بالبريد نفسه، وأنشئ كلمة مرور، ثم عُد واستخدمها هنا.",
                "Google doesn't allow signing in from inside apps like Salik. Sign in with your e-mail and password on this page instead.\n\n" +
                    "If you created the account with Google and it has no password: open the platform's site in your phone's browser, choose \"Forgot password\" with the same e-mail, set a password, then come back and use it here."))
            .setPositiveButton(Lang.t(this, "حسنًا", "OK"), null)
            .show()
    }

    private fun applyUaMetadata() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) return
        val brands = listOf("Chromium", "Google Chrome").map {
            UserAgentMetadata.BrandVersion.Builder()
                .setBrand(it).setMajorVersion(chromeMajor).setFullVersion(chromeFullVersion).build()
        }
        WebSettingsCompat.setUserAgentMetadata(
            webView.settings,
            UserAgentMetadata.Builder()
                .setBrandVersionList(brands)
                .setFullVersion(chromeFullVersion)
                .setPlatform(if (tvMode) "Linux" else "Windows")
                .setPlatformVersion(if (tvMode) "" else "15.0.0")
                .setArchitecture(if (tvMode) "arm" else "x86")
                .setBitness(64)
                .setModel("")
                .setMobile(false)
                .build()
        )
    }

    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            javaScriptCanOpenWindowsAutomatically = true
            loadWithOverviewMode = true
            useWideViewPort = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = desktopUa
            textZoom = 100
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
        }

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) applyUaMetadata()
        else SalikLog.w(TAG, "USER_AGENT_METADATA not supported: update Android System WebView")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme ?: return false
                if (scheme != "http" && scheme != "https") {
                    SalikLog.d(TAG, "Blocked non-web redirect: ${request.url}")
                    return true
                }
                if (!SalikConfig.cleartextAllowed(this@MainActivity, request.url)) {
                    SalikLog.w(TAG, "Blocked plain-http page: ${request.url.host}")
                    return true
                }
                if (request.isForMainFrame) {
                    if (isYouTubeGoogleSignIn(request.url)) { switchToYouTubeTv(request.url); return true }
                    if (SalikConfig.isGoogleSignIn(request.url.host, request.url.path)) {
                        // a helper page (Firebase "/__/auth/handler") may already have replaced the platform's page
                        if (view.url?.contains("/__/auth/") == true && view.canGoBack()) view.goBack()
                        explainGoogleSignIn()
                        return true
                    }
                    val url = request.url.toString()
                    val tv = youTubeTvUrl(url)
                    if (tv != null && tv != url) { setTvMode(true); view.loadUrl(tv); return true }
                    if (tvMode && !isYouTube(request.url) && request.url.host != "accounts.google.com") setTvMode(false)
                }
                return false
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): android.webkit.WebResourceResponse? {
                if (SalikConfig.cleartextAllowed(this@MainActivity, request.url)) return null
                SalikLog.w(TAG, "Blocked plain-http request: ${request.url.host}")
                return android.webkit.WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), java.io.ByteArrayInputStream(ByteArray(0)))
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                SalikLog.d(TAG, "Page started: $url")
                updateMixedContent(Uri.parse(url))
                if (isYouTubeGoogleSignIn(Uri.parse(url))) { switchToYouTubeTv(Uri.parse(url)); return }
                if (Uri.parse(url).let { SalikConfig.isGoogleSignIn(it.host, it.path) }) { // opened by script or POST: shouldOverrideUrlLoading isn't asked
                    view.stopLoading()
                    if (view.canGoBack()) view.goBack()
                    explainGoogleSignIn()
                    return
                }
                if (!documentStartSupported) {
                    view.evaluateJavascript(spoofJs, null)
                    view.evaluateJavascript(diagJs, null)
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                SalikLog.e(TAG, "RENDERER GONE: didCrash=${detail.didCrash()} priority=${detail.rendererPriorityAtExit()} " +
                    "(didCrash=false means Android killed it for memory)")
                logMemory("at renderer death")
                if (view !== webView) return true
                webViewDead = true
                Toast.makeText(this@MainActivity, Lang.t(this@MainActivity, "توقفت الصفحة، تجري إعادة تحميلها…", "The page stopped, reloading…"), Toast.LENGTH_LONG).show()
                root.removeView(view)
                view.destroy()
                recreate()
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (!documentStartSupported && bridge != null) view.evaluateJavascript(extensionBundle, null)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val granted = request.resources.filter { it == PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID }
                SalikLog.d(TAG, "Permission request ${request.origin}: ${request.resources.joinToString()} -> granted ${granted.joinToString()}")
                if (granted.isNotEmpty()) request.grant(granted.toTypedArray()) else request.deny()
            }

            override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                SalikLog.d(TAG, "JS: ${msg.message()}")
                return true
            }

            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                if (customView != null) { callback.onCustomViewHidden(); return }
                customView = view
                cursor?.hide()
                customViewCallback = callback
                root.addView(view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
                webView.visibility = View.GONE
            }

            override fun onHideCustomView() = exitFullscreen()
        }
    }

    private val settings by lazy { getSharedPreferences("salik_settings", MODE_PRIVATE) }
    private val engineEnabled get() = settings.getBoolean("engineEnabled", true)

    private fun logEnvironment() {
        val wv = WebViewCompat.getCurrentWebViewPackage(this)
        SalikLog.d(TAG, "App ${packageManager.getPackageInfo(packageName, 0).versionName} | " +
            "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL} | Android ${android.os.Build.VERSION.RELEASE} " +
            "(API ${android.os.Build.VERSION.SDK_INT}) | WebView ${wv?.packageName} ${wv?.versionName} | engine=$engineEnabled")
    }

    private fun installScripts() {
        logEnvironment()
        documentStartSupported = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        if (documentStartSupported) {
            WebViewCompat.addDocumentStartJavaScript(webView, diagJs, setOf("*"))
        }
        if (!engineEnabled) {
            SalikLog.w(TAG, "Filtering engine DISABLED by user (diagnostic mode)")
            Toast.makeText(this, Lang.t(this, "وضع الاختبار: الفلترة متوقفة", "Test mode: filtering is off"), Toast.LENGTH_SHORT).show()
            if (documentStartSupported) WebViewCompat.addDocumentStartJavaScript(webView, spoofJs, setOf("*"))
            return
        }
        val forcedLibraryKey = intent.getStringExtra(EXTRA_LIBRARY_KEY)?.trim().orEmpty().ifEmpty { null }
        val bridgeOrigins = if (forcedLibraryKey != null) SalikConfig.ANY_SITE_ORIGINS else SalikConfig.engineOrigins(this)
        if (ExtensionBridge.isSupported()) {
            bridge = ExtensionBridge(this, backend, forcedLibraryKey).also { it.attach(webView, bridgeOrigins) }
        } else {
            SalikLog.e(TAG, "WEB_MESSAGE_LISTENER not supported: filtering disabled")
            Toast.makeText(this, Lang.t(this, "حدّث Android System WebView لتعمل الفلترة", "Update Android System WebView to enable filtering"), Toast.LENGTH_LONG).show()
        }

        if (documentStartSupported) {
            WebViewCompat.addDocumentStartJavaScript(webView, spoofJs, setOf("*"))
            if (bridge != null) {
                SalikConfig.stremioStreamingUrl(this)?.let { url ->
                    val q = org.json.JSONObject.quote(url)
                    val js = """(function(){var U=$q;try{var p=JSON.parse(localStorage.getItem("profile")||"null");
                        if(p&&p.settings&&p.settings.streamingServerUrl!==U){p.settings.streamingServerUrl=U;localStorage.setItem("profile",JSON.stringify(p));}
                        var s=JSON.parse(localStorage.getItem("streaming_server_urls")||"null");
                        if(s&&s.items&&!s.items[U]){s.items[U]=new Date().toISOString();localStorage.setItem("streaming_server_urls",JSON.stringify(s));}
                        }catch(e){}})();"""
                    WebViewCompat.addDocumentStartJavaScript(webView, js, setOf("https://web.stremio.com"))
                    SalikLog.d(TAG, "Stremio streaming server: $url")
                }
                SalikConfig.stremioServerOrigin(this)?.let { origin ->
                    WebViewCompat.addDocumentStartJavaScript(webView, "window.__SALIK_STREMIO_ORIGIN=${org.json.JSONObject.quote(origin)};", setOf(origin))
                    SalikLog.d(TAG, "Stremio server: $origin")
                }
                WebViewCompat.addDocumentStartJavaScript(webView, extensionBundle, bridgeOrigins)
                installGenderBlur()
            }
        } else {
            SalikLog.w(TAG, "DOCUMENT_START_SCRIPT not supported: falling back to onPageStarted/onPageFinished")
        }
    }

    /** Experimental "hide women / hide men": YouTube, Dailymotion & Stremio only (their video can be read; DRM video can't). */
    private fun installGenderBlur() {
        val female = settings.getBoolean("hideFemale", false)
        val male = settings.getBoolean("hideMale", false)
        val nsfw = settings.getBoolean("hideNsfw", false)
        if (!female && !male && !nsfw) return
        val b = bridge ?: return
        genderDetector = GenderDetector(this, root, faces = female || male, nsfw = nsfw).also { b.genderDetector = it }
        val cfg = org.json.JSONObject().put("female", female).put("male", male).put("nsfw", nsfw).put("ar", !Lang.isEnglish(this))
        val js = "window.__SALIK_GENDER=$cfg;\n" + assets.open("salik/genderblur.js").bufferedReader().use { it.readText() }
        WebViewCompat.addDocumentStartJavaScript(webView, js, SalikConfig.GENDER_BLUR_ORIGINS + listOfNotNull(SalikConfig.stremioServerOrigin(this)?.takeIf { it.startsWith("https://") }))
        SalikLog.d(TAG, "Experimental auto blur on: female=$female male=$male nsfw=$nsfw")
    }

    private fun exitFullscreen() {
        customView?.let { root.removeView(it) }
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        webView.visibility = View.VISIBLE
    }

    private fun showMenu() {
        val t = { ar: String, en: String -> Lang.t(this, ar, en) }
        val c = cursor
        val items = listOfNotNull(
            t("العودة إلى الرئيسية", "Back to home"),
            t("مزامنة توقيت الفلاتر", "Sync the filter timings"),
            t("إرسال سجل التشخيص", "Send diagnostic log"),
            if (engineEnabled) t("إيقاف محرك الفلترة مؤقتًا", "Turn off the filtering engine") else t("تشغيل محرك الفلترة", "Turn on the filtering engine"),
            t("إغلاق التطبيق", "Exit app"),
            c?.let { if (it.enabled) t("إخفاء مؤشر الماوس", "Hide the mouse pointer") else t("إظهار مؤشر الماوس", "Show the mouse pointer") }
        ).toTypedArray<CharSequence>()
        AlertDialog.Builder(this)
            .setTitle("Salik")
            .setItems(items) { _, which ->
                when (which) {
                    0 -> finish()
                    1 -> showSyncDialog()
                    2 -> shareDiagnosticLog(this)
                    3 -> {
                        settings.edit().putBoolean("engineEnabled", !engineEnabled).commit()
                        recreate()
                    }
                    4 -> finishAffinity()
                    5 -> if (c != null) {
                        c.enabled = !c.enabled
                        settings.edit().putBoolean("tvCursor", c.enabled).apply()
                    }
                }
            }
            .setNegativeButton(t("رجوع", "Back"), null)
            .show()
    }

    /** TV remote: arrows/OK drive the mouse pointer on websites (not in fullscreen video or YouTube TV, which use the D-pad). */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val c = cursor
        if (c != null && customView == null && !tvMode && c.handle(event)) return true
        return super.dispatchKeyEvent(event)
    }

    /**
     * Sync with the release the timings were made on, as a native list (easy with a TV remote).
     * The engine (isolated.script.js) publishes what it knows in chrome.storage.local "salikSyncState"
     * and takes the commands as a SALIK_SYNC_CMD runtime message.
     */
    private fun showSyncDialog() {
        val t = { ar: String, en: String -> Lang.t(this, ar, en) }
        val en = Lang.isEnglish(this)
        val b = bridge
        val st = b?.readLocal("salikSyncState") as? org.json.JSONObject
        if (b == null || st == null) {
            AlertDialog.Builder(this).setTitle(t("مزامنة سالك", "Salik sync"))
                .setMessage(t("شغّل فيلمًا له توقيتات في سالك أولًا، ثم افتح المزامنة.", "Play a title that has Salik timings first, then open sync."))
                .setPositiveButton(t("حسنًا", "OK"), null).show()
            return
        }
        val send = { act: String, value: String? ->
            b.broadcastRuntime(org.json.JSONObject().put("type", "SALIK_SYNC_CMD").put("act", act).put("value", value ?: org.json.JSONObject.NULL))
        }
        val releases = st.optJSONArray("releases") ?: org.json.JSONArray()
        fun relName(key: String?): String {
            for (i in 0 until releases.length()) {
                val r = releases.getJSONObject(i)
                if (r.optString("key") == key) return r.optString(if (en) "en" else "ar")
            }
            return key ?: ""
        }
        val chosen = st.optString("release").takeIf { it.isNotEmpty() && it != "null" }
        val auto = st.optString("autoRelease").takeIf { it.isNotEmpty() && it != "null" }
        val ref = st.optJSONObject("reference")
        val offset = st.opt("offset").let { if (it is Number) it.toDouble() else null }
        fun clock(sec: Double): String {
            val s = sec.toLong().coerceAtLeast(0); val h = s / 3600; val m = (s % 3600) / 60; val r = s % 60
            return if (h > 0) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
        }
        val actions = mutableListOf<Pair<String, () -> Unit>>()
        actions += t("نسخة الفيلم: ", "Your copy: ") + (chosen?.let { relName(it) } ?: auto?.let { t("تلقائي — ", "auto — ") + relName(it) } ?: t("زي نسخة التوقيتات", "same as the timings")) to { showReleaseDialog(releases, chosen, send) }
        if (ref != null) actions += t("هنا = ", "Here = ") + ref.optString("desc").take(60) + " (" + clock(ref.optDouble("time")) + ")" to { send("here", null) }
        actions += t("الفلاتر أبكر ½ ث", "Filters ½ s earlier") to { send("earlier", null) }
        actions += t("الفلاتر أبطأ ½ ث", "Filters ½ s later") to { send("later", null) }
        if (offset != null || chosen != null) actions += t("إلغاء المزامنة", "Reset sync") to { send("reset", null) }
        val msg = t("التوقيتات معمولة على: ", "Timings made on: ") + relName(st.optString("timingsRelease")) +
            (offset?.let { t("\nالإزاحة الحالية: ", "\nCurrent offset: ") + it + t(" ث", " s") } ?: "") +
            (ref?.let { t("\nلـ «هنا»: وقّف الفيلم على اللقطة دي الأول.", "\nFor \"Here\": pause the film on that moment first.") } ?: "")
        AlertDialog.Builder(this)
            .setTitle(t("مزامنة سالك", "Salik sync") + " — " + msg)
            .setItems(actions.map { it.first }.toTypedArray()) { _, which -> actions[which].second() }
            .setNegativeButton(t("رجوع", "Back"), null)
            .show()
    }

    private fun showReleaseDialog(releases: org.json.JSONArray, chosen: String?, send: (String, String?) -> Unit) {
        val t = { ar: String, en: String -> Lang.t(this, ar, en) }
        val en = Lang.isEnglish(this)
        val keys = listOf<String?>(null) + (0 until releases.length()).map { releases.getJSONObject(it).optString("key") }
        val names = listOf(t("تلقائي / زي نسخة التوقيتات", "Auto / same as the timings")) +
            (0 until releases.length()).map { releases.getJSONObject(it).optString(if (en) "en" else "ar") }
        AlertDialog.Builder(this)
            .setTitle(t("نسخة الفيلم اللي بتتفرج عليها", "The copy you are watching"))
            .setSingleChoiceItems(names.toTypedArray(), keys.indexOf(chosen).coerceAtLeast(0)) { d, which ->
                send("release", keys[which]); d.dismiss()
            }
            .setNegativeButton(t("رجوع", "Back"), null)
            .show()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        when (keyCode) {
            KeyEvent.KEYCODE_BACK -> when {
                customView != null -> { exitFullscreen(); return true }
                webView.canGoBack() -> { webView.goBack(); return true }
                else -> { finish(); return true }
            }
            KeyEvent.KEYCODE_MENU -> { showMenu(); return true }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::webView.isInitialized && !webViewDead) webView.saveState(outState)
        outState.putBoolean("tvMode", tvMode)
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized && !webViewDead) webView.onResume()
    }

    override fun onPause() {
        if (::webView.isInitialized && !webViewDead) webView.onPause()
        super.onPause()
    }

    private val memHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val memTick = object : Runnable {
        override fun run() { logMemory("periodic"); memHandler.postDelayed(this, 20_000) }
    }

    private fun logMemory(label: String) {
        val am = getSystemService(ACTIVITY_SERVICE) as android.app.ActivityManager
        val mi = android.app.ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val rt = Runtime.getRuntime()
        SalikLog.d(TAG, "MEM $label: deviceAvail=${mi.availMem / 1048576}MB/${mi.totalMem / 1048576}MB " +
            "low=${mi.lowMemory} appHeap=${(rt.totalMemory() - rt.freeMemory()) / 1048576}MB")
    }

    override fun onStart() { super.onStart(); memHandler.post(memTick) }
    override fun onStop() { memHandler.removeCallbacks(memTick); super.onStop() }

    override fun onDestroy() {
        signInHelp?.dismiss()
        genderDetector?.destroy()
        io.shutdownNow()
        if (::webView.isInitialized && !webViewDead) webView.destroy()
        super.onDestroy()
    }
}
