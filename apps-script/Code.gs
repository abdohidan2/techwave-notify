/**
 * TechWave Notify — الخادم الكامل (Google Apps Script)
 * المالك: عبد الرقيب نجيب محمد ناجي حيدان — قناة ابداع تكنولوجي (@TechWavehard)
 * الإصدار 1.2-مُصلَح (ديسمبر 2026) — نسخة Code.gs مع مراجعة منطقية وإصلاح 13 عيبًا
 * كل إصلاح معلّم في الكود بـ ★ FIX n مع شرح سببه.
 *
 * أهم الإصلاحات:
 * - FIX 1: has_new كانت تقارن أعلى أولوية فقط ← أي إشعار جديد أولويته أقل لا يصل للعملاء أبدًا
 *   (هذا هو سبب "الإشعار الجديد لا يظهر في برنامج العملاء").
 * - FIX 2: كاش check_ كان يخزن استجابة محسوبة على last_id أول متصل ← تلوث بين العملاء
 *   (مُثبت حيًا بالاختبار بتاريخ 2026-12-07: استجابة مخزنة أعيدت لطلب مختلف برمخة server_time).
 * - FIX 9: إبطال الكاش أصبح مضمونًا برقم إصدار (ANN_VER) بدل الحذف اليدوي للمفاتيح.
 * - FIX 12: العناصر تعاد دائمًا مهما كانت has_new — المقارنة بالأحدث فقط كانت تحجب
 *   العناصر الأقدم غير المشاهدة: عميل رأى الأحدث ولم يرَ البقية كان يبقى دون إشعار
 *   إلى الأبد رغم أن العميل يمنع التكرار بنفسه بقائمة seen المحلية.
 * - FIX 13: توليد المعرفات بأكبر تسلسل موجود بدل عدّ الصفوف — الحذف ثم الإضافة كان
 *   يعيد إصدار معرف مستهلك فيعتبره العميل "مُشاهَدًا" فلا يعرض الإشعار الجديد أبدًا.
 *
 * التركيب المختصر:
 * 1) شغّل setupOnce() من المحرر مرة واحدة → سيطبع معرف الجدول ومعرف مجلد الوسائط في السجل.
 * 2) الصق المعرفين في كتلة CONFIG أدناه.
 * 3) شغّل ONE_TIME_setAdminCode() مرة واحدة لتخزين بصمة رمز الإدارة (ثم احذف رمزك من داخلها).
 * 4) انشر: Deploy ← Web app ← Execute as: Me ← Anyone → انسخ رابط /exec.
 * ملاحظة للقاعدة الموجودة: لا حاجة لإعادة setupOnce؛ الشيت الحالي متوافق،
 *   وANN_VER تُهيّأ تلقائيًا عند أول تعديل إداري.
 */

// ═══════════════ CONFIG — عدّل هنا فقط ═══════════════
const DB_ID = 'ضع_معرف_الجدول_هنا';           // معرف جدول TWNotify-DB
const MEDIA_FOLDER_ID = 'ضع_معرف_المجلد_هنا'; // معرف مجلد TWNotify-Media
const CACHE_SECONDS = 120;                    // كاش الخادم (المستوى 2)
const APPS_CACHE_SECONDS = 60;                // كاش قائمة التطبيقات
const TRACK_DEDUPE_SECONDS = 30;              // منع تضخم العدادات من التكرار السريع
// ══════════════════════════════════════════════════════

const SH = { ann: 'Announcements', apps: 'Apps', set: 'Settings', logs: 'Logs' };

const ANN_HEADERS = ['id','type','title','body','images','links','video_url','priority',
  'status','publish_at','expiry_at','created_at','updated_at','target_apps','impressions','clicks'];
const APP_HEADERS = ['app_id','app_name','platform','app_key','active','created_at','last_seen'];
const SET_HEADERS = ['key','value'];
const LOG_HEADERS = ['ts','actor','action','details'];

