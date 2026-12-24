-- CRM yopiq bo'lganda ham eslatma: brauzer push obunalari (har qurilma alohida, sessiyaga bog'langan)
CREATE TABLE push_subs (
  endpoint TEXT PRIMARY KEY,
  tg_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL,   -- sessiya yopilsa (chiqish, parol almashtirish, xodimni chiqarish) shu qurilmaga yuborilmaydi
  created_at INTEGER NOT NULL,
  test_at INTEGER
);
CREATE INDEX push_subs_user ON push_subs (tg_id);
-- "due_at:assignee_id": vazifa vaqti yoki mas'uli o'zgarsa, qayta yuboriladi
ALTER TABLE tasks ADD COLUMN pushed_for TEXT;
ALTER TABLE tasks ADD COLUMN pushed_at INTEGER;
