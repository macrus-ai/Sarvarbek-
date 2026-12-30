// Biznes egalari va blogerlar uchun qoidalar matni va ular haqida bir martalik xabar.
//
// Admin ruxsat bersa (settings: business_rules_notice yoki blogger_rules_notice = 'go'), cron har daqiqada keyingilarga
// yuboradi (index.js dagi scheduled). Davomi {"after": ID} ko'rinishida saqlanadi, tugagach — 'done'.
// Faqat yangi botga yozgan (users.bot_id), ro'yxatdan o'tgan va bloklanmaganlarga boradi.
// Jamoa kiritgan bizneslar (managed.js, Telegrami yo'q) o'tkazib yuboriladi.
// Matn manbasi: Loyiha/Muloqot shablonlari/{Bizneslar,Blogerlar}/qoidalar-xabari.md

import { dayStart, freePeriodOpen } from './access.js';
import { VIDEO_STYLES } from './constants.js';
import { getSetting, setSetting } from './db.js';
import { MAX_AGE } from './reminders.js';
import { TelegramError } from './telegram.js';
import { MANAGED_BASE, NOT_FOUND_REASON, botIdOf, esc, instagramUsername, now, profileUrl } from './util.js';

export const RULES_NOTICE = 'business_rules_notice'; // 'go' — boshlash, {"after": ID} — davomi, 'done' — tugadi

const CONTACT = '@Miqyos_menejer · +998 93 000 84 99';

// 18-bandning FREE_UNTIL gacha turadigan qismi, keyin matndan tushib qoladi
const FREE_PART = { uz: ', kamida 2027-yil 31-yanvar oxirigacha', ru: ', минимум до конца 31 января 2027 года' };
const businessRules = (lang) => (freePeriodOpen() ? RULES_TEXT[lang] : RULES_TEXT[lang].replace(FREE_PART[lang], ''));

export const BUSINESS_RULES = {
  get uz() { return businessRules('uz'); },
  get ru() { return businessRules('ru'); }
};

