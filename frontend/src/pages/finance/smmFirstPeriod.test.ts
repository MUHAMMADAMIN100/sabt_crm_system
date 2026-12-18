import { describe, expect, it } from 'vitest';
import {
  FIRST_PERIOD_ERRORS, cycleDueDate, cycleTariff, dueDateForMonth, firstCycleYm, firstDueOf, firstPeriodError,
  firstPeriodLabel, firstPeriodRange, forecastCyclesIn, hasFirstPeriodRules, isCalendarCycles, isFirstPeriodCycle,
  isStrictDay, monthlyDueDay, nextCycleYm, tariffFor,
} from './smmFirstPeriod';

// SMM: первый неполный месяц и день, когда ждём деньги (18.12.2026).
// Пример владельца: Almusi, договор 14 декабря, тариф 8 300 с.; за 14–31
// декабря — половина, с января — полностью.
const almusi = (over: any = {}) => ({
  tariff: 8300, contractDate: '2026-12-14',
  firstDueDate: null, firstPeriodAmount: null, payDay: null, history: null,
  ...over,
});

describe('первый неполный месяц', () => {
  it('14–31 декабря за 4 150 при тарифе 8 300, с января — 8 300', () => {
    const p = almusi({ firstPeriodAmount: 4150 });
    expect(firstCycleYm(p)).toBe('2026-12');
    expect(cycleTariff(p, '2026-12')).toBe(4150);
    expect(cycleTariff(p, '2027-01')).toBe(8300);
    expect(isFirstPeriodCycle(p, '2026-12')).toBe(true);
    expect(isFirstPeriodCycle(p, '2027-01')).toBe(false);
  });

  it('диапазон: 18 дней из 31, по дням 4 820, половина 4 150', () => {
    const r = firstPeriodRange(almusi())!;
    expect(r).toEqual({ from: '2026-12-14', to: '2026-12-31', days: 18, monthDays: 31, prorata: 4820, half: 4150 });
    expect(firstPeriodLabel(r)).toBe('14–31 декабря');
  });

  it('договор 1-го числа — весь месяц (своя сумма бывает и тогда); без даты — ничего', () => {
    // Ревью 18.12.2026: галочка первого месяца — при любой дате договора.
    expect(firstPeriodRange(almusi({ contractDate: '2026-12-01' })))
      .toEqual({ from: '2026-12-01', to: '2026-12-31', days: 31, monthDays: 31, prorata: 8300, half: 4150 });
    expect(firstPeriodRange(almusi({ contractDate: null }))).toBeNull();
    expect(firstCycleYm(almusi({ contractDate: null }))).toBeNull();
  });

  it('смена тарифа не трогает первый период: история — для остальных месяцев', () => {
    const p = almusi({
      tariff: 9000, firstPeriodAmount: 4150,
      history: [{ changes: [{ field: 'tariff', from: 8300, to: 9000, fromYm: '2026-12' }] }],
    });
    expect(cycleTariff(p, '2026-12')).toBe(4150);
    expect(cycleTariff(p, '2027-01')).toBe(9000);
  });

  it('все поля пусты — как тариф по истории (tariffFor), сроки по договору', () => {
    const history = [{ changes: [{ field: 'tariff', from: 5500, to: 3500, fromYm: '2026-12' }] }];
    const p = almusi({ tariff: 3500, contractDate: '2026-06-05', history });
    expect(hasFirstPeriodRules(p)).toBe(false);
    for (const ym of ['2026-06', '2026-11', '2026-12', '2027-03']) expect(cycleTariff(p, ym)).toBe(tariffFor(p, ym));
    expect(cycleTariff(p, '2026-11')).toBe(5500);
    expect(cycleTariff(p, '2026-12')).toBe(3500);
    expect(firstDueOf(p)).toBe('2026-06-05');
    expect(cycleDueDate(p, '2026-11', 5)).toBe('2026-11-05');
    expect(cycleDueDate(p, '2026-11')).toBeNull();
    // 0 — тоже «полный тариф».
    expect(cycleTariff(almusi({ firstPeriodAmount: 0 }), '2026-12')).toBe(8300);
  });
});

