# Miqyos CRM

Bizneslar bilan savdo ishini yuritish uchun Miqyos'ning o'z CRM'i. U amoCRM kabi ishlaydi: voronka, mijoz kartasi, vazifalar va tarix bor. Mijozlar (lidlar) uch joydan keladi:

1. **Agentlar jadvali** ("Ovoza kunlik agent jadvali", Brendlar varag'i). Agentlar topgan hamma biznes CRM'ning **Baza** bo'limiga tushadi. Voronkaga esa faqat javob bergani yoki qo'lda qo'shilgani kiradi, shuning uchun kanban yuzlab javobsiz karta bilan to'lib ketmaydi.
2. **@miqyosbot**. Botda ro'yxatdan o'tgan biznes voronkaga o'zi tushadi. Sinov va ta'rif holati (necha kun qoldi, nechta vazifa joyladi) to'g'ridan-to'g'ri bot bazasidan ko'rinadi.
3. **Instagram reklama.**
   - Reklama tugmasi `t.me/miqyosbot?start=business-uz-ref-ig...` havolasiga olib borsa, botda ro'yxatdan o'tgan biznes avtomatik "Instagram reklama" manbasi bilan tushadi. Bot `ref` belgisini saqlaydi; `ig` yoki `insta` bilan boshlangan belgi Instagram deb hisoblanadi.
   - Direct'ga yozganlarni "Yangi lid" tugmasi bilan qo'lda qo'shasiz.

Manzil: https://miqyos-crm.axborotmarkazi-uz.workers.dev

## Bo'limlar

- **Bugun**: muddati o'tgan va bugungi vazifalar, sinovi yoki ta'rifi tugayotgan bizneslar (bot ma'lumoti), keyingi qadami qo'yilmagan yangi lidlar.
- **Voronka**: bosqichlar quyida. Kompyuterda kartani sudrab, telefonda kartadagi tugma bilan suriladi.
  - Qo'lda suriladigan bosqichlar: Yangi lid, Aloqa o'rnatildi, Muzokara, Yo'qotildi. "Yo'qotildi" uchun sabab yozish majburiy.
  - Botda ro'yxatdan o'tgan biznes uchun bosqich bot holatidan avtomatik chiqadi: Ro'yxatdan o'tdi, Vazifa joyladi, Sinov tugayapti (3 kun qolgan yoki tugagan), To'ladi. Uni qo'lda o'zgartirib bo'lmaydi, shunda CRM va bot admin paneli bir-biriga zid bo'lmaydi. Ta'rif bot admin panelida ochiladi.
- **Baza**: hamma biznes. Nom, telefon yoki Instagram bo'yicha qidiruv bor, jadvaldagi holat, viloyat va manba bo'yicha filtrlanadi.
- **Mijoz kartasi**:
  - aloqa tugmalari (qo'ng'iroq, Instagram, Telegram);
  - botdagi holati;
  - keyingi qadam: vazifa va muddat;
  - izoh yoki qo'ng'iroq natijasi;
  - mas'ul menejer;
  - tahrirlash: nom, soha, viloyat, manzil, yangi telefon, Instagram yoki Telegram (yangi aloqa boshqa lidda bo'lsa qo'shilmaydi, ogohlantiradi);
  - hamma o'zgarishlar tarixi.
- **Sozlamalar**: foydalanuvchilar (5 tagacha, admin yoki menejer), jadval sinxroni holati, jadvalga qaytib yozish, CSV eksport.

## Dublikatlar

Har lidning kalitlari bor: telefon (998XXXXXXXXX), Instagram nomi, Telegram username, Telegram ID va email. Ism kalit emas, chunki bir xil nomli ikki xil biznes bo'lishi mumkin.

- Yangi yozuv bitta lidga mos kelsa, yangi lid ochilmaydi. Tarixga "jadvalda yana uchradi" deb yoziladi.
- Ikki xil lidga mos kelsa, avtomatik birlashtirilmaydi. Lidga "ehtimoliy dublikat" belgisi qo'yiladi.
- Qo'lda lid qo'shganda, telefon yozilayotgan paytdayoq "bu aloqa bazada bor" deb ogohlantiradi.

## Kirish

Asosiy yo'l: **login va parol**. Sessiya 30 kun turadi.

- **Birinchi marta yoki parol unutilganda** kirish oynasidagi "Birinchi marta kiryapsizmi yoki parolni unutdingizmi?" ni bosing va Telegram ID yoki @username yozing. CRM foydalanuvchisi bo'lsangiz, @miqyosbot bir martalik kirish tugmasini yuboradi (10 daqiqa amal qiladi). Kirgach, paroli yo'q foydalanuvchiga CRM avval login va parol o'rnattiradi.
- Login 3–32 belgi (lotin harflari, raqamlar, `.`, `_`, `-`), katta-kichik harf farq qilmaydi. Parol kamida 8 belgi.
- Bitta login uchun 5 ta xato paroldan keyin u 15 daqiqa qulflanadi. Login yo'q bo'lsa ham javob xuddi xato paroldagidek bo'ladi.
- Parol PBKDF2-SHA256 (100 000 iteratsiya, Workers'ning chegarasi) va tasodifiy salt bilan saqlanadi, parolning o'zi hech qayerda yo'q.
- Parolni Sozlamalar → Hisob → "Login yoki parolni o'zgartirish" da almashtirasiz. Boshqa qurilmalardagi sessiyalar yopiladi.
- `ADMIN_IDS` dagilar har doim admin.
- Yangi menejerni admin Sozlamalar bo'limida Telegram ID bilan qo'shadi. Keyin uni ro'yxatda bosib login va parol beradi yoki menejer o'zi Telegram orqali kirib o'rnatadi (buning uchun avval @miqyosbot da /start bosadi).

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
  - `ovoza-db` (`BOT_DB`): bot bazasi, faqat o'qiladi. Hamma so'rov `src/botdb.js` da va faqat SELECT; buni `test/api.test.js` tekshiradi. CRM migratsiyalari bot bazasiga hech qachon qo'llanmaydi: `crm.yml` da baza nomi aniq yozilgan.
- Cron yo'q. Jadval sinxroni (Apps Script, har 10 daqiqa) CRM uchun "soat" vazifasini ham bajaradi: botdagi yangi bizneslar shu paytda olinadi.
- Fayllar:
  - `src/index.js`: marshrutlar.
  - `src/auth.js`: kirish.
  - `src/api.js`: interfeys API.
  - `src/sync.js`: jadval sinxroni va qaytib yozish.
  - `src/leads.js`: lidlarni qabul qilish, dublikatlar, bosqichlar.
  - `src/keys.js`: telefon, Instagram va Telegram kalitlarini ajratish.
  - `src/botdb.js`: bot bazasini o'qish.
  - `public/`: interfeys.
- Bot toifa va hudud nomlari `bot/src/i18n.js` dan olinadi (bitta manba).
- Lokal ko'rish (faqat soxta ma'lumot): `cd crm && npm install && node scripts/dev-server.mjs`, keyin http://localhost:8790/dev-login.
- Repo ochiq va `main` saytga ham chiqadi. Repoga hech qachon haqiqiy ma'lumot (jadval nusxasi, telefonlar, kalitlar) qo'ymang.
- Joylash `.github/workflows/crm.yml` orqali bo'ladi: `crm/**` o'zgarib `main` ga kirganda.
