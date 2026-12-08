# تصحيح جهة العميل — TechWave Notify (EXE / HTML / أي عميل)

> مراجعة السيرفر أظهرت أن العيب الأكبر كان في السيرفر (انظر Code-FIXED.gs)،
> لكن منطق العميل الموصى به في `examples/client-integration.md` يحتوي هو الآخر
> على قاعدتين تمنعان ظهور الإشعارات الجديدة حتى مع سيرفر سليم. هذه هي التصحيحات.

---

## 1) قاعدة «كاش 6 ساعات» تؤخر الإشعار الجديد حتى 6 ساعات

الدليل الحالي يقول: *«إن نجح فحص قبل أقل من 6 ساعات فلا فحص جديد»*.
النتيجة: ترفع إشعارًا جديدًا، ويفتح العميل برنامجك بعد دقيقتين → **لا فحص** →
الإشعار لا يظهر إلا بعد إقلاع جديد بعد انتهاء الـ6 ساعات.

وهذا يتعارض مع معيار القبول في نفس الدليل: *«نشر إشعار فيديو جديد: يظهر عند أول
فتح لاحق»* — لا يمكن تحقيق الاثنين معًا.

**التصحيح الموصى به:**
- افحص عند كل إقلاع (السيرفر نفسه يخزن كاشًا 120 ثانية، فالفحص رخيص على قواعد بيانات جوجل).
- أضف فحصًا دوريًا في الخلفية كل 15 دقيقة أثناء تشغيل البرنامج، حتى تصل الإشعارات
  دون انتظار إعادة فتح البرنامج.
- إن أردت حدًا أدنى للحماية من الضغط اجعله 15–30 دقيقة، لا 6 ساعات.

## 2) العميل يعلّم كل الإشعارات المستلمة «مشاهدة» بينما يعرض واحدًا فقط

السطر التالي في الكود المرجعي:

```js
st.seen = seen.concat(fresh.map(x => x.id));   // ✕ يعلّم الكل
```

إذا وصلت 3 إشعارات جديدة معًا، يعرض العميل `fresh[0]` فقط ويعلّم الثلاثة كمشاهدة →
**الإشعاران الآخران يضيعان نهائيًا**. هذا سبب ثانٍ لشكوى «ارفع إشعارًا ولا يظهر».

**التصحيح:** علّم الإشعار **المعروَض فقط**، فتظهر البقية في الفحوص التالية:

```js
st.seen = seen.concat([fresh[0].id]);          // ✓ المعروض فقط
```

## 3) كود مرجعي مصحح — JavaScript (HTML/Electron)

```js
const TW = {
  ENDPOINT: 'ضع_الرابط', APP_ID: 'ضع_المعرف', APP_KEY: 'ضع_المفتاح',

  async check() {
    try {
      const st = JSON.parse(localStorage.twNotify || '{}');
      // ✕ حُذف شرط «أقل من 6 ساعات» — نفحص عند كل إقلاع (السيرفر يخزن كاشًا داخليًا)
      const u = this.ENDPOINT + '?action=check&app_id=' + this.APP_ID +
                '&key=' + this.APP_KEY +
                '&last_id=' + encodeURIComponent(st.lastId || '');
      const r = await fetch(u, { signal: AbortSignal.timeout(5000) });
      const d = await r.json();
      if (d.ok && d.has_new && d.items && d.items.length) {
        const seen = st.seen || [];
        const fresh = d.items.filter(x => !seen.includes(x.id));
        if (fresh.length) {
          showNotify(fresh[0], d.signature, d.owner);
          st.seen = seen.concat([fresh[0].id]);          // ✓ المعروض فقط
          if (st.seen.length > 200) st.seen = st.seen.slice(-200); // منع تضخم القائمة
          st.lastId = d.latest_id;
          track('impression', fresh[0].id);
        }
      }
      localStorage.twNotify = JSON.stringify(st);
    } catch (e) { /* صمت تام */ }
  }
};

// فحص دوري أثناء التشغيل كل 15 دقيقة (بعد الفحص عند الإقلاع)
setInterval(() => TW.check(), 15 * 60 * 1000);
```

