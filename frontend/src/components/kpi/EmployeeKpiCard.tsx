import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { kpiApi } from '@/services/api.service'
import KpiDetailsModal from './KpiDetailsModal'
import { SALES_KPI_ORDER, SALES_KPI_RULE } from './salesKpiRules'
import {
  TrendingUp, Building2, Phone, Mail, Calendar,
  Target, Activity, Camera, Briefcase, CheckSquare, Megaphone,
} from 'lucide-react'
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, subMonths } from 'date-fns'
import clsx from 'clsx'
import { kpiDay } from './kpiPeriod'

/** Период для KPI-карточки. Совпадает по ключам с виджетом на дашборде. */
export type KpiPeriod = 'today' | 'week' | 'month' | 'prev_month'

export const KPI_PERIOD_LABELS: Record<KpiPeriod, string> = {
  today:      'Сегодня',
  week:       'Неделя',
  month:      'Месяц',
  prev_month: 'Прошлый месяц',
}

/** Конвертация периода в from/to (yyyy-MM-dd). Экспортируется чтобы родитель
 *  с одним общим переключателем периода мог сразу передавать from/to всем
 *  KPI-карточкам без копипасты этой логики. */
export function kpiPeriodRange(p: KpiPeriod): { from: string; to: string } {
  const now = new Date()
  if (p === 'today') {
    const d = format(now, 'yyyy-MM-dd')
    return { from: d, to: d }
  }
  if (p === 'week') {
    return {
      from: format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
      to:   format(endOfWeek(now,   { weekStartsOn: 1 }), 'yyyy-MM-dd'),
    }
  }
  if (p === 'prev_month') {
    const prev = subMonths(now, 1)
    return {
      from: format(startOfMonth(prev), 'yyyy-MM-dd'),
      to:   format(endOfMonth(prev),   'yyyy-MM-dd'),
    }
  }
  return {
    from: format(startOfMonth(now), 'yyyy-MM-dd'),
    to:   format(endOfMonth(now),   'yyyy-MM-dd'),
  }
}

/** Универсальная KPI-метрика. */
export interface KpiItem {
  key: string
  label: string
  target: number
  value: number
  percent: number
  done: boolean
}

export interface UserKpi {
  userId: string
  role: string
  periodFrom: string
  periodTo: string
  overallPercent: number
  /** За период не было ни одной измеримой работы — оценки нет, а не ноль. */
  noData?: boolean
  items: KpiItem[]
}

/** Иконка для каждого ключа метрики. tasks_done и hours_logged выпилены
 *  в Wave 14 — оставлены fallback'ом на случай старых клиентов в очереди. */
const KEY_ICON: Record<string, any> = {
  board_delivery: CheckSquare,
  task_delivery: CheckSquare,
  content_on_time: CheckSquare,
  ads_report: Megaphone,
  stories_plan: Camera,
  cards_done: CheckSquare,
  deadline_rate: Target,
  activity_days: Activity,
  stories_posted: Camera,
  projects_managed: Briefcase,
  sales_funnel_progress: TrendingUp,
  sales_new_companies: Building2,
  sales_cold_calls: Phone,
  sales_personal_emails: Mail,
  sales_meetings: Calendar,
}

/** Пояснение к метрике под прогресс-баром — из «1.5 / 3» само по себе
 *  непонятно, откуда взялась половина. */
