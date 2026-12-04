import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CityView } from '@/types/game'

// «Игра» · главный город (04.12.2026, вид по макету MainCity — design/city/CityDesignView):
// рендер, только имена без должностей, суммы золота только основателю, «Улучшить» — только
// основателю и только когда всё собрано. Лента клана — справа от карты (пустой нет вовсе),
// вклад недели и битва месяца — в свёрнутом «Подробнее». Вывеска Цитадели и ресурсы открывают
// окно Цитадели; Цитадель на карте — окошко над ней с «Подробнее». Формат «Список» — на месте карты.
// v3 (05.12.2026): денег нет ни у кого (золото — штуки), счёта фонда в игре нет; офис — кто на смене
// сидит там с пузырём «чем занят», клик — окно человека; опрос /game/city/activity дополняет город.
// Окно Цитадели грузится лениво (lazy) — его ждём через findBy….
// В jsdom нет matchMedia — вид рисуется как на компьютере.
const mocks = vi.hoisted(() => ({
  city: vi.fn(), upgrade: vi.fn(), settings: vi.fn(), activity: vi.fn(),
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

vi.mock('./design/city/cityActivity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./design/city/cityActivity')>()),
  fetchCityActivity: mocks.activity,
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
      { key: 'gold', name: 'Золото', what: 'результаты бизнесов', value: 12, need: 30, pct: 40, rateText: null },
      { key: 'bricks', name: 'Кирпичи', what: 'задачи в срок', value: 420, need: 600, pct: 70, rateText: '+40 в неделю' },
      { key: 'crystals', name: 'Кристаллы', what: 'выигранные сделки', value: 6, need: 8, pct: 75, rateText: null },
    ],
    citadel: {
      title: 'Своя студия', level: 2, name: 'Фундамент', nextLevel: 3, nextName: 'Стены',
      req: [
        { key: 'gold', name: 'Золото', have: 12, need: 30, pct: 40, days: 60, etaText: 'через 2 мес.' },
        { key: 'bricks', name: 'Кирпичи', have: 420, need: 600, pct: 70, days: 30, etaText: 'через 4 нед.' },
      ],
      ready: false, bottleneck: 'Золото', etaText: 'Цитадель ур. 3 — через 2 мес.', task: null, unlocks: 'третий строитель',
      fund: null,
      levels: [
        { level: 1, name: 'Котлован', need: { gold: 0, bricks: 0, crystals: 0 }, task: null, unlocks: '', done: true, current: false },
        { level: 2, name: 'Фундамент', need: { gold: 10, bricks: 300, crystals: 4 }, task: null, unlocks: 'вывеска', done: true, current: true },
        { level: 3, name: 'Стены', need: { gold: 30, bricks: 600, crystals: 8 }, task: null, unlocks: 'третий строитель', done: false, current: false },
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
      { userId: null, name: 'Namo', kind: 'gold', amount: 2, text: 'этап «Платящие клиенты» — план месяца', at: '2026-12-04T08:00:00Z' },
      { userId: 'u1', name: 'Мадина', kind: 'brick', amount: 1, text: 'отчёт клиенту в срок', at: '2026-12-04T09:00:00Z' },
    ],
    war: [{ townId: 'smm', name: 'WeBrand · СММ', color: '#2DD4BF', planPct: 62, stars: 1, nextText: 'до ★★ ещё 13%' }],
    warTotal: 1,
    warMax: 3,
  }
}

/** Активность «работает»: монтаж для Namo, задача видна себе и основателю. */
const WORK = {
  state: 'work' as const, place: 'office' as const, kind: 'edit' as const, kindLabel: 'Монтаж', townId: 'namo', townName: 'Namo',
  color: '#FB7185', text: 'Монтаж · Namo', source: 'task' as const, since: '2026-12-04T09:05:00Z',
  task: { id: 't1', title: 'Монтаж рилса про коллекцию', projectName: 'Namo' } as { id: string; title: string; projectName: string | null } | null,
}

