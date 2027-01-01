// Soha va viloyat guruhlari. Jadvalda soha erkin yoziladi (mingdan ortiq xil nom), shuning uchun har lidga guruh
// hisoblab qo'yiladi: leads.sector va leads.area. Asl matn (category, region) o'zgarmaydi.
// Bu ustunlar "search" kabi hosila: lid yozilgan har joyda qayta hisoblanadi (groupsOf), qo'lda tahrirlanmaydi.
// Qoida o'zgarsa, SEARCH_VERSION (src/sync.js) oshirilsin: eski lidlar qayta hisoblanadi.

import { REGIONS, SECTORS } from '../../bot/src/constants.js';
import { normSearch } from './util.js';

// Botdagi soha bo'limlaridan yig'ilgan: ovqat ikkiga bo'lingan (kafega va do'konga gap boshqacha), maydalari birlashtirilgan
export const SECTOR_GROUPS = [
  { id: 'cafe', label: 'Kafe va restoran' },
  { id: 'grocery', label: 'Shirinlik va oziq-ovqat' },
  { id: 'beauty', label: 'Go‘zallik va kosmetika' },
  { id: 'fashion', label: 'Kiyim, poyabzal, taqinchoq' },
  { id: 'kids', label: 'Bolalar uchun' },
  { id: 'sport', label: 'Sport va fitnes' },
  { id: 'health', label: 'Tibbiyot va salomatlik' },
  { id: 'education', label: 'Ta’lim va kitob' },
  { id: 'home', label: 'Uy, mebel va texnika' },
  { id: 'gifts', label: 'Gul, sovg‘a va hunarmandchilik' },
  { id: 'leisure', label: 'Dam olish va sayohat' },
  { id: 'services', label: 'Foto, avto va boshqa xizmatlar' },
  { id: 'other', label: 'Boshqa' }
];

const BOT_SECTORS = {
  g_food: 'grocery', g_beauty: 'beauty', g_fashion: 'fashion', g_kids: 'kids', g_health: 'health', g_sport: 'sport', g_education: 'education',
  g_home: 'home', g_tech: 'home', g_auto: 'services', g_travel: 'leisure', g_events: 'leisure', g_realty: 'services', g_business: 'services', g_agro: 'services', g_pets: 'services', g_other: 'other'
};
const BOT_ITEMS = { cafe: 'cafe', fastfood: 'cafe', photo: 'services', gifts: 'gifts', crafts: 'gifts', services: 'services' };

// Aniq nomlar: botdagi turlar va guruhlarning o'z nomi
const EXACT = new Map([
  ...SECTORS.flatMap((s) => [[s.uz, BOT_SECTORS[s.id]], ...s.items.map((c) => [c.uz, BOT_ITEMS[c.id] || BOT_SECTORS[s.id] || 'other'])]),
  ...SECTOR_GROUPS.map((g) => [g.label, g.id])
].map(([label, id]) => [normSearch(label), id]));

