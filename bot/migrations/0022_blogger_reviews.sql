-- Yangi blogerni tekshiruvchi agent navbati va natijasi (src/review.js).
--   queued_at — navbatga qo'yilgan payt (bloger qayta yuborsa yangilanadi), locked_until — hozir tekshirilyapti,
--   verdict — 'ok' | 'doubt' | 'no' (faqat tavsiya: qarorni moderator qabul qiladi)
CREATE TABLE blogger_reviews (
  user_id INTEGER PRIMARY KEY,
  queued_at INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  verdict TEXT,
  reviewed_at INTEGER
);

CREATE INDEX blogger_reviews_queue ON blogger_reviews (reviewed_at, queued_at);
