-- Sinovi tugagan bizneslarga 2 ta bepul vazifa taklifi bir marta yuboriladi (src/rules.js, cron), 2026-12-24 10:00 dan.
-- Egasining roziligi: 2026-12-24. Biznes bo'lmasa (yangi yoki test bazasi) hech narsa qo'shilmaydi.
INSERT OR IGNORE INTO settings (key, value, updated_at)
SELECT 'free_offer_notice', 'go', CAST(strftime('%s', 'now') AS INTEGER)
 WHERE EXISTS (SELECT 1 FROM users WHERE role = 'business');
