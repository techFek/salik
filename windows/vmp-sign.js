/*
 * Netflix, Disney+, Shahid… only play in a VMP-signed app (Widevine "Verified Media Path").
 * electron-builder runs this after the exe got its icon/name (afterSign), so the VMP signature stays valid. It needs a free castLabs EVS account:
 *   pip install --upgrade castlabs-evs   then   python -m castlabs_evs.account signup   (once)
 * In GitHub Actions add the secrets EVS_ACCOUNT_NAME and EVS_PASSWD. Without them the app still builds,
 * but DRM platforms may refuse to play (YouTube, Dailymotion and local files work anyway).
 */
const { execFileSync } = require("child_process");
exports.default = async function (context) {
    if (!process.env.EVS_ACCOUNT_NAME || !process.env.EVS_PASSWD) {
        console.warn("VMP signing skipped (no EVS_ACCOUNT_NAME / EVS_PASSWD)");
        return;
    }
    const py = process.platform === "win32" ? "python" : "python3";
    execFileSync(py, ["-m", "castlabs_evs.account", "reauth", "-A", process.env.EVS_ACCOUNT_NAME, "-P", process.env.EVS_PASSWD], { stdio: "inherit" });
    execFileSync(py, ["-m", "castlabs_evs.vmp", "sign-pkg", context.appOutDir], { stdio: "inherit" });
};
