# TechWave Notify

**نظام إشعارات وإعلانات مركزي** يربط جميع برامجي بقناة [ابداع تكنولوجي](https://www.youtube.com/@TechWavehard) — مبني بالكامل على خدمات Google المجانية، بدون أي سيرفر مدفوع أو اشتراك.

![Platform](https://img.shields.io/badge/platform-Google_Apps_Script-blue) ![Database](https://img.shields.io/badge/database-Google_Sheets-green) ![Media](https://img.shields.io/badge/media-Google_Drive-yellow) ![License](https://img.shields.io/badge/license-MIT-informational) ![Cost](https://img.shields.io/badge/cost-%240-success)

---

## الفكرة في سطرين

أنشر إشعاراً من **لوحة إدارة واحدة** → يصل خلال ثوانٍ إلى **كل برامجي المتصلة** (HTML / EXE / Android) أول ما تُفتح: بانر، رسالة منبثقة، إعلان فيديو يوتيوب، أو تحديث — مع توقيع القناة وأزرار الاشتراك في كل عرض، وعدّادات ظهور ونقرات لكل إشعار.

## كيف يعمل

```mermaid
flowchart LR
  A["لوحة الإدارة<br/>(Admin.html)"] -- "POST admin_*" --> S["خادم Apps Script<br/>(Code.gs)"]
  S -- "قراءة / كتابة" --> DB[("Google Sheets<br/>TWNotify-DB")]
  S -- "رفع الصور" --> MD[("Google Drive<br/>TWNotify-Media")]
  P["برامجك المتصلة<br/>HTML / EXE / Android"] -- "GET check<br/>POST track" --> S
  S -- "JSON: items + owner + signature" --> P
```

- **نقطة نهاية واحدة** (`/exec`): كل شيء يمر عبرها — الفحص، التتبع، واللوحة نفسها.
- **قاعدة البيانات**: جدول Google Sheets بأربع أوراق (Announcements / Apps / Settings / Logs).
- **الوسائط**: الصور تُرفع إلى مجلد Drive وتُشارك للقراءة فقط بروابط عرض مباشرة.
- **العملاء مجهولو الهوية**: لا تسجيل ولا أذونات — برنامجك يفحص الخادم بمفتاح خاص به فقط.

## المزايا

| الميزة | التفاصيل |
| --- | --- |
| 4 أنواع إشعارات | بانر أعلى البرنامج، رسالة منبثقة، إعلان فيديو يوتيوب، تحديث/خبر |
| استهداف لكل برنامج | كل برنامج له `app_id` ومفتاح مستقل — إشعار قد يستهدف برنامجاً بعينه أو الكل |
| أولوية وجدولة | أولوية 1–10، نشر فوري أو مؤجل، تاريخ انتهاء اختياري |
| معاينة حية | اللوحة تعرض البانر والمنبثقة كما سيراها المستخدم قبل النشر |
| عدادات حقيقية | ظهور ونقرات مع منع التضخم (تكرار خلال 30 ثانية يُتجاهل) |
| هوية القناة تلقائياً | التوقيع + رابط الاشتراك + واتساب + المدونة يصلون مع كل استجابة في حقل `owner` |
| ذكاء في العرض | كاش خادم 120 ثانية، فحص عميل عند الإقلاع ودوري كل 15 دقيقة، تعليم المشاهدة بعد العرض الناجح فقط، منع تكرار الإشعار المعروض، صمت تام عند الفشل |
| صفر تكلفة | Apps Script + Sheets + Drive بالحصص المجانية — التفاصيل في وثيقة الجدوى |

## بنية المستودع

```
techwave-notify/
├── apps-script/
│   ├── Code.gs              ← الخادم الكامل (المسار الوحيد للتعديل: كتلة CONFIG)
│   └── Admin.html           ← لوحة الإدارة RTL (تُخدم من الخادم نفسه)
├── docs/
│   ├── installation-guide.md   ← التركيب خطوة بخطوة (15 دقيقة)
│   ├── api-reference.md        ← عقد API الكامل لكل نقطة نهاية
│   ├── client-fix-notes.md     ← تصحيحات منطق العميل (مراجعة ديسمبر 2026)
│   └── documents-index.md      ← فهرس الوثائق الرسمية الأربع
├── prompts/
│   └── agent-prompt.md         ← برومبت جاهز تُعطيه لوكيل البرمجة عند بناء برنامج جديد
├── examples/
│   └── client-integration.md   ← كيف يدمج البرنامج النظام (لغات ومنصات مختلفة)
└── wireframes/                 ← 10 واجهات تفاعلية (افتح أي ملف في المتصفح)
    ├── diag_arch.html          ← المخطط المعماري
    ├── diag_flow_publish.html  ← تدفق نشر الإشعار
    ├── diag_flow_check.html    ← تدفق فحص العميل
    ├── diag_datamodel.html     ← نموذج البيانات
    ├── wf_admin_*.html         ← واجهات لوحة الإدارة (دخول/لوحة/تحرير)
    └── wf_client_*.html        ← واجهات العميل (بانر/منبثقة/تفاصيل)
```

## البدء السريع

1. أنشئ مشروعاً جديداً في [script.google.com](https://script.google.com) وسمّه `TWNotify-API`.
2. الصق `Code.gs`، وأنشئ ملف HTML باسم `Admin` بالضبط والصق محتوى `Admin.html`.
3. شغّل `setupOnce()` مرة واحدة ← انسخ `DB_ID` و`MEDIA_FOLDER_ID` من السجل إلى كتلة CONFIG.
4. خزّن رمز الإدارة عبر `ONE_TIME_setAdminCode()` ثم احذف الرمز من الكود.
5. انشر كـ Web app: **Execute as: Me** / **Anyone** ← انسخ رابط `/exec`.
6. افتح `رابط-النشر/exec?page=admin` ← أضف برنامجك الأول ← انسخ مفتاحه المولد.

الشرح الكامل مع حل المشكلات الشائعة: [docs/installation-guide.md](docs/installation-guide.md)

## نظرة سريعة على العقد

```
GET  /exec?action=check&app_id=X&key=Y&last_id=Z
  →  { ok, has_new, latest_id, items[], signature, owner{...} }

POST /exec    { "action": "track", "app_id": "...", "key": "...",
                "announcement_id": "...", "event": "impression | click" }
```

الأخطاء الموحدة: `INVALID_KEY` / `APP_NOT_ACTIVE` / `NOT_FOUND` / `RATE_LIMITED` / `SERVER_ERROR`

المرجع الكامل بالأمثلة: [docs/api-reference.md](docs/api-reference.md)

## إضافة برنامج جديد للشبكة

1. من اللوحة ← تبويب «التطبيقات والإعدادات» ← أضف المعرّف ← انسخ المفتاح.
2. أعطِ وكيل البرمجة ملف [prompts/agent-prompt.md](prompts/agent-prompt.md) مع الرابط والمفتاح — سيُضيف الفحص والعرض تلقائياً دون المساس بميزات برنامجك.
3. مرجع التنفيذ اليدوي لأي لغة: [examples/client-integration.md](examples/client-integration.md).

## قواعد سلوك العميل (مضمونة بالتصميم)

- الفحص عند الإقلاع في الخلفية، مهلة 5 ثوانٍ، لا يعطّل البرنامج أبداً.
- الإشعار المعروض لا يعود ثانيةً (يُحفظ محلياً).
- انقطاع الإنترنت أو فشل الخادم → صمت تام، والبرنامج يعمل 100٪ دون النظام.

## المالك والهوية

- **عبد الرقيب نجيب محمد ناجي حيدان** — قناة ابداع تكنولوجي [@TechWavehard](https://www.youtube.com/@TechWavehard)
- [اشترك الآن](https://www.youtube.com/@TechWavehard?sub_confirmation=1) • [المدونة](https://abdohidan.blogspot.com) • [GitHub](https://github.com/abdohidan2) • [واتساب](https://wa.me/967774871675)

## الترخيص

MIT — راجع ملف [LICENSE](LICENSE).

© 2026 عبد الرقيب حيدان — جميع الحقوق محفوظة.
