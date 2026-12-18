# Salik: Filter Any Web URL (Custom Link Support)

Date: 2026-12-17
Branch target: `feat/dub-audio-lang` (or new branch off it)

## Intent & Why
Users often watch movies or episodes on arbitrary web streaming pages (for example `https://ghostflix.st/play?id=539681&type=movie`) whose domains are not in Salik's fixed platform list and whose players are frequently embedded inside cross-origin `<iframe>` elements. Today, Salik's engine only injects on whitelisted platforms (`manifest.json`, `PLATFORM_HOSTS`) and only matches items via `platforms[platform].id`, while `local-player.js` only accepts direct media URLs (`.mp4`, `.m3u8`, `.m3u`).

This feature lets a user open or activate Salik's full filtering engine (mute, skip, blur, subtitle censoring, and the existing sync offset UI) on **any** web URL for any title in Salik's library, regardless of the site domain, platform name, or video filename.

## Goals
1. **Universal custom-link playback in Windows & Android apps** (shared UI in `android/app/src/main/assets/ui/app.js` synced to `windows/assets/ui/app.js`):
   - Allow opening any `http(s)://` web page URL linked to a chosen title from:
     - The title/episode details page ("Watch on any web link" / "شاهد من أي رابط ويب").
     - The "File or link" (`local-player.js`) screen when the user pastes a web page URL instead of a direct `.mp4`/`.m3u8`/`.m3u` media link.
   - Auto-suggest a matching library title when the URL contains a recognizable ID (IMDb `tt\d{7,9}` or `tmdbId` if present in library), with manual title selection always available.
2. **Universal "Activate on this tab" in Chrome Extension** (`app/popup-app.js`, `Background.js`):
   - From any open browser tab, the user opens Salik's popup, selects any title from the library (with auto-suggestion if URL has an ID), and clicks "Activate filters on this page".
   - Uses existing `activeTab` + `scripting` permissions (`chrome.scripting.executeScript` with `allFrames: true`) so **no `<all_urls>` permission** is added to `manifest.json`.
   - Allows switching the selected title or turning off filtering on that tab from the popup.
3. **Cross-origin iframe support across all 3 platforms**:
   - **Chrome Extension**: `Background.js` maps `tabId -> libraryKey` (persisted in `chrome.storage.session`). Every frame (including cross-origin player iframes) in that tab has the same `sender.tab.id`, so `FETCH_FILTERS_BACKGROUND` automatically returns the forced title's filters to the video frame.
   - **Windows Electron (`windows/main.js`)**: `openPlatform(url, label, libraryKey)` registers `win.webContents.id -> libraryKey`. For custom windows, `salik:bundle` injects `engineBundle()` into every frame regardless of `PLATFORM_HOSTS`, and `salik:native` (`FETCH_FILTERS_BACKGROUND`) resolves the forced `libraryKey` for that window.
   - **Android / TV (`HomeActivity.kt`, `MainActivity.kt`, `ExtensionBridge.kt`)**: `openUrlForTitle(url, label, libraryKey)` passes `libraryKey` to `MainActivity` -> `ExtensionBridge`. `WebViewCompat.addDocumentStartJavaScript(..., setOf("*"))` already injects into all frames; `FETCH_FILTERS_BACKGROUND` resolves `forcedLibraryKey` directly.
4. **Shared Engine (`isolated.script.js`, `main.script.js`, `subtitles.script.js`)**:
   - Add idempotent load guards (`__salikIsolatedLoaded`, `__salikMainLoaded`, `__salikSubtitlesLoaded`) so dynamic injection never duplicates loops or listeners.
   - Allow `isolated.script.js` to query `FETCH_FILTERS_BACKGROUND` with a sentinel `movieId: "__custom__"` on `"general"` pages (once per URL, plus on explicit `NAZAFA_FORCE_LIBRARY_KEY` message) so forced titles load immediately even when `getMovieId()` returns `null`.
   - Reuse the existing `nazafaSyncUi` (offset +/- 0.5s, release speed selector) on `"general"` platform.

## Non-Goals & Constraints
- Do not add `<all_urls>` to `manifest.json` (preserves Chrome Web Store compliance).
- Do not alter matching behavior for existing supported platforms (Netflix, Disney+, Shahid, Stremio, YouTube, etc.).
- No emojis anywhere in code, UI labels, docs, or commit messages.
- Sync shared files across root, `android/app/src/main/assets/`, and `windows/assets/` using the repo's existing sync/copy scripts and verify with unit tests + live Chromium/Electron QA.

## Approaches Considered
1. **Approach 1 (Selected): Bind title + inject across Extension, Windows, and Android** — Works on any web page including cross-origin iframes, Store-safe (`activeTab`), and consistent across all Salik apps.
2. **Approach 2: Chrome Extension only** — Faster, but leaves Windows and Android apps without the feature.
3. **Approach 3: TMDB ID matching in `library.json` only** — Insufficient alone because many sites do not expose TMDB IDs in URLs and unknown domains are not injected at all without Approach 1.

## Release & Auto-Update Note
Salik's auto-updater (`app-status.json`) downloads signed release binaries from GitHub Releases (`vX.Y.Z` for Android/TV, `windows-vX.Y.Z` for Windows; Chrome updates via Chrome Web Store). Therefore, delivering an automatic update to all users requires publishing a GitHub Release with the built assets and updating `app-status.json` on `main`. After full verification, we will prepare the version bump, build checks, and exact release/signing steps for Ahmed to publish.
