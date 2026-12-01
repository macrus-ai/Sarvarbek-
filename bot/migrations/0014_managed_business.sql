-- Jamoa admin paneldan kiritgan bizneslar (src/managed.js). Ularning Telegrami hali yo'q: tg_id o'rnida
-- ichki id turadi (util.js dagi MANAGED_BASE dan boshlanadi, haqiqiy Telegram ID'lari bundan ancha kichik).
--   users.managed_by — qaysi admin kiritgan, managed_consent_at — biznes rozi ekani belgilangan vaqt
--   business_claims  — biznesga topshirish havolasi (bir martalik). Tokenning o'zi emas, SHA-256 xeshi saqlanadi.
ALTER TABLE users ADD COLUMN managed_by INTEGER;
ALTER TABLE users ADD COLUMN managed_consent_at INTEGER;

CREATE TABLE business_claims (
  token_hash TEXT PRIMARY KEY,
  business_id INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX business_claims_business ON business_claims (business_id);
