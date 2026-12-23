-- Yangi tariflar (2026-12-23 da tasdiqlangan): bitta vazifa ('single'), 1 oy ('paid'), bepul davr 2027-02-01 gacha.
--   users.access_ads — shu davrda joylash mumkin bo'lgan vazifalar soni ('trial' va 'single' uchun);
--                      NULL bo'lsa standart: trial 2, single 1 (src/access.js)
ALTER TABLE users ADD COLUMN access_ads INTEGER;

-- Hozir ochiq bepul sinovlar 31-yanvar oxirigacha uzayadi (2027-02-01 00:00 Toshkent = 2027-01-31 19:00 UTC).
-- Sinovi tugagan bizneslarga tegilmaydi: ularga admin panelda, o'zi rozi bo'lganda ochiladi.
UPDATE users
   SET access_until = CAST(strftime('%s', '2027-01-31 19:00:00') AS INTEGER),
       access_warned_at = NULL
 WHERE role = 'business' AND moderation = 'approved' AND access_plan = 'trial'
   AND access_closed_at IS NULL
   AND access_until > CAST(strftime('%s', 'now') AS INTEGER)
   AND access_until < CAST(strftime('%s', '2027-01-31 19:00:00') AS INTEGER);
