// «Динамика» (CEO_SPEC §4.3): оба индекса по неделям (для 6 и 12 месяцев —
// среднее по месяцам) с пунктиром цели, маленькие графики показателей за
// 12 недель и таблица недель. В графики идут только отправленные недели.
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { SkeletonCard } from '@/components/ui'
import { ErrorCard } from '@/pages/sales/salesUi'
import { errorText } from '@/components/sales/leadUtils'
import { useUrlState } from '@/lib/urlState'
import { num, weekRangeLabel } from '@/lib/ceo'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import type { CeoTrendPoint, CeoTrendRange, CeoTrendView } from '@/types/ceo'
import { FOCUS, IndexNumber, MUTED, Section } from './ceoUi'

const RANGES: Array<{ key: CeoTrendRange; label: string }> = [
  { key: '12w', label: '12 недель' },
  { key: '6m', label: '6 месяцев' },
  { key: '12m', label: 'Год' },
]
const RANGE_KEYS = RANGES.map(r => r.key)

const LEADER = 'rgb(var(--prim-600))'
const GROWTH = 'rgb(var(--surf-400))'
const AXIS = { fontSize: 11, fill: 'rgb(var(--surf-500))' }
const TIP = {
  contentStyle: {
    backgroundColor: 'rgb(var(--surf-50))',
    border: '1px solid rgb(var(--surf-200))',
    borderRadius: 8,
    fontSize: 12,
    color: 'rgb(var(--surf-900))',
  },
  labelStyle: { color: 'rgb(var(--surf-900))', fontWeight: 600 },
}

type SmallKey = 'strategyShare' | 'oneOnOneRate' | 'delegated' | 'fires' | 'learningHours' | 'energy' | 'sleepHours'
const SMALL: Array<{ key: SmallKey; label: string; fmt: (v: number) => string }> = [
  { key: 'strategyShare', label: 'Доля стратегии', fmt: v => `${num(v)} %` },
  { key: 'oneOnOneRate', label: '1:1 проведено', fmt: v => `${num(v, 0)} %` },
  { key: 'delegated', label: 'Делегировано', fmt: v => num(v) },
  { key: 'fires', label: 'Пожары', fmt: v => num(v) },
  { key: 'learningHours', label: 'Обучение', fmt: v => `${num(v)} ч` },
  { key: 'energy', label: 'Энергия', fmt: v => `${num(v)} из 5` },
  { key: 'sleepHours', label: 'Сон', fmt: v => `${num(v)} ч` },
]

