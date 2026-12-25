import { useEffect, useId, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { ALL_STAGES } from '@/lib/salesStages'
import { LIST_SORTS, type ListSort } from './boardFilters'
import { activeFilterCount } from './salesList'

export interface SalesFilterValue {
  stage: string
  source: string
  sort: ListSort
  hold: boolean
  callRequested: boolean
  noStep: boolean
}

export const SALES_FILTER_DEFAULTS: SalesFilterValue = {
  stage: '', source: '', sort: 'created', hold: false, callRequested: false, noStep: false,
}

/**
 * Кнопка «Фильтры» менеджера продаж (решение владельца 25.12.2026): всё
 * редкое — этап, источник, порядок, пауза, отметки «Позвонить», «Шаг не
 * определён» — в одном окне, а не рядом кнопок над списком. Выбор
 * применяется по «Показать», «Сбросить» возвращает всё как по умолчанию.
 * На кнопке — сколько фильтров включено.
 */
export default function SalesClientsFilters({ value, onApply, sources, counts }: {
  value: SalesFilterValue
  onApply: (v: SalesFilterValue) => void
  sources: string[]
  counts: { hold: number; call: number; noStep: number } | null
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLSelectElement>(null)
  const id = useId()
  const n = activeFilterCount(value)

  // Открыли — черновик с текущих значений; Escape и щелчок мимо закрывают.
  // Фокус — в первое поле при открытии; Escape возвращает его на «Фильтры».
  useEffect(() => { if (open) { setDraft(value); first.current?.focus() } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [open])

  const set = <K extends keyof SalesFilterValue>(k: K, v: SalesFilterValue[K]) => setDraft(d => ({ ...d, [k]: v }))
  const count = (x: number | undefined) => (x == null ? null : <span className="text-surface-500 dark:text-surface-400"> · {x}</span>)
  const field = 'input min-h-[40px] max-lg:min-h-[44px]'
  const check = 'flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-surface-800 dark:text-surface-100 max-lg:min-h-[44px]'

  return (
    <div ref={wrap} className="relative shrink-0">
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        className="btn-secondary min-h-[40px] w-full max-lg:min-h-[44px]"
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        Фильтры
        {n > 0 && (
          <span className="ml-0.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-surface-200 px-1.5 text-[12px] font-semibold text-surface-800 dark:bg-surface-600 dark:text-surface-50">
            {n}
          </span>
        )}
      </button>

      {open && (
        <div
          id={`${id}-panel`}
          role="dialog"
          aria-label="Фильтры клиентов"
          className="absolute right-0 top-full z-30 mt-2 w-[320px] max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-surface-200 bg-white p-4 shadow-xl dark:border-surface-600 dark:bg-surface-800"
        >
          <label className="block space-y-1.5 text-[13px] text-surface-600 dark:text-surface-300">
            <span>Этап</span>
            <select ref={first} value={draft.stage} onChange={e => set('stage', e.target.value)} className={field}>
              <option value="">Все этапы</option>
              <option value="active">Только в работе</option>
              {ALL_STAGES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5 text-[13px] text-surface-600 dark:text-surface-300">
            <span>Источник</span>
            <select value={draft.source} onChange={e => set('source', e.target.value)} className={field}>
              <option value="">Все источники</option>
              {sources.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5 text-[13px] text-surface-600 dark:text-surface-300">
            <span>Порядок</span>
            <select value={draft.sort} onChange={e => set('sort', e.target.value as ListSort)} className={field}>
              {LIST_SORTS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <div className="space-y-0.5 pt-1">
            <label className={check}>
              <input type="checkbox" checked={draft.hold} onChange={e => set('hold', e.target.checked)} className="h-[18px] w-[18px]" />
              <span>На паузе{count(counts?.hold)}</span>
            </label>
            <label className={check}>
              <input type="checkbox" checked={draft.callRequested} onChange={e => set('callRequested', e.target.checked)} className="h-[18px] w-[18px]" />
              <span>Отмечены «Позвонить»{count(counts?.call)}</span>
            </label>
            <label className={check}>
              <input type="checkbox" checked={draft.noStep} onChange={e => set('noStep', e.target.checked)} className="h-[18px] w-[18px]" />
              <span>Шаг не определён{count(counts?.noStep)}</span>
            </label>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => { onApply(SALES_FILTER_DEFAULTS); setOpen(false) }}
              className="btn-ghost min-h-[40px] max-lg:min-h-[44px]"
            >
              Сбросить
            </button>
            <button
              type="button"
              onClick={() => { onApply(draft); setOpen(false) }}
              className="btn-primary min-h-[40px] max-lg:min-h-[44px]"
            >
              Показать
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