const METRIC_HINT: Record<string, string> = {
  board_delivery: 'Карточки, пришедшие к вам на этап: сдано в срок — 1, с опозданием — половина, просрочено и не сдано — 0.',
  task_delivery: 'Ваши задачи со сроком — выданные и свои: сдано в день срока или раньше — 1, позже — 0,4, не сдано — 0. Срок сегодня — считается, когда сдано или когда день закончился. Задачи без срока и копии публикаций из контент-плана не учитываются.',
  stories_plan: 'Проекты × дни: за день по каждому вашему проекту нужна хотя бы одна история. Сегодняшний день считается, когда история есть или когда день закончился.',
  content_on_time: 'Публикации ваших проектов или ваши карточки производства, чей день прошёл: сдано в свой день — 1, позже — 0,4, не сдано — 0. Сегодняшние считаются, когда сданы или когда день закончился. Дни, когда проект был на паузе, не считаются.',
  ads_report: 'Реклама ваших проектов в «Контроле»: закончилась — внесите отчёт (потрачено и итог) за 2 дня — 1, позже — 0,4, нет отчёта — 0. Суммы на KPI не влияют.',
  // Метрики менеджера продаж (15.11.2026) — те же правила, что на «Сегодня».
  // Оба вида ключа: /kpi/user отдаёт sales_cold_calls, /clients/kpi — cold_calls.
  ...Object.fromEntries(SALES_KPI_ORDER.flatMap(k => [[`sales_${k}`, SALES_KPI_RULE[k]], [k, SALES_KPI_RULE[k]]])),
}

function colorByPercent(p: number): string {
  if (p >= 100) return 'text-green-500'
  if (p >= 70) return 'text-surface-500'
  if (p >= 40) return 'text-surface-500'
  return 'text-red-500'
}

function PercentRing({ percent, size = 56 }: { percent: number; size?: number }) {
  const stroke = 5
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (Math.min(100, Math.max(0, percent)) / 100) * circumference
  return (
    <div className="relative inline-flex" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none"
          className="stroke-surface-200 dark:stroke-surface-700" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none"
          className={clsx('transition-[stroke-dashoffset]', colorByPercent(percent))}
          strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={offset} stroke="currentColor" />
      </svg>
      <div className={clsx(
        'absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums',
        colorByPercent(percent),
      )}>
        {percent}%
      </div>
    </div>
  )
}

/** Форматирование значения для чипа — десятичные у часов, % у дедлайн-метрики. */
function formatValue(item: KpiItem): string {
  if (item.key === 'deadline_rate') return `${item.value}%`
  if (item.key === 'hours_logged') return `${item.value}ч`
  return String(item.value)
}

interface Props {
  /** ID юзера. */
  userId: string
  /** Компактный режим — для карточек / виджета дашборда. */
  compact?: boolean
  /** Режим прогресс-бара: строка «Выполнение KPI» + полоса, фиксированной
   *  высоты. Для стандартизированных карточек сотрудников (одинаковый размер). */
  bar?: boolean
  /** Внешний период (если родитель управляет фильтром). */
  period?: KpiPeriod
  /** Прямой from/to (если нужно вручную, минуя enum). Имеет приоритет над `period`. */
  from?: string
  to?: string
  /** Показать ли встроенный переключатель периода (только для full mode). */
  showPeriodSelector?: boolean
  /** Предзагруженный KPI — позволяет переиспользовать карточку для bulk-данных. */
  kpi?: UserKpi | null
  /** Подпись в compact-режиме, когда работы за период не было. По умолчанию
   *  «— нет данных»; список сотрудников передаёт свой текст, чтобы карточки
   *  без KPI не выглядели «сломанными». */
  emptyLabel?: string
}

/**
 * Reusable KPI-карточка любого сотрудника (Wave 13/14).
 *  - compact: PercentRing + чипы каждой метрики value/target.
 *  - full: PercentRing 72px + прогресс-бары для каждой метрики.
 *  - showPeriodSelector в full mode добавляет встроенный chip-переключатель.
 */
