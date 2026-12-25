/**
 * Правила окна «Записать итог» (решение владельца 25.12.2026, макет
 * «Клиенты для менеджеров продаж»): менеджер отмечает, что было, а этап и
 * следующий шаг CRM подставляет сама. Здесь только чистые функции —
 * их проверяет resultRules.test.ts, окно (ResultSheet) лишь вызывает их.
 *
 * KPI не меняется: звонок → POST /calls, встреча состоялась → POST /meeting,
 * письмо и «КП отправлено» → POST /emails, этап — PATCH status. Этапы, которые
 * сервер двигает сам (звонок «дозвонился» → «Контакт», встреча «состоялась» →
 * «Встреча»), окно не трогает — см. stagePatch().
 */
import { FUNNEL_STAGES, normalizeStatus } from '@/lib/salesStages'
import type { CallOutcome as ApiCallOutcome, CallResult, LeadStatus, NextAction } from '@/types/sales'

export type ResultKind = 'call' | 'meeting' | 'email' | 'kp'
export type CallAnswer = 'yes' | 'no_answer' | 'busy'
export type CallOutcome = 'interested' | 'meeting' | 'kp' | 'thinking' | 'refuse'
export type MeetingHeld = 'yes' | 'no'
export type MeetingOutcome = 'send_kp' | 'thinking' | 'contract' | 'ready' | 'refuse'

export interface ResultChoice {
  kind: ResultKind
  answer?: CallAnswer
  callOutcome?: CallOutcome
  held?: MeetingHeld
  meetingOutcome?: MeetingOutcome
}

export type NextType = 'call' | 'meeting' | 'step'

export interface NextDefault {
  type: NextType
  text?: string
  preset: 'today' | 'tomorrow' | 'in3' | 'week' | 'pick'
  /** 'HH:MM' */
  time: string
}

// ── Подписи вариантов (одни и те же в окне и тестах) ────────────────

export const KIND_OPTIONS: Array<{ value: ResultKind; label: string }> = [
  { value: 'call', label: 'Звонок' },
  { value: 'meeting', label: 'Встреча' },
  { value: 'email', label: 'Письмо' },
  { value: 'kp', label: 'КП отправлено' },
]

export const ANSWER_OPTIONS: Array<{ value: CallAnswer; label: string }> = [
  { value: 'yes', label: 'Да, поговорили' },
  { value: 'no_answer', label: 'Не взял' },
  { value: 'busy', label: 'Занято' },
]

export const CALL_OUTCOME_OPTIONS: Array<{ value: CallOutcome; label: string }> = [
  { value: 'interested', label: 'Интересно' },
  { value: 'meeting', label: 'Договорились о встрече' },
  { value: 'kp', label: 'Просит КП' },
  { value: 'thinking', label: 'Думает' },
  { value: 'refuse', label: 'Отказ' },
]

export const HELD_OPTIONS: Array<{ value: MeetingHeld; label: string }> = [
  { value: 'yes', label: 'Да' },
  { value: 'no', label: 'Нет, перенесли' },
]

export const MEETING_OUTCOME_OPTIONS: Array<{ value: MeetingOutcome; label: string }> = [
  { value: 'send_kp', label: 'Отправить КП' },
  { value: 'thinking', label: 'Думает' },
  { value: 'contract', label: 'Готовим договор' },
  { value: 'ready', label: 'Готовы работать' },
  { value: 'refuse', label: 'Отказ' },
]

export const NEXT_TYPE_OPTIONS: Array<{ value: NextType; label: string }> = [
  { value: 'call', label: 'Перезвонить' },
  { value: 'meeting', label: 'Встреча' },
  { value: 'step', label: 'Другое' },
]

/** Быстрые сроки: у встречи — ближние дни, у остального — дальше. */
export function presetOptions(type: NextType): Array<{ value: NextDefault['preset']; label: string }> {
  return type === 'meeting'
    ? [{ value: 'today', label: 'Сегодня' }, { value: 'tomorrow', label: 'Завтра' }, { value: 'pick', label: 'Дата…' }]
    : [{ value: 'tomorrow', label: 'Завтра' }, { value: 'in3', label: 'Через 3 дня' }, { value: 'week', label: 'Через неделю' }, { value: 'pick', label: 'Дата…' }]
}

// ── Что выбрано полностью ───────────────────────────────────────────

/** Отказ — в звонке или на встрече. */
export function isRefuse(c: ResultChoice): boolean {
  return (c.kind === 'call' && c.answer === 'yes' && c.callOutcome === 'refuse')
    || (c.kind === 'meeting' && c.held === 'yes' && c.meetingOutcome === 'refuse')
}

