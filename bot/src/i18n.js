// Bot matnlari (o'zbekcha va ruscha)

import {
  ALL_REGIONS, CATEGORIES, NICHES, REGIONS, findAccountsReached, findFollowers, findReach, findReelsReach, findVideoStyle, splitRegions, videoSpecOf
} from './constants.js';
import { esc, fmtNum, formatPhone, isManagedId, profileDisplay, profileUrl } from './util.js';

export const catLabel = (id, lang) => CATEGORIES.find((c) => c.id === id)?.[lang === 'ru' ? 'ru' : 'uz'] ?? id ?? '';
// Bloger yo'nalishi. Eski profillarda biznes toifasi (masalan, "services") bo'lishi mumkin.
export const nicheLabel = (id, lang) =>
  NICHES.find((n) => n.id === id)?.[lang === 'ru' ? 'ru' : 'uz'] ?? catLabel(id, lang);

// Bloger videosi: "🎬 Video: AI yordamida" (javob bermagan bo'lsa bo'sh) va biznesga belgi: " · ✨ AI video"
export const videoStyleLabel = (id, lang) => findVideoStyle(id)?.fact[lang === 'ru' ? 'ru' : 'uz'] ?? '';
const videoStyleLine = (id, lang) => (videoStyleLabel(id, lang) ? `🎬 ${lang === 'ru' ? 'Видео' : 'Video'}: ${videoStyleLabel(id, lang)}` : '');
const videoStyleTag = (id, lang) => {
  const badge = findVideoStyle(id)?.badge;
  return badge ? ` · ✨ ${badge[lang === 'ru' ? 'ru' : 'uz']}` : '';
};

// Hudud nomi. Vazifalarda 'all' (butun O'zbekiston) yoki bir nechta hudud bo'lishi mumkin: "Andijon, Namangan"
export function regionLabel(id, lang) {
  const key = lang === 'ru' ? 'ru' : 'uz';
  if (id === ALL_REGIONS) return key === 'ru' ? 'Весь Узбекистан' : 'Butun O‘zbekiston';
  return splitRegions(id).map((x) => REGIONS.find((r) => r.id === x)?.[key]).filter(Boolean).join(', ');
}

// UGC video talablari bir qatorda: "30 soniya · vertikal · yuz ko'rinadi · 1 tuzatish"
const specText = (c, lang) => {
  const s = videoSpecOf(c);
  if (!s) return '';
  const ru = lang === 'ru';
  const face = { any: null, yes: ru ? 'лицо в кадре' : 'yuz ko‘rinadi', no: ru ? 'без лица' : 'yuzsiz' }[s.face];
  const language = { any: null, uz: ru ? 'на узбекском' : 'o‘zbek tilida', ru: ru ? 'на русском' : 'rus tilida' }[s.lang];
  return [
    ru ? `${s.seconds} сек` : `${s.seconds} soniya`,
    s.orientation === 'vertical' ? (ru ? 'вертикально 9:16' : 'vertikal 9:16') : (ru ? 'горизонтально 16:9' : 'gorizontal 16:9'),
    face,
    language,
    s.subtitles ? (ru ? 'с субтитрами' : 'subtitr bilan') : null,
    s.revisions === 0 ? (ru ? 'без правок' : 'tuzatishsiz') : ru ? `правок: ${s.revisions}` : `${s.revisions} ta tuzatish`
  ].filter(Boolean).join(' · ');
};

// UGC vazifa qatori: video biznesga topshiriladi, bloger o'z sahifasiga joylamaydi
const ugcLine = (c, lang) => {
  if (c.content_mode !== 'ugc') return '';
  const months = Number(c.usage_months) || 0;
  return lang === 'ru'
    ? `🎬 UGC-видео: блогер передаёт видео бизнесу и не публикует у себя · использование ${months} мес.${c.ads_allowed ? ' · можно в платной рекламе' : ''}
🎞 ${specText(c, 'ru')}`
    : `🎬 UGC video: bloger videoni biznesga topshiradi, o‘z sahifasiga joylamaydi · ishlatish muddati ${months} oy${c.ads_allowed ? ' · pullik reklamada ham ishlatiladi' : ''}
🎞 ${specText(c, 'uz')}`;
};
const ugcTag = (c, lang) => (c.content_mode === 'ugc' ? (lang === 'ru' ? ' · 🎬 UGC' : ' · 🎬 UGC') : '');

// Hudud ma'lum bo'lsa "📍 Samarqand" qatori, aks holda bo'sh
const regionLine = (id, lang) => (regionLabel(id, lang) ? `📍 ${esc(regionLabel(id, lang))}` : '');

// Blogerning auditoriyasi joylashgan hudud: "📍 Auditoriya: Samarqand"
const audienceLine = (id, lang) =>
  regionLabel(id, lang) ? `📍 ${lang === 'ru' ? 'Аудитория' : 'Auditoriya'}: ${esc(regionLabel(id, lang))}` : '';

export function followersLabel(id, lang) {
  const f = findFollowers(id);
  if (!f) return id ?? '';
  if (!f.min) return lang === 'ru' ? `до ${fmtNum(f.max)}` : `${fmtNum(f.max)} gacha`;
  return f.max ? `${fmtNum(f.min)} – ${fmtNum(f.max)}` : `${fmtNum(f.min)}+`;
}

// O'rtacha ko'rishlar oralig'i: "500 – 1 000", "500 gacha", "50 000+"
function rangeLabel(r, lang) {
  if (!r) return '';
  if (!r.min) return lang === 'ru' ? `до ${fmtNum(r.max)}` : `${fmtNum(r.max)} gacha`;
  return r.max ? `${fmtNum(r.min)} – ${fmtNum(r.max)}` : `${fmtNum(r.min)}+`;
}

export const reachLabel = (id, lang) => rangeLabel(findReach(id), lang);
export const reelsLabel = (id, lang) => rangeLabel(findReelsReach(id), lang);
export const accountsLabel = (id, lang) => rangeLabel(findAccountsReached(id), lang);

const VIEWS_LABELS = {
  uz: {
    reels: 'Reels (o‘rtacha)',
    posts: 'Postlar (o‘rtacha)',
    stories: 'Istoriya (o‘rtacha)',
    accounts: 'Qamrov (30 kun)',
    legacy: 'Reels va postlar (eski)',
    telegram: 'Postlar (o‘rtacha)',
    video: 'Videolar (o‘rtacha)',
    notSet: 'kiritilmagan'
  },
  ru: {
    reels: 'Reels (в среднем)',
    posts: 'Посты (в среднем)',
    stories: 'Сторис (в среднем)',
    accounts: 'Охват за 30 дней',
    legacy: 'Reels и посты (старое)',
    telegram: 'Посты (в среднем)',
    video: 'Видео (в среднем)',
    notSet: 'не указано'
  }
};

// Blogerning ko'rishlari va qamrovi, ko'rsatish tartibida. value: '' — kiritilmagan.
// Instagram: reels, postlar, istoriya (users.reach), qamrov (30 kun). Boshqa platformalar: bitta o'rtacha ko'rishlar.
// Eski "Reels va postlar" (users.reels_reach) faqat yangi reels va postlar bo'sh bo'lsa ko'rsatiladi.
export function viewsFacts(u, lang) {
  const L = VIEWS_LABELS[lang === 'ru' ? 'ru' : 'uz'];
  if (u.platform !== 'Instagram') {
    const label = u.platform === 'Telegram' ? L.telegram : L.video;
    return [{ key: 'reach', icon: '👁', label, value: reachLabel(u.reach, lang) }];
  }
  const facts = [
    { key: 'reels', icon: '🎬', label: L.reels, value: reelsLabel(u.reels_views, lang) },
    { key: 'posts', icon: '🖼', label: L.posts, value: reachLabel(u.posts_views, lang) },
    { key: 'stories', icon: '📱', label: L.stories, value: reachLabel(u.reach, lang) },
    { key: 'accounts', icon: '📈', label: L.accounts, value: accountsLabel(u.accounts_reached, lang) }
  ];
  if (u.reels_reach && !u.reels_views && !u.posts_views) {
    facts.push({ key: 'legacy', icon: '🎬', label: L.legacy, value: reelsLabel(u.reels_reach, lang) });
  }
  return facts;
}

export const notSetLabel = (lang) => VIEWS_LABELS[lang === 'ru' ? 'ru' : 'uz'].notSet;

// Xabardagi ko'rishlar qatorlari. all: true — moderatorlar uchun: Instagramda kiritilmaganlari ham ko'rinadi.
const viewsLines = (u, lang, { all = false } = {}) =>
  viewsFacts(u, lang)
    .filter((f) => f.value || (all && u.platform === 'Instagram'))
    .map((f) => `${f.icon} ${f.label}: ${f.value || notSetLabel(lang)}`);

const PLATFORM_ICON = { Instagram: '📸', TikTok: '🎵', YouTube: '▶️', Telegram: '✈️' };

// "📸 Instagram: instagram.com/user" — havolani bosib profilni ochish mumkin
const profileLine = (platform, profile) => {
  const url = profileUrl(platform, profile);
  const shown = url ? `<a href="${esc(url)}">${esc(profileDisplay(url))}</a>` : esc(profile);
  return `${PLATFORM_ICON[platform] || '🔗'} ${esc(platform)}: ${shown}`;
};

// Xabardagi foydalanuvchi nomi: Telegramdagi profiliga havola bilan (jamoa kiritgan biznesda Telegram yo'q)
const mention = (id, name) =>
  isManagedId(Number(id)) ? esc(name) : `<a href="tg://user?id=${Number(id)}">${esc(name)}</a>`;
const at = (username) => (username ? ` (@${esc(username)})` : '');

const EXAMPLE = {
  Instagram: 'https://instagram.com/username',
  TikTok: 'https://www.tiktok.com/@username',
  YouTube: 'https://youtube.com/@kanal',
  Telegram: 'https://t.me/kanal'
};

// Moderatsiya kartasidagi profil qatorlari (guruhda ko'rinadi)
function profileLines(u, lang) {
  const ru = lang === 'ru';
  const person = `👤 ${mention(u.tg_id, u.name || u.first_name || '')}${at(u.username)}`;
  const phone = `📞 ${esc(formatPhone(u.phone))}`;
  const language = `🌐 ${u.lang === 'ru' ? 'Русский' : 'O‘zbekcha'}`;
  if (u.role === 'business') {
    return [`🏪 <b>${esc(u.company)}</b> · ${esc(catLabel(u.category, lang))}`, regionLine(u.region, lang), person, phone, language].filter(Boolean);
  }
  const stats = u.stats_file_id
    ? (ru ? '📊 Скриншот статистики — на фото' : '📊 Statistika skrinshoti — rasmda')
    : (ru ? '📊 Скриншот статистики не отправлен' : '📊 Statistika skrinshoti yuborilmagan');
  const geo = u.platform !== 'Instagram' ? null : u.stats2_file_id
    ? (ru ? '📍 Скриншот городов — кнопка ниже' : '📍 Hududlar skrinshoti — pastdagi tugmada')
    : (ru ? '📍 Скриншот городов не отправлен' : '📍 Hududlar skrinshoti yuborilmagan');
  return [
    person,
    phone,
    profileLine(u.platform, u.profile),
    `👥 ${followersLabel(u.followers, lang)} ${ru ? 'подписчиков' : 'obunachi'}`,
    ...viewsLines(u, lang, { all: true }),
    `🏷 ${esc(nicheLabel(u.niche, lang))}`,
    videoStyleLine(u.video_style, lang) || (ru ? '🎬 Видео: не указано' : '🎬 Video: ko‘rsatilmagan'),
    audienceLine(u.region, lang),
    stats,
    geo,
    language
  ].filter(Boolean);
}

// Biznes egalariga: Miqyos mahsulot sotiladigan do'kon emasligi (ro'yxatdan o'tishda va tasdiqlanganda)
const NOT_SHOP = {
  uz: '❗ <b>Miqyos do‘kon emas.</b> Bu yerda xaridor emas, <b>sizni reklama qiladigan bloger</b> topasiz.\n\nBlogerga yo mahsulot yoki xizmatni <b>bepul</b> berasiz (🤝 barter), yo reklama uchun <b>pul</b> to‘laysiz (💵 pullik).',
  ru: '❗ <b>Miqyos — не магазин.</b> Здесь вы находите не покупателя, а <b>блогера, который вас прорекламирует</b>.\n\nБлогеру вы либо <b>бесплатно</b> даёте товар или услугу (🤝 бартер), либо <b>платите деньгами</b> за рекламу (💵 платно).'
};

