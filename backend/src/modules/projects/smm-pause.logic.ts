/**
 * Отрезки пауз SMM-проекта (16.12.2026, решение владельца: публикации
 * проекта на время паузы в KPI не считаются). Хранятся в smmData.pauses:
 * [{ from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' | null }], to = null — пауза идёт.
 * Пишет только setPaused; KPI читает отрезки прямо из smmData (notPausedOn).
 */

export type PauseRange = { from: string; to: string | null };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Сколько отрезков храним — последние. */
const KEEP = 50;

/** Отрезки из smmData — только правильные. */
export function pauseLogOf(smmData: any): PauseRange[] {
  const raw = smmData?.pauses;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r: any) => r && typeof r.from === 'string' && DAY_RE.test(r.from)
      && (r.to == null || (typeof r.to === 'string' && DAY_RE.test(r.to))))
    .map((r: any) => ({ from: r.from, to: r.to ?? null }));
}

const prevDay = (iso: string): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Поставили на паузу сегодня — новый открытый отрезок с сегодняшнего дня.
 * Сняли сегодня — отрезок заканчивается вчера: сегодняшний день уже рабочий.
 * Поставили и сняли в один день — отрезка нет вовсе.
 */
export function togglePauseLog(log: PauseRange[], paused: boolean, today: string): PauseRange[] {
  const out = log.map(r => ({ ...r }));
  const open = out.length ? out[out.length - 1] : null;
  if (paused) {
    if (open && open.to === null) return out;
    out.push({ from: today, to: null });
  } else {
    if (!open || open.to !== null) return out;
    const to = prevDay(today);
    if (to < open.from) out.pop();
    else open.to = to;
  }
  return out.slice(-KEEP);
}
