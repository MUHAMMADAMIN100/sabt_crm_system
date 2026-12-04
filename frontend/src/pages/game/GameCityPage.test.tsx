import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CityView } from '@/types/game'

// «Игра» · главный город (04.12.2026): рендер, суммы золота только основателю,
// «Улучшить» — только основателю и только когда всё собрано. Лента, вклад и битва
// месяца — в «Подробнее» (закрыто по умолчанию), пустой ленты нет вовсе.
// Окно Цитадели и форма фонда грузятся лениво (lazy) — их ждём через findBy….
const mocks = vi.hoisted(() => ({
  city: vi.fn(), upgrade: vi.fn(), settings: vi.fn(),
  user: { id: 'u1', name: 'Мадина', role: 'smm_specialist', isActive: true } as any,
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { city: mocks.city, upgradeCitadel: mocks.upgrade, saveSettings: mocks.settings },
}))

import GameCityPage from './GameCityPage'

const look = { skin: '#F1C9A5', hair: '#4A2F23', hairStyle: 'long' as const, shirt: '#FB7185', acc: 'phone' as const }
const util = { ai: true, tg: false, shift: true, rest: true, weekHours: 38, offCount: 1, summary: 'не хватает: вода' }

function city(viewer: 'ceo' | 'employee', over: Partial<CityView['citadel']> = {}): CityView {
  const ceo = viewer === 'ceo'
  return {
    viewer,
    clanName: 'Клан WeBrand',
    members: 9,
    resources: [
      { key: 'gold', name: 'Золото', what: 'взносы в фонд', value: ceo ? 12000 : null, need: ceo ? 30000 : null, pct: 40, rateText: null },
      { key: 'bricks', name: 'Кирпичи', what: 'задачи в срок', value: 420, need: 600, pct: 70, rateText: '+40 в неделю' },
      { key: 'crystals', name: 'Кристаллы', what: 'выигранные сделки', value: 6, need: 8, pct: 75, rateText: null },
    ],
    citadel: {
      title: 'Своя студия', level: 2, name: 'Фундамент', nextLevel: 3, nextName: 'Стены',
      req: [
        { key: 'gold', name: 'Золото', have: ceo ? 12000 : null, need: ceo ? 30000 : null, pct: 40, days: 60, etaText: 'через 2 мес.' },
        { key: 'bricks', name: 'Кирпичи', have: 420, need: 600, pct: 70, days: 30, etaText: 'через 4 нед.' },
      ],
      ready: false, bottleneck: 'Золото', etaText: 'Цитадель ур. 3 — через 2 мес.', task: null, unlocks: 'третий строитель',
      fund: ceo ? { accountName: 'Фонд «Студия»', saved: 12000, need: 30000, left: 18000, months: [{ ym: '2026-11', amount: 4000 }], etaPlan: null } : null,
      levels: [
        { level: 1, name: 'Котлован', need: { gold: 0, bricks: 0, crystals: 0 }, task: null, unlocks: '', done: true, current: false },
        { level: 2, name: 'Фундамент', need: { gold: ceo ? 10000 : null, bricks: 300, crystals: 4 }, task: null, unlocks: 'вывеска', done: true, current: true },
        { level: 3, name: 'Стены', need: { gold: ceo ? 30000 : null, bricks: 600, crystals: 8 }, task: null, unlocks: 'третий строитель', done: false, current: false },
      ],
      configured: true,
      ...over,
    },
    builders: { total: 2, busy: 1, text: 'ур. 3 даст третьего' },
    houses: [
      { userId: 'u1', name: 'Мадина', roleLabel: 'СММ-специалист', gender: 'f', look, util, presence: 'working', bricksWeek: 7, isMe: !ceo },
      { userId: 'u2', name: 'Тимур', roleLabel: 'Разработчик', gender: 'm', look: { ...look, hairStyle: 'short', shirt: '#94A3B8' }, util: { ...util, ai: false, tg: true, summary: 'не хватает: свет' }, presence: 'vacation', bricksWeek: 3, isMe: false },
    ],
    donations: [{ userId: 'u1', name: 'Мадина', bricks: 7 }, { userId: 'u2', name: 'Тимур', bricks: 3 }],
    feed: [
      { userId: null, name: 'Основатель', kind: 'gold', amount: 12000, text: 'взнос в фонд «Студия»', at: '2026-12-04T08:00:00Z' },
      { userId: 'u1', name: 'Мадина', kind: 'brick', amount: 1, text: 'отчёт клиенту в срок', at: '2026-12-04T09:00:00Z' },
    ],
    war: [{ townId: 'smm', name: 'WeBrand · СММ', color: '#2DD4BF', planPct: 62, stars: 1, nextText: 'до ★★ ещё 13%' }],
    warTotal: 1,
    warMax: 3,
  }
}

