import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// «Команда» (04.12.2026, вид по макету; v3 — 05.12.2026; v3.1): фильтры (и ?show= в адресе), зарплаты
// и сумм денег нет, лист человека: оснащение-переключатели, «Похвалить» / «1:1» / «Дать задачу»,
// «Магазин команды» («Вручить», вкладки наград и зданий, обмена монет на деньги нет),
// «Цели N» — лист одобрения целей, доступ.
const mocks = vi.hoisted(() => ({
  user: { id: 'f1', name: 'Владелец', role: 'founder', isActive: true } as any,
  team: vi.fn(), praise: vi.fn(), setPersonProps: vi.fn(), rewards: vi.fn(), approveClaim: vi.fn(),
  toApprove: [] as any[], approveGoal: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { team: mocks.team, praise: mocks.praise },
  gameKeysV3: { rewards: ['game', 'rewards'], props: ['game', 'props'] },
  gameApiV3: {
    setPersonProps: mocks.setPersonProps, rewards: mocks.rewards, approveClaim: mocks.approveClaim,
    rejectClaim: vi.fn(), saveRewardCatalog: vi.fn(), grantCoins: vi.fn(), savePropsCatalog: vi.fn(),
  },
}))

// «Мои цели» / «Цели на одобрение» (goals/*): без сети — пустой список.
vi.mock('@/services/game-goals.api', async (importOriginal) => {
  const m = await importOriginal<typeof import('@/services/game-goals.api')>()
  return {
    ...m,
    useGoals: () => ({ data: { mine: [], toApprove: mocks.toApprove }, isLoading: false, isError: false, isSuccess: true, refetch: vi.fn() }),
    goalsApi: { ...m.goalsApi, approve: mocks.approveGoal },
  }
})

import TeamTownsPage from './TeamTownsPage'

const look = { skin: '#F1C9A5', hair: '#4A2F23', hairStyle: 'long', shirt: '#FB7185', acc: 'phone' }

function person(over: Record<string, any>) {
  return {
    id: 'u0', name: 'Имя', role: 'smm_specialist', roleLabel: 'СММ-специалист', gender: 'f', look,
    xp: 400, level: { level: 3, from: 300, to: 600, into: 100, need: 300, pct: 33, title: 'Контент-мейкер', nextTitle: null, levelsToNextTitle: null },
    weekXp: 60, lastWeekXp: 40, streak: 5, bestStreak: 9,
    util: { ai: true, tg: true, shift: true, rest: true, weekHours: 38, offCount: 0, summary: 'всё подключено' },
    crm: {
      status: 'working', mood: 'ok', statusText: 'пришла в 08:55', startedLabel: '08:55', lateMin: null,
      lateMonth: 0, fined: 0, forgiven: 0, lateNotice: false, kpiPct: 90,
    },
    salary: null,
    coins: 42,
    props: [
      { id: 'internet', name: 'Интернет', icon: 'wifi', utility: 'light', has: true, source: 'founder', autoHas: null, note: null },
      { id: 'laptop', name: 'Ноутбук', icon: 'laptop', utility: null, has: null, source: 'none', autoHas: null, note: null },
    ],
    energy: { value: 80, level: 'high', reasons: [], advice: null },
    allocation: [{ townId: 'smm', name: 'WeBrand · СММ', color: '#2DD4BF', share: 100, tasks: 6 }],
    late: 0, doneWeek: 6, onTimePct: 95, houses: 2, trend: 'up',
    ...over,
  }
}

const view = {
  people: [
    person({ id: 'u1', name: 'Мадина' }),
    person({
      id: 'u2', name: 'Далер', gender: 'm', role: 'videographer', roleLabel: 'Видеограф', late: 2, trend: 'down', streak: 0,
      crm: {
        status: 'working', mood: 'late', statusText: 'пришёл в 09:20, опоздал на 20 мин', startedLabel: '09:20', lateMin: 20,
        lateMonth: 3, fined: 1, forgiven: 0, lateNotice: false, kpiPct: 72,
      },
      energy: { value: 18, level: 'low', reasons: ['7 задач на неделю при норме 5', 'работает в 3 бизнесах'], advice: 'передайте 2 задачи' },
      allocation: [
        { townId: 'smm', name: 'WeBrand · СММ', color: '#2DD4BF', share: 50, tasks: 4 },
        { townId: 'cast', name: 'Namo', color: '#FB7185', share: 30, tasks: 2 },
        { townId: 'sabt', name: 'Sabt', color: '#38BDF8', share: 20, tasks: 1 },
      ],
    }),
  ],
  energy: { avg: 49, low: ['u2'], high: ['u1'] },
  free: [],
  utilities: { noLight: [], noWater: [], noHeat: [], noGarden: [] },
  citadel: {
    title: 'Цитадель', level: 1, name: 'Котлован', nextLevel: 2, nextName: 'Фундамент', req: [], ready: false,
    bottleneck: null, etaText: 'через 3 недели', task: null, unlocks: null, fund: null, levels: [], configured: true,
  },
  propsCatalog: [
    { id: 'internet', name: 'Интернет', icon: 'wifi', utility: 'light', auto: null, roles: [], builtIn: true },
    { id: 'laptop', name: 'Ноутбук', icon: 'laptop', utility: null, auto: null, roles: [], builtIn: true },
  ],
  rewardClaims: [{
    id: 'c1', rewardId: 'lunch', rewardName: 'Обед с командой', icon: 'lunch', price: 60, userId: 'u2', userName: 'Далер',
    note: 'в пятницу', status: 'pending', createdAt: '2026-12-05T09:00:00Z', decidedAt: null, decidedByName: null, reason: null, when: null,
  }],
}