const DEFAULT_SETTINGS = {
  SIGNATURE: 'من إنتاج قناة ابداع تكنولوجي — TechWavehard',
  SUBSCRIBE_URL: 'https://www.youtube.com/@TechWavehard?sub_confirmation=1',
  CHANNEL_URL: 'https://www.youtube.com/@TechWavehard',
  WHATSAPP_URL: 'https://wa.me/967774871675',
  TELEGRAM_URL: '',
  BLOG_URL: 'https://abdohidan.blogspot.com',
  GITHUB_URL: 'https://github.com/abdohidan2',
  MAX_ITEMS: '10'
};

// ═══════════════ Router ═══════════════
function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.page === 'admin') return html_(serveAdmin_());
    if (p.action === 'check') return json_(check_(p));
    if (p.action === 'track') return json_(track_(p));
    return json_({ ok: false, error: 'NOT_FOUND', message: 'unknown action' });
  } catch (err) { return json_(serverError_(err)); }
}

function doPost(e) {
  try {
    const b = parseBody_(e);
    if (b.action === 'track') return json_(track_(b));
    if (!adminOk_(b.admin_key)) return json_({ ok: false, error: 'INVALID_KEY', message: 'admin auth failed' });
    const map = { admin_list: adminList_, admin_save: adminSave_, admin_delete: adminDelete_,
                  admin_upload: adminUpload_, admin_apps: adminApps_, admin_settings: adminSettings_ };
    const fn = map[b.action];
    if (!fn) return json_({ ok: false, error: 'NOT_FOUND', message: 'unknown admin action' });
    return json_(fn(b));
  } catch (err) { return json_(serverError_(err)); }
}

// ═══════════════ المتصل الرئيسي للعملاء: check ═══════════════
/**
 * ★ FIX 1 (خطأ منطقي جوهري — سبب "الإشعار الجديد لا يظهر للعملاء"):
 * الكود القديم:
 *   hasNew = items[0].id !== lastId
 * أي أنه قارن "أعلى أولوية فقط" مع آخر معرّف عرضه العميل. وبما أن القائمة مرتبة
 * بالأولوية ثم التاريخ، فإن أي إشعار جديد أولويته أقل من إشعار قديم ما زال منشورًا
 * لن يصبح items[0] أبدًا ← hasNew تبقى false ← items: [] ← الإشعار الجديد لا يصل للعميل
 * نهائيًا ما دام الإشعار الأعلى أولوية منشورًا (وهذا بالضبط العرض الذي بلّغت عنه).
 * الإصلاح: has_new تقارن "أحدث إشعار (بحسب publish_at)" داخل القائمة المُرجعة،
 * وليس أعلاها أولوية.
 *
 * ★ FIX 2 (تلوث الكاش):
 * الكود القديم خزّن في الكاش الاستجابة كاملة تحت مفتاح items_<app_id>، والاستجابة
 * تتضمن has_new/items المحسوبة من last_id الخاص بأول متصل ← كل عملاء نفس التطبيق
 * يتلقون استجابة "مفصلة على آخر عميل" حتى 120 ثانية (ومنها عميل جديد يستلم items:[]).
 * الإصلاح: يُخزّن في الكاش فقط ما لا يعتمد على العميل (قائمة العناصر + signature + owner)
 * تحت مفتاح يتضمن رقم إصدار يتغير عند كل تعديل إداري (annVer_)،
 * ثم تُحسب has_new/latest_id/server_time لكل طلب على حدة.
 */
