-- 2026-12-29 xabaridan keyin qayta tekshirtirgan, lekin yana topilmagan va javob olmaganlar: qayta tekshiriladi, topilmasa
-- endi javob boradi (review.js). 1798528080 — xabar joylangan vaqt
UPDATE blogger_reviews SET queued_at = CAST(strftime('%s', 'now') AS INTEGER), locked_until = 0, attempts = 0,
    verdict = NULL, reviewed_at = NULL
 WHERE reviewed_at IS NOT NULL AND quiet = 0 AND queued_at >= 1798528080 AND reasons LIKE '%Instagramdan topilmadi%'
   AND user_id IN (SELECT tg_id FROM users WHERE role = 'blogger' AND moderation = 'pending' AND platform = 'Instagram'
     AND registered_at < 1798528080);
