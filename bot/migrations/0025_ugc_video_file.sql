-- UGC video fayli: bloger tayyor videoni havola o'rniga to'g'ridan-to'g'ri bot chatiga yuboradi (src/ugcvideo.js).
-- result_file_id: Telegram file_id (shu botniki; fayl yuklab olinmaydi, biznesga file_id bilan qayta yuboriladi).
-- result_file_kind: 'video' (video sifatida), 'document' (fayl sifatida) yoki 'animation' (ovozsiz video).
ALTER TABLE applications ADD COLUMN result_file_id TEXT;
ALTER TABLE applications ADD COLUMN result_file_kind TEXT;
-- Bloger "Videoni yuborish" tugmasini bosgan so'rov va vaqti: bir kun ichida yuborilgan video shu so'rovga biriktiriladi.
ALTER TABLE users ADD COLUMN ugc_wait_app INTEGER;
ALTER TABLE users ADD COLUMN ugc_wait_at INTEGER;
