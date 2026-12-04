import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FactRequest, MyGameView, MyProjectTown } from '@/types/game'

// «Игра» · мой город (04.12.2026): вид по макету (design/me). Рендер, квесты ведут на задачу
// в CRM, своя зарплата — только если сервер её прислал, сундук (мутация — у страницы),
// формат «Список», окно над домом и над персонажем (энергия с подсказкой), бизнес-стройки
// (заявка «сделали результат», цифра мэра) и «Заявки» мэра (05.12.2026).
// В jsdom нет matchMedia — рисуется вид для компьютера.
const mocks = vi.hoisted(() => ({
  me: vi.fn(), chest: vi.fn(), createRequest: vi.fn(), approve: vi.fn(), reject: vi.fn(), setFact: vi.fn(),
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
    projects: [],
    requests: { mine: [], toReview: [] },
    ...over,
  }
}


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
    for (const m of [mocks.me, mocks.chest, mocks.createRequest, mocks.approve, mocks.reject, mocks.setFact]) m.mockReset()
    try { localStorage.clear() } catch { /* нет хранилища */ }
  })
  afterEach(() => {
    rect?.mockRestore()
    rect = null
  })

  it('рисует уровень, дом-проект, квесты и Цитадель в процентах', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    expect(await screen.findByText('Контент-мейкер, ур. 7')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Мой город' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Проект «Кофейня «Сахар»»: 12 из 20/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Цитадель — наша общая цель: построена на 48%/ })).toBeInTheDocument()
    // «Сделано» (в «Главном ходе» и в квестах) ведёт на задачу в CRM, а не закрывает её из игры.
    const links = screen.getAllByRole('link', { name: /Сделано: открыть задачу «Отчёт клиенту за ноябрь»/ })
    expect(links.length).toBeGreaterThan(0)
    for (const l of links) expect(l).toHaveAttribute('href', '/tasks/t1')
    expect(screen.getAllByText('сделано 1 из 2').length).toBeGreaterThan(0)
    // Полный экран — у обёртки сцены.
    expect(screen.getByRole('button', { name: 'На весь экран' })).toBeInTheDocument()
  })

  it('без зарплаты (null) блока «Моя зарплата» нет', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    await screen.findByText('Контент-мейкер, ур. 7')
    expect(screen.queryByRole('heading', { name: /Моя зарплата/ })).not.toBeInTheDocument()
    expect(screen.queryByText('видите только вы')).not.toBeInTheDocument()
  })

  it('своя зарплата — с пометкой «видите только вы» и кнопкой «Скрыть»', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({}, { salary: { ym: '2026-12', salary: 5000, bonus: 700, fine: 100, advance: 2000, paid: 2000, toPay: 3600 } }))
    renderPage()
    const card = (await screen.findByRole('heading', { name: 'Моя зарплата за декабрь' })).closest('section') as HTMLElement
    expect(within(card).getByText('видите только вы')).toBeInTheDocument()
    expect(within(card).getByText(/3\s600\s*с\./)).toBeInTheDocument()
    await act(async () => { await user.click(within(card).getByRole('button', { name: 'Скрыть' })) })
    expect(within(card).queryByText(/3\s600\s*с\./)).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Показать' })).toHaveAttribute('aria-pressed', 'true')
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
    await screen.findByText('Контент-мейкер, ур. 7')
    await act(async () => { await user.click(screen.getByRole('radio', { name: 'Список' })) })
    expect(screen.getByRole('list', { name: 'Мои проекты и сделки' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Проект «Кофейня «Сахар»»: 12 из 20/ })).not.toBeInTheDocument()
    // Квесты и сундук остаются на месте.
    expect(screen.getAllByText('сделано 1 из 2').length).toBeGreaterThan(0)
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

  it('энергия — в окне над персонажем, причины мягко, с подсказкой', async () => {
    mocks.me.mockResolvedValue(view())
    renderPage()
    const npc = await screen.findByRole('button', { name: /^Мадина\. Сейчас: Отчёт клиенту за ноябрь/ })
    rect = giveObjectsSize()
    act(() => { fireEvent.click(npc) })
    const dlg = await screen.findByRole('dialog', { name: 'Мадина: смена, энергия и главный ход' })
    // Подсказка — не текстом на экране, а при наведении (title) и для экранного диктора (aria-label).
    const reason = within(dlg).getByText('9 задач на неделю при норме 5')
    expect(reason).toHaveAttribute('title', expect.stringMatching(/попросите руководителя сдвинуть сроки/))
    expect(within(dlg).queryByText(/Энергия — не оценка/)).not.toBeInTheDocument()
    expect(within(dlg).getByRole('link', { name: /Сделано: открыть задачу «Отчёт клиенту за ноябрь»/ })).toHaveAttribute('href', '/tasks/t1')
    expect(energyTip('52 ч за неделю')).toMatch(/отдохните/)
    expect(energyTip('что-то другое')).toBe('')
  })

  it('бизнес-стройки: пустой участок, «N из M», заявка «сделали результат» уходит мэру', async () => {
    const user = userEvent.setup()
    mocks.me.mockResolvedValue(view({ projects: [namo()], requests: { mine: [request({ userId: 'u1', userName: 'Мадина', status: 'rejected', reason: 'нет ссылки' })], toReview: [] } }))
    mocks.createRequest.mockResolvedValue(request({ userId: 'u1' }))
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Бизнес-стройки' })).toBeInTheDocument()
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
    mocks.approve.mockResolvedValue(request({ status: 'approved' }))
    mocks.setFact.mockResolvedValue({ ok: true })
    renderPage()
    const inbox = await screen.findByRole('button', { name: 'Заявки: 1 ждут решения' })
    rect = giveObjectsSize()
    act(() => { fireEvent.click(inbox) })
    const list = await screen.findByRole('dialog', { name: 'Заявки' })
    expect(within(list).getByText('Алишер')).toBeInTheDocument()
    expect(within(list).getByText('+5 анкет')).toBeInTheDocument()
    await act(async () => { await user.click(within(list).getByRole('button', { name: /^Подтвердить: Алишер/ })) })
    expect(mocks.approve).toHaveBeenCalledWith('r1')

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
    expect(await screen.findByText('Новичок, ур. 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Мой дом, уровень 1/ })).toBeInTheDocument()
    expect(screen.queryByText('Место для украшения')).not.toBeInTheDocument()
    expect(screen.queryByText(/Сундук/)).not.toBeInTheDocument()
    expect(screen.getByText('Квестов нет')).toHaveAttribute('title', expect.stringMatching(/ни просрочек/))
    // Нет бизнес-строек — нет и зоны.
    expect(screen.queryByRole('heading', { name: 'Бизнес-стройки' })).not.toBeInTheDocument()
  })

  it('ошибка загрузки — понятное сообщение', async () => {
    mocks.me.mockRejectedValue(new Error('net'))
    renderPage()
    expect(await screen.findByText('Не удалось загрузить игру')).toBeInTheDocument()
  })
})
