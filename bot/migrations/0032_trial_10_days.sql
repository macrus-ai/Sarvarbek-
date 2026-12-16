-- Bepul sinov 2026-12-17 dan: 10 kun va 3 ta e'lon (0031 dagi 30 kun qisqartirildi, e'lonlar soni 3 ta qoladi).
-- 0031 uzaytirgan sinovlar (aynan 30 kun) yana sinov boshlangan kundan 10 kunga qaytariladi.
-- 10 kuni allaqachon o'tganlar 0031 dan oldingidek yopiq holatga qaytadi: faol e'lonlari yopiladi,
-- "muddat tugadi" xabari qayta yuborilmaydi (access_closed_at va access_warned_at shu payt bilan belgilanadi).
-- Admin qo'lda uzaytirgan muddatlar (30 kundan boshqa) tegilmaydi.
UPDATE campaigns
   SET status = 'closed', updated_at = CAST(strftime('%s', 'now') AS INTEGER)
 WHERE status = 'active'
   AND business_id IN (
     SELECT tg_id FROM users
      WHERE access_plan = 'trial' AND role = 'business' AND moderation = 'approved'
        AND access_from IS NOT NULL
        AND access_until = access_from + 30 * 86400
        AND access_from + 10 * 86400 <= CAST(strftime('%s', 'now') AS INTEGER)
   );

UPDATE users
   SET access_until = access_from + 10 * 86400,
       access_warned_at = CASE WHEN access_from + 10 * 86400 <= CAST(strftime('%s', 'now') AS INTEGER)
                               THEN COALESCE(access_warned_at, CAST(strftime('%s', 'now') AS INTEGER)) ELSE access_warned_at END,
       access_closed_at = CASE WHEN access_from + 10 * 86400 <= CAST(strftime('%s', 'now') AS INTEGER)
                               THEN COALESCE(access_closed_at, CAST(strftime('%s', 'now') AS INTEGER)) ELSE access_closed_at END
 WHERE access_plan = 'trial' AND role = 'business' AND moderation = 'approved'
   AND access_from IS NOT NULL
   AND access_until = access_from + 30 * 86400;
