# سالك لشاشات سامسونج (تجريبي)

إضافة [TizenBrew](https://github.com/reisxd/TizenBrew) بتشغّل فلاتر سالك على يوتيوب للتلفزيون. يوتيوب بس.

- **التركيب:** من TizenBrew اختار Add GitHub Module واكتب `techFek/salik@tizen`.
- **الإعدادات:** أي زر ملوّن في الريموت (أحمر، أخضر، أصفر، أزرق).
- **التغطية:** المشاهد بتتغطى بلون معتم بدل الـ blur، لأن شاشات سامسونج مش بتعرض blur فوق الفيديو.

البناء: `cd tizen && npm install && npm run build`. الناتج في `tizen/dist` وبيترفع على فرع `tizen`.
