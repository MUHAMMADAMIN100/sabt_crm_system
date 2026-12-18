/** SMM: первый неполный месяц и день, когда ждём деньги (решение владельца
 *  18.12.2026). Чистая логика без базы — общая для «Финансов» и сроков оплат
 *  менеджеров (smm-control/smm-payments.logic), тесты в smm-first-period.spec.ts.
 *  Зеркало на сайте — frontend/src/pages/finance/smmFirstPeriod.ts: меняя
 *  одно, меняйте и другое (общая таблица случаев в обоих тестах).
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
 *   • payDay — «дальше ждём оплату N-го числа каждого месяца».
 *  Все три пусты — правила прежние, суммы и сроки не меняются ни на копейку.
 *
 *  18.12.2026 (ревью): у проекта с новыми правилами циклы после первого —
 *  всегда календарные месяцы: срок — payDay, без него — день договора (в
 *  коротком месяце — последний день: 31-е → 28/29/30, в следующем снова
 *  31-е); от даты оплаты срок не катится. Срок первого обычного месяца не
 *  раньше первой оплаты (max с firstDueDate). Иначе первая оплата в
 *  следующем месяце пропускала январь: у пяти клиентов Алмоси терялось
 *  5 × 8 300 = 41 500 с. Так же и при одной «Ждём оплату» без суммы первого
 *  месяца (решение агента, ревью 18.12.2026). */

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

/** Дней в месяце 'YYYY-MM'. */
function monthDaysOf(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** ISO-дата 'YYYY-MM-DD' или null. Из базы дата бывает с временем — берём
 *  первые 10 знаков; несуществующий день ('2026-02-30', '2026-12-45') — null. */
const isoDay = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  const s = v.slice(0, 10);
  if (!ISO_DAY.test(s)) return null;
  return Number(s.slice(8, 10)) <= monthDaysOf(s.slice(0, 7)) ? s : null;
};

/** Число из ввода: число или строка цифр («4150.00», « 7 »). Остальное
 *  («4 150», «4150,50», true, Infinity) — NaN: так же на сайте. */
const numberOf = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return Number(v);
  return NaN;
};

function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Дата N-го числа в месяце ym; 31-е в коротком месяце — его последний день.
 *  Не число (NaN, undefined) — 1-е: «NaN» в дату не попадает (как на сайте). */
export function dueDateForMonth(ym: string, day: number): string {
  const d = Math.max(1, Math.min(Math.trunc(Number(day)) || 1, monthDaysOf(ym)));
  return `${ym}-${String(d).padStart(2, '0')}`;
}

/** Округление до 10 с. — суммы первого месяца в подсказках формы. */
const round10 = (n: number) => Math.round(n / 10) * 10;

/** «Ждём первую оплату» — ISO-дата или null. */
export function firstDueDateOf(p: Pick<FirstPeriodLike, 'firstDueDate'>): string | null {
  return isoDay(p.firstDueDate);
}

/** Сумма первого неполного месяца; null/0/мусор — полный тариф (null). */
export function firstPeriodAmountOf(p: Pick<FirstPeriodLike, 'firstPeriodAmount'>): number | null {
  const n = numberOf(p.firstPeriodAmount);
  if (!Number.isFinite(n)) return null;
  const v = r2(n);
  return v > 0 ? v : null;
}

/** День оплаты 1..31 или null (как раньше: от даты прошлой оплаты). Не
 *  число (true, '1e1', '15.5') — null. */
