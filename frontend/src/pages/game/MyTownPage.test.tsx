import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MyGameView } from '@/types/game'

// «Игра» · мой город (04.12.2026): рендер, квесты ведут на задачу в CRM,
// своя зарплата — только если сервер её прислал, сундук, энергия.
// Зарплата, серия, коммуналка, награды и Цитадель — в «Подробнее» (закрыто).
const mocks = vi.hoisted(() => ({
  me: vi.fn(), chest: vi.fn(),
  user: { id: 'u1', name: 'Мадина', role: 'smm_specialist', isActive: true } as any,
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))

vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { me: mocks.me, openChest: mocks.chest },
}))

import MyTownPage, { energyTip } from './MyTownPage'

const look = { skin: '#F1C9A5', hair: '#4A2F23', hairStyle: 'long' as const, shirt: '#FB7185', acc: 'phone' as const }

function view(over: Partial<MyGameView> = {}, meOver: Partial<MyGameView['me']> = {}): MyGameView {
  return {
    me: {
      id: 'u1', name: 'Мадина', role: 'smm_specialist', roleLabel: 'СММ-специалист', gender: 'f', look,
      xp: 2350,
      level: { level: 7, from: 2100, to: 2800, into: 250, need: 700, pct: 36, title: 'Контент-мейкер', nextTitle: 'Мастер контента', levelsToNextTitle: 3 },
      weekXp: 120, lastWeekXp: 90, streak: 4, bestStreak: 11,
      util: { ai: false, tg: true, shift: true, rest: true, weekHours: 40, offCount: 1, summary: 'не хватает: свет' },
      energy: { value: 42, level: 'mid', reasons: ['9 задач на неделю при норме 5'], advice: null },
      crm: {
        status: 'working', mood: 'late', statusText: 'пришла в 09:12, опоздала на 12 мин', startedLabel: '09:12', lateMin: 12,
        lateMonth: 2, fined: 1, forgiven: 1, lateNotice: false, kpiPct: 84,
      },
      salary: null,
      ...meOver,
    },
    houses: [
      {
        id: 'p1', name: 'Кофейня «Сахар»', kind: 'smm', plan: 20, done: 12, pct: 60, stage: 'walls', state: 'ok', stateText: 'по плану',
        paceText: 'до конца месяца 8', level: 2, isNew: false, risk: null,
        parts: [{ name: 'Рилсы', done: 8, plan: 12 }, { name: 'Посты', done: 4, plan: 8 }], funnel: null, link: '/smm/projects/p1',
      },
    ],
    quests: [
      { taskId: 't1', title: 'Отчёт клиенту за ноябрь', deadline: '2026-12-03T18:00:00Z', late: true, fromFounder: false, xp: 3, projectName: 'Кофейня «Сахар»', done: false },
      { taskId: 't2', title: 'Контент-план на январь', deadline: '2026-12-04T18:00:00Z', late: false, fromFounder: true, xp: 10, projectName: null, done: true },
    ],
    questBonus: 20,
    chestAvailable: false,
    chestOpened: false,
    decorations: [],
    restore: null,
    achievements: [
      { id: 'a1', name: 'Первый кирпич', rule: 'первая задача в срок', tier: 'bronze', icon: 'check', who: 'all', unlocked: true },
      { id: 'a2', name: 'Месяц без просрочек', rule: '30 дней серии', tier: 'gold', icon: 'flame', who: 'all', unlocked: false },
    ],
    praise: [],
    builders: { total: 2, busy: 1 },
    bricksWeek: 7,
    citadelPct: 48,
    norms: null,
    ...over,
  }
}

/** Открыть блок «Подробнее» (зарплата, серия, коммуналка, награды, Цитадель). */
async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await act(async () => { await user.click(await screen.findByRole('button', { name: /^Подробнее/ })) })
}

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/game/me']}>
      <MyTownPage />
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('MyTownPage', () => {
  beforeEach(() => {
    mocks.me.mockReset()
    mocks.chest.mockReset()
    try { localStorage.clear() } catch { /* нет хранилища */ }
  })

  it('рисует уровень, проекты, квесты и Цитадель в процентах', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view())
    renderPage()
    expect(await screen.findByText('Контент-мейкер, ур. 7')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Мой город' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Проект «Кофейня «Сахар»»: 12 из 20/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Цитадель построена на 48%' })).not.toBeInTheDocument()
    await openMore(user)
    expect(screen.getByRole('heading', { name: 'Цитадель построена на 48%' })).toBeInTheDocument()
    // «Сделано» ведёт на задачу в CRM, а не закрывает её из игры.
    const link = screen.getByRole('link', { name: /Сделано: открыть задачу «Отчёт клиенту за ноябрь»/ })
    expect(link).toHaveAttribute('href', '/tasks/t1')
    expect(screen.getAllByText('сделано 1 из 2').length).toBeGreaterThan(0)
  })

  it('без зарплаты (null) блока «Моя зарплата» нет', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view())
    renderPage()
    await screen.findByText('Контент-мейкер, ур. 7')
    await openMore(user)
    expect(screen.queryByRole('heading', { name: /Моя зарплата/ })).not.toBeInTheDocument()
    expect(screen.queryByText('видите только вы')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Скрыть суммы/ })).not.toBeInTheDocument()
  })

  it('своя зарплата — с пометкой «видите только вы» и кнопкой «Скрыть суммы»', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({}, { salary: { ym: '2026-12', salary: 5000, bonus: 700, fine: 100, advance: 2000, paid: 2000, toPay: 3600 } }))
    renderPage()
    await screen.findByText('Контент-мейкер, ур. 7')
    await openMore(user)
    const card = (await screen.findByRole('heading', { name: 'Моя зарплата за декабрь' })).closest('section') as HTMLElement
    expect(within(card).getByText('видите только вы')).toBeInTheDocument()
    expect(within(card).getByText(/3\s600\s*с\./)).toBeInTheDocument()
    await act(async () => { await user.click(within(card).getByRole('button', { name: /Скрыть суммы/ })) })
    expect(within(card).queryByText(/3\s600\s*с\./)).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: /Показать суммы/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('сундук открывается, когда все квесты сделаны', async () => {
    const user = userEvent.setup()
    const done = view({ chestAvailable: true, quests: view().quests.map(q => ({ ...q, done: true })) })
    mocks.me.mockResolvedValue(done)
    mocks.chest.mockResolvedValue({ ...done, chestAvailable: false, chestOpened: true, decorations: ['fountain'] })
    renderPage()
    await act(async () => { await user.click(await screen.findByRole('button', { name: 'Открыть сундук' })) })
    expect(mocks.chest).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Сундук открыт!')).toBeInTheDocument()
  })

  it('энергия — причины мягко, с подсказкой', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    expect(await screen.findByText(/9 задач на неделю при норме 5 — попросите руководителя сдвинуть сроки/)).toBeInTheDocument()
    expect(energyTip('52 ч за неделю')).toMatch(/отдохните/)
    expect(energyTip('что-то другое')).toBe('')
  })

  it('ошибка загрузки — понятное сообщение', async () => {
    mocks.me.mockRejectedValue(new Error('net'))
    renderPage()
    expect(await screen.findByText('Не удалось загрузить игру')).toBeInTheDocument()
  })
})
