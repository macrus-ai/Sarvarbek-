// AI savol-javob (sinov): admin botga "/ai <savol>" yozadi, Claude Miqyos ma'lumotlari asosida javob beradi.
//
// - Hozircha faqat ADMIN_IDS dagilar uchun: javob sifati jamoa ichida tekshiriladi.
// - Claude'ga faqat ma'lumotnoma (qoidalar, narxlar) va savol matni boradi: foydalanuvchi ma'lumotlari yuborilmaydi.
// - ANTHROPIC_API_KEY secreti bo'lmasa, bot "ulanmagan" deb javob beradi.

import Anthropic from '@anthropic-ai/sdk';
import { CONTACT, PRICE_TEXT, FREE_UNTIL, freePeriodOpen, TRIAL_ADS, TRIAL_DAYS, promoOpen } from './access.js';
import { BLOGGER_RULES, BUSINESS_RULES, NOT_SHOP_MESSAGE } from './rules.js';
import { esc } from './util.js';

export const AI_MODEL = 'claude-sonnet-5-5';
const MAX_QUESTION = 1000;
const MAX_ANSWER = 3500; // Telegram xabari 4096 belgigacha
// Javob fonda (waitUntil) yoziladi, Cloudflare unga 30 soniyagacha vaqt beradi
const TIMEOUT_MS = 25000;

const plain = (html) => html.replace(/<[^>]+>/g, '');

async function systemPrompt(db) {
  const promo = (await promoOpen(db))
    ? 'Hozir aksiya: birinchi 30 ta biznesga oyiga 99 000 so‘m (3 oygacha), 15-dekabrgacha to‘laganlar uchun.'
    : 'Hozir aksiya yo‘q.';
  return [
    'Siz Miqyos platformasining Telegram botidagi yordamchisiz. Miqyos O‘zbekistondagi bizneslar va blogerlarni reklama hamkorligi (barter yoki pullik) uchun bog‘laydi.',
    '',
    'Javob berish tartibi:',
    '- Savol qaysi tilda bo‘lsa (o‘zbekcha yoki ruscha), o‘sha tilda javob bering. O‘zbekchada lotin yozuvi.',
    '- Qisqa va sodda yozing: odam telefonda o‘qiydi. Oddiy matn, markdown va HTML ishlatmang.',
    '- Faqat quyidagi ma’lumotga tayaning. Unda javob bo‘lmasa, taxmin qilmang: bilmasligingizni ayting va menejerga yo‘naltiring.',
    '- Chegirma, natija yoki muddat bo‘yicha va’da bermang. Profil yoki vazifani tasdiqlash faqat jamoaning ishi.',
    '',
    `Menejer: ${CONTACT}`,
    '',
    'Qanday ishlaydi: biznes va bloger botda /start orqali ro‘yxatdan o‘tadi, jamoa profilni tekshiradi. Biznes mini ilovada vazifa joylaydi, bloger so‘rov yuboradi, biznes qabul qiladi yoki rad etadi. Bloger reklamani joylagach post havolasini yuboradi, biznes natijani tasdiqlaydi.',
    '',
    `Biznes uchun bepul davr: ${TRIAL_ADS} ta vazifa, tasdiqlangandan keyin ${TRIAL_DAYS} kun${freePeriodOpen() ? `, kamida ${FREE_UNTIL} gacha` : ''}. Bloger haqi va mahsulot alohida. Platforma pulni ushlamaydi va komissiya olmaydi.`,
    plain(PRICE_TEXT.uz),
    promo,
    '',
    plain(NOT_SHOP_MESSAGE.uz),
    '',
    plain(BUSINESS_RULES.uz),
    '',
    plain(BLOGGER_RULES.uz)
  ].join('\n');
}

async function generate(ctx, question) {
  const client = new Anthropic({ apiKey: ctx.env.ANTHROPIC_API_KEY, timeout: TIMEOUT_MS, maxRetries: 0 });
  const response = await client.beta.messages.create({
    model: AI_MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low' },
    // Model xavfsizlik sababli rad etsa, server o'zi boshqa modelda qayta urinadi
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: await systemPrompt(ctx.db), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: question }]
  });
  if (response.stop_reason === 'refusal') return null;
  return response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();
}

async function reply(ctx, chatId, question) {
  let text;
  try {
    const answer = await generate(ctx, question);
    text = answer ? esc(answer.slice(0, MAX_ANSWER)) : `Bu savolga javob bera olmadim. Menejer: ${CONTACT}`;
  } catch (e) {
    console.error('ai failed:', e?.status, e?.message);
    const status = e instanceof Anthropic.APIError && e.status ? ` (xato ${e.status})` : '';
    text = `AI hozir javob bermadi${status}. Birozdan keyin qayta urinib ko‘ring.`;
  }
  await ctx.tg.send(chatId, text);
}

export async function aiCommand(ctx, chatId, text) {
  const question = text.replace(/^\S+/, '').trim().slice(0, MAX_QUESTION);
  if (!ctx.env.ANTHROPIC_API_KEY) return ctx.tg.send(chatId, 'AI hali ulanmagan: ANTHROPIC_API_KEY kaliti qo‘shilmagan.');
  if (!question) return ctx.tg.send(chatId, 'Savolni buyruqdan keyin yozing. Masalan:\n/ai Bepul sinov necha kun?');
  await ctx.tg.send(chatId, '⏳ O‘ylayapman...');
  const job = reply(ctx, chatId, question);
  // Telegramga darhol javob qaytaramiz, aks holda u xabarni qayta yuborishi mumkin
  if (ctx.exec?.waitUntil) ctx.exec.waitUntil(job);
  else await job;
  return undefined;
}
