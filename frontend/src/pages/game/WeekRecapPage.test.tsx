import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// «Итоги недели» (04.12.2026): чек-ин через существующий API кабинета CEO.
const mocks = vi.hoisted(() => ({
  user: { id: 'f1', name: 'Владелец', role: 'founder', isActive: true } as any,
  week: vi.fn(), checkin: vi.fn(), submit: vi.fn(), savePlan: vi.fn(), checkinOnLeave: vi.fn(),
  gameCeo: vi.fn(), team: vi.fn(), world: vi.fn(), praise: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/ceo.api', () => ({
  ceoKeys: {
    all: ['ceo'], week: (w: string) => ['ceo', 'week', w], trend: (r: string) => ['ceo', 'trend', r],
    widget: ['ceo', 'widget'], options: (w: string) => ['ceo', 'options', w], settings: ['ceo', 'settings'],
  },
  ceoApi: {
    week: mocks.week, checkin: mocks.checkin, submit: mocks.submit, savePlan: mocks.savePlan, checkinOnLeave: mocks.checkinOnLeave,
  },
}))
vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { ceo: mocks.gameCeo, team: mocks.team, world: mocks.world, praise: mocks.praise },
}))

import WeekRecapPage from './WeekRecapPage'

const auto = { value: null, auto: null, manual: false, items: [] }
const index = (value: number | null) => ({
  value, color: value == null ? 'none' : value >= 70 ? 'good' : value >= 50 ? 'warn' : 'bad',
  available: 100, total: 100, lowData: false,
  parts: [{ key: 'strategyShare', label: 'Доля стратегии', value: 10, target: 30, weight: 20, ratio: 0.33, points: 6.7 }],
})

function weekView(over: Record<string, any> = {}) {
  return {
    weekStart: '2026-11-30', weekEnd: '2026-12-06', today: '2026-12-04', isCurrent: true, isFuture: false, exists: true,
    status: 'draft', hasPlan: true, submittedAt: null, streak: 3,
    priorities: [{
      id: 'p1', position: 1, title: 'Запустить пилот Sabt', keyResultId: null, keyResult: null, taskId: null, task: null,
      done: false, doneBy: null, doneAt: null, carryCount: 0,
    }],
    prioritiesDone: { done: 0, total: 1 },
    strategyHoursPlan: 6,
    values: {
      strategyHours: 4, workHours: 40, oneOnOneHeld: 1, oneOnOnePlanned: 2, delegated: 3, fires: 1, learningHours: null,
      mentorMeetings: null, energy: null, sleepHours: 7, win: null, lesson: null, stopDoing: null, nextFocus: null,
    },
    auto: { workHours: auto, oneOnOnePlanned: auto, oneOnOneHeld: auto, delegated: auto, fires: auto },
    manualFields: [], firesExcluded: [], firesAdded: 0,
    leader: index(62), growth: index(40),
    norms: {}, warnings: [],
    ...over,
  }
}

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/game/week']}>
      <WeekRecapPage />
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('WeekRecapPage', () => {
  beforeEach(() => {
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true }
    // Текущая неделя без параметра; следующая — по понедельнику.
    mocks.week.mockReset().mockImplementation((ws?: string) => Promise.resolve(
      ws ? weekView({ weekStart: ws, weekEnd: '2026-12-13', isCurrent: false, isFuture: true, status: 'plan', priorities: [], prioritiesDone: { done: 0, total: 0 } }) : weekView(),
    ))
    mocks.checkin.mockReset().mockResolvedValue(weekView({ values: { ...weekView().values, energy: 4 }, leader: index(80) }))
    mocks.submit.mockReset().mockResolvedValue(weekView({ status: 'submitted', submittedAt: '2026-12-04T12:00:00Z', streak: 4 }))
    mocks.savePlan.mockReset().mockResolvedValue(weekView())
    // Игровые блоки не нужны для проверки чек-ина — пусть грузятся.
    mocks.gameCeo.mockReset().mockReturnValue(new Promise(() => {}))
    mocks.team.mockReset().mockReturnValue(new Promise(() => {}))
    mocks.world.mockReset().mockReturnValue(new Promise(() => {}))
    try { localStorage.clear() } catch { /* нет хранилища */ }
  })

  it('«Закрыть неделю» вызывает ceoApi.submit с понедельником недели', async () => {
    const user = userEvent.setup()
    renderPage()
    const btn = await screen.findByRole('button', { name: /^Закрыть неделю\s*\+\d+ опыта/ })
    await act(async () => { await user.click(btn) })
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith('2026-11-30'))
    expect(await screen.findByRole('dialog', { name: 'Неделя закрыта' })).toBeInTheDocument()
  })

  it('черновик уходит через ceoApi.checkin, индексы — из ответа сервера', async () => {
    const user = userEvent.setup()
    renderPage()
    // Имя группы — «заголовок + скрытый span»; jsdom не знает, что span строчный, и ставит
    // вокруг него пробел («Индекс руководителя : 62 из 100»), поэтому пробел у двоеточия — любой.
    expect(await screen.findByRole('group', { name: /Индекс руководителя\s*:\s*62 из 100/ })).toBeInTheDocument()
    await act(async () => { await user.click(screen.getByRole('button', { name: /Энергия 4 из 5/ })) })
    await waitFor(() => expect(mocks.checkin).toHaveBeenCalledWith({ weekStart: '2026-11-30', energy: 4 }))
    expect(await screen.findByRole('group', { name: /Индекс руководителя\s*:\s*80 из 100/ })).toBeInTheDocument()
  })

  it('не основателю — «Доступно основателю», запросов нет', () => {
    mocks.user = { id: 'u5', role: 'smm_specialist', isActive: true }
    renderPage()
    expect(screen.getByText('Доступно основателю')).toBeInTheDocument()
    expect(mocks.week).not.toHaveBeenCalled()
  })
})
