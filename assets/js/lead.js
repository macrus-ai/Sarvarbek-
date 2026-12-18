/* Miqyos — "Reklama arizasi" formasi (biznes.html#ariza).
   Ariza botning ochiq API'siga ketadi: POST <apiBase>/public/lead (bot/src/lead.js).
   Bot uni bazaga yozadi va bizneslar guruhiga yuboradi, menejer qo'ng'iroq qiladi.
   Spamga qarshi: tuzoq maydon (website) va to'ldirish vaqti (t, ms) — server ikkalasini tekshiradi. */
(() => {
  const form = document.getElementById('lead-form');
  if (!form) return;

  const CONFIG = window.OVOZA_CONFIG || {};
  const API = String(CONFIG.apiBase || '').replace(/\/+$/, '');
  const opened = Date.now();
  const status = document.getElementById('lead-status');
  const done = document.getElementById('lead-done');
  const button = form.querySelector('button[type="submit"]');

  const TEXT = {
    uz: {
      sending: 'Yuborilmoqda…',
      name: 'Ismingizni yozing.',
      phone: 'Telefon raqamini +998 90 123 45 67 ko‘rinishida yozing.',
      business: 'Biznes nomini yozing.',
      product: 'Nimani reklama qilmoqchi ekaningizni qisqacha yozing.',
      telegram: 'Telegram username’ni @username ko‘rinishida yozing yoki bo‘sh qoldiring.',
      too_long: 'Matn juda uzun. Qisqartiring.',
      rate: 'Ko‘p ariza yuborildi. 10 daqiqadan keyin urinib ko‘ring yoki +998 93 000 84 99 ga qo‘ng‘iroq qiling.',
      fail: 'Yuborib bo‘lmadi. Internetni tekshiring yoki @Miqyos_menejer ga yozing.'
    },
    ru: {
      sending: 'Отправляем…',
      name: 'Укажите имя.',
      phone: 'Укажите номер в формате +998 90 123 45 67.',
      business: 'Укажите название бизнеса.',
      product: 'Коротко напишите, что хотите рекламировать.',
      telegram: 'Укажите Telegram в формате @username или оставьте пустым.',
      too_long: 'Текст слишком длинный. Сократите его.',
      rate: 'Отправлено слишком много заявок. Попробуйте через 10 минут или позвоните +998 93 000 84 99.',
      fail: 'Не удалось отправить. Проверьте интернет или напишите @Miqyos_menejer.'
    }
  };
  const lang = () => (document.documentElement.lang === 'ru' ? 'ru' : 'uz');
  const t = (key) => TEXT[lang()][key] || TEXT[lang()].fail;

  // Telefon: 9 raqam yoki 998 bilan 12 raqam (server ham shunday tekshiradi)
  const phoneOk = (v) => {
    const d = String(v).replace(/\D/g, '');
    return d.length === 9 || (d.length === 12 && d.startsWith('998'));
  };
  const tgOk = (v) => !v || /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v.trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^t\.me\//i, ''));

  function showError(field, key) {
    form.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
    status.className = 'lead-status is-error';
    status.textContent = t(key || field);
    const input = field && form.elements.namedItem(field);
    if (input && input.focus) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  }

  function check(data) {
    if (data.name.length < 2) return 'name';
    if (!phoneOk(data.phone)) return 'phone';
    if (data.business.length < 2) return 'business';
    if (data.product.length < 3) return 'product';
    if (!tgOk(data.telegram)) return 'telegram';
    return null;
  }

  form.addEventListener('input', (e) => e.target.removeAttribute('aria-invalid'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    const f = (n) => form.elements.namedItem(n).value;
    const data = {
      name: f('name').trim(),
      phone: f('phone').trim(),
      business: f('business').trim(),
      product: f('product').trim(),
      deal: (form.querySelector('input[name="deal"]:checked') || {}).value || 'unsure',
      telegram: f('telegram').trim(),
      website: f('website'),
      t: Date.now() - opened,
      lang: lang()
    };
    const bad = check(data);
    if (bad) return showError(bad);

    button.disabled = true;
    status.className = 'lead-status';
    status.textContent = t('sending');
    try {
      const res = await fetch(`${API}/public/lead`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data)
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) {
        form.hidden = true;
        done.hidden = false;
        done.focus();
        return;
      }
      if (out.error === 'rate') return showError(null, 'rate');
      if (out.error === 'too_long') return showError(out.field, 'too_long');
      if (out.field) return showError(out.field);
      showError(null, 'fail');
    } catch {
      showError(null, 'fail');
    } finally {
      button.disabled = false;
    }
  });
})();
