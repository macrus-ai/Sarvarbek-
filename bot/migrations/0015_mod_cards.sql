-- Jamoaga yuborilgan profil kartalari (guruhda yoki adminning shaxsiy chatida). Foydalanuvchi qayta ro'yxatdan
-- o'tsa, eski kartalari o'chiriladi; qaror qabul qilinsa, qolgan kartalarining tugmalari olinadi.
--   mode — karta turi: 'new' | 'resubmitted' | 'updated', lang — karta tili
CREATE TABLE mod_cards (
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  mode TEXT NOT NULL,
  lang TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, message_id)
);

CREATE INDEX mod_cards_user ON mod_cards (user_id, created_at);