function check_(p) {
  if (!p.app_id || !p.key) return err_('INVALID_KEY', 'missing app_id/key');
  const app = appOk_(p.app_id, p.key);
  if (!app.ok) return app;
  const cache = CacheService.getScriptCache();
  const maxItems = Math.max(1, Number(settings_().MAX_ITEMS || 10));
  const ck = 'items2_' + p.app_id + '_' + annVer_();   // مفتاح نظيف غير مرتبط بالعميل
  let blob = parseJsonSafe_(cache.get(ck), null);
  if (!blob || !Array.isArray(blob.items)) {
    const rows = readAnnouncements_(500);             // آخر 500 صف فقط
    blob = {
      items: buildItems_(rows, p.app_id, maxItems),
      signature: settings_().SIGNATURE || '',
      owner: owner_()
    };
    try { cache.put(ck, JSON.stringify(blob), CACHE_SECONDS); } catch (e2) {}
  }
  const items = blob.items;
  const lastId = String(p.last_id || '');
  // أحدث عنصر بحسب publish_at (وليس الأعلى أولوية)
  let newest = null;
  for (let i = 0; i < items.length; i++) {
    if (!newest || String(items[i].published_at) > String(newest.published_at)) newest = items[i];
  }
  // ★ FIX 12: يكفي أن يختلف أي عنصر عن last_id حتى تكون has_new=true، والعناصر تعاد
  // دائمًا — المقارنة بالأحدث فقط كانت تحجب العناصر الأقدم غير المشاهدة إلى الأبد،
  // والعميل يمنع التكرار بنفسه بقائمة seen المحلية فالحجب هنا ضرر فقط.
  const hasNew = items.length > 0 && !items.every(function (it) { return it.id === lastId; });
  return {
    ok: true, app: p.app_id,
    has_new: hasNew,
    latest_id: newest ? newest.id : lastId,
    server_time: new Date().toISOString(),
    items: items,   // تعاد دائمًا — العميل يرشّح بـ seen المحلي (انظر دليل تصحيح العميل)
    signature: blob.signature || '',
    owner: blob.owner || owner_()
  };
}

function buildItems_(rows, appId, maxItems) {
  const now = new Date();
  return rows
    .filter(r => r.status === 'published')
    .filter(r => !r.publish_at || new Date(r.publish_at) <= now)
    .filter(r => !r.expiry_at || new Date(r.expiry_at) > now)
    .filter(r => {
      const t = parseJsonSafe_(r.target_apps, []);
      return !t.length || t.indexOf(appId) !== -1;
    })
    // ★ FIX 3: الفرز كان يستخدم r.published_at (حقل غير موجود) ثم r.publish_at الخام؛
    // بعد الصف 500 قد تعيد جوجل شيتز publish_at ككائن Date بدل نص ISO فيختلط النوعان
    // ويختل الترتيب. نطبّع دائمًا عبر iso_() قبل المقارنة.
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0) ||
                    String(iso_(b.publish_at) || iso_(b.created_at) || '')
                    .localeCompare(String(iso_(a.publish_at) || iso_(a.created_at) || '')))
    .slice(0, maxItems)
    .map(r => ({
      id: r.id, type: r.type || 'banner', title: r.title || '', body: r.body || '',
      images: parseJsonSafe_(r.images, []),
      links: parseJsonSafe_(r.links, []),
      video_url: r.video_url || '',
      priority: Number(r.priority) || 0,
      published_at: iso_(r.publish_at || r.created_at)
    }));
}

// ═══════════════ التتبع: track (impression/click) ═══════════════
function track_(b) {
  if (!b.app_id || !b.key) return err_('INVALID_KEY', 'missing app_id/key');
  const app = appOk_(b.app_id, b.key);
  if (!app.ok) return app;
  if (!b.announcement_id || (b.event !== 'impression' && b.event !== 'click')) {
    return err_('NOT_FOUND', 'bad track payload');
  }
  const cache = CacheService.getScriptCache();
  // ★ FIX 6: مفتاح منع التكرار كان مشتركًا بين كل مستخدمي نفس التطبيق؛ أي أن ظهورين
  // من مستخدمَين مختلفين خلال 30 ثانية يُحسبان ظهورًا واحدًا. مرّر uid عشوائيًا من
  // العميل (يمثل الجهاز/الجلسة) وإن لم يوجد نستخدم السلوك القديم احتياطًا.
  const dk = 'tr_' + b.app_id + '_' + b.announcement_id + '_' + b.event + (b.uid ? '_' + String(b.uid) : '');
  if (cache.get(dk)) return { ok: true, deduped: true };   // التكرار السريع لا يضاعف العدادات
  cache.put(dk, '1', TRACK_DEDUPE_SECONDS);
  const sh = annSheet_();
  // ★ FIX 7: القراءة ثم الكتابة دون قفل كانت تسمح بضياع تحديثات العدادات عند تزامن حدثين.
  const lock = LockService.getScriptLock();
  let locked = true;
  try { lock.waitLock(5000); } catch (l) { locked = false; }
  try {
    const data = sh.getDataRange().getValues();
    const col = { impressions: 15, clicks: 16 };           // عمودان من آخر الجدول (فهرس 1-based)
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === b.announcement_id) {
        const name = b.event === 'impression' ? 'impressions' : 'clicks';
        const cur = Number(data[i][col[name] - 1]) || 0;
        sh.getRange(i + 1, col[name]).setValue(cur + 1);
        return { ok: true };
      }
    }
    return { ok: true, note: 'announcement not found (ignored)' };
  } finally { if (locked) lock.releaseLock(); }
}

