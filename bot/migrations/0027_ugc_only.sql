-- 500 dan kam obunachili bloger faqat UGC video e'lonlariga so'rov yubora oladi (review.js, services.js).
ALTER TABLE users ADD COLUMN ugc_only INTEGER NOT NULL DEFAULT 0;
-- Tasdiqlangandan keyin yuborilgan statistika rasmi tekshiruvi (faqat xulosa yoziladi).
ALTER TABLE blogger_reviews ADD COLUMN after_approval INTEGER NOT NULL DEFAULT 0;
-- Ro'yxatdan o'tgan bloger bitta ma'lumotini yangilayotganda qaysi savolda turgani ('guruh:qadam').
-- reg_step 'done' bo'lib qoladi: bloger tahrir paytida ham ilovadan foydalanadi.
ALTER TABLE users ADD COLUMN edit_step TEXT;
