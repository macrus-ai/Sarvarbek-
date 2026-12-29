-- Nomida katta harf bor akkauntlarni Meta topmagan (igcheck.js kichik harfga o'girmasdi): kutayotganlari jim qayta tekshiriladi
UPDATE blogger_reviews SET queued_at = CAST(strftime('%s', 'now') AS INTEGER), after_approval = 0, locked_until = 0, attempts = 0,
    verdict = NULL, reviewed_at = NULL, quiet = 1
 WHERE reviewed_at IS NOT NULL AND reasons LIKE '%Instagramdan topilmadi%'
   AND user_id IN (SELECT tg_id FROM users WHERE role = 'blogger' AND reg_step = 'done' AND moderation = 'pending'
     AND platform = 'Instagram' AND profile GLOB '*[A-Z]*'
     AND profile NOT LIKE '%/reel%' AND profile NOT LIKE '%/p/%' AND profile NOT LIKE '%/share/%');