export function payDayOf(p: Pick<FirstPeriodLike, 'payDay'>): number | null {
  const v = p.payDay;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d{1,2}\s*$/.test(v) ? Number(v) : NaN;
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

/** День месяца даты договора или null. */
function contractDayOf(p: Pick<FirstPeriodLike, 'contractDate'>): number | null {
  const d = isoDay(p.contractDate);
  return d ? Number(d.slice(8, 10)) : null;
}

/** Число месяца, к которому ждём оплату после первого цикла, если месяцы
 *  календарные: payDay, а без него у проекта с суммой первого месяца или
 *  «Ждём оплату» — день договора (ревью 18.12.2026). null — правил нет, срок
 *  катится от прошлой оплаты, как раньше. */
export function monthlyDueDay(p: FirstPeriodLike): number | null {
  const pd = payDayOf(p);
  if (pd != null) return pd;
  return firstPeriodAmountOf(p) != null || firstDueDateOf(p) != null ? contractDayOf(p) : null;
}

/** Циклы после первого — календарные месяцы (есть payDay, или сумма первого
 *  месяца / «Ждём оплату» с датой договора). */
export function isCalendarCycles(p: FirstPeriodLike): boolean {
  return monthlyDueDay(p) != null;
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
 *  заданы), дальше в календарных месяцах — monthlyDueDay в месяце ym, но не
 *  раньше первой оплаты (договор 14.12, ждём 05.01, payDay 1 — январь к 05.01,
 *  а не к 01.01); иначе прежний день (fallbackDay — день якоря/договора, его
 *  выбирает вызывающий). Без новых полей — только fallbackDay, как раньше. */
export function cycleDueDate(p: FirstPeriodLike, ym: string, fallbackDay: number | null | undefined): string | null {
  const first = firstCycleYm(p);
  if (first && ym === first && hasFirstPeriodRules(p)) return firstDueOf(p);
  const day = monthlyDueDay(p);
  if (day != null && (!first || ym > first)) {
    const due = dueDateForMonth(ym, day);
    const firstDue = first ? firstDueOf(p) : null;
    return firstDue && firstDue > due ? firstDue : due;
  }
  return fallbackDay ? dueDateForMonth(ym, fallbackDay) : null;
}

/** Следующий цикл после покрытого lastYm. В календарных месяцах — просто
 *  следующий месяц (опоздавшая оплата месяц не пропускает). Иначе прежнее
 *  правило: через месяц от max(последний покрытый цикл, месяц якоря). */
export function nextCycleYm(p: FirstPeriodLike, lastYm: string, anchorYm: string | null): string {
  if (isCalendarCycles(p)) return shiftYm(lastYm, 1);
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

/** Первый месяц для подсказок формы: 14–31 декабря при тарифе 8 300 — 18 из
 *  31 дня, «по дням» 4 820 с., «половина» 4 150 с. Договор 1-го числа — весь
 *  месяц (своя сумма первого месяца бывает и тогда — скидка, 18.12.2026). Без
 *  даты — null. */
export function firstPeriodRange(p: FirstPeriodLike): FirstPeriodRange | null {
  const from = isoDay(p.contractDate);
  if (!from) return null;
  const day = Number(from.slice(8, 10));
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

/** Тексты отказов — одни и те же на сервере и в форме (ревью 18.12.2026). */
export const FIRST_PERIOD_ERRORS = {
  noContract: 'Укажите дату контракта: без неё «Ждём оплату», сумма первого месяца и день оплаты не действуют',
  dueBeforeContract: 'Дату оплаты нельзя поставить раньше даты договора',
  overTariff: 'Сумма за первый месяц больше тарифа — первый месяц неполный',
  badDueDate: 'Не понял дату «Ждём оплату»',
} as const;

/** «Ждём оплату» из запроса — строго ГГГГ-ММ-ДД и настоящий день: с временем,
 *  «2026-02-30», «20.12.2026» — нет (ревью 18.12.2026). Пусто — не дата, но и
 *  не ошибка: поле очищают. */
export function isStrictDay(v: unknown): boolean {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && isoDay(v) === v;
}

/** Проверка карточки SMM после правки (ревью 18.12.2026): текст отказа или
 *  null. Поля пусты — проверять нечего (старые проекты как раньше).
 *  rawFirstDueDate — что прислали в «Ждём оплату» (undefined — не присылали). */
export function firstPeriodError(
  p: FirstPeriodLike & { tariff?: unknown },
  rawFirstDueDate?: unknown,
): string | null {
  if (rawFirstDueDate !== undefined && rawFirstDueDate !== null && rawFirstDueDate !== ''
    && !isStrictDay(rawFirstDueDate)) return FIRST_PERIOD_ERRORS.badDueDate;
  if (!hasFirstPeriodRules(p)) return null;
  const contract = isoDay(p.contractDate);
  if (!contract) return FIRST_PERIOD_ERRORS.noContract;
  const due = firstDueDateOf(p);
  if (due && due < contract) return FIRST_PERIOD_ERRORS.dueBeforeContract;
  const amount = firstPeriodAmountOf(p);
  if (amount != null && amount > r2(p.tariff) + 0.005) return FIRST_PERIOD_ERRORS.overTariff;
  return null;
}
