-- Instagram havolasi profilniki bo'lmagan (reel, ulashish) kutayotgan blogerlardan to'g'risi bir marta so'raladi
-- (src/rules.js, cron). Egasining roziligi: 2026-12-28. Bloger bo'lmasa (yangi yoki test bazasi) hech narsa qo'shilmaydi.
INSERT OR IGNORE INTO settings (key, value, updated_at)
SELECT 'bad_link_notice', 'go', CAST(strftime('%s', 'now') AS INTEGER)
 WHERE EXISTS (SELECT 1 FROM users WHERE role = 'blogger');
