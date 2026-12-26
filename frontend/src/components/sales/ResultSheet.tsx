import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { FileText, Mail, Phone, Users } from 'lucide-react'
import { Modal } from '@/components/ui'
import { LOST_REASONS, stageMeta } from '@/lib/salesStages'
import type { LostReason, NextAction, SalesLead } from '@/types/sales'
import { afterLeadChange } from './salesHooks'
import { endOfToday, errorText, formatAt } from './leadUtils'
import { BASE_FEATURES, leadApiOf, useLeadBase, type LeadBase } from './leadBase'
import HandoffModal from './HandoffModal'
import {
  ANSWER_OPTIONS, CALL_OUTCOME_OPTIONS, HELD_OPTIONS, KIND_OPTIONS, MEETING_OUTCOME_OPTIONS, NEXT_TYPE_OPTIONS,
  apiCallOutcome, apiCallResult, defaultNext, draftOf, isChoiceComplete, isMeetingDue, isOfflineError, isReady,
  isRefuse, isRejectedError, nextDraftError, nextToApi, nextToPatch, presetOptions, stageAfter, stagePatch,
  staleStepClear,
  type NextDraftState, type NextType, type ResultChoice, type ResultKind,
} from './resultRules'

/** Лид для окна: хватает id, названия и этапа (как у CallSheet). Время
 *  встречи и шаг окно перед сохранением берёт со свежего лида с сервера. */
export type ResultLead = Pick<SalesLead, 'id' | 'name' | 'status'> & Partial<Pick<SalesLead, 'contactPhone' | 'nextContactAt'>>

const KIND_ICON: Record<ResultKind, ReactNode> = {
  call: <Phone size={20} aria-hidden="true" />,
  meeting: <Users size={20} aria-hidden="true" />,
  email: <Mail size={20} aria-hidden="true" />,
  kp: <FileText size={20} aria-hidden="true" />,
}

/** Ошибка формы (до запросов) — её текст показываем как есть. */
class FormError extends Error {}

/** Что уже записано при этой попытке сохранения. Если упал второй запрос
 *  (этап, шаг), повтор «Сохранить» не пишет звонок/письмо/встречу второй
 *  раз — иначе задвоились бы история и KPI (25.12.2026). */
interface Recorded {
  /** Ответ основного запроса (у комментария — нет). */
  saved?: SalesLead
  /** «Звонок записан» — для тоста о частичном сбое. */
  label: string
  /** Шаг ушёл вместе с основным запросом (звонок, встреча). */
  nextIn: boolean
  next?: NextAction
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
  // Пока идёт сохранение, окно не закрывается ни крестиком, ни Escape:
  // иначе менеджер не узнал бы, что записалось, а что нет (25.12.2026).
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Modal
        open={!handoffLead}
        onClose={() => { if (!busy) onClose() }}
        title={`Итог · ${lead.name}`}
        size="md"
        closeOnBackdropClick={false}
        closeOnEscape={!busy}
      >
        <ResultForm
          key={lead.id}
          lead={lead}
          base={base}
          initialKind={initialKind}
          onBusy={setBusy}
          onCancel={onClose}
          onSaved={(saved, handoff) => {
            // onDone — только когда всё закончено: родитель по нему часто
            // размонтирует окно, и «Передать в работу» не успело бы открыться (25.12.2026).
            if (handoff && saved) setHandoffLead(saved)
            else { onDone?.(); onClose() }
          }}
        />
      </Modal>
      <HandoffModal lead={handoffLead} onClose={() => { setHandoffLead(null); onDone?.(); onClose() }} />
    </>
  )
}

