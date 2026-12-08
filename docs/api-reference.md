# مرجع واجهة برمجة التطبيقات (API Reference)

نقطة نهاية واحدة فقط لكل شيء — تطبيق الويب المنشور من Apps Script:

```
https://script.google.com/macros/s/{DEPLOYMENT_ID}/exec
```

> استبدل `{DEPLOYMENT_ID}` برابط النشر الخاص بك. لا تنشر رابطك ومفاتيحك علناً.

- طلبات العملاء: `GET` (فحص وتتبع) أو `POST` (تتبع).
- طلبات الإدارة: `POST` دائماً بجسم JSON مع `Content-Type: text/plain;charset=utf-8` (لتجاوز قيود CORS في Apps Script).

---

## 1) فحص الإشعارات — `action=check` (للعملاء)

### الطلب (GET)

| المعامل | مطلوب | الوصف |
| --- | --- | --- |
| `action` | نعم | القيمة الثابتة `check` |
| `app_id` | نعم | معرّف البرنامج كما سُجّل في ورقة Apps |
| `key` | نعم | مفتاح البرنامج المولد تلقائياً عند إضافته |
| `last_id` | لا | آخر معرف إشعار عُرض سابقاً — لإشعارك بوجود الجديد |

### الاستجابة عند وجود جديد

```json
{
  "ok": true,
  "app": "file-organizer",
  "has_new": true,
  "latest_id": "ANN-20261122-001",
  "server_time": "2026-11-22T10:30:00Z",
  "items": [
    {
      "id": "ANN-20261122-001",
      "type": "video | popup | update | banner",
      "title": "عنوان الإشعار",
      "body": "النص الكامل",
      "images": ["https://drive.google.com/thumbnail?id=FILE1&sz=w1200"],
      "links": [ { "label": "شاهد الآن", "url": "https://youtu.be/VIDEOID" } ],
      "video_url": "https://www.youtube.com/watch?v=VIDEOID",
      "priority": 8,
      "published_at": "2026-11-22T09:00:00Z"
    }
  ],
  "signature": "من إنتاج قناة ابداع تكنولوجي — TechWavehard",
  "owner": {
    "channel": "ابداع تكنولوجي",
    "channel_url": "https://www.youtube.com/@TechWavehard",
    "subscribe_url": "https://www.youtube.com/@TechWavehard?sub_confirmation=1",
    "whatsapp_url": "https://wa.me/967774871675",
    "telegram_url": "",
    "blog_url": "https://abdohidan.blogspot.com",
    "github_url": "https://github.com/abdohidan2",
    "signature": "من إنتاج قناة ابداع تكنولوجي — TechWavehard"
  }
}
```

### الاستجابة عند لا جديد

```json
{ "ok": true, "app": "file-organizer", "has_new": false, "latest_id": "...", "items": [ ...القائمة الحالية كاملة... ], "signature": "...", "owner": { ... } }
```

`items` تعاد دائمًا حتى مع `has_new=false` (سيرفر v1.2 — ★ FIX 12)؛ العميل
يرشّح محليًا بقائمة المعرفات المعروضة فلا يعرض شيئًا.

### منطق التصفية والترتيب

1. الحالة `published` فقط، ضمن نافذة `publish_at` و`expiry_at`.
2. يستبعد الإشعارات المستهدفة لمعرّفات أخرى (الهدف الفارغ = للجميع).
3. الترتيب: الأولوية تنازلياً، ثم الأحدث أولاً.
4. يُرجع حتى `MAX_ITEMS` عناصر (من الإعدادات، الافتراضي 10).
5. `has_new` تساوي true عندما يختلف **أي** عنصر داخل القائمة المُرجعة عن `last_id` المرسل (سيرفر v1.2 — ★ FIX 12)؛ والقائمة نفسها تعاد دائمًا مهما كانت القيمة.

### الكاش

- مستوى الخادم: 120 ثانية لكل `app_id` (يُبطل فوراً عند أي كتابة إدارية).
- مستوى العميل: بلا كاش زمني طويل — فحص عند كل إقلاع ودوري كل 15 دقيقة أثناء التشغيل (كاش الخادم 120 ثانية يجعل الفحص رخيصاً) — راجع [أمثلة الدمج](../examples/client-integration.md).

---

## 2) تتبع الظهور والنقرات — `action=track`

### الطلب (GET أو POST)

| المعامل | الوصف |
| --- | --- |
| `app_id` / `key` | نفس مصادقة العملاء |
| `announcement_id` | معرف الإشعار |
| `event` | `impression` عند العرض، `click` عند فتح رابط فعلي |

### الاستجابة

```json
{ "ok": true }
```

أو `{ "ok": true, "deduped": true }` إذا تكرر الحدث نفسه خلال 30 ثانية (منع تضخم العدادات) — عاملها كنجاح صامت.

---

## 3) عمليات الإدارة (POST + `admin_key`)

كل العملية تتطلب حقل `admin_key` (رمز الإدارة الذي خُزّن كبصمة SHA-256).

