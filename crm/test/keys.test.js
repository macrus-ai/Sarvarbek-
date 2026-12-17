import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emailsOf, instagramsOf, keysOfManual, keysOfSheetRow, phonesOf, telegramsOf, tgIdOf } from '../src/keys.js';

test('telefonlar: bir katakda bir nechta raqam, ortiqcha apostrof, har xil yozilish', () => {
  assert.deepEqual(phonesOf("+998901110001; '+998901110002 (bio)"), ['998901110001', '998901110002']);
  assert.deepEqual(phonesOf('Telefon: 90 123 45 67, +998 (93) 000-84-99'), ['998901234567', '998930008499']);
  assert.deepEqual(phonesOf('901234567'), ['998901234567']);
  // Sana va Telegram ID telefon emas
  assert.deepEqual(phonesOf('2026-12-12, Telegram ID: 1000000001'), []);
  assert.deepEqual(phonesOf(''), []);
});

test('instagram: havoladan va ustundagi @nomdan', () => {
  assert.deepEqual(instagramsOf('https://www.instagram.com/Test__Shop/?hl=ru'), ['test__shop']);
  assert.deepEqual(instagramsOf('https://instagram.com/p/ABC123/'), []);
  assert.deepEqual(instagramsOf('@test_osh.markazi', { bare: true }), ['test_osh.markazi']);
  assert.deepEqual(instagramsOf('@test_osh.markazi'), []);
});

test('telegram: t.me havola va @nom (faqat Telegram ustunida)', () => {
  assert.deepEqual(telegramsOf('http://t.me/test_studio_uz (bio)'), ['test_studio_uz']);
  assert.deepEqual(telegramsOf('t.me/joinchat/xyz'), []);
  assert.deepEqual(telegramsOf('@Test_Menejer', { bare: true }), ['test_menejer']);
});

test('email va Telegram ID', () => {
  assert.deepEqual(emailsOf('team@Test-Kofe.uz yoki info@x.uz'), ['team@test-kofe.uz', 'info@x.uz']);
  assert.equal(tgIdOf('Telegram ID: 123456789'), '123456789');
  assert.equal(tgIdOf('hech narsa'), null);
});

test('jadval qatoridan hamma kalitlar', () => {
  const keys = keysOfSheetRow({
    Nomi: 'Test Mato (@test__shop)',
    Havola: 'https://www.instagram.com/test__shop/',
    Aloqa: "+998901110001; '+998901110002 (bio)",
    Telefon: '+998 90 111 00 01',
    Telegram: '@test_mato',
    Izoh: 'Email: shop@test-mato.uz'
  });
  const ids = keys.map((k) => `${k.kind}:${k.value}`).sort();
  assert.deepEqual(ids, ['email:shop@test-mato.uz', 'ig:test__shop', 'phone:998901110001', 'phone:998901110002', 'tg:test_mato']);
});

test('bot yozgan qator: Aloqa da @username va Izoh da Telegram ID', () => {
  const keys = keysOfSheetRow({ Nomi: 'Kafe', Aloqa: 'Aziz; +998 90 111 22 33; @aziz_cafe', Manba: 'Telegram bot', Izoh: 'Telegram ID: 777001' });
  const ids = keys.map((k) => `${k.kind}:${k.value}`).sort();
  assert.deepEqual(ids, ['phone:998901112233', 'tg:aziz_cafe', 'tgid:777001']);
});

test('qo‘lda kiritilgan: @siz telegram ham qabul qilinadi', () => {
  const keys = keysOfManual({ phone: '90 111 22 33', instagram: 'instagram.com/kafe_uz', telegram: 'kafe_admin' });
  assert.deepEqual(keys.map((k) => `${k.kind}:${k.value}`), ['phone:998901112233', 'ig:kafe_uz', 'tg:kafe_admin']);
});
