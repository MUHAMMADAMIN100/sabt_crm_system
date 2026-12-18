// SMM: первый неполный месяц и день, когда ждём деньги (18.12.2026).
//
// Владелец: «Клиенты Almusi заключили договор 14 декабря. С 14 по 31 декабря
// платят половину денег, а со следующего месяца — полностью. Укажи, когда
// деньги нам получать: договор заключён в один день, а деньги получим в
// другой».
//
// Зеркало серверной логики (backend/src/modules/finance/smm-first-period.logic):
// меняя одно, меняйте и другое — общая таблица случаев в smmFirstPeriod.test.ts
// и smm-first-period.spec.ts. Новые поля проекта необязательны — когда все
// три пусты, суммы и сроки те же, что раньше (тариф по истории, срок по дню
// договора).
//
// 18.12.2026 (ревью): у проекта с новыми правилами циклы после первого —
// всегда календарные месяцы (payDay, без него — день договора; 31-е в коротком
// месяце — его последний день); срок первого обычного месяца не раньше первой
// оплаты. Иначе первая оплата в следующем месяце пропускала январь (у пяти
// клиентов Алмоси — 41 500 с.).

export interface TariffChangeLike {
  field: string;
  from: unknown;
  to: unknown;
  fromYm?: string | null;
}

export interface FirstPeriodProject {
  tariff?: number | string | null;
  contractDate?: string | null;
  /** «Ждём первую оплату» — дата ('YYYY-MM-DD'). Пусто — день договора. */
  firstDueDate?: string | null;
  /** Сумма за первый неполный месяц (месяц договора). Пусто/0 — полный тариф. */
  firstPeriodAmount?: number | string | null;
  /** «Дальше ждём оплату N-го числа каждого месяца». Пусто — как раньше. */
  payDay?: number | string | null;
  /** История карточки проекта: смена тарифа с месяца fromYm. */
  history?: Array<{ changes?: TariffChangeLike[] | null } | null> | null;
}

const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const SHORT = ['янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.'];

const monthDaysOf = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
/** ISO-дата 'YYYY-MM-DD' или null — как isoDay на сервере (18.12.2026):
 *  '2026-13-45' и '2026-02-30' — null. */
