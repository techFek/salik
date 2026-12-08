# سالك لويندوز (Salik for Windows)

برنامج Electron بيشغّل الأفلام والحلقات المحلية مع فلاتر سالك. بيستخدم نفس المشغّل المحلي اللي في الإضافة وفي تطبيق الأندرويد (`app/local-player.js`).

```
cd windows
npm ci
npm start      # تجربة
npm run dist   # بناء المثبّت والنسخة المحمولة في dist/ (على ويندوز)
```

- `copy-shared.js` بينسخ الكود المشترك من جذر الريبو إلى `src/shared/` قبل كل تشغيل أو بناء. **ممنوع تعدّل ملفات `src/shared/` بإيدك.**
- **النشر:** غيّر `version` في `package.json`، وبعدين ادفع tag بالشكل `windows-vX.Y.Z`. الـ workflow ‏`.github/workflows/windows.yml` هيبني البرنامج وينشره.
- **زرار «مفيش صوت؟»:** بيستخدم ffmpeg من [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)، ورخصته GPL ومعاه ملف الرخصة بتاعه. ffmpeg بينسخ الصورة زي ما هي، وبيحوّل الصوت لـ AAC في ملف مؤقت. الملف ده بيتمسح لما البرنامج يتقفل.