export default function EmployeeKpiCard({
  userId, compact, bar, period: externalPeriod, from, to,
  showPeriodSelector, kpi: preloadedKpi, emptyLabel,
}: Props) {
  // Внутренний state переключателя — используется когда родитель не передал
  // ни period, ни from/to, но запросил showPeriodSelector.
  const [internalPeriod, setInternalPeriod] = useState<KpiPeriod>('month')

  // Resolve final from/to: from/to > externalPeriod > internalPeriod (если selector)
  let effectiveFrom = from
  let effectiveTo = to
  if (!effectiveFrom && !effectiveTo) {
    const range = kpiPeriodRange(externalPeriod ?? internalPeriod)
    effectiveFrom = range.from
    effectiveTo = range.to
  }

  const { data, isLoading } = useQuery({
    queryKey: ['kpi-user', userId, effectiveFrom, effectiveTo],
    queryFn: () => kpiApi.user(userId, { from: effectiveFrom, to: effectiveTo }),
    enabled: !!userId && !preloadedKpi,
    staleTime: 30_000,
  })

  // Стейт открытой модалки с детализацией метрики.
  const [openedMetric, setOpenedMetric] = useState<KpiItem | null>(null)

  const kpi: UserKpi | null = preloadedKpi ?? data
  if (!preloadedKpi && isLoading) {
    return <div className="text-xs text-surface-400 animate-pulse">Загрузка KPI…</div>
  }
  if (!kpi) return null

  const detailsModal = openedMetric && (
    <KpiDetailsModal
      open
      onClose={() => setOpenedMetric(null)}
      userId={userId}
      metric={openedMetric.key}
      metricLabel={openedMetric.label}
      from={effectiveFrom}
      to={effectiveTo}
    />
  )

  // Работы за период не было — показываем прочерк, а не 0%: ноль читается
  // как «плохо работал», хотя оценивать нечего (отпуск, новичок, роль без
  // карточек и сторис).
  const noData = kpi.noData || kpi.items.length === 0
  // Переключатель периода нужен и когда данных нет — иначе из состояния
  // «нет данных» не выбраться на странице сотрудника.
  const periodSwitch = showPeriodSelector && (
    // На телефоне — сетка 2×2: в строку «Прошлый месяц» сжималось в два этажа.
    <div className="flex gap-1 max-sm:grid max-sm:w-full max-sm:grid-cols-2">
      {(['today', 'week', 'month', 'prev_month'] as KpiPeriod[]).map(p => (
        <button
          key={p}
          type="button"
          onClick={() => setInternalPeriod(p)}
          className={clsx(
            'px-2.5 py-1 max-sm:py-2 rounded-md text-xs font-medium transition-colors',
            (externalPeriod ?? internalPeriod) === p
              ? 'bg-primary-600 text-white'
              : 'bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-600',
          )}
        >
          {KPI_PERIOD_LABELS[p]}
        </button>
      ))}
    </div>
  )
  // Режим «бар»: строка «Выполнение KPI» + полоса. Высота одинакова и при
  // данных, и при их отсутствии — карточки сотрудников не скачут по высоте.
  const renderBar = (percent: number | null) => {
    const has = percent != null
    const clamp = has ? Math.min(100, Math.max(0, percent)) : 0
    const barBg = !has ? '' : clamp >= 80 ? 'bg-green-500' : clamp >= 50 ? 'bg-amber-500' : 'bg-red-500'
    const pctText = !has
      ? 'text-surface-400 dark:text-surface-500'
      : clamp >= 80 ? 'text-green-600 dark:text-green-400'
        : clamp >= 50 ? 'text-amber-600 dark:text-amber-400'
          : 'text-red-500'
    return (
      <div>
        <div className="flex items-baseline justify-between gap-2 mb-1.5">
          <span className="text-xs text-surface-500 dark:text-surface-400">Выполнение KPI</span>
          <span className={clsx('text-xs font-bold tabular-nums', pctText)}>{has ? `${percent}%` : (emptyLabel || 'не ведётся')}</span>
        </div>
        <div className="h-1.5 rounded-full bg-surface-100 dark:bg-surface-700 overflow-hidden">
          {has && <div className={clsx('h-full rounded-full transition-[width]', barBg)} style={{ width: `${clamp}%` }} />}
        </div>
      </div>
    )
  }

  if (noData) {
    if (bar) return renderBar(null)
    return compact
      ? <span className="text-xs text-surface-400 dark:text-surface-500" title="За выбранный период работы для оценки не было">{emptyLabel || '— нет данных'}</span>
      : (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-semibold text-surface-300 dark:text-surface-600">—</span>
            <div>
              <p className="text-sm font-medium text-surface-600 dark:text-surface-300">Нет данных за период</p>
              <p className="text-xs text-surface-400 dark:text-surface-500">
                {kpiDay(kpi.periodFrom)}{' — '}
                {kpiDay(kpi.periodTo)}: работы для оценки не было
              </p>
            </div>
          </div>
          {periodSwitch}
        </div>
      )
  }

  if (bar) return renderBar(kpi.overallPercent)

  if (compact) {
    return (
      <>
        <div className="flex items-center gap-3 flex-wrap">
          <PercentRing percent={kpi.overallPercent} size={48} />
          <div className="flex flex-wrap gap-1.5">
            {kpi.items.map(it => {
              const Icon = KEY_ICON[it.key] || TrendingUp
              return (
                <button
                  key={it.key}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setOpenedMetric(it) }}
                  title={`${it.label}: ${formatValue(it)} / ${it.target}${it.key === 'deadline_rate' ? '%' : ''} (${it.percent}%) — кликни для подробностей`}
                  className={clsx(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer',
                    it.done
                      ? 'bg-green-50 text-green-700 hover:bg-green-100 dark:bg-green-900/30 dark:text-green-400 dark:hover:bg-green-900/50'
                      : it.percent >= 50
                        ? 'bg-surface-50 text-surface-700 hover:bg-surface-100 dark:bg-surface-900/30 dark:text-surface-400 dark:hover:bg-surface-900/50'
                        : 'bg-surface-100 text-surface-600 hover:bg-surface-200 dark:bg-surface-700 dark:text-surface-300 dark:hover:bg-surface-600',
                  )}
                >
                  <Icon size={11} />
                  <span className="tabular-nums">{formatValue(it)}/{it.target}{it.key === 'deadline_rate' ? '%' : ''}</span>
                </button>
              )
            })}
          </div>
        </div>
        {detailsModal}
      </>
    )
  }

  // Full mode
  return (
    <>
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-4">
          <PercentRing percent={kpi.overallPercent} size={72} />
          <div>
            <p className="text-sm font-semibold text-surface-700 dark:text-surface-200">
              Выполнение KPI за период
            </p>
            <p className="text-xs text-surface-400 dark:text-surface-500">
              {kpiDay(kpi.periodFrom)}{' — '}
              {kpiDay(kpi.periodTo)}
            </p>
          </div>
        </div>
        {periodSwitch}
      </div>
      <div className="space-y-2">
        {kpi.items.map(it => {
          const Icon = KEY_ICON[it.key] || TrendingUp
          return (
            <button
              key={it.key}
              type="button"
              onClick={() => setOpenedMetric(it)}
              title="Кликни чтобы посмотреть подробности"
              className="w-full text-left space-y-1 p-1 -mx-1 rounded-md hover:bg-surface-50 dark:hover:bg-surface-700/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-surface-700 dark:text-surface-200">
                  <Icon size={13} className={colorByPercent(it.percent)} />
                  {it.label}
                </span>
                <span className="tabular-nums text-surface-500 dark:text-surface-400">
                  <b className={clsx('font-bold', colorByPercent(it.percent))}>{formatValue(it)}</b>
                  {' / '}{it.target}{it.key === 'deadline_rate' ? '%' : ''}
                  <span className="ml-2 text-[10px]">({it.percent}%)</span>
                </span>
              </div>
              <div className="h-1.5 bg-surface-100 dark:bg-surface-700 rounded-full overflow-hidden">
                <div
                  className={clsx(
                    'h-full transition-[width] duration-300',
                    it.done
                      ? 'bg-green-500'
                      : it.percent >= 70 ? 'bg-surface-500'
                      : it.percent >= 40 ? 'bg-surface-500'
                      : 'bg-red-500',
                  )}
                  style={{ width: `${Math.min(100, it.percent)}%` }}
                />
              </div>
              {METRIC_HINT[it.key] && (
                <p className="text-[11px] text-surface-400 dark:text-surface-500 leading-snug">
                  {METRIC_HINT[it.key]}
                </p>
              )}
            </button>
          )
        })}
      </div>
    </div>
    {detailsModal}
    </>
  )
}
