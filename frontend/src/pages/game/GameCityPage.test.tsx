import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CityView } from '@/types/game'

// «Игра» · главный город v3.1 (05.12.2026, вид design/city/CityDesignView): карта на всё место,
// под картой ничего — чип «Своя студия» с монетами команды сверху, «Кто чем занят» — кнопкой снизу
// (лист с офисом и лентой). Только имена; денег нет ни у кого (ни «с.», ни фонда); одна валюта —
// монеты: у чипа Студии — только уровень и полоса (монеты команды — в подсказке), свои монеты и
// сундук дня сотрудника — в панели оболочки (GameBar). Дома разные: стадия по уровню, рядом дома
// развития и купленное. «Улучшить» — только основателю (сотруднику кнопки нет) и только когда всё
// собрано; уровни Студии основатель меняет в её листе. Чужим отпуск — «отдыхает». Офис — кто на смене, с пузырём «чем занят», клик — окно
// человека; опрос /game/city/activity дополняет город. Лист Студии грузится лениво — ждём findBy….
// В jsdom нет matchMedia — вид рисуется как на компьютере.
const mocks = vi.hoisted(() => ({
  city: vi.fn(), upgrade: vi.fn(), settings: vi.fn(), activity: vi.fn(), me: vi.fn(),
  user: { id: 'u1', name: 'Мадина', role: 'smm_specialist', isActive: true } as any,
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { city: mocks.city, upgradeCitadel: mocks.upgrade, saveSettings: mocks.settings, me: mocks.me },
}))

vi.mock('./design/city/cityActivity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./design/city/cityActivity')>()),
  fetchCityActivity: mocks.activity,
}))

import { GameShellContext } from '@/components/game/GameHud'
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
    // старые поля (fund, configured, gold/bricks/crystals) — пока их отдаёт старый сервер; форма v3.1 их убирает
    citadel: {
      title: 'Своя студия', level: 2, name: 'Фундамент', nextLevel: 3, nextName: 'Стены',
      req: [
        { key: 'gold', name: 'Золото', have: 12, need: 30, pct: 40, days: 60, etaText: 'через 2 мес.' },
        { key: 'bricks', name: 'Кирпичи', have: 420, need: 600, pct: 70, days: 30, etaText: 'через 4 нед.' },
      ],
      ready: false, bottleneck: 'Золото', etaText: 'Цитадель ур. 3 — через 2 мес.', task: null, unlocks: 'Квартал «Студия»',
      fund: null,
      levels: [
        { level: 1, name: 'Котлован', need: { coins: 0, gold: 0, bricks: 0, crystals: 0 }, task: null, unlocks: '', done: true, current: false },
        { level: 2, name: 'Фундамент', need: { coins: 600, gold: 10, bricks: 300, crystals: 4 }, task: null, unlocks: 'вывеска', done: true, current: true },
        { level: 3, name: 'Стены', need: { coins: 1500, gold: 30, bricks: 600, crystals: 8 }, task: null, unlocks: 'Квартал «Студия»', done: false, current: false },
      ],
      configured: true,
      ...over,
    } as unknown as CityView['citadel'],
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

/** Ждём карту (данные пришли). */
const findMap = () => screen.findByRole('group', { name: /^Карта главного города/ })

/** Открыть лист «Кто чем занят» (кнопка снизу поверх карты). */
async function openShift(user: ReturnType<typeof userEvent.setup>) {
  await act(async () => { await user.click(screen.getByRole('button', { name: /^(На смене: \d+|Никого на смене)\. Кто чем занят$/ })) })
  await screen.findByRole('heading', { name: 'Кто чем занят' })
}

