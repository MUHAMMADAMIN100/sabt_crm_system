// Виджет «Я как CEO» на панели основателя (28.11.2026, CEO_SPEC §4.1);
// заголовок — «Я как Мухаммад Бобоев» (решение владельца 15.12.2026):
// оба индекса прошлой недели с изменением, приоритеты текущей и одна
// кнопка — «Составить план» или «Заполнить чек-ин». Один лёгкий запрос.
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check } from 'lucide-react'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import { deltaLabel, weekRangeLabel } from '@/lib/ceo'
import type { CeoIndexColor } from '@/types/ceo'
import { IndexNumber, MUTED } from '@/pages/ceo/ceoUi'

export default function CeoWidget() {
  const q = useQuery({ queryKey: ceoKeys.widget, queryFn: () => ceoApi.widget(), staleTime: 60_000 })
  const d = q.data
  if (!d) return null

  return (
    <section aria-labelledby="ceo-widget-title" className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 id="ceo-widget-title" className="flex-1 text-sm font-semibold text-surface-900 dark:text-surface-100">
          <Link to="/ceo" className="hover:underline">Я как Мухаммад Бобоев</Link>
        </h3>
        <span className={clsx('text-xs', MUTED)}>прошлая неделя {weekRangeLabel(d.last.weekStart, d.today)}</span>
      </div>

      {d.last.submitted ? (
        <div className="grid grid-cols-2 gap-2">
          <Metric title="Руководитель" value={d.last.leaderIndex} color={d.last.leaderColor} delta={d.last.leaderDelta} />
          <Metric title="Развитие" value={d.last.growthIndex} color={d.last.growthColor} delta={d.last.growthDelta} />
        </div>
      ) : (
        <p className={clsx('text-sm', MUTED)}>Чек-ин прошлой недели не отправлен — индексов нет.</p>
      )}

      <div className="flex flex-col gap-1">
        <p className={clsx('text-xs', MUTED)}>Приоритеты этой недели</p>
        {d.current.priorities.length === 0 ? (
          <p className="text-sm text-surface-700 dark:text-surface-200">План не составлен</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {d.current.priorities.map(p => (
              <li key={p.id} className="flex items-start gap-2 text-sm">
                <span aria-hidden="true" className={clsx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                  p.done ? 'border-green-600 bg-green-600 text-white' : 'border-surface-300 dark:border-surface-600')}>
                  {p.done && <Check size={12} />}
                </span>
                <span className={clsx('min-w-0 break-words', p.done ? 'text-green-700 dark:text-green-400' : 'text-surface-800 dark:text-surface-100')}>
                  {p.title}<span className="sr-only">{p.done ? ' — выполнен' : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {d.action && d.actionLink && (
        <Link to={d.actionLink} className="btn-primary min-h-[44px] self-start lg:min-h-[36px]">
          {d.action === 'plan' ? 'Составить план' : 'Заполнить чек-ин'}
        </Link>
      )}
    </section>
  )
}

function Metric({ title, value, color, delta }: { title: string; value: number | null; color: CeoIndexColor; delta: number | null }) {
  const dl = deltaLabel(delta)
  return (
    <div className="flex flex-col rounded-lg border border-surface-200 p-2.5 dark:border-surface-700">
      <span className={clsx('text-xs', MUTED)}>{title}</span>
      <span className="text-2xl leading-tight"><IndexNumber value={value} color={color} /></span>
      {dl && <span className={clsx('text-xs tabular-nums', MUTED)}>{dl} к неделе до</span>}
    </div>
  )
}