const RULES_TEXT = {
  uz: [
    '📋 <b>Miqyos: biznes egalari uchun qoidalar</b>',
    '',
    'Assalomu alaykum! Hamkorlik hammaga xavfsiz va adolatli bo‘lishi uchun asosiy qoidalarni eslatamiz:',
    '',
    '<b>Vazifa</b>',
    '1. Har bir vazifa jamoa tekshiruvidan o‘tadi. Tasdiqlanmaguncha blogerlarga ko‘rinmaydi.',
    '2. Vazifa turini tanlang (barter yoki pullik). Vazifada mahsulot yoki xizmat, to‘lov, reklama formati, muddat va hududni aniq yozing. Bloger aynan shu shartlarga rozilik bildiradi.',
    '3. Vazifani bitta viloyatga qo‘ysangiz, boshqa hududdagi blogerlar unga so‘rov yubora olmaydi.',
    '4. Joylangan vazifani o‘zgartirib bo‘lmaydi (faqat dastlabki 30 daqiqada rasm qo‘shish mumkin). Yuborishdan oldin matnni yaxshilab tekshiring.',
    '5. Qonun bilan taqiqlangan yoki litsenziyasiz mahsulot va xizmatlar (dori, qurol, qimor, tamaki, alkogol, moliyaviy piramida va h.k.) reklama qilinmaydi.',
    '',
    '<b>Bloger bilan ishlash</b>',
    '6. Blogerni statistikasiga qarab o‘zingiz tanlaysiz. Uning Telegrami va telefoni so‘rovni qabul qilganingizdan keyingina ochiladi.',
    '7. Vazifada blogerning obunachilar soni va o‘rtacha ko‘rishlari uchun eng quyi chegarani belgilashingiz mumkin. Undan past blogerlar vazifangizga so‘rov yubora olmaydi.',
    '8. So‘rovlarga 2–3 kun ichida javob bering (qabul yoki rad), bloger kutib qolmasin.',
    '9. So‘rovni qabul qilgan blogeringizga mahsulot yoki xizmatni kelishilgan muddatda bering.',
    '10. Barterda vazifada yozilgan, yaroqli mahsulot bering (namuna yoki qoldiq emas). Pullik vazifada yozilgan summani kelishilgan muddatda blogerga to‘lang: platforma pulni ushlamaydi.',
    '11. Kuryer yoki pochta xarajatini kim to‘lashini vazifada yozing. Yozilmagan bo‘lsa, xarajatni biznes to‘laydi.',
    '12. Reklama uchun blogerdan pul so‘ramang va vazifada yozilmagan qo‘shimcha talab qo‘ymang.',
    '',
    '<b>Natija</b>',
    '13. Bloger natijani mini ilovaga yuklagach, sizga xabar keladi. Postni ko‘rib chiqib, «✅ Bajarildi» yoki «⚠️ Muammo bor» tugmasini bosing.',
    '14. Natijani 3 kun ichida ko‘rib chiqing.',
    '15. Muammo bo‘lsa, qisqa yozing: blogerga va Miqyos jamoasiga xabar ketadi. Shartni buzgan bloger akkaunti bloklanadi.',
    '16. «Bajarildi» degan hamkorlik saytdagi «Real keyslar» bo‘limiga chiqadi. Telegram ID va telefon ko‘rsatilmaydi.',
    '',
    '<b>Umumiy</b>',
    '17. Blogerlar bilan hurmat bilan muloqot qiling. Qoidani qayta-qayta buzgan biznes akkaunti bloklanishi mumkin.',
    `18. Yangi biznes uchun 2 ta vazifa bepul: tasdiqlangandan keyin 14 kun${FREE_PART.uz}. Ikkinchi bepul vazifa birinchisidagi so‘rovlarga javob berilib, natija belgilangach tasdiqlanadi. Keyin: 1 ta vazifa 49 000 so‘m (30 kun, 5 tagacha bloger) yoki 1 oy 199 000 so‘m (bitta brend uchun, bir vaqtda 5 tagacha faol vazifa, har birida 10 tagacha bloger). Muddat tugaganda vazifalar yangi so‘rovlarga yopiladi, qabul qilingan blogerlar bilan ish davom etadi. Kafolat (pullik ta’rifda): vazifa 7 kun ochiq turib, 5 tadan kam so‘rov kelsa, uni bir marta bepul qayta joylaymiz. Shart: hudud Toshkent yoki butun O‘zbekiston, obunachi talabi 5 000 gacha, ko‘rish talabi yo‘q, o‘rinlar to‘lmagan va vazifa muddatidan oldin yopilmagan.`,
    '',
    '<b>UGC video</b>',
    '19. UGC vazifada bloger videoni sizga topshiradi va o‘z sahifasiga joylamaydi. Videoni faqat vazifada yozilgan muddat ichida ishlatasiz. Pullik reklamada (target) ishlatish faqat vazifada ruxsat yozilgan bo‘lsa mumkin.',
    '20. Muddat tugagach videoni reklamadan olib tashlang. Miqyos shartnoma tarafi emas: huquq va to‘lov masalalarini bloger bilan oldindan kelishib oling.',
    '21. Bloger videoni botga yuboradi: u shu chatda saqlanadi. Bloger havola yuborgan bo‘lsa, «Bajarildi» dan oldin videoni yuklab oling (havola keyin o‘chib qolishi mumkin). Tuzatish kerak bo‘lsa, «Tuzatish kerak» ni bosing. Bepul tuzatishlar soni vazifada yoziladi: undan ortig‘iga bloger rozi bo‘lsagina so‘rang.',
    '22. UGC video saytdagi «Real keyslar»da chiqmaydi.',
    '',
    `Savollar bo‘lsa: ${CONTACT}`
  ].join('\n'),
  ru: [
    '📋 <b>Miqyos: правила для бизнеса</b>',
    '',
    'Здравствуйте! Чтобы сотрудничество было безопасным и честным для всех, напоминаем основные правила:',
    '',
    '<b>Задание</b>',
    '1. Каждое задание проходит проверку командой. До одобрения блогеры его не видят.',
    '2. Выберите тип задания (бартер или за деньги). Чётко укажите продукт или услугу, оплату, формат рекламы, срок и регион. Блогер соглашается именно на эти условия.',
    '3. Если указать в задании одну область, блогеры из других регионов не смогут отправить отклик.',
    '4. Опубликованное задание изменить нельзя (только в первые 30 минут можно добавить фото). Проверьте текст перед отправкой.',
    '5. Запрещённые законом или нелицензированные товары и услуги (лекарства, оружие, азартные игры, табак, алкоголь, финансовые пирамиды и т.д.) не рекламируются.',
    '',
    '<b>Работа с блогером</b>',
    '6. Вы сами выбираете блогера по статистике. Его Telegram и телефон открываются только после того, как вы примете заявку.',
    '7. В задании можно указать минимальное число подписчиков и средних просмотров блогера. Блогеры ниже этого порога не смогут отправить отклик.',
    '8. Отвечайте на отклики в течение 2–3 дней (принять или отклонить), чтобы блогер не ждал.',
    '9. Передайте принятому блогеру товар или услугу в оговорённый срок.',
    '10. При бартере передавайте исправный товар из задания, а не пробник или остатки. При платном задании выплатите блогеру указанную сумму в оговорённый срок: платформа деньги не удерживает.',
    '11. Укажите в задании, кто оплачивает курьера или почту. Если не указано, расходы оплачивает бизнес.',
    '12. Не просите у блогера деньги за рекламу и не добавляйте требований, которых нет в задании.',
    '',
    '<b>Результат</b>',
    '13. Когда блогер загрузит результат в мини-приложение, вам придёт уведомление. Проверьте пост и нажмите «✅ Выполнено» или «⚠️ Есть проблема».',
    '14. Проверяйте результат в течение 3 дней.',
    '15. Если есть проблема, кратко опишите её: сообщение получат блогер и команда Miqyos. Аккаунт блогера, нарушившего условия, блокируется.',
    '16. Сотрудничество с отметкой «Выполнено» попадает в раздел «Реальные кейсы» на сайте. Telegram ID и телефон не показываются.',
    '',
    '<b>Общее</b>',
    '17. Общайтесь с блогерами уважительно. Аккаунт бизнеса, неоднократно нарушающего правила, может быть заблокирован.',
    `18. Для нового бизнеса 2 задания бесплатны: 14 дней после одобрения${FREE_PART.ru}. Второе бесплатное задание одобряется после ответов на заявки первого и отметки результата. Дальше: 1 задание 49 000 сум (30 дней, до 5 блогеров) или 1 месяц 199 000 сум (для одного бренда, одновременно до 5 активных заданий, в каждом до 10 блогеров). Когда срок заканчивается, задания закрываются для новых заявок, работа с принятыми блогерами продолжается. Гарантия (на платном тарифе): если задание открыто 7 дней и пришло меньше 5 заявок, мы один раз бесплатно разместим его снова. Условия: регион Ташкент или весь Узбекистан, требование до 5 000 подписчиков, без требования по просмотрам, места не заполнены и задание не закрыто раньше срока.`,
    '',
    '<b>UGC-видео</b>',
    '19. В UGC-задании блогер передаёт видео вам и не публикует у себя. Использовать видео можно только в указанный в задании срок. В платной рекламе (таргет) его можно использовать, только если разрешение указано в задании.',
    '20. По окончании срока снимите видео с рекламы. Miqyos не является стороной сделки: вопросы прав и оплаты заранее согласуйте с блогером.',
    '21. Блогер присылает видео в бот: оно остаётся в этом чате. Если блогер отправил ссылку, перед «Выполнено» скачайте видео (ссылка может позже перестать работать). Если нужны правки, нажмите «Нужны правки». Число бесплатных правок указано в задании: сверх него просите только с согласия блогера.',
    '22. UGC-видео не появляется в «Реальных кейсах» на сайте.',
    '',
    `Вопросы: ${CONTACT}`
  ].join('\n')
};