const RECT = { x: 300, y: 300, left: 300, top: 300, right: 400, bottom: 400, width: 100, height: 100, toJSON: () => ({}) } as DOMRect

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
    mocks.me.mockReset()
    mocks.activity.mockRejectedValue(new Error('нет опроса'))
    // формат «Город / Список» и вид карты запоминаются — каждый тест с чистого листа
    try { localStorage.clear() } catch { /* нет localStorage */ }
  })

  it('карта на всё место: дома — только имена, где человек; под картой ничего, список — в листе', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    await findMap()
    expect(screen.getByRole('heading', { level: 1, name: 'Главный город' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Ваш дом: В офисе\. Подробнее/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Тимур: Отдыхает\. Подробнее/ })).toBeInTheDocument()
    // без должностей, без кирпичей и «коммуналки»
    expect(screen.queryByRole('button', { name: /специалист|разработчик|кирпич|коммунал/i })).not.toBeInTheDocument()
    // вне оболочки игры — вкладки: сотруднику «Мой город» и «Главный город»
    expect(screen.getByRole('link', { name: 'Мой город' })).toHaveAttribute('href', '/game/me')
    expect(screen.getByRole('link', { name: 'Главный город' })).toHaveAttribute('aria-current', 'page')
    // полосы клана, битвы месяца и ленты под картой нет
    expect(screen.queryByText('Клан WeBrand')).not.toBeInTheDocument()
    expect(screen.queryByText(/Битва месяца|Строители|Кристаллы/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Лента' })).not.toBeInTheDocument()
    // лента — в листе «Кто чем занят»: событие словами, без цифр ресурсов
    await openShift(user)
    expect(screen.getByRole('heading', { name: 'Лента' })).toBeInTheDocument()
    expect(screen.getByText('отчёт клиенту в срок', { exact: false })).toBeInTheDocument()
    expect(screen.queryByText(/\+2 золота|\+1 кирпич/)).not.toBeInTheDocument()
  })

  it('дома разные: уровень, дома развития и купленное — в подписи дома', async () => {
    const data = city('employee')
    data.houses[1] = { ...data.houses[1], level: 7, devHouses: { building: 1, built: 1 }, owned: [{ itemId: 'f', styleKey: 'fountain', kind: 'decor', name: 'Фонтан' }] } as unknown as typeof data.houses[1]
    mocks.city.mockResolvedValue(data)
    renderPage()
    await findMap()
    expect(screen.getByRole('button', { name: /^Тимур: Отдыхает\. Уровень 7 · развитие: 1 готово, 1 строится · куплено: 1\. Подробнее/ })).toBeInTheDocument()
  })

  it('одна валюта — монеты: чип Студии с монетами команды; денег нет ни у кого', async () => {
    const data = { ...city('employee', { coins: { have: 120, need: 300, pct: 40 } } as unknown as Partial<CityView['citadel']>), coins: { team: 340 } } as unknown as CityView
    mocks.city.mockResolvedValue(data)
    renderPage()
    await findMap()
    const chip = screen.getByRole('button', { name: /^Своя студия, уровень 2, к уровню 3 — 40%\. Монеты команды: 340\. Подробнее/ })
    // монеты команды на чипе не рисуются (читались как свои) — только в подсказке
    expect(chip).not.toHaveTextContent('340')
    expect(chip.getAttribute('data-tip')).toMatch(/У команды 340 монет/)
    expect(screen.getByRole('button', { name: /120 из 300 монет\. Открыть «Своя студия»$/ })).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/\d[\s ]?с\.|сомони|фонд/i)
    expect(screen.queryByRole('button', { name: 'Счёт фонда' })).not.toBeInTheDocument()
  })

  it('без монет от сервера — только проценты Студии, без падений', async () => {
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    await findMap()
    // (40 + 70) / 2 = 55 — среднее старых требований
    expect(screen.getByRole('button', { name: /^Своя студия, уровень 2, к уровню 3 — 55%\. Подробнее$/ })).toBeInTheDocument()
  })

  it('сотруднику кнопки «Улучшить» нет даже при готовности и уровни не меняются (лист — с чипа Студии)', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee', { ready: true }))
    renderPage()
    await findMap()
    await act(async () => { await user.click(screen.getByRole('button', { name: /^Своя студия, уровень 2, к уровню 3/ })) })
    expect(await screen.findByText('Все уровни', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Улучшить/, hidden: true })).not.toBeInTheDocument()
    expect(screen.queryByText('Улучшает основатель')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Изменить', hidden: true })).not.toBeInTheDocument()
  })

  it('основатель меняет уровни Студии: монеты уровня и задача → PUT /game/settings', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('ceo'))
    mocks.settings.mockResolvedValue(city('ceo'))
    renderPage()
    await findMap()
    await act(async () => { await user.click(screen.getByRole('button', { name: /Открыть «Своя студия»$/ })) })
    const edit = await screen.findByRole('button', { name: 'Изменить', hidden: true }, { timeout: 3000 })
    await act(async () => { await user.click(edit) })
    const coins3 = screen.getByRole('textbox', { name: 'Ур. 3: монет команды', hidden: true })
    expect(coins3).toHaveValue('1500')
    await act(async () => {
      await user.clear(coins3)
      await user.type(coins3, '2000')
      await user.type(screen.getByRole('textbox', { name: 'Ур. 3: ваша задача уровня', hidden: true }), 'Снять офис')
      await user.click(screen.getByRole('button', { name: 'Сохранить', hidden: true }))
    })
    expect(mocks.settings).toHaveBeenCalledTimes(1)
    const body = mocks.settings.mock.calls[0][0]
    expect(body.levels).toHaveLength(3)
    expect(body.levels[2]).toEqual({ level: 3, name: 'Стены', need: { coins: 2000 }, task: 'Снять офис', unlocks: 'Квартал «Студия»' })
    expect(body.levels[1].need).toEqual({ coins: 600 })
    expect(JSON.stringify(body)).not.toMatch(/gold|bricks|crystals/)
  })

  it('основатель улучшает, когда всё собрано (лист — с вывески на карте)', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('ceo', { ready: true }))
    mocks.upgrade.mockResolvedValue(city('ceo', { level: 3, name: 'Стены', nextLevel: 4, nextName: 'Башни', ready: false }))
    renderPage()
    await findMap()
    await act(async () => { await user.click(screen.getByRole('button', { name: /Открыть «Своя студия»$/ })) })
    const up = await screen.findByRole('button', { name: /Улучшить до ур\. 3/, hidden: true }, { timeout: 3000 })
    expect(up).toBeEnabled()
    await act(async () => { await user.click(up) })
    expect(mocks.upgrade).toHaveBeenCalledTimes(1)
  })

  it('Цитадель на карте — окошко над ней, «Подробнее» открывает лист Студии', async () => {
    // В jsdom у элементов нет размеров — окошко решило бы, что объект ушёл с экрана.
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(RECT)
    try {
      const user = userEvent.setup()
      mocks.city.mockResolvedValue(city('employee'))
      renderPage()
      await findMap()
      const citadel = screen.getByRole('button', { name: /^Своя студия, уровень 2 «Фундамент»/ })
      await act(async () => { await user.click(citadel) })
      const pop = await screen.findByRole('dialog', { name: 'Своя студия' })
      expect(pop).toHaveTextContent('Своя студия · ур. 2')
      expect(pop).toHaveTextContent('55%')
      await act(async () => { await user.click(screen.getByRole('button', { name: 'Подробнее' })) })
      expect(await screen.findByText('Все уровни', {}, { timeout: 3000 })).toBeInTheDocument()
    } finally {
      rect.mockRestore()
    }
  })

  it('формат «Список» — люди строками на месте карты', async () => {
    const user = userEvent.setup()
    mocks.city.mockResolvedValue(city('employee'))
    renderPage()
    await findMap()
    await act(async () => { await user.click(screen.getByRole('radio', { name: 'Список' })) })
    expect(screen.getByRole('list', { name: 'Люди' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: /^Карта главного города/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/кирпич/i)).not.toBeInTheDocument()
    // чужой отпуск — «отдыхает», без причины (как в окне человека)
    expect(screen.getByText('отдыхает')).toBeInTheDocument()
    expect(screen.queryByText(/в отпуске/)).not.toBeInTheDocument()
  })

  it('в оболочке игры сотруднику — свои монеты и сундук дня в панели (GameBar)', async () => {
    mocks.city.mockResolvedValue(city('employee'))
    mocks.me.mockResolvedValue({
      me: { coins: 57 }, coins: { balance: 57, held: 0, earnedWeek: 9, recent: [] },
      quests: [{ done: true }, { done: false }], chestAvailable: false, chestOpened: false,
    })
    const bar = document.createElement('div')
    document.body.appendChild(bar)
    try {
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/game/city']}>
            <GameShellContext.Provider value={{ barEl: bar, stageEl: null }}>
              <GameCityPage />
            </GameShellContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>,
      )
      expect(await screen.findByRole('img', { name: 'Ваши монеты: 57' })).toBeInTheDocument()
      expect(bar).toContainElement(screen.getByRole('img', { name: 'Ваши монеты: 57' }))
      expect(screen.getByRole('link', { name: /^Сундук дня: сделано 1 из 2/ })).toHaveAttribute('href', '/game/me')
    } finally {
      bar.remove()
    }
  })

  it('офис: кто на смене — там, с пузырём «чем занят»; клик — окно с задачей и сценой роли', async () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(RECT)
    try {
      const user = userEvent.setup()
      const data = city('employee')
      data.houses[0] = { ...data.houses[0], activity: WORK }
      mocks.city.mockResolvedValue(data)
      renderPage()
      const me = await screen.findByRole('button', { name: /^Вы: на смене\. Монтаж рилса про коллекцию/ })
      expect(screen.getAllByRole('button', { name: /^Офис: 1 на смене/ }).length).toBeGreaterThan(0)
      await act(async () => { await user.click(me) })
      const pop = await screen.findByRole('dialog', { name: 'Вы' })
      expect(pop).toHaveTextContent('В офисе')
      expect(pop).toHaveTextContent('Монтаж рилса про коллекцию')
      expect(pop).toHaveTextContent('Namo')
      expect(pop).not.toHaveTextContent(/кирпич|нет: /)
      expect(screen.getByRole('link', { name: 'Открыть задачу' })).toHaveAttribute('href', '/tasks/t1')
      // сотруднику — без «Дать задачу» и «Похвалить»
      expect(screen.queryByRole('link', { name: 'Дать задачу' })).not.toBeInTheDocument()
    } finally {
      rect.mockRestore()
    }
  })

  it('основатель: лист «Кто чем занят» → окно человека с «Дать задачу» и «Похвалить»; окно офиса', async () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(RECT)
    try {
      const user = userEvent.setup()
      const data = city('ceo')
      data.houses[0] = { ...data.houses[0], activity: WORK }
      mocks.city.mockResolvedValue(data)
      renderPage()
      await screen.findByRole('button', { name: /^Мадина: на смене\./ })
      expect(screen.getByRole('button', { name: /^На смене: 1\. Кто чем занят$/ })).toBeInTheDocument()
      await openShift(user)
      const row = screen.getByRole('button', { name: /^Мадина — Монтаж рилса про коллекцию/ })
      await act(async () => { await user.click(row) })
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