const renderPage = (url = '/game/team') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}>
      <TeamTownsPage />
    </MemoryRouter>
  </QueryClientProvider>,
)

const cards = () => screen.getByRole('list', { name: /Городки сотрудников/ })

describe('TeamTownsPage', () => {
  beforeEach(() => {
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true }
    mocks.team.mockReset().mockResolvedValue(view)
    mocks.toApprove = []
    mocks.approveGoal.mockReset().mockResolvedValue({})
    mocks.praise.mockReset().mockResolvedValue({ ok: true })
    mocks.setPersonProps.mockReset().mockResolvedValue([])
    mocks.approveClaim.mockReset().mockResolvedValue({ ...view.rewardClaims[0], status: 'approved', when: 'пт, 15 дек' })
    mocks.rewards.mockReset().mockResolvedValue({
      coins: { balance: 0, held: 0, earnedWeek: 0, recent: [], goal: null }, catalog: [], claims: [], toReview: view.rewardClaims,
    })
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('фильтр «Нужна помощь» оставляет только людей с просрочками', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(await within(await screen.findByRole('list', { name: /Городки сотрудников/ })).findByText('Мадина')).toBeInTheDocument()
    expect(within(cards()).getByText('Далер')).toBeInTheDocument()

    const filters = screen.getByRole('group', { name: 'Показать' })
    const help = within(filters).getByRole('button', { name: /Нужна помощь\s*1/ })
    await act(async () => { await user.click(help) })

    expect(help).toHaveAttribute('aria-pressed', 'true')
    expect(within(cards()).queryByText('Мадина')).not.toBeInTheDocument()
    expect(within(cards()).getByText('Далер')).toBeInTheDocument()
  })

  it('фильтр из адреса ?show=lowEnergy (ссылки «Бизнесов» и «Итогов недели»)', async () => {
    renderPage('/game/team?show=lowEnergy')
    const list = await screen.findByRole('list', { name: /Городки сотрудников/ })
    expect(within(list).getByText('Далер')).toBeInTheDocument()
    expect(within(list).queryByText('Мадина')).not.toBeInTheDocument()
    const filters = screen.getByRole('group', { name: 'Показать' })
    expect(within(filters).getByRole('button', { name: /Энергия на нуле\s*1/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('зарплаты и сумм денег нет — ни в карточке, ни в листе человека', async () => {
    const user = userEvent.setup()
    renderPage()
    const card = await screen.findByRole('listitem', { name: 'Мадина' })
    expect(within(card).queryByText('Оклад')).not.toBeInTheDocument()
    await act(async () => { await user.click(within(card).getByRole('button', { name: /^Открыть: Мадина/ })) })
    await screen.findByRole('dialog', { name: /Мадина: оснащение/ })
    expect(document.body.textContent).not.toMatch(/зарплат|\d\s?с\.|сомони/i)
  })

  it('лист человека: «Похвалить» отправляет текст через gameApi.praise; есть 1:1 и «Дать задачу»', async () => {
    const user = userEvent.setup()
    renderPage()
    const card = await screen.findByRole('listitem', { name: 'Мадина' })
    await act(async () => { await user.click(within(card).getByRole('button', { name: /^Открыть: Мадина/ })) })

    const sheet = await screen.findByRole('dialog', { name: /Мадина: оснащение/ })
    expect(within(sheet).getByRole('link', { name: /Встреча 1:1 с сотрудником Мадина/ })).toHaveAttribute('href', '/ceo?tab=week')
    expect(within(sheet).getByRole('link', { name: /Дать задачу: Мадина/ })).toHaveAttribute('href', expect.stringContaining('/employees/week?issue=1&assignee='))

    await act(async () => { await user.click(within(sheet).getByRole('button', { name: 'Похвалить: Мадина' })) })
    const dialog = await screen.findByRole('dialog', { name: /Похвалить: Мадина/ })
    await act(async () => { await user.type(within(dialog).getByLabelText('За что хвалите'), 'Все рилсы раньше срока') })
    await act(async () => { await user.click(within(dialog).getByRole('button', { name: /Отправить звезду/ })) })
    expect(mocks.praise).toHaveBeenCalledWith('u1', 'Все рилсы раньше срока')
  })

  it('оснащение: переключатель «Интернет» снимает отметку — PUT /game/people/:id/props', async () => {
    const user = userEvent.setup()
    renderPage()
    const card = await screen.findByRole('listitem', { name: 'Мадина' })
    await act(async () => { await user.click(within(card).getByRole('button', { name: /^Открыть: Мадина/ })) })
    const sheet = await screen.findByRole('dialog', { name: /Мадина: оснащение/ })
    const net = within(sheet).getByRole('switch', { name: 'Интернет: есть' })
    expect(net).toHaveAttribute('aria-checked', 'true')
    expect(within(sheet).getByRole('switch', { name: 'Ноутбук: не отмечено' })).toHaveAttribute('aria-checked', 'false')
    await act(async () => { await user.click(net) })
    expect(mocks.setPersonProps).toHaveBeenCalledWith('u1', { items: [{ id: 'internet', has: false }] })
  })

  it('«Магазин команды»: заявка ждёт — «Вручить» с датой; вкладки «Награды» и «Здания», обмена на деньги нет', async () => {
    const user = userEvent.setup()
    renderPage()
    const btn = await screen.findByRole('button', { name: 'Магазин команды: 1 ждут решения' })
    await act(async () => { await user.click(btn) })
    const sheet = await screen.findByRole('dialog', { name: 'Магазин команды' })
    const seg = within(sheet).getByRole('group', { name: 'Раздел' })
    expect(within(seg).getByRole('button', { name: 'Награды' })).toBeInTheDocument()
    expect(within(seg).getByRole('button', { name: 'Здания' })).toBeInTheDocument()
    expect(sheet.textContent).not.toMatch(/курс|обмен|сомони|\d\s?с\./i)
    const give = await within(sheet).findByRole('button', { name: 'Вручить: Далер — Обед с командой' })
    await act(async () => { await user.click(give) })
    await act(async () => { await user.type(within(sheet).getByLabelText('Когда вручите: Далер'), 'пт, 15 дек') })
    await act(async () => { await user.click(within(sheet).getByRole('button', { name: 'Вручить' })) })
    expect(mocks.approveClaim).toHaveBeenCalledWith('c1', { when: 'пт, 15 дек' })
  })

  it('«Цели 1» в шапке: лист одобрения, «Одобрить» — goalsApi.approve; под видом списка целей нет', async () => {
    mocks.toApprove = [{
      id: 'g1', userId: 'u1', userName: 'Мадина Каримова', title: 'Читать 20 минут', kind: 'personal', targetDays: 21,
      status: 'pending', checkins: 0, checkedToday: false, streak: 0, stage: 0, createdAt: '2026-12-04T09:00:00Z', approvedAt: null, reason: null,
    }]
    const user = userEvent.setup()
    renderPage()
    const btn = await screen.findByRole('button', { name: 'Цели: 1 ждут одобрения' })
    expect(screen.queryByRole('button', { name: /^Одобрить цель/ })).not.toBeInTheDocument()
    await act(async () => { await user.click(btn) })
    const sheet = await screen.findByRole('dialog', { name: 'Цели команды' })
    await act(async () => { await user.click(within(sheet).getByRole('button', { name: 'Одобрить цель: Мадина, Читать 20 минут' })) })
    expect(mocks.approveGoal).toHaveBeenCalledWith('g1')
  })

  it('энергия: батарейка, причины, совет и «Работает в 3 бизнесах»; фильтр «Энергия на нуле»', async () => {
    const user = userEvent.setup()
    renderPage()
    const card = await screen.findByRole('listitem', { name: 'Далер' })
    expect(within(card).getByRole('img', { name: 'Энергия 18%' })).toBeInTheDocument()
    expect(within(card).getAllByText(/7 задач на неделю при норме 5/).length).toBeGreaterThan(0)
    expect(card.querySelector('[data-tip="Совет: передайте 2 задачи"]')).not.toBeNull()
    expect(within(card).getByText('Работает в 3 бизнесах')).toBeInTheDocument()

    const filters = screen.getByRole('group', { name: 'Показать' })
    const low = within(filters).getByRole('button', { name: /Энергия на нуле\s*1/ })
    // Имена — в подсказке, не на экране.
    expect(low).toHaveAttribute('data-tip', 'Далер')
    await act(async () => { await user.click(low) })
    expect(within(cards()).queryByText('Мадина')).not.toBeInTheDocument()
    expect(within(cards()).getByText('Далер')).toBeInTheDocument()
  })

  it('не основателю — «Доступно основателю», запроса нет', () => {
    mocks.user = { id: 'u5', role: 'smm_specialist', isActive: true }
    renderPage()
    expect(screen.getByText('Доступно основателю')).toBeInTheDocument()
    expect(mocks.team).not.toHaveBeenCalled()
  })
})
