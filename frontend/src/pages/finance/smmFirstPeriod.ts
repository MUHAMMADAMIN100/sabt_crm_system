// SMM: первый неполный месяц и день, когда ждём деньги (18.12.2026).
//
// Владелец: «Клиенты Almusi заключили договор 14 декабря. С 14 по 31 декабря
// платят половину денег, а со следующего месяца — полностью. Укажи, когда
// деньги нам получать: договор заключён в один день, а деньги получим в
// другой».
//
// Зеркало серверной логики (backend/src/modules/finance/smm-first-period.logic):
// меняя одно, меняйте и другое. Новые поля проекта необязательны — когда все
// три пусты, суммы и сроки те же, что раньше (тариф по истории, срок по дню
// договора).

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
  payDay?: number | null;
  /** История карточки проекта: смена тарифа с месяца fromYm. */
  history?: Array<{ changes?: TariffChangeLike[] | null } | null> | null;
}

const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}/;
const GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const SHORT = ['янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.'];

const dateOf = (v?: string | null) => (v && ISO_RE.test(String(v)) ? String(v).slice(0, 10) : null);
const monthDaysOf = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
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

/** Сумма за первый неполный месяц, если она задана (> 0), иначе null. */
export function firstPeriodAmountOf(p: FirstPeriodProject): number | null {
  const v = Number(p.firstPeriodAmount);
  return Number.isFinite(v) && v > 0 ? r2(v) : null;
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

/** День оплаты «каждый месяц» (1..31), или null. */
export function payDayOf(p: FirstPeriodProject): number | null {
  const d = Number(p.payDay);
  return Number.isInteger(d) && d >= 1 && d <= 31 ? d : null;
}

/** Заданы ли у проекта новые правила (хотя бы одно поле). Без них всё
 *  считается по-старому. */
export function hasFirstPeriodRules(p: FirstPeriodProject): boolean {
  return firstPeriodAmountOf(p) !== null || !!dateOf(p.firstDueDate) || payDayOf(p) !== null;
}

/** Срок цикла ym: первый цикл (если правила заданы) — firstDueOf; после
 *  него — payDay этого месяца; иначе прежнее правило (fallbackDay: день
 *  прошлой оплаты или договора); его тоже нет — null. Как на сервере. */
export function cycleDueDate(p: FirstPeriodProject, ym: string, fallbackDay?: number | null): string | null {
  const first = firstCycleYm(p);
  if (first && ym === first && hasFirstPeriodRules(p)) return firstDueOf(p);
  const pd = payDayOf(p);
  if (pd !== null && (!first || ym > first)) return dueDateForMonth(ym, pd);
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

/** Первый неполный месяц: с дня договора по конец месяца. Договор 1-го
 *  числа (или без даты) — неполного месяца нет: null. */
export function firstPeriodRange(p: FirstPeriodProject): FirstPeriodRange | null {
  const from = dateOf(p.contractDate);
  if (!from) return null;
  const day = Number(from.slice(8, 10));
  if (!(day > 1)) return null;
  const ym = from.slice(0, 7);
  const monthDays = monthDaysOf(ym);
  const days = monthDays - day + 1;
  const tariff = Number(p.tariff) || 0;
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
 *  на день договора. Суммы — cycleTariff. До договора циклов нет. */
export function forecastCyclesIn(p: FirstPeriodProject, calYm: string, startYm?: string | null): ForecastCycle[] {
  const contractYm = firstCycleYm(p);
  const out: ForecastCycle[] = [];
  if (contractYm) {
    // Первый цикл — в месяце, где его ждём деньгами.
    const firstDue = firstDueOf(p);
    if (firstDue && firstDue.slice(0, 7) === calYm) {
      out.push({ ym: contractYm, date: firstDue, amount: cycleTariff(p, contractYm) });
    }
    if (calYm <= contractYm) return out;
  } else if (!startYm || calYm < startYm) {
    return out;
  }
  // Следующие циклы — календарные месяцы: срок в своём месяце.
  const contractDay = contractYm ? Number(String(p.contractDate).slice(8, 10)) : 1;
  const date = cycleDueDate(p, calYm, contractDay) ?? dueDateForMonth(calYm, 1);
  out.push({ ym: calYm, date, amount: cycleTariff(p, calYm) });
  return out;
}
