-- Bloger biznes ustidan shikoyati (qabul qilingan so'rov bo'yicha bitta marta, src/results.js)
ALTER TABLE applications ADD COLUMN complaint_reason TEXT;
ALTER TABLE applications ADD COLUMN complaint_note TEXT;
ALTER TABLE applications ADD COLUMN complaint_at INTEGER;
