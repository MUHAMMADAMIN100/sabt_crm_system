import { describe, expect, it, vi } from 'vitest'
import type { QueryClient } from '@tanstack/react-query'
import { addressOf, fillTemplate } from './TemplatesManager'
import { applyDirectConversation, compareChats, leadChanged, refreshDirectLead } from './directCache'
import { reminderPresets, remindLabel } from './chatActions'
import type { DirectConversation } from '@/services/direct.api'

describe('шаблоны быстрых ответов', () => {
  it('обращение: имя и фамилия → имя, название бизнеса → целиком', () => {
    expect(addressOf('Фарход Каримов')).toBe('Фарход')
    expect(addressOf('Odil Yusupov')).toBe('Odil')
    expect(addressOf('Ювелирный магазин Золотые')).toBe('Ювелирный магазин Золотые')
    expect(addressOf('Торты и десерты')).toBe('Торты и десерты')
    expect(addressOf('Мадина')).toBe('Мадина')
    expect(addressOf(null)).toBe('')
  })
  it('подстановки {имя} и {менеджер}', () => {
    expect(fillTemplate('Здравствуйте, {имя}! Меня зовут {менеджер}.', { client: 'Фарход Каримов', manager: 'Мадина Сафарова' }))
      .toBe('Здравствуйте, Фарход! Меня зовут Мадина.')
  })
  it('имени клиента нет — без висящей запятой', () => {
    expect(fillTemplate('Здравствуйте, {имя}!', { client: null })).toBe('Здравствуйте!')
    expect(fillTemplate('{имя}, добрый день!', { client: '' })).toBe('добрый день!')
  })
})

const chat = (id: string, minutesAgo: number, pinned = false) =>
  ({ id, pinned, lastMessageAt: new Date(Date.now() - minutesAgo * 60_000).toISOString() }) as unknown as DirectConversation

describe('порядок списка', () => {
  it('закреплённые, потом сработавшие напоминания, потом свежие', () => {
    const list = [chat('old', 60), chat('new', 1), chat('pin', 500, true), chat('due', 300)]
    const reminders = [{ id: 'r', conversationId: 'due', remindAt: new Date(Date.now() - 1000).toISOString(), note: null, fired: true }]
    expect(list.sort(compareChats(reminders)).map(c => c.id)).toEqual(['pin', 'due', 'new', 'old'])
  })
  it('напоминание в будущем порядок не меняет', () => {
    const list = [chat('a', 10), chat('b', 1)]
    const reminders = [{ id: 'r', conversationId: 'a', remindAt: new Date(Date.now() + 3600_000).toISOString(), note: null, fired: false }]
    expect(list.sort(compareChats(reminders)).map(c => c.id)).toEqual(['b', 'a'])
  })
})

describe('карточка клиента после передачи от ИИ (27.11.2026)', () => {
  const lead = { id: 'l1', name: 'Кафе', status: 'new' }

  it('лид появился, пропал или сменил этап — это изменение; тот же лид — нет', () => {
    expect(leadChanged({ lead: null }, { lead })).toBe(true)
    expect(leadChanged({ lead }, { lead: null })).toBe(true)
    expect(leadChanged({ lead }, { lead: { ...lead, status: 'meeting' } })).toBe(true)
    expect(leadChanged({ lead }, { lead: { ...lead } })).toBe(false)
    expect(leadChanged({ lead: null }, { lead: null })).toBe(false)
  })

  it('живое событие с новым лидом — карточка чата перечитывается; лид тот же — нет', () => {
    vi.useFakeTimers()
    try {
      const before = { ...chat('c1', 5), lead: null } as DirectConversation
      const client = () => ({
        getQueryData: vi.fn((key: readonly unknown[]) => (key[1] === 'conversation' ? before : undefined)),
        setQueryData: vi.fn(),
        getQueriesData: vi.fn(() => []),
        invalidateQueries: vi.fn(),
      })
      const details = (qc: ReturnType<typeof client>) =>
        qc.invalidateQueries.mock.calls.filter(([f]: any[]) => f?.queryKey?.[1] === 'details')

      const changed = client()
      applyDirectConversation(changed as unknown as QueryClient, { ...before, lead })
      expect(details(changed)).toEqual([[{ queryKey: ['direct', 'details', 'c1'] }]])

      const same = client()
      applyDirectConversation(same as unknown as QueryClient, { ...before })
      expect(details(same)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('лид изменили в Базе клиентов — перечитываются шапка и карточка только его чатов', () => {
    const cached = [
      [['direct', 'conversation', 'c1'], { id: 'c1', lead }],
      [['direct', 'conversation', 'c2'], { id: 'c2', lead: { ...lead, id: 'l2' } }],
      [['direct', 'conversation', 'c3'], { id: 'c3', lead: null }],
      [['direct', 'conversation', 'c4'], undefined],
    ]
    const qc = { getQueriesData: vi.fn(() => cached), invalidateQueries: vi.fn() }
    refreshDirectLead(qc as unknown as QueryClient, 'l1')
    expect(qc.invalidateQueries.mock.calls).toEqual([
      [{ queryKey: ['direct', 'conversation', 'c1'], exact: true }],
      [{ queryKey: ['direct', 'details', 'c1'] }],
    ])
    refreshDirectLead(qc as unknown as QueryClient, undefined)
    expect(qc.invalidateQueries).toHaveBeenCalledTimes(2)
  })
})

describe('напоминания', () => {
  it('варианты: вечером — без «сегодня в 18:00», в понедельник — без «в понедельник»', () => {
    const monday = new Date(2026, 10, 16, 19, 0)
    const labels = reminderPresets(monday).map(p => p.label)
    expect(labels).toContain('Через час')
    expect(labels).not.toContain('Сегодня в 18:00')
    expect(labels).toContain('Завтра в 10:00')
    expect(labels).toContain('В понедельник в 10:00')
    const sunday = new Date(2026, 10, 15, 9, 0)
    expect(reminderPresets(sunday).map(p => p.label)).not.toContain('В понедельник в 10:00')
  })
  it('подпись времени: сегодня, завтра, дата', () => {
    const now = new Date(2026, 10, 13, 12, 0)
    expect(remindLabel(new Date(2026, 10, 13, 18, 0).toISOString(), now)).toBe('сегодня в 18:00')
    expect(remindLabel(new Date(2026, 10, 14, 10, 0).toISOString(), now)).toBe('завтра в 10:00')
    expect(remindLabel(new Date(2026, 10, 20, 9, 30).toISOString(), now)).toMatch(/^20 ноя/)
  })
})

describe('крупные эмодзи как в Instagram', () => {
  it('одни эмодзи (до трёх) — крупно, без пузыря', async () => {
    const { isEmojiOnly } = await import('./MessageItem')
    expect(isEmojiOnly('❤️')).toBe(true)
    expect(isEmojiOnly('👍🏻')).toBe(true)
    expect(isEmojiOnly(' 😂😂 ')).toBe(true)
    expect(isEmojiOnly('👨‍👩‍👧')).toBe(true)
  })
  it('текст, цифры и много эмодзи — обычный пузырь', async () => {
    const { isEmojiOnly } = await import('./MessageItem')
    expect(isEmojiOnly('Привет 👋')).toBe(false)
    expect(isEmojiOnly('123')).toBe(false)
    expect(isEmojiOnly('😀😀😀😀')).toBe(false)
    expect(isEmojiOnly('')).toBe(false)
    expect(isEmojiOnly(null)).toBe(false)
  })
})
