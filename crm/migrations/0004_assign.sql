-- Xodimga mijoz yuborish, vazifa izohi va CRM ichidagi eslatma.

-- Vazifa izohi va eslatma: remind_ack_at — xodim eslatmani ko'rgan ("Tushundim"). Muddat ko'chirilsa yana bo'shaydi.
ALTER TABLE tasks ADD COLUMN note TEXT;
ALTER TABLE tasks ADD COLUMN remind_ack_at INTEGER;
-- Eski, muddati allaqachon o'tgan vazifalar birdaniga eslatma bo'lib chiqmasin
UPDATE tasks SET remind_ack_at = due_at WHERE due_at < CAST(strftime('%s', 'now') AS INTEGER);

-- Admin mijozni xodimga qachon yubordi
ALTER TABLE leads ADD COLUMN assigned_at INTEGER;
ALTER TABLE leads ADD COLUMN assigned_by INTEGER;
CREATE INDEX leads_owner ON leads (owner_id, assigned_at);
-- Xodim "yangi mijozlar yuborildi" xabarini qachon ko'rdi
ALTER TABLE crm_users ADD COLUMN assign_seen_at INTEGER NOT NULL DEFAULT 0;
-- Endi xodim faqat o'z mijozini ko'radi. Ochiq vazifasi bor, lekin mas'uli yo'q yoki admin bo'lgan mijoz o'sha xodimga
-- biriktiriladi; mijozi boshqa xodimda bo'lgan vazifa esa mas'ulga o'tadi (aks holda vazifasini ocha olmaydi).
UPDATE leads SET owner_id = (
  SELECT t.assignee_id FROM tasks t JOIN crm_users u ON u.tg_id = t.assignee_id AND u.active = 1 AND u.role = 'manager'
  WHERE t.lead_id = leads.id AND t.done_at IS NULL ORDER BY t.due_at, t.id LIMIT 1
) WHERE (owner_id IS NULL OR owner_id IN (SELECT tg_id FROM crm_users WHERE role = 'admin'))
  AND id IN (SELECT t.lead_id FROM tasks t JOIN crm_users u ON u.tg_id = t.assignee_id AND u.active = 1 AND u.role = 'manager' WHERE t.done_at IS NULL);
UPDATE tasks SET assignee_id = (SELECT owner_id FROM leads WHERE leads.id = tasks.lead_id)
WHERE done_at IS NULL AND assignee_id IN (SELECT tg_id FROM crm_users WHERE role = 'manager')
  AND EXISTS (SELECT 1 FROM leads WHERE leads.id = tasks.lead_id AND leads.owner_id IS NOT NULL AND leads.owner_id != tasks.assignee_id);
