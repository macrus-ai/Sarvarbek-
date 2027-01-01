# Miqyos — Claude uchun loyiha qo‘llanmasi

Miqyos — O‘zbekistondagi bizneslar va blogerlarni barter asosida bog‘laydigan platforma.

Platforma avval **Ovoza** deb atalgan, 2026-11-11 da Miqyos'ga o‘zgartirildi (Ovoza nomli telekanal va boshqa loyihalar bor edi). Foydalanuvchiga ko‘rinadigan joylarda faqat "Miqyos" yozing. Texnik nomlar ataylab eskicha qoldirilgan, ularni o‘zgartirmang: `ovoza-db` (D1), `ovoza-bot` (Worker va uning manzili), `ovoza-webhook:` va `ovoza-sheets:` kalit tuzlari, `ovoza_admin` cookie, `x-ovoza-admin`, `ovoza-lang` / `ovoza-filters-v1` (brauzer xotirasi), `OVOZA_*` / `OvozaXlsx` JS nomlari. Ularni o‘zgartirsangiz bot, webhook, jadval yoki saqlangan sozlamalar buziladi. Sayt domeni 2026-11 da ovozagroup.uz dan miqyos.uz ga almashtirildi, eski domen yangisiga yo‘naltiradi.

Bot 2026-11-14 da @Ovozauz_bot dan **@miqyosbot** ga ko‘chdi. Eski bot shu Worker'da yo‘naltiruvchi bo‘lib qoladi (`bot/src/oldbot.js`, tafsiloti `bot/README.md` dagi "Eski botdan ko‘chish" bo‘limida).

Birinchi chatning tarixi (nima so‘ralgan, nima qilingan, raqobatchilar tahlili, keyingi g‘oyalar): `docs/chat-tarixi.md`.

## Foydalanuvchi bilan ishlash

- Javoblar **o‘zbekcha**, qisqa, telefonda o‘qishga qulay: natija birinchi, keyin tafsilot. Foydalanuvchi dasturchi emas, texnik so‘zlarni kam ishlating.
- **Ish oqimi (foydalanuvchi oldindan ruxsat bergan, har safar so‘ramang):**
  1. `claude/...` branchda ishlash, testlar, commit, push.
  2. PR ochish va CI ("Testlar") yashil bo‘lishini kutish.
  3. PR ni **o‘zingiz merge qiling** (merge commit). Foydalanuvchi "doim avtomatik bo‘lsin" degan.
  4. `main` dagi "Bot" workflow'ini tekshiring: migratsiya qo‘llandi, "Cloudflare'ga joylash" va "Telegramga ulash" muvaffaqiyatli.
  5. Foydalanuvchiga o‘zbekcha qisqa hisobot: nima o‘zgardi, botda qanday sinab ko‘rish mumkin.
- Merge qilingan PR branchini qayta ishlatmang. Yangi ish uchun branchni `origin/main` dan qayta boshlang.
- Talab noaniq bo‘lsa, aqlli standart tanlang va javobda ayting. Faqat chindan muhim qarorlarda savol bering.

## Xavfsizlik

