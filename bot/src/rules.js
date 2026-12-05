// Biznes egalariga qoidalar haqida bir martalik xabar.
//
// Admin ruxsat bersa (settings: business_rules_notice = 'go'), cron har daqiqada keyingi bizneslarga
// yuboradi (index.js dagi scheduled). Davomi {"after": ID} ko'rinishida saqlanadi, tugagach — 'done'.
// Faqat yangi botga yozgan (users.bot_id), ro'yxatdan o'tgan va bloklanmagan bizneslarga boradi.
// Jamoa kiritgan bizneslar (managed.js, Telegrami yo'q) o'tkazib yuboriladi.
// Matn manbasi: Loyiha/Muloqot shablonlari/Bizneslar/qoidalar-xabari.md

import { getSetting } from './db.js';
import { TelegramError } from './telegram.js';
import { MANAGED_BASE, botIdOf, now } from './util.js';

export const RULES_NOTICE = 'business_rules_notice'; // 'go' — boshlash, {"after": ID} — davomi, 'done' — tugadi

const CONTACT = '@Miqyos_menejer · +998 93 000 84 99';

export const BUSINESS_RULES = {
  uz: [
    '📋 <b>Miqyos: biznes egalari uchun qoidalar</b>',
    '',
    'Assalomu alaykum! Hamkorlik hammaga xavfsiz va adolatli bo‘lishi uchun asosiy qoidalarni eslatamiz:',
    '',
    '<b>E’lon</b>',
    '1. Har bir e’lon jamoa tekshiruvidan o‘tadi. Tasdiqlanmaguncha blogerlarga ko‘rinmaydi.',
    '2. E’londa mahsulot, reklama formati, muddat va hududni aniq yozing. Bloger aynan shu shartlarga rozilik bildiradi.',
    '3. E’lonni bitta viloyatga qo‘ysangiz, boshqa hududdagi blogerlar unga so‘rov yubora olmaydi.',
    '4. Joylangan e’lonni o‘zgartirib bo‘lmaydi (faqat dastlabki 30 daqiqada rasm qo‘shish mumkin). Yuborishdan oldin matnni yaxshilab tekshiring.',
    '5. Qonun bilan taqiqlangan yoki litsenziyasiz mahsulot va xizmatlar (dori, qurol, qimor, tamaki, alkogol, moliyaviy piramida va h.k.) reklama qilinmaydi.',
    '',
    '<b>Bloger bilan ishlash</b>',
    '6. Blogerni statistikasiga qarab o‘zingiz tanlaysiz. Uning Telegrami va telefoni so‘rovni qabul qilganingizdan keyingina ochiladi.',
    '7. E’londa blogerning obunachilar soni va o‘rtacha ko‘rishlari uchun eng quyi chegarani belgilashingiz mumkin. Undan past blogerlar e’loningizga so‘rov yubora olmaydi.',
    '8. So‘rovlarga 2–3 kun ichida javob bering (qabul yoki rad), bloger kutib qolmasin.',
    '9. So‘rovni qabul qilgan blogeringizga mahsulot yoki xizmatni kelishilgan muddatda bering.',
    '10. Blogerga e’londa yozilgan, yaroqli mahsulot bering: namuna yoki qoldiq emas.',
    '11. Kuryer yoki pochta xarajatini kim to‘lashini e’londa yozing. Yozilmagan bo‘lsa, xarajatni biznes to‘laydi.',
    '12. Reklama uchun blogerdan pul so‘ramang va e’londa yozilmagan qo‘shimcha talab qo‘ymang.',
    '',
    '<b>Natija</b>',
    '13. Bloger natijani mini ilovaga yuklagach, sizga xabar keladi. Postni ko‘rib chiqib, «✅ Bajarildi» yoki «⚠️ Muammo bor» tugmasini bosing.',
    '14. Natijani 3 kun ichida ko‘rib chiqing.',
    '15. Muammo bo‘lsa, qisqa yozing: blogerga va Miqyos jamoasiga xabar ketadi. Shartni buzgan bloger akkaunti bloklanadi.',
    '16. «Bajarildi» degan hamkorlik saytdagi «Real keyslar» bo‘limiga chiqadi. Telegram ID va telefon ko‘rsatilmaydi.',
    '',
    '<b>Umumiy</b>',
    '17. Blogerlar bilan hurmat bilan muloqot qiling. Qoidani qayta-qayta buzgan biznes akkaunti bloklanishi mumkin.',
    '18. Ishga tushirish davrida platforma bepul. Yagona xarajatingiz: blogerga beriladigan mahsulot yoki xizmat.',
    '',
    `Savollar bo‘lsa: ${CONTACT}`
  ].join('\n'),
  ru: [
    '📋 <b>Miqyos: правила для бизнеса</b>',
    '',
    'Здравствуйте! Чтобы сотрудничество было безопасным и честным для всех, напоминаем основные правила:',
    '',
    '<b>Объявление</b>',
    '1. Каждое объявление проходит проверку командой. До одобрения блогеры его не видят.',
    '2. Чётко укажите в объявлении продукт, формат рекламы, срок и регион. Блогер соглашается именно на эти условия.',
    '3. Если указать в объявлении одну область, блогеры из других регионов не смогут отправить отклик.',
    '4. Опубликованное объявление изменить нельзя (только в первые 30 минут можно добавить фото). Проверьте текст перед отправкой.',
    '5. Запрещённые законом или нелицензированные товары и услуги (лекарства, оружие, азартные игры, табак, алкоголь, финансовые пирамиды и т.д.) не рекламируются.',
    '',
    '<b>Работа с блогером</b>',
    '6. Вы сами выбираете блогера по статистике. Его Telegram и телефон открываются только после того, как вы примете заявку.',
    '7. В объявлении можно указать минимальное число подписчиков и средних просмотров блогера. Блогеры ниже этого порога не смогут отправить отклик.',
    '8. Отвечайте на отклики в течение 2–3 дней (принять или отклонить), чтобы блогер не ждал.',
    '9. Передайте принятому блогеру товар или услугу в оговорённый срок.',
    '10. Передавайте блогеру исправный товар, указанный в объявлении, а не пробник или остатки.',
    '11. Укажите в объявлении, кто оплачивает курьера или почту. Если не указано, расходы оплачивает бизнес.',
    '12. Не просите у блогера деньги за рекламу и не добавляйте требований, которых нет в объявлении.',
    '',
    '<b>Результат</b>',
    '13. Когда блогер загрузит результат в мини-приложение, вам придёт уведомление. Проверьте пост и нажмите «✅ Выполнено» или «⚠️ Есть проблема».',
    '14. Проверяйте результат в течение 3 дней.',
    '15. Если есть проблема, кратко опишите её: сообщение получат блогер и команда Miqyos. Аккаунт блогера, нарушившего условия, блокируется.',
    '16. Сотрудничество с отметкой «Выполнено» попадает в раздел «Реальные кейсы» на сайте. Telegram ID и телефон не показываются.',
    '',
    '<b>Общее</b>',
    '17. Общайтесь с блогерами уважительно. Аккаунт бизнеса, неоднократно нарушающего правила, может быть заблокирован.',
    '18. В период запуска платформа бесплатна. Ваш единственный расход: товар или услуга для блогера.',
    '',
    `Вопросы: ${CONTACT}`
  ].join('\n')
};

