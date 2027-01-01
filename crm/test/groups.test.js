// Soha va viloyat guruhlari

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { SECTORS } from '../../bot/src/constants.js';
import { AREAS, areaOf, SECTOR_GROUPS, sectorOf } from '../src/groups.js';
import { distribute } from '../src/operator.js';
import { backfillSearch, pullBot } from '../src/sync.js';
import { addBotBusiness, api, createEnv, fakeTelegram, login, req, sheetRow, syncSheet } from './helpers.js';

const tg = fakeTelegram();
after(() => tg.restore());
const MON = Date.UTC(2027, 0, 4, 4, 1) / 1000;
const DAY = 86400;

test('erkin yozilgan soha guruhga tushadi', () => {
  const cases = {
    cafe: ['Kafe', 'Milliy taomlar restorani', 'Kofeyna', 'Fast-fud / burger', 'Uy taomlari', 'Oilaviy restoran', 'Baliq restorani'],
    grocery: ['Qandolatchilik (tortlar)', 'Uy qandolatchiligi', 'Oziq-ovqat do‘koni', 'Novvoyxona'],
    beauty: ['Go‘zallik saloni', "Go'zallik saloni", 'Barbershop (erkaklar soch turmagi)', 'Kosmetika do‘koni', 'Spa va massaj'],
    fashion: ['Ayollar kiyimi', 'Erkaklar poyabzali', 'Zargarlik', 'Sport kiyimlari', 'Kiyim (ayollar, bolalar)'],
    kids: ['Bolalar kiyimi', 'Kiyim (asosan bolalar)', 'O‘yinchoqlar'],
    sport: ['Fitnes / trenajyor zali', 'Ayollar fitnes klubi', 'Yoga studiyasi'],
    health: ['Stomatologiya', 'Klinika'],
    education: ['Ta’lim / tikuvchilik kurslari', 'O‘quv markazi', 'Kitob do‘koni'],
    home: ['Mebel', 'Uy tekstili', 'Uy-ro‘zg‘or buyumlari'],
    gifts: ['Gul do‘koni', 'Handmade / sovg‘a'],
    leisure: ['Dam olish maskani', 'Turizm / tog‘ turlari', 'Mehmonxona / spa'],
    services: ['Fotostudiya', 'Avtomoyka'],
    other: ['', null, 'Boshqa', 'Xyz']
  };
  for (const [id, list] of Object.entries(cases)) for (const x of list) assert.equal(sectorOf(x), id, String(x));
});

test('bot turlari va guruh nomlari o‘z guruhida; hamma guruh ro‘yxatda bor', () => {
  const ids = new Set(SECTOR_GROUPS.map((g) => g.id));
  for (const g of SECTOR_GROUPS) assert.equal(sectorOf(g.label), g.id);
  for (const s of SECTORS) for (const c of s.items) {
    assert.ok(ids.has(sectorOf(c.uz)), c.uz);
    if (s.id !== 'g_other') assert.notEqual(sectorOf(c.uz), 'other', c.uz);
  }
  for (const a of AREAS) assert.equal(areaOf(a.label), a.id, a.label);
});

test('viloyat: shahar va tuman o‘z viloyatiga, onlayn va noma’lum bo‘sh', () => {
  const cases = { Toshkent: 'tashkent_city', 'Toshkent viloyati': 'tashkent', Chirchiq: 'tashkent', 'Qo‘qon, Farg‘ona viloyati': 'fergana', Nukus: 'karakalpakstan', Urganch: 'khorezm', Qarshi: 'kashkadarya', Onlayn: null, Aniqlanmagan: null };
  for (const [x, id] of Object.entries(cases)) assert.equal(areaOf(x), id, x);
  assert.equal(areaOf(null), null);
});

test('guruh sinxron, qo‘lda tahrir va to‘ldirishda yoziladi; filtrlar va aloqasizlar', async () => {
  const env = createEnv();
  const raw = env.DB.raw;
  const admin = await login(env, tg);
  const rows = [
    sheetRow({ Nomi: 'Birinchi', Soha: 'Kafe', Viloyat: 'Toshkent', Aloqa: '+998901112233' }),
    sheetRow({ Nomi: 'Ikkinchi', Soha: 'Ayollar kiyimi', Viloyat: 'Qo‘qon', Aloqa: '', Havola: '', Instagram: '' })
  ];
  await syncSheet(env, rows);
  const row = (n) => raw.prepare('SELECT id, sector, area, category FROM leads WHERE name = ?').get(n);
  assert.equal(row('Birinchi').sector, 'cafe');
  assert.equal(row('Ikkinchi').area, 'fergana');
  const find = async (q) => (await api(env, admin, 'GET', `/leads?${q}`)).data.leads.map((l) => l.name);
  assert.deepEqual(await find('sector=cafe'), ['Birinchi']);
  assert.deepEqual(await find('area=fergana'), ['Ikkinchi']);
  assert.deepEqual(await find('reach=0'), ['Ikkinchi']);
  assert.deepEqual(await find('reach=phone'), ['Birinchi']);

  await api(env, admin, 'PATCH', `/leads/${row('Birinchi').id}`, { category: 'Mebel', region: 'Onlayn' });
  await syncSheet(env, rows); // qo'lda tuzatilgan soha sinxrondan keyin ham qoladi
  assert.equal(row('Birinchi').category, 'Mebel');
  assert.equal(row('Birinchi').sector, 'home');
  assert.equal(row('Birinchi').area, null);
  assert.deepEqual(await find('area=-'), ['Birinchi']);

  raw.exec("UPDATE leads SET sector = NULL, area = NULL; DELETE FROM settings WHERE key = 'search_backfill'");
  await backfillSearch(env.DB);
  assert.equal(row('Birinchi').sector, 'home');
  assert.equal(row('Ikkinchi').area, 'fergana');
});

