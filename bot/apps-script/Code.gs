/**
 * Ovoza kunlik agent jadvali <-> Telegram (@miqyosbot)
 *
 * Bu fayl jadvalga bog'langan Apps Script loyihasidagi Code.gs ning nusxasi (Extensions > Apps Script).
 * O'zgartirsangiz, Apps Script'ga ham qo'ying va Deploy > Manage deployments > New version qiling.
 *
 * 1) Agentlar Blogerlar / Brendlar varag'iga qator qo'shsa -> egasiga Telegram xabar (checkNewRows, har 5 daqiqada).
 * 2) Botda yangi bloger/biznes ro'yxatdan o'tsa -> Worker (bot/src/sheets.js) shu web app'ga yuboradi,
 *    qator "Yangi" holatida qo'shiladi va egasiga xabar boradi (doPost).
 *
 * Script properties: BOT_TOKEN (asosiy bot @miqyosbot tokeni, Worker'dagi bilan bir xil), OWNER_CHAT_ID.
 * DIQQAT: bu skript botning webhook'ini o'zgartirmasligi kerak (setWebhook). Webhook Worker'ga qaraydi.
 */

var SHEETS = {
  'Blogerlar': { lines: ['Nomi (@handle)', 'Platforma', 'Soha', 'Shahar', 'Obunachilar', 'Engagement', 'Havola', 'Nega Miqyos\'ga mos', 'Ochiq aloqa', 'Manba'] },
  'Brendlar':  { lines: ['Nomi', 'Soha', 'Viloyat', 'Havola', 'Blogerlarga nima bera oladi', 'Aloqa', 'Manba'] }
};
// Bir ustunning eski va yangi nomlari: jadvalda qaysi biri bo'lsa, ikkinchisidagi qiymat ham shunga yoziladi.
var ALIASES = { 'Viloyat': 'Shahar', 'Shahar': 'Viloyat', 'Nega Miqyos\'ga mos': 'Nega Ovoza\'ga mos' };
var MAIN_WEBHOOK = 'https://ovoza-bot.axborotmarkazi-uz.workers.dev/telegram/webhook';

function props_() { return PropertiesService.getScriptProperties(); }
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

/* ---------- Telegram ---------- */
function tg_(method, payload) {
  var url = 'https://api.telegram.org/bot' + props_().getProperty('BOT_TOKEN') + '/' + method;
  return UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify(payload), muteHttpExceptions: true
  });
}
function notifyOwner_(text) {
  var id = props_().getProperty('OWNER_CHAT_ID');
  if (id) tg_('sendMessage', { chat_id: id, text: text, disable_web_page_preview: true });
}
function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (x) { return ('0' + (x & 0xff).toString(16)).slice(-2); }).join('');
}

/* ---------- Jadval -> Telegram (vaqt triggeri) ---------- */
function checkNewRows() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    Object.keys(SHEETS).forEach(function (name) {
      var sh = ss_().getSheetByName(name);
      if (!sh) return;
      var key = 'last_' + name;
      var last = sh.getLastRow();
      var seen = props_().getProperty(key);
      if (seen === null) { props_().setProperty(key, String(last)); return; } // birinchi ishga tushishda eski qatorlarni yubormaymiz
      seen = Number(seen);
      if (last <= seen) return;
      var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
      var rows = sh.getRange(seen + 1, 1, last - seen, headers.length).getValues();
      rows.slice(0, 15).forEach(function (r) {
        var o = {}; headers.forEach(function (h, i) { o[h] = r[i]; });
        if (!o[SHEETS[name].lines[0]]) return;
        if (String(o['Manba'] || '').indexOf('Telegram bot') === 0) return; // botdan kelganini doPost allaqachon yuborgan
        notifyOwner_(format_(name, o));
      });
      if (rows.length > 15) notifyOwner_('Yana ' + (rows.length - 15) + ' ta yangi qator qo\'shildi (' + name + ').');
      props_().setProperty(key, String(last));
    });
  } finally { lock.releaseLock(); }
}

function value_(o, h) {
  if (o[h] !== undefined && o[h] !== '') return o[h];
  var alt = ALIASES[h];
  return alt && o[alt] !== undefined ? o[alt] : '';
}

