# Miqyos CRM

Bizneslar bilan savdo ishini yuritish uchun Miqyos'ning o'z CRM'i. U amoCRM kabi ishlaydi: voronka, mijoz kartasi, vazifalar va tarix bor. Mijozlar (lidlar) uch joydan keladi:

1. **Agentlar jadvali** ("Ovoza kunlik agent jadvali", Brendlar varag'i). Agentlar topgan hamma biznes CRM'ning **Baza** bo'limiga tushadi. Voronkaga esa faqat javob bergani yoki qo'lda qo'shilgani kiradi, shuning uchun kanban yuzlab javobsiz karta bilan to'lib ketmaydi.
2. **@miqyosbot**. Botda ro'yxatdan o'tgan biznes voronkaga o'zi tushadi. Sinov va ta'rif holati (necha kun qoldi, nechta vazifa joyladi) to'g'ridan-to'g'ri bot bazasidan ko'rinadi.
3. **Instagram reklama.**
   - Reklama tugmasi `t.me/miqyosbot?start=business-uz-ref-ig...` havolasiga olib borsa, botda ro'yxatdan o'tgan biznes avtomatik "Instagram reklama" manbasi bilan tushadi. Bot `ref` belgisini saqlaydi; `ig` yoki `insta` bilan boshlangan belgi Instagram deb hisoblanadi.
   - Direct'ga yozganlarni "Yangi mijoz" tugmasi bilan qo'lda qo'shasiz.

Manzil: https://crm.miqyos.uz

Eski manzil https://miqyos-crm.axborotmarkazi-uz.workers.dev ham ishlaydi, o'chirilmaydi: jadval sinxroni (`Crm.gs`) shunga yuboradi. Kirish va push-bildirishnoma har manzilda alohida: yangi manzilga o'tgan odam qayta kiradi va Sozlamalar → Eslatmalar'da bildirishnomani qayta yoqadi. Avval eski manzilda bildirishnomani o'chirish kerak, aks holda har eslatma ikki marta keladi.

## Xodim bilan ishlash tartibi

1. **Hisob ochish.** Admin Sozlamalar → "Yangi xodim" da ism, login va parol beradi (Telegram ID ixtiyoriy). CRM login va parolni nusxa olish uchun bir marta ko'rsatadi.
2. **Bo'sh boshlanish.** Xodim faqat o'ziga biriktirilgan mijozni ko'radi. Yangi hisobda hech narsa yo'q. Mas'ulsiz mijozlar faqat adminga ko'rinadi.
3. **Mijoz yuborish.** Admin Baza bo'limida mijozlarni belgilaydi yoki "Bo'sh mijozlardan tanlash: 10 ta" ni bosadi, xodimni tanlab "Yuborish" ni bosadi (bir martada 200 tagacha). Tez tanlash faqat telefoni bor bo'sh mijozlarni oladi ("Telefoni bor" filtri o'zi yoqiladi): telefonsiz, gaplashilgan, boshqa xodimdagi, rad etgan, yo'qotilgan, qo'shilgan va to'laganlar o'tkazib yuboriladi (qo'lda belgilasa bo'ladi). Yuborilgan mijoz voronkaga chiqadi, yo'qotilgani qayta "Yangi" bo'ladi, ochiq vazifalari yangi xodimga o'tadi (muddati o'tgan robot vazifasi uning eng yaqin bo'sh ish vaqtiga ko'chadi). Boshqa xodimdagi mijoz faqat tasdiqdan keyin ko'chadi.
4. **Suhbat.** Xodim "Nima bo'ldi?" da natijani tanlaydi va izoh yozadi (suhbat bo'lgan bo'lsa, izoh shart). Keyingi qadamga aniq kun va soat qo'yadi. Izoh vazifaga ham yoziladi.
5. **Eslatma.** Vaqtidan 20 daqiqa oldin ovoz bilan tepada bitta kichik oyna chiqadi (15 soniyada yopiladi, bir nechta eslatma ham bitta oynada). Ko‘rilmagan eslatmalar tepadagi qo‘ng‘iroqchada: soni ko‘rinadi, bosilsa ro‘yxat ochiladi, "✓" (Tushundim) bosilguncha turadi. Muddat yoki bajaruvchi o'zgarsa, eslatma qaytadan chiqadi.
   - CRM ochiq bo'lsa, sahifa har 30 soniyada tekshiradi. CRM yopiq bo'lsa, qurilmaga **push-bildirishnoma** keladi (pastdagi bo'lim).
   - Xodim ruxsat bersa, boshqa oynada ishlaganda kompyuter bildirishnomasi ham chiqadi.

## Bo'limlar

- **Bugun**: muddati o'tgan va bugungi vazifalar, sinovi yoki ta'rifi tugayotgan bizneslar (bot ma'lumoti), hali hech kim gaplashmagan yangilar, keyingi qadamsiz qolganlar. Bugungi vazifa soati o'tsa ham kun oxirigacha "Bugungi"da turadi. Xodimda faqat o'ziniki, adminda standart "Hammasi".
  - Faqat admin: **Yopish so'rovlari**. Xodim "Rad etdi" yoki "Yo'qotildi"ni sabab bilan belgilasa, mijoz yopilmaydi: so'rov shu yerga tushadi va adminga bildirishnoma boradi. "Yopish" tasdiqlaydi, "Xodimga qaytarish" unga eng yaqin bo'sh ish vaqtiga vazifa qo'yadi. Kutish paytida mijozning vazifalari yopiq turadi, robot aralashmaydi. Xodim ishni davom ettirsa (yangi natija yoki vazifa), so'rov bekor bo'ladi. Xodim mijozni voronkadan bazaga ham qaytara olmaydi.
  - Faqat admin: **Botdan yangi kelganlar** (7 kun ichida ro'yxatdan o'tgan, xodimga berilmagan, gaplashilmagan). "Yuborish" bosilsa, biznes xodimga o'tadi, ochiq vazifasi bo'lmasa eng yaqin bo'sh ish vaqtiga "qo'ng'iroq qilish" vazifasi qo'yiladi va xodimga bildirishnoma boradi. CRM bularni o'zi yubormaydi (avto-taqsimlash alohida, kuniga bir marta).
  - Faqat admin: "Muddati o'tgan" yonidagi **Bugunga ko'chirish** tanlangan odamning (yoki hammaning) kechikkan vazifalarini bo'sh ish vaqtlariga qo'yadi, sig'magani keyingi ish kunlariga. Tarixga yoziladi.
- **Qo'ng'iroqlar**: bittadan mijoz chiqadi, natija saqlangach keyingisi o'zi keladi. Xodimga faqat o'ziga yuborilgan mijozlar chiqadi. Adminda ikki manba: "Botdan kelganlar" (pullik ta'rifdagilar kirmaydi) va "Sovuq baza".
  - **Yozish**: telefoni yo'q, lekin Instagram yoki Telegrami bor mijozlar. Tugma birinchi tayyor xabardan nusxa oladi va akkauntni ochadi, xabarni odam o'zi yuboradi, "Xabar yozdim" saqlansa keyingisi chiqadi. Javobini so'rash vazifasi 2 kundan keyingi bo'sh ish vaqtiga (15 daqiqa oraliq bilan) tushadi. Xodimga faqat o'ziga yuborilganlar, adminga bo'sh mijozlar ham chiqadi. Jadvalda "Yozildi" turganlar va reklama, marketing, SMM, prodakshn tashkilotlari (nomi yoki sohasi bo'yicha) bo'sh ro'yxatga kirmaydi.
  - Qo'ng'iroq ro'yxatiga telefoni bor, hali aloqa qilinmagan, ochiq vazifasi yo'q, bo'sh yoki o'ziniki bo'lgan mijozlar tushadi.
  - Chiqqan mijoz shu xodimga band qilinadi, boshqasiga ko'rinmaydi. 2 soat ishlanmasa, bo'shaydi. "O'tkazish" uni navbat oxiriga qo'yadi.
  - Ketma-ket 5 marta ko'tarmagan mijoz (urinishlar kamida 3 xil kunda bo'lsa) yopilmaydi: "Ko'tarmadi" bosilganda 30 kundan keyingi ish kuniga qayta qo'ng'iroq taklif qilinadi, keyingi qadam bo'sh qoldirilsa CRM o'zi qo'yadi. Keyin ham ko'tarmasa, yana 30 kunga.
- **Voronka**: bosqichlar quyida. Kompyuterda kartani sudrab, telefonda kartadagi tugma bilan suriladi.
  - Qo'lda suriladigan bosqichlar: Yangi, Aloqa o'rnatildi, Muzokara, Yo'qotildi. "Yo'qotildi" uchun sabab majburiy: tayyor ro'yxatdan tanlanadi, "Boshqa" bo'lsa yoziladi. Yo'qotilganda ochiq vazifalar yopiladi.
  - Tepadagi sonlar bosiladi: Qadamsiz, Muddati o'tgan, Bugun, 7 kundan beri aloqa yo'q.
  - Botda ro'yxatdan o'tgan biznes uchun bosqich bot holatidan avtomatik chiqadi: Ro'yxatdan o'tdi, Vazifa joyladi, Sinov tugayapti (3 kun qolgan yoki tugagan), To'ladi. Uni qo'lda o'zgartirib bo'lmaydi, shunda CRM va bot admin paneli bir-biriga zid bo'lmaydi. Ta'rif bot admin panelida ochiladi.
- **Baza**: hamma biznes. Nom, telefon yoki Instagram bo'yicha qidiruv bor (kirill va lotin bir xil topiladi). Aloqa va mas'ul filtri doim ko'rinadi, qolgani (viloyat, jadvaldagi holat, manba) "Filtrlar" tugmasi ostida. Tanlangan filtr ro'yxat tepasida turadi, bosilsa olib tashlanadi.
- **Mijoz kartasi**:
  - aloqa tugmalari (qo'ng'iroq, Instagram, Telegram);
  - botdagi holati;
  - **Kim bilan gaplashamiz**: biznesdagi odamlar (ismi, lavozimi, telefoni, "qarorni u beradi"). Telefon mijoz aloqalariga ham qo'shiladi, ism bo'yicha Bazada qidirsa bo'ladi;
  - **Kutilayotgan to'lov**: summa (so'm) va sana. Summa yozilgan mijoz voronkaga chiqadi. Botda pullik ta'rif shundan keyin ochilsa yoki uzaytirilsa, to'langan hisoblanadi;
  - **Nima bo'ldi?**: bitta bosishda natija va keyingi qadam (pastda);
  - tayyor matnlar: qo'ng'iroqda nima deyish va xabar matnlari (nusxa olinadi);
  - vazifalar: izoh bilan qo'shish, ko'chirish, boshqa xodimga berish (faqat admin, mijoz ham o'tadi), o'chirish (xodim faqat o'zi qo'yganini o'chiradi);
  - izoh. Yozilayotgan matn karta yopilsa ham saqlanib turadi (sahifa yangilanguncha);
  - mas'ul xodim (faqat admin o'zgartiradi);
  - tahrirlash: nom, soha, viloyat, manzil, yangi telefon, Instagram yoki Telegram (yangi aloqa boshqa lidda bo'lsa qo'shilmaydi, ogohlantiradi);
  - hamma o'zgarishlar tarixi.
- **Hisobot**: Bugun, Kecha, 7 kun, 30 kun: qo'ng'iroq, suhbat, qiziqqanlar, xabarlar, qo'ng'iroqdan keyin botga qo'shilganlar, yo'qotilganlar va sabablari. Menejer faqat o'zini ko'radi.
  - **Kunlik reja**: Sozlamalarda admin har kishiga kunlik qo'ng'iroq sonini belgilaydi. "Qo'ng'iroqlar" va hisobotda "27 / 40" ko'rinadi, faqat Bugun va Kecha uchun (reja tarixi saqlanmaydi), yakshanba va dam olish kunlari hisobga olinmaydi.
  - **Keyingi qadam sanasi**: taklif va "Ertaga / 3 kun / Hafta" dam olish kuniga tushsa, keyingi ish kuniga o'tadi (`whenPicker`, `public/app.js`). "Bugun" va qo'lda tanlangan sana o'zgarmaydi.
  - **Kutilayotgan tushum**: shu oy oxirigacha, alohida sanasi o'tgan, keyingi oylarda va sanasi yo'q. Yo'qotilgan va to'langanlar kirmaydi.
  - **Konversiya**: ikki yo'l. "Biz aloqa qilganlar" (aloqa, suhbat, qiziqdi, botda bor, to'ladi) va "Botda ro'yxatdan o'tganlar" (ro'yxat, tasdiq, vazifa, to'lov). Tanlangan davrda boshlangan mijozlarning hozirgi holati. Voronka bosqichlari bo'yicha emas: botdagi biznes birdan "Ro'yxatdan o'tdi"ga tushadi va bot bosqichlari tarixda yozilmaydi.
- **Hisobot guruhga** (@miqyos_hisobot_bot orqali, faqat sonlar, mijoz ma'lumotisiz): ish kunlari 10:00 dan 16:00 gacha har soat boshida (oxirgi soat va bugun jami; ish vaqti 09:00–16:00), har kuni 19:00 da kunlik umumiy hisobot (dam olish kuni faqat ish bo'lgan bo'lsa). Soat boshida `src/clock.js` yuboradi, u o'tkazib yuborsa, jadval sinxroni 10 daqiqa ichida. GitHub secretlari: `MONITOR_BOT_TOKEN` va `MONITOR_CHAT_ID`; ular bo'lmasa o'chiq.
- **Sozlamalar**: foydalanuvchilar (5 tagacha, admin yoki menejer), tayyor matnlar (admin tahrirlaydi, `{biznes}` va `{xodim}` o'rniga nom qo'yiladi), jadval sinxroni holati, jadvalga qaytib yozish, CSV eksport (faqat admin: mijozlar, tarix, vazifalar).

## Ko'rinish va tez tugmalar

CRM dizayni saytnikidan ataylab farq qiladi: bu kun bo'yi ishlatiladigan asbob. Neytral fon, bitta shrift (Sofia Sans; Unbounded faqat logotipda), 1px chiziqlar, 6px burchak, soya faqat ustma-ust oynalarda. Ko'k (`--accent`, havolada `--link`) asosiy amal uchun, qizg'ish faqat e'tibor kerak joyda. Ranglar `public/app.css` boshidagi o'zgaruvchilarda (yorug' va qorong'i).

| Tugma | Vazifasi |
|---|---|
| `/` yoki Ctrl+K | Mijoz qidirish (hamma sahifada) |
| `1`–`7` | "Nima bo'ldi?" natijasini tanlash |
| Ctrl+Enter | Yozilayotgan formani saqlash |
| Esc | Kartani yopish |

## Nima bo'ldi?

| Natija | Keyingi qadam (taklif, o'zgartirsa bo'ladi) | Mijoz |
|---|---|---|
| Ko'tarmadi | Qayta qo'ng'iroq, ertaga. 3-martada: Instagram yoki Telegramga yozish | O'z joyida |
| Keyinroq qo'ng'iroq qiling | Qayta qo'ng'iroq, ertaga | O'z joyida |
| Qiziqdi | Taklif yuborish, bugun | Voronkaga, "Aloqa o'rnatildi" |
| O'ylab ko'radi | Javobini so'rash, 3 kunda | Voronkaga, "Aloqa o'rnatildi" |
| Rad etdi | Yo'q, sabab tanlanadi | "Yo'qotildi", vazifalari yopiladi |
| Raqam noto'g'ri | Instagram yoki Telegramga yozish (ikkalasi ham yo'q bo'lsa: To'g'ri raqamni topish) | O'z joyida |
| Xabar yozdim | Javobini so'rash, 2 kunda | O'z joyida |

- Muddat uchun "30 daqiqa", "1 soat", "2 soat" tugmalari bor (hozirdan). 16:00 dan oshsa, yakshanba yoki bayramga tushsa, keyingi ish kuni 10:00 qo'yiladi.
- Taklif qilingan vaqtga tegilmasa va u band bo'lsa, server eng yaqin bo'sh vaqtni qo'yadi (`spread`, 15 daqiqa oraliq): 10 ta "Ko'tarmadi" ertaga bitta vaqtga to'planmaydi. Odam tanlagan vaqt o'zgarmaydi.
- Yangi keyingi qadam eskisining o'rnini bosadi: kelajakdagi "Qayta qo'ng'iroq", "Javobini so'rash" kabi vazifa ham "bajarildi" deb belgilangan turadi. Uchrashuv va boshqa vazifalarga tegilmaydi.
- Vazifa alohida yopilsa: mijozning oxirgi ochiq vazifasini xodim natijasiz (kamida 10 belgi) yopa olmaydi, keyin CRM keyingi qadamni so'raydi. Admin, yo'qotilgan va to'lagan mijoz uchun ixtiyoriy.
- Hammasi bitta amalda saqlanadi (`src/work.js` `saveOutcome`). Voronkadagi mijoz keyingi qadamsiz qolmaydi.
- Mas'ulsiz mijoz birinchi ishlagan xodimniki bo'ladi.
- Botdagi biznesning bosqichi natijadan o'zgarmaydi, faqat "Yo'qotildi" bo'ladi.
- Sovuq mijoz "Ko'tarmadi"da voronkaga chiqmaydi, vazifasi "Bugun"da ko'rinadi.
- Yo'qotilgan mijoz jadvalda javob bersa, botda ro'yxatdan o'tsa yoki unga yangi vazifa qo'yilsa, o'zi qaytadi.

## Robotlar (avtomatik vazifalar)

CRM ish kunlari bir marta, 09:00 dan keyin mijozlarni tekshiradi va vazifani o'zi qo'yadi (`src/robots.js`, `src/clock.js` chaqiradi). Vazifalar 10:00 dan 15 daqiqa oraliq bilan qo'yiladi, sababi izohda turadi, eslatma odatdagidek keladi.

| Qoida | Qachon | Vazifa |
|---|---|---|
| Sinov tugayapti | Bepul sinov tugashiga 3 kun yoki kamroq qoldi | Ta'rifni taklif qilish |
| Ro'yxatdan o'tdi, vazifa joylamadi | Botda tasdiqlangan, sinovda, 2 kunda bitta ham vazifa yo'q | Birinchi vazifani birga joylash |
| Aloqa uzilib qoldi | Gaplashilgan mijoz bilan 7 kun aloqa yo'q (vazifa natijasiz yopilgan bo'lsa, o'shandan sanaladi) | Qayta bog'lanish |
| Sinovi tugagan, hali gaplashilmagan | Tasdiqlangan biznesning bepul sinovi tugaganiga 1 kun yoki ko'proq bo'ldi, hech kim gaplashmagan | Bog'lanish (yaqinda tugaganlari oldin) |

- Admin har qoidani Sozlamalar bo'limida o'chiradi yoki kun sonini o'zgartiradi.
- Ochiq vazifasi bor mijozga tegilmaydi. Istisno: sinov tugayapti, vazifa esa sinovdan keyinga qo'yilgan.
- Hali hech kim gaplashmagan mijozga "Aloqa uzilib qoldi" ishlamaydi, u "Qo'ng'iroqlar" navbatida qoladi. Botdan kelgan gaplashilmagan biznesga vazifa qo'yilsa, u navbatdan "Bugun"dagi vazifalarga o'tadi.
- Bajarilmay turgan robot vazifasi har ish kuni ertalab yangilanadi (`refreshStale`): sinov tugagan bo'lsa, matni "Sinovi tugagan"ga o'zgaradi; biznes to'lagan, vazifa joylagan yoki sinovi uzaygan bo'lsa, yopiladi. Odam tahrirlaganiga tegilmaydi.
- Bitta sababga bitta vazifa (`robot_runs`): o'chirilgan vazifa qayta chiqmaydi.
- Bir odamda bajarilmagan robot vazifasi 10 taga yetsa, yangisi qo'yilmaydi, joy bo'shasa farqi qo'yiladi (shoshilinchi oldin). Sinovi tugayotganlar bundan mustasno: to'la bo'lsa ham kuniga 3 tagacha. Mas'ulsiz mijozniki adminga tushadi. Avto-taqsimlash yoqilgan bo'lsa, hali gaplashilmagan mas'ulsiz biznesga vazifa qo'yilmaydi: u navbati bilan operatorga boradi (pastda).
- Budilnik (`src/clock.js`) `CRM_VAPID_JWK` bo'lgandagina ishlaydi, robotlar ham shunga bog'liq.

## Dam olish kunlari

`src/calendar.js`: yakshanba va bayramlarda CRM o'zi mijoz yubormaydi, robot vazifa qo'ymaydi, soatlik hisobot va kunlik reja bo'lmaydi, avtomatik vaqtlar keyingi ish kuniga tushadi. Odam vazifani istalgan kunga qo'ya oladi.
- Har yilgi bayramlar va 2027-yilgi qo'shimcha kunlar (PF-286, 6 kunlik ish haftasi) kodda. Yangi yil farmoni chiqsa, `EXTRA` ga qo'shiladi yoki admin Sozlamalar → Dam olish kunlari bo'limida kiritadi.
- Hayit kunlari oldindan aniq bo'lmaydi: admin e'lon qilingach qo'shadi. Har kunni "Ishlaymiz" deb belgilasa ham bo'ladi (`settings.days_off`).

## Soha va viloyat guruhlari

Jadvalda soha erkin yoziladi, shuning uchun `src/groups.js` har lidni 13 ta soha guruhidan biriga va viloyatga ajratadi (`leads.sector`, `leads.area`). Asl matn o'zgarmaydi. Baza filtrlari, navbatdagi viloyat va taqsimlash shu guruhlar bilan ishlaydi.
- Ustunlar hosila (`search` kabi): lid yozilgan har joyda `derived(l)` qayta hisoblaydi. Guruh noto'g'ri bo'lsa, kartada "Soha"ni ro'yxatdagi nomga o'zgartirish kifoya.
- So'zlar ro'yxati o'zgarsa, `SEARCH_VERSION` (`src/sync.js`) oshiriladi: eski lidlar sinxronda 100 tadan qayta hisoblanadi.
- Baza filtrida "Kontakt: Aloqasi yo'q": telefon, Instagram, Telegram va emaili yo'q mijozlar. Tez tanlash ularni olmaydi.

## Operator: avto-taqsimlash va haq

Standart holatda o'chiq. Admin Sozlamalar → Operator bo'limida har xodimga alohida yoqadi: kunlik mijoz soni, boshlanish va oxirgi kun, faol biznes uchun summa, foiz muddati (`operators` jadvali, `src/operator.js`).

**Taqsimlash** (budilnik, robotlardan oldin; ish kunlari 09:00–15:00, kuniga bir marta):
- Operatorning hali gaplashilmagan mijozlari belgilangan songacha to'ldiriladi. Kechagilari ishlanmagan bo'lsa, ustiga yig'ilmaydi.
- Tartib: vazifasi hali tasdiqlanmagan bot bizneslari (sinovi ochig'i oldin, keyin yaqinda tugagani), vazifasi bor bot bizneslari, keyin telefoni bor sovuq baza (yangisi oldin).
- Operatorga "Avval qaysi soha" va "Avval qaysi viloyat" tanlansa, sovuq bazadan avval shular beriladi. Bu cheklov emas, navbat: tugasa, boshqalaridan to'ldiriladi. Bot bizneslari hamisha birinchi: egasiz turganiga robot ham vazifa qo'ymaydi. Operatorning navbatida sovuq mijozlar soha bo'yicha ketma-ket keladi.
- Olinmaydi: egasi bor, gaplashilgan, yo'qotilgan, pullik (bitta vazifalik ham), kutilayotgan yoki rad etilgan, dublikat belgisi bor, navbatda band yoki odam qo'ygan ochiq vazifasi bor mijoz.
- Mijozning eski robot vazifasi ham operatorga o'tadi va bugungi 10:00 dan keyingi vaqtga ko'chadi.

**Haq** (`pay_log`, bot sinxroni bilan har 10 daqiqada yoziladi, Hisobot bo'limida ko'rinadi; operatorga faqat o'ziniki):
- Faol biznes: operator gaplashgan yoki yozgan, **keyin** birinchi vazifasi tasdiqlangan. "Ko'tarmadi" va "Raqam noto'g'ri" hisoblanmaydi. Operatornikida turgan mijozda natija tasdiqdan keyin 2 soat ichida yozilsa ham o'tadi. Muddatdan keyingi tasdiq alohida ko'rinadi, summaga kirmaydi.
- Birinchi to'lov: operator gaplashgan yoki yozgan biznes keyin birinchi marta pullik ta'rif olsa, xodim ishlab turgan davrda: sinov tugagandan keyin ham (admin istasa, foiz muddatini kiritadi). Xodim CRM'dan chiqarilsa, o'sha kundan keyingi to'lovlar kirmaydi. Vazifasi oldin tasdiqlangan biznes ham kiradi: unga 10 000 yo'q, foiz bor. Bot summani saqlamaydi, shuning uchun admin tasdiqlaydi (0: to'lov emas). Foiz: 1–9 ta 10%, 10–19 ta 15%, 20 tadan 20%, hamma birinchi to'lovlarga.
- Haq muddat tugagach 5 kun ichida beriladi, sana hisobotda turadi. Yangi davr uchun sanalar o'zgartirilsa, hisob noldan boshlanadi, oldin gaplashgan bizneslari yangi davrda to'lasa, foizi yangi davrga tushadi; orada kun qolmasin (eski sanalar qo'yilsa, eski davr qayta ko'rinadi).
- Yozilgan asos o'chmaydi: biznes botdan o'chsa, mijoz boshqaga o'tsa yoki xodim chiqarilsa ham qoladi.

## Jadval va qo'lda tahrir

- CRM'da qo'lda o'zgartirilgan nom, soha, viloyat, manzil, Instagram va Telegram himoyalangan (`leads.manual_fields`), jadval sinxroni ularga tegmaydi. Telefonlar faqat qo'shiladi.
- Jadvalda qatorning nomi, sanasi yoki havolasi o'zgarsa, lid o'sha biznesning yangi qatoriga ko'chadi (telefon yoki akkaunt bo'yicha). Aloqasi umuman yo'q qator bunday tanilmaydi va yangi lid bo'ladi.

## Bildirishnoma (CRM yopiq bo'lsa ham)

Har kim har qurilmada bir marta yoqadi: Sozlamalar → Eslatmalar → "Bildirishnomani yoqish", keyin "Sinov xabari" bilan tekshiradi. Shu yerda "Ulangan qurilmalar" ro‘yxati bor (nomi brauzerdan olinadi: "Android telefon, Chrome"), admin har xodimning qurilmasini "Foydalanuvchilar" qatorida ko‘radi; hisobdan chiqilgan qurilma ko‘rinmaydi. Yangi mijoz yuborilganda ham keladi. 3 tadan ko‘p ko‘rilmagan eslatma bitta bildirishnomaga jamlanadi, bosilsa CRM ro‘yxat bilan ochiladi.

- Android va kompyuterda Chrome'da ishlaydi. Kompyuterda Chrome butunlay yopilgan bo'lsa, xabar Chrome ochilganda keladi.
- iPhone'da (iOS 16.4+) faqat CRM bosh ekranga qo'shilgan bo'lsa ishlaydi: Safari → Ulashish → "Bosh ekranga qo'shish", keyin shu belgidan ochib kirish.
- Google yoki Apple orqali faqat bo'sh signal boradi, matnni qurilmadagi `public/sw.js` CRM'dan sessiya bilan oladi. Hisobdan chiqilsa, parol almashsa yoki xodim chiqarilsa, o'sha qurilmaga kelmaydi.
- `src/clock.js` (Durable Object, har daqiqada) `src/push.js` dagi `sendDue` ni ishga tushiradi. To'xtab qolsa, jadval sinxroni qayta yoqadi. Cron ishlatilmaydi: bepul tarifda butun akkauntga 5 ta cron.
- Kalit: `CRM_VAPID_JWK` GitHub secreti (P-256, JWK). Bo'lmasa push o'chiq. Almashtirilsa, hamma qurilmada qayta ulanadi, shuning uchun bekorga almashtirmang.
- `sw.js` ga kesh yoki `fetch` ishlovchisi qo'shilmasin: CRM yangilanishi qurilmalarda eskicha qolib ketadi.

## Dublikatlar

Har lidning kalitlari bor: telefon (998XXXXXXXXX), Instagram nomi, Telegram username, Telegram ID va email. Ism kalit emas, chunki bir xil nomli ikki xil biznes bo'lishi mumkin.

- Yangi yozuv bitta lidga mos kelsa, yangi lid ochilmaydi. Tarixga "jadvalda yana uchradi" deb yoziladi.
- Kartaga boshqa mijozning telefoni yoki akkaunti yozilsa, aloqa ko'chmaydi, kartaga "ehtimoliy dublikat" belgisi qo'yiladi.
- Ikki xil lidga mos kelsa, avtomatik birlashtirilmaydi. Lidga "ehtimoliy dublikat" belgisi qo'yiladi.
- Belgisi bor juftlikni admin kartadagi "Birlashtirish" tugmasi bilan birlashtiradi (`src/merge.js`). Avval qaysi karta qolishi ko'rsatiladi: botga bog'langani, bo'lmasa eskisi. Tarix, aloqalar, vazifalar, aloqa shaxslari va jadval qatorlari ko'chadi, bo'sh maydonlar to'ldiriladi. Ikkalasi ham botda bo'lsa, birlashtirilmaydi.
- Birlashtirish ortga qaytmaydi. O'chgan kartaning nusxasi `lead_merges` jadvalida turadi, raqami qayta ishlatilmaydi. `leads` ga bog'langan yangi jadval qo'shilsa, `CHILD_TABLES` ga ham yozilsin (test tekshiradi).
- Qo'lda lid qo'shganda, telefon yozilayotgan paytdayoq "bu aloqa bazada bor" deb ogohlantiradi. Xodimga boshqalarning mijozi nomi aytilmaydi: "bazada bor, adminga ayting" deyiladi.

## Kirish

Asosiy yo'l: **login va parol**. Sessiya 30 kun turadi.

- **Birinchi marta yoki parol unutilganda** kirish oynasidagi "Birinchi marta kiryapsizmi yoki parolni unutdingizmi?" ni bosing va Telegram ID yoki @username yozing. CRM foydalanuvchisi bo'lsangiz, @miqyosbot bir martalik kirish tugmasini yuboradi (10 daqiqa amal qiladi). Kirgach, paroli yo'q foydalanuvchiga CRM avval login va parol o'rnattiradi.
- Login 3–32 belgi (lotin harflari, raqamlar, `.`, `_`, `-`), katta-kichik harf farq qilmaydi. Parol kamida 8 belgi.
- Bitta manzildan (IP) 5 ta xato paroldan keyin login shu manzil uchun 15 daqiqa qulflanadi (hamma manzillardan jami 100 ta xatoda hamma uchun). Shunda begona odam xodimni qulflab qo'ya olmaydi. Login yo'q bo'lsa ham javob xuddi xato paroldagidek bo'ladi.
- Parol PBKDF2-SHA256 (100 000 iteratsiya, Workers'ning chegarasi) va tasodifiy salt bilan saqlanadi, parolning o'zi hech qayerda yo'q.
- Parolni Sozlamalar → Hisob → "Login yoki parolni o'zgartirish" da almashtirasiz. Boshqa qurilmalardagi sessiyalar yopiladi.
- `ADMIN_IDS` dagilar har doim admin, ularni chiqarib yoki menejer qilib bo'lmaydi.
- Chiqarilgan xodimning mijozlari mas'ulsiz qoladi, ochiq vazifalari chiqargan adminga o'tadi. Boshqalarning logini faqat adminga ko'rinadi.
- Yangi xodimni admin Sozlamalar bo'limida login va parol bilan qo'shadi. Telegram ID berilmasa, `tg_id` o'rnida 2^52 dan katta ichki raqam turadi (`isLocalUser`) va unga Telegram xabari yuborilmaydi: parolni unutsa, admin yangisini beradi.

CRM bot tokenini faqat xabar yuborish uchun ishlatadi. Botning webhook'iga tegmaydi.

## Agentlar jadvalini ulash (bir marta, qo'lda)

1. Jadvalni oching: Kengaytmalar → Apps Script.
2. Chapdagi "Fayllar" yonidagi **+** → **Skript** → nomi `Crm`.
3. `crm/apps-script/Crm.gs` matnini to'liq qo'yib, saqlang (Ctrl+S). Mavjud `Code.gs` ga tegmang.
4. Avval funksiyalar ro'yxatidan `testCrm` ni tanlab **Run** bosing. Ruxsat so'rasa, bering. Pastdagi jurnalda `"ok":true` chiqishi kerak. `403` chiqsa, Script properties'dagi `BOT_TOKEN` eski botniki: uni @miqyosbot tokeniga almashtiring.
5. Keyin `setupCrmTrigger` ni tanlab **Run** bosing.

Shundan keyin jadval har 10 daqiqada CRM bilan sinxron bo'ladi. Birinchi ishga tushishda hamma qatorlar yuklanadi. Kalit bot tokenidan hosil qilinadi (`BOT_TOKEN` Script property allaqachon bor), yangi parol kerak emas.

Sinxron bir soatdan ko'p bo'lmasa, CRM "Bugun" sahifasida ogohlantiradi.

**Jadvalga qaytib yozish** (Sozlamalar, standart: o'chiq).

- Yoqilsa, CRM jadvalning Holat ustuniga faqat uchta qiymat yozadi: "Javob berdi", "Qo'shildi", "Rad etdi". Shunda follow-up agenti javob bergan bizneslarga eslatma yozmaydi.
- Qiymat faqat katakda kutilgan eski qiymat turgan bo'lsa yoziladi. Agent qo'ygan boshqa holatlarga tegilmaydi.
- Avval sinxron bir necha kun to'g'ri ishlashiga ishonch hosil qiling, keyin yoqing.

## Texnik

- Cloudflare Workers + D1, oddiy JS, testlar `node --test`.
- Bazalar:
  - `miqyos-crm-db`: CRM'ning o'z bazasi.
  - Ko'rish huquqi serverda: mijozga tegadigan har amal `api.js` dagi `getLead` yoki `getTask` orqali o'tadi, ro'yxatlar `ownScope` bilan cheklanadi. Yangi manzil qo'shilsa, shulardan foydalaning (`test/assign.test.js` tekshiradi).
  - `ovoza-db` (`BOT_DB`): bot bazasi, faqat o'qiladi. Hamma so'rov `src/botdb.js` da va faqat SELECT; buni `test/api.test.js` tekshiradi. CRM migratsiyalari bot bazasiga hech qachon qo'llanmaydi: `crm.yml` da baza nomi aniq yozilgan.
- Cron yo'q. Jadval sinxroni (Apps Script, har 10 daqiqa) CRM uchun "soat" vazifasini ham bajaradi: botdagi yangi bizneslar shu paytda olinadi.
- Fayllar:
  - `src/index.js`: marshrutlar.
  - `src/auth.js`: kirish.
  - `src/api.js`: interfeys API.
  - `src/sync.js`: jadval sinxroni va qaytib yozish.
  - `src/work.js`: aloqa natijasi, mijozni xodimga yuborish, eslatmalar, qo'ng'iroqlar navbati, hisobot, tayyor matnlar.
  - `src/digest.js`: monitoring guruhiga soatbay va kunlik hisobot.
  - `src/robots.js`: avtomatik vazifalar. `src/calendar.js`: ish kunlari. `src/groups.js`: soha va viloyat guruhlari.
  - `src/sales.js`: kunlik reja, kutilayotgan tushum, konversiya. `src/people.js`: aloqa shaxslari. `src/merge.js`: dublikatlarni birlashtirish.
  - `src/push.js`, `src/clock.js`: push-bildirishnoma va har daqiqalik budilnik. `public/sw.js`: qurilmadagi fon skripti.
  - `src/leads.js`: lidlarni qabul qilish, dublikatlar, bosqichlar.
  - `src/keys.js`: telefon, Instagram va Telegram kalitlarini ajratish.
  - `src/botdb.js`: bot bazasini o'qish.
  - `public/`: interfeys.
- Bot toifa va hudud nomlari `bot/src/i18n.js` dan olinadi (bitta manba).
- Lokal ko'rish (faqat soxta ma'lumot): `cd crm && npm install && node scripts/dev-server.mjs`, keyin http://localhost:8790/dev-login (menejer sifatida: `/dev-login?as=6001`).
- Qidiruv qoidasi (`normSearch`) o'zgarsa, `src/sync.js` dagi `SEARCH_VERSION` oshiriladi: eski lidlar bo'lib-bo'lib qayta yoziladi.
- Repo ochiq va `main` saytga ham chiqadi. Repoga hech qachon haqiqiy ma'lumot (jadval nusxasi, telefonlar, kalitlar) qo'ymang.
- Joylash `.github/workflows/crm.yml` orqali bo'ladi: `crm/**` o'zgarib `main` ga kirganda.
