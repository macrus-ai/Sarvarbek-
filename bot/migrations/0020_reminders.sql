-- Avtomatik eslatmalar (src/reminders.js). Har eslatma bir marta yuboriladi.
--   applications.accepted_at          — so'rov qabul qilingan vaqt (e'lon muddati shundan hisoblanadi)
--   applications.pending_reminded_at  — biznesga "so'rov javobsiz" eslatmasi
--   applications.post_reminded_at     — blogerga "natijani yuboring" eslatmasi
--   applications.review_reminded_at   — biznesga "natijani tekshiring" eslatmasi (natija qayta yuborilsa, yana boradi)
--   users.reg_reminded_at             — "ro'yxatdan o'tishni tugating" eslatmasi
ALTER TABLE applications ADD COLUMN accepted_at INTEGER;
ALTER TABLE applications ADD COLUMN pending_reminded_at INTEGER;
ALTER TABLE applications ADD COLUMN post_reminded_at INTEGER;
ALTER TABLE applications ADD COLUMN review_reminded_at INTEGER;
ALTER TABLE users ADD COLUMN reg_reminded_at INTEGER;

-- Avval qabul qilinganlar: oxirgi o'zgarish vaqti — qabul qilingan vaqt
UPDATE applications SET accepted_at = updated_at WHERE status = 'accepted' AND result_status IS NULL;
