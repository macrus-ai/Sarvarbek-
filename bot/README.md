# Miqyos Telegram boti va mini ilovasi

Bizneslar va blogerlar botda ro‘yxatdan o‘tadi. Bizneslar botdagi mini ilovaga reklama vazifasi joylaydi, blogerlar ko‘rib so‘rov yuboradi, so‘rovlar esa bizneslarga shu bot orqali keladi.

## Qanday ishlaydi

1. **Ro‘yxatdan o‘tish (bot ichida).** `/start` → til (o‘zbekcha / ruscha) → "Biznes egasiman" yoki "Blogerman".
   - **Biznes:** ism, do‘kon yoki kompaniya nomi, soha (17 ta katta soha; avval soha tugmasi, keyin uning ichidan aniq tur), biznes joylashgan hudud (14 ta hudud; avval ro‘yxatdan o‘tgan va jamoa kiritgan bizneslarda bo‘sh), telefon ("Raqamni yuborish" tugmasi).
   - **Bloger:** ism, asosiy tarmoq, profil havolasi ("Instagram profilingiz havolasini yuboring"; @username ham bo‘ladi, bot uni to‘liq havolaga aylantiradi va boshqa saytning havolasini qabul qilmaydi), obunachilar soni, ko‘rishlar (pastga qarang), statistika skrinshoti (ixtiyoriy: har savoldan oldin namuna rasm ko‘rsatiladi; Instagram blogeri ikkita rasm yuboradi: 1) professional panelning bosh sahifasi — ko‘rishlar, obunachilar, o‘sish, 30 kun (`stats_file_id`), 2) «Аудитория» → shaharlar bo‘yicha foizlar (`stats2_file_id`, qadam `stats_geo`); boshqa platformada bitta rasm. Har rasmni Claude yuborilgan zahoti tekshiradi (`src/statscheck.js`): faqat aniq noto‘g‘ri rasm qabul qilinmaydi (statistika emas, botning o‘z namunasi yoki shaharlar o‘rniga davlatlar) va bloger to‘g‘risini yuboradi; Instagramning boshqa statistika ekrani qabul qilinadi (keyin tekshiruvchi agent va jamoa ko‘radi). Rad etilganda Claude nima ko‘rgani Worker logiga yoziladi (`stats rejected:`). Ikki rasm albom bo‘lib bir vaqtda kelsa, holat bazadan qayta o‘qiladi va ikkalasi o‘z joyiga tushadi. Rasm fayl (hujjat) bo‘lib kelsa saqlanmaydi: blogerdan oddiy rasm qilib yuborish so‘raladi. Claude rasmni botning imzoli manzilidan (`/img/t/<file_id>/<imzo>.jpg`) o‘zi oladi: Telegram fayl havolasi (unda bot tokeni bor) yuborilmaydi va rasm baytlari webhook so‘rovida kodlanmaydi (Cloudflare protsessor vaqti). Ikki rasm teskari tartibda kelsa, ikkalasi ham o‘z joyiga saqlanadi. Kalit yo‘q yoki AI xato bersa, rasm qabul qilinadi: ro‘yxatdan o‘tish to‘xtamaydi. 1-rasmni yuborgan bloger ✅ “Tasdiqlangan” belgisi oladi va biznesga kelgan so‘rovlarda birinchi chiqadi; rasmni keyinroq ham chatga yuborish mumkin: AI uning turini aniqlab, to‘g‘ri joyga qo‘yadi), yo‘nalish (21 ta variant, oxirgisi "Boshqa"), auditoriyasi joylashgan hudud (14 ta hudud), telefon.
   - **Bloger ko‘rishlari (oraliq tugmalar bilan).** Instagram blogeridan to‘rtta savol, shu tartibda: Reels o‘rtacha ko‘rishlari, Postlar o‘rtacha ko‘rishlari, Istoriya (storis) o‘rtacha ko‘rishlari, Qamrov — oxirgi 30 kunda qamrab olingan akkauntlar (Instagram statistikasidagi "Qamrab olingan akkauntlar" / "Accounts reached"; 5 000 gacha … 1 000 000+). Telegram, TikTok va YouTube blogeridan bitta savol: postlar (Telegram) yoki videolar (TikTok, YouTube) o‘rtacha ko‘rishlari. Hamma joyda (moderatsiya kartasi, admin panel, biznesga keladigan so‘rov, mini ilova) aniq nom bilan ko‘rinadi: "Reels (o‘rtacha)", "Postlar (o‘rtacha)", "Istoriya (o‘rtacha)", "Qamrov (30 kun)"; boshqa platformalarda "Postlar (o‘rtacha)" yoki "Videolar (o‘rtacha)". Bloger Instagramdan boshqa tarmoqqa o‘tsa, Instagram ko‘rsatkichlari o‘chiriladi.
   - **Eski Instagram blogerlari** (bu yangilanishdan oldin ro‘yxatdan o‘tganlar) da reels, postlar va qamrov bo‘sh: moderatsiya kartasi va admin panelda "kiritilmagan" deb chiqadi, avvalgi birlashgan "Reels va postlar" qiymati esa "Reels va postlar (eski)" deb ko‘rsatiladi (yangi reels yoki postlar kiritilgach ko‘rinmaydi). Ularga xabar yuborilmaydi; "✏️ Ma’lumotlarni yangilash" orqali o‘zlari to‘ldirishi mumkin. Bazada: `reach` (Instagramda istoriya), `reels_views`, `posts_views`, `accounts_reached`, eski `reels_reach` (migratsiya `0008`).
2. **Biznes** mini ilovada reklama vazifasi joylaydi: rasm (ixtiyoriy), mahsulot, toifa, hudud (bir yoki bir nechta, yoki butun O‘zbekiston; bazada `campaigns.region` da vergul bilan), qiymati, platformalar, format, kerakli obunachilar, kerakli o‘rtacha ko‘rish (ixtiyoriy), muddat, blogerlar soni.
   - **Joylangan vazifani biznes o‘zgartira olmaydi** (matn ham, rasm ham): faqat yopish mumkin (yopilgan vazifa qayta ochilmaydi, yangisi joylanadi). Vazifa sahifasida "xato bo‘lsa, botga yozing: moderator tuzatib beradi" degan eslatma bor. Tahrirlash faqat admin panelda. Rasmni almashtirish yoki olib tashlashga urinish `campaign_locked` (403) qaytaradi.
   - **Blogerga topshiriq (ixtiyoriy):** vazifa shaklida uchta savol — videoda nima ko‘rsatilsin, nima aytilsin, namuna havola. Alohida ustun yo‘q: javoblar sarlavhali qator bo‘lib tavsifga qo‘shiladi (`public/app.js`, `fullDescription`), jami 600 belgi. Tavsifdagi havolalar bosiladi.
   - **Bloger tarixi:** biznesga kelgan so‘rovda (bot xabari va mini ilova) blogerning tasdiqlangan ishlari soni va o‘rtacha bahosi ko‘rinadi. Ish bajarmagan blogerda qator chiqmaydi.
3. **Bloger** mini ilovada reklama vazifalarini ko‘radi va so‘rov yuboradi. Filtrlar: qidiruv, toifa, hudud (standart holatda hamma hududlar: blogerga hamma vazifalar ko‘rinadi, mos kelmaganlari "Talabga mos emas" belgisi bilan), platforma, saralash (yangilari yoki qimmatroq) va "Faqat menga moslari" (obunachi va ko‘rish talabi, hudud, bo‘sh o‘rin va hali so‘rov yuborilmaganlar). Filtrlar blogerning qurilmasida eslab qolinadi.
4. **Biznesga botda xabar keladi**, xabarda "✅ Qabul qilish" va "❌ Rad etish" tugmalari bor. Xuddi shuni mini ilovadagi "So‘rovlar" bo‘limida ham qilish mumkin. U yerda so‘rovlarni holat (yangi, qabul qilingan, hammasi), vazifa va blogerning hududi bo‘yicha filtrlash, obunachilar soni bo‘yicha saralash mumkin.
5. **Blogerga javob botda keladi.** So‘rov qabul qilinsa, biznesning telefoni va Telegrami yuboriladi. Biznes ham blogerning telefonini ko‘radi.
6. **Xavfsiz barter: natija.** Bloger reklamani joylagach, mini ilovadagi "So‘rovlarim" bo‘limida post havolasini (ixtiyoriy: ko‘rishlar soni va izoh) yuboradi. Biznesga botda "✅ Bajarildi" / "⚠️ Muammo bor" tugmali xabar keladi (mini ilovada ham, baho 1–5 va fikr bilan). Tafsiloti pastda.
7. **Shikoyat.** Qabul qilingan va natijasi hali tasdiqlanmagan so‘rovda bloger "So‘rovlarim" bo‘limidagi "⚠️ Biznes bilan muammo" orqali bir marta shikoyat yuboradi (mahsulot/pul berilmadi, javob yo‘q, vazifada yo‘q talab, boshqa). Jamoaga (vazifalar guruhi) `#Shikoyat` kartasi "🚫 Biznesni bloklash" tugmasi bilan keladi; biznesga avtomatik xabar bormaydi. Admin panel: "So‘rovlar" → "Shikoyatlar".

