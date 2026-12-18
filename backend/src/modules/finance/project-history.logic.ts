/** История проекта «Финансов» (02.12.2026, решение владельца): каждое
 *  изменение карточки проекта — кто, когда, что было и что стало.
 *
 *  Тариф SMM меняется с месяца fromYm — первого цикла после последнего
 *  оплаченного, за который клиент ещё ничего не платил (QA 17.12.2026).
 *  Прошлые оплаченные циклы считаются по старому тарифу: иначе повышение тарифа превращало бы уже закрытые месяцы в «недоплату»,
 *  а понижение — сдвигало дату закрытия цикла. Без истории — текущий тариф. */

export interface ProjectChange {
  field: string;
  from: string | number | boolean | null;
  to: string | number | boolean | null;
  /** Тариф: с какого месяца (цикла) действует новая сумма. */
  fromYm?: string | null;
}

export interface ProjectHistoryEntry {
  /** Когда (ISO-время). */
  at: string;
  /** Кто: id пользователя и имя на момент изменения. */
  by: string | null;
  byName: string | null;
  changes: ProjectChange[];
}

export interface ProjectLike {
  tariff: number | string;
  history?: ProjectHistoryEntry[] | null;
}

/** Поля карточки, которые пишем в историю, в порядке показа. */
export const PROJECT_HISTORY_FIELDS = [
  'name', 'direction', 'tariff', 'contractDate',
  // SMM: первый неполный месяц и день оплаты (18.12.2026, smm-first-period.logic).
  'firstDueDate', 'firstPeriodAmount', 'payDay',
  'status', 'archived', 'retentionMonths', 'multiMonth', 'note',
] as const;

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Тариф цикла ym: последнее по времени изменение, которое уже действует в
 *  этом месяце; раньше всех изменений — тариф до первого из них. */
export function tariffFor(p: ProjectLike, ym: string): number {
  const changes = (p.history || [])
    .flatMap(h => (h?.changes || []).filter(c => c?.field === 'tariff' && YM_RE.test(String(c.fromYm || ''))));
  if (!changes.length) return r2(p.tariff);
  let value: number | null = null;
  for (const c of changes) if (String(c.fromYm) <= ym) value = Number(c.to);
  return r2(value ?? changes[0].from);
}

/** С какого цикла действует новый тариф: самый ранний месяц с ожидаемым
 *  платежом, где ничего ещё не получено и который позже последнего
 *  оплаченного; нет такого — следующий за последним оплаченным; оплат нет —
 *  текущий месяц.
 *
 *  QA 17.12.2026: забытый старый ожидаемый план (например, август при
 *  оплаченных сентябре и октябре) раньше становился началом нового тарифа —
 *  и уже оплаченные циклы после него пересчитывались по новой сумме
 *  («недоплата» или сдвиг закрытия цикла). Правило владельца: оплаченные
 *  циклы — по старому тарифу, поэтому открытые месяцы не позже последнего
 *  оплаченного не в счёт. */
export function tariffStartYm(
  plans: Array<{ ym: string; status: string }>, currentYm: string,
): string {
  const last = plans.filter(x => x.status === 'received').map(x => x.ym).sort().pop();
  // Месяц позже последнего оплаченного заведомо ещё не оплачен.
  const open = plans
    .filter(x => x.status === 'expected' && (!last || x.ym > last))
    .map(x => x.ym)
    .sort();
  if (open.length) return open[0];
  return last ? shiftYm(last, 1) : currentYm;
}

const norm = (field: string, v: any): string | number | boolean | null => {
  if (v === undefined || v === null || v === '') return null;
  if (field === 'tariff') return r2(v);
  // Решение владельца 18.12.2026: 0 у суммы первого месяца — «полный тариф»,
  // то же, что пусто.
  if (field === 'firstPeriodAmount') return r2(v) > 0 ? r2(v) : null;
  if (field === 'retentionMonths' || field === 'payDay') return Number(v);
  if (field === 'archived' || field === 'multiMonth') return !!v;
  if (field === 'contractDate' || field === 'firstDueDate') return String(v).slice(0, 10);
  return String(v);
};

/** Что поменялось в карточке: только поля из PROJECT_HISTORY_FIELDS. */
export function projectChanges(before: Record<string, any>, after: Record<string, any>): ProjectChange[] {
  const out: ProjectChange[] = [];
  for (const field of PROJECT_HISTORY_FIELDS) {
    const from = norm(field, before[field]);
    const to = norm(field, after[field]);
    if (from !== to) out.push({ field, from, to });
  }
  return out;
}

/** Запись в историю: не больше 200 последних, старые отбрасываем. */
export function appendHistory(
  history: ProjectHistoryEntry[] | null | undefined, entry: ProjectHistoryEntry,
): ProjectHistoryEntry[] {
  return [...(history || []), entry].slice(-200);
}
