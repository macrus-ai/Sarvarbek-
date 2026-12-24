// Kunlik hisobot: har kuni soat 19:00 dan keyingi birinchi sinxronda (Toshkent vaqti) monitoring boti orqali guruhga.
// MONITOR_BOT_TOKEN va MONITOR_CHAT_ID bo'lmasa, o'chiq. Bu bot ham faqat sendMessage uchun ishlatiladi, webhook'iga tegilmaydi.
// Xabarda mijozlarning ma'lumoti yo'q, faqat sonlar.

import { startOfDay, ymdOf } from './util.js';
import { report } from './work.js';

const HOUR = 19;

export function digestText(rep, day) {
  const lines = [`Miqyos CRM: ${day.split('-').reverse().join('.')} hisoboti`];
  // Ishlamagan adminni ko'rsatmaymiz, menejer esa ishlamasa ham ko'rinadi
  const rows = rep.rows.filter((r) => r.role !== 'admin' || r.calls || r.messages);
  for (const r of rows) {
    lines.push('', r.name);
    if (r.calls || r.messages) {
      lines.push(`Qo‘ng‘iroq: ${r.calls}, suhbat: ${r.talked}, qiziqdi: ${r.positive}, rad etdi: ${r.lost}`);
      if (r.messages) lines.push(`Yozilgan xabar: ${r.messages}`);
    } else lines.push('Bugun CRM’da natija belgilanmagan');
    if (r.registered) lines.push(`Botga qo‘shildi: ${r.registered}`);
    if (r.overdue) lines.push(`Kechikkan vazifa: ${r.overdue}`);
  }
  if (!rows.length) lines.push('', 'Bugun CRM’da natija belgilanmagan');
  if (rep.reasons.length) lines.push('', `Rad etish sabablari: ${rep.reasons.map((r) => `${r.label} (${r.n})`).join(', ')}`);
  return lines.join('\n').slice(0, 4000);
}

export async function sendDigest(env, origin, at) {
  if (!env.MONITOR_BOT_TOKEN || !env.MONITOR_CHAT_ID || at < startOfDay(at) + HOUR * 3600) return false;
  const day = ymdOf(at);
  // Kunni avval band qilamiz: ikki sinxron ustma-ust kelsa ham bitta xabar ketadi
  const claim = await env.DB
    .prepare("INSERT INTO settings (key, value) VALUES ('digest_day', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value IS NOT excluded.value")
    .bind(day)
    .run();
  if (!claim.meta.changes) return false;
  try {
    const rep = await report(env, { role: 'admin' }, new URL(`${origin}/?period=today`), at);
    const { results } = await env.DB.prepare('SELECT tg_id, role FROM crm_users').all();
    const roles = new Map(results.map((u) => [Number(u.tg_id), u.role]));
    for (const r of rep.rows) r.role = roles.get(r.tg_id);
    const res = await fetch(`https://api.telegram.org/bot${env.MONITOR_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: env.MONITOR_CHAT_ID,
        text: digestText(rep, day),
        reply_markup: { inline_keyboard: [[{ text: 'Hisobotni ochish', url: `${origin}/#/hisobot` }]] }
      })
    });
    if (!res.ok) throw new Error(`telegram HTTP ${res.status}`);
    return true;
  } catch (e) {
    // Keyingi sinxronda (10 daqiqadan keyin) qayta uriniladi. Xato matnida token bo'lishi mumkin, faqat turini yozamiz
    await env.DB.prepare("DELETE FROM settings WHERE key = 'digest_day' AND value = ?1").bind(day).run();
    console.warn('digest failed:', /^telegram HTTP \d+$/.test(e?.message) ? e.message : e?.name);
    return false;
  }
}
