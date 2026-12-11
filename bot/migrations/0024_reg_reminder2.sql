-- Chala ro'yxat uchun ikkinchi eslatma (src/reminders.js, "reg2").
--   users.reg_reminded2_at — birinchi eslatmadan 3 kun o'tib ham davom etmaganlarga bir marta,
--                            to'xtagan savolga mos maslahat bilan
ALTER TABLE users ADD COLUMN reg_reminded2_at INTEGER;
