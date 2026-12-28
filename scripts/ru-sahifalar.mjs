/* Ruscha sahifalarni yasaydi: ru/index.html, biznes, bloger, barter va keyslar.
   Google til tugmasini bosmaydi, shuning uchun ruscha matnning o'z manzili bo'lishi kerak.
   Manba: o'zbekcha sahifa + assets/js/i18n.js va i18n-pages.js dagi tarjima. ru/ ichini qo'lda o'zgartirmang.

   node scripts/ru-sahifalar.mjs          yasash
   node scripts/ru-sahifalar.mjs --check  eskirgan bo'lsa xato beradi (CI) */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://miqyos.uz/';
const read = (p) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

// Google'da ko'rinadigan sarlavha va tavsif
const PAGES = {
  'index.html': {
    title: 'Miqyos: найти блогера для рекламы в Узбекистане, бартер или деньги',
    desc: 'Платформа для бизнеса и блогеров Узбекистана: разместите задание, и проверенные блогеры откликнутся сами. Реклама в Instagram, YouTube и Telegram по бартеру или за деньги, UGC-видео.'
  },
  'biznes.html': {
    title: 'Реклама у блогеров для бизнеса: бартер или деньги · Miqyos',
    desc: 'Найдите блогера для своего бизнеса в Узбекистане: разместите задание по бартеру или за деньги и выберите подходящего из проверенных блогеров по его показателям.'
  },
  'barter.html': {
    title: 'Реклама у блогеров по бартеру: как это работает · Miqyos',
    desc: 'Дайте блогеру товар или услугу и получите взамен рекламу. Как составить условия бартера, посчитать расходы и найти подходящего блогера в Узбекистане.'
  },
  'bloger.html': {
    title: 'Реклама для блогеров: задания по бартеру и за деньги · Miqyos',
    desc: 'Блогерам Узбекистана: получайте товары, услуги или деньги за рекламу в Instagram, YouTube и Telegram. Подходящие задания приходят в Telegram-бот. Для блогеров бесплатно.'
  },
  'keyslar.html': {
    title: 'Кейсы рекламы у блогеров в Узбекистане · Miqyos',
    desc: 'Реальные примеры рекламы, которую блогеры сделали для бизнеса в Узбекистане: задание, публикация и просмотры. Каждый кейс подтвердил сам бизнес.'
  }
};

