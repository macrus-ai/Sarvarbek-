-- Menejer ishi: qo'ng'iroq natijasi, navbat, qo'lda tahrirni himoyalash, tayyor matnlar.

-- Qo'lda o'zgartirilgan maydonlar (",name,region," ko'rinishida): jadval sinxroni ularga tegmaydi
ALTER TABLE leads ADD COLUMN manual_fields TEXT NOT NULL DEFAULT '';
-- Oxirgi inson aloqasi (sinxron tegmaydi)
ALTER TABLE leads ADD COLUMN last_contact_at INTEGER;
ALTER TABLE leads ADD COLUMN last_contact_by INTEGER;
ALTER TABLE leads ADD COLUMN last_outcome TEXT;
-- Ketma-ket ko'tarilmagan qo'ng'iroqlar (gaplashilsa 0 bo'ladi)
ALTER TABLE leads ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE leads ADD COLUMN lost_code TEXT;
-- Navbat: kim qachon oldi (2 soat ishlanmasa bo'shaydi, mas'ulga tegmaydi) va qachon o'tkazib yuborildi
ALTER TABLE leads ADD COLUMN queue_by INTEGER;
ALTER TABLE leads ADD COLUMN queue_at INTEGER;
ALTER TABLE leads ADD COLUMN queue_skip_at INTEGER;
CREATE INDEX leads_queue ON leads (in_pipeline, last_contact_at);

-- Qo'ng'iroq natijasi kodi (src/work.js OUTCOMES) yoki yo'qotish sababi ("lost:<kod>")
ALTER TABLE activities ADD COLUMN outcome TEXT;
CREATE INDEX activities_time ON activities (created_at);

-- Jadvalda endi yo'q qator (nomi yoki sanasi o'zgargan): lid o'sha biznesning yangi qatoriga ko'chiriladi
ALTER TABLE sheet_rows ADD COLUMN missing_at INTEGER;

UPDATE leads SET last_contact_at = (SELECT MAX(a.created_at) FROM activities a WHERE a.lead_id = leads.id AND a.kind = 'call')
  WHERE id IN (SELECT lead_id FROM activities WHERE kind = 'call');

-- Tayyor matnlar: {biznes} va {xodim} o'rniga nom qo'yiladi. Admin Sozlamalarda tahrirlaydi.
CREATE TABLE templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('call', 'message')),
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT INTO templates (title, channel, body) VALUES
  ('Birinchi qo‘ng‘iroq', 'call',
   'Assalomu alaykum! Men {xodim}, Miqyos platformasidan. {biznes} bo‘yicha qo‘ng‘iroq qildim. Reklama haqida kim bilan gaplashsam bo‘ladi?

Savol bering va tinglang: “Hozir blogerlar bilan ishlaysizmi? Natijasi qanday?”

Miqyos nima: siz vazifa yozasiz, blogerga mahsulot, xizmat yoki pul taklif qilasiz. Blogerlar o‘zi so‘rov yuboradi, statistikasini ko‘rib, mosini o‘zingiz tanlaysiz.

Kichik qadam so‘rang: “Birinchi vazifani hozir birga yozib qo‘yaylikmi, 5 daqiqa?”

Hozir vaqti bo‘lmasa, aniq kun va soatni so‘rang.'),
  ('Botda ro‘yxatdan o‘tgan biznes', 'call',
   'Assalomu alaykum! Men {xodim}, Miqyosdan. {biznes} botimizda ro‘yxatdan o‘tgan ekan. 2 daqiqa vaqtingiz bormi?

Avval tinglang: “Miqyosdan nima kutgan edingiz? Vazifa joylab ko‘rdingizmi?”

Vazifa joylamagan bo‘lsa: “Birinchi vazifani birga joylaymiz, 5 daqiqa. Nimani reklama qilmoqchisiz?”

Joylagan bo‘lsa: “Blogerlardan so‘rov keldimi? Birga ko‘rib chiqamizmi?”'),
  ('Birinchi xabar', 'message',
   'Assalomu alaykum! Men {xodim}, Miqyos platformasidanman (miqyos.uz). {biznes}ni blogerlar orqali tanitishni taklif qilmoqchiman: siz mahsulot, xizmat yoki pul taklif qilasiz, blogerlar o‘zi so‘rov yuboradi, mosini o‘zingiz tanlaysiz. Qiziq bo‘lsa, qo‘ng‘iroq uchun qulay vaqtni yozing, 5 daqiqada tushuntiraman.'),
  ('Qo‘ng‘iroqdan keyin', 'message',
   'Assalomu alaykum! {xodim}, Miqyos. Gaplashganimiz uchun rahmat. Bot: @miqyosbot, sayt: https://miqyos.uz/biznes.html. Savol bo‘lsa, shu yerga yozing.'),
  ('Eslatma', 'message',
   'Assalomu alaykum! {xodim}, Miqyosdan. Kelishganimizdek yozyapman: birinchi vazifani birga joylaymizmi? Qaysi vaqt sizga qulay?');