// ═══════════════ المصادقة ═══════════════
function adminOk_(k) {
  if (!k) return false;
  const h = PropertiesService.getScriptProperties().getProperty('ADMIN_HASH');
  return !!h && sha256_(k) === h;
}

function appOk_(appId, key) {
  const cache = CacheService.getScriptCache();
  const ck = 'apps_list';
  let apps = parseJsonSafe_(cache.get(ck), null);
  if (!apps) {
    apps = readSheet_(appsSheet_()).map(r => ({
      app_id: String(r.app_id || '').trim(), app_key: String(r.app_key || '').trim(),
      // ★ FIX 8: الخلية الفارغة كانت تعتبر "غير مفعّل" في appOk_ بينما appOut_ يعتبرها
      // "مفعّل" — تناقض يؤدي لتعطيل مفاجئ. صار التفعيل هو الافتراضي إلا إذا كتب false صراحة.
      active: String(r.active).toLowerCase() !== 'false'
    })).filter(x => x.app_id !== '');
    cache.put(ck, JSON.stringify(apps), APPS_CACHE_SECONDS);
  }
  const want = String(appId || '').trim();
  const a = apps.filter(x => x.app_id === want)[0];
  if (!a) {
    const known = apps.map(x => x.app_id).join(', ') || 'none — ورقة Apps فارغة أو رؤوس أعمدة غير صحيحة';
    return err_('APP_NOT_ACTIVE', 'unknown app_id "' + want + '" (registered: ' + known + ')');
  }
  if (String(a.app_key) !== String(key)) return err_('INVALID_KEY', 'bad app key');
  if (!a.active) return err_('APP_NOT_ACTIVE', 'app disabled');
  return { ok: true };
}

// ═══════════════ عمليات الإدارة ═══════════════
function adminList_(b) {
  const f = b.filter || 'all';
  const rows = readAnnouncements_(1000).reverse(); // الأحدث أولًا
  const items = rows.filter(r => f === 'all' || r.status === f)
    .map(r => ({
      id: r.id, type: r.type, title: r.title, status: r.status,
      priority: Number(r.priority) || 0,
      impressions: Number(r.impressions) || 0, clicks: Number(r.clicks) || 0,
      created_at: iso_(r.created_at), publish_at: iso_(r.publish_at),
      body: r.body || '', images: parseJsonSafe_(r.images, []),
      links: parseJsonSafe_(r.links, []), video_url: r.video_url || '',
      expiry_at: iso_(r.expiry_at), target_apps: parseJsonSafe_(r.target_apps, [])
    }));
  const stats = {
    total: rows.length,
    published: rows.filter(r => r.status === 'published').length,
    impressions: rows.reduce((s, r) => s + (Number(r.impressions) || 0), 0),
    clicks: rows.reduce((s, r) => s + (Number(r.clicks) || 0), 0)
  };
  return { ok: true, items: items, stats: stats };
}

