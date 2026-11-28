// «Кабинет CEO» (28.11.2026): общие мелочи вкладок — цифра индекса с
// цветом, расшифровка баллов, поле числа и ссылка на задачу.
import { useId, type ReactNode } from 'react'
import clsx from 'clsx'
import type { CeoIndexColor, CeoIndexPart, CeoIndexResult } from '@/types/ceo'
import { INDEX_META, LOW_DATA_HINT, num } from '@/lib/ceo'

export const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500'
export const MUTED = 'text-surface-500 dark:text-surface-400'

/** Цифра индекса: «74» зелёным/жёлтым/красным; мало данных — серый прочерк с подсказкой. */
export function IndexNumber({ value, color, className }: { value: number | null; color: CeoIndexColor; className?: string }) {
  if (value == null) {
    return (
      <span title={LOW_DATA_HINT} aria-label={LOW_DATA_HINT} className={clsx('tabular-nums', INDEX_META.none.text, className)}>—</span>
    )
  }
  return <span className={clsx('tabular-nums font-semibold', INDEX_META[color]?.text, className)}>{Math.round(value)}</span>
}

/** Плитка индекса: название, цифра, словами — «в норме / внимание / отстаю». */
export function IndexTile({ title, index, busy }: { title: string; index: CeoIndexResult; busy?: boolean }) {
  const meta = INDEX_META[index.value == null ? 'none' : index.color] ?? INDEX_META.none
  return (
    <div aria-busy={busy} className={clsx('flex min-w-0 flex-col gap-0.5 rounded-xl border border-surface-200 bg-surface-50 p-3 dark:border-surface-700 dark:bg-surface-900', busy && 'opacity-70')}>
      <span className={clsx('text-xs', MUTED)}>{title}</span>
      <span className="text-3xl leading-tight"><IndexNumber value={index.value} color={index.color} /></span>
      <span className={clsx('text-xs', meta.text)} title={index.value == null ? LOW_DATA_HINT : undefined}>{meta.label}</span>
    </div>
  )
}

const PART_UNIT: Record<string, string> = { strategyShare: ' %', oneOnOne: ' %', learningHours: ' ч', sleepHours: ' ч' }

/** «25 % из 30 %», «2 из 3»; рефлексия — словами. */
function partValue(p: CeoIndexPart): string {
  if (p.value == null) return 'нет данных'
  if (p.key === 'reflection') return p.value > 0 ? 'заполнена' : 'не заполнена'
  const u = PART_UNIT[p.key] ?? ''
  return `${num(p.value)}${u} из ${num(p.target)}${u}`
}

/** «Из чего индекс»: показатель, факт из цели и баллы. */
export function IndexParts({ index }: { index: CeoIndexResult }) {
  return (
    <ul className="flex flex-col">
      {index.parts.map(p => (
        <li key={p.key} className="flex items-baseline gap-2 border-t border-surface-200 py-2 text-sm first:border-t-0 dark:border-surface-700">
          <span className="min-w-0 flex-1 break-words text-surface-800 dark:text-surface-100">{p.label}</span>
          <span className={clsx('shrink-0 tabular-nums text-xs', MUTED)}>
            {partValue(p)}
          </span>
          <span className="w-16 shrink-0 text-right tabular-nums text-xs font-semibold text-surface-900 dark:text-surface-50">
            {p.points == null ? '—' : num(p.points)} / {num(p.weight, 0)}
          </span>
        </li>
      ))}
      {index.lowData && <li className={clsx('pt-2 text-xs', MUTED)}>{LOW_DATA_HINT}.</li>}
    </ul>
  )
}

/** Поле числа с цифровой клавиатурой. */
export function NumberField({ label, value, onChange, hint, suffix, error, decimal = true, after, id: idProp }: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: ReactNode
  suffix?: string
  error?: string | null
  decimal?: boolean
  after?: ReactNode
  id?: string
}) {
  const auto = useId()
  const id = idProp || auto
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="label mb-0">{label}</label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          className="input min-h-[44px] w-28 text-base tabular-nums sm:text-sm"
          inputMode={decimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={value}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={e => onChange(e.target.value)}
        />
        {suffix && <span className={clsx('text-sm', MUTED)}>{suffix}</span>}
        {after}
      </div>
      {hint && <div className={clsx('text-xs', MUTED)}>{hint}</div>}
      {error && <p id={`${id}-err`} role="alert" className="text-xs text-red-500">{error}</p>}
    </div>
  )
}

/** Карточка раздела с заголовком и действием справа. */
export function Section({ title, action, children, className }: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={clsx('card flex min-w-0 flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 text-base font-semibold text-surface-900 dark:text-surface-50">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
