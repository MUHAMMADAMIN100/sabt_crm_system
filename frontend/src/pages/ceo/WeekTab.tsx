// «Неделя» (CEO_SPEC §4.2): шапка с переключателем недели и статусом, оба
// индекса, приоритеты, часы на стратегию, встречи 1:1. План, чек-ин и новая
// встреча 1:1 — нижними листами (на компьютере — окном по центру).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight, ClipboardCheck, Loader2, ListChecks, Plus, Undo2 } from 'lucide-react'
import { SkeletonCard } from '@/components/ui'
import { ErrorCard } from '@/pages/sales/salesUi'
import { errorText } from '@/components/sales/leadUtils'
import { useUrlFlag, useUrlState } from '@/lib/urlState'
import { mondayOf, pluralRu } from '@/lib/goals'
import { addDays, isYmd, num, weekRangeLabel, weekStatusLabel, whenLabel } from '@/lib/ceo'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import type { CeoPriorityView, CeoSourceItem, CeoWeekView } from '@/types/ceo'
import { FOCUS, IndexParts, IndexTile, MUTED, Section } from './ceoUi'
import PlanSheet from './PlanSheet'
import CheckinSheet from './CheckinSheet'
import MeetingSheet from './MeetingSheet'

/** Ответ записи — сразу в кэш недели; виджет и динамика перечитаются. */
export function applyWeek(qc: QueryClient, key: readonly unknown[], res: CeoWeekView) {
  qc.setQueryData(key, res)
  qc.invalidateQueries({ queryKey: ceoKeys.widget })
  qc.invalidateQueries({ queryKey: ['ceo', 'trend'] })
}

const STATUS_WORD: Record<string, string> = { new: 'новая', in_progress: 'в работе', done: 'выполнена', cancelled: 'отменена', review: 'на проверке' }

export function taskStatusWord(s: string | null | undefined): string {
  return s ? STATUS_WORD[s] ?? s : ''
}