- Tokenlar faqat GitHub secretlarida: `MIQYOS_BOT_TOKEN` (asosiy bot), `TELEGRAM_BOT_TOKEN` (eski @Ovozauz_bot), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ADMIN_IDS`, `ANTHROPIC_API_KEY` (AI sinovi). Ularni chatga yozdirmang, chiqarmang, logga yozmang. Foydalanuvchi tokenni chatga yuborsa, uni yangilashni (revoke) maslahat bering.
- Admin panelga kirish havolasi faqat `ADMIN_IDS` dagilarga va faqat inline tugmada yuboriladi, matnda emas.

## Loyiha tuzilishi

- **Sayt** (repo ildizi): `index.html`, `biznes.html` va `bloger.html` (rol sahifalari, ruschasi `assets/js/i18n-pages.js`), `barter.html` (barter haqida qo‘llanma, Google’dagi «barter reklama» qidiruvi uchun), `keyslar.html` (real keyslar, ma'lumot botning `/public/cases` API'sidan, `assets/js/cases.js`), `privacy.html`, `assets/`. Manzil: https://miqyos.uz/ (GitHub Pages, ildizdagi `CNAME` fayli). `sayt-yangilash.yml` `main` ni `gh-pages` ga ko‘chiradi, shuning uchun `CNAME` `main` da turishi shart.
  - Ruscha sahifalar `ru/` (`index`, `biznes`, `bloger`, `barter`, `keyslar`) Google uchun alohida manzilda. Ular **avtomatik yasaladi**, qo‘lda o‘zgartirmang: shu sahifalar yoki `i18n.js` / `i18n-pages.js` o‘zgarsa, `node scripts/ru-sahifalar.mjs` ni ishga tushirib, natijani ham commit qiling (`sayt-tekshiruv.yml` eskirganini ushlaydi). Google sarlavhasi va tavsifi skript boshidagi `PAGES` da.
  - Sayt dizayni (2026-12 dan, hamma sahifa bitta `assets/css/style.css` da): iliq qog‘oz foni va siyoh rang matn, logotipning ko‘k (`#4F46E5`) va qizg‘ish (`#FF6B57`) ranglari yirik tekis bloklarda. Shriftlar: Sofia Sans (matn), Sofia Sans Condensed (sarlavha va raqamlar), Unbounded (faqat logotip). Bosiladigan narsa yumaloq, qolgan bloklar to‘g‘ri burchakli (4px). Biznesga tegishli narsa ko‘k, blogerga tegishlisi qizg‘ish. Har bo‘lim ingichka chiziq va raqamli yorliq bilan boshlanadi (raqamni CSS o‘zi qo‘yadi). Gradient, yumshoq soya, emoji va "ikonka + karta" panjaralarini qaytarmang. Bosh sarlavhadagi `<mark>` iborani `main.js` dagi `fitMarks` enga moslaydi.
  - Sayt matni botdagi mahsulotga mos turishi shart. Botga foydalanuvchi ko‘radigan yangi funksiya qo‘shilsa, bosh, biznes va bloger sahifalari ham (o‘zbekcha va ruscha) yangilanadi; saytni ko‘rib chiqishda matnni `bot/README.md` bilan solishtiring. Masalan UGC video saytda: `#turlar` ostidagi `.ugc-band`, biznes va bloger sahifalaridagi `#ugc` bo‘limi, savollar va namuna e’lon (`campaigns.js` dagi `u1`).
