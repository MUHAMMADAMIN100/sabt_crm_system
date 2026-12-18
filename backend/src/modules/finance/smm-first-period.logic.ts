/** SMM: первый неполный месяц и день, когда ждём деньги (решение владельца
 *  18.12.2026). Чистая логика без базы — общая для «Финансов» и сроков оплат
 *  менеджеров (smm-control/smm-payments.logic), тесты в smm-first-period.spec.ts.
 *
 *  Владелец: «Клиенты Almusi заключили договор 14 декабря. С 14 по 31 декабря
 *  платят половину денег, а со следующего месяца — полностью. Укажи, когда
 *  деньги нам получать: договор заключён в один день, а деньги получим в
 *  другой».
 *
 *  Три необязательных поля проекта (finance_projects):
 *   • firstDueDate — «Ждём первую оплату»: срок первого цикла (цикл — месяц
 *     даты контракта, даже если деньги ждём в следующем месяце);
 *   • firstPeriodAmount — сумма за первый неполный месяц (NULL/0 — полный тариф);
 *   • payDay — «дальше ждём оплату N-го числа каждого месяца»: циклы после
 *     первого становятся календарными месяцами, срок — N-е число (в коротком
 *     месяце — последний день).
 *  Все три пусты — правила прежние, суммы и сроки не меняются ни на копейку. */

import { ProjectLike, tariffFor } from './project-history.logic';

/** Проект с полями первого периода (сущность или клиент «Финансов»). */
export interface FirstPeriodLike extends ProjectLike {
  contractDate?: string | null;
  firstDueDate?: string | null;
  firstPeriodAmount?: number | string | null;
  payDay?: number | string | null;
}

const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const isoDay = (v: unknown): string | null => {
  if (v == null || v === '') return null;
  const s = String(v).slice(0, 10);
  return ISO_DAY.test(s) ? s : null;
};