export default function WeekTab() {
  const qc = useQueryClient()
  const [weekRaw, setWeek] = useUrlState<string>('week', '')
  const week = isYmd(weekRaw) ? mondayOf(weekRaw) : ''
  const [checkinOpen, setCheckinOpen] = useUrlFlag('checkin')
  const [planOpen, setPlanOpen] = useState(false)
  const [meetingOpen, setMeetingOpen] = useState(false)
  const [partsOpen, setPartsOpen] = useState(false)
  const key = ceoKeys.week(week || 'current')

  const q = useQuery({
    queryKey: key,
    queryFn: () => ceoApi.week(week || undefined),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
  const data = q.data
  const stale = q.isPlaceholderData

  const carry = useMutation({
    mutationFn: (ws: string) => ceoApi.carryOver(ws),
    onSuccess: res => {
      const before = data?.priorities.length ?? 0
      applyWeek(qc, key, res)
      const added = res.priorities.length - before
      if (res.warnings.length) res.warnings.forEach(w => toast(w))
      else if (added > 0) toast.success(`Перенесено: ${added} ${pluralRu(added, 'приоритет', 'приоритета', 'приоритетов')}`)
      else toast('Переносить нечего')
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось перенести приоритеты')),
  })

  const toggle = useMutation({
    mutationFn: (p: { id: string; done: boolean }) => ceoApi.patchPriority(p.id, { done: p.done }),
    onSuccess: res => applyWeek(qc, key, res),
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось отметить приоритет')),
  })

  const currentMonday = data ? mondayOf(data.today) : ''
  const go = (ws: string) => setWeek(ws === currentMonday ? '' : ws)

  if (!data) {
    return q.isPending
      ? <div aria-busy="true" className="flex flex-col gap-4"><SkeletonCard /><SkeletonCard /></div>
      : <ErrorCard text={errorText(q.error, 'Не удалось загрузить неделю.')} onRetry={() => q.refetch()} />
  }

  const submitted = data.status === 'submitted'
  const canCheckin = !data.isFuture
  const meetings = data.auto.oneOnOnePlanned.items

  return (
    <div aria-busy={stale} className={clsx('flex flex-col gap-4 transition-opacity', stale && 'pointer-events-none opacity-60')}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <WeekSwitcher weekStart={data.weekStart} today={data.today} onChange={go} />
          {data.weekStart !== currentMonday && (
            <button type="button" onClick={() => go(currentMonday)} className="btn-ghost min-h-[44px] text-[13px] lg:min-h-[36px]">
              Текущая неделя
            </button>
          )}
        </div>
        <p className={clsx('text-sm', MUTED)}>
          <span className="font-semibold text-surface-800 dark:text-surface-100">{weekStatusLabel(data)}</span>
          {' · '}Недель подряд с чек-ином: <span className="tabular-nums">{data.streak}</span>
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
        <button type="button" onClick={() => setPlanOpen(true)}
          className={clsx(data.hasPlan ? 'btn-secondary' : 'btn-primary', 'min-h-[48px] lg:min-h-[40px]')}>
          <ListChecks size={16} aria-hidden="true" /> {data.hasPlan ? 'Изменить план' : 'Составить план'}
        </button>
        {canCheckin && (
          <button type="button" onClick={() => setCheckinOpen(true)}
            className={clsx(data.hasPlan && !submitted ? 'btn-primary' : 'btn-secondary', 'min-h-[48px] lg:min-h-[40px]')}>
            <ClipboardCheck size={16} aria-hidden="true" /> {submitted ? 'Открыть чек-ин' : 'Заполнить чек-ин'}
          </button>
        )}
      </div>

      <Section
        title={submitted ? 'Индексы недели' : 'Индексы недели — предварительно'}
        action={(
          <button type="button" aria-expanded={partsOpen} onClick={() => setPartsOpen(v => !v)}
            className="btn-ghost min-h-[44px] text-[13px] lg:min-h-[32px]">
            {partsOpen ? 'Скрыть расчёт' : 'Из чего индекс'}
          </button>
        )}
      >
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <IndexTile title="Индекс руководителя" index={data.leader} />
          <IndexTile title="Индекс развития" index={data.growth} />
        </div>
        {partsOpen && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div><p className="mb-1 text-xs font-semibold text-surface-700 dark:text-surface-200">Руководитель · баллы</p><IndexParts index={data.leader} /></div>
            <div><p className="mb-1 text-xs font-semibold text-surface-700 dark:text-surface-200">Развитие · баллы</p><IndexParts index={data.growth} /></div>
          </div>
        )}
        {data.warnings.length > 0 && (
          <ul className="flex flex-col gap-1 text-[13px] text-amber-700 dark:text-amber-400">
            {data.warnings.map(w => <li key={w}>{w}</li>)}
          </ul>
        )}
      </Section>

      <Section
        title={<>Приоритеты недели{data.prioritiesDone.total > 0 && <span className={clsx('ml-2 text-sm font-normal tabular-nums', MUTED)}>{data.prioritiesDone.done} из {data.prioritiesDone.total}</span>}</>}
        action={data.priorities.length < 3 ? (
          <button type="button" onClick={() => carry.mutate(data.weekStart)} disabled={carry.isPending}
            className="btn-ghost min-h-[44px] text-[13px] lg:min-h-[32px]">
            {carry.isPending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Undo2 size={14} aria-hidden="true" />}
            Перенести незакрытые приоритеты прошлой недели
          </button>
        ) : undefined}
      >
        {data.priorities.length === 0 ? (
          <p className={clsx('text-sm', MUTED)}>
            Приоритетов пока нет. Три главных дела недели — и к каждому, на какой результат «Компаса» оно работает.
          </p>
        ) : (
          <ul className="flex flex-col">
            {data.priorities.map(p => (
              <PriorityRow key={p.id} p={p} busy={toggle.isPending && toggle.variables?.id === p.id}
                onToggle={done => toggle.mutate({ id: p.id, done })} />
            ))}
          </ul>
        )}
        <p className={clsx('text-sm', MUTED)}>
          Часы на стратегию: план <b className="font-semibold tabular-nums text-surface-900 dark:text-surface-50">{data.strategyHoursPlan == null ? '—' : `${num(data.strategyHoursPlan)} ч`}</b>
          {' · '}факт <b className="font-semibold tabular-nums text-surface-900 dark:text-surface-50">{data.values.strategyHours == null ? '—' : `${num(data.values.strategyHours)} ч`}</b>
        </p>
      </Section>

      <Section
        title={<>Встречи 1:1{meetings.length > 0 && <span className={clsx('ml-2 text-sm font-normal tabular-nums', MUTED)}>{meetings.length}</span>}</>}
        action={(
          <button type="button" onClick={() => setMeetingOpen(true)} className="btn-secondary min-h-[44px] text-[13px] lg:min-h-[32px]">
            <Plus size={14} aria-hidden="true" /> Запланировать 1:1
          </button>
        )}
      >
        {meetings.length === 0 ? (
          <p className={clsx('text-sm', MUTED)}>На этой неделе встреч один на один нет. Встреча — из календаря: вы и ровно один сотрудник.</p>
        ) : (
          <ul className="flex flex-col">
            {meetings.map(m => <MeetingRow key={m.id} m={m} />)}
          </ul>
        )}
      </Section>

      <PlanSheet open={planOpen} onClose={() => setPlanOpen(false)} week={data} queryKey={key} />
      <CheckinSheet open={checkinOpen && canCheckin} onClose={() => setCheckinOpen(false)} week={data} queryKey={key} />
      <MeetingSheet open={meetingOpen} onClose={() => setMeetingOpen(false)} week={data} />
    </div>
  )
}

function WeekSwitcher({ weekStart, today, onChange }: { weekStart: string; today: string; onChange: (ws: string) => void }) {
  const arrow = clsx(
    'flex h-11 w-11 items-center justify-center text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-900 lg:h-9 lg:w-9 dark:text-surface-400 dark:hover:bg-surface-700 dark:hover:text-white',
    FOCUS,
  )
  return (
    <div role="group" aria-label="Неделя"
      className="inline-flex items-center rounded-lg border border-surface-300 bg-surface-50 dark:border-surface-600 dark:bg-surface-800">
      <button type="button" aria-label="Предыдущая неделя" onClick={() => onChange(addDays(weekStart, -7))} className={clsx(arrow, 'rounded-l-lg')}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span aria-live="polite" className="min-w-[150px] px-1 text-center text-sm font-semibold tabular-nums text-surface-900 dark:text-surface-50">
        {weekRangeLabel(weekStart, today)}
      </span>
      <button type="button" aria-label="Следующая неделя" onClick={() => onChange(addDays(weekStart, 7))} className={clsx(arrow, 'rounded-r-lg')}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  )
}

/** Строка приоритета: отметка, название, на что работает и задача. */
export function PriorityRow({ p, busy, done, onToggle }: {
  p: CeoPriorityView
  busy?: boolean
  /** Отметка из черновика чек-ина (иначе — с сервера). */
  done?: boolean
  onToggle: (done: boolean) => void
}) {
  const byTask = p.doneBy === 'task'
  const checked = byTask || (done ?? p.done)
  const id = `ceo-prio-${p.id}`
  return (
    <li className="flex items-start gap-3 border-t border-surface-200 py-2 first:border-t-0 dark:border-surface-700">
      <label htmlFor={id} className="-m-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
        <input id={id} type="checkbox" className="h-5 w-5 accent-green-600" checked={checked} disabled={busy || byTask}
          onChange={e => onToggle(e.target.checked)} />
      </label>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
        <label htmlFor={id} className={clsx('break-words text-sm font-semibold', checked ? 'text-green-700 dark:text-green-400' : 'text-surface-900 dark:text-surface-50')}>
          {p.title}
        </label>
        {(p.keyResult || p.task || p.carryCount > 0) && (
          <p className={clsx('break-words text-xs', MUTED)}>
            {p.keyResult && <>→ {p.keyResult.title}</>}
            {p.keyResult && p.task && ' · '}
            {p.task && (
              <Link to={`/tasks/${p.task.id}`} className={clsx('underline-offset-2 hover:underline', FOCUS)}>
                задача «{p.task.title}»{p.task.status ? `, ${taskStatusWord(p.task.status)}` : ''}
              </Link>
            )}
            {p.carryCount > 0 && <>{(p.keyResult || p.task) && ' · '}переносится {p.carryCount + 1}-ю неделю</>}
          </p>
        )}
        {byTask && <p className={clsx('text-xs', MUTED)}>отмечен сам: задача выполнена</p>}
      </div>
    </li>
  )
}

function MeetingRow({ m }: { m: CeoSourceItem }) {
  const cancelled = m.status === 'cancelled'
  const state = cancelled ? 'отменена' : m.held ? 'проведена' : 'запланирована'
  return (
    <li className="border-t border-surface-200 first:border-t-0 dark:border-surface-700">
      <Link to={`/tasks/${m.id}`} className={clsx('flex min-h-[44px] flex-col justify-center gap-0.5 py-2 hover:opacity-80', FOCUS)}>
        <span className={clsx('break-words text-sm font-semibold', cancelled ? 'text-surface-400 line-through dark:text-surface-500' : 'text-surface-900 dark:text-surface-50')}>
          {m.person || m.title}
        </span>
        <span className={clsx('text-xs', MUTED)}>{[whenLabel(m.at), state].filter(Boolean).join(' · ')}</span>
      </Link>
    </li>
  )
}