## 4) الترجمة لعميلك الحالي — Python (EXE ويندوز)

نفس المنطق حرفيًا، بدون أي مكتبة خارجية:

```python
import json, os, threading, urllib.request, uuid

ENDPOINT = 'ضع_الرابط'
APP_ID   = 'ضع_المعرف'
APP_KEY  = 'ضع_المفتاح'
STATE_FILE = os.path.join(os.getenv('APPDATA', os.path.expanduser('~')), 'twnotify_state.json')
DEVICE_UID = uuid.getnode().to_bytes(6, 'big').hex()   # ثابت لكل جهاز (لعدادات track)
TIMEOUT = 5
CHECK_INTERVAL = 15 * 60                                # فحص كل 15 دقيقة أثناء التشغيل

def _load_state():
    try:
        with open(STATE_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}

def _save_state(st):
    try:
        with open(STATE_FILE, 'w', encoding='utf-8') as f:
            json.dump(st, f)
    except Exception:
        pass

def track(event, ann_id):
    try:
        body = json.dumps({'action': 'track', 'app_id': APP_ID, 'key': APP_KEY,
                           'announcement_id': ann_id, 'event': event,
                           'uid': DEVICE_UID}).encode('utf-8')
        req = urllib.request.Request(ENDPOINT, data=body,
                                     headers={'Content-Type': 'text/plain;charset=utf-8'})
        urllib.request.urlopen(req, timeout=TIMEOUT)
    except Exception:
        pass  # صمت تام

def check_now():
    st = _load_state()
    url = (ENDPOINT + '?action=check&app_id=' + APP_ID + '&key=' + APP_KEY +
           '&last_id=' + urllib.parse.quote(st.get('lastId', '')))
    try:
        with urllib.request.urlopen(url, timeout=TIMEOUT) as r:
            d = json.loads(r.read().decode('utf-8'))
    except Exception:
        return                       # صمت تام — البرنامج يعمل دون النظام
    if not (d.get('ok') and d.get('has_new') and d.get('items')):
        return
    seen = st.get('seen', [])
    fresh = [x for x in d['items'] if x['id'] not in seen]
    if fresh:
        show_notification(fresh[0], d.get('signature', ''), d.get('owner', {}))  # دالة العرض عندك
        seen.append(fresh[0]['id'])            # ✓ المعروض فقط (ليس كل fresh)
        st['seen'] = seen[-200:]
        st['lastId'] = d.get('latest_id', st.get('lastId', ''))
        _save_state(st)
        track('impression', fresh[0]['id'])

def start_notify_loop():
    threading.Thread(target=_loop, daemon=True).start()

def _loop():
    check_now()                                # عند الإقلاع
    timer = threading.Timer(CHECK_INTERVAL, _loop)
    timer.daemon = True
    timer.start()
```

استدعِ `start_notify_loop()` بعد جاهزية الواجهة، و`show_notification()` هي دالة
العرض المنبثق الموجودة أصلاً في برنامجك.

## 5) ملاحظات إضافية للعميل

- مرّر `uid` ثابتًا للجهاز في حدث `track` (أصبح السيرفر يدعمه) حتى لا تُحسب
  ظهورات مستخدمين مختلفين خلال 30 ثانية ظهورًا واحدًا.
- «لاحقًا» في المنبثقة: لا تحذف المعرف من `seen` ولا تعيد العرض في نفس الجلسة —
  يكتفي ألا تعرضه الآن؛ الفحص التالي لن يعرضه لأنه مسجّل كمشاهَد.
- عند تسجيل المشاهدة بعد العرض مباشرة (كما هنا) يظل سلوك «مرة واحدة فقط» صحيحًا.