export const BLOGGER_RULES = {
  uz: [
    '📋 <b>Miqyos: blogerlar uchun qoidalar</b>',
    '',
    'Assalomu alaykum! Bizneslar bilan hamkorlik hammaga adolatli bo‘lishi uchun asosiy qoidalarni eslatamiz:',
    '',
    '<b>Profil</b>',
    '1. Har bir profil jamoa tekshiruvidan o‘tadi.',
    '2. Ro‘yxatdan o‘tish 18 yoshdan. Yoshroq bo‘lsangiz, ota-onangiz roziligi bilan.',
    '3. Faqat o‘zingizga tegishli sahifani kiriting. Bir kishiga bitta profil. Birovning sahifasi yoki statistikasidan foydalanish taqiqlanadi.',
    '4. Statistikangiz haqiqiy bo‘lsin: sotib olingan obunachi, soxta ko‘rishlar va tahrirlangan skrinshot taqiqlanadi.',
    '5. Obunachilar, ko‘rishlar yoki hududingiz o‘zgarsa, profilni yangilang.',
    '',
    '<b>So‘rov yuborish</b>',
    '6. Vazifadagi mahsulot, format, muddat va hududni o‘qib, keyin so‘rov yuboring.',
    '7. Biznes obunachilar, ko‘rishlar yoki hudud bo‘yicha talab qo‘ygan bo‘lsa, unga mos kelmaydigan bloger so‘rov yubora olmaydi.',
    '8. Faqat bajara oladigan vazifalarga so‘rov yuboring. Qabul qilingach, biznesga imkon qadar tez bog‘laning.',
    '9. Biznesning Telegrami va telefoni so‘rovingiz qabul qilingandan keyingina ochiladi. Ulardan faqat shu hamkorlik uchun foydalaning.',
    '',
    '<b>Reklama</b>',
    '10. Mahsulotni olgach (pullik vazifada to‘lov shartini kelishgach), kelishilgan formatda va muddatda joylang.',
    '11. Mahsulot nuqsonli yoki vazifadagidan boshqacha bo‘lsa, joylashdan oldin biznesga va @Miqyos_menejer ga yozing. Biznes mahsulot bermasa yoki javob bermasa, «So‘rovlarim» bo‘limida «Biznes bilan muammo» tugmasini bosing.',
    '12. Qonun bilan taqiqlangan yoki litsenziyasiz mahsulot va xizmatlarni (dori, qurol, qimor, tamaki, alkogol, moliyaviy piramida va h.k.) reklama qilmang.',
    '13. Fikringiz halol bo‘lsin. Post izohining boshida «Reklama» deb yozing (Story bo‘lsa, ekranda ko‘rinsin).',
    '14. Postni kamida 30 kun o‘chirmang va yashirmang.',
    '15. Biznesdan vazifada yozilmagan qo‘shimcha mahsulot yoki pul so‘ramang.',
    '16. Hamkorlikni bajara olmasangiz, darhol biznesga yozing. Olingan mahsulotni qaytaring yoki biznes bilan kelishing.',
    '',
    '<b>Natija</b>',
    '17. Post chiqqach, ilovadagi «So‘rovlarim» bo‘limida post havolasi va ko‘rishlar sonini yuboring.',
    '18. Biznes «Muammo bor» desa, tuzatib, natijani qayta yuboring.',
    '19. Tasdiqlangan hamkorlik saytdagi «Real keyslar» bo‘limiga chiqadi. Telegram ID va telefon ko‘rsatilmaydi.',
    '',
    '<b>Umumiy</b>',
    '20. Bizneslar bilan hurmat bilan muloqot qiling. Qoidani buzgan akkaunt bloklanadi.',
    '21. Blogerlar uchun platforma doim bepul, komissiya yo‘q.',
    '',
    '<b>UGC video</b>',
    '22. UGC vazifada videoni o‘z sahifangizga joylamang: uni faqat biznesga topshirasiz. Biznes uni vazifada yozilgan muddat ichida ishlatadi. Pullik reklamada ishlatish ruxsati vazifada alohida yoziladi.',
    '23. Videoda yuzingiz yoki ovozingiz bo‘lsa, so‘rov yuborib, biznes uni vazifadagi muddat va shartlarda ishlatishiga rozilik bildirasiz. Muddat tugagach biznes uni reklamadan olib tashlaydi.',
    '24. Tayyor videoni shu botga yuboring: «🎬 Videoni yuborish» tugmasini bosing yoki videoni chatga tashlang (sifati uchun fayl sifatida yuborgan ma’qul). Biznes vazifada yozilgan bepul tuzatishlar sonicha tuzatish so‘rashi mumkin. Video vazifadagi talablarga (davomiylik, format, til va h.k.) mos bo‘lsin.',
    '25. UGC video saytdagi «Real keyslar»da chiqmaydi.',
    '',
    `Savollar bo‘lsa: ${CONTACT}`
  ].join('\n'),
  ru: [
    '📋 <b>Miqyos: правила для блогеров</b>',
    '',
    'Здравствуйте! Чтобы сотрудничество с бизнесом было честным для всех, напоминаем основные правила:',
    '',
    '<b>Профиль</b>',
    '1. Каждый профиль проходит проверку командой.',
    '2. Регистрация с 18 лет. Если вы младше, то только с согласия родителей.',
    '3. Указывайте только свою страницу. Один человек — один профиль. Использовать чужую страницу или чужую статистику запрещено.',
    '4. Статистика должна быть настоящей: купленные подписчики, накрутка просмотров и отредактированные скриншоты запрещены.',
    '5. Если изменились подписчики, просмотры или регион, обновите профиль.',
    '',
    '<b>Отклики</b>',
    '6. Прочитайте продукт, формат, срок и регион в задании и только потом отправляйте отклик.',
    '7. Если бизнес указал требования по подписчикам, просмотрам или региону, неподходящий блогер не сможет отправить отклик.',
    '8. Откликайтесь только на задания, которые сможете выполнить. Когда вас приняли, свяжитесь с бизнесом как можно скорее.',
    '9. Telegram и телефон бизнеса открываются только после того, как вашу заявку приняли. Используйте их только для этого сотрудничества.',
    '',
    '<b>Реклама</b>',
    '10. Получив товар (при платном задании — согласовав оплату), опубликуйте рекламу в оговорённом формате и в срок.',
    '11. Если товар с дефектом или отличается от указанного в задании, до публикации напишите бизнесу и @Miqyos_menejer. Если бизнес не передаёт товар или не отвечает, нажмите «Проблема с бизнесом» в разделе «Мои отклики».',
    '12. Не рекламируйте запрещённые законом или нелицензированные товары и услуги (лекарства, оружие, азартные игры, табак, алкоголь, финансовые пирамиды и т.д.).',
    '13. Отзыв должен быть честным. В начале подписи к посту напишите «Реклама» (в Stories — прямо на экране).',
    '14. Не удаляйте и не скрывайте пост минимум 30 дней.',
    '15. Не просите у бизнеса дополнительные товары или деньги, которых нет в задании.',
    '16. Если не можете выполнить сотрудничество, сразу напишите бизнесу. Верните полученный товар или договоритесь с бизнесом.',
    '',
    '<b>Результат</b>',
    '17. После публикации отправьте ссылку на пост и число просмотров в разделе «Мои отклики» в приложении.',
    '18. Если бизнес отметил «Есть проблема», исправьте и отправьте результат повторно.',
    '19. Подтверждённое сотрудничество попадает в раздел «Реальные кейсы» на сайте. Telegram ID и телефон не показываются.',
    '',
    '<b>Общее</b>',
    '20. Общайтесь с бизнесом уважительно. Аккаунт, нарушающий правила, блокируется.',
    '21. Для блогеров платформа всегда бесплатна, комиссии нет.',
    '',
    '<b>UGC-видео</b>',
    '22. В UGC-задании не публикуйте видео у себя: вы передаёте его только бизнесу. Бизнес использует его в указанный в задании срок. Разрешение на платную рекламу указывается в задании отдельно.',
    '23. Если в видео есть ваше лицо или голос, отправляя отклик, вы соглашаетесь, что бизнес использует его на условиях и в сроки из задания. По окончании срока бизнес снимает видео с рекламы.',
    '24. Готовое видео отправьте в этот бот: нажмите «🎬 Отправить видео» или пришлите видео в чат (для качества лучше файлом). Бизнес может попросить правки в пределах числа, указанного в задании. Видео должно соответствовать требованиям из задания (длительность, формат, язык и др.).',
    '25. UGC-видео не появляется в «Реальных кейсах» на сайте.',
    '',
    `Вопросы: ${CONTACT}`
  ].join('\n')
};