function format_(sheetName, o) {
  var title = sheetName === 'Blogerlar' ? '🆕 Yangi bloger' : '🆕 Yangi biznes';
  var out = [title];
  SHEETS[sheetName].lines.forEach(function (h) {
    var v = value_(o, h);
    if (v) out.push(h + ': ' + v);
  });
  return out.join('\n');
}

/* ---------- Bot (Worker) -> Jadval ---------- */
// Worker { key, sheet, row } yuboradi. Kalit: sha256("ovoza-sheets:" + BOT_TOKEN) ning boshidagi 48 belgisi
// (bot/src/sheets.js dagi sheetsKey bilan bir xil).
function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var key = sha256Hex_('ovoza-sheets:' + props_().getProperty('BOT_TOKEN')).slice(0, 48);
    if (!body || body.key !== key || !SHEETS[body.sheet]) return ContentService.createTextOutput('no');
    var row = body.row || {};
    var res = appendRow_(body.sheet, row);
    var tail = !res.existing
      ? '📋 Jadvalga "Yangi" holatida yozildi'
      : res.wasBot
        ? '🔁 Qayta ro\'yxatdan o\'tdi: jadvaldagi ' + res.existing + '-qator yangilandi (yangi qator qo\'shilmadi)'
        : '✅ Biz yozgan odam botga qo\'shildi: ' + res.existing + '-qator "Qo\'shildi" holatiga o\'tdi (yangi qator qo\'shilmadi)';
    notifyOwner_(format_(body.sheet, row) + '\n\n' + tail);
  } catch (err) {
    notifyOwner_('Jadvalga yozishda xato: ' + err);
  }
  return ContentService.createTextOutput('ok');
}

// Havola yoki matndan akkaunt nomi: "Ali (@ali_uz)", "https://instagram.com/ali_uz/" -> "ali_uz"
function handleKey_(text) {
  var s = String(text || '').toLowerCase();
  var m = s.match(/(?:instagram\.com|tiktok\.com|t\.me|youtube\.com)\/@?([a-z0-9_.]{2,})/) || s.match(/@([a-z0-9_.]{2,})/);
  return m ? m[1].replace(/\.+$/, '') : '';
}

// Bot yuborgan odam jadvalda allaqachon bormi: avval Telegram ID (Izoh ustunida), keyin akkaunt nomi
// (Blogerlar: "Nomi (@handle)" yoki Havola; Brendlar: Telegram @username, Telegram yoki Aloqa ustunida).
// Topilsa varaqdagi qator raqami, topilmasa 0. Eng oxirgi mos qator olinadi.
function findExisting_(sheetName, headers, values, data) {
  var col = function (h) { return headers.indexOf(h); };
  var idm = String(data['Izoh'] || '').match(/Telegram ID:\s*(\d+)/);
  var izoh = col('Izoh');
  if (idm && izoh >= 0) {
    var re = new RegExp('Telegram ID:\\s*' + idm[1] + '(?!\\d)');
    for (var i = values.length - 1; i >= 1; i--) if (re.test(String(values[i][izoh]))) return i + 1;
  }
  var keys, cols;
  if (sheetName === 'Blogerlar') {
    keys = [handleKey_(data['Nomi (@handle)']), handleKey_(data['Havola'])];
    cols = [col('Nomi (@handle)'), col('Havola')];
  } else {
    var tg = String(data['Aloqa'] || '').match(/@([A-Za-z0-9_]{4,})/);
    keys = [tg ? tg[1].toLowerCase() : ''];
    cols = [col('Telegram'), col('Aloqa')];
  }
  keys = keys.filter(function (k) { return k; });
  cols = cols.filter(function (c) { return c >= 0; });
  if (!keys.length) return 0;
  for (var r = values.length - 1; r >= 1; r--) {
    for (var c = 0; c < cols.length; c++) {
      var cell = String(values[r][cols[c]] || '');
      var hits = sheetName === 'Blogerlar'
        ? [handleKey_(cell)]
        : (cell.toLowerCase().match(/(?:t\.me\/|@)[a-z0-9_]{4,}/g) || []).map(function (x) { return x.replace(/^t\.me\/|^@/, ''); });
      for (var h = 0; h < hits.length; h++) if (hits[h] && keys.indexOf(hits[h]) >= 0) return r + 1;
    }
  }
  return 0;
}

