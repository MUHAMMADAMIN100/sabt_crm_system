import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FactRequest, MyGameView, MyProjectTown } from '@/types/game'

// «Игра» · мой город v3.1 (05.12.2026): игра на весь экран. В шапке только монеты и сундук дня;
// задачи дня — только в листе «Сегодня»; человечек (RoleScene) — меню «Отметить цель», «Магазин»,
// «Сообщить о результате», «Задачи дня»; магазин — здания и неденежные награды в одном листе;
// денег, энергии, коммуналки нет. В jsdom нет matchMedia — рисуется вид для компьютера.
const mocks = vi.hoisted(() => ({
  me: vi.fn(), chest: vi.fn(), createRequest: vi.fn(), approve: vi.fn(), reject: vi.fn(), setFact: vi.fn(),
  request: vi.fn(), approve3: vi.fn(), rewards: vi.fn(), claim: vi.fn(),
  user: { id: 'u1', name: 'Мадина', role: 'smm_specialist', isActive: true } as any,
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))

vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: {
    me: mocks.me, openChest: mocks.chest, createRequest: mocks.createRequest,
    approveRequest: mocks.approve, rejectRequest: mocks.reject, setFact: mocks.setFact,
  },
  gameKeysV3: { rewards: ['game', 'rewards'], props: ['game', 'props'] },
  gameApiV3: {
    request: mocks.request, approveRequest: mocks.approve3, rewards: mocks.rewards, claimReward: mocks.claim,
    cancelClaim: vi.fn(), setRewardGoal: vi.fn(),
  },
}))

// «Мои цели» (goals/*): без сети — одна цель в работе (дом цели на карте).
vi.mock('@/services/game-goals.api', async (importOriginal) => {
  const m = await importOriginal<typeof import('@/services/game-goals.api')>()
  const g = {
    id: 'g1', userId: 'u1', userName: 'Мадина', title: 'Английский', kind: 'personal', targetDays: 21, status: 'active',
    checkins: 3, checkedToday: false, streak: 2, stage: 1, createdAt: '2026-12-01T09:00:00Z', approvedAt: null, reason: null,
  }
  return {
    ...m,
    useGoals: () => ({ data: { mine: [g], toApprove: [] }, isLoading: false, isError: false, isSuccess: true, refetch: vi.fn() }),
  }
})

// Магазин зданий (лист «Магазин»): без сети — куплена «Башня».
vi.mock('@/services/game-coins.api', async (importOriginal) => {
  const m = await importOriginal<typeof import('@/services/game-coins.api')>()
  const data = {
    buildings: [
      { id: 'b1', name: 'Башня', styleKey: 'tower', price: 100, kind: 'building' },
      { id: 'd1', name: 'Фонтан', styleKey: 'fountain', price: 30, kind: 'decor' },
    ],
    owned: ['b1'], balance: 42,
  }
  return { ...m, useShop: () => ({ data, isLoading: false, isError: false, isSuccess: true, refetch: vi.fn() }) }
})

import MyTownPage from './MyTownPage'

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
    projects: [],
    requests: { mine: [], toReview: [] },
    // купленное — из /game/me (покупки на сервере), не из каталога магазина
    owned: [{ itemId: 'b1', name: 'Башня', kind: 'building', styleKey: 'tower' }],
    coins: {
      balance: 42, held: 0, earnedWeek: 5, recent: [],
      goal: { rewardId: 'lunch', name: 'Обед с командой', icon: 'lunch', price: 60, left: 18, pct: 70, chosen: false },
    },
    craft: {
      kind: 'smm', name: 'Лента', line: 'Публикации клиента вышли в срок — монеты.',
      units: [{
        id: 'p1', title: 'Кофейня «Сахар»: декабрь', townId: 'smm', townName: 'WeBrand СММ', color: '#2DD4BF', weight: 2,
        stages: ['План', 'Съёмка', 'Публикации'], stage: 1, clean: null, deadline: null, late: false, movedToday: true, xpIfOnTime: 20, link: '/smm/projects/p1',
      }],
      month: { done: 3, clean: null, xp: 40 }, stepToday: true,
    },
    ...over,
  }
}

const reward = (over: Record<string, unknown>) => ({
  id: 'lunch', name: 'Обед с командой', icon: 'lunch', price: 60, note: '', active: true, stockMonth: null, minLevel: null,
  public: true, order: 0, canClaim: false, why: 'ещё 18 монет', ...over,
})

/** Экран загрузился: человечек на карте. */
const ready = () => screen.findByRole('button', { name: 'Мадина: действия' })


/** Бизнес-стройка Namo: «База лиц» (цифра) и «Сайт» (дом-продукт, пока пустой участок). */
function namo(over: Partial<MyProjectTown> = {}): MyProjectTown {
  return {
    townId: 'namo', name: 'Namo', color: '#A78BFA', stage: 'mvp', isMayor: false, mayorName: 'Самад',
    buildings: [
      { id: 'b1', type: 'archive', name: 'База лиц', unit: 'анкет', fact: 12, plan: 100, mode: 'count', source: 'manual' },
      { id: 'b2', type: 'studio', name: 'Сайт', unit: 'улучш.', fact: 0, plan: 5, mode: 'level', source: 'manual' },
    ],
    ...over,
  }
}

