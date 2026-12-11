import {
  countsLeft, datedExpenseLine, expenseLine, expenseMonthKind, expenseMonthTotal, otherExpenseLine,
  payrollTotals, payrollYmForExpense, salaryExpenseLine, salaryPayDate,
} from './expense-month.logic';

// «Расход» по месяцам (11.12.2026): одно правило для карточек, «Всего
// расходов», графика и вида «3 / 6 месяцев / 1 год».
describe('expense-month.logic', () => {
  it('зарплата на «Расходе» месяца — ведомость прошлого месяца, выдают 10-го', () => {
    expect(payrollYmForExpense('2026-12')).toBe('2026-11');
    expect(payrollYmForExpense('2027-01')).toBe('2026-12');
    expect(salaryPayDate('2026-12')).toBe('2026-12-10');
  });

  it('итог ведомости — суммы «Выплачено» и «К выплате» её строк', () => {
    const totals = payrollTotals([
      { paid: 20_000, toPay: 0 },
      { paid: '15000.5', toPay: '4999.5' },
      { paid: 0, toPay: 18_000 },
    ]);
    expect(totals).toEqual({ paid: 35_000.5, toPay: 22_999.5, total: 58_000, count: 3, paidCount: 1 });
  });

  it('зарплата месяца = выплачено + к выплате по ведомости, а не деньги по дате', () => {
    // Ноябрь: аванс 25 000 выдан в ноябре, доплата 33 595 — 10 декабря.
    // По дате в декабре ушло бы только 33 595 (так считала старая карточка).
    const line = salaryExpenseLine('2026-12', { paid: 58_595, toPay: 0 });
    expect(line).toEqual({ fact: 58_595, left: 0, total: 58_595 });
    expect(salaryExpenseLine('2026-12', { paid: 50_000, toPay: 8_595 }))
      .toEqual({ fact: 50_000, left: 8_595, total: 58_595 });
  });

  it('зарплата без строки ведомости — в «оплачено», чтобы деньги не пропали', () => {
    expect(salaryExpenseLine('2026-12', { paid: 1_000, toPay: 0 }, 300)).toEqual({ fact: 1_300, left: 0, total: 1_300 });
  });

  it('ведомость до начала учёта в CRM не даёт «к выплате»', () => {
    expect(salaryExpenseLine('2026-06', { paid: 0, toPay: 40_000 })).toEqual({ fact: 0, left: 0, total: 0 });
    expect(salaryExpenseLine('2026-07', { paid: 0, toPay: 40_000 }).left).toBe(40_000);
  });

  it('аренда, долги, банки: остаток только в текущем и будущих месяцах', () => {
    expect(countsLeft('2026-11', '2026-12')).toBe(false);
    expect(countsLeft('2026-12', '2026-12')).toBe(true);
    expect(datedExpenseLine('2026-11', '2026-12', 4_000, 2_000)).toEqual({ fact: 4_000, left: 0, total: 4_000 });
    expect(datedExpenseLine('2026-12', '2026-12', 4_000, 2_000)).toEqual({ fact: 4_000, left: 2_000, total: 6_000 });
    expect(datedExpenseLine('2027-01', '2026-12', 0, 6_000)).toEqual({ fact: 0, left: 6_000, total: 6_000 });
  });

  it('«Прочее»: потрачено + остаток до плана, перерасход не уходит в минус', () => {
    expect(otherExpenseLine('2026-12', '2026-12', 3_000, 10_000)).toEqual({ fact: 3_000, left: 7_000, total: 10_000 });
    expect(otherExpenseLine('2026-12', '2026-12', 12_000, 10_000)).toEqual({ fact: 12_000, left: 0, total: 12_000 });
    expect(otherExpenseLine('2026-11', '2026-12', 3_000, 10_000)).toEqual({ fact: 3_000, left: 0, total: 3_000 });
  });

  it('«Всего расходов» — сумма статей, по оплаченному и по остатку', () => {
    const lines = {
      salary: expenseLine(58_595, 0),
      rent: expenseLine(8_000, 4_000),
      debts: expenseLine(0, 10_000),
      installments: expenseLine(2_500, 2_500),
      other: expenseLine(3_000, 7_000),
    };
    const total = expenseMonthTotal(lines);
    expect(total).toEqual({ fact: 72_095, left: 23_500, total: 95_595 });
    const sum = Object.values(lines).reduce((s, l) => s + l.total, 0);
    expect(total.total).toBe(sum);
  });

  it('отрицательных частей не бывает', () => {
    expect(expenseLine(-5, -1)).toEqual({ fact: 0, left: 0, total: 0 });
  });

  it('вид месяца для подписей графика', () => {
    expect(expenseMonthKind('2026-11', '2026-12')).toBe('fact');
    expect(expenseMonthKind('2026-12', '2026-12')).toBe('current');
    expect(expenseMonthKind('2027-01', '2026-12')).toBe('plan');
  });
});
