-- Tekshiruvdan o'tmagan (yoki hali tekshirilmagan) statistika skrinshoti biznesga ko'rsatilmaydi.
ALTER TABLE users ADD COLUMN stats_hidden INTEGER NOT NULL DEFAULT 0;