const request = (over: Partial<FactRequest> = {}): FactRequest => ({
  id: 'r1', townId: 'namo', townName: 'Namo', buildingId: 'b1', buildingName: 'База лиц', unit: 'анкет',
  userId: 'u2', userName: 'Алишер', delta: 5, note: 'залили из кастинга', status: 'pending',
  createdAt: '2026-12-05T09:00:00Z', decidedAt: null, decidedByName: null, reason: null, ...over,
})

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/game/me']}>
      <MyTownPage />
    </MemoryRouter>
  </QueryClientProvider>,
)

/**
 * Окно над объектом закрывается, если у объекта нулевой размер (в jsdom — всегда):
 * даём объектам размер и место на экране.
 */
function giveObjectsSize() {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 100, y: 300, left: 100, top: 300, right: 200, bottom: 400, width: 100, height: 100, toJSON: () => ({}),
  } as DOMRect)
}

describe('MyTownPage', () => {
  let rect: ReturnType<typeof giveObjectsSize> | null = null
  beforeEach(() => {
    for (const m of [mocks.me, mocks.chest, mocks.createRequest, mocks.approve, mocks.reject, mocks.setFact, mocks.request, mocks.approve3, mocks.claim]) m.mockReset()
    mocks.rewards.mockReset().mockResolvedValue({
      coins: view().coins, catalog: [reward({}), reward({ id: 'early', name: 'Уйти на 2 часа раньше', icon: 'clock', price: 30, canClaim: true, why: null, order: 1 })],
      claims: [], toReview: [],
    })
    try { localStorage.clear() } catch { /* нет хранилища */ }
  })
  afterEach(() => {
    rect?.mockRestore()
    rect = null
  })

  it('на весь экран: в шапке только монеты и сундук, дом-проект, свой дом, дом цели и купленное — на карте', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    await ready()
    expect(screen.getAllByRole('img', { name: 'Монеты: 42' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Сундук дня: сделано 1 из 2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Кофейня «Сахар»/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Мой дом, уровень 7' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Цель «Английский»: 3 из 21 дней/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Башня — куплено за монеты' })).toBeInTheDocument()
    // Ни заголовка CRM, ни полос под картой, ни задач дня на экране — они в «Сегодня».
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.queryByText('Отчёт клиенту за ноябрь')).toBeNull()
  })

  it('денег, энергии, коммуналки, опыта и битвы нет, даже если сервер их прислал', async () => {
    mocks.me.mockResolvedValue(view({}, { salary: { month: 'декабрь', total: 5000 } } as any))
    const { container } = renderPage()
    await ready()
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/с\.|сомони|зарплат|оклад|выручк|курс|обмен/i)
    expect(text).not.toMatch(/Энергия|Свет|Вода|Тепло|оснащ|опыт|кирпич|битв/i)
    expect(screen.queryByRole('img', { name: /Энергия/ })).toBeNull()
  })

  it('за что монеты — одной фразой по роли в подсказке', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    await ready()
    const coins = screen.getAllByRole('img', { name: 'Монеты: 42' })[0]
    expect(coins).toHaveAttribute('data-tip', expect.stringContaining('Публикации клиента вышли в срок'))
  })

  it('«Сегодня» — единственное место задач: «Открыть» ведёт на задачу в CRM', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view())
    renderPage()
    await ready()
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Сегодня: 1' })) })
    const sheet = await screen.findByRole('dialog', { name: 'Сегодня' })
    expect(within(sheet).getByText('Отчёт клиенту за ноябрь')).toBeInTheDocument()
    expect(within(sheet).getByRole('link', { name: 'Открыть: «Отчёт клиенту за ноябрь» в CRM' })).toHaveAttribute('href', '/tasks/t1')
    expect(within(sheet).queryByText(/шаг дня|опыт/)).toBeNull()
  })

  it('сундук: чип в шапке открывает «Сегодня», там «Открыть сундук»', async () => {
    const user = userEvent.setup()
    const done = view({ chestAvailable: true, quests: view().quests.map(q => ({ ...q, done: true })) })
    mocks.me.mockResolvedValue(done)
    mocks.chest.mockResolvedValue({ ...done, chestAvailable: false, chestOpened: true, decorations: ['fountain'] })
    renderPage()
    const chestBtn = await screen.findByRole('button', { name: 'Сундук дня готов — открыть' })
    await act(async () => { await user.click(chestBtn) })
    const sheet = await screen.findByRole('dialog', { name: 'Сегодня' })
    await act(async () => { await user.click(within(sheet).getByRole('button', { name: 'Открыть сундук' })) })
    expect(mocks.chest).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Сундук открыт!')).toBeInTheDocument()
  })

  it('человечек: меню «Отметить цель», «Магазин», «Задачи дня»; без бизнесов — без «Сообщить о результате»', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view())
    renderPage()
    const hero = await ready()
    await act(async () => { await user.click(hero) })
    const menu = screen.getByRole('group', { name: 'Действия' })
    expect(within(menu).getByRole('button', { name: /Отметить цель/ })).toBeInTheDocument()
    expect(within(menu).getByRole('button', { name: /Задачи дня/ })).toBeInTheDocument()
    expect(within(menu).queryByRole('button', { name: /Сообщить о результате/ })).toBeNull()
    await act(async () => { await user.click(within(menu).getByRole('button', { name: /Отметить цель/ })) })
    const sheet = await screen.findByRole('dialog', { name: 'Личное развитие' })
    expect(within(sheet).getByRole('button', { name: 'Сделал сегодня: Английский' })).toBeInTheDocument()
  })

  it('магазин: сверху «Награды / Здания», сразу награды; «Хочу» — заявка основателю; здания — второй вкладкой', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view())
    mocks.claim.mockResolvedValue({ id: 'c1', rewardName: 'Уйти на 2 часа раньше' })
    renderPage()
    await ready()
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Магазин' })) })
    const shop = await screen.findByRole('dialog', { name: 'Магазин' })
    expect(within(shop).getByRole('button', { name: 'Награды' })).toHaveAttribute('aria-pressed', 'true')
    expect(await within(shop).findByRole('button', { name: /Хочу: Обед с командой — ещё 18 монет/ })).toBeDisabled()
    await act(async () => { await user.click(within(shop).getByRole('button', { name: 'Хочу: Уйти на 2 часа раньше' })) })
    await act(async () => { await user.click(within(shop).getByRole('button', { name: 'Отправить' })) })
    expect(mocks.claim).toHaveBeenCalledWith({ rewardId: 'early', note: undefined })
    await act(async () => { await user.click(within(shop).getByRole('button', { name: 'Здания' })) })
    expect(within(shop).getByRole('heading', { name: 'Для города' })).toBeInTheDocument()
    expect(within(shop).getByLabelText('«Башня» уже есть')).toBeInTheDocument()
    expect(shop.textContent).not.toMatch(/сомони|с\.|курс|обмен/i)
  })

  it('дом на карте — окно над ним: полоса, состояние и «Открыть в CRM»', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    await ready()
    rect = giveObjectsSize()
    act(() => { fireEvent.click(screen.getByRole('button', { name: /Кофейня «Сахар»/ })) })
    const dlg = await screen.findByRole('dialog', { name: 'Проект «Кофейня «Сахар»»' })
    expect(within(dlg).getByText('по плану')).toBeInTheDocument()
    expect(within(dlg).getByRole('link', { name: 'Открыть в CRM' })).toHaveAttribute('href', '/smm/projects/p1')
  })

  it('сообщить о результате: бизнес → здание → заявка мэру', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({ projects: [namo()], requests: { mine: [], toReview: [] } }))
    mocks.createRequest.mockResolvedValue(request({ userId: 'u1' }))
    renderPage()
    const hero = await ready()
    await act(async () => { await user.click(hero) })
    await act(async () => { await user.click(screen.getByRole('button', { name: /Сообщить о результате/ })) })
    const sheet = await screen.findByRole('dialog', { name: 'Сообщить о результате' })
    // У сотрудника значка «Заявки» нет — решает мэр.
    expect(screen.queryByRole('button', { name: /^Заявки/ })).not.toBeInTheDocument()
    await act(async () => { await user.click(within(sheet).getByRole('button', { name: /База лиц/ })) })
    await act(async () => { await user.click(within(sheet).getByRole('button', { name: 'Сообщить о результате' })) })
    const amount = within(sheet).getByRole('textbox', { name: /Сколько сделали/ })
    await act(async () => { await user.clear(amount) })
    await act(async () => { await user.type(amount, '7') })
    await act(async () => { await user.click(within(sheet).getByRole('button', { name: 'Отправить' })) })
    expect(mocks.createRequest).toHaveBeenCalledWith(expect.objectContaining({ townId: 'namo', buildingId: 'b1', delta: 7 }))
  })

  it('мэру — «Заявки N» поверх карты', async () => {
    mocks.me.mockResolvedValue(view({ projects: [namo({ isMayor: true, mayorName: 'Мадина' })], requests: { mine: [], toReview: [request()] } }))
    renderPage()
    expect(await screen.findByRole('button', { name: 'Заявки: 1 ждут решения' })).toBeInTheDocument()
  })

  it('ошибка загрузки — понятное сообщение', async () => {
    mocks.me.mockRejectedValue(new Error('net'))
    renderPage()
    expect(await screen.findByText('Не удалось загрузить игру')).toBeInTheDocument()
  })
})
