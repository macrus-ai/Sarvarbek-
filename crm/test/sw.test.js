import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// Service worker'ni soxta brauzer ichida ishga tushiradi: signal keladi, bildirishnomalar ro'yxati qaytadi
function browser() {
  const on = {};
  const shown = new Map();
  const due = { at: 1_000_000, reminders: [], new_leads: 0, new_at: null, test_at: null };
  const self = {
    addEventListener: (type, fn) => { on[type] = fn; },
    registration: {
      getNotifications: async () => [...shown.values()],
      showNotification: async (title, o) => { shown.set(o.tag, { title, ...o, close: () => shown.delete(o.tag) }); }
    },
    clients: { matchAll: async () => [], openWindow: async (url) => { self.opened = url; } }
  };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL, Date, Response, fetch: async () => Response.json(due) });
  const fire = async (type, e = {}) => { let p; on[type]({ ...e, waitUntil: (x) => { p = x; } }); await p; };
  const add = (id) => due.reminders.push({ id, lead_id: id * 10, title: 'Qo‘ng‘iroq', lead_name: `Mijoz ${id}`, note: null, due_at: due.at + 600 + id, pushed_at: due.at });
  return { self, due, shown, fire, add, tags: () => [...shown.keys()] };
}

test('3 tagacha eslatma alohida, ko‘pi bitta bildirishnomaga jamlanadi', async () => {
  const b = browser();
  [1, 2, 3].forEach(b.add);
  await b.fire('push');
  assert.deepEqual(b.tags().map((t) => t.split(':')[0]), ['t', 't', 't']);
  b.add(4);
  await b.fire('push');
  assert.deepEqual(b.tags(), ['sum']);
  assert.equal(b.shown.get('sum').title, '4 ta eslatma');
  for (let id = 5; id <= 10; id += 1) b.add(id);
  await b.fire('push');
  assert.deepEqual(b.tags(), ['sum']);
  assert.equal(b.shown.get('sum').title, '10 ta eslatma');
  assert.match(b.shown.get('sum').body, /^\S+ Qo‘ng‘iroq: Mijoz 1\n/);
  assert.match(b.shown.get('sum').body, /va yana 6 ta$/);
  await b.fire('notificationclick', { notification: b.shown.get('sum') });
  assert.equal(b.self.opened, '/#/bugun?eslatma=1');
  assert.deepEqual(b.tags(), []);
});

test('jamlanganiga keyin kelgan bitta eslatma qo‘shiladi, ko‘rilganlari sanalmaydi', async () => {
  const b = browser();
  [1, 2, 3, 4, 5].forEach(b.add);
  await b.fire('push');
  b.due.at += 1200;
  b.due.reminders.shift();
  b.add(6);
  await b.fire('push');
  assert.deepEqual(b.tags(), ['sum']);
  assert.equal(b.shown.get('sum').title, '5 ta eslatma');
  // Ko'pi ko'rib bo'lindi: eski son ekranda qolmaydi, yangilanadi
  b.due.at += 1200;
  b.due.reminders.splice(0, 4);
  b.add(7);
  await b.fire('push');
  assert.deepEqual(b.tags(), ['sum']);
  assert.equal(b.shown.get('sum').title, '2 ta eslatma');
});

test('yopish so‘rovi adminga alohida bildirishnoma bo‘lib chiqadi', async () => {
  const b = browser();
  Object.assign(b.due, { asks: 2, ask_at: b.due.at });
  await b.fire('push');
  assert.deepEqual(b.tags(), ['ask']);
  assert.match(b.shown.get('ask').body, /^2 ta biznes/);
});
