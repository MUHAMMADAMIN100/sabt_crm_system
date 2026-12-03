import {
  errorFingerprint, errorTelegramText, isClientNoise, normalizePath, sanitizeFeedbackContext,
  shouldNotify, underHourlyCap, validFeedbackImage,
} from './crm-feedback.logic';

// Журнал ошибок и отзывы (03.12.2026).
describe('crm-feedback: шум с сайта не пишем', () => {
  it('обрыв связи, расширения и служебные ошибки — шум', () => {
    expect(isClientNoise('Network Error')).toBe(true);
    expect(isClientNoise('ResizeObserver loop completed with undelivered notifications.')).toBe(true);
    expect(isClientNoise('Script error.')).toBe(true);
    expect(isClientNoise('boom', 'at chrome-extension://abc/x.js:1:1')).toBe(true);
  });

  it('настоящая ошибка — не шум', () => {
    expect(isClientNoise("Cannot read properties of undefined (reading 'amount')")).toBe(false);
  });
});

describe('crm-feedback: одна ошибка — один отпечаток', () => {
  it('разные id в адресе и тексте — та же ошибка', () => {
    const a = errorFingerprint('server', 'Employee 7f3c1d2e-1111-2222-3333-444455556666 not found', '/api/finance/salary/7f3c1d2e-1111-2222-3333-444455556666', 'GET');
    const b = errorFingerprint('server', 'Employee 9a1b2c3d-1111-2222-3333-444455556666 not found', '/api/finance/salary/9a1b2c3d-1111-2222-3333-444455556666?ym=2026-11', 'get');
    expect(a).toBe(b);
    expect(normalizePath('/tasks/123/edit?x=1')).toBe('/tasks/:n/edit');
  });

  it('разное место или источник — разные ошибки', () => {
    expect(errorFingerprint('server', 'x', '/a')).not.toBe(errorFingerprint('server', 'x', '/b'));
    expect(errorFingerprint('server', 'x', '/a')).not.toBe(errorFingerprint('client', 'x', '/a'));
  });
});

describe('crm-feedback: когда писать в Telegram', () => {
  it('новая или вернувшаяся после «Решено» — да, повтор открытой — нет', () => {
    expect(shouldNotify({ inserted: true, prevResolvedAt: null })).toBe(true);
    expect(shouldNotify({ inserted: false, prevResolvedAt: '2026-12-01T10:00:00Z' })).toBe(true);
    expect(shouldNotify({ inserted: false, prevResolvedAt: null })).toBe(false);
  });

  it('не больше 10 сообщений за час', () => {
    const now = Date.parse('2026-12-03T12:00:00Z');
    const sent = Array.from({ length: 10 }, (_, i) => now - i * 60_000).reverse();
    expect(underHourlyCap(sent, now)).toBe(false);
    const old = [now - 2 * 3600_000, ...Array.from({ length: 9 }, () => now - 1000)];
    expect(underHourlyCap(old, now)).toBe(true);
    expect(old).toHaveLength(9);
  });

  it('текст экранирован и со ссылкой на журнал', () => {
    const t = errorTelegramText({ source: 'client', message: '<b>x</b>', path: '/finance', userName: 'Сабрина' }, 'https://crm.webrand.tj/');
    expect(t).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(t).toContain('https://crm.webrand.tj/crm-errors');
    expect(t).toContain('Сабрина');
  });
});

describe('crm-feedback: контекст и скриншот отзыва', () => {
  it('лишние поля отбрасываются, длины режутся', () => {
    const c = sanitizeFeedbackContext({
      path: '/finance/expense/salary', title: 'Зарплата', evil: 'x', viewport: { w: 390, h: 844 },
      recentPaths: Array.from({ length: 15 }, (_, i) => ({ path: `/p${i}` })), recentErrors: ['a', 'b'],
    });
    expect((c as any).evil).toBeUndefined();
    expect(c.path).toBe('/finance/expense/salary');
    expect(c.viewport).toEqual({ w: 390, h: 844 });
    expect(c.recentPaths).toHaveLength(10);
    expect(c.recentPaths?.[9].path).toBe('/p14');
  });

  it('скриншот — только картинка base64 и не больше лимита', () => {
    expect(validFeedbackImage('data:image/jpeg;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(validFeedbackImage('data:text/html;base64,AAAA')).toBeNull();
    expect(validFeedbackImage('javascript:alert(1)')).toBeNull();
    expect(validFeedbackImage(`data:image/png;base64,${'A'.repeat(2_000_001)}`)).toBeNull();
  });
});
