/**
 * Реклама в «СММ → Контроль» (09.12.2026, просьба владельца): у проекта —
 * рекламные кампании с датами начала и конца, суммой запуска и отчётом
 * (потрачено, итог). Хранятся в project_ads — той же таблице, что ведёт
 * Telegram-помощник. Здесь — чистые правила без базы.
 */

/** Кампания, как её читает «Контроль»: даты — 'YYYY-MM-DD' по Душанбе. */
export type AdRow = {
  id: string;
  projectId: string;
  start: string;
  end: string;
  /** planned | running | finished — как записано; фаза считается по датам (adPhase). */
  status: string;
  budget: number | null;
  spent: number | null;
  result: string | null;
  budgetSource: string;
  reportedAt: string | null;
  reportedById: string | null;
};

export type AdPhase = 'planned' | 'running' | 'finished';

/**
 * Фаза кампании на день today. Решают даты: ещё не началась — «запланирована»,
 * кончилась — «завершена». «Остановить» в «Контроле» ставит конец на сегодня и
 * статус finished — такая кампания завершена и в свой последний день.
 */
export function adPhase(r: Pick<AdRow, 'start' | 'end' | 'status'>, today: string): AdPhase {
  if (r.status === 'finished' || r.end < today) return 'finished';
  if (r.start > today) return 'planned';
  return 'running';
}

/** Сумма чисел; все пустые — null (отчёта ещё нет). */
export function sumOrNull(vals: Array<number | null | undefined>): number | null {
  const xs = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100 : null;
}

/** Ячейка «Реклама» в таблице «Контроля». */
export type AdCell = {
  /** Реклама идёт сегодня: есть кампания с датами или старая отметка «идёт». */
  running: boolean;
  /** С какого дня идёт (самое раннее начало идущих кампаний или день старой отметки). */
  since: string | null;
  /** До какого дня (самый поздний конец идущих); у старой отметки — null. */
  until: string | null;
  /** Ближайшая запланированная кампания — день начала. */
  next: string | null;
  /** Идёт только по старой отметке, без дат и суммы — просим их указать. */
  legacy: boolean;
  /** Сумма запуска и потрачено по идущим кампаниям — только тем, кто ведёт проект. */
  budget?: number | null;
  spent?: number | null;
};

export function adCellOf(
  rows: AdRow[],
  legacy: { running: boolean; since: string | null },
  today: string,
  seeMoney: boolean,
): AdCell {
  const live = rows.filter(r => adPhase(r, today) === 'running');
  const planned = rows.filter(r => adPhase(r, today) === 'planned').map(r => r.start).sort();
  const next = planned[0] ?? null;
  if (live.length) {
    const cell: AdCell = {
      running: true,
      since: live.map(r => r.start).sort()[0],
      until: live.map(r => r.end).sort().slice(-1)[0],
      next, legacy: false,
    };
    if (seeMoney) {
      cell.budget = sumOrNull(live.map(r => r.budget));
      cell.spent = sumOrNull(live.map(r => r.spent));
    }
    return cell;
  }
  if (legacy.running) return { running: true, since: legacy.since, until: null, next, legacy: true };
  return { running: false, since: null, until: null, next, legacy: false };
}

/**
 * Старая отметка «реклама идёт» без дат попадает в отчёт месяца [from, to]
 * (11.12.2026: иначе «Реклама идёт · 3» в фильтре, а в отчёте «рекламы не было»).
 * Отметка значит «идёт сейчас», поэтому месяц должен уже начаться,
 * а «с какого дня» — быть не позже конца месяца; без даты — только текущий месяц.
 */
export function legacyInMonth(legacy: { running: boolean; since: string | null }, from: string, to: string, today: string): boolean {
  if (!legacy.running || from > today) return false;
  // Без даты неизвестно, с какого месяца шла, — только текущий месяц (а не любой прошлый).
  if (!legacy.since) return today <= to;
  return legacy.since <= to;
}

/** Кампания шла хотя бы день месяца [from, to]. */
export const overlaps = (r: Pick<AdRow, 'start' | 'end'>, from: string, to: string) => r.start <= to && r.end >= from;

const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Проверка даты 'YYYY-MM-DD'; ошибка — текстом для человека. */
export function checkDay(v: unknown, label: string): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!DAY_RE.test(s)) throw new Error(`${label}: укажите дату`);
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new Error(`${label}: такой даты нет`);
  return s;
}

/** Сумма в сомони: пусто — null (если можно), иначе число 0…10 000 000 с копейками. */
export function checkMoney(v: unknown, label: string, required: boolean): number | null {
  if (v === null || v === undefined || v === '') {
    if (required) throw new Error(`${label}: укажите сумму`);
    return null;
  }
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label}: нужна сумма числом`);
  if (n > 10_000_000) throw new Error(`${label}: слишком большая сумма`);
  if (required && n === 0) throw new Error(`${label}: сумма должна быть больше нуля`);
  return Math.round(n * 100) / 100;
}

export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 864e5);

/** Даты кампании: конец не раньше начала, не дольше года. */
export function checkPeriod(start: string, end: string): void {
  if (end < start) throw new Error('Конец рекламы раньше начала');
  if (daysBetween(start, end) > 366) throw new Error('Реклама дольше года — проверьте даты');
}

/** Фаза для записи в базу по датам (Telegram-помощник читает status). */
export function statusByDates(start: string, end: string, today: string): AdPhase {
  if (start > today) return 'planned';
  if (end < today) return 'finished';
  return 'running';
}
