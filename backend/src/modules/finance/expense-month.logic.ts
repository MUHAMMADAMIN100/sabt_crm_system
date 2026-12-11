/** «Расход» по месяцам — одно правило для всех видов (11.12.2026).
 *
 *  Владелец 11.12.2026: «на карточке зарплата 41 595, а по факту 58 с чем-то
 *  тысяч; нажимаю внутрь — там другая сумма; график тоже неправильный».
 *  Карточка и график считали деньги, ушедшие на зарплату В МЕСЯЦЕ по дате
 *  (в основном доплата 10-го за прошлый месяц, без авансов, выданных ещё в
 *  прошлом месяце), а внутри открывалась ведомость прошлого месяца.
 *
 *  Правило теперь одно для карточки, страницы внутри, графика, «Всего
 *  расходов» и вида «3 / 6 месяцев / 1 год»:
 *  - Зарплата на «Расходе» месяца M — ведомость за M−1 (её выдают 10-го
 *    числа M): выплачено по ведомости (авансы + выплаты) и ещё к выплате.
 *    Это те же «Выплачено за месяц» и «К выплате за месяц» на странице
 *    ведомости. Владелец думает месяцами начисления. Невыплаченный остаток
 *    ведомости остаётся в своём месяце и в текущий НЕ переносится: он виден
 *    там же, где и внутри — в ведомости своего месяца («К выплате»).
 *  - Остальные статьи — по дате операции (оплачено в месяце) плюс то, что
 *    ещё осталось отдать в текущем и будущих месяцах. В прошлых месяцах
 *    остатка нет: неотданное по долгам и банкам переходит в текущий месяц.
 *  - Месяц = факт + остаток по каждой статье; «Всего» — их сумма.
 *  Деньги (ведомость, «к выплате», снимки, удержания) здесь не меняются —
 *  только то, как «Расход» показывает и складывает. Чистая логика без БД. */

import { SALARY_PAY_DAY, shiftYm } from './installments.logic';

export type ExpenseKey = 'salary' | 'rent' | 'debts' | 'installments' | 'other';
/** Порядок статей — как карточки на странице и линии графика. */
export const EXPENSE_KEYS: ExpenseKey[] = ['salary', 'rent', 'debts', 'installments', 'other'];

/** Статья месяца: оплачено (fact), осталось (left) и всего. */
export interface ExpenseLine { fact: number; left: number; total: number }
export type ExpenseLines = Record<ExpenseKey, ExpenseLine>;

/** Первый месяц учёта в CRM: ведомостей раньше него в CRM нет (Notion). */
export const CRM_PAYROLL_FROM_YM = '2026-06';

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;

/** Зарплата на «Расходе» месяца ym — ведомость за прошлый месяц. */
export function payrollYmForExpense(ym: string): string {
  return shiftYm(ym, -1);
}

/** День выплаты ЗП за прошлый месяц — 10-е число месяца ym. */
export function salaryPayDate(ym: string): string {
  return `${ym}-${String(SALARY_PAY_DAY).padStart(2, '0')}`;
}

/** Строка ведомости — только то, что нужно «Расходу». */
export interface PayrollRowLike { paid: number | string; toPay: number | string }

export interface PayrollTotals {
  /** Выплачено по ведомости (авансы + выплаты) — «Выплачено за месяц». */
  paid: number;
  /** Ещё к выплате — «К выплате за месяц». */
  toPay: number;
  total: number;
  count: number;
  /** Сколько строк уже выплачены целиком. */
  paidCount: number;
}

/** Итог ведомости — суммы тех же строк, что видит владелец внутри. */
export function payrollTotals(rows: PayrollRowLike[]): PayrollTotals {
  let paid = 0;
  let toPay = 0;
  let paidCount = 0;
  for (const row of rows) {
    const rowPaid = Number(row.paid) || 0;
    const rowToPay = Number(row.toPay) || 0;
    paid += rowPaid;
    toPay += rowToPay;
    if (rowToPay <= 0.005) paidCount++;
  }
  paid = r2(paid);
  toPay = r2(toPay);
  return { paid, toPay, total: r2(paid + toPay), count: rows.length, paidCount };
}

/** Статья: оплачено + осталось. Отрицательных частей не бывает. */
export function expenseLine(fact: number, left: number): ExpenseLine {
  const f = r2(Math.max(0, Number(fact) || 0));
  const l = r2(Math.max(0, Number(left) || 0));
  return { fact: f, left: l, total: r2(f + l) };
}

/** Считается ли остаток в месяце: только текущий и будущие. */
export function countsLeft(ym: string, currentYm: string): boolean {
  return ym >= currentYm;
}

/** Зарплата месяца ym: ведомость за прошлый месяц (выплачено + к выплате)
 *  и зарплата вне ведомости (outsidePayroll): операции без сотрудника,
 *  ушедшие в ym, и выплаты за прошлый месяц сотруднику без строки в нём
 *  (уволен раньше, удалён). Их нет ни в одной ведомости — без них деньги
 *  пропали бы из «Расхода». Ведомости до начала учёта в CRM в CRM не
 *  велись — их «к выплате» не считаем. */
export function salaryExpenseLine(
  ym: string,
  payroll: Pick<PayrollTotals, 'paid' | 'toPay'>,
  outsidePayroll = 0,
): ExpenseLine {
  const tracked = payrollYmForExpense(ym) >= CRM_PAYROLL_FROM_YM;
  return expenseLine(payroll.paid + (Number(outsidePayroll) || 0), tracked ? payroll.toPay : 0);
}

/** «Прочее»: потрачено + сколько ещё по плану (своя цифра на месяц или
 *  среднее) — только в текущем и будущих месяцах. */
export function otherExpenseLine(ym: string, currentYm: string, spent: number, estimate: number): ExpenseLine {
  const left = countsLeft(ym, currentYm) ? Math.max(0, (Number(estimate) || 0) - (Number(spent) || 0)) : 0;
  return expenseLine(spent, left);
}

/** Статья с известным остатком (аренда, долги, банки): в прошлых месяцах
 *  только оплаченное. */
export function datedExpenseLine(ym: string, currentYm: string, spent: number, left: number): ExpenseLine {
  return expenseLine(spent, countsLeft(ym, currentYm) ? left : 0);
}

/** «Всего расходов» за месяц — сумма статей. */
export function expenseMonthTotal(lines: ExpenseLines): ExpenseLine {
  let fact = 0;
  let left = 0;
  for (const key of EXPENSE_KEYS) {
    fact += Number(lines[key]?.fact) || 0;
    left += Number(lines[key]?.left) || 0;
  }
  return expenseLine(fact, left);
}

/** Вид месяца для подписей и графика. */
export function expenseMonthKind(ym: string, currentYm: string): 'fact' | 'current' | 'plan' {
  return ym < currentYm ? 'fact' : ym === currentYm ? 'current' : 'plan';
}
