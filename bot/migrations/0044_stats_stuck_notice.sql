-- Statistika rasmida to'xtab qolgan (ro'yxati tugamagan) blogerlarga bir martalik xabar (src/rules.js, cron).
-- Egasining roziligi: 2026-12-30.
INSERT OR IGNORE INTO settings (key, value, updated_at)
SELECT 'stats_stuck_notice', 'go', CAST(strftime('%s', 'now') AS INTEGER)
 WHERE EXISTS (SELECT 1 FROM users WHERE role = 'blogger');
