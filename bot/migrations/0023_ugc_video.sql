-- UGC video: bloger video tayyorlab beradi, o'z sahifasiga joylamaydi, biznes o'z sahifasida ishlatadi.
-- content_mode: 'post' (bloger o'z sahifasida chiqaradi) yoki 'ugc' (video biznesga topshiriladi).
-- usage_months: UGC video necha oy ishlatilishi (1/3/6/12), post e'londa 0.
-- ads_allowed: UGC videoni pullik reklamada (target) ishlatish mumkinmi (0/1).
ALTER TABLE campaigns ADD COLUMN content_mode TEXT NOT NULL DEFAULT 'post';
ALTER TABLE campaigns ADD COLUMN usage_months INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaigns ADD COLUMN ads_allowed INTEGER NOT NULL DEFAULT 0;
-- video_spec: UGC video talablari (JSON): seconds, orientation, face, lang, subtitles, revisions. Post e'londa bo'sh.
ALTER TABLE campaigns ADD COLUMN video_spec TEXT NOT NULL DEFAULT '';
