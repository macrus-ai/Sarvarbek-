// Instagram profil ma'lumotini Meta Graph API (Business Discovery) orqali olish (review.js uchun).
// Kerak: env.META_IG_USER_ID (bizning Instagram Business akkauntimiz ID'si) va env.META_ACCESS_TOKEN.
//
// Holat: 'ok' — olindi, 'missing' — topilmadi (yoki Professional akkaunt emas: ikkalasini Meta farqlamaydi),
// 'off' — kalit ulanmagan, 'unknown' — aniqlab bo'lmadi. Hech biri ro'yxatdan o'tishni to'xtatmaydi.

const GRAPH = 'https://graph.facebook.com/v21.0';
// Meta: "Invalid user id" — Business Discovery shu akkauntni topa olmadi
const NOT_FOUND_CODE = 110;

// "https://instagram.com/madina" -> "madina"; post/reel/story havolalari va g'alati yo'llar -> null
export function instagramUsername(url) {
  let path;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const parts = path.split('/').filter(Boolean);
  if (parts.length !== 1) return null;
  const name = parts[0].replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(name) ? name : null;
}

export async function fetchInstagram(env, url) {
  if (!env.META_IG_USER_ID || !env.META_ACCESS_TOKEN) return { state: 'off' };
  const username = instagramUsername(url);
  if (!username) return { state: 'missing' };

  const query = new URLSearchParams({
    fields:
      `business_discovery.username(${username})` +
      '{username,biography,followers_count,media_count,media.limit(12){caption,like_count,comments_count,timestamp}}',
    access_token: env.META_ACCESS_TOKEN
  });
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(env.META_IG_USER_ID)}?${query}`, {
      signal: AbortSignal.timeout(10000)
    });
    const data = await res.json().catch(() => null);
    const found = data?.business_discovery;
    if (res.ok && found?.username) {
      return {
        state: 'ok',
        profile: {
          username: found.username,
          biography: found.biography || '',
          followers: found.followers_count,
          mediaCount: found.media_count,
          media: found.media?.data || []
        }
      };
    }
    if (data?.error?.code === NOT_FOUND_CODE) return { state: 'missing' };
    // Token muddati o'tgan, limit tugagan, Meta ishlamayapti va hokazo
    console.warn('instagram lookup failed:', data?.error?.code, data?.error?.message);
    // Kod jamoa kartasida ko'rinadi: 190 — token muddati o'tgan, 4/17/32 — limit tugagan
    const code = data?.error?.code ?? res.status;
    return { state: 'unknown', error: `kod ${code}${data?.error?.code === 190 ? ', Meta tokeni eskirgan' : ''}` };
  } catch (e) {
    console.warn('instagram lookup failed:', e.message);
    return { state: 'unknown', error: 'javob kelmadi' };
  }
}