export const BLOGGER_NOTICE = 'blogger_rules_notice'; // qiymatlari RULES_NOTICE bilan bir xil

// Hozirgi bizneslarga bir martalik tushuntirish: Miqyos do'kon emas (migratsiya 0018 'go' qiladi).
// Matn manbasi: Loyiha/Muloqot shablonlari/Bizneslar/dokon-emas-xabari.md
export const NOT_SHOP_NOTICE = 'not_shop_notice'; // qiymatlari RULES_NOTICE bilan bir xil

export const NOT_SHOP_MESSAGE = {
  uz: [
    'Assalomu alaykum! Bir narsani aniqlashtirib olmoqchimiz.',
    '',
    '<b>Miqyos mahsulot sotiladigan do‘kon emas.</b> Bu yerda xaridor emas, sizni reklama qiladigan bloger topasiz. Ikki yo‘l bor:',
    '🤝 Barter: blogerga mahsulot yoki xizmatni bepul berasiz.',
    '💵 Pullik: reklama uchun blogerga pul to‘laysiz.',
    '',
    'Evaziga bloger Reels, Stories yoki post chiqaradi. Xaridorlar uning auditoriyasidan keladi.',
    '',
    '<b>Misol:</b> kosmetika do‘koni blogerga krem beradi (yoki reklama uchun to‘laydi), bloger u haqda video chiqaradi, tomoshabinlar do‘konga yozadi.',
    '',
    'Vazifangizni tekshiring: blogerga nima berishingiz yoki qancha to‘lashingiz va qanday reklama xohlashingiz yozilganmi?',
    '',
    `Savol bo‘lsa: ${CONTACT}`
  ].join('\n'),
  ru: [
    'Здравствуйте! Хотим уточнить одну вещь.',
    '',
    '<b>Miqyos — не магазин для продажи товаров.</b> Здесь вы находите не покупателя, а блогера, который вас прорекламирует. Есть два пути:',
    '🤝 Бартер: вы бесплатно даёте блогеру товар или услугу.',
    '💵 Платно: вы платите блогеру за рекламу.',
    '',
    'Взамен блогер выпускает Reels, Stories или пост. Покупатели приходят из его аудитории.',
    '',
    '<b>Пример:</b> магазин косметики даёт блогеру крем (или платит за рекламу), блогер снимает о нём видео, зрители пишут в магазин.',
    '',
    'Проверьте своё задание: указано ли, что вы даёте или сколько платите, и какую рекламу хотите?',
    '',
    `Вопросы: ${CONTACT}`
  ].join('\n')
};

// Bepul sinovi 16-dekabrda tugaydigan bizneslarga tarif haqida bir martalik xabar (migratsiya 0019 'go' qiladi).
// Faqat sinovi hali tugamagan va TARIFF_LAST_DAY gacha (shu kun ham) tugaydiganlarga: matnda sana yozilgan.
// Matn manbasi: Loyiha/Muloqot shablonlari/Bizneslar/tarif-xabari.md
export const TARIFF_NOTICE = 'tariff_notice'; // qiymatlari RULES_NOTICE bilan bir xil
const TARIFF_LAST_DAY = '2026-12-16';

export const TARIFF_MESSAGE = {
  uz: [
    'Assalomu alaykum! Bu Miqyos jamoasi.',
    '',
    '⏳ <b>Bepul sinovingiz 16-dekabrda tugaydi.</b> Shu kuni faol vazifalaringiz yopiladi va yangi vazifa joylab bo‘lmaydi.',
    '',
    'Davom ettirish uchun ta’riflar:',
    '• 1 oy — 199 000 so‘m',
    '• 3 oy — 499 000 so‘m',
    '• 6 oy — 899 000 so‘m',
    '',
    '🎁 Birinchi 30 ta biznesga aksiya: oyiga 99 000 so‘m (3 oygacha), 15-dekabrgacha to‘laganlar uchun.',
    '',
    'Pullik ta’rifda vazifalar soni cheklanmaydi (bir vaqtda 20 tagacha faol vazifa).',
    '',
    'Ulash uchun “Tarif” deb yozing: @Miqyos_menejer',
    'Telefon: +998 93 000 84 99'
  ].join('\n'),
  ru: [
    'Здравствуйте! Это команда Miqyos.',
    '',
    '⏳ <b>Ваш бесплатный пробный период заканчивается 16 декабря.</b> В этот день активные задания закроются, и разместить новое будет нельзя.',
    '',
    'Тарифы:',
    '• 1 месяц — 199 000 сум',
    '• 3 месяца — 499 000 сум',
    '• 6 месяцев — 899 000 сум',
    '',
    '🎁 Акция для первых 30 бизнесов: 99 000 сум в месяц (до 3 месяцев), при оплате до 15 декабря.',
    '',
    'На платном тарифе количество заданий не ограничено (одновременно до 20 активных).',
    '',
    'Чтобы подключить, напишите «Тариф»: @Miqyos_menejer',
    'Телефон: +998 93 000 84 99'
  ].join('\n')
};

// Sinov tugashidan oldingi eslatma (tarif xabaridan keyin). Yuborish: settings.tariff_reminder_notice = 'go'.
export const TARIFF_REMINDER_NOTICE = 'tariff_reminder_notice'; // qiymatlari RULES_NOTICE bilan bir xil

export const TARIFF_REMINDER_MESSAGE = {
  uz: [
    'Assalomu alaykum! Eslatib qo‘yamiz: <b>bepul sinovingiz 16-dekabrda tugaydi.</b> Vazifalaringiz to‘xtab qolmasligi uchun ta’rifni 15-dekabrgacha ulab oling. Aksiya narxi (oyiga 99 000 so‘m) faqat 15-dekabrgacha.',
    '',
    '🛡 Kafolat ham bor: vazifangizga 7 kun ichida kamida 5 ta bloger so‘rov yubormasa, ta’rifni 1 oyga bepul uzaytiramiz (vazifa Toshkent shahri yoki butun O‘zbekiston uchun, obunachi talabi 5 000 gacha, ko‘rish talabisiz, bir marta).',
    '',
    'Ulash uchun “Tarif” deb yozing: @Miqyos_menejer',
    'Telefon: +998 93 000 84 99'
  ].join('\n'),
  ru: [
    'Здравствуйте! Напоминаем: <b>ваш бесплатный пробный период заканчивается 16 декабря.</b> Чтобы задания не остановились, подключите тариф до 15 декабря. Акционная цена (99 000 сум в месяц) действует только до 15 декабря.',
    '',
    '🛡 Есть и гарантия: если за 7 дней на ваше задание откликнется меньше 5 блогеров, мы бесплатно продлим тариф на 1 месяц (задание для города Ташкент или всего Узбекистана, требование по подписчикам до 5 000, без требования по просмотрам, один раз).',
    '',
    'Чтобы подключить, напишите «Тариф»: @Miqyos_menejer',
    'Телефон: +998 93 000 84 99'
  ].join('\n')
};

