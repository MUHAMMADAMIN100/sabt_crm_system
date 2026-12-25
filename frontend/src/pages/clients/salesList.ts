/**
 * Список «Клиенты» у менеджера продаж (решение владельца 25.12.2026, макет
 * «Клиенты для менеджеров продаж — макет упрощения»): без красного и без
 * слова «Просрочено». Прошедший шаг и лид без шага — «Не определено»;
 * будущий и сегодняшний — обычной подписью «Встреча · сегодня, 15:00».
 * Правила срока те же, что у сервера (nextActionOf / dueOf), — меняется
 * только то, как это показано менеджеру.
 */
import { isActive, normalizeStatus } from '@/lib/salesStages'
import type { SalesLead } from '@/types/sales'
import { moneyValue, nextUpcomingActionOf } from '@/components/sales/leadUtils'
import { byCreatedDesc, byNextAction, type ListSort } from './boardFilters'

/** Подпись прошедшего шага и лида без шага. */
export const STEP_UNDEFINED = 'Не определено'

/** Шаг «не определён»: лид в работе, а срок прошёл или шага нет совсем. */
export function isStepUndefined(lead: SalesLead): boolean {
  if (lead.onHold || !isActive(lead.status)) return false
  const tone = nextUpcomingActionOf(lead).tone
  return tone === 'late' || tone === 'none'
}

/** Что показать в колонке «Следующий шаг». muted — приглушённо. */
export function salesStepOf(lead: SalesLead): { text: string; muted: boolean } {
  if (!isActive(lead.status)) return { text: '—', muted: true }
  const a = nextUpcomingActionOf(lead)
  if (a.tone === 'late' || a.tone === 'none') return { text: STEP_UNDEFINED, muted: true }
  return { text: a.label, muted: false }
}

/** Фильтр по этапу в адресе (?stage=): пусто/all — все, active — в работе. */
export function matchStage(lead: SalesLead, stage: string): boolean {
  if (!stage || stage === 'all') return true
  if (stage === 'active') return isActive(lead.status)
  return normalizeStatus(lead.status) === stage
}

const time = (iso?: string | null) => Date.parse(iso || '') || 0

/** Порядок для списка, собранного из доски (отметки «Позвонить», «Шаг не
 *  определён»): те же варианты, что у сервера в /clients/list. */
export function sortLeads(items: SalesLead[], sort: ListSort): SalesLead[] {
  const out = [...items]
  if (sort === 'created') return out.sort(byCreatedDesc)
  if (sort === 'next') return out.sort(byNextAction)
  if (sort === 'updated') return out.sort((a, b) => time(b.updatedAt) - time(a.updatedAt))
  return out.sort((a, b) => moneyValue(b.dealPotential) - moneyValue(a.dealPotential))
}

/** Сколько фильтров включено (число на кнопке «Фильтры»). Поиск не считаем —
 *  он виден в своём поле. */
export function activeFilterCount(f: {
  stage: string; source: string; sort: ListSort; hold: boolean; callRequested: boolean; noStep: boolean
}): number {
  return [f.stage && f.stage !== 'all', !!f.source, f.sort !== 'created', f.hold, f.callRequested, f.noStep]
    .filter(Boolean).length
}