Qo‘shimcha:
- Bo‘sh o‘rinlar soni hisobga olinadi: oxirgi o‘rin qabul qilinganda vazifa o‘zi yopiladi (yangi so‘rov qabul qilinmaydi, biznesga xabar boradi).
- Auditoriya hududi yo‘q eski blogerlardan mini ilova uni bir marta so‘raydi.
- **Vazifa talablari** (2026-11-29): faqat uchta — obunachi, o‘rtacha ko‘rish va hudud. Obunachi va ko‘rish talabi ixtiyoriy (biznes bittasini, ikkalasini yoki hech birini qo‘yadi; bo‘sh — shart yo‘q). Hudud: vazifa butun O‘zbekiston uchun bo‘lsa — hammaga, aks holda auditoriyasi vazifadagi hududlardan birida bo‘lgan blogerlarga. Yo‘nalish (niche) bo‘yicha cheklov yo‘q. Vazifalar hamma blogerga ko‘rinadi; talabga javob bermagan bloger so‘rov yubora olmaydi: kartada "Talabga mos emas", vazifa ichida "Nega so‘rov yubora olmaysiz" — har bir bajarilmagan talab, profilidagi qiymat va nima qilish kerakligi (masalan, "Ma’lumotlarni yangilash" orqali yangilash). Bloger oraliq tanlagani uchun qoida: oraliqning yuqori chegarasi talabdan katta bo‘lsa — mos (`services.js`: `followersOk`, `viewsOk`, `regionOk`, `unmetRequirements`). Ko‘rish: Instagram — reels (eski profilda "Reels va postlar"), Telegram — post, YouTube — video. Ko‘rishlari yoki hududi kiritilmagan bloger shu talabli vazifaga o‘tmaydi. Obunachilar ro‘yxatida "1 000 gacha" bor (kichik blogerlar).
- Biznesga kelgan so‘rovda blogerning profil havolasi, obunachilari, ko‘rishlari va qamrovi, yo‘nalishi, auditoriya hududi va statistika skrinshoti (rasm bo‘lib) bor. Hududlar skrinshoti bo‘lsa, xabarda «📍 Hududlar skrinshoti» tugmasi: bosilganda bot rasmni shu chatga, xabarga javob qilib yuboradi (brauzer ochilmaydi), tugma qarordan keyin ham qoladi. Mini ilovada ikkinchi rasm. Moderatsiya kartasida va jamoa biznesining so‘rov kartasida ham shu tugma. 2026-12-16 gacha yuborilgan kartalardagi eski havola tugmasini bir martalik ish (`src/geofix.js`, `settings.geo_buttons_fix`) cron orqali yangisiga almashtiradi. Blogerning Telegram profili va telefon raqami faqat so‘rov qabul qilingandan keyin ko‘rinadi.
- Ro‘yxatdan o‘tishda maxfiylik siyosatiga havola ko‘rsatiladi (saytdagi `privacy.html`, manzil `wrangler.toml` dagi `PRIVACY_URL` da).
- Har bir savolda (til va rol tanlashdan boshqa) "⬅️ Orqaga" tugmasi bor: bosilsa oldingi savol qaytadan beriladi, javobni to‘g‘rilash mumkin (Instagramga xos qadamlar bo‘lmasa, o‘tkazib yuboriladi). Telefon savolida u oddiy tugma, qolganlarida inline tugma. Eskirgan "Orqaga" tugmasi ishlamaydi.
- Bloger ma’lumotlarini botdagi "✏️ Ma’lumotlarni yangilash" tugmasi bilan yangilaydi. Biznesda bu tugma yo‘q. "Biznesni o‘chirish" botda ko‘rinmaydi (tasodifan bosilmasin): u mini ilovada "Vazifalarim" sahifasining eng pastida kichik havola. U tasdiqdan keyin biznesning profili, barcha vazifalari va ularga kelgan so‘rovlarni o‘chiradi, so‘ng biznes qaytadan ro‘yxatdan o‘tadi va yana moderatsiyadan o‘tadi (eski vazifalar qolmaydi).
- `/delete` foydalanuvchining profili, vazifalari va so‘rovlarini tasdiqdan keyin butunlay o‘chiradi. `/privacy` siyosat havolasini yuboradi.

### Yangi vazifa haqida blogerlarga xabar

- Vazifa tasdiqlanganda (botdagi tugma yoki admin panel; moderatorlar bo‘lmasa — joylanganda) u navbatga tushadi (`ad_broadcasts` jadvali). Cloudflare cron har daqiqada (`wrangler.toml` dagi `[triggers]`) navbatdagi blogerlarga xabar yuboradi: `src/broadcast.js`.
- **Kimga boradi:** tasdiqlangan, xabarlarni o‘chirmagan bloger; platformasi vazifada bor; auditoriya hududi vazifa hududlaridan biri (yoki vazifa butun O‘zbekiston uchun); obunachilari va ko‘rishlari talabga yetadi (`followersOk` / `viewsOk` bilan bir xil qoida); hali so‘rov yubormagan. Biznesga va moderatsiyadagi blogerga bormaydi.
- **Xabar:** vazifa nomi, toifa, biznes, qiymati, format, muddat, hudud, kerakli obunachilar va ko‘rishlar (rasm bo‘lsa — rasm bilan). Tugmalar: "👀 Vazifani ko‘rish" (mini ilovada vazifani darhol ochadi: `/?c=ID`) va "🔕 Bunday xabarlarni o‘chirish".
- **Keyin qo‘shilgan bloger:** bu xabar faqat vazifa tasdiqlangan paytdagi blogerlarga boradi. Shuning uchun yangi bloger tasdiqlanganda (yoki moderatorlar bo‘lmasa, ro‘yxatdan o‘tganda) unga **hozir ochiq mos vazifalar** haqida bitta xabar boradi: `services.js` dagi `sendOpenAds`. Qoidalar xuddi yuqoridagidek, qo‘shimcha ravishda o‘rinlari to‘lgan vazifa chiqmaydi. Navbati hali tugamagan va cron shu blogerga baribir yetib boradigan vazifa ro‘yxatga kirmaydi (ikki marta kelmasin). Xabarda eng yangi 5 tasi (nomi, biznes, qiymati), har biriga "👀" tugmasi (`/?c=ID`), 5 tadan ko‘p bo‘lsa "📋 Barcha vazifalar" tugmasi va "🔕 Bunday xabarlarni o‘chirish". Mos vazifa bo‘lmasa yoki bloger xabarlarni o‘chirgan bo‘lsa, xabar yuborilmaydi.
- **Tezlik:** bitta ishga tushishda 15 ta bloger (`LIMITS.adNotifyBatch`): bepul tarifda bitta ishga tushishda 50 tagacha tashqi so‘rov (Telegram + D1) mumkin. Ya’ni soatiga ~900 bloger. Pullik tarifga o‘tilsa, `wrangler.toml` dagi `[vars]` ga `AD_NOTIFY_BATCH = "100"` qo‘shib tezlashtirish mumkin.
- Botni bloklagan blogerga (Telegram 403) boshqa yuborilmaydi (`notify_ads = 0`). Telegram "kuting" desa (429) yoki tarmoq xatosi bo‘lsa, navbat to‘xtaydi va keyingi daqiqada o‘sha blogerdan davom etadi.
- Vazifa yopilsa, o‘rinlari to‘lsa yoki o‘chirilsa, xabarlar to‘xtaydi. Bir vazifa haqida bir marta yuboriladi.
- `/xabarlar` — bloger xabarlarni yoqadi yoki o‘chiradi. Mini ilova manzili cron uchun `/setup` da `settings.app_origin` ga yoziladi (har deployda).
- Pastki tugmalar: tasdiqlangan foydalanuvchiga buyruqlar yozish maydoni ostida tugma bo‘lib chiqadi (`services.js` `menuKeyboard`; `/start`, `/app`, tasdiq xabaridan keyin). Tugma matni `bot.js` da mos buyruqqa aylanadi. Ilova tugmasi `web_app` emas: pastki klaviaturadan ochilgan mini ilovada `initData` bo‘lmaydi.

### Xavfsiz barter va saytdagi "Real keyslar"

Kod: `src/results.js`, baza: `migrations/0012_results.sql` (`applications.result_status` va boshqa ustunlar, `users.public_id`).