function ResultForm({ lead, base, initialKind, onBusy, onCancel, onSaved }: {
  lead: ResultLead
  base: LeadBase
  initialKind?: ResultKind
  onBusy: (busy: boolean) => void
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
  // Основной запрос прошёл, а следующий нет: «Что было?» и ответы больше не
  // меняются — повтор досохраняет только этап и шаг.
  const recorded = useRef<Recorded | null>(null)
  const fresh = useRef<{ due: boolean; meetingAt: string | null; stepAt: string | null } | null>(null)
  const [locked, setLocked] = useState<{ nextIn: boolean } | null>(null)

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
  // «Нет, перенесли» без нового времени и без слова — сохранять нечего.
  const reschedEmpty = choice?.kind === 'meeting' && choice.held === 'no' && !stepOn && !comment.trim()
  const canSave = !!choice && isChoiceComplete(choice) && reasonOk && !nextErr && !reschedEmpty
  const stageTo = choice ? stageAfter(choice, lead.status) : null

  const save = useMutation({
    mutationFn: async (): Promise<{ saved: SalesLead | undefined; sent: NextAction | undefined }> => {
      const c = choice!
      const api = leadApiOf(base)
      const now = new Date()
      const text = comment.trim().slice(0, 2000) || undefined
      const lost = refuse
        ? { status: 'lost' as const, lostReason: reason, rejectionReason: reasonText.trim() || null }
        : null

      // Шаг, ушедший с основным запросом, повторяем как есть; иначе — по черновику.
      // Черновик, который к сохранению устарел, не теряем молча (25.12.2026).
      let nx: NextAction | undefined
      if (recorded.current?.nextIn) nx = recorded.current.next
      else if (stepOn && next) {
        nx = nextToApi(next, now)
        if (!nx) throw new FormError(nextDraftError(next, now) ?? 'Проверьте следующий шаг')
      }

      const mark = (saved: SalesLead | undefined, label: string, nextIn: boolean) => {
        recorded.current = { saved, label, nextIn, next: nextIn ? nx : undefined }
        setLocked({ nextIn })
      }

      // Свежий лид: в карточке и календаре время встречи и шаг могли устареть
      // или не прийти вовсе (25.12.2026).
      if (!recorded.current) {
        const f = await api.get(lead.id)
        fresh.current = {
          due: isMeetingDue(f?.nextContactAt, endOfToday()),
          meetingAt: f?.nextContactAt ?? null,
          stepAt: f?.nextStepAt ?? null,
        }
      }
      const due = !!fresh.current?.due
      const clear = staleStepClear(nx, fresh.current?.stepAt, now) ?? {}
      const patchIf = async (patch: Record<string, unknown>, fallback: SalesLead | undefined) =>
        Object.keys(patch).length ? api.update(lead.id, patch as Partial<SalesLead>) : fallback

      if (c.kind === 'call') {
        if (!recorded.current) {
          const outcome = c.answer === 'yes' ? apiCallOutcome(c.callOutcome) : undefined
          mark(await api.logCall(lead.id, {
            result: apiCallResult(c.answer!),
            ...(outcome ? { outcome } : {}),
            ...(text ? { comment: text } : {}),
            ...(nx ? { next: nx } : {}),
          }), 'Звонок записан', true)
        }
        const saved = await patchIf({ ...(lost ?? {}), ...clear }, recorded.current?.saved)
        return { saved, sent: recorded.current?.next }
      }

      if (c.kind === 'meeting') {
        if (c.held === 'yes') {
          if (!recorded.current) {
            // Встречу не назначали заранее (или она была позже) — значит, она
            // прошла сейчас: сначала ставим её время, потом итог (решение 25.12.2026).
            // Сервер принимает итог только про встречу «на сегодня или раньше».
            const prevAt = fresh.current?.meetingAt ?? null
            let moved = false
            if (!due) { await api.update(lead.id, { nextContactAt: now.toISOString() }); moved = true }
            try {
              mark(await api.meetingResult(lead.id, { held: true, ...(text ? { comment: text } : {}), ...(nx ? { next: nx } : {}) }), 'Встреча записана', true)
            } catch (e) {
              // Сервер точно отказал — возвращаем прежнее время встречи, чтобы
              // в календаре не осталась встреча «сейчас» без итога.
              if (moved && isRejectedError(e)) {
                await api.update(lead.id, { nextContactAt: prevAt }).catch(() => undefined)
                fresh.current = null
              }
              throw e
            }
          }
          const st = stagePatch(c, recorded.current?.saved?.status ?? lead.status, base)
          const saved = await patchIf({ ...(lost ?? (st ? { status: st } : {})), ...clear }, recorded.current?.saved)
          return { saved, sent: recorded.current?.next }
        }
        if (due) {
          if (!recorded.current) {
            mark(await api.meetingResult(lead.id, { held: false, ...(text ? { comment: text } : {}), ...(nx ? { next: nx } : {}) }), 'Встреча записана', true)
          }
          const saved = await patchIf({ ...clear }, recorded.current?.saved)
          return { saved, sent: recorded.current?.next }
        }
        // «Перенесли», а встречи на сегодня не было — комментарий и новый шаг.
        if (!recorded.current && text) {
          await api.comment(lead.id, text)
          mark(undefined, 'Комментарий записан', false)
        }
        const saved = await patchIf({ ...(nx ? nextToPatch(nx) : {}), ...clear }, undefined)
        return { saved: saved ?? await api.get(lead.id), sent: nx }
      }

      if (c.kind === 'email') {
        if (!recorded.current) mark(await api.logEmail(lead.id, text ? { comment: text } : {}), 'Письмо записано', false)
        const saved = await patchIf({ ...(nx ? nextToPatch(nx) : {}), ...clear }, recorded.current?.saved)
        return { saved, sent: nx }
      }

      // «КП отправлено» — письмо (как раньше кнопка «Письмо») и этап «КП».
      if (!recorded.current) {
        mark(await api.logEmail(lead.id, { comment: text ? `КП отправлено: ${text}` : 'КП отправлено' }), 'КП записано', false)
      }
      const st = stagePatch(c, recorded.current?.saved?.status ?? lead.status, base)
      const saved = await patchIf({ ...(st ? { status: st } : {}), ...(nx ? nextToPatch(nx) : {}), ...clear }, recorded.current?.saved)
      return { saved, sent: nx }
    },
    onSuccess: ({ saved, sent }) => {
      afterLeadChange(qc, saved, base)
      if (refuse) toast.success('Сохранено. Клиент — в «Проиграно»')
      else if (handoff) toast.success('Встреча отмечена. Осталось передать в работу')
      // Тост — по тому, что действительно ушло на сервер.
      else if (sent) toast.success(`Сохранено. Дальше: ${nextLabel(sent)} ${formatAt(new Date(sent.at))}`)
      else toast.success('Сохранено')
      onSaved(saved, handoff)
    },
    // Часть запросов могла пройти — обновляем экраны и говорим, что именно не так.
    onError: (e: unknown) => {
      afterLeadChange(qc, null, base)
      const rec = recorded.current
      if (e instanceof FormError) toast.error(e.message)
      else if (isOfflineError(e)) {
        toast.error('Нет связи с сервером. Часть могла сохраниться — проверьте историю клиента и нажмите «Сохранить» ещё раз', { duration: 8000 })
      } else if (rec) {
        const why = errorText(e, 'ошибка сервера').replace(/[.\s]+$/, '')
        toast.error(`${rec.label}, но этап или шаг не сохранился: ${why}. Нажмите «Сохранить» ещё раз`, { duration: 8000 })
      } else toast.error(errorText(e, 'Не удалось сохранить'))
    },
  })

  useEffect(() => { onBusy(save.isPending) }, [save.isPending, onBusy])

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
        disabled={!!locked}
        onChange={kind => pick({ kind })}
      />

      {choice?.kind === 'call' && (
        <RadioChips
          label="Дозвонились?"
          big
          options={ANSWER_OPTIONS}
          value={choice.answer ?? null}
          disabled={!!locked}
          onChange={answer => pick({ kind: 'call', answer })}
        />
      )}
      {choice?.kind === 'call' && choice.answer === 'yes' && (
        <RadioChips
          label="Чем закончилось?"
          options={CALL_OUTCOME_OPTIONS}
          value={choice.callOutcome ?? null}
          disabled={!!locked}
          onChange={callOutcome => pick({ ...choice, callOutcome })}
        />
      )}
      {choice?.kind === 'meeting' && (
        <RadioChips
          label="Встреча состоялась?"
          big
          options={HELD_OPTIONS}
          value={choice.held ?? null}
          disabled={!!locked}
          onChange={held => pick({ kind: 'meeting', held })}
        />
      )}
      {choice?.kind === 'meeting' && choice.held === 'yes' && (
        <RadioChips
          label="Чем закончилось?"
          options={MEETING_OUTCOME_OPTIONS}
          value={choice.meetingOutcome ?? null}
          disabled={!!locked}
          onChange={meetingOutcome => pick({ ...choice, meetingOutcome })}
        />
      )}

      {refuse && (
        <div className="space-y-3">
          <RadioChips label="Почему?" options={LOST_REASONS} value={reason} onChange={v => setReason(v as LostReason)} />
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
          disabled={!!locked?.nextIn}
          onType={setType}
          onChange={patch => setNext(n => (n ? { ...n, ...patch } : n))}
          onToggle={() => setNoStep(v => !v)}
        />
      )}
      {reschedEmpty && (
        <p className="text-xs font-medium text-surface-700 dark:text-surface-200">
          Укажите новое время встречи или напишите комментарий
        </p>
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
            disabled={!!locked}
            onChange={e => setComment(e.target.value)}
            placeholder={refuse ? 'Что ответил клиент' : 'О чём договорились'}
          />
        </div>
      )}

      {stageTo && !refuse && (
        <p className="text-xs text-surface-500 dark:text-surface-400">
          Этап станет «{stageMeta(stageTo).label}»
        </p>
      )}

      {/* Кнопки закреплены внизу окна: на телефоне «Сохранить» всегда под пальцем.
          -bottom-5 (26.12.2026): у прокрутки Modal отступ p-5, и с bottom-0 панель
          вставала на 20px выше края — под ней просвечивали поля формы. */}
      <div className="sticky -bottom-5 -mx-5 -mb-5 flex gap-2 border-t border-surface-200 bg-surface-50 px-5 pb-5 pt-3 dark:border-surface-700 dark:bg-surface-800">
        <button type="button" onClick={onCancel} disabled={save.isPending} className="btn-secondary min-h-[44px] max-lg:min-h-[48px]">Отмена</button>
        <button type="submit" disabled={!canSave || save.isPending} className="btn-primary min-h-[44px] flex-1 max-lg:min-h-[48px]">
          {save.isPending ? 'Сохранение…' : handoff ? 'Дальше: передать в работу' : 'Сохранить'}
        </button>
      </div>
    </form>
  )
}