function adminSave_(b) {
  const it = b.item || {};
  if (!it.title || String(it.title).length > 120) return err_('SERVER_ERROR', 'title required (≤120)');
  if (String(it.body || '').length > 1000) return err_('SERVER_ERROR', 'body too long (≤1000)');
  const type = ['video', 'popup', 'update', 'banner'].indexOf(it.type) !== -1 ? it.type : 'banner';
  const status = ['published', 'draft', 'archived'].indexOf(it.status) !== -1 ? it.status : 'draft';
  const sh = annSheet_();
  // ★ FIX 4: الحفظ كله (قراءة + توليد معرّف + كتابة) يجب أن يكون داخل قفل واحد،
  // وإلا فقد يولّد طلبان متزامنان نفس المعرّف ANN-...-001 مرتين ← صفّان بنفس المعرّف
  // فيُحدّث/يُحسب على الأول فقط ويختل سلوك العملاء.
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const data = sh.getDataRange().getValues();
    const nowIso = new Date().toISOString();
    let row;
    if (it.id) {
      for (let i = 1; i < data.length; i++) {
        if (data[i][0] === it.id) {
          row = data[i];
          break;
        }
      }
      if (!row) return err_('NOT_FOUND', 'id not found');
    } else {
      row = new Array(ANN_HEADERS.length).fill('');
      row[0] = nextAnnouncementId_(data);
      row[11] = nowIso;                                  // created_at
      row[14] = 0; row[15] = 0;                          // impressions, clicks
    }
    row[1] = type; row[2] = it.title; row[3] = it.body || '';
    row[4] = JSON.stringify(toArr_(it.images));
    row[5] = JSON.stringify(toArr_(it.links));
    row[6] = it.video_url || '';
    row[7] = Math.min(10, Math.max(1, Number(it.priority) || 5));
    row[8] = status;
    // ★ FIX 5: عند تعديل عنصر موجود دون تمرير publish_at نحافظ على القيمة القديمة
    // بدل ختم "الآن" — ختم كل تعديل بتاريخ نشر جديد يعيد ترتيب العناصر ويربك منطق has_new.
    row[9] = it.publish_at ? String(it.publish_at)
           : (it.id ? String(row[9] || (status === 'published' ? nowIso : ''))
                    : (status === 'published' ? nowIso : ''));
    row[10] = it.expiry_at ? String(it.expiry_at) : '';
    row[12] = nowIso;                                    // updated_at
    row[13] = JSON.stringify(toArr_(it.target_apps));
    writeRow_(sh, row, data, it.id);
    invalidate_();
    logAction_('admin', 'save', row[0] + ' / ' + status);
    return { ok: true, id: row[0] };
  } finally { lock.releaseLock(); }
}

function adminDelete_(b) {
  const sh = annSheet_();
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === b.id) {
      sh.deleteRow(i + 1);
      invalidate_();
      logAction_('admin', 'delete', b.id);
      return { ok: true };
    }
  }
  return err_('NOT_FOUND', 'id not found');
}

function adminUpload_(b) {
  if (!b.data) return err_('SERVER_ERROR', 'missing data');
  const folder = DriveApp.getFolderById(MEDIA_FOLDER_ID);
  const b64 = String(b.data).replace(/^data:[^;]+;base64,/, '');
  const safeName = String(b.filename || 'image.png').replace(/[^\w.\-\u0600-\u06FF]/g, '_');
  const blob = Utilities.newBlob(Utilities.base64Decode(b64), '', Utilities.formatDate(new Date(), 'GMT', 'yyyyMMdd-HHmmss') + '_' + safeName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  logAction_('admin', 'upload', safeName);
  return {
    ok: true,
    url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1200',
    download_url: 'https://drive.google.com/uc?export=download&id=' + file.getId()
  };
}

function adminApps_(b) {
  const sh = appsSheet_();
  const op = b.op || 'list';
  if (op === 'list') return { ok: true, apps: readSheet_(sh).map(appOut_) };
  const data = sh.getDataRange().getValues();
  if (op === 'save') {
    if (!b.app || !b.app.app_id || !b.app.app_name) return err_('SERVER_ERROR', 'app_id/app_name required');
    const appId = String(b.app.app_id).trim();
    let key = '', found = -1, active = true;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === appId) { found = i; key = data[i][3]; active = String(data[i][4]).toLowerCase() !== 'false'; break; }
    }
    if (found === -1) key = b.app.app_key || Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    const row = [appId, b.app.app_name, b.app.platform || '', key,
                 b.app.active === undefined ? active : !!b.app.active, iso_(found === -1 ? new Date() : data[found][5]), ''];
    if (found === -1) sh.appendRow(row); else sh.getRange(found + 1, 1, 1, row.length).setValues([row]);
    invalidate_();
    logAction_('admin', 'apps.save', appId);
    return { ok: true, app: appOut_(objFromArr_(APP_HEADERS, row)) };
  }
  if (op === 'toggle') {
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === b.app_id) {
        const cur = String(data[i][4]).toLowerCase() === 'true';
        sh.getRange(i + 1, 5).setValue(!cur);
        invalidate_();
        logAction_('admin', 'apps.toggle', b.app_id + ' → ' + (!cur));
        return { ok: true, active: !cur };
      }
    }
    return err_('NOT_FOUND', 'app not found');
  }
  if (op === 'delete') {
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === b.app_id) {
        sh.deleteRow(i + 1);
        invalidate_();
        logAction_('admin', 'apps.delete', b.app_id);
        return { ok: true };
      }
    }
    return err_('NOT_FOUND', 'app not found');
  }
  return err_('NOT_FOUND', 'unknown op');
}

