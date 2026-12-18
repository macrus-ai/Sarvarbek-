-- Login va parol bilan kirish. Telegram orqali bir martalik havola qoladi: birinchi marta va parol unutilganda.
-- pass_hash: "pbkdf2$<iteratsiya>$<salt hex>$<xesh hex>" (PBKDF2-SHA256). Parolning o'zi hech qayerda saqlanmaydi.
ALTER TABLE crm_users ADD COLUMN login TEXT;
ALTER TABLE crm_users ADD COLUMN pass_hash TEXT;
ALTER TABLE crm_users ADD COLUMN pass_set_at INTEGER;
CREATE UNIQUE INDEX crm_users_login ON crm_users (login);

-- Parolni topishga urinishdan himoya: bitta login uchun 5 ta xato -> 15 daqiqa qulf.
-- Mavjud bo'lmagan login ham sanaladi (javob bir xil bo'lsin).
CREATE TABLE login_fails (
  login TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  first_at INTEGER NOT NULL,
  locked_until INTEGER
);
