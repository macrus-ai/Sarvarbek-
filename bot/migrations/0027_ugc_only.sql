-- 500 dan kam obunachili bloger faqat UGC video e'lonlariga so'rov yubora oladi (review.js, services.js).
ALTER TABLE users ADD COLUMN ugc_only INTEGER NOT NULL DEFAULT 0;
-- Tasdiqlangandan keyin yuborilgan statistika rasmi tekshiruvi (faqat xulosa yoziladi).
ALTER TABLE blogger_reviews ADD COLUMN after_approval INTEGER NOT NULL DEFAULT 0;