/** للتشخيص من المحرر: يطبع ورقة Apps كما يقرأها الخادم (شغّلها وافتح سجل التنفيذ). */
function debugApps() {
  const sh = appsSheet_();
  const data = sh.getDataRange().getValues();
  console.log('رؤوس الأعمدة كما تقرأها readSheet_:', JSON.stringify(data[0]));
  console.log('عدد التطبيقات:', Math.max(0, data.length - 1));
  console.log('الصفوف:', JSON.stringify(readSheet_(sh), null, 2));
}

function adminSettings_(b) {
  const sh = setSheet_();
  if (b.settings && typeof b.settings === 'object') {
    const data = sh.getDataRange().getValues();
    const idx = {};
    for (let i = 1; i < data.length; i++) idx[data[i][0]] = i + 1;
    Object.keys(b.settings).forEach(function (k) {
      const v = String(b.settings[k]);
      if (idx[k]) sh.getRange(idx[k], 2).setValue(v);
      else sh.appendRow([k, v]);
    });
    invalidate_();
    logAction_('admin', 'settings', Object.keys(b.settings).join(','));
  }
  return { ok: true, settings: settings_() };
}

// ═══════════════ القراءة المساعدة ═══════════════
function readSheet_(sh) {
  const data = sh.getDataRange().getValues();
  if (data.length < 2) return [];
  const head = data[0];
  const out = [];
  for (let i = 1; i < data.length; i++) {
    const o = {};
    head.forEach(function (h, c) { o[h] = data[i][c]; });
    out.push(o);
  }
  return out;
}

function readAnnouncements_(limit) {
  const rows = readSheet_(annSheet_());
  return rows.slice(Math.max(0, rows.length - limit));
}

function settings_() {
  const cache = CacheService.getScriptCache();
  let s = parseJsonSafe_(cache.get('settings_obj'), null);
  if (!s) {
    s = {};
    readSheet_(setSheet_()).forEach(function (r) { if (r.key !== '') s[r.key] = r.value; });
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (s[k] === undefined || s[k] === '') s[k] = DEFAULT_SETTINGS[k]; });
    cache.put('settings_obj', JSON.stringify(s), CACHE_SECONDS);
  }
  return s;
}

function owner_() {
  const s = settings_();
  return {
    channel: 'ابداع تكنولوجي',
    channel_url: s.CHANNEL_URL || '',
    subscribe_url: s.SUBSCRIBE_URL || '',
    whatsapp_url: s.WHATSAPP_URL || '',
    telegram_url: s.TELEGRAM_URL || '',
    blog_url: s.BLOG_URL || '',
    github_url: s.GITHUB_URL || '',
    signature: s.SIGNATURE || ''
  };
}

/**
 * ★ FIX 9: رقم إصدار للإعلانات يُرفع عند كل تعديل إداري. إدخاله في مفتاح كاش check_
 * يجعل إبطال الكاش مضمونًا حتى لو فشلت قراءة ورقة Apps (الكود القديم كان يحاول حذف
 * مفتاح items_<app_id> لكل تطبيق، وأي فشل صامت يُبقي إشعارًا قديمًا حتى 120 ثانية).
 */
