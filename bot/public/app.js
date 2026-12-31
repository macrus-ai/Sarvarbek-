/* Miqyos mini ilovasi: blogerlar reklama vazifalarini ko'radi va so'rov yuboradi,
   bizneslar reklama vazifasi joylaydi va so'rovlarga javob beradi. */
(() => {
  'use strict';

  const tg = window.Telegram?.WebApp ?? null;
  const root = document.getElementById('app');
  const toastEl = document.getElementById('toast');

  /* ---------- Matnlar ---------- */
  const fmt = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  // '2026-12-31' -> '31.12.2026'
  const dmy = (ymd) => (ymd ? String(ymd).split('-').reverse().join('.') : '');

  const TEXT = {
    uz: {
      currency: 'so‘m',
      roleBusiness: 'Biznes',
      roleBlogger: 'Bloger',
      nav: 'Bo‘limlar',
      back: 'Orqaga',
      tabBrowse: 'Vazifalar',
      tabMine: 'So‘rovlarim',
      tabMyCampaigns: 'Vazifalarim',
      tabRequests: 'So‘rovlar',
      browseTitle: 'Reklama vazifalari',
      mineTitle: 'Mening so‘rovlarim',
      myCampaignsTitle: 'Reklama vazifalarim',
      requestsTitle: 'So‘rovlar',
      search: 'Qidiruv',
      searchPh: 'Mahsulot, do‘kon yoki shahar',
      categories: 'Toifalar',
      allCats: 'Hammasi',
      platform: 'Platforma',
      allPlatforms: 'Barcha platformalar',
      emptyBrowse: 'Hozircha faol reklama vazifasi yo‘q. Yangilari paydo bo‘lishi bilan shu yerda ko‘rinadi.',
      emptyFiltered: 'Bu filtr bo‘yicha reklama vazifasi topilmadi.',
      slotsLeft: (n) => `${n} ta o‘rin bor`,
      full: 'O‘rinlar to‘lgan',
      value: 'Bepul mahsulot yoki xizmat narxi',
      barterNoMoney: '🤝 Barter: pul berilmaydi',
      barterWorth: (s) => `${s}lik mahsulot yoki xizmat`,
      barterNote: (s) => `Bu vazifada pul to‘lanmaydi. ${s} — biznes sizga bepul beradigan mahsulot yoki xizmatning narxi.`,
      barterConfirm: (s) => `Bu barter: sizga PUL TO‘LANMAYDI. Reklama evaziga ${s}lik mahsulot yoki xizmatni bepul olasiz. Rozimisiz?`,
      valueMoney: 'To‘lov (har bir blogerga)',
      dealBarter: '🤝 Barter',
      dealMoney: '💵 Pul',
      fDeal: 'Vazifa turi',
      fDealBarter: 'Blogerga mahsulot yoki xizmat berasiz',
      fDealMoney: 'Blogerga pul to‘laysiz',
      fContent: 'Video qayerda chiqadi?',
      fContentPost: 'Bloger o‘z sahifasida',
      fContentPostNote: 'Bloger reklamani o‘z sahifasida joylaydi',
      fContentUgc: '🎬 UGC video',
      fContentUgcNote: 'Bloger video tayyorlab beradi, o‘z sahifasiga joylamaydi. Videoni siz o‘z sahifangizda va reklamangizda ishlatasiz',
      ugcTag: '🎬 UGC',
      fUsage: 'Videoni necha oy ishlatasiz',
      usageN: (n) => `${n} oy`,
      fAds: 'Videoni pullik reklamada (target) ham ishlataman',
      ugcNoReq: 'UGC’da obunachi va ko‘rish talabi yo‘q: blogerni videoning sifatiga qarab tanlaysiz.',
      ugcUsage: 'Ishlatish muddati',
      specTitle: 'Video talablari',
      specSeconds: 'Davomiyligi',
      secN: (n) => `${n} soniya`,
      specOrient: 'Format',
      o_vertical: 'Vertikal 9:16',
      o_horizontal: 'Gorizontal 16:9',
      specFace: 'Blogerning yuzi',
      f_any: 'Farqi yo‘q',
      f_yes: 'Ko‘rinadi',
      f_no: 'Ko‘rinmaydi',
      specLang: 'Videoda til',
      l_any: 'Farqi yo‘q',
      l_uz: 'O‘zbekcha',
      l_ru: 'Ruscha',
      specSubs: 'Subtitr kerak',
      specRev: 'Bepul tuzatishlar',
      revN: (n) => (n === 0 ? 'Yo‘q' : `${n} ta`),
      specFaceLine: { any: '', yes: 'yuz ko‘rinadi', no: 'yuzsiz' },
      specLangLine: { any: '', uz: 'o‘zbek tilida', ru: 'rus tilida' },
      specSubsLine: 'subtitr bilan',
      specRevLine: (n) => (n === 0 ? 'tuzatishsiz' : `${n} ta tuzatish`),
      ugcAdsYes: 'Pullik reklamada ham ishlatiladi',
      ugcAdsNo: 'Faqat o‘z sahifasida',
      ugcBoxTitle: '🎬 UGC video: shartlar',
      ugcBoxText: 'Siz videoni tayyorlab biznesga topshirasiz, o‘z sahifangizga joylamaysiz. Biznes uni belgilangan muddat ichida o‘z sahifasida ishlatadi. Muddat tugagach, biznes videoni reklamadan olib tashlaydi. Bepul tuzatishlar soni va video talablari vazifada yozilgan, video shularga mos bo‘lsin. So‘rov yuborib, shu shartlarga rozilik bildirasiz.',
      ugcResultTitle: 'Videoni topshirish',
      ugcResultHint: 'Video tayyor bo‘lgach, pastdagi tugmani bosing va videoni bot chatiga yuboring. Biznes tekshirib, «Bajarildi» deydi yoki tuzatish so‘raydi. Bu video saytdagi keyslarda chiqmaydi.',
      videoUrl: 'Video havolasi',
      videoUrlPh: 'https://drive.google.com/…',
      openVideo: 'Videoni ochish',
      e_videoUrl: 'Havolani to‘liq yozing, masalan https://drive.google.com/…',
      ugcSendVideo: 'Videoni botga yuborish',
      ugcSendAnother: 'Boshqa video yuborish',
      ugcUseLink: 'Havola bilan yuborish (Drive va boshqa)',
      ugcSendLink: 'Havolani yuborish',
      ugcVideoAsked: 'Bot chatiga o‘ting va videoni yuboring.',
      videoInBot: 'Video botga yuborilgan',
      videoGet: 'Videoni botda olish',
      videoGot: 'Video bot chatiga yuborildi.',
      editResultUgc: 'Videoni almashtirish',
      resultDisputedUgc: 'Biznes tuzatish so‘radi. Biznes bilan gaplashib, tuzatgach videoni qayta yuboring.',
      err_bot_chat: 'Bot sizga yoza olmadi. Botni ochib /start yuboring va qayta urinib ko‘ring.',
      err_not_ugc: 'Bu UGC vazifa emas.',
      e_usageMonths: 'Muddatni tanlang',
      err_ugc_ack: 'Ilovani yangilang: bu UGC vazifa. Ilovani yopib qayta oching.',
      moneyNote: 'To‘lov biznes va bloger o‘rtasida bevosita amalga oshadi. Miqyos pulni ushlamaydi va komissiya olmaydi.',
      fTitleMoney: 'Nimani reklama qilamiz',
      fTitleMoneyPh: 'Masalan, Yangi ochilgan kafe',
      fValueMoney: 'Bitta blogerga to‘lov, so‘m',
      fValueMoneyPh: '200 000',
      fDescMoneyPh: 'Reklama shartlari, to‘lov qachon va qanday beriladi',
      format: 'Format',
      requirement: 'Talab',
      deadline: 'Muddat',
      slots: 'Bo‘sh o‘rinlar',
      platforms: 'Platformalar',
      description: 'Tavsif',
      followersMin: (n) => `${fmt(n)}+ obunachi`,
      noRequirement: 'Talab yo‘q',
      viewsMin: (n) => `${fmt(n)}+ o‘rtacha ko‘rish`,
      notFit: 'Talabga mos emas',
      unmetTitle: 'Nega so‘rov yubora olmaysiz',
      unmetFix: 'Nima qilish kerak:',
      // Har bir talab: why — sabab (vazifa talabi va blogerda qancha), fix — so'rov yuborish uchun nima qilish kerak
      unmet_ugc_only: () => ({
        why: 'Siz hozir faqat UGC video uchun qabul qilingansiz. Pullik va barter reklama Instagramda 500 obunachidan ochiladi.',
        fix: 'Obunachingiz 500 dan oshganda botda “Ma’lumotlarni yangilash” orqali ma’lumotlaringizni yangilang.'
      }),
      err_video_style: 'Avval videolaringizni qanday tayyorlashingizni tanlang.',
      videoAskTitle: 'Videolaringizni qanday tayyorlaysiz?',
      videoAskHint: 'Tasvir yoki qahramon AI bilan yaratilsa, «AI yordamida». AI faqat montaj, subtitr yoki ovozni tozalash uchun bo‘lsa, «O‘zim suratga olaman». Biznes javobingizni so‘rovda ko‘radi. Bir marta so‘raladi.',
      err_ugc_only: 'Siz hozir faqat UGC video vazifalariga so‘rov yubora olasiz.',
      unmet_followers: (d) => ({
        why: `Kamida ${fmt(d.min)} obunachi kerak. Profilingizda: ${d.have}.`,
        fix: `Obunachilaringiz ${fmt(d.min)} dan oshganda botda “Ma’lumotlarni yangilash” tugmasi orqali obunachilar sonini yangilang. Shundan keyin so‘rov yubora olasiz.`
      }),
      unmet_views: (d) => ({
        why: `Kamida ${fmt(d.min)} o‘rtacha ko‘rish kerak. Profilingizda: ${d.have}.`,
        fix: `O‘rtacha ko‘rishlaringiz ${fmt(d.min)} dan oshganda botda “Ma’lumotlarni yangilash” tugmasi orqali ko‘rishlarni yangilang. Shundan keyin so‘rov yubora olasiz.`
      }),
      unmet_views_unknown: (d) => ({
        why: `Kamida ${fmt(d.min)} o‘rtacha ko‘rish kerak, profilingizda esa ko‘rishlar kiritilmagan.`,
        fix: 'Botda “Ma’lumotlarni yangilash” tugmasi orqali o‘rtacha ko‘rishlaringizni kiriting.'
      }),
      unmet_region: (d) => ({
        why: `Vazifa faqat ${d.need} auditoriyasi uchun. Sizning auditoriyangiz: ${d.have}.`,
        fix: `Obunachilaringizning asosiy qismi ${d.need.includes(', ') ? 'shu hududlardan birida' : `${d.need} hududida`} bo‘lsa, botda “Ma’lumotlarni yangilash” orqali hududni o‘zgartiring. Aks holda ${d.have} yoki butun O‘zbekiston uchun vazifalarni tanlang.`
      }),
      unmet_region_unknown: (d) => ({
        why: `Vazifa faqat ${d.need} auditoriyasi uchun, profilingizda esa hudud kiritilmagan.`,
        fix: 'Vazifalar ro‘yxatining tepasida auditoriyangiz hududini tanlang.'
      }),
      err_region_mismatch: (d) => `Bu vazifa faqat ${d.region} auditoriyasi uchun.`,
      days: (n) => `${n} kun`,
      slotsOf: (left, total) => `${left} / ${total}`,
      statusPending: 'Kutilmoqda',
      statusAccepted: 'Qabul qilindi',
      statusRejected: 'Rad etildi',
      yourStatus: 'So‘rovingiz holati',
      messageLabel: 'Biznesga xabar',
      optional: 'ixtiyoriy',
      messagePh: 'Nega aynan siz mos kelasiz? Masalan, auditoriyangiz haqida.',
      apply: 'So‘rov yuborish',
      applied: 'So‘rov yuborilgan',
      unavailable: 'So‘rov qabul qilinmaydi',
      applySent: 'So‘rov yuborildi. Javob botga keladi.',
      emptyMine: 'Siz hali so‘rov yubormagansiz. Vazifalar bo‘limidan yoqqanini tanlang.',
      toBrowse: 'Reklama vazifalarini ko‘rish',
      waiting: 'Biznes javobini kutyapmiz. Javob botga keladi.',
      rejectedNote: 'Bu safar rad etildi. Boshqa vazifalarni ko‘ring.',
      contactBusiness: 'Biznes bilan bog‘laning',
      contactBlogger: 'Bloger bilan bog‘laning',
      newCampaign: 'Yangi reklama vazifasi',
      newShort: 'Yangi',
      emptyMyCampaigns: 'Hali reklama vazifasi joylamagansiz. Birinchisini joylang: blogerlar uni ko‘rib, so‘rov yuboradi.',
      active: 'Faol',
      closed: 'Yopiq',
      acceptedOf: (a, s) => `Qabul qilingan: ${a} / ${s}`,
      pendingN: (n) => `${n} ta yangi so‘rov`,
      closeCampaign: 'Yopish',
      viewRequests: 'So‘rovlar',
      closeConfirm: 'Vazifa yopilsa, blogerlar uni ko‘rmaydi va uni qayta ochib bo‘lmaydi. Yopilsinmi?',
      deleteBusiness: 'Biznesni o‘chirish',
      deleteBusinessConfirm: 'Biznesingiz, barcha reklama vazifalaringiz va ularga kelgan so‘rovlar butunlay o‘chiriladi. Keyin qaytadan ro‘yxatdan o‘tasiz. Davom etilsinmi?',
      campaignClosed: 'Vazifa yopildi',
      reopenBlockedNote: 'Yopilgan vazifa qayta ochilmaydi. Yangi vazifa joylang.',
      err_campaign_reopen_blocked: 'Yopilgan vazifani qayta ochib bo‘lmaydi. Yangisini joylang.',
      offerNote: '🤝 Bu mahsulot sotish uchun emas, blogerga taklif. Barterda yozgan mahsulot yoki xizmatingizni bloger bepul oladi, pullik vazifada unga pul to‘laysiz. Evaziga u sizni reklama qiladi.',
      fTitle: 'Blogerga nima berasiz?',
      fTitlePh: 'Masalan, Tabiiy yuz kremi',
      fCategory: 'Toifa',
      choose: 'Tanlang',
      fValue: 'Blogerga beriladigan narsaning qiymati, so‘m',
      fValuePh: '150 000',
      fPlatforms: 'Platformalar',
      fFormat: 'Evaziga qanday reklama xohlaysiz?',
      fFormatPh: 'Masalan, 1 Reels + 2 Stories',
      fMin: 'Kamida obunachi',
      fMinHint: 'Bo‘sh qoldirsangiz — shart yo‘q. Kamroq obunachili blogerlar so‘rov yubora olmaydi',
      fMinViews: 'Kamida o‘rtacha ko‘rish',
      fMinViewsHint: 'Bo‘sh qoldirsangiz — shart yo‘q. Instagram — reels, Telegram — post, YouTube — video ko‘rishlari',
      fNoReq: 'Shart yo‘q',
      fDays: 'Muddat, kun',
      fSlots: 'Blogerlar soni',
      fCity: 'Tuman yoki manzil',
      fCityPh: 'Masalan, Chilonzor tumani',
      fRegion: 'Hudud',
      fRegionHint: 'Bir nechta hududni belgilash mumkin. Mahsulot yetkazib berilsa yoki xizmat onlayn bo‘lsa, “Butun O‘zbekiston”ni tanlang.',
      regionsMore: (n) => `+${n} hudud`,
      e_region: 'Kamida bitta hududni tanlang',
      fDesc: 'Qo‘shimcha shartlar',
      fDescPh: 'Mahsulot, shartlar va yetkazib berish haqida',
      fBrief: 'Blogerga topshiriq',
      fBriefHint: 'Aniq topshiriq bo‘lsa, bloger siz xohlagan reklamani qiladi',
      fShow: 'Videoda nima ko‘rsatilsin?',
      fShowPh: 'Masalan, qadoqni ochish va kremni surtish',
      fSay: 'Nima aytilsin?',
      fSayPh: 'Masalan, narxi, manzil va yetkazib berish borligi',
      fSample: 'Namuna video havolasi',
      briefShow: 'Ko‘rsatilsin',
      briefSay: 'Aytilsin',
      briefSample: 'Namuna',
      fImage: 'Rasm',
      imageAdd: 'Rasm qo‘shish',
      imageHint: 'Rasmli vazifa ko‘proq e’tibor tortadi',
      imageChange: 'Almashtirish',
      imageRemove: 'Olib tashlash',
      imageAfterFail: 'Vazifa joylandi, lekin rasm yuklanmadi. Vazifa sahifasida qayta qo‘shib ko‘ring.',
      publishing: 'Joylanmoqda…',
      publish: 'Vazifani joylash',
      published: 'Reklama vazifasi joylandi. Blogerlar uni hozir ko‘ra oladi.',
      e_title: '3–80 belgi yozing',
      e_category: 'Toifani tanlang',
      e_value: '1 000 so‘mdan 1 mlrd so‘mgacha',
      e_platforms: 'Kamida bitta platformani tanlang',
      e_format: 'Formatni yozing',
      e_minFollowers: '0 dan 10 000 000 gacha',
      e_minViews: '0 dan 100 000 000 gacha',
      e_days: '1 dan 90 gacha',
      e_slots: (n) => `1 dan ${n || 5} gacha`,
      e_city: '40 belgidan oshmasin',
      e_description: 'Topshiriq va shartlar jami 600 belgidan oshmasin',
      filterNew: 'Yangi',
      filterAccepted: 'Qabul qilingan',
      filterAll: 'Hammasi',
      filters: 'Filtr',
      region: 'Hudud',
      allRegions: 'Barcha hududlar',
      regionAll: 'Butun O‘zbekiston',
      sort: 'Saralash',
      sortNew: 'Yangilari',
      sortValue: 'Qimmatroq',
      sortFollowers: 'Ko‘p obunachili',
      fitOnly: 'Faqat menga moslari',
      fitHint: 'Obunachi va ko‘rish talabi, hudud va bo‘sh o‘rin bo‘yicha',
      resetFilters: 'Filtrni tozalash',
      regionAskTitle: 'Auditoriyangiz qaysi hududda?',
      regionAskText: 'Obunachilaringizning asosiy qismi qayerda bo‘lsa, shuni tanlang. Bizneslar o‘z hududidagi auditoriyaga ega blogerlarni qidiradi.',
      audience: 'Auditoriya',
      audienceRegion: 'Auditoriya hududi',
      adPending: 'Moderatsiyada',
      adRejected: 'Rad etilgan',
      adLockedNote: 'Joylangan vazifani o‘zgartirib bo‘lmaydi. Xato bo‘lsa, botga yozing: moderator tuzatib beradi. Yoki vazifani yopib, yangisini joylang.',
      adPendingNote: 'Vazifa moderatsiyada. Jamoamiz tasdiqlagach blogerlar uni ko‘radi va botga xabar keladi.',
      adRejectedNote: 'Vazifa tasdiqlanmadi. Shartlar va rasmni tekshirib, yangi vazifa joylashingiz mumkin.',
      publishedPending: 'Vazifa moderatsiyaga yuborildi. Tasdiqlangach blogerlar ko‘radi.',
      viewsReels: 'Reels (o‘rtacha)',
      viewsPosts: 'Postlar (o‘rtacha)',
      viewsStories: 'Istoriya (o‘rtacha)',
      viewsAccounts: 'Qamrov (30 kun)',
      viewsLegacy: 'Reels va postlar (eski)',
      viewsTelegram: 'Postlar (o‘rtacha)',
      viewsVideo: 'Videolar (o‘rtacha)',
      upTo: (n) => `${n} gacha`,
      stats: 'Statistika',
      statsGeo: 'Hududlar',
      verified: 'Tasdiqlangan',
      videoAi: 'AI video',
      videoBoth: 'Jonli va AI video',
      historyDone: (n) => `Miqyosda ${n} ta ish bajargan`,
      contactHidden: 'Telegram va telefon raqami so‘rovni qabul qilgach ko‘rinadi.',
      close: 'Yopish',
      err_campaign_rejected: 'Rad etilgan vazifani qayta ochib bo‘lmaydi. Yangisini joylang.',
      err_campaign_locked: 'Joylangan vazifani o‘zgartirib bo‘lmaydi. Xato bo‘lsa, botga yozing.',
      regionSaved: 'Hudud saqlandi',
      campaignFilter: 'Vazifa',
      allCampaigns: 'Barcha vazifalar',
      emptyRequestsFiltered: 'Bu filtr bo‘yicha so‘rov yo‘q.',
      emptyRequests: 'Hozircha so‘rov yo‘q. Blogerlar so‘rov yuborsa, shu yerda va botda ko‘rinadi.',
      emptyRequestsNew: 'Yangi so‘rov yo‘q. Ko‘rib chiqilganlari “Hammasi” bo‘limida.',
      accept: 'Qabul qilish',
      reject: 'Rad etish',
      openProfile: 'Profilni ochish',
      rejectConfirm: 'So‘rov rad etilsinmi? Blogerga xabar boradi.',
      acceptedToast: 'Qabul qilindi. Blogerga aloqa ma’lumotlaringiz yuborildi.',
      rejectedToast: 'Rad etildi',
      notTelegramTitle: 'Ilovani Telegramda oching',
      notTelegramText: 'Bu Miqyos botining mini ilovasi. Uni botdagi “Ilovani ochish” tugmasi orqali oching.',
      unregisteredTitle: 'Avval ro‘yxatdan o‘ting',
      unregisteredText: 'Botga /start yozing va bir nechta savolga javob bering. Shundan keyin ilova to‘liq ishlaydi.',
      pendingTitle: 'Profilingiz tekshirilmoqda',
      pendingText: 'Jamoamiz profilingizni ko‘rib chiqmoqda. Tasdiqlangach botga xabar keladi va ilova ochiladi.',
      rejectedTitle: 'Profilingiz tasdiqlanmadi',
      rejectedText: 'Botda ma’lumotlaringizni yangilab, qayta yuborishingiz mumkin.',
      err_moderation_pending: 'Profilingiz hali moderatsiyada.',
      err_moderation_rejected: 'Profilingiz tasdiqlanmagan.',
      toBot: 'Botga qaytish',
      authErrorTitle: 'Kirib bo‘lmadi',
      authErrorText: 'Ilovani yopib, botdan qayta oching.',
      loadErrorTitle: 'Yuklab bo‘lmadi',
      loadErrorText: 'Internet aloqasini tekshirib, qayta urinib ko‘ring.',
      retry: 'Qayta urinish',
      // Xavfsiz hamkorlik: natija
      resultTitle: 'Xavfsiz hamkorlik: natija',
      resultHint: 'Reklamani joylagach, post havolasini yuboring. Biznes tekshirib, «Bajarildi» deb tasdiqlaydi va hamkorlik Miqyos saytidagi keyslarda chiqadi.',
      postUrl: 'Post havolasi',
      postUrlPh: 'https://instagram.com/reel/...',
      resultViews: 'Ko‘rishlar soni',
      resultNote: 'Izoh',
      resultNotePh: 'Masalan: 1 Reels va 2 ta Stories joylandi',
      sendResult: 'Natijani yuborish',
      resendResult: 'Qayta yuborish',
      resultSent: 'Yuborildi. Biznes tekshiradi.',
      resultWaiting: 'Biznes natijani tekshirmoqda',
      resultConfirmed: 'Biznes tasdiqladi. Hamkorlik saytdagi keyslarda.',
      resultConfirmedUgc: 'Biznes videoni tasdiqladi. Rahmat!',
      resultNoneUgc: 'Bloger videoni tayyorlagach, u botga keladi va shu yerda ko‘rinadi.',
      resultCheckUgc: 'Bloger videoni topshirdi. Videoni ko‘rib, tekshiring.',
      disputeResultUgc: 'Tuzatish kerak',
      resultConfirmedBizUgc: 'Siz tasdiqladingiz. Video sizniki, ishlatish muddatiga rioya qiling.',
      resultDisputed: 'Biznes muammo borligini aytdi. Biznes bilan gaplashib, tuzatgach havolani qayta yuboring.',
      editResult: 'Havolani o‘zgartirish',
      openPost: 'Postni ochish',
      viewsN: (n) => `${fmt(n)} ko‘rish`,
      businessReview: 'Biznes fikri',
      resultNone: 'Bloger reklamani joylagach, post havolasi shu yerda va botda chiqadi.',
      resultCheck: 'Bloger reklamani joyladi. Postni tekshiring.',
      rating: 'Baho',
      ratingN: (n) => `${n} yulduz`,
      reviewLabel: 'Fikringiz',
      reviewPh: 'Masalan: video yaxshi chiqdi, 20 ta buyurtma keldi',
      reviewOrNote: 'Fikringiz yoki muammo izohi',
      confirmResult: 'Bajarildi',
      disputeResult: 'Muammo bor',
      complaintOpen: 'Biznes bilan muammo',
      complaintReason: 'Nima bo‘ldi?',
      cr_no_product: 'Mahsulot yoki pul berilmadi',
      cr_no_answer: 'Javob bermayapti',
      cr_extra_demand: 'Vazifada yo‘q narsa so‘radi',
      cr_other: 'Boshqa',
      complaintNote: 'Izoh',
      complaintNotePh: 'Masalan: 3 kundan beri mahsulot jo‘natilmadi',
      complaintSend: 'Shikoyat yuborish',
      complaintCancel: 'Bekor qilish',
      complaintConfirm: 'Shikoyat Miqyos jamoasiga yuborilsinmi? Uni bir marta yuborish mumkin.',
      complaintDone: 'Shikoyatingiz Miqyos jamoasiga yetkazildi.',
      e_complaintReason: 'Sababini tanlang',
      e_complaintNote: 'Nima bo‘lganini qisqa yozing',
      err_complaint_sent: 'Bu so‘rov bo‘yicha shikoyat allaqachon yuborilgan.',
      disputeConfirm: 'Muammo bor deb belgilansinmi? Blogerga va Miqyos jamoasiga xabar boradi.',
      confirmedToast: 'Tasdiqlandi. Keys saytga qo‘shildi.',
      disputedToast: 'Blogerga va jamoaga xabar berildi.',
      resultConfirmedBiz: 'Siz tasdiqladingiz. Keys saytda ko‘rinadi.',
      resultDisputedBiz: 'Muammo bor deb belgiladingiz. Bloger tuzatib qayta yuboradi.',
      addReview: 'Fikr qoldiring: u saytdagi keysda ko‘rinadi.',
      saveReview: 'Fikrni saqlash',
      reviewSaved: 'Fikr saqlandi',
      e_postUrl: 'Havolani to‘liq yozing, masalan https://instagram.com/reel/...',
      e_views: 'Ko‘rishlar sonini raqam bilan yozing',
      err_not_accepted: 'So‘rov hali qabul qilinmagan.',
      err_result_confirmed: 'Natija allaqachon tasdiqlangan.',
      err_result_decided: 'Natija bo‘yicha qaror allaqachon qabul qilingan.',
      err_result_missing: 'Bloger hali natija yubormagan.',
      err_network: 'Internet aloqasini tekshirib, qayta urinib ko‘ring.',
      err_server: 'Serverda xatolik. Birozdan keyin qayta urinib ko‘ring.',
      err_unauthorized: 'Sessiya eskirgan. Ilovani yopib, qayta oching.',
      err_not_registered: 'Avval botda ro‘yxatdan o‘ting.',
      err_forbidden: 'Bu amal siz uchun emas.',
      err_not_found: 'Topilmadi. Ehtimol, yopilgan.',
      err_invalid: 'Ma’lumotlarni tekshiring.',
      err_campaign_closed: 'Vazifa yopilgan.',
      err_campaign_full: 'O‘rinlar to‘lgan.',
      err_already_applied: 'Bu vazifaga allaqachon so‘rov yuborgansiz.',
      err_already_decided: 'Bu so‘rov bo‘yicha qaror allaqachon qabul qilingan.',
      err_followers_low: (d) => `Bu vazifa uchun kamida ${fmt(d.min)} obunachi kerak.`,
      err_views_low: (d) => `Bu vazifa uchun kamida ${fmt(d.min)} o‘rtacha ko‘rish kerak.`,
      err_views_unknown: (d) => `Bu vazifa uchun kamida ${fmt(d.min)} o‘rtacha ko‘rish kerak. Avval profilingizga ko‘rishlarni kiriting.`,
      err_too_many_campaigns: (d) => `Bir vaqtda ${d.limit} tadan ortiq faol vazifa bo‘lmaydi. Eskisini yoping.`,
      err_access_expired: (d) => `${d.plan === 'trial' ? 'Bepul davr tugagan.' : 'Ta’rifingiz muddati tugagan.'} Vazifa joylash uchun pullik ta’rif ulang: ${d.contact || '@Miqyos_menejer'}`,
      err_slots_limit: (d) => `Ta’rifingizda bitta vazifada ${d.limit} tagacha bloger bo‘ladi.`,
      err_trial_ads_used: (d) => `Ta’rifingizdagi ${d.limit || 2} ta vazifa ishlatildi. Yana vazifa joylash uchun ta’rif ulang: ${d.contact || '@Miqyos_menejer'}`,
      accessTrial: (a) => `🎁 Bepul davr: ${a.daysLeft} kun qoldi · vazifalar ${a.adsUsed}/${a.adsLimit}`,
      accessPaid: (a) => `✅ Ta’rif: ${dmy(a.from)} – ${dmy(a.until)} (${a.daysLeft} kun qoldi)${a.adsLimit ? ` · vazifalar ${a.adsUsed}/${a.adsLimit}` : ''}`,
      accessExpired: (a) => `🔒 ${a.plan === 'trial' ? 'Bepul davr' : 'Ta’rif'} muddati tugagan. Davom ettirish uchun: @Miqyos_menejer`,
      accessTrialFull: '🔒 Ta’rifingizdagi vazifalar ishlatildi. Yana joylash uchun: @Miqyos_menejer',
      priceList: 'Ta’riflar: 1 ta vazifa — 49 000 so‘m · 1 oy — 199 000 so‘m · hammasini biz qilamiz — 480 000 so‘m',
      pricePromo: '🎁 Birinchi 30 ta biznesga aksiya: oyiga 99 000 so‘m (3 oygacha), 15-dekabrgacha to‘laganlar uchun.',
      err_image_invalid: 'Bu fayl rasm emas yoki buzilgan. JPG yoki PNG rasm tanlang.',
      err_image_too_large: (d) => `Rasm ${d.limitMb || 5} MB dan katta bo‘lmasin.`,
      err_image_failed: 'Rasmni yuklab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.',
      err_image_read: 'Bu rasmni ochib bo‘lmadi. Boshqa rasm tanlang.',
      err_image_shape: 'Rasm juda uzun yoki juda tor. Boshqa rasm tanlang.'
    },
    ru: {
      currency: 'сум',
      roleBusiness: 'Бизнес',
      roleBlogger: 'Блогер',
      nav: 'Разделы',
      back: 'Назад',
      tabBrowse: 'Задания',
      tabMine: 'Мои отклики',
      tabMyCampaigns: 'Мои задания',
      tabRequests: 'Отклики',
      browseTitle: 'Рекламные задания',
      mineTitle: 'Мои отклики',
      myCampaignsTitle: 'Мои задания',
      requestsTitle: 'Отклики',
      search: 'Поиск',
      searchPh: 'Товар, магазин или город',
      categories: 'Категории',
      allCats: 'Все',
      platform: 'Платформа',
      allPlatforms: 'Все платформы',
      emptyBrowse: 'Пока нет активных заданий. Новые появятся здесь.',
      emptyFiltered: 'По этим фильтрам заданий нет.',
      slotsLeft: (n) => `Осталось мест: ${n}`,
      full: 'Мест нет',
      value: 'Цена бесплатного товара или услуги',
      barterNoMoney: '🤝 Бартер: без денег',
      barterWorth: (s) => `товар или услуга на ${s}`,
      barterNote: (s) => `За это задание деньги не платят. ${s} — цена товара или услуги, которые бизнес даст вам бесплатно.`,
      barterConfirm: (s) => `Это бартер: ДЕНЬГИ НЕ ПЛАТЯТ. За рекламу вы бесплатно получите товар или услугу на ${s}. Согласны?`,
      valueMoney: 'Оплата (каждому блогеру)',
      dealBarter: '🤝 Бартер',
      dealMoney: '💵 Деньги',
      fDeal: 'Тип задания',
      fDealBarter: 'Вы даёте блогеру товар или услугу',
      fDealMoney: 'Вы платите блогеру деньгами',
      fContent: 'Где выйдет видео?',
      fContentPost: 'У блогера',
      fContentPostNote: 'Блогер публикует рекламу у себя на странице',
      fContentUgc: '🎬 UGC-видео',
      fContentUgcNote: 'Блогер снимает видео и передаёт вам, у себя не публикует. Видео вы используете на своей странице и в своей рекламе',
      ugcTag: '🎬 UGC',
      fUsage: 'Сколько месяцев используете видео',
      usageN: (n) => `${n} мес.`,
      fAds: 'Буду использовать видео и в платной рекламе (таргет)',
      ugcNoReq: 'В UGC нет требований по подписчикам и просмотрам: блогера вы выбираете по качеству видео.',
      ugcUsage: 'Срок использования',
      specTitle: 'Требования к видео',
      specSeconds: 'Длительность',
      secN: (n) => `${n} сек`,
      specOrient: 'Формат',
      o_vertical: 'Вертикально 9:16',
      o_horizontal: 'Горизонтально 16:9',
      specFace: 'Лицо блогера',
      f_any: 'Не важно',
      f_yes: 'В кадре',
      f_no: 'Без лица',
      specLang: 'Язык в видео',
      l_any: 'Не важно',
      l_uz: 'Узбекский',
      l_ru: 'Русский',
      specSubs: 'Нужны субтитры',
      specRev: 'Бесплатные правки',
      revN: (n) => (n === 0 ? 'Нет' : `${n}`),
      specFaceLine: { any: '', yes: 'лицо в кадре', no: 'без лица' },
      specLangLine: { any: '', uz: 'на узбекском', ru: 'на русском' },
      specSubsLine: 'с субтитрами',
      specRevLine: (n) => (n === 0 ? 'без правок' : `правок: ${n}`),
      ugcAdsYes: 'Можно и в платной рекламе',
      ugcAdsNo: 'Только на своей странице',
      ugcBoxTitle: '🎬 UGC-видео: условия',
      ugcBoxText: 'Вы снимаете видео и передаёте его бизнесу, у себя не публикуете. Бизнес использует его на своей странице в указанный срок. По окончании срока бизнес снимает видео с рекламы. Число бесплатных правок и требования к видео указаны в задании, видео должно им соответствовать. Отправляя отклик, вы соглашаетесь с этими условиями.',
      ugcResultTitle: 'Передача видео',
      ugcResultHint: 'Когда видео готово, нажмите кнопку ниже и пришлите видео в чат бота. Бизнес проверит и подтвердит «Выполнено» или попросит правки. Это видео не появится в кейсах на сайте.',
      videoUrl: 'Ссылка на видео',
      videoUrlPh: 'https://drive.google.com/…',
      openVideo: 'Открыть видео',
      e_videoUrl: 'Укажите полную ссылку, например https://drive.google.com/…',
      ugcSendVideo: 'Отправить видео в бот',
      ugcSendAnother: 'Отправить другое видео',
      ugcUseLink: 'Отправить ссылкой (Drive и др.)',
      ugcSendLink: 'Отправить ссылку',
      ugcVideoAsked: 'Перейдите в чат бота и пришлите видео.',
      videoInBot: 'Видео отправлено в бот',
      videoGet: 'Получить видео в боте',
      videoGot: 'Видео отправлено в чат бота.',
      editResultUgc: 'Заменить видео',
      resultDisputedUgc: 'Бизнес попросил правки. Свяжитесь с бизнесом и после исправления отправьте видео снова.',
      err_bot_chat: 'Бот не смог вам написать. Откройте бот, отправьте /start и попробуйте снова.',
      err_not_ugc: 'Это не UGC-задание.',
      e_usageMonths: 'Выберите срок',
      err_ugc_ack: 'Обновите приложение: это UGC-задание. Закройте и откройте приложение заново.',
      moneyNote: 'Оплата проходит напрямую между бизнесом и блогером. Miqyos деньги не удерживает и комиссию не берёт.',
      fTitleMoney: 'Что рекламируем',
      fTitleMoneyPh: 'Например, новое кафе',
      fValueMoney: 'Оплата одному блогеру, сум',
      fValueMoneyPh: '200 000',
      fDescMoneyPh: 'Условия рекламы, когда и как будет оплата',
      format: 'Формат',
      requirement: 'Требование',
      deadline: 'Срок',
      slots: 'Свободные места',
      platforms: 'Платформы',
      description: 'Описание',
      followersMin: (n) => `от ${fmt(n)} подписчиков`,
      noRequirement: 'Без требований',
      viewsMin: (n) => `от ${fmt(n)} просмотров в среднем`,
      notFit: 'Не подходит по требованиям',
      unmetTitle: 'Почему нельзя откликнуться',
      unmetFix: 'Что сделать:',
      unmet_ugc_only: () => ({
        why: 'Сейчас вы приняты только для UGC-видео. Платная и бартерная реклама открывается от 500 подписчиков в Instagram.',
        fix: 'Когда наберёте 500 подписчиков, обновите данные в боте через «Обновить данные».'
      }),
      err_video_style: 'Сначала выберите, как вы создаёте видео.',
      videoAskTitle: 'Как вы создаёте видео?',
      videoAskHint: 'Если видеоряд или герой созданы с помощью AI, выберите «С помощью AI». Если AI нужен только для монтажа, субтитров или очистки звука, это «Снимаю вживую». Бизнес увидит ответ в отклике. Спросим один раз.',
      err_ugc_only: 'Сейчас вы можете откликаться только на задания UGC-видео.',
      unmet_followers: (d) => ({
        why: `Нужно от ${fmt(d.min)} подписчиков. В вашем профиле: ${d.have}.`,
        fix: `Когда подписчиков станет больше ${fmt(d.min)}, обновите их число в боте кнопкой «Обновить данные». После этого сможете откликнуться.`
      }),
      unmet_views: (d) => ({
        why: `Нужно от ${fmt(d.min)} просмотров в среднем. В вашем профиле: ${d.have}.`,
        fix: `Когда средние просмотры станут больше ${fmt(d.min)}, обновите их в боте кнопкой «Обновить данные». После этого сможете откликнуться.`
      }),
      unmet_views_unknown: (d) => ({
        why: `Нужно от ${fmt(d.min)} просмотров в среднем, а в вашем профиле просмотры не указаны.`,
        fix: 'Укажите средние просмотры в боте кнопкой «Обновить данные».'
      }),
      unmet_region: (d) => ({
        why: `Задание только для аудитории: ${d.need}. Ваша аудитория: ${d.have}.`,
        fix: `Если большая часть ваших подписчиков — ${d.need.includes(', ') ? 'в одном из этих регионов' : d.need}, измените регион в боте кнопкой «Обновить данные». Иначе выбирайте задания для региона ${d.have} или всего Узбекистана.`
      }),
      unmet_region_unknown: (d) => ({
        why: `Задание только для аудитории: ${d.need}, а в вашем профиле регион не указан.`,
        fix: 'Выберите регион аудитории вверху списка заданий.'
      }),
      err_region_mismatch: (d) => `Это задание только для аудитории: ${d.region}.`,
      days: (n) => {
        const m10 = n % 10;
        const m100 = n % 100;
        const word = m10 === 1 && m100 !== 11 ? 'день' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'дня' : 'дней';
        return `${n} ${word}`;
      },
      slotsOf: (left, total) => `${left} / ${total}`,
      statusPending: 'На рассмотрении',
      statusAccepted: 'Принят',
      statusRejected: 'Отклонён',
      yourStatus: 'Статус отклика',
      messageLabel: 'Сообщение бизнесу',
      optional: 'необязательно',
      messagePh: 'Почему вы подходите? Например, расскажите об аудитории.',
      apply: 'Откликнуться',
      applied: 'Отклик отправлен',
      unavailable: 'Отклики не принимаются',
      applySent: 'Отклик отправлен. Ответ придёт в бот.',
      emptyMine: 'Вы ещё не отправляли отклики. Выберите задание в разделе «Задания».',
      toBrowse: 'Смотреть задания',
      waiting: 'Ждём ответа бизнеса. Ответ придёт в бот.',
      rejectedNote: 'В этот раз отклонено. Посмотрите другие задания.',
      contactBusiness: 'Свяжитесь с бизнесом',
      contactBlogger: 'Свяжитесь с блогером',
      newCampaign: 'Новое задание',
      newShort: 'Создать',
      emptyMyCampaigns: 'У вас ещё нет заданий. Разместите первое: блогеры увидят его и откликнутся.',
      active: 'Активно',
      closed: 'Закрыто',
      acceptedOf: (a, s) => `Принято: ${a} / ${s}`,
      pendingN: (n) => `Новых откликов: ${n}`,
      closeCampaign: 'Закрыть',
      viewRequests: 'Отклики',
      closeConfirm: 'Закрытое задание блогеры не увидят, и открыть его снова будет нельзя. Закрыть?',
      deleteBusiness: 'Удалить бизнес',
      deleteBusinessConfirm: 'Бизнес, все ваши задания и отклики на них будут удалены безвозвратно. Затем вы зарегистрируетесь заново. Продолжить?',
      campaignClosed: 'Задание закрыто',
      reopenBlockedNote: 'Закрытое задание снова не открывается. Разместите новое.',
      err_campaign_reopen_blocked: 'Закрытое задание нельзя открыть снова. Разместите новое.',
      offerNote: '🤝 Это не продажа товара, а предложение блогеру. В бартере блогер получает указанный товар или услугу бесплатно, в платном задании вы платите ему деньгами. Взамен он рекламирует вас.',
      fTitle: 'Что вы даёте блогеру?',
      fTitlePh: 'Например, натуральный крем для лица',
      fCategory: 'Категория',
      choose: 'Выберите',
      fValue: 'Стоимость того, что получит блогер, сум',
      fValuePh: '150 000',
      fPlatforms: 'Платформы',
      fFormat: 'Какую рекламу хотите взамен?',
      fFormatPh: 'Например, 1 Reels + 2 Stories',
      fMin: 'Минимум подписчиков',
      fMinHint: 'Оставьте пустым — без требований. Блогеры с меньшим числом подписчиков не смогут откликнуться',
      fMinViews: 'Минимум средних просмотров',
      fMinViewsHint: 'Оставьте пустым — без требований. Instagram — reels, Telegram — посты, YouTube — видео',
      fNoReq: 'Без требований',
      fDays: 'Срок, дней',
      fSlots: 'Число блогеров',
      fCity: 'Район или адрес',
      fCityPh: 'Например, Чиланзарский район',
      fRegion: 'Регион',
      fRegionHint: 'Можно выбрать несколько регионов. Если есть доставка или услуга онлайн, выберите «Весь Узбекистан».',
      regionsMore: (n) => `и ещё ${n}`,
      e_region: 'Выберите хотя бы один регион',
      fDesc: 'Дополнительные условия',
      fDescPh: 'О товаре, условиях и доставке',
      fBrief: 'Что сделать блогеру',
      fBriefHint: 'С чёткой инструкцией блогер сделает именно ту рекламу, которую вы хотите',
      fShow: 'Что показать в видео?',
      fShowPh: 'Например, распаковку и нанесение крема',
      fSay: 'Что сказать?',
      fSayPh: 'Например, цену, адрес и что есть доставка',
      fSample: 'Ссылка на видео-пример',
      briefShow: 'Показать',
      briefSay: 'Сказать',
      briefSample: 'Пример',
      fImage: 'Фото',
      imageAdd: 'Добавить фото',
      imageHint: 'Задания с фото привлекают больше внимания',
      imageChange: 'Заменить',
      imageRemove: 'Удалить',
      imageAfterFail: 'Задание размещено, но фото не загрузилось. Добавьте его снова на странице задания.',
      publishing: 'Размещаем…',
      publish: 'Разместить задание',
      published: 'Задание размещено. Блогеры уже видят его.',
      e_title: 'От 3 до 80 символов',
      e_category: 'Выберите категорию',
      e_value: 'От 1 000 сум до 1 млрд сум',
      e_platforms: 'Выберите хотя бы одну платформу',
      e_format: 'Укажите формат',
      e_minFollowers: 'От 0 до 10 000 000',
      e_minViews: 'От 0 до 100 000 000',
      e_days: 'От 1 до 90',
      e_slots: (n) => `От 1 до ${n || 5}`,
      e_city: 'Не больше 40 символов',
      e_description: 'Задание и условия вместе — не больше 600 символов',
      filterNew: 'Новые',
      filterAccepted: 'Принятые',
      filterAll: 'Все',
      filters: 'Фильтр',
      region: 'Регион',
      allRegions: 'Все регионы',
      regionAll: 'Весь Узбекистан',
      sort: 'Сортировка',
      sortNew: 'Сначала новые',
      sortValue: 'Дороже',
      sortFollowers: 'Больше подписчиков',
      fitOnly: 'Только подходящие мне',
      fitHint: 'По подписчикам, просмотрам, региону и свободным местам',
      resetFilters: 'Сбросить фильтры',
      regionAskTitle: 'Где ваша аудитория?',
      regionAskText: 'Выберите регион, где большая часть ваших подписчиков. Бизнес ищет блогеров с аудиторией в своём регионе.',
      audience: 'Аудитория',
      audienceRegion: 'Регион аудитории',
      adPending: 'На модерации',
      adRejected: 'Отклонено',
      adLockedNote: 'Опубликованное задание нельзя изменить. Если есть ошибка, напишите в бот: модератор исправит. Или закройте задание и разместите новое.',
      adPendingNote: 'Задание на модерации. После одобрения блогеры увидят его, а бот пришлёт сообщение.',
      adRejectedNote: 'Задание не одобрено. Проверьте условия и фото и разместите новое.',
      publishedPending: 'Задание отправлено на модерацию. После одобрения его увидят блогеры.',
      viewsReels: 'Reels (в среднем)',
      viewsPosts: 'Посты (в среднем)',
      viewsStories: 'Сторис (в среднем)',
      viewsAccounts: 'Охват за 30 дней',
      viewsLegacy: 'Reels и посты (старое)',
      viewsTelegram: 'Посты (в среднем)',
      viewsVideo: 'Видео (в среднем)',
      upTo: (n) => `до ${n}`,
      stats: 'Статистика',
      statsGeo: 'Города',
      verified: 'Подтверждён',
      videoAi: 'AI-видео',
      videoBoth: 'Живое и AI-видео',
      historyDone: (n) => `Выполнено работ в Miqyos: ${n}`,
      contactHidden: 'Telegram и телефон будут видны после того, как вы примете отклик.',
      close: 'Закрыть',
      err_campaign_rejected: 'Отклонённое задание нельзя открыть снова. Разместите новое.',
      err_campaign_locked: 'Опубликованное задание нельзя изменить. Если есть ошибка, напишите в бот.',
      regionSaved: 'Регион сохранён',
      campaignFilter: 'Задание',
      allCampaigns: 'Все задания',
      emptyRequestsFiltered: 'По этому фильтру откликов нет.',
      emptyRequests: 'Пока откликов нет. Когда блогеры откликнутся, они появятся здесь и в боте.',
      emptyRequestsNew: 'Новых откликов нет. Просмотренные — во вкладке «Все».',
      accept: 'Принять',
      reject: 'Отклонить',
      openProfile: 'Открыть профиль',
      rejectConfirm: 'Отклонить отклик? Блогер получит уведомление.',
      acceptedToast: 'Принято. Блогеру отправлены ваши контакты.',
      rejectedToast: 'Отклонено',
      notTelegramTitle: 'Откройте приложение в Telegram',
      notTelegramText: 'Это мини-приложение бота Miqyos. Откройте его кнопкой «Открыть приложение» в боте.',
      unregisteredTitle: 'Сначала пройдите регистрацию',
      unregisteredText: 'Напишите боту /start и ответьте на несколько вопросов. После этого приложение заработает полностью.',
      pendingTitle: 'Профиль на проверке',
      pendingText: 'Наша команда проверяет ваш профиль. Когда его одобрят, бот пришлёт сообщение и приложение откроется.',
      rejectedTitle: 'Профиль не одобрен',
      rejectedText: 'Обновите данные в боте и отправьте профиль повторно.',
      err_moderation_pending: 'Ваш профиль ещё на модерации.',
      err_moderation_rejected: 'Ваш профиль не одобрен.',
      toBot: 'Вернуться в бот',
      authErrorTitle: 'Не удалось войти',
      authErrorText: 'Закройте приложение и откройте его снова из бота.',
      loadErrorTitle: 'Не удалось загрузить',
      loadErrorText: 'Проверьте интернет и попробуйте ещё раз.',
      retry: 'Повторить',
      // Безопасная сделка: результат
      resultTitle: 'Безопасная сделка: результат',
      resultHint: 'После публикации рекламы отправьте ссылку на пост. Бизнес проверит и подтвердит «Выполнено», и сотрудничество появится в кейсах на сайте Miqyos.',
      postUrl: 'Ссылка на пост',
      postUrlPh: 'https://instagram.com/reel/...',
      resultViews: 'Просмотры',
      resultNote: 'Комментарий',
      resultNotePh: 'Например: опубликованы 1 Reels и 2 Stories',
      sendResult: 'Отправить результат',
      resendResult: 'Отправить снова',
      resultSent: 'Отправлено. Бизнес проверит.',
      resultWaiting: 'Бизнес проверяет результат',
      resultConfirmed: 'Бизнес подтвердил. Сотрудничество в кейсах на сайте.',
      resultConfirmedUgc: 'Бизнес подтвердил видео. Спасибо!',
      resultNoneUgc: 'Когда блогер подготовит видео, оно придёт в бот и появится здесь.',
      resultCheckUgc: 'Блогер передал видео. Посмотрите и проверьте.',
      disputeResultUgc: 'Нужны правки',
      resultConfirmedBizUgc: 'Вы подтвердили. Видео ваше, соблюдайте срок использования.',
      resultDisputed: 'Бизнес сообщил о проблеме. Свяжитесь с бизнесом и после исправления отправьте ссылку снова.',
      editResult: 'Изменить ссылку',
      openPost: 'Открыть пост',
      viewsN: (n) => `${fmt(n)} просмотров`,
      businessReview: 'Отзыв бизнеса',
      resultNone: 'Когда блогер опубликует рекламу, ссылка на пост появится здесь и в боте.',
      resultCheck: 'Блогер опубликовал рекламу. Проверьте пост.',
      rating: 'Оценка',
      ratingN: (n) => `${n} из 5`,
      reviewLabel: 'Ваш отзыв',
      reviewPh: 'Например: видео получилось отличным, пришло 20 заказов',
      reviewOrNote: 'Отзыв или описание проблемы',
      confirmResult: 'Выполнено',
      disputeResult: 'Есть проблема',
      complaintOpen: 'Проблема с бизнесом',
      complaintReason: 'Что случилось?',
      cr_no_product: 'Не передали товар или оплату',
      cr_no_answer: 'Не отвечает',
      cr_extra_demand: 'Просит то, чего нет в задании',
      cr_other: 'Другое',
      complaintNote: 'Комментарий',
      complaintNotePh: 'Например: товар не отправляют уже 3 дня',
      complaintSend: 'Отправить жалобу',
      complaintCancel: 'Отмена',
      complaintConfirm: 'Отправить жалобу команде Miqyos? Это можно сделать один раз.',
      complaintDone: 'Ваша жалоба передана команде Miqyos.',
      e_complaintReason: 'Выберите причину',
      e_complaintNote: 'Кратко напишите, что случилось',
      err_complaint_sent: 'Жалоба по этому отклику уже отправлена.',
      disputeConfirm: 'Отметить проблему? Блогер и команда Miqyos получат уведомление.',
      confirmedToast: 'Подтверждено. Кейс добавлен на сайт.',
      disputedToast: 'Блогер и команда уведомлены.',
      resultConfirmedBiz: 'Вы подтвердили. Кейс виден на сайте.',
      resultDisputedBiz: 'Вы отметили проблему. Блогер исправит и отправит снова.',
      addReview: 'Оставьте отзыв: он появится в кейсе на сайте.',
      saveReview: 'Сохранить отзыв',
      reviewSaved: 'Отзыв сохранён',
      e_postUrl: 'Укажите полную ссылку, например https://instagram.com/reel/...',
      e_views: 'Укажите просмотры числом',
      err_not_accepted: 'Отклик ещё не принят.',
      err_result_confirmed: 'Результат уже подтверждён.',
      err_result_decided: 'Решение по результату уже принято.',
      err_result_missing: 'Блогер ещё не отправил результат.',
      err_network: 'Проверьте интернет и попробуйте ещё раз.',
      err_server: 'Ошибка сервера. Попробуйте чуть позже.',
      err_unauthorized: 'Сессия устарела. Закройте и снова откройте приложение.',
      err_not_registered: 'Сначала пройдите регистрацию в боте.',
      err_forbidden: 'Это действие вам недоступно.',
      err_not_found: 'Не найдено. Возможно, задание закрыто.',
      err_invalid: 'Проверьте данные.',
      err_campaign_closed: 'Задание закрыто.',
      err_campaign_full: 'Мест не осталось.',
      err_already_applied: 'Вы уже откликнулись на это задание.',
      err_already_decided: 'По этому отклику решение уже принято.',
      err_followers_low: (d) => `Для этого задания нужно от ${fmt(d.min)} подписчиков.`,
      err_views_low: (d) => `Для этого задания нужно от ${fmt(d.min)} просмотров в среднем.`,
      err_views_unknown: (d) => `Для этого задания нужно от ${fmt(d.min)} просмотров в среднем. Сначала укажите просмотры в профиле.`,
      err_too_many_campaigns: (d) => `Одновременно можно держать не больше ${d.limit} активных заданий. Закройте старое.`,
      err_access_expired: (d) => `${d.plan === 'trial' ? 'Бесплатный период закончился.' : 'Срок вашего тарифа закончился.'} Чтобы размещать задания, подключите платный тариф: ${d.contact || '@Miqyos_menejer'}`,
      err_slots_limit: (d) => `На вашем тарифе в одном задании до ${d.limit} блогеров.`,
      err_trial_ads_used: (d) => `Все задания вашего тарифа использованы (${d.limit || 2}). Чтобы размещать ещё, подключите тариф: ${d.contact || '@Miqyos_menejer'}`,
      accessTrial: (a) => `🎁 Бесплатный период: осталось ${a.daysLeft} дн. · задания ${a.adsUsed}/${a.adsLimit}`,
      accessPaid: (a) => `✅ Тариф: ${dmy(a.from)} – ${dmy(a.until)} (осталось ${a.daysLeft} дн.)${a.adsLimit ? ` · задания ${a.adsUsed}/${a.adsLimit}` : ''}`,
      accessExpired: (a) => `🔒 Срок ${a.plan === 'trial' ? 'бесплатного периода' : 'тарифа'} закончился. Чтобы продолжить: @Miqyos_menejer`,
      accessTrialFull: '🔒 Задания вашего тарифа использованы. Чтобы разместить ещё: @Miqyos_menejer',
      priceList: 'Тарифы: 1 задание — 49 000 сум · 1 месяц — 199 000 сум · всё сделаем мы — 480 000 сум',
      pricePromo: '🎁 Акция для первых 30 бизнесов: 99 000 сум в месяц (до 3 месяцев), при оплате до 15 декабря.',
      err_image_invalid: 'Файл не похож на изображение. Выберите фото JPG или PNG.',
      err_image_too_large: (d) => `Фото должно быть не больше ${d.limitMb || 5} МБ.`,
      err_image_failed: 'Не удалось загрузить фото. Попробуйте чуть позже.',
      err_image_read: 'Не удалось открыть это фото. Выберите другое.',
      err_image_shape: 'Фото слишком вытянутое. Выберите другое.'
    }
  };

  /* ---------- Holat ---------- */
  const state = {
    lang: 'uz',
    user: null,
    meta: null,
    role: null,
    tab: null,
    view: null, // null | { name: 'detail', id } | { name: 'new' }
    filters: { category: '', platform: '', q: '', region: '', sort: 'new', fit: false },
    filtersOpen: false,
    data: { campaigns: null, mine: null, myCampaigns: null, requests: null },
    detail: null,
    form: null,
    errors: {},
    // Biznes: so'rovlar filtri (status: pending | accepted | all, campaign: vazifa id yoki 0)
    req: { status: 'pending', campaign: 0, region: '', sort: 'new' },
    scroll: {},
    // Xavfsiz hamkorlik: bloger havolani o'zgartiryapti (so'rov id → true), biznes tanlagan baho (so'rov id → 1..5)
    resultEdit: {},
    // UGC: "Havola bilan yuborish" ochilgan so'rovlar
    resultLink: {},
    complaintForm: {},
    rating: {},
    busy: false
  };

  /* ---------- Yordamchilar ---------- */
  function t(key, ...args) {
    const dict = TEXT[state.lang] || TEXT.uz;
    const value = key in dict ? dict[key] : TEXT.uz[key];
    if (typeof value === 'function') return value(...args);
    return value ?? key;
  }

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const money = (n) => `${fmt(n)} ${t('currency')}`;
  const catName = (id) => state.meta?.categories.find((c) => c.id === id)?.[state.lang] ?? id ?? '';
  // Vazifada bir nechta hudud bo'lishi mumkin ("andijan,namangan"). max — ko'pi bilan nechta nom ko'rsatiladi (kartochkada)
  const splitRegions = (v) => String(v || '').split(',').filter(Boolean);
  const regionName = (v, max = Infinity) => {
    if (v === 'all') return t('regionAll');
    const names = splitRegions(v)
      .map((id) => state.meta?.regions?.find((r) => r.id === id)?.[state.lang])
      .filter(Boolean);
    return names.length > max
      ? `${names.slice(0, max).join(', ')} ${t('regionsMore', names.length - max)}`
      : names.join(', ');
  };
  const regionOptions = (selected) =>
    (state.meta?.regions || [])
      .map((r) => `<option value="${esc(r.id)}" ${selected === r.id ? 'selected' : ''}>${esc(r[state.lang])}</option>`)
      .join('');
  // Bloger yo'nalishi; eski profillarda biznes toifasi bo'lishi mumkin
  const nicheName = (id) => state.meta?.niches?.find((n) => n.id === id)?.[state.lang] ?? catName(id);
  const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

  // Vazifa holati egasi uchun: moderatsiyada / rad etilgan / faol / yopiq
  function adStatusPill(c) {
    if (c.moderation === 'pending') return `<span class="pill pill-pending">${esc(t('adPending'))}</span>`;
    if (c.moderation === 'rejected') return `<span class="pill pill-rejected">${esc(t('adRejected'))}</span>`;
    return `<span class="pill pill-${c.status}">${esc(t(c.status))}</span>`;
  }

  // O'rtacha ko'rishlar: "500 gacha", "1 000 – 3 000", "50 000+"
  function reachText(id) {
    const m = /^(\d+)(?:-(\d+)|\+)$/.exec(String(id || ''));
    if (!m) return '';
    const min = Number(m[1]);
    const max = m[2] ? Number(m[2]) : null;
    if (!min && max) return t('upTo', fmt(max));
    return max ? `${fmt(min)} – ${fmt(max)}` : `${fmt(min)}+`;
  }

  // Blogerning ko'rishlari va qamrovi: Instagram — reels, postlar, istoriya, qamrov (30 kun);
  // boshqa platformalar — bitta o'rtacha ko'rishlar. Eski "Reels va postlar" yangilari bo'lmasa ko'rinadi.
  function viewsHTML(b) {
    const item = (key, id) => (id ? `<span>${esc(t(key))}: ${esc(reachText(id))}</span>` : '');
    if (b.platform !== 'Instagram') return item(b.platform === 'Telegram' ? 'viewsTelegram' : 'viewsVideo', b.reach);
    return [
      item('viewsReels', b.reelsViews),
      item('viewsPosts', b.postsViews),
      item('viewsStories', b.reach),
      item('viewsAccounts', b.accountsReached),
      b.reelsViews || b.postsViews ? '' : item('viewsLegacy', b.reelsReach)
    ].join('');
  }

  function followersLabel(id) {
    const f = state.meta?.followers.find((x) => x.id === id);
    if (!f) return id || '';
    return f.max ? `${fmt(f.min)} – ${fmt(f.max)}` : `${fmt(f.min)}+`;
  }

  function date(ts) {
    const d = new Date(ts * 1000);
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  }

  const supports = (version) => Boolean(tg?.isVersionAtLeast?.(version));

  function haptic(type) {
    try {
      tg?.HapticFeedback?.notificationOccurred(type);
    } catch {
      /* eski versiyalarda yo'q */
    }
  }

  let toastTimer;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3200);
  }

  function confirmAction(message) {
    return new Promise((resolve) => {
      if (supports('6.2') && tg.showConfirm) {
        try {
          tg.showConfirm(message, (ok) => resolve(Boolean(ok)));
          return;
        } catch {
          /* pastdagi oddiy oynaga o'tamiz */
        }
      }
      resolve(window.confirm(message));
    });
  }

  function openLink(url) {
    if (!url) return;
    if (/^https:\/\/t\.me\//.test(url) && tg?.openTelegramLink) tg.openTelegramLink(url);
    else if (tg?.openLink) tg.openLink(url);
    else window.open(url, '_blank', 'noopener');
  }

  // body — JSON qilib yuboriladi, blob — xom fayl (rasm)
  async function api(path, { method = 'GET', body, blob } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: {
          'x-telegram-init-data': tg?.initData || '',
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(blob ? { 'content-type': blob.type || 'application/octet-stream' } : {})
        },
        body: blob || (body ? JSON.stringify(body) : undefined)
      });
    } catch {
      throw Object.assign(new Error('network'), { code: 'network', data: {} });
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* bo'sh javob */
    }
    if (!res.ok) {
      const code = data?.error || (res.status >= 500 ? 'server' : 'invalid');
      throw Object.assign(new Error(code), { code, data: data || {} });
    }
    return data;
  }

  const errorText = (e) => {
    const key = `err_${e.code}`;
    const dict = TEXT[state.lang] || TEXT.uz;
    return key in dict ? t(key, e.data || {}) : t('err_server');
  };

  /* ---------- Filtrlarni eslab qolish ---------- */
  const FILTERS_KEY = 'ovoza-filters-v1';

  function saveFilters() {
    const { category, platform, region, sort, fit } = state.filters;
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify({ v: 2, category, platform, region, sort, fit }));
    } catch {
      /* xotira yopiq bo'lsa ham ilova ishlaydi */
    }
  }

  // Saqlangan filtrlar. Standart holatda hamma vazifalar ko'rinadi (hudud filtri yo'q): mos kelmaganlari
  // "Talabga mos emas" belgisi bilan chiqadi. v: 2 dan oldin saqlangan hudud e'tiborga olinmaydi
  // (ilgari standart hudud blogerning o'z hududi edi).
  function restoreFilters() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(FILTERS_KEY) || 'null');
    } catch {
      saved = null;
    }
    const f = state.filters;
    const known = (list, id) => !id || (list || []).some((x) => (x.id ?? x) === id);
    if (saved && typeof saved === 'object') {
      if (known(state.meta.sectors, saved.category)) f.category = saved.category || '';
      if (known(state.meta.platforms, saved.platform)) f.platform = saved.platform || '';
      if (saved.v === 2 && known(state.meta.regions, saved.region)) f.region = saved.region || '';
      f.sort = saved.sort === 'value' ? 'value' : 'new';
      f.fit = saved.fit === true;
    }
  }

  const activeFilterCount = () => {
    const f = state.filters;
    return (f.region ? 1 : 0) + (f.platform ? 1 : 0) + (f.sort !== 'new' ? 1 : 0) + (f.fit ? 1 : 0);
  };

  /* ---------- Rasmlar ---------- */
  const IMAGE_MAX_SIDE = 1280;

  const imageError = (code) => Object.assign(new Error(code), { code, data: {} });

  // Tanlangan rasmni kichraytiradi va JPEG qiladi: tez yuklanadi, trafik kam ketadi
  async function prepareImage(file) {
    if (!file || (file.type && !file.type.startsWith('image/'))) throw imageError('image_invalid');
    const src = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(imageError('image_read'));
        el.src = src;
      });
      const w0 = img.naturalWidth;
      const h0 = img.naturalHeight;
      if (!w0 || !h0) throw imageError('image_read');
      if (Math.max(w0, h0) / Math.min(w0, h0) > 20) throw imageError('image_shape'); // Telegram cheklovi
      const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(w0, h0));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w0 * scale));
      canvas.height = Math.max(1, Math.round(h0 * scale));
      const g = canvas.getContext('2d');
      g.fillStyle = '#ffffff'; // shaffof PNG qora bo'lib qolmasin
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      if (!blob) throw imageError('image_read');
      return blob;
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  // target: 'form' (yangi vazifa) yoki 'detail' (mavjud vazifa)
  const fileInput = (target) =>
    `<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp,image/*" data-image="${target}">`;

  function imagePickerHTML(target) {
    return `<label class="img-pick">${fileInput(target)}${icon('image')}<span>${esc(t('imageAdd'))}</span><small>${esc(t('imageHint'))}</small></label>`;
  }

  // Faqat yangi vazifa formasida: joylangan vazifani biznes o'zgartira olmaydi (rasmni ham)
  function imageEditorHTML(target, src, alt) {
    return `<figure class="img-figure">
      <img class="detail-img" src="${esc(src)}" alt="${esc(alt)}">
      <figcaption class="btn-row img-actions">
        <label class="btn btn-quiet btn-sm">${fileInput(target)}${icon('image')}<span>${esc(t('imageChange'))}</span></label>
        <button type="button" class="btn btn-quiet btn-sm" data-act="image-remove" data-target="${target}">${esc(t('imageRemove'))}</button>
      </figcaption>
    </figure>`;
  }

  /* ---------- Ikonkalar ---------- */
  const ICONS = {
    back: '<path d="M15 18l-6-6 6-6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/>',
    megaphone: '<path d="M3 11v2a2 2 0 0 0 2 2h1l5 4V5L6 9H5a2 2 0 0 0-2 2z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    send: '<path d="M21 3 3 10.5l7 2.5 2.5 7zM21 3 10 13"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    shield: '<path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z"/><path d="m9 12 2 2 4-4"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'
  };

  const icon = (name) =>
    `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  const logo = (cls = '') =>
    `<svg class="${cls}" viewBox="7 7 86 86" aria-hidden="true"><polygon points="9,82 36,18 36,41.5 18.9,82" fill="#6A63F5"/><polygon points="18.9,82 36,41.5 36,60.7 27,82" fill="#3A33B8"/><polygon points="36,18 63,82 53.1,82 36,41.5" fill="#4F46E5"/><polygon points="36,41.5 53.1,82 45,82 36,60.7" fill="#262080"/><polygon points="55,82 63,82 59,72.5" fill="#1E1A66"/><polygon points="37,82 64,18 64,41.5 46.9,82" fill="#FF8B78"/><polygon points="46.9,82 64,41.5 64,60.7 55,82" fill="#E0533D"/><polygon points="64,18 91,82 81.1,82 64,41.5" fill="#FF6B57"/><polygon points="64,41.5 81.1,82 73,82 64,60.7" fill="#B8392A"/></svg>`;

  /* ---------- Umumiy bloklar ---------- */
  const statusPill = (status) => {
    const key = { pending: 'statusPending', accepted: 'statusAccepted', rejected: 'statusRejected' }[status];
    return `<span class="pill pill-${esc(status)}">${esc(t(key))}</span>`;
  };

  const skeleton = (n = 3) =>
    Array.from({ length: n }, () => '<div class="card skeleton" aria-hidden="true"><span></span><span></span><span></span></div>').join('');

  const emptyHTML = (text, iconName, action = '') =>
    `<div class="empty"><span class="empty-icon">${icon(iconName)}</span><p>${esc(text)}</p>${action}</div>`;

  function contactHTML(title, { name, phone, username }) {
    const tel = phone ? phone.replace(/\s/g, '') : '';
    return `<div class="contact">
      <span class="contact-title">${esc(title)}</span>
      ${name ? `<span class="contact-row">${icon('user')}<span>${esc(name)}</span></span>` : ''}
      ${phone ? `<a class="contact-row" href="tel:${esc(tel)}">${icon('phone')}<span>${esc(phone)}</span></a>` : ''}
      ${username ? `<button type="button" class="contact-row" data-act="link" data-url="https://t.me/${esc(username)}">${icon('send')}<span>@${esc(username)}</span></button>` : ''}
    </div>`;
  }

  /* ---------- Ekranlar ---------- */
  function header() {
    const showBack = state.view && !(supports('6.1') && tg.BackButton);
    const back = showBack ? `<button type="button" class="icon-btn" data-act="back" aria-label="${esc(t('back'))}">${icon('back')}</button>` : '';
    const role = state.role === 'business' ? t('roleBusiness') : t('roleBlogger');
    return `<header class="top">${back}<div class="brand">${logo()}<span>Miqyos</span></div><span class="role-chip">${esc(role)}</span></header>`;
  }

  function tabBar() {
    const pending = state.data.requests ? state.data.requests.filter(needsAction).length : 0;
    const tabs =
      state.role === 'business'
        ? [['campaigns', t('tabMyCampaigns'), 'megaphone', 0], ['requests', t('tabRequests'), 'inbox', pending]]
        : [['browse', t('tabBrowse'), 'search', 0], ['mine', t('tabMine'), 'inbox', 0]];
    const buttons = tabs
      .map(([id, label, ic, badge]) =>
        `<button type="button" class="tab" data-act="tab" data-tab="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${esc(label)}</span>${badge ? `<span class="badge">${badge}</span>` : ''}</button>`)
      .join('');
    return `<nav class="tabbar" aria-label="${esc(t('nav'))}"><div class="tabbar-inner">${buttons}</div></nav>`;
  }

  // Bloger: reklama vazifalari ro'yxati
  function browseHTML() {
    // Filtr: katta sohalar (har birida vazifaning aniq turi bo'yicha hamma vazifalar chiqadi)
    const cats = [{ id: '', label: t('allCats') }, ...state.meta.sectors.map((s) => ({ id: s.id, label: s[state.lang] }))];
    const count = activeFilterCount();
    return `
      <h1 class="view-title">${esc(t('browseTitle'))}</h1>
      ${regionAskHTML()}
      <div class="filters">
        <div class="search-row">
          <label class="search">${icon('search')}<span class="sr-only">${esc(t('search'))}</span>
            <input id="f-q" class="control" type="search" enterkeyhint="search" autocomplete="off" placeholder="${esc(t('searchPh'))}" value="${esc(state.filters.q)}">
          </label>
          <button type="button" class="filter-btn" data-act="toggle-filters" aria-expanded="${state.filtersOpen}" aria-controls="filter-panel">
            ${icon('sliders')}<span>${esc(t('filters'))}</span>${count ? `<span class="count">${count}</span>` : ''}
          </button>
        </div>
        <div class="chips" id="f-cats" role="group" aria-label="${esc(t('categories'))}">
          ${cats.map((c) => `<button type="button" class="chip" data-act="cat" data-id="${c.id}" aria-pressed="${state.filters.category === c.id}">${esc(c.label)}</button>`).join('')}
        </div>
        ${state.filtersOpen ? filterPanelHTML() : ''}
      </div>
      <div class="main-list" id="list">${browseListHTML()}</div>`;
  }

  // Bloger hududini bilmasak, bir marta so'raymiz (profilga saqlanadi)
  function regionAskHTML() {
    if (state.role !== 'blogger' || state.user?.region) return '';
    return `<div class="region-ask">
      <div class="region-ask-text">${icon('pin')}<div><strong>${esc(t('regionAskTitle'))}</strong><span>${esc(t('regionAskText'))}</span></div></div>
      <select id="me-region" class="control" aria-label="${esc(t('region'))}">
        <option value="" selected disabled>${esc(t('choose'))}</option>${regionOptions('')}
      </select>
    </div>`;
  }

  function filterPanelHTML() {
    const f = state.filters;
    const platformOptions = state.meta.platforms
      .map((p) => `<option value="${esc(p)}" ${f.platform === p ? 'selected' : ''}>${esc(p)}</option>`)
      .join('');
    const sortBtn = (id, label) =>
      `<button type="button" data-act="sort" data-id="${id}" aria-pressed="${f.sort === id}">${esc(label)}</button>`;
    return `<div class="filter-panel card" id="filter-panel">
      <div class="filter-grid">
        <div class="field"><label for="f-region">${esc(t('region'))}</label>
          <select id="f-region" class="control"><option value="">${esc(t('allRegions'))}</option>${regionOptions(f.region)}</select>
        </div>
        <div class="field"><label for="f-platform">${esc(t('platform'))}</label>
          <select id="f-platform" class="control"><option value="">${esc(t('allPlatforms'))}</option>${platformOptions}</select>
        </div>
      </div>
      <div class="field"><span class="label">${esc(t('sort'))}</span>
        <div class="seg" role="group" aria-label="${esc(t('sort'))}">${sortBtn('new', t('sortNew'))}${sortBtn('value', t('sortValue'))}</div>
      </div>
      <label class="switch-row" for="f-fit">
        <span><strong>${esc(t('fitOnly'))}</strong><small>${esc(t('fitHint'))}</small></span>
        <input type="checkbox" id="f-fit" class="switch" ${f.fit ? 'checked' : ''}>
      </label>
      ${activeFilterCount() ? `<button type="button" class="link-btn" data-act="reset-filters">${esc(t('resetFilters'))}</button>` : ''}
    </div>`;
  }

  function browseListHTML() {
    const list = state.data.campaigns;
    if (!list) return skeleton(3);
    const filtered = state.filters.q || state.filters.category || activeFilterCount();
    if (!list.length) {
      if (!filtered) return emptyHTML(t('emptyBrowse'), 'search');
      return emptyHTML(t('emptyFiltered'), 'search', `<button type="button" class="btn btn-secondary" data-act="reset-filters">${esc(t('resetFilters'))}</button>`);
    }
    return list.map(campaignCardHTML).join('');
  }

  // Kartadagi rasm (sarlavha pastda yozilgani uchun alt bo'sh)
  const cardImage = (c) =>
    c.image ? `<img class="card-img" src="${esc(c.image.thumb)}" alt="" loading="lazy" decoding="async">` : '';

  // Vazifa turi belgisi: barter yoki pul
  // (blogerlar barter qiymatini to'lov deb o'ylagani uchun belgida "pul berilmaydi" deb yoziladi)
  const dealTag = (c) => `<span class="deal deal-${c.dealType === 'money' ? 'money' : 'barter'}">${esc(t(c.dealType === 'money' ? 'dealMoney' : 'barterNoMoney'))}</span>`;
  // UGC video talablari: bitta qator ("30 soniya · vertikal · yuz ko'rinadi · 1 ta tuzatish")
  const specSummary = (s) =>
    [
      t('secN', s.seconds),
      t(`o_${s.orientation}`),
      t('specFaceLine')[s.face],
      t('specLangLine')[s.lang],
      s.subtitles ? t('specSubsLine') : '',
      t('specRevLine', s.revisions)
    ].filter(Boolean).join(' · ');
  // Vazifa shaklida bir tanlov qatori (chip'lar)
  const specChips = (key, values, label, spec) => {
    const names = { seconds: 'specSeconds', orientation: 'specOrient', face: 'specFace', lang: 'specLang', revisions: 'specRev' };
    return `<div class="spec-row"><span class="muted small">${esc(t(names[key]))}</span><div class="toggles" role="group">${values
      .map((v) => `<button type="button" class="chip" data-act="spec" data-key="${key}" data-id="${v}" aria-pressed="${String(spec[key]) === String(v)}">${esc(label(v))}</button>`)
      .join('')}</div></div>`;
  };
  const ugcBadge = (c) => (c.contentMode === 'ugc' ? `<span class="deal deal-ugc">${esc(t('ugcTag'))}</span>` : '');
  const dealRow = (c) => `<span class="deal-value">${dealTag(c)}${ugcBadge(c)}<span class="value">${c.dealType === 'money' ? money(c.value) : esc(t('barterWorth', money(c.value)))}</span></span>`;

  function campaignCardHTML(c) {
    let status = `<span class="slots">${esc(t('slotsLeft', c.left))}</span>`;
    if (c.myStatus) status = statusPill(c.myStatus);
    else if (c.left <= 0) status = `<span class="pill pill-muted">${esc(t('full'))}</span>`;
    else if (c.unmet?.length) status = `<span class="pill pill-muted">${esc(t('notFit'))}</span>`;
    const where = [c.businessName, regionName(c.region, 3), c.city].filter(Boolean).join(' · ');
    return `<a class="card card-link" href="?c=${c.id}" data-act="open" data-id="${c.id}">
      ${cardImage(c)}
      <div class="row"><span class="tag">${esc(catName(c.category))}</span>${status}</div>
      <h3>${esc(c.title)}</h3>
      ${where ? `<p class="muted">${esc(where)}</p>` : ''}
      <div class="row">${dealRow(c)}<span class="platforms">${c.platforms.map((p) => `<span>${esc(p)}</span>`).join('')}</span></div>
    </a>`;
  }

  /* ---------- Xavfsiz hamkorlik: natija ---------- */
  const stars = (n) => (n ? `<span class="stars" aria-label="${esc(t('ratingN', n))}">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>` : '');

  // Post havolasi, ko'rishlar, blogerning izohi (ikkala tomonga ham).
  // UGC video botga fayl sifatida yuborilgan bo'lsa (r.video), havola yo'q: bloger "botga yuborilgan" yozuvini,
  // biznes (sendId — so'rov id) videoni bot chatida qayta olish tugmasini ko'radi.
  function postHTML(r, ugc = false, sendId = 0) {
    const main = r.postUrl
      ? `<button type="button" class="link-btn" data-act="link" data-url="${esc(r.postUrl)}">${icon('link')}<span>${esc(t(ugc ? 'openVideo' : 'openPost'))}</span></button>`
      : r.video
        ? `<span class="small">🎬 ${esc(t('videoInBot'))}</span>${sendId ? `<button type="button" class="link-btn" data-act="video-send" data-id="${sendId}">${icon('send')}<span>${esc(t('videoGet'))}</span></button>` : ''}`
        : '';
    return `<div class="post-line">
      ${main}
      ${!ugc && r.views != null ? `<span class="muted small">${esc(t('viewsN', r.views))}</span>` : ''}
    </div>${r.note ? `<blockquote class="quote">${esc(r.note)}</blockquote>` : ''}`;
  }

  // Bloger: qabul qilingan so'rov ostida natija yuborish formasi yoki holati
  function resultBloggerHTML(a) {
    const r = a.result;
    const ugc = a.campaign?.contentMode === 'ugc';
    if (r?.status === 'confirmed') {
      return `<div class="result result-ok">
        <span class="result-title">${icon('check')}${esc(t(ugc ? 'resultConfirmedUgc' : 'resultConfirmed'))}</span>
        ${postHTML(r, ugc)}
        ${r.review ? `<div class="review"><span class="muted small">${esc(t('businessReview'))} ${stars(r.rating)}</span><blockquote class="quote">${esc(r.review)}</blockquote></div>` : ''}
      </div>`;
    }
    if (r?.status === 'submitted' && !state.resultEdit[a.id]) {
      return `<div class="result">
        <span class="result-title">⏳ ${esc(t('resultWaiting'))}</span>
        ${postHTML(r, ugc)}
        <button type="button" class="link-btn" data-act="result-edit" data-id="${a.id}">${esc(t(ugc ? 'editResultUgc' : 'editResult'))}</button>
      </div>`;
    }
    const id = a.id;
    const top = r?.status === 'disputed'
      ? `<div class="notice notice-warn">${esc(t(ugc ? 'resultDisputedUgc' : 'resultDisputed'))}${r.disputeNote ? `<span class="dispute-note">«${esc(r.disputeNote)}»</span>` : ''}</div>`
      : `<p class="muted small">${esc(t(ugc ? 'ugcResultHint' : 'resultHint'))}</p>`;
    if (ugc) {
      const linkOpen = state.resultLink[id] ?? Boolean(r?.postUrl);
      return `<div class="result result-form">
        <span class="result-title">${icon('shield')}${esc(t('ugcResultTitle'))}</span>
        ${top}
        <button type="button" class="btn btn-primary" data-act="video-request" data-id="${id}">${icon('send')}<span>${esc(t(r?.video ? 'ugcSendAnother' : 'ugcSendVideo'))}</span></button>
        ${linkOpen
          ? `<div class="field"><label for="rs-url-${id}">${esc(t('videoUrl'))}</label>
          <input id="rs-url-${id}" class="control" data-keep type="url" inputmode="url" autocomplete="off" maxlength="300" placeholder="${esc(t('videoUrlPh'))}" value="${esc(r?.postUrl || '')}">
        </div>
        <div class="field"><label for="rs-note-${id}">${esc(t('resultNote'))}<span class="opt">${esc(t('optional'))}</span></label>
          <textarea id="rs-note-${id}" class="control" data-keep maxlength="300">${esc(r?.note || '')}</textarea>
        </div>
        <button type="button" class="btn btn-secondary" data-act="result-submit" data-id="${id}">${esc(t('ugcSendLink'))}</button>`
          : `<button type="button" class="link-btn" data-act="result-link" data-id="${id}">${icon('link')}<span>${esc(t('ugcUseLink'))}</span></button>`}
      </div>`;
    }
    return `<div class="result result-form">
      <span class="result-title">${icon('shield')}${esc(t(ugc ? 'ugcResultTitle' : 'resultTitle'))}</span>
      ${top}
      <div class="field"><label for="rs-url-${id}">${esc(t(ugc ? 'videoUrl' : 'postUrl'))}</label>
        <input id="rs-url-${id}" class="control" data-keep type="url" inputmode="url" autocomplete="off" maxlength="300" placeholder="${esc(t(ugc ? 'videoUrlPh' : 'postUrlPh'))}" value="${esc(r?.postUrl || '')}">
      </div>
      ${ugc ? '' : `<div class="field"><label for="rs-views-${id}">${esc(t('resultViews'))}<span class="opt">${esc(t('optional'))}</span></label>
        <input id="rs-views-${id}" class="control" data-keep inputmode="numeric" autocomplete="off" value="${r?.views ?? ''}">
      </div>`}
      <div class="field"><label for="rs-note-${id}">${esc(t('resultNote'))}<span class="opt">${esc(t('optional'))}</span></label>
        <textarea id="rs-note-${id}" class="control" data-keep maxlength="300" placeholder="${esc(t('resultNotePh'))}">${esc(r?.note || '')}</textarea>
      </div>
      <button type="button" class="btn btn-primary" data-act="result-submit" data-id="${id}">${esc(r ? t('resendResult') : t('sendResult'))}</button>
    </div>`;
  }

  // Bloger: biznes ustidan shikoyat (jamoaga boradi, bir marta)
  function complaintHTML(a) {
    if (a.complaint) return `<div class="notice notice-warn">${esc(t('complaintDone'))}</div>`;
    if (a.result?.status === 'confirmed') return '';
    const id = a.id;
    if (!state.complaintForm[id]) {
      return `<button type="button" class="link-btn" data-act="complaint-open" data-id="${id}">⚠️ ${esc(t('complaintOpen'))}</button>`;
    }
    const reasons = ['no_product', 'no_answer', 'extra_demand', 'other']
      .map((r) => `<option value="${r}">${esc(t(`cr_${r}`))}</option>`)
      .join('');
    return `<div class="result">
      <span class="result-title">⚠️ ${esc(t('complaintOpen'))}</span>
      <div class="field"><label for="cp-reason-${id}">${esc(t('complaintReason'))}</label>
        <select id="cp-reason-${id}" class="control" data-keep><option value="">${esc(t('choose'))}</option>${reasons}</select>
      </div>
      <div class="field"><label for="cp-note-${id}">${esc(t('complaintNote'))}</label>
        <textarea id="cp-note-${id}" class="control" data-keep maxlength="300" placeholder="${esc(t('complaintNotePh'))}"></textarea>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-act="complaint-send" data-id="${id}">${esc(t('complaintSend'))}</button>
        <button type="button" class="btn btn-quiet" data-act="complaint-close" data-id="${id}">${esc(t('complaintCancel'))}</button>
      </div>
    </div>`;
  }

  function ratingHTML(id, current) {
    const n = state.rating[id] ?? current ?? 0;
    const buttons = [1, 2, 3, 4, 5]
      .map((k) => `<button type="button" class="star-btn" data-act="rate" data-id="${id}" data-n="${k}" aria-pressed="${k <= n}" aria-label="${esc(t('ratingN', k))}">${icon('star')}</button>`)
      .join('');
    return `<div class="field"><span class="label">${esc(t('rating'))}<span class="opt">${esc(t('optional'))}</span></span><div class="star-row" role="group">${buttons}</div></div>`;
  }

  // Biznes: qabul qilingan so'rov ostida blogerning natijasi va qaror tugmalari
  function resultBusinessHTML(req) {
    const r = req.result;
    const id = req.id;
    const ugc = req.campaign?.contentMode === 'ugc';
    if (!r) return `<p class="muted small">⏳ ${esc(t(ugc ? 'resultNoneUgc' : 'resultNone'))}</p>`;
    if (r.status === 'submitted') {
      return `<div class="result result-check">
        <span class="result-title">📬 ${esc(t(ugc ? 'resultCheckUgc' : 'resultCheck'))}</span>
        ${postHTML(r, ugc, id)}
        ${ratingHTML(id)}
        <div class="field"><label for="rv-text-${id}">${esc(t('reviewOrNote'))}<span class="opt">${esc(t('optional'))}</span></label>
          <textarea id="rv-text-${id}" class="control" data-keep maxlength="500" placeholder="${esc(t('reviewPh'))}"></textarea>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-act="result-decide" data-id="${id}" data-decision="confirm">${icon('check')}<span>${esc(t('confirmResult'))}</span></button>
          <button type="button" class="btn btn-quiet" data-act="result-decide" data-id="${id}" data-decision="dispute">${esc(t(ugc ? 'disputeResultUgc' : 'disputeResult'))}</button>
        </div>
      </div>`;
    }
    if (r.status === 'disputed') {
      return `<div class="result"><div class="notice notice-warn">${esc(t('resultDisputedBiz'))}</div>${postHTML(r, ugc, id)}</div>`;
    }
    // Tasdiqlangan: fikr bo'lsa ko'rsatiladi, bo'lmasa qoldirish formasi
    const review = r.review
      ? `<div class="review"><span class="muted small">${esc(t('reviewLabel'))} ${stars(r.rating)}</span><blockquote class="quote">${esc(r.review)}</blockquote></div>`
      : `<p class="muted small">${esc(t('addReview'))}</p>${ratingHTML(id, r.rating)}
        <div class="field"><label for="rv-text-${id}">${esc(t('reviewLabel'))}</label>
          <textarea id="rv-text-${id}" class="control" data-keep maxlength="500" placeholder="${esc(t('reviewPh'))}"></textarea>
        </div>
        <button type="button" class="btn btn-secondary" data-act="review-save" data-id="${id}">${esc(t('saveReview'))}</button>`;
    return `<div class="result result-ok">
      <span class="result-title">${icon('check')}${esc(t(ugc ? 'resultConfirmedBizUgc' : 'resultConfirmedBiz'))}</span>
      ${postHTML(r, ugc, id)}
      ${review}
    </div>`;
  }

  // Biznes: tekshirish kutayotgan natijalar ("Yangi" bo'limida ham ko'rinadi)
  const needsAction = (x) => x.status === 'pending' || x.result?.status === 'submitted';

  // Bloger: yuborilgan so'rovlar
  function mineHTML() {
    const list = state.data.mine;
    const title = `<h1 class="view-title">${esc(t('mineTitle'))}</h1>`;
    if (!list) return title + skeleton(2);
    if (!list.length) {
      return title + emptyHTML(t('emptyMine'), 'inbox', `<button type="button" class="btn btn-primary" data-act="tab" data-tab="browse">${esc(t('toBrowse'))}</button>`);
    }
    return title + list.map((a) => {
      let footer = `<p class="muted">${esc(t('waiting'))}</p>`;
      if (a.status === 'accepted' && a.contact) footer = contactHTML(t('contactBusiness'), a.contact) + resultBloggerHTML(a) + complaintHTML(a);
      if (a.status === 'rejected') footer = `<p class="muted">${esc(t('rejectedNote'))}</p>`;
      const thumb = a.campaign.image
        ? `<img class="thumb" src="${esc(a.campaign.image.thumb)}" alt="" loading="lazy" decoding="async">`
        : '';
      return `<article class="card">
        <div class="row"><span class="muted">${esc(a.campaign.businessName)}</span>${statusPill(a.status)}</div>
        <div class="title-row">${thumb}<h3>${esc(a.campaign.title)}</h3></div>
        <div class="row">${dealRow(a.campaign)}<span class="muted">${esc(a.campaign.format)}</span></div>
        ${footer}
        <span class="muted small">${date(a.createdAt)}</span>
      </article>`;
    }).join('');
  }

  // Biznes: o'z reklama vazifalari
  // Biznesning ta'rifi: bepul sinov (kun va vazifalar), pullik ta'rif muddati yoki "tugagan"
  function accessHTML() {
    const a = state.user?.access;
    if (!a) return '';
    // Narxlar: sinovda, muddat tugaganda yoki tugashiga 3 kun qolganda
    const prices = a.plan !== 'paid' || !a.active || a.daysLeft <= 3
      ? `<span class="access-prices">${esc(t('priceList'))}${a.promo ? `<br>${esc(t('pricePromo'))}` : ''}</span>`
      : '';
    const box = (cls, text) => `<div class="notice ${cls} access-note">${esc(text)}${prices}</div>`;
    if (!a.active) return box('notice-danger', t('accessExpired', a));
    if (a.adsLimit && a.adsUsed >= a.adsLimit) return box('notice-warn', t('accessTrialFull'));
    return box('', t(a.plan === 'trial' ? 'accessTrial' : 'accessPaid', a));
  }

  function myCampaignsHTML() {
    const list = state.data.myCampaigns;
    const head = `<div class="head-row"><h1 class="view-title">${esc(t('myCampaignsTitle'))}</h1>
      <button type="button" class="btn btn-primary btn-sm" data-act="new" aria-label="${esc(t('newCampaign'))}">${icon('plus')}<span>${esc(t('newShort'))}</span></button></div>${accessHTML()}`;
    if (!list) return head + skeleton(2);
    // Eng pastda, ko'zga tashlanmaydigan kichik havola (tasodifan bosilmasin)
    const danger = `<div class="danger-zone"><button type="button" class="danger-link" data-act="delete-business">${esc(t('deleteBusiness'))}</button></div>`;
    if (!list.length) {
      return head + emptyHTML(t('emptyMyCampaigns'), 'megaphone', `<button type="button" class="btn btn-primary" data-act="new">${esc(t('newCampaign'))}</button>`) + danger;
    }
    return head + list.map((c) => `
      <a class="card card-link" href="?c=${c.id}" data-act="open" data-id="${c.id}">
        ${cardImage(c)}
        <div class="row"><span class="tag">${esc(catName(c.category))}</span>${adStatusPill(c)}</div>
        <h3>${esc(c.title)}</h3>
        <div class="row">${dealRow(c)}<span class="muted">${esc(t('acceptedOf', c.accepted, c.slots))}</span></div>
        ${c.pending ? `<span class="pending-note">${esc(t('pendingN', c.pending))}</span>` : ''}
      </a>`).join('') + danger;
  }

  async function deleteBusiness() {
    if (state.busy) return;
    if (!(await confirmAction(t('deleteBusinessConfirm')))) return;
    state.busy = true;
    try {
      await api('/api/me/delete', { method: 'POST', body: {} });
      haptic('success');
      if (tg?.close) tg.close();
      else window.location.reload();
    } catch (e) {
      haptic('error');
      toast(errorText(e));
    } finally {
      state.busy = false;
    }
  }

  // Biznes: kelgan so'rovlar
  function requestsHTML() {
    const list = state.data.requests;
    const title = `<h1 class="view-title">${esc(t('requestsTitle'))}</h1>`;
    if (!list) return title + skeleton(2);
    if (!list.length) return title + emptyHTML(t('emptyRequests'), 'inbox');
    const r = state.req;
    const pending = list.filter(needsAction);
    const segBtn = (id, label) =>
      `<button type="button" role="tab" data-act="req-filter" data-id="${id}" aria-selected="${r.status === id}">${label}</button>`;
    const seg = `<div class="seg" role="tablist">
      ${segBtn('pending', `${esc(t('filterNew'))}${pending.length ? ` · ${pending.length}` : ''}`)}
      ${segBtn('accepted', esc(t('filterAccepted')))}
      ${segBtn('all', esc(t('filterAll')))}
    </div>`;

    // Filtrlar faqat kerak bo'lganda: bir nechta vazifa yoki turli hududdagi blogerlar bo'lsa
    const campaigns = [...new Map(list.map((x) => [x.campaign.id, x.campaign.title])).entries()];
    const regions = [...new Set(list.map((x) => x.blogger.region).filter(Boolean))];
    const campaignSelect = campaigns.length > 1 || r.campaign
      ? `<select id="rq-campaign" class="control wide" aria-label="${esc(t('campaignFilter'))}">
          <option value="0">${esc(t('allCampaigns'))}</option>
          ${campaigns.map(([id, name]) => `<option value="${id}" ${r.campaign === id ? 'selected' : ''}>${esc(name)}</option>`).join('')}
        </select>`
      : '';
    const regionSelect = regions.length > 1 || r.region
      ? `<select id="rq-region" class="control" aria-label="${esc(t('audienceRegion'))}">
          <option value="">${esc(t('allRegions'))}</option>
          ${regions.map((id) => `<option value="${esc(id)}" ${r.region === id ? 'selected' : ''}>${esc(regionName(id))}</option>`).join('')}
        </select>`
      : '';
    const sortSelect = `<select id="rq-sort" class="control" aria-label="${esc(t('sort'))}">
        <option value="new" ${r.sort === 'new' ? 'selected' : ''}>${esc(t('sortNew'))}</option>
        <option value="followers" ${r.sort === 'followers' ? 'selected' : ''}>${esc(t('sortFollowers'))}</option>
      </select>`;
    const filterRow = `<div class="filters filter-row ${regionSelect ? '' : 'one'}">${campaignSelect}${regionSelect}${sortSelect}</div>`;

    let shown = list.filter(
      (x) =>
        (r.status === 'all' || (r.status === 'pending' ? needsAction(x) : x.status === r.status)) &&
        (!r.campaign || x.campaign.id === r.campaign) &&
        (!r.region || x.blogger.region === r.region)
    );
    if (r.sort === 'followers') {
      const rank = (id) => state.meta.followers.findIndex((f) => f.id === id);
      shown = [...shown].sort((a, b) => rank(b.blogger.followers) - rank(a.blogger.followers) || b.createdAt - a.createdAt);
    }
    const head = title + seg + filterRow;
    if (!shown.length) {
      const narrowed = r.campaign || r.region;
      return head + emptyHTML(narrowed ? t('emptyRequestsFiltered') : t('emptyRequestsNew'), 'check');
    }
    return head + shown.map(requestCardHTML).join('');
  }

  function requestCardHTML(r) {
    const b = r.blogger;
    const actions =
      r.status === 'pending'
        ? `<div class="btn-row">
            <button type="button" class="btn btn-primary" data-act="decide" data-id="${r.id}" data-decision="accept">${esc(t('accept'))}</button>
            <button type="button" class="btn btn-quiet" data-act="decide" data-id="${r.id}" data-decision="reject">${esc(t('reject'))}</button>
          </div>`
        : '';
    const contact =
      r.status === 'accepted'
        ? contactHTML(t('contactBlogger'), { phone: b.phone, username: b.username }) + resultBusinessHTML(r)
        : r.status === 'pending'
          ? `<p class="muted small">🔒 ${esc(t('contactHidden'))}</p>`
          : '';
    const reach = viewsHTML(b);
    // Bloger videolarini AI bilan tayyorlasa (o'zi aytgan yoki moderator belgilagan)
    const video = { ai: 'videoAi', both: 'videoBoth' }[b.videoStyle];
    // Statistika skrinshotlari: umumiy va (Instagram) hududlar bo'yicha
    const thumb = (src, label) =>
      src
        ? `<button type="button" class="stats-thumb" data-act="lightbox" data-src="${esc(src)}" aria-label="${esc(label)}">
          <img src="${esc(src)}" alt="" loading="lazy" decoding="async"><span>${icon('image')}${esc(label)}</span>
        </button>`
        : '';
    const stats = thumb(b.statsImage, t('stats')) + thumb(b.statsImage2, t('statsGeo'));
    const profile = b.profileUrl
      ? `<button type="button" class="link-btn" data-act="link" data-url="${esc(b.profileUrl)}">${icon('link')}<span>${esc(t('openProfile'))}</span></button>`
      : `<span class="muted">${esc(b.profile)}</span>`;
    return `<article class="card">
      <div class="row"><span class="muted">${esc(r.campaign.title)}</span>${statusPill(r.status)}</div>
      <div class="person"><span class="ava">${esc(initial(b.name))}</span>
        <div><strong>${esc(b.name)}</strong>${b.verified ? `<span class="pill pill-accepted">✅ ${esc(t('verified'))}</span>` : ''}${video ? `<span class="pill pill-video">✨ ${esc(t(video))}</span>` : ''}${b.username ? `<span class="muted">@${esc(b.username)}</span>` : ''}</div>
      </div>
      <div class="facts"><span>${esc(b.platform)} · ${esc(followersLabel(b.followers))}</span>${reach}<span>${esc(nicheName(b.niche))}</span>${b.region ? `<span>${icon('pin')}${esc(t('audience'))}: ${esc(regionName(b.region))}</span>` : ''}</div>
      ${b.done ? `<p class="small">🤝 ${esc(t('historyDone', b.done))}${b.rating ? ` · ★ ${b.rating}` : ''}</p>` : ''}
      ${profile}
      ${stats}
      ${r.message ? `<blockquote class="quote">${esc(r.message)}</blockquote>` : ''}
      ${actions}${contact}
      <span class="muted small">${date(r.createdAt)}</span>
    </article>`;
  }

  // Reklama vazifasi sahifasi
  function detailHTML() {
    const c = state.detail;
    if (!c) return skeleton(1);
    const where = [c.businessName, c.city].filter(Boolean).join(' · ');
    const rows = [
      ...(c.region ? [[t('region'), regionName(c.region)]] : []),
      [t('format'), c.format],
      ...(c.contentMode === 'ugc' && c.videoSpec ? [[t('specTitle'), specSummary(c.videoSpec)]] : []),
      ...(c.contentMode === 'ugc' ? [[t('ugcUsage'), `${t('usageN', c.usageMonths)} · ${t(c.adsAllowed ? 'ugcAdsYes' : 'ugcAdsNo')}`]] : []),
      [t('requirement'), c.contentMode === 'ugc' ? t('ugcNoReq').replace(/:.*$/, '') : [c.minFollowers > 0 ? t('followersMin', c.minFollowers) : '', c.minViews > 0 ? t('viewsMin', c.minViews) : ''].filter(Boolean).join(' · ') || t('noRequirement')],
      [t('deadline'), t('days', c.days)],
      [t('slots'), t('slotsOf', c.left, c.slots)],
      [t('platforms'), c.platforms.join(', ')]
    ];
    let top = `<span class="slots">${esc(t('slotsLeft', c.left))}</span>`;
    if (c.own) top = adStatusPill(c);
    else if (c.myStatus) top = statusPill(c.myStatus);
    else if (c.left <= 0) top = `<span class="pill pill-muted">${esc(t('full'))}</span>`;

    const canApply = state.role === 'blogger' && !c.myStatus && c.status === 'active' && c.left > 0 && !c.unmet?.length;
    // Bloger talablarga javob bermasa — sababi (so'rov maydoni o'rniga)
    const unmetNote =
      state.role === 'blogger' && c.unmet?.length && !c.myStatus && c.status === 'active' && c.left > 0
        ? `<section class="card unmet-box">
            <h2 class="card-title">${esc(t('unmetTitle'))}</h2>
            ${c.unmet
              .map((u) => {
                const { why, fix } = t(`unmet_${u.type}`, u);
                return `<div class="unmet-item"><p class="unmet-why">${esc(why)}</p><p class="unmet-fix"><strong>${esc(t('unmetFix'))}</strong> ${esc(fix)}</p></div>`;
              })
              .join('')}
          </section>`
        : '';
    // Video uslubi hali so'ralmagan bloger: so'rov bilan birga bir marta so'raladi
    const videoAsk =
      canApply && !state.user?.videoStyle
        ? `<div class="card field" id="apply-video">
          <span class="label" id="apply-video-label">${esc(t('videoAskTitle'))}</span>
          <div class="toggles" role="group" aria-labelledby="apply-video-label">${(state.meta?.videoStyles || [])
            .map((v) => `<button type="button" class="chip" data-act="video-style" data-id="${v.id}" aria-pressed="${state.videoPick === v.id}">${esc(v[state.lang])}</button>`)
            .join('')}</div>
          <span class="hint">${esc(t('videoAskHint'))}</span>
        </div>`
        : '';
    const applyField = canApply
      ? `${videoAsk}<div class="field">
          <label for="apply-msg">${esc(t('messageLabel'))}<span class="opt">${esc(t('optional'))}</span></label>
          <textarea id="apply-msg" class="control" data-keep maxlength="300" placeholder="${esc(t('messagePh'))}"></textarea>
        </div>`
      : '';
    const status = c.myStatus ? `<div class="notice"><span>${esc(t('yourStatus'))}:</span>${statusPill(c.myStatus)}</div>` : '';
    let ownStats = c.own
      ? `<div class="notice"><span>${esc(t('acceptedOf', c.accepted, c.slots))}</span>${c.pending ? `<span class="pending-note">${esc(t('pendingN', c.pending))}</span>` : ''}</div>`
      : '';
    if (c.own && c.moderation === 'pending') ownStats = `<div class="notice notice-warn">${esc(t('adPendingNote'))}</div>`;
    if (c.own && c.moderation === 'rejected') ownStats = `<div class="notice notice-danger">${esc(t('adRejectedNote'))}</div>`;

    const ugcBox = c.contentMode === 'ugc' ? `<section class="card"><h2 class="card-title">${esc(t('ugcBoxTitle'))}</h2><p class="pre">${esc(t('ugcBoxText'))}</p></section>` : '';
    const image = c.image ? `<img class="detail-img" src="${esc(c.image.url)}" alt="${esc(c.title)}">` : '';
    // Biznes joylangan vazifani o'zgartira olmaydi: faqat yopish mumkin
    if (c.own && c.status !== 'active' && c.moderation !== 'rejected') ownStats += `<div class="notice notice-warn">${esc(t('reopenBlockedNote'))}</div>`;
    if (c.own && c.moderation !== 'rejected') ownStats += `<p class="muted small locked-note">${esc(t('adLockedNote'))}</p>`;

    return `<article class="detail">
      ${image}
      <div class="row"><span class="tag">${esc(catName(c.category))}</span>${top}</div>
      <h1 class="detail-title">${esc(c.title)}</h1>
      ${where ? `<p class="muted">${esc(where)}</p>` : ''}
      <div class="value-box"><span>${dealTag(c)}${ugcBadge(c)} ${esc(t(c.dealType === 'money' ? 'valueMoney' : 'value'))}</span><strong>${money(c.value)}</strong></div>
      ${c.dealType === 'money' ? `<p class="muted small">${esc(t('moneyNote'))}</p>` : state.role === 'blogger' ? `<div class="notice notice-warn">${esc(t('barterNote', money(c.value)))}</div>` : ''}
      <dl class="card meta">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${c.description ? `<section class="card"><h2 class="card-title">${esc(t('description'))}</h2><p class="pre">${linkify(c.description)}</p></section>` : ''}
      ${ugcBox}${ownStats}${status}${unmetNote}${applyField}
    </article>`;
  }

  function detailActions() {
    const c = state.detail;
    if (!c) return '';
    if (c.own) {
      // Yopilgan vazifa qayta ochilmaydi, faqat yopish tugmasi bor
      const toggle =
        c.status === 'active'
          ? `<button type="button" class="btn btn-quiet" data-act="campaign-status" data-status="closed">${esc(t('closeCampaign'))}</button>`
          : '';
      return `${toggle}<button type="button" class="btn btn-primary" data-act="campaign-requests">${esc(t('viewRequests'))}</button>`;
    }
    if (state.role !== 'blogger') return '';
    if (c.myStatus) return `<button type="button" class="btn btn-secondary" disabled>${icon('check')}<span>${esc(t('applied'))}</span></button>`;
    if (c.status !== 'active' || c.left <= 0) return `<button type="button" class="btn btn-quiet" disabled>${esc(t('unavailable'))}</button>`;
    if (c.unmet?.length) return `<button type="button" class="btn btn-quiet" disabled>${esc(t('notFit'))}</button>`;
    return `<button type="button" class="btn btn-primary" data-act="apply">${esc(t('apply'))}</button>`;
  }

  // Yangi reklama vazifasi formasi
  function newHTML() {
    const f = state.form;
    const e = state.errors;
    const field = (name, label, control, extra = '') =>
      `<div class="field ${e[name] ? 'err' : ''}" data-field="${name}">
        ${label}${control}${e[name] ? `<span class="err-text">${esc(t(`e_${name}`, slotsMax()))}</span>` : extra}
      </div>`;
    const lbl = (id, text, opt = false) => `<label for="${id}">${esc(text)}${opt ? `<span class="opt">${esc(t('optional'))}</span>` : ''}</label>`;
    // Tanlash ro'yxati sohalar bo'yicha guruhlangan: <optgroup> ichida aniq turlar
    const categories = state.meta.sectors
      .map((s) => `<optgroup label="${esc(s[state.lang])}">${s.items
        .map((c) => `<option value="${c.id}" ${f.category === c.id ? 'selected' : ''}>${esc(c[state.lang])}</option>`)
        .join('')}</optgroup>`)
      .join('');
    const platforms = state.meta.platforms
      .map((p) => `<button type="button" class="chip" data-act="toggle-platform" data-id="${esc(p)}" aria-pressed="${f.platforms.includes(p)}">${esc(p)}</button>`)
      .join('');

    // Bir nechta hudud tanlanadi; "Butun O'zbekiston" qolganlarini bekor qiladi (toggle-region)
    const regions = [{ id: 'all', [state.lang]: t('regionAll') }, ...state.meta.regions]
      .map((r) => `<button type="button" class="chip" data-act="toggle-region" data-id="${esc(r.id)}" aria-pressed="${f.regions.includes(r.id)}">${esc(r[state.lang])}</button>`)
      .join('');

    const isMoney = f.dealType === 'money';
    const deals = ['barter', 'money']
      .map((d, i) => `<button type="button" class="deal-option" data-act="deal-type" data-id="${d}" aria-pressed="${f.dealType === d}">
        <strong>${i + 1}. ${esc(t(d === 'money' ? 'dealMoney' : 'dealBarter'))}</strong><span>${esc(t(d === 'money' ? 'fDealMoney' : 'fDealBarter'))}</span></button>`)
      .join('');

    const isUgc = f.contentMode === 'ugc';
    const contents = ['post', 'ugc']
      .map((m, i) => `<button type="button" class="deal-option" data-act="content-mode" data-id="${m}" aria-pressed="${f.contentMode === m}">
        <strong>${i + 1}. ${esc(t(m === 'ugc' ? 'fContentUgc' : 'fContentPost'))}</strong><span>${esc(t(m === 'ugc' ? 'fContentUgcNote' : 'fContentPostNote'))}</span></button>`)
      .join('');
    const usage = [1, 3, 6, 12]
      .map((n) => `<button type="button" class="chip" data-act="usage-months" data-id="${n}" aria-pressed="${String(f.usageMonths) === String(n)}">${esc(t('usageN', n))}</button>`)
      .join('');

    return `<h1 class="view-title">${esc(t('newCampaign'))}</h1>
      <div class="notice access-note">${esc(t('offerNote'))}</div>
      <form class="form card" id="campaign-form" novalidate>
        <div class="field">
          <span class="label">${esc(t('fContent'))}</span>
          <div class="deal-options" role="group" aria-label="${esc(t('fContent'))}">${contents}</div>
        </div>
        <div class="field">
          <span class="label">${esc(t('fDeal'))}</span>
          <div class="deal-options" role="group" aria-label="${esc(t('fDeal'))}">${deals}</div>
          ${isMoney ? `<span class="hint">${esc(t('moneyNote'))}</span>` : ''}
        </div>
        <div class="field">
          <span class="label">${esc(t('fImage'))}<span class="opt">${esc(t('optional'))}</span></span>
          ${f.image ? imageEditorHTML('form', f.image.url, f.title) : imagePickerHTML('form')}
        </div>
        ${field('title', lbl('nc-title', t(isMoney ? 'fTitleMoney' : 'fTitle')), `<input id="nc-title" class="control" maxlength="80" placeholder="${esc(t(isMoney ? 'fTitleMoneyPh' : 'fTitlePh'))}" value="${esc(f.title)}">`)}
        ${field('category', lbl('nc-category', t('fCategory')), `<select id="nc-category" class="control"><option value="" ${f.category ? '' : 'selected'} disabled>${esc(t('choose'))}</option>${categories}</select>`)}
        ${field('region', `<span class="label">${esc(t('fRegion'))}</span>`, `<div class="toggles" role="group" aria-label="${esc(t('fRegion'))}">${regions}</div>`, `<span class="hint">${esc(t('fRegionHint'))}</span>`)}
        ${field('value', lbl('nc-value', t(isMoney ? 'fValueMoney' : 'fValue')), `<input id="nc-value" class="control" inputmode="numeric" autocomplete="off" placeholder="${esc(t(isMoney ? 'fValueMoneyPh' : 'fValuePh'))}" value="${esc(f.value)}">`)}
        ${field('platforms', `<span class="label">${esc(t('fPlatforms'))}</span>`, `<div class="toggles" role="group">${platforms}</div>`)}
        ${field('format', lbl('nc-format', t('fFormat')), `<input id="nc-format" class="control" maxlength="80" placeholder="${esc(t('fFormatPh'))}" value="${esc(f.format)}">`)}
        ${isUgc ? `${field('usageMonths', `<span class="label">${esc(t('fUsage'))}</span>`, `<div class="toggles" role="group">${usage}</div>`)}
        <div class="field"><label class="check"><input type="checkbox" data-act="ads-allowed" ${f.adsAllowed ? 'checked' : ''}> <span>${esc(t('fAds'))}</span></label></div>
        <div class="field spec-box"><span class="label">${esc(t('specTitle'))}</span>
          ${specChips('seconds', [15, 30, 60, 90], (n) => t('secN', n), f.spec)}
          ${specChips('orientation', ['vertical', 'horizontal'], (v) => t(`o_${v}`), f.spec)}
          ${specChips('face', ['any', 'yes', 'no'], (v) => t(`f_${v}`), f.spec)}
          ${specChips('lang', ['any', 'uz', 'ru'], (v) => t(`l_${v}`), f.spec)}
          ${specChips('revisions', [0, 1, 2], (n) => t('revN', n), f.spec)}
          <label class="check"><input type="checkbox" data-act="spec-subs" ${f.spec.subtitles ? 'checked' : ''}> <span>${esc(t('specSubs'))}</span></label>
        </div>` : ''}
        <div class="grid-2">
          ${field('days', lbl('nc-days', t('fDays')), `<input id="nc-days" class="control" inputmode="numeric" autocomplete="off" value="${esc(f.days)}">`)}
          ${field('slots', lbl('nc-slots', t('fSlots')), `<input id="nc-slots" class="control" inputmode="numeric" autocomplete="off" value="${esc(f.slots)}">`)}
        </div>
        ${isUgc ? `<div class="notice">${esc(t('ugcNoReq'))}</div>` : `${field('minFollowers', lbl('nc-min', t('fMin'), true), `<input id="nc-min" class="control" inputmode="numeric" autocomplete="off" placeholder="${esc(t('fNoReq'))}" value="${esc(f.minFollowers)}">`, `<span class="hint">${esc(t('fMinHint'))}</span>`)}
        ${field('minViews', lbl('nc-minv', t('fMinViews'), true), `<input id="nc-minv" class="control" inputmode="numeric" autocomplete="off" placeholder="${esc(t('fNoReq'))}" value="${esc(f.minViews)}">`, `<span class="hint">${esc(t('fMinViewsHint'))}</span>`)}`}
        ${field('city', lbl('nc-city', t('fCity'), true), `<input id="nc-city" class="control" maxlength="40" placeholder="${esc(t('fCityPh'))}" value="${esc(f.city)}">`)}
        <div class="field">
          <span class="label">${esc(t('fBrief'))}<span class="opt">${esc(t('optional'))}</span></span>
          <span class="hint">${esc(t('fBriefHint'))}</span>
        </div>
        ${field('briefShow', lbl('nc-show', t('fShow'), true), `<textarea id="nc-show" class="control" rows="2" maxlength="200" placeholder="${esc(t('fShowPh'))}">${esc(f.briefShow || '')}</textarea>`)}
        ${field('briefSay', lbl('nc-say', t('fSay'), true), `<textarea id="nc-say" class="control" rows="2" maxlength="200" placeholder="${esc(t('fSayPh'))}">${esc(f.briefSay || '')}</textarea>`)}
        ${field('briefSample', lbl('nc-sample', t('fSample'), true), `<input id="nc-sample" class="control" inputmode="url" autocomplete="off" maxlength="200" placeholder="https://instagram.com/reel/…" value="${esc(f.briefSample || '')}">`)}
        ${field('description', lbl('nc-desc', t('fDesc'), true), `<textarea id="nc-desc" class="control" maxlength="600" placeholder="${esc(t(isMoney ? 'fDescMoneyPh' : 'fDescPh'))}">${esc(f.description)}</textarea>`)}
      </form>`;
  }

  /* ---------- Chizish ---------- */
  function render() {
    // Yozilayotgan matnni saqlab qolamiz
    const keep = {};
    root.querySelectorAll('[data-keep]').forEach((el) => {
      keep[el.id] = el.value;
    });

    let body;
    let bottom;
    if (state.view?.name === 'detail') {
      body = detailHTML();
      const actions = detailActions();
      bottom = actions ? `<div class="actionbar"><div class="actionbar-inner">${actions}</div></div>` : '';
    } else if (state.view?.name === 'new') {
      body = newHTML();
      const label = state.busy ? t('publishing') : t('publish');
      bottom = `<div class="actionbar"><div class="actionbar-inner"><button type="button" class="btn btn-primary" data-act="create" ${state.busy ? 'disabled' : ''}>${esc(label)}</button></div></div>`;
    } else {
      body = { browse: browseHTML, mine: mineHTML, campaigns: myCampaignsHTML, requests: requestsHTML }[state.tab]();
      bottom = tabBar();
    }

    root.innerHTML = `${header()}<main class="main">${body}</main>${bottom}`;
    Object.entries(keep).forEach(([id, value]) => {
      const el = document.getElementById(id);
      if (el) el.value = value;
    });
    syncBackButton();
  }

  function renderList() {
    const list = document.getElementById('list');
    if (list && !state.view && state.tab === 'browse') list.innerHTML = browseListHTML();
    else render();
  }

  function screen(kind) {
    const button =
      kind === 'unregistered' || kind === 'pending' || kind === 'rejected'
        ? `<button type="button" class="btn btn-primary" data-act="close-app">${esc(t('toBot'))}</button>`
        : kind === 'loadError'
          ? `<button type="button" class="btn btn-primary" data-act="retry">${esc(t('retry'))}</button>`
          : '';
    root.innerHTML = `<div class="screen"><div class="screen-card">
      ${logo('screen-logo')}
      <h1>${esc(t(`${kind}Title`))}</h1>
      <p>${esc(t(`${kind}Text`))}</p>
      ${button}
    </div></div>`;
    syncBackButton();
  }

  function syncBackButton() {
    if (!supports('6.1') || !tg.BackButton) return;
    if (state.view) tg.BackButton.show();
    else tg.BackButton.hide();
  }

  /* ---------- Ma'lumot yuklash ---------- */
  let campaignsRequest = 0;

  async function loadCampaigns() {
    const token = ++campaignsRequest;
    const params = new URLSearchParams();
    if (state.filters.category) params.set('category', state.filters.category);
    if (state.filters.platform) params.set('platform', state.filters.platform);
    if (state.filters.region) params.set('region', state.filters.region);
    if (state.filters.sort !== 'new') params.set('sort', state.filters.sort);
    if (state.filters.fit) params.set('fit', '1');
    if (state.filters.q.trim()) params.set('q', state.filters.q.trim());
    try {
      const data = await api(`/api/campaigns?${params}`);
      if (token !== campaignsRequest) return; // eskirgan javob
      state.data.campaigns = data.campaigns;
      renderList();
    } catch (e) {
      if (token === campaignsRequest) toast(errorText(e));
    }
  }

  // Filtr o'zgardi: tugmadagi son va panel darhol yangilanadi, ro'yxat serverdan keladi
  function filtersChanged() {
    saveFilters();
    render();
    loadCampaigns();
  }

  async function saveMyRegion(region) {
    try {
      const data = await api('/api/me', { method: 'PATCH', body: { region } });
      state.user = { ...state.user, ...data.user };
      state.filters.region = region;
      haptic('success');
      toast(t('regionSaved'));
      filtersChanged();
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function loadTab({ silent = false } = {}) {
    const tab = state.tab;
    try {
      if (tab === 'browse') return loadCampaigns();
      if (tab === 'mine') state.data.mine = (await api('/api/my/applications')).applications;
      if (tab === 'campaigns') state.data.myCampaigns = (await api('/api/my/campaigns')).campaigns;
      if (tab === 'requests') state.data.requests = (await api('/api/requests')).requests;
      if (state.tab === tab && !state.view) render();
    } catch (e) {
      if (!silent) toast(errorText(e));
    }
    return undefined;
  }

  // Biznes uchun: pastki paneldagi yangi so'rovlar sonini yangilash
  async function loadRequestsBadge() {
    try {
      state.data.requests = (await api('/api/requests')).requests;
      if (!state.view) render();
    } catch {
      /* belgi muhim emas */
    }
  }

  /* ---------- Harakatlar ---------- */
  function switchTab(tab) {
    if (!state.view && state.tab === tab) {
      window.scrollTo(0, 0);
      return;
    }
    state.tab = tab;
    state.view = null;
    state.detail = null;
    render();
    window.scrollTo(0, 0);
    loadTab();
  }

  async function openDetail(id) {
    const list = [...(state.data.campaigns || []), ...(state.data.myCampaigns || [])];
    state.scroll[state.tab] = window.scrollY;
    state.view = { name: 'detail', id };
    state.detail = list.find((c) => c.id === id) || null;
    render();
    window.scrollTo(0, 0);
    try {
      const data = await api(`/api/campaigns/${id}`);
      if (state.view?.name === 'detail' && state.view.id === id) {
        state.detail = data.campaign;
        render();
      }
    } catch (e) {
      toast(errorText(e));
      if (e.code === 'not_found') goBack();
    }
  }

  function goBack() {
    if (!state.view) return;
    state.view = null;
    state.detail = null;
    state.errors = {};
    render();
    window.scrollTo(0, state.scroll[state.tab] || 0);
    loadTab({ silent: true });
  }

  function openNew() {
    state.scroll[state.tab] = window.scrollY;
    state.view = { name: 'new' };
    state.form = state.form || {
      dealType: 'barter', contentMode: 'post', usageMonths: '3', adsAllowed: false, spec: { seconds: 30, orientation: 'vertical', face: 'any', lang: 'any', subtitles: false, revisions: 1 }, title: '', category: '', value: '', platforms: ['Instagram'], format: '', minFollowers: '', minViews: '', days: '7', slots: '3', city: '', description: '',
      // Hududlar: oxirgi vazifadagidek (ko'pincha biznes bir joyda ishlaydi)
      regions: splitRegions(state.data.myCampaigns?.[0]?.region)
    };
    state.errors = {};
    render();
    window.scrollTo(0, 0);
  }

  function readForm() {
    const val = (id) => document.getElementById(id)?.value ?? '';
    Object.assign(state.form, {
      title: val('nc-title').trim(),
      category: val('nc-category'),
      value: val('nc-value'),
      format: val('nc-format').trim(),
      minFollowers: val('nc-min'),
      minViews: val('nc-minv'),
      days: val('nc-days'),
      slots: val('nc-slots'),
      city: val('nc-city').trim(),
      briefShow: val('nc-show').trim(),
      briefSay: val('nc-say').trim(),
      briefSample: val('nc-sample').trim(),
      description: val('nc-desc').trim()
    });
  }

  // Topshiriq savollari alohida maydon emas: vazifa tavsifiga sarlavhali qatorlar bo'lib qo'shiladi
  function fullDescription(f) {
    let sample = f.briefSample || '';
    if (sample && !/^https?:\/\//i.test(sample) && /^[\w-]+(\.[\w-]+)+\//.test(sample)) sample = `https://${sample}`;
    const brief = [
      ['briefShow', f.briefShow],
      ['briefSay', f.briefSay],
      ['briefSample', sample]
    ]
      .filter(([, value]) => value)
      .map(([key, value]) => `${t(key)}: ${value}`)
      .join('\n');
    return [brief, f.description].filter(Boolean).join('\n\n');
  }

  // Tavsif ichidagi havolalar bosiladigan bo'ladi (matn avval ekranlanadi)
  const linkify = (text) =>
    esc(text).replace(/https?:\/\/[^\s<]+/g, (url) => `<button type="button" class="link-btn" data-act="link" data-url="${url}">${url}</button>`);

  const digits = (v) => {
    const s = String(v ?? '').replace(/[\s ]/g, '');
    return /^\d+$/.test(s) ? Number(s) : NaN;
  };

  // Bitta vazifadagi blogerlar chegarasi ta'rifga bog'liq (src/access.js, planLimits)
  const slotsMax = () => state.user?.access?.slotsMax || 5;

  function validateForm(f) {
    const errors = {};
    const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
    if (f.title.length < 3 || f.title.length > 80) errors.title = true;
    if (!f.category) errors.category = true;
    if (!f.regions.length) errors.region = true;
    if (!inRange(digits(f.value), 1000, 1000000000)) errors.value = true;
    if (!f.platforms.length) errors.platforms = true;
    if (f.format.length < 2 || f.format.length > 80) errors.format = true;
    const min = f.minFollowers === '' ? 0 : digits(f.minFollowers);
    if (!inRange(min, 0, 10000000)) errors.minFollowers = true;
    const minViews = f.minViews === '' || f.minViews == null ? 0 : digits(f.minViews);
    if (!inRange(minViews, 0, 100000000)) errors.minViews = true;
    if (!inRange(digits(f.days), 1, 90)) errors.days = true;
    if (!inRange(digits(f.slots), 1, slotsMax())) errors.slots = true;
    if (f.city.length > 40) errors.city = true;
    if (fullDescription(f).length > 600) errors.description = true;
    return errors;
  }

  function focusFirstError() {
    const first = root.querySelector('.field.err');
    if (!first) return;
    first.scrollIntoView({ block: 'center' });
    first.querySelector('input, select, textarea')?.focus({ preventScroll: true });
  }

  async function submitCampaign(button) {
    if (state.busy) return;
    readForm();
    const f = state.form;
    state.errors = validateForm(f);
    if (Object.keys(state.errors).length) {
      haptic('error');
      render();
      focusFirstError();
      return;
    }
    state.busy = true;
    button.disabled = true;
    button.textContent = t('publishing');
    try {
      const created = await api('/api/campaigns', {
        method: 'POST',
        body: {
          dealType: f.dealType,
          contentMode: f.contentMode,
          usageMonths: f.contentMode === 'ugc' ? Number(f.usageMonths) : 0,
          videoSpec: f.contentMode === 'ugc' ? f.spec : undefined,
          adsAllowed: f.contentMode === 'ugc' && Boolean(f.adsAllowed),
          title: f.title,
          category: f.category,
          region: f.regions,
          value: digits(f.value),
          platforms: f.platforms,
          format: f.format,
          minFollowers: f.minFollowers === '' ? 0 : digits(f.minFollowers),
          minViews: f.minViews === '' || f.minViews == null ? 0 : digits(f.minViews),
          days: digits(f.days),
          slots: digits(f.slots),
          city: f.city,
          description: fullDescription(f)
        }
      });
      // Ta'rifdagi vazifalar hisobi
      if (state.user?.access?.adsLimit) state.user.access.adsUsed += 1;
      // Rasm alohida yuklanadi. U yuklanmasa ham vazifa joylangan bo'ladi.
      let imageFailed = false;
      if (f.image) {
        try {
          await api(`/api/campaigns/${created.campaign.id}/image`, { method: 'PUT', blob: f.image.blob });
        } catch {
          imageFailed = true;
        }
        URL.revokeObjectURL(f.image.url);
      }
      haptic(imageFailed ? 'warning' : 'success');
      const pendingReview = created.campaign.moderation === 'pending';
      toast(imageFailed ? t('imageAfterFail') : pendingReview ? t('publishedPending') : t('published'));
      state.form = null;
      state.view = null;
      state.tab = 'campaigns';
      state.data.myCampaigns = null;
      render();
      window.scrollTo(0, 0);
      loadTab();
    } catch (e) {
      haptic('error');
      if (e.code === 'invalid' && Array.isArray(e.data.fields)) {
        state.errors = Object.fromEntries(e.data.fields.map((name) => [name, true]));
        state.busy = false; // tugma qayta faol chizilsin
        render();
        focusFirstError();
      } else {
        toast(errorText(e));
        button.disabled = false;
        button.textContent = t('publish');
      }
    } finally {
      state.busy = false;
    }
  }

  // Rasm tanlandi: yangi vazifa formasida saqlab turiladi, mavjud vazifaga darhol yuklanadi
  async function onImagePicked(input) {
    const file = input.files?.[0];
    const target = input.dataset.image;
    input.value = '';
    if (!file) return;
    if (target === 'form') readForm();
    let blob;
    try {
      blob = await prepareImage(file);
    } catch (e) {
      haptic('error');
      toast(errorText(e));
      return;
    }

    if (target !== 'form' || state.view?.name !== 'new' || !state.form) return;
    if (state.form.image) URL.revokeObjectURL(state.form.image.url);
    state.form.image = { blob, url: URL.createObjectURL(blob) };
    render();
  }

  function removeImage(target) {
    if (target !== 'form') return;
    readForm();
    if (state.form?.image) URL.revokeObjectURL(state.form.image.url);
    if (state.form) state.form.image = null;
    render();
  }

  async function submitApply(button) {
    const c = state.detail;
    if (!c || state.busy) return;
    const askVideo = !state.user?.videoStyle;
    if (askVideo && !state.videoPick) {
      haptic('error');
      toast(t('err_video_style'));
      document.getElementById('apply-video')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    // Barterda bloger pul berilmasligiga so'rovdan oldin rozilik beradi
    if (c.dealType !== 'money' && !(await confirmAction(t('barterConfirm', money(c.value))))) return;
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    const message = document.getElementById('apply-msg')?.value.trim() || '';
    try {
      await api(`/api/campaigns/${c.id}/apply`, { method: 'POST', body: { message, ugcAck: true, ...(askVideo && { videoStyle: state.videoPick }) } });
      if (askVideo) state.user = { ...state.user, videoStyle: state.videoPick };
      haptic('success');
      toast(t('applySent'));
      state.detail = { ...c, myStatus: 'pending' };
      const inList = state.data.campaigns?.find((x) => x.id === c.id);
      if (inList) inList.myStatus = 'pending';
      state.data.mine = null;
      render();
    } catch (e) {
      haptic('error');
      toast(errorText(e));
      button.disabled = false;
      if (['already_applied', 'campaign_full', 'campaign_closed'].includes(e.code)) openDetail(c.id);
    } finally {
      state.busy = false;
    }
  }

  async function decideRequest(id, decision, button) {
    if (state.busy) return;
    if (decision === 'reject' && !(await confirmAction(t('rejectConfirm')))) return;
    state.busy = true;
    button.disabled = true;
    try {
      await api(`/api/applications/${id}/decision`, { method: 'POST', body: { decision } });
      haptic('success');
      toast(decision === 'accept' ? t('acceptedToast') : t('rejectedToast'));
      state.data.requests = (await api('/api/requests')).requests;
      state.data.myCampaigns = null;
      render();
    } catch (e) {
      haptic('error');
      toast(errorText(e));
      await loadTab({ silent: true });
    } finally {
      state.busy = false;
    }
  }

  /* ---------- Xavfsiz hamkorlik: harakatlar ---------- */
  async function submitResult(id, button) {
    if (state.busy) return;
    const val = (name) => document.getElementById(`${name}-${id}`)?.value.trim() ?? '';
    const urlError = state.data.mine?.find((x) => x.id === id)?.campaign?.contentMode === 'ugc' ? 'e_videoUrl' : 'e_postUrl';
    const postUrl = val('rs-url');
    const views = val('rs-views').replace(/[\s  ]/g, '');
    if (!postUrl) {
      haptic('error');
      toast(t(urlError));
      document.getElementById(`rs-url-${id}`)?.focus();
      return;
    }
    if (views && !/^\d+$/.test(views)) {
      haptic('error');
      toast(t('e_views'));
      return;
    }
    state.busy = true;
    button.disabled = true;
    try {
      await api(`/api/applications/${id}/result`, { method: 'POST', body: { postUrl, views, note: val('rs-note') } });
      haptic('success');
      toast(t('resultSent'));
      state.resultEdit[id] = false;
      delete state.resultLink[id];
      state.data.mine = (await api('/api/my/applications')).applications;
      render();
    } catch (e) {
      haptic('error');
      const fields = e.code === 'invalid' && Array.isArray(e.data.fields) ? e.data.fields : [];
      toast(fields.includes('postUrl') ? t(urlError) : fields.includes('views') ? t('e_views') : errorText(e));
      button.disabled = false;
    } finally {
      state.busy = false;
    }
  }

  // UGC: bloger videoni botga yuboradi. Bot chatga "videoni yuboring" deb yozadi, ilova yopiladi (video chatda yuboriladi).
  async function requestVideo(id, button) {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    try {
      await api(`/api/applications/${id}/video/request`, { method: 'POST', body: {} });
      haptic('success');
      toast(t('ugcVideoAsked'));
      if (tg?.close) setTimeout(() => tg.close(), 900);
    } catch (e) {
      haptic('error');
      toast(errorText(e));
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  }

  // UGC: biznes blogerning videosini bot chatida qayta oladi
  async function sendVideoToChat(id, button) {
    if (state.busy) return;
    state.busy = true;
    button.disabled = true;
    try {
      await api(`/api/applications/${id}/video/send`, { method: 'POST', body: {} });
      haptic('success');
      toast(t('videoGot'));
    } catch (e) {
      haptic('error');
      toast(errorText(e));
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  }

  async function decideResult(id, decision, button) {
    if (state.busy) return;
    if (decision === 'dispute' && !(await confirmAction(t('disputeConfirm')))) return;
    const textValue = document.getElementById(`rv-text-${id}`)?.value.trim() || '';
    const body = decision === 'confirm'
      ? { decision, review: textValue, rating: state.rating[id] || null }
      : { decision, note: textValue.slice(0, 300) };
    state.busy = true;
    button.disabled = true;
    try {
      await api(`/api/applications/${id}/result/decision`, { method: 'POST', body });
      haptic('success');
      toast(decision === 'confirm' ? t('confirmedToast') : t('disputedToast'));
      delete state.rating[id];
      state.data.requests = (await api('/api/requests')).requests;
      render();
    } catch (e) {
      haptic('error');
      toast(errorText(e));
      await loadTab({ silent: true });
    } finally {
      state.busy = false;
    }
  }

  async function sendComplaint(id, button) {
    if (state.busy) return;
    const reason = document.getElementById(`cp-reason-${id}`)?.value || '';
    const note = document.getElementById(`cp-note-${id}`)?.value.trim() || '';
    if (!reason || (reason === 'other' && !note)) {
      haptic('error');
      toast(t(reason ? 'e_complaintNote' : 'e_complaintReason'));
      return;
    }
    if (!(await confirmAction(t('complaintConfirm')))) return;
    state.busy = true;
    button.disabled = true;
    try {
      await api(`/api/applications/${id}/complaint`, { method: 'POST', body: { reason, note } });
      haptic('success');
      toast(t('complaintDone'));
      delete state.complaintForm[id];
      state.data.mine = (await api('/api/my/applications')).applications;
      render();
    } catch (e) {
      haptic('error');
      toast(errorText(e));
      button.disabled = false;
    } finally {
      state.busy = false;
    }
  }

  async function saveReview(id, button) {
    if (state.busy) return;
    const review = document.getElementById(`rv-text-${id}`)?.value.trim() || '';
    const rating = state.rating[id] || null;
    if (!review && !rating) {
      document.getElementById(`rv-text-${id}`)?.focus();
      return;
    }
    state.busy = true;
    button.disabled = true;
    try {
      await api(`/api/applications/${id}/review`, { method: 'POST', body: { review, rating } });
      haptic('success');
      toast(t('reviewSaved'));
      delete state.rating[id];
      state.data.requests = (await api('/api/requests')).requests;
      render();
    } catch (e) {
      haptic('error');
      toast(errorText(e));
      button.disabled = false;
    } finally {
      state.busy = false;
    }
  }

  async function changeCampaignStatus(status, button) {
    const c = state.detail;
    if (!c || state.busy) return;
    if (status === 'closed' && !(await confirmAction(t('closeConfirm')))) return;
    state.busy = true;
    button.disabled = true;
    try {
      const data = await api(`/api/campaigns/${c.id}`, { method: 'PATCH', body: { status } });
      state.detail = data.campaign;
      state.data.myCampaigns = null;
      haptic('success');
      toast(t('campaignClosed'));
      render();
    } catch (e) {
      haptic('error');
      toast(errorText(e));
      button.disabled = false;
    } finally {
      state.busy = false;
    }
  }

  /* ---------- Rasmni katta ko'rish ---------- */
  function openLightbox(src) {
    closeLightbox();
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.dataset.act = 'lightbox-close';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', t('stats'));
    box.innerHTML = `<img src="${esc(src)}" alt=""><button type="button" class="lightbox-close" data-act="lightbox-close" aria-label="${esc(t('close'))}">✕</button>`;
    root.appendChild(box);
  }

  function closeLightbox() {
    root.querySelector('.lightbox')?.remove();
  }

  /* ---------- Hodisalar ---------- */
  let searchTimer;

  root.addEventListener('click', (event) => {
    const el = event.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    if (el.tagName === 'A') event.preventDefault();
    const id = Number(el.dataset.id);
    switch (el.dataset.act) {
      case 'tab':
        if (el.dataset.tab === 'requests') state.req.campaign = 0; // pastki paneldan — barcha so'rovlar
        switchTab(el.dataset.tab);
        break;
      case 'cat':
        state.filters.category = el.dataset.id;
        root.querySelectorAll('#f-cats .chip').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === el)));
        saveFilters();
        loadCampaigns();
        break;
      case 'open':
        openDetail(id);
        break;
      case 'back':
        goBack();
        break;
      case 'video-style':
        state.videoPick = el.dataset.id;
        el.parentElement.querySelectorAll('.chip').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === el)));
        break;
      case 'apply':
        submitApply(el);
        break;
      case 'new':
        openNew();
        break;
      case 'content-mode': {
        readForm();
        state.form.contentMode = el.dataset.id === 'ugc' ? 'ugc' : 'post';
        render();
        break;
      }
      case 'usage-months': {
        readForm();
        state.form.usageMonths = el.dataset.id;
        delete state.errors.usageMonths;
        render();
        break;
      }
      case 'spec': {
        readForm();
        const key = el.dataset.key;
        state.form.spec[key] = typeof state.form.spec[key] === 'number' ? Number(el.dataset.id) : el.dataset.id;
        render();
        break;
      }
      case 'spec-subs': {
        state.form.spec.subtitles = el.checked;
        break;
      }
      case 'ads-allowed': {
        state.form.adsAllowed = el.checked;
        break;
      }
      case 'deal-type': {
        readForm();
        state.form.dealType = el.dataset.id === 'money' ? 'money' : 'barter';
        delete state.errors.value;
        render();
        break;
      }
      case 'toggle-platform': {
        readForm();
        const p = el.dataset.id;
        const list = state.form.platforms;
        state.form.platforms = list.includes(p) ? list.filter((x) => x !== p) : [...list, p];
        el.setAttribute('aria-pressed', String(state.form.platforms.includes(p)));
        break;
      }
      case 'toggle-region': {
        readForm();
        const rid = el.dataset.id;
        const list = state.form.regions;
        if (list.includes(rid)) state.form.regions = list.filter((x) => x !== rid);
        else state.form.regions = rid === 'all' ? ['all'] : [...list.filter((x) => x !== 'all'), rid];
        el.parentElement.querySelectorAll('.chip').forEach((chip) =>
          chip.setAttribute('aria-pressed', String(state.form.regions.includes(chip.dataset.id))));
        break;
      }
      case 'create':
        submitCampaign(el);
        break;
      case 'decide':
        decideRequest(id, el.dataset.decision, el);
        break;
      case 'result-submit':
        submitResult(id, el);
        break;
      case 'result-edit':
        state.resultEdit[id] = true;
        render();
        document.getElementById(`rs-url-${id}`)?.focus();
        break;
      case 'result-link':
        state.resultLink[id] = true;
        render();
        document.getElementById(`rs-url-${id}`)?.focus();
        break;
      case 'video-request':
        requestVideo(id, el);
        break;
      case 'video-send':
        sendVideoToChat(id, el);
        break;
      case 'result-decide':
        decideResult(id, el.dataset.decision, el);
        break;
      case 'complaint-open':
        state.complaintForm[id] = true;
        render();
        document.getElementById(`cp-reason-${id}`)?.focus();
        break;
      case 'complaint-close':
        delete state.complaintForm[id];
        render();
        break;
      case 'complaint-send':
        sendComplaint(id, el);
        break;
      case 'review-save':
        saveReview(id, el);
        break;
      case 'rate': {
        const n = Number(el.dataset.n);
        state.rating[id] = state.rating[id] === n ? 0 : n;
        const value = state.rating[id];
        el.parentElement.querySelectorAll('.star-btn').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.n) <= value)));
        break;
      }
      case 'campaign-status':
        changeCampaignStatus(el.dataset.status, el);
        break;
      case 'req-filter':
        state.req.status = el.dataset.id;
        render();
        break;
      case 'campaign-requests': {
        // Vazifa sahifasidan: faqat shu vazifadagi so'rovlar
        const c = state.detail;
        state.req = { status: c?.pending ? 'pending' : 'all', campaign: c?.id || 0, region: '', sort: 'new' };
        switchTab('requests');
        break;
      }
      case 'toggle-filters':
        state.filtersOpen = !state.filtersOpen;
        render();
        break;
      case 'sort':
        state.filters.sort = el.dataset.id === 'value' ? 'value' : 'new';
        filtersChanged();
        break;
      case 'reset-filters':
        Object.assign(state.filters, { category: '', platform: '', q: '', region: '', sort: 'new', fit: false });
        filtersChanged();
        break;
      case 'delete-business':
        deleteBusiness();
        break;
      case 'image-remove':
        removeImage(el.dataset.target);
        break;
      case 'lightbox':
        openLightbox(el.dataset.src);
        break;
      case 'lightbox-close':
        closeLightbox();
        break;
      case 'link':
        openLink(el.dataset.url);
        break;
      case 'close-app':
        if (tg?.close) tg.close();
        break;
      case 'retry':
        boot();
        break;
      default:
        break;
    }
  });

  root.addEventListener('input', (event) => {
    if (event.target.id === 'f-q') {
      state.filters.q = event.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadCampaigns, 300);
    }
  });

  root.addEventListener('change', (event) => {
    if (event.target.matches('input[data-image]')) {
      onImagePicked(event.target);
      return;
    }
    const { id, value } = event.target;
    if (id === 'f-platform' || id === 'f-region') {
      state.filters[id === 'f-platform' ? 'platform' : 'region'] = value;
      filtersChanged();
    }
    if (id === 'f-fit') {
      state.filters.fit = event.target.checked;
      filtersChanged();
    }
    if (id === 'me-region' && value) saveMyRegion(value);
    if (id === 'rq-campaign') state.req.campaign = Number(value) || 0;
    if (id === 'rq-region') state.req.region = value;
    if (id === 'rq-sort') state.req.sort = value === 'followers' ? 'followers' : 'new';
    if (id.startsWith('rq-')) render();
    if (event.target.id === 'nc-value') {
      const n = digits(event.target.value);
      if (Number.isInteger(n)) event.target.value = fmt(n);
    }
  });

  root.addEventListener('submit', (event) => event.preventDefault());

  // Rasm ochilmasa (masalan, o'chirilgan bo'lsa) bo'sh joy qolmasin
  root.addEventListener(
    'error',
    (event) => {
      if (event.target.tagName === 'IMG' && !event.target.src.startsWith('blob:')) event.target.classList.add('img-broken');
    },
    true
  );

  /* ---------- Ishga tushirish ---------- */
  function applyTheme() {
    const dark = tg?.colorScheme ? tg.colorScheme === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.scheme = dark ? 'dark' : 'light';
    if (supports('6.1')) {
      try {
        tg.setHeaderColor('secondary_bg_color');
        tg.setBackgroundColor('secondary_bg_color');
      } catch {
        /* e'tiborsiz */
      }
    }
  }

  let started = false;

  async function boot() {
    applyTheme();
    const code = tg?.initDataUnsafe?.user?.language_code || navigator.language || '';
    state.lang = code.toLowerCase().startsWith('ru') ? 'ru' : 'uz';
    document.documentElement.lang = state.lang;

    if (tg && !started) {
      started = true;
      tg.ready();
      tg.expand();
      try {
        if (supports('7.7')) tg.disableVerticalSwipes();
      } catch {
        /* e'tiborsiz */
      }
      tg.onEvent?.('themeChanged', applyTheme);
      if (supports('6.1') && tg.BackButton) tg.BackButton.onClick(goBack);
    }

    if (!tg?.initData) {
      screen('notTelegram');
      return;
    }

    root.innerHTML = '<div class="screen"><div class="spinner"></div></div>';
    try {
      const me = await api('/api/me');
      state.user = me.user;
      state.meta = me.meta;
      state.lang = me.user.lang === 'ru' ? 'ru' : 'uz';
      document.documentElement.lang = state.lang;
      if (!me.registered) {
        screen('unregistered');
        return;
      }
      // Profil moderatsiyadan o'tmaguncha ilova yopiq
      if (me.user.moderation !== 'approved') {
        screen(me.user.moderation === 'rejected' ? 'rejected' : 'pending');
        return;
      }
      state.role = me.user.role;
      if (state.role === 'blogger') restoreFilters();
      const tabs = state.role === 'business' ? ['campaigns', 'requests'] : ['browse', 'mine'];
      const params = new URLSearchParams(window.location.search);
      const wanted = params.get('tab');
      state.tab = tabs.includes(wanted) ? wanted : tabs[0];
      render();
      await loadTab();
      if (state.role === 'business' && state.tab !== 'requests') loadRequestsBadge();
      // Botdagi "yangi vazifa" xabaridan kelgan bloger: ?c=ID — vazifa darhol ochiladi
      const campaignId = Number(params.get('c'));
      if (state.role === 'blogger' && Number.isSafeInteger(campaignId) && campaignId > 0) openDetail(campaignId);
    } catch (e) {
      screen(e.code === 'unauthorized' ? 'authError' : 'loadError');
    }
  }

  boot();
})();
