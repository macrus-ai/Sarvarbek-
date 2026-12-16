-- Bepul sinov 2026-12-17 dan: 30 kun va 3 ta e'lon (avval 10 kun va 2 ta e'lon).
-- Hozir yoki ilgari bepul sinovda bo'lgan bizneslar ham yangi qoidani oladi: muddat sinov boshlangan kundan 30 kun.
-- Yangi muddat hali tugamagan bo'lsa, "muddat tugadi" va "tugayapti" belgilari tozalanadi: biznes yana e'lon joylay oladi
-- (yopilgan e'lonlari yopiqligicha qoladi).
UPDATE users
   SET access_until = access_from + 30 * 86400,
       access_warned_at = CASE WHEN access_from + 30 * 86400 > CAST(strftime('%s', 'now') AS INTEGER) THEN NULL ELSE access_warned_at END,
       access_closed_at = CASE WHEN access_from + 30 * 86400 > CAST(strftime('%s', 'now') AS INTEGER) THEN NULL ELSE access_closed_at END
 WHERE access_plan = 'trial'
   AND role = 'business'
   AND moderation = 'approved'
   AND access_from IS NOT NULL
   AND access_until < access_from + 30 * 86400;
