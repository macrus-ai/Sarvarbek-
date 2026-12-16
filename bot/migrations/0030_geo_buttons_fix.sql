-- Eski kartalardagi «Hududlar skrinshoti» havola tugmasini bot ichida rasm yuboradigan tugmaga almashtirish
-- (src/geofix.js). Cron 'go' ni ko'rib, bir necha daqiqada hammasini yangilaydi va 'done' qo'yadi.
INSERT OR IGNORE INTO settings (key, value, updated_at)
VALUES ('geo_buttons_fix', 'go', CAST(strftime('%s', 'now') AS INTEGER));