- **Holatlar:** natija yo‘q → `submitted` (bloger havola yubordi) → `confirmed` (biznes "Bajarildi" dedi) yoki `disputed` ("Muammo bor"). `disputed` bo‘lsa, bloger tuzatib qayta yuboradi. Tasdiqlangan natijani bloger o‘zgartira olmaydi.
- **Bloger:** faqat qabul qilingan o‘z so‘rovi uchun. Havola `http(s)` bo‘lishi shart (`instagram.com/...` kabi yozilsa, `https://` qo‘shiladi), 300 belgigacha. Tasdiqlangunga qadar havolani o‘zgartirish mumkin ("Havolani o‘zgartirish").
- **Biznes:** botdagi tugmalar yoki mini ilova ("So‘rovlar" → "Yangi" bo‘limida tekshirish kutayotgan natijalar ham chiqadi). Mini ilovada baho (1–5 yulduz) va fikr qo‘shiladi, tasdiqlangandan keyin ham fikr qoldirish mumkin. "Muammo bor" bo‘lsa, blogerga va jamoaga (vazifalar guruhi, ikki tomonning telefoni bilan) xabar boradi.
- **Keys:** natija tasdiqlanganda biznesga saytdagi ochiq id (`users.public_id`, tasodifiy 10 belgi, Telegram ID emas) beriladi, blogerga sayt havolasi yuboriladi, jamoaga "#Keys" kartasi keladi. Kartadagi "🙈 Saytdan yashirish" / "👁 Saytda ko‘rsatish" tugmalari keysni saytdan olib tashlaydi yoki qaytaradi (adminlar va guruh a’zolari).
- **Ochiq API (kirishsiz, sayt uchun, CORS `*`, 60 soniya kesh):** `GET /public/cases` — keyslari bor bizneslar (nomi, toifasi, hududi, hamkorliklar, blogerlar, ko‘rishlar soni); `GET /public/cases/<public_id>` — biznesning tasdiqlangan barcha vazifalari va har biri bo‘yicha natijalar (bloger ismi, platformasi, profil havolasi, obunachilar oralig‘i, post havolasi, ko‘rishlar, biznes fikri va bahosi). Telefon, Telegram ID va username chiqmaydi. Rad etilgan biznes yoki vazifa, yashirilgan keys ko‘rinmaydi.
- **Sayt:** bosh sahifadagi "Real keyslar" bo‘limi (`#keyslar`) va `keyslar.html` (`?b=<public_id>` — bitta biznes), skript `assets/js/cases.js`, API manzili `assets/js/config.js` dagi `apiBase`. Keys havolasi `wrangler.toml` dagi `SITE_URL` (standart `https://miqyos.uz`) dan yasaladi.

### Saytdagi reklama arizasi

Biznes egasi botga kirmasdan saytda (`biznes.html#ariza`) ariza qoldiradi: ism, telefon, biznes nomi, nimani reklama qilmoqchi, hamkorlik turi (barter, pul, UGC video yoki "bilmayman") va ixtiyoriy Telegram. Forma `POST /public/lead` ga yuboradi (`src/lead.js`). Ariza avval `site_leads` jadvaliga yoziladi, keyin bizneslar guruhiga (guruh bo‘lmasa `ADMIN_IDS` ga) karta keladi: telefon, Telegram tugmasi va "✅ Bog‘landim". Tugmani bosgan moderator kartada yoziladi, ariza `contacted` bo‘ladi. Menejer qo‘ng‘iroq qilib, vazifani biznes bilan birga joylaydi (kerak bo‘lsa jamoa kiritgan biznes, `managed.js`).

Spamga qarshi: ko‘rinmas tuzoq maydon, formani 3 soniyadan tez yuborish rad etiladi (ikkalasida javob "ok", lekin hech narsa saqlanmaydi), maydonlar uzunligi cheklangan, telefon faqat O‘zbekiston raqami, bitta manzildan 10 daqiqada 3 tagacha ariza (IP o‘zi emas, xeshi saqlanadi), shu raqamdan 1 soat ichidagi takror ariza jamoaga qayta bormaydi.

### Moderatsiya

Yangi bloger va biznes ro‘yxatdan o‘tgach **moderatsiyada** turadi: ilova ochilmaydi, botda "Profilingiz moderatsiyada" xabari chiqadi. Jamoa tasdiqlagandan keyingina platformadan foydalanadi.

- Har bir yangi profil haqida jamoaga karta keladi: `#Yangi_bloger` yoki `#Yangi_biznes`. Kartada "✅ Tasdiqlash" va "❌ Rad etish" tugmalari, blogerda esa "🎬 UGC uchun" (obunachisi kam blogerni faqat UGC video uchun qabul qiladi, `users.ugc_only`) va "🔗 Profilni ochish" tugmalari ham bor. Admin panelda bu "Faqat UGC uchun" tugmasi. Tugma qo‘shilguncha yuborilgan, hali kutayotgan kartalarni cron bir marta yangilaydi (`settings.ugc_buttons_fix`). Instagram uchun faqat profil havolasi yoki @username qabul qilinadi; reel yoki ulashish havolasi bilan kutayotganlardan to‘g‘risi bir marta so‘raladi (`settings.bad_link_notice`, tugma `edit:fixlink`). Username’i bor, lekin Meta topa olmaganlardan nomini va Professional akkauntini tekshirish bir marta so‘raladi (`settings.not_found_notice`); “Tayyor, tekshiring” (`edit:recheck`) arizani navbatga qaytaradi, 10 daqiqada bir martadan ko‘p emas; yangi arizada yoki qayta tekshiruvda akkaunt topilmasa, bot blogerga shu tugmalar bilan darhol yozadi. Ro‘yxatdan o‘tishda statistika rasmida to‘xtab qolgan, ikkala eslatmani olgan blogerlarga “Rasmsiz davom etish” (`stats:skip`) tugmasi bilan bir marta yoziladi (`settings.stats_stuck_notice`).
- Tasdiqlansa, foydalanuvchiga "Profilingiz tasdiqlandi" xabari va ilova tugmasi boradi. Rad etilsa, "Qayta yuborish" tugmasi bilan xabar boradi: ma’lumotlarni to‘g‘rilab, qayta yuborsa, yana moderatsiyaga tushadi.
- Tasdiqlangan foydalanuvchi ma’lumotlarini yangilasa, `#Profil_yangilandi` kartasi "🚫 Bloklash" tugmasi bilan keladi. Bloklangan biznesning faol vazifalari yopiladi.
- Guruhda har bir foydalanuvchining faqat oxirgi kartasi qoladi: u qayta ro‘yxatdan o‘tsa yoki ma’lumotlarini yangilasa, yangi karta kelgach eskilari o‘chiriladi (`mod_cards` jadvali). 48 soatdan eski kartani bot faqat guruhda xabarlarni o‘chirish huquqi bilan admin bo‘lsa o‘chira oladi, aks holda undagi ma’lumot va tugmalar olib tashlanadi. Qaror bitta kartada yoki admin panelda qabul qilinsa, qolgan kartalarda ham natija yoziladi va tugmalar yo‘qoladi.
- Reklama vazifalari ham moderatsiyadan o‘tadi: yangi vazifa `#Yangi_elon` kartasi "✅ Tasdiqlash" va "❌ Rad etish" tugmalari bilan keladi va tasdiqlanguncha blogerlarga ko‘rinmaydi. Tasdiqlangach kartada "🚫 Vazifani yopish" tugmasi qoladi. Rad etilgan vazifa yopiladi va qayta ochilmaydi. Biznesga natija botda keladi, mini ilovada vazifa holati ("Moderatsiyada", "Rad etilgan") ko‘rinadi.
- Vazifaga rasm qo‘shilsa, rasmning o‘zi `#Elon_rasmi` bilan keladi (moderatsiyadagi vazifaniki — tasdiqlash tugmalari bilan).
- `/crm` — Miqyos CRM havolasi tugmada (faqat `ADMIN_IDS`). CRM'ga kirish uning o‘z login va paroli bilan.
- `/moderatsiya` — tasdiq kutayotgan profillar va vazifalar kartalarini qayta yuboradi (har bir guruhga o‘zinikini). `/stats` — foydalanuvchilar, moderatsiyadagi profillar va vazifalar, faol vazifalar va so‘rovlar soni.
- `/korishlar` — tasdiqlangan keyslar ro‘yxati (raqami, biznes, bloger, ko‘rishlar soni, post havolasi). `/korishlar 12 7200` — 12-keysning ko‘rishlar sonini 7 200 qiladi; saytdagi "Real keyslar" 1 daqiqa ichida yangilanadi. Instagram ko‘rishlar sonini ochiq bermaydi, shuning uchun jamoa uni har kuni postdan qarab qo‘lda yangilaydi. Adminlar shaxsiy chatda, moderatsiya guruhida esa guruh a’zolari ham ishlata oladi.
- **Ma’lumotlarni yangilash (bloger):** ro‘yxatdan o‘tgan blogerga menyu chiqadi (statistika, statistika rasmi, platforma va havola, ism, yo‘nalish, video uslubi, hudud, telefon); faqat tanlangan savollar beriladi, `reg_step` `done` bo‘lib qoladi (`users.edit_step`). Akkaunt (platforma yoki havola) o‘zgarsa, tasdiqlangan bloger qayta ko‘rikka (`pending`) tushadi. Rasm yubormagan blogerda bosh menyuda “📸 Statistika rasmini yuborish” tugmasi bor.
- **Video uslubi** (`users.video_style`, `0043_video_style.sql`): yo‘nalishdan keyin blogerdan videolarini qanday tayyorlashi so‘raladi: `self` (o‘zi suratga oladi), `ai` (AI yordamida), `both` (ikkalasi ham). AI faqat montaj, subtitr yoki ovozni tozalashda ishlatilsa, bu `self`. Biznesga kelgan so‘rovda (bot xabari va mini ilova) `ai` uchun “✨ AI video”, `both` uchun “✨ Jonli va AI video” belgisi chiqadi; `self` va javobsiz (`NULL`, eski blogerlar) uchun belgi yo‘q. Belgi “Tasdiqlangan”dan alohida. Moderator uni admin paneldagi bloger oynasida tuzatadi (`POST /api/admin/users/:id/video-style`), bloger esa “Ma’lumotlarni o‘zgartirish” menyusida.
- **Video uslubi savoli** (eski blogerlarga, bir martalik): `settings.video_style_notice = 'go'` bo‘lsa, cron uni tasdiqlangan va `video_style` bo‘sh blogerlarga yuboradi (`src/rules.js`). Egasining ruxsatisiz yoqilmaydi. Admin botga `/videosavol` yozsa, namuna (uz va ru) faqat o‘ziga keladi va nechta blogerga borishi ko‘rinadi. Javob moderatsiya guruhiga karta yubormaydi. `video_style` hali bo‘sh bloger ilovada vazifaga so‘rov yuborayotganda ham shu savolga bir marta javob beradi (javobsiz so‘rov: 409 `video_style`).
- **Referal havola** (reklama bergan blogerni hisoblash): `t.me/miqyosbot?start=blogger-uz-ref-dildora`. `ref-<kod>` oxiriga qo‘shiladi, kod 1–30 ta lotin harf yoki raqam. Rol va til tayyor bo‘lsa, savol o‘tkazib yuboriladi. Kod faqat yangi (ro‘yxatdan o‘tmagan) foydalanuvchiga va birinchi marta saqlanadi (`users.ref`). Admin botda `/ref` (hamma kodlar) yozsa: jami kelganlar, ro‘yxatdan o‘tganlar, tasdiqlangan bloger va biznes soni chiqadi. `/ref dildora` esa shu kod bilan kelgan oxirgi 30 kishining ro‘yxatini ham beradi: ism, @username, rol, moderatsiya holati, platforma, obunachi oralig‘i va profil havolasi (telefon chiqmaydi).
- Bu yangilanishdan oldin ro‘yxatdan o‘tganlar tasdiqlangan hisoblanadi.

