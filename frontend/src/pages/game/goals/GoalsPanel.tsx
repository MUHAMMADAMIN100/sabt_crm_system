import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Archive, Check, Flame, Plus } from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { GOAL_LIMITS, goalsApi, useGoalCheckin, useGoals, useGoalsInvalidate, type Goal } from '@/services/game-goals.api'
import { errorText, plural } from '../gameUi'
import { FOCUS, MUTED } from '../founderKit'
import GoalHouse from './GoalHouse'
import { NewGoalForm } from './NewGoalDialog'
import './goals.css'

/**
 * «Личное развитие» (владелец 05.12.2026): мои цели — сетка домов. Под домом название,
 * «N из M дней», огонёк серии и крупная кнопка «Сделал сегодня ✓». Пояснения — в data-tip.
 * v3.1: новая цель и «убрать?» — прямо в панели (панель живёт в листе игры, окно поверх листа не нужно).
 * Карточка — строкой (дом слева, название в 2 строки, кнопка во всю ширину справа); сетка по ширине
 * места (.gl-grid), а не экрана: в листе 420–480 px — одна колонка, название не обрезается.
 */
export interface GoalsPanelProps {
  /** Основатель: цели активны сразу. По умолчанию — по роли текущего пользователя. */
  isFounder?: boolean
  /** Заголовок секции. По умолчанию «Мои цели». */
  title?: string
  className?: string
}

const SHOWN: Goal['status'][] = ['active', 'pending', 'done', 'rejected']
const ORDER: Record<string, number> = { active: 0, pending: 1, rejected: 2, done: 3 }