/** «Готовы работать» — дальше «Передать в работу». */
export function isReady(c: ResultChoice): boolean {
  return c.kind === 'meeting' && c.held === 'yes' && c.meetingOutcome === 'ready'
}

/** Хватает ли ответов, чтобы сохранить (итог разговора/встречи не обязателен). */
export function isChoiceComplete(c: ResultChoice): boolean {
  if (c.kind === 'call') return !!c.answer
  if (c.kind === 'meeting') return !!c.held
  return true
}

// ── Следующий шаг по умолчанию (CARD_SPEC §3) ───────────────────────

const callback = (preset: NextDefault['preset']): NextDefault => ({ type: 'call', preset, time: '11:00' })
const step = (text: string, preset: NextDefault['preset']): NextDefault => ({ type: 'step', text, preset, time: '11:00' })
const meeting = (): NextDefault => ({ type: 'meeting', preset: 'tomorrow', time: '11:00' })

/** Шаг, который окно подставляет само. null — шаг не нужен (отказ, передача
 *  в работу). Пока ответ не выбран — тоже null. */
export function defaultNext(choice: ResultChoice): NextDefault | null {
  if (isRefuse(choice) || isReady(choice)) return null
  switch (choice.kind) {
    case 'call':
      if (!choice.answer) return null
      if (choice.answer !== 'yes') return callback('tomorrow')
      if (choice.callOutcome === 'meeting') return meeting()
      if (choice.callOutcome === 'kp') return step('Отправить КП', 'tomorrow')
      return callback('in3') // интересно, думает, итог не выбран
    case 'meeting':
      if (!choice.held) return null
      if (choice.held === 'no') return meeting()
      if (choice.meetingOutcome === 'send_kp') return step('Отправить КП', 'tomorrow')
      if (choice.meetingOutcome === 'contract') return step('Подписать договор', 'in3')
      return callback('in3') // думает, итог не выбран
    case 'email':
      return callback('in3')
    case 'kp':
      return step('Узнать решение', 'in3')
  }
}

// ── Этап ────────────────────────────────────────────────────────────

const rank = (s: string): number => FUNNEL_STAGES.findIndex(x => x.value === normalizeStatus(s))

/** Повышать этап только вперёд по воронке; выигранный и проигранный лид
 *  окно не трогает (их правят через «⋯ → Сменить этап»). */
function raiseTo(target: LeadStatus, current: string): LeadStatus | null {
  const cur = normalizeStatus(current)
  if (cur === 'won' || cur === 'lost') return null
  return rank(target) > rank(cur) ? target : null
}

/** Каким станет этап после итога (null — не изменится). Учитывает и то, что
 *  сервер делает сам, — для подсказок в окне и тостов. */
export function stageAfter(choice: ResultChoice, current: string): string | null {
  const cur = normalizeStatus(current)
  if (isRefuse(choice)) return cur === 'lost' ? null : 'lost'
  if (choice.kind === 'call') {
    return choice.answer === 'yes' && cur === 'new' ? 'waiting' : null
  }
  if (choice.kind === 'meeting') {
    if (choice.held !== 'yes') return null
    if (choice.meetingOutcome === 'ready') return cur === 'won' || cur === 'lost' ? null : 'won'
    if (choice.meetingOutcome === 'contract') return raiseTo('contract', cur)
    return raiseTo('meeting', cur)
  }
  if (choice.kind === 'kp') return raiseTo('proposal', cur)
  return null
}

/** Этап, который окно ставит само через PATCH status (null — не нужно).
 *  «Контакт» после звонка и «Встречу» после встречи ставит сервер; «Выиграно»
 *  в WeBrand — окно «Передать в работу»; в Samad передачи нет — сразу этап. */
export function stagePatch(choice: ResultChoice, current: string, base: 'webrand' | 'samad' = 'webrand'): LeadStatus | null {
  if (isRefuse(choice)) return normalizeStatus(current) === 'lost' ? null : 'lost'
  if (choice.kind === 'kp') return raiseTo('proposal', current)
  if (choice.kind === 'meeting' && choice.held === 'yes') {
    if (choice.meetingOutcome === 'contract') return raiseTo('contract', current)
    if (choice.meetingOutcome === 'ready' && base === 'samad') {
      const cur = normalizeStatus(current)
      return cur === 'won' || cur === 'lost' ? null : 'won'
    }
  }
  return null
}

// ── Значения для API ────────────────────────────────────────────────

export function apiCallResult(answer: CallAnswer): CallResult {
  return answer === 'yes' ? 'reached' : answer
}

/** «Договорились о встрече» — это «интересно» + следующий шаг-встреча:
 *  нового значения сервер не знает (решение 25.12.2026 — без правок сервера). */