/** Открыть блок «Подробнее» (лента клана, вклад недели, битва месяца). */
async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await act(async () => { await user.click(await screen.findByRole('button', { name: /^Подробнее/ })) })
}

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/game/city']}>
      <GameCityPage />
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('GameCityPage', () => {
  beforeEach(() => {
    mocks.city.mockReset()
    mocks.upgrade.mockReset()
    mocks.settings.mockReset()
  })

  it('рисует клан и дома; лента и битва месяца — в «Подробнее»', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    expect(await screen.findByText('Клан WeBrand')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Главный город' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Ваш дом, смм-специалист/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Тимур, разработчик\. в отпуске/ })).toBeInTheDocument()
    // вкладки игры (на телефоне): сотруднику — «Мой город» и «Главный город»
    expect(screen.getByRole('link', { name: 'Мой город' })).toHaveAttribute('href', '/game/me')
    expect(screen.getByRole('link', { name: 'Главный город' })).toHaveAttribute('aria-current', 'page')
    // второстепенное закрыто
    expect(screen.queryByRole('heading', { name: 'Битва месяца' })).not.toBeInTheDocument()
    await openMore(user)
    expect(screen.getByText('отчёт клиенту в срок', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Битва месяца' })).toBeInTheDocument()
  })

  it('пустая лента клана не показывается вовсе', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue({ ...city('employee'), feed: [] })
    renderPage()
    await screen.findByText('Клан WeBrand')
    await openMore(user)
    expect(screen.getByRole('heading', { name: 'Битва месяца' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Лента клана' })).not.toBeInTheDocument()
  })

  it('сотруднику — без сумм золота: только проценты', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    await screen.findByText('Клан WeBrand')
    await openMore(user)
    expect(screen.queryByText(/12\s000\s*с\./)).not.toBeInTheDocument()
    expect(screen.queryByText(/30\s000\s*с\./)).not.toBeInTheDocument()
    expect(screen.getByText('+ золото в фонд')).toBeInTheDocument()
    expect(screen.queryByText('Выберите счёт фонда')).not.toBeInTheDocument()
  })

  it('сотруднику «Улучшить» недоступно даже при готовности', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee', { ready: true }))
    renderPage()
    await act(async () => { await user.click(await screen.findByRole('button', { name: 'Что нужно и все уровни' })) })
    const up = await screen.findByRole('button', { name: /Улучшить до ур\. 3/, hidden: true }, { timeout: 3000 })
    expect(up).toBeDisabled()
    expect(screen.queryByText(/18\s000\s*с\./)).not.toBeInTheDocument()
  })

  it('основатель видит суммы и улучшает, когда всё собрано', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('ceo', { ready: true }))
    mocks.upgrade.mockResolvedValue(city('ceo', { level: 3, name: 'Стены', nextLevel: 4, nextName: 'Башни', ready: false }))
    renderPage()
    await screen.findByText('Клан WeBrand')
    await openMore(user)
    expect(screen.getAllByText(/\+12\s000\s*с\./).length).toBeGreaterThan(0)
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Что нужно и все уровни' })) })
    const up = await screen.findByRole('button', { name: /Улучшить до ур\. 3/, hidden: true }, { timeout: 3000 })
    expect(up).toBeEnabled()
    await act(async () => { await user.click(up) })
    expect(mocks.upgrade).toHaveBeenCalledTimes(1)
  })

  it('основателю без фонда — подсказка выбрать счёт', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('ceo', { configured: false, fund: null }))
    mocks.settings.mockResolvedValue(city('ceo'))
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Выберите счёт фонда' })).toBeInTheDocument()
    const account = await screen.findByLabelText(/Счёт фонда/, {}, { timeout: 3000 })
    await act(async () => { await user.type(account, 'Фонд «Студия»') })
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Сохранить фонд' })) })
    expect(mocks.settings).toHaveBeenCalledWith({ accountId: 'Фонд «Студия»' })
  })

  it('ошибка загрузки — понятное сообщение', async () => {
    mocks.city.mockRejectedValue(new Error('net'))
    renderPage()
    expect(await screen.findByText('Не удалось загрузить игру')).toBeInTheDocument()
  })
})
