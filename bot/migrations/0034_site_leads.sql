-- Saytdagi "Reklama arizasi" formasi (miqyos.uz/biznes.html#ariza): biznes egasi ariza qoldiradi,
-- bot uni bizneslar guruhiga yuboradi, jamoa qo'ng'iroq qiladi. Ariza avval shu yerga yoziladi:
-- Telegram xabari ketmasa ham yo'qolmaydi. ip_hash — bir manzildan ko'p ariza kelmasligi uchun (IP o'zi saqlanmaydi).
CREATE TABLE site_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  business TEXT NOT NULL,
  product TEXT NOT NULL,
  deal TEXT NOT NULL,
  telegram TEXT,
  city TEXT,
  comment TEXT,
  lang TEXT NOT NULL DEFAULT 'uz',
  ip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted')),
  contacted_by TEXT,
  chat_id INTEGER,
  message_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX site_leads_ip_created ON site_leads (ip_hash, created_at);
CREATE INDEX site_leads_phone_created ON site_leads (phone, created_at);
