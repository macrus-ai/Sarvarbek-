-- Miqyos CRM: bizneslar bilan savdo ishini yuritish.
-- Bu baza faqat CRM'niki (miqyos-crm-db). Bot bazasi (ovoza-db) alohida va CRM uni faqat o'qiydi (src/botdb.js).

-- CRM foydalanuvchilari (5 tagacha). ADMIN_IDS dagilar birinchi kirishda o'zi admin bo'lib qo'shiladi.
CREATE TABLE crm_users (
  tg_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- Kirish: bir martalik havola (kind = 'login', 10 daqiqa) va sessiya (kind = 'session', 30 kun).
-- Tokenning o'zi emas, SHA-256 xeshi saqlanadi.
CREATE TABLE auth_tokens (
  token_hash TEXT PRIMARY KEY,
  tg_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX auth_tokens_user ON auth_tokens (tg_id, kind);

-- Lid = bitta biznes. Jadvaldan, botdan, Instagram reklamadan yoki qo'lda keladi.
-- in_pipeline = 0: sovuq baza (faqat ro'yxatda). 1: voronkada (javob bergan yoki o'zi kelgan).
-- stage: qo'lda suriladigan bosqich (new, contact, talks, lost). Bot bilan bog'langan lidning keyingi bosqichlari
-- (ro'yxatdan o'tdi, vazifa joyladi, sinov tugayapti, to'ladi) bot bazasidan hisoblanadi, bu yerda saqlanmaydi.
CREATE TABLE leads (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,
  region TEXT,
  address TEXT,
  link TEXT,
  offer TEXT,
  contact TEXT,
  phones TEXT,
  instagram TEXT,
  telegram TEXT,
  source TEXT NOT NULL,
  source_note TEXT,
  sheet_key TEXT,
  sheet_status TEXT,
  sheet_date TEXT,
  sheet_note TEXT,
  sheet_last_contact TEXT,
  wb_status TEXT,
  wb_at INTEGER,
  bot_tg_id INTEGER UNIQUE,
  in_pipeline INTEGER NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'contact', 'talks', 'lost')),
  lost_reason TEXT,
  owner_id INTEGER,
  dup_of INTEGER,
  dup_dismissed INTEGER NOT NULL DEFAULT 0, -- "Bu boshqa biznes" bosilgan: sinxron belgini qayta qo'ymaydi
  search TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX leads_pipeline ON leads (in_pipeline, updated_at);
CREATE INDEX leads_created ON leads (created_at);

-- Dublikatni aniqlash kalitlari: phone (998XXXXXXXXX), ig (instagram nomi), tg (telegram username), tgid, email.
-- Bitta kalit faqat bitta lidga tegishli.
CREATE TABLE contact_keys (
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  lead_id INTEGER NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  PRIMARY KEY (kind, value)
);
CREATE INDEX contact_keys_lead ON contact_keys (lead_id);

-- Jadvaldagi har bir qator (kalit = Sana + Nomi + Havola xeshi) qaysi lidga tegishli va oxirgi ko'rgan holati.
CREATE TABLE sheet_rows (
  row_key TEXT PRIMARY KEY,
  lead_id INTEGER NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  status TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX sheet_rows_lead ON sheet_rows (lead_id);

-- Tarix: izoh, bosqich o'zgarishi, vazifa bajarildi, jadval va bot hodisalari.
CREATE TABLE activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  user_id INTEGER,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX activities_lead ON activities (lead_id, created_at);

-- Vazifalar (qo'ng'iroq qilish, uchrashuv va h.k.), muddat bilan.
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  assignee_id INTEGER,
  done_at INTEGER,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX tasks_open ON tasks (done_at, due_at);
CREATE INDEX tasks_lead ON tasks (lead_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