// So'z boshidan solishtiriladi, matn normSearch ko'rinishida: kichik harf, lotin, apostrofsiz, "x" o'rnida "h".
// Matnda eng oldin uchragan so'z hal qiladi; bir joydan boshlansa, uzunrog'i.
const WORDS = {
  kids: 'bolalar|bola |ona va chaqaloq|onalar|oyinchoq|bogcha|detsk',
  cafe: 'kafe|art-kafe|baliq restoran|baliq kafe|baliq taom|yapon dengiz|uy oshhona|kofe|kofi|coffee|cafe|qahva|restoran|oshhona|milliy taom|uy taom|taom|choyhona|lounge|bar|pab|fast|burger|lavash|doner|shaurma|shashlik|kabob|pits|pizza|sushi|somsa|bistro|bubble|stritfud|street|palov|osh|ovqatlan|gastro|tandir|turk restoran|steak|steyk|grill|keytering|katering|catering|food|manti|tayyor ovqat|tushlik|ovqat|vegan|vegetarian|teahouse',
  grocery: 'qandolat|shirinlik|tort|desert|novvoy|nonvoy|non|pishiriq|shokolad|muzqaymoq|yarim tayyor|oziq|supermarket|minimarket|market|gosht|sut|asal|choy|quruq meva|meva|ichimlik|suv|konfet|donut|ponchik|makaron|uy qandolat|halva|holva|qoqon holva|chips|popkorn|glyutensiz|pashmak|konditer|ziravor|bakery|navvot|sharbat|kolbasa|kulcha|bakaleya|yongoq|uy tort|uy pishiriq|uy shirinlik|makaruns|klubnika|baliq|dengiz mahsulot',
  beauty: 'gozallik|salon|tirnoq|barber|sartarosh|kosmet|parfyum|atir|nail|manikyur|spa|massaj|soch|qosh|kiprik|lash|brow|make|vizaj|terini|parvarish|teri |epilyats|lazer|tatu|tattoo|estetik|solyariy|hammom|sovun|beauty|trihol|permanent|yuz ',
  fashion: 'kiyim|poyabzal|krossovka|butik|sumka|aksessuar|zargar|taqinchoq|bijuteriya|bezak|soat|libos|koylak|atelye|tikuv|moda|dizayner|dizayn brend|hijob|ichki kiyim|trikotaj|jins|romol|futbolk|liboslar|pijama|kozoynak|streetwear|fashion|kelin|mahalliy dizayn|sport kiyim|sport poyabzal|sport liboslari|chopon|brokat|atlas|adras|toy libos|toy koylak|kechki|sarpo|ropa|noski|paypoq|charm|kumush|tilla|oltin|mato|showroom|mahalliy brend|merch',
  sport: 'sport|suv majmua|fitnes|guruh mashgulot|guruh studiya|trenajyor|yoga|pilates|suzish|basseyn|boks|jang|futbol|tennis|padel|raqs|crossfit|krossfit|yugurish|velosiped|gimnastika|karate|stretching|bassey|kurash|taekvondo|ot min|skalodrom|voleybol|basketbol',
  health: 'stomatolog|tish|klinika|tibbiy|tibbiyot|shifohona|dorihona|vitamin|optika|psiholog|sogliq|salomatlik|sanator|shifo|laboratoriya|diagnostik|ortoped|reabilit|biologik|logoped|apteka|med',
  education: 'oquv|kurs|talim|maktab|til |kitob|akademiya|repetitor|ingliz|kutubhona|universitet|treninglar|trening|master|dasturlash|shahmat|dj maktab',
  home: 'mebel|uy-roz|uy roz|uy tekstil|uy dekor|uy buyum|uy jihoz|interyer|tekstil|qurilish|tamir|choyshab|idish|oshhona buyum|oshhona jihoz|gilam|parda|texnika|tehnika|elektronika|telefon|gadjet|kompyuter|noutbuk|it |dekor|santehnika|yoritish|eshik|matras|plitka|aqlli|smart|lyustra|maishiy|posuda|landshaft|iphone|apple|kovrik|lampa',
  gifts: 'gul|sovga|toqish|ip |ip-|iplari|ganch|sozana|art-|handmade|hunarmand|suvenir|sham|kulol|keramika|qol mehnati|qolda|buket|sharlar|havo shar|florist|flori|kanselyariya|kantselyariya|hobbi|ijod|keramik|otkritka|stol oyin|milliy hunar|zamonaviy san|galereya|sanat|rassom|vinil|makrame|epoksid',
  leisure: 'dam olish|butik-mehmonhona|mehmonhona|hotel|hostel|dacha|sayohat|sayyoh|togdagi dam|turizm|turoper|turagent|turistik|turfirma|turlar|kino|teatr|konsert|oyin markaz|geym|game|kompyuter klub|kiber|kvest|akvapark|park|bouling|karting|toyhona|toylar|tadbir|attraksion|muzey|ijara uy|glamping|kemping|ekskursiya|antikafe|karaoke|bilyard|resort|kongilochar|vr|stand|festival|event|ot sport|paintbol|playstation',
  services: 'foto|video|prodakshn|kontent|model agent|avto|mashina|moyka|moy |kimyoviy|tozalash|kir yuvish|klining|hizmat|taksi|logistika|kochmas|rieltor|agentlik|marketing|reklama|dizayn|bank|sugurta|yuridik|hayvon|zoo|veterinar|uy hayvon|pet|ijara|kovorking|bosma|poligrafiya|tipografiya|gruming|moto|ehtiyot qism|shina|podkast|ovoz yoz|internet|aloqa'
};
// Lug'at birinchi ikki harf bo'yicha, uzuni oldin. Katta regex emas: bepul tarifda protsessor vaqti qisqa, uni tayyorlashning o'zi 10 ms dan oshardi
const BOOK = new Map();
for (const [id, list] of Object.entries(WORDS)) for (const w of list.split('|')) {
  const key = w.slice(0, 2);
  if (!BOOK.has(key)) BOOK.set(key, []);
  BOOK.get(key).push([w, id]);
}
for (const list of BOOK.values()) list.sort((x, y) => y[0].length - x[0].length);
const isWord = (c) => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');