function annVer_() {
  const props = PropertiesService.getScriptProperties();
  let v = props.getProperty('ANN_VER');
  if (!v) { v = '1'; try { props.setProperty('ANN_VER', v); } catch (e2) {} }
  return v;
}

function invalidate_() {
  const cache = CacheService.getScriptCache();
  const keys = ['settings_obj', 'apps_list'];
  try {
    readSheet_(appsSheet_()).forEach(function (a) {
      if (a && a.app_id !== undefined && a.app_id !== '') keys.push('items2_' + a.app_id + '_' + annVer_());
    });
  } catch (e) {}
  try {
    // رفع الإصدار يتيم كل مفاتيح items2_ القديمة مهما كان سبب فشل الحذف اليدوي.
    const props = PropertiesService.getScriptProperties();
    props.setProperty('ANN_VER', String(Number(annVer_()) + 1));
  } catch (e3) {}
  cache.removeAll(keys);
}

function logAction_(actor, action, details) {
  try { logsSheet_().appendRow([new Date().toISOString(), actor || '', action || '', String(details || '').slice(0, 500)]); } catch (e) {}
}

// ═══════════════ أدوات ═══════════════
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function html_(o) { return o; }

function serveAdmin_() {
  const t = HtmlService.createTemplateFromFile('Admin');
  t.SCRIPT_URL = (ScriptApp.getService().getUrl() || '');
  return t.evaluate().setTitle('TechWave Notify — لوحة الإدارة')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function parseBody_(e) {
  try { return JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (x) { return {}; }
}

function err_(code, message) { return { ok: false, error: code, message: message || '' }; }
function serverError_(e) { logAction_('server', 'error', (e && e.message) || ''); return err_('SERVER_ERROR', 'internal error'); }

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function parseJsonSafe_(s, fallback) {
  if (s === '' || s === null || s === undefined) return fallback;
  if (Array.isArray(s)) return s;
  try { const v = JSON.parse(s); return v === null ? fallback : v; } catch (x) { return fallback; }
}

function toArr_(v) { return Array.isArray(v) ? v : (v ? [v] : []); }
function iso_(v) { return (v instanceof Date) ? v.toISOString() : (v ? String(v) : ''); }

function objFromArr_(head, row) {
  const o = {};
  head.forEach(function (h, c) { o[h] = row[c]; });
  return o;
}

function appOut_(r) {
  return { app_id: r.app_id, app_name: r.app_name, platform: r.platform || '', app_key: r.app_key || '',
           active: String(r.active).toLowerCase() !== 'false', created_at: iso_(r.created_at) };
}

function writeRow_(sh, row, data, existingId) {
  if (existingId) {
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === existingId) { sh.getRange(i + 1, 1, 1, row.length).setValues([row]); return; }
    }
  }
  sh.appendRow(row);
}

function nextAnnouncementId_(data) {
  // ★ FIX 10: التنسيق بثلاث خانات فقط كان ينتج 'ANN-...-000' ثم معرّفات مكررة بعد 999
  // إعلانًا في اليوم. أصبحت أربع خانات (المعرّفات القديمة الثلاثية تبقى صالحة وفريدة).
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const today = Utilities.formatDate(new Date(), 'GMT', 'yyyyMMdd');
    const prefix = 'ANN-' + today + '-';
    // ★ FIX 13: العدّ كان يعيد معرفًا مستهلكًا بعد أي حذف (مثال: حُذف -0002 وبقيت
    // -0001 و-0003 ← العدّ = 2 ← يولّد -0003 المكرر، والعميل يعتبره مُشاهَدًا فلا يعرضه).
    // نأخذ أكبر تسلسل موجود بدل عدّ الصفوف.
    let maxN = 0;
    for (let i = 1; i < data.length; i++) {
      const id = String(data[i][0]);
      if (id.indexOf(prefix) === 0) {
        const n = parseInt(id.slice(prefix.length), 10);
        if (!isNaN(n) && n > maxN) maxN = n;
      }
    }
    return prefix + ('0000' + (maxN + 1)).slice(-4);
  } finally { lock.releaseLock(); }
}

