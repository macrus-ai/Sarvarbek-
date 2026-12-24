-- Avtomatik vazifalar (robotlar, src/robots.js): qaysi qoida qaysi mijozga nima sababdan vazifa qo'ygan.
-- event_key bitta sababni bildiradi (sinov tugash vaqti, ro'yxatdan o'tgan yoki oxirgi aloqa vaqti): shu sabab bilan
-- ikkinchi vazifa qo'yilmaydi, vazifa bajarilgan yoki o'chirilgan bo'lsa ham.
CREATE TABLE robot_runs (
  rule TEXT NOT NULL,
  lead_id INTEGER NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  event_key INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (rule, lead_id, event_key)
);
