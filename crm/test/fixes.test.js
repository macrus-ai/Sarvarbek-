// Fable tekshiruvida topilgan holatlar uchun testlar
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { instagramsOf, keysOfSheetRow, phonesOf } from '../src/keys.js';
import { Ingest } from '../src/leads.js';
import worker from '../src/index.js';
import { OWNER, addBotBusiness, api, createEnv, fakeTelegram, login, req, sheetRow, syncSheet } from './helpers.js';

let tg;
before(() => (tg = fakeTelegram()));

const row = (o) => sheetRow({ Sana: '2026-12-01', Holat: 'Yangi', Manba: 'vidIQ', ...o });
const leads = (env) => env.DB.raw.prepare('SELECT * FROM leads ORDER BY id').all();
const edit = (r, o) => {
  const c = { ...r, data: { ...r.data, ...o } };
  c.hash = JSON.stringify(c.data);
  return c;
};

test('kirish: @username faqat CRM foydalanuvchilari ichidan qidiriladi', async () => {
  const env = createEnv();
  await addBotBusiness(env, { tg_id: OWNER, company: 'Egasi', username: 'Egasi_Uz' });
  await addBotBusiness(env, { company: 'Begona', username: 'begona_biz' });
  env.botLog.length = 0;
  assert.ok(await login(env, tg, '@egasi_uz'));
  assert.equal(await login(env, tg, '@begona_biz'), null);
  // Bot bazasida butun users jadvali o'qilmaydi: har so'rovda tg_id IN (...) sharti bor
  const lookups = env.botLog.filter((s) => /username/i.test(s));
  assert.ok(lookups.length >= 2);
  for (const s of lookups) assert.match(s, /tg_id IN \(/);
});

test('bir vaqtdagi ikki yozuvda lid id to‘qnashsa, lidlar qo‘shilib ketmaydi', async () => {
  const env = createEnv();
  const a = await new Ingest(env.DB).load();
  const b = await new Ingest(env.DB).load();
  a.newLead({ name: 'Alfa', source: 'manual' });
  b.newLead({ name: 'Beta', source: 'manual' });
  await a.commit();
  await assert.rejects(() => b.commit());
  const all = leads(env);
  assert.deepEqual(all.map((l) => l.name), ['Alfa']);
});

test('qo‘lda lid qo‘shish id to‘qnashuvida qayta urinadi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  // Sinxron shu paytda lid qo'shgandek: Ingest yuklangandan keyin bazaga boshqa lid tushadi
  const orig = Ingest.prototype.load;
  let once = true;
  Ingest.prototype.load = async function () {
    const r = await orig.call(this);
    if (once) {
      once = false;
      env.DB.raw.prepare("INSERT INTO leads (id, name, source, created_at, updated_at) VALUES (?, 'Sinxron', 'sheet', 1, 1)").run(this.maxId + 1);
    }
    return r;
  };
  try {
    const { data } = await api(env, cookie, 'POST', '/leads', { name: 'Qo‘lda', phone: '90 111 22 33' });
    assert.equal(data.ok, true);
  } finally {
    Ingest.prototype.load = orig;
  }
  assert.deepEqual(leads(env).map((l) => l.name).sort(), ['Qo‘lda', 'Sinxron']);
});

test('jadvaldagi bo‘sh katak bot to‘ldirgan maydonni o‘chirmaydi', async () => {
  const env = createEnv();
  const r = row({ Nomi: 'Kafe', Aloqa: '+998901112233' });
  await syncSheet(env, [r]);
  env.DB.raw.prepare("UPDATE leads SET category = 'Kafe', region = 'Buxoro'").run();
  await syncSheet(env, [edit(r, { Holat: 'Yozildi' })]);
  const l = leads(env)[0];
  assert.equal(l.category, 'Kafe');
  assert.equal(l.region, 'Buxoro');
  assert.equal(l.phones, '+998 90 111 22 33');
  assert.equal(l.sheet_status, 'Yozildi');
});

