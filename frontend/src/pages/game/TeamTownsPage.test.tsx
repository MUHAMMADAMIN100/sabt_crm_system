import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// «Команда» (04.12.2026, вид по макету): фильтры (и ?show= в адресе), зарплата в «Подробнее»
// карточки, окно над человеком с «Похвалить» / «1:1» / «Дать задачу», доступ.
const mocks = vi.hoisted(() => ({
  user: { id: 'f1', name: 'Владелец', role: 'founder', isActive: true } as any,
  team: vi.fn(), praise: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { team: mocks.team, praise: mocks.praise },
}))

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
    salary: { ym: '2026-12', salary: 4000, bonus: 500, fine: 0, advance: 1000, paid: 1000, toPay: 3500 },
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
    mocks.praise.mockReset().mockResolvedValue({ ok: true })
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

  it('зарплата — в свёрнутом «Подробнее» карточки', async () => {
    renderPage()
    const card = await screen.findByRole('listitem', { name: 'Мадина' })
    const details = within(card).getByText('Оклад').closest('details')
    expect(details).not.toBeNull()
    expect(details).not.toHaveAttribute('open')
    expect(within(details!).getByText('Подробнее')).toBeInTheDocument()
    expect(within(details!).getByText('Аванс')).toBeInTheDocument()
    expect(within(details!).getByTitle(/Видите только вы и Мадина/)).toBeInTheDocument()
  })

  it('окно над человеком: «Похвалить» отправляет текст через gameApi.praise; есть 1:1 и «Дать задачу»', async () => {
    // jsdom не считает размеры — окно над объектом закрылось бы сразу («объект за краем экрана»).
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      { left: 100, top: 300, right: 180, bottom: 340, width: 80, height: 40, x: 100, y: 300, toJSON: () => ({}) } as DOMRect,
    )
    const user = userEvent.setup()
    renderPage()
    const card = await screen.findByRole('listitem', { name: 'Мадина' })
    await act(async () => { await user.click(within(card).getByRole('button', { name: /^Открыть: Мадина/ })) })

    const pop = await screen.findByRole('dialog', { name: 'Мадина' })
    expect(within(pop).getByRole('link', { name: /Встреча 1:1 с сотрудником Мадина/ })).toHaveAttribute('href', '/ceo?tab=week')
    expect(within(pop).getByRole('link', { name: /Дать задачу: Мадина/ })).toHaveAttribute('href', expect.stringContaining('/employees/week?issue=1&assignee='))

    await act(async () => { await user.click(within(pop).getByRole('button', { name: 'Похвалить: Мадина' })) })
    const dialog = await screen.findByRole('dialog', { name: /Похвалить: Мадина/ })
    await act(async () => { await user.type(within(dialog).getByLabelText('За что хвалите'), 'Все рилсы раньше срока') })
    await act(async () => { await user.click(within(dialog).getByRole('button', { name: /Отправить звезду/ })) })
    expect(mocks.praise).toHaveBeenCalledWith('u1', 'Все рилсы раньше срока')
  })

  it('энергия: батарейка, причины, совет и «Работает в 3 бизнесах»; фильтр «Энергия на нуле»', async () => {
    const user = userEvent.setup()
    renderPage()
    const card = await screen.findByRole('listitem', { name: 'Далер' })
    expect(within(card).getByRole('img', { name: 'Энергия 18%' })).toBeInTheDocument()
    expect(within(card).getAllByText(/7 задач на неделю при норме 5/).length).toBeGreaterThan(0)
    expect(within(card).getByTitle('Совет: передайте 2 задачи')).toBeInTheDocument()
    expect(within(card).getByText('Работает в 3 бизнесах')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Команда сейчас' })).toHaveTextContent(/на нуле\s*Далер/)

    const filters = screen.getByRole('group', { name: 'Показать' })
    await act(async () => { await user.click(within(filters).getByRole('button', { name: /Энергия на нуле\s*1/ })) })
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