const dateOf = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  const s = v.slice(0, 10);
  if (!ISO_DAY.test(s)) return null;
  return Number(s.slice(8, 10)) <= monthDaysOf(s.slice(0, 7)) ? s : null;
};
/** Число из ввода, как на сервере: число или строка цифр; остальное — NaN. */
const numberOf = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return Number(v);
  return NaN;
};
const shiftYmLocal = (ym: string, delta: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Округление до 10 с.: 4 819,35 → 4 820. */
const round10 = (n: number) => Math.round(n / 10) * 10;

/** Тариф цикла ym по истории проекта (как tariffFor на сервере): последнее
 *  изменение, которое уже действует в этом месяце; раньше всех изменений —
 *  тариф до первого из них. Без истории — текущий тариф. */
export function tariffFor(p: FirstPeriodProject, ym: string): number {
  const changes = (p.history || [])
    .flatMap((h) => (h?.changes || []).filter((c) => c?.field === 'tariff' && YM_RE.test(String(c.fromYm || ''))));
  if (!changes.length) return r2(p.tariff);
  let value: number | null = null;
  for (const c of changes) if (String(c.fromYm) <= ym) value = Number(c.to);
  return r2(value ?? changes[0].from);
}

/** Месяц первого цикла — месяц даты договора ('YYYY-MM'), или null. */
export function firstCycleYm(p: FirstPeriodProject): string | null {
  const d = dateOf(p.contractDate);
  return d ? d.slice(0, 7) : null;
}

/** Сумма за первый неполный месяц, если она задана (> 0 после округления
 *  до дирама), иначе null — как на сервере (0.004 — null, а не 0). */
export function firstPeriodAmountOf(p: FirstPeriodProject): number | null {
  const n = numberOf(p.firstPeriodAmount);
  if (!Number.isFinite(n)) return null;
  const v = r2(n);
  return v > 0 ? v : null;
}

/** Сколько ждём за цикл ym: в первом цикле — сумма первого неполного месяца
 *  (она важнее истории тарифа), иначе тариф этого месяца по истории. */
export function cycleTariff(p: FirstPeriodProject, ym: string): number {
  const first = firstPeriodAmountOf(p);
  if (first !== null && ym === firstCycleYm(p)) return first;
  return tariffFor(p, ym);
}

/** Срок первой оплаты: «Ждём оплату», иначе день договора. Может быть в
 *  другом месяце — цикл всё равно месяц договора. */
export function firstDueOf(p: FirstPeriodProject): string | null {
  return dateOf(p.firstDueDate) ?? dateOf(p.contractDate);
}

/** Дата N-го числа в месяце ym; 31-е в коротком месяце → последний день. */
export function dueDateForMonth(ym: string, day: number): string {
  const d = Math.max(1, Math.min(Math.trunc(Number(day)) || 1, monthDaysOf(ym)));
  return `${ym}-${String(d).padStart(2, '0')}`;
}

/** День оплаты «каждый месяц» (1..31), или null. Не число (true, '1e1',
 *  '15.5') — null, как на сервере. */
export function payDayOf(p: FirstPeriodProject): number | null {
  const v = p.payDay;
  const d = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d{1,2}\s*$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(d) && d >= 1 && d <= 31 ? d : null;
}

/** Число месяца, к которому ждём оплату после первого цикла в календарных
 *  месяцах: payDay, а без него у проекта с суммой первого месяца или «Ждём
 *  оплату» — день договора. null — срок катится от прошлой оплаты (как на
 *  сервере). */
export function monthlyDueDay(p: FirstPeriodProject): number | null {
  const pd = payDayOf(p);
  if (pd !== null) return pd;
  const d = dateOf(p.contractDate);
  return (firstPeriodAmountOf(p) !== null || dateOf(p.firstDueDate) !== null) && d ? Number(d.slice(8, 10)) : null;
}

/** Циклы после первого — календарные месяцы. */
export function isCalendarCycles(p: FirstPeriodProject): boolean {
  return monthlyDueDay(p) !== null;
}

/** Следующий цикл после покрытого lastYm — как nextCycleYm на сервере. */
export function nextCycleYm(p: FirstPeriodProject, lastYm: string, anchorYm: string | null): string {
  if (isCalendarCycles(p)) return shiftYmLocal(lastYm, 1);
  return shiftYmLocal(anchorYm && anchorYm > lastYm ? anchorYm : lastYm, 1);
}

/** Заданы ли у проекта новые правила (хотя бы одно поле). Без них всё
 *  считается по-старому. */
export function hasFirstPeriodRules(p: FirstPeriodProject): boolean {
  return firstPeriodAmountOf(p) !== null || !!dateOf(p.firstDueDate) || payDayOf(p) !== null;
}

/** Срок цикла ym: первый цикл (если правила заданы) — firstDueOf; после
 *  него в календарных месяцах — monthlyDueDay этого месяца, но не раньше
 *  первой оплаты (ждём 05.01, payDay 1 — январь к 05.01); иначе прежнее
 *  правило (fallbackDay: день прошлой оплаты или договора); его тоже нет —
 *  null. Как на сервере. */
export function cycleDueDate(p: FirstPeriodProject, ym: string, fallbackDay?: number | null): string | null {
  const first = firstCycleYm(p);
  if (first && ym === first && hasFirstPeriodRules(p)) return firstDueOf(p);
  const day = monthlyDueDay(p);
  if (day !== null && (!first || ym > first)) {
    const due = dueDateForMonth(ym, day);
    const firstDue = first ? firstDueOf(p) : null;
    return firstDue && firstDue > due ? firstDue : due;
  }
  return fallbackDay ? dueDateForMonth(ym, fallbackDay) : null;
}

export interface FirstPeriodRange {
  /** С дня договора… */
  from: string;
  /** …по последний день его месяца. */
  to: string;
  /** Дней в первом периоде (включительно). */
  days: number;
  /** Дней в месяце договора. */
  monthDays: number;
  /** По дням: тариф × days / monthDays, до 10 с. */
  prorata: number;
  /** Половина тарифа, до 10 с. */
  half: number;
}

/** Первый месяц: с дня договора по конец месяца. Договор 1-го числа — весь
 *  месяц (своя сумма первого месяца бывает и тогда — скидка, 18.12.2026).
 *  Без даты — null. */
export function firstPeriodRange(p: FirstPeriodProject): FirstPeriodRange | null {
  const from = dateOf(p.contractDate);
  if (!from) return null;
  const day = Number(from.slice(8, 10));
  const ym = from.slice(0, 7);
  const monthDays = monthDaysOf(ym);
  const days = monthDays - day + 1;
  const tariff = r2(p.tariff);
  return {
    from, to: dueDateForMonth(ym, monthDays), days, monthDays,
    prorata: round10((tariff * days) / monthDays),
    half: round10(tariff / 2),
  };
}

/** «14–31 декабря» — для подписи поля суммы. */
export function firstPeriodLabel(r: FirstPeriodRange): string {
  return `${Number(r.from.slice(8, 10))}–${Number(r.to.slice(8, 10))} ${GEN[Number(r.from.slice(5, 7)) - 1] ?? ''}`.trim();
}

/** «14–31 дек.» — коротко, для строки таблицы. */
export function firstPeriodShort(r: FirstPeriodRange): string {
  return `${Number(r.from.slice(8, 10))}–${Number(r.to.slice(8, 10))} ${SHORT[Number(r.from.slice(5, 7)) - 1] ?? ''}`.trim();
}

/** «января» — для «С января». */
export const monthGen = (ym: string) => GEN[Number(ym.slice(5, 7)) - 1] ?? ym;

/** Строка SMM показывает первый неполный месяц: цикл строки — месяц договора
 *  и сумма первого периода задана. */
export function isFirstPeriodCycle(p: FirstPeriodProject, cycleYm?: string | null): boolean {
  return !!cycleYm && firstPeriodAmountOf(p) !== null && cycleYm === firstCycleYm(p);
}

export interface ForecastCycle {
  /** Цикл (месяц), за который оплата. */
  ym: string;
  /** Когда ждём деньги. */
  date: string;
  amount: number;
}

/** Прогноз «Планирования» для проекта с новыми правилами: какие циклы ждём
 *  деньгами в календарном месяце calYm. Первый цикл — на «Ждём оплату» (она
 *  бывает и в следующем месяце), дальше — каждый месяц на payDay, без него —
 *  на день договора (у проекта с суммой первого месяца) или прежний день.
 *  Срок цикла бывает позже его месяца (не раньше первой оплаты, 18.12.2026) —
 *  поэтому берём все циклы до calYm, чей срок попал в calYm. Суммы —
 *  cycleTariff. До договора циклов нет. */
export function forecastCyclesIn(p: FirstPeriodProject, calYm: string, startYm?: string | null): ForecastCycle[] {
  const contractYm = firstCycleYm(p);
  const out: ForecastCycle[] = [];
  if (!contractYm) {
    if (!startYm || calYm < startYm) return out;
    const date = cycleDueDate(p, calYm, 1) ?? dueDateForMonth(calYm, 1);
    out.push({ ym: calYm, date, amount: cycleTariff(p, calYm) });
    return out;
  }
  const contractDay = Number(String(p.contractDate).slice(8, 10));
  for (let ym = contractYm, n = 0; ym <= calYm && n < 600; ym = shiftYmLocal(ym, 1), n++) {
    const date = ym === contractYm ? firstDueOf(p) : (cycleDueDate(p, ym, contractDay) ?? dueDateForMonth(ym, 1));
    if (date && date.slice(0, 7) === calYm) out.push({ ym, date, amount: cycleTariff(p, ym) });
  }
  return out;
}

/** Тексты отказов — те же, что у сервера (FIRST_PERIOD_ERRORS, 18.12.2026). */
export const FIRST_PERIOD_ERRORS = {
  noContract: 'Укажите дату контракта: без неё «Ждём оплату», сумма первого месяца и день оплаты не действуют',
  dueBeforeContract: 'Дату оплаты нельзя поставить раньше даты договора',
  overTariff: 'Сумма за первый месяц больше тарифа — первый месяц неполный',
  badDueDate: 'Не понял дату «Ждём оплату»',
} as const;

/** «Ждём оплату» — строго ГГГГ-ММ-ДД и настоящий день (как isStrictDay на
 *  сервере): с временем и «2026-02-30» — нет. */
export function isStrictDay(v: unknown): boolean {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && dateOf(v) === v;
}

/** Проверка карточки SMM — как firstPeriodError на сервере: текст отказа или
 *  null. Поля пусты — проверять нечего. */
export function firstPeriodError(p: FirstPeriodProject, rawFirstDueDate?: unknown): string | null {
  if (rawFirstDueDate !== undefined && rawFirstDueDate !== null && rawFirstDueDate !== ''
    && !isStrictDay(rawFirstDueDate)) return FIRST_PERIOD_ERRORS.badDueDate;
  if (!hasFirstPeriodRules(p)) return null;
  const contract = dateOf(p.contractDate);
  if (!contract) return FIRST_PERIOD_ERRORS.noContract;
  const due = dateOf(p.firstDueDate);
  if (due && due < contract) return FIRST_PERIOD_ERRORS.dueBeforeContract;
  const amount = firstPeriodAmountOf(p);
  if (amount !== null && amount > r2(p.tariff) + 0.005) return FIRST_PERIOD_ERRORS.overTariff;
  return null;
}
