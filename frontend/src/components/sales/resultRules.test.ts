import { describe, expect, it } from 'vitest'
import {
  apiCallOutcome, apiCallResult, defaultNext, isChoiceComplete, isMeetingDue, isOfflineError, isPastAt, isReady,
  isRefuse, isRejectedError, nextAtOf, nextDraftError, nextToApi, nextToPatch, stageAfter, stagePatch,
  staleStepClear, type ResultChoice,
} from './resultRules'

// Решение владельца 25.12.2026: после «Записать итог» этап и следующий шаг
// CRM ставит сама (CARD_SPEC §3). Здесь — вся таблица правил.

const call = (answer: ResultChoice['answer'], callOutcome?: ResultChoice['callOutcome']): ResultChoice => ({ kind: 'call', answer, callOutcome })
const meet = (held: ResultChoice['held'], meetingOutcome?: ResultChoice['meetingOutcome']): ResultChoice => ({ kind: 'meeting', held, meetingOutcome })

describe('defaultNext — следующий шаг по умолчанию', () => {
  it('звонок: не взял / занято → перезвонить завтра в 11:00', () => {
    for (const a of ['no_answer', 'busy'] as const) {
      expect(defaultNext(call(a))).toEqual({ type: 'call', preset: 'tomorrow', time: '11:00' })
    }
  })
  it('звонок: да · интересно / думает / без итога → перезвонить через 3 дня', () => {
    for (const o of ['interested', 'thinking', undefined] as const) {
      expect(defaultNext(call('yes', o))).toEqual({ type: 'call', preset: 'in3', time: '11:00' })
    }
  })
  it('звонок: да · договорились о встрече → встреча завтра', () => {
    expect(defaultNext(call('yes', 'meeting'))).toEqual({ type: 'meeting', preset: 'tomorrow', time: '11:00' })
  })
  it('звонок: да · просит КП → «Отправить КП» завтра', () => {
    expect(defaultNext(call('yes', 'kp'))).toEqual({ type: 'step', text: 'Отправить КП', preset: 'tomorrow', time: '11:00' })
  })
  it('отказ и «готовы работать» — шага нет', () => {
    expect(defaultNext(call('yes', 'refuse'))).toBeNull()
    expect(defaultNext(meet('yes', 'refuse'))).toBeNull()
    expect(defaultNext(meet('yes', 'ready'))).toBeNull()
  })
  it('встреча состоялась: по итогу', () => {
    expect(defaultNext(meet('yes', 'send_kp'))).toMatchObject({ type: 'step', text: 'Отправить КП', preset: 'tomorrow' })
    expect(defaultNext(meet('yes', 'thinking'))).toMatchObject({ type: 'call', preset: 'in3' })
    expect(defaultNext(meet('yes', 'contract'))).toMatchObject({ type: 'step', text: 'Подписать договор' })
    expect(defaultNext(meet('yes'))).toMatchObject({ type: 'call', preset: 'in3' })
  })
  it('встреча: нет, перенесли → новая встреча', () => {
    expect(defaultNext(meet('no'))).toMatchObject({ type: 'meeting', preset: 'tomorrow' })
  })
  it('письмо → перезвонить через 3 дня; КП отправлено → «Узнать решение» через 3 дня', () => {
    expect(defaultNext({ kind: 'email' })).toEqual({ type: 'call', preset: 'in3', time: '11:00' })
    expect(defaultNext({ kind: 'kp' })).toEqual({ type: 'step', text: 'Узнать решение', preset: 'in3', time: '11:00' })
  })
  it('пока ответ не выбран — шага нет', () => {
    expect(defaultNext({ kind: 'call' })).toBeNull()
    expect(defaultNext({ kind: 'meeting' })).toBeNull()
  })
})

