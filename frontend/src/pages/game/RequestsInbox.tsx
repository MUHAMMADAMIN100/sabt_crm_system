// «Заявки» (05.12.2026, решения владельца): сотрудник сам цифры не меняет — оставляет заявку
// «сделали», мэр бизнеса (PM Самад) или основатель подтверждает, и здание растёт.
// RequestsInbox — список заявок: кто, что, сколько, заметка, «Подтвердить» / «Отклонить» (с причиной).
// RequestsButton — значок «Заявки N» с окном над ним: у мэра в «Моём городе», у основателя на «Бизнесах».
// Окно рисуется вне страницы (GamePopover), поэтому цвета — --g-* из game.css и surface-* Tailwind.
// v3 (05.12.2026, п.5): кроме «сделали результат» — «Идея» и «Изучил» (title, ссылка). Идею можно
// подтвердить сразу с задачей автору в CRM (createTask). Сумм денег в заявках нет — только штуки.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Check, Inbox, X } from 'lucide-react'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import { gameApi, gameApiV3, gameKeys } from '@/services/game.api'
import type { FactRequest } from '@/types/game'
import { FOCUS, errorText } from './gameUi'
import { isMoneyUnit } from './design/me/meLogic'
import './game.css'

const KIND_LABEL: Record<'learning' | 'idea', string> = { learning: '📚 Изучил', idea: '💡 Идея' }

/** «+3 рилса», у дома-продукта — «+1 улучш.» (единицу присылает сервер). */
export function requestAmount(r: Pick<FactRequest, 'delta' | 'unit'>): string {
  // денег в игре нет (п.15): денежная единица — без суммы
  if (isMoneyUnit(r.unit)) return 'результат'
  const d = Math.round(Number(r.delta) * 100) / 100
  return `${d > 0 ? '+' : ''}${d}${r.unit ? ' ' + r.unit : ''}`
}

const dateRu = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

/** После решения по заявке — обновить «Мой город» и «Бизнесы». */
function useRefreshGame() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: gameKeys.me })
    qc.invalidateQueries({ queryKey: gameKeys.world })
  }
}

