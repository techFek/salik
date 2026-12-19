(function() {
  if (window.top !== window || !/(^|\.)youtube\.com$/i.test(location.hostname)) return;
  if (window.__salikExtLoaded) return;
  window.__salikExtLoaded = true;
  if (typeof globalThis === "undefined") window.globalThis = window;
  var SALIK_TV_VERSION = "0.1.0";
  var SalikNative = (function() {
    var PREFIX = "salik::";
    var LIBRARY_URL = "https://raw.githubusercontent.com/techFek/salik/main/library.json";
    var CACHE_KEY = "salik-library-youtube";
    var FRESH_MS = 10 * 60 * 1e3;
    var listeners = [];
    var lib = { data: null, at: 0, pending: null };
    function emit(obj) {
      var text = JSON.stringify(obj);
      setTimeout(function() {
        listeners.slice().forEach(function(fn) {
          try {
            fn({ data: text });
          } catch (e) {
            console.error("[Salik]", e);
          }
        });
      }, 0);
    }
    function read(area, key) {
      try {
        var v = localStorage.getItem(PREFIX + area + "::" + key);
        return v === null ? void 0 : JSON.parse(v);
      } catch (e) {
        return void 0;
      }
    }
    function get(area, keys) {
      var out = {};
      if (keys === null || keys === void 0) {
        keys = [];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i), p = PREFIX + area + "::";
          if (k.indexOf(p) === 0) keys.push(k.slice(p.length));
        }
      }
      if (typeof keys === "string") keys = [keys];
      var defaults = Array.isArray(keys) ? null : keys;
      (defaults ? Object.keys(defaults) : keys).forEach(function(key) {
        var v = read(area, key);
        if (v !== void 0) out[key] = v;
        else if (defaults) out[key] = defaults[key];
      });
      return out;
    }
    function set(area, items) {
      var changes = {};
      Object.keys(items || {}).forEach(function(k) {
        changes[k] = { oldValue: read(area, k), newValue: items[k] };
        try {
          localStorage.setItem(PREFIX + area + "::" + k, JSON.stringify(items[k]));
        } catch (e) {
          console.warn("[Salik] storage full", k);
        }
      });
      emit({ event: "storage", area, changes });
    }
    function remove(area, keys) {
      var changes = {};
      [].concat(keys || []).forEach(function(k) {
        changes[k] = { oldValue: read(area, k) };
        localStorage.removeItem(PREFIX + area + "::" + k);
      });
      emit({ event: "storage", area, changes });
    }
    function youtubeOnly(all) {
      var out = {};
      Object.keys(all).forEach(function(k) {
        if (/youtu/i.test(JSON.stringify(all[k].platforms || {}))) out[k] = all[k];
      });
      return out;
    }
    function library() {
      if (lib.data && Date.now() - lib.at < FRESH_MS) return Promise.resolve(lib.data);
      if (lib.pending) return lib.pending;
      lib.pending = fetch(LIBRARY_URL).then(function(r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function(all) {
        var yt = youtubeOnly(all);
        if (!Object.keys(yt).length) throw new Error("empty library");
        lib.data = yt;
        lib.at = Date.now();
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(yt));
        } catch (e) {
        }
        return yt;
      }).catch(function(e) {
        console.warn("[Salik] library online failed:", e.message);
        if (!lib.data) {
          try {
            lib.data = JSON.parse(localStorage.getItem(CACHE_KEY));
          } catch (err) {
          }
        }
        return lib.data || {};
      }).then(function(data) {
        lib.pending = null;
        return data;
      });
      return lib.pending;
    }
    function runtime(msg) {
      var core = window.SalikFilterCore;
      switch (msg && msg.type) {
        case "GET_SUBSCRIPTION_STATUS":
          return Promise.resolve({ success: true, isPremium: true, status: "free" });
        case "FETCH_LIBRARY_DATA":
          return library().then(function(data) {
            return { success: true, data };
          });
        case "FETCH_FILTERS_BACKGROUND":
          return library().then(function(data) {
            var item = core.findLibraryItem(
              data,
              String(msg.movieId || "").trim(),
              msg.platform,
              { episode: msg.episode != null ? msg.episode : msg.domEpisode, pageUrl: msg.pageUrl || "" }
            );
            if (!item) return { success: false, error: "Not Found" };
            if (window.__salikTv) window.__salikTv.titleFound(item, msg.movieId);
            return { success: true, data: item };
          });
        case "FETCH_SPONSORBLOCK":
          if (!/^[0-9a-f]{4}$/.test(String(msg.prefix || ""))) return Promise.resolve({ success: false, error: "bad prefix" });
          return fetch(core.sponsorBlockUrl(msg.prefix, msg.categories || [])).then(function(r) {
            if (r.status === 404) return { success: true, data: [] };
            if (!r.ok) return { success: false, error: "HTTP " + r.status };
            return r.json().then(function(d) {
              return { success: true, data: d };
            });
          });
        default:
          return Promise.resolve(null);
      }
    }
    return {
      addEventListener: function(type, fn) {
        if (type === "message") listeners.push(fn);
      },
      emitRuntime: function(msg) {
        emit({ event: "runtime", payload: msg });
      },
      get,
      set,
      postMessage: function(text) {
        var req = JSON.parse(text), d = req.data || {};
        var reply = function(payload) {
          emit({ replyTo: req.id, payload: payload === void 0 ? null : payload });
        };
        switch (req.kind) {
          case "storage.get":
            return reply(get(d.area || "local", d.keys));
          case "storage.set":
            set(d.area || "local", d.items);
            return reply({});
          case "storage.remove":
            remove(d.area || "local", d.keys);
            return reply({});
          case "runtime":
            runtime(d).then(reply, function(e) {
              reply({ success: false, error: e.message });
            });
            return;
          default:
            reply(null);
        }
      }
    };
  })();
  (function(root) {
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
    const loggedUnknown = /* @__PURE__ */ new Set();
    function logUnknownCategory(raw) {
      const key = String(raw);
      if (loggedUnknown.has(key)) return;
      loggedUnknown.add(key);
      try {
        console.warn("[Salik] Unknown filter category, scene not assigned to any group:", JSON.stringify(raw));
      } catch (e) {
      }
    }
    function normalizeToGroupKey(rawCategory) {
      const cat = String(rawCategory == null ? "" : rawCategory).trim().toLowerCase();
      if (!cat) {
        logUnknownCategory(rawCategory);
        return null;
      }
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
      return String(str).replace(/[ً-ٰٟ]/g, "").replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ـ/g, "");
    }
    function buildHaystack(filterItem) {
      const raw = [filterItem.reason, filterItem.original_description].filter(Boolean).join(" ").toLowerCase();
      return normalizeArabic(raw);
    }
    const ARABIC_RE = /[؀-ۿ]/;
    const WORD_BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}])";
    const WORD_BOUNDARY_AFTER = "(?![\\p{L}\\p{N}])";
    const ARABIC_PREFIX = "(?:[وف]?(?:[بلك]?ال|لل|[بلك])?)";
    const NO_KAF_PREFIX = new Set(["بيرة", "بيره"].map(normalizeArabic));
    function escapeRegex(s) {
      return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    const regexCache = /* @__PURE__ */ new Map();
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
    function belongsOnlyTo(filterItem, groupKey, subKey) {
      const parts = classify(filterItem);
      if (parts.length !== 1 || parts[0].groupKey !== groupKey) return false;
      if (subKey === void 0) return true;
      const keys = parts[0].subKeys;
      return keys.length === 0 ? subKey === OTHER_SUBKEY : keys.length === 1 && keys[0] === subKey;
    }
    function groupAllows(groupSettings, subKeys) {
      if (!groupSettings || groupSettings.enabled === false) return false;
      if (!subKeys.length) return true;
      const subs = groupSettings.subs || {};
      return subKeys.some((k) => subs[k] !== false);
    }
    function isUnverifiedAllowed(filterItem, settings) {
      return !(filterItem && filterItem.verified === false) || !!(settings && settings.communityUnverified === true);
    }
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
      const set = /* @__PURE__ */ new Set();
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
    const SYNC_OFFER_S = 2, SYNC_MISMATCH_S = 60;
    function syncDecision(videoDuration, runtimeSec, hasUserOffset, scale) {
      const d = Number(videoDuration) * (Number(scale) > 0 ? Number(scale) : 1), r = Number(runtimeSec);
      if (hasUserOffset || !(d > 0) || !isFinite(d) || !(r > 0)) return { status: "ok", diff: 0 };
      const diff = d - r;
      const abs = Math.abs(diff);
      return { status: abs > SYNC_MISMATCH_S ? "mismatch" : abs > SYNC_OFFER_S ? "offer" : "ok", diff: Math.round(diff * 10) / 10 };
    }
    const NTSC_FILM = 24e3 / 1001;
    const RELEASES = {
      webdl: { fps: NTSC_FILM, ar: "WEB-DL / WEBRip / منصة بث", en: "WEB-DL / WEBRip / streaming" },
      bluray: { fps: NTSC_FILM, ar: "Blu-ray / BDRip / BRRip", en: "Blu-ray / BDRip / BRRip" },
      bluray24: { fps: 24, ar: "Blu-ray بسرعة 24.000", en: "Blu-ray at 24.000 fps" },
      dvd_ntsc: { fps: NTSC_FILM, ar: "DVD أمريكي (NTSC)", en: "DVD (NTSC)" },
      dvd_pal: { fps: 25, ar: "DVD / تلفزيون أوروبي (PAL 25)", en: "DVD / TV (PAL, 25 fps)" }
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
        SCHEMA[groupKey].subcategories.forEach((s) => {
          subs[s.key] = true;
        });
        defaults[groupKey] = { enabled: true, subs };
      });
      return defaults;
    }
    function categorizeFiltersDetailed(filters) {
      const result = {};
      GROUP_KEYS.forEach((groupKey) => {
        const group = SCHEMA[groupKey];
        const bySub = {};
        group.subcategories.forEach((s) => {
          bySub[s.key] = [];
        });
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
      GROUP_KEYS.forEach((g) => {
        out[g] = { label: SCHEMA[g].unitLabel, verb: SCHEMA[g].verb, items: d[g].items };
      });
      return out;
    }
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
    function toggleTitleGroupStore(filters, disabledStore, groupKey, enable) {
      const store = JSON.parse(JSON.stringify(disabledStore || {}));
      const grp = titleGroupStates(filters, store, null).find((x) => x.g === groupKey);
      if (!grp) return store;
      const turnOn = enable === void 0 ? !grp.on : !!enable;
      grp.items.forEach((f) => {
        const m = store[f.__key] || (store[f.__key] = {});
        if (turnOn) delete m[f.id];
        else m[f.id] = true;
        if (!Object.keys(m).length) delete store[f.__key];
      });
      return store;
    }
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
    function num(v) {
      if (v === null || v === void 0 || v === "") return NaN;
      const n = typeof v === "number" ? v : parseFloat(v);
      return isFinite(n) ? n : NaN;
    }
    function timing(f) {
      const start = num(f.start_time !== void 0 ? f.start_time : f.start);
      const end = num(f.end_time !== void 0 ? f.end_time : f.end);
      if (!isFinite(start) || !isFinite(end) || end < start) return null;
      return { start, end, endValid: true };
    }
    function actionOf(f) {
      return String(f.action_type || f.action || "").toLowerCase().trim();
    }
    function resolveActiveFilters(filters, time, opts) {
      const o = opts || {};
      const disabled = o.disabledIds || {};
      const lead = o.lead || 0;
      const muteLead = o.muteLead !== void 0 ? o.muteLead : lead;
      const result = { skip: null, blur: null, mute: null, any: false, near: false };
      (filters || []).forEach((f) => {
        if (!f || disabled[f.id]) return;
        if (o.audioLang && !filterMatchesLang(f, o.audioLang)) return;
        const tm = timing(f);
        if (!tm) return;
        const allowed = f.source === "sponsorblock" || f.source === "youtube-captions" || shouldFilter(f, o.settings);
        if (o.nearWindow && tm.start - time > -1 && tm.start - time < o.nearWindow && allowed) result.near = true;
        if (!allowed) return;
        const a = actionOf(f);
        if (time < tm.start - (a === "mute" ? muteLead : lead) || time > tm.end) return;
        if (a === "skip") {
          if (tm.end > time && (!result.skip || tm.end > timing(result.skip).end)) result.skip = f;
        } else if (a === "blur" || a === "partial_blur") {
          if (!result.blur || actionOf(result.blur) === "partial_blur" && a === "blur") result.blur = f;
        } else if (a === "mute") {
          if (!result.mute) result.mute = f;
        }
      });
      result.any = !!(result.skip || result.blur || result.mute);
      if (result.any) result.near = true;
      return result;
    }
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
      YT_SKIP_OPTIONS.forEach((x) => {
        o[x.key] = true;
      });
      return o;
    }
    function ytSkipCategories(ytSkip) {
      const on = Object.assign(defaultYtSkip(), ytSkip || {});
      return YT_SKIP_OPTIONS.filter((x) => on[x.key] !== false).reduce((a, x) => a.concat(x.sb), []);
    }
    function sponsorBlockUrl(hashPrefix, categories) {
      return SPONSORBLOCK_API + encodeURIComponent(hashPrefix) + "?categories=" + encodeURIComponent(JSON.stringify(categories)) + "&actionTypes=" + encodeURIComponent(JSON.stringify(["skip"]));
    }
    function sponsorBlockToFilters(answer, videoId, ytSkip) {
      const cats = new Set(ytSkipCategories(ytSkip));
      const entry = (Array.isArray(answer) ? answer : []).find((x) => x && x.videoID === videoId);
      const out = [];
      (entry && entry.segments || []).forEach((sg) => {
        if (!sg || !cats.has(sg.category) || sg.actionType && sg.actionType !== "skip") return;
        const seg = sg.segment || [];
        const start = Number(seg[0]), end = Number(seg[1]);
        if (!isFinite(start) || !isFinite(end) || end - start < 0.5) return;
        const opt = YT_SKIP_OPTIONS.find((x) => x.sb.indexOf(sg.category) !== -1);
        out.push({
          id: "sb-" + (sg.UUID || sg.category + "-" + start),
          start,
          end,
          action_type: "skip",
          category: "youtube",
          original_description: opt ? opt.label : sg.category,
          source: "sponsorblock"
        });
      });
      return out.sort((a, b) => a.start - b.start);
    }
    const REMINDER_PATTERNS = [
      /\bsubscribe\b/,
      /\b(hit|smash|tap|press|click|leave|drop|give)( that| the| a| us a| me a)? (like|thumbs up)\b/,
      /\blike (button|and subscribe|the video)\b/,
      /\b(notification|notifications) (bell|on)\b/,
      /\b(ring|hit|click|tap) (the|that) bell\b/,
      /\bturn on (post )?notifications\b/,
      /(^|\s)[وف]?(اشترك|اشتركوا|اشتركو|اشتركي)(\s+(في|فى|ب)\s*(ال)?قنا(ه|ة))?(\s|$)/,
      /(^|\s)[وف]?(سبسكرايب|سابسكرايب|سبسكرايبوا)(\s|$)/,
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
      (json && json.events || []).forEach((ev) => {
        if (!ev || !ev.segs || !ev.segs.length) return;
        const text = ev.segs.map((sg) => sg.utf8 || "").join("").replace(/\n/g, " ").trim();
        if (!text) return;
        const start = (ev.tStartMs || 0) / 1e3;
        const end = start + (ev.dDurationMs || 0) / 1e3;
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
        id: "cap-" + Math.round(sg.start * 10),
        start: sg.start,
        end: sg.end,
        action_type: "skip",
        category: "youtube",
        original_description: "طلب الاشتراك أو اللايك: " + String(sg.text || "").slice(0, 80),
        source: "youtube-captions"
      }));
    }
    const MIN_TITLE_DURATION_S = 30;
    const AD_CONTAINER_SELECTOR = ".ad-showing, .ad-interrupting, .ytp-ad-module, .ytp-ad-player-overlay, .video-ads, [class~='ad-container'], [id~='ad-container']";
    function isAdOrPreviewVideo(video) {
      try {
        const d = video.duration;
        if (typeof d === "number" && isFinite(d) && d > 0 && d < MIN_TITLE_DURATION_S) return true;
        if (typeof video.closest === "function" && video.closest(AD_CONTAINER_SELECTOR)) return true;
      } catch (e) {
      }
      return false;
    }
    function titleVideoCandidates(videos) {
      return Array.from(videos || []).filter((video) => {
        try {
          if (video.offsetWidth === 0 || video.offsetHeight === 0) return false;
          return !isAdOrPreviewVideo(video);
        } catch (e) {
          return false;
        }
      });
    }
    function createMuteArbiter(io) {
      const sources = /* @__PURE__ */ new Set();
      let weMuted = false;
      let userMuted = false;
      return {
        acquire(src) {
          sources.add(src);
          if (!weMuted && !io.isMuted()) {
            io.mute();
            weMuted = true;
          }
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
        holding(src) {
          return src ? sources.has(src) : sources.size > 0;
        },
        get weMuted() {
          return weMuted;
        },
        get userMuted() {
          return userMuted;
        }
      };
    }
    const STREMIO_ID_RE = /^tt\d{7,9}(?::\d+:\d+)?$/i;
    const STREMIO_BARE_RE = /^tt\d{7,9}$/i;
    function normalizeId(raw) {
      return String(raw == null ? "" : raw).trim().replace(/%3A/gi, ":");
    }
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
      try {
        u = decodeURIComponent(u);
      } catch (e) {
      }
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
      let found = onPlatform.filter(([, it]) => {
        const e = platformEntry(it.platforms, platform);
        return e.id != null && String(e.id) === movieId;
      });
      if (!found.length) found = onPlatform.filter(([, it]) => {
        const e = platformEntry(it.platforms, platform);
        return !!e.url && idAppearsAsWholeSegment(e.url, movieId);
      });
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
      const seen = /* @__PURE__ */ new Set();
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
          const itemImdb = normalizeId(it.imdb_id || it.imdbId || st && st.id).toLowerCase();
          if (itemImdb && (itemImdb === ids.imdb || !ids.imdb.includes(":") && itemImdb === ids.imdb && it.type !== "episode")) {
            addHit(key, it, "imdb");
            continue;
          }
        }
        if (ids.tmdb) {
          const tmdbEntry = platformEntry(it.platforms, "tmdb");
          const itemTmdb = normalizeId(it.tmdb_id || it.tmdbId || tmdbEntry && tmdbEntry.id);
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
    function validateLibrary(lib) {
      const errors = [];
      if (!lib || typeof lib !== "object" || Array.isArray(lib)) return { ok: false, errors: ["root is not an object"] };
      const keys = Object.keys(lib);
      if (!keys.length) errors.push("library is empty");
      keys.forEach((key) => {
        const item = lib[key];
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          errors.push(key + ": item is not an object");
          return;
        }
        if (item.filters === void 0 || item.filters === null || item.filters === "") return;
        if (!Array.isArray(item.filters)) {
          errors.push(key + ": filters is not an array");
          return;
        }
        const seen = /* @__PURE__ */ new Set();
        item.filters.forEach((f, i) => {
          const where = key + "#" + i;
          if (!f || typeof f !== "object") {
            errors.push(where + ": filter is not an object");
            return;
          }
          const id = f.id;
          if (id === void 0 || id === null || id === "") errors.push(where + ": missing id");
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
    const api = {
      SUBCATEGORY_SCHEMA: SCHEMA,
      GROUP_KEYS,
      OTHER_SUBKEY,
      normalizeToGroupKey,
      groupsOf,
      normalizeArabic,
      buildHaystack,
      keywordInText,
      keywordMatches,
      matchSubcategory,
      classify,
      matchAllSubcategories,
      belongsOnlyTo,
      isUnverifiedAllowed,
      withCommunityFlag,
      syncDecision,
      SYNC_OFFER_S,
      SYNC_MISMATCH_S,
      RELEASES,
      RELEASE_KEYS,
      normalizeRelease,
      releaseScale,
      guessRelease,
      shouldFilter,
      FILTER_LANGS,
      normalizeFilterLang,
      filterMatchesLang,
      availableFilterLangs,
      buildDefaultSettings,
      categorizeFiltersDetailed,
      categorizeFilters,
      titleGroupStates,
      toggleTitleGroupStore,
      subtitleCategoryEnabled,
      timing,
      actionOf,
      resolveActiveFilters,
      createMuteArbiter,
      validateLibrary,
      isAdOrPreviewVideo,
      titleVideoCandidates,
      normalizeId,
      findLibraryItem,
      findLibraryItemByKey,
      idAppearsAsWholeSegment,
      isDirectMediaUrl,
      extractExternalIdsFromUrl,
      suggestLibraryItemsForUrl,
      YT_SKIP_OPTIONS,
      defaultYtSkip,
      ytSkipCategories,
      sponsorBlockUrl,
      sponsorBlockToFilters,
      isReminderText,
      captionReminderSegments,
      captionReminderFilters
    };
    if (root) root.SalikFilterCore = api;
    if (typeof module === "object" && module && module.exports) module.exports = api;
  })(typeof globalThis !== "undefined" ? globalThis : this);
  (function() {
    var COLORS = { 403: 1, 404: 1, 405: 1, 406: 1 };
    var BACK = { 10009: 1, 27: 1, 8: 1 };
    var el = function(tag, css2, text) {
      var e = document.createElement(tag);
      if (css2) e.style.cssText = css2;
      if (text) e.textContent = text;
      return e;
    };
    var FONT = "font-family:Arial,'Noto Sans Arabic',sans-serif;direction:rtl;";
    function css() {
      if (document.getElementById("salik-tv-css")) return;
      var s = el("style");
      s.id = "salik-tv-css";
      s.textContent = "#nazafa-partial-blur-overlay,#nazafa-blur-overlay{background:#0b0f14 !important;-webkit-backdrop-filter:none !important;backdrop-filter:none !important;opacity:1 !important}#nazafa-partial-blur-overlay,#nazafa-blur-overlay{z-index:2147483000 !important}";
      (document.head || document.documentElement).appendChild(s);
    }
    var toastEl = null, toastTimer = null;
    function toast(text) {
      if (!document.body) return;
      if (!toastEl) {
        toastEl = el("div", FONT + "position:fixed;top:4%;right:3%;max-width:45%;padding:18px 28px;border-radius:14px;background:#12324a;color:#fff;font-size:28px;line-height:1.4;z-index:2147483600;border-right:8px solid #3fae49");
        toastEl.id = "salik-tv-toast";
      }
      toastEl.textContent = text;
      document.body.appendChild(toastEl);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function() {
        toastEl.remove();
      }, 6e3);
    }
    var ROWS = [
      { label: "العري والمشاهد الجنسية", group: "nudity" },
      { label: "العنف", group: "violence" },
      { label: "الألفاظ", group: "language" },
      { label: "المفاسد", group: "substance" },
      { label: "كتم الألفاظ من ترجمة يوتيوب", key: "nazafaYtAutoMuteEnabled", msg: "UPDATE_YT_AUTOMUTE_SETTING" },
      { label: "إخفاء الألفاظ من الترجمة", key: "nazafaSubtitleCensorEnabled", msg: "UPDATE_SUBTITLE_CENSOR_SETTING" },
      { label: "تخطي الإعلانات المدفوعة وطلبات الاشتراك داخل الفيديو", yt: true }
    ];
    function ytSkip() {
      return Object.assign(window.SalikFilterCore.defaultYtSkip(), SalikNative.get("sync", "nazafaYtSkip").nazafaYtSkip || {});
    }
    function filterSettings() {
      var d = window.SalikFilterCore.buildDefaultSettings(), s = SalikNative.get("sync", "nazafaFilterSettings").nazafaFilterSettings || {};
      Object.keys(d).forEach(function(g) {
        if (!s[g]) return;
        if (s[g].enabled !== void 0) d[g].enabled = s[g].enabled;
        Object.assign(d[g].subs, s[g].subs || {});
      });
      return d;
    }
    function isOn(r) {
      if (r.group) return filterSettings()[r.group].enabled !== false;
      if (r.yt) {
        var y = ytSkip();
        return Object.keys(y).some(function(k) {
          return y[k];
        });
      }
      return SalikNative.get("sync", r.key)[r.key] !== false;
    }
    function toggle(r) {
      var on = !isOn(r), o = {};
      if (r.group) {
        var s = filterSettings();
        s[r.group].enabled = on;
        SalikNative.set("sync", { nazafaFilterSettings: s });
        SalikNative.emitRuntime({ type: "UPDATE_FILTER_SETTINGS", category: r.group, enabled: on });
      } else if (r.yt) {
        var y = ytSkip();
        Object.keys(y).forEach(function(k) {
          y[k] = on;
        });
        SalikNative.set("sync", { nazafaYtSkip: y });
        SalikNative.emitRuntime({ type: "UPDATE_YT_SKIP_SETTING", value: y });
      } else {
        o[r.key] = on;
        SalikNative.set("sync", o);
        SalikNative.emitRuntime({ type: r.msg, enabled: on });
      }
    }
    var panel = null, index = 0;
    function draw() {
      while (panel.firstChild) panel.removeChild(panel.firstChild);
      panel.appendChild(el("div", "font-size:38px;font-weight:bold;margin-bottom:8px", "سالك " + SALIK_TV_VERSION));
      panel.appendChild(el("div", "font-size:22px;color:#a9c3d6;margin-bottom:22px", state));
      ROWS.forEach(function(r, i) {
        var row = el("div", "display:flex;justify-content:space-between;align-items:center;font-size:27px;padding:15px 20px;margin-bottom:8px;border-radius:12px;" + (i === index ? "background:#1f6fb2;" : "background:#17283a;"));
        var on = isOn(r);
        row.appendChild(el("span", "", r.label));
        row.appendChild(el("span", "font-weight:bold;margin-right:24px;color:" + (on ? "#7be08a" : "#ff9c9c"), on ? "تعمل" : "متوقفة"));
        panel.appendChild(row);
      });
      panel.appendChild(el("div", "font-size:21px;color:#a9c3d6;margin-top:18px", "الأسهم للتنقل، OK للتشغيل والإيقاف، والرجوع للإغلاق"));
    }
    function open() {
      if (panel || !document.body) return;
      index = 0;
      panel = el("div", FONT + "position:fixed;top:6%;right:4%;width:44%;padding:34px;border-radius:20px;background:#0d1a26;color:#fff;z-index:2147483600");
      panel.id = "salik-tv-panel";
      document.body.appendChild(panel);
      draw();
    }
    function close() {
      if (panel) {
        panel.remove();
        panel = null;
      }
    }
    var swallowUp = {};
    function onKey(e) {
      var k = e.keyCode, used = false;
      if (e.type === "keyup") {
        if (swallowUp[k]) {
          delete swallowUp[k];
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (COLORS[k]) {
        if (panel) close();
        else open();
        used = true;
      } else if (panel) {
        used = true;
        if (k === 38) index = (index + ROWS.length - 1) % ROWS.length;
        else if (k === 40) index = (index + 1) % ROWS.length;
        else if (k === 13) toggle(ROWS[index]);
        else if (BACK[k]) close();
        if (panel) draw();
      }
      if (used) {
        swallowUp[k] = 1;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    var state = "لا توجد توقيتات لهذا الفيديو. الفلترة من الترجمة تعمل إن وُجدت.";
    var lastId = null;
    window.__salikTv = {
      toast,
      open,
      close,
      titleFound: function(item, id) {
        var n = (item.filters || []).length;
        state = "العمل: " + item.title + " (" + n + " مشهدًا)";
        if (id === lastId) return;
        lastId = id;
        toast("سالك: " + item.title + "، " + n + " مشهدًا للفلترة");
      }
    };
    function start() {
      css();
      toast("سالك يعمل. زر ملوّن في الريموت يفتح الإعدادات");
    }
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  })();
  function __salikCreateChrome() {
    if (typeof SalikNative === "undefined") {
      console.warn("[Salik] native bridge (SalikNative) not available in this frame");
      return null;
    }
    var nextId = 1;
    var pending = {};
    var runtimeListeners = [];
    var storageListeners = [];
    SalikNative.addEventListener("message", function(e) {
      var msg;
      try {
        msg = JSON.parse(e.data);
      } catch (err) {
        return;
      }
      if (msg.replyTo) {
        var cb = pending[msg.replyTo];
        delete pending[msg.replyTo];
        if (cb) {
          try {
            cb(msg.payload);
          } catch (err) {
            console.error("[Salik] callback error", err);
          }
        }
        return;
      }
      if (msg.event === "runtime") {
        runtimeListeners.slice().forEach(function(fn) {
          try {
            fn(msg.payload, {}, function() {
            });
          } catch (err) {
            console.error(err);
          }
        });
      } else if (msg.event === "storage") {
        storageListeners.slice().forEach(function(fn) {
          try {
            fn(msg.changes || {}, msg.area);
          } catch (err) {
            console.error(err);
          }
        });
      }
    });
    function call(kind, data) {
      return new Promise(function(resolve) {
        var id = nextId++;
        pending[id] = resolve;
        SalikNative.postMessage(JSON.stringify({ id, kind, data: data === void 0 ? null : data }));
      });
    }
    function withCallback(promise, cb) {
      if (typeof cb === "function") promise.then(function(r) {
        cb(r);
      });
      return promise;
    }
    function storageArea(area) {
      return {
        get: function(keys, cb) {
          if (typeof keys === "function") {
            cb = keys;
            keys = null;
          }
          return withCallback(call("storage.get", { area, keys: keys === void 0 ? null : keys }), cb);
        },
        set: function(items, cb) {
          return withCallback(call("storage.set", { area, items: items || {} }).then(function() {
          }), cb);
        },
        remove: function(keys, cb) {
          return withCallback(call("storage.remove", { area, keys }).then(function() {
          }), cb);
        }
      };
    }
    function listenerSet(list) {
      return {
        addListener: function(fn) {
          if (typeof fn === "function") list.push(fn);
        },
        removeListener: function(fn) {
          var i = list.indexOf(fn);
          if (i >= 0) list.splice(i, 1);
        },
        hasListener: function(fn) {
          return list.indexOf(fn) >= 0;
        }
      };
    }
    return {
      runtime: {
        id: "salik-tv",
        lastError: void 0,
        sendMessage: function(msg, cb) {
          return withCallback(call("runtime", msg), cb);
        },
        onMessage: listenerSet(runtimeListeners)
      },
      storage: {
        local: storageArea("local"),
        sync: storageArea("sync"),
        onChanged: listenerSet(storageListeners)
      }
    };
  }
  var __salikChrome = __salikCreateChrome();
  function __salikRun() {
    try {
      (function(chrome) {
        (function(root) {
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
          const loggedUnknown = /* @__PURE__ */ new Set();
          function logUnknownCategory(raw) {
            const key = String(raw);
            if (loggedUnknown.has(key)) return;
            loggedUnknown.add(key);
            try {
              console.warn("[Salik] Unknown filter category, scene not assigned to any group:", JSON.stringify(raw));
            } catch (e) {
            }
          }
          function normalizeToGroupKey(rawCategory) {
            const cat = String(rawCategory == null ? "" : rawCategory).trim().toLowerCase();
            if (!cat) {
              logUnknownCategory(rawCategory);
              return null;
            }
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
            return String(str).replace(/[ً-ٰٟ]/g, "").replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ـ/g, "");
          }
          function buildHaystack(filterItem) {
            const raw = [filterItem.reason, filterItem.original_description].filter(Boolean).join(" ").toLowerCase();
            return normalizeArabic(raw);
          }
          const ARABIC_RE = /[؀-ۿ]/;
          const WORD_BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}])";
          const WORD_BOUNDARY_AFTER = "(?![\\p{L}\\p{N}])";
          const ARABIC_PREFIX = "(?:[وف]?(?:[بلك]?ال|لل|[بلك])?)";
          const NO_KAF_PREFIX = new Set(["بيرة", "بيره"].map(normalizeArabic));
          function escapeRegex(s) {
            return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          }
          const regexCache = /* @__PURE__ */ new Map();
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
          function belongsOnlyTo(filterItem, groupKey, subKey) {
            const parts = classify(filterItem);
            if (parts.length !== 1 || parts[0].groupKey !== groupKey) return false;
            if (subKey === void 0) return true;
            const keys = parts[0].subKeys;
            return keys.length === 0 ? subKey === OTHER_SUBKEY : keys.length === 1 && keys[0] === subKey;
          }
          function groupAllows(groupSettings, subKeys) {
            if (!groupSettings || groupSettings.enabled === false) return false;
            if (!subKeys.length) return true;
            const subs = groupSettings.subs || {};
            return subKeys.some((k) => subs[k] !== false);
          }
          function isUnverifiedAllowed(filterItem, settings) {
            return !(filterItem && filterItem.verified === false) || !!(settings && settings.communityUnverified === true);
          }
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
            const set = /* @__PURE__ */ new Set();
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
          const SYNC_OFFER_S = 2, SYNC_MISMATCH_S = 60;
          function syncDecision(videoDuration, runtimeSec, hasUserOffset, scale) {
            const d = Number(videoDuration) * (Number(scale) > 0 ? Number(scale) : 1), r = Number(runtimeSec);
            if (hasUserOffset || !(d > 0) || !isFinite(d) || !(r > 0)) return { status: "ok", diff: 0 };
            const diff = d - r;
            const abs = Math.abs(diff);
            return { status: abs > SYNC_MISMATCH_S ? "mismatch" : abs > SYNC_OFFER_S ? "offer" : "ok", diff: Math.round(diff * 10) / 10 };
          }
          const NTSC_FILM = 24e3 / 1001;
          const RELEASES = {
            webdl: { fps: NTSC_FILM, ar: "WEB-DL / WEBRip / منصة بث", en: "WEB-DL / WEBRip / streaming" },
            bluray: { fps: NTSC_FILM, ar: "Blu-ray / BDRip / BRRip", en: "Blu-ray / BDRip / BRRip" },
            bluray24: { fps: 24, ar: "Blu-ray بسرعة 24.000", en: "Blu-ray at 24.000 fps" },
            dvd_ntsc: { fps: NTSC_FILM, ar: "DVD أمريكي (NTSC)", en: "DVD (NTSC)" },
            dvd_pal: { fps: 25, ar: "DVD / تلفزيون أوروبي (PAL 25)", en: "DVD / TV (PAL, 25 fps)" }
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
              SCHEMA[groupKey].subcategories.forEach((s) => {
                subs[s.key] = true;
              });
              defaults[groupKey] = { enabled: true, subs };
            });
            return defaults;
          }
          function categorizeFiltersDetailed(filters) {
            const result = {};
            GROUP_KEYS.forEach((groupKey) => {
              const group = SCHEMA[groupKey];
              const bySub = {};
              group.subcategories.forEach((s) => {
                bySub[s.key] = [];
              });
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
            GROUP_KEYS.forEach((g) => {
              out[g] = { label: SCHEMA[g].unitLabel, verb: SCHEMA[g].verb, items: d[g].items };
            });
            return out;
          }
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
          function toggleTitleGroupStore(filters, disabledStore, groupKey, enable) {
            const store = JSON.parse(JSON.stringify(disabledStore || {}));
            const grp = titleGroupStates(filters, store, null).find((x) => x.g === groupKey);
            if (!grp) return store;
            const turnOn = enable === void 0 ? !grp.on : !!enable;
            grp.items.forEach((f) => {
              const m = store[f.__key] || (store[f.__key] = {});
              if (turnOn) delete m[f.id];
              else m[f.id] = true;
              if (!Object.keys(m).length) delete store[f.__key];
            });
            return store;
          }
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
          function num(v) {
            if (v === null || v === void 0 || v === "") return NaN;
            const n = typeof v === "number" ? v : parseFloat(v);
            return isFinite(n) ? n : NaN;
          }
          function timing(f) {
            const start = num(f.start_time !== void 0 ? f.start_time : f.start);
            const end = num(f.end_time !== void 0 ? f.end_time : f.end);
            if (!isFinite(start) || !isFinite(end) || end < start) return null;
            return { start, end, endValid: true };
          }
          function actionOf(f) {
            return String(f.action_type || f.action || "").toLowerCase().trim();
          }
          function resolveActiveFilters(filters, time, opts) {
            const o = opts || {};
            const disabled = o.disabledIds || {};
            const lead = o.lead || 0;
            const muteLead = o.muteLead !== void 0 ? o.muteLead : lead;
            const result = { skip: null, blur: null, mute: null, any: false, near: false };
            (filters || []).forEach((f) => {
              if (!f || disabled[f.id]) return;
              if (o.audioLang && !filterMatchesLang(f, o.audioLang)) return;
              const tm = timing(f);
              if (!tm) return;
              const allowed = f.source === "sponsorblock" || f.source === "youtube-captions" || shouldFilter(f, o.settings);
              if (o.nearWindow && tm.start - time > -1 && tm.start - time < o.nearWindow && allowed) result.near = true;
              if (!allowed) return;
              const a = actionOf(f);
              if (time < tm.start - (a === "mute" ? muteLead : lead) || time > tm.end) return;
              if (a === "skip") {
                if (tm.end > time && (!result.skip || tm.end > timing(result.skip).end)) result.skip = f;
              } else if (a === "blur" || a === "partial_blur") {
                if (!result.blur || actionOf(result.blur) === "partial_blur" && a === "blur") result.blur = f;
              } else if (a === "mute") {
                if (!result.mute) result.mute = f;
              }
            });
            result.any = !!(result.skip || result.blur || result.mute);
            if (result.any) result.near = true;
            return result;
          }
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
            YT_SKIP_OPTIONS.forEach((x) => {
              o[x.key] = true;
            });
            return o;
          }
          function ytSkipCategories(ytSkip) {
            const on = Object.assign(defaultYtSkip(), ytSkip || {});
            return YT_SKIP_OPTIONS.filter((x) => on[x.key] !== false).reduce((a, x) => a.concat(x.sb), []);
          }
          function sponsorBlockUrl(hashPrefix, categories) {
            return SPONSORBLOCK_API + encodeURIComponent(hashPrefix) + "?categories=" + encodeURIComponent(JSON.stringify(categories)) + "&actionTypes=" + encodeURIComponent(JSON.stringify(["skip"]));
          }
          function sponsorBlockToFilters(answer, videoId, ytSkip) {
            const cats = new Set(ytSkipCategories(ytSkip));
            const entry = (Array.isArray(answer) ? answer : []).find((x) => x && x.videoID === videoId);
            const out = [];
            (entry && entry.segments || []).forEach((sg) => {
              if (!sg || !cats.has(sg.category) || sg.actionType && sg.actionType !== "skip") return;
              const seg = sg.segment || [];
              const start = Number(seg[0]), end = Number(seg[1]);
              if (!isFinite(start) || !isFinite(end) || end - start < 0.5) return;
              const opt = YT_SKIP_OPTIONS.find((x) => x.sb.indexOf(sg.category) !== -1);
              out.push({
                id: "sb-" + (sg.UUID || sg.category + "-" + start),
                start,
                end,
                action_type: "skip",
                category: "youtube",
                original_description: opt ? opt.label : sg.category,
                source: "sponsorblock"
              });
            });
            return out.sort((a, b) => a.start - b.start);
          }
          const REMINDER_PATTERNS = [
            /\bsubscribe\b/,
            /\b(hit|smash|tap|press|click|leave|drop|give)( that| the| a| us a| me a)? (like|thumbs up)\b/,
            /\blike (button|and subscribe|the video)\b/,
            /\b(notification|notifications) (bell|on)\b/,
            /\b(ring|hit|click|tap) (the|that) bell\b/,
            /\bturn on (post )?notifications\b/,
            /(^|\s)[وف]?(اشترك|اشتركوا|اشتركو|اشتركي)(\s+(في|فى|ب)\s*(ال)?قنا(ه|ة))?(\s|$)/,
            /(^|\s)[وف]?(سبسكرايب|سابسكرايب|سبسكرايبوا)(\s|$)/,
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
            (json && json.events || []).forEach((ev) => {
              if (!ev || !ev.segs || !ev.segs.length) return;
              const text = ev.segs.map((sg) => sg.utf8 || "").join("").replace(/\n/g, " ").trim();
              if (!text) return;
              const start = (ev.tStartMs || 0) / 1e3;
              const end = start + (ev.dDurationMs || 0) / 1e3;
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
              id: "cap-" + Math.round(sg.start * 10),
              start: sg.start,
              end: sg.end,
              action_type: "skip",
              category: "youtube",
              original_description: "طلب الاشتراك أو اللايك: " + String(sg.text || "").slice(0, 80),
              source: "youtube-captions"
            }));
          }
          const MIN_TITLE_DURATION_S = 30;
          const AD_CONTAINER_SELECTOR = ".ad-showing, .ad-interrupting, .ytp-ad-module, .ytp-ad-player-overlay, .video-ads, [class~='ad-container'], [id~='ad-container']";
          function isAdOrPreviewVideo(video) {
            try {
              const d = video.duration;
              if (typeof d === "number" && isFinite(d) && d > 0 && d < MIN_TITLE_DURATION_S) return true;
              if (typeof video.closest === "function" && video.closest(AD_CONTAINER_SELECTOR)) return true;
            } catch (e) {
            }
            return false;
          }
          function titleVideoCandidates(videos) {
            return Array.from(videos || []).filter((video) => {
              try {
                if (video.offsetWidth === 0 || video.offsetHeight === 0) return false;
                return !isAdOrPreviewVideo(video);
              } catch (e) {
                return false;
              }
            });
          }
          function createMuteArbiter(io) {
            const sources = /* @__PURE__ */ new Set();
            let weMuted = false;
            let userMuted = false;
            return {
              acquire(src) {
                sources.add(src);
                if (!weMuted && !io.isMuted()) {
                  io.mute();
                  weMuted = true;
                }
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
              holding(src) {
                return src ? sources.has(src) : sources.size > 0;
              },
              get weMuted() {
                return weMuted;
              },
              get userMuted() {
                return userMuted;
              }
            };
          }
          const STREMIO_ID_RE = /^tt\d{7,9}(?::\d+:\d+)?$/i;
          const STREMIO_BARE_RE = /^tt\d{7,9}$/i;
          function normalizeId(raw) {
            return String(raw == null ? "" : raw).trim().replace(/%3A/gi, ":");
          }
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
            try {
              u = decodeURIComponent(u);
            } catch (e) {
            }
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
            let found = onPlatform.filter(([, it]) => {
              const e = platformEntry(it.platforms, platform);
              return e.id != null && String(e.id) === movieId;
            });
            if (!found.length) found = onPlatform.filter(([, it]) => {
              const e = platformEntry(it.platforms, platform);
              return !!e.url && idAppearsAsWholeSegment(e.url, movieId);
            });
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
            const seen = /* @__PURE__ */ new Set();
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
                const itemImdb = normalizeId(it.imdb_id || it.imdbId || st && st.id).toLowerCase();
                if (itemImdb && (itemImdb === ids.imdb || !ids.imdb.includes(":") && itemImdb === ids.imdb && it.type !== "episode")) {
                  addHit(key, it, "imdb");
                  continue;
                }
              }
              if (ids.tmdb) {
                const tmdbEntry = platformEntry(it.platforms, "tmdb");
                const itemTmdb = normalizeId(it.tmdb_id || it.tmdbId || tmdbEntry && tmdbEntry.id);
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
          function validateLibrary(lib) {
            const errors = [];
            if (!lib || typeof lib !== "object" || Array.isArray(lib)) return { ok: false, errors: ["root is not an object"] };
            const keys = Object.keys(lib);
            if (!keys.length) errors.push("library is empty");
            keys.forEach((key) => {
              const item = lib[key];
              if (!item || typeof item !== "object" || Array.isArray(item)) {
                errors.push(key + ": item is not an object");
                return;
              }
              if (item.filters === void 0 || item.filters === null || item.filters === "") return;
              if (!Array.isArray(item.filters)) {
                errors.push(key + ": filters is not an array");
                return;
              }
              const seen = /* @__PURE__ */ new Set();
              item.filters.forEach((f, i) => {
                const where = key + "#" + i;
                if (!f || typeof f !== "object") {
                  errors.push(where + ": filter is not an object");
                  return;
                }
                const id = f.id;
                if (id === void 0 || id === null || id === "") errors.push(where + ": missing id");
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
          const api = {
            SUBCATEGORY_SCHEMA: SCHEMA,
            GROUP_KEYS,
            OTHER_SUBKEY,
            normalizeToGroupKey,
            groupsOf,
            normalizeArabic,
            buildHaystack,
            keywordInText,
            keywordMatches,
            matchSubcategory,
            classify,
            matchAllSubcategories,
            belongsOnlyTo,
            isUnverifiedAllowed,
            withCommunityFlag,
            syncDecision,
            SYNC_OFFER_S,
            SYNC_MISMATCH_S,
            RELEASES,
            RELEASE_KEYS,
            normalizeRelease,
            releaseScale,
            guessRelease,
            shouldFilter,
            FILTER_LANGS,
            normalizeFilterLang,
            filterMatchesLang,
            availableFilterLangs,
            buildDefaultSettings,
            categorizeFiltersDetailed,
            categorizeFilters,
            titleGroupStates,
            toggleTitleGroupStore,
            subtitleCategoryEnabled,
            timing,
            actionOf,
            resolveActiveFilters,
            createMuteArbiter,
            validateLibrary,
            isAdOrPreviewVideo,
            titleVideoCandidates,
            normalizeId,
            findLibraryItem,
            findLibraryItemByKey,
            idAppearsAsWholeSegment,
            isDirectMediaUrl,
            extractExternalIdsFromUrl,
            suggestLibraryItemsForUrl,
            YT_SKIP_OPTIONS,
            defaultYtSkip,
            ytSkipCategories,
            sponsorBlockUrl,
            sponsorBlockToFilters,
            isReminderText,
            captionReminderSegments,
            captionReminderFilters
          };
          if (root) root.SalikFilterCore = api;
          if (typeof module === "object" && module && module.exports) module.exports = api;
        })(typeof globalThis !== "undefined" ? globalThis : this);
        ;
        window.__salikIsolatedLoaded = true;
        console.log("Salik Engine: Isolated Brain Active.");
        const NAZAFA_NONCE = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2);
        function broadcastToAllFrames(message) {
          const signed = Object.assign({}, message, { nonce: NAZAFA_NONCE });
          window.postMessage(signed, "*");
          document.querySelectorAll("iframe").forEach((f) => {
            try {
              f.contentWindow.postMessage(signed, "*");
            } catch (e) {
            }
          });
        }
        function nazafaSendHello() {
          try {
            window.postMessage({ type: "NAZAFA_HELLO", nonce: NAZAFA_NONCE }, "*");
          } catch (e) {
          }
        }
        window.addEventListener("message", (event) => {
          if (event.source === window && event.data && event.data.type === "NAZAFA_MAIN_READY") nazafaSendHello();
        });
        nazafaSendHello();
        function nazafaContextAlive() {
          try {
            return !!(chrome.runtime && chrome.runtime.id);
          } catch (e) {
            return false;
          }
        }
        window.addEventListener("message", (event) => {
          if (!event.data || event.data.type !== "NAZAFA_SYNC_FILTERS") return;
          window.activeFilters = event.data.filters || [];
          currentLibraryKey = event.data.libraryKey || currentLibraryKey;
          disabledFilterIds = event.data.disabledFilterIds || disabledFilterIds;
          currentItemPlatforms = event.data.platforms || currentItemPlatforms;
          if (event.data.sync !== void 0) currentItemSync = event.data.sync;
        });
        let disneyPlayheadSeconds = null;
        let disneyPlayheadReceivedAt = null;
        let disneyPlayheadVideoTimeAtReceipt = null;
        let nazafaLoggedFirstDisneyPlayhead = false;
        let nazafaLoggedNoActiveFilters = false;
        let nazafaLoggedNoDisneyPlayheadYet = false;
        const nazafaScriptStartedAt = Date.now();
        window.addEventListener("message", (event) => {
          if (!event.data || event.data.type !== "NAZAFA_DISNEY_PLAYHEAD") return;
          disneyPlayheadSeconds = event.data.seconds;
          disneyPlayheadReceivedAt = Date.now();
          nazafaLoggedFirstDisneyPlayhead = true;
          try {
            const v = getActiveVideoElement();
            disneyPlayheadVideoTimeAtReceipt = v ? v.currentTime : null;
          } catch (e) {
            disneyPlayheadVideoTimeAtReceipt = null;
          }
        });
        let disneyLivePositionSeconds = null;
        let disneyLivePositionReceivedAt = null;
        window.addEventListener("message", (event) => {
          if (!event.data || event.data.type !== "NAZAFA_DISNEY_LIVE_POSITION") return;
          disneyLivePositionSeconds = event.data.seconds;
          disneyLivePositionReceivedAt = Date.now();
        });
        let amazonLiveEpisodeId = null;
        window.addEventListener("message", (event) => {
          if (!event.data || event.data.type !== "NAZAFA_AMAZON_LIVE_EPISODE_ID") return;
          if (event.data.id && event.data.id !== amazonLiveEpisodeId) {
            amazonLiveEpisodeId = event.data.id;
            currentMovieId = null;
          }
        });
        let appleTVLiveEpisodeId = null;
        window.addEventListener("message", (event) => {
          if (!event.data || event.data.type !== "NAZAFA_APPLETV_LIVE_EPISODE_ID") return;
          if (event.data.id && event.data.id !== appleTVLiveEpisodeId) {
            appleTVLiveEpisodeId = event.data.id;
            currentMovieId = null;
            console.log("🍎 Nazafa AppleTV: اتلقط externalId حي للحلقة (من main.script.js):", event.data.id);
          }
        });
        chrome.runtime.onMessage.addListener((request) => {
          if (request.type !== "NAZAFA_APPLETV_LIVE_EPISODE_ID_FROM_BG") return;
          if (request.id && request.id !== appleTVLiveEpisodeId) {
            appleTVLiveEpisodeId = request.id;
            currentMovieId = null;
            console.log("🍎 Nazafa AppleTV: اتلقط externalId حي للحلقة (من الـ background):", request.id);
          }
        });
        let currentMovieId = null;
        let currentLibraryKey = null;
        let forcedLibraryKey = null;
        let currentItemPlatforms = {};
        let currentItemSync = null;
        let currentEpisodeNumber = 1;
        let activeFilters = [];
        let disabledFilterIds = {};
        let isExecutingAction = false;
        let lastCheckTime = 0;
        let nazafaNearFilter = false;
        const NAZAFA_ACTION_LEAD_S = 0.3;
        const NAZAFA_MUTE_LEAD_S = 0.1;
        const NAZAFA_NEAR_WINDOW_S = 3;
        let nazafaLastMatchedFilterId = null;
        let isPremium = true;
        let lastSubscriptionCheckTime = 0;
        const SUBSCRIPTION_RECHECK_INTERVAL_MS = 5 * 60 * 1e3;
        function refreshLocalSubscriptionFlag() {
          chrome.runtime.sendMessage({ type: "GET_SUBSCRIPTION_STATUS" }, (response) => {
            if (chrome.runtime.lastError) return;
            const wasPremium = isPremium;
            isPremium = true;
            if (wasPremium && !isPremium) {
              window.activeFilters = [];
              broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unmute" });
              broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unblur" });
              console.warn("🔒 Nazafa: انتهت صلاحية الاشتراك، تم إيقاف الفلترة.");
            }
          });
        }
        chrome.runtime.onMessage.addListener((request) => {
          if (request.type === "SUBSCRIPTION_STATUS_CHANGED") {
            isPremium = true;
            if (!isPremium) {
              window.activeFilters = [];
              broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unmute" });
              broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unblur" });
            }
          }
        });
        const NazafaCore = globalThis.SalikFilterCore;
        function nazafaShouldFilterItem(filterItem) {
          return NazafaCore.shouldFilter(filterItem, filterSettings);
        }
        function nazafaBuildDefaultFilterSettings() {
          return NazafaCore.buildDefaultSettings();
        }
        let filterSettings = nazafaBuildDefaultFilterSettings();
        let userSettings = { nudity: true, violence: true, language: true, substance: true };
        let nazafaSubtitleCensorEnabled = true;
        let nazafaYtAutoMuteEnabled = true;
        function broadcastSubtitleCensorSetting() {
          const insultsEnabled = !!(filterSettings.language && filterSettings.language.enabled !== false && filterSettings.language.subs && filterSettings.language.subs.insults !== false);
          const groups = {};
          const subs = {};
          Object.keys(filterSettings).forEach((g) => {
            groups[g] = filterSettings[g].enabled !== false;
            subs[g] = Object.assign({}, filterSettings[g].subs || {});
          });
          broadcastToAllFrames({ type: "NAZAFA_SUBTITLE_CENSOR_SETTING", enabled: nazafaSubtitleCensorEnabled, insultsEnabled, ytAutoMute: nazafaYtAutoMuteEnabled, groups, subs });
        }
        chrome.storage.sync.get(["nazafaSubtitleCensorEnabled", "nazafaYtAutoMuteEnabled"], (res) => {
          if (res.nazafaSubtitleCensorEnabled !== void 0) nazafaSubtitleCensorEnabled = res.nazafaSubtitleCensorEnabled;
          if (res.nazafaYtAutoMuteEnabled !== void 0) nazafaYtAutoMuteEnabled = res.nazafaYtAutoMuteEnabled;
          broadcastSubtitleCensorSetting();
        });
        chrome.storage.sync.get(["salikCommunityUnverified"], (res) => {
          NazafaCore.withCommunityFlag(filterSettings, res.salikCommunityUnverified === true);
        });
        chrome.storage.sync.get(["nazafaFilterSettings", "filter_nudity", "filter_violence", "filter_language", "filter_substance"], (res) => {
          if (res.nazafaFilterSettings) {
            for (const groupKey of Object.keys(filterSettings)) {
              const g = res.nazafaFilterSettings[groupKey];
              if (!g) continue;
              if (g.enabled !== void 0) filterSettings[groupKey].enabled = g.enabled;
              if (g.subs) Object.assign(filterSettings[groupKey].subs, g.subs);
            }
          } else {
            if (res.filter_nudity !== void 0) filterSettings.nudity.enabled = res.filter_nudity;
            if (res.filter_violence !== void 0) filterSettings.violence.enabled = res.filter_violence;
            if (res.filter_language !== void 0) filterSettings.language.enabled = res.filter_language;
            if (res.filter_substance !== void 0) filterSettings.substance.enabled = res.filter_substance;
          }
          for (const groupKey of Object.keys(filterSettings)) userSettings[groupKey] = filterSettings[groupKey].enabled;
          userSettings.insults = !!(filterSettings.language && filterSettings.language.subs && filterSettings.language.subs.insults !== false);
          broadcastSubtitleCensorSetting();
        });
        let nazafaYtSkip = NazafaCore.defaultYtSkip();
        let nazafaSbVideoId = null;
        let nazafaSbAnswer = null;
        let nazafaSbFilters = [];
        let nazafaCaptionSkips = { videoId: null, segments: [] };
        function nazafaRebuildSbFilters() {
          const sb = nazafaSbAnswer ? NazafaCore.sponsorBlockToFilters(nazafaSbAnswer, nazafaSbVideoId, nazafaYtSkip) : [];
          const caps = nazafaCaptionSkips.videoId && nazafaCaptionSkips.videoId === nazafaSbVideoId ? NazafaCore.captionReminderFilters(nazafaCaptionSkips.segments, nazafaYtSkip) : [];
          nazafaSbFilters = sb.concat(caps);
        }
        window.addEventListener("message", (event) => {
          const d = event.data;
          if (event.source !== window || !d || d.type !== "NAZAFA_YT_CAPTION_SKIPS" || typeof d.videoId !== "string" || !Array.isArray(d.segments)) return;
          nazafaCaptionSkips = { videoId: d.videoId, segments: d.segments.slice(0, 50).map((s) => ({ start: Number(s.start), end: Number(s.end), text: String(s.text || "") })) };
          nazafaRebuildSbFilters();
        });
        async function nazafaSha256Prefix(text) {
          const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
          return Array.from(new Uint8Array(d)).slice(0, 2).map((b) => b.toString(16).padStart(2, "0")).join("");
        }
        function nazafaLoadSponsorBlock(videoId) {
          if (videoId === nazafaSbVideoId) return;
          nazafaSbVideoId = videoId;
          nazafaSbAnswer = null;
          nazafaRebuildSbFilters();
          if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
          nazafaSha256Prefix(videoId).then((prefix) => {
            chrome.runtime.sendMessage({ type: "FETCH_SPONSORBLOCK", prefix, categories: NazafaCore.ytSkipCategories(NazafaCore.defaultYtSkip()) }, (res) => {
              if (chrome.runtime.lastError || !res || !res.success || nazafaSbVideoId !== videoId) return;
              nazafaSbAnswer = res.data;
              nazafaRebuildSbFilters();
              if (nazafaSbFilters.length) console.log("⏭️ Salik: " + nazafaSbFilters.length + " YouTube segment(s) to skip (SponsorBlock)");
            });
          }).catch(() => {
          });
        }
        chrome.storage.sync.get(["nazafaYtSkip"], (res) => {
          if (res && res.nazafaYtSkip) nazafaYtSkip = Object.assign(NazafaCore.defaultYtSkip(), res.nazafaYtSkip);
          nazafaRebuildSbFilters();
        });
        chrome.runtime.onMessage.addListener((request) => {
          if (request.type !== "UPDATE_YT_SKIP_SETTING") return;
          nazafaYtSkip = Object.assign(NazafaCore.defaultYtSkip(), request.value || {});
          nazafaRebuildSbFilters();
        });
        let lastReportedDurationMinutes = null;
        function reportVideoDurationIfChanged(video) {
          try {
            if (!video || !isFinite(video.duration) || video.duration <= 0) return;
            const minutes = Math.round(video.duration / 60 * 10) / 10;
            if (minutes === lastReportedDurationMinutes) return;
            lastReportedDurationMinutes = minutes;
            chrome.storage.local.set({ nazafaVideoDurationMinutes: minutes });
          } catch (e) {
          }
        }
        function loadDisabledFiltersForCurrentItem() {
          if (!currentLibraryKey) {
            disabledFilterIds = {};
            return;
          }
          chrome.storage.local.get(["disabledFilters"], (res) => {
            const all = res.disabledFilters || {};
            disabledFilterIds = all[currentLibraryKey] || {};
          });
        }
        chrome.runtime.onMessage.addListener((request) => {
          if (request.type === "UPDATE_COMMUNITY_UNVERIFIED") {
            NazafaCore.withCommunityFlag(filterSettings, !!request.enabled);
          }
          if (request.type === "UPDATE_FILTER_SETTINGS") {
            userSettings[request.category] = request.enabled;
            if (filterSettings[request.category]) filterSettings[request.category].enabled = request.enabled;
            broadcastSubtitleCensorSetting();
          }
          if (request.type === "UPDATE_SUBCATEGORY_SETTINGS" && filterSettings[request.category]) {
            filterSettings[request.category].subs[request.subKey] = request.enabled;
            if (request.category === "language" && request.subKey === "insults") userSettings.insults = !!request.enabled;
            broadcastSubtitleCensorSetting();
          }
          if (request.type === "UPDATE_SUBTITLE_CENSOR_SETTING") {
            nazafaSubtitleCensorEnabled = !!request.enabled;
            broadcastSubtitleCensorSetting();
          }
          if (request.type === "UPDATE_YT_AUTOMUTE_SETTING") {
            nazafaYtAutoMuteEnabled = !!request.enabled;
            broadcastSubtitleCensorSetting();
          }
          if (request.type === "UPDATE_DISABLED_FILTERS" && request.itemKey === currentLibraryKey) {
            if (request.enabled) {
              delete disabledFilterIds[request.filterId];
            } else {
              disabledFilterIds[request.filterId] = true;
            }
          }
        });
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
          if (request.type === "NAZAFA_GET_CURRENT_ITEM") {
            sendResponse({ movieId: currentMovieId, platform: detectPlatform(), libraryKey: currentLibraryKey, forcedLibraryKey });
            return;
          }
          if (request.type === "NAZAFA_FORCE_LIBRARY_KEY") {
            const key = String(request.libraryKey || "").trim();
            if (key) {
              forcedLibraryKey = key;
              currentMovieId = "__forced__:" + key;
              fetchFiltersFromBackground("__custom__", currentEpisodeNumber);
              sendResponse({ success: true, libraryKey: key });
            } else {
              forcedLibraryKey = null;
              currentMovieId = null;
              currentLibraryKey = null;
              window.activeFilters = [];
              currentItemPlatforms = {};
              currentItemSync = null;
              disabledFilterIds = {};
              nazafaReleaseEngineState();
              broadcastToAllFrames({ type: "NAZAFA_SYNC_FILTERS", filters: [], libraryKey: null, disabledFilterIds: {}, platforms: {} });
              sendResponse({ success: true, cleared: true });
            }
            return;
          }
        });
        function detectPlatform() {
          const host = window.location.hostname.toLowerCase();
          if (host.includes("netflix")) return "netflix";
          if (host.includes("osnplus") || host.includes("osn")) return "osnplus";
          if (host.includes("yango")) return "yango";
          if (host.includes("disneyplus") || host.includes("disney")) return "disney";
          if (host.includes("primevideo") || host.includes("amazon")) return "amazon";
          if (host.includes("shahid")) return "shahid";
          if (host.includes("watchit")) return "watchit";
          if (host.includes("youtube")) return "youtube";
          if (host.includes("starzplay")) return "starzplay";
          if (host.includes("jawwy")) return "jawwy";
          if (host.includes("stctv")) return "stctv";
          if (host.includes("dailymotion") || host.includes("dai.ly")) return "dailymotion";
          if (host.includes("tod.tv")) return "tod";
          if (host.includes("beinconnect") || host.includes("bein")) return "beinconnect";
          if (host.includes("tv.apple.com")) return "appletv";
          if (host.includes("stremio")) return "stremio";
          try {
            if (window.__SALIK_STREMIO_ORIGIN && location.origin === window.__SALIK_STREMIO_ORIGIN) return "stremio";
          } catch (e) {
          }
          return "general";
        }
        function extractStremioId(rawUrl) {
          const u = String(rawUrl || "").replace(/%3A/gi, ":");
          const m = u.match(/\/(?:movie|series)\/(tt\d{7,9})(?:\/(tt\d{7,9}(?::\d+:\d+)?))?/i);
          if (m) return m[2] || m[1];
          const ep = u.match(/(tt\d{7,9}:\d+:\d+)/i);
          if (ep) return ep[1];
          const t = u.match(/(tt\d{7,9})/i);
          return t ? t[1] : null;
        }
        function getMovieId() {
          const url = window.location.href;
          const hashIndex = url.indexOf("#");
          const pathname = hashIndex !== -1 ? url.slice(hashIndex + 1).split("?")[0] : window.location.pathname;
          let detectedId = null;
          if (window.location.hostname.toLowerCase().includes("stremio") || detectPlatform() === "stremio") {
            const sid = extractStremioId(url);
            if (sid) return sid;
          }
          try {
            if (detectPlatform() === "watchit") {
              const watchitEpisodeMatch = pathname.match(/\/(?:movies|series)\/(?:\d+\/)*(\d+)/i);
              if (watchitEpisodeMatch && watchitEpisodeMatch[1]) return watchitEpisodeMatch[1];
            }
            if (detectPlatform() === "shahid") {
              const shahidMatch = pathname.match(/(?:movie|series|show|episode|season|id)-(\d{5,})/i);
              return shahidMatch ? shahidMatch[1] : null;
            }
            const youtubeMatch = url.match(/[?&]v=([a-zA-Z0-9_-]{6,15})/i) || url.match(/youtu\.be\/([a-zA-Z0-9_-]{6,15})/i) || pathname.match(/\/shorts\/([a-zA-Z0-9_-]{6,15})/i);
            if (youtubeMatch && youtubeMatch[1]) return youtubeMatch[1];
            const dailymotionMatch = url.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/i) || url.match(/dai\.ly\/([a-zA-Z0-9]+)/i) || url.match(/[?&]video=([a-zA-Z0-9]+)/i);
            if (dailymotionMatch && dailymotionMatch[1]) return dailymotionMatch[1];
            const disneyPlayMatch = pathname.match(/\/play\/([a-f0-9-]{36})/i);
            if (disneyPlayMatch && disneyPlayMatch[1]) return disneyPlayMatch[1];
            const disneyEntityMatch = pathname.match(/entity-([a-f0-9-]{36})/i);
            if (disneyEntityMatch && disneyEntityMatch[1]) return disneyEntityMatch[1];
            const hashMatch = url.match(/\/([a-f0-9]{24,40})\b/i);
            if (hashMatch && hashMatch[1]) return hashMatch[1].trim();
            const titleMatch = pathname.match(/\/title\/([a-zA-Z0-9_-]+)/i);
            if (titleMatch && titleMatch[1]) return titleMatch[1].trim();
            const watchMatch = pathname.match(/(?:watch|video|play|series|movie)\/(\d+)/i);
            if (watchMatch && watchMatch[1]) return watchMatch[1];
            const pluralIdMatch = pathname.match(/\/(?:movies|series)\/(\d+)(?:\/|$)/i);
            if (pluralIdMatch && pluralIdMatch[1]) return pluralIdMatch[1];
            const osnMatch = pathname.match(/\/(?:movie|series|episode)\/[^\/]+-(\d{4,})/i);
            if (osnMatch && osnMatch[1]) return osnMatch[1];
            const dashIdMatch = pathname.match(/(?:movie|series|id)-(\d+)/i);
            if (dashIdMatch && dashIdMatch[1]) return dashIdMatch[1];
            const trailingDashIdMatch = pathname.match(/-(\d+)\/?$/);
            if (trailingDashIdMatch && trailingDashIdMatch[1]) return trailingDashIdMatch[1];
            const amazonIdMatch = pathname.match(/\/(?:title|detail)\/([a-zA-Z0-9_-]{10,40})/i) || url.match(/gti=([^&]+)/);
            if (amazonIdMatch && amazonIdMatch[1]) return amazonIdMatch[1].trim();
            const appleMatch = url.match(/(umc\.cmc\.[a-z0-9]+)/i);
            if (appleMatch && appleMatch[1]) return appleMatch[1];
            const disneyMatch = pathname.match(/\/movies\/[^\/]+\/([a-z0-9]+)/i);
            if (disneyMatch && disneyMatch[1]) return disneyMatch[1];
            const stremioId = extractStremioId(url);
            if (stremioId) return stremioId;
            if (detectPlatform() === "general") return detectedId;
            const trailingIdMatch = pathname.match(/\/(\d+)\/?$/);
            if (trailingIdMatch && trailingIdMatch[1]) return trailingIdMatch[1];
            const genericNumericSegmentMatch = pathname.match(/\/(\d{6,})(?:\/|$)/);
            if (genericNumericSegmentMatch && genericNumericSegmentMatch[1]) return genericNumericSegmentMatch[1];
            const NON_ID_TRAILING_WORDS = /* @__PURE__ */ new Set(["watch", "play", "player", "details", "detail", "stream", "streaming", "view", "index", "home", "movies", "movie", "series", "shows", "show", "search", "browse", "explore", "discover", "live", "kids", "categories", "category", "genres", "genre", "profile", "profiles", "account", "settings", "login", "signin", "signup", "subscribe", "favorites", "watchlist", "mylist", "my-list", "library", "channels", "sports", "news", "originals"]);
            const genericTrailingSlugMatch = pathname.match(/\/([a-zA-Z0-9_-]{4,40})\/?$/);
            if (genericTrailingSlugMatch && genericTrailingSlugMatch[1] && !NON_ID_TRAILING_WORDS.has(genericTrailingSlugMatch[1].toLowerCase())) {
              return genericTrailingSlugMatch[1];
            }
          } catch (e) {
            console.error("❌ Nazafa Brain: Error parsing URL for ID", e);
          }
          return detectedId;
        }
        function extractEpisodeNumberFromDOM() {
          const n = nazafaDomEpisodeOrNull();
          return n !== null ? n : currentEpisodeNumber;
        }
        function nazafaDomEpisodeOrNull() {
          try {
            const selectors = [".f1v67gbe", ".skip-text", '[data-automation-id="player-title"]', ".playback-title"];
            for (let selector of selectors) {
              const element = document.querySelector(selector);
              if (element && element.textContent) {
                const text = element.textContent.toLowerCase();
                const match = text.match(/(?:episode|ep|الحلقة|حلقة)\s*(\d+)/i) || text.match(/\be(\d+)\b/i);
                if (match && match[1]) return parseInt(match[1], 10);
              }
            }
          } catch (e) {
          }
          return null;
        }
        function getActiveVideoElement() {
          const videos = Array.from(document.querySelectorAll("video"));
          if (videos.length === 0) return null;
          const realVideos = NazafaCore.titleVideoCandidates(videos);
          if (realVideos.length === 0) return null;
          if (realVideos.length === 1) return realVideos[0];
          return realVideos.sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
        }
        function fetchFiltersFromBackground(movieId, episodeNumber) {
          chrome.runtime.sendMessage({
            type: "FETCH_FILTERS_BACKGROUND",
            movieId,
            episode: episodeNumber,
            platform: detectPlatform(),
            domEpisode: nazafaDomEpisodeOrNull(),
            pageUrl: location.href,
            forcedLibraryKey: forcedLibraryKey || void 0
          }, (response) => {
            if (chrome.runtime.lastError) {
              setTimeout(() => {
                if (currentMovieId === movieId) currentMovieId = null;
              }, 3e3);
              return;
            }
            if (response && response.success) {
              window.activeFilters = response.data.filters || [];
              currentLibraryKey = response.data._libraryKey || movieId;
              if (response.forced && response.data._libraryKey) {
                forcedLibraryKey = response.data._libraryKey;
                currentMovieId = "__forced__:" + response.data._libraryKey;
              }
              currentItemPlatforms = response.data.platforms || {};
              currentItemSync = response.data.sync || null;
              loadDisabledFiltersForCurrentItem();
              broadcastToAllFrames({
                type: "NAZAFA_SYNC_FILTERS",
                filters: window.activeFilters,
                libraryKey: currentLibraryKey,
                disabledFilterIds,
                platforms: currentItemPlatforms,
                sync: currentItemSync
              });
              broadcastSubtitleCensorSetting();
            } else if (response && response.error === "SUBSCRIPTION_REQUIRED") {
              window.activeFilters = [];
            } else {
              window.activeFilters = [];
              currentLibraryKey = null;
              currentItemPlatforms = {};
              currentItemSync = null;
              disabledFilterIds = {};
              broadcastToAllFrames({
                type: "NAZAFA_SYNC_FILTERS",
                filters: [],
                libraryKey: null,
                disabledFilterIds: {},
                platforms: {}
              });
            }
          });
        }
        function brainLoop(timestamp) {
          if (!nazafaContextAlive()) {
            console.log("Nazafa: extension context gone (updated or removed), engine stopped in this copy.");
            return;
          }
          if (timestamp - lastCheckTime > 300) {
            lastCheckTime = timestamp;
            if (!isPremium) {
              if (timestamp - lastSubscriptionCheckTime > SUBSCRIPTION_RECHECK_INTERVAL_MS) {
                lastSubscriptionCheckTime = timestamp;
                refreshLocalSubscriptionFlag();
              }
              requestAnimationFrame(brainLoop);
              return;
            }
            const nazafaDetectedPlatformNow = detectPlatform();
            const detectedId = nazafaDetectedPlatformNow === "amazon" && amazonLiveEpisodeId ? amazonLiveEpisodeId : nazafaDetectedPlatformNow === "appletv" && appleTVLiveEpisodeId ? appleTVLiveEpisodeId : getMovieId();
            if (nazafaDetectedPlatformNow === "youtube") nazafaLoadSponsorBlock(detectedId);
            const detectedEpisode = extractEpisodeNumberFromDOM();
            if (detectedId && (detectedId !== currentMovieId || detectedEpisode !== currentEpisodeNumber)) {
              currentMovieId = detectedId;
              currentEpisodeNumber = detectedEpisode;
              fetchFiltersFromBackground(currentMovieId, currentEpisodeNumber);
            } else if (!detectedId && nazafaDetectedPlatformNow === "general") {
              const customProbeId = forcedLibraryKey ? "__forced__:" + forcedLibraryKey : "__custom__:" + location.href;
              if (currentMovieId !== customProbeId) {
                currentMovieId = customProbeId;
                currentEpisodeNumber = detectedEpisode;
                fetchFiltersFromBackground("__custom__", currentEpisodeNumber);
              }
            }
            processActiveFilters();
          } else if (nazafaNearFilter) {
            processActiveFilters();
          }
          requestAnimationFrame(brainLoop);
        }
        let nazafaUserOffsets = {};
        let nazafaUserReleases = {};
        chrome.storage.local.get(["salikPlatformOffsets", "salikPlatformReleases"], (res) => {
          nazafaUserOffsets = res.salikPlatformOffsets || {};
          nazafaUserReleases = res.salikPlatformReleases || {};
        });
        function nazafaPerTitle(store, platform) {
          const v = currentLibraryKey && store[currentLibraryKey] && store[currentLibraryKey][platform];
          return v === void 0 ? null : v;
        }
        function nazafaUserOffset(platform) {
          const v = nazafaPerTitle(nazafaUserOffsets, platform);
          return typeof v === "number" && isFinite(v) ? v : null;
        }
        function nazafaUserRelease(platform) {
          const v = nazafaPerTitle(nazafaUserReleases, platform);
          return v && NazafaCore.RELEASES[v] ? v : null;
        }
        function nazafaSavePerTitle(storeName, platform, value) {
          if (!currentLibraryKey) return;
          const store = storeName === "salikPlatformOffsets" ? nazafaUserOffsets : nazafaUserReleases;
          const per = Object.assign({}, store[currentLibraryKey] || {});
          if (value === null) delete per[platform];
          else per[platform] = value;
          const next = Object.assign({}, store, { [currentLibraryKey]: per });
          if (storeName === "salikPlatformOffsets") nazafaUserOffsets = next;
          else nazafaUserReleases = next;
          try {
            chrome.storage.local.set({ [storeName]: next });
          } catch (e) {
          }
        }
        function nazafaSaveUserOffset(platform, value) {
          nazafaSavePerTitle("salikPlatformOffsets", platform, value === null ? null : Math.round(value * 100) / 100);
        }
        function nazafaTimingsRelease(platform) {
          const p = currentItemPlatforms && currentItemPlatforms[platform];
          return NazafaCore.normalizeRelease(p && p.release || currentItemSync && currentItemSync.release || "webdl");
        }
        function nazafaSyncReference() {
          if (currentItemSync && currentItemSync.reference && isFinite(currentItemSync.reference.time)) return currentItemSync.reference;
          const f = (window.activeFilters || []).find((x) => x && isFinite(NazafaCore.timing(x) ? NazafaCore.timing(x).start : NaN) && x.original_description);
          return f ? { time: NazafaCore.timing(f).start, desc: f.original_description } : null;
        }
        let nazafaSyncEl = null;
        let nazafaSyncOpen = false;
        let nazafaSyncDismissedFor = null;
        let nazafaSyncNow = { pos: null, platform: null, scale: 1, offset: 0, release: "webdl", autoRelease: null };
        function nazafaFmtClock(t) {
          t = Math.max(0, Math.floor(t));
          const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = String(t % 60).padStart(2, "0");
          return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
        }
        function nazafaSyncCommand(act, value) {
          var _a;
          const platform = nazafaSyncNow.platform || detectPlatform();
          const offset = (_a = nazafaUserOffset(platform)) != null ? _a : nazafaSyncNow.offset;
          const ref = nazafaSyncReference();
          if (act === "open") {
            nazafaSyncOpen = true;
            nazafaSyncDismissedFor = null;
          }
          if (act === "here" && ref && nazafaSyncNow.pos !== null) {
            nazafaSaveUserOffset(platform, ref.time - nazafaSyncNow.pos * nazafaSyncNow.scale);
            nazafaSyncOpen = false;
          }
          if (act === "earlier") nazafaSaveUserOffset(platform, offset + 0.5);
          if (act === "later") nazafaSaveUserOffset(platform, offset - 0.5);
          if (act === "release") nazafaSavePerTitle("salikPlatformReleases", platform, NazafaCore.RELEASES[value] ? value : null);
          if (act === "reset") {
            nazafaSaveUserOffset(platform, null);
            nazafaSavePerTitle("salikPlatformReleases", platform, null);
          }
          if (act === "close") {
            nazafaSyncOpen = false;
            nazafaSyncDismissedFor = currentLibraryKey + "|" + platform;
          }
          if (nazafaSyncEl) nazafaSyncEl.dataset.render = "";
        }
        chrome.runtime.onMessage.addListener((request) => {
          if (request && request.type === "SALIK_SYNC_CMD" && window === window.top) nazafaSyncCommand(request.act, request.value);
        });
        let nazafaSyncPublished = "";
        function nazafaPublishSyncState(platform) {
          if (window !== window.top) return;
          const ref = nazafaSyncReference();
          const st = currentLibraryKey ? {
            title: currentLibraryKey,
            platform,
            reference: ref ? { time: ref.time, desc: String(ref.desc || "").slice(0, 160) } : null,
            offset: nazafaUserOffset(platform),
            release: nazafaUserRelease(platform),
            autoRelease: nazafaSyncNow.autoRelease,
            timingsRelease: nazafaTimingsRelease(platform),
            releases: NazafaCore.RELEASE_KEYS.map((k) => ({ key: k, ar: NazafaCore.RELEASES[k].ar, en: NazafaCore.RELEASES[k].en }))
          } : null;
          const text = JSON.stringify(st);
          if (text === nazafaSyncPublished) return;
          nazafaSyncPublished = text;
          try {
            chrome.storage.local.set({ salikSyncState: st });
          } catch (e) {
          }
        }
        function nazafaSyncUi(state, platform) {
          const key = currentLibraryKey + "|" + platform;
          const want = (state.status !== "ok" || nazafaSyncOpen) && nazafaSyncDismissedFor !== key;
          if (!want) {
            if (nazafaSyncEl) {
              nazafaSyncEl.remove();
              nazafaSyncEl = null;
            }
            return;
          }
          const host = document.fullscreenElement || document.webkitFullscreenElement || document.body;
          if (!nazafaSyncEl) {
            nazafaSyncEl = document.createElement("div");
            nazafaSyncEl.setAttribute("dir", "rtl");
            nazafaSyncEl.style.cssText = "position:fixed;bottom:90px;right:20px;z-index:2147483647;max-width:380px;background:rgba(15,23,20,.92);color:#fff;font:14px/1.6 Tajawal,Segoe UI,sans-serif;padding:10px 12px;border-radius:12px;box-shadow:0 4px 18px rgba(0,0,0,.4);";
            nazafaSyncEl.addEventListener("click", (e) => {
              const b = e.target.closest("button");
              if (!b) return;
              e.stopPropagation();
              nazafaSyncCommand(b.dataset.act);
            }, true);
            nazafaSyncEl.addEventListener("change", (e) => {
              if (e.target.matches("select[data-act=release]")) nazafaSyncCommand("release", e.target.value || null);
            }, true);
            ["keydown", "keyup", "mousedown", "pointerdown"].forEach((ev) => nazafaSyncEl.addEventListener(ev, (e) => e.stopPropagation()));
          }
          if (nazafaSyncEl.parentNode !== host) host.appendChild(nazafaSyncEl);
          const ref = nazafaSyncReference();
          const btn = (act, label) => `<button data-act="${act}" style="margin:4px 0 0 6px;padding:4px 10px;border:0;border-radius:8px;background:#1f8a5c;color:#fff;cursor:pointer;font:inherit">${label}</button>`;
          const user = nazafaUserOffset(platform);
          const rel = nazafaUserRelease(platform);
          const auto = !rel && nazafaSyncNow.autoRelease;
          const relSelect = `<div style="margin-top:6px">نسخة الفيلم عندك: <select data-act="release" style="font:inherit;border-radius:6px;padding:1px 4px;max-width:220px"><option value="">${auto ? "تلقائي: " + NazafaCore.RELEASES[auto].ar : "زي نسخة التوقيتات"}</option>` + NazafaCore.RELEASE_KEYS.map((k) => `<option value="${k}"${rel === k ? " selected" : ""}>${NazafaCore.RELEASES[k].ar}</option>`).join("") + `</select></div><div style="opacity:.7;font-size:12px">التوقيتات معمولة على: ${NazafaCore.RELEASES[nazafaTimingsRelease(platform)].ar}` + (Math.abs(nazafaSyncNow.scale - 1) > 1e-4 ? ` · السرعة ×${nazafaSyncNow.scale.toFixed(4)}` : "") + `</div>`;
          const html = !nazafaSyncOpen ? `🛡️ ${state.status === "mismatch" ? "نسخة هذا العمل مختلفة عن نسخة توقيتات سالك؛ الفلاتر متوقفة حتى تزامنها." : "مدة هذه النسخة تختلف عن نسخة التوقيتات بـ " + Math.abs(state.diff) + " ث."}<br>` + btn("open", "مزامنة") + btn("close", "إخفاء") : `🛡️ <b>مزامنة سالك</b>` + relSelect + (ref ? `شغّل الفيديو حتى هذه اللقطة ثم اضغط «هنا»:<br><i>${String(ref.desc || "").replace(/[<>&]/g, "")}</i><br><span style="opacity:.75">(عند ${nazafaFmtClock(ref.time)} في نسخة التوقيتات)</span><br>` + btn("here", "هنا") : "لا توجد لقطة مرجعية لهذا العمل.<br>") + btn("earlier", "أبكر ½ ث") + btn("later", "أبطأ ½ ث") + (user !== null || rel ? `<br><span style="opacity:.75">${user !== null ? "الإزاحة الحالية: " + user + " ث" : ""}</span>` + btn("reset", "إلغاء المزامنة") : "") + btn("close", "إغلاق");
          if (nazafaSyncEl.dataset.render !== html) {
            nazafaSyncEl.innerHTML = html;
            nazafaSyncEl.dataset.render = html;
          }
        }
        function processActiveFilters() {
          const nazafaFilters = nazafaSbFilters.length ? (window.activeFilters || []).concat(nazafaSbFilters) : window.activeFilters;
          if (!nazafaFilters || nazafaFilters.length === 0) {
            nazafaNearFilter = false;
            nazafaReleaseEngineState();
            return;
          }
          if (isExecutingAction) return;
          const video = getActiveVideoElement();
          if (!video) {
            nazafaReleaseEngineState();
            return;
          }
          reportVideoDurationIfChanged(video);
          const platform = detectPlatform();
          const userOffset = nazafaUserOffset(platform);
          const platformOffset = userOffset !== null ? userOffset : Number(currentItemPlatforms && currentItemPlatforms[platform] && currentItemPlatforms[platform].offset_seconds) || 0;
          const runtimeSec = currentItemPlatforms && currentItemPlatforms[platform] && currentItemPlatforms[platform].runtime_sec || currentItemSync && currentItemSync.runtimeSec;
          const timingsRelease = nazafaTimingsRelease(platform);
          const autoRelease = nazafaUserRelease(platform) ? null : NazafaCore.guessRelease(video.duration, runtimeSec, timingsRelease);
          const viewerRelease = nazafaUserRelease(platform) || autoRelease || timingsRelease;
          const scale = NazafaCore.releaseScale(timingsRelease, viewerRelease);
          const syncState = NazafaCore.syncDecision(video.duration, runtimeSec, userOffset !== null, scale);
          nazafaSyncNow = Object.assign(nazafaSyncNow, { platform, scale, offset: platformOffset, release: viewerRelease, autoRelease });
          nazafaSyncUi(syncState, platform);
          nazafaPublishSyncState(platform);
          const DISNEY_PLAYHEAD_MAX_AGE_MS = 6 * 60 * 60 * 1e3;
          const hasFreshDisneyPlayhead = platform === "disney" && disneyPlayheadSeconds !== null && disneyPlayheadReceivedAt !== null && Date.now() - disneyPlayheadReceivedAt < DISNEY_PLAYHEAD_MAX_AGE_MS;
          const DISNEY_LIVE_POSITION_MAX_AGE_MS = 6 * 60 * 60 * 1e3;
          const hasLiveDisneyPosition = platform === "disney" && disneyLivePositionSeconds !== null && disneyLivePositionReceivedAt !== null && Date.now() - disneyLivePositionReceivedAt < DISNEY_LIVE_POSITION_MAX_AGE_MS;
          if (platform === "disney" && !hasLiveDisneyPosition && !hasFreshDisneyPlayhead && !nazafaLoggedNoDisneyPlayheadYet && Date.now() - nazafaScriptStartedAt > 45e3) {
            nazafaLoggedNoDisneyPlayheadYet = true;
            console.warn("⚠️ Nazafa Disney: لسه مفيش أي قيمة موضع حقيقية وصلت (لا من stateStore ولا من الـ playback API) — شغالين بـ video.currentTime بس كـ fallback، وده ممكن يبقى غير دقيق.");
          }
          let time;
          if (hasLiveDisneyPosition) {
            time = disneyLivePositionSeconds;
          } else if (hasFreshDisneyPlayhead) {
            const videoTimeDelta = disneyPlayheadVideoTimeAtReceipt !== null ? video.currentTime - disneyPlayheadVideoTimeAtReceipt : null;
            const canUseVideoDelta = videoTimeDelta !== null && videoTimeDelta >= -1.5;
            if (canUseVideoDelta) {
              time = disneyPlayheadSeconds + Math.max(0, videoTimeDelta);
            } else {
              const elapsedRealSeconds = (Date.now() - disneyPlayheadReceivedAt) / 1e3;
              const rate = video.paused ? 0 : video.playbackRate || 1;
              time = disneyPlayheadSeconds + elapsedRealSeconds * rate;
            }
            const DISNEY_TELEMETRY_LAG_COMPENSATION_SECONDS = 0;
            time += DISNEY_TELEMETRY_LAG_COMPENSATION_SECONDS;
          } else {
            time = video.currentTime;
          }
          nazafaSyncNow.pos = time;
          time = time * scale + platformOffset;
          if (syncState.status === "mismatch") {
            nazafaReleaseEngineState();
            return;
          }
          const resolved = NazafaCore.resolveActiveFilters(nazafaFilters, time, {
            disabledIds: disabledFilterIds,
            settings: filterSettings,
            lead: NAZAFA_ACTION_LEAD_S,
            muteLead: NAZAFA_MUTE_LEAD_S,
            nearWindow: NAZAFA_NEAR_WINDOW_S
          });
          nazafaNearFilter = resolved.near;
          const primary = resolved.skip || resolved.blur || resolved.mute;
          if (primary && nazafaLastMatchedFilterId !== primary.id) {
            nazafaLastMatchedFilterId = primary.id;
            console.log("✅ Nazafa Brain: Match Found!");
          }
          if (!primary) nazafaLastMatchedFilterId = null;
          if (resolved.skip) {
            const targetEnd = NazafaCore.timing(resolved.skip).end;
            isExecutingAction = true;
            const playerEnd = (targetEnd - platformOffset) / scale;
            const disneyDelta = (platform === "disney" ? playerEnd + 0.4 / scale : playerEnd) - nazafaSyncNow.pos;
            broadcastToAllFrames({
              type: "NAZAFA_EXECUTE_ACTION",
              action: "skip",
              targetTime: playerEnd,
              disneyDelta,
              platform,
              summary: typeof resolved.skip.summary === "string" ? resolved.skip.summary : ""
            });
            if (platform === "disney") {
              disneyPlayheadSeconds = playerEnd + 0.75;
              disneyPlayheadReceivedAt = Date.now();
              disneyPlayheadVideoTimeAtReceipt = video.currentTime + disneyDelta;
              disneyLivePositionSeconds = playerEnd + 0.75;
              disneyLivePositionReceivedAt = Date.now();
            }
            setTimeout(() => {
              isExecutingAction = false;
            }, 1e3);
            return;
          }
          nazafaApplyEngineState(resolved.mute, resolved.blur, platform);
        }
        let nazafaEngineMuted = false;
        let nazafaEngineBlurKey = null;
        let nazafaLastKeepAliveAt = 0;
        const NAZAFA_KEEPALIVE_MS = 300;
        function nazafaBlurMessage(f) {
          if (NazafaCore.actionOf(f) === "partial_blur") {
            const region = f.blur_region;
            const validRegion = region && typeof region.x === "number" && typeof region.y === "number" && typeof region.width === "number" && typeof region.height === "number";
            if (validRegion) {
              return { type: "NAZAFA_EXECUTE_ACTION", action: "partial_blur", region, description: f.original_description || "تم تغبيش جزء من هذا المشهد" };
            }
            console.warn("⚠️ Nazafa: فلتر partial_blur من غير blur_region صالح — رجعنا للتغبيش الكامل كاحتياط:", f);
          }
          return { type: "NAZAFA_EXECUTE_ACTION", action: "blur", description: f.original_description || "تم تغبيش هذا المشهد" };
        }
        function nazafaApplyEngineState(muteFilter, blurFilter, platform) {
          const now = Date.now();
          const keepAlive = now - nazafaLastKeepAliveAt >= NAZAFA_KEEPALIVE_MS;
          if (muteFilter) {
            if (!nazafaEngineMuted || keepAlive) broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "mute" });
            nazafaEngineMuted = true;
          } else if (nazafaEngineMuted) {
            broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unmute" });
            nazafaEngineMuted = false;
          }
          const blurKey = blurFilter ? blurFilter.id + ":" + NazafaCore.actionOf(blurFilter) : null;
          if (blurFilter) {
            if (blurKey !== nazafaEngineBlurKey || keepAlive) broadcastToAllFrames(nazafaBlurMessage(blurFilter));
            nazafaEngineBlurKey = blurKey;
          } else if (nazafaEngineBlurKey !== null) {
            broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unblur" });
            nazafaEngineBlurKey = null;
          }
          if (keepAlive) nazafaLastKeepAliveAt = now;
        }
        function nazafaReleaseEngineState() {
          nazafaApplyEngineState(null, null, detectPlatform());
        }
        requestAnimationFrame(brainLoop);
        ;
        (function() {
          "use strict";
          const DIACRITICS_RE = /[ً-ٰٕۖ-ۭـ]/;
          function normalizeText(text) {
            let normalized = "";
            const map = [];
            for (let i = 0; i < text.length; i++) {
              const ch = text[i];
              if (DIACRITICS_RE.test(ch)) continue;
              let nch = ch;
              if (ch === "أ" || ch === "إ" || ch === "آ" || ch === "ٱ") nch = "ا";
              else if (ch === "ى") nch = "ي";
              else if (ch === "ة") nch = "ه";
              else nch = ch.toLowerCase();
              normalized += nch;
              map.push(i);
            }
            return { normalized, map };
          }
          const NAZAFA_SUBTITLE_BLACKLIST = {
            explicit: [
              "اغتصب",
              "اغتصبت",
              "اغتصبوا",
              "اغتصبو",
              "يغتصب",
              "تغتصب",
              "نغتصب",
              "اغتصاب",
              "مغتصب",
              "مغتصبة",
              "مغتصبين",
              "مغتصبون",
              "rape",
              "raped",
              "raping",
              "rapist",
              "rapists",
              "ينيك",
              "متناك",
              "منيوك",
              "طيز",
              "زب",
              "عارية",
              "الاستمناء",
              "استمنى",
              "لاعق القضبان",
              "مثيرة جنسيا",
              "عاهره",
              "قحبه",
              "شرموطه",
              "لحس",
              "جماع",
              "مؤخرات",
              "مؤخرة",
              "سافلة",
              "زير نساء",
              "تنام مع",
              "السفلة",
              "عاشر",
              "يعاشر",
              "تعاشر",
              "مثيرات",
              "جذّابة",
              "فاتنة",
              "عشيقة",
              "زير النساء",
              "العلاقة الجنسية",
              "العلاقات الجنسية",
              "المشاهد الجنسية",
              "الأفعال الجنسية",
              "الممارسة الجنسية",
              "الأمور الجنسية",
              "الاعتداء الجنسي",
              "التحرش الجنسي",
              "ممارسة الجنس",
              "لممارسة الجنس",
              "يمارس الجنس",
              "يمارسون الجنس",
              "يمارسان الجنس",
              "تمارس الجنس",
              "تمارسون الجنس",
              "مارس الجنس",
              "مارسوا الجنس",
              "مارست الجنس",
              "مارسا الجنس",
              "نمارس الجنس",
              "أمارس الجنس",
              "المداعبة",
              "يضاجع",
              "اضاجع",
              "ضاجع",
              "المؤخرة",
              "مؤخرتك",
              "مؤخرتي",
              "جنسية",
              "العلاقة الحميمة",
              "الخلاعية",
              "الخصيتان",
              "العاهرة",
              "عاهرة",
              "خصية",
              "تعري",
              "ضاجعت",
              "داعر",
              "الداعر",
              "fuck",
              "fucking",
              "fucked",
              "fucker",
              "motherfucker",
              "pussy",
              "dick",
              "cock",
              "cunt",
              "blowjob",
              "handjob",
              "porn",
              "horny",
              "nude",
              "naked",
              "boobs",
              "orgasm",
              "خرا",
              "خره",
              "قحاب",
              "شراميط",
              "زق",
              "جنسي",
              "عاري",
              "سكس",
              "فاجرة",
              "fucks",
              "fuckin",
              "fuckin'",
              "fuckers",
              "fuckup",
              "fuckups",
              "motherfuckers",
              "fuckface",
              "fuckwit",
              "fuckhead",
              "fuckery",
              "fucktard",
              "dicks",
              "dickhead",
              "dickheads",
              "cocks",
              "cocksucker",
              "pussies",
              "whore",
              "whores",
              "whorish",
              "slut",
              "sluts",
              "slutty",
              "sex",
              "sexy",
              "sexual",
              "nudity",
              "breasts",
              "condoms",
              "penis",
              "vagina",
              "butt",
              "butts",
              "hot",
              "نهود",
              "قضيب",
              "ثدي",
              "واقي ذكري",
              "شاذ",
              "الشاذ",
              "sleeping with",
              "sleep with",
              "كسمك",
              "كسمين",
              "زبر",
              "زانية",
              "زاني",
              "دعارة",
              "غبي",
              "كس اخت",
              "بدين",
              "الساقطة",
              "اباحي",
              "افلام اباحية",
              "فحش",
              "فاحشة",
              "شبق",
              "مخنث",
              "المخنثين",
              "cockhead",
              "cockblock",
              "pecker",
              "whorehouse",
              "hooker",
              "hookers",
              "skank",
              "vaginal",
              "pornography",
              "cum",
              "jizz",
              "dildo",
              "vibrator",
              "semen",
              "testicle",
              "testicles",
              "scrotum",
              "rimjob",
              "gangbang",
              "threesome",
              "foursome",
              "orgy",
              "masturbate",
              "jackoff",
              "jerkoff",
              "fellatio",
              "cunnilingus",
              "muff",
              "مزز",
              "مزة"
            ],
            profanity: [
              "فشخ",
              "فشخت",
              "فشخته",
              "فشختها",
              "فشختهم",
              "فشختك",
              "فشخنا",
              "فشخناهم",
              "فشخناكم",
              "فشخوا",
              "فشخو",
              "فشخوه",
              "فشخوها",
              "فشخوهم",
              "يفشخ",
              "تفشخ",
              "نفشخ",
              "افشخ",
              "هفشخ",
              "هيفشخ",
              "هتفشخ",
              "هنفشخ",
              "هيفشخوا",
              "هتفشخوا",
              "بيفشخ",
              "بتفشخ",
              "بنفشخ",
              "بيفشخوا",
              "بتفشخوا",
              "اتفشخ",
              "اتفشخت",
              "اتفشخوا",
              "يتفشخ",
              "تتفشخ",
              "هيتفشخ",
              "هتتفشخ",
              "بيتفشخ",
              "بتتفشخ",
              "فاشخ",
              "فاشخة",
              "فاشخين",
              "مفشوخ",
              "مفشوخة",
              "مفشوخين",
              "فشخان",
              "فشخانة",
              "فشيخ",
              "الفشخ",
              "بن الجزمة",
              "ابن الجزمة",
              "يخربيت امك",
              "يا نهار اسود",
              "يانهار اسود",
              "نهارك اسود",
              "يا نهارك اسود",
              "يا نهار ازرق",
              "motherfucher",
              "اغتصب",
              "اغتصبت",
              "اغتصبوا",
              "اغتصبو",
              "يغتصب",
              "تغتصب",
              "نغتصب",
              "اغتصاب",
              "مغتصب",
              "مغتصبة",
              "مغتصبين",
              "مغتصبون",
              "rape",
              "raped",
              "raping",
              "rapist",
              "rapists",
              "ابن الكلب",
              "يا كلب",
              "حقير",
              "وسخ",
              "خول",
              "ابن الحرام",
              "يلعن",
              "لعنه الله",
              "جعة",
              "مضاجعة",
              "الجعة",
              "لعينة",
              "يلعن",
              "ينعل",
              "الوساخة",
              "الخراء",
              "خراء",
              "اللعينة",
              "اللعنة",
              "اللعين",
              "لعين",
              "غبي",
              "ابن الرب",
              "حثالة",
              "قبّلني",
              "السافل",
              "متعجرف",
              "ابول",
              "آلهة",
              "تبول",
              "تفو عليك",
              "يا حيوان",
              "روح انقلع",
              "يشخو",
              "يا غبي",
              "الحقير",
              "يسوع",
              "المسيح",
              "الوغد",
              "وغد",
              "فحل",
              "الفحل",
              "الخرقى",
              "باست",
              "هانومان",
              "bitch",
              "asshole",
              "bastard",
              "shit",
              "bullshit",
              "damn",
              "goddamn",
              "jerk",
              "scumbag",
              "dumbass",
              "prick",
              "douche",
              "loser",
              "حيوان",
              "جبان",
              "الجبناء",
              "معفن",
              "معفنة",
              "نذل",
              "تافه",
              "زبالة",
              "خنزير",
              "كلب",
              "كلاب",
              "جحيم",
              "لعنة",
              "ملعون",
              "ملاعين",
              "effing",
              "effin",
              "effin'",
              "freaking",
              "freakin",
              "freakin'",
              "frigging",
              "friggin",
              "friggin'",
              "shits",
              "shitty",
              "shitting",
              "shittin'",
              "shithead",
              "shitheads",
              "bullshitting",
              "horseshit",
              "shitfaced",
              "shite",
              "ass",
              "asses",
              "assholes",
              "jackass",
              "jackasses",
              "dumbasses",
              "badass",
              "hardass",
              "asswipe",
              "arse",
              "arsehole",
              "bitches",
              "bitchy",
              "bitching",
              "bitchin'",
              "bastards",
              "damned",
              "damnit",
              "dammit",
              "damning",
              "goddammit",
              "goddamnit",
              "hell",
              "helluva",
              "godawful",
              "jesus",
              "christ",
              "lord",
              "pisses",
              "pissed",
              "pissing",
              "pissy",
              "pissin'",
              "piss",
              "crap",
              "craps",
              "crappy",
              "pricks",
              "twat",
              "twats",
              "wank",
              "wanker",
              "wankers",
              "wanking",
              "wankin'",
              "douchebag",
              "douchebags",
              "bloody",
              "bugger",
              "buggered",
              "bollocks",
              "tosser",
              "git",
              "minger",
              "plonker",
              "wtf",
              "stfu",
              "gtfo",
              "omfg",
              "af",
              "jerks",
              "losers",
              "freak",
              "freaks",
              "pathetic",
              "lame",
              "lowlife",
              "creep",
              "حثالة",
              "فاشل",
              "منحرف",
              "هراء",
              "عرص",
              "عرصة",
              "قواد",
              "ديوث",
              "ابن الزانية",
              "بنت الزانية",
              "فساء",
              "براز",
              "غائط",
              "وغدا",
              "متعاليا",
              "يلعن أبوك",
              "العن أبوك",
              "الله يخرب بيتك",
              "يخرب بيتك",
              "تيس",
              "زفت",
              "طظ",
              "قرف",
              "مقرف",
              "مقرفة",
              "خرابيط",
              "معتوه",
              "معتوهة",
              "سمج",
              "سمجة",
              "فاجر",
              "وسخة",
              "بهيمة",
              "وقح",
              "وقحة",
              "غباء",
              "التبويل",
              "قليل الأدب",
              "عديم الأدب",
              "والنبي",
              "بجاه النبي",
              "بحق النبي",
              "وحياتك",
              "وحياتي",
              "وحياته",
              "وحياتها",
              "وحياتنا",
              "وحياتكم",
              "وحياة أمي",
              "وحياة ابويا",
              "وحياة ماما",
              "وحياة بابا",
              "وشرفي",
              "وشرفك",
              "وشرفه",
              "وأمانة",
              "بحق السماء",
              "بحق الجحيم",
              "shitface",
              "shitcan",
              "shitfit",
              "asshat",
              "assclown",
              "assmonkey",
              "assmunch",
              "fugly",
              "حولة",
              "ندل",
              "سافل",
              "جبان",
              "جبانة",
              "أوسخ",
              "وساخة",
              "الوساخة",
              "ياللهوي",
              "والنعمة",
              "بالذمة",
              "بذمتك",
              "بزمتك",
              "يا نهار اسود",
              "يا يوم اسود",
              "نهارك اسود",
              "نهار ابوك اسود",
              "يا لهوي",
              "وحياة امك",
              "وحياة ابوك",
              "وحياة ابني",
              "ورحمة ابويا",
              "يارب ياخدك",
              "ربنا ياخدك",
              "روح امك",
              "بتاع النسوان",
              "يا دون",
              "ابن الدون",
              "ابن دون",
              "ولاد الجزمة",
              "سفلة",
              "يخربيتك",
              "يحرقك",
              "shithole",
              "shitholes",
              "shitload",
              "shitloads",
              "shitstorm",
              "shitshow",
              "shitshows",
              "shitless",
              "batshit",
              "dogshit",
              "chickenshit",
              "apeshit",
              "shitbag",
              "shitbags",
              "shitlist",
              "shitton",
              "holyshit",
              "shitpost",
              "shitposting",
              "shitstain",
              "قبيح",
              "قبيحة",
              "تبول",
              "التبول",
              "بائس",
              "بلطجي",
              "كريشنا",
              "فيشنو",
              "شيفا",
              "براهما",
              "غانيش",
              "هانومان",
              "كالي",
              "لاكشمي",
              "دورغا",
              "إندرا",
              "راما",
              "سرسواتي",
              "تحوت",
              "زيوس",
              "بوسيدون",
              "أثينا",
              "أبولو",
              "أرتميس",
              "آريس",
              "أفروديت",
              "هيرمس",
              "ديونيسوس",
              "هاديس",
              "هيرا",
              "جوبيتر",
              "جونو",
              "نبتون",
              "ميركوري",
              "مينرفا",
              "فينوس",
              "فريا",
              "بالدر",
              "اللات",
              "العزى",
              "مناة",
              "هبل"
            ],
            insults: [
              "ابن المجنونة",
              "ابن الصرمة",
              "ابن الشمامة",
              "واطي",
              "واطية",
              "نجس",
              "scum",
              "idiot",
              "stupid",
              "moron",
              "idiots",
              "idiotic",
              "stupidity",
              "morons",
              "moronic",
              "dumb",
              "dumber",
              "dumbest",
              "dummy",
              "dummies",
              "retard",
              "retarded",
              "imbecile",
              "imbeciles",
              "fool",
              "fools",
              "foolish",
              "dope",
              "dopes",
              "nitwit",
              "nitwits",
              "twit",
              "twits",
              "غبي",
              "غبية",
              "اغبياء",
              "احمق",
              "حمقاء",
              "حمار",
              "حمير",
              "عبيط",
              "عبيطة",
              "عبطاء",
              "حمقى",
              "هبلة",
              "اهبل",
              "أهبل",
              "بله",
              "ابله",
              "بلهاء",
              "أخرق",
              "متخلف",
              "متخلفة",
              "غبيا",
              "ساذج",
              "ساذجة"
            ],
            youtubeExtra: [
              "ابن الوسخه",
              "ابن الوسخ",
              "بن الوسخه",
              "ولاد الوسخه",
              "ولاد الوسخ",
              "اولاد الوسخه",
              "أولاد الوسخه",
              "ولد الوسخه",
              "بنت الوسخه",
              "بنات الوسخه",
              "ابو الوسخه",
              "الوسخه",
              "فشخ",
              "فشخت",
              "يفشخ",
              "فشخه"
            ],
            substance: [
              "حشيش",
              "الحشيش",
              "كوكايين",
              "هيروين",
              "حبوب مخدره",
              "الخمور",
              "المنشطات",
              "شامبانيا",
              "سجائر",
              "مسكرات",
              "خمر",
              "كحول",
              "بيره",
              "سكران",
              "ثمل",
              "نخب",
              "مخدر",
              "نشوة",
              "جرعة زايده",
              "cocaine",
              "heroin",
              "marijuana",
              "weed",
              "meth",
              "drugs",
              "overdose",
              "alcohol",
              "whiskey",
              "vodka",
              "drunk",
              "cannabis",
              "narcotics",
              "cocaine high",
              "beer",
              "بانجو",
              "استروكس",
              "ترامادول",
              "فودكا",
              "نبيذ",
              "ويسكي",
              "حشاش",
              "wine",
              "whisky",
              "rum",
              "tequila",
              "gin",
              "hashish",
              "opium",
              "ecstasy",
              "lsd",
              "cigarette",
              "cigarettes",
              "cigs",
              "narcotic",
              "stoned",
              "junkie",
              "addict",
              "addicts",
              "خمور",
              "طرشة",
              "مسطول",
              "مسطولة",
              "مبرشم",
              "مبرشمة",
              "شمبانيا",
              "براندي",
              "كونياك",
              "موهيتو",
              "مارتيني",
              "بوربون",
              "ليكيور",
              "سيدر",
              "مشروب روحي",
              "مارجوانا",
              "ماريغوانا",
              "افيون",
              "اكستاسي",
              "امفيتامين",
              "ميثامفيتامين",
              "كريستال ميث",
              "شبو",
              "قنب"
            ]
          };
          function escapeRegex(s) {
            return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          }
          const WORD_BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}])";
          const WORD_BOUNDARY_AFTER = "(?![\\p{L}\\p{N}])";
          const ARABIC_ATTACHED_SUFFIXES = "(?:كما|هما|كم|كن|هم|هن|ني|ها|نا|تها|تهم|تكم|تنا|تي|تك|ية|ات|ون|ين|ان|ة|ك|ه|ي|ا)?";
          const ARABIC_ATTACHED_PREFIX_FULL = "(?:[وفبلك])?(?:ال)?";
          const ARABIC_ATTACHED_PREFIX_NO_AL = "(?:[وفبلك])?";
          function normalizeArabicTerm(t) {
            let out = "";
            for (let i = 0; i < t.length; i++) {
              const ch = t[i];
              if (DIACRITICS_RE.test(ch)) continue;
              if (ch === "أ" || ch === "إ" || ch === "آ" || ch === "ٱ") out += "ا";
              else if (ch === "ى") out += "ي";
              else if (ch === "ة") out += "ه";
              else out += ch.toLowerCase();
            }
            return out;
          }
          const ARABIC_ATTACHED_SUFFIXES_MANDATORY = ARABIC_ATTACHED_SUFFIXES.replace(/\?$/, "");
          const NO_SUFFIX_TERMS = new Set(["جماع", "نخب", "تيس"].map(normalizeArabicTerm));
          const NOT_BEFORE_LAM_TERMS = new Set(["مثيرة"].map(normalizeArabicTerm));
          const NOT_BEFORE_LAM_LOOKAHEAD = "(?!\\s*ل[\\p{L}])";
          const NOT_AFTER_AL_TERMS = new Set(["عاشر"].map(normalizeArabicTerm));
          const NOT_AFTER_AL_STRICT_TERMS = new Set(["جنسي", "جنسية"].map(normalizeArabicTerm));
          const NOT_AFTER_AL_STRICT_SUFFIXES = "(?:ات|ين|ون|ان|ا|ه|ة)?";
          const REQUIRE_YA_TERMS = new Set(["أثينا", "نبتون", "حيوان", "كلب", "كلاب"].map(normalizeArabicTerm));
          const REQUIRE_YA_LOOKBEHIND = "(?<=يا\\s)";
          const NO_PREFIX_TERMS = new Set(["اريس"].map(normalizeArabicTerm));
          const ARABIC_ATTACHED_PREFIX_NO_KAF = "(?:[وفبل])?(?:ال)?";
          const NOT_WITH_KAF_TERMS = new Set(["بيره"].map(normalizeArabicTerm));
          const CATEGORY_REGEX = {};
          Object.keys(NAZAFA_SUBTITLE_BLACKLIST).forEach((cat) => {
            const rawTerms = NAZAFA_SUBTITLE_BLACKLIST[cat].map((t) => normalizeArabicTerm(t));
            const originalTerms = new Set(rawTerms);
            const tExpandedTerms = /* @__PURE__ */ new Set();
            rawTerms.forEach((t) => {
              if (t.length > 2 && t.endsWith("ه") && !NO_SUFFIX_TERMS.has(t) && !NOT_AFTER_AL_STRICT_TERMS.has(t)) tExpandedTerms.add(t.slice(0, -1) + "ت");
            });
            const sortDesc = (arr) => Array.from(arr).sort((a, b) => b.length - a.length);
            const notBeforeLamList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_BEFORE_LAM_TERMS.has(t))));
            const notAfterAlList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_AFTER_AL_TERMS.has(t))));
            const requireYaList = sortDesc(new Set(Array.from(originalTerms).filter((t) => REQUIRE_YA_TERMS.has(t))));
            const noPrefixList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NO_PREFIX_TERMS.has(t))));
            const notWithKafList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_WITH_KAF_TERMS.has(t))));
            const strictNoAlList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_AFTER_AL_STRICT_TERMS.has(t))));
            const originalList = sortDesc(new Set(Array.from(originalTerms).filter((t) => !NOT_AFTER_AL_STRICT_TERMS.has(t) && !NO_SUFFIX_TERMS.has(t) && !NOT_BEFORE_LAM_TERMS.has(t) && !NOT_AFTER_AL_TERMS.has(t) && !REQUIRE_YA_TERMS.has(t) && !NO_PREFIX_TERMS.has(t) && !NOT_WITH_KAF_TERMS.has(t))));
            const noSuffixList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NO_SUFFIX_TERMS.has(t))));
            const expandedList = sortDesc(tExpandedTerms);
            if (!originalList.length && !strictNoAlList.length && !noSuffixList.length && !expandedList.length && !notBeforeLamList.length && !notAfterAlList.length && !requireYaList.length && !noPrefixList.length && !notWithKafList.length) {
              CATEGORY_REGEX[cat] = null;
              return;
            }
            const branches = [];
            if (originalList.length) {
              branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${originalList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
            }
            if (strictNoAlList.length) {
              branches.push(`${ARABIC_ATTACHED_PREFIX_NO_AL}(?:${strictNoAlList.map(escapeRegex).join("|")})${NOT_AFTER_AL_STRICT_SUFFIXES}`);
            }
            if (noSuffixList.length) {
              branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${noSuffixList.map(escapeRegex).join("|")})`);
            }
            if (notBeforeLamList.length) {
              branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${notBeforeLamList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}${NOT_BEFORE_LAM_LOOKAHEAD}`);
            }
            if (notAfterAlList.length) {
              branches.push(`${ARABIC_ATTACHED_PREFIX_NO_AL}(?:${notAfterAlList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
            }
            if (requireYaList.length) {
              branches.push(`${REQUIRE_YA_LOOKBEHIND}(?:${requireYaList.map(escapeRegex).join("|")})`);
            }
            if (noPrefixList.length) {
              branches.push(`(?:${noPrefixList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
            }
            if (notWithKafList.length) {
              branches.push(`${ARABIC_ATTACHED_PREFIX_NO_KAF}(?:${notWithKafList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
            }
            if (expandedList.length) {
              branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${expandedList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES_MANDATORY}`);
            }
            CATEGORY_REGEX[cat] = new RegExp(
              `${WORD_BOUNDARY_BEFORE}(?:${branches.join("|")})${WORD_BOUNDARY_AFTER}`,
              "gu"
            );
          });
          function isCategoryEnabled(category) {
            try {
              if (category === "youtubeExtra" && !/(^|\.)youtube\.com$/i.test(location.hostname)) return false;
              if (typeof filterSettings === "undefined" || !globalThis.SalikFilterCore) return true;
              return globalThis.SalikFilterCore.subtitleCategoryEnabled(category, filterSettings);
            } catch (e) {
            }
            if (category === "youtubeExtra") return /(^|\.)youtube\.com$/i.test(location.hostname);
            return true;
          }
          const EXCEPTION_DOG_ADJECTIVES = ["جيد", "صالح", "وفي", "لطيف", "اليف", "مطيع"].map(normalizeArabicTerm);
          const EXCEPTION_FARJ_REGEX = /(?<![\p{L}\p{N}])[وفبل]?فرجك(?![\p{L}\p{N}])/gu;
          const EXCEPTION_REGEX = new RegExp(
            `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:ال)?(?:كلب|كلاب)(?:ه|ها|ي|ك|نا|هم)?\\s+(?:ال)?(?:${EXCEPTION_DOG_ADJECTIVES.join("|")})(?:ه|ة|ان|ين|ون|ات)?(?![\\p{L}\\p{N}])`,
            "gu"
          );
          const EXCEPTION_USURPED_NOUNS = ["اراضي", "ارض", "حقوق", "حق", "اموال", "ممتلكات", "املاك", "اوطان", "وطن", "بلاد", "ديار", "بيوت", "فلسطين", "قدس"].map(normalizeArabicTerm);
          const EXCEPTION_USURPED_REGEX = new RegExp(
            `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:ال)?(?:${EXCEPTION_USURPED_NOUNS.join("|")})(?:ه|ها|هم|نا|ي)?\\s+(?:ال)?مغتصب(?:ه|ين|ون|ات)?(?![\\p{L}\\p{N}])`,
            "gu"
          );
          const NAZAFA_IS_YOUTUBE_HOST = /(^|\.)youtube\.com$/i.test(typeof location !== "undefined" && location.hostname || "");
          const EXCEPTION_RELIGIOUS_PHRASES = [
            "كاسيات عاريات",
            "كاسيات عاريات مميلات مائلات",
            "لعن الله",
            "لعن الله الخمر",
            "الخمر والميسر",
            "لا تقربوا الزنا",
            "ولا تقربوا الزنا"
          ].sort((x, y) => y.length - x.length).map((p) => normalizeArabicTerm(p).split(/\s+/).map(escapeRegex).join("\\s+"));
          const EXCEPTION_RELIGIOUS_REGEX = new RegExp(
            `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:${EXCEPTION_RELIGIOUS_PHRASES.join("|")})(?![\\p{L}\\p{N}])`,
            "gu"
          );
          const EXCEPTION_ROD_WORDS = ["معدني", "معدنية", "معدن", "حديد", "حديدي", "حديدية", "فولاذ", "فولاذي", "خشبي", "خشب", "نحاسي", "نحاس", "المنيوم", "ستارة", "ستائر", "الستارة", "الستائر", "السكة", "سكة", "القطار", "مقوى", "مقوي", "رفيع", "طويل", "اسمنت", "خرسانة", "وقود", "الوقود", "تحكم", "التحكم", "نووي", "النووي"].map(normalizeArabicTerm);
          const EXCEPTION_ROD_REGEX = new RegExp(
            `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:ال)?قضيب(?:ه)?\\s+(?:من\\s+)?(?:ال)?(?:${EXCEPTION_ROD_WORDS.join("|")})(?![\\p{L}\\p{N}])`,
            "gu"
          );
          function getExceptionRanges(normalized) {
            const out = [];
            const exceptionRegexes = NAZAFA_IS_YOUTUBE_HOST ? [EXCEPTION_REGEX, EXCEPTION_USURPED_REGEX, EXCEPTION_ROD_REGEX, EXCEPTION_FARJ_REGEX, EXCEPTION_RELIGIOUS_REGEX] : [EXCEPTION_REGEX, EXCEPTION_USURPED_REGEX, EXCEPTION_ROD_REGEX, EXCEPTION_FARJ_REGEX];
            exceptionRegexes.forEach((re) => {
              re.lastIndex = 0;
              let m;
              while ((m = re.exec(normalized)) !== null) {
                if (m[0].length === 0) {
                  re.lastIndex++;
                  continue;
                }
                out.push([m.index, m.index + m[0].length]);
              }
            });
            return out;
          }
          function insideException(exRanges, s, e) {
            return exRanges.some(([a, b]) => s >= a && e <= b);
          }
          function censorText(original) {
            if (!original || typeof original !== "string" || !original.trim()) return original;
            const { normalized, map } = normalizeText(original);
            if (!normalized) return original;
            const ranges = [];
            const exRanges = getExceptionRanges(normalized);
            Object.keys(CATEGORY_REGEX).forEach((cat) => {
              const re = CATEGORY_REGEX[cat];
              if (!re || !isCategoryEnabled(cat)) return;
              re.lastIndex = 0;
              let match;
              while ((match = re.exec(normalized)) !== null) {
                if (match[0].length === 0) {
                  re.lastIndex++;
                  continue;
                }
                const normStart = match.index;
                const normEnd = normStart + match[0].length;
                if (exRanges.length && insideException(exRanges, normStart, normEnd)) continue;
                const origStart = map[normStart];
                const origEnd = normEnd < map.length ? map[normEnd] : map[map.length - 1] + 1;
                ranges.push([origStart, origEnd]);
              }
            });
            if (!ranges.length) return original;
            ranges.sort((a, b) => a[0] - b[0]);
            const merged = [];
            for (const r of ranges) {
              const last = merged[merged.length - 1];
              if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
              else merged.push(r.slice());
            }
            let out = "";
            let cursor = 0;
            for (const [s, e] of merged) {
              out += original.slice(cursor, s);
              out += "*&^";
              cursor = e;
            }
            out += original.slice(cursor);
            return out;
          }
          function containsBlacklistMatch(text) {
            if (!text) return false;
            const { normalized } = normalizeText(text);
            if (!normalized) return false;
            const exRanges = getExceptionRanges(normalized);
            return Object.keys(CATEGORY_REGEX).some((cat) => {
              const re = CATEGORY_REGEX[cat];
              if (!re || !isCategoryEnabled(cat)) return false;
              re.lastIndex = 0;
              let m;
              while ((m = re.exec(normalized)) !== null) {
                if (m[0].length === 0) {
                  re.lastIndex++;
                  continue;
                }
                if (!exRanges.length || !insideException(exRanges, m.index, m.index + m[0].length)) return true;
              }
              return false;
            });
          }
          window.NazafaCensor = {
            censorText,
            containsBlacklistMatch,
            normalizeText,
            normalizeArabicTerm,
            isCategoryEnabled
          };
        })();
        ;
        (function() {
          "use strict";
          const NAZAFA_SUBS_VER = "1.1.4";
          if (window.__salikSubsVer === NAZAFA_SUBS_VER) return;
          window.__salikSubsVer = NAZAFA_SUBS_VER;
          const nazafaSubsAlive = () => window.__salikSubsVer === NAZAFA_SUBS_VER && (typeof nazafaContextAlive !== "function" || nazafaContextAlive());
          const setInterval = (fn, ms, ...args) => {
            const id = window.setInterval(() => {
              if (!nazafaSubsAlive()) {
                window.clearInterval(id);
                return;
              }
              fn(...args);
            }, ms);
            return id;
          };
          const nazafaIsStremio = window.location.hostname.includes("stremio");
          const nazafaIsAmazon = window.location.hostname.includes("primevideo") || window.location.hostname.includes("amazon");
          const nazafaCoreCensorText = window.NazafaCensor.censorText;
          const nazafaCoreContainsBlacklistMatch = window.NazafaCensor.containsBlacklistMatch;
          const CHARS_PER_SECOND = 15;
          const MIN_LINE_DURATION_MS = 700;
          const MAX_LINE_DURATION_MS = 6e3;
          const MUTE_PADDING_MS = 220;
          let scheduledUnmuteAt = 0;
          let unmuteTimer = null;
          function startMuteWindow(durationMs) {
            try {
              if (typeof broadcastToAllFrames !== "function") return;
              broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "mute", source: "subs" });
              const endsAt = Date.now() + durationMs;
              if (endsAt > scheduledUnmuteAt) {
                scheduledUnmuteAt = endsAt;
                if (unmuteTimer) clearTimeout(unmuteTimer);
                unmuteTimer = setTimeout(() => {
                  broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unmute", source: "subs" });
                  unmuteTimer = null;
                  scheduledUnmuteAt = 0;
                }, durationMs);
              }
            } catch (e) {
            }
          }
          function scheduleWordMute(delayMs, durationMs) {
            if (delayMs <= 0) startMuteWindow(durationMs);
            else setTimeout(() => startMuteWindow(durationMs), delayMs);
          }
          const MIN_WORD_CHAR_UNITS = 3;
          const WORD_GAP_UNITS = 1;
          function tokenizeWordsWithOffsets(text) {
            const words = [];
            const re = /\S+/g;
            let m;
            while ((m = re.exec(text)) !== null) {
              words.push({ start: m.index, end: m.index + m[0].length });
            }
            return words;
          }
          function buildWordTimeline(text, estimatedLineDurationMs) {
            const words = tokenizeWordsWithOffsets(text);
            if (!words.length) return [];
            const weights = words.map((w) => Math.max(MIN_WORD_CHAR_UNITS, w.end - w.start) + WORD_GAP_UNITS);
            const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
            let cursorMs = 0;
            return words.map((w, i) => {
              const durationMs = weights[i] / totalWeight * estimatedLineDurationMs;
              const entry = { start: w.start, end: w.end, startMs: cursorMs, endMs: cursorMs + durationMs };
              cursorMs += durationMs;
              return entry;
            });
          }
          function scheduleAutoMuteForMatches(original, mergedRanges) {
            const lineLength = original.length;
            if (!mergedRanges.length || !lineLength) return;
            const estimatedLineDurationMs = Math.min(
              MAX_LINE_DURATION_MS,
              Math.max(MIN_LINE_DURATION_MS, lineLength / CHARS_PER_SECOND * 1e3)
            );
            const timeline = buildWordTimeline(original, estimatedLineDurationMs);
            if (!timeline.length) return;
            mergedRanges.forEach(([s, e]) => {
              const overlapping = timeline.filter((w) => w.end > s && w.start < e);
              if (!overlapping.length) return;
              const startMs = Math.min(...overlapping.map((w) => w.startMs));
              const endMs = Math.max(...overlapping.map((w) => w.endMs));
              const delay = Math.max(0, startMs - MUTE_PADDING_MS);
              const duration = Math.max(300, endMs - startMs + MUTE_PADDING_MS * 2);
              scheduleWordMute(delay, duration);
            });
          }
          const SUBTITLE_SELECTORS = [
            ".player-timedtext",
            ".ytp-caption-window-container",
            ".captions-display",
            ".shaka-text-container",
            ".vjs-text-track-display",
            ".bmpui-subtitle-label",
            ".jw-captions",
            ".plyr__captions",
            ".vp-captions",
            "[class*='timedtext']",
            "[class*='caption']",
            "[class*='subtitle']",
            "[class*='cue']",
            "[class*='track-display']",
            "[aria-live]"
          ].join(", ");
          const observedContainers = /* @__PURE__ */ new WeakSet();
          function getPlayerRootContainers() {
            const roots = [];
            try {
              const videos = Array.from(document.querySelectorAll("video"));
              videos.forEach((video) => {
                let node = video;
                for (let i = 0; i < 4 && node.parentElement; i++) {
                  node = node.parentElement;
                }
                if (node && node.nodeType === Node.ELEMENT_NODE) roots.push(node);
              });
            } catch (e) {
            }
            return roots;
          }
          function collectTextNodes(root) {
            const nodes = [];
            try {
              if (root.nodeType === Node.TEXT_NODE) {
                nodes.push(root);
                return nodes;
              }
              const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
              let n;
              while (n = walker.nextNode()) nodes.push(n);
            } catch (e) {
            }
            return nodes;
          }
          function collectLineGroups(container) {
            const textNodes = collectTextNodes(container);
            if (!textNodes.length) return [];
            const groups = [];
            let current = [];
            let lastTop = null;
            for (const node of textNodes) {
              let top = null;
              try {
                const el = node.parentElement;
                const rect = el ? el.getBoundingClientRect() : null;
                if (rect && rect.height > 0) top = rect.top;
              } catch (e) {
              }
              if (top === null) top = lastTop;
              if (lastTop !== null && top !== null && Math.abs(top - lastTop) > 4 && current.length) {
                groups.push(current);
                current = [];
              }
              lastTop = top;
              current.push(node);
            }
            if (current.length) groups.push(current);
            return groups;
          }
          const nazafaIsYoutube = /(^|\.)youtube\.com$/i.test(window.location.hostname);
          const NAZAFA_YT_BLEEP_RE = /\[\s*_+\s*\]/;
          let nazafaYtCaptionMuted = false;
          let nazafaYtTimedActive = false;
          window.addEventListener("message", (event) => {
            if (event.source !== window || !event.data || event.data.type !== "NAZAFA_YT_TIMED_ACTIVE") return;
            nazafaYtTimedActive = !!event.data.active;
          });
          function nazafaYtAutoMuteOn() {
            return typeof nazafaYtAutoMuteEnabled === "undefined" || !!nazafaYtAutoMuteEnabled;
          }
          function nazafaYtMuteNow(lineLength) {
            if (!nazafaIsYoutube || nazafaYtTimedActive || !nazafaYtAutoMuteOn()) return;
            const durationMs = Math.min(MAX_LINE_DURATION_MS, Math.max(MIN_LINE_DURATION_MS, lineLength / CHARS_PER_SECOND * 1e3));
            nazafaYtCaptionMuted = true;
            startMuteWindow(durationMs);
          }
          function nazafaYtUnmuteNow() {
            if (!nazafaIsYoutube || !nazafaYtCaptionMuted || nazafaYtTimedActive) return;
            nazafaYtCaptionMuted = false;
            try {
              if (unmuteTimer) clearTimeout(unmuteTimer);
              unmuteTimer = null;
              scheduledUnmuteAt = 0;
              broadcastToAllFrames({ type: "NAZAFA_EXECUTE_ACTION", action: "unmute", source: "subs" });
            } catch (e) {
            }
          }
          const NAZAFA_YT_BLEEP_ALL_RE = /\s*\[\s*_+\s*\]/g;
          function nazafaStripYtBleep(textNodes) {
            if (typeof nazafaSubtitleCensorEnabled !== "undefined" && !nazafaSubtitleCensorEnabled) return;
            textNodes.forEach((n) => {
              const v = n.nodeValue || "";
              if (!NAZAFA_YT_BLEEP_RE.test(v)) return;
              const out = v.replace(NAZAFA_YT_BLEEP_ALL_RE, "");
              if (out !== v) n.nodeValue = out;
            });
          }
          const nazafaLineSeen = /* @__PURE__ */ new Map();
          function nazafaMuteFromShownLine(censoredLine) {
            if (nazafaIsYoutube || !nazafaYtAutoMuteOn()) return;
            const now = Date.now();
            const seen = nazafaLineSeen.get(censoredLine);
            if (seen && now - seen < 8e3) return;
            nazafaLineSeen.set(censoredLine, now);
            if (nazafaLineSeen.size > 200) nazafaLineSeen.delete(nazafaLineSeen.keys().next().value);
            const ranges = [];
            let at = censoredLine.indexOf("*&^");
            while (at !== -1) {
              ranges.push([at, at + 3]);
              at = censoredLine.indexOf("*&^", at + 3);
            }
            scheduleAutoMuteForMatches(censoredLine, ranges);
          }
          function processTextNodeGroup(textNodes) {
            if (!textNodes.length) return;
            const combined = textNodes.map((n) => n.nodeValue).join("");
            if (!combined || !combined.trim() || combined.length > 500) return;
            const censored = nazafaCoreCensorText(combined);
            if (censored === combined) {
              if (nazafaIsYoutube && NAZAFA_YT_BLEEP_RE.test(combined)) {
                nazafaYtMuteNow(combined.length);
                nazafaStripYtBleep(textNodes);
                return;
              }
              if (combined.indexOf("*&^") !== -1) {
                nazafaYtMuteNow(combined.length);
                nazafaMuteFromShownLine(combined);
                return;
              }
              nazafaYtUnmuteNow();
              return;
            }
            nazafaYtMuteNow(combined.length);
            nazafaMuteFromShownLine(censored);
            if (typeof nazafaSubtitleCensorEnabled !== "undefined" && !nazafaSubtitleCensorEnabled) return;
            const perNodeCensored = textNodes.map((n) => nazafaCoreCensorText(n.nodeValue));
            if (perNodeCensored.join("") === censored) {
              textNodes.forEach((n, i) => {
                n.nodeValue = perNodeCensored[i];
              });
            } else {
              textNodes[0].nodeValue = censored;
              for (let i = 1; i < textNodes.length; i++) textNodes[i].nodeValue = "";
            }
          }
          function processContainer(container) {
            try {
              const censorOn = typeof nazafaSubtitleCensorEnabled === "undefined" || !!nazafaSubtitleCensorEnabled;
              if (!censorOn && !nazafaYtAutoMuteOn()) return;
              const groups = collectLineGroups(container);
              if (!groups.length) nazafaYtUnmuteNow();
              for (const group of groups) processTextNodeGroup(group);
            } catch (e) {
            }
          }
          function isPlausibleSubtitleContainer(container) {
            try {
              if (container.querySelector('button, a[href], input, select, [role="button"], [role="menu"], [role="menuitem"], [role="tablist"]')) {
                return false;
              }
            } catch (e) {
            }
            return true;
          }
          function attachObserverTo(container) {
            if (observedContainers.has(container)) return;
            if (!isPlausibleSubtitleContainer(container)) return;
            observedContainers.add(container);
            processContainer(container);
            const observer = new MutationObserver(() => {
              if (!isPlausibleSubtitleContainer(container)) return;
              processContainer(container);
            });
            observer.observe(container, { childList: true, subtree: true, characterData: true });
          }
          function scanForSubtitleContainers() {
            try {
              document.querySelectorAll(SUBTITLE_SELECTORS).forEach(attachObserverTo);
              getPlayerRootContainers().forEach(attachObserverTo);
            } catch (e) {
            }
          }
          if (!nazafaIsAmazon) {
            scanForSubtitleContainers();
            setInterval(scanForSubtitleContainers, 1500);
          }
          const watchedTextTracks = /* @__PURE__ */ new WeakSet();
          const handledCues = /* @__PURE__ */ new WeakSet();
          const originalCueText = /* @__PURE__ */ new WeakMap();
          function findEnglishTextTrack(video) {
            try {
              if (!video || !video.textTracks) return null;
              for (let i = 0; i < video.textTracks.length; i++) {
                const track = video.textTracks[i];
                if (track.kind !== "subtitles" && track.kind !== "captions") continue;
                const lang = (track.language || "").toLowerCase();
                const label = (track.label || "").toLowerCase();
                if (lang.startsWith("en") || label.includes("english") || label.includes("انجلي") || label.includes("إنجلي")) {
                  return track;
                }
              }
            } catch (e) {
            }
            return null;
          }
          function muteInsideCue(cue, censoredText, video) {
            const ranges = [];
            let at = censoredText.indexOf("*&^");
            while (at !== -1) {
              ranges.push([at, at + 3]);
              at = censoredText.indexOf("*&^", at + 3);
            }
            if (!ranges.length) return;
            const cueMs = Math.max(MIN_LINE_DURATION_MS, (cue.endTime - cue.startTime) * 1e3);
            const timeline = buildWordTimeline(censoredText, cueMs);
            const intoCueMs = Math.max(0, (video.currentTime - cue.startTime) * 1e3);
            const rate = video.playbackRate || 1;
            ranges.forEach(([s, e]) => {
              const words = timeline.filter((w) => w.end > s && w.start < e);
              if (!words.length) return;
              const startMs = Math.min(...words.map((w) => w.startMs)), endMs = Math.max(...words.map((w) => w.endMs));
              if (endMs + MUTE_PADDING_MS < intoCueMs) return;
              const delay = Math.max(0, (startMs - MUTE_PADDING_MS - intoCueMs) / rate);
              const duration = Math.max(300, (endMs + MUTE_PADDING_MS - Math.max(intoCueMs, startMs - MUTE_PADDING_MS)) / rate);
              scheduleWordMute(delay, duration);
            });
          }
          function handleTrackCues(track, video, showing) {
            try {
              const activeCues = track.activeCues;
              if (!activeCues || !activeCues.length) return;
              const censorOn = typeof nazafaSubtitleCensorEnabled === "undefined" || !!nazafaSubtitleCensorEnabled;
              for (let i = 0; i < activeCues.length; i++) {
                const cue = activeCues[i];
                if (handledCues.has(cue)) continue;
                handledCues.add(cue);
                const raw = String(originalCueText.has(cue) ? originalCueText.get(cue) : cue.text || "");
                const plain = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
                if (!plain) continue;
                let censored = nazafaCoreCensorText(plain);
                if (nazafaIsYoutube && NAZAFA_YT_BLEEP_RE.test(plain)) censored = plain.replace(NAZAFA_YT_BLEEP_ALL_RE, " *&^");
                if (censored === plain && plain.indexOf("*&^") === -1) continue;
                if (nazafaYtAutoMuteOn() && !(nazafaIsYoutube && nazafaYtTimedActive)) muteInsideCue(cue, censored, video);
                if (showing && censorOn && "text" in cue) {
                  try {
                    originalCueText.set(cue, raw);
                    cue.text = nazafaCoreCensorText(raw).replace(NAZAFA_YT_BLEEP_ALL_RE, "");
                  } catch (e) {
                  }
                }
              }
            } catch (e) {
            }
          }
          function watchTrack(track, video) {
            if (watchedTextTracks.has(track)) return;
            watchedTextTracks.add(track);
            track.addEventListener("cuechange", () => handleTrackCues(track, video, track.mode === "showing"));
          }
          function ensureTextTrackWatchers() {
            try {
              const video = (typeof getActiveVideoElement === "function" ? getActiveVideoElement() : null) || document.querySelector("video");
              if (!video || !video.textTracks) return;
              for (let i = 0; i < video.textTracks.length; i++) {
                const t = video.textTracks[i];
                if ((t.kind === "subtitles" || t.kind === "captions") && t.mode === "showing") watchTrack(t, video);
              }
              const english = findEnglishTextTrack(video);
              if (english && !nazafaIsStremio) {
                if (english.mode === "disabled") english.mode = "hidden";
                watchTrack(english, video);
              }
            } catch (e) {
            }
          }
          if (!nazafaIsAmazon) {
            ensureTextTrackWatchers();
            setInterval(ensureTextTrackWatchers, 2e3);
          }
          if (nazafaIsAmazon) {
            let censorAmazonCaptionElement = function(el) {
              try {
                if (typeof nazafaSubtitleCensorEnabled !== "undefined" && !nazafaSubtitleCensorEnabled) return;
                if (typeof nazafaCoreCensorText !== "function") {
                  console.warn("⚠️ Nazafa Amazon: nazafaCoreCensorText مش موجودة، مش هينفّذ تشفير.");
                  return;
                }
                Array.from(el.childNodes).forEach((node) => {
                  if (node.nodeType !== Node.TEXT_NODE) return;
                  const original = node.nodeValue || "";
                  if (!original.trim()) return;
                  if (lastProcessedValue.get(node) === original) return;
                  const censored = nazafaCoreCensorText(original);
                  if (censored !== original) {
                    node.nodeValue = censored;
                    lastProcessedValue.set(node, censored);
                    console.log("🔒 Nazafa Amazon: اتشفّر سطر ترجمة:", original, "→", censored);
                  } else {
                    lastProcessedValue.set(node, original);
                  }
                });
              } catch (e) {
                console.error("❌ Nazafa Amazon: خطأ أثناء محاولة تشفير الترجمة:", e);
              }
            };
            console.log("🎬 Nazafa Amazon: قسم 7 بدأ التشغيل، NazafaCensor متاح؟", typeof nazafaCoreCensorText === "function");
            const AMAZON_CAPTIONS_SELECTOR = ".atvwebplayersdk-captions-text";
            const lastProcessedValue = /* @__PURE__ */ new WeakMap();
            const amazonCaptionsObserver = new MutationObserver((mutations) => {
              try {
                mutations.forEach((m) => {
                  m.addedNodes && m.addedNodes.forEach((n) => {
                    if (n.nodeType === Node.ELEMENT_NODE) {
                      if (n.matches && n.matches(AMAZON_CAPTIONS_SELECTOR)) censorAmazonCaptionElement(n);
                      n.querySelectorAll && n.querySelectorAll(AMAZON_CAPTIONS_SELECTOR).forEach(censorAmazonCaptionElement);
                    } else if (n.nodeType === Node.TEXT_NODE && n.parentElement) {
                      const el = n.parentElement.closest(AMAZON_CAPTIONS_SELECTOR);
                      if (el) censorAmazonCaptionElement(el);
                    }
                  });
                  if (m.type === "characterData" && m.target && m.target.parentElement) {
                    const el = m.target.parentElement.closest(AMAZON_CAPTIONS_SELECTOR);
                    if (el) censorAmazonCaptionElement(el);
                  }
                });
              } catch (e) {
                console.error("❌ Nazafa Amazon: خطأ جوه الـ MutationObserver:", e);
              }
            });
            amazonCaptionsObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
            document.querySelectorAll(AMAZON_CAPTIONS_SELECTOR).forEach(censorAmazonCaptionElement);
          }
        })();
      })(__salikChrome);
    } catch (e) {
      console.error("[Salik] isolated scripts failed", e);
    }
    try {
      (function() {
        (function(root) {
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
          const loggedUnknown = /* @__PURE__ */ new Set();
          function logUnknownCategory(raw) {
            const key = String(raw);
            if (loggedUnknown.has(key)) return;
            loggedUnknown.add(key);
            try {
              console.warn("[Salik] Unknown filter category, scene not assigned to any group:", JSON.stringify(raw));
            } catch (e) {
            }
          }
          function normalizeToGroupKey(rawCategory) {
            const cat = String(rawCategory == null ? "" : rawCategory).trim().toLowerCase();
            if (!cat) {
              logUnknownCategory(rawCategory);
              return null;
            }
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
            return String(str).replace(/[ً-ٰٟ]/g, "").replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ـ/g, "");
          }
          function buildHaystack(filterItem) {
            const raw = [filterItem.reason, filterItem.original_description].filter(Boolean).join(" ").toLowerCase();
            return normalizeArabic(raw);
          }
          const ARABIC_RE = /[؀-ۿ]/;
          const WORD_BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}])";
          const WORD_BOUNDARY_AFTER = "(?![\\p{L}\\p{N}])";
          const ARABIC_PREFIX = "(?:[وف]?(?:[بلك]?ال|لل|[بلك])?)";
          const NO_KAF_PREFIX = new Set(["بيرة", "بيره"].map(normalizeArabic));
          function escapeRegex(s) {
            return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          }
          const regexCache = /* @__PURE__ */ new Map();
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
          function belongsOnlyTo(filterItem, groupKey, subKey) {
            const parts = classify(filterItem);
            if (parts.length !== 1 || parts[0].groupKey !== groupKey) return false;
            if (subKey === void 0) return true;
            const keys = parts[0].subKeys;
            return keys.length === 0 ? subKey === OTHER_SUBKEY : keys.length === 1 && keys[0] === subKey;
          }
          function groupAllows(groupSettings, subKeys) {
            if (!groupSettings || groupSettings.enabled === false) return false;
            if (!subKeys.length) return true;
            const subs = groupSettings.subs || {};
            return subKeys.some((k) => subs[k] !== false);
          }
          function isUnverifiedAllowed(filterItem, settings) {
            return !(filterItem && filterItem.verified === false) || !!(settings && settings.communityUnverified === true);
          }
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
            const set = /* @__PURE__ */ new Set();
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
          const SYNC_OFFER_S = 2, SYNC_MISMATCH_S = 60;
          function syncDecision(videoDuration, runtimeSec, hasUserOffset, scale) {
            const d = Number(videoDuration) * (Number(scale) > 0 ? Number(scale) : 1), r = Number(runtimeSec);
            if (hasUserOffset || !(d > 0) || !isFinite(d) || !(r > 0)) return { status: "ok", diff: 0 };
            const diff = d - r;
            const abs = Math.abs(diff);
            return { status: abs > SYNC_MISMATCH_S ? "mismatch" : abs > SYNC_OFFER_S ? "offer" : "ok", diff: Math.round(diff * 10) / 10 };
          }
          const NTSC_FILM = 24e3 / 1001;
          const RELEASES = {
            webdl: { fps: NTSC_FILM, ar: "WEB-DL / WEBRip / منصة بث", en: "WEB-DL / WEBRip / streaming" },
            bluray: { fps: NTSC_FILM, ar: "Blu-ray / BDRip / BRRip", en: "Blu-ray / BDRip / BRRip" },
            bluray24: { fps: 24, ar: "Blu-ray بسرعة 24.000", en: "Blu-ray at 24.000 fps" },
            dvd_ntsc: { fps: NTSC_FILM, ar: "DVD أمريكي (NTSC)", en: "DVD (NTSC)" },
            dvd_pal: { fps: 25, ar: "DVD / تلفزيون أوروبي (PAL 25)", en: "DVD / TV (PAL, 25 fps)" }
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
              SCHEMA[groupKey].subcategories.forEach((s) => {
                subs[s.key] = true;
              });
              defaults[groupKey] = { enabled: true, subs };
            });
            return defaults;
          }
          function categorizeFiltersDetailed(filters) {
            const result = {};
            GROUP_KEYS.forEach((groupKey) => {
              const group = SCHEMA[groupKey];
              const bySub = {};
              group.subcategories.forEach((s) => {
                bySub[s.key] = [];
              });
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
            GROUP_KEYS.forEach((g) => {
              out[g] = { label: SCHEMA[g].unitLabel, verb: SCHEMA[g].verb, items: d[g].items };
            });
            return out;
          }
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
          function toggleTitleGroupStore(filters, disabledStore, groupKey, enable) {
            const store = JSON.parse(JSON.stringify(disabledStore || {}));
            const grp = titleGroupStates(filters, store, null).find((x) => x.g === groupKey);
            if (!grp) return store;
            const turnOn = enable === void 0 ? !grp.on : !!enable;
            grp.items.forEach((f) => {
              const m = store[f.__key] || (store[f.__key] = {});
              if (turnOn) delete m[f.id];
              else m[f.id] = true;
              if (!Object.keys(m).length) delete store[f.__key];
            });
            return store;
          }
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
          function num(v) {
            if (v === null || v === void 0 || v === "") return NaN;
            const n = typeof v === "number" ? v : parseFloat(v);
            return isFinite(n) ? n : NaN;
          }
          function timing(f) {
            const start = num(f.start_time !== void 0 ? f.start_time : f.start);
            const end = num(f.end_time !== void 0 ? f.end_time : f.end);
            if (!isFinite(start) || !isFinite(end) || end < start) return null;
            return { start, end, endValid: true };
          }
          function actionOf(f) {
            return String(f.action_type || f.action || "").toLowerCase().trim();
          }
          function resolveActiveFilters(filters, time, opts) {
            const o = opts || {};
            const disabled = o.disabledIds || {};
            const lead = o.lead || 0;
            const muteLead = o.muteLead !== void 0 ? o.muteLead : lead;
            const result = { skip: null, blur: null, mute: null, any: false, near: false };
            (filters || []).forEach((f) => {
              if (!f || disabled[f.id]) return;
              if (o.audioLang && !filterMatchesLang(f, o.audioLang)) return;
              const tm = timing(f);
              if (!tm) return;
              const allowed = f.source === "sponsorblock" || f.source === "youtube-captions" || shouldFilter(f, o.settings);
              if (o.nearWindow && tm.start - time > -1 && tm.start - time < o.nearWindow && allowed) result.near = true;
              if (!allowed) return;
              const a = actionOf(f);
              if (time < tm.start - (a === "mute" ? muteLead : lead) || time > tm.end) return;
              if (a === "skip") {
                if (tm.end > time && (!result.skip || tm.end > timing(result.skip).end)) result.skip = f;
              } else if (a === "blur" || a === "partial_blur") {
                if (!result.blur || actionOf(result.blur) === "partial_blur" && a === "blur") result.blur = f;
              } else if (a === "mute") {
                if (!result.mute) result.mute = f;
              }
            });
            result.any = !!(result.skip || result.blur || result.mute);
            if (result.any) result.near = true;
            return result;
          }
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
            YT_SKIP_OPTIONS.forEach((x) => {
              o[x.key] = true;
            });
            return o;
          }
          function ytSkipCategories(ytSkip) {
            const on = Object.assign(defaultYtSkip(), ytSkip || {});
            return YT_SKIP_OPTIONS.filter((x) => on[x.key] !== false).reduce((a, x) => a.concat(x.sb), []);
          }
          function sponsorBlockUrl(hashPrefix, categories) {
            return SPONSORBLOCK_API + encodeURIComponent(hashPrefix) + "?categories=" + encodeURIComponent(JSON.stringify(categories)) + "&actionTypes=" + encodeURIComponent(JSON.stringify(["skip"]));
          }
          function sponsorBlockToFilters(answer, videoId, ytSkip) {
            const cats = new Set(ytSkipCategories(ytSkip));
            const entry = (Array.isArray(answer) ? answer : []).find((x) => x && x.videoID === videoId);
            const out = [];
            (entry && entry.segments || []).forEach((sg) => {
              if (!sg || !cats.has(sg.category) || sg.actionType && sg.actionType !== "skip") return;
              const seg = sg.segment || [];
              const start = Number(seg[0]), end = Number(seg[1]);
              if (!isFinite(start) || !isFinite(end) || end - start < 0.5) return;
              const opt = YT_SKIP_OPTIONS.find((x) => x.sb.indexOf(sg.category) !== -1);
              out.push({
                id: "sb-" + (sg.UUID || sg.category + "-" + start),
                start,
                end,
                action_type: "skip",
                category: "youtube",
                original_description: opt ? opt.label : sg.category,
                source: "sponsorblock"
              });
            });
            return out.sort((a, b) => a.start - b.start);
          }
          const REMINDER_PATTERNS = [
            /\bsubscribe\b/,
            /\b(hit|smash|tap|press|click|leave|drop|give)( that| the| a| us a| me a)? (like|thumbs up)\b/,
            /\blike (button|and subscribe|the video)\b/,
            /\b(notification|notifications) (bell|on)\b/,
            /\b(ring|hit|click|tap) (the|that) bell\b/,
            /\bturn on (post )?notifications\b/,
            /(^|\s)[وف]?(اشترك|اشتركوا|اشتركو|اشتركي)(\s+(في|فى|ب)\s*(ال)?قنا(ه|ة))?(\s|$)/,
            /(^|\s)[وف]?(سبسكرايب|سابسكرايب|سبسكرايبوا)(\s|$)/,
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
            (json && json.events || []).forEach((ev) => {
              if (!ev || !ev.segs || !ev.segs.length) return;
              const text = ev.segs.map((sg) => sg.utf8 || "").join("").replace(/\n/g, " ").trim();
              if (!text) return;
              const start = (ev.tStartMs || 0) / 1e3;
              const end = start + (ev.dDurationMs || 0) / 1e3;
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
              id: "cap-" + Math.round(sg.start * 10),
              start: sg.start,
              end: sg.end,
              action_type: "skip",
              category: "youtube",
              original_description: "طلب الاشتراك أو اللايك: " + String(sg.text || "").slice(0, 80),
              source: "youtube-captions"
            }));
          }
          const MIN_TITLE_DURATION_S = 30;
          const AD_CONTAINER_SELECTOR = ".ad-showing, .ad-interrupting, .ytp-ad-module, .ytp-ad-player-overlay, .video-ads, [class~='ad-container'], [id~='ad-container']";
          function isAdOrPreviewVideo(video) {
            try {
              const d = video.duration;
              if (typeof d === "number" && isFinite(d) && d > 0 && d < MIN_TITLE_DURATION_S) return true;
              if (typeof video.closest === "function" && video.closest(AD_CONTAINER_SELECTOR)) return true;
            } catch (e) {
            }
            return false;
          }
          function titleVideoCandidates(videos) {
            return Array.from(videos || []).filter((video) => {
              try {
                if (video.offsetWidth === 0 || video.offsetHeight === 0) return false;
                return !isAdOrPreviewVideo(video);
              } catch (e) {
                return false;
              }
            });
          }
          function createMuteArbiter(io) {
            const sources = /* @__PURE__ */ new Set();
            let weMuted = false;
            let userMuted = false;
            return {
              acquire(src) {
                sources.add(src);
                if (!weMuted && !io.isMuted()) {
                  io.mute();
                  weMuted = true;
                }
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
              holding(src) {
                return src ? sources.has(src) : sources.size > 0;
              },
              get weMuted() {
                return weMuted;
              },
              get userMuted() {
                return userMuted;
              }
            };
          }
          const STREMIO_ID_RE = /^tt\d{7,9}(?::\d+:\d+)?$/i;
          const STREMIO_BARE_RE = /^tt\d{7,9}$/i;
          function normalizeId(raw) {
            return String(raw == null ? "" : raw).trim().replace(/%3A/gi, ":");
          }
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
            try {
              u = decodeURIComponent(u);
            } catch (e) {
            }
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
            let found = onPlatform.filter(([, it]) => {
              const e = platformEntry(it.platforms, platform);
              return e.id != null && String(e.id) === movieId;
            });
            if (!found.length) found = onPlatform.filter(([, it]) => {
              const e = platformEntry(it.platforms, platform);
              return !!e.url && idAppearsAsWholeSegment(e.url, movieId);
            });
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
            const seen = /* @__PURE__ */ new Set();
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
                const itemImdb = normalizeId(it.imdb_id || it.imdbId || st && st.id).toLowerCase();
                if (itemImdb && (itemImdb === ids.imdb || !ids.imdb.includes(":") && itemImdb === ids.imdb && it.type !== "episode")) {
                  addHit(key, it, "imdb");
                  continue;
                }
              }
              if (ids.tmdb) {
                const tmdbEntry = platformEntry(it.platforms, "tmdb");
                const itemTmdb = normalizeId(it.tmdb_id || it.tmdbId || tmdbEntry && tmdbEntry.id);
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
          function validateLibrary(lib) {
            const errors = [];
            if (!lib || typeof lib !== "object" || Array.isArray(lib)) return { ok: false, errors: ["root is not an object"] };
            const keys = Object.keys(lib);
            if (!keys.length) errors.push("library is empty");
            keys.forEach((key) => {
              const item = lib[key];
              if (!item || typeof item !== "object" || Array.isArray(item)) {
                errors.push(key + ": item is not an object");
                return;
              }
              if (item.filters === void 0 || item.filters === null || item.filters === "") return;
              if (!Array.isArray(item.filters)) {
                errors.push(key + ": filters is not an array");
                return;
              }
              const seen = /* @__PURE__ */ new Set();
              item.filters.forEach((f, i) => {
                const where = key + "#" + i;
                if (!f || typeof f !== "object") {
                  errors.push(where + ": filter is not an object");
                  return;
                }
                const id = f.id;
                if (id === void 0 || id === null || id === "") errors.push(where + ": missing id");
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
          const api = {
            SUBCATEGORY_SCHEMA: SCHEMA,
            GROUP_KEYS,
            OTHER_SUBKEY,
            normalizeToGroupKey,
            groupsOf,
            normalizeArabic,
            buildHaystack,
            keywordInText,
            keywordMatches,
            matchSubcategory,
            classify,
            matchAllSubcategories,
            belongsOnlyTo,
            isUnverifiedAllowed,
            withCommunityFlag,
            syncDecision,
            SYNC_OFFER_S,
            SYNC_MISMATCH_S,
            RELEASES,
            RELEASE_KEYS,
            normalizeRelease,
            releaseScale,
            guessRelease,
            shouldFilter,
            FILTER_LANGS,
            normalizeFilterLang,
            filterMatchesLang,
            availableFilterLangs,
            buildDefaultSettings,
            categorizeFiltersDetailed,
            categorizeFilters,
            titleGroupStates,
            toggleTitleGroupStore,
            subtitleCategoryEnabled,
            timing,
            actionOf,
            resolveActiveFilters,
            createMuteArbiter,
            validateLibrary,
            isAdOrPreviewVideo,
            titleVideoCandidates,
            normalizeId,
            findLibraryItem,
            findLibraryItemByKey,
            idAppearsAsWholeSegment,
            isDirectMediaUrl,
            extractExternalIdsFromUrl,
            suggestLibraryItemsForUrl,
            YT_SKIP_OPTIONS,
            defaultYtSkip,
            ytSkipCategories,
            sponsorBlockUrl,
            sponsorBlockToFilters,
            isReminderText,
            captionReminderSegments,
            captionReminderFilters
          };
          if (root) root.SalikFilterCore = api;
          if (typeof module === "object" && module && module.exports) module.exports = api;
        })(typeof globalThis !== "undefined" ? globalThis : this);
        ;
        (function() {
          const NAZAFA_MAIN_VER = "1.1.4";
          if (window.__salikMainVer === NAZAFA_MAIN_VER) return;
          window.__salikMainVer = NAZAFA_MAIN_VER;
          const nazafaIsCurrent = () => window.__salikMainVer === NAZAFA_MAIN_VER;
          const setInterval = (fn, ms, ...args) => {
            const id = window.setInterval(() => {
              if (!nazafaIsCurrent()) {
                window.clearInterval(id);
                return;
              }
              fn(...args);
            }, ms);
            return id;
          };
          let NAZAFA_NONCE = null;
          window.addEventListener("message", (event) => {
            const d = event.data;
            if (event.source !== window || !d || d.type !== "NAZAFA_HELLO" || NAZAFA_NONCE || typeof d.nonce !== "string") return;
            NAZAFA_NONCE = d.nonce;
          });
          function nazafaTrusted(event) {
            if (!nazafaIsCurrent() || !event || !event.data) return false;
            if (event.source === window) return !!NAZAFA_NONCE && event.data.nonce === NAZAFA_NONCE;
            try {
              return window.parent !== window && event.source === window.parent;
            } catch (e) {
              return false;
            }
          }
          try {
            window.postMessage({ type: "NAZAFA_MAIN_READY" }, "*");
          } catch (e) {
          }
          console.log("💪 Nazafa Engine: Main Executor Ready.");
          let isSystemMute = false;
          let nazafaSubtitleCensorEnabled = true;
          let nazafaInsultsEnabled = true;
          let nazafaYtAutoMuteEnabled = true;
          let nazafaLanguageEnabled = true;
          let nazafaGroupEnabled = { nudity: true, violence: true, language: true, substance: true };
          let nazafaSubSettings = {};
          window.addEventListener("message", (event) => {
            if (!event.data || event.data.type !== "NAZAFA_SUBTITLE_CENSOR_SETTING" || !nazafaTrusted(event)) return;
            nazafaSubtitleCensorEnabled = !!event.data.enabled;
            if (event.data.insultsEnabled !== void 0) nazafaInsultsEnabled = !!event.data.insultsEnabled;
            if (event.data.ytAutoMute !== void 0) nazafaYtAutoMuteEnabled = !!event.data.ytAutoMute;
            if (event.data.groups && typeof event.data.groups === "object") {
              nazafaGroupEnabled = Object.assign({}, nazafaGroupEnabled, event.data.groups);
              nazafaLanguageEnabled = nazafaGroupEnabled.language !== false;
            }
            if (event.data.subs && typeof event.data.subs === "object") nazafaSubSettings = event.data.subs;
          });
          let nazafaMuteVideo = null;
          let nazafaMutePlatform = void 0;
          function nazafaMuteIsNetflix() {
            return nazafaMutePlatform === "netflix" || !nazafaMutePlatform && typeof netflix !== "undefined";
          }
          function nazafaMuteTarget() {
            const v = typeof getActiveVideoElement === "function" && getActiveVideoElement() || nazafaMuteVideo;
            if (v) nazafaMuteVideo = v;
            return v;
          }
          const nazafaMute = globalThis.SalikFilterCore.createMuteArbiter({
            isMuted() {
              const v = nazafaMuteTarget();
              return v ? nazafaIsSilenced(v, nazafaMutePlatform) : false;
            },
            mute() {
              const v = nazafaMuteTarget();
              if (!v) return;
              isSystemMute = true;
              nazafaSilence(v, nazafaMutePlatform);
              if (nazafaMuteIsNetflix()) setNetflixMuted(true);
              setTimeout(() => {
                isSystemMute = false;
              }, 300);
            },
            unmute() {
              const v = nazafaMuteTarget();
              if (!v) return;
              isSystemMute = true;
              nazafaUnsilence(v, nazafaMutePlatform);
              if (nazafaMuteIsNetflix()) setNetflixMuted(false);
              setTimeout(() => {
                isSystemMute = false;
              }, 50);
            }
          });
          function nazafaMuteContext(video, platform) {
            if (video) nazafaMuteVideo = video;
            nazafaMutePlatform = platform;
          }
          let nazafaLastPlayingAt = 0;
          let nazafaPointerDown = false;
          let nazafaPointerUpAt = 0;
          if (window.location.hostname.includes("disneyplus.com")) {
            setInterval(() => {
              try {
                const v = getActiveVideoElement();
                if (v && !v.paused) nazafaLastPlayingAt = Date.now();
              } catch (e) {
              }
            }, 250);
            const down = () => {
              nazafaPointerDown = true;
            };
            const up = () => {
              nazafaPointerDown = false;
              nazafaPointerUpAt = Date.now();
            };
            ["pointerdown", "touchstart", "mousedown"].forEach((t) => window.addEventListener(t, down, true));
            ["pointerup", "pointercancel", "touchend", "touchcancel", "mouseup"].forEach((t) => window.addEventListener(t, up, true));
          }
          function nazafaDisneyResumeIfNeeded(dPlayer, video, wasPlaying) {
            if (!wasPlaying) return;
            let checks = 0;
            const timer = setInterval(() => {
              checks++;
              if (nazafaPointerDown && checks < 100) return;
              if (Date.now() - nazafaPointerUpAt < 600 && checks < 100) return;
              clearInterval(timer);
              const v = getActiveVideoElement() || video;
              if (v && v.paused) {
                try {
                  if (dPlayer && dPlayer.mediaPlayer && typeof dPlayer.mediaPlayer.play === "function") dPlayer.mediaPlayer.play();
                  else v.play().catch(() => {
                  });
                } catch (e) {
                  try {
                    v.play().catch(() => {
                    });
                  } catch (e2) {
                  }
                }
              }
            }, 100);
          }
          const nazafaIsDisney = window.location.hostname.includes("disneyplus.com");
          const NAZAFA_DISNEY_API_HOST_RE = /(^|\.)(bamgrid\.com|dssott\.com|disneyplus\.com|disney-plus\.net|bam-sdk\.com|bamtech\.co)$/i;
          function nazafaIsDisneySessionCandidateUrl(urlStr) {
            if (!urlStr) return false;
            if (/\.vtt|\.m3u8|\/dust\b/i.test(urlStr)) return false;
            let u;
            try {
              u = new URL(urlStr, location.href);
            } catch (e) {
              return false;
            }
            if (!NAZAFA_DISNEY_API_HOST_RE.test(u.hostname)) return false;
            return /\/(session|scenarios?|playback)(\/|$)/i.test(u.pathname);
          }
          let nazafaDisneyPlayheadCapturedOnce = false;
          function nazafaExtractDisneyPlaybackApiPlayhead(urlStr, bodyText) {
            if (!nazafaIsDisney) return;
            if (nazafaDisneyPlayheadCapturedOnce) return;
            if (!/\/playback\//i.test(urlStr) && !/scenario/i.test(urlStr)) return;
            try {
              const parsed = JSON.parse(bodyText);
              const pos = parsed && parsed.playhead && parsed.playhead.position;
              if (typeof pos === "number" && pos >= 0) {
                nazafaDisneyPlayheadCapturedOnce = true;
                window.postMessage({ type: "NAZAFA_DISNEY_PLAYHEAD", seconds: pos }, "*");
              }
            } catch (e) {
            }
          }
          function nazafaLogDisneySessionResponse(urlStr, bodyText) {
            if (!nazafaIsDisney) return;
            if (!bodyText) return;
            if (!nazafaIsDisneySessionCandidateUrl(urlStr)) return;
            nazafaExtractDisneyPlaybackApiPlayhead(urlStr, bodyText);
          }
          let nazafaDisneyStoreSubscribed = false;
          function nazafaTryAttachDisneyStore() {
            if (!nazafaIsDisney) return;
            if (nazafaDisneyStoreSubscribed) return;
            const player = document.querySelector("disney-web-player");
            if (!player || !player.stateStore || typeof player.stateStore.subscribe !== "function") return;
            nazafaDisneyStoreSubscribed = true;
            let lastMs = null;
            try {
              player.stateStore.subscribe(() => {
                try {
                  const state = player.stateStore.getState();
                  const ms = state && state.player && state.player.core && state.player.core.timeline && state.player.core.timeline.timeline && state.player.core.timeline.timeline.playheadPositionMs;
                  if (typeof ms === "number" && isFinite(ms) && ms !== lastMs) {
                    lastMs = ms;
                    window.postMessage({ type: "NAZAFA_DISNEY_LIVE_POSITION", seconds: ms / 1e3 }, "*");
                  }
                } catch (e) {
                }
              });
            } catch (e) {
              nazafaDisneyStoreSubscribed = false;
            }
          }
          if (nazafaIsDisney) {
            const nazafaDisneyStoreAttachInterval = setInterval(() => {
              nazafaTryAttachDisneyStore();
              if (nazafaDisneyStoreSubscribed) clearInterval(nazafaDisneyStoreAttachInterval);
            }, 500);
          }
          const nazafaIsAmazon = /(^|\.)(primevideo\.com|amazon\.[a-z.]+)$/i.test(window.location.hostname);
          const NAZAFA_AMAZON_PLAYBACK_RESOURCES_RE = /\/playback\/prs\/GetVodPlaybackResources/i;
          function nazafaExtractAmazonLiveEpisodeId(urlStr) {
            if (!nazafaIsAmazon) return;
            if (!NAZAFA_AMAZON_PLAYBACK_RESOURCES_RE.test(urlStr)) return;
            try {
              const u = new URL(urlStr, location.href);
              const titleId = u.searchParams.get("titleId");
              if (titleId) {
                window.postMessage({ type: "NAZAFA_AMAZON_LIVE_EPISODE_ID", id: titleId }, "*");
              }
            } catch (e) {
            }
          }
          const nazafaIsAppleTV = /(^|\.)tv\.apple\.com$/i.test(window.location.hostname);
          const NAZAFA_APPLETV_PLAYMETADATA_RE = /\/api\/uts\/v3\/contents\/play-metadata\/vod/i;
          function nazafaExtractAppleTVLiveEpisodeId(urlStr) {
            if (!nazafaIsAppleTV) return;
            if (!NAZAFA_APPLETV_PLAYMETADATA_RE.test(urlStr)) return;
            try {
              const u = new URL(urlStr, location.href);
              const externalId = u.searchParams.get("externalId");
              if (externalId) {
                window.postMessage({ type: "NAZAFA_APPLETV_LIVE_EPISODE_ID", id: externalId }, "*");
              }
            } catch (e) {
            }
          }
          const NazafaCensorCore = (function() {
            "use strict";
            const DIACRITICS_RE = /[ً-ٰٕۖ-ۭـ]/;
            function normalizeText(text) {
              let normalized = "";
              const map = [];
              for (let i = 0; i < text.length; i++) {
                const ch = text[i];
                if (DIACRITICS_RE.test(ch)) continue;
                let nch = ch;
                if (ch === "أ" || ch === "إ" || ch === "آ" || ch === "ٱ") nch = "ا";
                else if (ch === "ى") nch = "ي";
                else if (ch === "ة") nch = "ه";
                else nch = ch.toLowerCase();
                normalized += nch;
                map.push(i);
              }
              return { normalized, map };
            }
            const NAZAFA_SUBTITLE_BLACKLIST = {
              explicit: [
                "الاستمناء",
                "استمنى",
                "لاعق القضبان",
                "زير النساء",
                "خصية",
                "تعري",
                "ضاجعت",
                "داعر",
                "الداعر",
                "نهود",
                "شاذ",
                "الشاذ",
                "اغتصب",
                "اغتصبت",
                "اغتصبوا",
                "اغتصبو",
                "يغتصب",
                "تغتصب",
                "نغتصب",
                "اغتصاب",
                "مغتصب",
                "مغتصبة",
                "مغتصبين",
                "مغتصبون",
                "rape",
                "raped",
                "raping",
                "rapist",
                "rapists",
                "نيك",
                "ينيك",
                "متناك",
                "منيوك",
                "كس",
                "طيز",
                "زب",
                "عارية",
                "عاهره",
                "قحبه",
                "شرموطه",
                "لحس",
                "جماع",
                "مؤخرات",
                "مؤخرة",
                "مثيرة",
                "سافلة",
                "زير نساء",
                "تنام مع",
                "السفلة",
                "عاشر",
                "يعاشر",
                "تعاشر",
                "مثيرات",
                "جذّابة",
                "فاتنة",
                "عشيقة",
                "العلاقة الجنسية",
                "العلاقات الجنسية",
                "المشاهد الجنسية",
                "الأفعال الجنسية",
                "الممارسة الجنسية",
                "الأمور الجنسية",
                "الاعتداء الجنسي",
                "التحرش الجنسي",
                "ممارسة الجنس",
                "لممارسة الجنس",
                "يمارس الجنس",
                "يمارسون الجنس",
                "يمارسان الجنس",
                "تمارس الجنس",
                "تمارسون الجنس",
                "مارس الجنس",
                "مارسوا الجنس",
                "مارست الجنس",
                "مارسا الجنس",
                "نمارس الجنس",
                "أمارس الجنس",
                "المداعبة",
                "يضاجع",
                "اضاجع",
                "ضاجع",
                "المؤخرة",
                "مؤخرتك",
                "مؤخرتي",
                "جنسية",
                "العلاقة الحميمة",
                "الخلاعية",
                "الخصيتان",
                "العاهرة",
                "عاهرة",
                "fuck",
                "fucking",
                "fucked",
                "fucker",
                "motherfucker",
                "pussy",
                "dick",
                "cock",
                "cunt",
                "blowjob",
                "handjob",
                "porn",
                "horny",
                "nude",
                "naked",
                "boobs",
                "orgasm",
                "خرا",
                "خره",
                "قحاب",
                "شراميط",
                "زق",
                "جنسي",
                "عاري",
                "سكس",
                "فاجرة",
                "fucks",
                "fuckin",
                "fuckin'",
                "fuckers",
                "fuckup",
                "fuckups",
                "motherfuckers",
                "fuckface",
                "fuckwit",
                "fuckhead",
                "fuckery",
                "fucktard",
                "dicks",
                "dickhead",
                "dickheads",
                "cocks",
                "cocksucker",
                "pussies",
                "whore",
                "whores",
                "whorish",
                "slut",
                "sluts",
                "slutty",
                "sex",
                "sexy",
                "sexual",
                "nudity",
                "breasts",
                "condoms",
                "penis",
                "vagina",
                "butt",
                "butts",
                "hot",
                "قضيب",
                "ثدي",
                "واقي ذكري",
                "sleeping with",
                "sleep with",
                "كسمك",
                "كسمين",
                "زبر",
                "زانية",
                "زاني",
                "دعارة",
                "غبي",
                "كس اخت",
                "بدين",
                "الساقطة",
                "اباحي",
                "افلام اباحية",
                "فحش",
                "فاحشة",
                "شبق",
                "مخنث",
                "المخنثين",
                "cockhead",
                "cockblock",
                "pecker",
                "whorehouse",
                "hooker",
                "hookers",
                "skank",
                "vaginal",
                "pornography",
                "cum",
                "jizz",
                "dildo",
                "vibrator",
                "semen",
                "testicle",
                "testicles",
                "scrotum",
                "rimjob",
                "gangbang",
                "threesome",
                "foursome",
                "orgy",
                "masturbate",
                "jackoff",
                "jerkoff",
                "fellatio",
                "cunnilingus",
                "muff",
                "مزز",
                "مزة"
              ],
              profanity: [
                "فشخ",
                "فشخت",
                "فشخته",
                "فشختها",
                "فشختهم",
                "فشختك",
                "فشخنا",
                "فشخناهم",
                "فشخناكم",
                "فشخوا",
                "فشخو",
                "فشخوه",
                "فشخوها",
                "فشخوهم",
                "يفشخ",
                "تفشخ",
                "نفشخ",
                "افشخ",
                "هفشخ",
                "هيفشخ",
                "هتفشخ",
                "هنفشخ",
                "هيفشخوا",
                "هتفشخوا",
                "بيفشخ",
                "بتفشخ",
                "بنفشخ",
                "بيفشخوا",
                "بتفشخوا",
                "اتفشخ",
                "اتفشخت",
                "اتفشخوا",
                "يتفشخ",
                "تتفشخ",
                "هيتفشخ",
                "هتتفشخ",
                "بيتفشخ",
                "بتتفشخ",
                "فاشخ",
                "فاشخة",
                "فاشخين",
                "مفشوخ",
                "مفشوخة",
                "مفشوخين",
                "فشخان",
                "فشخانة",
                "فشيخ",
                "الفشخ",
                "بن الجزمة",
                "ابن الجزمة",
                "يخربيت امك",
                "يا نهار اسود",
                "يانهار اسود",
                "نهارك اسود",
                "يا نهارك اسود",
                "يا نهار ازرق",
                "motherfucher",
                "الخراء",
                "خراء",
                "وغدا",
                "متعاليا",
                "اغتصب",
                "اغتصبت",
                "اغتصبوا",
                "اغتصبو",
                "يغتصب",
                "تغتصب",
                "نغتصب",
                "اغتصاب",
                "مغتصب",
                "مغتصبة",
                "مغتصبين",
                "مغتصبون",
                "rape",
                "raped",
                "raping",
                "rapist",
                "rapists",
                "ابن الكلب",
                "يا كلب",
                "حقير",
                "وسخ",
                "خول",
                "ابن الحرام",
                "يلعن",
                "لعنه الله",
                "جعة",
                "مضاجعة",
                "الجعة",
                "لعينة",
                "يلعن",
                "ينعل",
                "الوساخة",
                "اللعينة",
                "اللعنة",
                "اللعين",
                "لعين",
                "غبي",
                "ابن الرب",
                "حثالة",
                "قبّلني",
                "السافل",
                "متعجرف",
                "ابول",
                "آلهة",
                "تبول",
                "تفو عليك",
                "يا حيوان",
                "روح انقلع",
                "يشخو",
                "يا غبي",
                "الحقير",
                "يسوع",
                "المسيح",
                "الوغد",
                "وغد",
                "فحل",
                "الفحل",
                "الخرقى",
                "باست",
                "هانومان",
                "bitch",
                "asshole",
                "bastard",
                "shit",
                "bullshit",
                "damn",
                "goddamn",
                "jerk",
                "scumbag",
                "dumbass",
                "prick",
                "douche",
                "loser",
                "حيوان",
                "جبان",
                "الجبناء",
                "معفن",
                "معفنة",
                "نذل",
                "تافه",
                "زبالة",
                "خنزير",
                "كلب",
                "كلاب",
                "جحيم",
                "لعنة",
                "ملعون",
                "ملاعين",
                "effing",
                "effin",
                "effin'",
                "freaking",
                "freakin",
                "freakin'",
                "frigging",
                "friggin",
                "friggin'",
                "shits",
                "shitty",
                "shitting",
                "shittin'",
                "shithead",
                "shitheads",
                "bullshitting",
                "horseshit",
                "shitfaced",
                "shite",
                "ass",
                "asses",
                "assholes",
                "jackass",
                "jackasses",
                "dumbasses",
                "badass",
                "hardass",
                "asswipe",
                "arse",
                "arsehole",
                "bitches",
                "bitchy",
                "bitching",
                "bitchin'",
                "bastards",
                "damned",
                "damnit",
                "dammit",
                "damning",
                "goddammit",
                "goddamnit",
                "hell",
                "helluva",
                "godawful",
                "jesus",
                "christ",
                "lord",
                "pisses",
                "pissed",
                "pissing",
                "pissy",
                "pissin'",
                "piss",
                "crap",
                "craps",
                "crappy",
                "pricks",
                "twat",
                "twats",
                "wank",
                "wanker",
                "wankers",
                "wanking",
                "wankin'",
                "douchebag",
                "douchebags",
                "bloody",
                "bugger",
                "buggered",
                "bollocks",
                "tosser",
                "git",
                "minger",
                "plonker",
                "wtf",
                "stfu",
                "gtfo",
                "omfg",
                "af",
                "jerks",
                "losers",
                "freak",
                "freaks",
                "pathetic",
                "lame",
                "lowlife",
                "creep",
                "حثالة",
                "فاشل",
                "منحرف",
                "هراء",
                "عرص",
                "عرصة",
                "قواد",
                "ديوث",
                "ابن الزانية",
                "بنت الزانية",
                "فساء",
                "براز",
                "غائط",
                "يلعن أبوك",
                "العن أبوك",
                "الله يخرب بيتك",
                "يخرب بيتك",
                "تيس",
                "زفت",
                "طظ",
                "قرف",
                "مقرف",
                "مقرفة",
                "خرابيط",
                "معتوه",
                "معتوهة",
                "سمج",
                "سمجة",
                "فاجر",
                "وسخة",
                "بهيمة",
                "وقح",
                "وقحة",
                "غباء",
                "التبويل",
                "قليل الأدب",
                "عديم الأدب",
                "والنبي",
                "بجاه النبي",
                "بحق النبي",
                "وحياتك",
                "وحياتي",
                "وحياته",
                "وحياتها",
                "وحياتنا",
                "وحياتكم",
                "وحياة أمي",
                "وحياة ابويا",
                "وحياة ماما",
                "وحياة بابا",
                "وشرفي",
                "وشرفك",
                "وشرفه",
                "وأمانة",
                "بحق السماء",
                "بحق الجحيم",
                "shitface",
                "shitcan",
                "shitfit",
                "asshat",
                "assclown",
                "assmonkey",
                "assmunch",
                "fugly",
                "حولة",
                "ندل",
                "سافل",
                "جبان",
                "جبانة",
                "أوسخ",
                "وساخة",
                "الوساخة",
                "ياللهوي",
                "والنعمة",
                "بالذمة",
                "بذمتك",
                "بزمتك",
                "يا نهار اسود",
                "يا يوم اسود",
                "نهارك اسود",
                "نهار ابوك اسود",
                "يا لهوي",
                "وحياة امك",
                "وحياة ابوك",
                "وحياة ابني",
                "ورحمة ابويا",
                "يارب ياخدك",
                "ربنا ياخدك",
                "روح امك",
                "بتاع النسوان",
                "يا دون",
                "ابن الدون",
                "ابن دون",
                "ولاد الجزمة",
                "سفلة",
                "يخربيتك",
                "يحرقك",
                "shithole",
                "shitholes",
                "shitload",
                "shitloads",
                "shitstorm",
                "shitshow",
                "shitshows",
                "shitless",
                "batshit",
                "dogshit",
                "chickenshit",
                "apeshit",
                "shitbag",
                "shitbags",
                "shitlist",
                "shitton",
                "holyshit",
                "shitpost",
                "shitposting",
                "shitstain",
                "قبيح",
                "قبيحة",
                "تبول",
                "التبول",
                "بائس",
                "بلطجي",
                "كريشنا",
                "فيشنو",
                "شيفا",
                "براهما",
                "غانيش",
                "هانومان",
                "كالي",
                "لاكشمي",
                "دورغا",
                "إندرا",
                "راما",
                "سرسواتي",
                "رع",
                "إيزيس",
                "أوزوريس",
                "أنوبيس",
                "حورس",
                "باستت",
                "باست",
                "آمون",
                "تحوت",
                "زيوس",
                "بوسيدون",
                "أثينا",
                "أبولو",
                "أرتميس",
                "آريس",
                "أفروديت",
                "هيرمس",
                "ديونيسوس",
                "هاديس",
                "هيرا",
                "جوبيتر",
                "جونو",
                "نبتون",
                "ميركوري",
                "مينرفا",
                "فينوس",
                "أودين",
                "لوكي",
                "فريا",
                "بالدر",
                "اللات",
                "العزى",
                "مناة",
                "هبل"
              ],
              insults: [
                "ابن المجنونة",
                "ابن الصرمة",
                "ابن الشمامة",
                "واطي",
                "واطية",
                "نجس",
                "scum",
                "idiot",
                "stupid",
                "moron",
                "idiots",
                "idiotic",
                "stupidity",
                "morons",
                "moronic",
                "dumb",
                "dumber",
                "dumbest",
                "dummy",
                "dummies",
                "retard",
                "retarded",
                "imbecile",
                "imbeciles",
                "fool",
                "fools",
                "foolish",
                "dope",
                "dopes",
                "nitwit",
                "nitwits",
                "twit",
                "twits",
                "غبي",
                "غبية",
                "اغبياء",
                "احمق",
                "حمقاء",
                "حمار",
                "حمير",
                "عبيط",
                "عبيطة",
                "عبطاء",
                "حمقى",
                "هبلة",
                "اهبل",
                "أهبل",
                "بله",
                "ابله",
                "بلهاء",
                "أخرق",
                "متخلف",
                "متخلفة",
                "غبيا",
                "ساذج",
                "ساذجة"
              ],
              substance: [
                "سجائر",
                "مخدرات",
                "المخدرات",
                "حشيش",
                "الحشيش",
                "كوكايين",
                "هيروين",
                "حبوب مخدره",
                "الخمور",
                "المنشطات",
                "شامبانيا",
                "مسكرات",
                "خمر",
                "كحول",
                "بيره",
                "سكران",
                "ثمل",
                "نخب",
                "مخدر",
                "نشوة",
                "جرعة زايده",
                "cocaine",
                "heroin",
                "marijuana",
                "weed",
                "meth",
                "drugs",
                "overdose",
                "alcohol",
                "whiskey",
                "vodka",
                "drunk",
                "cannabis",
                "narcotics",
                "cocaine high",
                "beer",
                "بانجو",
                "استروكس",
                "ترامادول",
                "فودكا",
                "نبيذ",
                "ويسكي",
                "حشاش",
                "wine",
                "whisky",
                "rum",
                "tequila",
                "gin",
                "hashish",
                "opium",
                "ecstasy",
                "lsd",
                "cigarette",
                "cigarettes",
                "cigs",
                "narcotic",
                "stoned",
                "junkie",
                "addict",
                "addicts",
                "خمور",
                "طرشة",
                "مسطول",
                "مسطولة",
                "مبرشم",
                "مبرشمة",
                "شمبانيا",
                "براندي",
                "كونياك",
                "موهيتو",
                "مارتيني",
                "بوربون",
                "ليكيور",
                "سيدر",
                "مشروب روحي",
                "مارجوانا",
                "ماريغوانا",
                "افيون",
                "اكستاسي",
                "امفيتامين",
                "ميثامفيتامين",
                "كريستال ميث",
                "شبو",
                "قنب"
              ]
            };
            function escapeRegex(s) {
              return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            }
            const WORD_BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}])";
            const WORD_BOUNDARY_AFTER = "(?![\\p{L}\\p{N}])";
            const ARABIC_ATTACHED_SUFFIXES = "(?:كما|هما|كم|كن|هم|هن|ني|ها|نا|تها|تهم|تكم|تنا|تي|تك|ية|ات|ون|ين|ان|ة|ك|ه|ي|ا)?";
            const ARABIC_ATTACHED_PREFIX_FULL = "(?:[وفبلك])?(?:ال)?";
            const ARABIC_ATTACHED_PREFIX_NO_AL = "(?:[وفبلك])?";
            function normalizeArabicTerm(t) {
              let out = "";
              for (let i = 0; i < t.length; i++) {
                const ch = t[i];
                if (DIACRITICS_RE.test(ch)) continue;
                if (ch === "أ" || ch === "إ" || ch === "آ" || ch === "ٱ") out += "ا";
                else if (ch === "ى") out += "ي";
                else if (ch === "ة") out += "ه";
                else out += ch.toLowerCase();
              }
              return out;
            }
            const ARABIC_ATTACHED_SUFFIXES_MANDATORY = ARABIC_ATTACHED_SUFFIXES.replace(/\?$/, "");
            const NO_SUFFIX_TERMS = new Set(["جماع", "نخب", "تيس"].map(normalizeArabicTerm));
            const NOT_BEFORE_LAM_TERMS = new Set(["مثيرة"].map(normalizeArabicTerm));
            const NOT_BEFORE_LAM_LOOKAHEAD = "(?!\\s*ل[\\p{L}])";
            const NOT_AFTER_AL_TERMS = new Set(["عاشر"].map(normalizeArabicTerm));
            const NOT_AFTER_AL_STRICT_TERMS = new Set(["جنسي", "جنسية"].map(normalizeArabicTerm));
            const NOT_AFTER_AL_STRICT_SUFFIXES = "(?:ات|ين|ون|ان|ا|ه|ة)?";
            const REQUIRE_YA_TERMS = new Set(["أثينا", "نبتون", "حيوان", "كلب", "كلاب"].map(normalizeArabicTerm));
            const REQUIRE_YA_LOOKBEHIND = "(?<=يا\\s)";
            const NO_PREFIX_TERMS = new Set(["اريس"].map(normalizeArabicTerm));
            const ARABIC_ATTACHED_PREFIX_NO_KAF = "(?:[وفبل])?(?:ال)?";
            const NOT_WITH_KAF_TERMS = new Set(["بيره"].map(normalizeArabicTerm));
            const CATEGORY_REGEX = {};
            Object.keys(NAZAFA_SUBTITLE_BLACKLIST).forEach((cat) => {
              const rawTerms = NAZAFA_SUBTITLE_BLACKLIST[cat].map((t) => normalizeArabicTerm(t));
              const originalTerms = new Set(rawTerms);
              const tExpandedTerms = /* @__PURE__ */ new Set();
              rawTerms.forEach((t) => {
                if (t.length > 2 && t.endsWith("ه") && !NO_SUFFIX_TERMS.has(t) && !NOT_AFTER_AL_STRICT_TERMS.has(t)) tExpandedTerms.add(t.slice(0, -1) + "ت");
              });
              const sortDesc = (arr) => Array.from(arr).sort((a, b) => b.length - a.length);
              const notBeforeLamList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_BEFORE_LAM_TERMS.has(t))));
              const notAfterAlList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_AFTER_AL_TERMS.has(t))));
              const requireYaList = sortDesc(new Set(Array.from(originalTerms).filter((t) => REQUIRE_YA_TERMS.has(t))));
              const noPrefixList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NO_PREFIX_TERMS.has(t))));
              const notWithKafList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_WITH_KAF_TERMS.has(t))));
              const strictNoAlList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NOT_AFTER_AL_STRICT_TERMS.has(t))));
              const originalList = sortDesc(new Set(Array.from(originalTerms).filter((t) => !NOT_AFTER_AL_STRICT_TERMS.has(t) && !NO_SUFFIX_TERMS.has(t) && !NOT_BEFORE_LAM_TERMS.has(t) && !NOT_AFTER_AL_TERMS.has(t) && !REQUIRE_YA_TERMS.has(t) && !NO_PREFIX_TERMS.has(t) && !NOT_WITH_KAF_TERMS.has(t))));
              const noSuffixList = sortDesc(new Set(Array.from(originalTerms).filter((t) => NO_SUFFIX_TERMS.has(t))));
              const expandedList = sortDesc(tExpandedTerms);
              if (!originalList.length && !strictNoAlList.length && !noSuffixList.length && !expandedList.length && !notBeforeLamList.length && !notAfterAlList.length && !requireYaList.length && !noPrefixList.length && !notWithKafList.length) {
                CATEGORY_REGEX[cat] = null;
                return;
              }
              const branches = [];
              if (originalList.length) {
                branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${originalList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
              }
              if (strictNoAlList.length) {
                branches.push(`${ARABIC_ATTACHED_PREFIX_NO_AL}(?:${strictNoAlList.map(escapeRegex).join("|")})${NOT_AFTER_AL_STRICT_SUFFIXES}`);
              }
              if (noSuffixList.length) {
                branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${noSuffixList.map(escapeRegex).join("|")})`);
              }
              if (notBeforeLamList.length) {
                branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${notBeforeLamList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}${NOT_BEFORE_LAM_LOOKAHEAD}`);
              }
              if (notAfterAlList.length) {
                branches.push(`${ARABIC_ATTACHED_PREFIX_NO_AL}(?:${notAfterAlList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
              }
              if (requireYaList.length) {
                branches.push(`${REQUIRE_YA_LOOKBEHIND}(?:${requireYaList.map(escapeRegex).join("|")})`);
              }
              if (noPrefixList.length) {
                branches.push(`(?:${noPrefixList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
              }
              if (notWithKafList.length) {
                branches.push(`${ARABIC_ATTACHED_PREFIX_NO_KAF}(?:${notWithKafList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES}`);
              }
              if (expandedList.length) {
                branches.push(`${ARABIC_ATTACHED_PREFIX_FULL}(?:${expandedList.map(escapeRegex).join("|")})${ARABIC_ATTACHED_SUFFIXES_MANDATORY}`);
              }
              CATEGORY_REGEX[cat] = new RegExp(
                `${WORD_BOUNDARY_BEFORE}(?:${branches.join("|")})${WORD_BOUNDARY_AFTER}`,
                "gu"
              );
            });
            function isCategoryEnabled(category) {
              const langSubs = Object.assign({}, nazafaSubSettings.language || {});
              if (nazafaInsultsEnabled === false) langSubs.insults = false;
              return globalThis.SalikFilterCore.subtitleCategoryEnabled(category, { language: { enabled: nazafaLanguageEnabled, subs: langSubs } });
            }
            const EXCEPTION_DOG_ADJECTIVES = ["جيد", "صالح", "وفي", "لطيف", "اليف", "مطيع"].map(normalizeArabicTerm);
            const EXCEPTION_REGEX = new RegExp(
              `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:ال)?(?:كلب|كلاب)(?:ه|ها|ي|ك|نا|هم)?\\s+(?:ال)?(?:${EXCEPTION_DOG_ADJECTIVES.join("|")})(?:ه|ة|ان|ين|ون|ات)?(?![\\p{L}\\p{N}])`,
              "gu"
            );
            const EXCEPTION_USURPED_NOUNS = ["اراضي", "ارض", "حقوق", "حق", "اموال", "ممتلكات", "املاك", "اوطان", "وطن", "بلاد", "ديار", "بيوت", "فلسطين", "قدس"].map(normalizeArabicTerm);
            const EXCEPTION_USURPED_REGEX = new RegExp(
              `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:ال)?(?:${EXCEPTION_USURPED_NOUNS.join("|")})(?:ه|ها|هم|نا|ي)?\\s+(?:ال)?مغتصب(?:ه|ين|ون|ات)?(?![\\p{L}\\p{N}])`,
              "gu"
            );
            const NAZAFA_IS_YOUTUBE_HOST = /(^|\.)youtube\.com$/i.test(typeof location !== "undefined" && location.hostname || "");
            const EXCEPTION_RELIGIOUS_PHRASES = [
              "كاسيات عاريات",
              "كاسيات عاريات مميلات مائلات",
              "لعن الله",
              "لعن الله الخمر",
              "الخمر والميسر",
              "لا تقربوا الزنا",
              "ولا تقربوا الزنا"
            ].sort((x, y) => y.length - x.length).map((p) => normalizeArabicTerm(p).split(/\s+/).map(escapeRegex).join("\\s+"));
            const EXCEPTION_RELIGIOUS_REGEX = new RegExp(
              `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:${EXCEPTION_RELIGIOUS_PHRASES.join("|")})(?![\\p{L}\\p{N}])`,
              "gu"
            );
            const EXCEPTION_ROD_WORDS = ["معدني", "معدنية", "معدن", "حديد", "حديدي", "حديدية", "فولاذ", "فولاذي", "خشبي", "خشب", "نحاسي", "نحاس", "المنيوم", "ستارة", "ستائر", "الستارة", "الستائر", "السكة", "سكة", "القطار", "مقوى", "مقوي", "رفيع", "طويل", "اسمنت", "خرسانة", "وقود", "الوقود", "تحكم", "التحكم", "نووي", "النووي"].map(normalizeArabicTerm);
            const EXCEPTION_ROD_REGEX = new RegExp(
              `(?<![\\p{L}\\p{N}])(?:[وفبلك])?(?:ال)?قضيب(?:ه)?\\s+(?:من\\s+)?(?:ال)?(?:${EXCEPTION_ROD_WORDS.join("|")})(?![\\p{L}\\p{N}])`,
              "gu"
            );
            function getExceptionRanges(normalized) {
              const out = [];
              const EXCEPTION_FARJ_REGEX = /(?<![\p{L}\p{N}])[وفبل]?فرجك(?![\p{L}\p{N}])/gu;
              const exceptionRegexes = NAZAFA_IS_YOUTUBE_HOST ? [EXCEPTION_REGEX, EXCEPTION_USURPED_REGEX, EXCEPTION_ROD_REGEX, EXCEPTION_FARJ_REGEX, EXCEPTION_RELIGIOUS_REGEX] : [EXCEPTION_REGEX, EXCEPTION_USURPED_REGEX, EXCEPTION_ROD_REGEX, EXCEPTION_FARJ_REGEX];
              exceptionRegexes.forEach((re) => {
                re.lastIndex = 0;
                let m;
                while ((m = re.exec(normalized)) !== null) {
                  if (m[0].length === 0) {
                    re.lastIndex++;
                    continue;
                  }
                  out.push([m.index, m.index + m[0].length]);
                }
              });
              return out;
            }
            function insideException(exRanges, s, e) {
              return exRanges.some(([a, b]) => s >= a && e <= b);
            }
            function censorText(original) {
              if (!original || typeof original !== "string" || !original.trim()) return original;
              const { normalized, map } = normalizeText(original);
              if (!normalized) return original;
              const ranges = [];
              const exRanges = getExceptionRanges(normalized);
              Object.keys(CATEGORY_REGEX).forEach((cat) => {
                const re = CATEGORY_REGEX[cat];
                if (!re || !isCategoryEnabled(cat)) return;
                re.lastIndex = 0;
                let match;
                while ((match = re.exec(normalized)) !== null) {
                  if (match[0].length === 0) {
                    re.lastIndex++;
                    continue;
                  }
                  const normStart = match.index;
                  const normEnd = normStart + match[0].length;
                  if (exRanges.length && insideException(exRanges, normStart, normEnd)) continue;
                  const origStart = map[normStart];
                  const origEnd = normEnd < map.length ? map[normEnd] : map[map.length - 1] + 1;
                  ranges.push([origStart, origEnd]);
                }
              });
              if (!ranges.length) return original;
              ranges.sort((a, b) => a[0] - b[0]);
              const merged = [];
              for (const r of ranges) {
                const last = merged[merged.length - 1];
                if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
                else merged.push(r.slice());
              }
              let out = "";
              let cursor = 0;
              for (const [s, e] of merged) {
                out += original.slice(cursor, s);
                out += "*&^%#";
                cursor = e;
              }
              out += original.slice(cursor);
              return out;
            }
            return { censorText, normalizeText, normalizeArabicTerm };
          })();
          const looksLikeSubtitleUrl = (url) => {
            if (/\.(vtt|ttml|dfxp|srt|xml)(\?|$)/i.test(url)) return true;
            let pathOnly = url;
            try {
              pathOnly = new URL(url, location.href).pathname;
            } catch (e) {
              pathOnly = String(url).split(/[?#]/)[0];
            }
            if (/\.(mp4|m4s|m4v|m4a|m4f|cmft|cmfv|cmfa|ts|aac|mpd|m3u8|f4m|ism|isml)$/i.test(pathOnly)) return false;
            return /subtitle|caption|sidecar|webvtt|timedtext/i.test(pathOnly);
          };
          const nazafaLooksBinary = (buf) => {
            try {
              const bytes = new Uint8Array(buf, 0, Math.min(buf.byteLength, 512));
              for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0) return true;
            } catch (e) {
            }
            return false;
          };
          function censorVttPayload(vttText, sourceLabel) {
            if (!vttText || typeof vttText !== "string") return vttText;
            if (!nazafaSubtitleCensorEnabled) return vttText;
            try {
              const lines = vttText.split(/\r\n|\n|\r/);
              let inNonTextBlock = false;
              let changedCount = 0;
              let dialogueLineCount = 0;
              const out = lines.map((line) => {
                const trimmed = line.trim();
                if (trimmed === "") {
                  inNonTextBlock = false;
                  return line;
                }
                if (/^WEBVTT/i.test(trimmed)) return line;
                if (/^(STYLE|REGION|NOTE)\b/i.test(trimmed)) {
                  inNonTextBlock = true;
                  return line;
                }
                if (inNonTextBlock) return line;
                if (trimmed.includes("-->")) return line;
                if (/^\d+$/.test(trimmed)) return line;
                if (/^[0-9a-fA-F-]{8,}$/.test(trimmed)) return line;
                dialogueLineCount++;
                const censored = NazafaCensorCore.censorText(line);
                if (censored !== line) changedCount++;
                return censored;
              });
              return out.join("\n");
            } catch (e) {
              console.warn(`⚠️ Nazafa: خطأ أثناء تنقية ملف VTT [${sourceLabel || "?"}]:`, e);
              return vttText;
            }
          }
          const originalFetch = window.fetch;
          if (typeof originalFetch === "function") {
            window.fetch = function(...args) {
              if (!nazafaIsCurrent()) return originalFetch.apply(this, args);
              try {
                const url = typeof args[0] === "string" ? args[0] : args[0] && args[0].url || "";
                if (nazafaIsDisneySessionCandidateUrl(url)) {
                  return originalFetch.apply(this, args).then((response) => {
                    try {
                      response.clone().text().then((text) => {
                        nazafaLogDisneySessionResponse(url, text);
                      }).catch(() => {
                      });
                    } catch (e) {
                    }
                    return response;
                  });
                }
                nazafaExtractAmazonLiveEpisodeId(url);
                nazafaExtractAppleTVLiveEpisodeId(url);
                if (looksLikeSubtitleUrl(url)) {
                  return originalFetch.apply(this, args).then((response) => {
                    try {
                      return response.clone().text().then((text) => {
                        try {
                          if (typeof window.__nazafaYtCapture === "function") window.__nazafaYtCapture(url, text);
                        } catch (e) {
                        }
                        const censoredText = censorVttPayload(text, "fetch:" + url);
                        return new Response(censoredText, {
                          status: response.status,
                          statusText: response.statusText,
                          headers: response.headers
                        });
                      });
                    } catch (e) {
                      console.warn("⚠️ Nazafa: فشل اعتراض رد fetch لملف ترجمة:", e);
                      return response;
                    }
                  });
                }
              } catch (e) {
              }
              return originalFetch.apply(this, args);
            };
          }
          const OriginalXHR = window.XMLHttpRequest;
          const originalOpen = OriginalXHR.prototype.open;
          const originalSend = OriginalXHR.prototype.send;
          OriginalXHR.prototype.open = function(method, url, ...rest) {
            if (!nazafaIsCurrent()) return originalOpen.call(this, method, url, ...rest);
            try {
              const urlStr = typeof url === "string" ? url : "";
              this.__nazafaIsSubtitle = looksLikeSubtitleUrl(urlStr);
              this.__nazafaIsSession = nazafaIsDisneySessionCandidateUrl(urlStr);
              this.__nazafaUrl = urlStr;
              nazafaExtractAmazonLiveEpisodeId(urlStr);
              nazafaExtractAppleTVLiveEpisodeId(urlStr);
              if (this.__nazafaIsSession) {
                this.addEventListener("load", () => {
                  try {
                    nazafaLogDisneySessionResponse(urlStr, this.responseText);
                  } catch (e) {
                  }
                });
              }
            } catch (e) {
            }
            return originalOpen.call(this, method, url, ...rest);
          };
          OriginalXHR.prototype.send = function(body) {
            return originalSend.call(this, body);
          };
          if (!window.__nazafaXhrResponsePatched) {
            window.__nazafaXhrResponsePatched = true;
            const nativeResponseTextDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText");
            const nativeResponseDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "response");
            const getCensoredFor = function(xhr, rawValue) {
              if (!xhr.__nazafaIsSubtitle) return rawValue;
              if (typeof rawValue === "string") {
                if (xhr.__nazafaCensoredSource !== rawValue) {
                  xhr.__nazafaCensoredSource = rawValue;
                  try {
                    if (typeof window.__nazafaYtCapture === "function") window.__nazafaYtCapture(xhr.__nazafaUrl, rawValue);
                  } catch (e) {
                  }
                  xhr.__nazafaCensoredCache = censorVttPayload(rawValue, "xhr:" + xhr.__nazafaUrl);
                }
                return xhr.__nazafaCensoredCache;
              }
              if (rawValue instanceof ArrayBuffer) {
                if (nazafaLooksBinary(rawValue)) return rawValue;
                if (xhr.__nazafaCensoredSource !== rawValue) {
                  xhr.__nazafaCensoredSource = rawValue;
                  try {
                    const decoded = new TextDecoder("utf-8").decode(rawValue);
                    const censoredText = censorVttPayload(decoded, "xhr-arraybuffer:" + xhr.__nazafaUrl);
                    xhr.__nazafaCensoredCache = censoredText === decoded ? rawValue : new TextEncoder().encode(censoredText).buffer;
                  } catch (e) {
                    console.warn(`⚠️ Nazafa VTT: فشل فك/تنقية ملف ترجمة ArrayBuffer [${xhr.__nazafaUrl}]:`, e);
                    xhr.__nazafaCensoredCache = rawValue;
                  }
                }
                return xhr.__nazafaCensoredCache;
              }
              if (!xhr.__nazafaLoggedNonString) {
                xhr.__nazafaLoggedNonString = true;
                const typeLabel = rawValue && rawValue.constructor ? rawValue.constructor.name : typeof rawValue;
                console.warn(`⚠️ Nazafa VTT: ملف ترجمة [${xhr.__nazafaUrl}] نوعه ${typeLabel} — منقدرش ننقّيه لسه.`);
              }
              return rawValue;
            };
            if (nativeResponseTextDesc && nativeResponseTextDesc.get) {
              Object.defineProperty(XMLHttpRequest.prototype, "responseText", {
                configurable: true,
                enumerable: nativeResponseTextDesc.enumerable,
                get: function() {
                  const real = nativeResponseTextDesc.get.call(this);
                  try {
                    return getCensoredFor(this, real);
                  } catch (e) {
                    return real;
                  }
                }
              });
            }
            if (nativeResponseDesc && nativeResponseDesc.get) {
              Object.defineProperty(XMLHttpRequest.prototype, "response", {
                configurable: true,
                enumerable: nativeResponseDesc.enumerable,
                get: function() {
                  const real = nativeResponseDesc.get.call(this);
                  try {
                    return getCensoredFor(this, real);
                  } catch (e) {
                    return real;
                  }
                }
              });
            }
          }
          function nazafaGetOverlayMountPoint(video) {
            const fsEl = document.fullscreenElement;
            if (fsEl && fsEl !== video) return fsEl;
            return document.body;
          }
          let blurOverlayEl = null;
          let blurOverlayRepositionId = null;
          function ensureBlurOverlay(mountPoint) {
            if (blurOverlayEl && blurOverlayEl.parentElement === mountPoint) return blurOverlayEl;
            if (blurOverlayEl) blurOverlayEl.remove();
            blurOverlayEl = document.createElement("div");
            blurOverlayEl.id = "nazafa-blur-overlay";
            blurOverlayEl.style.cssText = `
        position: fixed;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 16px;
        background: rgba(15, 23, 42, 0.55);
        color: #fff;
        font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        font-size: 15px;
        font-weight: 600;
        line-height: 1.6;
        z-index: 2147483647;
        pointer-events: none;
        direction: rtl;
        box-sizing: border-box;
    `;
            const desc = document.createElement("div");
            desc.className = "nazafa-blur-desc";
            const sub = document.createElement("div");
            sub.className = "nazafa-blur-subtitle";
            sub.setAttribute("dir", "auto");
            sub.style.cssText = `
        position: absolute; left: 5%; right: 5%; bottom: 8%;
        text-align: center; font-size: clamp(16px, 2.6vw, 34px); font-weight: 600; line-height: 1.35;
        color: #fff; text-shadow: 0 0 4px #000, 0 2px 3px #000; white-space: pre-line; display: none;
    `;
            blurOverlayEl.appendChild(desc);
            blurOverlayEl.appendChild(sub);
            mountPoint.appendChild(blurOverlayEl);
            return blurOverlayEl;
          }
          function nazafaActiveSubtitleText(video) {
            let text = "";
            try {
              const tracks = video.textTracks || [];
              for (let i = 0; i < tracks.length && !text; i++) {
                const t = tracks[i];
                if (t.mode !== "showing" || !t.activeCues) continue;
                const parts = [];
                for (let j = 0; j < t.activeCues.length; j++) {
                  const c = t.activeCues[j];
                  if (c && typeof c.text === "string") parts.push(c.text.replace(/<[^>]+>/g, ""));
                }
                text = parts.join("\n").trim();
              }
            } catch (e) {
            }
            if (!text) {
              try {
                let best = null, bestArea = Infinity;
                for (const el of nazafaQueryAllDeep(NAZAFA_SUBTITLE_CONTAINER_SELECTORS)) {
                  if (el.closest && (el.closest("#nazafa-blur-overlay") || el.closest("#nazafa-partial-blur-overlay"))) continue;
                  const r = el.getBoundingClientRect();
                  const tx = (el.innerText || el.textContent || "").trim();
                  if (r.width <= 0 || r.height <= 0 || !tx) continue;
                  if (r.width * r.height < bestArea) {
                    bestArea = r.width * r.height;
                    best = tx;
                  }
                }
                if (best) text = best;
              } catch (e) {
              }
            }
            if (text && nazafaSubtitleCensorEnabled) {
              try {
                text = NazafaCensorCore.censorText(text);
              } catch (e) {
              }
            }
            return text;
          }
          function nazafaUpdateBlurSubtitle(video) {
            if (!blurOverlayEl) return;
            const sub = blurOverlayEl.querySelector(".nazafa-blur-subtitle");
            if (!sub) return;
            const text = nazafaActiveSubtitleText(video);
            if (sub.textContent !== text) sub.textContent = text;
            sub.style.display = text ? "block" : "none";
          }
          function positionBlurOverlay(video) {
            if (!blurOverlayEl) return;
            const rect = video.getBoundingClientRect();
            blurOverlayEl.style.top = `${rect.top}px`;
            blurOverlayEl.style.left = `${rect.left}px`;
            blurOverlayEl.style.width = `${rect.width}px`;
            blurOverlayEl.style.height = `${rect.height}px`;
          }
          let skipSummaryEl = null;
          let skipSummaryTimer = null;
          let skipSummaryText = "";
          function nazafaShowSkipSummary(video, summary) {
            const text = String(summary || "").trim().slice(0, 400);
            if (!text) return;
            if (skipSummaryEl && skipSummaryText === text) return;
            skipSummaryText = text;
            const mount = nazafaGetOverlayMountPoint(video);
            if (!skipSummaryEl) {
              skipSummaryEl = document.createElement("div");
              skipSummaryEl.id = "nazafa-skip-summary";
              skipSummaryEl.setAttribute("dir", "rtl");
              skipSummaryEl.style.cssText = `
            position: fixed; z-index: 2147483647; pointer-events: none; box-sizing: border-box;
            max-width: min(720px, 90vw); padding: 10px 16px; border-radius: 12px;
            background: rgba(15, 23, 42, 0.82); color: #fff; border-inline-start: 4px solid #7dd3c0;
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size: clamp(14px, 1.6vw, 22px);
            line-height: 1.55; text-align: right; box-shadow: 0 4px 18px rgba(0,0,0,.35);
            transition: opacity .4s; opacity: 0;
        `;
            }
            if (skipSummaryEl.parentElement !== mount) mount.appendChild(skipSummaryEl);
            skipSummaryEl.textContent = "";
            const head = document.createElement("div");
            head.style.cssText = "font-weight:700; font-size:.85em; opacity:.85; margin-bottom:2px;";
            head.textContent = "⏭ سالك عدّى مشهد — اللي حصل فيه:";
            const body = document.createElement("div");
            body.textContent = text;
            skipSummaryEl.appendChild(head);
            skipSummaryEl.appendChild(body);
            const r = video.getBoundingClientRect();
            const w = r.width > 0 ? r : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
            skipSummaryEl.style.left = w.left + w.width / 2 + "px";
            skipSummaryEl.style.top = w.top + w.height * 0.06 + "px";
            skipSummaryEl.style.transform = "translateX(-50%)";
            requestAnimationFrame(() => {
              if (skipSummaryEl) skipSummaryEl.style.opacity = "1";
            });
            clearTimeout(skipSummaryTimer);
            const ms = Math.min(14e3, 5e3 + text.length * 60);
            skipSummaryTimer = setTimeout(() => {
              if (!skipSummaryEl) return;
              skipSummaryEl.style.opacity = "0";
              setTimeout(() => {
                if (skipSummaryEl) {
                  skipSummaryEl.remove();
                  skipSummaryEl = null;
                  skipSummaryText = "";
                }
              }, 450);
            }, ms);
          }
          function showBlurOverlay(video, description) {
            const overlay = ensureBlurOverlay(nazafaGetOverlayMountPoint(video));
            overlay.querySelector(".nazafa-blur-desc").textContent = description || "محتوى غير مناسب";
            positionBlurOverlay(video);
            nazafaUpdateBlurSubtitle(video);
            if (blurOverlayRepositionId) cancelAnimationFrame(blurOverlayRepositionId);
            const loop = () => {
              if (!blurOverlayEl) return;
              const desc = blurOverlayEl.querySelector(".nazafa-blur-desc").textContent;
              ensureBlurOverlay(nazafaGetOverlayMountPoint(video));
              blurOverlayEl.querySelector(".nazafa-blur-desc").textContent = desc;
              positionBlurOverlay(video);
              nazafaUpdateBlurSubtitle(video);
              blurOverlayRepositionId = requestAnimationFrame(loop);
            };
            blurOverlayRepositionId = requestAnimationFrame(loop);
          }
          function hideBlurOverlay() {
            if (blurOverlayRepositionId) {
              cancelAnimationFrame(blurOverlayRepositionId);
              blurOverlayRepositionId = null;
            }
            if (blurOverlayEl) {
              blurOverlayEl.remove();
              blurOverlayEl = null;
            }
          }
          let partialBlurEl = null;
          let partialBlurRepositionId = null;
          let partialBlurRegion = null;
          function ensurePartialBlurOverlay(mountPoint) {
            if (partialBlurEl && partialBlurEl.parentElement === mountPoint) return partialBlurEl;
            if (partialBlurEl) partialBlurEl.remove();
            partialBlurEl = document.createElement("div");
            partialBlurEl.id = "nazafa-partial-blur-overlay";
            partialBlurEl.style.cssText = `
        position: fixed;
        backdrop-filter: blur(22px);
        -webkit-backdrop-filter: blur(22px);
        background: rgba(255, 255, 255, 0.02);
        z-index: 50;
        pointer-events: none;
        box-sizing: border-box;
        border-radius: 6px;
    `;
            mountPoint.appendChild(partialBlurEl);
            return partialBlurEl;
          }
          const NAZAFA_SUBTITLE_CONTAINER_SELECTORS = [
            ".player-timedtext",
            ".ytp-caption-window-container",
            ".atvwebplayersdk-captions-text",
            ".shaka-text-container",
            ".vjs-text-track-display",
            ".bmpui-subtitle-label",
            ".jw-captions",
            ".plyr__captions",
            ".vp-captions",
            ".hive-subtitle-renderer-cue",
            "[class*='timedtext']",
            "[class*='caption']",
            "[class*='subtitle']"
          ].join(", ");
          function nazafaQueryAllDeep(selector, root) {
            const results = [];
            function walk(node) {
              if (!node || !node.querySelectorAll) return;
              results.push(...node.querySelectorAll(selector));
              node.querySelectorAll("*").forEach((el) => {
                if (el.shadowRoot) walk(el.shadowRoot);
              });
            }
            walk(root || document);
            return results;
          }
          function findActiveSubtitleRect() {
            try {
              const candidates = nazafaQueryAllDeep(NAZAFA_SUBTITLE_CONTAINER_SELECTORS);
              let best = null;
              let bestArea = Infinity;
              for (const el of candidates) {
                if (el.id === "nazafa-partial-blur-overlay" || el.id === "nazafa-blur-overlay") continue;
                const rect = el.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) continue;
                if (!el.textContent || !el.textContent.trim()) continue;
                const area = rect.width * rect.height;
                if (area < bestArea) {
                  bestArea = area;
                  best = rect;
                }
              }
              return best;
            } catch (e) {
            }
            return null;
          }
          function nazafaVideoContentRect(video) {
            const r = video.getBoundingClientRect();
            const vw = video.videoWidth, vh = video.videoHeight;
            if (!vw || !vh || !r.width || !r.height) return r;
            const fit = (getComputedStyle(video).objectFit || "contain").toLowerCase();
            if (fit === "fill") return r;
            const scale = fit === "cover" ? Math.max(r.width / vw, r.height / vh) : Math.min(r.width / vw, r.height / vh);
            const w = vw * scale, h = vh * scale;
            return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
          }
          function positionPartialBlur(video, region) {
            if (!partialBlurEl || !region) return;
            const rect = nazafaVideoContentRect(video);
            let top = rect.top + region.y * rect.height;
            let left = rect.left + region.x * rect.width;
            let width = region.width * rect.width;
            let height = region.height * rect.height;
            const subRect = findActiveSubtitleRect();
            if (subRect) {
              const SAFETY_MARGIN_PX = 4;
              const overlapsHorizontally = left < subRect.right && left + width > subRect.left;
              const subtitleTop = subRect.top - SAFETY_MARGIN_PX;
              const wouldClip = overlapsHorizontally && top + height > subtitleTop && top < subRect.bottom;
              if (wouldClip) {
                height = Math.max(0, subtitleTop - top);
              }
            }
            if (height <= 0) {
              partialBlurEl.style.display = "none";
              return;
            }
            partialBlurEl.style.display = "";
            partialBlurEl.style.top = `${top}px`;
            partialBlurEl.style.left = `${left}px`;
            partialBlurEl.style.width = `${width}px`;
            partialBlurEl.style.height = `${height}px`;
          }
          function showPartialBlur(video, region) {
            if (!region) return;
            partialBlurRegion = region;
            ensurePartialBlurOverlay(nazafaGetOverlayMountPoint(video));
            positionPartialBlur(video, region);
            if (partialBlurRepositionId) cancelAnimationFrame(partialBlurRepositionId);
            const loop = () => {
              if (!partialBlurEl) return;
              ensurePartialBlurOverlay(nazafaGetOverlayMountPoint(video));
              positionPartialBlur(video, partialBlurRegion);
              partialBlurRepositionId = requestAnimationFrame(loop);
            };
            partialBlurRepositionId = requestAnimationFrame(loop);
          }
          function hidePartialBlur() {
            if (partialBlurRepositionId) {
              cancelAnimationFrame(partialBlurRepositionId);
              partialBlurRepositionId = null;
            }
            if (partialBlurEl) {
              partialBlurEl.remove();
              partialBlurEl = null;
            }
            partialBlurRegion = null;
          }
          function getActiveVideoElement() {
            const videos = Array.from(document.querySelectorAll("video"));
            if (videos.length === 0) return null;
            const realVideos = globalThis.SalikFilterCore.titleVideoCandidates(videos);
            return realVideos.length > 0 ? realVideos.sort((a, b) => b.currentTime - a.currentTime)[0] : null;
          }
          function getNetflixActivePlayer() {
            try {
              const playerAPI = netflix.appContext.state.playerApp.getAPI().videoPlayer;
              const playerSessionIds = playerAPI.getAllPlayerSessionIds ? playerAPI.getAllPlayerSessionIds() : [];
              if (!playerSessionIds.length) return null;
              const activePlayerId = playerSessionIds.find((id) => id.includes("watch")) || playerSessionIds[0];
              return playerAPI.getVideoPlayerBySessionId(activePlayerId);
            } catch (err) {
              return null;
            }
          }
          let nazafaNetflixPrevVolume = null;
          function setNetflixMuted(muted) {
            try {
              const targetPlayer = getNetflixActivePlayer();
              if (!targetPlayer) return false;
              if (muted) {
                if (typeof targetPlayer.getVolume === "function") {
                  const currentVolume = targetPlayer.getVolume();
                  if (currentVolume > 0) nazafaNetflixPrevVolume = currentVolume;
                }
                if (typeof targetPlayer.setMuted === "function") targetPlayer.setMuted(true);
                if (typeof targetPlayer.setVolume === "function") targetPlayer.setVolume(0);
              } else {
                if (typeof targetPlayer.setMuted === "function") targetPlayer.setMuted(false);
                if (typeof targetPlayer.setVolume === "function") {
                  targetPlayer.setVolume(nazafaNetflixPrevVolume > 0 ? nazafaNetflixPrevVolume : 100);
                }
              }
              return true;
            } catch (err) {
              console.warn("⚠️ Netflix Volume API failed.");
              return false;
            }
          }
          function nazafaIsSilenced(video, platform) {
            return platform === "appletv" ? video.volume === 0 : video.muted;
          }
          function nazafaSilence(video, platform) {
            if (platform === "appletv") {
              if (video.dataset.nazafaPrevVolume === void 0) {
                video.dataset.nazafaPrevVolume = String(video.volume);
              }
              video.volume = 0;
            } else {
              video.muted = true;
            }
          }
          function nazafaUnsilence(video, platform) {
            if (platform === "appletv") {
              const prev = parseFloat(video.dataset.nazafaPrevVolume);
              video.volume = isFinite(prev) && prev > 0 ? prev : 1;
              delete video.dataset.nazafaPrevVolume;
            } else {
              video.muted = false;
            }
          }
          window.addEventListener("message", (event) => {
            if (!event.data || event.data.type !== "NAZAFA_EXECUTE_ACTION" || !nazafaTrusted(event)) return;
            const { action, targetTime, disneyDelta, platform, description, summary } = event.data;
            const video = getActiveVideoElement();
            if (!video) return;
            if (action === "skip") {
              if (summary) nazafaShowSkipSummary(video, summary);
              let seekSuccessful = false;
              if (platform === "disney" && typeof disneyDelta === "number" && isFinite(disneyDelta) && disneyDelta > 0) {
                const beforeCt = video.currentTime;
                const target = beforeCt + disneyDelta;
                seekSuccessful = true;
                const runStepped = () => {
                  const wasPlaying = !video.paused;
                  video.pause();
                  const prevOpacity = video.style.getPropertyValue("opacity");
                  const prevOpacityPriority = video.style.getPropertyPriority("opacity");
                  let revealed = false;
                  let revealVideo = () => {
                    if (revealed) return;
                    revealed = true;
                    setTimeout(() => {
                      if (prevOpacity) video.style.setProperty("opacity", prevOpacity, prevOpacityPriority);
                      else video.style.removeProperty("opacity");
                    }, 80);
                  };
                  video.style.setProperty("opacity", "0", "important");
                  nazafaMuteContext(video, platform);
                  nazafaMute.acquire("skip-disney");
                  const origRevealVideo = revealVideo;
                  revealVideo = () => {
                    origRevealVideo();
                    setTimeout(() => {
                      nazafaMuteContext(getActiveVideoElement() || video, platform);
                      nazafaMute.release("skip-disney");
                    }, 150);
                  };
                  setTimeout(() => revealVideo(), 9e3);
                  const MAX_SAFE_SEEK_STEP = 11;
                  const attemptSeek = (attemptNum, maxAttempts) => {
                    const currentCt = video.currentTime;
                    const remaining = target - currentCt;
                    if (remaining <= 1) {
                      if (wasPlaying) video.play().catch(() => {
                      });
                      revealVideo();
                      return;
                    }
                    const step = Math.min(remaining, MAX_SAFE_SEEK_STEP);
                    video.currentTime = currentCt + step;
                    if (attemptNum < maxAttempts) {
                      setTimeout(() => attemptSeek(attemptNum + 1, maxAttempts), 60);
                    } else {
                      if (wasPlaying) video.play().catch(() => {
                      });
                      revealVideo();
                    }
                  };
                  attemptSeek(1, 60);
                };
                const dPlayer = document.querySelector("disney-web-player");
                const getDisneyPosMs = () => {
                  try {
                    const ms = dPlayer.stateStore.getState().player.core.timeline.timeline.playheadPositionMs;
                    return typeof ms === "number" && isFinite(ms) ? ms : null;
                  } catch (e) {
                    return null;
                  }
                };
                const startMs = getDisneyPosMs();
                const disneyWasPlaying = !video.paused || nazafaPointerDown || Date.now() - nazafaLastPlayingAt < 4e3;
                if (dPlayer && dPlayer.mediaPlayer && typeof dPlayer.mediaPlayer.seek === "function" && startMs !== null) {
                  const targetMs = startMs + disneyDelta * 1e3;
                  let seekCalled = true;
                  try {
                    dPlayer.mediaPlayer.seek(targetMs);
                  } catch (e) {
                    seekCalled = false;
                  }
                  if (!seekCalled) {
                    runStepped();
                  } else {
                    let tries = 0;
                    const poll = setInterval(() => {
                      tries++;
                      const pos = getDisneyPosMs();
                      if (pos !== null && Math.abs(pos - targetMs) < 4e3) {
                        clearInterval(poll);
                        nazafaDisneyResumeIfNeeded(dPlayer, video, disneyWasPlaying);
                        return;
                      }
                      if (tries >= 15) {
                        clearInterval(poll);
                        const p = getDisneyPosMs();
                        if (p !== null && Math.abs(p - startMs) > 2e4 && Math.abs(p - targetMs) >= 4e3) {
                          try {
                            dPlayer.mediaPlayer.seek(startMs);
                          } catch (e) {
                          }
                        }
                        console.warn("⚠️ Nazafa Disney: seek اللحظي مانفعش، رجوع للخطوات القديمة");
                        runStepped();
                      }
                    }, 100);
                  }
                } else {
                  runStepped();
                }
              }
              if (!seekSuccessful && platform === "netflix") {
                try {
                  const targetTimeMs = targetTime * 1e3;
                  const playerAPI = netflix.appContext.state.playerApp.getAPI().videoPlayer;
                  const playerSessionIds = playerAPI.getAllPlayerSessionIds ? playerAPI.getAllPlayerSessionIds() : [];
                  if (playerSessionIds.length > 0) {
                    const activePlayerId = playerSessionIds.find((id) => id.includes("watch")) || playerSessionIds[0];
                    const targetPlayer = playerAPI.getVideoPlayerBySessionId(activePlayerId);
                    if (targetPlayer && typeof targetPlayer.seek === "function") {
                      targetPlayer.seek(targetTimeMs);
                      seekSuccessful = true;
                    }
                  }
                } catch (err) {
                  console.warn("⚠️ Netflix API failed.");
                }
              }
              if (!seekSuccessful) {
                video.currentTime = targetTime;
                seekSuccessful = true;
              }
              if (seekSuccessful) {
                nazafaMuteContext(video, platform);
                nazafaMute.acquire("skip");
                setTimeout(() => {
                  nazafaMuteContext(getActiveVideoElement() || video, platform);
                  nazafaMute.release("skip");
                  setTimeout(() => {
                    const v = getActiveVideoElement() || video;
                    if (!nazafaMute.holding() && !nazafaMute.userMuted && nazafaIsSilenced(v, platform) && v.dataset.userMuted !== "true") {
                      console.warn(`⚠️ Nazafa: الصوت لسه مكتوم بعد التخطي رغم محاولة إعادة الفتح [platform=${platform}] — المشغّل بيرجّعه كتم بنفسه على الأغلب.`);
                      isSystemMute = true;
                      nazafaUnsilence(v, platform);
                      if (platform === "netflix") setNetflixMuted(false);
                      setTimeout(() => {
                        isSystemMute = false;
                      }, 50);
                    }
                  }, 500);
                }, 600);
              }
            } else if (action === "mute") {
              const fromSubs = event.data.source === "subs";
              nazafaMuteContext(video, platform);
              if (nazafaMute.holding(fromSubs ? "subs" : "library")) {
                nazafaMute.reassert();
                if (nazafaMute.weMuted && nazafaMuteIsNetflix()) setNetflixMuted(true);
              } else if (fromSubs) nazafaMute.acquire("subs");
              else nazafaMute.acquire("library");
            } else if (action === "unmute") {
              nazafaMuteContext(video, platform);
              if (event.data.source === "subs") nazafaMute.release("subs");
              else nazafaMute.release("library");
            } else if (action === "blur") {
              if (video.dataset.nazafaBlurred !== "1") {
                video.dataset.nazafaPrevFilter = video.style.filter || "";
                video.dataset.nazafaBlurred = "1";
              }
              video.style.filter = "blur(40px)";
              showBlurOverlay(video, description);
            } else if (action === "partial_blur") {
              showPartialBlur(video, event.data.region);
            } else if (action === "unblur") {
              document.querySelectorAll("video[data-nazafa-blurred='1']").forEach((v) => {
                v.style.filter = v.dataset.nazafaPrevFilter || "";
                delete v.dataset.nazafaBlurred;
                delete v.dataset.nazafaPrevFilter;
              });
              hideBlurOverlay();
              hidePartialBlur();
            }
          });
          document.addEventListener("volumechange", (e) => {
            if (e.target.tagName === "VIDEO") {
              if (isSystemMute) return;
              e.target.dataset.userMuted = e.target.muted ? "true" : "false";
              nazafaMute.userChanged(e.target.muted);
            }
          }, true);
          (function() {
            if (!/(^|\.)youtube\.com$/i.test(location.hostname)) return;
            const BLEEP_RE = /\[\s*_+\s*\]/;
            const EXTRA_RE = /(^|\s)((ابن|بن|ولاد|اولاد|ولد|بنت|بنات|ابو)\s+)?الوسخه(\s|$)|(^|\s)(ابن|بن|ولاد|اولاد|ولد|بنت|بنات|ابو)\s+الوسخ(\s|$)/;
            const EXTRA_FASHKH_RE = /(^|\s)(?:[وفبلك])?(?:ي|ت|ن|ا)?فشخ(?:ت|ه|ها|هم|ني|ك|نا|وا|ون)?(?=\s|$)/;
            const PAD_BEFORE_MS = 80, PAD_AFTER_MS = 30, MIN_WINDOW_MS = 200, MAX_WORD_MS = 700;
            let windows = [];
            let noTrackTries = 0, lastTriedVideoId = null;
            let loadedVideoId = null;
            let loadToken = 0;
            function post(active) {
              try {
                window.postMessage({ type: "NAZAFA_YT_TIMED_ACTIVE", active: !!active }, "*");
              } catch (e) {
              }
            }
            function currentVideoId() {
              try {
                const u = new URL(location.href);
                return u.searchParams.get("v") || (u.pathname.match(/\/shorts\/([\w-]+)/) || [])[1] || (u.hash.match(/[?&]v=([\w-]+)/) || [])[1] || null;
              } catch (e) {
                return null;
              }
            }
            function textMatches(text) {
              if (!text) return false;
              if (BLEEP_RE.test(text)) return true;
              try {
                if (NazafaCensorCore.censorText(text) !== text) return true;
                const n = NazafaCensorCore.normalizeText(text).normalized;
                return EXTRA_RE.test(n) || EXTRA_FASHKH_RE.test(n);
              } catch (e) {
                return false;
              }
            }
            function buildWindows(json) {
              const out = [];
              (json.events || []).forEach((ev) => {
                if (!ev.segs || !ev.segs.length) return;
                const base = ev.tStartMs || 0;
                const evEnd = base + (ev.dDurationMs || 0);
                const items = ev.segs.map((sg, i) => {
                  const s = base + (sg.tOffsetMs || 0);
                  const next = ev.segs[i + 1];
                  const e = next ? base + (next.tOffsetMs || 0) : evEnd;
                  const txt = String(sg.utf8 || "");
                  const estEnd = s + Math.min(MAX_WORD_MS, Math.max(200, txt.trim().length * 80));
                  return { s, e: Math.min(e > s ? e : estEnd, estEnd), t: txt };
                });
                items.forEach((it, i) => {
                  let hit = textMatches(it.t.trim());
                  let from = it.s;
                  if (!hit && i > 0 && textMatches((items[i - 1].t + " " + it.t).trim())) {
                    hit = true;
                    from = items[i - 1].s;
                  }
                  if (hit) out.push({ s: from - PAD_BEFORE_MS, e: it.e + PAD_AFTER_MS });
                });
              });
              out.sort((a, b) => a.s - b.s);
              const merged = [];
              out.forEach((w) => {
                if (w.e - w.s < MIN_WINDOW_MS) w.e = w.s + MIN_WINDOW_MS;
                const last = merged[merged.length - 1];
                if (last && w.s <= last.e) last.e = Math.max(last.e, w.e);
                else merged.push(w);
              });
              return merged;
            }
            function postCaptionSkips(json, vid) {
              try {
                const segments = globalThis.SalikFilterCore.captionReminderSegments(json);
                window.postMessage({ type: "NAZAFA_YT_CAPTION_SKIPS", videoId: vid, segments }, "*");
                if (segments.length) console.log("⏭️ Salik YT: " + segments.length + " subscribe/like request(s) found in captions");
              } catch (e) {
              }
            }
            function pickTrack(tracks) {
              if (!tracks || !tracks.length) return null;
              return tracks.find((t) => t.kind === "asr") || tracks[0];
            }
            window.__nazafaYtCapture = function(url, text) {
              try {
                if (!/timedtext/i.test(url) || !text || text.charCodeAt(0) !== 123) return;
                const vid = currentVideoId();
                if (vid && url.indexOf("v=" + vid) === -1) return;
                const json = JSON.parse(text);
                if (!json.events) return;
                const w = buildWindows(json);
                windows = windows.concat(w).sort((a, b) => a.s - b.s);
                postCaptionSkips(json, vid || currentVideoId());
                post(true);
                captured = true;
                console.log(`🎬 Nazafa YT: التقطنا ترجمة المشغّل — ${windows.length} نافذة كتم`);
              } catch (e) {
              }
            };
            let captured = false;
            function forcePlayerFetch(player, track, vid, token) {
              try {
                if (!player || !player.loadModule || !player.setOption) return;
                const wasOn = typeof player.isSubtitlesOn === "function" ? player.isSubtitlesOn() : false;
                if (wasOn) return;
                captured = false;
                const style = document.createElement("style");
                style.textContent = ".ytp-caption-window-container{visibility:hidden!important}";
                document.head.appendChild(style);
                player.loadModule("captions");
                player.setOption("captions", "track", { languageCode: track.languageCode });
                const startedAt = Date.now();
                const waiter = setInterval(() => {
                  const done = captured || Date.now() - startedAt > 7e3 || token !== loadToken;
                  if (!done) return;
                  clearInterval(waiter);
                  try {
                    player.unloadModule("captions");
                  } catch (e) {
                  }
                  setTimeout(() => style.remove(), 400);
                  if (!captured) console.warn("Nazafa YT: ملقيناش رد الترجمة بعد ما شغّلناها برمجياً — الكتم هيعتمد على الترجمة المعروضة بس");
                }, 150);
              } catch (e) {
                console.warn("Nazafa YT: فشل تشغيل الترجمة برمجياً", e);
              }
            }
            async function loadForCurrentVideo() {
              const vid = currentVideoId();
              if (!vid || vid === loadedVideoId) return;
              if (vid !== lastTriedVideoId) {
                lastTriedVideoId = vid;
                noTrackTries = 0;
              }
              loadedVideoId = vid;
              windows = [];
              post(false);
              const token = ++loadToken;
              try {
                const player = document.getElementById("movie_player") || document.getElementById("ytlr-player__player-container-player");
                const resp = player && player.getPlayerResponse ? player.getPlayerResponse() : window.ytInitialPlayerResponse;
                if (resp && resp.videoDetails && resp.videoDetails.videoId && resp.videoDetails.videoId !== vid) {
                  loadedVideoId = null;
                  return;
                }
                const tracks = resp && resp.captions && resp.captions.playerCaptionsTracklistRenderer && resp.captions.playerCaptionsTracklistRenderer.captionTracks;
                const track = pickTrack(tracks);
                if (!track || !track.baseUrl) {
                  if (++noTrackTries < 20) {
                    loadedVideoId = null;
                    return;
                  }
                  console.warn("Nazafa YT: مفيش ترجمة متاحة للفيديو ده");
                  return;
                }
                const url = track.baseUrl + (track.baseUrl.includes("?") ? "&" : "?") + "fmt=json3";
                const r = await (typeof originalFetch === "function" ? originalFetch : fetch).call(window, url, { credentials: "include" });
                const body = await r.text();
                if (token !== loadToken) return;
                if (!body || !body.trim().startsWith("{")) {
                  console.warn("Nazafa YT: الجلب المباشر رجع فاضي (توكن pot) — هنخلي المشغّل نفسه يجيب الترجمة (مخفية) ونلتقطها");
                  forcePlayerFetch(player, track, vid, token);
                  return;
                }
                const json = JSON.parse(body);
                windows = buildWindows(json);
                postCaptionSkips(json, vid);
                post(true);
                console.log(`🎬 Nazafa YT: ${windows.length} نافذة كتم من ترجمة (${track.kind || "manual"}/${track.languageCode})`);
              } catch (e) {
                console.warn("Nazafa YT: فشل تحميل الترجمة", e);
              }
            }
            function tick() {
              try {
                const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
                if (!video) return;
                const t = video.currentTime * 1e3;
                const inside = nazafaYtAutoMuteEnabled && nazafaLanguageEnabled && windows.length && windows.some((w) => t >= w.s && t <= w.e);
                if (inside) {
                  nazafaMuteContext(video, void 0);
                  if (!nazafaMute.holding("yt-subs")) nazafaMute.acquire("yt-subs");
                } else if (nazafaMute.holding("yt-subs")) {
                  nazafaMuteContext(video, void 0);
                  nazafaMute.release("yt-subs");
                }
              } catch (e) {
              }
            }
            setInterval(tick, 30);
            setInterval(loadForCurrentVideo, 1500);
            window.addEventListener("yt-navigate-finish", () => {
              loadedVideoId = null;
              setTimeout(loadForCurrentVideo, 300);
            });
          })();
        })();
      })();
    } catch (e) {
      console.error("[Salik] main script failed", e);
    }
    console.log("[Salik] engine loaded on " + location.href);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", __salikRun, { once: true });
  else __salikRun();
})();
