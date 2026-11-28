/**
 * Часы дня по отрезкам смены — одно правило для раздела «Смены» и для
 * «Кабинета CEO» (28.11.2026): вынесено из WorkShiftsService без изменений,
 * чтобы рабочие часы недели в чек-ине совпадали с табелем.
 */

/** Сколько обеда оплачивается. Перерыв «по работе» (съёмка, встреча, банк)
 *  идёт в часы целиком, «личное» — не идёт вовсе. */
export const LUNCH_PAID_MAX = 60;

export interface ShiftPiece {
  startedAt: Date | string;
  endedAt: Date | string | null;
  pauseKind?: string | null;
}

export function shiftDurationMs(s: ShiftPiece, now: number = Date.now()): number {
  const end = s.endedAt ? new Date(s.endedAt).getTime() : now;
  return Math.max(0, end - new Date(s.startedAt).getTime());
}

/** Часы дня по отрезкам. Работа — сами отрезки; между ними перерывы, и
 *  их судьба зависит от причины: обед оплачивается до лимита, выезд по
 *  работе — целиком, личное — никак. */
export function shiftDayStats(list: ShiftPiece[], now: number = Date.now()) {
  const sorted = [...list].sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
  let work = 0, paidBreak = 0, unpaidBreak = 0;
  for (let i = 0; i < sorted.length; i++) {
    work += shiftDurationMs(sorted[i], now) / 60000;
    const cur = sorted[i];
    const next = sorted[i + 1];
    if (!next || !cur.endedAt) continue;
    const gap = Math.max(0, (new Date(next.startedAt).getTime() - new Date(cur.endedAt).getTime()) / 60000);
    if (cur.pauseKind === 'work') paidBreak += gap;
    else if (cur.pauseKind === 'lunch') {
      paidBreak += Math.min(gap, LUNCH_PAID_MAX);
      unpaidBreak += Math.max(0, gap - LUNCH_PAID_MAX);
    } else unpaidBreak += gap;
  }
  return {
    workMinutes: Math.round(work),
    paidBreakMinutes: Math.round(paidBreak),
    breakMinutes: Math.round(unpaidBreak),
    totalMinutes: Math.round(work + paidBreak),
  };
}
