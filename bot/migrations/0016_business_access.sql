-- Biznesning platformadan foydalanish muddati (src/access.js).
--   users.access_plan      — 'trial' (bepul sinov: 10 kun va 2 ta e'lon) | 'paid' (pullik ta'rif)
--   users.access_from      — boshlangan vaqt (unix soniya)
--   users.access_until     — tugash vaqti: shu paytdan boshlab e'lon joylab bo'lmaydi, cron faol e'lonlarni yopadi
--   users.access_note      — admin izohi (ta'rif nomi, summa va h.k.)
--   users.access_set_by    — pullik ta'rifni ochgan admin
--   users.access_warned_at — "ertaga tugaydi" eslatmasi yuborilgan vaqt
--   users.access_closed_at — muddat tugab, cron dostupni yopgan vaqt
ALTER TABLE users ADD COLUMN access_plan TEXT;
ALTER TABLE users ADD COLUMN access_from INTEGER;
ALTER TABLE users ADD COLUMN access_until INTEGER;
ALTER TABLE users ADD COLUMN access_note TEXT;
ALTER TABLE users ADD COLUMN access_set_by INTEGER;
ALTER TABLE users ADD COLUMN access_warned_at INTEGER;
ALTER TABLE users ADD COLUMN access_closed_at INTEGER;

-- Hozir platformada turgan bizneslar uchun bepul sinov shu kundan boshlanadi (10 kun)
UPDATE users
   SET access_plan = 'trial',
       access_from = CAST(strftime('%s', 'now') AS INTEGER),
       access_until = CAST(strftime('%s', 'now') AS INTEGER) + 10 * 86400
 WHERE role = 'business' AND moderation = 'approved';

CREATE INDEX users_access_until ON users (access_until) WHERE access_until IS NOT NULL;