// Jadvaldan o'qilgan qiymatni qayta yozishda "=", "+", "-", "@" bilan boshlangan matn formula bo'lib qolmasin
function asText_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  return /^[=+\-@]/.test(String(v)) ? "'" + v : v;
}

// Yangi qator qo'shadi. Odam jadvalda allaqachon bo'lsa, yangi qator qo'shmaydi, o'sha qatorni yangilaydi:
// - agentlar topgan qator (biz yozgan bloger yoki biznes botga keldi): Holat "Qo'shildi", Manba ga "; Telegram bot",
//   faqat bo'sh kataklar botdagi ma'lumot bilan to'ladi, Izoh ga sana va Telegram ID qo'shiladi;
// - botdan kelgan qator (qayta ro'yxatdan o'tish): ma'lumot yangilanadi, Sana va Holat o'zgarmaydi.
function appendRow_(sheetName, data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ss_().getSheetByName(sheetName);
    var values = sh.getDataRange().getValues();
    var headers = values[0];
    var today = Utilities.formatDate(new Date(), 'Asia/Tashkent', 'yyyy-MM-dd');
    var found = findExisting_(sheetName, headers, values, data);
    if (!found) {
      var row = headers.map(function (h) {
        if (h === 'Sana') return today;
        if (h === 'Holat') return 'Yangi';
        if (h === 'Manba') return data['Manba'] || 'Telegram bot';
        return value_(data, h);
      });
      sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
      return { existing: 0 };
    }
    var old = values[found - 1];
    var manbaCol = headers.indexOf('Manba');
    var wasBot = manbaCol >= 0 && String(old[manbaCol]).indexOf('Telegram bot') >= 0;
    var out = headers.map(function (h, i) {
      var keep = asText_(old[i]);
      if (h === 'Sana') return keep;
      if (h === 'Holat') return wasBot ? keep : 'Qo\'shildi';
      if (h === 'Manba') return wasBot ? keep : (keep ? keep + '; ' : '') + 'Telegram bot';
      if (h === 'Izoh') {
        var note = (wasBot ? 'Qayta ro\'yxatdan o\'tdi ' : 'Botga qo\'shildi ') + today;
        if (!wasBot && data['Izoh']) note += ', ' + data['Izoh'];
        return (keep ? keep + ' | ' : '') + note;
      }
      var v = value_(data, h);
      if (v === '' || v === undefined) return keep;
      return wasBot || keep === '' ? v : keep; // agentlar yozgan ma'lumot ustidan yozilmaydi
    });
    sh.getRange(found, 1, 1, out.length).setValues([out]);
    return { existing: found, wasBot: wasBot };
  } finally { lock.releaseLock(); }
}

/* ---------- Bir martalik sozlash va tekshiruv ---------- */
function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'checkNewRows') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkNewRows').timeBased().everyMinutes(5).create();
}
function testOwner() { notifyOwner_('Ovoza bot ulandi ✅'); }

// Webhook qaerga qarashini ko'rsatadi (Worker'ga qarashi kerak)
function webhookInfo() {
  var r = JSON.parse(tg_('getWebhookInfo', {}).getContentText()).result;
  Logger.log(JSON.stringify({ url: String(r.url || '').split('?')[0], pending: r.pending_update_count, last_error: r.last_error_message || '' }));
}
// Favqulodda: webhook kimdir tomonidan o'zgartirilgan bo'lsa, uni Worker'ga qaytaradi
// (secret_token Worker'dagi webhookSecret bilan bir xil).
function restoreMainBot() {
  var secret = sha256Hex_('ovoza-webhook:' + props_().getProperty('BOT_TOKEN')).slice(0, 48);
  var res = tg_('setWebhook', { url: MAIN_WEBHOOK, secret_token: secret, allowed_updates: ['message', 'callback_query'] });
  Logger.log(res.getContentText());
}
