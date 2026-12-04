import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Briefcase, Check, Sprout, X } from 'lucide-react'
import { goalsApi, useGoals, useGoalsInvalidate, type Goal } from '@/services/game-goals.api'
import { errorText } from '../gameUi'
import GameSheet from '../rewards/GameSheet'
import GoalHouse from './GoalHouse'
import '../founder.css'

/**
 * «Личное развитие» (05.12.2026; v3.1): основатель одобряет цели команды.
 * Кто (только имя), цель, срок; «Одобрить» или «Отклонить» с причиной.
 * GoalsApprovalButton — значок «Цели N» в шапке «Команды»; по нажатию — игровой лист со списком.
 */
export interface GoalsApprovalProps {
  /** Заголовок. По умолчанию «Цели на одобрение»; null — без заголовка (в листе). */
  title?: string | null
  /** Пустой список — ничего не рисовать. По умолчанию true. */
  hideEmpty?: boolean
  className?: string
}

const firstName = (name: string) => String(name || '').trim().split(/\s+/)[0] || ''

/** Цели, ждущие решения основателя. */
export function usePendingGoals(): Goal[] {
  const q = useGoals()
  return (q.data?.toApprove ?? []).filter(g => g.status === 'pending')
}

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
    <li className="gfd-card">
      <div className="gfd-row">
        <GoalHouse goal={goal} size={56} className="flex-none" />
        <div className="gfd-grow">
          <span className="gfd-name">{who}</span>
          <span className="gfd-text">{goal.title}</span>
          <span className="gfd-small" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} data-tip={goal.kind === 'business' ? 'По бизнесу' : 'Личное'}>
              <KindIcon size={12} aria-hidden="true" />{goal.kind === 'business' ? 'бизнес' : 'личное'}
            </span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }} data-tip="Срок цели в днях">{goal.targetDays} дн.</span>
          </span>
        </div>
      </div>

      {rejecting ? (
        <form style={{ display: 'flex', flexDirection: 'column', gap: 6 }} onSubmit={e => { e.preventDefault(); if (!busy) reject.mutate() }}>
          <label htmlFor={reasonId} className="sr-only">Причина отказа</label>
          <input id={reasonId} className="gsh-input" value={reason} autoFocus maxLength={200}
            placeholder="Причина (можно пусто)" onChange={e => setReason(e.target.value)} />
          <div className="gfd-two">
            <button type="button" className="gsh-btn" onClick={() => setRejecting(false)} disabled={busy}>Отмена</button>
            <button type="submit" className="gsh-btn" disabled={busy} aria-busy={reject.isPending}>Отклонить</button>
          </div>
        </form>
      ) : (
        <div className="gfd-two">
          <button type="button" className="gsh-btn" disabled={busy}
            onClick={() => setRejecting(true)} aria-label={`Отклонить цель: ${who}, ${goal.title}`}
            data-tip="Цель не начнётся. Можно написать причину">
            <X size={16} aria-hidden="true" />Отклонить
          </button>
          <button type="button" className="gsh-btn" data-main="" disabled={busy} aria-busy={approve.isPending}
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
  const list = usePendingGoals()
  const headId = useId()
  if (hideEmpty && list.length === 0) return null

  return (
    <section className={['gfd gsh-sec', className].filter(Boolean).join(' ')} aria-labelledby={title ? headId : undefined} aria-label={title ? undefined : 'Цели на одобрение'}>
      {title && (
        <h2 id={headId} className="gsh-h" data-tip="Команда предлагает цели. После одобрения у человека начинает строиться дом.">
          {title}
          {list.length > 0 && <span className="gfd-n" aria-label={`${list.length} ждут`}>{list.length}</span>}
        </h2>
      )}
      {list.length === 0
        ? <p className="gsh-muted" style={{ margin: 0 }}>Новых целей нет</p>
        : <ul className="gfd-list">{list.map(g => <ApprovalRow key={g.id} goal={g} />)}</ul>}
    </section>
  )
}

/** «Цели N» в шапке «Команды»: число — цели, ждущие одобрения; лист — список с «Одобрить» / «Отклонить». */
export function GoalsApprovalButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const n = usePendingGoals().length
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        aria-label={n ? `Цели: ${n} ждут одобрения` : 'Цели команды'}
        data-tip-t="Цели команды" data-tip="Личное развитие: человек ставит цель, вы одобряете — у него растёт дом."
        className={['gfd-chip', className].filter(Boolean).join(' ')} data-alert={n ? '' : undefined} data-compact="">
        <Sprout size={16} aria-hidden="true" style={{ color: '#4ADE80' }} />
        <span className="gfd-label">Цели</span>
        {n > 0 && <span className="gfd-n" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
      </button>
      <GameSheet open={open} onClose={() => setOpen(false)} title="Цели команды" width={460}>
        <GoalsApproval title={null} hideEmpty={false} />
      </GameSheet>
    </>
  )
}