test('"Bu boshqa biznes" va "bazaga qaytarish" keyingi sinxronda bekor bo‘lmaydi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  const a = row({ Nomi: 'A', Aloqa: '+998901110001', Holat: 'Javob berdi' });
  const b = row({ Nomi: 'B', Instagram: '@b_shop' });
  await syncSheet(env, [a, b]);
  const c = row({ Nomi: 'C', Aloqa: '+998901110001', Instagram: '@b_shop', Sana: '2026-12-02' });
  await syncSheet(env, [a, b, c]);
  const la = leads(env).find((l) => l.name === 'A');
  assert.ok(la.dup_of);
  assert.equal(la.in_pipeline, 1);
  await api(env, cookie, 'PATCH', `/leads/${la.id}`, { clear_dup: true });
  await api(env, cookie, 'POST', `/leads/${la.id}/pipeline`, { on: false });
  await syncSheet(env, [edit(a, { Izoh: 'yangi izoh' }), b, edit(c, { Izoh: 'yana' })]);
  const after = leads(env).find((l) => l.id === la.id);
  assert.equal(after.dup_of, null);
  assert.equal(after.in_pipeline, 0);
});

test('kalitlar: ustundagi oddiy so‘zlar va 9 xonali boshqa sonlar kalit emas', () => {
  assert.deepEqual(instagramsOf('topilmadi', { bare: true }), []);
  assert.deepEqual(instagramsOf('Mavjud emas', { bare: true }), []);
  assert.deepEqual(instagramsOf('https://www.instagram.com/foo/ (asosiy)', { bare: true }), ['foo']);
  assert.deepEqual(phonesOf('INN 123456789'), []);
  const keys = keysOfSheetRow({ Nomi: 'X', Instagram: 'Instagram Direct', Telegram: 'yo‘q' });
  assert.deepEqual(keys, []);
});

test('Baza: sahifa raqami noto‘g‘ri bo‘lsa xato bermaydi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  for (const p of ['1e308', '1.5', '-3', 'abc']) {
    const res = await req(env, 'GET', `/api/leads?page=${p}`, { cookie });
    assert.equal(res.status, 200, p);
  }
});

test('lidga keyin aloqa qo‘shish: kalit ham qo‘shiladi, boshqa lidniki qo‘shilmaydi', async () => {
  const env = createEnv();
  const cookie = await login(env, tg);
  const a = (await api(env, cookie, 'POST', '/leads', { name: 'A', phone: '90 111 00 01' })).data.id;
  const b = (await api(env, cookie, 'POST', '/leads', { name: 'B' })).data.id;
  const { data } = await api(env, cookie, 'PATCH', `/leads/${b}`, { name: 'B kafe', add_phone: '90 111 00 01; 90 222 00 02', add_instagram: 'b_kafe' });
  assert.deepEqual(data.conflicts, [a]);
  const lb = leads(env).find((l) => l.id === b);
  assert.equal(lb.name, 'B kafe');
  assert.equal(lb.phones, '+998 90 222 00 02');
  assert.equal(lb.instagram, 'b_kafe');
  const keys = env.DB.raw.prepare('SELECT kind, value FROM contact_keys WHERE lead_id = ? ORDER BY kind').all(b).map((k) => `${k.kind}:${k.value}`);
  assert.deepEqual(keys, ['ig:b_kafe', 'phone:998902220002']);
});

test('crm.miqyos.uz: http so\'rov https ga o\'tadi, https o\'zi ochiladi', async () => {
  const env = createEnv({ ASSETS: { fetch: async () => new Response('sahifa') } });
  const res = await worker.fetch(new Request('http://crm.miqyos.uz/?a=1'), env);
  assert.equal(res.status, 308);
  assert.equal(res.headers.get('location'), 'https://crm.miqyos.uz/?a=1');
  const ok = await worker.fetch(new Request('https://crm.miqyos.uz/'), env);
  assert.equal(await ok.text(), 'sahifa');
});
