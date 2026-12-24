// CRM "budilnigi": bitta Durable Object, har daqiqada sendDue ni ishga tushiradi.
// Cron emas: bepul tarifda butun akkauntga 5 ta cron beriladi, ular botlarga kerak.
// Zanjir uzilib qolsa, jadval sinxroni (har 10 daqiqa) va obuna so'rovi uni qayta yoqadi (armClock).

import { sendDue } from './push.js';

const TICK = 60 * 1000;

export class Clock {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 1000);
    return new Response('ok');
  }

  async alarm() {
    try {
      await sendDue(this.env);
    } catch (e) {
      console.error('clock error:', e?.message);
    } finally {
      await this.ctx.storage.setAlarm(Date.now() + TICK);
    }
  }
}

export async function armClock(env) {
  if (!env.CLOCK || !env.VAPID_JWK) return;
  try {
    await env.CLOCK.get(env.CLOCK.idFromName('main')).fetch('https://clock/arm');
  } catch (e) {
    console.warn('clock arm failed:', e?.message);
  }
}