function GoalCard({ goal, joy, onCheck, onArchive, busy, coins }: {
  goal: Goal; joy: number; onCheck: () => void; onArchive: () => void; busy: boolean
  /** Монета за отметку дня — у всех, кроме основателя (он монет не зарабатывает). */
  coins: boolean
}) {
  const [asking, setAsking] = useState(false)
  const active = goal.status === 'active'
  const open = active || goal.status === 'pending'
  const days = `${goal.checkins} из ${goal.targetDays} ${plural(goal.targetDays, 'дня', 'дней', 'дней')}`
  // Карточка строкой: дом слева, справа название (2 строки), дни и нижний ряд — кнопка и «убрать».
  return (
    <li className="card relative flex items-center gap-3 p-3 text-left">
      {asking && (
        <div role="group" aria-label={`Убрать цель «${goal.title}»?`}
          className="absolute inset-0 z-[1] flex items-center gap-2 rounded-[inherit] bg-surface-900/95 p-3">
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="text-sm">Убрать цель?</b>
            <span className={clsx('text-xs', MUTED)}>Стройка остановится</span>
          </span>
          <button type="button" className={clsx('btn-danger min-h-[44px] flex-none px-3', FOCUS)} onClick={() => { setAsking(false); onArchive() }}>Убрать</button>
          <button type="button" className={clsx('btn-secondary min-h-[44px] flex-none px-3', FOCUS)} onClick={() => setAsking(false)} autoFocus>Нет</button>
        </div>
      )}

      <span className="flex-none"><GoalHouse goal={goal} joy={joy} size={88} /></span>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="line-clamp-2 text-sm font-semibold leading-tight" title={goal.title}>{goal.title}</h3>

        {(active || goal.status === 'done') && (
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <span className={MUTED} data-tip="Сколько дней отмечено из срока цели">{days}</span>
            {goal.streak > 0 && (
              <span key={joy} className={clsx('inline-flex items-center gap-0.5 font-semibold text-orange-500 dark:text-orange-400', joy ? 'gl-pop' : '')}
                data-tip="Серия: дней подряд без пропуска" aria-label={`Серия ${goal.streak} ${plural(goal.streak, 'день', 'дня', 'дней')} подряд`}>
                <Flame size={14} aria-hidden="true" />{goal.streak}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          {active && (goal.checkedToday
            ? (
              <button type="button" disabled
                className="inline-flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
                data-tip="Сегодня уже отмечено. Завтра — снова">
                Отмечено <Check size={16} aria-hidden="true" />
              </button>
            )
            : (
              <button type="button" onClick={onCheck} disabled={busy}
                className={clsx('gl-check btn-primary min-h-[48px] min-w-0 flex-1 gap-1.5 whitespace-nowrap px-3 text-[15px]', FOCUS)}
                aria-label={`Сделал сегодня: ${goal.title}`} data-tip={coins ? 'Отметьте — дом подрастёт, +1 монета за день' : 'Отметьте — дом подрастёт'}>
                Сделал сегодня <Check size={18} aria-hidden="true" />
              </button>
            ))}
          {goal.status === 'pending' && <span className={clsx('flex-1 text-xs', MUTED)} data-tip="Основатель посмотрит и одобрит">ждёт одобрения</span>}
          {goal.status === 'rejected' && (
            <span className="flex-1 text-xs text-orange-600 dark:text-orange-400" data-tip={goal.reason || 'Без причины'}>не одобрена</span>
          )}
          {goal.status === 'done' && <span className="flex-1 text-xs font-semibold text-amber-600 dark:text-amber-300">Построено!</span>}
          <button type="button" onClick={() => (open ? setAsking(true) : onArchive())}
            className={clsx('flex h-11 w-11 flex-none items-center justify-center rounded-lg opacity-60 hover:opacity-100', MUTED, FOCUS)}
            aria-label={`Убрать цель «${goal.title}»`} data-tip="Убрать цель">
            <Archive size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  )
}

export default function GoalsPanel({ isFounder, title = 'Мои цели', className }: GoalsPanelProps) {
  const role = useAuthStore(s => s.user?.role)
  const founder = isFounder ?? role === 'founder'
  const q = useGoals()
  const invalidate = useGoalsInvalidate()
  const [joy, setJoy] = useState<Record<string, number>>({})
  const [newOpen, setNewOpen] = useState(false)
  const headId = useId()
  const [live, setLive] = useState('')

  const checkin = useGoalCheckin(e => toast.error(errorText(e, 'Не получилось отметить. Попробуйте ещё раз.')), { coins: !founder })
  const archive = useMutation({
    mutationFn: (id: string) => goalsApi.archive(id),
    onSuccess: () => { void invalidate() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось убрать цель.')),
  })

  const goals = (q.data?.mine ?? [])
    .filter(g => SHOWN.includes(g.status))
    .sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9))
  const busyCount = goals.filter(g => g.status === 'active' || g.status === 'pending').length
  const full = busyCount >= GOAL_LIMITS.active

  const check = (g: Goal) => {
    if (g.checkedToday || checkin.isPending) return
    setJoy(j => ({ ...j, [g.id]: (j[g.id] ?? 0) + 1 }))
    setLive(`Отмечено: ${g.title}. Дом подрос.`)
    checkin.mutate(g.id)
  }

  return (
    <section className={clsx('flex flex-col gap-3', className)} aria-labelledby={headId}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={headId} className="text-base font-semibold" data-tip="Каждая цель — дом. Отмечайте «Сделал сегодня», и он строится: участок, фундамент, стены, крыша, флаг.">
          {title}
        </h2>
        <button type="button" onClick={() => setNewOpen(true)} disabled={full || newOpen}
          className={clsx('btn-secondary min-h-[44px] gap-1', FOCUS)}
          data-tip={full ? `Не больше ${GOAL_LIMITS.active} целей сразу` : founder ? 'Ваша цель начнётся сразу' : 'Цель уйдёт основателю на одобрение'}>
          <Plus size={16} aria-hidden="true" />Новая цель
        </button>
      </div>

      {q.isLoading && <div className={clsx('card px-4 py-8 text-center text-sm', MUTED)} role="status">Загружаю цели…</div>}
      {q.isError && (
        <div className="card flex flex-col items-center gap-2 px-4 py-6 text-center text-sm" role="alert">
          <span>Цели не загрузились</span>
          <button type="button" className={clsx('btn-secondary min-h-[44px]', FOCUS)} onClick={() => void q.refetch()}>Повторить</button>
        </div>
      )}

      {newOpen && (
        <div className="card p-3">
          <NewGoalForm isFounder={founder} onDone={() => setNewOpen(false)} />
        </div>
      )}

      {q.isSuccess && goals.length === 0 && !newOpen && (
        <button type="button" onClick={() => setNewOpen(true)}
          className={clsx('card flex flex-col items-center gap-1 border-dashed px-4 py-6 text-center', FOCUS)}
          aria-label="Поставить первую цель"
          data-tip="Выберите привычку на 7–90 дней — и стройте свой дом">
          <GoalHouse goal={{ title: 'Новая цель', kind: 'personal', status: 'active', stage: 0, checkedToday: false, reason: null }} size={96} />
          <span className="text-sm font-semibold">Поставить первую цель</span>
        </button>
      )}

      {goals.length > 0 && (
        <ul className="gl-grid">
          {goals.map(g => (
            <GoalCard key={g.id} goal={g} joy={joy[g.id] ?? 0} busy={checkin.isPending} coins={!founder}
              onCheck={() => check(g)} onArchive={() => archive.mutate(g.id)} />
          ))}
        </ul>
      )}

      <span className="sr-only" aria-live="polite">{live}</span>

    </section>
  )
}
