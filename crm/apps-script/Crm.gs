/**
 * Ovoza kunlik agent jadvali -> Miqyos CRM (Brendlar varag'i)
 *
 * Bu fayl jadvalga bog'langan Apps Script loyihasiga ALOHIDA fayl sifatida qo'shiladi (Code.gs ga tegilmaydi):
 *   Kengaytmalar -> Apps Script -> Fayllar yonidagi "+" -> Skript -> nomi "Crm" -> shu matnni qo'yib saqlash.
 * Keyin bir marta setupCrmTrigger funksiyasini ishga tushiring (yuqoridagi ro'yxatdan tanlab, "Run").
 * Shundan so'ng syncCrm har 10 daqiqada o'zi ishlaydi. Deploy qilish shart emas (vaqt triggeri oxirgi saqlangan kodni ishlatadi).
 *
 * Nima qiladi:
 *   1. Brendlar varag'idagi har qatorning kalitini (Sana + Nomi + Havola) va xeshini CRM'ga yuboradi.
 *   2. CRM yangi yoki o'zgargan qatorlarni so'raydi, skript ularni to'liq yuboradi (bir so'rovda 25 tagacha).
 *   3. CRM'da "Jadvalga qaytib yozish" yoqilgan bo'lsa, javobda kelgan Holat qiymatlarini yozadi
 *      (faqat "Javob berdi", "Qo'shildi", "Rad etdi" va faqat katakdagi joriy qiymat kutilgani bilan bir xil bo'lsa).
 *
 * Kalit: sha256("miqyos-crm:" + BOT_TOKEN) — BOT_TOKEN Script properties'da allaqachon bor, yangi maxfiy qiymat kerak emas.
 * CRM_URL (ixtiyoriy Script property): boshqa manzil bo'lsa. Standart: quyidagi CRM_URL_DEFAULT.
 * DIQQAT: bu skript botning webhook'iga tegmaydi va tegmasligi kerak.
 */

var CRM_URL_DEFAULT = 'https://miqyos-crm.axborotmarkazi-uz.workers.dev/sync/sheet';
var CRM_SHEET = 'Brendlar';
var CRM_CHUNK = 25; // bepul tarif: bitta so'rovda kam protsessor vaqti

function crmProps_() { return PropertiesService.getScriptProperties(); }

function crmSha_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (x) { return ('0' + (x & 0xff).toString(16)).slice(-2); }).join('');
}

function crmPost_(body) {
  var url = crmProps_().getProperty('CRM_URL') || CRM_URL_DEFAULT;
  body.key = crmSha_('miqyos-crm:' + crmProps_().getProperty('BOT_TOKEN')).slice(0, 48);
  body.sheet = CRM_SHEET;
  var res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 200) throw new Error('CRM javobi ' + code + ': ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText());
}

// Varaqni o'qiydi: sarlavhalar nomi bo'yicha (ustun tartibi o'zgarsa ham ishlaydi)
function crmRead_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CRM_SHEET);
  var values = sh.getDataRange().getDisplayValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var col = {};
  headers.forEach(function (h, i) { if (h && col[h] === undefined) col[h] = i; });
  // Sana katagi haqiqiy sana bo'lsa, ko'rinishidan qat'i nazar har doim yyyy-MM-dd (qator kaliti o'zgarmasin)
  if (col['Sana'] !== undefined && values.length > 1) {
    var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    var rawSana = sh.getRange(2, col['Sana'] + 1, values.length - 1, 1).getValues();
    for (var s = 0; s < rawSana.length; s++) {
      if (rawSana[s][0] instanceof Date) values[s + 1][col['Sana']] = Utilities.formatDate(rawSana[s][0], tz, 'yyyy-MM-dd');
    }
  }
  var rows = [];
  var seen = {};
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var name = col['Nomi'] !== undefined ? String(r[col['Nomi']]).trim() : '';
    if (!name) continue;
    var cell = function (h) { return col[h] !== undefined ? String(r[col[h]]).trim() : ''; };
    var base = crmSha_([cell('Sana'), name, cell('Havola')].join('|')).slice(0, 24);
    seen[base] = (seen[base] || 0) + 1;
    var key = seen[base] > 1 ? base + '-' + seen[base] : base;
    var data = {};
    headers.forEach(function (h, j) { if (h) data[h] = String(r[j]); });
    rows.push({ key: key, hash: crmSha_(JSON.stringify(r)).slice(0, 16), data: data, row: i + 1, name: name });
  }
  return { sheet: sh, col: col, rows: rows };
}

function syncCrm() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var t = crmRead_();
    var diff = crmPost_({ phase: 'diff', rows: t.rows.map(function (r) { return [r.key, r.hash]; }) });
    var need = {};
    (diff.need || []).forEach(function (k) { need[k] = true; });
    var send = t.rows.filter(function (r) { return need[r.key]; });
    for (var i = 0; i < send.length; i += CRM_CHUNK) {
      crmPost_({ phase: 'rows', rows: send.slice(i, i + CRM_CHUNK).map(function (r) { return { key: r.key, hash: r.hash, data: r.data }; }) });
    }
    var done = crmPost_({ phase: 'done', applied: JSON.parse(crmProps_().getProperty('crm_applied') || '[]') });
    crmProps_().setProperty('crm_applied', JSON.stringify(crmWriteBack_(t, done.updates || [])));
  } finally {
    lock.releaseLock();
  }
}

// CRM so'ragan Holat qiymatlarini yozadi. Qator kalit bo'yicha topiladi va yozishdan oldin qayta tekshiriladi:
// shu qatorda hali ham o'sha biznes va katakda kutilgan qiymat bo'lsa (agentlar orada o'zgartirmagan bo'lsa).
var CRM_ALLOWED = { 'Javob berdi': true, "Qo'shildi": true, 'Rad etdi': true };

function crmWriteBack_(t, updates) {
  var applied = [];
  if (!updates.length || t.col['Holat'] === undefined) return applied;
  var byKey = {};
  t.rows.forEach(function (r) { byKey[r.key] = r; });
  var holatCol = t.col['Holat'] + 1;
  var nameCol = t.col['Nomi'] + 1;
  updates.forEach(function (u) {
    var r = byKey[u.key];
    if (!r || !CRM_ALLOWED[u.to]) return;
    var nameNow = String(t.sheet.getRange(r.row, nameCol).getDisplayValue()).trim();
    var cell = t.sheet.getRange(r.row, holatCol);
    if (nameNow !== r.name || String(cell.getDisplayValue()).trim() !== String(u.from || '')) return;
    cell.setValue(u.to);
    applied.push({ key: u.key, to: u.to });
  });
  return applied;
}

/* ---------- Bir martalik sozlash va tekshiruv ---------- */
function setupCrmTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'syncCrm') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('syncCrm').timeBased().everyMinutes(10).create();
  syncCrm();
}

// Qo'lda tekshirish: CRM bilan aloqa bormi (Logger'da natija)
function testCrm() {
  var r = crmPost_({ phase: 'diff', rows: [] });
  Logger.log(JSON.stringify(r));
}