describe('stageAfter — каким станет этап', () => {
  it('звонок «да» у нового лида → «Контакт» (ставит сервер); у остальных не меняется', () => {
    expect(stageAfter(call('yes', 'interested'), 'new')).toBe('waiting')
    expect(stageAfter(call('yes', 'interested'), 'unknown')).toBe('waiting')
    expect(stageAfter(call('yes'), 'meeting')).toBeNull()
    expect(stageAfter(call('no_answer'), 'new')).toBeNull()
  })
  it('отказ → «Проиграно»', () => {
    expect(stageAfter(call('yes', 'refuse'), 'waiting')).toBe('lost')
    expect(stageAfter(meet('yes', 'refuse'), 'meeting')).toBe('lost')
  })
  it('встреча состоялась → «Встреча»; готовим договор → «Договор»; готовы работать → «Выиграно»', () => {
    expect(stageAfter(meet('yes', 'thinking'), 'waiting')).toBe('meeting')
    expect(stageAfter(meet('yes', 'contract'), 'waiting')).toBe('contract')
    expect(stageAfter(meet('yes', 'ready'), 'proposal')).toBe('won')
    expect(stageAfter(meet('no'), 'waiting')).toBeNull()
  })
  it('КП отправлено → «КП», но не назад', () => {
    expect(stageAfter({ kind: 'kp' }, 'waiting')).toBe('proposal')
    expect(stageAfter({ kind: 'kp' }, 'contract')).toBeNull()
    expect(stageAfter({ kind: 'kp' }, 'won')).toBeNull()
    expect(stageAfter({ kind: 'kp' }, 'lost')).toBeNull()
  })
  it('письмо этап не меняет', () => {
    expect(stageAfter({ kind: 'email' }, 'new')).toBeNull()
  })
})

describe('stagePatch — что окно ставит само через PATCH', () => {
  it('звонок и обычная встреча — сервер сам, окно не трогает', () => {
    expect(stagePatch(call('yes', 'interested'), 'new')).toBeNull()
    expect(stagePatch(meet('yes', 'thinking'), 'waiting')).toBeNull()
  })
  it('КП — «КП», только если этап ниже', () => {
    expect(stagePatch({ kind: 'kp' }, 'new')).toBe('proposal')
    expect(stagePatch({ kind: 'kp' }, 'proposal')).toBeNull()
    expect(stagePatch({ kind: 'kp' }, 'contract')).toBeNull()
  })
  it('готовим договор — «Договор»; отказ — «Проиграно»', () => {
    expect(stagePatch(meet('yes', 'contract'), 'meeting')).toBe('contract')
    expect(stagePatch(meet('yes', 'refuse'), 'meeting')).toBe('lost')
    expect(stagePatch(call('yes', 'refuse'), 'lost')).toBeNull()
  })
  it('готовы работать: в WeBrand — окно «Передать в работу», в Samad — сразу «Выиграно»', () => {
    expect(stagePatch(meet('yes', 'ready'), 'meeting', 'webrand')).toBeNull()
    expect(stagePatch(meet('yes', 'ready'), 'meeting', 'samad')).toBe('won')
  })
})

describe('значения для API', () => {
  it('результат и итог звонка — существующие значения сервера', () => {
    expect(apiCallResult('yes')).toBe('reached')
    expect(apiCallResult('no_answer')).toBe('no_answer')
    expect(apiCallResult('busy')).toBe('busy')
    expect(apiCallOutcome('interested')).toBe('interested')
    expect(apiCallOutcome('meeting')).toBe('interested')
    expect(apiCallOutcome('kp')).toBe('wants_kp')
    expect(apiCallOutcome('thinking')).toBe('thinking')
    expect(apiCallOutcome('refuse')).toBe('refused')
    expect(apiCallOutcome(undefined)).toBeUndefined()
  })
  it('отказ / готовность / полнота ответа', () => {
    expect(isRefuse(call('yes', 'refuse'))).toBe(true)
    expect(isRefuse(call('no_answer'))).toBe(false)
    expect(isReady(meet('yes', 'ready'))).toBe(true)
    expect(isChoiceComplete({ kind: 'call' })).toBe(false)
    expect(isChoiceComplete(call('busy'))).toBe(true)
    expect(isChoiceComplete({ kind: 'meeting' })).toBe(false)
    expect(isChoiceComplete({ kind: 'kp' })).toBe(true)
  })
})

