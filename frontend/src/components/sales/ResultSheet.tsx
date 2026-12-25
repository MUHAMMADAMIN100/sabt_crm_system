import { useId, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { FileText, Mail, Phone, Users } from 'lucide-react'
import { Modal } from '@/components/ui'
import { LOST_REASONS, stageMeta } from '@/lib/salesStages'
import type { LostReason, SalesLead } from '@/types/sales'
import { afterLeadChange } from './salesHooks'
import { endOfToday, errorText, formatAt } from './leadUtils'
import { BASE_FEATURES, leadApiOf, useLeadBase, type LeadBase } from './leadBase'
import HandoffModal from './HandoffModal'
import {
  ANSWER_OPTIONS, CALL_OUTCOME_OPTIONS, HELD_OPTIONS, KIND_OPTIONS, MEETING_OUTCOME_OPTIONS, NEXT_TYPE_OPTIONS,
  apiCallOutcome, apiCallResult, defaultNext, draftOf, isChoiceComplete, isReady, isRefuse, nextAtOf,
  nextDraftError, nextToApi, nextToPatch, presetOptions, stageAfter, stagePatch,
  type NextDraftState, type NextType, type ResultChoice, type ResultKind,
} from './resultRules'

/** Лид для окна: хватает id, названия и этапа (как у CallSheet); время
 *  встречи нужно, чтобы понять, есть ли встреча «на сегодня или раньше». */
export type ResultLead = Pick<SalesLead, 'id' | 'name' | 'status'> & Partial<Pick<SalesLead, 'contactPhone' | 'nextContactAt'>>

const KIND_ICON: Record<ResultKind, ReactNode> = {
  call: <Phone size={20} aria-hidden="true" />,
  meeting: <Users size={20} aria-hidden="true" />,
  email: <Mail size={20} aria-hidden="true" />,
  kp: <FileText size={20} aria-hidden="true" />,
}

/**
 * «Записать итог» (решение владельца 25.12.2026, макет «Клиенты для
 * менеджеров продаж»): одно окно вместо шторок звонка, письма, итога встречи
 * и окна причины проигрыша. Менеджер отмечает, что было (2–3 нажатия),
 * следующий шаг уже подставлен по правилам (resultRules.defaultNext) —
 * остаётся «Сохранить». На телефоне Modal — шторка снизу, «Сохранить»
 * закреплена внизу.
 *
 * KPI считается теми же запросами, что и раньше: звонок — POST /calls,
 * встреча состоялась — POST /meeting, письмо и «КП отправлено» — POST /emails,
 * этап — PATCH status (только вперёд по воронке).
 */
export default function ResultSheet({ lead, base: baseProp, initialKind, onClose, onDone }: {
  lead: ResultLead
  base?: LeadBase
  initialKind?: ResultKind
  onClose: () => void
  onDone?: () => void
}) {
  const ctxBase = useLeadBase()
  const base = baseProp ?? ctxBase
  const [handoffLead, setHandoffLead] = useState<SalesLead | null>(null)
  return (
    <>
      <Modal open={!handoffLead} onClose={onClose} title={`Итог · ${lead.name}`} size="md" closeOnBackdropClick={false}>
        <ResultForm
          key={lead.id}
          lead={lead}
          base={base}
          initialKind={initialKind}
          onCancel={onClose}
          onSaved={(saved, handoff) => {
            onDone?.()
            if (handoff && saved) setHandoffLead(saved)
            else onClose()
          }}
        />
      </Modal>
      <HandoffModal lead={handoffLead} onClose={() => { setHandoffLead(null); onClose() }} />
    </>
  )
}

function ResultForm({ lead, base, initialKind, onCancel, onSaved }: {
  lead: ResultLead
  base: LeadBase
  initialKind?: ResultKind
  onCancel: () => void
  onSaved: (saved: SalesLead | undefined, handoff: boolean) => void
}) {
  const qc = useQueryClient()
  const [choice, setChoice] = useState<ResultChoice | null>(initialKind ? { kind: initialKind } : null)
  const [next, setNext] = useState<NextDraftState | null>(() => {
    const d = initialKind ? defaultNext({ kind: initialKind }) : null
    return d ? draftOf(d) : null
  })
  const [noStep, setNoStep] = useState(false)
  const [reason, setReason] = useState<LostReason | null>(null)
  const [reasonText, setReasonText] = useState('')
  const [comment, setComment] = useState('')

  // Новый ответ — новый шаг по умолчанию (ручную правку шага делают после выбора).
  const pick = (c: ResultChoice) => {
    setChoice(c)
    const d = defaultNext(c)
    setNext(d ? draftOf(d) : null)
    setNoStep(false)
  }

  const refuse = !!choice && isRefuse(choice)
  const ready = !!choice && isReady(choice)
  const handoff = ready && BASE_FEATURES[base].handoff
  const stepOn = !!next && !noStep && !refuse && !ready
  const nextErr = stepOn && next ? nextDraftError(next) : null
  const reasonOk = !refuse || (!!reason && (reason !== 'other' || reasonText.trim().length > 0))
  const canSave = !!choice && isChoiceComplete(choice) && reasonOk && !nextErr
  const stageTo = choice ? stageAfter(choice, lead.status) : null

  const save = useMutation({
    mutationFn: async (): Promise<SalesLead | undefined> => {
      const c = choice!
      const api = leadApiOf(base)
      const nx = stepOn && next ? nextToApi(next) : undefined
      const text = comment.trim().slice(0, 2000) || undefined
      const lost = refuse
        ? { status: 'lost' as const, lostReason: reason, rejectionReason: reasonText.trim() || null }
        : null
      let saved: SalesLead | undefined

      if (c.kind === 'call') {
        const outcome = c.answer === 'yes' ? apiCallOutcome(c.callOutcome) : undefined
        saved = await api.logCall(lead.id, {
          result: apiCallResult(c.answer!),
          ...(outcome ? { outcome } : {}),
          ...(text ? { comment: text } : {}),
          ...(nx ? { next: nx } : {}),
        })
        if (lost) saved = await api.update(lead.id, lost)
        return saved
      }

      if (c.kind === 'meeting') {
        // Сервер принимает итог только про встречу «на сегодня или раньше».
        const at = lead.nextContactAt ? new Date(lead.nextContactAt) : null
        const due = !!at && !isNaN(at.getTime()) && at.getTime() <= endOfToday().getTime()
        if (c.held === 'yes') {
          // Встречу не назначали заранее (или она была позже) — значит, она
          // прошла сейчас: сначала ставим её время, потом итог (решение 25.12.2026).
          if (!due) await api.update(lead.id, { nextContactAt: new Date().toISOString() })
          saved = await api.meetingResult(lead.id, { held: true, ...(text ? { comment: text } : {}), ...(nx ? { next: nx } : {}) })
          const st = stagePatch(c, saved?.status ?? lead.status, base)
          if (lost) saved = await api.update(lead.id, lost)
          else if (st) saved = await api.update(lead.id, { status: st })
          return saved
        }
        if (due) {
          return api.meetingResult(lead.id, { held: false, ...(text ? { comment: text } : {}), ...(nx ? { next: nx } : {}) })
        }
        // «Перенесли», а встречи на сегодня не было — просто новый шаг.
        if (text) await api.comment(lead.id, text)
        return nx ? api.update(lead.id, nextToPatch(nx) as Partial<SalesLead>) : api.get(lead.id)
      }

      if (c.kind === 'email') {
        saved = await api.logEmail(lead.id, text ? { comment: text } : {})
        if (nx) saved = await api.update(lead.id, nextToPatch(nx) as Partial<SalesLead>)
        return saved
      }

      // «КП отправлено» — письмо (как раньше кнопка «Письмо») и этап «КП».
      saved = await api.logEmail(lead.id, { comment: text ? `КП отправлено: ${text}` : 'КП отправлено' })
      const st = stagePatch(c, saved?.status ?? lead.status, base)
      const patch: Record<string, unknown> = { ...(st ? { status: st } : {}), ...(nx ? nextToPatch(nx) : {}) }
      if (Object.keys(patch).length) saved = await api.update(lead.id, patch as Partial<SalesLead>)
      return saved
    },
    onSuccess: saved => {
      afterLeadChange(qc, saved, base)
      const nx = stepOn && next ? nextAtOf(next) : null
      if (refuse) toast.success('Сохранено. Клиент — в «Проиграно»')
      else if (handoff) toast.success('Встреча отмечена. Осталось передать в работу')
      else if (nx && next) toast.success(`Сохранено. Дальше: ${nextLabel(next)} ${formatAt(nx)}`)
      else toast.success('Сохранено')
      onSaved(saved, handoff)
    },
    // Часть запросов могла пройти — обновляем экраны и говорим, что не так.
    onError: (e: any) => {
      afterLeadChange(qc, null, base)
      toast.error(errorText(e, 'Не удалось сохранить'))
    },
  })

  const setType = (type: NextType) => setNext(n => {
    if (!n) return n
    const presets = presetOptions(type).map(p => p.value)
    return { ...n, type, preset: presets.includes(n.preset) ? n.preset : presets[0], text: type === 'step' ? (n.text || '') : n.text }
  })

  return (
    <form onSubmit={e => { e.preventDefault(); if (canSave && !save.isPending) save.mutate() }} className="space-y-5">
      <Tiles
        label="Что было?"
        value={choice?.kind ?? null}
        onChange={kind => pick({ kind })}
      />

      {choice?.kind === 'call' && (
        <RadioChips
          label="Дозвонились?"
          big
          options={ANSWER_OPTIONS}
          value={choice.answer ?? null}
          onChange={answer => pick({ kind: 'call', answer })}
        />
      )}
      {choice?.kind === 'call' && choice.answer === 'yes' && (
        <RadioChips
          label="Чем закончилось?"
          options={CALL_OUTCOME_OPTIONS}
          value={choice.callOutcome ?? null}
          onChange={callOutcome => pick({ ...choice, callOutcome })}
        />
      )}
      {choice?.kind === 'meeting' && (
        <RadioChips
          label="Встреча состоялась?"
          big
          options={HELD_OPTIONS}
          value={choice.held ?? null}
          onChange={held => pick({ kind: 'meeting', held })}
        />
      )}
      {choice?.kind === 'meeting' && choice.held === 'yes' && (
        <RadioChips
          label="Чем закончилось?"
          options={MEETING_OUTCOME_OPTIONS}
          value={choice.meetingOutcome ?? null}
          onChange={meetingOutcome => pick({ ...choice, meetingOutcome })}
        />
      )}

      {refuse && (
        <div className="space-y-3">
          <RadioChips label="Почему?" options={LOST_REASONS} value={reason} onChange={setReason} />
          {reason === 'other' && (
            <div>
              <label htmlFor={`lost-${lead.id}`} className="label">Опишите причину</label>
              <textarea
                id={`lost-${lead.id}`}
                rows={2}
                maxLength={2000}
                className="input resize-none"
                value={reasonText}
                onChange={e => setReasonText(e.target.value)}
                placeholder="Что сказал клиент"
                aria-required="true"
              />
            </div>
          )}
        </div>
      )}

      {choice && isChoiceComplete(choice) && !refuse && !ready && next && (
        <NextStep
          value={next}
          off={noStep}
          error={nextErr}
          onType={setType}
          onChange={patch => setNext(n => (n ? { ...n, ...patch } : n))}
          onToggle={() => setNoStep(v => !v)}
        />
      )}

      {choice && isChoiceComplete(choice) && (
        <div>
          <label htmlFor={`result-comment-${lead.id}`} className="label">
            Комментарий <span className="font-normal text-surface-500 dark:text-surface-400">· необязательно</span>
          </label>
          <textarea
            id={`result-comment-${lead.id}`}
            rows={2}
            maxLength={2000}
            className="input resize-none"
            value={comment}
            onChange={e => setComment(e.target.value)}
            placeholder="О чём договорились"
          />
        </div>
      )}

      {stageTo && !refuse && (
        <p className="text-xs text-surface-500 dark:text-surface-400">
          Этап станет «{stageMeta(stageTo).label}»
        </p>
      )}

      {/* Кнопки закреплены внизу окна: на телефоне «Сохранить» всегда под пальцем. */}
      <div className="sticky bottom-0 -mx-5 -mb-5 flex gap-2 border-t border-surface-200 bg-surface-50 px-5 pb-5 pt-3 dark:border-surface-700 dark:bg-surface-800">
        <button type="button" onClick={onCancel} className="btn-secondary min-h-[44px] max-lg:min-h-[48px]">Отмена</button>
        <button type="submit" disabled={!canSave || save.isPending} className="btn-primary min-h-[44px] flex-1 max-lg:min-h-[48px]">
          {save.isPending ? 'Сохранение…' : handoff ? 'Дальше: передать в работу' : 'Сохранить'}
        </button>
      </div>
    </form>
  )
}

function nextLabel(n: NextDraftState): string {
  if (n.type === 'call') return 'перезвонить'
  if (n.type === 'meeting') return 'встреча'
  return (n.text || 'шаг').trim()
}

// ── Части окна ──────────────────────────────────────────────────────

/** «Что было?» — четыре крупные плитки 2×2 (радио-кнопки). */
function Tiles({ label, value, onChange }: {
  label: string
  value: ResultKind | null
  onChange: (v: ResultKind) => void
}) {
  const id = useId()
  return (
    <div>
      <p className="label" id={id}>{label}</p>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-2 gap-2">
        {KIND_OPTIONS.map(o => {
          const on = value === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={clsx(
                'flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-semibold transition-colors',
                on
                  ? 'border-primary-600 bg-primary-600 text-white'
                  : 'border-surface-300 bg-surface-50 text-surface-800 hover:border-surface-400 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-100',
              )}
            >
              {KIND_ICON[o.value]}
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Выбор одного из вариантов чипами (radiogroup + aria-checked). big — крупные
 *  кнопки во всю ширину (ответ «да/нет»). */
function RadioChips<T extends string>({ label, options, value, onChange, big }: {
  label: string
  options: Array<{ value: T; label: string }>
  value: T | null
  onChange: (v: T) => void
  big?: boolean
}) {
  const id = useId()
  return (
    <div>
      <p className="label" id={id}>{label}</p>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className={big ? clsx('grid gap-2', options.length === 2 ? 'grid-cols-2' : 'grid-cols-3') : 'flex flex-wrap gap-2'}
      >
        {options.map(o => {
          const on = value === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={clsx(
                'border text-sm font-medium transition-colors',
                big ? 'min-h-[48px] rounded-lg px-2 font-semibold' : 'min-h-[44px] rounded-full px-3.5',
                on
                  ? 'border-primary-600 bg-primary-600 text-white'
                  : 'border-surface-300 bg-surface-50 text-surface-700 hover:border-surface-400 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-200',
              )}
            >
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** «Следующий шаг» — уже подставлен; можно сменить вид, срок или убрать. */
function NextStep({ value, off, error, onType, onChange, onToggle }: {
  value: NextDraftState
  off: boolean
  error: string | null
  onType: (t: NextType) => void
  onChange: (patch: Partial<NextDraftState>) => void
  onToggle: () => void
}) {
  const id = useId()
  if (off) {
    return (
      <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-surface-200 px-3 text-sm text-surface-600 dark:border-surface-700 dark:text-surface-300">
        <span>Без следующего шага</span>
        <button type="button" onClick={onToggle} className="btn-ghost min-h-[40px]">Вернуть шаг</button>
      </div>
    )
  }
  return (
    <fieldset className="space-y-3">
      <legend className="label">Следующий шаг</legend>
      <RadioChips label="Что дальше" big options={NEXT_TYPE_OPTIONS} value={value.type} onChange={onType} />
      {value.type === 'step' && (
        <div>
          <label htmlFor={`${id}-text`} className="label">Что сделать</label>
          <input
            id={`${id}-text`}
            className="input"
            maxLength={500}
            value={value.text || ''}
            onChange={e => onChange({ text: e.target.value })}
            placeholder="Отправить КП, согласовать договор…"
          />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <RadioChips label="Когда" options={presetOptions(value.type)} value={value.preset} onChange={preset => onChange({ preset })} />
        </div>
        <div className="w-[112px] shrink-0">
          <label htmlFor={`${id}-time`} className="label">Время</label>
          <input id={`${id}-time`} type="time" className="input min-h-[44px]" value={value.time} onChange={e => onChange({ time: e.target.value })} />
        </div>
      </div>
      {value.preset === 'pick' && (
        <div>
          <label htmlFor={`${id}-date`} className="label">Дата</label>
          <input id={`${id}-date`} type="date" className="input min-h-[44px]" value={value.date} onChange={e => onChange({ date: e.target.value })} />
        </div>
      )}
      {error && <p role="alert" className="text-xs font-medium text-surface-700 dark:text-surface-200">{error}</p>}
      <button type="button" onClick={onToggle} className="text-xs font-medium text-surface-500 underline underline-offset-2 hover:no-underline dark:text-surface-400">
        Без следующего шага
      </button>
    </fieldset>
  )
}
