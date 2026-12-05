/**
 * Фильтры и сводка страницы «Клиенты» (15.11.2026). Доска грузит все
 * активные лиды разом (/clients/board), поэтому её фильтры, счётчики чипов
 * и сводка шапки считаются здесь, на клиенте, по тем же правилам, что
 * сервер применяет к /clients/list (см. components/sales/leadUtils).
 */
import { isActive, probabilityOf } from '@/lib/salesStages'
import type { SalesLead } from '@/types/sales'
import { dueOf, leadMatches, moneyValue, nextActionOf } from '@/components/sales/leadUtils'

export type DueFilter = '' | 'overdue' | 'today' | 'none'

export interface BoardFilters {
  q: string
  due: DueFilter
  source: string
  hold: boolean
  callRequested: boolean
}

/** «Instagram» и «instagram » — один источник, как на сервере (28.11.2026). */
export function sourceKey(v: string | null | undefined): string {
  return String(v ?? '').trim().toLocaleLowerCase('ru')
}

export function hasFilters(f: BoardFilters): boolean {
  return !!(f.q || f.due || f.source || f.hold || f.callRequested)
}

export function matchBoard(l: SalesLead, f: BoardFilters): boolean {
  if (f.q && !leadMatches(l, f.q)) return false
  if (f.source && sourceKey(l.leadSource) !== sourceKey(f.source)) return false
  if (f.callRequested && !l.callRequested) return false
  if (f.hold && !(l.onHold && isActive(l.status))) return false
  if (f.due && dueOf(l) !== f.due) return false
  return true
}

export interface ChipCounts { overdue: number; today: number; none: number; hold: number; call: number }

export function chipCounts(items: SalesLead[]): ChipCounts {
  const c: ChipCounts = { overdue: 0, today: 0, none: 0, hold: 0, call: 0 }
  for (const l of items) {
    const d = dueOf(l)
    if (d) c[d]++
    if (l.onHold && isActive(l.status)) c.hold++
    if (l.callRequested) c.call++
  }
  return c
}

export interface Summary { inWork: number; potential: number; forecast: number }

/** «N в работе · в воронке X · с учётом вероятности ≈ Y» по активным лидам. */
export function summaryOf(items: SalesLead[]): Summary {
  let inWork = 0
  let potential = 0
  let forecast = 0
  for (const l of items) {
    if (!isActive(l.status)) continue
    inWork++
    const p = moneyValue(l.dealPotential)
    potential += p
    forecast += (p * probabilityOf(l)) / 100
  }
  return { inWork, potential, forecast }
}

/** Порядок карточек в колонке: сначала просроченные и ближайшие, без шага — в конце. */
export function byNextAction(a: SalesLead, b: SalesLead): number {
  const ta = nextActionOf(a).at?.getTime() ?? Number.POSITIVE_INFINITY
  const tb = nextActionOf(b).at?.getTime() ?? Number.POSITIVE_INFINITY
  if (ta !== tb) return ta - tb
  return a.name.localeCompare(b.name, 'ru')
}

// ── Порядок списка (05.12.2026) ────────────────────────────────────
// Владелец: «добавил лид — он первый в таблице». По умолчанию список идёт
// «Сначала новые»; с фильтром по сроку («Просрочено», «Сегодня», «Без шага»)
// — по ближайшему делу, там важнее, что горит. Выбор в адресе (?sort=).
export type ListSort = 'created' | 'next' | 'updated' | 'potential'
export const LIST_SORTS: readonly { value: ListSort; label: string }[] = [
  { value: 'created', label: 'Сначала новые' },
  { value: 'next', label: 'По ближайшему делу' },
  { value: 'updated', label: 'Недавно изменённые' },
  { value: 'potential', label: 'По сумме сделки' },
]

/** Порядок по умолчанию: без фильтра по сроку — новые сверху. */
export function defaultListSort(due: DueFilter): ListSort {
  return due ? 'next' : 'created'
}

/** Значение из адреса или порядок по умолчанию; чужое значение — по умолчанию. */
export function listSortOf(raw: string | null | undefined, due: DueFilter): ListSort {
  return LIST_SORTS.some(s => s.value === raw) ? (raw as ListSort) : defaultListSort(due)
}

/** Новые сверху: по дате создания, без даты — в конце. */
export function byCreatedDesc(a: SalesLead, b: SalesLead): number {
  const ta = Date.parse(a.createdAt || '') || 0
  const tb = Date.parse(b.createdAt || '') || 0
  return tb - ta
}

/** Только что созданный лид — первым в своей колонке доски. */
export function pinFirst<T extends { id: string }>(list: T[], id: string | null | undefined): T[] {
  if (!id) return list
  const i = list.findIndex(x => x.id === id)
  if (i <= 0) return list
  return [list[i], ...list.slice(0, i), ...list.slice(i + 1)]
}