### `admin_list` — عرض الإشعارات والإحصاء

```json
{ "action": "admin_list", "admin_key": "...", "filter": "all | published | draft | archived" }
```

الاستجابة: `{ ok, items: [...], stats: { total, published, impressions, clicks } }`

### `admin_save` — إنشاء/تعديل إشعار

```json
{
  "action": "admin_save", "admin_key": "...",
  "item": {
    "id": "",                          // فارغ للإنشاء، أو معرف قائم للتعديل
    "type": "banner | video | popup | update",
    "title": "≤ 120 حرفاً (إلزامي)",
    "body": "≤ 1000 حرف (اختياري)",
    "images": ["رابط صورة", "..."],     // حتى 5
    "links": [ { "label": "نص الزر", "url": "https://..." } ],  // حتى 5
    "video_url": "رابط يوتيوب للنوع video",
    "priority": 1..10,                  // الافتراضي 5
    "status": "published | draft | archived",
    "publish_at": "ISO (اختياري — النشر المؤجل)",
    "expiry_at": "ISO (اختياري)",
    "target_apps": ["app_id"]           // فارغ = كل التطبيقات
  }
}
```

الاستجابة: `{ ok: true, id: "ANN-yyyyMMdd-NNN" }`

### `admin_delete` — حذف نهائي

```json
{ "action": "admin_delete", "admin_key": "...", "id": "ANN-..." }
```

### `admin_upload` — رفع صورة إلى Drive

```json
{ "action": "admin_upload", "admin_key": "...", "filename": "cover.png", "data": "data:image/png;base64,..." }
```

الاستجابة: `{ ok: true, url: "...thumbnail...sz=w1200", download_url: "...uc?export=download..." }`

### `admin_apps` — إدارة التطبيقات المتصلة

| العملية (`op`) | الحقول | النتيجة |
| --- | --- | --- |
| `list` | — | قائمة التطبيقات مع مفاتيحها |
| `save` | `app: { app_id, app_name, platform, app_key?, active? }` | إنشاء جديد يولّد مفتاحاً من 24 خانة تلقائياً |
| `toggle` | `app_id` | تفعيل/إيقاف فوري (الإيقاف يمنع الفحص فوراً) |
| `delete` | `app_id` | حذف الصف نهائياً |

### `admin_settings` — قراءة/تحديث الهوية

```json
{ "action": "admin_settings", "admin_key": "...", "settings": { "SUBSCRIBE_URL": "https://...", "MAX_ITEMS": "10" } }
```

مفاتيح الإعدادات: `SIGNATURE` / `SUBSCRIBE_URL` / `CHANNEL_URL` / `WHATSAPP_URL` / `TELEGRAM_URL` / `BLOG_URL` / `GITHUB_URL` / `MAX_ITEMS` — تُرجع اللوحة كل القيم في حقل `owner` مع كل استجابة فحص.

---

## 4) رموز الأخطاء الموحدة

| الرمز | المعنى | التصرف المطلوب من العميل |
| --- | --- | --- |
| `INVALID_KEY` | معاملات ناقصة أو مفتاح خاطئ | صمت — لا عرض |
| `APP_NOT_ACTIVE` | معرف غير مسجل أو موقوف | صمت — لا عرض |
| `NOT_FOUND` | إجراء مجهول أو حذف عنصر غير موجود | صمت |
| `RATE_LIMITED` | محفوظ بالعقد — الخادم الحالي يمنع التضخم بالكاش والتكرار | صمت |
| `SERVER_ERROR` | خطأ داخلي | صمت والفحص التالي عند الإقلاع القادم |

الشكل الموحد: `{ "ok": false, "error": "CODE", "message": "..." }` — رسالة `message` للتشخيص فقط ولا تُعرض للمستخدم أبداً.

---

## 5) مخطط قاعدة البيانات (TWNotify-DB)

| الورقة | الأعمدة |
| --- | --- |
| `Announcements` | id, type, title, body, images, links, video_url, priority, status, publish_at, expiry_at, created_at, updated_at, target_apps, impressions, clicks |
| `Apps` | app_id, app_name, platform, app_key, active, created_at, last_seen |
| `Settings` | key, value |
| `Logs` | ts, actor, action, details |

الحقول `images` و`links` و`target_apps` تُخزن كسلاسل JSON داخل الخلايا.

---

## 6) حدود الحصص المجانية (لماذا لا نحتاج سيرفراً مدفوعاً)

- كل فحص عميل = طلب واحد؛ كاش الخادم يجعل الفحوص المتكررة خلال 120 ثانية لا تلمس الجدول.
- الحصص اليومية الرسمية لـ Apps Script تسمح بعشرات آلاف الفحوص يومياً — الحساب التفصيلي في وثيقة دراسة الجدوى.
- إن اقتربت من الحد: ارفع كاش العميل إلى 12/24 ساعة من إعدادات برومبت الوكيل دون أي تعديل على الخادم.