export default function RequestsInbox({ requests }: { requests: FactRequest[] }) {
  const refresh = useRefreshGame()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [reason, setReason] = useState('')

  const approve = useMutation({
    mutationFn: (v: { id: string; task?: FactRequest }) => (v.task
      ? gameApiV3.approveRequest(v.id, { createTask: { assigneeId: v.task.userId, title: v.task.title || undefined } })
      : gameApiV3.approveRequest(v.id)),
    onSuccess: (_r, v) => { toast.success(v.task ? 'Подтверждено, задача создана' : 'Подтверждено'); refresh() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось подтвердить заявку')),
  })
  const reject = useMutation({
    mutationFn: (v: { id: string; reason: string }) => gameApi.rejectRequest(v.id, v.reason.trim() || undefined),
    onSuccess: () => { toast.success('Отклонено'); setRejecting(null); setReason(''); refresh() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось отклонить заявку')),
  })
  const busy = (id: string) => (approve.isPending && approve.variables?.id === id) || (reject.isPending && reject.variables?.id === id)

  if (!requests.length) return <p className="m-0 text-[13px] text-surface-300">Заявок нет</p>
  return (
    <ul aria-label="Заявки" className="m-0 flex max-h-[60vh] list-none flex-col gap-2 overflow-y-auto p-0">
      {requests.map(r => {
        const kind = r.kind ?? 'result'
        const amount = kind === 'result' ? requestAmount(r) : KIND_LABEL[kind]
        const what = kind === 'result' ? [r.townName, r.buildingName].filter(Boolean).join(' · ') : (r.title || r.townName)
        const rej = rejecting === r.id
        return (
          <li key={r.id} className="flex flex-col gap-1 rounded-lg border border-surface-700 p-2">
            <span className="flex min-w-0 items-baseline gap-2">
              <b className="min-w-0 truncate text-[13px] font-semibold">{r.userName}</b>
              <span className="ml-auto flex-none text-xs text-surface-400">{dateRu(r.createdAt)}</span>
            </span>
            <span className="flex min-w-0 items-baseline gap-2 text-xs text-surface-300">
              <span className="min-w-0 truncate" data-tip={what} data-tip-t={kind === 'result' ? 'Результат' : KIND_LABEL[kind]}>{what}</span>
              <b className="ml-auto flex-none text-[13px] text-[color:var(--g-ok)]">{amount}</b>
            </span>
            {kind !== 'result' && <span className="text-xs text-surface-300">{r.townName}{r.buildingName ? ` · ${r.buildingName}` : ''}</span>}
            {r.note && <span className="line-clamp-3 break-words text-xs text-surface-100">«{r.note}»</span>}
            {r.link && /^https?:\/\//i.test(r.link) && (
              <a href={r.link} target="_blank" rel="noopener noreferrer" className={`self-start text-xs font-semibold text-primary-300 underline underline-offset-2 ${FOCUS}`}>Открыть ссылку</a>
            )}
            {rej ? (
              <form className="flex flex-col gap-1.5" onSubmit={e => { e.preventDefault(); reject.mutate({ id: r.id, reason }) }}>
                <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} autoFocus
                  placeholder="Причина" aria-label={`Причина отказа: ${r.userName}, ${what}`}
                  className={`input h-11 lg:h-9 text-[13px] ${FOCUS}`} />
                <span className="flex gap-1.5">
                  <button type="submit" disabled={busy(r.id)} aria-busy={busy(r.id)}
                    className={`btn-danger min-h-[44px] lg:min-h-[36px] flex-1 px-3 text-[13px] ${FOCUS}`}>Отклонить</button>
                  <button type="button" onClick={() => { setRejecting(null); setReason('') }}
                    className={`btn-secondary min-h-[44px] lg:min-h-[36px] px-3 text-[13px] ${FOCUS}`}>Отмена</button>
                </span>
              </form>
            ) : (
              // три кнопки у идеи: перенос строки вместо обрезки и полосы прокрутки; подписи — в одну строку
              <span className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => approve.mutate({ id: r.id })} disabled={busy(r.id)} aria-busy={busy(r.id)}
                  aria-label={`Подтвердить: ${r.userName}, ${what} ${amount}`}
                  className={`btn-primary min-h-[44px] lg:min-h-[36px] flex-1 whitespace-nowrap px-3 text-[13px] ${FOCUS}`}>
                  <Check aria-hidden="true" className="h-4 w-4" />Подтвердить
                </button>
                {kind === 'idea' && (
                  <button type="button" onClick={() => approve.mutate({ id: r.id, task: r })} disabled={busy(r.id)}
                    aria-label={`Подтвердить и дать задачу: ${r.userName}, ${what}`}
                    data-tip-t="Подтвердить и в задачу" data-tip={`Идея станет задачей в CRM для ${r.userName}.`}
                    className={`btn-secondary min-h-[44px] lg:min-h-[36px] whitespace-nowrap px-3 text-[13px] ${FOCUS}`}>В задачу</button>
                )}
                <button type="button" onClick={() => { setRejecting(r.id); setReason('') }} disabled={busy(r.id)}
                  aria-label={`Отклонить: ${r.userName}, ${what} ${amount}`}
                  className={`btn-secondary min-h-[44px] lg:min-h-[36px] whitespace-nowrap px-3 text-[13px] ${FOCUS}`}>
                  <X aria-hidden="true" className="h-4 w-4" />Отклонить
                </button>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Значок «Заявки N» с окном над ним. Без заявок и без showEmpty — ничего не рисует
 * (основателю на «Бизнесах» значок нужен, только когда есть что решать).
 */
export function RequestsButton({ requests, showEmpty = false, className = '' }: {
  requests: FactRequest[]
  showEmpty?: boolean
  className?: string
}) {
  const { pop, close, toggle } = useGamePopover<true>()
  const n = requests.length
  if (!n && !showEmpty) return null
  return (
    <>
      <button type="button" onClick={e => toggle(e.currentTarget, true)} aria-expanded={!!pop}
        aria-label={n ? `Заявки: ${n} ждут решения` : 'Заявки: нет новых'} data-tip-t="Заявки" data-tip="Результаты, идеи и «изучил» команды — подтвердите или отклоните"
        className={`inline-flex min-h-[44px] lg:min-h-[36px] items-center gap-1.5 rounded-lg border border-surface-300 px-2.5 text-sm font-semibold dark:border-surface-600 ${FOCUS} ${className}`}>
        <Inbox aria-hidden="true" className="h-4 w-4" />Заявки
        <span aria-hidden="true" className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-xs font-bold ${n ? 'bg-amber-400 text-surface-900' : 'bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300'}`}>
          {n > 99 ? '99+' : n}
        </span>
      </button>
      <GamePopover anchor={pop?.el ?? null} onClose={close} className="game-root" label="Заявки" width={360}>
        <RequestsInbox requests={requests} />
      </GamePopover>
    </>
  )
}
