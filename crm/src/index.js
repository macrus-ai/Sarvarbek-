// Miqyos CRM — Cloudflare Worker. Marshrutlar:
//   POST /sync/sheet      — agentlar jadvalidan sinxron (Apps Script, kalit bilan), src/sync.js
//   POST /auth/password   — login va parol bilan kirish, src/auth.js
//   POST /auth/request    — Telegram orqali kirish havolasini so'rash (birinchi marta / parol unutilganda)
//   GET  /auth?t=...      — kirish tasdiq sahifasi;  POST /auth — sessiya berish
//   /api/*                — interfeys API (sessiya bilan), src/api.js
//   qolgani               — interfeys fayllari (public/)

import { handleApi } from './api.js';
import { authPage, completeLogin, currentUser, logout, passwordLogin, requestLogin } from './auth.js';
import { armClock, Clock } from './clock.js';
import { handleSheetSync } from './sync.js';
import { json } from './util.js';

export { Clock };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const m = request.method;
    // .uz manzilini brauzer o'zi https ga o'tkazmaydi: parol ochiq yuborilmasin
    if (url.protocol === 'http:' && url.hostname === 'crm.miqyos.uz') {
      url.protocol = 'https:';
      return new Response(null, { status: 308, headers: { location: url.href } });
    }
    try {
      if (pathname === '/sync/sheet' && m === 'POST') {
        const res = await handleSheetSync(request, env);
        if (res.ok) await armClock(env); // eslatma budilnigi to'xtab qolgan bo'lsa, qayta yonadi
        return res;
      }
      if (pathname === '/auth/request' && m === 'POST') {
        if (request.headers.get('origin') !== url.origin) return json({ ok: false }, 403);
        return await requestLogin(request, env);
      }
      if (pathname === '/auth/password' && m === 'POST') {
        if (request.headers.get('origin') !== url.origin) return json({ ok: false }, 403);
        return await passwordLogin(request, env);
      }
      if (pathname === '/auth' && m === 'GET') return authPage(request);
      if (pathname === '/auth' && m === 'POST') return await completeLogin(request, env);
      if (pathname.startsWith('/api/')) {
        const user = await currentUser(request, env);
        if (!user) return json({ ok: false, error: 'login' }, 401);
        if (pathname === '/api/logout' && m === 'POST') return await logout(env, user);
        return await handleApi(request, env, user, url);
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('not found', { status: 404 });
    } catch (e) {
      console.error('crm error:', e?.stack || e);
      return json({ ok: false, error: 'Server xatosi' }, 500);
    }
  }
};