export const rulesText = (lang) => BUSINESS_RULES[lang === 'ru' ? 'ru' : 'uz'];

const TARGETS_SQL = `SELECT tg_id, lang FROM users
  WHERE role = 'business' AND registered_at IS NOT NULL AND COALESCE(moderation, '') <> 'rejected'
    AND bot_id = ?1 AND tg_id > ?2 AND tg_id < ${MANAGED_BASE}
  ORDER BY tg_id LIMIT ?3`;

// Kimlarga boradi (yuborishdan oldin sonini ko'rish uchun ham)
export async function rulesTargets(db, botId, after = 0, limit = 1000000) {
  const { results } = await db.prepare(TARGETS_SQL).bind(botId, after, limit).all();
  return results;
}

const isTemporary = (e) => !(e instanceof TelegramError) || e.code === 429 || !e.code || e.code >= 500;

// Sozlamani faqat u hali `from` bo'lsa o'zgartiradi. true — o'zgartirdik (navbat bizniki).
async function swapState(db, from, to) {
  const r = await db
    .prepare('UPDATE settings SET value = ?1, updated_at = ?2 WHERE key = ?3 AND value = ?4')
    .bind(to, now(), RULES_NOTICE, from)
    .run();
  return r.meta.changes > 0;
}

// Bitta ishga tushish. Qaytaradi: { sent, skipped, done } yoki null (ish yo'q yoki navbatni boshqa ishga tushish oldi).
// Ikki cron ustma-ust ishlasa ham hech kimga ikki marta bormasligi uchun guruh yuborishdan OLDIN band qilinadi:
// sozlama guruh oxiridagi id ga suriladi. Telegram "kuting" desa, yuborilmay qolganlar uchun orqaga qaytariladi.
export async function noticeBusinessRules(ctx, { limit = 10 } = {}) {
  const state = await getSetting(ctx.db, RULES_NOTICE);
  if (!state || state === 'done') return null;

  let after = 0;
  if (state !== 'go') {
    try {
      after = Number(JSON.parse(state).after) || 0;
    } catch {
      return null;
    }
  }

  const targets = await rulesTargets(ctx.db, botIdOf(ctx.env.BOT_TOKEN), after, limit);
  const last = targets.length ? targets[targets.length - 1].tg_id : after;
  const claimed = targets.length < limit ? 'done' : JSON.stringify({ after: last });
  if (!(await swapState(ctx.db, state, claimed))) return null;

  let sent = 0;
  let skipped = 0;
  let stopped = false;
  for (const u of targets) {
    try {
      await ctx.tg.send(u.tg_id, rulesText(u.lang));
      sent += 1;
    } catch (e) {
      // "Kuting" yoki tarmoq xatosi: keyingi daqiqada shu biznesdan davom etamiz.
      // Botni bloklagan (403) yoki chat topilmagan (400) — o'tkazib yuboramiz.
      if (isTemporary(e)) {
        stopped = true;
        break;
      }
      skipped += 1;
    }
    after = u.tg_id;
  }
  if (stopped) await swapState(ctx.db, claimed, after ? JSON.stringify({ after }) : 'go');
  return { sent, skipped, done: !stopped && claimed === 'done' };
}