#### Tekshiruvchi agent (`src/review.js`)

Yangi (yoki qayta yuborgan) Instagram blogeri moderatsiyaga tushganda agent bir-ikki daqiqada uning kartasiga javob qilib xulosa yozadi: **Mos**, **Shubhali** yoki **Mos emas**, sabablari bilan. **Mos** blogerni agent o‘zi tasdiqlaydi (bloger odatdagi tasdiq xabarini oladi, kartada “Tasdiqlandi · 🤖 Tekshiruvchi” yoziladi); AI tekshiruvi ishlamagan bo‘lsa, tasdiqlamaydi. **Shubhali** va **Mos emas** holatida qarorni odam qabul qiladi, agent hech kimni rad etmaydi.

**Faqat UGC (`users.ugc_only`):** Instagramdagi obunachi 500 dan kam, taqiqlangan reklama yo‘q va AI ishlagan bo‘lsa, agent blogerni faqat UGC video uchun qabul qiladi: post (pullik va barter) vazifalari haqida xabar bormaydi va so‘rov yuborolmaydi. Bloger ma’lumotini yangilaganda agent obunachi sonini Instagramdan qayta tekshiradi: 500+ va “Mos” bo‘lsa o‘zi ochadi, aks holda jamoa yangilanish kartasidagi “🔓 To‘liq kirish ochish” tugmasini bosadi. Botda tanlangan oraliq bo‘yicha hech narsa ochilmaydi. Oldin tasdiqlanganlarga ta’sir qilmaydi.

- **Skrinshot keyin:** skrinshot yo‘qligi “Shubhali” qilmaydi. Tasdiq xabarida bloger rasmni keyinroq shunchaki yuborishi so‘raladi (tugmasiz); rasm anketaga qo‘shiladi, jamoaga karta boradi va agent uni tekshirib xulosa yozadi (holatni o‘zgartirmaydi).
- **Mos:** kamida 500 obunachi; tanlagan obunachi oralig‘i haqiqiysiga to‘g‘ri (10% farqgacha); kamida 9 ta post, oxirgisi 30 kun ichida; o‘rtacha layk va izoh obunachining kamida 1%i; skrinshot bo‘lsa, tanlagan raqamlariga mos.
- **Mos emas:** 500 dan kam obunachi yoki taqiqlangan reklama (qimor va bukmekerlik, 18+, moliyaviy piramida, alkogol va tamaki).
- **Shubhali:** qolgan har qanday bajarilmagan yoki tekshirib bo‘lmagan talab (jumladan Meta topa olmagan akkaunt: havola xato yoki akkaunt shaxsiy).
- Raqamlarni kod hisoblaydi; Claude (`claude-sonnet-5-5`) faqat skrinshotni o‘qiydi va taqiqlangan reklamani qidiradi. Skrinshotdan o‘qilgan akkaunt nomi, obunachi va 30 kunlik qamrovni kod Instagram bilan solishtiradi: boshqa nom, obunachi farqi 20% dan katta yoki qamrov obunachidan 30 baravar ko‘p bo‘lsa — “Shubhali”. Qamrovning o‘zini Instagramdan olib bo‘lmaydi (u yopiq ma’lumot). Ism, telefon va Telegram ma’lumotlari yuborilmaydi.
- Navbat `blogger_reviews` jadvalida, cron daqiqada bittadan tekshiradi. Shubha va rad sabablari `reasons` ustunida (JSON). `quiet = 1` bilan navbatga qo‘yilsa, yana shubhali chiqqan arizada guruhga va blogerga takroriy xabar bormaydi. `ANTHROPIC_API_KEY` bo‘lmasa, agent o‘chiq. TikTok, YouTube va Telegram blogerlari tekshirilmaydi.

#### Moderatsiya guruhini ulash

1. Telegramda guruh oching (masalan, "Miqyos moderatsiya") va jamoangizni qo‘shing.
2. Guruhga @miqyosbot ni qo‘shing. Qo‘shgan odam `ADMIN_IDS` da bo‘lsa, guruh avtomatik ulanadi va bot "✅ Guruh ulandi" deb yozadi.
3. Agar ulanmagan bo‘lsa, guruhda `/ulash` yozing (yoki ro‘yxatdan `/ulash@miqyosbot` ni tanlang).

Har bir oqim uchun alohida guruh ham mumkin: blogerlar guruhida `/ulash bloger`, bizneslar guruhida `/ulash biznes`, reklama vazifalari guruhida `/ulash vazifa` (eski `/ulash elon` ham ishlaydi). Vazifalar guruhi ulanmagan bo‘lsa, vazifalar bizneslar guruhiga keladi. Guruhdagi tugmalarni guruhning istalgan a’zosi bosa oladi, shuning uchun guruhga faqat jamoani qo‘shing.

Guruh ulanmagan bo‘lsa, kartalar `ADMIN_IDS` dagi adminlarga shaxsan keladi. Moderatorlar umuman bo‘lmasa (na guruh, na `ADMIN_IDS`), yangi profillar avtomatik tasdiqlanadi.

O‘z ID'ingizni bilish uchun botga `/id` yuboring.

### Admin panel (sayt)

Hamma jarayonni brauzerdan boshqarish uchun: `https://ovoza-bot.axborotmarkazi-uz.workers.dev/admin/`

**Kirish:** botga `/admin` yuboring (faqat `ADMIN_IDS` dagilar uchun), bot "🔐 Admin panelni ochish" tugmasini beradi. Havola 10 daqiqa ichida bir marta ishlaydi, brauzer 30 kun eslab qoladi. Parol yo‘q. Admin `ADMIN_IDS` dan olib tashlansa, panelga darhol kira olmaydi.

**Ko‘rinishi:** ko‘k-firuza fon ustida shaffof "shisha" panellar (yorug‘ va qorong‘i rejim, telefonga moslashgan). Chapda guruhlangan menyu (Asosiy, Ma’lumotlar, Tizim) va kutayotganlar soni; tepada foydalanuvchi qidiruvi (Enter — "Foydalanuvchilar" bo‘limida ochiladi), Excel tugmasi, moderatsiya qo‘ng‘irog‘i (kutayotgan bo‘lsa qizil nuqta).

