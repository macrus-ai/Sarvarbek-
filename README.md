# Miqyos

Bizneslar va blogerlarni **barter** asosida bog‘laydigan platformaning sayti.
Biznes mahsulot yoki xizmat beradi, bloger esa u haqida sharh va reklama joylaydi.

Sayt oddiy HTML, CSS va JavaScript bilan yozilgan. Hech qanday o‘rnatish yoki yig‘ish (build) kerak emas.

## Saytda nimalar bor

- **Bosh blok**: platforma g‘oyasi va ikki tugma ("Men biznes egasiman", "Men blogerman"): ular `biznes.html` va `bloger.html` ga olib boradi, u yerdan botga o‘tiladi.
- **Qanday ishlaydi**: biznes va bloger uchun 4 qadam (tablar bilan almashtiriladi).
- **Nega Miqyos**: ikki tomon uchun foydalar.
- **Reklama e’lonlari katalogi**: toifa, platforma va qidiruv bo‘yicha filtr, har bir e’longa ariza berish oynasi.
- **Kalkulyator**: barter pullik reklamaga nisbatan qancha tejashini hisoblaydi.
- **Xizmatlar** (`#xizmatlar`): brendlarga nima qilib berishimiz (6 ta karta) va tarif: yangi biznesga 2 ta vazifa bepul, keyin 49 000 / 199 000 / 480 000 so‘m.
- **Savollar (FAQ)**, **Ro‘yxatdan o‘tish** (Telegram botga havolalar va QR-kod).
- **Ikki til**: o‘zbekcha (asosiy) va ruscha. Tanlangan til brauzerda eslab qolinadi.
- **Telegram bot**: ro‘yxatdan o‘tish va ariza berish [@miqyosbot](https://t.me/miqyosbot) orqali.
- Telefon, planshet va kompyuterga moslashadi; tungi (dark) rejimni qo‘llab-quvvatlaydi.

## Fayllar

```
index.html              sahifa va barcha o‘zbekcha matnlar
biznes.html, bloger.html  biznes va bloger uchun alohida sahifalar (ruschasi i18n-pages.js da)
keyslar.html            real keyslar (ma’lumot bot API’sidan, cases.js)
privacy.html            maxfiylik siyosati
assets/css/style.css    dizayn (ranglar fayl boshida)
assets/js/config.js     sozlamalar: bot nomi, asosiy til
assets/js/i18n.js       ruscha tarjimalar va skript matnlari
assets/js/i18n-pages.js biznes va bloger sahifalarining ruscha tarjimalari
assets/js/cases.js      "Real keyslar"
assets/js/campaigns.js  namuna reklama e’lonlari va toifalar
assets/js/main.js       sayt mantiqi
assets/img/favicon.svg  brauzer ikonkasi
```

## Ko‘rish

`index.html` faylini brauzerda oching. Yoki papkada oddiy server ishga tushiring:

```bash
python3 -m http.server 8000
# keyin http://localhost:8000 ni oching
```

## O‘zgartirish

- **Matnlar**: o‘zbekcha matnlar `index.html` ichida. Matnni o‘zgartirsangiz, ruschasini `assets/js/i18n.js` dagi xuddi shu kalit (`data-i18n` qiymati) bo‘yicha yangilang.
- **Reklama e’lonlari (namunalar)**: `assets/js/campaigns.js`. Hozirgilari namuna, saytda ham "Namuna" deb belgilangan.
- **Aloqa ma’lumotlari**: telefon raqami `+998 93 000 84 99` va bot @miqyosbot. Email hozircha yo‘q. Ular `index.html` da ro‘yxatdan o‘tish bo‘limi, savollar bo‘limi va footerda turadi.
- **Xizmatlar va tarif**: `index.html` dagi "Xizmatlar" bo‘limi va `i18n.js` dagi `svc…` va `offer…` kalitlari. Bu yerda faqat botda haqiqatan bor imkoniyatlarni yozing. Raqamlar (20 ta faol e’lon, e’longa 100 tagacha bloger) `bot/src/constants.js` dagi `LIMITS` bilan bir xil bo‘lsin.
- **Ranglar**: `assets/css/style.css` boshidagi `:root` bloki (kunduzgi) va undan keyingi tungi rejim bloklari.

## Ro‘yxatdan o‘tish: Telegram bot

Saytdagi barcha "Ro‘yxatdan o‘tish", "Men biznes egasiman", "Men blogerman" va "Ariza berish" tugmalari Telegram botga ([@miqyosbot](https://t.me/miqyosbot)) olib boradi.

- Havolada rol va sayt tili uzatiladi (`t.me/miqyosbot?start=business-uz`). Shuning uchun bot til va rolni qayta so‘ramay, darhol ismni so‘raydi.
- Kompyuterdan kirganlar uchun ro‘yxatdan o‘tish bo‘limida QR-kod bor.
- Maxfiylik siyosati: `privacy.html` (o‘zbek va rus tilida). Bot ro‘yxatdan o‘tishda shu sahifaga havola beradi. Matn namuna sifatida yozilgan, uni yurist bilan ko‘rib chiqing.
- Bot nomi o‘zgarsa, `assets/js/config.js` dagi `botUsername` ni va `index.html` dagi `t.me/miqyosbot` havolalarini yangilang.

Bot va mini ilova kodi `bot/` papkasida: [bot/README.md](bot/README.md).

## Internetga joylash

Sayt GitHub Pages orqali ishlaydi: https://miqyos.uz/ (eski manzillar https://ovozagroup.uz/ va https://macrus-ai.github.io/Sarvarbek-/ unga yo‘naltiradi).

- Pages sayti `gh-pages` branchidan chiqariladi.
- `main` ga har bir o‘zgarish kirganda `.github/workflows/sayt-yangilash.yml` `gh-pages` ni `main` nusxasi bilan almashtiradi, keyin GitHub saytni bir-ikki daqiqada yangilaydi.
- `gh-pages` ni qo‘lda o‘zgartirmang: undagi o‘zgarishlar keyingi yangilanishda o‘chib ketadi. Hamma o‘zgarish `main` orqali kiritilsin.
- Yangilashni qo‘lda ham ishga tushirish mumkin: **Actions → Saytni yangilash → Run workflow**.
- Domen: ildizdagi `CNAME` faylida `miqyos.uz` yozilgan. GitHub domenni shu fayldan oladi, uni o‘chirmang. Domen Arsenal-D (webname.uz) da ro‘yxatdan o‘tgan, NS serverlari Cloudflare'niki (david.ns.cloudflare.com, nataly.ns.cloudflare.com). DNS yozuvlari Cloudflare panelida (bot bilan bir hisob): `@` uchun to‘rtta A yozuv (185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153) va `www` uchun `macrus-ai.github.io` ga CNAME. Hammasi "DNS only" (kulrang bulut) bo‘lsin, aks holda GitHub HTTPS sertifikatini bera olmaydi.

Netlify, Vercel yoki istalgan boshqa hosting ham mos keladi: fayllarni shundayligicha yuklash kifoya.

## Keyingi qadamlar

Bu sayt platformaning tashqi ko‘rinishi va landing sahifasi. To‘liq ishlaydigan platforma uchun server qismi kerak bo‘ladi:
foydalanuvchi akkauntlari (biznes va bloger), reklama e’lonlarini yaratish va boshqarish, arizalar va tasdiqlash,
post havolalarini tekshirish, reyting tizimi va to‘lovlar (tariflar uchun).