- **Bot** (`bot/`): Cloudflare Workers + D1. Manzil: https://ovoza-bot.axborotmarkazi-uz.workers.dev, Telegram bot: @miqyosbot (eski @Ovozauz_bot yangisiga yo‘naltiradi).
  - `src/index.js` — marshrutlar. `bot.js` — Telegram xabarlari va ro‘yxatdan o‘tish. `api.js` — mini ilova API (Telegram initData HMAC). `admin.js` — admin panel API va kirish. `services.js` — moderatsiya, bildirishnomalar, umumiy logika. `db.js` — SQL. `i18n.js` — barcha matnlar (uz/ru). `images.js` — rasmlar (Telegram `file_id`, proksi). `constants.js` — hududlar, yo‘nalishlar va boshqalar. `broadcast.js` — yangi e’lon haqida blogerlarga xabar (cron har daqiqada, `index.js` dagi `scheduled`). `sheets.js` — yangi bloger/biznesni agentlar jadvaliga (Google Sheets, Apps Script `SHEETS_URL`) yozish. `oldbot.js` — eski botdan ko‘chish: yo‘naltirish, rasmlarni ko‘chirish, eski foydalanuvchilarga bir martalik xabar. `access.js` — biznes ta’rifi: 7 kunlik bepul sinov va 2 ta vazifa, admin paneldan pullik ta’rif (sanalar), muddat tugaganda cron e’lonlarni yopadi; testlarda `registerBusiness` biznesga pullik ta’rif beradi (`{ paid: false }` — sinovda qoladi). `rules.js` — biznes va bloger qoidalari matni: bir martalik xabar (`business_rules_notice` / `blogger_rules_notice` = 'go' bo‘lsa, cron), bosh menyudagi "📋 Qoidalar" tugmasi va `/qoidalar`. `reminders.js` — avtomatik eslatmalar (javobsiz so‘rov, yuborilmagan yoki tekshirilmagan natija, chala ro‘yxat va 3 kundan keyin 2-eslatma; cron). `ai.js` — AI savol-javob sinovi (`/ai`, faqat adminlar). `statscheck.js` — statistika skrinshoti yuborilgan zahoti AI tekshiruvi: Instagram blogeri 2 ta rasm (umumiy panel `stats_*`, hududlar `stats2_*`, qadam `stats_geo`), namunaga mos bo‘lmasa rad etiladi, AI ishlamasa qabul qilinadi. `review.js` — yangi Instagram blogerini tekshiruvchi agent ("Mos" bo‘lsa o‘zi tasdiqlaydi, 500 dan kam obunachilini faqat UGC uchun qabul qiladi, boshqasida faqat tavsiya yozadi; Instagram ma’lumoti `igcheck.js`). `results.js` — xavfsiz barter (bloger post havolasini yuboradi, biznes "Bajarildi" / "Muammo bor"; UGC video: `campaigns.content_mode = 'ugc'`, video ochiq keyslarda chiqmaydi, tafsiloti `bot/README.md` “UGC video”) va saytdagi "Real keyslar" uchun ochiq API (`/public/cases`). `lead.js` — saytdagi reklama arizasi (`POST /public/lead`, forma `biznes.html#ariza` + `assets/js/lead.js`): `site_leads` jadvaliga yoziladi, bizneslar guruhiga "✅ Bog‘landim" tugmali karta keladi. `ugcvideo.js` — UGC video fayli: bloger tayyor videoni bot chatiga yuboradi (faqat `file_id` saqlanadi), bot uni biznesga yetkazadi; “Videoni yuborish” / “Videoni qayta yuborish” tugmalari (`uv:*`).
  - Apps Script yoki boshqa xizmat botning webhook'ini hech qachon o‘zgartirmasin (`setWebhook`): webhook faqat shu Worker'ga qaraydi, aks holda bot ishlamay qoladi.
  - `public/` — mini ilova (`index.html`, `app.js`, `app.css`). `public/admin/` — admin panel (`/admin/`), `xlsx.js` — Excel fayl yasash (brauzerda). `public/_headers` — admin uchun xavfsizlik sarlavhalari.
  - Cloudflare bepul tarifi: bitta so‘rov yoki cron ishga tushishida 50 tagacha tashqi so‘rov (Telegram fetch + D1 so‘rovlari) va qisqa protsessor vaqti. Ko‘p foydalanuvchiga tegadigan ishni bo‘lib-bo‘lib qiling (masalan, `broadcast.js` dagi navbat).
  - `migrations/000N_*.sql` — sxema o‘zgarsa, yangi fayl qo‘shiladi. Deploy uni o‘zi qo‘llaydi.
  - `bot/README.md` — mahsulotning to‘liq tavsifi. Funksiya o‘zgarsa, README ham yangilanadi.
