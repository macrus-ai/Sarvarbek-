-- Operator shartlari: kunlik avto-taqsimlash va haq hisobi (src/operator.js). Faqat qo'shiladi, eski ma'lumotga tegilmaydi.

-- Qator bo'lmasa, xodimda avto-taqsimlash ham, haq hisobi ham yo'q. Sanalar YYYY-MM-DD, Toshkent, oxirgi kun ham kiradi.
CREATE TABLE operators (
  tg_id INTEGER PRIMARY KEY,
  auto_leads INTEGER NOT NULL DEFAULT 0, -- tegilmagan mijozlar har ish kuni shu songacha to'ldiriladi (0: o'chiq)
  starts TEXT NOT NULL,
  ends TEXT,
  bonus INTEGER NOT NULL DEFAULT 0,      -- har bir faol biznes uchun, so'm
  pay_until TEXT,                        -- birinchi to'lov shu kungacha bo'lsa, foiz beriladi
  last_day TEXT,                         -- bugun taqsimlanganmi (kun avval band qilinadi)
  last_at INTEGER,
  last_count INTEGER
);

-- Haq asoslari bir marta yozib qo'yiladi: botda biznes o'chsa, ta'rif almashsa yoki mijoz boshqaga o'tsa ham yo'qolmaydi.
--   active: birinchi vazifasi tasdiqlangan biznes (hammasi yoziladi). user_id — tasdiqdan oldin gaplashgan yoki yozgan operator,
--           contact_at — o'sha aloqa. Ikkalasi bo'sh: operator hissasi yo'q
--   paid:   birinchi pullik ta'rif (hamma biznesniki yoziladi: keyingi to'lov "birinchi" deb olinmasin).
--           Botda summa saqlanmaydi: hint — ta'rif bo'yicha taxmin, amount — admin tasdiqlagan summa (0: to'lov emas)
CREATE TABLE pay_log (
  bot_tg_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('active', 'paid')),
  user_id INTEGER,
  name TEXT,
  at INTEGER NOT NULL,
  contact_at INTEGER,
  hint INTEGER,
  amount INTEGER,
  PRIMARY KEY (bot_tg_id, kind)
);
CREATE INDEX pay_log_user ON pay_log (user_id, kind);