test('birlashtirishda soha to‘ldirilsa, guruh ham yangilanadi', async () => {
  const env = createEnv();
  const admin = await login(env, tg);
  const mk = async (b) => (await api(env, admin, 'POST', '/leads', { source: 'call', ...b })).data.id;
  const a = await mk({ name: 'Asosiy', phone: '+998901110001' });
  const b = await mk({ name: 'Nusxa', phone: '+998901110002', category: 'Gul do‘koni', region: 'Buxoro' });
  env.DB.raw.prepare('UPDATE leads SET dup_of = ? WHERE id = ?').run(a, b);
  const r = await api(env, admin, 'POST', `/leads/${a}/merge`, { other: b, confirm: true });
  const l = env.DB.raw.prepare('SELECT sector, area FROM leads WHERE name = ?').get('Asosiy');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual({ ...l }, { sector: 'gifts', area: 'bukhara' });
});

test('taqsimlash: bot biznesi birinchi, keyin tanlangan soha va viloyat, tugasa boshqasi; navbat soha bo‘yicha', async () => {
  const env = createEnv();
  const raw = env.DB.raw;
  const admin = await login(env, tg);
  const id = Number((await api(env, admin, 'POST', '/users', { name: 'Aziza', login: 'aziza', password: 'aziza-parol-1' })).data.tg_id);
  const res = await req(env, 'POST', '/auth/password', { body: { login: 'aziza', password: 'aziza-parol-1' } });
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  const mk = (n, Soha, Viloyat, day) => sheetRow({ Sana: `2026-12-${day}`, Nomi: n, Soha, Viloyat, Aloqa: `+9989011130${day}`, Holat: 'Yangi' });
  await syncSheet(env, [mk('Kafe T', 'Kafe', 'Toshkent', 10), mk('Kafe B', 'Kafe', 'Buxoro', 11), mk('Kiyim', 'Kiyim', 'Buxoro', 20), mk('Mebel', 'Mebel', 'Toshkent', 21)]);
  await addBotBusiness(env, { company: 'Botdan', category: 'beauty', phone: '+998935550001', registered_at: MON - 9 * DAY, access_until: MON - 3 * DAY });
  await pullBot(env, MON);
  const terms = { tg_id: id, auto_leads: 4, starts: '2027-01-04', bonus: 0, sector: 'cafe', area: 'tashkent_city' };
  const set = (f) => api(env, admin, 'POST', '/settings', { operator: { ...terms, ...f } });
  assert.equal((await set({ sector: 'yo‘q' })).status, 400);
  assert.equal((await set({ area: 'yo‘q' })).status, 400);
  assert.equal((await set({})).status, 200);
  const s = (await api(env, admin, 'GET', '/settings')).data;
  assert.equal(s.operators[0].sector, 'cafe');
  assert.equal(s.cold.find((x) => x.sector === 'cafe' && x.area === 'bukhara').n, 1);
  assert.equal(await distribute(env, MON), 4);
  const mine = raw.prepare('SELECT name FROM leads WHERE owner_id = ?').all(id).map((l) => l.name).sort();
  assert.deepEqual(mine, ['Botdan', 'Kafe B', 'Kafe T', 'Mebel']); // Mebel: kafe tugadi, Toshkentdagisi oldin
  const order = [];
  for (let i = 0; i < 4; i += 1) {
    const { card } = (await api(env, cookie, 'POST', '/queue/next', {})).data;
    order.push(card.lead.name);
    raw.prepare('UPDATE leads SET last_contact_at = 1 WHERE id = ?').run(card.lead.id);
  }
  assert.deepEqual(order, ['Botdan', 'Kafe B', 'Kafe T', 'Mebel']);
  assert.equal((await api(env, cookie, 'GET', '/settings')).data.cold, null); // xodimga bazaning soni ko'rinmaydi
});