describe('когда ждём деньги', () => {
  it('первый цикл — «Ждём оплату», без неё — день договора; может быть в другом месяце', () => {
    expect(firstDueOf(almusi({ firstDueDate: '2026-12-20' }))).toBe('2026-12-20');
    expect(firstDueOf(almusi())).toBe('2026-12-14');
    const jan = almusi({ firstDueDate: '2027-01-05' });
    expect(cycleDueDate(jan, '2026-12', 14)).toBe('2027-01-05');
    expect(firstCycleYm(jan)).toBe('2026-12');
  });

  it('дальше — payDay каждого месяца; 31-е в коротком месяце — последний день', () => {
    const p = almusi({ payDay: 1 });
    expect(cycleDueDate(p, '2027-01', 14)).toBe('2027-01-01');
    expect(cycleDueDate(almusi({ payDay: 31 }), '2027-02', 14)).toBe('2027-02-28');
    expect(dueDateForMonth('2028-02', 31)).toBe('2028-02-29');
    // Без payDay — прежнее правило (день прошлой оплаты или договора).
    expect(cycleDueDate(almusi(), '2027-01', 14)).toBe('2027-01-14');
  });

  it('прогноз: декабрь 4 150 на «Ждём оплату», январь и дальше 8 300 на 1-е', () => {
    const p = almusi({ firstPeriodAmount: 4150, firstDueDate: '2026-12-20', payDay: 1 });
    expect(forecastCyclesIn(p, '2026-11')).toEqual([]);
    expect(forecastCyclesIn(p, '2026-12')).toEqual([{ ym: '2026-12', date: '2026-12-20', amount: 4150 }]);
    expect(forecastCyclesIn(p, '2027-01')).toEqual([{ ym: '2027-01', date: '2027-01-01', amount: 8300 }]);
    expect(forecastCyclesIn(p, '2027-02')).toEqual([{ ym: '2027-02', date: '2027-02-01', amount: 8300 }]);
  });

  it('прогноз: первую оплату ждём в январе — в январе две оплаты, в декабре ни одной', () => {
    const p = almusi({ firstPeriodAmount: 4150, firstDueDate: '2027-01-05', payDay: 10 });
    expect(forecastCyclesIn(p, '2026-12')).toEqual([]);
    expect(forecastCyclesIn(p, '2027-01')).toEqual([
      { ym: '2026-12', date: '2027-01-05', amount: 4150 },
      { ym: '2027-01', date: '2027-01-10', amount: 8300 },
    ]);
  });
});

