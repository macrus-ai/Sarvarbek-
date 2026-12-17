import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setSetting, syncKey, writebackFor } from '../src/sync.js';
import { addBotBusiness, createEnv, req, sheetRow, syncSheet } from './helpers.js';

const row = (o) => sheetRow({ Sana: '2026-12-01', Holat: 'Yangi', Manba: 'vidIQ', ...o });
const leads = (env) => env.DB.raw.prepare('SELECT * FROM leads ORDER BY id').all();
const acts = (env, id) => env.DB.raw.prepare('SELECT kind, text FROM activities WHERE lead_id = ? ORDER BY id').all(id).map((a) => a.text);

test('noto‘g‘ri kalit bilan sinxron rad etiladi', async () => {
  const env = createEnv();
  const res = await req(env, 'POST', '/sync/sheet', { body: { key: 'x'.repeat(48), phase: 'diff', rows: [] }, origin: null });
  assert.equal(res.status, 403);
});

test('birinchi sinxron hamma qatorni bazaga yuklaydi, voronkaga emas', async () => {
  const env = createEnv();
  const rows = [
    row({ Nomi: 'Test osh markazi', Havola: 'https://www.instagram.com/test_osh.markazi/', Aloqa: '+998901230505 (bio)', Viloyat: 'Toshkent' }),
    row({ Nomi: 'Test Cafe', Havola: 'https://www.example.uz/test-cafe', Holat: 'Yozildi' })
  ];
  const r = await syncSheet(env, rows);
  assert.equal(r.diff.need.length, 2);
  assert.equal(r.results[0].created, 2);
  const all = leads(env);
  assert.equal(all.length, 2);
  assert.ok(all.every((l) => l.in_pipeline === 0 && l.source === 'sheet'));
  assert.equal(all[0].phones, '+998 90 123 05 05');
  assert.equal(all[0].instagram, 'test_osh.markazi');
  assert.equal(all[0].region, 'Toshkent');
  assert.equal(all[1].sheet_status, 'Yozildi');
});

test('qayta sinxron: o‘zgarmagan qatorlar so‘ralmaydi, o‘zgargani yangilanadi', async () => {
  const env = createEnv();
  const a = row({ Nomi: 'Kafe A', Aloqa: '+998901112233' });
  const b = row({ Nomi: 'Kafe B', Aloqa: '+998901112244' });
  await syncSheet(env, [a, b]);
  const changed = { ...b, data: { ...b.data, Holat: 'Yozildi' } };
  changed.hash = JSON.stringify(changed.data);
  const r = await syncSheet(env, [a, changed]);
  assert.deepEqual(r.diff.need, [b.key]);
  const lb = leads(env).find((l) => l.name === 'Kafe B');
  assert.equal(lb.sheet_status, 'Yozildi');
  assert.ok(acts(env, lb.id).includes('Jadvalda holat: Yangi → Yozildi'));
});

test('dublikat: telefon yoki Instagram bir xil bo‘lsa, yangi lid ochilmaydi', async () => {
  const env = createEnv();
  await syncSheet(env, [
    row({ Nomi: 'Test Studio', Aloqa: "'+998901239383", Sana: '2026-11-03' }),
    row({ Nomi: 'Test studio (takror)', Telefon: '90 123 93 83', Sana: '2026-12-10' }),
    row({ Nomi: 'Test Style', Havola: 'https://instagram.com/test_style', Sana: '2026-11-05' }),
    row({ Nomi: 'Test Style 2', Instagram: '@Test_Style', Sana: '2026-12-11' })
  ]);
  const all = leads(env);
  assert.equal(all.length, 2);
  assert.ok(acts(env, all[0].id).some((t) => t.startsWith('Agentlar jadvalida yana uchradi: Test studio (takror)')));
  // Lid nomi birinchi (asosiy) qatorniki
  assert.equal(all[0].name, 'Test Studio');
});

test('ikki xil lidga mos kelgan qator: ehtimoliy dublikat belgisi, avtomatik birlashtirilmaydi', async () => {
  const env = createEnv();
  await syncSheet(env, [row({ Nomi: 'A', Aloqa: '+998901000001' }), row({ Nomi: 'B', Havola: 'https://instagram.com/bbb_shop' })]);
  await syncSheet(env, [row({ Nomi: 'A', Aloqa: '+998901000001' }), row({ Nomi: 'B', Havola: 'https://instagram.com/bbb_shop' }), row({ Nomi: 'C', Aloqa: '+998901000001', Instagram: '@bbb_shop' })]);
  const all = leads(env);
  assert.equal(all.length, 2);
  assert.equal(all[0].dup_of, all[1].id);
});

