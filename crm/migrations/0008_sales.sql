-- Kunlik reja, kutilayotgan summa, aloqa shaxslari va dublikatlarni birlashtirish. Faqat qo'shiladi, eski ma'lumotga tegilmaydi.

-- Xodimning kunlik qo'ng'iroq rejasi (bo'sh: reja yo'q)
ALTER TABLE crm_users ADD COLUMN daily_plan INTEGER;

-- Kutilayotgan to'lov (so'm) va sanasi (YYYY-MM-DD, Toshkent). paid_base: summa yozilgan paytda botdagi pullik ta'rif
-- qachongacha edi (pullik bo'lmasa 0). Ta'rif shundan uzaysa, to'langan hisoblanadi (src/sales.js isSettled). Sinxron bu ustunlarga tegmaydi: LEAD_COLS va SYNC_UPDATE ga qo'shilmasin.
ALTER TABLE leads ADD COLUMN amount INTEGER;
ALTER TABLE leads ADD COLUMN pay_date TEXT;
ALTER TABLE leads ADD COLUMN paid_base INTEGER;

-- Biznesdagi odamlar: kim bilan gaplashiladi va qarorni kim beradi
CREATE TABLE lead_people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT,
  phone TEXT,                         -- 998XXXXXXXXX
  decides INTEGER NOT NULL DEFAULT 0,
  search TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX lead_people_lead ON lead_people (lead_id);

-- Birlashtirilgan (o'chgan) kartalar nusxasi. dropped_id qayta ishlatilmaydi (src/leads.js).
CREATE TABLE lead_merges (
  dropped_id INTEGER PRIMARY KEY,
  kept_id INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  user_id INTEGER,
  created_at INTEGER NOT NULL
);
