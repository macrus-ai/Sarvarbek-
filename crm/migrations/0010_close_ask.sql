-- Xodim mijozni o'zi yopolmaydi: so'rov yuboradi, admin tasdiqlasa yopiladi. Faqat qo'shiladi, eski ma'lumotga tegilmaydi.
-- ask_at bo'sh emas: so'rov kutmoqda. Sinxron bu ustunlarga tegmaydi: LEAD_COLS va SYNC_UPDATE ga qo'shilmasin.
ALTER TABLE leads ADD COLUMN ask_at INTEGER;
ALTER TABLE leads ADD COLUMN ask_by INTEGER;
ALTER TABLE leads ADD COLUMN ask_code TEXT;
ALTER TABLE leads ADD COLUMN ask_reason TEXT;
CREATE INDEX leads_ask ON leads (ask_at) WHERE ask_at IS NOT NULL;
