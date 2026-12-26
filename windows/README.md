# سالك لويندوز (Salik for Windows)

نفس تطبيق الأندرويد والأندرويد TV بالظبط (نفس الشاشات والألوان والبوسترات)، على ويندوز بـ Electron:

- **الكتالوج:** نفس ملفات `android/app/src/main/assets/ui` بتتعرض من `salik://app/`، فأي تعديل في واجهة الأندرويد بيظهر في ويندوز تلقائيًا.
- **المنصات:** كل منصة بتفتح في نافذة لوحدها، ومحرك سالك بيتحقن فيها أول ما الصفحة تبدأ (زي `MainActivity.kt`).
- **المشاهدة المحلية:** زرار «📁 ملف من جهازك» في الرئيسية، و«شاهده من ملف على جهازك» في صفحة كل عمل، ومعاه زرار «مفيش صوت؟» (ffmpeg).
- **شيل الموسيقى:** زرار في المشغّل بيعمل نسخة من الفيلم جنب الأصل من غير موسيقى. `music-remover.js` بيدير الشغل، و`music-job.js` عملية لوحدها لكل فيلم، و`music-separator.js` معالجة الصوت، و`music-pool.js` بيوزّع الأجزاء على كذا `music-net.js` (النموذج)، و`music-live.js` بيشغّل الصوت الجديد وهو لسه بيتعمل. النموذج ورخصته في `models/`.
- **حجب النساء / الرجال / المشاهد الجنسية (تجريبي):** على يوتيوب وDailymotion وStremio بس، زي الأندرويد.

```
cd windows
npm ci
npm start      # تجربة
npm run dist   # بناء المثبّت والنسخة المحمولة في dist/ (على ويندوز)
```

- `copy-shared.js` بيشغّل `scripts/sync-android.js` وبعدين بينسخ ملفات الأندرويد لـ `assets/`. **ممنوع تعدّل `assets/` بإيدك.**
- **DRM:** البرنامج مبني على Electron من castLabs (فيه Widevine). نتفليكس وديزني+ وشاهد محتاجين توقيع VMP: اعمل حساب مجاني `python -m castlabs_evs.account signup` وحط `EVS_ACCOUNT_NAME` و`EVS_PASSWD` في Secrets الريبو. من غيرهم البرنامج بيتبني عادي، بس منصات الـ DRM ممكن ترفض التشغيل.
- **النشر:** غيّر `version` في `package.json`، وادفع tag بالشكل `windows-vX.Y.Z`.
- ffmpeg من [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) (GPL).