export function apiCallOutcome(o: CallOutcome | undefined): ApiCallOutcome | undefined {
  switch (o) {
    case 'interested':
    case 'meeting': return 'interested'
    case 'kp': return 'wants_kp'
    case 'thinking': return 'thinking'
    case 'refuse': return 'refused'
    default: return undefined
  }
}

/** Черновик шага в окне. */
export interface NextDraftState extends NextDefault {
  /** 'yyyy-MM-dd' для preset 'pick'. */
  date: string
}

export function draftOf(d: NextDefault): NextDraftState {
  return { ...d, date: '' }
}

/** Время шага по черновику (null — не хватает даты/времени). */
export function nextAtOf(d: Pick<NextDraftState, 'preset' | 'time' | 'date'>, now: Date = new Date()): Date | null {
  const [hh, mm] = (d.time || '11:00').split(':').map(Number)
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null
  if (d.preset === 'pick') {
    if (!d.date) return null
    const x = new Date(`${d.date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`)
    return isNaN(x.getTime()) ? null : x
  }
  const days = d.preset === 'today' ? 0 : d.preset === 'tomorrow' ? 1 : d.preset === 'in3' ? 3 : 7
  const x = new Date(now)
  x.setDate(x.getDate() + days)
  x.setHours(hh, mm, 0, 0)
  return x
}

/** Ошибка черновика или null. Сервер не примет шаг в прошлом и «шаг» без
 *  описания — говорим об этом до «Сохранить». */
export function nextDraftError(d: NextDraftState, now: Date = new Date()): string | null {
  const at = nextAtOf(d, now)
  if (!at) return d.preset === 'pick' ? 'Укажите дату' : 'Укажите время'
  if (at.getTime() < now.getTime() - 60_000) return 'Это время уже прошло — выберите позже'
  if (d.type === 'step' && !(d.text || '').trim()) return 'Опишите, что сделать'
  return null
}

export function nextToApi(d: NextDraftState, now: Date = new Date()): NextAction | undefined {
  const at = nextAtOf(d, now)
  if (!at || nextDraftError(d, now)) return undefined
  const kind: NextAction['kind'] = d.type === 'call' ? 'callback' : d.type
  const text = d.type === 'step' ? (d.text || '').trim().slice(0, 500) : ''
  return { kind, at: at.toISOString(), ...(text ? { text } : {}) }
}

/** Тот же шаг полями лида — для PATCH, когда запрос действия шага не
 *  принимает (письмо, КП, перенос без назначенной встречи). */
export function nextToPatch(n: NextAction): Record<string, string> {
  if (n.kind === 'meeting') return { nextContactAt: n.at }
  if (n.kind === 'callback') return { repeatCallAt: n.at }
  return { nextStep: n.text || '', nextStepAt: n.at }
}

// ── Сохранение: свежий лид и сбои (25.12.2026, замечания проверки) ──

/** Встреча «на сегодня или раньше» — только про неё сервер примет итог. */
export function isMeetingDue(at: string | null | undefined, endOfDay: Date): boolean {
  const t = at ? new Date(at).getTime() : NaN
  return Number.isFinite(t) && t <= endOfDay.getTime()
}

/** Срок уже прошёл. */
export function isPastAt(at: string | null | undefined, now: Date): boolean {
  const t = at ? new Date(at).getTime() : NaN
  return Number.isFinite(t) && t < now.getTime()
}

/** Новый шаг — перезвон или встреча, а у лида висит просроченный «шаг»:
 *  снимаем его тем же PATCH, иначе старый шаг остался бы в данных рядом
 *  с новым. «Другое» (step) перезаписывает эти поля само. */
export function staleStepClear(
  next: NextAction | undefined,
  leadStepAt: string | null | undefined,
  now: Date,
): { nextStep: null; nextStepAt: null } | null {
  return next && next.kind !== 'step' && isPastAt(leadStepAt, now) ? { nextStep: null, nextStepAt: null } : null
}

/** Нет связи: ответа нет вовсе или прокси ответил 502/503/504 (сервер
 *  перезапускается). Дошёл ли запрос — неизвестно. */
export function isOfflineError(e: unknown): boolean {
  const x = e as { isAxiosError?: boolean; response?: { status?: number } } | null
  if (!x || typeof x !== 'object' || !x.isAxiosError) return false
  const s = x.response?.status
  return !x.response || s === 502 || s === 503 || s === 504
}

/** Сервер точно отказал (4xx) — запрос не выполнен. */
export function isRejectedError(e: unknown): boolean {
  const s = (e as { response?: { status?: number } } | null)?.response?.status
  return typeof s === 'number' && s >= 400 && s < 500
}