// data-i18n kaliti yo'q joylar: skript ishga tushguncha ko'rinadigan matn
const LEFTOVERS = [
  [/ so[‘']m\b/g, ' сум'],
  ['Reklama xarajati 80% ga kamayadi', 'Расходы на рекламу снизятся на 80%'],
  ['Barcha keyslar', 'Все кейсы'],
  ['aria-label="Menyuni ochish"', 'aria-label="Открыть меню"']
];

const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ['i18n.js', 'i18n-pages.js']) vm.runInContext(read(`assets/js/${f}`), ctx);
const RU = ctx.window.OVOZA_I18N.ru;

const attr = (s) => s.replace(/&(?!\w+;|#)/g, '&amp;').replace(/"/g, '&quot;');
// Google uchun matnda muddatli qism (data-until) yozilmaydi: u vaqti o'tgach o'zi yo'qolmaydi
const plain = (s) => s.replace(/<span data-until=[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function ruText(key, page) {
  if (RU[key] == null) throw new Error(`${page}: "${key}" kalitining ruschasi yo'q`);
  return RU[key];
}

// <tag data-i18n="k">...</tag> ichini tarjima bilan almashtiradi (ichma-ich bir xil teglar hisobga olinadi)
function translateInner(html, page) {
  const open = /<([a-z][\w-]*)\b[^>]*?\sdata-i18n="([^"]+)"[^>]*>/g;
  let out = '';
  let pos = 0;
  let m;
  while ((m = open.exec(html))) {
    const start = open.lastIndex;
    const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, 'g');
    tags.lastIndex = start;
    let depth = 1;
    let t;
    while (depth && (t = tags.exec(html))) depth += t[1] ? -1 : 1;
    if (depth) throw new Error(`${page}: "${m[2]}" tegi yopilmagan`);
    out += html.slice(pos, start) + ruText(m[2], page);
    pos = t.index;
    open.lastIndex = pos;
  }
  return out + html.slice(pos);
}

function translateAttrs(html, page) {
  for (const [data, target] of [['data-i18n-ph', 'placeholder'], ['data-i18n-aria', 'aria-label']]) {
    html = html.replace(new RegExp(`<[a-z][^>]*\\s${data}="([^"]+)"[^>]*>`, 'g'), (tag, key) =>
      tag.replace(new RegExp(`\\s${target}="[^"]*"`), () => ` ${target}="${attr(ruText(key, page))}"`));
  }
  return html.replace(/\sdata-i18n(?:-ph|-aria)?="[^"]*"/g, '');
}

// ru/ ichida ruschasi bor sahifalarga havola o'zgarmaydi, qolgani bir papka yuqoriga qaraydi
function fixLinks(html) {
  return html.replace(/\s(href|src)="([^"]*)"/g, (all, name, url) => {
    if (!url || /^([a-z]+:|#|\/|\.\/)/i.test(url)) return all;
    if (name === 'href' && PAGES[url.replace(/[?#].*/, '')]) return all;
    return ` ${name}="../${url}"`;
  });
}

function faqLd(body) {
  const items = [...body.matchAll(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map((m) => ({
    '@type': 'Question',
    name: plain(m[1]),
    acceptedAnswer: { '@type': 'Answer', text: plain(m[2]) }
  }));
  return JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items });
}

function build(page) {
  const { title, desc } = PAGES[page];
  const src = read(page);
  const url = `${SITE}ru/${page === 'index.html' ? '' : page}`;
  const cut = src.indexOf('<body');
  let head = src.slice(0, cut);
  let body = src.slice(cut);

  body = translateAttrs(translateInner(body, page), page);
  for (const [from, to] of LEFTOVERS) body = body.replaceAll(from, to);
  body = fixLinks(body).replace(/(\?start=[a-z]+)-uz/g, '$1-ru');
  // Til tugmasi
  const file = page === 'index.html' ? './' : page;
  body = body
    .replace(/<a data-lang="uz"[^>]*>/, `<a data-lang="uz" href="../${page === 'index.html' ? '' : page}" hreflang="uz" lang="uz">`)
    .replace(/<a data-lang="ru"[^>]*>/, `<a data-lang="ru" href="${file}" hreflang="ru" lang="ru" aria-current="true">`);

  const swap = (re, to) => {
    if (!re.test(head)) throw new Error(`${page}: <head> da topilmadi: ${re}`);
    head = head.replace(re, () => to);
  };
  swap(/<html lang="uz">/, '<html lang="ru" data-fixed-lang="ru">');
  swap(/<!doctype html>\n/i, `<!doctype html>\n<!-- Bu fayl avtomatik yasalgan: node scripts/ru-sahifalar.mjs. Qo'lda o'zgartirmang. -->\n`);
  swap(/<title>[^<]*<\/title>/, `<title>${attr(title)}</title>`);
  swap(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${attr(desc)}">`);
  swap(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`);
  swap(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${url}">`);
  swap(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${attr(title)}">`);
  swap(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${attr(desc)}">`);
  head = head.replace(/\s*<!-- Savol-javob matni[^>]*-->/, '');
  head = head.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (all, json) => {
    const data = JSON.parse(json);
    if (data['@type'] === 'FAQPage') return `<script type="application/ld+json">${faqLd(body)}</script>`;
    if (data['@type'] === 'Organization') return `<script type="application/ld+json">${JSON.stringify({ ...data, description: PAGES['index.html'].desc })}</script>`;
    throw new Error(`${page}: noma'lum JSON-LD turi ${data['@type']}`);
  });
  return fixLinks(head) + body;
}

const check = process.argv.includes('--check');
let stale = 0;
mkdirSync(join(ROOT, 'ru'), { recursive: true });
for (const page of Object.keys(PAGES)) {
  const out = build(page);
  const path = `ru/${page}`;
  if (existsSync(join(ROOT, path)) && read(path) === out) { console.log(`${path}: yangi`); continue; }
  if (check) { stale++; console.error(`${path}: eskirgan. "node scripts/ru-sahifalar.mjs" ni ishga tushiring.`); continue; }
  writeFileSync(join(ROOT, path), out);
  console.log(`${path}: yasaldi`);
}
if (stale) process.exit(1);