// Vazifalari 2026-12-08 da yopilgan bizneslarga bir martalik xabar. Yuborish: settings.closed_ads_notice = 'go'.
// Miqyos'ning o'z hisobi (9161445380) kirmaydi.
export const CLOSED_ADS_NOTICE = 'closed_ads_notice'; // qiymatlari RULES_NOTICE bilan bir xil
const CLOSED_AD_IDS = [6, 9, 10, 15, 22, 23, 24, 26, 27, 28, 30, 31, 33, 34, 36, 37, 38, 45];
const OWN_BUSINESS_ID = 9161445380;

export const CLOSED_ADS_MESSAGE = {
  uz: [
    'Assalomu alaykum! Bu Miqyos jamoasi.',
    '',
    'Botdagi oldingi reklama vazifalaringiz yopildi. Ular qayta ochilmaydi.',
    '',
    'Iltimos, qoidalar («📋 Qoidalar») va tijorat taklifimiz («📄 Tijorat taklifi») bilan tanishib chiqib, yangi vazifa joylang.',
    '',
    '❗️ Bloger reklama qilgach, kelishilgan mahsulot yoki pulni albatta bering va blogerlarning xabarlariga javob yozing.',
    '',
    '🎁 Siz uchun bepul ta’rif: <b>2 ta vazifa, 7 kun muddat</b>.',
    '',
    'Savollar bo‘lsa: @Miqyos_menejer · +998 93 000 84 99'
  ].join('\n'),
  ru: [
    'Здравствуйте! Это команда Miqyos.',
    '',
    'Ваши прежние рекламные задания в боте закрыты. Открыть их снова нельзя.',
    '',
    'Пожалуйста, ознакомьтесь с правилами («📋 Правила») и коммерческим предложением, затем разместите новое задание.',
    '',
    '❗️ После рекламы обязательно передайте блогеру оговорённый товар или деньги и отвечайте на сообщения блогеров.',
    '',
    '🎁 Для вас бесплатный тариф: <b>2 задания на 7 дней</b>.',
    '',
    'Вопросы: @Miqyos_menejer · +998 93 000 84 99'
  ].join('\n')
};

// Tasdiqlangan blogerlarga bir martalik xabar. Yuborish: settings.blogger_wait_notice = 'go'.
export const BLOGGER_WAIT_NOTICE = 'blogger_wait_notice'; // qiymatlari RULES_NOTICE bilan bir xil

export const BLOGGER_WAIT_MESSAGE = {
  uz: [
    'Assalomu alaykum! Bu Miqyos jamoasi.',
    '',
    'Botdagi xatoliklarni to‘g‘riladik. Ba’zi so‘rovlaringiz javobsiz qolgani uchun uzr so‘raymiz.',
    '',
    'Endi yangi reklama vazifalari joylana boshlaydi. Iltimos, biroz kuting: yaqin orada vazifalar ko‘payadi.',
    '',
    'Biznes egasi bilan muammo bo‘lsa (mahsulot yoki pul berilmasa, javob yozilmasa), bizga yozing: @Miqyos_menejer'
  ].join('\n'),
  ru: [
    'Здравствуйте! Это команда Miqyos.',
    '',
    'Мы исправили ошибки в боте. Приносим извинения за то, что часть ваших заявок осталась без ответа.',
    '',
    'Скоро начнут появляться новые рекламные задания. Пожалуйста, немного подождите: заданий станет больше.',
    '',
    'Если возникнет проблема с бизнесом (не отдали товар или деньги, не отвечают), напишите нам: @Miqyos_menejer'
  ].join('\n')
};

// Sinovi tugagan bizneslarga 2 ta bepul vazifa taklifi, bir martalik (migratsiya 0036 'go' qiladi).
// Matn manbasi: Loyiha/Muloqot shablonlari/Bizneslar/bepul-davr-xabari-2026-12-23.md
export const FREE_OFFER_NOTICE = 'free_offer_notice'; // qiymatlari RULES_NOTICE bilan bir xil
export const FREE_OFFER_FROM = 1798088400; // 2026-12-24 10:00 (Toshkent): tunda yuborilmaydi

