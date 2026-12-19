/*
 * Google refuses sign-in inside embedded browsers (Electron, Android WebView): "This browser or app may not be secure".
 * Salik doesn't try to look like another browser there. Instead:
 *  - YouTube  -> YouTube for TV, which signs in with a code typed on the phone (youtube.com/activate)
 *  - the rest -> a message that explains how to sign in with e-mail + password
 * Same rules as SalikConfig.isGoogleSignIn / MainActivity.kt.
 */
const SIGN_IN_PATH = /^\/(o\/oauth2|signin|v\d+\/signin|ServiceLogin|AccountChooser|InteractiveLogin|gsi\/select)(\/|$)/i;
const TV_UA = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.0 TV Safari/537.36";

const parse = (u) => { try { return new URL(u); } catch (_) { return null; } };
const isYouTube = (u) => { const p = parse(u); return !!p && (p.hostname === "youtube.com" || p.hostname.endsWith(".youtube.com")); };
function isGoogleSignIn(u) {
    const p = parse(u);
    return !!p && p.hostname === "accounts.google.com" && SIGN_IN_PATH.test(p.pathname);
}
function isYouTubeSignIn(u) {
    if (!isGoogleSignIn(u)) return false;
    const q = parse(u).searchParams;
    return q.get("service") === "youtube" || isYouTube(q.get("continue") || "");
}
/** The youtube.com/tv address of a YouTube link (same video when there is one); null for other sites. */
function youTubeTvUrl(u) {
    if (!isYouTube(u)) return null;
    const p = parse(u);
    if (/^\/tv(\/|$)/.test(p.pathname)) return u;
    const id = p.searchParams.get("v") || (p.pathname.match(/^\/shorts\/([\w-]+)/) || [])[1];
    return id ? "https://www.youtube.com/tv#/watch?v=" + id : "https://www.youtube.com/tv#/";
}
function helpText(en) {
    return en ? {
        title: "Google sign-in doesn't work inside apps",
        message: "Google doesn't allow signing in from inside apps like Salik. Sign in with your e-mail and password on this page instead.\n\n" +
            "If you created the account with Google and it has no password: open the platform's site in your normal browser, choose \"Forgot password\" with the same e-mail, set a password, then come back and use it here.",
        ok: "OK", browser: "Open the site in my browser"
    } : {
        title: "الدخول بحساب جوجل لا يعمل داخل التطبيقات",
        message: "لا تسمح جوجل بتسجيل الدخول من داخل التطبيقات مثل سالك. سجّل الدخول في هذه الصفحة بالبريد وكلمة المرور بدلًا منه.\n\n" +
            "إن أنشأت حسابك بجوجل وليست له كلمة مرور: افتح موقع المنصة في متصفحك المعتاد، واختر «نسيت كلمة المرور» بالبريد نفسه، وأنشئ كلمة مرور، ثم عُد واستخدمها هنا.",
        ok: "حسنًا", browser: "افتح الموقع في المتصفح"
    };
}
module.exports = { TV_UA, isYouTube, isGoogleSignIn, isYouTubeSignIn, youTubeTvUrl, helpText };
