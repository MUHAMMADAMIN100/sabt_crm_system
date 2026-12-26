import { useState } from 'react'
import clsx from 'clsx'
import { Bot, Phone } from 'lucide-react'
import { stageMeta } from '@/lib/salesStages'
import type { SalesLead } from '@/types/sales'
import { phoneHref } from '@/components/sales/leadUtils'
import ResultSheet from '@/components/sales/ResultSheet'
import { useLeadBase } from '@/components/sales/leadBase'
import { salesStepOf } from './salesList'

/**
 * Список клиентов менеджера продаж (решение владельца 25.12.2026, макет
 * «Станет: список клиентов»). На компьютере — таблица из пяти колонок:
 * клиент, этап, ведёт, следующий шаг, звонок; на телефоне — карточки с
 * круглой кнопкой звонка. Без галочек, суммы, «Активности» и меню «⋯»:
 * пауза и удаление — в карточке клиента. Ничего красного и жёлтого:
 * прошедший шаг и лид без шага — «Не определено» приглушённо.
 * Внизу «Показано X из N» и «Показать ещё» вместо номеров страниц.
 */
export default function SalesClientsList({
  items, total, fetching, freshId, onOpen, hasMore, onMore, loadingMore,
}: {
  items: SalesLead[]
  total: number
  fetching: boolean
  freshId?: string | null
  onOpen: (lead: SalesLead) => void
  /** Больше не используется: звонок открывает «Записать итог» здесь же (25.12.2026). */
  onCall?: (lead: SalesLead) => void
  hasMore: boolean
  onMore: () => void
  loadingMore: boolean
}) {
  // Решение владельца 25.12.2026: звонок из списка открывает «Записать итог»
  // (тип «Звонок» уже выбран) — то же окно, что в карточке клиента.
  const base = useLeadBase()
  const [resultLead, setResultLead] = useState<SalesLead | null>(null)
  return (
    <div className={clsx('transition-opacity', fetching && !loadingMore && 'opacity-70')}>
      {resultLead && (
        <ResultSheet lead={resultLead} base={base} initialKind="call" onClose={() => setResultLead(null)} onDone={() => setResultLead(null)} />
      )}
      {/* Компьютер — таблица */}
      <div className="card hidden overflow-x-auto p-0 lg:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-200 text-left text-xs text-surface-500 dark:border-surface-700 dark:text-surface-400">
              <th scope="col" className="px-4 py-3 font-medium">Клиент</th>
              <th scope="col" className="px-4 py-3 font-medium">Этап</th>
              <th scope="col" className="px-4 py-3 font-medium">Ведёт</th>
              <th scope="col" className="px-4 py-3 font-medium">Следующий шаг</th>
              <th scope="col" className="px-4 py-3"><span className="sr-only">Звонок</span></th>
            </tr>
          </thead>
          <tbody>
            {items.map(l => {
              const step = salesStepOf(l)
              const meta = [l.sphere, l.leadSource].filter(Boolean).join(' · ')
              return (
                <tr
                  key={l.id}
                  data-lead-id={l.id}
                  // Мышью — по всей строке; с клавиатуры — кнопка с названием.
                  onClick={e => { if (!(e.target as HTMLElement).closest('button, a')) onOpen(l) }}
                  className={clsx(
                    'cursor-pointer border-b border-surface-100 transition-colors last:border-0 hover:bg-surface-100/70 dark:border-surface-700/60 dark:hover:bg-surface-700/40',
                    l.id === freshId && 'bg-primary-50 dark:bg-primary-900/25',
                    l.onHold && 'opacity-75',
                  )}
                >
                  <td className="max-w-[360px] px-4 py-2.5 align-middle">
                    <button type="button" onClick={() => onOpen(l)} className="text-left font-medium text-surface-900 hover:underline dark:text-surface-50">
                      {l.name}
                    </button>
                    {l.id === freshId && <FreshBadge />}
                    {meta && <p className="mt-0.5 truncate text-xs text-surface-500 dark:text-surface-400">{meta}</p>}
                    <QuietBadges lead={l} />
                  </td>
                  <td className="px-4 py-2.5 align-middle"><QuietStage status={l.status} /></td>
                  <td className="max-w-[180px] truncate px-4 py-2.5 align-middle text-surface-700 dark:text-surface-200">
                    {l.owner?.name || <span className="text-surface-400">—</span>}
                  </td>
                  <td className={clsx('px-4 py-2.5 align-middle', step.muted ? 'text-surface-500 dark:text-surface-400' : 'text-surface-800 dark:text-surface-100')}>
                    {step.text}
                  </td>
                  <td className="w-14 px-3 py-2 text-right align-middle">
                    <button type="button" onClick={() => setResultLead(l)} aria-label={`Записать итог: ${l.name}`} title="Записать итог"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-surface-300 text-surface-600 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-200 dark:hover:bg-surface-700">
                      <Phone size={16} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Телефон — карточки */}
      <ul className="space-y-2 lg:hidden">
        {items.map(l => {
          const step = salesStepOf(l)
          const line2 = [stageMeta(l.status).label, l.owner?.name].filter(Boolean).join(' · ')
          return (
            <li key={l.id} data-lead-id={l.id} className={clsx('card flex items-center gap-2 !p-0',
              l.id === freshId && 'ring-2 ring-primary-500', l.onHold && 'opacity-80')}>
              <button type="button" onClick={() => onOpen(l)} className="min-w-0 flex-1 p-3 text-left">
                <span className="block break-words font-medium leading-snug text-surface-900 dark:text-surface-50">
                  {l.name}{l.id === freshId && <FreshBadge />}
                </span>
                <span className="mt-0.5 block truncate text-xs text-surface-500 dark:text-surface-400">{line2}</span>
                <span className={clsx('mt-1 block truncate text-[13px]', step.muted ? 'text-surface-500 dark:text-surface-400' : 'text-surface-800 dark:text-surface-100')}>
                  {step.text}
                </span>
                <QuietBadges lead={l} />
              </button>
              <span className="shrink-0 pr-3">
                {l.contactPhone ? (
                  // Набираем номер и сразу открываем «Записать итог» — вернулись
                  // из разговора, итог под рукой (как было до упрощения).
                  <a href={phoneHref(l.contactPhone)} onClick={() => window.setTimeout(() => setResultLead(l), 400)}
                    aria-label={`Позвонить: ${l.name}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-surface-300 text-primary-700 hover:bg-surface-100 dark:border-surface-600 dark:text-primary-300 dark:hover:bg-surface-700">
                    <Phone size={18} aria-hidden="true" />
                  </a>
                ) : (
                  <button type="button" onClick={() => setResultLead(l)} aria-label={`Записать итог: ${l.name}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-surface-300 text-surface-600 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-300 dark:hover:bg-surface-700">
                    <Phone size={18} aria-hidden="true" />
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-surface-500 dark:text-surface-400">Показано {items.length} из {total}</p>
        {hasMore && (
          <button type="button" onClick={onMore} disabled={loadingMore} className="btn-secondary min-h-[40px] max-lg:min-h-[44px] max-lg:w-full">
            {loadingMore ? 'Загружаем…' : 'Показать ещё'}
          </button>
        )}
      </div>
    </div>
  )
}

/** Этап — нейтральным бейджем: цвет этапа у менеджера не нужен. */
function QuietStage({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md border border-surface-300 px-2 py-0.5 text-[11px] font-semibold leading-4 text-surface-700 dark:border-surface-600 dark:text-surface-200">
      {stageMeta(status).label}
    </span>
  )
}

/** «На паузе», «Позвонить», «ИИ» — спокойными метками, без жёлтого. */
function QuietBadges({ lead }: { lead: SalesLead }) {
  if (!lead.onHold && !lead.callRequested && !lead.fromAi) return null
  const cls = 'inline-flex items-center gap-1 rounded bg-surface-200 px-1.5 py-0.5 text-[10px] font-semibold text-surface-700 dark:bg-surface-700 dark:text-surface-200'
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {lead.onHold && <span className={cls}>На паузе</span>}
      {lead.callRequested && (
        <span className={cls} title={lead.callRequestedByName ? `Отметил: ${lead.callRequestedByName}` : undefined}>Позвонить</span>
      )}
      {lead.fromAi && <span className={cls} title="Лид от ИИ-ассистента Директа"><Bot size={10} aria-hidden="true" /> ИИ</span>}
    </span>
  )
}

/** Метка «только что добавлен» у нового лида (правило 05.12.2026). */
function FreshBadge() {
  return (
    <span className="ml-2 inline-block rounded-md bg-primary-600 px-1.5 py-0.5 align-middle text-[11px] font-medium leading-none text-white">
      только что
    </span>
  )
}