describe('время и проверка шага', () => {
  const now = new Date(2026, 11, 25, 15, 0)
  it('сроки считаются от сегодня в выбранное время', () => {
    expect(nextAtOf({ preset: 'tomorrow', time: '11:00', date: '' }, now)).toEqual(new Date(2026, 11, 26, 11, 0))
    expect(nextAtOf({ preset: 'in3', time: '11:00', date: '' }, now)).toEqual(new Date(2026, 11, 28, 11, 0))
    expect(nextAtOf({ preset: 'week', time: '10:30', date: '' }, now)).toEqual(new Date(2027, 0, 1, 10, 30))
    expect(nextAtOf({ preset: 'pick', time: '09:00', date: '2027-01-05' }, now)).toEqual(new Date(2027, 0, 5, 9, 0))
    expect(nextAtOf({ preset: 'pick', time: '09:00', date: '' }, now)).toBeNull()
  })
  it('прошедшее время и «Другое» без описания — ошибка', () => {
    expect(nextDraftError({ type: 'meeting', preset: 'today', time: '11:00', date: '' }, now)).toMatch(/прошло/)
    expect(nextDraftError({ type: 'meeting', preset: 'today', time: '17:00', date: '' }, now)).toBeNull()
    expect(nextDraftError({ type: 'step', text: '  ', preset: 'tomorrow', time: '11:00', date: '' }, now)).toMatch(/Опишите/)
    expect(nextDraftError({ type: 'call', preset: 'pick', time: '11:00', date: '' }, now)).toMatch(/дату/)
  })
  it('шаг в запрос: перезвон → callback без текста, «Другое» → step с текстом', () => {
    expect(nextToApi({ type: 'call', preset: 'tomorrow', time: '11:00', date: '' }, now))
      .toEqual({ kind: 'callback', at: new Date(2026, 11, 26, 11, 0).toISOString() })
    expect(nextToApi({ type: 'step', text: 'Отправить КП', preset: 'tomorrow', time: '11:00', date: '' }, now))
      .toEqual({ kind: 'step', at: new Date(2026, 11, 26, 11, 0).toISOString(), text: 'Отправить КП' })
    expect(nextToApi({ type: 'meeting', preset: 'today', time: '11:00', date: '' }, now)).toBeUndefined()
  })
  it('шаг полями лида для PATCH', () => {
    expect(nextToPatch({ kind: 'meeting', at: 'X' })).toEqual({ nextContactAt: 'X' })
    expect(nextToPatch({ kind: 'callback', at: 'X' })).toEqual({ repeatCallAt: 'X' })
    expect(nextToPatch({ kind: 'step', at: 'X', text: 'Узнать решение' })).toEqual({ nextStep: 'Узнать решение', nextStepAt: 'X' })
  })
})

describe('сохранение: свежий лид и сбои', () => {
  const now = new Date(2026, 11, 25, 15, 0)
  const end = new Date(2026, 11, 25, 23, 59, 59, 999)
  it('встреча «на сегодня или раньше»', () => {
    expect(isMeetingDue(new Date(2026, 11, 25, 9, 0).toISOString(), end)).toBe(true)
    expect(isMeetingDue(new Date(2026, 11, 20, 9, 0).toISOString(), end)).toBe(true)
    expect(isMeetingDue(new Date(2026, 11, 26, 9, 0).toISOString(), end)).toBe(false)
    expect(isMeetingDue(null, end)).toBe(false)
    expect(isMeetingDue('не дата', end)).toBe(false)
  })
  it('прошедший срок', () => {
    expect(isPastAt(new Date(2026, 11, 24).toISOString(), now)).toBe(true)
    expect(isPastAt(new Date(2026, 11, 26).toISOString(), now)).toBe(false)
    expect(isPastAt(undefined, now)).toBe(false)
  })
  it('просроченный «шаг» снимаем, только когда новый шаг — перезвон или встреча', () => {
    const old = new Date(2026, 11, 20).toISOString()
    const later = new Date(2026, 11, 30).toISOString()
    expect(staleStepClear({ kind: 'callback', at: later }, old, now)).toEqual({ nextStep: null, nextStepAt: null })
    expect(staleStepClear({ kind: 'meeting', at: later }, old, now)).toEqual({ nextStep: null, nextStepAt: null })
    // «Другое» перезапишет шаг само; без нового шага старый не трогаем.
    expect(staleStepClear({ kind: 'step', at: later, text: 'Позвонить' }, old, now)).toBeNull()
    expect(staleStepClear(undefined, old, now)).toBeNull()
    // Шаг ещё впереди — оставляем.
    expect(staleStepClear({ kind: 'callback', at: later }, later, now)).toBeNull()
  })
  it('нет связи: ответа нет или 502/503/504; отказ сервера: 4xx', () => {
    expect(isOfflineError({ isAxiosError: true })).toBe(true)
    expect(isOfflineError({ isAxiosError: true, response: { status: 502 } })).toBe(true)
    expect(isOfflineError({ isAxiosError: true, response: { status: 504 } })).toBe(true)
    expect(isOfflineError({ isAxiosError: true, response: { status: 400 } })).toBe(false)
    expect(isOfflineError({ isAxiosError: true, response: { status: 500 } })).toBe(false)
    expect(isOfflineError(new Error('своя ошибка'))).toBe(false)
    expect(isOfflineError(null)).toBe(false)
    expect(isRejectedError({ response: { status: 400 } })).toBe(true)
    expect(isRejectedError({ response: { status: 403 } })).toBe(true)
    expect(isRejectedError({ response: { status: 502 } })).toBe(false)
    expect(isRejectedError({ isAxiosError: true })).toBe(false)
  })
})
