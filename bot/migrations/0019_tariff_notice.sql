-- Bepul sinovi 16-dekabrda tugaydigan bizneslarga tarif haqida xabar bir marta yuboriladi (src/rules.js, cron).
-- Egasining roziligi: 2026-12-08. Biznes bo'lmasa (yangi yoki test bazasi) hech narsa qo'shilmaydi.
INSERT OR IGNORE INTO settings (key, value, updated_at)
SELECT 'tariff_notice', 'go', CAST(strftime('%s', 'now') AS INTEGER)
 WHERE EXISTS (SELECT 1 FROM users WHERE role = 'business');
