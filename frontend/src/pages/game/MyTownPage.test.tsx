import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FactRequest, MyGameView, MyProjectTown } from '@/types/game'

// «Игра» · мой город (04.12.2026; v3 — 05.12.2026): вид по макету (design/me). Рендер, задачи дня
// ведут на задачу в CRM, зарплаты и сумм денег нет вовсе, сундук (мутация — у страницы), монеты
// и магазин наград, ремесло роли, формат «Список», окно над домом и над персонажем (энергия —
// словом, причины в подсказке), «Мои бизнесы» (результат, идея), «Заявки» мэра.
// В jsdom нет matchMedia — рисуется вид для компьютера.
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

// «Мои цели» / «Цели на одобрение» (goals/*): без сети — пустой список.
vi.mock('@/services/game-goals.api', async (importOriginal) => {
  const m = await importOriginal<typeof import('@/services/game-goals.api')>()
  return {
    ...m,
    useGoals: () => ({ data: { mine: [], toApprove: [] }, isLoading: false, isError: false, isSuccess: true, refetch: vi.fn() }),
  }
})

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
    projects: [],
    requests: { mine: [], toReview: [] },
    coins: {
      balance: 42, held: 0, earnedWeek: 5, recent: [],
      goal: { rewardId: 'lunch', name: 'Обед с командой', icon: 'lunch', price: 60, left: 18, pct: 70, chosen: false },
    },
    craft: {
      kind: 'smm', name: 'Лента', line: 'Каждый клиент — дом. Публикации по плану достраивают его к концу цикла.',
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

/** Экран загрузился: полоса показателей с уровнем на портрете. */
const ready = () => screen.findByRole('group', { name: 'Мои показатели' })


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

  it('рисует уровень, монеты, дом-проект, задачи дня и Цитадель в процентах', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    await ready()
    expect(screen.getByLabelText('Уровень 7')).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: 'Монеты: 42' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { level: 1, name: 'Мой город' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Проект «Кофейня «Сахар»»: 12 из 20/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Цитадель — наша общая цель: построена на 48%/ })).toBeInTheDocument()
    // «Открыть» (в «Главном ходе» и в «Сегодня») ведёт на задачу в CRM, а не закрывает её из игры.
    const links = screen.getAllByRole('link', { name: /Открыть: «Отчёт клиенту за ноябрь» в CRM/ })
    expect(links.length).toBeGreaterThan(0)
    for (const l of links) expect(l).toHaveAttribute('href', '/tasks/t1')
    // Сундук: «1 из 2»; опыт числом на экране не показывается — только в подсказке.
    expect(screen.getAllByText('1 из 2').length).toBeGreaterThan(0)
    expect(within(screen.getByRole('region', { name: 'Сегодня' })).queryByText(/опыта/)).not.toBeInTheDocument()
    // «Строители» сотруднику не показываются (п.14).
    expect(screen.queryByText(/Строители/)).not.toBeInTheDocument()
    // Полный экран — у обёртки сцены.
    expect(screen.getByRole('button', { name: 'На весь экран' })).toBeInTheDocument()
  })

  it('зарплаты нет, даже если сервер её прислал; сумм денег на экране нет', async () => {
    mocks.me.mockResolvedValue(view({}, { salary: { ym: '2026-12', salary: 5000, bonus: 700, fine: 100, advance: 2000, paid: 2000, toPay: 3600 } }))
    renderPage()
    await ready()
    expect(screen.queryByRole('heading', { name: /Моя зарплата/ })).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/зарплат|\d\s?с\.|сомони/i)
  })

  it('награды: ближайшая цель «ещё 18», магазин — «Хочу» и заявка', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view())
    mocks.claim.mockResolvedValue({ id: 'c1', rewardName: 'Уйти на 2 часа раньше' })
    renderPage()
    await ready()
    const goal = screen.getByRole('region', { name: 'Награды' })
    expect(within(goal).getByText('Обед с командой')).toBeInTheDocument()
    expect(within(goal).getByText(/ещё 18/)).toBeInTheDocument()
    await act(async () => { await user.click(within(goal).getByRole('button', { name: 'Все награды: открыть магазин' })) })
    const shop = await screen.findByRole('dialog', { name: 'Награды' })
    expect(await within(shop).findByRole('button', { name: /Хочу: Обед с командой — ещё 18 монет/ })).toBeDisabled()
    await act(async () => { await user.click(within(shop).getByRole('button', { name: 'Хочу: Уйти на 2 часа раньше' })) })
    await act(async () => { await user.click(within(shop).getByRole('button', { name: 'Отправить' })) })
    expect(mocks.claim).toHaveBeenCalledWith({ rewardId: 'early', note: undefined })
  })

  it('ремесло роли: «Лента» — работа этапами, сложность и шаг дня; правило в подсказке', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    await ready()
    const h = screen.getByRole('heading', { name: 'Лента' })
    expect(h).toHaveAttribute('data-tip', expect.stringMatching(/Каждый клиент — дом/))
    const craft = h.closest('section') as HTMLElement
    expect(within(craft).getByRole('link', { name: /Кофейня «Сахар»: декабрь: открыть в CRM/ })).toHaveAttribute('href', '/smm/projects/p1')
    expect(within(craft).getByRole('img', { name: 'Этап: Съёмка (2 из 3)' })).toBeInTheDocument()
    expect(within(craft).getByLabelText('Сложность ×2')).toBeInTheDocument()
    expect(within(craft).getByLabelText('сегодня есть шаг')).toBeInTheDocument()
  })

  it('сундук открывается, когда все квесты сделаны', async () => {
    const user = userEvent.setup()
    const done = view({ chestAvailable: true, quests: view().quests.map(q => ({ ...q, done: true })) })
    mocks.me.mockResolvedValue(done)
    mocks.chest.mockResolvedValue({ ...done, chestAvailable: false, chestOpened: true, decorations: ['fountain'] })
    renderPage()
    // findBy — вне act: внутри act страница не перерисуется ответом сервера, пока колбэк не закончится.
    const chest = await screen.findByRole('button', { name: 'Открыть сундук' })
    await act(async () => { await user.click(chest) })
    expect(mocks.chest).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Сундук открыт!')).toBeInTheDocument()
  })

  it('формат «Список» — дома строками вместо карты', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view())
    renderPage()
    await ready()
    await act(async () => { await user.click(screen.getByRole('radio', { name: 'Список' })) })
    expect(screen.getByRole('list', { name: 'Мои проекты и сделки' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Проект «Кофейня «Сахар»»: 12 из 20/ })).not.toBeInTheDocument()
    // Задачи дня и сундук остаются на месте.
    expect(screen.getAllByText('1 из 2').length).toBeGreaterThan(0)
  })

  it('дом на карте — окно над ним: части плана и «Открыть в CRM»', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    const house = await screen.findByRole('button', { name: /^Проект «Кофейня «Сахар»»: 12 из 20/ })
    rect = giveObjectsSize()
    act(() => { fireEvent.click(house) })
    const dlg = await screen.findByRole('dialog', { name: 'Проект «Кофейня «Сахар»»' })
    expect(within(dlg).getByText('Рилсы')).toBeInTheDocument()
    expect(within(dlg).getByRole('link', { name: 'Открыть в CRM' })).toHaveAttribute('href', '/smm/projects/p1')
  })

  it('энергия — в окне над персонажем одним словом, причины мягко — в подсказке', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    const npc = await screen.findByRole('button', { name: /^Мадина\. Сейчас: Отчёт клиенту за ноябрь/ })
    rect = giveObjectsSize()
    act(() => { fireEvent.click(npc) })
    const dlg = await screen.findByRole('dialog', { name: 'Мадина: смена, энергия и главный ход' })
    // Причины энергии — не текстом на экране (п.14), а в подсказке.
    expect(within(dlg).queryByText('9 задач на неделю при норме 5')).not.toBeInTheDocument()
    const energy = within(dlg).getByRole('region', { name: /Ваша энергия/ })
    expect(energy).toHaveAttribute('data-tip', expect.stringMatching(/попросите руководителя сдвинуть сроки/))
    expect(within(dlg).queryByText(/Энергия — не оценка/)).not.toBeInTheDocument()
    expect(within(dlg).getByRole('link', { name: /Открыть задачу «Отчёт клиенту за ноябрь» в CRM/ })).toHaveAttribute('href', '/tasks/t1')
    expect(energyTip('52 ч за неделю')).toMatch(/отдохните/)
    expect(energyTip('что-то другое')).toBe('')
  })

  it('мои бизнесы: пустой участок, «N из M», заявка «сделали результат» уходит мэру', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({ projects: [namo()], requests: { mine: [request({ userId: 'u1', userName: 'Мадина', status: 'rejected', reason: 'нет ссылки' })], toReview: [] } }))
    mocks.createRequest.mockResolvedValue(request({ userId: 'u1' }))
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Мои бизнесы' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Город Namo: что двигается' })).toHaveAttribute('href', '/game/town/namo')
    expect(screen.getByRole('button', { name: /^Сайт: 0 из 5 улучш\., пустой участок/ })).toBeInTheDocument()
    const base = screen.getByRole('button', { name: /^База лиц: 12 из 100 анкет, уровень/ })
    // У сотрудника значка «Заявки» нет — решает мэр.
    expect(screen.queryByRole('button', { name: /^Заявки/ })).not.toBeInTheDocument()
    rect = giveObjectsSize()
    act(() => { fireEvent.click(base) })
    const dlg = await screen.findByRole('dialog', { name: 'Namo: «База лиц»' })
    expect(within(dlg).getByText('отклонено')).toBeInTheDocument()
    // Сотрудник цифру не меняет: «−1 / +1» только у мэра.
    expect(within(dlg).queryByRole('button', { name: 'Плюс один' })).not.toBeInTheDocument()
    await act(async () => { await user.click(within(dlg).getByRole('button', { name: 'Сообщить о результате' })) })
    const amount = within(dlg).getByRole('textbox', { name: /Сколько сделали/ })
    await act(async () => { await user.clear(amount) })
    await act(async () => { await user.type(amount, '7') })
    await act(async () => { await user.type(within(dlg).getByRole('textbox', { name: /Заметка/ }), 'анкеты с кастинга') })
    await act(async () => { await user.click(within(dlg).getByRole('button', { name: 'Отправить' })) })
    expect(mocks.createRequest).toHaveBeenCalledWith({ townId: 'namo', buildingId: 'b1', delta: 7, note: 'анкеты с кастинга' })
  })

  it('идея по бизнесу: короткая заявка мэру (kind: idea)', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({ projects: [namo()] }))
    mocks.request.mockResolvedValue(request({ kind: 'idea', title: 'Кастинг в ТЦ', buildingId: '' }))
    renderPage()
    const idea = await screen.findByRole('button', { name: 'Идея для Namo' })
    await act(async () => { await user.click(idea) })
    const sheet = await screen.findByRole('dialog', { name: 'Идея · Namo' })
    await act(async () => { await user.type(within(sheet).getByRole('textbox', { name: 'Что предлагаете' }), 'Кастинг в ТЦ') })
    await act(async () => { await user.click(within(sheet).getByRole('button', { name: 'Отправить' })) })
    expect(mocks.request).toHaveBeenCalledWith(expect.objectContaining({ townId: 'namo', kind: 'idea', title: 'Кастинг в ТЦ' }))
  })

  it('дом-продукт: «Улучшение готово» без числа', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({ projects: [namo()] }))
    mocks.createRequest.mockResolvedValue(request({ buildingId: 'b2', delta: 1 }))
    renderPage()
    const site = await screen.findByRole('button', { name: /^Сайт: 0 из 5/ })
    rect = giveObjectsSize()
    act(() => { fireEvent.click(site) })
    const dlg = await screen.findByRole('dialog', { name: 'Namo: «Сайт»' })
    await act(async () => { await user.click(within(dlg).getByRole('button', { name: 'Сообщить о результате' })) })
    expect(within(dlg).getByText('Улучшение готово')).toBeInTheDocument()
    expect(within(dlg).queryByRole('textbox', { name: /Сколько сделали/ })).not.toBeInTheDocument()
    await act(async () => { await user.click(within(dlg).getByRole('button', { name: 'Отправить' })) })
    expect(mocks.createRequest).toHaveBeenCalledWith({ townId: 'namo', buildingId: 'b2', delta: 1, note: '' })
  })

  it('мэр: «Заявки N» — подтвердить; в окне здания своя цифра +1', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({ projects: [namo({ isMayor: true, mayorName: 'Мадина' })], requests: { mine: [], toReview: [request()] } }))
    mocks.approve3.mockResolvedValue(request({ status: 'approved' }))
    mocks.setFact.mockResolvedValue({ ok: true })
    renderPage()
    const inbox = await screen.findByRole('button', { name: 'Заявки: 1 ждут решения' })
    rect = giveObjectsSize()
    act(() => { fireEvent.click(inbox) })
    const list = await screen.findByRole('dialog', { name: 'Заявки' })
    expect(within(list).getByText('Алишер')).toBeInTheDocument()
    expect(within(list).getByText('+5 анкет')).toBeInTheDocument()
    await act(async () => { await user.click(within(list).getByRole('button', { name: /^Подтвердить: Алишер/ })) })
    expect(mocks.approve3).toHaveBeenCalledWith('r1')

    act(() => { fireEvent.click(screen.getByRole('button', { name: /^База лиц: 12 из 100/ })) })
    const dlg = await screen.findByRole('dialog', { name: 'Namo: «База лиц»' })
    expect(within(dlg).queryByRole('button', { name: 'Сообщить о результате' })).not.toBeInTheDocument()
    await act(async () => { await user.click(within(dlg).getByRole('button', { name: 'Плюс один' })) })
    expect(mocks.setFact).toHaveBeenCalledWith({ townId: 'namo', buildingId: 'b1', fact: 13 })
  })

  it('мэр отклоняет заявку с причиной', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({ projects: [namo({ isMayor: true })], requests: { mine: [], toReview: [request()] } }))
    mocks.reject.mockResolvedValue(request({ status: 'rejected' }))
    renderPage()
    const inbox = await screen.findByRole('button', { name: 'Заявки: 1 ждут решения' })
    rect = giveObjectsSize()
    act(() => { fireEvent.click(inbox) })
    const list = await screen.findByRole('dialog', { name: 'Заявки' })
    await act(async () => { await user.click(within(list).getByRole('button', { name: /^Отклонить: Алишер/ })) })
    await act(async () => { await user.type(within(list).getByRole('textbox', { name: /Причина отказа/ }), 'нет ссылки') })
    await act(async () => { await user.click(within(list).getByRole('button', { name: 'Отклонить' })) })
    expect(mocks.reject).toHaveBeenCalledWith('r1', 'нет ссылки')
  })

  it('сезон с нуля: уровень 1 — без украшений и без заглушек', async () => {
    mocks.me.mockResolvedValue(view({ quests: [], decorations: [], chestOpened: false }, {
      level: { level: 1, from: 0, to: 100, into: 0, need: 100, pct: 0, title: 'Новичок', nextTitle: 'Стажёр', levelsToNextTitle: 2 },
      streak: 0, bestStreak: 0,
    }))
    renderPage()
    await ready()
    expect(screen.getByLabelText('Уровень 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Мой дом, уровень 1/ })).toBeInTheDocument()
    expect(screen.queryByText('Место для украшения')).not.toBeInTheDocument()
    expect(screen.queryByText(/Сундук/)).not.toBeInTheDocument()
    expect(screen.getByText('Задач на сегодня нет')).toHaveAttribute('data-tip', expect.stringMatching(/ни просрочек/i))
    // Нет бизнесов — нет и зоны.
    expect(screen.queryByRole('heading', { name: 'Мои бизнесы' })).not.toBeInTheDocument()
  })

  it('ошибка загрузки — понятное сообщение', async () => {
    mocks.me.mockRejectedValue(new Error('net'))
    renderPage()
    expect(await screen.findByText('Не удалось загрузить игру')).toBeInTheDocument()
  })
})
