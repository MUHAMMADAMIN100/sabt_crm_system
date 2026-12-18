import { describe, expect, it } from 'vitest';
import {
  cycleDueDate, cycleTariff, dueDateForMonth, firstCycleYm, firstDueOf, firstPeriodLabel, firstPeriodRange,
  forecastCyclesIn, hasFirstPeriodRules, isFirstPeriodCycle, tariffFor,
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

  it('договор 1-го числа или без даты — неполного месяца нет', () => {
    expect(firstPeriodRange(almusi({ contractDate: '2026-12-01' }))).toBeNull();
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