/** Открыть свёрнутый блок «Подробнее» (<details>: вклад недели, битва месяца). */
async function openMore() {
  const summary = (await screen.findByText('Подробнее', { selector: 'summary span' })).closest('summary')!
  const details = summary.closest('details')!
  await act(async () => {
    fireEvent.click(summary)
    // jsdom без поведения <summary> — открыть атрибутом (браузер так же присылает событие toggle)
    if (!details.open) details.open = true
  })
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Вклад недели' })).toBeInTheDocument())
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
    mocks.activity.mockReset()
    mocks.activity.mockRejectedValue(new Error('нет опроса'))
    // формат «Город / Список» и вид карты запоминаются — каждый тест с чистого листа
    try { localStorage.clear() } catch { /* нет localStorage */ }
  })

  it('рисует клан, карту и дома — только имена; лента справа, битва месяца — в «Подробнее»', async () => {
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    expect(await screen.findByText('Клан WeBrand')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Главный город' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /^Карта главного города/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Ваш дом: на работе\. Вклад недели: 7 кирпичей/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Тимур: в отпуске\. Вклад недели: 3 кирпича/ })).toBeInTheDocument()
    // без должностей (владелец 04.12.2026)
    expect(screen.queryByRole('button', { name: /специалист|разработчик/i })).not.toBeInTheDocument()
    // вкладки игры (на телефоне): сотруднику — «Мой город» и «Главный город»
    expect(screen.getByRole('link', { name: 'Мой город' })).toHaveAttribute('href', '/game/me')
    expect(screen.getByRole('link', { name: 'Главный город' })).toHaveAttribute('aria-current', 'page')
    // лента клана — справа от карты, сразу
    expect(screen.getByRole('heading', { name: 'Лента клана' })).toBeInTheDocument()
    expect(screen.getByText('отчёт клиенту в срок', { exact: false })).toBeInTheDocument()
    // второстепенное закрыто
    expect(screen.queryByRole('heading', { name: 'Битва месяца' })).not.toBeInTheDocument()
    await openMore()
    expect(screen.getByRole('heading', { name: 'Битва месяца' })).toBeInTheDocument()
  })

  it('пустая лента клана не показывается вовсе', async () => {
    mocks.city.mockResolvedValue({ ...city('employee'), feed: [] })
    renderPage()
    await screen.findByText('Клан WeBrand')
    expect(screen.queryByRole('heading', { name: 'Лента клана' })).not.toBeInTheDocument()
    await openMore()
    expect(screen.getByRole('heading', { name: 'Битва месяца' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Лента клана' })).not.toBeInTheDocument()
  })

  it('денег нет ни у кого: золото — штуки, без «с.» и без счёта фонда', async () => {
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    await screen.findByText('Клан WeBrand')
    expect(screen.getByRole('button', { name: /^Золото: 12, из 30/ })).toBeInTheDocument()
    expect(screen.getByText('+2 золота')).toBeInTheDocument()
    await openMore()
    expect(document.body.textContent).not.toMatch(/\d[\s\u00a0]?с\./)
    expect(screen.queryByRole('button', { name: 'Счёт фонда' })).not.toBeInTheDocument()
  })

  it('сотруднику «Улучшить» недоступно даже при готовности (окно — с вывески Цитадели)', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee', { ready: true }))
    renderPage()
    // findBy — вне act: внутри act страница не перерисуется ответом сервера, пока колбэк не закончится.
    const sign = await screen.findByRole('button', { name: /Открыть окно Цитадели$/ })
    await act(async () => { await user.click(sign) })
    const up = await screen.findByRole('button', { name: /Улучшить до ур\. 3/, hidden: true }, { timeout: 3000 })
    expect(up).toBeDisabled()
    expect(screen.queryByText(/18\s000\s*с\./)).not.toBeInTheDocument()
  })

  it('основатель улучшает, когда всё собрано (окно — с ресурса); сумм нет и у него', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('ceo', { ready: true }))
    mocks.upgrade.mockResolvedValue(city('ceo', { level: 3, name: 'Стены', nextLevel: 4, nextName: 'Башни', ready: false }))
    renderPage()
    await screen.findByText('Клан WeBrand')
    expect(screen.getByRole('button', { name: /^Золото: 12, из 30/ })).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/\d[\s\u00a0]?с\./)
    expect(screen.queryByRole('button', { name: 'Счёт фонда' })).not.toBeInTheDocument()
    await act(async () => { await user.click(screen.getByRole('button', { name: /^Кирпичи:/ })) })
    const up = await screen.findByRole('button', { name: /Улучшить до ур\. 3/, hidden: true }, { timeout: 3000 })
    expect(up).toBeEnabled()
    await act(async () => { await user.click(up) })
    expect(mocks.upgrade).toHaveBeenCalledTimes(1)
  })

  it('Цитадель на карте — окошко над ней, «Подробнее» открывает окно Цитадели', async () => {
    // В jsdom у элементов нет размеров — окошко решило бы, что объект ушёл с экрана.
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      { x: 300, y: 300, left: 300, top: 300, right: 400, bottom: 400, width: 100, height: 100, toJSON: () => ({}) } as DOMRect,
    )
    try {
      const user = userEvent.setup()
      mocks.city.mockResolvedValue(city('employee'))
      renderPage()
      const citadel = await screen.findByRole('button', { name: /^Цитадель «Своя студия», уровень 2/ })
      await act(async () => { await user.click(citadel) })
      const pop = await screen.findByRole('dialog', { name: 'Цитадель «Своя студия»' })
      expect(pop).toHaveTextContent('Цитадель ур. 2 → 3')
      expect(pop).toHaveTextContent('Цитадель ур. 3 — через 2 мес.')
      await act(async () => { await user.click(screen.getByRole('button', { name: 'Подробнее' })) })
      expect(await screen.findByRole('button', { name: /Улучшить до ур\. 3/, hidden: true }, { timeout: 3000 })).toBeInTheDocument()
    } finally {
      rect.mockRestore()
    }
  })

  it('формат «Список» — люди строками на месте карты, полоса клана остаётся', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    await screen.findByText('Клан WeBrand')
    await act(async () => { await user.click(screen.getByRole('radio', { name: 'Список' })) })
    expect(screen.getByRole('list', { name: 'Люди клана' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: /^Карта главного города/ })).not.toBeInTheDocument()
    expect(screen.getByText('Клан WeBrand')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Золото: 12, из 30/ })).toBeInTheDocument()
  })

  it('офис: кто на смене — там, с пузырём «чем занят»; клик — окно с задачей и временем', async () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      { x: 300, y: 300, left: 300, top: 300, right: 400, bottom: 400, width: 100, height: 100, toJSON: () => ({}) } as DOMRect,
    )
    try {
      const user = userEvent.setup()
      const data = city('employee')
      data.houses[0] = { ...data.houses[0], activity: WORK }
      mocks.city.mockResolvedValue(data)
      renderPage()
      // человечек в офисе — кнопка с тем, чем занят
      const me = await screen.findByRole('button', { name: /^Вы: на смене\. Монтаж рилса про коллекцию/ })
      expect(screen.getAllByRole('button', { name: /^Офис: 1 на смене/ }).length).toBeGreaterThan(0)
      await act(async () => { await user.click(me) })
      const pop = await screen.findByRole('dialog', { name: 'Вы' })
      expect(pop).toHaveTextContent('В офисе')
      expect(pop).toHaveTextContent('Монтаж рилса про коллекцию')
      expect(pop).toHaveTextContent('Namo')
      expect(screen.getByRole('link', { name: 'Открыть задачу' })).toHaveAttribute('href', '/tasks/t1')
      // сотруднику — без «Дать задачу» и «Похвалить»
      expect(screen.queryByRole('link', { name: 'Дать задачу' })).not.toBeInTheDocument()
    } finally {
      rect.mockRestore()
    }
  })

  it('основатель: в окне человека — «Дать задачу» и «Похвалить»; окно офиса — список на смене', async () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      { x: 300, y: 300, left: 300, top: 300, right: 400, bottom: 400, width: 100, height: 100, toJSON: () => ({}) } as DOMRect,
    )
    try {
      const user = userEvent.setup()
      const data = city('ceo')
      data.houses[0] = { ...data.houses[0], activity: WORK }
      mocks.city.mockResolvedValue(data)
      renderPage()
      const madina = await screen.findByRole('button', { name: /^Мадина: на смене\./ })
      // «Кто чем занят» — открыт сразу, без нажатий (п.8); панель скрывается кнопкой
      expect(screen.getByRole('heading', { name: 'Кто чем занят' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^Мадина — Монтаж рилса про коллекцию/ })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Скрыть панель «Офис и лента»' })).toBeInTheDocument()
      await act(async () => { await user.click(madina) })
      await screen.findByRole('dialog', { name: 'Мадина' })
      expect(screen.getByRole('link', { name: 'Дать задачу' })).toHaveAttribute('href', '/employees/week?issue=1&assignee=u1')
      expect(screen.getByRole('button', { name: 'Похвалить' })).toBeInTheDocument()
      await act(async () => { await user.click(screen.getAllByRole('button', { name: /^Офис: 1 на смене/ })[0]) })
      const office = await screen.findByRole('dialog', { name: 'Офис' })
      expect(office).toHaveTextContent('Мадина')
      expect(office).toHaveTextContent('Монтаж рилса про коллекцию')
    } finally {
      rect.mockRestore()
    }
  })

  it('опрос активности: пришёл на смену — в офисе, без названия чужой задачи', async () => {
    mocks.city.mockResolvedValue(city('employee'))
    mocks.activity.mockResolvedValue({
      at: '2026-12-04T09:10:00Z',
      people: [{ userId: 'u2', presence: 'working', activity: { ...WORK, task: null, since: null } }],
    })
    renderPage()
    expect(await screen.findByRole('button', { name: /^Тимур: на смене\. Монтаж · Namo/ })).toBeInTheDocument()
    expect(screen.queryByText(/Монтаж рилса/)).not.toBeInTheDocument()
  })

  it('ошибка загрузки — понятное сообщение', async () => {
    mocks.city.mockRejectedValue(new Error('net'))
    renderPage()
    expect(await screen.findByText('Не удалось загрузить игру')).toBeInTheDocument()
  })
})