- **CRM** (`crm/`, 2026-12-17 dan): bizneslar bilan savdo ishi uchun alohida Worker `miqyos-crm` va baza `miqyos-crm-db`. Manzil: https://crm.miqyos.uz (eski https://miqyos-crm.axborotmarkazi-uz.workers.dev ham ishlaydi, jadval sinxroni shunda). Tafsiloti `crm/README.md` da.
  - Bot bazasini (`ovoza-db`, binding `BOT_DB`) **faqat o‘qiydi**: hamma so‘rov `crm/src/botdb.js` da va faqat SELECT, test buni tekshiradi. CRM migratsiyalari bot bazasiga hech qachon qo‘llanmasin (`crm.yml` da baza nomi aniq). Bot sxemasi o‘zgarsa, CRM testlari ham ishlaydi (`crm.yml` `bot/migrations/**` ni kuzatadi).
  - Kirish login va parol bilan (PBKDF2, bitta IP'dan 5 xato → 15 daqiqa qulf). Birinchi marta va parol unutilganda @miqyosbot bir martalik havola yuboradi, keyin parol o‘rnatiladi (CRM bot tokenini faqat `sendMessage` uchun ishlatadi, webhook'ga tegmaydi).
  - Xodim (`manager`) faqat o‘ziga biriktirilgan mijozni ko‘radi (`owner_id`), mijozni admin Baza bo‘limidan yuboradi. Mijoz yoki vazifaga tegadigan yangi API faqat `getLead(env, user, id)` / `getTask` / `ownScope(user)` orqali yozilsin. Eslatma (20 daqiqa oldin) CRM sahifasining o‘zida, Telegramda emas (foydalanuvchi talabi, 2026-12-24). CRM yopiq bo‘lsa brauzer push-bildirishnomasi keladi (`crm/src/push.js`, `clock.js`, `public/sw.js`; secret `CRM_VAPID_JWK`, almashtirmang).
  - Menejer ishi `crm/src/work.js` da: “Nima bo‘ldi?” natijasi, qo‘ng‘iroqlar navbati, hisobot, tayyor matnlar. Yangi lid ustuni qo‘shilsa, uni `SYNC_UPDATE` / `LEAD_COLS` ga qo‘shmang (sinxron ustidan yozib yuboradi); qo‘lda tahrir `manual_fields` bilan himoyalangan.
  - Operator (`crm/src/operator.js`): har kuni mijozni avtomatik yuborish va haq hisobi, xodim bo‘yicha Sozlamalarda yoqiladi (standart o‘chiq). Haq asoslari `pay_log` da bir marta yoziladi, bot ma’lumotidan qayta hisoblanmaydi. Ish kunini faqat `crm/src/calendar.js` (`isWorkday`) bilan tekshiring, yakshanbani alohida sanamang. Soha va viloyat bo‘yicha saralash `leads.sector` / `leads.area` bilan (`crm/src/groups.js`): hosila ustunlar, `derived(l)` yozadi.
  - Agentlar jadvali (Brendlar) bilan sinxron: jadvaldagi Apps Script'ga alohida `Crm.gs` fayli (`crm/apps-script/Crm.gs`), har 10 daqiqa. Kalit `miqyos-crm:` + bot tokeni. Jadvalning Holat ustuniga qaytib yozish standart o‘chiq va faqat 3 qiymat.
  - CRM ko‘rinishi saytnikiga **ataylab** o‘xshamaydi (2026-12-25): sokin, zich ish asbobi. Sayt uslubini (qog‘oz foni, yirik bloklar, raqamli yorliqlar) CRM'ga olib kirmang. Qoidalari `crm/README.md` “Ko‘rinish va tez tugmalar” bo‘limida.
  - Repo ochiq va `main` saytga chiqadi: CRM'ga tegishli haqiqiy ma'lumotni repoga qo‘ymang. Testlar va `crm/scripts/dev-server.mjs` faqat soxta ma'lumot.
- `.github/workflows/bot.yml` — testlar, `wrangler deploy --dry-run`, `main` da esa migratsiya, deploy va `/setup`.
- `.claude/skills/yt-*` — YouTube agent: 11 ta skill (`/yt-script`, `/yt-package`, `/yt-plan`, `/yt-viral`, `/yt-seo`, `/yt-shorts`, `/yt-edit`, `/yt-retention`, `/yt-chapters`, `/yt-comment`, `/yt-audit`). Manba: Jakeschincariol/youtube-agent-skill (MIT). Ovoz profili: `.claude/youtube/voice.md`.
- `.claude/commands/sc/` (30 ta `/sc:*` buyruq) va `.claude/agents/` (20 ta mutaxassis agent) — SuperClaude Framework (MIT, `.claude/LICENSE-SuperClaude`). Nega faqat shu olingani: `docs/claude-repolar.md`.
- `.claude/skills/watch` — `/watch` skill: videoni (YouTube havolasi yoki fayl) ko‘rib, savolga javob beradi: ffmpeg bilan kadrlar va subtitr/transkript oladi. Manba: bradautomates/claude-video (MIT, `LICENSE-claude-video`). Kerak: Python 3.10+, `ffmpeg`, `yt-dlp` (Windows: `winget install yt-dlp.yt-dlp`). Birinchi ishga tushishda `setup.py` sozlash savollarini beradi; sozlamalar va kalitlar `~/.config/watch/.env` da, repoga yozilmaydi. Gemini kaliti bo‘lsa, videoni Google ko‘radi.