function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Дней в месяце 'YYYY-MM'. */
function monthDaysOf(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Дата N-го числа в месяце ym; 31-е в коротком месяце — его последний день. */
export function dueDateForMonth(ym: string, day: number): string {
  return `${ym}-${String(Math.min(Math.max(1, Math.trunc(day)), monthDaysOf(ym))).padStart(2, '0')}`;
}

/** Округление до 10 с. — суммы первого месяца в подсказках формы. */
const round10 = (n: number) => Math.round(n / 10) * 10;

/** «Ждём первую оплату» — ISO-дата или null. */
export function firstDueDateOf(p: Pick<FirstPeriodLike, 'firstDueDate'>): string | null {
  return isoDay(p.firstDueDate);
}

/** Сумма первого неполного месяца; null/0/мусор — полный тариф (null). */
export function firstPeriodAmountOf(p: Pick<FirstPeriodLike, 'firstPeriodAmount'>): number | null {
  const v = r2(p.firstPeriodAmount);
  return v > 0 ? v : null;
}

/** День оплаты 1..31 или null (как раньше: от даты прошлой оплаты). */
export function payDayOf(p: Pick<FirstPeriodLike, 'payDay'>): number | null {
  if (p.payDay == null || p.payDay === '') return null;
  const n = Number(p.payDay);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}

/** Три поля в чистом виде — для ответа API и клиентов сроков оплат. */
export function firstPeriodFields(p: FirstPeriodLike): {
  firstDueDate: string | null; firstPeriodAmount: number | null; payDay: number | null;
} {
  return { firstDueDate: firstDueDateOf(p), firstPeriodAmount: firstPeriodAmountOf(p), payDay: payDayOf(p) };
}

/** Задано ли хоть одно из новых правил. Нет — все расчёты идут по-старому. */
export function hasFirstPeriodRules(p: FirstPeriodLike): boolean {
  return firstDueDateOf(p) != null || firstPeriodAmountOf(p) != null || payDayOf(p) != null;
}

/** Первый цикл — месяц даты контракта ('YYYY-MM') или null. */
export function firstCycleYm(p: Pick<FirstPeriodLike, 'contractDate'>): string | null {
  const d = isoDay(p.contractDate);
  return d ? d.slice(0, 7) : null;
}

/** Сколько клиент должен за цикл ym: в первом цикле — сумма первого
 *  неполного месяца (она важнее истории тарифа), иначе тариф месяца по
 *  истории проекта (tariffFor). Без новых полей — ровно tariffFor. */
export function cycleTariff(p: FirstPeriodLike, ym: string): number {
  const amount = firstPeriodAmountOf(p);
  if (amount != null && ym === firstCycleYm(p)) return amount;
  return tariffFor(p, ym);
}

/** Срок первого цикла: «Ждём первую оплату», иначе дата контракта. */
export function firstDueOf(p: FirstPeriodLike): string | null {
  return firstDueDateOf(p) ?? isoDay(p.contractDate);
}

/** Срок цикла ym по новым правилам: первый цикл — firstDueOf (если правила
 *  заданы), дальше с днём оплаты — его число в месяце ym, иначе прежний день
 *  (fallbackDay — день якоря/договора, его выбирает вызывающий). Без новых
 *  полей — только fallbackDay, как раньше. */
export function cycleDueDate(p: FirstPeriodLike, ym: string, fallbackDay: number | null | undefined): string | null {
  const first = firstCycleYm(p);
  if (first && ym === first && hasFirstPeriodRules(p)) return firstDueOf(p);
  const pd = payDayOf(p);
  if (pd != null && (!first || ym > first)) return dueDateForMonth(ym, pd);
  return fallbackDay ? dueDateForMonth(ym, fallbackDay) : null;
}

/** Следующий цикл после покрытого lastYm. С днём оплаты месяцы календарные —
 *  просто следующий месяц (опоздавшая оплата месяц не пропускает). Без него —
 *  прежнее правило: через месяц от max(последний покрытый цикл, месяц якоря). */
export function nextCycleYm(p: FirstPeriodLike, lastYm: string, anchorYm: string | null): string {
  if (payDayOf(p) != null) return shiftYm(lastYm, 1);
  const base = anchorYm && anchorYm > lastYm ? anchorYm : lastYm;
  return shiftYm(base, 1);
}

export interface FirstPeriodRange {
  /** С дня договора по конец его месяца (ISO). */
  from: string;
  to: string;
  /** Дней в неполном месяце и всего в месяце. */
  days: number;
  monthDays: number;
  /** По дням: тариф × дни / дни месяца, до 10 с. */
  prorata: number;
  /** Половина тарифа, до 10 с. */
  half: number;
}

/** Первый неполный месяц для подсказок формы: 14–31 декабря при тарифе 8 300 —
 *  18 из 31 дня, «по дням» 4 820 с., «половина» 4 150 с. Договор 1-го числа
 *  (или без даты) — неполного месяца нет (null). */
export function firstPeriodRange(p: FirstPeriodLike): FirstPeriodRange | null {
  const from = isoDay(p.contractDate);
  if (!from) return null;
  const day = Number(from.slice(8, 10));
  if (day <= 1) return null;
  const ym = from.slice(0, 7);
  const monthDays = monthDaysOf(ym);
  const days = monthDays - day + 1;
  const tariff = r2(p.tariff);
  return {
    from, to: `${ym}-${String(monthDays).padStart(2, '0')}`, days, monthDays,
    prorata: round10((tariff * days) / monthDays),
    half: round10(tariff / 2),
  };
}

/** Чистка ввода формы: дата (ISO) или null. */
export const normFirstDueDate = (v: unknown): string | null => isoDay(v);
/** Чистка ввода формы: сумма > 0 или null (0 — «полный тариф»). */
export const normFirstPeriodAmount = (v: unknown): number | null =>
  firstPeriodAmountOf({ firstPeriodAmount: v as any });
/** Чистка ввода формы: день 1..31 или null. */
export const normPayDay = (v: unknown): number | null => payDayOf({ payDay: v as any });