test('jadvalda "Javob berdi" bo‘lsa, lid voronkaga tushadi', async () => {
  const env = createEnv();
  const a = row({ Nomi: 'Kafe', Aloqa: '+998901112233' });
  await syncSheet(env, [a]);
  const b = { ...a, data: { ...a.data, Holat: 'Javob berdi' } };
  b.hash = JSON.stringify(b.data);
  await syncSheet(env, [b]);
  const [l] = leads(env);
  assert.equal(l.in_pipeline, 1);
  assert.equal(l.stage, 'contact');
});

test('botda ro‘yxatdan o‘tgan biznes: sinxron paytida lidga aylanadi va jadval qatori bilan birlashadi', async () => {
  const env = createEnv();
  const tg = await addBotBusiness(env, { company: 'Choyxona Navro‘z', phone: '+998905556677', username: 'navroz_choy', ref: 'ig-dekabr' });
  await syncSheet(env, []);
  let all = leads(env);
  assert.equal(all.length, 1);
  assert.equal(all[0].bot_tg_id, tg);
  assert.equal(all[0].in_pipeline, 1);
  assert.equal(all[0].source, 'instagram');
  assert.equal(all[0].region, 'Toshkent shahri');
  // Bot shu biznesni jadvalga ham yozadi (Izoh: Telegram ID) — bitta lid bo'lib qoladi
  await syncSheet(env, [row({ Nomi: 'Choyxona Navro‘z', Aloqa: 'Aziz; +998 90 555 66 77; @navroz_choy', Manba: 'Telegram bot', Izoh: `Telegram ID: ${tg}` })]);
  all = leads(env);
  assert.equal(all.length, 1);
  assert.ok(all[0].sheet_key);
  // Ikkinchi sinxron botdan qayta olmaydi
  await syncSheet(env, []);
  assert.equal(leads(env).length, 1);
});

test('jadvalga qaytib yozish: o‘chiq bo‘lsa hech narsa, yoqilganda faqat ruxsat etilgan holatlar', async () => {
  const env = createEnv();
  await syncSheet(env, [row({ Nomi: 'Kafe', Aloqa: '+998901112233', Holat: 'Yozildi' })]);
  const [l] = leads(env);
  env.DB.raw.prepare("UPDATE leads SET in_pipeline = 1, stage = 'talks' WHERE id = ?").run(l.id);
  let r = await syncSheet(env, []);
  assert.deepEqual(r.done.updates, []);
  await setSetting(env.DB, 'writeback', 'on');
  r = await syncSheet(env, []);
  assert.deepEqual(r.done.updates, [{ key: l.sheet_key, from: 'Yozildi', to: 'Javob berdi' }]);
  // Bir soat ichida qayta so'ralmaydi
  r = await syncSheet(env, []);
  assert.deepEqual(r.done.updates, []);
});

test('writebackFor: agent qo‘ygan boshqa holatga tegilmaydi', () => {
  const l = (s) => ({ sheet_key: 'k', sheet_status: s });
  assert.deepEqual(writebackFor(l('Yangi'), 'registered'), { key: 'k', from: 'Yangi', to: "Qo'shildi" });
  assert.equal(writebackFor(l("Qo'shildi"), 'lost'), null);
  assert.equal(writebackFor(l('Noma’lum holat'), 'talks'), null);
  assert.equal(writebackFor(l('Rad etdi'), 'talks'), null);
  assert.deepEqual(writebackFor(l('Rad etdi'), 'paid'), { key: 'k', from: 'Rad etdi', to: "Qo'shildi" });
  assert.equal(writebackFor(l('Yozildi'), 'new'), null);
  assert.equal(writebackFor({ sheet_key: null, sheet_status: 'Yangi' }, 'talks'), null);
});

test('sinxron kaliti bot tokenidan hosil qilinadi', async () => {
  const k = await syncKey('1:abc');
  assert.match(k, /^[a-f0-9]{48}$/);
  assert.notEqual(k, await syncKey('1:abd'));
});