function annSheet_() { return ss_().getSheetByName(SH.ann); }
function appsSheet_() { return ss_().getSheetByName(SH.apps); }
function setSheet_() { return ss_().getSheetByName(SH.set); }
function logsSheet_() { return ss_().getSheetByName(SH.logs); }

function ss_() {
  if (DB_ID === 'ضع_معرف_الجدول_هنا') {
    throw new Error('ضع معرف الجدول في DB_ID داخل CONFIG (شغّل setupOnce أولاً وانسخ المعرف من السجل)');
  }
  return SpreadsheetApp.openById(DB_ID);
}

// ═══════════════ الإعداد لمرة واحدة ═══════════════
/**
 * تشغيل مرة واحدة من المحرر: ينشئ الجدول والأوراق والمجلد ويطبع المعرفات في سجل التنفيذ.
 * ثم انسخ المعرفين إلى CONFIG أعلاه.
 */
function setupOnce() {
  const props = PropertiesService.getScriptProperties();
  let ssId = props.getProperty('SETUP_DB_ID');
  let folderId = props.getProperty('SETUP_FOLDER_ID');
  if (!ssId) {
    const ss = SpreadsheetApp.create('TWNotify-DB');
    makeSheet_(ss, SH.ann, ANN_HEADERS);
    makeSheet_(ss, SH.apps, APP_HEADERS);
    makeSheet_(ss, SH.set, SET_HEADERS);
    makeSheet_(ss, SH.logs, LOG_HEADERS);
    ss.deleteSheet(ss.getSheets()[0]);
    ssId = ss.getId();
    props.setProperty('SETUP_DB_ID', ssId);
    const apps = ss.getSheetByName(SH.apps);
    apps.appendRow(['my-first-app', 'أول برنامج متصل', 'html',
      Utilities.getUuid().replace(/-/g, '').slice(0, 24), true, new Date().toISOString(), '']);
    const set = ss.getSheetByName(SH.set);
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) { set.appendRow([k, DEFAULT_SETTINGS[k]]); });
    // ★ FIX 11: الأعمدة المحمية بتنسيق نص '@' كانت [9,10,11,12] أي status وpublish_at
    // وexpiry_at وcreated_at فقط وأول 500 صف فقط. الأصح حماية أعمدة التواريخ والـJSON
    // (publish_at=10, expiry_at=11, created_at=12, updated_at=13, target_apps=14)
    // وبمدى أوسع (5000 صف)؛ بعد ذلك تعيد شيتز تحويل ISO إلى Date عند القراءة
    // فيختل الفرز والمقارنات.
    [10, 11, 12, 13, 14].forEach(function (c) { ss.getSheetByName(SH.ann).getRange(2, c, 5000, 1).setNumberFormat('@'); });
  }
  if (!folderId) {
    folderId = DriveApp.createFolder('TWNotify-Media').getId();
    props.setProperty('SETUP_FOLDER_ID', folderId);
  }
  console.log('=== انسخ السطرين التاليين إلى CONFIG ===');
  console.log('DB_ID = \'' + ssId + '\';');
  console.log('MEDIA_FOLDER_ID = \'' + folderId + '\';');
  return { db_id: ssId, media_folder_id: folderId };
}

function makeSheet_(ss, name, headers) {
  const sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

/** تشغيل مرة واحدة: ضع رمز الإدارة بين علامتي التنصيص، شغّل الدالة، ثم احذف الرمز من الكود. */
function ONE_TIME_setAdminCode() {
  const code = 'غيّر_هذا_الرمز_ثم_شغل_الدالة_مرة_واحدة';
  if (code === 'غيّر_هذا_الرمز_ثم_شغل_الدالة_مرة_واحدة') {
    console.log('⚠ عدّل المتغير code داخل هذه الدالة أولاً ثم أعد التشغيل.');
    return;
  }
  PropertiesService.getScriptProperties().setProperty('ADMIN_HASH', sha256_(code));
  console.log('تم تخزين بصمة SHA-256 لرمز الإدارة. احذف الرمز من الكود الآن.');
}