// Eng oldin uchragan so'z hal qiladi, bir joydan boshlansa uzuni
function firstWord(text) {
  for (let i = 0; i < text.length; i += 1) {
    if (i && isWord(text[i - 1])) continue;
    const hit = BOOK.get(text.slice(i, i + 2))?.find(([w]) => text.startsWith(w, i));
    if (hit) return hit[1];
  }
  return null;
}

export function sectorOf(category) {
  const text = normSearch(category);
  if (!text) return 'other';
  const exact = EXACT.get(text);
  if (exact) return exact;
  // Qavs ichi faqat boshqa belgi topilmasa qaraladi. Istisno: "Kiyim (bolalar)" bolalarniki
  const head = text.replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim();
  const found = firstWord(head) || firstWord(text) || 'other';
  const KIDS = /(?<![a-z])(?:bolalar|chaqaloq)/;
  if (found === 'fashion' && KIDS.test(text) && !/(?<![a-z])(?:ayollar|erkaklar|qizlar)/.test(text)) return 'kids';
  return found;
}

export const AREAS = REGIONS.map((r) => ({ id: r.id, label: r.uz }));
// Shahar va tumanlar o'z viloyatiga. Tartib muhim: "Toshkent viloyati" Toshkent shahridan oldin tekshiriladi
const PLACES = [
  ['tashkent', 'toshkent vil|toshkent obl|tashkent region|chirchiq|angren|olmaliq|bekobod|yangiyol|nurafshon|ohangaron|zangiota|qibray|bostonliq|chorvoq|parkent|gazalkent|chimyon|keles|piskent|ugom'],
  ['tashkent_city', 'toshkent|tashkent'],
  ['samarkand', 'samarqand|samarkand|kattaqorgon|urgut'],
  ['bukhara', 'buhoro|buhara|bukhara|gijduvon|kogon'],
  ['fergana', 'fargona|fergana|qoqon|kokand|margilon|quvasoy|rishton'],
  ['andijan', 'andijon|andijan|asaka|honobod|shahrihon'],
  ['namangan', 'namangan|chust|kosonsoy|uchqorgon'],
  ['navoi', 'navoi|navoiy|zarafshon|uchquduq|nurota'],
  ['kashkadarya', 'qashqadaryo|qarshi|shahrisabz|kitob|guzor|muborak'],
  ['karakalpakstan', 'qoraqalpog|nukus|moynoq|qongirot|beruniy|tortkol'],
  ['khorezm', 'horazm|urganch|hiva|hazorasp'],
  ['surkhandarya', 'surhondaryo|termiz|denov|boysun'],
  ['jizzakh', 'jizzah|jizzak|zomin|gagarin'],
  ['syrdarya', 'sirdaryo|guliston|yangiyer|shirin']
].map(([id, list]) => ({ id, re: new RegExp(`(?<![a-z])(?:${list})`) }));

// Noma'lum yoki onlayn bo'lsa null: filtrda "Aniqlanmagan" bo'lib turadi
export function areaOf(region) {
  const text = normSearch(region);
  if (!text) return null;
  return PLACES.find((p) => p.re.test(text))?.id || null;
}

export const groupsOf = (l) => ({ sector: sectorOf(l.category), area: areaOf(l.region) });

export const isSectorGroup = (id) => SECTOR_GROUPS.some((g) => g.id === id);
export const isArea = (id) => AREAS.some((a) => a.id === id);
