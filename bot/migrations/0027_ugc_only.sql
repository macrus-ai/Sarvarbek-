-- 500 dan kam obunachili bloger faqat UGC video e'lonlariga so'rov yubora oladi (review.js, services.js).
ALTER TABLE users ADD COLUMN ugc_only INTEGER NOT NULL DEFAULT 0;
