/*
 * Salik filter core: the one copy of the category schema and scene-matching rules.
 * Loaded by the catalog UI (ui/ext-app/services.js), by the engine in the ISOLATED world
 * (isolated.script.js) and in the MAIN world (main.script.js), and by the Node tests.
 * Plain script, no imports: it publishes globalThis.SalikFilterCore (and module.exports under Node).
 */
(function (root) {
    "use strict";
    if (root && root.SalikFilterCore) {
        if (typeof module === "object" && module && module.exports) module.exports = root.SalikFilterCore;
        return;
    }

    const SCHEMA = {
        nudity: {
            label: "المشاهد الحساسة",
            icon: "🔞",
            unitLabel: "مشهد",
            verb: "حجب",
            noneLabel: "لا يوجد مشاهد",
            subcategories: [
                { key: "kissing", label: "قبلات ومشاهد رومانسية", keywords: ["يقبل", "تقبل", "تقبيل", "قبلة", "القبل", "بوس", "حضن", "تحضن", "عناق", "تعانق", "kiss"] },
                { key: "relations", label: "علاقات جنسية وزنا", keywords: ["زنا", "يزنون", "اباحي", "اباحية", "علاقة حميمية", "حميمية", "فتاة الليل", "يتضاجعان", "affair", "intimate"] },
                { key: "lgbtq", label: "LGBTQ", keywords: ["تشبه الرجال بالنساء", "رجل يلبس النقاب", "لبس رجل للنقاب", "رجل يلبس فستان", "متنكر كامرأة", "متنكر كمربية", "يرتدي ملابس نساء", "شاذ", "لوطي", "متحول جنسيا", "ظهور علم المثليين", "علم المثليين", "lgbtq"] },
                { key: "exposure", label: "عري وإيحاءات جنسية", keywords: ["عري", "عاري", "عارية", "عراة", "تعري", "يخلع", "خالع", "ملط", "تغري", "يغري", "اغراء", "إغراء", "ايحاء", "إيحاء", "ايحائي", "ايحائية", "إيحائي", "إيحائية", "اشارة جنسية", "إشارة جنسية", "تعليق جنسي", "تعليق عري", "نكتة اباحية", "تحرش", "متحرش", "مغازلة", "يغازل", "رقص اغرائي", "الراقصة", "وضع مخل", "ديسكو", "نساء يرقصن", "sexy", "naked", "nudity", "boobs"] },
                { key: "attire", label: "ملابس كاشفة وتلميحات", keywords: ["مكشوف", "مكشوفة", "تكشف", "ظاهرة", "ظاهر", "بارزة", "بارز", "بكيني", "ملابس", "مؤخرة", "مؤخرته", "مؤخرتها", "مؤخرتهم", "مؤخرات", "مؤخراتهم", "عورة", "عورته", "عورتها", "عورات", "مفاتن", "لبس مثير", "لبس كاشف", "يبرز", "فستان كاشف", "دمية تلبس حمالة صدر", "ظهور اسفل ظهر", "revealing", "panties"] }
            ]
        },
        violence: {
            label: "لقطات عنيفة أو مقززة",
            icon: "🩸",
            unitLabel: "مشهد",
            verb: "حجب",
            noneLabel: "لا يوجد مشاهد",
            subcategories: [
                { key: "weapons", label: "أسلحة وقتل", keywords: ["سلاح", "سيف", "سكين", "خنجر", "قتل", "مقتول", "مقتولة", "طلقة", "رصاصة", "قطع رأس", "شنق", "مشنوق", "مشنوقة", "ميت", "حرق", "حترق", "احتراق", "انفجار", "غرق", "جثة", "حرب عنيفة", "رقاب اشخاص", "gun", "weapon", "kill", "murder", "uzi"] },
                { key: "abuse", label: "إيذاء جسدي", keywords: ["ضرب", "صفع", "طعن", "تعذيب", "خنق", "ذبح", "جلد", "سحل", "إخصاء", "اجهاض", "كسر ذراع", "دهس", "مضاربة", "abuse", "torture", "beating"] },
                { key: "disturbing", label: "مشاهد مقززة", keywords: ["قيء", "تقيأ", "تكرع", "بصق", "تجشأ", "تغوط", "ضرطة", "ضراط", "يضرط", "غازات", "مقزز", "مقرف", "مقرفة", "فضلات", "مشوه", "مشوهة", "مفقوعة", "تبول", "يخرج من بطن", "نصف بشري", "disturbing", "vomit", "gross", "poop", "pee"] },
                { key: "gore", label: "عنف مفرط ودماء", keywords: ["دماء", "دم يخرج", "الدم", "دامي", "مضرج", "جرح", "أشلاء", "نزيف", "ينزف", "gore", "blood"] }
            ]
        },
        language: {
            label: "الألفاظ الخارجة",
            icon: "🤬",
            unitLabel: "لفظ",
            verb: "كتم",
            noneLabel: "لا يوجد ألفاظ",
            subcategories: [
                { key: "blasphemy", label: "إساءة للمقدسات", keywords: ["مقدس", "الإله", "إله", "الاله", "تهكم عن الله", "تهكم عن الاله", "استهزاء بالدين", "سخرية من الدين", "تلبس النقاب وتسرق", "hell", "goddamn", "jesus", "christ", "lord"] },
                { key: "impiety", label: "سوء أدب مع الله", keywords: ["والنبي", "وحياة", "وحيات", "وحياه", "والنعمة", "وشرف", "ورحمة", "بالذمة", "بذمتك", "بزمتك", "وديني", "روح امك", "نهار اسود", "الحلف بغير الله", "دعاء لغير الله", "بشرفي", "وشرفي", "ليه يارب مخلقتنيش ولد", "البقية في حياتك", "يا لهوي", "احيه", "شيء الله لا يستطيع فعله"] },
                { key: "curses", label: "شتائم", keywords: ["بن الجزمة", "ابن الحرام", "كلب", "كلاب", "بقف", "نطع", "يا نهار اسود", "يانهار اسود", "نهارك اسود", "يا نهار ابوك اسود", "يا نهار ازرق", "يا نهار اسود ومنيل", "يا نهارك اسود ومنيل", "الزفت", "زفت", "يخرب بيتك", "يخربيت امك", "يا روح امك", "يلعن", "شتائم", "screw", "screwing", "screwed", "bastard", "motherfucker", "motherfucher", "bitch", "fu*kinm"] },
                { key: "profanity", label: "ألفاظ بذيئة", keywords: ["بذيء", "fuck", "fucking", "fuckin", "shit", "bullshit", "ass", "asshole", "dick", "prick", "crap", "damn", "bloody", "pissed", "piss", "butt", "bollocks", "arse", "كلمة قبيحة", "نكتة قبيحة", "أفعال قبيحة"] },
                { key: "insults", label: "إهانات بسيطة", keywords: ["غبي", "جزمة", "عبيط", "زبالة", "متخلف", "حيوان", "واطي", "واطية", "العويل", "عويل", "حمار", "الحمير", "وسخ", "الوسخة", "وساخة", "حقير", "قذر", "قذرة", "هبل", "اهبل", "نجس", "جاموسة", "ابن المجنونة", "ابن الصرمة", "ابن الشمامة", "معفن", "معفنة", "المعفن", "يا سافلة", "احمق", "لطخ", "creep", "stupid", "idiot", "idiots", "dumb", "dope", "fool", "fools", "moron", "loser", "jerk", "pathetic", "freak", "lame", "bugger", "dummy", "ugly", "scum", "scumbag", "lowlife", "nitwit", "dummies", "douche", "douchebag", "imbecile"] },
                { key: "sexual", label: "ألفاظ جنسية", keywords: ["hot", "sex", "sexy", "naked", "horny", "pedo", "penis", "pussy", "cock", "cocksucker", "scrotum", "suck", "sucked", "sucking", "hump", "shag", "whore", "slut", "playboy", "porn", "nude", "hook up", "sleeping with", "sleep with", "prostitution", "المزة", "مزة", "مزز", "فاجرة", "الفاجرة", "فاجره", "الفاجره"] },
                { key: "substanceTalk", label: "ألفاظ تعاطي", keywords: [] }
            ]
        },
        substance: {
            label: "مفاسد",
            icon: "🚬",
            unitLabel: "مشهد",
            verb: "حجب",
            noneLabel: "لا يوجد مشاهد",
            subcategories: [
                { key: "smoking", label: "تدخين", keywords: ["سيجارة", "سجائر", "سجارة", "سيجار", "سيغار", "تدخين", "دخن", "شيشة", "أرجيلة", "الأرجيلة", "الغليون", "cigarette", "smoking", "cigarates"] },
                { key: "alcohol", label: "كحول وخمور", keywords: ["خمر", "خمور", "كحول", "بيرة", "بيره", "جعة", "سكران", "مخمور", "يترنح", "شامبانيا", "غيبسون", "مارغاريت", "مارجاريت", "تكيلا", "wine", "beer", "alcohol", "drunk", "rum", "whiskey", "vodka", "gin", "tequila"] },
                { key: "drugs", label: "مخدرات", keywords: ["مخدرات", "مخدر", "حشيش", "ترامادول", "كوكايين", "هروين", "استروكس", "بانجو", "بودرة", "حبوب", "حبة", "جوينت", "بودرجي", "drugs", "narcotic", "pcp", "weed", "joint", "cocaine", "pot", "crack"] },
                { key: "gambling", label: "قمار ومراهنات", keywords: ["قمار", "مقامرة", "يراهن", "مراهنة", "gambling"] }
            ]
        }
    };

    const GROUP_KEYS = Object.keys(SCHEMA);
    const OTHER_SUBKEY = "other";

    const CATEGORY_ALIASES = [
        { group: "nudity", words: ["nudity", "nude", "sex", "sexual"] },
        { group: "violence", words: ["violence", "violent", "blood", "gore"] },
        { group: "language", words: ["language", "profanity", "swearing"] },
        { group: "substance", words: ["substance", "drug", "drugs", "alcohol", "smoking", "tobacco"] }
    ];

    const loggedUnknown = new Set();
    function logUnknownCategory(raw) {
        const key = String(raw);
        if (loggedUnknown.has(key)) return;
        loggedUnknown.add(key);
        try { console.warn("[Salik] Unknown filter category, scene not assigned to any group:", JSON.stringify(raw)); } catch (e) {}
    }

    function normalizeToGroupKey(rawCategory) {
        const cat = String(rawCategory == null ? "" : rawCategory).trim().toLowerCase();
        if (!cat) { logUnknownCategory(rawCategory); return null; }
        if (SCHEMA[cat]) return cat;
        const tokens = cat.split(/[^a-z]+/).filter(Boolean);
        for (const { group, words } of CATEGORY_ALIASES) {
            if (tokens.some((t) => words.indexOf(t) !== -1)) return group;
        }
        logUnknownCategory(rawCategory);
        return null;
    }

    function groupsOf(filterItem) {
        if (!filterItem) return [];
        const out = [];
        String(filterItem.category == null ? "" : filterItem.category).split(/[,،]/).forEach((part) => {
            const g = normalizeToGroupKey(part);
            if (g && out.indexOf(g) === -1) out.push(g);
        });
        return out;
    }

    function normalizeArabic(str) {
        if (!str) return "";
        return String(str)
            .replace(/[ً-ٰٟ]/g, "")
            .replace(/[إأآٱ]/g, "ا")
            .replace(/ى/g, "ي")
            .replace(/ـ/g, "");
    }

    function buildHaystack(filterItem) {
        const raw = [filterItem.reason, filterItem.original_description].filter(Boolean).join(" ").toLowerCase();
        return normalizeArabic(raw);
    }

    const ARABIC_RE = /[؀-ۿ]/;
    /* Same boundaries as subtitle-censor-core.js: no letter or digit (any script) on either side. */
    const WORD_BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}])";
    const WORD_BOUNDARY_AFTER = "(?![\\p{L}\\p{N}])";
    const ARABIC_PREFIX = "(?:[وف]?(?:[بلك]?ال|لل|[بلك])?)";
    const NO_KAF_PREFIX = new Set(["بيرة", "بيره"].map(normalizeArabic));

    function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

    const regexCache = new Map();
    function keywordRegex(keyword) {
        const kw = normalizeArabic(String(keyword).toLowerCase()).trim();
        if (regexCache.has(kw)) return regexCache.get(kw);
        let re = null;
        if (kw) {
            const body = kw.split(/\s+/).map(escapeRegex).join("\\s+");
            if (ARABIC_RE.test(kw)) {
                const prefix = NO_KAF_PREFIX.has(kw) ? "(?:[وف]?(?:[بل]?ال|لل|[بل])?)" : ARABIC_PREFIX;
                re = new RegExp(WORD_BOUNDARY_BEFORE + prefix + body + WORD_BOUNDARY_AFTER, "u");
            } else {
                re = new RegExp("(?<![a-z0-9])" + body + "(?![a-z0-9])", "i");
            }
        }
        regexCache.set(kw, re);
        return re;
    }

    function keywordInText(haystack, keyword) {
        const re = keywordRegex(keyword);
        return !!re && re.test(haystack);
    }

    function keywordMatches(haystack, keywords) {
        return (keywords || []).some((kw) => keywordInText(haystack, kw));
    }

    function subKeysIn(groupKey, haystack) {
        const group = SCHEMA[groupKey];
        if (!group) return [];
        return group.subcategories.filter((s) => keywordMatches(haystack, s.keywords)).map((s) => s.key);
    }

    function matchSubcategory(groupKey, filterItem) {
        if (!filterItem) return OTHER_SUBKEY;
        const keys = subKeysIn(groupKey, buildHaystack(filterItem));
        return keys.length ? keys[0] : OTHER_SUBKEY;
    }

    function classify(filterItem) {
        if (!filterItem) return [];
        const haystack = buildHaystack(filterItem);
        return groupsOf(filterItem).map((groupKey) => {
            const subKeys = subKeysIn(groupKey, haystack);
            return { groupKey, subKey: subKeys.length ? subKeys[0] : OTHER_SUBKEY, subKeys };
        });
    }

    function matchAllSubcategories(filterItem) {
        return classify(filterItem).map(({ groupKey, subKey }) => ({ groupKey, subKey }));
    }

    /*
     * True when the scene belongs to groupKey only (and, with subKey, to that one sub-category only).
     * Used before turning a scene off for a whole group/sub-category, so scenes shared with another
     * group or sub-category are left alone.
     */
    function belongsOnlyTo(filterItem, groupKey, subKey) {
        const parts = classify(filterItem);
        if (parts.length !== 1 || parts[0].groupKey !== groupKey) return false;
        if (subKey === undefined) return true;
        const keys = parts[0].subKeys;
        return keys.length === 0 ? subKey === OTHER_SUBKEY : (keys.length === 1 && keys[0] === subKey);
    }

    function groupAllows(groupSettings, subKeys) {
        if (!groupSettings || groupSettings.enabled === false) return false;
        if (!subKeys.length) return true;
        const subs = groupSettings.subs || {};
        return subKeys.some((k) => subs[k] !== false);
    }

    /*
     * Imported community timings (verified:false) are used only when the viewer turned on
     * "unreviewed community timings" (settings.communityUnverified). Library filters without the field are reviewed.
     */
    function isUnverifiedAllowed(filterItem, settings) {
        return !(filterItem && filterItem.verified === false) || !!(settings && settings.communityUnverified === true);
    }

    /* The flag rides on the settings object without being one of its groups (code loops over the group keys). */
    function withCommunityFlag(settings, on) {
        if (settings && typeof settings === "object") {
            Object.defineProperty(settings, "communityUnverified", { value: !!on, writable: true, enumerable: false, configurable: true });
        }
        return settings;
    }

    const FILTER_LANGS = ["all", "ar", "en"];

    function normalizeFilterLang(raw) {
        const s = String(raw == null ? "" : raw).trim().toLowerCase();
        if (s === "ar" || s === "arabic" || s === "عربي") return "ar";
        if (s === "en" || s === "english" || s === "انجليزي" || s === "إنجليزي") return "en";
        return "all";
    }

    function filterMatchesLang(filterItem, audioLang) {
        const wanted = normalizeFilterLang(audioLang);
        if (wanted === "all") return true;
        const fl = normalizeFilterLang(filterItem && filterItem.lang);
        return fl === "all" || fl === wanted;
    }

    function availableFilterLangs(filters) {
        const set = new Set();
        (filters || []).forEach((f) => {
            if (!f || typeof f !== "object") return;
            const fl = normalizeFilterLang(f.lang);
            if (fl !== "all") set.add(fl);
        });
        return FILTER_LANGS.filter((k) => k !== "all" && set.has(k));
    }

    function shouldFilter(filterItem, settings) {
        if (!isUnverifiedAllowed(filterItem, settings)) return false;
        const parts = classify(filterItem);
        if (!parts.length) return false;
        if (!settings) return true;
        return parts.some(({ groupKey, subKeys }) => groupAllows(settings[groupKey], subKeys));
    }

    /*
     * Does the playing video match the release the timings were made on?
     *   ok        within 2 s (or nothing to compare)
     *   offer     2–60 s apart: timings still apply, offer the "sync" button
     *   mismatch  more than 60 s apart: a different cut; timings are not applied until the viewer syncs
     * A sync the viewer already did (hasUserOffset) always counts as ok.
     */
    const SYNC_OFFER_S = 2, SYNC_MISMATCH_S = 60;
    function syncDecision(videoDuration, runtimeSec, hasUserOffset, scale) {
        const d = Number(videoDuration) * (Number(scale) > 0 ? Number(scale) : 1), r = Number(runtimeSec);
        if (hasUserOffset || !(d > 0) || !isFinite(d) || !(r > 0)) return { status: "ok", diff: 0 };
        const diff = d - r;
        const abs = Math.abs(diff);
        return { status: abs > SYNC_MISMATCH_S ? "mismatch" : abs > SYNC_OFFER_S ? "offer" : "ok", diff: Math.round(diff * 10) / 10 };
    }

    /*
     * Release formats. A film runs at 23.976 fps on Blu-ray, WEB-DL and NTSC DVD, so their timings match
     * (apart from a fixed offset: logos, intros, which the viewer syncs once). PAL DVD / European TV plays
     * the same frames at 25 fps: 4.1 % faster, so every time shrinks by 23.976/25 (≈ 4.7 min over 2 h).
     *   timing seconds = video seconds × releaseScale(timingsRelease, viewerRelease) + offset
     */
    const NTSC_FILM = 24000 / 1001;
    const RELEASES = {
        webdl:    { fps: NTSC_FILM, ar: "WEB-DL / WEBRip / منصة بث", en: "WEB-DL / WEBRip / streaming" },
        bluray:   { fps: NTSC_FILM, ar: "Blu-ray / BDRip / BRRip", en: "Blu-ray / BDRip / BRRip" },
        bluray24: { fps: 24,        ar: "Blu-ray بسرعة 24.000", en: "Blu-ray at 24.000 fps" },
        dvd_ntsc: { fps: NTSC_FILM, ar: "DVD أمريكي (NTSC)", en: "DVD (NTSC)" },
        dvd_pal:  { fps: 25,        ar: "DVD / تلفزيون أوروبي (PAL 25)", en: "DVD / TV (PAL, 25 fps)" }
    };
    const RELEASE_KEYS = Object.keys(RELEASES);
    function normalizeRelease(r) {
        const k = String(r || "").toLowerCase().replace(/[\s.-]+/g, "");
        if (RELEASES[r]) return r;
        if (/pal|25fps/.test(k)) return "dvd_pal";
        if (/ntsc|dvd/.test(k)) return "dvd_ntsc";
        if (/24000|24fps/.test(k)) return "bluray24";
        if (/blu|bdrip|brrip|bdremux|remux|uhd/.test(k)) return "bluray";
        return "webdl";
    }
    function releaseScale(timingsRelease, viewerRelease) {
        return RELEASES[normalizeRelease(viewerRelease)].fps / RELEASES[normalizeRelease(timingsRelease)].fps;
    }
    /* Only the 25 fps speed-up is big enough to recognise from the length alone. */
    function guessRelease(videoDuration, runtimeSec, timingsRelease) {
        const d = Number(videoDuration), r = Number(runtimeSec);
        if (!(d > 0) || !(r > 0) || !isFinite(d)) return null;
        const src = normalizeRelease(timingsRelease);
        if (Math.abs(d - r) <= SYNC_MISMATCH_S) return null;
        for (const k of RELEASE_KEYS) {
            if (RELEASES[k].fps === RELEASES[src].fps) continue;
            if (Math.abs(d * releaseScale(src, k) - r) <= SYNC_OFFER_S * 10) return k;
        }
        return null;
    }

    function buildDefaultSettings() {
        const defaults = {};
        GROUP_KEYS.forEach((groupKey) => {
            const subs = {};
            SCHEMA[groupKey].subcategories.forEach((s) => { subs[s.key] = true; });
            defaults[groupKey] = { enabled: true, subs };
        });
        return defaults;
    }

    function categorizeFiltersDetailed(filters) {
        const result = {};
        GROUP_KEYS.forEach((groupKey) => {
            const group = SCHEMA[groupKey];
            const bySub = {};
            group.subcategories.forEach((s) => { bySub[s.key] = []; });
            result[groupKey] = Object.assign({}, group, { items: [], bySub, otherItems: [] });
        });
        (filters || []).forEach((f) => {
            if (!f) return;
            classify(f).forEach(({ groupKey, subKey }) => {
                const bucket = result[groupKey];
                bucket.items.push(f);
                if (subKey === OTHER_SUBKEY) bucket.otherItems.push(f);
                else bucket.bySub[subKey].push(f);
            });
        });
        return result;
    }

    function categorizeFilters(filters) {
        const d = categorizeFiltersDetailed(filters);
        const out = {};
        GROUP_KEYS.forEach((g) => { out[g] = { label: SCHEMA[g].unitLabel, verb: SCHEMA[g].verb, items: d[g].items }; });
        return out;
    }

    /* Per-title group state. filters carry __key (the library key of the title/episode they belong to). */
    function titleGroupStates(filters, disabledStore, settings) {
        const detailed = categorizeFiltersDetailed(filters);
        const store = disabledStore || {};
        return GROUP_KEYS.map((g) => {
            const items = detailed[g].items;
            const offCount = items.filter((f) => (store[f.__key] || {})[f.id]).length;
            const globalOn = !settings || !settings[g] || settings[g].enabled !== false;
            return { g, items, offCount, on: items.length > 0 && offCount < items.length, globalOn };
        });
    }

    /* Turns a whole group on/off for one title. Only scenes of that group are touched. Returns the new store. */
    function toggleTitleGroupStore(filters, disabledStore, groupKey, enable) {
        const store = JSON.parse(JSON.stringify(disabledStore || {}));
        const grp = titleGroupStates(filters, store, null).find((x) => x.g === groupKey);
        if (!grp) return store;
        const turnOn = enable === undefined ? !grp.on : !!enable;
        grp.items.forEach((f) => {
            const m = store[f.__key] || (store[f.__key] = {});
            if (turnOn) delete m[f.id]; else m[f.id] = true;
            if (!Object.keys(m).length) delete store[f.__key];
        });
        return store;
    }

    /*
     * Subtitle cleaning and YouTube subtitle muting are language features: everything they act on is a
     * word. So the language group gates all of them, and each word list follows its language sub-key.
     * settings = filterSettings shape ({ language: { enabled, subs } }).
     */
    const SUBTITLE_CATEGORY_SUBS = {
        explicit: ["sexual"],
        substance: ["substanceTalk"],
        insults: ["insults"],
        profanity: ["profanity", "curses", "blasphemy", "impiety"],
        youtubeExtra: ["profanity", "curses", "blasphemy", "impiety", "insults", "sexual"]
    };

    function subtitleCategoryEnabled(category, settings) {
        if (!settings) return true;
        const lang = settings.language;
        if (!lang || lang.enabled === false) return false;
        const keys = SUBTITLE_CATEGORY_SUBS[category];
        if (!keys) return true;
        const subs = lang.subs || {};
        return keys.some((k) => subs[k] !== false);
    }

    /* ---------- Scene timing / overlap resolution (used by the engine) ---------- */

    function num(v) {
        if (v === null || v === undefined || v === "") return NaN;
        const n = typeof v === "number" ? v : parseFloat(v);
        return isFinite(n) ? n : NaN;
    }

    /* A scene whose start or end is not a valid number, or whose end is before its start, is ignored. */
    function timing(f) {
        const start = num(f.start_time !== undefined ? f.start_time : f.start);
        const end = num(f.end_time !== undefined ? f.end_time : f.end);
        if (!isFinite(start) || !isFinite(end) || end < start) return null;
        return { start, end, endValid: true };
    }

    function actionOf(f) {
        return String(f.action_type || f.action || "").toLowerCase().trim();
    }

    /*
     * Picks what should happen at `time`. Only scenes that are not disabled for this title and that the
     * settings allow are considered. Skip wins; otherwise blur (or partial_blur) and mute can both apply.
     */
    function resolveActiveFilters(filters, time, opts) {
        const o = opts || {};
        const disabled = o.disabledIds || {};
        const lead = o.lead || 0;
        /* Mutes may start later than skips and blurs: the library's word timings already carry padding. */
        const muteLead = o.muteLead !== undefined ? o.muteLead : lead;
        const result = { skip: null, blur: null, mute: null, any: false, near: false };
        (filters || []).forEach((f) => {
            if (!f || disabled[f.id]) return;
            if (o.audioLang && !filterMatchesLang(f, o.audioLang)) return;
            const tm = timing(f);
            if (!tm) return;
            /* SponsorBlock segments are switched on/off by their own YouTube options, not the library groups. */
            const allowed = f.source === "sponsorblock" || f.source === "youtube-captions" || shouldFilter(f, o.settings);
            if (o.nearWindow && tm.start - time > -1 && tm.start - time < o.nearWindow && allowed) result.near = true;
            if (!allowed) return;
            const a = actionOf(f);
            if (time < tm.start - (a === "mute" ? muteLead : lead) || time > tm.end) return;
            if (a === "skip") {
                if (tm.end > time && (!result.skip || tm.end > timing(result.skip).end)) result.skip = f;
            } else if (a === "blur" || a === "partial_blur") {
                if (!result.blur || (actionOf(result.blur) === "partial_blur" && a === "blur")) result.blur = f;
            } else if (a === "mute") {
                if (!result.mute) result.mute = f;
            }
        });
        result.any = !!(result.skip || result.blur || result.mute);
        if (result.any) result.near = true;
        return result;
    }

    /* ---------- YouTube: SponsorBlock segments (sponsor, subscribe reminders, intro/outro…) ---------- */

    /* User options -> SponsorBlock categories. Data: sponsor.ajay.app (CC BY-NC-SA 4.0). */
    const YT_SKIP_OPTIONS = [
        { key: "sponsor", sb: ["sponsor"], label: "إعلان مدفوع", labelEn: "Paid sponsor" },
        { key: "interaction", sb: ["interaction"], label: "تذكير بالاشتراك والإعجاب", labelEn: "Subscribe / like reminder" },
        { key: "selfpromo", sb: ["selfpromo"], label: "ترويج ذاتي", labelEn: "Self promotion" },
        { key: "introOutro", sb: ["intro", "outro"], label: "المقدمة والخاتمة", labelEn: "Intro and outro" },
        { key: "captionReminders", sb: [], label: "طلبات الاشتراك والإعجاب في الترجمة", labelEn: "Subscribe / like requests found in captions" }
    ];
    const SPONSORBLOCK_API = "https://sponsor.ajay.app/api/skipSegments/";

    function defaultYtSkip() {
        const o = {};
        YT_SKIP_OPTIONS.forEach((x) => { o[x.key] = true; });
        return o;
    }

    function ytSkipCategories(ytSkip) {
        const on = Object.assign(defaultYtSkip(), ytSkip || {});
        return YT_SKIP_OPTIONS.filter((x) => on[x.key] !== false).reduce((a, x) => a.concat(x.sb), []);
    }

    /* Privacy-preserving lookup: only the first 4 hex chars of sha256(videoId) leave the device. */
    function sponsorBlockUrl(hashPrefix, categories) {
        return SPONSORBLOCK_API + encodeURIComponent(hashPrefix) + "?categories=" + encodeURIComponent(JSON.stringify(categories)) + "&actionTypes=" + encodeURIComponent(JSON.stringify(["skip"]));
    }

    /* API answer (array of { videoID, segments }) -> engine filters for this video, enabled options only. */
    function sponsorBlockToFilters(answer, videoId, ytSkip) {
        const cats = new Set(ytSkipCategories(ytSkip));
        const entry = (Array.isArray(answer) ? answer : []).find((x) => x && x.videoID === videoId);
        const out = [];
        ((entry && entry.segments) || []).forEach((sg) => {
            if (!sg || !cats.has(sg.category) || (sg.actionType && sg.actionType !== "skip")) return;
            const seg = sg.segment || [];
            const start = Number(seg[0]), end = Number(seg[1]);
            if (!isFinite(start) || !isFinite(end) || end - start < 0.5) return;
            const opt = YT_SKIP_OPTIONS.find((x) => x.sb.indexOf(sg.category) !== -1);
            out.push({
                id: "sb-" + (sg.UUID || (sg.category + "-" + start)), start, end, action_type: "skip",
                category: "youtube", original_description: opt ? opt.label : sg.category, source: "sponsorblock"
            });
        });
        return out.sort((a, b) => a.start - b.start);
    }

    /*
     * Subscribe / like / bell requests found in the video's own captions (YouTube json3 format), for videos
     * SponsorBlock does not cover. Only clear requests count (e.g. "اشتركوا في القناة", "subscribe",
     * "اعملوا لايك", "notification bell"), so a passing word like "like" is not skipped.
     */
    const REMINDER_PATTERNS = [
        /\bsubscribe\b/, /\b(hit|smash|tap|press|click|leave|drop|give)( that| the| a| us a| me a)? (like|thumbs up)\b/,
        /\blike (button|and subscribe|the video)\b/, /\b(notification|notifications) (bell|on)\b/, /\b(ring|hit|click|tap) (the|that) bell\b/,
        /\bturn on (post )?notifications\b/,
        /(^|\s)[وف]?(اشترك|اشتركوا|اشتركو|اشتركي)(\s+(في|فى|ب)\s*(ال)?قنا(ه|ة))?(\s|$)/, /(^|\s)[وف]?(سبسكرايب|سابسكرايب|سبسكرايبوا)(\s|$)/,
        /(^|\s)(اعمل|اعملوا|اعملو|اعملي|دوس|دوسوا|دوسو|سيب|سيبوا|ادعم|ادعموا|متنساش|متنسوش|ما تنساش|ما تنسوش|لا تنس|لا تنسوا)\s+(\S+\s+){0,3}(لايك|اعجاب|الاعجاب|اشتراك|الاشتراك|الجرس|جرس|شير)(\s|$)/,
        /(^|\s)(لايك|اعجاب)\s+(و|او)\s*(اشتراك|شير|سبسكرايب)(\s|$)/,
        /(^|\s)[وف]?(فعل|فعلوا|فعلو|فعلي|شغل|شغلوا)\s+(زر\s+|زرار\s+)?(الجرس|جرس|الاشعارات|التنبيهات|التنبيه)(\s|$)/,
        /(^|\s)زر\s+(الاعجاب|الاشتراك|الجرس)(\s|$)/
    ];
    const REMINDER_PAD_BEFORE_S = 0.3, REMINDER_PAD_AFTER_S = 0.2, REMINDER_JOIN_GAP_S = 2.5, REMINDER_MAX_S = 30;

    function isReminderText(text) {
        const t = normalizeArabic(String(text || "").toLowerCase()).replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
        return !!t && REMINDER_PATTERNS.some((re) => re.test(t));
    }

    function captionReminderSegments(json) {
        const lines = [];
        ((json && json.events) || []).forEach((ev) => {
            if (!ev || !ev.segs || !ev.segs.length) return;
            const text = ev.segs.map((sg) => sg.utf8 || "").join("").replace(/\n/g, " ").trim();
            if (!text) return;
            const start = (ev.tStartMs || 0) / 1000;
            const end = start + (ev.dDurationMs || 0) / 1000;
            lines.push({ start, end: end > start ? end : start + 2, text });
        });
        lines.sort((a, b) => a.start - b.start);
        const hits = [];
        lines.forEach((l, i) => {
            const prev = lines[i - 1];
            const joined = prev && l.start - prev.end < 1 ? prev.text + " " + l.text : null;
            if (isReminderText(l.text)) hits.push({ start: l.start, end: l.end, text: l.text });
            else if (joined && isReminderText(joined)) hits.push({ start: prev.start, end: l.end, text: joined });
        });
        const merged = [];
        hits.sort((a, b) => a.start - b.start).forEach((h) => {
            const last = merged[merged.length - 1];
            if (last && h.start - last.end <= REMINDER_JOIN_GAP_S && h.end - last.start <= REMINDER_MAX_S) {
                last.end = Math.max(last.end, h.end);
                if (last.text.indexOf(h.text) === -1) last.text += " " + h.text;
            } else merged.push(Object.assign({}, h));
        });
        return merged.map((m) => ({
            start: Math.max(0, Math.round((m.start - REMINDER_PAD_BEFORE_S) * 100) / 100),
            end: Math.round((Math.min(m.end, m.start + REMINDER_MAX_S) + REMINDER_PAD_AFTER_S) * 100) / 100,
            text: m.text.slice(0, 200)
        }));
    }

    function captionReminderFilters(segments, ytSkip) {
        const on = Object.assign(defaultYtSkip(), ytSkip || {});
        if (on.captionReminders === false) return [];
        return (segments || []).filter((sg) => isFinite(sg.start) && isFinite(sg.end) && sg.end > sg.start).map((sg) => ({
            id: "cap-" + Math.round(sg.start * 10), start: sg.start, end: sg.end, action_type: "skip",
            category: "youtube", original_description: "طلب الاشتراك أو اللايك: " + String(sg.text || "").slice(0, 80), source: "youtube-captions"
        }));
    }

    /* ---------- Which <video> is the title (ads and short previews are skipped) ---------- */

    const MIN_TITLE_DURATION_S = 30;
    const AD_CONTAINER_SELECTOR = ".ad-showing, .ad-interrupting, .ytp-ad-module, .ytp-ad-player-overlay, .video-ads, [class~='ad-container'], [id~='ad-container']";

    function isAdOrPreviewVideo(video) {
        try {
            const d = video.duration;
            if (typeof d === "number" && isFinite(d) && d > 0 && d < MIN_TITLE_DURATION_S) return true;
            if (typeof video.closest === "function" && video.closest(AD_CONTAINER_SELECTOR)) return true;
        } catch (e) {}
        return false;
    }

    function titleVideoCandidates(videos) {
        return Array.from(videos || []).filter((video) => {
            try {
                if (video.offsetWidth === 0 || video.offsetHeight === 0) return false;
                return !isAdOrPreviewVideo(video);
            } catch (e) { return false; }
        });
    }

    /* ---------- Mute ownership (MAIN world) ---------- */

    /*
     * Several sources may want the video muted at once ("library", "yt-subs", "skip"). The video is
     * unmuted only when every source has released it, and never if the user muted it themselves.
     * `io` = { isMuted(), mute(), unmute() } so the logic can be tested without a browser.
     */
    function createMuteArbiter(io) {
        const sources = new Set();
        let weMuted = false;
        let userMuted = false;
        return {
            acquire(src) {
                sources.add(src);
                if (!weMuted && !io.isMuted()) { io.mute(); weMuted = true; }
            },
            release(src) {
                sources.delete(src);
                if (sources.size === 0 && weMuted) {
                    weMuted = false;
                    if (!userMuted) io.unmute();
                }
            },
            reassert() {
                if (sources.size && weMuted && !io.isMuted()) io.mute();
            },
            userChanged(muted) {
                userMuted = !!muted;
                if (!muted && weMuted) weMuted = false;
            },
            holding(src) { return src ? sources.has(src) : sources.size > 0; },
            get weMuted() { return weMuted; },
            get userMuted() { return userMuted; }
        };
    }

    /* ---------- Finding the title that is playing (same rules as LibraryMatcher.kt) ---------- */

    /*
     * The id is matched only against item.platforms[platform] of the platform that is playing: its id,
     * or the id appearing as a whole segment of that platform's url. Never the library key, never another
     * platform's entry. Series entries are never returned. When several items share the id (episodes),
     * the episode number, then the page url, pick one. Stremio ids (tt…[:season:episode]) are exact.
     */
    const STREMIO_ID_RE = /^tt\d{7,9}(?::\d+:\d+)?$/i;
    const STREMIO_BARE_RE = /^tt\d{7,9}$/i;

    function normalizeId(raw) { return String(raw == null ? "" : raw).trim().replace(/%3A/gi, ":"); }

    function platformEntry(platforms, name) {
        if (!platforms || typeof platforms !== "object") return null;
        if (platforms[name] && typeof platforms[name] === "object") return platforms[name];
        const k = Object.keys(platforms).find((x) => x.toLowerCase() === name);
        return k && platforms[k] && typeof platforms[k] === "object" ? platforms[k] : null;
    }

    function idAppearsAsWholeSegment(url, id) {
        const s = String(id);
        if (!url || s.length < 3) return false;
        if (!/\d/.test(s) && s.length < 8) return false;
        return new RegExp("(^|[^0-9A-Za-z])" + escapeRegex(s) + "($|[^0-9A-Za-z])").test(String(url));
    }

    function urlTokens(url) {
        let u = String(url || "");
        try { u = decodeURIComponent(u); } catch (e) {}
        u = u.toLowerCase().replace(/^[a-z]+:\/\//, "");
        const slash = u.indexOf("/");
        u = slash === -1 ? "" : u.slice(slash + 1);
        return new Set(u.split(/[\/#?&=]/).filter((t) => t.length >= 2));
    }

    function findLibraryItem(lib, movieIdRaw, platformRaw, opts) {
        const o = opts || {};
        const movieId = normalizeId(movieIdRaw);
        const platform = String(platformRaw || "").trim().toLowerCase();
        if (!lib || typeof lib !== "object" || !movieId || !platform || platform === "general" || platform === "unknown") return null;
        const items = Object.keys(lib).map((key) => [key, lib[key]]).filter(([, it]) => it && typeof it === "object" && it.type !== "series");
        const withKey = ([key, it]) => Object.assign({}, it, { _libraryKey: key });

        if (platform === "stremio") {
            if (!STREMIO_ID_RE.test(movieId)) return null;
            const bare = STREMIO_BARE_RE.test(movieId);
            const hit = items.find(([, it]) => {
                if (bare && it.type === "episode") return false;
                const e = platformEntry(it.platforms, "stremio");
                return !!e && normalizeId(e.id).toLowerCase() === movieId.toLowerCase();
            });
            return hit ? withKey(hit) : null;
        }

        const onPlatform = items.filter(([, it]) => platformEntry(it.platforms, platform));
        let found = onPlatform.filter(([, it]) => { const e = platformEntry(it.platforms, platform); return e.id != null && String(e.id) === movieId; });
        if (!found.length) found = onPlatform.filter(([, it]) => { const e = platformEntry(it.platforms, platform); return !!e.url && idAppearsAsWholeSegment(e.url, movieId); });
        if (!found.length) return null;
        let pool = found;
        const ep = Number(o.episode);
        if (pool.length > 1 && ep > 0) {
            const same = pool.filter(([, it]) => Number(it.episode) === ep);
            if (same.length) pool = same;
        }
        if (pool.length > 1 && o.pageUrl) {
            const page = urlTokens(o.pageUrl);
            const scored = pool.map((c) => [c, Array.from(urlTokens(platformEntry(c[1].platforms, platform).url)).filter((t) => page.has(t)).length]);
            const best = Math.max.apply(null, scored.map((x) => x[1]));
            pool = scored.filter((x) => x[1] === best).map((x) => x[0]);
        }
        return withKey(pool[0]);
    }

    function findLibraryItemByKey(lib, keyRaw) {
        const key = String(keyRaw || "").trim();
        if (!lib || typeof lib !== "object" || !key) return null;
        const it = lib[key];
        if (!it || typeof it !== "object" || it.type === "series") return null;
        return Object.assign({}, it, { _libraryKey: key });
    }

    const DIRECT_MEDIA_EXT_RE = /\.(?:mp4|m4v|mkv|webm|mov|avi|ogg|ogv|ts|m3u8|m3u|mpd)(?:[?#]|$)/i;
    const DIRECT_MEDIA_HINT_RE = /(?:[?&](?:type=m3u(?:_plus)?|output=(?:m3u8|hls|ts|mpegts))|\/get\.php\?[^#]*\busername=)/i;

    function isDirectMediaUrl(rawUrl) {
        const u = String(rawUrl || "").trim();
        if (!/^https?:\/\//i.test(u)) return false;
        return DIRECT_MEDIA_EXT_RE.test(u) || DIRECT_MEDIA_HINT_RE.test(u);
    }

    function extractExternalIdsFromUrl(rawUrl) {
        const u = String(rawUrl || "").trim();
        const out = { imdb: null, tmdb: null, mediaType: null, season: null, episode: null };
        if (!u) return out;
        const imdbEp = u.match(/\b(tt\d{7,9}:\d+:\d+)\b/i);
        const imdbBare = u.match(/\b(tt\d{7,9})\b/i);
        if (imdbEp) out.imdb = imdbEp[1].toLowerCase();
        else if (imdbBare) out.imdb = imdbBare[1].toLowerCase();

        const typeParam = u.match(/[?&](?:type|media_type)=(movie|tv|series|show)\b/i);
        if (typeParam) out.mediaType = /movie/i.test(typeParam[1]) ? "movie" : "tv";
        else if (/\/(?:tv|series|show)\//i.test(u)) out.mediaType = "tv";
        else if (/\/(?:movie|movies|film)\//i.test(u)) out.mediaType = "movie";

        const tmdbParam = u.match(/[?&](?:tmdb|tmdb_id|tmdbid|id)=(\d{1,9})\b/i);
        const tmdbPath = u.match(/\/(?:movie|movies|tv|series|film|watch|play)\/(\d{2,9})(?:[/?#]|$)/i);
        if (tmdbParam) out.tmdb = tmdbParam[1];
        else if (tmdbPath) out.tmdb = tmdbPath[1];

        const sMatch = u.match(/[?&](?:s|season)=(\d{1,3})\b/i);
        const eMatch = u.match(/[?&](?:e|ep|episode)=(\d{1,4})\b/i);
        if (sMatch) out.season = parseInt(sMatch[1], 10);
        if (eMatch) out.episode = parseInt(eMatch[1], 10);
        return out;
    }

    function suggestLibraryItemsForUrl(lib, rawUrl) {
        if (!lib || typeof lib !== "object") return [];
        const ids = extractExternalIdsFromUrl(rawUrl);
        if (!ids.imdb && !ids.tmdb) return [];
        const hits = [];
        const seen = new Set();
        const addHit = (key, it, reason) => {
            if (seen.has(key)) return;
            seen.add(key);
            hits.push({ key, item: Object.assign({}, it, { _libraryKey: key }), reason });
        };
        for (const key of Object.keys(lib)) {
            const it = lib[key];
            if (!it || typeof it !== "object" || it.type === "series") continue;
            if (ids.imdb) {
                const st = platformEntry(it.platforms, "stremio");
                const itemImdb = normalizeId(it.imdb_id || it.imdbId || (st && st.id)).toLowerCase();
                if (itemImdb && (itemImdb === ids.imdb || (!ids.imdb.includes(":") && itemImdb === ids.imdb && it.type !== "episode"))) {
                    addHit(key, it, "imdb");
                    continue;
                }
            }
            if (ids.tmdb) {
                const tmdbEntry = platformEntry(it.platforms, "tmdb");
                const itemTmdb = normalizeId(it.tmdb_id || it.tmdbId || (tmdbEntry && tmdbEntry.id));
                if (itemTmdb && itemTmdb === ids.tmdb) {
                    addHit(key, it, "tmdb");
                    continue;
                }
                const plats = it.platforms && typeof it.platforms === "object" ? Object.values(it.platforms) : [];
                const tmdbUrlHit = plats.some((p) => p && typeof p.url === "string" && new RegExp("themoviedb\\.org\\/(?:movie|tv)\\/" + ids.tmdb + "(?:\\b|[-/?#])", "i").test(p.url));
                if (tmdbUrlHit) addHit(key, it, "tmdb");
            }
        }
        return hits;
    }

    /* ---------- Library validation (same rules as SalikBackend.validateLibrary) ---------- */

    function validateLibrary(lib) {
        const errors = [];
        if (!lib || typeof lib !== "object" || Array.isArray(lib)) return { ok: false, errors: ["root is not an object"] };
        const keys = Object.keys(lib);
        if (!keys.length) errors.push("library is empty");
        keys.forEach((key) => {
            const item = lib[key];
            if (!item || typeof item !== "object" || Array.isArray(item)) { errors.push(key + ": item is not an object"); return; }
            if (item.filters === undefined || item.filters === null || item.filters === "") return;
            if (!Array.isArray(item.filters)) { errors.push(key + ": filters is not an array"); return; }
            const seen = new Set();
            item.filters.forEach((f, i) => {
                const where = key + "#" + i;
                if (!f || typeof f !== "object") { errors.push(where + ": filter is not an object"); return; }
                const id = f.id;
                if (id === undefined || id === null || id === "") errors.push(where + ": missing id");
                else if (seen.has(String(id))) errors.push(where + ": duplicate id " + id);
                else seen.add(String(id));
                const s = f.start, e = f.end;
                if (typeof s !== "number" || !isFinite(s)) errors.push(where + ": start is not a number");
                if (typeof e !== "number" || !isFinite(e)) errors.push(where + ": end is not a number");
                if (typeof s === "number" && typeof e === "number" && e < s) errors.push(where + ": end < start");
            });
        });
        return { ok: errors.length === 0, errors };
    }

    /*
     * words.json: the muted-word lists, downloaded from GitHub so a word can change without a release.
     * Each censor (subtitle-censor-core.js, main.script.js) has a built-in copy and keeps it when this returns null.
     */
    const WORDS_URL = "https://raw.githubusercontent.com/techFek/salik/main/words.json";
    const WORD_CATEGORIES = ["explicit", "profanity", "insults", "substance"];
    const WORD_EXTRAS = { subtitleFiles: "subtitle_files_only", onScreen: "on_screen_only" };

    /* Two letters at least: a shorter or empty entry would match pieces of ordinary words. */
    function isMutedWord(w) {
        return typeof w === "string" && w === w.trim() && w.length <= 60 && (w.match(/[\p{L}\p{N}]/gu) || []).length >= 2;
    }

    function validateWords(data) {
        const errors = [];
        const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
        if (!isObj(data)) return ["not an object"];
        if (data.format !== 1) errors.push("format must be 1");
        const checkList = (list, where) => {
            if (!Array.isArray(list) || !list.length) { errors.push(where + ": must be a list with at least one word"); return; }
            if (list.length > 5000) errors.push(where + ": too many words");
            list.forEach((w, i) => { if (!isMutedWord(w)) errors.push(where + "[" + i + "]: bad word " + JSON.stringify(w)); });
        };
        WORD_CATEGORIES.forEach((c) => checkList(data[c], c));
        Object.values(WORD_EXTRAS).forEach((k) => {
            if (data[k] === undefined) return;
            if (!isObj(data[k])) { errors.push(k + ": must be an object"); return; }
            Object.keys(data[k]).forEach((c) => {
                if (!WORD_CATEGORIES.includes(c) && c !== "youtubeExtra") errors.push(k + ": unknown list " + c);
                else if (!Array.isArray(data[k][c]) || data[k][c].length) checkList(data[k][c], k + "." + c);
            });
        });
        const known = ["format"].concat(WORD_CATEGORIES, Object.values(WORD_EXTRAS));
        Object.keys(data).forEach((k) => { if (!known.includes(k) && k[0] !== "_") errors.push("unknown list " + k); });
        return errors;
    }

    /* The lists of one censor ("subtitleFiles" or "onScreen"), or null when the file is broken in any way. */
    function wordListsFor(data, which) {
        if (validateWords(data).length) return null;
        const extra = data[WORD_EXTRAS[which]] || {};
        const out = {};
        WORD_CATEGORIES.concat("youtubeExtra").forEach((c) => {
            const list = (data[c] || []).concat(extra[c] || []);
            if (list.length) out[c] = Array.from(new Set(list));
        });
        return out;
    }

    /* Downloads and checks words.json. Rejects when it is unreachable or broken, so a saved good copy is never replaced by a bad one. */
    async function downloadWords(fetchFn) {
        const ctrl = typeof AbortController === "function" ? new AbortController() : null;
        const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, 15000);
        try {
            const res = await (fetchFn || fetch)(WORDS_URL, ctrl ? { cache: "no-cache", signal: ctrl.signal } : { cache: "no-cache" });
            if (!res.ok) throw new Error("HTTP " + res.status);
            const data = await res.json();
            const errors = validateWords(data);
            if (errors.length) throw new Error("words.json: " + errors[0]);
            return data;
        } finally { clearTimeout(timer); }
    }

    const api = {
        WORDS_URL, validateWords, wordListsFor, downloadWords,
        SUBCATEGORY_SCHEMA: SCHEMA, GROUP_KEYS, OTHER_SUBKEY,
        normalizeToGroupKey, groupsOf, normalizeArabic, buildHaystack,
        keywordInText, keywordMatches, matchSubcategory, classify, matchAllSubcategories, belongsOnlyTo,
        isUnverifiedAllowed, withCommunityFlag, syncDecision, SYNC_OFFER_S, SYNC_MISMATCH_S,
        RELEASES, RELEASE_KEYS, normalizeRelease, releaseScale, guessRelease,
        shouldFilter, FILTER_LANGS, normalizeFilterLang, filterMatchesLang, availableFilterLangs,
        buildDefaultSettings, categorizeFiltersDetailed, categorizeFilters,
        titleGroupStates, toggleTitleGroupStore, subtitleCategoryEnabled,
        timing, actionOf, resolveActiveFilters, createMuteArbiter, validateLibrary,
        isAdOrPreviewVideo, titleVideoCandidates,
        normalizeId, findLibraryItem, findLibraryItemByKey, idAppearsAsWholeSegment,
        isDirectMediaUrl, extractExternalIdsFromUrl, suggestLibraryItemsForUrl,
        YT_SKIP_OPTIONS, defaultYtSkip, ytSkipCategories, sponsorBlockUrl, sponsorBlockToFilters,
        isReminderText, captionReminderSegments, captionReminderFilters
    };
    if (root) root.SalikFilterCore = api;
    if (typeof module === "object" && module && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
