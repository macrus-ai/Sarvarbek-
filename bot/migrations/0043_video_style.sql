-- Bloger videolarini qanday tayyorlaydi: 'self' (o'zi suratga oladi), 'ai' (AI yordamida), 'both' (ikkalasi ham).
-- NULL — hali so'ralmagan (eski blogerlar): biznesga hech narsa ko'rsatilmaydi.
ALTER TABLE users ADD COLUMN video_style TEXT;