Bo‘limlar:
- **Bosh sahifa:** salomlashish va kutayotgan ishlar soni; so‘nggi 14 kunlik ustunli grafik (yangi foydalanuvchilar yoki so‘rovlar, Toshkent vaqti bo‘yicha, `/api/admin/stats` dagi `daily`); foydalanuvchilar tarkibi (donut: blogerlar, bizneslar, ro‘yxatdan o‘tmoqda); ko‘rsatkich kartalari (moderatsiyadagilar, blogerlar, bizneslar, faol vazifalar, so‘rovlar, so‘nggi 7 kun).
- **Moderatsiya:** tasdiq kutayotgan profillar (statistika skrinshoti bilan) va vazifalar, rasmi tepada katta kartochkalarda. Tasdiqlash yoki rad etish botdagi tugmalar bilan bir xil ishlaydi: foydalanuvchiga xabar boradi.
- **Foydalanuvchilar:** qidiruv (ism, kompaniya, @username, telefon, Telegram ID), rol va holat filtri. Batafsil oynada: tasdiqlash, rad etish, bloklash, o‘chirish; biznesning vazifalari, blogerning so‘rovlari.
- **Reklama vazifalari:** qidiruv, moderatsiya va holat filtri; vazifani tasdiqlash, rad etish yoki yopish, unga kelgan so‘rovlar.
  - **✏️ Tahrirlash** (vazifa oynasida va moderatsiya kartasida): nomi, toifa, qiymat, platformalar, format, kerakli obunachilar, muddat, o‘rinlar, hudud, shahar, tavsif, rasm (qo‘yish yoki almashtirish, `PUT /api/admin/campaigns/:id/image`). Tekshiruv mini ilovadagi bilan bir xil (`validateCampaign`), xato maydon qizil bilan ko‘rsatiladi; o‘rinlarni qabul qilingan blogerlardan kam qilib bo‘lmaydi. Saqlangach biznesga botda "vazifangiz moderator tomonidan tahrirlandi" xabari boradi. Holat, moderatsiya va so‘rovlar o‘zgarmaydi; blogerlarga qayta xabar yuborilmaydi. API: `PATCH /api/admin/campaigns/:id`, ro‘yxatlar `GET /api/admin/campaign-options`.
- **So‘rovlar:** blogerlarning barcha so‘rovlari holati bilan. “Javobsizlarni yopish” tugmasi hamma kutayotgan so‘rovni rad etilgan holatga o‘tkazadi va har bir blogerga bitta tushuntirish xabari yuboradi (jamoa boshqaradigan bizneslarning so‘rovlariga tegmaydi). Buni cron o‘zi ham qiladi (`runAutoClose`): o‘rni to‘lgan vazifa yopiladi va javobsiz so‘rovlari darrov, boshqa sababda yopilgan vazifada 3 kundan keyin yopiladi.
- **Biznes nomidan vazifa** (Foydalanuvchilar → tasdiqlangan biznes → "Vazifa qo‘shish"): o‘zi ro‘yxatdan o‘tgan yoki jamoa kiritgan biznes uchun. Vazifa (rasmi bilan) darhol tasdiqlanadi, mos blogerlarga xabar boradi. O‘zi ro‘yxatdan o‘tgan biznesga botda "nomingizdan vazifa joylandi" xabari boradi, so‘rovlarga uning o‘zi javob beradi. Ta’rif muddati, sinovdagi 2 ta vazifa va faol vazifalar chegarasi saqlanadi. API: `POST /api/admin/businesses/:id/campaigns`.
- **Biznes qo‘shish** (Foydalanuvchilar bo‘limi, `src/managed.js`): botga hali yozmagan biznesni jamoa o‘zi kiritadi.
  - Nomi, toifa, mas’ul shaxs, telefon, xabar tili va **majburiy rozilik** belgisi. Biznes darhol tasdiqlanadi va "Jamoa kiritgan" belgisi bilan turadi. Bir telefon bilan ikkinchi biznes ochilmaydi. Agentlar jadvaliga yozilmaydi.
  - **Vazifa qo‘shish** (yuqoridagidek, rasmi bilan). Rasm adminning bot bilan chatiga yuklanadi.
  - **So‘rov va natijalar** vazifalar guruhiga (bo‘lmasa adminlarga) `#Jamoa_biznesi` kartasi bilan keladi. Guruh a’zosi tugma bilan yoki admin panelda ("So‘rovlar" → "Jamoa javobini kutmoqda") biznes nomidan javob beradi. Qabul qilingan blogerga biznesning telefoni boradi.
  - **Biznesga topshirish:** bir martalik havola (`t.me/miqyosbot?start=claim-…`, 7 kun). Biznes egasi uni ochib tasdiqlasa, profil, vazifalar, so‘rovlar va keys sahifasi manzili uning Telegramiga o‘tadi. O‘zi ro‘yxatdan o‘tgan biznesga faqat vazifalar qo‘shiladi. Bloger yoki bloklangan akkaunt qabul qila olmaydi.
  - Texnik: `users.tg_id` o‘rnida 2^50 dan katta ichki id (`isManagedId`), unga xabar yuborilmaydi. Migratsiya `0014`, havola xeshi `business_claims` jadvalida.
- **Sozlamalar:** ulangan moderatsiya guruhlari (uzish mumkin), chiqish.

**Excel’ga yuklab olish** (bosh sahifa va "Foydalanuvchilar" bo‘limidagi tugma, tepa qatordagi ⬇ tugma): `miqyos-YYYY-MM-DD.xlsx` fayl, to‘rt varaq — Blogerlar (barcha ko‘rsatkichlari bilan), Bizneslar, Vazifalar, So‘rovlar. Faqat ro‘yxatdan o‘tishni tugatganlar kiradi. Panel ma’lumotni `/api/admin/export/{users|campaigns|applications}?page=N` dan 500 tadan oladi, faylni esa brauzerning o‘zi yasaydi (`public/admin/xlsx.js`, tashqi kutubxonasiz): bepul tarifda serverning bitta so‘rovga protsessor vaqti qisqa. Fayl zaxira nusxa sifatida ham saqlab qo‘yish uchun qulay.

Xavfsizlik: sessiya `HttpOnly` cookie'da, bazada faqat tokenlarning xeshi saqlanadi, panel boshqa saytdan so‘rov yuborishga va ramkaga qo‘yishga yo‘l qo‘ymaydi.

### Agentlar jadvali (Google Sheets)

Botda birinchi marta ro‘yxatdan o‘tgan bloger "Ovoza kunlik agent jadvali" ning **Blogerlar** varag‘iga, biznes esa **Brendlar** varag‘iga "Yangi" holatida yoziladi (`src/sheets.js`). Manba ustunida "Telegram bot", izohda Telegram ID turadi. Profilni qayta tahrirlash yangi qator qo‘shmaydi. `=`, `+`, `-` yoki `@` bilan boshlangan qiymat oldiga `'` qo‘yiladi: Sheets uni formula deb ishga tushirmaydi (aks holda ism o‘rniga yozilgan formula jadvaldagi boshqa qatorlarni tashqariga yuborishi mumkin edi).

