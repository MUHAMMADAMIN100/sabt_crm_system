import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  API_ERR_OFFLINE, API_ERR_SERVER, apiErr, formatDate, money, moneyBare, parseAmount, pluralRu, salaryPeriodOf, todayISO,
} from './finlib';

describe('salaryPeriodOf payroll boundary', () => {
  it.each([
    ['2026-08-09', '2026-07'],
    ['2026-08-10', '2026-07'],
    ['2026-08-11', '2026-08'],
    ['2026-07-10', '2026-06'],
    ['2026-07-11', '2026-07'],
  ])('maps %s to payroll period %s', (date, expected) => {
    expect(salaryPeriodOf(date)).toBe(expected);
  });
});

describe('finance Russian copy formatters', () => {
  it('formats a long date in genitive case without a leading zero', () => {
    expect(formatDate('2026-07-28')).toBe('28 июля 2026');
  });

  it.each([[1, '1 проект'], [2, '2 проекта'], [5, '5 проектов'], [21, '21 проект']])(
    'uses the correct plural for %s',
    (count, expected) => expect(pluralRu(count, 'проект', 'проекта', 'проектов')).toBe(expected),
  );
});

// Разделители тысяч и дробной части (15.11.2026): «1,234.56» было 1.234.
describe('parseAmount', () => {
  it.each([
    ['3500', 3500],
    ['3 500', 3500],
    ['3\u00a0500', 3500],
    ['3\u202f500,50', 3500.5],
    ['1 234,56', 1234.56],
    ['1 234.56', 1234.56],
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['1234,5', 1234.5],
    ['1234.5', 1234.5],
    ['1 234', 1234],
    // Ровно три цифры после единственного вида разделителя — тысячи.
    ['1,234', 1234],
    ['1.234', 1234],
    ['1,234,567', 1234567],
    ['1.234.567,8', 1234567.8],
    ['10.500', 10500],
    // Округление до дирамов.
    ['10.1234', 10.12],
    ['10.1250', 10.13],
    ['0,5', 0.5],
    ['3 500 с.', 3500],
    ['1234.', 1234],
  ])('parses %j as %s', (input, expected) => {
    if (Number.isNaN(expected)) expect(parseAmount(input)).toBeNaN();
    else expect(parseAmount(input)).toBe(expected);
  });

  it('refuses to guess malformed three-digit tails instead of scaling money by 1000', () => {
    expect(parseAmount('1234,567')).toBeNaN();
    expect(parseAmount('0.125')).toBeNaN();
  });

  // QA 17.12.2026: хвост после числа — только валюта, иначе «не понял сумму».
  it('accepts a currency suffix but refuses other trailing text', () => {
    expect(parseAmount('3 500 с')).toBe(3500)
    expect(parseAmount('3500 сомони')).toBe(3500)
    expect(parseAmount('3500 TJS')).toBe(3500)
    expect(parseAmount('12abc')).toBeNaN()
    expect(parseAmount('12к')).toBeNaN()
    expect(parseAmount('1 000 + 500')).toBeNaN()
  })

  it('returns NaN for empty and non-numeric input', () => {
    expect(parseAmount('')).toBeNaN();
    expect(parseAmount(null)).toBeNaN();
    expect(parseAmount('abc')).toBeNaN();
    expect(parseAmount(',')).toBeNaN();
  });
});

// «Сегодня» — по Душанбе (UTC+5), а не по поясу браузера (15.11.2026).
describe('todayISO', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('uses the Asia/Dushanbe calendar date', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 20:30 UTC 14.11 — в Душанбе уже 01:30 15.11.
    vi.setSystemTime(new Date('2026-11-14T20:30:00Z'));
    expect(todayISO()).toBe('2026-11-15');
  });
});

// QA 17.12.2026: без ответа сервера — русский текст и «проверьте журнал»,
// чтобы после выкладки (502 ~2 минуты) «Выплатить» не нажимали второй раз.
describe('apiErr', () => {
  it('keeps the server message, string or array', () => {
    expect(apiErr({ response: { status: 400, data: { message: 'Сумма больше остатка' } } })).toBe('Сумма больше остатка');
    expect(apiErr({ response: { status: 400, data: { message: ['Укажите счёт', 'Укажите дату'] } } })).toBe('Укажите счёт, Укажите дату');
  });

  it('no response (network error or timeout) asks to check the journal', () => {
    expect(apiErr({ isAxiosError: true, code: 'ERR_NETWORK', message: 'Network Error', request: {} })).toBe(API_ERR_OFFLINE);
    expect(apiErr({ isAxiosError: true, code: 'ECONNABORTED', message: 'timeout of 90000ms exceeded', request: {} })).toBe(API_ERR_OFFLINE);
  });

  it('5xx without a Russian message: server restart text instead of axios English', () => {
    expect(apiErr({ isAxiosError: true, message: 'Request failed with status code 502', response: { status: 502, data: '' } })).toBe(API_ERR_SERVER);
    expect(apiErr({ response: { status: 502, data: { message: 'Application failed to respond' } } })).toBe(API_ERR_SERVER);
    expect(apiErr({ response: { status: 500, data: { statusCode: 500, message: 'Internal server error' } } })).toBe(API_ERR_SERVER);
  });

  it('5xx with a Russian server message keeps it', () => {
    expect(apiErr({ response: { status: 503, data: { message: 'Идёт восстановление из копии' } } })).toBe('Идёт восстановление из копии');
  });

  it('errors thrown by the page itself keep their text', () => {
    expect(apiErr(new Error('Укажите сумму плана'))).toBe('Укажите сумму плана');
    expect(apiErr(undefined)).toBe('Ошибка');
  });
});

// QA 17.12.2026: money(-0.004) было «-0 с.».
describe('money', () => {
  it('shows amounts that round to zero as a plain zero', () => {
    expect(money(-0.004)).toBe('0\u00a0с.');
    expect(money(0.004, true)).toBe('0\u00a0с.');
    expect(money(-0)).toBe('0\u00a0с.');
    expect(moneyBare(-0.004)).toBe('0');
    expect(money(undefined as unknown as number)).toBe('0\u00a0с.');
  });

  it('formats everything else as before', () => {
    expect(money(1234.5)).toBe('1\u00a0234,5\u00a0с.');
    expect(money(5000, true)).toBe('+5\u00a0000\u00a0с.');
    expect(money(0.01)).toBe('0,01\u00a0с.');
  });
});
