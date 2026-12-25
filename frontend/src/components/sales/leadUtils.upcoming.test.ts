import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextUpcomingActionOf } from './leadUtils'

// Решение владельца 25.12.2026: у менеджера старый прошедший срок не должен
// перекрывать только что поставленный шаг — показываем ближайшее будущее.
describe('nextUpcomingActionOf — ближайший будущий шаг', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T06:00:00Z')) // 11:00 в Душанбе
  })
  afterEach(() => { vi.useRealTimers() })

  const base = { nextContactAt: null, meetingResult: null, repeatCallAt: null, nextStepAt: null, nextStep: null, status: 'waiting' } as any

  it('прошедший шаг и будущий перезвон — показывается перезвон', () => {
    const a = nextUpcomingActionOf({ ...base, nextStep: 'Отправить КП', nextStepAt: '2026-11-01T06:00:00Z', repeatCallAt: '2026-12-26T06:00:00Z' })
    expect(a.kind).toBe('callback')
    expect(a.tone).toBe('wait')
  })

  it('всё в прошлом — как раньше, «просрочено» (у менеджера это «Не определено»)', () => {
    const a = nextUpcomingActionOf({ ...base, nextStepAt: '2026-11-01T06:00:00Z', repeatCallAt: '2026-12-01T06:00:00Z' })
    expect(a.tone).toBe('late')
  })

  it('шагов нет — none', () => {
    expect(nextUpcomingActionOf(base).tone).toBe('none')
  })

  it('встреча с итогом не считается будущим шагом', () => {
    const a = nextUpcomingActionOf({ ...base, nextContactAt: '2026-12-27T06:00:00Z', meetingResult: 'held', repeatCallAt: '2026-12-28T06:00:00Z' })
    expect(a.kind).toBe('callback')
  })
})
