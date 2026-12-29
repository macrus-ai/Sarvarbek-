-- Username'i bor, lekin Meta topa olmagan kutayotgan Instagram blogerlaridan nomini va Professional akkauntini
-- tekshirish bir marta so'raladi (src/rules.js, cron). Egasining roziligi: 2026-12-29.
INSERT OR IGNORE INTO settings (key, value, updated_at)
SELECT 'not_found_notice', 'go', CAST(strftime('%s', 'now') AS INTEGER)
 WHERE EXISTS (SELECT 1 FROM users WHERE role = 'blogger');
