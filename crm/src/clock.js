// CRM "budilnigi": bitta Durable Object, har daqiqada sendDue ni, soat boshida guruh hisobotini,
// har 10 daqiqada operatorga taqsimlash va robotlarni (kuniga bir marta ishlaydi, src/operator.js, src/robots.js) ishga tushiradi.
// Cron emas: bepul tarifda butun akkauntga 5 ta cron beriladi, ular botlarga kerak.
// Zanjir uzilib qolsa, jadval sinxroni (har 10 daqiqa) va obuna so'rovi uni qayta yoqadi (armClock).

import { sendDigest } from './digest.js';
import { distribute } from './operator.js';
import { sendDue } from './push.js';
import { runRobots } from './robots.js';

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
    }
    try {
      // Robotlardan oldin: vazifa yangi mas'ulga qo'yilsin
      if (new Date().getUTCMinutes() % 10 === 1) await distribute(this.env, Math.floor(Date.now() / 1000));
    } catch (e) {
      console.error('distribute error:', e?.message);
    }
    try {
      if (new Date().getUTCMinutes() % 10 === 1) await runRobots(this.env);
    } catch (e) {
      console.error('robots error:', e?.message);
    }
    try {
      // Guruh hisoboti soat boshida. O'xshamasa, jadval sinxroni 10 daqiqada qayta urinadi
      if (new Date().getUTCMinutes() < 3) await sendDigest(this.env);
    } catch (e) {
      console.error('digest error:', e?.name);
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