export default function TrendTab() {
  const [range, setRange] = useUrlState<CeoTrendRange>('range', '12w', RANGE_KEYS)
  const q = useQuery({
    queryKey: ceoKeys.trend(range),
    queryFn: () => ceoApi.trend(range),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
  // Маленькие графики — всегда за 12 недель.
  const weeks = useQuery({
    queryKey: ceoKeys.trend('12w'),
    queryFn: () => ceoApi.trend('12w'),
    staleTime: 60_000,
    enabled: range !== '12w',
  })
  const short = range === '12w' ? q.data : weeks.data

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Период" className="inline-flex self-start rounded-lg border border-surface-300 p-0.5 dark:border-surface-600">
        {RANGES.map(r => (
          <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}
            className={clsx(
              'min-h-[40px] rounded-md px-3 text-sm font-semibold transition-colors lg:min-h-[32px]',
              range === r.key
                ? 'bg-surface-900 text-white dark:bg-surface-50 dark:text-surface-900'
                : 'text-surface-600 hover:text-surface-900 dark:text-surface-300 dark:hover:text-white',
              FOCUS,
            )}>
            {r.label}
          </button>
        ))}
      </div>

      {!q.data ? (
        q.isPending ? <SkeletonCard /> : <ErrorCard text={errorText(q.error, 'Не удалось загрузить динамику.')} onRetry={() => q.refetch()} />
      ) : (
        <div aria-busy={q.isPlaceholderData} className={clsx('flex flex-col gap-4 transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          <MainChart data={q.data} />
          {short && <SmallCharts points={short.points} />}
          <WeeksTable data={q.data} />
        </div>
      )}
    </div>
  )
}

function MainChart({ data }: { data: CeoTrendView }) {
  const hasAny = data.points.some(p => p.leaderIndex != null || p.growthIndex != null)
  return (
    <Section title={data.granularity === 'month' ? 'Индексы по месяцам' : 'Индексы по неделям'}>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-surface-600 dark:text-surface-300">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4" style={{ background: LEADER }} />Руководитель</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4" style={{ background: GROWTH }} />Развитие</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="w-4 border-t border-dashed border-surface-500" />Цель {data.target}</span>
      </div>
      {hasAny ? (
        <div className="h-56 w-full sm:h-64" role="img"
          aria-label={`График индексов: ${data.points.filter(p => p.leaderIndex != null).map(p => `${p.label} — ${p.leaderIndex}`).join(', ') || 'нет данных'}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.points} margin={{ top: 8, right: 8, bottom: 0, left: -24 }}>
              <CartesianGrid vertical={false} stroke="rgb(var(--surf-300))" strokeOpacity={0.5} strokeDasharray="2 5" />
              <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
              <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tick={AXIS} axisLine={false} tickLine={false} />
              <ReferenceLine y={data.target} stroke="rgb(var(--surf-500))" strokeDasharray="4 4" />
              <Tooltip {...TIP} formatter={(v: any, name: any) => [v == null ? '—' : Math.round(Number(v)), name]} />
              <Line isAnimationActive={false} type="monotone" dataKey="leaderIndex" name="Руководитель" stroke={LEADER} strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
              <Line isAnimationActive={false} type="monotone" dataKey="growthIndex" name="Развитие" stroke={GROWTH} strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className={clsx('text-sm', MUTED)}>Пока нет отправленных недель за этот период — график появится после первого чек-ина.</p>
      )}
    </Section>
  )
}

function lastValue(points: CeoTrendPoint[], key: SmallKey): number | null {
  for (let i = points.length - 1; i >= 0; i--) {
    const v = points[i][key]
    if (v != null) return v
  }
  return null
}

function SmallCharts({ points }: { points: CeoTrendPoint[] }) {
  return (
    <Section title="Показатели за 12 недель">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {SMALL.map(m => {
          const last = lastValue(points, m.key)
          const has = points.some(p => p[m.key] != null)
          return (
            <div key={m.key} className="flex min-w-0 flex-col gap-1 rounded-lg border border-surface-200 p-2.5 dark:border-surface-700">
              <span className={clsx('truncate text-xs', MUTED)}>{m.label}</span>
              <span className="text-sm font-semibold tabular-nums text-surface-900 dark:text-surface-50">{last == null ? '—' : m.fmt(last)}</span>
              <div className="h-10 w-full" aria-hidden="true">
                {has && (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={points} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
                      <YAxis hide domain={['dataMin', 'dataMax']} />
                      <Line isAnimationActive={false} type="monotone" dataKey={m.key} stroke={LEADER} strokeWidth={1.5} dot={false} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

function WeeksTable({ data }: { data: CeoTrendView }) {
  return (
    <Section title="Недели">
      {data.weeks.length === 0 ? (
        <p className={clsx('text-sm', MUTED)}>За этот период недель с планом или чек-ином нет.</p>
      ) : (
        <ul className="flex flex-col">
          <li aria-hidden="true" className={clsx('hidden grid-cols-[150px_70px_70px_80px_minmax(0,1fr)] gap-3 pb-1 text-xs sm:grid', MUTED)}>
            <span>Неделя</span><span>Руковод.</span><span>Развитие</span><span>Приоритеты</span><span>Победа</span>
          </li>
          {data.weeks.map(w => {
            const sent = w.status === 'submitted'
            return (
              <li key={w.weekStart} className="border-t border-surface-200 dark:border-surface-700">
                <Link to={`/ceo?week=${w.weekStart}`}
                  className={clsx('flex min-h-[44px] flex-col gap-0.5 py-2 hover:bg-surface-100 sm:grid sm:grid-cols-[150px_70px_70px_80px_minmax(0,1fr)] sm:items-center sm:gap-3 dark:hover:bg-surface-700/40', FOCUS)}>
                  <span className="text-sm font-semibold tabular-nums text-surface-900 dark:text-surface-50">{weekRangeLabel(w.weekStart)}</span>
                  <span className="flex flex-wrap gap-x-3 text-sm sm:contents">
                    {sent ? (
                      <>
                        <span><span className={clsx('text-xs sm:hidden', MUTED)}>руководитель </span><IndexNumber value={w.leaderIndex} color={w.leaderColor} /></span>
                        <span><span className={clsx('text-xs sm:hidden', MUTED)}>развитие </span><IndexNumber value={w.growthIndex} color={w.growthColor} /></span>
                      </>
                    ) : (
                      <span className={clsx('text-xs sm:col-span-2', MUTED)}>не отправлена</span>
                    )}
                    <span className={clsx('tabular-nums', MUTED)}>
                      <span className="text-xs sm:hidden">приоритеты </span>{w.prioritiesTotal ? `${w.prioritiesDone}/${w.prioritiesTotal}` : '—'}
                    </span>
                  </span>
                  <span className="truncate text-xs text-surface-600 sm:text-sm dark:text-surface-300" title={w.win || undefined}>
                    {w.win || '—'}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}
