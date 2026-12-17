-- Bepul sinov 2026-12-17 dan: 7 kun va 2 ta vazifa (avval 10 kun va 3 ta vazifa). 2 ta vazifa chegarasi kodda (access.js, TRIAL_ADS).
-- Hozir yoki ilgari bepul sinovda bo'lgan bizneslar ham yangi qoidani oladi: muddat sinov boshlangan kundan 7 kun.
-- 7 kuni allaqachon o'tganlarning faol vazifalari yopiladi, "muddat tugadi" xabari yuborilmaydi
-- (access_closed_at va access_warned_at shu payt bilan belgilanadi).
-- Admin qo'lda uzaytirgan muddatlar (10 kundan boshqa) tegilmaydi.
UPDATE campaigns
   SET status = 'closed', updated_at = CAST(strftime('%s', 'now') AS INTEGER)
 WHERE status = 'active'
   AND business_id IN (
     SELECT tg_id FROM users
      WHERE access_plan = 'trial' AND role = 'business' AND moderation = 'approved'
        AND access_from IS NOT NULL
        AND access_until = access_from + 10 * 86400
        AND access_from + 7 * 86400 <= CAST(strftime('%s', 'now') AS INTEGER)
   );

UPDATE users
   SET access_until = access_from + 7 * 86400,
       access_warned_at = CASE WHEN access_from + 7 * 86400 <= CAST(strftime('%s', 'now') AS INTEGER)
                               THEN COALESCE(access_warned_at, CAST(strftime('%s', 'now') AS INTEGER)) ELSE access_warned_at END,
       access_closed_at = CASE WHEN access_from + 7 * 86400 <= CAST(strftime('%s', 'now') AS INTEGER)
                               THEN COALESCE(access_closed_at, CAST(strftime('%s', 'now') AS INTEGER)) ELSE access_closed_at END
 WHERE access_plan = 'trial' AND role = 'business' AND moderation = 'approved'
   AND access_from IS NOT NULL
   AND access_until = access_from + 10 * 86400;
