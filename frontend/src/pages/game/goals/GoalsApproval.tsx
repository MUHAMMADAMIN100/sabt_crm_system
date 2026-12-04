import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Briefcase, Check, Sprout, X } from 'lucide-react'
import { goalsApi, useGoals, useGoalsInvalidate, type Goal } from '@/services/game-goals.api'
import { errorText } from '../gameUi'
import { FOCUS, MUTED } from '../founderKit'
import GoalHouse from './GoalHouse'

/**
 * «Личное развитие» (05.12.2026): основатель одобряет цели команды.
 * Кто (только имя), цель, срок; «Одобрить» или «Отклонить» с причиной.
 */
export interface GoalsApprovalProps {
  /** Заголовок. По умолчанию «Цели на одобрение». */
  title?: string
  /** Пустой список — ничего не рисовать. По умолчанию true. */
  hideEmpty?: boolean
  className?: string
}

const firstName = (name: string) => String(name || '').trim().split(/\s+/)[0] || ''

function ApprovalRow({ goal }: { goal: Goal }) {
  const invalidate = useGoalsInvalidate()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const reasonId = useId()
  const who = firstName(goal.userName)
  const KindIcon = goal.kind === 'business' ? Briefcase : Sprout

  const approve = useMutation({
    mutationFn: () => goalsApi.approve(goal.id),
    onSuccess: () => { void invalidate(); toast.success(`${who}: стройка началась`) },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось одобрить.')),
  })
  const reject = useMutation({
    mutationFn: () => goalsApi.reject(goal.id, reason.trim() || undefined),
    onSuccess: () => { void invalidate(); toast.success('Цель отклонена') },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось отклонить.')),
  })
  const busy = approve.isPending || reject.isPending

  return (
    <li className="card flex flex-col gap-2 p-3">
      <div className="flex items-center gap-3">
        <GoalHouse goal={goal} size={56} className="flex-none" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{who}</div>
          <div className="line-clamp-2 text-sm leading-snug">{goal.title}</div>
          <div className={clsx('mt-0.5 flex items-center gap-2 text-xs', MUTED)}>
            <span className="inline-flex items-center gap-1" data-tip={goal.kind === 'business' ? 'По бизнесу' : 'Личное'}>
              <KindIcon size={12} aria-hidden="true" />{goal.kind === 'business' ? 'бизнес' : 'личное'}
            </span>
            <span className="tabular-nums" data-tip="Срок цели в днях">{goal.targetDays} дн.</span>
          </div>
        </div>
      </div>

      {rejecting ? (
        <form className="flex flex-col gap-2" onSubmit={e => { e.preventDefault(); if (!busy) reject.mutate() }}>
          <label htmlFor={reasonId} className="sr-only">Причина отказа</label>
          <input id={reasonId} className="input min-h-[44px]" value={reason} autoFocus maxLength={200}
            placeholder="Причина (можно пусто)" onChange={e => setReason(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={clsx('btn-secondary min-h-[44px]', FOCUS)} onClick={() => setRejecting(false)} disabled={busy}>
              Отмена
            </button>
            <button type="submit" className={clsx('btn btn-danger min-h-[44px]', FOCUS)} disabled={busy}>
              Отклонить
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={clsx('btn-secondary min-h-[44px] gap-1', FOCUS)} disabled={busy}
            onClick={() => setRejecting(true)} aria-label={`Отклонить цель: ${who}, ${goal.title}`}
            data-tip="Цель не начнётся. Можно написать причину">
            <X size={16} aria-hidden="true" />Отклонить
          </button>
          <button type="button" className={clsx('btn-primary min-h-[44px] gap-1', FOCUS)} disabled={busy}
            onClick={() => approve.mutate()} aria-label={`Одобрить цель: ${who}, ${goal.title}`}
            data-tip="Стройка начнётся сразу">
            <Check size={16} aria-hidden="true" />Одобрить
          </button>
        </div>
      )}
    </li>
  )
}

export default function GoalsApproval({ title = 'Цели на одобрение', hideEmpty = true, className }: GoalsApprovalProps) {
  const q = useGoals()
  const headId = useId()
  const list = (q.data?.toApprove ?? []).filter(g => g.status === 'pending')
  if (hideEmpty && list.length === 0) return null

  return (
    <section className={clsx('flex flex-col gap-3', className)} aria-labelledby={headId}>
      <h2 id={headId} className="flex items-center gap-2 text-base font-semibold"
        data-tip="Команда предлагает цели. После одобрения у человека начинает строиться дом.">
        {title}
        {list.length > 0 && (
          <span className="rounded-full bg-amber-400 px-2 text-xs font-bold text-amber-950" aria-label={`${list.length} ждут`}>{list.length}</span>
        )}
      </h2>
      {list.length === 0
        ? <p className={clsx('text-sm', MUTED)}>Новых целей нет</p>
        : <ul className="grid gap-3 sm:grid-cols-2">{list.map(g => <ApprovalRow key={g.id} goal={g} />)}</ul>}
    </section>
  )
}