// ─── В3: сайт и сервер — одна таблица (ревью 18.12.2026) ──────────────────
// Та же таблица слово в слово — в backend/src/modules/finance/smm-first-period.spec.ts
// (MIRROR_CASES): меняя ответ здесь, меняйте и там. Циклы — декабрь…март,
// прежний день (fallbackDay) — 5-е, следующий цикл — после декабря при оплате
// в январе.
const MIRROR_YMS = ['2026-12', '2027-01', '2027-02', '2027-03'];
const ERR_NO_CONTRACT = 'Укажите дату контракта: без неё «Ждём оплату», сумма первого месяца и день оплаты не действуют';
const MIRROR_CASES: Array<[string, Record<string, any>, Record<string, any>]> = [
  ['Алмоси: 4 150, ждём 20.12, дальше 1-го', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2026-12-20', firstPeriodAmount: 4150, payDay: 1 },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-20', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2026-12-20', '2027-01-01', '2027-02-01', '2027-03-01'] }],
  ['Алмоси: ждём 05.01, без дня оплаты', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2027-01-05', firstPeriodAmount: 4150, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2027-01-05', rules: true, calendar: true, dueDay: 14, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2027-01-05', '2027-01-14', '2027-02-14', '2027-03-14'] }],
  ['ждём 05.01 и день 1 — январь не раньше декабря', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2027-01-05', firstPeriodAmount: 4150, payDay: 1 },
    { firstCycleYm: '2026-12', firstDueOf: '2027-01-05', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2027-01-05', '2027-01-05', '2027-02-01', '2027-03-01'] }],
  ['договор 31.12 без дня оплаты', { tariff: 9300, contractDate: '2026-12-31', firstDueDate: null, firstPeriodAmount: 300, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-31', rules: true, calendar: true, dueDay: 31, error: null, next: '2027-01', amounts: [300, 9300, 9300, 9300], dues: ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31'] }],
  ['день оплаты 31 без суммы', { tariff: 6000, contractDate: '2027-01-15', firstDueDate: null, firstPeriodAmount: null, payDay: 31 },
    { firstCycleYm: '2027-01', firstDueOf: '2027-01-15', rules: true, calendar: true, dueDay: 31, error: null, next: '2027-01', amounts: [6000, 6000, 6000, 6000], dues: ['2026-12-05', '2027-01-15', '2027-02-28', '2027-03-31'] }],
  ['договор 1-го с суммой', { tariff: 8300, contractDate: '2026-12-01', firstDueDate: null, firstPeriodAmount: 5000, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-01', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [5000, 8300, 8300, 8300], dues: ['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01'] }],
  ['только «Ждём оплату»', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2027-01-05', firstPeriodAmount: null, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2027-01-05', rules: true, calendar: true, dueDay: 14, error: null, next: '2027-01', amounts: [8300, 8300, 8300, 8300], dues: ['2027-01-05', '2027-01-14', '2027-02-14', '2027-03-14'] }],
  ['старый без полей', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: null, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: false, calendar: false, dueDay: null, error: null, next: '2027-02', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['старый, тариф сменился', { tariff: 9000, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: 0, payDay: '', history: [{ changes: [{ field: 'tariff', from: 8300, to: 9000, fromYm: '2027-02' }] }] },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: false, calendar: false, dueDay: null, error: null, next: '2027-02', amounts: [8300, 8300, 9000, 9000], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['сумма первого месяца и смена тарифа', { tariff: 9000, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: 4150, payDay: 10, history: [{ changes: [{ field: 'tariff', from: 8300, to: 9000, fromYm: '2027-02' }] }] },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: true, calendar: true, dueDay: 10, error: null, next: '2027-01', amounts: [4150, 8300, 9000, 9000], dues: ['2026-12-14', '2027-01-10', '2027-02-10', '2027-03-10'] }],
  ['строки из базы', { tariff: '8300.00', contractDate: '2026-12-14', firstDueDate: '2026-12-20', firstPeriodAmount: '4150.00', payDay: '1' },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-20', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2026-12-20', '2027-01-01', '2027-02-01', '2027-03-01'] }],
  ['мусор в полях', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2026-12-45', firstPeriodAmount: '4 150', payDay: 32 },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: false, calendar: false, dueDay: null, error: null, next: '2027-02', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['несуществующая дата договора', { tariff: 8300, contractDate: '2026-02-30', firstDueDate: null, firstPeriodAmount: 4150, payDay: null },
    { firstCycleYm: null, firstDueOf: null, rules: true, calendar: false, dueDay: null, error: ERR_NO_CONTRACT, next: '2027-02', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['день оплаты без договора', { tariff: 8300, contractDate: null, firstDueDate: null, firstPeriodAmount: null, payDay: 10 },
    { firstCycleYm: null, firstDueOf: null, rules: true, calendar: true, dueDay: 10, error: ERR_NO_CONTRACT, next: '2027-01', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-10', '2027-01-10', '2027-02-10', '2027-03-10'] }],
  ['«Ждём оплату» раньше договора', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2026-12-10', firstPeriodAmount: null, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-10', rules: true, calendar: true, dueDay: 14, error: 'Дату оплаты нельзя поставить раньше даты договора', next: '2027-01', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-10', '2027-01-14', '2027-02-14', '2027-03-14'] }],
  ['сумма больше тарифа', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: 41500, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: true, calendar: true, dueDay: 14, error: 'Сумма за первый месяц больше тарифа — первый месяц неполный', next: '2027-01', amounts: [41500, 8300, 8300, 8300], dues: ['2026-12-14', '2027-01-14', '2027-02-14', '2027-03-14'] }],
];

describe('сайт и сервер отвечают одинаково (В3)', () => {
  it.each(MIRROR_CASES)('%s', (_name, p, want) => {
    expect({
      firstCycleYm: firstCycleYm(p),
      firstDueOf: firstDueOf(p),
      rules: hasFirstPeriodRules(p),
      calendar: isCalendarCycles(p),
      dueDay: monthlyDueDay(p),
      error: firstPeriodError(p),
      next: nextCycleYm(p, '2026-12', '2027-01'),
      amounts: MIRROR_YMS.map((ym) => cycleTariff(p, ym)),
      dues: MIRROR_YMS.map((ym) => cycleDueDate(p, ym, 5)),
    }).toEqual(want);
  });
});

describe('старые проекты без новых полей — как раньше (тест-сравнение)', () => {
  const shift = (ym: string, d: number) => {
    const [y, m] = ym.split('-').map(Number);
    const x = new Date(Date.UTC(y, m - 1 + d, 1));
    return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const empties = [
    { firstDueDate: null, firstPeriodAmount: null, payDay: null },
    { firstDueDate: undefined, firstPeriodAmount: undefined, payDay: undefined },
    { firstDueDate: '', firstPeriodAmount: '', payDay: '' },
    { firstDueDate: null, firstPeriodAmount: 0, payDay: null },
    { firstDueDate: null, firstPeriodAmount: '0.00', payDay: null },
  ];

  it('сумма — тариф по истории, срок — прежний день, следующий цикл — от max(цикл, якорь)', () => {
    let checks = 0;
    for (const empty of empties) for (const day of [1, 14, 29, 31]) for (const cm of ['2026-02', '2026-12']) {
      const p: any = { tariff: 8300, contractDate: dueDateForMonth(cm, day), history: [{ changes: [{ field: 'tariff', from: 5500, to: 8300, fromYm: '2027-01' }] }], ...empty };
      expect(hasFirstPeriodRules(p)).toBe(false);
      expect(isCalendarCycles(p)).toBe(false);
      expect(firstPeriodError(p)).toBeNull();
      for (let i = -1; i < 14; i++) {
        const ym = shift(cm, i);
        expect(cycleTariff(p, ym)).toBe(tariffFor(p, ym));
        for (const fb of [null, 1, day, 31]) expect(cycleDueDate(p, ym, fb)).toBe(fb ? dueDateForMonth(ym, fb) : null);
        for (const anchorYm of [null, ym, shift(ym, 1)]) expect(nextCycleYm(p, ym, anchorYm)).toBe(shift(anchorYm && anchorYm > ym ? anchorYm : ym, 1));
        checks++;
      }
    }
    expect(checks).toBeGreaterThan(500);
  });
});

describe('январь у клиентов Алмоси и конец месяца (ревью 18.12.2026)', () => {
  it('без дня оплаты, первая оплата 05.01: в январе ждём и декабрь 4 150 (05.01), и январь 8 300 (14.01)', () => {
    const p = almusi({ firstPeriodAmount: 4150, firstDueDate: '2027-01-05', payDay: null });
    expect(forecastCyclesIn(p, '2026-12')).toEqual([]);
    expect(forecastCyclesIn(p, '2027-01')).toEqual([
      { ym: '2026-12', date: '2027-01-05', amount: 4150 },
      { ym: '2027-01', date: '2027-01-14', amount: 8300 },
    ]);
    expect(forecastCyclesIn(p, '2027-02')).toEqual([{ ym: '2027-02', date: '2027-02-14', amount: 8300 }]);
    // Пять клиентов Алмоси — в январе 5 × 8 300 = 41 500 сверх декабрьских 4 150.
    const jan = ['ЛИБОСА', 'РЕСТОРАН', 'СУМБУСА', 'СУПЕРМАРКЕТ', 'ФИКСПАРК']
      .flatMap(() => forecastCyclesIn(p, '2027-01').filter((c) => c.ym === '2027-01'))
      .reduce((s, c) => s + c.amount, 0);
    expect(jan).toBe(41500);
  });

  it('договор 31.12: январь 31-го, февраль 28-го, март снова 31-го', () => {
    const p = almusi({ contractDate: '2026-12-31', firstPeriodAmount: 270 });
    expect(['2027-01', '2027-02', '2027-03', '2027-04'].map((ym) => forecastCyclesIn(p, ym)[0]?.date))
      .toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('ждём 05.01 и день 1: январь к 05.01, а не к 01.01 раньше декабря', () => {
    const p = almusi({ firstPeriodAmount: 4150, firstDueDate: '2027-01-05', payDay: 1 });
    expect(forecastCyclesIn(p, '2027-01')).toEqual([
      { ym: '2026-12', date: '2027-01-05', amount: 4150 },
      { ym: '2027-01', date: '2027-01-05', amount: 8300 },
    ]);
  });
});

describe('проверка карточки — те же тексты, что у сервера', () => {
  it('C, D, K2, H', () => {
    expect(firstPeriodError({ tariff: 8300, contractDate: null, payDay: 10 })).toBe(FIRST_PERIOD_ERRORS.noContract);
    expect(firstPeriodError(almusi({ firstPeriodAmount: 41500 }))).toBe(FIRST_PERIOD_ERRORS.overTariff);
    expect(firstPeriodError(almusi({ firstPeriodAmount: 8300 }))).toBeNull();
    expect(firstPeriodError(almusi({ firstDueDate: '2026-12-10' }))).toBe(FIRST_PERIOD_ERRORS.dueBeforeContract);
    expect(firstPeriodError(almusi(), '2026-12-20T00:00:00Z')).toBe(FIRST_PERIOD_ERRORS.badDueDate);
    expect(firstPeriodError(almusi(), '2026-02-30')).toBe(FIRST_PERIOD_ERRORS.badDueDate);
    expect(firstPeriodError(almusi(), '')).toBeNull();
    expect(isStrictDay('2028-02-29')).toBe(true);
    expect(isStrictDay('2027-02-29')).toBe(false);
  });
});