## Asosiy qoidalar (mahsulot)

- Yangi bloger, biznes va reklama e’loni **moderatsiyadan** o‘tadi (`moderation`: `pending` / `approved` / `rejected`). E’lon tasdiqlanmaguncha blogerlarga ko‘rinmaydi. Rad etilgan e’lon yopiladi.
- Moderatsiya kartalari Telegram guruhlariga keladi. Guruhlar `/ulash`, `/ulash bloger`, `/ulash biznes`, `/ulash vazifa` (eski `/ulash elon` ham) bilan ulanadi. Guruh bo‘lmasa, kartalar `ADMIN_IDS` ga shaxsan keladi.
- Blogerning Telegrami va telefoni biznesga faqat so‘rov qabul qilingandan keyin ko‘rinadi. Undan oldin profil havolasi va statistika ko‘rinadi.
- Biznesda "Ma’lumotlarni yangilash" yo‘q. "Biznesni o‘chirish" botning bosh xabarida emas (tasodifan bosilmasin), faqat mini ilovada "E’lonlarim" sahifasining eng pastida kichik havola: hamma narsa o‘chadi, keyin qayta ro‘yxatdan o‘tiladi.
- Jamoa kiritgan biznes (`src/managed.js`): Telegrami yo‘q, `tg_id` o‘rnida 2^50 dan katta ichki id. Biznesga xabar yuboradigan yangi kod yozilsa, avval `isManagedId` tekshirilsin (xabar jamoaga boradi).
- Admin panel: botga `/admin` yuboriladi. Bir martalik havola 10 daqiqa amal qiladi, sessiya 30 kun.

## Test va tekshiruv

- `cd bot && npm install && npm test`. Node 22 yoki yangisi kerak. Testlar `node:test` da, D1 o‘rniga `node:sqlite`, Telegram esa `test/helpers.js` dagi soxta Telegram.
- `registerBlogger`, `registerBusiness` va `createCampaign` yordamchilari avtomatik tasdiqlaydi. Moderatsiyada qoldirish uchun `{ approve: false }` bering.
- `runCron(env)` cron'ni bir marta ishga tushiradi. `tg.failChat(id, 403 | 429)` — shu chatga xabar xato qaytaradi.
- Kompyuter: Windows, `Desktop\Loyiha\Sarvarbek-` papkasi (Git, Node, `gh` o‘rnatilgan). PowerShell'da PATH eskirgan bo‘lsa, uni registrdan qayta o‘qing. Admin panelni brauzerda ko‘rish uchun Worker'ni Node'da test yordamchilari bilan `http.createServer` orqali ishga tushirish mumkin.
- Soxta Telegram haqiqiysi kabi rasmli xabarda `editMessageText` ni rad etadi.
- `fmtNum` oddiy bo‘shliq o‘rniga NBSP qo‘yadi, shuning uchun test regexlarida `\s` ishlating.
- Sayt, "Real keyslar" va mini ilovani brauzerda namuna ma'lumot bilan ko'rish: `node bot/scripts/dev-server.mjs` (http://localhost:8787, mini ilova `/app/?as=100` biznes, `?as=200` bloger).
- UI o‘zgarsa, brauzerda tekshiring. Playwright o‘rnatilgan, `require('playwright')` orqali chaqiriladi. Worker'ni Node'da test yordamchilari bilan dev server qilib ishga tushiring. 390px va 1280px kenglikda, yorug‘ va qorong‘i rejimda ko‘ring.
- Sandbox `workers.dev` ga ulana olmaydi. Deploy natijasini GitHub Actions loglaridan tekshiring.
- Bitta buyruqda jarayonni ishga tushirib, keyin uni `pkill -f` bilan to‘xtatmang: shell o‘zini o‘ldirib qo‘yadi. PID ni alohida topib, `kill` qiling.
