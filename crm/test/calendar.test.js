// Ish kunlari va bayramlar

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { holiday, inWorkHours, isWorkday, loadDaysOff, upcoming } from '../src/calendar.js';
import { slotOf } from '../src/digest.js';
import { distribute } from '../src/operator.js';
import { runRobots } from '../src/robots.js';
import { pullBot } from '../src/sync.js';
import { now, ymdOf } from '../src/util.js';
import { addBotBusiness, api, createEnv, fakeTelegram, login } from './helpers.js';

const tg = fakeTelegram();
after(() => tg.restore());
const DAY = 86400;
const T = (s) => Date.parse(`${s}:00+05:00`) / 1000;

test('bayram, ko‘chirilgan kun va yakshanba ish kuni emas; admin o‘zgartira oladi', () => {
  for (const d of ['2027-01-01', '2027-01-02', '2027-01-03', '2027-03-08', '2027-03-22', '2027-05-10', '2027-09-03', '2027-12-31', '2028-10-01']) assert.equal(isWorkday(T(`${d}T12:00`)), false, d);
  for (const d of ['2027-01-04', '2027-03-09', '2027-03-23', '2028-05-10']) assert.equal(isWorkday(T(`${d}T12:00`)), true, d);
  assert.equal(isWorkday(T('2027-01-02T12:00'), { '2027-01-02': false }), true);
  assert.equal(isWorkday(T('2027-03-09T12:00'), { '2027-03-09': 'Hayit' }), false);
  assert.equal(isWorkday(T('2027-01-03T12:00'), { '2027-01-03': false }), false); // yakshanba baribir dam
  assert.equal(holiday('2027-03-21'), 'Navro‘z');
  assert.equal(inWorkHours(T('2027-03-08T10:00')), false);
  assert.equal(inWorkHours(T('2027-03-09T10:00')), true);
  assert.equal(slotOf(T('2027-03-08T11:00'), {}), null);
  assert.equal(slotOf(T('2027-03-09T11:00'), {}).hour, 11);
  assert.equal(slotOf(T('2027-03-09T11:00'), { '2027-03-09': 'Hayit' }), null);
});

test('sozlama: qo‘shish, ishlaymiz, qaytarish; faqat admin; xato sana rad', async () => {
  const env = createEnv();
  const admin = await login(env, tg);
  const save = (day_off, c = admin) => api(env, c, 'POST', '/settings', { day_off });
  let date = ymdOf(now() + 20 * DAY);
  if (holiday(date)) date = ymdOf(now() + 40 * DAY);
  const r = await save({ date, label: 'Ramazon hayiti' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.days_off.find((x) => x.date === date)?.label, 'Ramazon hayiti');
  assert.equal((await api(env, admin, 'GET', '/me')).data.days_off.some((x) => x.date === date), true);
  await save({ date, work: true }); // ro'yxatda yo'q kun: o'chadi
  assert.equal(date in (await loadDaysOff(env.DB)), false);
  const off = upcoming(now(), {}).find((x) => !x.sunday && x.date > ymdOf(now()));
  await save({ date: off.date, work: true });
  assert.equal(isWorkday(T(`${off.date}T12:00`), await loadDaysOff(env.DB)), true);
  assert.equal(upcoming(now(), await loadDaysOff(env.DB)).find((x) => x.date === off.date).work, true);
  await save({ date: off.date, reset: true });
  assert.equal(isWorkday(T(`${off.date}T12:00`), await loadDaysOff(env.DB)), false);
  for (const d of ['', '2027-02-30', '2020-01-01', '2090-01-01', '__proto__']) assert.equal((await save({ date: d })).status, 400, d);
  env.DB.raw.prepare("UPDATE settings SET value = 'buzuq' WHERE key = 'days_off'").run();
  assert.deepEqual(await loadDaysOff(env.DB), {});
});

test('qo‘shilgan hayit kunida robot va taqsimlash ishlamaydi, ertasiga ishlaydi', async () => {
  const env = createEnv();
  const admin = await login(env, tg);
  const id = Number((await api(env, admin, 'POST', '/users', { name: 'Aziza', login: 'aziza', password: 'aziza-parol-1' })).data.tg_id);
  const day = T('2027-02-16T09:05'); // seshanba
  await addBotBusiness(env, { phone: '+998935550002', registered_at: day - 9 * DAY, access_until: day - 3 * DAY });
  await pullBot(env, day);
  assert.equal((await api(env, admin, 'POST', '/settings', { operator: { tg_id: id, auto_leads: 5, starts: '2027-02-01', bonus: 0 } })).data.error, undefined);
  env.DB.raw.prepare("INSERT INTO settings (key, value) VALUES ('days_off', ?)").run(JSON.stringify({ '2027-02-16': 'Sinov bayrami' }));
  assert.equal(await distribute(env, day), 0);
  assert.equal(await runRobots(env, day), 0);
  assert.equal(await distribute(env, day + DAY), 1);
  assert.equal(await runRobots(env, day + DAY), 1);
});
