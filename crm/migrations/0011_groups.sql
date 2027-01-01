-- Soha va viloyat guruhlari (src/groups.js). Lidlarda hosila ustun: "search" kabi CRM o'zi hisoblaydi, eski lidlar sinxronda bo'lib-bo'lib to'ldiriladi.
-- Operatorda: sovuq bazadan avval qaysi soha va viloyat berilsin (bo'sh: farqi yo'q). Faqat qo'shiladi, eski ma'lumotga tegilmaydi.
ALTER TABLE leads ADD COLUMN sector TEXT;
ALTER TABLE leads ADD COLUMN area TEXT;
CREATE INDEX leads_sector ON leads (sector, area);
ALTER TABLE operators ADD COLUMN sector TEXT;
ALTER TABLE operators ADD COLUMN area TEXT;
