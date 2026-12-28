-- Moderatsiyada kutayotgan blogerlarning eski kartalariga "UGC uchun" tugmasini qo'shish (src/geofix.js).
-- Cron 'go' ni ko'rib, oz-ozdan yangilaydi va 'done' qo'yadi.
INSERT OR IGNORE INTO settings (key, value, updated_at)
VALUES ('ugc_buttons_fix', 'go', CAST(strftime('%s', 'now') AS INTEGER));