- Jadval tomonida Apps Script web app ishlaydi, uning manzili `wrangler.toml` dagi `SHEETS_URL`. U qatorni qo‘shadi va egasiga Telegramda xabar beradi. `SHEETS_URL` bo‘sh bo‘lsa, hech narsa yuborilmaydi. Odam jadvalda allaqachon bo‘lsa (Izoh’dagi Telegram ID, bloger handle’i yoki biznesning Telegram @username’i bo‘yicha), yangi qator qo‘shilmaydi: agentlar topgan qator "Qo‘shildi" holatiga o‘tadi, botdan kelgan qator (qayta ro‘yxatdan o‘tish) yangilanadi. Skript kodining nusxasi: `apps-script/Code.gs` (o‘zgartirilsa, Apps Script'ga qo‘yilib, yangi versiya deploy qilinadi, manzil o‘zgarmaydi).
- Kalit bot tokenidan hosil qilinadi (`sha256("ovoza-sheets:" + token)` ning boshidagi 48 belgi). Apps Script ham tokenni biladi, shuning uchun alohida maxfiy kalit kerak emas.
- Jadval ishlamasa ham ro‘yxatdan o‘tish to‘xtamaydi: xato faqat logga yoziladi. Cloudflare'da so‘rov javobdan keyin fonda (`waitUntil`) yuboriladi.
- Agentlar jadvalga qo‘lda qo‘shgan qatorlar haqida egasiga xabarni Apps Script o‘zi har 5 daqiqada yuboradi.
- ⚠️ Apps Script botning webhook'ini o‘zgartirmasligi kerak: Telegram'da botga faqat bitta webhook bo‘ladi va u shu Worker'ga qarashi shart.

### Vazifa rasmlari

- Biznes rasmni faqat vazifa joylashda qo‘yadi (mini ilova vazifa yaratilgach darhol yuklaydi; server rasmsiz vazifaga 30 daqiqa ichida bir marta ruxsat beradi, `LIMITS.imageUploadWindow`).
- Mini ilova rasmni yuklashdan oldin 1280 px gacha kichraytiradi (JPEG). Server JPG, PNG va WEBP ni qabul qiladi, hajmi 5 MB gacha.
- Rasm Telegramga yuklanadi va Telegram serverida saqlanadi (bepul, alohida xizmat kerak emas). Biznesga botda "rasm qo‘shildi" degan tasdiq keladi. Bazada faqat rasmning `file_id` si turadi.
- Mini ilova rasmni `/img/c/<id>-<kalit>.jpg` manzilidan oladi. Worker uni Telegramdan olib beradi, bot tokeni tashqariga chiqmaydi. Kalit tasodifiy va har yangi rasmda o‘zgaradi.

### Eski botdan ko‘chish (@Ovozauz_bot → @miqyosbot)

2026-11-14 da platforma yangi botga ko‘chdi. Telegram foydalanuvchilarni bir botdan boshqasiga o‘tkazmaydi va bot foydalanuvchiga birinchi bo‘lib yoza olmaydi. Shuning uchun eski bot (`OLD_BOT_TOKEN`, GitHub'da `TELEGRAM_BOT_TOKEN`) shu Worker'da yo‘naltiruvchi bo‘lib qoladi (`src/oldbot.js`):

- Eski botga shaxsiy chatda nima yozilsa ham, "bot @miqyosbot ga ko‘chdi" degan xabar va yangi botga tugma keladi (uz/ru). Saytdagi havola parametri (`/start business-uz`) yangi botga uzatiladi. Guruhlarda eski bot jim turadi, eski tugmalarga ogohlantirish chiqaradi.
- `/setup` eski botning webhook'ini `/telegram/old-webhook` ga qo‘yadi, mini ilova tugmasi va buyruqlarini olib tashlaydi, tavsifi va nomini ("Miqyos (eski)") o‘zgartiradi.
- Ma’lumotlar saqlanadi: foydalanuvchi Telegram ID bo‘yicha taniladi, yangi botda qayta ro‘yxatdan o‘tmaydi.
- `users.bot_id`: foydalanuvchi qaysi botga yozgan. Yangi botga hali yozmaganlarga vazifa xabarlari yuborilmaydi (yuborib bo‘lmaydi) va ularning xabarlari "bloklagan" deb o‘chirilmaydi.
- Rasmlar (statistika skrinshotlari, vazifa rasmlari) eski botning `file_id` si bilan saqlangan, yangi bot ularni o‘qiy olmaydi. Cron har daqiqada bittadan rasmni eski botdan olib, yangi bot orqali birinchi adminning (`ADMIN_IDS`) chatiga ovozsiz yuklaydi, darhol o‘chiradi va bazadagi `file_id` ni almashtiradi. Buning uchun admin @miqyosbot da `/start` bosgan bo‘lishi kerak. Ko‘chguncha rasm eski bot orqali ko‘rsatiladi. Holat: `settings.old_files_moved` (`done` — tugadi).
- Eski foydalanuvchilarga bir martalik xabar ("yangi botga o‘ting") faqat egasi ruxsat berganda yuboriladi: `settings` jadvalida `old_bot_notice = 'go'`. Cron har daqiqada 5 tadan yuboradi, tugagach `done` bo‘ladi.
- Moderatsiya guruhlariga @miqyosbot ni qo‘shish kerak (guruhlar o‘sha ID bilan ulangan qoladi). Qo‘shilmaguncha kartalar adminlarga shaxsan keladi.
- Agentlar jadvali: Apps Script'dagi `BOT_TOKEN` xususiyatini yangi bot tokeniga almashtirish kerak (kalit tokendan hosil qilinadi).

### Vazifa turi: barter yoki pul

- Biznes vazifa joylashda turni tanlaydi: **1. Barter** (mahsulot yoki xizmat evaziga) yoki **2. Pul** (blogerga to‘lov). `campaigns.deal_type` (`barter` / `money`), migratsiya `0017_deal_type.sql`. `value`: barterda mahsulot qiymati, pullikda bitta blogerga to‘lov.
- Platforma pulni ushlamaydi va komissiya olmaydi: to‘lov biznes va bloger o‘rtasida bevosita.
- Tur mini ilova, bot xabarlari, admin panel (tahrirlash, ro‘yxat, Excel) va saytdagi keyslarda ko‘rinadi. Tur yuborilmasa — barter.
- **Barterda “pul emas”:** blogerlar barter qiymatini to‘lov deb o‘ylagani uchun vazifa sahifasining eng tepasida eslatma turadi (`barterNote`), kartochkada qiymat “… so‘mlik sovg‘a” deb, bot xabarlarida “(pul emas)” deb yoziladi. So‘rov yuborishdan oldin bloger tasdiqlash oynasida rozi bo‘ladi (`barterConfirm`).

### UGC video (kontent turi)

- Vazifa shaklida to‘lov turidan (barter/pul) tashqari **“Video qayerda chiqadi?”** tanlanadi: **Bloger o‘z sahifasida** (oddiy post) yoki **🎬 UGC video**. UGC’da bloger video tayyorlab biznesga topshiradi, o‘z sahifasiga joylamaydi, biznes uni o‘z sahifasida ishlatadi. To‘lov turi bilan mustaqil: UGC + barter ham, UGC + pul ham mumkin.
- Ustunlar (`0023_ugc_video.sql`): `campaigns.content_mode` (`post` / `ugc`, standart `post`), `usage_months` (1/3/6/12, faqat UGC), `ads_allowed` (0/1: videoni pullik reklamada ishlatish). Kod: `constants.js` (`CONTENT_MODES`, `contentModeOf`, `isUgc`, `USAGE_MONTHS`), `api.js` `validateCampaign`.
- **Video talablari** (`campaigns.video_spec`, JSON; `constants.js` `normalizeVideoSpec` / `videoSpecOf`): davomiylik 15/30/60/90 soniya, vertikal 9:16 yoki gorizontal 16:9, bloger yuzi (farqi yo‘q / ko‘rinadi / ko‘rinmaydi), til (farqi yo‘q / o‘zbek / rus), subtitr, bepul tuzatishlar soni (0/1/2). Yuborilmasa standart (30 soniya, vertikal, 1 tuzatish). Mini ilova shaklida, vazifa tafsilotida, blogerga xabarda va qabul xabarida ko‘rinadi. Admin tahriri ularni saqlab qoladi.
- **Server majburlaydi:** UGC’da `minFollowers` va `minViews` doim 0 (kichik blogerlar ham so‘rov yubora oladi), muddat `USAGE_MONTHS` dan bo‘lishi shart. Hudud talabi qoladi.
- **Platforma filtri UGC’da yo‘q:** `platforms` bu yerda “biznes videoni qayerda ishlatadi” ma’nosida, shuning uchun xabar yuborish (`adBroadcastTargets`) va mos vazifalar ro‘yxati (`openAdsForBlogger`) blogerning platformasiga qaramaydi.
- **Natija oqimi o‘sha** (`results.js`): bloger “post havolasi” o‘rniga tayyor videoni topshiradi, biznes “Bajarildi” yoki “✏️ Tuzatish kerak” (callback `rs:d`, nizo oqimi o‘sha) deydi. Ko‘rishlar maydoni yo‘q.
- **Video botga yuboriladi** (`ugcvideo.js`, `0025_ugc_video_file.sql`): bloger videoni bot chatiga tashlaydi (video sifatida, fayl sifatida yoki ovozsiz video; video ostidagi izoh — natija izohi). Bot faqat Telegram `file_id` ni saqlaydi (`applications.result_file_id`, `result_file_kind`), faylni yuklab olmaydi, shuning uchun hajm cheklovi yo‘q. Biznesga avval video, keyin unga javob sifatida odatdagi karta boradi: “✅ Bajarildi”, “✏️ Tuzatish kerak” va “🎬 Videoni qayta yuborish” (callback `uv:g`, qarordan keyin ham kartada qoladi). Jamoa kiritgan biznesda video va karta jamoa guruhiga keladi.
  - Qaysi so‘rovga: bloger “🎬 Videoni yuborish” ni bosgan bo‘lsa (callback `uv:s`: qabul xabarida, eslatmada, tuzatish xabarida; mini ilovada `POST /api/applications/:id/video/request`) o‘sha so‘rov (`users.ugc_wait_app`, bir kun amal qiladi); tasdiqlanmagan UGC so‘rovi bitta bo‘lsa o‘sha; bir nechta bo‘lsa bot doim videoga javob qilib so‘raydi (`uv:p`, video qayta yuborilmaydi). Bot taxmin qilmaydi: bir biznes uchun tayyorlangan video boshqa biznesga ketib qolmasligi kerak.
  - Mini ilova: bloger “Videoni botga yuborish” ni bosadi (ilova yopiladi, video chatda yuboriladi); biznes “Videoni botda olish” bilan videoni chatda qayta oladi (`POST /api/applications/:id/video/send`). API’da faqat `result.video: true` chiqadi, `file_id` tashqariga berilmaydi. Havola yuborish (Drive va boshqa) zaxira yo‘l sifatida qolgan: oxirgi yuborilgani (fayl yoki havola) amal qiladi.
  - Mini ilova faylni botga to‘g‘ridan-to‘g‘ri yuklay olmaydi (Telegram cheklovi), shuning uchun video bot chatida yuboriladi.
- **Maxfiylik:** UGC video ochiq saytda chiqmaydi. `CASE_WHERE` va `listCaseCampaigns` `content_mode = 'post'` bilan cheklangan (natija, vazifa, biznes, ko‘rishlar, muqova rasm ham). Jamoaga “Yangi keys” kartasi yuborilmaydi, `/korishlar` UGC’ni ko‘rsatmaydi.
- **Admin tahriri turni o‘zgartirmaydi:** `PATCH /api/admin/campaigns/:id` doim joriy `content_mode` ni oladi, SQL’da ham `content_mode` yangilanmaydi. Yangi vazifada (biznes nomidan) tur tanlanadi.
- **Eski mini ilova:** u UGC’ni oddiy post deb ko‘rsatardi, shuning uchun UGC vazifaga so‘rov faqat `ugcAck: true` bilan qabul qilinadi (`services.js`, `applyToCampaign`), aks holda `ugc_ack` xatosi. `index.html` da `app.js?v=ugc3` (keshni yangilash).
- Bot matnlari (`i18n.js`: `ugcLine`, `ugcTag`, qabul xabari, natija xabari), qoidalar (`rules.js`: biznesga 19–22, blogerga 22–25 bandlar), `privacy.html`, admin panel (ro‘yxat, tahrirlash, Excel ustunlari) UGC’ni biladi. Testlar: `test/ugc.test.js`, `test/ugcvideo.test.js`, `admin-panel.test.js`.
- **Huquq:** muddat va reklama ruxsati vazifa qilingan shart, shartnoma emas. Miqyos taraf emas; huquq va to‘lov biznes va bloger o‘rtasida kelishiladi, bepul tuzatishlar soni esa vazifaning video talablarida yoziladi. Portfolio, tuzatishlar hisobi, muddat tugashi eslatmasi, shartnoma saqlash keyingi bosqichga qoldirilgan.
- Instagramda 500 dan kam obunachili blogerni tekshiruvchi agent faqat UGC uchun qabul qiladi (pastdagi “Tekshiruvchi agent”).

### “Miqyos do‘kon emas” tushuntirishi

- Ayrim bizneslar platformani mahsulot sotiladigan joy deb o‘ylagani uchun bu tushuntirish to‘rt joyda turadi: biznes rolini tanlaganda va ro‘yxatdan o‘tish boshida (`i18n.js`, `NOT_SHOP`), profil tasdiqlanganda (`approvedBusiness`: barter yoki pullik, 3 qadam, misol), mini ilovadagi vazifa shakli tepasida (`offerNote`) va saytda “Vazifa turi” bo‘limida (`deal.shop.*`).

- Hozirgi bizneslarga shu mavzuda bir martalik xabar: `rules.js` (`NOT_SHOP_MESSAGE`), `settings.not_shop_notice`; migratsiya `0018_not_shop_notice.sql` uni `go` qiladi, cron daqiqasiga 10 tadan yuboradi.
- Tarif haqida bir martalik xabar: `rules.js` (`TARIFF_MESSAGE`), `settings.tariff_notice`; migratsiya `0019_tariff_notice.sql`. Faqat bepul sinovi 16.12.2026 gacha tugaydigan, tasdiqlangan bizneslarga boradi.
- Sinov tugashidan oldingi eslatma: `TARIFF_REMINDER_MESSAGE`, `settings.tariff_reminder_notice`; migratsiya `0026_tariff_reminder.sql`. O‘sha auditoriya, to‘laganlarga bormaydi.

### Biznes ta’rifi (bepul sinov va pullik ta’rif)

- Biznes tasdiqlangach **bepul davr** (`trial`) boshlanadi: **2 ta** vazifa, 2027-01-31 oxirigacha yoki tasdiqdan 14 kun, qaysi kech bo‘lsa (rad etilgan vazifa hisoblanmaydi). Shartlar `access.js` dagi `FREE_UNTIL`, `TRIAL_DAYS`, `TRIAL_ADS`, `PLAN_LIMITS` da; o‘zgarsa sayt (`index.html`, `biznes.html`, `assets/js/i18n*.js`), `rules.js`, admin panel va mini ilova matnlari ham yangilanadi. `FREE_UNTIL` kuni 00:00 da (Toshkent) sana matnlardan o‘zi tushib qoladi: saytda `data-until` (`main.js`), botda `freePeriodOpen()` (18-qoida, `/ai`, `/taklif` esa `Miqyos-tijorat-taklifi-2027-02.pdf` ni yuboradi). `0035_new_tariffs.sql` ochiq sinovlarni ham shu sanagacha uzaytiradi; tugaganlarga admin panelda “Bepul davr” paketi bilan ochiladi.
- Keyin admin panelda, biznes kartasidagi “Ta’rif” bo‘limida paket ochiladi. **Bitta vazifa** (`single`): `users.access_ads` ta vazifa (standart 1), 30 kun, 5 tagacha bloger. **1 oy** (`paid`): vazifalar soni cheklanmaydi, bir vaqtda 5 tagacha faol, har birida 10 tagacha bloger. “Hammasini biz qilamiz” uchun alohida tur yo‘q: vazifani jamoa joylaydi.
- Muddat **tugash kunining boshida (Toshkent, 00:00)** bot o‘zi dostupni yopadi: faol vazifalar yopiladi, yangi vazifa joylab bo‘lmaydi. Biznesga va jamoaga (biznes guruhiga) xabar boradi. Bir kun oldin biznesga eslatma boradi. Adminlar esidan chiqsa ham hammasi avtomatik.
- **Narxlar:** 1 ta vazifa 49 000, 1 oy 199 000, hammasini biz qilamiz 480 000 so‘m (3 ta post). Eski aksiya (`PROMO_END`) 2026-12-15 da tugagan. Narx o‘zgarsa: `access.js` (`PRICE_TEXT`), `public/app.js` (`priceList`), `public/admin/admin.js` (`PACKAGES`), `rules.js` (18-band), sayt.
- Mini ilovada “Vazifalarim” tepasida holat ko‘rinadi: qolgan kunlar va vazifalar soni yoki ta’rif muddati.
- Kod: `src/access.js` (cron `index.js` dagi `scheduled` da), migratsiya `0016_business_access.sql`, testlar `test/access.test.js`.

### Video qo‘llanma (biznes)

- Tasdiqlangan biznesning bosh xabarida (tasdiq xabari ham) "🎬 Vazifa qanday joylanadi?" tugmasi (`guide:elon`), pastki menyuda shu nomli tugma va `/video` buyrug‘i. Bot 2 daqiqalik vertikal videoni yuboradi: vazifa joylash, formani to‘ldirish va blogerni qabul qilish (o‘zbekcha, diktor ovozi bilan). Blogerda bu tugma yo‘q.
- Fayl: `public/elon-joylash-qollanma.mp4` (1080×1920, 115 s, 9,7 MB). Telegram havoladan 20 MB gacha videoni oladi. Birinchi yuborishda Telegram bergan `file_id` `settings.guide_video_file_id_v1` ga yoziladi, keyin video shu bilan yuboriladi. Video almashsa: faylni yangilang va `bot.js` dagi `GUIDE_VIDEO_KEY` versiyasini oshiring.
- Videoning manbasi va qayta yasash: `Loyiha/Muloqot shablonlari/Bizneslar/elon-joylash-video/`.

### Qoidalar (biznes va blogerlar)

- `src/rules.js`: biznes egalariga 18 ta qoida (uz/ru) bir martalik xabar bo‘lib boradi. Faqat egasi ruxsat berganda: `settings` jadvalida `business_rules_notice = 'go'`. Cron har daqiqada 10 tadan yuboradi, tugagach `done` bo‘ladi.
- Kimga: ro‘yxatdan o‘tgan, rad etilmagan va @miqyosbot ga yozgan bizneslar (`users.bot_id`). Jamoa kiritgan bizneslar (Telegrami yo‘q) va blogerlar olmaydi. Botni bloklaganlar o‘tkazib yuboriladi, Telegram "kuting" desa keyingi daqiqada davom etadi.
- Moderator profilni tasdiqlaganda, tasdiq xabaridan keyin darhol rolga mos qoidalar yuboriladi (`services.js` dagi `moderate`). Tasdiq kutayotganida ommaviy xabarni olganlarga ikkinchi marta bormaydi (`settings.<rol>_rules_notice_started` bo‘yicha). Jamoa kiritgan biznesga (Telegrami yo‘q) yuborilmaydi.
- Biznes ham, bloger ham o‘z qoidasini istalgan payt o‘qiydi: bosh menyudagi "📋 Qoidalar" tugmasi yoki `/qoidalar`.
- Blogerlar uchun 21 ta qoida (`BLOGGER_RULES`) xuddi shunday yuboriladi: `blogger_rules_notice = 'go'`. Matn: `Loyiha/Muloqot shablonlari/Blogerlar/qoidalar-xabari.md`.
- Matnning manbasi va tarixi: `Loyiha/Muloqot shablonlari/Bizneslar/qoidalar-xabari.md`.

### AI savol-javob (sinov)

- Admin (`ADMIN_IDS`) botga shaxsiy chatda `/ai <savol>` yozadi, Claude Miqyos qoidalari va narxlari asosida javob beradi (`src/ai.js`, model `AI_MODEL`). Boshqa foydalanuvchilarga ishlamaydi.
- Claude'ga faqat ma'lumotnoma va savol matni boradi. Hammaga ochishdan oldin maxfiylik siyosatiga AI haqida yozish kerak.
- Kalit: [platform.claude.com](https://platform.claude.com) da yaratilib, GitHub'ga `ANTHROPIC_API_KEY` nomli secret qilib qo'shiladi, keyin **Actions → Bot → Run workflow**. Kalit bo'lmasa, bot "AI hali ulanmagan" deydi.

## Avtomatik eslatmalar

Bot har daqiqada tekshiradi (`src/reminders.js`). Har eslatma bir marta, faqat Toshkent vaqti bilan 09:00–21:00 da yuboriladi.

| Holat | Qachon | Kimga |
|---|---|---|
| So‘rovga javob berilmagan | 2 kundan keyin | Biznesga (hamma so‘rovlari uchun bitta xabar) |
| Natija yuborilmagan | vazifadagi muddat o‘tgach | Blogerga (UGC’da «Videoni yuborish» tugmasi bilan) |
| Natija tekshirilmagan | 3 kundan keyin | Biznesga, «Bajarildi» / «Muammo bor» tugmalari bilan |
| Ro‘yxatdan o‘tish chala | 1 kundan keyin | Foydalanuvchiga, «Davom ettirish» tugmasi bilan |
| Ro‘yxat hali ham chala (2-eslatma) | 1-eslatmadan 3 kun keyin, oxirgi 3 kunda botga yozmagan bo‘lsa | Foydalanuvchiga: to‘xtagan savolga mos maslahat (profil havolasi, skrinshotni o‘tkazib yuborish, telefon tugmasi) va «Davom ettirish» |

14 kundan eski holatlarga yuborilmaydi (2-eslatma: 1-eslatmadan 60 kundan eski bo‘lsa). 2-eslatma navbatda oxirgi: bitta ishga tushishdagi 5 ta xabar chegarasidan avval boshqa eslatmalar oladi. Jamoa kiritgan biznes o‘rniga xabar jamoaga boradi.

## Texnik tuzilish

| Qism | Qayerda |
| --- | --- |
| Bot va API | Cloudflare Workers (`src/`) |
| Ma’lumotlar bazasi | Cloudflare D1 (SQLite), jadvallar `migrations/` da |
| Mini ilova | `public/` (oddiy HTML, CSS, JS) |
| Joylash | GitHub Actions: `.github/workflows/bot.yml` |
| Agentlar jadvali | Google Sheets + Apps Script web app (`src/sheets.js`, `SHEETS_URL`) |

Cloudflare'ning bepul tarifi boshlash uchun yetadi: kuniga 100 000 so‘rov, 5 GB baza.

## Ishga tushirish (bir marta)

### 1. Telegramda bot yaratish

1. Telegramda [@BotFather](https://t.me/BotFather) ni oching va `/newbot` yozing.
2. Bot nomini yozing, masalan `Miqyos`.
3. Username yozing. U `bot` bilan tugashi kerak, masalan `miqyos_bot`.
4. BotFather **token** beradi (`123456789:AA...` ko‘rinishida). Uni nusxalab oling.

Tokenni hech kimga yubormang va chatlarga yozmang: u bilan botingizni boshqarish mumkin.

### 2. Cloudflare API token

1. [dash.cloudflare.com](https://dash.cloudflare.com/sign-up) da bepul ro‘yxatdan o‘ting.
2. [API Tokens](https://dash.cloudflare.com/profile/api-tokens) sahifasini oching → **Create Token**.
   - **Edit Cloudflare Workers** qatoridagi **Use template** ni bosing.
   - Ruxsatlar ro‘yxatida **Account → D1 → Edit** bo‘lmasa, **+ Add more** orqali qo‘shing.
   - **Account Resources:** o‘z akkauntingizni tanlang.
   - **Continue to summary** → **Create Token** → tokenni nusxalab oling.

### 3. GitHubga secretlarni qo‘shish

[New repository secret](https://github.com/macrus-ai/Sarvarbek-/settings/secrets/actions/new) sahifasida (**Settings → Secrets and variables → Actions**) quyidagilarni bittadan qo‘shing:

| Nomi | Qiymati |
| --- | --- |
| `MIQYOS_BOT_TOKEN` | BotFather bergan token (asosiy bot, @miqyosbot) |
| `TELEGRAM_BOT_TOKEN` | *(ixtiyoriy)* eski bot (@Ovozauz_bot) tokeni: u foydalanuvchilarni yangi botga yo‘naltiradi ("Eski botdan ko‘chish" bo‘limi) |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token |
| `CLOUDFLARE_ACCOUNT_ID` | *(ixtiyoriy)* Cloudflare Account ID. Kerak emas: workflow uni tokendan o‘zi topadi. Faqat tokeningiz bir nechta akkauntga tegishli bo‘lsa qo‘shing |
| `ADMIN_IDS` | *(ixtiyoriy)* adminlarning Telegram ID'lari, vergul bilan. O‘z ID'ingizni botga `/id` yuborib bilasiz |
| `META_IG_USER_ID`, `META_ACCESS_TOKEN` | *(ixtiyoriy)* Tekshiruvchi agent Instagram profilini shu orqali ko‘radi (Meta Graph API, Business Discovery, `src/igcheck.js`). Kalit bo‘lmasa, agent har bir blogerni "Shubhali" deb yozadi. Ro‘yxatdan o‘tishni to‘xtatmaydi. |

### 4. Joylash

**Actions → Bot → Run workflow** ni bosing. Bundan keyin `bot/` papkasidagi har bir o‘zgarish `main` ga kirganda bot o‘zi yangilanadi.

Workflow o‘zi bajaradigan ishlar:
- `workers.dev` manzilini yaratadi (yangi akkauntda bo‘lmasa);
- `ovoza-db` bazasini yaratadi va jadvallarni qo‘shadi;
- botni joylaydi va tokenni xavfsiz saqlaydi;
- webhookni, botning "Miqyos" ismini, menyu tugmasini, buyruqlarni va bot tavsifini sozlaydi.

Tugagach, workflow sahifasidagi **Summary** da bot havolasi va mini ilova manzili chiqadi. Botga `/start` yozib tekshiring.

## Matnlarni o‘zgartirish

- **Bot xabarlari:** `src/i18n.js` (o‘zbekcha va ruscha).
- **Mini ilova matnlari:** `public/app.js` boshidagi `TEXT`.
- **Biznes sohalari (`SECTORS`: 17 ta soha, 81 ta tur; `CATEGORIES` — hamma turlar tekis ro‘yxatda; bazada faqat tur id’si saqlanadi, eski id’lar (beauty, food, ...) tur sifatida qolgan; soha id’si ("g_...") faqat vazifa filtrida ishlaydi), bloger yo‘nalishlari (`NICHES`, 20 ta + "Boshqa"), hududlar (`REGIONS`), platformalar, obunachilar oraliqlari:** `src/constants.js`.
- **Cheklovlar** (faol vazifalar soni, matn uzunligi, rasm hajmi va boshqalar): `src/constants.js` dagi `LIMITS`.

## Kompyuterda ishlatish (dasturchilar uchun)

```bash
cd bot
npm install
npm test                                       # testlar (Node.js 22+)
printf 'BOT_TOKEN=123:abc\n' > .dev.vars       # sinov tokeni
npm run db:local                               # mahalliy bazaga jadvallar
npm run dev                                    # http://localhost:8787
```

Mini ilova faqat Telegram ichida to‘liq ishlaydi: brauzerda ochilsa, "Ilovani Telegramda oching" degan sahifa chiqadi.

Brauzerda sinash uchun namuna ma’lumotli server (soxta Telegram, xotiradagi baza, haqiqiy Telegramga hech narsa yubormaydi):

```bash
node scripts/dev-server.mjs        # http://localhost:8787 — sayt va "Real keyslar"
                                   # http://localhost:8787/app/?as=100 — mini ilova biznes nomidan (200 — bloger)
```

## Keyingi qadamlar uchun g‘oyalar

- Bloger natija yubormasa, kelishilgan muddatdan keyin eslatma.
- Blogerlar reytingi va sharhlar.
- Tariflar uchun to‘lov (Click, Payme).