function nextLabel(n: NextAction): string {
  if (n.kind === 'callback') return 'перезвонить'
  if (n.kind === 'meeting') return 'встреча'
  return (n.text || 'шаг').trim()
}

// ── Части окна ──────────────────────────────────────────────────────

/** Стрелки в радио-группе (25.12.2026, доступность): Tab попадает только на
 *  выбранный вариант (или первый), стрелки и Home/End выбирают соседний. */
function useRoving<T>(values: readonly T[], value: T | null, onChange: (v: T) => void) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const sel = value === null ? -1 : values.indexOf(value)
  const stop = sel >= 0 ? sel : 0
  return (i: number) => ({
    ref: (el: HTMLButtonElement | null) => { refs.current[i] = el },
    tabIndex: i === stop ? 0 : -1,
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      const n = values.length
      const j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % n
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + n) % n
          : e.key === 'Home' ? 0
            : e.key === 'End' ? n - 1
              : -1
      if (j < 0) return
      e.preventDefault()
      onChange(values[j])
      refs.current[j]?.focus()
    },
  })
}

/** «Что было?» — четыре крупные плитки 2×2 (радио-кнопки). */
function Tiles({ label, value, disabled, onChange }: {
  label: string
  value: ResultKind | null
  disabled?: boolean
  onChange: (v: ResultKind) => void
}) {
  const id = useId()
  const item = useRoving(KIND_OPTIONS.map(o => o.value), value, onChange)
  return (
    <div>
      <p className="label" id={id}>{label}</p>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-2 gap-2">
        {KIND_OPTIONS.map((o, i) => {
          const on = value === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              {...item(i)}
              onClick={() => onChange(o.value)}
              className={clsx(
                'flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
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
function RadioChips<T extends string>({ label, options, value, onChange, big, disabled }: {
  label: string
  options: Array<{ value: T; label: string }>
  value: T | null
  onChange: (v: T) => void
  big?: boolean
  disabled?: boolean
}) {
  const id = useId()
  const item = useRoving(options.map(o => o.value), value, onChange)
  return (
    <div>
      <p className="label" id={id}>{label}</p>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className={big ? clsx('grid gap-2', options.length === 2 ? 'grid-cols-2' : 'grid-cols-3') : 'flex flex-wrap gap-2'}
      >
        {options.map((o, i) => {
          const on = value === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              {...item(i)}
              onClick={() => onChange(o.value)}
              className={clsx(
                'border text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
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

/** «Следующий шаг» — уже подставлен; можно сменить вид, срок или убрать.
 *  disabled — шаг уже ушёл на сервер вместе со звонком или встречей. */
function NextStep({ value, off, error, disabled, onType, onChange, onToggle }: {
  value: NextDraftState
  off: boolean
  error: string | null
  disabled?: boolean
  onType: (t: NextType) => void
  onChange: (patch: Partial<NextDraftState>) => void
  onToggle: () => void
}) {
  const id = useId()
  if (off) {
    return (
      <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-surface-200 px-3 text-sm text-surface-600 dark:border-surface-700 dark:text-surface-300">
        <span>Без следующего шага</span>
        <button type="button" onClick={onToggle} disabled={disabled} className="btn-ghost min-h-[40px]">Вернуть шаг</button>
      </div>
    )
  }
  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="label">Следующий шаг</legend>
      <RadioChips label="Что дальше" big options={NEXT_TYPE_OPTIONS} value={value.type} onChange={onType} disabled={disabled} />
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
          <RadioChips label="Когда" options={presetOptions(value.type)} value={value.preset} onChange={preset => onChange({ preset })} disabled={disabled} />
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