const uz = {
  notShop: NOT_SHOP.uz,
  chooseLang: '🇺🇿 Tilni tanlang\n🇷🇺 Выберите язык',
  welcome: (url) =>
    `<b>Miqyos</b> platformasiga xush kelibsiz!\n\nBu yerda bizneslar blogerlar bilan hamkorlik qiladi: 🤝 barter (mahsulot yoki xizmat evaziga) yoki 💵 pullik reklama.\n\nDavom etib, <a href="${esc(url)}">maxfiylik siyosati</a>ga rozilik bildirasiz.\n\nSiz kimsiz?`,
  roleBusiness: '🏪 Biznes egasiman',
  roleBlogger: '📸 Blogerman',
  welcomeAs: (role, url) =>
    `<b>Miqyos</b> platformasiga xush kelibsiz! ${role === 'business' ? 'Biznes' : 'Bloger'} sifatida ro‘yxatdan o‘tamiz, bir nechta savolga javob bering.\n\n${role === 'business' ? `${NOT_SHOP.uz}\n\n` : ''}Davom etib, <a href="${esc(url)}">maxfiylik siyosati</a>ga rozilik bildirasiz.`,
  askName: 'Ismingizni yozing:',
  askCompany: 'Do‘kon yoki kompaniyangiz nomini yozing:',
  askCategory: 'Biznesingiz qaysi sohaga kiradi?',
  askCategoryType: 'Aniq turini tanlang:',
  askPlatform: 'Asosiy ijtimoiy tarmog‘ingizni tanlang:',
  askProfile: (platform) =>
    `${PLATFORM_ICON[platform] || '🔗'} ${esc(platform)} ${platform === 'Instagram' || platform === 'TikTok' ? 'profilingiz' : 'kanalingiz'} havolasini yuboring.\n\nMasalan: ${EXAMPLE[platform] || 'https://…'}`,
  askReach: (platform) =>
    platform === 'Instagram'
      ? '📱 Istoriyalaringiz (storis) o‘rtacha nechta ko‘rish to‘playdi?'
      : `👁 ${platform === 'Telegram' ? 'Postlaringiz' : 'Videolaringiz'} o‘rtacha nechta ko‘rish to‘playdi?`,
  askStats: (platform) =>
    [
      '📊 Auditoriya statistikasi skrinshotini yuboring (ixtiyoriy, lekin tavsiya etamiz). Rasm yuborganlar ✅ “Tasdiqlangan” belgisi oladi, vazifalarda birinchi ko‘rinadi va bizneslar ularni ko‘proq tanlaydi.',
      '',
      {
        Instagram: '1-rasm: Instagram → Professional panel («Ваша панель») → «Главная», davr — 30 kun. Rasmda ko‘rishlar, obunachilar va o‘sish ko‘rinsin. Keyingi qadamda hududlar rasmini so‘raymiz.',
        TikTok: 'TikTok → Analitika → Obunachilar. Rasmda jins, yosh va hududlar (shaharlar) ko‘rinsin.',
        YouTube: 'YouTube Studio → Analitika → Auditoriya. Rasmda yosh, jins va geografiya ko‘rinsin.',
        Telegram: 'Telegram → kanal → Statistika. Rasmda obunachilar o‘sishi va postlarning o‘rtacha ko‘rishi ko‘rinsin.'
      }[platform] || '',
      '',
      'Yuqoridagi namunaga qarang. Hozir vaqt bo‘lmasa, “Keyinroq yuboraman” ni bosing: rasmni keyin shu chatga yuborsangiz ham bo‘ladi.'
    ].join('\n'),
  askReels: '🎬 Reels videolaringiz o‘rtacha nechta ko‘rish to‘playdi?',
  askPosts: '🖼 Postlaringiz (rasm va karusellar) o‘rtacha nechta ko‘rish to‘playdi?',
  askAccounts:
    '📈 Qamrov: oxirgi 30 kunda kontentingizni nechta akkaunt ko‘rgan?\n\nInstagram: Professional panel → Statistika → “Qamrab olingan akkauntlar” (Accounts reached), oxirgi 30 kun.',
  statsSkip: 'Keyinroq yuboraman',
  statsSample: (expect) =>
    ({
      overview: '👆 1-namuna: umumiy panel shunday ko‘rinsin (raqamlar o‘ylab topilgan)',
      geo: '👆 2-namuna: hududlar bo‘yicha obunachilar shunday ko‘rinsin'
    })[expect] || '👆 Namuna: statistikangiz shunday ko‘rinsin',
  askStatsGeo:
    '📍 Endi 2-rasm: obunachilaringiz qaysi shahardan.\n\nInstagram → Professional panel → «Аудитория» → «Самые популярные места» (Top locations) → «Города». Rasmda shaharlar foizi ko‘rinsin.\n\nYuqoridagi namunaga qarang. Hozir vaqt bo‘lmasa, “Keyinroq yuboraman” ni bosing.',
  statsWrong: (expect, kind) =>
    [
      '❌ Bu rasm qabul qilinmadi.',
      kind === 'sample'
        ? 'Bu bizning namuna rasmimiz. O‘zingizning statistikangizdan skrinshot oling.'
        : kind === 'geo_countries'
          ? 'Rasmda davlatlar ko‘rinyapti (O‘zbekiston, Rossiya...). Bizga O‘zbekiston ichida qaysi shaharlardan ekani kerak: «Самые популярные места» ostida «Города» tugmasini bosing («Страны» emas) va shu ekranni yuboring.' + (expect === 'geo' ? ' Yuqoridagi 2-namunaga qarang.' : '')
          : {
            overview: 'Kerakli ekran: Instagram → Professional panel → «Главная» (ko‘rishlar, obunachilar, 30 kun). Yuqoridagi 1-namunaga qarang.',
            geo: 'Kerakli ekran: Instagram → Professional panel → «Аудитория» → shaharlar bo‘yicha foizlar. Yuqoridagi 2-namunaga qarang.',
            any: 'Kerakli ekran: platformangizdagi auditoriya statistikasi. Yuqoridagi namunaga qarang.'
          }[expect],
      '',
      'To‘g‘ri skrinshotni yuboring yoki “Keyinroq yuboraman” ni bosing.'
    ].join('\n'),
  statsOtherSaved: (kind) =>
    kind === 'geo'
      ? '✅ Hududlar rasmi saqlandi. Endi 1-rasmni yuboring: Professional panel → «Главная» (ko‘rishlar, obunachilar, 30 kun).'
      : '✅ Umumiy panel rasmi saqlandi. Endi hududlar rasmini yuboring: «Аудитория» → shaharlar foizi.',
  statsLateGeo: (hasMain) =>
    hasMain
      ? '✅ Rahmat! Hududlar rasmi anketangizga qo‘shildi.'
      : '✅ Hududlar rasmi anketangizga qo‘shildi. “Tasdiqlangan” belgisi uchun umumiy panel rasmini ham yuboring (Professional panel → «Главная»).',
  statsWrongLate: (ig, kind) =>
    kind === 'sample'
      ? '❌ Bu bizning namuna rasmimiz. O‘zingizning statistikangizdan skrinshot yuboring.'
      : kind === 'geo_countries'
        ? '❌ Rasmda davlatlar ko‘rinyapti. Kerak: «Аудитория» → «Самые популярные места» → «Города» (shaharlar foizi), «Страны» emas.'
        : ig
        ? '❌ Bu rasm statistika sifatida qabul qilinmadi. Kerak: Instagram → Professional panel → «Главная» (umumiy panel) yoki «Аудитория» → shaharlar foizi.'
        : '❌ Bu rasm statistika sifatida qabul qilinmadi. Platformangizdagi auditoriya statistikasining skrinshotini yuboring.',
  statsRetake:
    '📸 Statistika rasmingiz yaroqsiz: unda kerakli raqamlar ko‘rinmayapti yoki ular anketangizdagi ma’lumotga mos kelmayapti. Shuning uchun rasm bizneslarga ko‘rsatilmaydi.\n\n'
    + 'Quyidagi tugmani bosib, rasmni qayta joylang: Instagram professional panelining bosh sahifasi (obunachilar, ko‘rishlar, 30 kun).',
  statsLate: '✅ Rahmat! Rasm anketangizga qo‘shildi. Tekshiruvdan o‘tgan rasm bizneslarga “Tasdiqlangan” belgisi bilan ko‘rinadi.',
  sendStatsLater:
    '📊 Tez kunda auditoriya statistikangiz skrinshotini shu yerga yuboring. Hech qanday tugma bosish shart emas, rasmning o‘zini yuborsangiz kifoya: u anketangizga qo‘shib qo‘yiladi.',
  verified: '✅ Tasdiqlangan',
  backButton: '⬅️ Orqaga',
  backDone: 'Oldingi savolga qaytdik.',
  errStats: 'Iltimos, skrinshotni rasm (foto) sifatida yuboring yoki “Keyinroq yuboraman” tugmasini bosing.',
  errStatsFile:
    '📎 Rasm fayl (hujjat) bo‘lib keldi, uni saqlay olmaymiz. Skrinshotni galereyadan oddiy rasm qilib yuboring: “Fayl” emas, “Galereya” / “Rasm” orqali, “siqmasdan yuborish” belgisini olib tashlang.',
  askFollowers: 'Obunachilaringiz soni qancha?',
  askNiche: 'Blogingiz yo‘nalishini tanlang:',
  askVideoStyle: '🎬 <b>Videolaringizni qanday tayyorlaysiz?</b>\n\nTasvir yoki qahramon AI bilan yaratilgan bo‘lsa, «AI yordamida»ni tanlang. AI’dan faqat montaj, subtitr yoki ovozni tozalashda foydalansangiz, bu «O‘zim suratga olaman» hisoblanadi.\n\nBiznes buni so‘rovingizda ko‘radi.',
  askBizRegion: '📍 Biznesingiz qaysi hududda joylashgan?',
  askRegion:
    '📍 Auditoriyangiz (obunachilaringizning asosiy qismi) qaysi hududda?\n\nBizneslar o‘z hududidagi auditoriyaga reklama qiladi. Masalan, Samarqanddagi kafe Samarqand auditoriyasiga ega blogerni qidiradi.',
  askPhone:
    'Oxirgi qadam: telefon raqamingizni yuboring. Pastdagi tugmani bosing 👇\n\nRaqamingiz faqat so‘rov qabul qilinganda ikkinchi tomonga ko‘rsatiladi.',
  phoneButton: '📱 Raqamni yuborish',
  phoneSaved: '✓ Raqam saqlandi.',
  errName: 'Ism 2–60 belgidan iborat bo‘lsin. Qaytadan yozing:',
  errCompany: 'Nom 2–80 belgidan iborat bo‘lsin. Qaytadan yozing:',
  errProfile: (platform) =>
    `Bu ${esc(platform)} havolasiga o‘xshamaydi. Havolani yoki @username ni yuboring.\n\nMasalan: ${EXAMPLE[platform] || 'https://…'}`,
  errProfileLink:
    'Bu profil havolasi emas: video, post yoki “ulashish” havolasidan akkauntingizni aniqlab bo‘lmaydi.\n\nInstagram’da profilingizni oching, eng tepadagi nomingizni (username) shu yerga yozing.\n\nMasalan: @dilnoza.blog',
  errPhone: 'Raqamni pastdagi tugma orqali yuboring yoki +998 90 123 45 67 ko‘rinishida yozing.',
  errContactNotOwn: 'Iltimos, o‘zingizning raqamingizni yuboring.',
  useButtons: 'Iltimos, yuqoridagi tugmalardan birini tanlang.',
  staleButton: 'Bu tugma eskirgan.',
  // Saytdagi reklama arizasi (lead.js)
  leadTitle: (id) => `📩 <b>Saytdan reklama arizasi</b> #${id}`,
  leadName: 'Ism',
  leadBusiness: 'Biznes',
  leadPhone: 'Telefon',
  leadCity: 'Shahar',
  leadDeal: 'Hamkorlik',
  leadDeals: { barter: 'barter (mahsulot yoki xizmat evaziga)', money: 'pullik reklama', ugc: 'UGC video', unsure: 'hali bilmaydi' },
  leadProduct: 'Nimani reklama qilmoqchi',
  leadComment: 'Izoh',
  leadLangUz: 'Sayt tili: o‘zbekcha',
  leadLangRu: 'Sayt tili: ruscha',
  leadTgButton: 'Telegramda yozish',
  leadDoneButton: '✅ Bog‘landim',
  leadContacted: (name) => `✅ Bog‘landi: ${name}`,
  leadDoneOk: 'Belgilandi',
  doneBusiness: (summary) =>
    `✅ <b>Ro‘yxatdan o‘tdingiz!</b>\n\n${summary}\n\nEndi ilovada reklama vazifasi joylang. Blogerlar uni ko‘rib, so‘rov yuboradi, so‘rovlar shu botga keladi.`,
  doneBlogger: (summary) =>
    `✅ <b>Ro‘yxatdan o‘tdingiz!</b>\n\n${summary}\n\nIlovada reklama vazifalarini ko‘ring va yoqqaniga so‘rov yuboring. Javoblar shu botga keladi. Sizga mos yangi vazifa chiqsa, shu yerga xabar beramiz.`,
  donePending: (summary) =>
    `✅ <b>Ro‘yxatdan o‘tdingiz!</b>\n\n${summary}\n\n⏳ <b>Profilingiz moderatsiyada.</b> Jamoamiz uni tez orada ko‘rib chiqadi va natijani shu yerga yozadi.`,
  pendingHome: '⏳ Profilingiz moderatsiyada. Tasdiqlangach shu yerga xabar keladi.',
  approvedBusiness:
    '🎉 <b>Profilingiz tasdiqlandi!</b>\n\nEndi ilovada blogerlarga taklif (vazifa) joylang:\n1. Barter yoki pullik turini tanlang va blogerga nima berishingizni yoki qancha to‘lashingizni yozing.\n2. Blogerlar so‘rov yuboradi (shu botga keladi), siz tanlaysiz.\n3. Bloger Reels, Stories yoki post chiqarib, sizni reklama qiladi.\n\n<b>Misol:</b> kafe blogerga 150 000 so‘mlik tushlik beradi (yoki reklama uchun pul to‘laydi), bloger video chiqaradi, uni ko‘rganlar kafega keladi.\n\n⚠️ Bu yerda mahsulot sotilmaydi: vazifa xaridorlar uchun emas, blogerlar uchun.',
  approvedBlogger:
    '🎉 <b>Profilingiz tasdiqlandi!</b>\n\nIlovada reklama vazifalarini ko‘ring va yoqqaniga so‘rov yuboring. Javoblar shu botga keladi. Sizga mos yangi vazifa chiqsa, shu yerga xabar beramiz.',
  approvedUgcBlogger:
    '🎉 <b>Profilingiz tasdiqlandi: UGC video uchun!</b>\n\nHozir ilovada UGC video vazifalariga so‘rov yubora olasiz. Pullik va barter reklama Instagramda 500 obunachidan ochiladi. Obunachingiz 500 dan oshganda botda “Ma’lumotlarni yangilash” orqali ma’lumotlaringizni yangilang, biz kirishni ochamiz.',
  fullAccessOpened:
    '🎉 <b>Pullik va barter reklama ochildi!</b>\n\nEndi ilovadagi barcha vazifalarga so‘rov yubora olasiz.',
  modFullAccess: '🔓 To‘liq kirish ochish',
  modFullOpened: (name) => `🔓 <b>To‘liq kirish ochildi</b> · ${esc(name)}`,
  ugcOnlyTag: '🎬 faqat UGC',
  sendPhotoButton: '📸 Statistika rasmini yuborish',
  editMenu: '✏️ <b>Qaysi ma’lumotni yangilaysiz?</b>\nQolganlari o‘zgarmaydi.',
  editStats: '📊 Statistika (obunachi va ko‘rishlar)',
  editPhotoReplace: '📸 Statistika rasmini almashtirish',
  editLink: '🔗 Platforma va profil havolasi',
  editName: '👤 Ism',
  editNiche: '🎯 Yo‘nalish',
  editVideoStyle: '🎬 Video uslubi (jonli yoki AI)',
  videoStyleThanks: '✅ Rahmat, saqlandi. Keyin o‘zgartirish: «Ma’lumotlarni o‘zgartirish» → «Video uslubi».',
  videoStyleAlready: 'Bu ma’lumot profilingizda bor. O‘zgartirish: «Ma’lumotlarni o‘zgartirish» → «Video uslubi».',
  editRegion: '📍 Hudud',
  editPhone: '📱 Telefon',
  editCancel: '⬅️ Bekor qilish',
  editSaved: (summary) => `✅ <b>Saqlandi.</b>\n\n${summary}`,
  editRecheck: 'Profil havolasi o‘zgardi, shuning uchun jamoa uni qayta tekshiradi. Natijasini shu yerga yozamiz.',
  recheckQueued: '✅ Qabul qildik. Akkauntingiz qayta tekshiriladi, tasdiqlansa, shu yerga yozamiz.',
  recheckWait: 'Akkauntingiz navbatda yoki hozirgina tekshirildi. Professional akkauntga endi o‘tgan bo‘lsangiz, 10 daqiqadan keyin tugmani yana bosing.',
  editResubmitHint: 'Tayyor bo‘lsa, «Qayta yuborish» tugmasini bosing.',
  rejectedNotice:
    'Afsuski, profilingiz tasdiqlanmadi.\n\nMa’lumotlaringizni tekshirib (masalan, profil havolasi to‘g‘ri va ochiq ekanini), qayta yuborishingiz mumkin.',
  resubmit: '🔄 Qayta yuborish',
  editProfile: '✏️ Ma’lumotlarni o‘zgartirish',
  openApp: '🚀 Ilovani ochish',
  updateProfile: '✏️ Ma’lumotlarni yangilash',
  rulesButton: '📋 Qoidalar',
  guideButton: '🎬 Vazifa qanday joylanadi?',
  // Pastki tugmalar klaviaturasi (services.js menuKeyboard)
  menuReady: '👇 Menyu tugmalari pastda. Yopilsa, yozish maydonining o‘ng tomonidagi belgini bosing.',
  menu: { app: '🏠 Bosh menyu', xabarlar: '🔔 Xabarlar', qoidalar: '📋 Qoidalar', lang: '🌐 Til', privacy: '🔒 Maxfiylik', help: '❓ Yordam', taklif: '📄 Tijorat taklifi', video: '🎬 Vazifa qanday joylanadi?' },
  guideCaption:
    '🎬 <b>Botda reklama vazifasi qanday joylanadi?</b>\n\n2 daqiqalik video qo‘llanma: «Vazifalarim» → «Yangi», vazifa turini tanlash, formani to‘ldirish va blogerni qabul qilish.\n\nSavollar bo‘lsa: <a href="https://t.me/Miqyos_menejer">@Miqyos_menejer</a>',
  taklifCaption: '📄 <b>Miqyos tijorat taklifi</b>\n\nSavollar bo‘lsa: <a href="https://t.me/Miqyos_menejer">@Miqyos_menejer</a>',
  deleteBusiness: '🗑 Biznesni o‘chirish',
  bizDeleteConfirm:
    'Biznesingiz, barcha reklama vazifalaringiz va ularga kelgan so‘rovlar butunlay o‘chiriladi. Keyin qaytadan ro‘yxatdan o‘tasiz va profilingiz yana moderatsiyadan o‘tadi.\n\nDavom etilsinmi?',
  bizDeleteYes: '🗑 Ha, o‘chirish',
  bizDeleted: '🗑 Biznesingiz va uning barcha ma’lumotlari o‘chirildi. Endi qaytadan ro‘yxatdan o‘ting.',
  errFinishRegistration: 'Avval ro‘yxatdan o‘tishni yakunlang: savollarga javob bering yoki /start yuboring.',
  errNotApproved: 'Profilingiz hali tasdiqlanmagan.',
  home: (name) => `Assalomu alaykum, ${esc(name)}! Reklama vazifalari va so‘rovlar ilovada.`,
  help:
    '<b>Miqyos</b> — bizneslar va blogerlar uchun reklama platformasi: barter yoki pul.\n\n/start — ro‘yxatdan o‘tish yoki bosh menyu\n/app — ilovani ochish\n/xabarlar — yangi vazifalar haqida xabarlar (blogerlar uchun)\n/lang — tilni o‘zgartirish\n/privacy — maxfiylik siyosati\n/delete — ma’lumotlarimni o‘chirish\n/help — yordam\n\n📸 Instagram: <a href="https://www.instagram.com/miqyos.uz/">@miqyos.uz</a>\n💬 Menejer: <a href="https://t.me/Miqyos_menejer">@Miqyos_menejer</a>',
  notRegistered: 'Avval ro‘yxatdan o‘ting: /start',
  langSaved: 'Til saqlandi: O‘zbekcha 🇺🇿',
  privacy: (url) => `Qaysi ma’lumotlar yig‘iladi va qanday ishlatiladi: <a href="${esc(url)}">maxfiylik siyosati</a>.\n\nMa’lumotlaringizni o‘chirish uchun /delete yuboring.`,
  myId: (id) => `Sizning Telegram ID: <code>${Number(id)}</code>`,
  deleteConfirm:
    'Profilingiz, vazifalaringiz va so‘rovlaringiz butunlay o‘chiriladi. Buni qaytarib bo‘lmaydi. O‘chirilsinmi?',
  deleteYes: '🗑 Ha, o‘chirish',
  deleteNo: 'Bekor qilish',
  deleted: 'Ma’lumotlaringiz o‘chirildi. Qaytadan foydalanish uchun /start yuboring.',
  deleteCancelled: 'Bekor qilindi. Ma’lumotlaringiz joyida.',
  // Moderatsiya guruhidagi kartalar
  modNew: (u, resubmitted = false) =>
    [
      u.role === 'business' ? '#Yangi_biznes' : '#Yangi_bloger',
      '',
      ...profileLines(u, 'uz'),
      '',
      resubmitted ? '⏳ Moderatsiyada (qayta yuborildi)' : '⏳ Moderatsiyada'
    ].join('\n'),
  modUpdated: (u) =>
    [
      '#Profil_yangilandi',
      u.role === 'business' ? '🏪 Biznes' : '📸 Bloger',
      '',
      ...profileLines(u, 'uz'),
      '',
      '✅ Tasdiqlangan profil. Ma’lumotlar mos kelmasa, bloklang.'
    ].join('\n'),
  modApprove: '✅ Tasdiqlash',
  modApproveUgc: '🎬 UGC uchun',
  modReject: '❌ Rad etish',
  modBlock: '🚫 Bloklash',
  modProfile: '🔗 Profilni ochish',
  geoButton: '📍 Hududlar skrinshoti',
  geoGone: 'Bu rasm endi yo‘q: bloger skrinshotni almashtirgan yoki o‘chirgan.',
  modApproved: (name) => `✅ <b>Tasdiqlandi</b> · ${esc(name)}`,
  modRejected: (name) => `❌ <b>Rad etildi</b> · ${esc(name)}`,
  modBlocked: (name) => `🚫 <b>Bloklandi</b> · ${esc(name)}`,
  modAlready: 'Bu profil bo‘yicha qaror allaqachon qabul qilingan.',
  modReplaced: '♻️ Eski karta: profil qayta yuborilgan, yangi karta pastda.',
  modGone: 'Foydalanuvchi topilmadi: profil o‘chirilgan bo‘lishi mumkin.',
  modNoRights: 'Bu tugma faqat moderatorlar uchun.',
  pendingNone: 'Moderatsiyada profil yoki vazifa yo‘q.',
  pendingCount: (n) => `⏳ Moderatsiyada: ${n} ta profil. Eng eskilari:`,
  pendingAdsCount: (n) => `⏳ Moderatsiyada: ${n} ta reklama vazifasi. Eng eskilari:`,
  groupBound: (which) =>
    [
      {
        blogger: '✅ Guruh ulandi: bu yerga yangi blogerlar keladi.',
        business: '✅ Guruh ulandi: bu yerga yangi bizneslar keladi.',
        ads: '✅ Guruh ulandi: bu yerga yangi reklama vazifalari keladi.'
      }[which] || '✅ Guruh ulandi: bu yerga yangi blogerlar, bizneslar va reklama vazifalari keladi.',
      '',
      'Tasdiqlash tugmalarini guruhning istalgan a’zosi bosa oladi, shuning uchun guruhga faqat jamoangizni qo‘shing.',
      '',
      '/moderatsiya — tasdiq kutayotgan profillar'
    ].join('\n'),
  groupHelp:
    'Guruhni ulash uchun:\n/ulash — hammasi shu guruhga\n/ulash bloger — yangi blogerlar\n/ulash biznes — yangi bizneslar\n/ulash vazifa — yangi reklama vazifalari\n\n/moderatsiya — tasdiq kutayotgan profillar',
  groupNotAdmin: 'Guruhni faqat Miqyos adminlari ulay oladi.',
  adminPanel:
    '🔐 Admin panelga kirish havolasi tayyor. U 10 daqiqa ichida bir marta ishlaydi va brauzerni 30 kun eslab qoladi.\n\nHavolani hech kimga bermang.',
  adminPanelButton: '🔐 Admin panelni ochish',
  crmLink: '📇 Miqyos CRM. Login va parolingiz bilan kiring.',
  crmButton: '📇 CRM’ni ochish',
  adminNewCampaign: (c) =>
    [
      '#Yangi_elon',
      '📢 <b>Yangi reklama vazifasi</b>',
      `«${esc(c.title)}» · ${esc(catLabel(c.category, 'uz'))}`,
      `🏪 ${esc(c.business_name)} (${mention(c.business_id, c.business_contact)})`,
      `${c.deal_type === 'money' ? '💵 Pullik · to‘lov' : '🤝 Barter · mahsulot qiymati'}: ${fmtNum(c.value)} so‘m`,
      `📱 ${esc(String(c.platforms).split(',').join(', '))}`,
      ugcLine(c, 'uz'),
      `📝 ${esc(c.format)} · ${c.slots} o‘rin · ${c.days} kun`,
      regionLine(c.region, 'uz'),
      c.description ? `\n${esc(c.description)}` : '',
      c.moderation === 'pending' ? '\n⏳ Moderatsiyada: tasdiqlangach blogerlarga ko‘rinadi.' : ''
    ].filter(Boolean).join('\n').trim(),
  adminNewImage: (c) =>
    `#Elon_rasmi\n🖼 <b>Reklama vazifasiga rasm qo‘shildi</b>\n«${esc(c.title)}» · 🏪 ${esc(c.business_name)} (${mention(c.business_id, c.business_contact)})${c.moderation === 'pending' ? '\n\n⏳ Moderatsiyada: tasdiqlangach blogerlarga ko‘rinadi.' : ''}`,
  adApproved: (name) => `✅ <b>Vazifa tasdiqlandi</b> · ${esc(name)}`,
  adRejected: (name) => `❌ <b>Vazifa rad etildi</b> · ${esc(name)}`,
  toBusinessAdPending: (title) =>
    `⏳ «${esc(title)}» reklama vazifangiz moderatsiyaga yuborildi. Jamoamiz tasdiqlagach blogerlar uni ilovada ko‘radi.`,
  toBusinessAdApproved: (title) => `✅ «${esc(title)}» reklama vazifangiz tasdiqlandi. Endi blogerlar uni ilovada ko‘radi.`,
  toBusinessAdRejected: (title) =>
    `«${esc(title)}» reklama vazifangiz tasdiqlanmadi. Shartlar va rasmni tekshirib, yangi vazifa joylashingiz mumkin.`,
  // Yangi vazifa haqida blogerga xabar (src/broadcast.js)
  newAdForBlogger: (c) =>
    [
      '🆕 <b>Sizga mos yangi reklama vazifasi</b>',
      '',
      [
        `«${esc(c.title)}» · ${esc(catLabel(c.category, 'uz'))}`,
        `🏪 ${esc(c.business_name)}`,
        c.deal_type === 'money' ? `💵 Pullik reklama: har bir blogerga ${fmtNum(c.value)} so‘m` : `🤝 Barter: ${fmtNum(c.value)} so‘mlik mahsulot yoki xizmat bepul beriladi. <b>Pul to‘lanmaydi</b>`,
        ugcLine(c, 'uz'),
        `📝 ${esc(c.format)} · ${c.days} kun`,
        regionLine(c.region, 'uz'),
        c.min_followers > 0 ? `👥 ${fmtNum(c.min_followers)}+ obunachi` : '',
        c.min_views > 0 ? `👁 Kamida ${fmtNum(c.min_views)} o‘rtacha ko‘rish` : ''
      ].filter(Boolean).join('\n'),
      '',
      'Batafsil ko‘rish va so‘rov yuborish uchun pastdagi tugmani bosing.'
    ].join('\n'),
  // Yangi tasdiqlangan blogerga hozir ochiq mos vazifalar (services.js dagi sendOpenAds)
  openAdsForBlogger: (ads, total) =>
    [
      `📢 <b>Sizga mos ochiq reklama vazifalari: ${total} ta</b>`,
      '',
      ads
        .map((c, i) => `${i + 1}. «${esc(c.title)}»\n🏪 ${esc(c.business_name)} · ${c.deal_type === 'money' ? '💵 Pullik' : '🤝 Barter'}${ugcTag(c, 'uz')}: ${fmtNum(c.value)} ${c.deal_type === 'money' ? 'so‘m' : 'so‘mlik mahsulot yoki xizmat (pul berilmaydi)'}`)
        .join('\n\n'),
      total > ads.length ? `\n…va yana ${total - ads.length} ta. Hammasi ilovada.` : '',
      '',
      'Batafsil ko‘rish va so‘rov yuborish uchun vazifa tugmasini bosing. Yangi mos vazifa chiqsa, shu yerga xabar keladi.'
    ].filter((s, i) => s !== '' || i !== 3).join('\n'),
  openAdButton: (title) => `👀 ${title.length > 40 ? `${title.slice(0, 39)}…` : title}`,
  allAdsButton: '📋 Barcha vazifalar',
  viewAd: '👀 Vazifani ko‘rish',
  notifyOffButton: '🔕 Bunday xabarlarni o‘chirish',
  notifyOnButton: '🔔 Xabarlarni yoqish',
  notifyOff: '🔕 Yangi vazifalar haqidagi xabarlar o‘chirildi. Qayta yoqish uchun /xabarlar yuboring.',
  notifyOn: '🔔 Xabarlar yoqildi: sizga mos yangi reklama vazifasi chiqsa, shu yerga xabar keladi.',
  notifyStatus: (on) =>
    `${on ? '🔔 Sizga mos yangi reklama vazifalari haqida xabarlar <b>yoqilgan</b>.' : '🔕 Yangi reklama vazifalari haqida xabarlar <b>o‘chirilgan</b>.'}\n\nMos vazifa: platformangiz, auditoriyangiz hududi (yoki butun O‘zbekiston) va obunachilar talabi to‘g‘ri keladi.`,
  notifyBloggersOnly: 'Bu sozlama blogerlar uchun.',
  imageSaved: (title) => `🖼 «${esc(title)}» reklama vazifasiga rasm qo‘shildi. Blogerlar uni ilovada ko‘radi.`,
  adminClose: '🚫 Vazifani yopish',
  adminClosed: '🚫 <b>Siz yopdingiz.</b>',
  adminAlreadyClosed: 'Vazifa allaqachon yopilgan.',
  toBusinessClosed: (title) =>
    `«${esc(title)}» reklama vazifangiz moderator tomonidan yopildi. Savollar bo‘lsa, shu botga yozing.`,
  toBusinessPosted: (title) =>
    `📣 Miqyos jamoasi sizning nomingizdan «${esc(title)}» reklama vazifasini joyladi. Uni ilovadagi "Mening vazifalarim" bo‘limida ko‘ring. Blogerlarning so‘rovlari sizga keladi. Savollar bo‘lsa, shu botga yozing.`,
  toBusinessEdited: (title) =>
    `✏️ «${esc(title)}» reklama vazifangiz moderator tomonidan tahrirlandi. Yangi ko‘rinishini ilovadagi "Mening vazifalarim" bo‘limida ko‘ring. Savollar bo‘lsa, shu botga yozing.`,
  // Telegram profili va telefon raqami faqat qabul qilingach ko'rsatiladi (statusAccepted)
  newApplication: (a, decided = false) =>
    [
      '🆕 <b>Yangi so‘rov</b>',
      `Reklama vazifasi: «${esc(a.title)}»`,
      '',
      ...[
        `👤 ${esc(a.blogger_name)}${a.stats_file_id ? ' · ✅ Tasdiqlangan' : ''}${videoStyleTag(a.video_style, 'uz')}`,
        a.done_count ? `🤝 Miqyosda ${a.done_count} ta ish bajargan${a.avg_rating ? ` · ★ ${a.avg_rating}` : ''}` : '',
        profileLine(a.platform, a.profile),
        `👥 ${followersLabel(a.followers)} obunachi`,
        ...viewsLines(a, 'uz'),
        `🏷 ${esc(nicheLabel(a.niche, 'uz'))}`,
        audienceLine(a.region, 'uz'),
        a.stats_file_id ? '📊 Statistika skrinshoti — rasmda' : ''
      ].filter(Boolean),
      a.message ? `\n💬 ${esc(a.message)}` : '',
      decided ? '' : '\n🔒 Blogerning Telegrami va telefon raqami so‘rovni qabul qilganingizdan keyin ko‘rinadi.'
    ].join('\n').trim(),
  // Jamoa boshqaradigan biznes (src/managed.js): so'rov va natija jamoaga keladi
  managedHead: (a) =>
    `#Jamoa_biznesi\n🏪 <b>${esc(a.company)}</b>: ${esc(a.business_contact)}, ${esc(formatPhone(a.business_phone))}\nBiznes bilan gaplashib, uning nomidan javob bering.\n`,
  managedAccepted: (a) =>
    [
      '✅ <b>Qabul qilindi.</b> Blogerga biznesning telefoni yuborildi. Biznesga bloger kontaktini bering:',
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}`,
      `📞 ${esc(formatPhone(a.blogger_phone))}`
    ].join('\n'),
  errNotManaged: 'Bu biznesni endi jamoa boshqarmaydi: egasi o‘zi javob beradi.',
  claimGone: 'Bu havola eskirgan yoki ishlatilgan. Yangi havola so‘rang: @Miqyos_menejer',
  claimRefused: (why) =>
    why === 'blogger'
      ? 'Siz bloger sifatida ro‘yxatdan o‘tgansiz. Havolani biznesning boshqa Telegram akkauntidan oching.'
      : 'Profilingiz tasdiqlanmagan, biznesni qabul qila olmaysiz. Miqyos menejeriga yozing: @Miqyos_menejer',
  claimPreview: (b, url) =>
    `🏪 <b>${esc(b.company)}</b>\n🏷 ${esc(catLabel(b.category, 'uz'))}\n\nMiqyos jamoasi shu biznesni platformaga kiritgan. Qabul qilsangiz, uning vazifalari va so‘rovlarini shu Telegram akkauntdan o‘zingiz boshqarasiz.\n\nDavom etib, <a href="${esc(url)}">maxfiylik siyosati</a>ga rozilik bildirasiz.`,
  claimAccept: '✅ Ha, bu mening biznesim',
  claimDone: (company, ads, waiting) =>
    `🎉 <b>${esc(company)}</b> endi sizniki.\n\nVazifalar: ${ads} ta${waiting ? `\nJavobingizni kutayotganlar: ${waiting} ta` : ''}\n\nYangi so‘rovlar endi shu botga keladi.`,
  claimNotice: (company, u) =>
    `🤝 <b>${esc(company)}</b> egasiga topshirildi: ${mention(u.tg_id, u.first_name || u.name || '')}${at(u.username)}. Endi uni biznesning o‘zi boshqaradi.`,
  accept: '✅ Qabul qilish',
  reject: '❌ Rad etish',
  remindPending: (n) =>
    `⏳ <b>${n} ta so‘rov javobingizni kutyapti.</b>\n\nBloger kutib qolmasin: qabul qiling yoki rad eting.`,
  remindManagedPending: (company, n) => `#Jamoa_biznesi\n⏳ <b>${esc(company)}</b>: ${n} ta so‘rov 2 kundan beri javobsiz. Admin panelda javob bering.`,
  remindPost: (title, ugc = false) =>
    ugc
      ? `⏳ <b>«${esc(title)}» vazifasi muddati o‘tdi.</b>\n\nVideo tayyor bo‘lsa, uni shu botga yuboring (videoni o‘z sahifangizga joylamang). Kechikayotgan bo‘lsangiz, biznesga xabar bering.`
      : `⏳ <b>«${esc(title)}» vazifasi muddati o‘tdi.</b>\n\nReklamani joylagan bo‘lsangiz, post havolasini ilovada yuboring. Kechikayotgan bo‘lsangiz, biznesga xabar bering.`,
  remindReview: (a) =>
    `⏳ <b>Natija tekshiruvingizni kutyapti</b>\nReklama vazifasi: «${esc(a.title)}»\n👤 ${esc(a.blogger_name)}\n\n${a.content_mode === 'ugc' ? 'Videoni ko‘rib, «Bajarildi» yoki «Tuzatish kerak»' : 'Postni ko‘rib, «Bajarildi» yoki «Muammo bor»'} tugmasini bosing.`,
  remindReg: '👋 <b>Ro‘yxatdan o‘tishingiz tugallanmagan.</b>\n\nBir necha savol qoldi. To‘xtagan joyingizdan davom eting.',
  remindReg2: (step, platform) =>
    [
      '⏰ <b>Ro‘yxatdan o‘tishni tugatishga oz qoldi</b>',
      '',
      {
        lang: 'Bitta tanlov qoldi: bloger yoki biznes. Hammasi 2–3 daqiqa oladi.',
        role: 'Bitta tanlov qoldi: bloger yoki biznes. Hammasi 2–3 daqiqa oladi.',
        name: 'Ismingizni yozing, keyin bir necha oddiy savol. Hammasi 2–3 daqiqa oladi.',
        profile: `${esc(platform || 'Profil')} havolangizni yuboring. To‘liq havola ham, @username ham bo‘ladi.`,
        stats: 'Statistika skrinshoti majburiy emas. Hozir vaqt bo‘lmasa, «Keyinroq yuboraman» tugmasini bosing va davom eting.',
        stats_geo: 'Hududlar skrinshoti majburiy emas. Hozir vaqt bo‘lmasa, «Keyinroq yuboraman» tugmasini bosing va davom eting.',
        phone: 'Oxirgi qadam qoldi: «📱 Raqamni yuborish» tugmasini bosing yoki raqamingizni yozing (masalan, 90 123 45 67).'
      }[step] || 'Bir necha savol qoldi, hammasi 2–3 daqiqa oladi.',
      '',
      'Pastdagi tugmani bosing, to‘xtagan joyingizdan davom etasiz.'
    ].join('\n'),
  resumeReg: '▶️ Davom ettirish',
  openRequests: '📋 Barcha so‘rovlar',
  statusAccepted: (a) =>
    [
      '✅ <b>Qabul qilindi.</b> Bloger bilan bog‘laning:',
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}`,
      `📞 ${esc(formatPhone(a.blogger_phone))}`,
      '',
      a.content_mode === 'ugc'
        ? '🛡 Bloger videoni topshirgach, havola shu botga keladi: videoni yuklab olib, tekshirib, «Bajarildi» deb tasdiqlaysiz.'
        : '🛡 Bloger reklamani joylagach, post havolasi shu botga keladi: tekshirib, «Bajarildi» deb tasdiqlaysiz.'
    ].join('\n'),
  statusRejected: '❌ <b>Rad etildi.</b>',
  campaignFilled: (title) => `🏁 <b>${esc(title)}</b>\nBarcha o‘rinlar to‘ldi, vazifa yopildi.`,
  decidedAccepted: 'Qabul qilindi',
  decidedRejected: 'Rad etildi',
  toBloggerAccepted: (a) =>
    [
      '🎉 <b>So‘rovingiz qabul qilindi!</b>',
      `Reklama vazifasi: «${esc(a.title)}»`,
      '',
      'Biznes bilan bog‘laning:',
      `🏪 ${esc(a.company)}`,
      `👤 ${mention(a.business_id, a.business_contact)}${at(a.business_username)}`,
      `📞 ${esc(formatPhone(a.business_phone))}`,
      '',
      `Kelishilgan format: ${esc(a.format)}.`,
      a.deal_type === 'money'
        ? `💵 To‘lov: ${fmtNum(a.value)} so‘m. Uni biznes sizga bevosita to‘laydi, muddatini oldindan kelishib oling. Miqyos pulni ushlamaydi.`
        : `🤝 Barter: biznes sizga ${fmtNum(a.value)} so‘mlik mahsulot yoki xizmatni bepul beradi. Pul to‘lanmaydi.`,
      '',
      a.content_mode === 'ugc'
        ? `🎬 <b>UGC video:</b> videoni o‘z sahifangizga joylamang, biznesga topshiring. Ishlatish muddati: ${Number(a.usage_months) || 0} oy${a.ads_allowed ? ', pullik reklamada ham ishlatiladi' : ''}. Video talablari: ${specText(a, 'uz')}. Tayyor bo‘lgach, videoni shu botga yuboring: «🎬 Videoni yuborish» tugmasini bosing yoki videoni chatga tashlang. Biznes «Bajarildi» deb tasdiqlaydi yoki tuzatish so‘raydi.`
        : '🛡 <b>Xavfsiz hamkorlik:</b> reklamani joylagach, ilovadagi «So‘rovlarim» bo‘limida post havolasini yuboring. Biznes «Bajarildi» deb tasdiqlaydi va hamkorlik Miqyos saytidagi keyslarda chiqadi.',
      '',
      '⚠️ Biznes mahsulot bermasa yoki javob bermasa, «So‘rovlarim» bo‘limida «Biznes bilan muammo» tugmasini bosing.'
    ].join('\n'),
  unansweredClosed: (name, titles) =>
    [
      `👋 Assalomu alaykum${name ? `, ${esc(name)}` : ''}!`,
      '',
      'Quyidagi reklama vazifalariga yuborgan so‘rovlaringizga vazifa beruvchilardan javob bo‘lmadi. Javobsiz kutib qolmasligingiz uchun ularni yopdik:',
      ...titles.map((t) => `• «${esc(t)}»`),
      '',
      'Bu sizga yoki sahifangizga berilgan baho emas.',
      '',
      '🤝 Biz biznes egalari bilan gaplashyapmiz, tez orada vazifalar ko‘payadi. Iltimos, biroz kuting.',
      '',
      'Sabringiz uchun rahmat! 💙',
      'Miqyos jamoasi'
    ].join('\n'),
  toBloggerRejected: (a) => `So‘rovingiz rad etildi.\nReklama vazifasi: «${esc(a.title)}»\n\nIlovada boshqa reklama vazifalari ham bor.`,
  // Xavfsiz hamkorlik: natija (src/results.js)
  resultSubmitted: (a, again = false) =>
    [
      again ? '🔁 <b>Bloger natijani qayta yubordi</b>' : a.content_mode === 'ugc' ? '📬 <b>Bloger videoni topshirdi</b>' : '📬 <b>Bloger reklamani joyladi</b>',
      `Reklama vazifasi: «${esc(a.title)}»`,
      `👤 ${esc(a.blogger_name)}`,
      a.result_file_id ? '🎬 Video yuqoridagi xabarda. Ko‘rinmasa, «Videoni qayta yuborish» ni bosing.' : `🔗 ${esc(a.post_url)}`,
      ...(a.result_views != null ? [`👁 Ko‘rishlar: ${fmtNum(a.result_views)}`] : []),
      ...(a.result_note ? [`💬 ${esc(a.result_note)}`] : []),
      '',
      a.content_mode === 'ugc'
        ? `${a.result_file_id ? 'Videoni ko‘rib tekshiring' : 'Videoni yuklab oling (havola keyinroq o‘chib qolishi mumkin) va tekshiring'}. Hammasi kelishilgandek bo‘lsa, «Bajarildi» ni bosing. Tuzatish kerak bo‘lsa, «Tuzatish kerak» ni bosing va blogerga yozing. Bu video saytdagi keyslarda chiqmaydi.`
        : 'Postni tekshiring. Hammasi kelishilgandek bo‘lsa, «Bajarildi» ni bosing: hamkorlik Miqyos saytidagi keyslarda chiqadi. Ilovada fikringizni ham yozib qoldirishingiz mumkin.'
    ].join('\n'),
  resultConfirm: '✅ Bajarildi',
  resultDispute: '⚠️ Muammo bor',
  resultOpenPost: '🔗 Postni ochish',
  resultOpenVideo: '🎬 Videoni ochish',
  resultReviseUgc: '✏️ Tuzatish kerak',
  // UGC video fayli (src/ugcvideo.js): bloger videoni shu botga yuboradi
  resultResendVideo: '🎬 Videoni qayta yuborish',
  resultVideoCaption: (a) => `🎬 «${esc(a.title)}» · 👤 ${esc(a.blogger_name)}`,
  ugcSendVideo: '🎬 Videoni yuborish',
  ugcSendAnother: '🎬 Boshqa video yuborish',
  ugcVideoPrompt: (a) =>
    `🎬 <b>«${esc(a.title)}»</b> uchun tayyor videoni shu chatga yuboring.\n\nSifati buzilmasligi uchun <b>fayl sifatida</b> yuborgan ma’qul (📎 → Fayl). Izoh yozmoqchi bo‘lsangiz, video ostiga yozing.`,
  ugcVideoSent: (a) =>
    `✅ <b>Video biznesga yuborildi</b>\nReklama vazifasi: «${esc(a.title)}» · 🏪 ${esc(a.company)}\n\nBiznes tekshirib, «Bajarildi» deydi yoki tuzatish so‘raydi. Boshqa variantini yubormoqchi bo‘lsangiz, pastdagi tugmani bosing.`,
  ugcChoose: 'Bu video qaysi vazifa uchun? Tanlang:',
  ugcNoOpen: 'Hozir video kutayotgan UGC so‘rovingiz yo‘q. Video faqat biznes so‘rovingizni qabul qilgan UGC vazifa uchun yuboriladi.',
  ugcNotVideo: 'Bu video emas. UGC vazifa uchun videoni (MP4 yoki MOV) shu chatga yuboring.',
  ugcVideoGone: 'Bu so‘rovga video yuborib bo‘lmaydi: natija tasdiqlangan yoki so‘rov topilmadi.',
  ugcVideoResent: 'Video yuborildi.',
  ugcVideoFail: 'Videoni yuborib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.',
  resultConfirmedLineUgc: '✅ <b>Siz tasdiqladingiz.</b> Video sizniki, ishlatish muddatiga rioya qiling.',
  resultConfirmedShort: 'Tasdiqlandi. Rahmat!',
  resultDisputedShort: 'Blogerga va Miqyos jamoasiga xabar berildi.',
  resultConfirmedLine: '✅ <b>Siz tasdiqladingiz.</b> Keys saytga qo‘shildi.',
  resultDisputedLine: '⚠️ <b>Muammo bor deb belgiladingiz.</b> Bloger tuzatib qayta yuboradi, Miqyos jamoasi ham yordam beradi.',
  errResultDecided: 'Bu natija bo‘yicha qaror allaqachon qabul qilingan.',
  errResultMissing: 'Bloger hali natija yubormagan.',
  toBloggerResultConfirmed: (a, link) =>
    [
      '🎉 <b>Biznes natijani tasdiqladi!</b>',
      `Reklama vazifasi: «${esc(a.title)}» · 🏪 ${esc(a.company)}`,
      ...(a.review ? ['', `💬 Biznes fikri: «${esc(a.review)}»`] : []),
      ...(link ? ['', `Hamkorlik Miqyos saytidagi keyslarda: ${esc(link)}`] : [])
    ].join('\n'),
  toBloggerResultDisputed: (a) =>
    [
      '⚠️ <b>Biznes natija bo‘yicha muammo borligini aytdi</b>',
      `Reklama vazifasi: «${esc(a.title)}» · 🏪 ${esc(a.company)}`,
      ...(a.dispute_note ? [`💬 ${esc(a.dispute_note)}`] : []),
      '',
      a.content_mode === 'ugc'
        ? 'Biznes bilan bog‘lanib, nimani tuzatish kerakligini aniqlang. Tuzatgach, videoni shu botga qayta yuboring.'
        : 'Biznes bilan bog‘lanib, kelishilgan formatni tekshiring. Tuzatgach, ilovadagi «So‘rovlarim» bo‘limidan post havolasini qayta yuboring. Savol bo‘lsa, shu botga yozing.'
    ].join('\n'),
  caseNew: (a, link) =>
    [
      '#Keys',
      '🏆 <b>Yangi keys: biznes natijani tasdiqladi</b>',
      `«${esc(a.title)}» · 🏪 ${esc(a.company)}`,
      `👤 ${esc(a.blogger_name)} · ${esc(a.platform || '')}`,
      `🔗 ${esc(a.post_url)}`,
      ...(a.result_views != null ? [`👁 ${fmtNum(a.result_views)}`] : []),
      ...(a.review ? [`💬 ${esc(a.review)}`] : []),
      ...(link ? ['', `🌐 Saytda: ${esc(link)}`] : [])
    ].join('\n'),
  caseDisputed: (a) =>
    [
      '#Muammo',
      '⚠️ <b>Biznes natija bo‘yicha muammo bor dedi</b>',
      `«${esc(a.title)}»`,
      `🏪 ${esc(a.company)}: ${mention(a.business_id, a.business_contact)}${at(a.business_username)}, ${esc(formatPhone(a.business_phone))}`,
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}, ${esc(formatPhone(a.blogger_phone))}`,
      `🔗 ${esc(a.post_url)}`,
      ...(a.dispute_note ? [`💬 ${esc(a.dispute_note)}`] : []),
      '',
      'Ikki tomon bilan bog‘lanib, kelishmovchilikni hal qiling.'
    ].join('\n'),
  complaintReasons: {
    no_product: 'Mahsulot yoki pul berilmadi',
    no_answer: 'Javob bermayapti',
    extra_demand: 'Vazifada yo‘q narsa so‘radi',
    other: 'Boshqa'
  },
  complaintBlock: '🚫 Biznesni bloklash',
  caseComplaint(a) {
    return [
      '#Shikoyat',
      '🚩 <b>Bloger biznes ustidan shikoyat qildi</b>',
      `«${esc(a.title)}»`,
      `🏪 ${esc(a.company)}: ${mention(a.business_id, a.business_contact)}${at(a.business_username)}, ${esc(formatPhone(a.business_phone))}`,
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}, ${esc(formatPhone(a.blogger_phone))}`,
      `❗️ ${this.complaintReasons[a.complaint_reason]}`,
      ...(a.complaint_note ? [`💬 ${esc(a.complaint_note)}`] : []),
      '',
      'Biznesga avtomatik xabar bormadi. Avval ikki tomon bilan gaplashib tekshiring.'
    ].join('\n');
  },
  caseHide: '🙈 Saytdan yashirish',
  caseShow: '👁 Saytda ko‘rsatish',
  caseHiddenShort: 'Keys saytdan yashirildi.',
  caseShownShort: 'Keys saytda yana ko‘rinadi.',
  errAlreadyDecided: 'Bu so‘rov bo‘yicha qaror allaqachon qabul qilingan.',
  errCampaignFull: 'Bu reklama vazifasida bo‘sh o‘rin qolmagan.',
  errNotFound: 'So‘rov topilmadi.',
  stats: (s) =>
    `📊 <b>Statistika</b>\nBizneslar: ${s.businesses}\nBlogerlar: ${s.bloggers}\nModeratsiyada: ${s.pending} profil, ${s.pending_ads} vazifa\nFaol vazifalar: ${s.active}\nSo‘rovlar: ${s.applications} (qabul qilingan: ${s.accepted})`,
  summaryBusiness: (u) =>
    `🏪 ${esc(u.company)}\n👤 ${esc(u.name)}\n🏷 ${esc(catLabel(u.category, 'uz'))}${u.region ? `\n${regionLine(u.region, 'uz')}` : ''}\n📞 ${esc(formatPhone(u.phone))}`,
  summaryBlogger: (u) =>
    [
      `👤 ${esc(u.name)}`,
      profileLine(u.platform, u.profile),
      `👥 ${followersLabel(u.followers)} obunachi`,
      ...viewsLines(u, 'uz'),
      `🏷 ${esc(nicheLabel(u.niche, 'uz'))}`,
      videoStyleLine(u.video_style, 'uz'),
      audienceLine(u.region, 'uz'),
      `📊 Statistika: ${u.stats_file_id ? 'yuborildi ✅' : 'yuborilmadi'}`,
      u.platform === 'Instagram' ? `📍 Hududlar rasmi: ${u.stats2_file_id ? 'yuborildi ✅' : 'yuborilmadi'}` : '',
      `📞 ${esc(formatPhone(u.phone))}`
    ].filter(Boolean).join('\n'),
  commands: [
    { command: 'start', description: 'Ro‘yxatdan o‘tish yoki bosh menyu' },
    { command: 'app', description: 'Ilovani ochish' },
    { command: 'xabarlar', description: 'Yangi vazifalar haqida xabarlar' },
    { command: 'qoidalar', description: 'Hamkorlik qoidalari' },
    { command: 'video', description: 'Vazifa qanday joylanadi (video)' },
    { command: 'lang', description: 'Tilni o‘zgartirish' },
    { command: 'privacy', description: 'Maxfiylik siyosati' },
    { command: 'help', description: 'Yordam' }
  ],
  // Moderatsiya guruhida ko'rinadigan buyruqlar
  groupCommands: [
    { command: 'ulash', description: 'Guruhni moderatsiya uchun ulash (adminlar)' },
    { command: 'moderatsiya', description: 'Tasdiq kutayotgan profillar' },
    { command: 'stats', description: 'Statistika' },
    { command: 'korishlar', description: 'Keyslar ko‘rishlarini yangilash' }
  ],
  description:
    'Miqyos — bizneslar va blogerlar uchun reklama platformasi: barter yoki pul. Bizneslar reklama vazifasi joylaydi, blogerlar so‘rov yuboradi, javoblar shu botga keladi.',
  shortDescription: 'Bizneslar va blogerlar: barter yoki pullik reklama.',

  // Eski bot (oldbot.js) yangi botga yo'naltiradi
  botMoved: (username) =>
    `Miqyos boti yangi manzilga ko‘chdi: <b>@${esc(username)}</b>\n\nMa’lumotlaringiz saqlangan, qayta ro‘yxatdan o‘tish shart emas. Pastdagi tugmani bosing va yangi botda «Start» ni bosing. Yangi vazifalar va javoblar endi o‘sha botga keladi.`,
  botMovedButton: '➡️ Yangi botga o‘tish',
  botMovedShort: (username) => `Bot @${username} ga ko‘chdi. O‘sha botni oching.`,
  oldBotDescription: (username) =>
    `Miqyos boti @${username} ga ko‘chdi. Ma’lumotlaringiz saqlangan: yangi botni oching va «Start» ni bosing.`,
  oldBotShortDescription: (username) => `Miqyos boti @${username} ga ko‘chdi.`
};

const ru = {
  chooseLang: uz.chooseLang,
  notShop: NOT_SHOP.ru,
  welcome: (url) =>
    `Добро пожаловать в <b>Miqyos</b>!\n\nЗдесь бизнес и блогеры сотрудничают: 🤝 бартер (за товар или услугу) или 💵 платная реклама.\n\nПродолжая, вы соглашаетесь с <a href="${esc(url)}">политикой конфиденциальности</a>.\n\nКто вы?`,
  roleBusiness: '🏪 У меня бизнес',
  roleBlogger: '📸 Я блогер',
  welcomeAs: (role, url) =>
    `Добро пожаловать в <b>Miqyos</b>! Регистрация для ${role === 'business' ? 'бизнеса' : 'блогера'}: ответьте на несколько вопросов.\n\n${role === 'business' ? `${NOT_SHOP.ru}\n\n` : ''}Продолжая, вы соглашаетесь с <a href="${esc(url)}">политикой конфиденциальности</a>.`,
  askName: 'Напишите ваше имя:',
  askCompany: 'Напишите название магазина или компании:',
  askCategory: 'К какой сфере относится ваш бизнес?',
  askCategoryType: 'Выберите точный вид:',
  askPlatform: 'Выберите основную соцсеть:',
  askProfile: (platform) =>
    `${PLATFORM_ICON[platform] || '🔗'} Отправьте ссылку на ${platform === 'Instagram' || platform === 'TikTok' ? 'ваш профиль' : 'ваш канал'} в ${esc(platform)}.\n\nНапример: ${EXAMPLE[platform] || 'https://…'}`,
  askReach: (platform) =>
    platform === 'Instagram'
      ? '📱 Сколько в среднем просмотров набирают ваши сторис?'
      : `👁 Сколько в среднем просмотров набирают ваши ${platform === 'Telegram' ? 'посты' : 'видео'}?`,
  askStats: (platform) =>
    [
      '📊 Отправьте скриншот статистики аудитории (по желанию, но рекомендуем). Кто отправит, получает отметку ✅ «Подтверждён», показывается в откликах первым, и бизнесы выбирают таких чаще.',
      '',
      {
        Instagram: 'Фото 1: Instagram → Профессиональная панель («Ваша панель») → «Главная», период — 30 дней. На скриншоте должны быть просмотры, подписчики и прирост. Следующим шагом попросим скриншот городов.',
        TikTok: 'TikTok → Аналитика → Подписчики. На скриншоте должны быть пол, возраст и регионы (города).',
        YouTube: 'YouTube Studio → Аналитика → Аудитория. На скриншоте должны быть возраст, пол и география.',
        Telegram: 'Telegram → канал → Статистика. На скриншоте должны быть рост подписчиков и средние просмотры постов.'
      }[platform] || '',
      '',
      'Смотрите образец выше. Если сейчас нет времени, нажмите «Отправлю позже»: скриншот можно прислать в этот чат и потом.'
    ].join('\n'),
  askReels: '🎬 Сколько в среднем просмотров набирают ваши reels?',
  askPosts: '🖼 Сколько в среднем просмотров набирают ваши посты (фото и карусели)?',
  askAccounts:
    '📈 Охват: сколько аккаунтов увидели ваш контент за последние 30 дней?\n\nInstagram: Профессиональная панель → Статистика → «Охваченные аккаунты» (Accounts reached), последние 30 дней.',
  statsSkip: 'Отправлю позже',
  statsSample: (expect) =>
    ({
      overview: '👆 Образец 1: так должна выглядеть главная панель (цифры условные)',
      geo: '👆 Образец 2: так должны выглядеть подписчики по городам'
    })[expect] || '👆 Образец: так должна выглядеть ваша статистика',
  askStatsGeo:
    '📍 Теперь фото 2: из каких городов ваши подписчики.\n\nInstagram → Профессиональная панель → «Аудитория» → «Самые популярные места» → «Города». На скриншоте должны быть проценты по городам.\n\nСмотрите образец выше. Если сейчас нет времени, нажмите «Отправлю позже».',
  statsWrong: (expect, kind) =>
    [
      '❌ Этот скриншот не принят.',
      kind === 'sample'
        ? 'Это наш образец. Сделайте скриншот своей статистики.'
        : kind === 'geo_countries'
          ? 'На скриншоте страны (Узбекистан, Россия...). Нам нужно, из каких городов Узбекистана ваши подписчики: в блоке «Самые популярные места» нажмите «Города» (не «Страны») и пришлите этот экран.' + (expect === 'geo' ? ' Смотрите образец 2 выше.' : '')
          : {
            overview: 'Нужен экран: Instagram → Профессиональная панель → «Главная» (просмотры, подписчики, 30 дней). Смотрите образец 1 выше.',
            geo: 'Нужен экран: Instagram → Профессиональная панель → «Аудитория» → проценты по городам. Смотрите образец 2 выше.',
            any: 'Нужен экран статистики аудитории на вашей платформе. Смотрите образец выше.'
          }[expect],
      '',
      'Отправьте правильный скриншот или нажмите «Отправлю позже».'
    ].join('\n'),
  statsOtherSaved: (kind) =>
    kind === 'geo'
      ? '✅ Скриншот городов сохранён. Теперь отправьте фото 1: Профессиональная панель → «Главная» (просмотры, подписчики, 30 дней).'
      : '✅ Скриншот главной панели сохранён. Теперь отправьте скриншот городов: «Аудитория» → проценты по городам.',
  statsLateGeo: (hasMain) =>
    hasMain
      ? '✅ Спасибо! Скриншот городов добавлен в анкету.'
      : '✅ Скриншот городов добавлен в анкету. Для отметки «Подтверждён» отправьте и скриншот главной панели («Главная»).',
  statsWrongLate: (ig, kind) =>
    kind === 'sample'
      ? '❌ Это наш образец. Отправьте скриншот своей статистики.'
      : kind === 'geo_countries'
        ? '❌ На скриншоте страны. Нужно: «Аудитория» → «Самые популярные места» → «Города» (проценты по городам), не «Страны».'
        : ig
        ? '❌ Этот скриншот не принят как статистика. Нужен: Instagram → Профессиональная панель → «Главная» или «Аудитория» → проценты по городам.'
        : '❌ Этот скриншот не принят как статистика. Отправьте скриншот статистики аудитории на вашей платформе.',
  statsRetake:
    '📸 Ваше фото статистики не подходит: на нём не видно нужных цифр или они не совпадают с данными анкеты. Поэтому бизнесы его не увидят.\n\n'
    + 'Нажмите кнопку ниже и загрузите фото заново: главная страница профессиональной панели Instagram (подписчики, просмотры, 30 дней).',
  statsLate: '✅ Спасибо! Фото добавлено в вашу анкету. Прошедшее проверку фото бизнесы увидят с отметкой «Подтверждён».',
  sendStatsLater:
    '📊 В ближайшее время пришлите сюда скриншот статистики аудитории. Никакие кнопки нажимать не нужно, достаточно отправить само фото: оно добавится в вашу анкету.',
  verified: '✅ Подтверждён',
  backButton: '⬅️ Назад',
  backDone: 'Вернулись к предыдущему вопросу.',
  errStats: 'Пожалуйста, отправьте скриншот как фото или нажмите «Отправлю позже».',
  errStatsFile:
    '📎 Картинка пришла файлом (документом), такой мы сохранить не можем. Отправьте скриншот обычным фото из галереи: не через «Файл», и снимите галочку «Отправить без сжатия».',
  askFollowers: 'Сколько у вас подписчиков?',
  askNiche: 'Выберите тематику блога:',
  askVideoStyle: '🎬 <b>Как вы создаёте видео?</b>\n\nЕсли картинка или герой созданы с помощью AI, выберите «С помощью AI». Если AI нужен только для монтажа, субтитров или очистки звука, это «Снимаю вживую».\n\nБизнес увидит это в вашем отклике.',
  askBizRegion: '📍 В каком регионе находится ваш бизнес?',
  askRegion:
    '📍 В каком регионе ваша аудитория (большая часть подписчиков)?\n\nБизнес рекламируется для аудитории своего региона. Например, кафе в Самарканде ищет блогера с самаркандской аудиторией.',
  askPhone:
    'Последний шаг: отправьте номер телефона. Нажмите кнопку ниже 👇\n\nНомер увидит другая сторона только после того, как отклик будет принят.',
  phoneButton: '📱 Отправить номер',
  phoneSaved: '✓ Номер сохранён.',
  errName: 'Имя должно быть от 2 до 60 символов. Напишите ещё раз:',
  errCompany: 'Название должно быть от 2 до 80 символов. Напишите ещё раз:',
  errProfile: (platform) =>
    `Это не похоже на ссылку ${esc(platform)}. Отправьте ссылку или @username.\n\nНапример: ${EXAMPLE[platform] || 'https://…'}`,
  errProfileLink:
    'Это не ссылка на профиль: по ссылке на видео, пост или «поделиться» аккаунт не определить.\n\nОткройте свой профиль в Instagram и напишите сюда имя пользователя (username), оно вверху экрана.\n\nНапример: @dilnoza.blog',
  errPhone: 'Отправьте номер кнопкой ниже или напишите в формате +998 90 123 45 67.',
  errContactNotOwn: 'Пожалуйста, отправьте свой собственный номер.',
  useButtons: 'Пожалуйста, выберите один из вариантов выше.',
  staleButton: 'Эта кнопка устарела.',
  // Заявка на рекламу с сайта (lead.js)
  leadTitle: (id) => `📩 <b>Заявка на рекламу с сайта</b> #${id}`,
  leadName: 'Имя',
  leadBusiness: 'Бизнес',
  leadPhone: 'Телефон',
  leadCity: 'Город',
  leadDeal: 'Сотрудничество',
  leadDeals: { barter: 'бартер (за товар или услугу)', money: 'платная реклама', ugc: 'UGC-видео', unsure: 'пока не знает' },
  leadProduct: 'Что хочет рекламировать',
  leadComment: 'Комментарий',
  leadLangUz: 'Язык сайта: узбекский',
  leadLangRu: 'Язык сайта: русский',
  leadTgButton: 'Написать в Telegram',
  leadDoneButton: '✅ Связался',
  leadContacted: (name) => `✅ Связался: ${name}`,
  leadDoneOk: 'Отмечено',
  doneBusiness: (summary) =>
    `✅ <b>Регистрация завершена!</b>\n\n${summary}\n\nТеперь разместите рекламное задание в приложении. Блогеры увидят его и отправят отклики, а они придут в этот бот.`,
  doneBlogger: (summary) =>
    `✅ <b>Регистрация завершена!</b>\n\n${summary}\n\nСмотрите рекламные задания в приложении и откликайтесь на понравившиеся. Ответы придут в этот бот. Когда появится подходящее вам задание, мы напишем сюда.`,
  donePending: (summary) =>
    `✅ <b>Регистрация завершена!</b>\n\n${summary}\n\n⏳ <b>Ваш профиль на модерации.</b> Команда скоро его проверит и напишет результат сюда.`,
  pendingHome: '⏳ Ваш профиль на модерации. Когда его одобрят, мы напишем сюда.',
  approvedBusiness:
    '🎉 <b>Ваш профиль одобрен!</b>\n\nТеперь разместите в приложении предложение (задание) для блогеров:\n1. Выберите тип, бартер или платно, и напишите, что дадите блогеру или сколько заплатите.\n2. Блогеры отправят отклики (придут в этот бот), вы выбираете.\n3. Блогер выпускает Reels, Stories или пост и рекламирует вас.\n\n<b>Пример:</b> кафе даёт блогеру обед на 150 000 сум (или платит за рекламу деньгами), блогер снимает видео, а зрители приходят в кафе.\n\n⚠️ Здесь товары не продаются: задание адресовано блогерам, а не покупателям.',
  approvedBlogger:
    '🎉 <b>Ваш профиль одобрен!</b>\n\nСмотрите рекламные задания в приложении и откликайтесь на понравившиеся. Ответы придут в этот бот. Когда появится подходящее вам задание, мы напишем сюда.',
  approvedUgcBlogger:
    '🎉 <b>Ваш профиль одобрен: для UGC-видео!</b>\n\nСейчас вы можете откликаться в приложении на задания UGC-видео. Платная и бартерная реклама открывается от 500 подписчиков в Instagram. Когда наберёте 500, обновите данные в боте через «Обновить данные», и мы откроем доступ.',
  fullAccessOpened:
    '🎉 <b>Открыта платная и бартерная реклама!</b>\n\nТеперь можно откликаться на все задания в приложении.',
  modFullAccess: '🔓 Открыть полный доступ',
  modFullOpened: (name) => `🔓 <b>Полный доступ открыт</b> · ${esc(name)}`,
  ugcOnlyTag: '🎬 только UGC',
  sendPhotoButton: '📸 Отправить фото статистики',
  editMenu: '✏️ <b>Что хотите обновить?</b>\nОстальное не изменится.',
  editStats: '📊 Статистика (подписчики и просмотры)',
  editPhotoReplace: '📸 Заменить фото статистики',
  editLink: '🔗 Платформа и ссылка на профиль',
  editName: '👤 Имя',
  editNiche: '🎯 Тематика',
  editVideoStyle: '🎬 Как снимаю видео (вживую или AI)',
  videoStyleThanks: '✅ Спасибо, сохранили. Изменить позже: «Изменить данные» → «Как снимаю видео».',
  videoStyleAlready: 'Это уже указано в профиле. Изменить: «Изменить данные» → «Как снимаю видео».',
  editRegion: '📍 Регион',
  editPhone: '📱 Телефон',
  editCancel: '⬅️ Отмена',
  editSaved: (summary) => `✅ <b>Сохранено.</b>\n\n${summary}`,
  editRecheck: 'Ссылка на профиль изменилась, поэтому команда проверит его заново. Результат напишем сюда.',
  recheckQueued: '✅ Приняли. Проверим аккаунт ещё раз и, если одобрим, напишем сюда.',
  recheckWait: 'Ваш аккаунт в очереди или только что проверен. Если вы только что перешли на профессиональный аккаунт, нажмите кнопку ещё раз через 10 минут.',
  editResubmitHint: 'Когда будете готовы, нажмите «Отправить повторно».',
  rejectedNotice:
    'К сожалению, ваш профиль не одобрен.\n\nПроверьте данные (например, что ссылка на профиль верная и профиль открыт) и отправьте их повторно.',
  resubmit: '🔄 Отправить повторно',
  editProfile: '✏️ Изменить данные',
  openApp: '🚀 Открыть приложение',
  updateProfile: '✏️ Обновить данные',
  rulesButton: '📋 Правила',
  guideButton: '🎬 Как разместить задание?',
  menuReady: '👇 Кнопки меню внизу. Если они скрыты, нажмите значок справа в поле ввода.',
  menu: { app: '🏠 Главное меню', xabarlar: '🔔 Уведомления', qoidalar: '📋 Правила', lang: '🌐 Язык', privacy: '🔒 Конфиденциальность', help: '❓ Помощь', taklif: '📄 Коммерческое предложение', video: '🎬 Как разместить задание?' },
  guideCaption:
    '🎬 <b>Как разместить рекламное задание в боте?</b>\n\nВидеоинструкция на 2 минуты (на узбекском): «Мои задания» → «Новое», тип задания, заполнение формы и выбор блогера.\n\nЕсли есть вопросы: <a href="https://t.me/Miqyos_menejer">@Miqyos_menejer</a>',
  taklifCaption: '📄 <b>Коммерческое предложение Miqyos</b>\n\nЕсли есть вопросы: <a href="https://t.me/Miqyos_menejer">@Miqyos_menejer</a>',
  deleteBusiness: '🗑 Удалить бизнес',
  bizDeleteConfirm:
    'Ваш бизнес, все рекламные задания и отклики на них будут удалены навсегда. Затем вы зарегистрируетесь заново, и профиль снова пройдёт модерацию.\n\nПродолжить?',
  bizDeleteYes: '🗑 Да, удалить',
  bizDeleted: '🗑 Бизнес и все его данные удалены. Теперь зарегистрируйтесь заново.',
  errFinishRegistration: 'Сначала завершите регистрацию: ответьте на вопросы или отправьте /start.',
  errNotApproved: 'Ваш профиль ещё не одобрен.',
  home: (name) => `Здравствуйте, ${esc(name)}! Рекламные задания и отклики — в приложении.`,
  help:
    '<b>Miqyos</b> — рекламная платформа для бизнеса и блогеров: бартер или деньги.\n\n/start — регистрация или главное меню\n/app — открыть приложение\n/xabarlar — уведомления о новых заданиях (для блогеров)\n/lang — сменить язык\n/privacy — политика конфиденциальности\n/delete — удалить мои данные\n/help — помощь\n\n📸 Instagram: <a href="https://www.instagram.com/miqyos.uz/">@miqyos.uz</a>\n💬 Менеджер: <a href="https://t.me/Miqyos_menejer">@Miqyos_menejer</a>',
  notRegistered: 'Сначала пройдите регистрацию: /start',
  langSaved: 'Язык сохранён: Русский 🇷🇺',
  privacy: (url) => `Какие данные собираются и как используются: <a href="${esc(url)}">политика конфиденциальности</a>.\n\nЧтобы удалить свои данные, отправьте /delete.`,
  myId: (id) => `Ваш Telegram ID: <code>${Number(id)}</code>`,
  deleteConfirm: 'Ваш профиль, задания и отклики будут удалены навсегда. Отменить это нельзя. Удалить?',
  deleteYes: '🗑 Да, удалить',
  deleteNo: 'Отмена',
  deleted: 'Ваши данные удалены. Чтобы снова пользоваться ботом, отправьте /start.',
  deleteCancelled: 'Отменено. Ваши данные на месте.',
  modNew: (u, resubmitted = false) =>
    [
      u.role === 'business' ? '#Yangi_biznes' : '#Yangi_bloger',
      '',
      ...profileLines(u, 'ru'),
      '',
      resubmitted ? '⏳ На модерации (отправлен повторно)' : '⏳ На модерации'
    ].join('\n'),
  modUpdated: (u) =>
    [
      '#Profil_yangilandi',
      u.role === 'business' ? '🏪 Бизнес' : '📸 Блогер',
      '',
      ...profileLines(u, 'ru'),
      '',
      '✅ Профиль одобрен. Если данные не подходят, заблокируйте.'
    ].join('\n'),
  modApprove: '✅ Одобрить',
  modApproveUgc: '🎬 Только UGC',
  modReject: '❌ Отклонить',
  modBlock: '🚫 Заблокировать',
  modProfile: '🔗 Открыть профиль',
  geoButton: '📍 Скриншот городов',
  geoGone: 'Этого фото больше нет: блогер заменил или удалил скриншот.',
  modApproved: (name) => `✅ <b>Одобрено</b> · ${esc(name)}`,
  modRejected: (name) => `❌ <b>Отклонено</b> · ${esc(name)}`,
  modBlocked: (name) => `🚫 <b>Заблокировано</b> · ${esc(name)}`,
  modReplaced: '♻️ Старая карточка: профиль отправлен повторно, новая карточка ниже.',
  modAlready: 'Решение по этому профилю уже принято.',
  modGone: 'Пользователь не найден: возможно, профиль удалён.',
  modNoRights: 'Эта кнопка только для модераторов.',
  pendingNone: 'На модерации нет ни профилей, ни заданий.',
  pendingCount: (n) => `⏳ Профилей на модерации: ${n}. Самые ранние:`,
  pendingAdsCount: (n) => `⏳ Заданий на модерации: ${n}. Самые ранние:`,
  groupBound: (which) =>
    [
      {
        blogger: '✅ Группа подключена: сюда будут приходить новые блогеры.',
        business: '✅ Группа подключена: сюда будут приходить новые бизнесы.',
        ads: '✅ Группа подключена: сюда будут приходить новые рекламные задания.'
      }[which] || '✅ Группа подключена: сюда будут приходить новые блогеры, бизнесы и рекламные задания.',
      '',
      'Кнопки модерации может нажать любой участник группы, поэтому добавляйте в неё только свою команду.',
      '',
      '/moderatsiya — профили, ожидающие проверки'
    ].join('\n'),
  groupHelp:
    'Чтобы подключить группу:\n/ulash — всё в эту группу\n/ulash bloger — новые блогеры\n/ulash biznes — новые бизнесы\n/ulash vazifa — новые рекламные задания\n\n/moderatsiya — профили, ожидающие проверки',
  groupNotAdmin: 'Подключить группу могут только администраторы Miqyos.',
  adminPanel:
    '🔐 Ссылка для входа в админ-панель готова. Она работает один раз в течение 10 минут, браузер запомнит вход на 30 дней.\n\nНикому не передавайте ссылку.',
  adminPanelButton: '🔐 Открыть админ-панель',
  crmLink: '📇 Miqyos CRM. Войдите со своим логином и паролем.',
  crmButton: '📇 Открыть CRM',
  adminNewCampaign: (c) =>
    [
      '#Yangi_elon',
      '📢 <b>Новое рекламное задание</b>',
      `«${esc(c.title)}» · ${esc(catLabel(c.category, 'ru'))}`,
      `🏪 ${esc(c.business_name)} (${mention(c.business_id, c.business_contact)})`,
      `${c.deal_type === 'money' ? '💵 Оплата деньгами' : '🤝 Бартер · стоимость продукта'}: ${fmtNum(c.value)} сум`,
      `📱 ${esc(String(c.platforms).split(',').join(', '))}`,
      ugcLine(c, 'ru'),
      `📝 ${esc(c.format)} · мест: ${c.slots} · дней: ${c.days}`,
      regionLine(c.region, 'ru'),
      c.description ? `\n${esc(c.description)}` : '',
      c.moderation === 'pending' ? '\n⏳ На модерации: блогеры увидят после одобрения.' : ''
    ].filter(Boolean).join('\n').trim(),
  adminNewImage: (c) =>
    `#Elon_rasmi\n🖼 <b>К рекламному заданию добавлено фото</b>\n«${esc(c.title)}» · 🏪 ${esc(c.business_name)} (${mention(c.business_id, c.business_contact)})${c.moderation === 'pending' ? '\n\n⏳ На модерации: блогеры увидят после одобрения.' : ''}`,
  adApproved: (name) => `✅ <b>Задание одобрено</b> · ${esc(name)}`,
  adRejected: (name) => `❌ <b>Задание отклонено</b> · ${esc(name)}`,
  toBusinessAdPending: (title) =>
    `⏳ Ваше рекламное задание «${esc(title)}» отправлено на модерацию. После одобрения блогеры увидят его в приложении.`,
  toBusinessAdApproved: (title) => `✅ Ваше рекламное задание «${esc(title)}» одобрено. Теперь блогеры видят его в приложении.`,
  toBusinessAdRejected: (title) =>
    `Ваше рекламное задание «${esc(title)}» не одобрено. Проверьте условия и фото и разместите новое задание.`,
  newAdForBlogger: (c) =>
    [
      '🆕 <b>Новое подходящее вам задание</b>',
      '',
      [
        `«${esc(c.title)}» · ${esc(catLabel(c.category, 'ru'))}`,
        `🏪 ${esc(c.business_name)}`,
        c.deal_type === 'money' ? `💵 Платная реклама: каждому блогеру ${fmtNum(c.value)} сум` : `🤝 Бартер: бесплатно товар или услуга на ${fmtNum(c.value)} сум. <b>Деньги не платят</b>`,
        ugcLine(c, 'ru'),
        `📝 ${esc(c.format)} · дней: ${c.days}`,
        regionLine(c.region, 'ru'),
        c.min_followers > 0 ? `👥 от ${fmtNum(c.min_followers)} подписчиков` : '',
        c.min_views > 0 ? `👁 От ${fmtNum(c.min_views)} просмотров в среднем` : ''
      ].filter(Boolean).join('\n'),
      '',
      'Нажмите кнопку ниже, чтобы посмотреть подробности и откликнуться.'
    ].join('\n'),
  openAdsForBlogger: (ads, total) =>
    [
      `📢 <b>Открытые подходящие вам задания: ${total}</b>`,
      '',
      ads
        .map((c, i) => `${i + 1}. «${esc(c.title)}»\n🏪 ${esc(c.business_name)} · ${c.deal_type === 'money' ? '💵 Оплата' : '🤝 Бартер'}${ugcTag(c, 'ru')}: ${c.deal_type === 'money' ? `${fmtNum(c.value)} сум` : `товар или услуга на ${fmtNum(c.value)} сум (без денег)`}`)
        .join('\n\n'),
      total > ads.length ? `\n…и ещё ${total - ads.length}. Все — в приложении.` : '',
      '',
      'Нажмите на кнопку задания, чтобы посмотреть подробности и откликнуться. О новых подходящих заданиях мы напишем сюда.'
    ].filter((s, i) => s !== '' || i !== 3).join('\n'),
  openAdButton: (title) => `👀 ${title.length > 40 ? `${title.slice(0, 39)}…` : title}`,
  allAdsButton: '📋 Все задания',
  viewAd: '👀 Открыть задание',
  notifyOffButton: '🔕 Отключить такие уведомления',
  notifyOnButton: '🔔 Включить уведомления',
  notifyOff: '🔕 Уведомления о новых заданиях отключены. Чтобы включить снова, отправьте /xabarlar.',
  notifyOn: '🔔 Уведомления включены: когда появится подходящее задание, мы напишем сюда.',
  notifyStatus: (on) =>
    `${on ? '🔔 Уведомления о подходящих новых заданиях <b>включены</b>.' : '🔕 Уведомления о новых заданиях <b>отключены</b>.'}\n\nПодходящее задание: совпадают ваша платформа, регион аудитории (или весь Узбекистан) и требование по подписчикам.`,
  notifyBloggersOnly: 'Эта настройка для блогеров.',
  imageSaved: (title) => `🖼 Фото добавлено к рекламному заданию «${esc(title)}». Блогеры увидят его в приложении.`,
  adminClose: '🚫 Закрыть задание',
  adminClosed: '🚫 <b>Вы закрыли задание.</b>',
  adminAlreadyClosed: 'Задание уже закрыто.',
  toBusinessClosed: (title) =>
    `Ваше рекламное задание «${esc(title)}» закрыто модератором. Если есть вопросы, напишите в этот бот.`,
  toBusinessPosted: (title) =>
    `📣 Команда Miqyos разместила от вашего имени задание «${esc(title)}». Посмотрите его в разделе «Мои задания» в приложении. Отклики блогеров будут приходить вам. Если есть вопросы, напишите в этот бот.`,
  toBusinessEdited: (title) =>
    `✏️ Ваше рекламное задание «${esc(title)}» отредактировано модератором. Посмотрите, как оно выглядит, в разделе «Мои задания» в приложении. Если есть вопросы, напишите в этот бот.`,
  newApplication: (a, decided = false) =>
    [
      '🆕 <b>Новый отклик</b>',
      `Задание: «${esc(a.title)}»`,
      '',
      ...[
        `👤 ${esc(a.blogger_name)}${a.stats_file_id ? ' · ✅ Подтверждён' : ''}${videoStyleTag(a.video_style, 'ru')}`,
        a.done_count ? `🤝 Выполнено работ в Miqyos: ${a.done_count}${a.avg_rating ? ` · ★ ${a.avg_rating}` : ''}` : '',
        profileLine(a.platform, a.profile),
        `👥 ${followersLabel(a.followers, 'ru')} подписчиков`,
        ...viewsLines(a, 'ru'),
        `🏷 ${esc(nicheLabel(a.niche, 'ru'))}`,
        audienceLine(a.region, 'ru'),
        a.stats_file_id ? '📊 Скриншот статистики — на фото' : ''
      ].filter(Boolean),
      a.message ? `\n💬 ${esc(a.message)}` : '',
      decided ? '' : '\n🔒 Telegram и телефон блогера будут видны после того, как вы примете отклик.'
    ].join('\n').trim(),
  managedHead: (a) =>
    `#Jamoa_biznesi\n🏪 <b>${esc(a.company)}</b>: ${esc(a.business_contact)}, ${esc(formatPhone(a.business_phone))}\nСвяжитесь с бизнесом и ответьте от его имени.\n`,
  managedAccepted: (a) =>
    [
      '✅ <b>Принято.</b> Блогеру отправлен телефон бизнеса. Передайте бизнесу контакт блогера:',
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}`,
      `📞 ${esc(formatPhone(a.blogger_phone))}`
    ].join('\n'),
  errNotManaged: 'Этим бизнесом уже управляет владелец.',
  claimGone: 'Ссылка устарела или уже использована. Попросите новую: @Miqyos_menejer',
  claimRefused: (why) =>
    why === 'blogger'
      ? 'Вы зарегистрированы как блогер. Откройте ссылку с другого Telegram-аккаунта, который принадлежит бизнесу.'
      : 'Ваш профиль не одобрен, принять бизнес нельзя. Напишите менеджеру Miqyos: @Miqyos_menejer',
  claimPreview: (b, url) =>
    `🏪 <b>${esc(b.company)}</b>\n🏷 ${esc(catLabel(b.category, 'ru'))}\n\nКоманда Miqyos добавила этот бизнес на платформу. Если примете его, будете сами управлять заданиями и откликами из этого Telegram-аккаунта.\n\nПродолжая, вы соглашаетесь с <a href="${esc(url)}">политикой конфиденциальности</a>.`,
  claimAccept: '✅ Да, это мой бизнес',
  claimDone: (company, ads, waiting) =>
    `🎉 <b>${esc(company)}</b> теперь ваш.\n\nЗаданий: ${ads}${waiting ? `\nЖдут вашего ответа: ${waiting}` : ''}\n\nНовые отклики будут приходить в этот бот.`,
  claimNotice: (company, u) =>
    `🤝 <b>${esc(company)}</b> передан владельцу: ${mention(u.tg_id, u.first_name || u.name || '')}${at(u.username)}. Теперь бизнес управляет им сам.`,
  accept: '✅ Принять',
  reject: '❌ Отклонить',
  remindPending: (n) =>
    `⏳ <b>Откликов без ответа: ${n}.</b>\n\nНе заставляйте блогера ждать: примите или отклоните.`,
  remindManagedPending: (company, n) => `#Jamoa_biznesi\n⏳ <b>${esc(company)}</b>: откликов без ответа больше 2 дней: ${n}. Ответьте в админ-панели.`,
  remindPost: (title, ugc = false) =>
    ugc
      ? `⏳ <b>Срок по заданию «${esc(title)}» прошёл.</b>\n\nЕсли видео готово, отправьте его в этот бот (у себя видео не публикуйте). Если задерживаетесь, предупредите бизнес.`
      : `⏳ <b>Срок по заданию «${esc(title)}» прошёл.</b>\n\nЕсли реклама уже вышла, отправьте ссылку на пост в приложении. Если задерживаетесь, предупредите бизнес.`,
  remindReview: (a) =>
    `⏳ <b>Результат ждёт вашей проверки</b>\nЗадание: «${esc(a.title)}»\n👤 ${esc(a.blogger_name)}\n\n${a.content_mode === 'ugc' ? 'Посмотрите видео и нажмите «Выполнено» или «Нужны правки»' : 'Посмотрите пост и нажмите «Выполнено» или «Есть проблема»'}.`,
  remindReg: '👋 <b>Вы не закончили регистрацию.</b>\n\nОсталось несколько вопросов. Продолжите с того места, где остановились.',
  remindReg2: (step, platform) =>
    [
      '⏰ <b>До конца регистрации совсем немного</b>',
      '',
      {
        lang: 'Остался один выбор: блогер или бизнес. Всё займёт 2–3 минуты.',
        role: 'Остался один выбор: блогер или бизнес. Всё займёт 2–3 минуты.',
        name: 'Напишите имя, дальше несколько простых вопросов. Всё займёт 2–3 минуты.',
        profile: `Отправьте ссылку на ${esc(platform || 'профиль')}. Подойдёт и полная ссылка, и @username.`,
        stats: 'Скриншот статистики не обязателен. Если сейчас нет времени, нажмите «Отправлю позже» и продолжайте.',
        stats_geo: 'Скриншот городов не обязателен. Если сейчас нет времени, нажмите «Отправлю позже» и продолжайте.',
        phone: 'Остался последний шаг: нажмите «📱 Отправить номер» или напишите номер (например, 90 123 45 67).'
      }[step] || 'Осталось несколько вопросов, всё займёт 2–3 минуты.',
      '',
      'Нажмите кнопку ниже и продолжите с того места, где остановились.'
    ].join('\n'),
  resumeReg: '▶️ Продолжить',
  openRequests: '📋 Все отклики',
  statusAccepted: (a) =>
    [
      '✅ <b>Принято.</b> Свяжитесь с блогером:',
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}`,
      `📞 ${esc(formatPhone(a.blogger_phone))}`,
      '',
      '🛡 Когда блогер опубликует рекламу, ссылка на пост придёт в этот бот: проверьте и подтвердите «Выполнено».'
    ].join('\n'),
  statusRejected: '❌ <b>Отклонено.</b>',
  campaignFilled: (title) => `🏁 <b>${esc(title)}</b>\nВсе места заняты, задание закрыто.`,
  decidedAccepted: 'Принято',
  decidedRejected: 'Отклонено',
  toBloggerAccepted: (a) =>
    [
      '🎉 <b>Ваш отклик принят!</b>',
      `Задание: «${esc(a.title)}»`,
      '',
      'Свяжитесь с бизнесом:',
      `🏪 ${esc(a.company)}`,
      `👤 ${mention(a.business_id, a.business_contact)}${at(a.business_username)}`,
      `📞 ${esc(formatPhone(a.business_phone))}`,
      '',
      `Согласованный формат: ${esc(a.format)}.`,
      a.deal_type === 'money'
        ? `💵 Оплата: ${fmtNum(a.value)} сум. Бизнес платит вам напрямую, заранее договоритесь о сроке. Miqyos деньги не удерживает.`
        : `🤝 Бартер: бизнес бесплатно даёт вам товар или услугу на ${fmtNum(a.value)} сум. Деньги не платят.`,
      '',
      a.content_mode === 'ugc'
        ? `🎬 <b>UGC-видео:</b> не публикуйте видео у себя, передайте его бизнесу. Срок использования: ${Number(a.usage_months) || 0} мес.${a.ads_allowed ? ', можно в платной рекламе' : ''}. Требования к видео: ${specText(a, 'ru')}. Когда видео готово, отправьте его в этот бот: нажмите «🎬 Отправить видео» или пришлите видео в чат. Бизнес подтвердит «Выполнено» или попросит доработать.`
        : '🛡 <b>Безопасная сделка:</b> после публикации рекламы отправьте ссылку на пост в разделе «Мои отклики» в приложении. Бизнес подтвердит «Выполнено», и сотрудничество появится в кейсах на сайте Miqyos.',
      '',
      '⚠️ Если бизнес не передаёт товар или не отвечает, нажмите «Проблема с бизнесом» в разделе «Мои отклики».'
    ].join('\n'),
  unansweredClosed: (name, titles) =>
    [
      `👋 Здравствуйте${name ? `, ${esc(name)}` : ''}!`,
      '',
      'Рекламодатели не ответили на ваши отклики по этим заданиям. Чтобы вы не ждали напрасно, мы их закрыли:',
      ...titles.map((t) => `• «${esc(t)}»`),
      '',
      'Это не оценка вас или вашей страницы.',
      '',
      '🤝 Мы ведём переговоры с владельцами бизнеса, и скоро заданий станет больше. Пожалуйста, немного подождите.',
      '',
      'Спасибо за терпение! 💙',
      'Команда Miqyos'
    ].join('\n'),
  toBloggerRejected: (a) => `Ваш отклик отклонён.\nЗадание: «${esc(a.title)}»\n\nВ приложении есть и другие задания.`,
  // Безопасная сделка: результат (src/results.js)
  resultSubmitted: (a, again = false) =>
    [
      again ? '🔁 <b>Блогер повторно отправил результат</b>' : a.content_mode === 'ugc' ? '📬 <b>Блогер передал видео</b>' : '📬 <b>Блогер опубликовал рекламу</b>',
      `Задание: «${esc(a.title)}»`,
      `👤 ${esc(a.blogger_name)}`,
      a.result_file_id ? '🎬 Видео в сообщении выше. Если его нет, нажмите «Прислать видео ещё раз».' : `🔗 ${esc(a.post_url)}`,
      ...(a.result_views != null ? [`👁 Просмотры: ${fmtNum(a.result_views)}`] : []),
      ...(a.result_note ? [`💬 ${esc(a.result_note)}`] : []),
      '',
      a.content_mode === 'ugc'
        ? `${a.result_file_id ? 'Посмотрите видео и проверьте' : 'Скачайте видео (ссылка может позже перестать работать) и проверьте'}. Если всё как договаривались, нажмите «Выполнено». Если нужны правки, нажмите «Нужны правки» и напишите блогеру. Это видео не появится в кейсах на сайте.`
        : 'Проверьте пост. Если всё как договаривались, нажмите «Выполнено»: сотрудничество появится в кейсах на сайте Miqyos. В приложении можно оставить и отзыв.'
    ].join('\n'),
  resultConfirm: '✅ Выполнено',
  resultDispute: '⚠️ Есть проблема',
  resultOpenPost: '🔗 Открыть пост',
  resultOpenVideo: '🎬 Открыть видео',
  resultReviseUgc: '✏️ Нужны правки',
  // UGC-видео файлом (src/ugcvideo.js): блогер присылает видео в этот бот
  resultResendVideo: '🎬 Прислать видео ещё раз',
  resultVideoCaption: (a) => `🎬 «${esc(a.title)}» · 👤 ${esc(a.blogger_name)}`,
  ugcSendVideo: '🎬 Отправить видео',
  ugcSendAnother: '🎬 Отправить другое видео',
  ugcVideoPrompt: (a) =>
    `🎬 Пришлите готовое видео для <b>«${esc(a.title)}»</b> в этот чат.\n\nЧтобы качество не упало, лучше отправить <b>файлом</b> (📎 → Файл). Комментарий можно написать в подписи к видео.`,
  ugcVideoSent: (a) =>
    `✅ <b>Видео отправлено бизнесу</b>\nЗадание: «${esc(a.title)}» · 🏪 ${esc(a.company)}\n\nБизнес проверит и подтвердит «Выполнено» или попросит правки. Если хотите отправить другой вариант, нажмите кнопку ниже.`,
  ugcChoose: 'Для какого задания это видео? Выберите:',
  ugcNoOpen: 'Сейчас у вас нет UGC-отклика, который ждёт видео. Видео отправляется только по UGC-заданию, где бизнес принял ваш отклик.',
  ugcNotVideo: 'Это не видео. Для UGC-задания пришлите видео (MP4 или MOV) в этот чат.',
  ugcVideoGone: 'По этому отклику видео отправить нельзя: результат уже подтверждён или отклик не найден.',
  ugcVideoResent: 'Видео отправлено.',
  ugcVideoFail: 'Не удалось отправить видео. Попробуйте чуть позже.',
  resultConfirmedLineUgc: '✅ <b>Вы подтвердили.</b> Видео ваше, соблюдайте срок использования.',
  resultConfirmedShort: 'Подтверждено. Спасибо!',
  resultDisputedShort: 'Блогер и команда Miqyos уведомлены.',
  resultConfirmedLine: '✅ <b>Вы подтвердили.</b> Кейс добавлен на сайт.',
  resultDisputedLine: '⚠️ <b>Вы отметили проблему.</b> Блогер исправит и отправит снова, команда Miqyos тоже поможет.',
  errResultDecided: 'По этому результату решение уже принято.',
  errResultMissing: 'Блогер ещё не отправил результат.',
  toBloggerResultConfirmed: (a, link) =>
    [
      '🎉 <b>Бизнес подтвердил результат!</b>',
      `Задание: «${esc(a.title)}» · 🏪 ${esc(a.company)}`,
      ...(a.review ? ['', `💬 Отзыв бизнеса: «${esc(a.review)}»`] : []),
      ...(link ? ['', `Сотрудничество в кейсах на сайте Miqyos: ${esc(link)}`] : [])
    ].join('\n'),
  toBloggerResultDisputed: (a) =>
    [
      '⚠️ <b>Бизнес сообщил о проблеме с результатом</b>',
      `Задание: «${esc(a.title)}» · 🏪 ${esc(a.company)}`,
      ...(a.dispute_note ? [`💬 ${esc(a.dispute_note)}`] : []),
      '',
      a.content_mode === 'ugc'
        ? 'Свяжитесь с бизнесом и уточните, что нужно исправить. После исправления пришлите видео в этот бот ещё раз.'
        : 'Свяжитесь с бизнесом и проверьте согласованный формат. После исправления отправьте ссылку на пост снова в разделе «Мои отклики». Если есть вопросы, напишите в этот бот.'
    ].join('\n'),
  caseNew: (a, link) =>
    [
      '#Keys',
      '🏆 <b>Новый кейс: бизнес подтвердил результат</b>',
      `«${esc(a.title)}» · 🏪 ${esc(a.company)}`,
      `👤 ${esc(a.blogger_name)} · ${esc(a.platform || '')}`,
      `🔗 ${esc(a.post_url)}`,
      ...(a.result_views != null ? [`👁 ${fmtNum(a.result_views)}`] : []),
      ...(a.review ? [`💬 ${esc(a.review)}`] : []),
      ...(link ? ['', `🌐 На сайте: ${esc(link)}`] : [])
    ].join('\n'),
  caseDisputed: (a) =>
    [
      '#Muammo',
      '⚠️ <b>Бизнес сообщил о проблеме с результатом</b>',
      `«${esc(a.title)}»`,
      `🏪 ${esc(a.company)}: ${mention(a.business_id, a.business_contact)}${at(a.business_username)}, ${esc(formatPhone(a.business_phone))}`,
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}, ${esc(formatPhone(a.blogger_phone))}`,
      `🔗 ${esc(a.post_url)}`,
      ...(a.dispute_note ? [`💬 ${esc(a.dispute_note)}`] : []),
      '',
      'Свяжитесь с обеими сторонами и урегулируйте разногласие.'
    ].join('\n'),
  complaintReasons: {
    no_product: 'Не передали товар или оплату',
    no_answer: 'Не отвечает',
    extra_demand: 'Просит то, чего нет в задании',
    other: 'Другое'
  },
  complaintBlock: '🚫 Заблокировать бизнес',
  caseComplaint(a) {
    return [
      '#Shikoyat',
      '🚩 <b>Блогер пожаловался на бизнес</b>',
      `«${esc(a.title)}»`,
      `🏪 ${esc(a.company)}: ${mention(a.business_id, a.business_contact)}${at(a.business_username)}, ${esc(formatPhone(a.business_phone))}`,
      `👤 ${mention(a.blogger_id, a.blogger_name)}${at(a.blogger_username)}, ${esc(formatPhone(a.blogger_phone))}`,
      `❗️ ${this.complaintReasons[a.complaint_reason]}`,
      ...(a.complaint_note ? [`💬 ${esc(a.complaint_note)}`] : []),
      '',
      'Бизнесу автоматически ничего не отправлено. Сначала свяжитесь с обеими сторонами и проверьте.'
    ].join('\n');
  },
  caseHide: '🙈 Скрыть с сайта',
  caseShow: '👁 Показать на сайте',
  caseHiddenShort: 'Кейс скрыт с сайта.',
  caseShownShort: 'Кейс снова на сайте.',
  errAlreadyDecided: 'По этому отклику решение уже принято.',
  errCampaignFull: 'В этом задании не осталось свободных мест.',
  errNotFound: 'Отклик не найден.',
  stats: (s) =>
    `📊 <b>Статистика</b>\nБизнесы: ${s.businesses}\nБлогеры: ${s.bloggers}\nНа модерации: профилей ${s.pending}, заданий ${s.pending_ads}\nАктивные задания: ${s.active}\nОтклики: ${s.applications} (принято: ${s.accepted})`,
  summaryBusiness: (u) =>
    `🏪 ${esc(u.company)}\n👤 ${esc(u.name)}\n🏷 ${esc(catLabel(u.category, 'ru'))}${u.region ? `\n${regionLine(u.region, 'ru')}` : ''}\n📞 ${esc(formatPhone(u.phone))}`,
  summaryBlogger: (u) =>
    [
      `👤 ${esc(u.name)}`,
      profileLine(u.platform, u.profile),
      `👥 ${followersLabel(u.followers, 'ru')} подписчиков`,
      ...viewsLines(u, 'ru'),
      `🏷 ${esc(nicheLabel(u.niche, 'ru'))}`,
      videoStyleLine(u.video_style, 'ru'),
      audienceLine(u.region, 'ru'),
      `📊 Статистика: ${u.stats_file_id ? 'отправлена ✅' : 'не отправлена'}`,
      u.platform === 'Instagram' ? `📍 Скриншот городов: ${u.stats2_file_id ? 'отправлен ✅' : 'не отправлен'}` : '',
      `📞 ${esc(formatPhone(u.phone))}`
    ].filter(Boolean).join('\n'),
  commands: [
    { command: 'start', description: 'Регистрация или главное меню' },
    { command: 'app', description: 'Открыть приложение' },
    { command: 'xabarlar', description: 'Уведомления о новых заданиях' },
    { command: 'qoidalar', description: 'Правила сотрудничества' },
    { command: 'video', description: 'Как разместить задание (видео)' },
    { command: 'lang', description: 'Сменить язык' },
    { command: 'privacy', description: 'Политика конфиденциальности' },
    { command: 'help', description: 'Помощь' }
  ],
  groupCommands: [
    { command: 'ulash', description: 'Подключить группу для модерации (админы)' },
    { command: 'moderatsiya', description: 'Профили, ожидающие проверки' },
    { command: 'stats', description: 'Статистика' },
    { command: 'korishlar', description: 'Обновить просмотры кейсов' }
  ],
  description:
    'Miqyos — рекламная платформа для бизнеса и блогеров: бартер или деньги. Бизнес размещает рекламные задания, блогеры откликаются, ответы приходят в этот бот.',
  shortDescription: 'Бизнес и блогеры: бартер или платная реклама.',

  botMoved: (username) =>
    `Бот Miqyos переехал: <b>@${esc(username)}</b>\n\nВаши данные сохранены, регистрироваться заново не нужно. Нажмите кнопку ниже, а затем «Start» в новом боте. Новые задания и ответы теперь приходят туда.`,
  botMovedButton: '➡️ Перейти в новый бот',
  botMovedShort: (username) => `Бот переехал в @${username}. Откройте его.`,
  oldBotDescription: (username) =>
    `Бот Miqyos переехал в @${username}. Ваши данные сохранены: откройте новый бот и нажмите «Start».`,
  oldBotShortDescription: (username) => `Бот Miqyos переехал в @${username}.`
};

export const tr = (lang) => (lang === 'ru' ? ru : uz);
