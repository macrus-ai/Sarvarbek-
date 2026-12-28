-- Tekshiruvchi agent xulosasining sabablari (JSON, faqat shubha va rad) va "jim" qayta tekshirish belgisi:
-- quiet = 1 bo'lsa, qarori o'zgarmagan ariza bo'yicha guruhga va blogerga takroriy xabar bormaydi (src/review.js)
ALTER TABLE blogger_reviews ADD COLUMN reasons TEXT;
ALTER TABLE blogger_reviews ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;
