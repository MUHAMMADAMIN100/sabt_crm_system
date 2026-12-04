import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Briefcase, Sprout } from 'lucide-react'
import { Modal } from '@/components/ui'
import { GOAL_DAYS, GOAL_LIMITS, goalsApi, useGoalsInvalidate, type Goal, type GoalKind } from '@/services/game-goals.api'
import { errorText } from '../gameUi'
import { FOCUS } from '../founderKit'

/**
 * «Личное развитие» (05.12.2026): новая цель. Название, тип, срок чипами.
 * Сотрудник отправляет на одобрение, основатель начинает сразу.
 */
export interface NewGoalDialogProps {
  open: boolean
  onClose: () => void
  /** Основатель: кнопка «Начать», цель активна сразу. */
  isFounder?: boolean
  onCreated?: (goal: Goal) => void
}

const KINDS: { k: GoalKind; label: string; tip: string; Icon: typeof Sprout }[] = [
  { k: 'personal', label: 'Личное', tip: 'Привычка или навык для себя: спорт, чтение, язык', Icon: Sprout },
  { k: 'business', label: 'По бизнесу', tip: 'Рабочая привычка: звонки, контент, учёба по делу', Icon: Briefcase },
]

const chip = (on: boolean) => clsx(
  'min-h-[44px] rounded-xl border px-3 text-sm font-semibold transition-colors',
  on
    ? 'border-primary-500 bg-primary-600 text-white'
    : 'border-surface-300 bg-surface-50 text-surface-700 hover:border-surface-400 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-200 dark:hover:border-surface-500',
  FOCUS,
)

/** Форма новой цели — прямо в листе игры (без окна поверх окна). onDone — после отправки или «Отмена». */
export function NewGoalForm({ isFounder = false, onDone, onCreated }: { isFounder?: boolean; onDone: () => void; onCreated?: (goal: Goal) => void }) {
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<GoalKind>('personal')
  const [days, setDays] = useState<number>(21)
  const titleId = useId()
  const invalidate = useGoalsInvalidate()

  const create = useMutation({
    mutationFn: () => goalsApi.create({ title: title.trim(), kind, targetDays: days }),
    onSuccess: g => {
      void invalidate()
      toast.success(isFounder ? 'Стройка началась!' : 'Цель отправлена основателю')
      onCreated?.(g)
      onDone()
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не получилось сохранить цель. Попробуйте ещё раз.')),
  })

  const clean = title.trim()
  const canSend = clean.length > 0 && clean.length <= GOAL_LIMITS.title && !create.isPending

  return (
    <form className="flex flex-col gap-4" aria-label="Новая цель" onSubmit={e => { e.preventDefault(); if (canSend) create.mutate() }}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={titleId} className="text-sm font-semibold">Что делаю каждый день</label>
        <input id={titleId} className="input min-h-[44px] text-base" value={title} autoFocus
          maxLength={GOAL_LIMITS.title} placeholder="Например: 20 минут английского"
          onChange={e => setTitle(e.target.value)} data-tip={`До ${GOAL_LIMITS.title} символов`} />
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold">Тип</legend>
        <div className="grid grid-cols-2 gap-2">
          {KINDS.map(({ k, label, tip, Icon }) => (
            <button key={k} type="button" className={clsx(chip(kind === k), 'inline-flex items-center justify-center gap-1.5')}
              aria-pressed={kind === k} data-tip={tip} onClick={() => setKind(k)}>
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold">Сколько дней</legend>
        <div className="grid grid-cols-5 gap-2" role="group" aria-label="Срок в днях">
          {GOAL_DAYS.map(d => (
            <button key={d} type="button" className={chip(days === d)} aria-pressed={days === d}
              aria-label={`${d} дней`} data-tip={`${d} отметок «Сделал сегодня» — и дом построен`}
              onClick={() => setDays(d)}>
              {d}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="flex gap-2">
        <button type="submit" className={clsx('btn-primary min-h-[48px] flex-1 text-base', FOCUS)} disabled={!canSend}
          data-tip={isFounder ? 'Ваши цели активны сразу' : 'Основатель посмотрит и одобрит — тогда начнётся стройка'}>
          {create.isPending ? 'Сохраняю…' : isFounder ? 'Начать' : 'Отправить основателю'}
        </button>
        <button type="button" className={clsx('btn-secondary min-h-[48px] px-4 text-base', FOCUS)} onClick={onDone}>Отмена</button>
      </div>
    </form>
  )
}

/** То же в окне CRM (для экранов вне игры). */
export default function NewGoalDialog({ open, onClose, isFounder = false, onCreated }: NewGoalDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title="Новая цель" size="sm">
      {open && <NewGoalForm isFounder={isFounder} onDone={onClose} onCreated={onCreated} />}
    </Modal>
  )
}
