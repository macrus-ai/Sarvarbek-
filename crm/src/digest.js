// Monitoring boti orqali guruhga hisobot (Toshkent vaqti):
//   ish kunlari (src/calendar.js) 10:00–16:00, har soat: oxirgi soat va bugun jami (ish vaqti 09:00–16:00);
//   har kuni 19:00: kunlik umumiy hisobot (dam olish kuni faqat ish bo'lgan bo'lsa).
// Soat boshida src/clock.js chaqiradi, u o'tkazib yuborsa, jadval sinxroni (har 10 daqiqa).
// MONITOR_BOT_TOKEN va MONITOR_CHAT_ID bo'lmasa, o'chiq. Bu bot ham faqat sendMessage uchun ishlatiladi, webhook'iga tegilmaydi.
// Xabarda mijozlarning ma'lumoti yo'q, faqat sonlar.

import { isWorkday, loadDaysOff } from './calendar.js';
import { now, startOfDay, ymdOf } from './util.js';
import { report } from './work.js';

const CRM_URL = 'https://miqyos-crm.axborotmarkazi-uz.workers.dev';
const FIRST = 10;
const LAST = 16;
const DAILY = 19;

// Hozir qaysi hisobot vaqti: { hour, daily, end } yoki null
export function slotOf(at, daysOff) {
  const day0 = startOfDay(at);
  const hour = Math.floor((at - day0) / 3600);
  const off = !isWorkday(at, daysOff);
  if (hour >= DAILY) return { hour: DAILY, daily: true, off, end: at };
  if (off || hour < FIRST || hour > LAST) return null;
  return { hour, daily: false, off, end: day0 + hour * 3600 - 1 }; // soat boshigacha bo'lgan ish
}

const worked = (r) => Boolean(r && (r.calls || r.messages || r.lost || r.registered));
const counts = (r) => `qo‘ng‘iroq ${r.calls}, suhbat ${r.talked}, qiziqdi ${r.positive}, rad etdi ${r.lost}${r.messages ? `, yozilgan xabar ${r.messages}` : ''}`;
const NONE = 'CRM’da natija belgilanmagan';

export function digestText(slot, today, lastHour) {
  const date = ymdOf(slot.end).split('-').reverse().join('.');
  const lines = [slot.daily ? `Miqyos CRM: ${date}, kunlik umumiy hisobot` : `Miqyos CRM: ${date}, soat ${slot.hour}:00`];
  for (const r of today.rows) {
    lines.push('', r.name);
    if (!slot.daily) {
      const h = lastHour.rows.find((x) => x.tg_id === r.tg_id);
      lines.push(`Oxirgi soat: ${worked(h) ? counts(h) : NONE}`);
    }
    lines.push(`Bugun jami: ${worked(r) ? counts(r) : NONE}`);
    if (slot.daily && r.registered) lines.push(`Botga qo‘shildi: ${r.registered}`);
    if (slot.daily && r.overdue) lines.push(`Kechikkan vazifa: ${r.overdue}`);
  }
  if (!today.rows.length) lines.push('', `Bugun ${NONE}`);
  if (slot.daily && today.reasons.length) lines.push('', `Rad etish sabablari: ${today.reasons.map((r) => `${r.label} (${r.n})`).join(', ')}`);
  return lines.join('\n').slice(0, 4000);
}

export async function sendDigest(env, at = now()) {
  if (!env.MONITOR_BOT_TOKEN || !env.MONITOR_CHAT_ID) return false;
  const slot = slotOf(at, await loadDaysOff(env.DB));
  if (!slot) return false;
  const id = `${ymdOf(at)}:${slot.hour}`;
  // Vaqtni avval band qilamiz: budilnik va sinxron ustma-ust kelsa ham bitta xabar ketadi
  const claim = await env.DB
    .prepare("INSERT INTO settings (key, value) VALUES ('digest_slot', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value IS NOT excluded.value")
    .bind(id)
    .run();
  if (!claim.meta.changes) return false;
  try {
    const get = (period) => report(env, { role: 'admin' }, new URL(`${CRM_URL}/?period=${period}`), slot.end);
    const today = await get('today');
    const { results } = await env.DB.prepare('SELECT tg_id, role FROM crm_users').all();
    const admins = new Set(results.filter((u) => u.role === 'admin').map((u) => Number(u.tg_id)));
    // Ishlamagan adminni ko'rsatmaymiz, menejer esa ishlamasa ham ko'rinadi
    today.rows = today.rows.filter((r) => !admins.has(r.tg_id) || worked(r));
    if (!today.rows.length && !slot.daily) return false;
    if (slot.daily && slot.off && !today.rows.some(worked)) return false;
    const lastHour = slot.daily ? null : await get('hour');
    const res = await fetch(`https://api.telegram.org/bot${env.MONITOR_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: env.MONITOR_CHAT_ID,
        text: digestText(slot, today, lastHour),
        reply_markup: { inline_keyboard: [[{ text: 'Hisobotni ochish', url: `${CRM_URL}/#/hisobot` }]] }
      })
    });
    if (!res.ok) throw new Error(`telegram HTTP ${res.status}`);
    return true;
  } catch (e) {
    // Keyingi sinxronda qayta uriniladi. Xato matnida token bo'lishi mumkin, faqat turini yozamiz
    await env.DB.prepare("DELETE FROM settings WHERE key = 'digest_slot' AND value = ?1").bind(id).run();
    console.warn('digest failed:', /^telegram HTTP \d+$/.test(e?.message) ? e.message : e?.name);
    return false;
  }
}
