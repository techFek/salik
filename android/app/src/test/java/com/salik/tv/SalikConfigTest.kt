package com.salik.tv

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SalikConfigTest {
    @Test fun httpIsOffByDefault() {
        assertFalse(SalikConfig.cleartextAllowed(null, "http", "192.168.1.23"))
        assertFalse(SalikConfig.cleartextAllowed("", "http", "example.com"))
        assertTrue(SalikConfig.cleartextAllowed(null, "https", "example.com"))
    }

    @Test fun httpOnlyForTheUsersOwnLanServer() {
        val s = "192.168.1.23:11470"
        assertTrue(SalikConfig.cleartextAllowed(s, "http", "192.168.1.23"))
        assertFalse(SalikConfig.cleartextAllowed(s, "http", "192.168.1.24"))
        assertFalse(SalikConfig.cleartextAllowed(s, "http", "example.com"))
        assertFalse(SalikConfig.cleartextAllowed("8.8.8.8:11470", "http", "8.8.8.8"))
    }

    @Test fun parsesServerSetting() {
        assertTrue(SalikConfig.parseServer("http://10.0.0.5:8080")?.host == "10.0.0.5")
        assertTrue(SalikConfig.parseServer("  ") == null)
    }

    /** WebView's rule parser: "*", or scheme://host where a wildcard is only a leading label (a bare star after the scheme crashes). */
    @Test fun originRulesAreAcceptedByWebView() {
        val ok = Regex("""\*|https://(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?""")
        for (r in SalikConfig.ANY_SITE_ORIGINS + SalikConfig.PLATFORM_ORIGINS.filter { it.startsWith("https://") } + SalikConfig.GENDER_BLUR_ORIGINS)
            assertTrue(r, ok.matches(r))
        assertFalse(ok.matches("https://*"))
    }

    @Test fun googleSignInPages() {
        for (p in listOf("/o/oauth2/v2/auth", "/o/oauth2/auth", "/signin/v2/identifier", "/v3/signin/identifier", "/ServiceLogin", "/AccountChooser", "/gsi/select"))
            assertTrue(p, SalikConfig.isGoogleSignIn("accounts.google.com", p))
        assertFalse(SalikConfig.isGoogleSignIn("accounts.google.com", "/Logout"))
        assertFalse(SalikConfig.isGoogleSignIn("accounts.google.com", "/gsi/button"))
        assertFalse(SalikConfig.isGoogleSignIn("accounts.google.com.evil.com", "/ServiceLogin"))
        assertFalse(SalikConfig.isGoogleSignIn("shahid.mbc.net", "/signin"))
        assertFalse(SalikConfig.isGoogleSignIn(null, null))
    }
}
