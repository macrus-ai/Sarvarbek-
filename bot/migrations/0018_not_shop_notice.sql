-- Hozirgi bizneslarga "Miqyos do'kon emas" xabari bir marta yuboriladi (src/rules.js, cron har daqiqada).
-- Egasining roziligi: 2026-12-06. Biznes bo'lmasa (yangi yoki test bazasi) hech narsa qo'shilmaydi.
INSERT OR IGNORE INTO settings (key, value, updated_at)
SELECT 'not_shop_notice', 'go', CAST(strftime('%s', 'now') AS INTEGER)
 WHERE EXISTS (SELECT 1 FROM users WHERE role = 'business');
