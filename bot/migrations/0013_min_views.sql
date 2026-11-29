-- E'lon talabi: blogerning kamida o'rtacha ko'rishlari (0 — talab yo'q).
-- Tekshiruv services.js dagi viewsOk: Instagram — reels, Telegram — post, YouTube — video ko'rishlari.
ALTER TABLE campaigns ADD COLUMN min_views INTEGER NOT NULL DEFAULT 0;
