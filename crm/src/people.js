// Aloqa shaxslari: biznesda kim bilan gaplashiladi va qarorni kim beradi.
// Mijozga ruxsat (getLead) api.js da tekshiriladi, bu yerga tekshirilgan mijoz id'si keladi.

import { fmtPhone, keysOfManual } from './keys.js';
import { activityStmt } from './leads.js';
import { bad, clean, normSearch } from './util.js';

const MAX_PEOPLE = 20;

export async function listPeople(db, leadId) {
  const { results } = await db.prepare('SELECT id, name, role, phone, decides FROM lead_people WHERE lead_id = ?1 ORDER BY decides DESC, id').bind(leadId).all();
  return results.map((p) => ({ ...p, id: Number(p.id), decides: Boolean(p.decides), phone_label: p.phone ? fmtPhone(p.phone) : null }));
}

export function parsePerson(body) {
  const name = clean(body.name, 100);
  if (!name) throw bad('Ismini yozing');
  const raw = clean(body.phone, 100);
  const phones = [...new Set(keysOfManual({ phone: raw }).map((k) => k.value))];
  if (raw && phones.length !== 1) throw bad('Bitta telefon raqamini +998 90 123 45 67 ko‘rinishida yozing');
  return { name, role: clean(body.role, 100) || null, phone: phones[0] || null, decides: body.decides ? 1 : 0 };
}

const title = (p) => [p.name, p.role, p.decides ? 'qarorni u beradi' : null].filter(Boolean).join(', ');

export async function savePerson(db, leadId, old, p, user, at) {
  const search = normSearch([p.name, p.role].filter(Boolean).join(' '));
  if (!old && Number(await db.prepare('SELECT COUNT(*) AS n FROM lead_people WHERE lead_id = ?1').bind(leadId).first('n')) >= MAX_PEOPLE) throw bad(`Bitta mijozga ko‘pi bilan ${MAX_PEOPLE} ta odam`);
  await db.batch([
    old
      ? db.prepare('UPDATE lead_people SET name = ?1, role = ?2, phone = ?3, decides = ?4, search = ?5 WHERE id = ?6').bind(p.name, p.role, p.phone, p.decides, search, old.id)
      : db.prepare('INSERT INTO lead_people (lead_id, name, role, phone, decides, search, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(leadId, p.name, p.role, p.phone, p.decides, search, at),
    activityStmt(db, leadId, 'system', `Aloqa shaxsi ${old ? 'o‘zgartirildi' : 'qo‘shildi'}: ${title(p)}`, at, user.tg_id)
  ]);
}

export async function deletePerson(db, p, user, at) {
  await db.batch([
    db.prepare('DELETE FROM lead_people WHERE id = ?1').bind(p.id),
    activityStmt(db, Number(p.lead_id), 'system', `Aloqa shaxsi olib tashlandi: ${title(p)}`, at, user.tg_id)
  ]);
}