// Ro'yxatdan o'tishda ism yoki biznes nomi o'rniga yozilgan so'zlar, havolalar: xabarda ishlatilmaydi
const NOT_A_NAME = /yo[qʻ‘’'`]|\bqo[yʻ‘’'`]?$|^\d+$/i;
const NOT_A_COMPANY = /https?:|t\.me|sotaman|profil|^mol\b|^market$|^d[uoòў].{0,2}kon$|^бозорда/i;

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function freeOfferText(u) {
  const name = String(u.name || '').trim();
  const company = String(u.company || '').trim();
  const okName = name && !NOT_A_NAME.test(name);
  const okCompany = company && !NOT_A_COMPANY.test(company);
  if (u.lang === 'ru') {
    return [
      `Здравствуйте${okName ? `, ${esc(capital(name))}` : ''}! Я Сарварбек из Miqyos.`,
      '',
      `Хочу бесплатно открыть для ${okCompany ? `«${esc(company)}»` : 'вашего бизнеса'} 2 рекламных задания до 31 января. Вы предлагаете товар или оплату, блогеры сами отправляют заявки, а вы выбираете подходящего. Товар или оплата блогеру с вашей стороны, за Miqyos платить не нужно.`,
      '',
      'Второе задание откроется после того, как вы ответите на заявки по первому и отметите результат.',
      '',
      'Если хотите, первое задание составлю сам. Чтобы начать, напишите «да» менеджеру @Miqyos_menejer.'
    ].join('\n');
  }
  return [
    `Assalomu alaykum${okName ? `, ${esc(capital(name))}` : ''}! Men Sarvarbek, Miqyosdanman.`,
    '',
    `${okCompany ? esc(company) : 'Biznesingiz'} uchun 31-yanvargacha 2 ta reklama vazifasini bepul ochib bermoqchiman. Siz mahsulot yoki pul taklif qilasiz, blogerlar o‘zi so‘rov yuboradi, mosini siz tanlaysiz. Bloger haqi yoki mahsulot sizdan, Miqyos uchun to‘lov yo‘q.`,
    '',
    'Ikkinchi vazifa birinchisining so‘rovlariga javob berib, natijasini belgilaganingizdan keyin ochiladi.',
    '',
    'Xohlasangiz, birinchi vazifani o‘zim yozib beraman. Boshlash uchun @Miqyos_menejer ga «ha» deb yozing.'
  ].join('\n');
}

// Kutayotgan blogerning Instagram havolasi profilniki emas (reel, ulashish...): agent uni topa olmaydi.
// Bir martalik (migratsiya 0038 'go' qiladi), tugma faqat havolani so'raydi (bot.js: edit:fixlink)
export const BAD_LINK_NOTICE = 'bad_link_notice'; // qiymatlari RULES_NOTICE bilan bir xil

export const BAD_LINK_MESSAGE = {
  uz: [
    'Assalomu alaykum! Bu Miqyos jamoasi.',
    '',
    'Arizangizni tekshira olmadik: Instagram profilingiz havolasi noto‘g‘ri yuborilgan (video, “ulashish” yoki boshqa havola).',
    '',
    'Pastdagi tugmani bosing, keyin Instagram’dagi nomingizni (username) yozing. Masalan: @dilnoza.blog',
    '',
    'Boshqa savol berilmaydi. Shundan keyin arizangiz qayta tekshiriladi.'
  ].join('\n'),
  ru: [
    'Здравствуйте! Это команда Miqyos.',
    '',
    'Мы не смогли проверить вашу заявку: ссылка на профиль Instagram указана неверно (видео, «поделиться» или другая ссылка).',
    '',
    'Нажмите кнопку ниже, затем напишите своё имя пользователя (username) в Instagram. Например: @dilnoza.blog',
    '',
    'Других вопросов не будет. После этого мы проверим заявку ещё раз.'
  ].join('\n')
};

export const badLink = (u) => u.platform === 'Instagram' && !instagramUsername(profileUrl(u.platform, u.profile));

// Username to'g'ri yozilgan, lekin Meta akkauntni topmadi: nomi xato yoki akkaunt Professional emas (Meta farqlamaydi).
// Bir martalik (migratsiya 0041 'go' qiladi). Tugmalar: nomni tuzatish (edit:fixlink) yoki qayta tekshirtirish (edit:recheck)
export const NOT_FOUND_NOTICE = 'not_found_notice';

// again — bloger qayta tekshirtirdi, lekin akkaunt yana topilmadi (review.js)
export function notFoundText(u, again = false) {
  const name = esc(instagramUsername(profileUrl(u.platform, u.profile)) || '');
  if (u.lang === 'ru') {
    return [
      ...(again
        ? [`Проверили ещё раз: аккаунт <b>@${name}</b> пока не найден в Instagram. Причина одна из двух:`]
        : ['Здравствуйте! Это команда Miqyos.', '', `Мы не смогли проверить вашу заявку: аккаунт <b>@${name}</b> не найден в Instagram. Обычно причина одна из двух:`]),
      '',
      '1. <b>Ошибка в имени.</b> Сравните его с именем вверху вашего профиля. Если отличается, нажмите «Исправить имя».',
      '',
      '2. <b>Аккаунт личный, не профессиональный.</b> Так бывает, даже если вы видите панель статистики. В Instagram откройте: Настройки → «Тип аккаунта и инструменты» → «Переключиться на профессиональный аккаунт» → «Автор». Это бесплатно. Закрытый профиль станет открытым. Затем нажмите «Готово, проверьте».'
    ].join('\n');
  }
  return [
    ...(again
      ? [`Qayta tekshirdik: Instagram’da <b>@${name}</b> akkaunti hali ham topilmadi. Sababi ikkitadan biri:`]
      : ['Assalomu alaykum! Bu Miqyos jamoasi.', '', `Arizangizni tekshira olmadik: Instagram’da <b>@${name}</b> akkaunti topilmadi. Odatda sababi ikkitadan biri:`]),
    '',
    '1. <b>Nomi xato yozilgan.</b> Uni Instagram profilingiz tepasidagi nom bilan solishtiring. Farq qilsa, “Nomni tuzatish” tugmasini bosing.',
    '',
    '2. <b>Akkaunt shaxsiy, Professional emas.</b> Statistika paneli ko‘rinsa ham shunday bo‘lishi mumkin. Instagram’da oching: Sozlamalar (Настройки) → “Akkaunt turi va vositalar” (Тип аккаунта и инструменты) → “Professional akkauntga o‘tish” (Переключиться на профессиональный аккаунт) → “Muallif” (Автор). Bu bepul. Yopiq profil ochiq bo‘ladi. Keyin “Tayyor, tekshiring” tugmasini bosing.'
  ].join('\n');
}

export const notFoundKeyboard = (u) => ({
  inline_keyboard: [
    [{ text: u.lang === 'ru' ? '✏️ Исправить имя' : '✏️ Nomni tuzatish', callback_data: 'edit:fixlink' }],
    [{ text: u.lang === 'ru' ? '✅ Готово, проверьте' : '✅ Tayyor, tekshiring', callback_data: 'edit:recheck' }]
  ]
});

// Tasdiqlangan, video uslubini hali ko'rsatmagan (users.video_style NULL) blogerlarga savol, bir martalik.
// Yuborish: settings.video_style_notice = 'go' (egasining ruxsatidan keyin). Namunasi: admin botga /videosavol yozadi.
// Tugma "vsq:" (bot.js) javobni moderatsiya guruhiga karta yubormasdan saqlaydi.
export const VIDEO_STYLE_NOTICE = 'video_style_notice'; // qiymatlari RULES_NOTICE bilan bir xil

export const VIDEO_STYLE_MESSAGE = {
  uz: [
    'Assalomu alaykum! Bu Miqyos jamoasi.',
    '',
    '🎬 <b>Videolaringizni qanday tayyorlaysiz?</b>',
    '',
    'Bizneslar o‘ziga mos blogerni oson topishi uchun profilga shu ma’lumotni qo‘shyapmiz. Pastdagi tugmalardan birini bosing.',
    '',
    '• Tasvir yoki qahramon AI bilan yaratilgan bo‘lsa: «AI yordamida»',
    '• Ba’zi videolarni o‘zingiz suratga olib, ba’zilarini AI bilan yaratsangiz: «Ikkalasi ham»',
    '• AI faqat montaj, subtitr yoki ovozni tozalash uchun bo‘lsa: «O‘zim suratga olaman»',
    '',
    'AI bilan ishlasangiz ham vazifalarga avvalgidek so‘rov yuborasiz. Biznes so‘rovingizda «AI video» yoki «Jonli va AI video» belgisini ko‘radi. Jamoa profilingizni ko‘rib, javobni tuzatishi mumkin.'
  ].join('\n'),
  ru: [
    'Здравствуйте! Это команда Miqyos.',
    '',
    '🎬 <b>Как вы создаёте видео?</b>',
    '',
    'Мы добавляем это в профиль, чтобы бизнесу было проще найти подходящего блогера. Нажмите одну из кнопок ниже.',
    '',
    '• Видеоряд или герой созданы с помощью AI: «С помощью AI»',
    '• Часть видео снимаете сами, часть создаёте с помощью AI: «И так, и так»',
    '• AI нужен только для монтажа, субтитров или очистки звука: «Снимаю вживую»',
    '',
    'Если вы работаете с AI, вы откликаетесь на задания как раньше. Бизнес увидит в отклике метку «AI-видео» или «Живое и AI-видео». Команда может посмотреть профиль и исправить ответ.'
  ].join('\n')
};

// preview — admin ko'radigan namuna: tugmasi hech narsa saqlamaydi
export const videoStyleKeyboard = (u, preview = false) => ({
  inline_keyboard: VIDEO_STYLES.map((v) => [{ text: v[u.lang === 'ru' ? 'ru' : 'uz'], callback_data: `vsq:${v.id}${preview ? ':t' : ''}` }])
});

const videoStyleWhere = () => "AND reg_step = 'done' AND moderation = 'approved' AND video_style IS NULL";

// /videosavol: xabarning ikkala tildagi namunasi faqat shu adminga, oxirida nechta blogerga borishi
export async function previewVideoStyle(ctx, chatId) {
  for (const lang of ['uz', 'ru']) {
    await ctx.tg.send(chatId, VIDEO_STYLE_MESSAGE[lang], { reply_markup: videoStyleKeyboard({ lang }, true) });
  }
  const targets = await rulesTargets(ctx.db, 'blogger', botIdOf(ctx.env.BOT_TOKEN), 0, 1000000, videoStyleWhere());
  const ru = targets.filter((u) => u.lang === 'ru').length;
  const state = await getSetting(ctx.db, VIDEO_STYLE_NOTICE);
  return ctx.tg.send(
    chatId,
    `👆 Bu namuna, faqat sizga keldi. Tugmalari hech narsa saqlamaydi.\n\nJavob bermagan tasdiqlangan blogerlar: <b>${targets.length}</b> (o‘zbekcha ${targets.length - ru}, ruscha ${ru}).\nBlogerlarga yuborish: ${!state ? 'boshlanmagan' : state === 'done' ? 'tugagan' : 'ketmoqda'}.`
  );
}

// Statistika rasmi so'ralganda to'xtab qolgan (ro'yxati tugamagan) blogerlarga, bir martalik (migratsiya 0044 'go' qiladi).
// Tugma "stats:skip" (bot.js) rasm savolini o'tkazib yuboradi. Avtomatik eslatmasi hali oldinda turganlarga bormaydi.
export const STATS_STUCK_NOTICE = 'stats_stuck_notice'; // qiymatlari RULES_NOTICE bilan bir xil

export function statsStuckText(u) {
  const instagram = u.platform === 'Instagram'; // ulardan 2-rasm (shaharlar) ham so'raladi
  if (u.lang === 'ru') {
    return [
      'Здравствуйте! Это команда Miqyos.',
      '',
      'Ваша регистрация остановилась на скриншоте статистики. <b>Сейчас он не обязателен</b>, его можно прислать в этот чат и потом.',
      '',
      'Осталось 4 коротких вопроса: ваша тематика, как вы создаёте видео, регион и номер телефона.',
      ...(instagram ? ['', 'Если бот попросит ещё один скриншот, нажмите «Отправлю позже».'] : []),
      '',
      'Когда закончите, мы проверим заявку. После одобрения бот сам напишет, когда появится подходящее вам новое задание.'
    ].join('\n');
  }
  return [
    'Assalomu alaykum! Bu Miqyos jamoasi.',
    '',
    'Ro‘yxatdan o‘tishingiz statistika rasmida to‘xtab qolgan. <b>Rasm hozir shart emas</b>, uni keyin shu chatga yuborsangiz ham bo‘ladi.',
    '',
    '4 ta qisqa savol qoldi: yo‘nalishingiz, videoni qanday tayyorlashingiz, hududingiz va telefon raqamingiz.',
    ...(instagram ? ['', 'Bot yana bitta rasm so‘rasa, «Keyinroq yuboraman» ni bosing.'] : []),
    '',
    'Tugatganingizdan keyin arizangizni tekshiramiz. Tasdiqlansa, sizga mos yangi vazifa chiqqanda bot o‘zi xabar beradi.'
  ].join('\n');
}

const AUDIENCES = {
  statsStuck: {
    key: STATS_STUCK_NOTICE,
    role: 'blogger',
    text: statsStuckText,
    unfinished: true,
    where: () => `AND reg_step = 'stats' AND (reg_reminded2_at IS NOT NULL OR updated_at <= ${now() - MAX_AGE})`,
    keyboard: (u) => ({
      inline_keyboard: [[{ text: u.lang === 'ru' ? '▶️ Продолжить без скриншота' : '▶️ Rasmsiz davom etish', callback_data: 'stats:skip' }]]
    })
  },
  videoStyle: {
    key: VIDEO_STYLE_NOTICE,
    role: 'blogger',
    texts: VIDEO_STYLE_MESSAGE,
    where: videoStyleWhere,
    keyboard: (u) => videoStyleKeyboard(u)
  },
  notFound: {
    key: NOT_FOUND_NOTICE,
    role: 'blogger',
    text: (u) => notFoundText(u),
    where: () => `AND reg_step = 'done' AND moderation = 'pending' AND platform = 'Instagram'
      AND tg_id IN (SELECT user_id FROM blogger_reviews WHERE reviewed_at IS NOT NULL AND reasons LIKE '%${NOT_FOUND_REASON}%')`,
    filter: (u) => !badLink(u), // xato havolalilarga badLink xabari borgan
    keyboard: notFoundKeyboard
  },
  badLink: {
    key: BAD_LINK_NOTICE,
    role: 'blogger',
    texts: BAD_LINK_MESSAGE,
    where: () => "AND reg_step = 'done' AND moderation = 'pending' AND platform = 'Instagram'",
    filter: badLink,
    keyboard: (u) => ({
      inline_keyboard: [[{ text: u.lang === 'ru' ? '🔗 Исправить ссылку' : '🔗 Havolani tuzatish', callback_data: 'edit:fixlink' }]]
    })
  },
  freeOffer: {
    key: FREE_OFFER_NOTICE,
    role: 'business',
    text: freeOfferText,
    notBefore: FREE_OFFER_FROM,
    where: () => `AND tg_id <> ${OWN_BUSINESS_ID}
      AND moderation = 'approved' AND access_plan = 'trial' AND access_until <= ${now()}`
  },
  tariffReminder: {
    key: TARIFF_REMINDER_NOTICE,
    role: 'business',
    texts: TARIFF_REMINDER_MESSAGE,
    where: () => `AND tg_id <> ${OWN_BUSINESS_ID}
      AND moderation = 'approved' AND access_plan = 'trial' AND access_until > ${now()}
      AND access_until < ${dayStart(TARIFF_LAST_DAY) + 86400}`
  },
  bloggerWait: {
    key: BLOGGER_WAIT_NOTICE,
    role: 'blogger',
    texts: BLOGGER_WAIT_MESSAGE,
    where: () => "AND moderation = 'approved'"
  },
  closedAds: {
    key: CLOSED_ADS_NOTICE,
    role: 'business',
    texts: CLOSED_ADS_MESSAGE,
    where: () => `AND tg_id <> ${OWN_BUSINESS_ID}
      AND tg_id IN (SELECT business_id FROM campaigns WHERE id IN (${CLOSED_AD_IDS.join(',')}))`
  },
  business: { key: RULES_NOTICE, role: 'business', texts: BUSINESS_RULES },
  blogger: { key: BLOGGER_NOTICE, role: 'blogger', texts: BLOGGER_RULES },
  notShop: { key: NOT_SHOP_NOTICE, role: 'business', texts: NOT_SHOP_MESSAGE },
  tariff: {
    key: TARIFF_NOTICE,
    role: 'business',
    texts: TARIFF_MESSAGE,
    where: () => `AND moderation = 'approved' AND access_plan = 'trial' AND access_until > ${now()}
      AND access_until < ${dayStart(TARIFF_LAST_DAY) + 86400}`
  }
};

export const rulesText = (role, lang) => AUDIENCES[role].texts[lang === 'ru' ? 'ru' : 'uz'];

// Ommaviy xabar boshlangan vaqt (soniya)
const startedKey = (key) => `${key}_started`;

// Yangi tasdiqlangan foydalanuvchiga yuboriladigan qoidalar yoki null (ommaviy xabarda allaqachon olgan).
// user — qarordan OLDINGI yozuv. Ommaviy xabar hali hech moderatsiyadan o'tmagan, undan oldin ro'yxatdan
// o'tgan va shu botga yozganlarga borgan. Avval rad etilgan bo'lsa, olmagan bo'lishi mumkin — yuboriladi.
export async function approvalRules(db, user, botId) {
  const started = Number(await getSetting(db, startedKey(AUDIENCES[user.role].key))) || 0;
  const got = started && !user.moderated_at && user.registered_at <= started && Number(user.bot_id) === botId;
  return got ? null : rulesText(user.role, user.lang);
}

// unfinished — ro'yxatdan o'tishni hali tugatmaganlar (registered_at yo'q)
const targetsSql = (extra, unfinished) => `SELECT tg_id, lang, name, company, platform, profile FROM users
  WHERE role = ?4 AND registered_at IS ${unfinished ? '' : 'NOT '}NULL AND COALESCE(moderation, '') <> 'rejected'
    AND bot_id = ?1 AND tg_id > ?2 AND tg_id < ${MANAGED_BASE}
    ${extra}
  ORDER BY tg_id LIMIT ?3`;

// Kimlarga boradi (yuborishdan oldin sonini ko'rish uchun ham)
export async function rulesTargets(db, role, botId, after = 0, limit = 1000000, extra = '', unfinished = false) {
  const { results } = await db.prepare(targetsSql(extra, unfinished)).bind(botId, after, limit, role).all();
  return results;
}

export const isTemporary = (e) => !(e instanceof TelegramError) || e.code === 429 || !e.code || e.code >= 500;

// Sozlamani faqat u hali `from` bo'lsa o'zgartiradi. true — o'zgartirdik (navbat bizniki).
export async function swapState(db, key, from, to) {
  const r = await db
    .prepare('UPDATE settings SET value = ?1, updated_at = ?2 WHERE key = ?3 AND value = ?4')
    .bind(to, now(), key, from)
    .run();
  return r.meta.changes > 0;
}

// Bitta ishga tushish (kind: 'business', 'blogger', 'notShop' yoki 'tariff'). Qaytaradi: { sent, skipped, done } yoki null
// (ish yo'q yoki navbatni boshqa ishga tushish oldi).
// Ikki cron ustma-ust ishlasa ham hech kimga ikki marta bormasligi uchun guruh yuborishdan OLDIN band qilinadi:
// sozlama guruh oxiridagi id ga suriladi. Telegram "kuting" desa, yuborilmay qolganlar uchun orqaga qaytariladi.
export async function noticeRules(ctx, kind, { limit = 10 } = {}) {
  const { key, role, texts, text, where, notBefore, filter, keyboard, unfinished } = AUDIENCES[kind];
  if (notBefore && now() < notBefore) return null;
  const state = await getSetting(ctx.db, key);
  if (!state || state === 'done') return null;

  let after = 0;
  if (state !== 'go') {
    try {
      after = Number(JSON.parse(state).after) || 0;
    } catch {
      return null;
    }
  }

  const targets = await rulesTargets(ctx.db, role, botIdOf(ctx.env.BOT_TOKEN), after, limit, where?.(), unfinished);
  const last = targets.length ? targets[targets.length - 1].tg_id : after;
  const claimed = targets.length < limit ? 'done' : JSON.stringify({ after: last });
  if (!(await swapState(ctx.db, key, state, claimed))) return null;
  if (state === 'go') await setSetting(ctx.db, startedKey(key), now());

  let sent = 0;
  let skipped = 0;
  let stopped = false;
  for (const u of targets) {
    if (filter && !filter(u)) {
      after = u.tg_id;
      continue;
    }
    try {
      await ctx.tg.send(u.tg_id, text ? text(u) : texts[u.lang === 'ru' ? 'ru' : 'uz'], keyboard ? { reply_markup: keyboard(u) } : undefined);
      sent += 1;
    } catch (e) {
      // "Kuting" yoki tarmoq xatosi: keyingi daqiqada shu odamdan davom etamiz.
      // Botni bloklagan (403) yoki chat topilmagan (400) — o'tkazib yuboramiz.
      if (isTemporary(e)) {
        stopped = true;
        break;
      }
      skipped += 1;
    }
    after = u.tg_id;
  }
  if (stopped) await swapState(ctx.db, key, claimed, after ? JSON.stringify({ after }) : 'go');
  return { sent, skipped, done: !stopped && claimed === 'done' };
}
