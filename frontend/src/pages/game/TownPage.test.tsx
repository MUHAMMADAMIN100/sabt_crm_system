import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NpcLook, TownMemberView, WorldView } from '@/types/game'

// «Город бизнеса» (04.12.2026): обычный просмотр — новый вид (design/town), нажатие на здание или
// человека — окно над ним; «Дать задачу» → окно «Закрепить» создаёт задачу через POST /game/assign.
// «Изменить карту» — прежняя карта с инструментами; «сделано» у зданий с цифрой из CRM не правится руками.
// v3 (05.12.2026): «Схема» — редактор (этап = дом в городе, связь = дорога, один черновик и один PUT);
// не основателю — город бизнеса его команды (GET /game/towns/:id), мэру — живая правка схемы.
// Ревью v3: быстрая цифра — POST /game/fact; 409 при сохранении — «Обновить» кладёт черновик на свежую карту.
// v3.1: несохранённые правки — «Сохранить (N)» в actions сцены (не полосой над картой); стадия → шаг пути
// стартапа (startupStep: у Namo «Разработка» — это «MVP», не «Идея»).
const mocks = vi.hoisted(() => ({
  user: { id: 'f1', name: 'Владелец', role: 'founder', isActive: true } as any,
  world: vi.fn(), saveWorld: vi.fn(), assign: vi.fn(), city: vi.fn(),
  me: vi.fn(), member: vi.fn(), addStage: vi.fn(), setFact: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { world: mocks.world, saveWorld: mocks.saveWorld, assign: mocks.assign, city: mocks.city, me: mocks.me, setFact: mocks.setFact },
  gameApiV3: {},
  gameTownKeys: { member: (id: string) => ['game', 'world', 'town', id] },
  gameTownApi: { member: mocks.member, addStage: mocks.addStage },
}))
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }) }))

import toast from 'react-hot-toast'
import type { ReactElement } from 'react'
import TownPage from './TownPage'
import { assignBody } from './town/AssignDialog'
import { STARTUP_PATH, startupStep } from './town/townLib'
import { useTownDraft } from './town/draftStore'

/** Кнопка сохранения черновика в actions сцены: «Сохранить (N)». */
const SAVE = /^Сохранить( \(\d+\))?$/

const look: NpcLook = { skin: '#E0AC83', hair: '#2F3A4A', hairStyle: 'short', shirt: '#2DD4BF', acc: 'camera' }

const world: WorldView = {
  portfolio: [{
    townId: 'smm', name: 'WeBrand · СММ', brand: 'WeBrand', kind: 'agency',
    momentum: { dir: 'up', text: '12 задач против 8 на прошлой неделе', doneWeek: 12, doneLastWeek: 8, daysIdle: 0 },
    attention: { share: 40, target: 50, points: 8, daysSince: 1, text: 'в норме: 40% при цели 50%' },
    team: [{ userId: 'u2', name: 'Тимур', share: 100, energy: 64 }], energyAvg: 64,
    milestone: '8 новых договоров к концу декабря',
  }],
  moves: [],
  investedShare: 20,
  team: [
    { id: 'u1', name: 'Мадина', role: 'smm_specialist', roleLabel: 'СММ-специалист', gender: 'f', look, presence: 'working', statusText: 'пришла в 09:05 — вовремя' },
    { id: 'u2', name: 'Тимур', role: 'developer', roleLabel: 'Разработчик', gender: 'm', look, presence: 'break', statusText: null },
  ],
  startupPath: ['Идея', 'Исследование', 'MVP', 'Пилоты', 'Первые клиенты', 'Рост'],
  requests: [],
  towns: [{
    id: 'smm', brand: 'WeBrand', name: 'WeBrand · СММ', kind: 'agency', stage: 'Бизнес',
    sub: 'Маркетинговое агентство', color: '#2DD4BF', goal: 'Цель декабря: 8 новых договоров',
    hall: { x: 70, y: 440 }, districts: [['Квартал продаж', 90, 28]],
    buildings: [
      { id: 'a', type: 'post', color: '#60A5FA', name: 'Заявки', unit: 'заявок', plan: 40, fact: 34, level: 3, x: 90, y: 70, source: { type: 'new_leads', direction: 'smm' } },
      { id: 'b', type: 'office', color: '#60A5FA', name: 'Договоры', unit: 'договоров', plan: 8, fact: 6, level: 2, x: 330, y: 110, source: { type: 'manual' } },
      { id: 'i', type: 'bank', color: '#4ADE80', name: 'Оплатили', unit: 'клиентов', plan: 11, fact: 3, level: 2, x: 330, y: 460, source: { type: 'paid_clients', direction: 'smm' } },
    ],
    roads: [['a', 'b'], ['b', 'i']],
    crm: { projectIds: [], directions: ['smm'] },
    attentionTarget: 50,
    team: [],
    mayorId: null,
    jobs: [
      { id: 't1', npc: 'u2', b: 'a', title: 'Ответить на заявки', amount: 4, unit: 'h', units: 6, late: false, deadline: null },
    ],
  }],
}

const renderPage = (path = '/game/town/smm') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/game/town/:id" element={<TownPage />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)

// Окно над объектом (GamePopover) закрывается, если объект «пропал с экрана» (нулевой размер, как
// всегда в jsdom) — в тестах у всех элементов есть место на экране.
const onScreen = { x: 200, y: 300, left: 200, top: 300, right: 240, bottom: 340, width: 40, height: 40, toJSON: () => ({}) } as DOMRect

type User = ReturnType<typeof userEvent.setup>
/** Нажать на объект и дождаться окна над ним. */
async function openPop(user: User, button: RegExp, dialog: string) {
  const el = await screen.findByRole('button', { name: button })
  await act(async () => { await user.click(el) })
  return screen.findByRole('dialog', { name: dialog })
}

describe('TownPage', () => {
  let restoreRect = () => {}
  beforeEach(() => {
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true }
    mocks.world.mockReset().mockResolvedValue(world)
    mocks.assign.mockReset().mockResolvedValue(world)
    mocks.saveWorld.mockReset().mockResolvedValue(world)
    mocks.city.mockReset().mockResolvedValue(null)
    mocks.setFact.mockReset().mockResolvedValue({ ok: true })
    vi.mocked(toast).mockClear()
    useTownDraft.setState({ draft: null, base: null, past: [], future: [] })
    try { localStorage.clear() } catch { /* нет хранилища — формат по умолчанию */ }
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(onScreen)
    restoreRect = () => rect.mockRestore()
  })
  afterEach(() => { restoreRect() })

  it('окно над зданием: «Дать задачу» → «Закрепить» отправляет задачу с человеком, временем и единицами плана', async () => {
    const user = userEvent.setup()
    renderPage()
    const pop = await openPop(user, /^Почта «Заявки»/, 'Здание «Заявки»')
    // кто закреплён и цифра из CRM (не правится руками)
    expect(within(pop).getByText('Тимур')).toBeInTheDocument()
    // пояснение теперь в подсказке (05.12: «меньше текста»), на экране — короткое «из CRM»
    expect(within(pop).getByText('из CRM')).toHaveAttribute('data-tip', expect.stringMatching(/цифру считает CRM/))
    await act(async () => { await user.click(within(pop).getByRole('button', { name: 'Дать задачу' })) })

    const dlg = await screen.findByRole('dialog', { name: 'Закрепить за «Заявки»' })
    await act(async () => { await user.click(within(dlg).getByRole('radio', { name: /^Мадина/ })) })
    const title = within(dlg).getByLabelText('Задача')
    await act(async () => {
      await user.clear(title)
      await user.type(title, 'Разобрать заявки из Instagram')
      await user.type(within(dlg).getByLabelText('Сколько времени'), '1,5')
    })
    // Каждое действие — в своём act: иначе клик «дней» ждёт конца act, а ввод следующего поля
    // перезаписывает черновик ещё со старой единицей (в браузере клик применяется сразу).
    await act(async () => { await user.click(within(dlg).getByRole('radio', { name: 'дней' })) })
    await act(async () => { await user.type(within(dlg).getByLabelText('Сколько это даст плана'), '5') })
    // живой прогноз: 34 + 6 (Тимур) уже закрывают план — здание улучшится
    expect(within(dlg).getByRole('status')).toHaveTextContent(/улучшится|можно улучшить/)
    await act(async () => { await user.click(within(dlg).getByRole('button', { name: 'Закрепить' })) })

    await waitFor(() => expect(mocks.assign).toHaveBeenCalledTimes(1))
    expect(mocks.assign).toHaveBeenCalledWith({
      townId: 'smm', buildingId: 'a', userId: 'u1', title: 'Разобрать заявки из Instagram',
      amount: 1.5, unit: 'd', units: 5,
    })
  })

  it('без человека или времени «Закрепить» ничего не отправляет', async () => {
    const user = userEvent.setup()
    renderPage()
    const pop = await openPop(user, /^Почта «Заявки»/, 'Здание «Заявки»')
    await act(async () => { await user.click(within(pop).getByRole('button', { name: 'Дать задачу' })) })
    const dlg = await screen.findByRole('dialog', { name: 'Закрепить за «Заявки»' })
    await act(async () => { await user.click(within(dlg).getByRole('button', { name: 'Закрепить' })) })
    expect(mocks.assign).not.toHaveBeenCalled()
    expect(within(dlg).getByRole('alert')).toHaveTextContent('Выберите сотрудника')
  })

  it('окно над человеком: имя, статус, задача и энергия; свободному — «Дать задачу» туда, где нет людей', async () => {
    const user = userEvent.setup()
    renderPage()
    const pop = await openPop(user, /^Тимур \(перерыв\)/, 'Тимур: Ответить на заявки')
    expect(within(pop).getByText('Тимур')).toBeInTheDocument()
    expect(within(pop).getByText(/Ответить на заявки/)).toBeInTheDocument()
    expect(within(pop).getByText(/энергия 64%/)).toBeInTheDocument()
    // только имя — без должности
    expect(within(pop).queryByText(/Разработчик/)).not.toBeInTheDocument()

    // Полосы людей под картой больше нет (v3.1: под картой ничего) — свободная ходит по дороге.
    const free = await openPop(user, /^Мадина — Свободна/, 'Мадина')
    expect(within(free).getByText('Задач нет — можно дать задачу')).toBeInTheDocument()
    await act(async () => { await user.click(within(free).getByRole('button', { name: 'Дать задачу в «Договоры»' })) })
    const dlg = await screen.findByRole('dialog', { name: 'Закрепить за «Договоры»' })
    expect(within(dlg).getByRole('radio', { name: /^Мадина/ })).toBeChecked()
  })

  it('«Изменить карту» — прежняя карта с инструментами; «Сделано» из CRM только для чтения; выручки в источниках нет; после «Сохранить» — снова новый вид', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('button', { name: /^Почта «Заявки»/ })
    expect(screen.queryByRole('toolbar', { name: 'Инструменты' })).not.toBeInTheDocument()

    await act(async () => { await user.click(screen.getByRole('button', { name: 'Изменить карту' })) })
    const tools = screen.getByRole('toolbar', { name: 'Инструменты' })
    for (const name of ['Выбрать', 'Построить', 'Дорога']) expect(within(tools).getByRole('button', { name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Готово' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Настройки бизнеса' })).toBeInTheDocument()

    const pop = await openPop(user, /^Банк «Оплатили»/, 'Здание «Оплатили»')
    await act(async () => { await user.click(within(within(pop).getByRole('group', { name: 'Правка здания' })).getByRole('button', { name: 'Настроить' })) })
    // редактор грузится по требованию (lazy) — ждём его
    let panel = await screen.findByRole('complementary', { name: 'Настройка здания' })
    const fact = within(panel).getByLabelText('Сделано')
    expect(fact).toHaveAttribute('readonly')
    expect(fact).toHaveValue('3')
    const src = within(panel).getByLabelText('Откуда цифра')
    expect(src).toHaveValue('paid_clients')
    // п.15: денег в игре нет — «Выручки» среди источников нет
    expect(within(src).queryByRole('option', { name: /Выручка/ })).not.toBeInTheDocument()
    expect(within(panel).getByText(/из CRM/)).toBeInTheDocument()

    // другое здание — настройка переключается на него
    await openPop(user, /^Офис «Договоры»/, 'Здание «Договоры»')
    panel = await screen.findByRole('complementary', { name: 'Настройка здания' })
    await waitFor(() => expect(within(panel).getByLabelText('Сделано')).not.toHaveAttribute('readonly'))

    await act(async () => { await user.click(within(panel).getByRole('button', { name: 'Сдвинуть вправо' })) })
    await act(async () => { await user.click(screen.getByRole('button', { name: SAVE })) })
    await waitFor(() => expect(mocks.saveWorld).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Инструменты' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Изменить карту' })).toBeInTheDocument()
  })

  it('«Схема» — редактор: «+ Этап» → дом на свободном участке и дорога в черновике, сразу в «Городе»; связь убирается; «Сохранить (N)» — один PUT', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('button', { name: /^Почта «Заявки»/ })
    await act(async () => { await user.click(screen.getAllByRole('radio', { name: 'Схема' })[0]) })
    const editBtn = await screen.findByRole('button', { name: 'Править' })
    await act(async () => { await user.click(editBtn) })
    const bar = screen.getByRole('toolbar', { name: 'Правка схемы' })

    await act(async () => { await user.click(within(bar).getByRole('button', { name: 'Этап' })) })
    const field = await screen.findByRole('textbox', { name: 'Название этапа' })
    await act(async () => { await user.clear(field) })
    await act(async () => { await user.type(field, 'Публикации{Enter}') })

    const t = useTownDraft.getState().draft!.find(x => x.id === 'smm')!
    expect(t.buildings).toHaveLength(4)
    const nb = t.buildings.find(b => b.name === 'Публикации')!
    // авто-место: ближайший к концу цепочки («Оплатили», 330×460) свободный участок сетки
    expect(nb).toMatchObject({ x: 330, y: 270, auto: true, source: { type: 'manual' } })
    expect(t.roads).toContainEqual(['i', nb.id])
    expect(within(bar).getByRole('button', { name: 'Сохранить (2)' })).toBeEnabled()

    // тот же черновик — новый дом сразу в «Городе»
    await act(async () => { await user.click(screen.getAllByRole('radio', { name: 'Город' })[0]) })
    expect(await screen.findByRole('button', { name: /^Офис «Публикации»/ })).toBeInTheDocument()

    // назад в «Схему»: убрать связь — в черновике нет дороги
    await act(async () => { await user.click(screen.getAllByRole('radio', { name: 'Схема' })[0]) })
    const dot = await screen.findByRole('button', { name: 'Связь «Оплатили» — «Публикации»' })
    await act(async () => { await user.click(dot) })
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Убрать связь' })) })
    expect(useTownDraft.getState().draft!.find(x => x.id === 'smm')!.roads).toEqual([['a', 'b'], ['b', 'i']])

    await act(async () => { await user.click(screen.getByRole('button', { name: 'Сохранить (1)' })) })
    await waitFor(() => expect(mocks.saveWorld).toHaveBeenCalledTimes(1))
    const sent = mocks.saveWorld.mock.calls[0][0].towns.find((x: { id: string }) => x.id === 'smm')
    expect(sent.buildings).toHaveLength(4)
    expect(sent.roads).toEqual([['a', 'b'], ['b', 'i']])
    await waitFor(() => expect(useTownDraft.getState().draft).toBeNull())
  })

  it('быстрая цифра у ручного здания — одна цифра (POST /game/fact), без PUT всей карты', async () => {
    const user = userEvent.setup()
    renderPage()
    const pop = await openPop(user, /^Офис «Договоры»/, 'Здание «Договоры»')
    const calls = mocks.world.mock.calls.length
    const field = within(pop).getByLabelText(/^Сделано: вписать число/)
    await act(async () => { await user.clear(field) })
    await act(async () => { await user.type(field, '7{Enter}') })
    await waitFor(() => expect(mocks.setFact).toHaveBeenCalledTimes(1))
    expect(mocks.setFact).toHaveBeenCalledWith({ townId: 'smm', buildingId: 'b', fact: 7 })
    expect(mocks.saveWorld).not.toHaveBeenCalled()
    // после ответа мир перечитывается с сервера
    await waitFor(() => expect(mocks.world.mock.calls.length).toBeGreaterThan(calls))
  })

  it('карту поменяли (409): «Обновить» кладёт черновик на свежую карту — этап мэра остаётся, правка основателя тоже, rev новый', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('button', { name: /^Почта «Заявки»/ })
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Изменить карту' })) })
    const pop = await openPop(user, /^Офис «Договоры»/, 'Здание «Договоры»')
    await act(async () => { await user.click(within(within(pop).getByRole('group', { name: 'Правка здания' })).getByRole('button', { name: 'Настроить' })) })
    const panel = await screen.findByRole('complementary', { name: 'Настройка здания' })
    await act(async () => { await user.click(within(panel).getByRole('button', { name: 'Сдвинуть вправо' })) })
    const movedX = useTownDraft.getState().draft!.find(t => t.id === 'smm')!.buildings.find(b => b.id === 'b')!.x
    expect(movedX).not.toBe(330)

    // пока шла правка, мэр добавил этап «m1» с дорогой от «Договоров»
    const t0 = world.towns[0]
    const m1 = { id: 'm1', type: 'office' as const, color: '#2DD4BF', name: 'Этап мэра', unit: 'шт.', plan: 2, fact: 0, level: 1, x: 570, y: 270, source: { type: 'manual' as const } }
    mocks.world.mockResolvedValue({ ...world, towns: [{ ...t0, buildings: [...t0.buildings, m1], roads: [...t0.roads, ['b', 'm1']], rev: 4 }] })
    mocks.saveWorld.mockRejectedValueOnce({ response: { status: 409, data: { message: 'Схему уже поменяли — обновите' } } })
    await act(async () => { await user.click(screen.getByRole('button', { name: SAVE })) })
    await waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ id: 'game-world-conflict' })))
    expect(useTownDraft.getState().draft).not.toBeNull()

    // кнопка «Обновить» в тосте
    const call = vi.mocked(toast).mock.calls.find(c => (c[1] as { id?: string } | undefined)?.id === 'game-world-conflict')!
    const body = render((call[0] as unknown as (t: { id: string }) => ReactElement)({ id: 'c' }))
    await act(async () => { await user.click(within(body.container).getByRole('button', { name: 'Обновить' })) })
    await waitFor(() => expect(useTownDraft.getState().draft!.find(t => t.id === 'smm')!.rev).toBe(4))
    const merged = useTownDraft.getState().draft!.find(t => t.id === 'smm')!
    expect(merged.buildings.map(b => b.id)).toContain('m1')
    expect(merged.buildings.find(b => b.id === 'b')!.x).toBe(movedX)
    expect(merged.roads).toContainEqual(['b', 'm1'])

    // повторное сохранение уходит со свежей rev
    await act(async () => { await user.click(screen.getByRole('button', { name: SAVE })) })
    await waitFor(() => expect(mocks.saveWorld).toHaveBeenCalledTimes(2))
    const sent = mocks.saveWorld.mock.calls[1][0].towns.find((x: { id: string }) => x.id === 'smm')
    expect(sent.rev).toBe(4)
    expect(sent.buildings.map((b: { id: string }) => b.id)).toContain('m1')
  })

  it('«Схема»: «Отменить шаг» и «Отменить всё» возвращают как было', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('button', { name: /^Почта «Заявки»/ })
    await act(async () => { await user.click(screen.getAllByRole('radio', { name: 'Схема' })[0]) })
    await act(async () => { await user.click(await screen.findByRole('button', { name: 'Править' })) })
    const bar = screen.getByRole('toolbar', { name: 'Правка схемы' })
    await act(async () => { await user.click(within(bar).getByRole('button', { name: 'Этап' })) })
    const field = await screen.findByRole('textbox', { name: 'Название этапа' })
    await act(async () => { await user.type(field, '{Escape}') })
    expect(useTownDraft.getState().draft!.find(x => x.id === 'smm')!.buildings).toHaveLength(4)

    await act(async () => { await user.click(within(bar).getByRole('button', { name: 'Отменить шаг' })) })
    expect(useTownDraft.getState().draft).toBeNull()
    await act(async () => { await user.click(within(bar).getByRole('button', { name: 'Вернуть шаг' })) })
    expect(useTownDraft.getState().draft!.find(x => x.id === 'smm')!.buildings).toHaveLength(4)
    await act(async () => { await user.click(within(bar).getByRole('button', { name: 'Отменить всё' })) })
    expect(useTownDraft.getState().draft).toBeNull()
    expect(mocks.saveWorld).not.toHaveBeenCalled()
  })

  it('не основателю — город его бизнеса (GET /game/towns/:id): «Идея» и «Изучил», мир основателя не грузится', async () => {
    mocks.user = { id: 'u2', name: 'Тимур', role: 'developer', isActive: true }
    mocks.me.mockReset().mockResolvedValue({ projects: [projectSmm(false)] })
    mocks.member.mockReset().mockResolvedValue(memberView('member'))
    renderPage()
    expect(await screen.findByRole('button', { name: 'Идея' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Изучил' })).toBeInTheDocument()
    expect(mocks.member).toHaveBeenCalledWith('smm')
    expect(mocks.world).not.toHaveBeenCalled()
    // правки схемы у участника нет
    await act(async () => { await userEvent.setup().click(screen.getAllByRole('radio', { name: 'Схема' })[0]) })
    await screen.findByRole('group', { name: /^Схема бизнеса/ })
    expect(screen.queryByRole('button', { name: 'Править' })).not.toBeInTheDocument()
  })

  it('мэр правит схему вживую: «+ Этап» сразу уходит на сервер с rev', async () => {
    const user = userEvent.setup()
    mocks.user = { id: 'u2', name: 'Тимур', role: 'pm_dev', isActive: true }
    const v = memberView('mayor')
    const z = { id: 'z', type: 'office', color: '#2DD4BF', name: 'Новый этап', unit: 'шт.', plan: 1, fact: 0, level: 1, x: 330, y: 270, source: { type: 'manual' }, auto: true }
    const after = { ...v.town, buildings: [...v.town.buildings, z], roads: [...v.town.roads, ['i', 'z']], rev: 4 }
    mocks.me.mockReset().mockResolvedValue({ projects: [projectSmm(true)] })
    // после правки сервер отдаёт уже новый город (страница перечитывает его)
    mocks.member.mockReset().mockResolvedValueOnce(v).mockResolvedValue({ ...v, town: after })
    mocks.addStage.mockReset().mockResolvedValue(after)
    renderPage()
    await screen.findByRole('button', { name: 'Идея' })
    await act(async () => { await user.click(screen.getAllByRole('radio', { name: 'Схема' })[0]) })
    await act(async () => { await user.click(await screen.findByRole('button', { name: 'Править' })) })
    const bar = screen.getByRole('toolbar', { name: 'Правка схемы' })
    // у мэра нет черновика: ни «Сохранить», ни «Отменить»
    expect(within(bar).queryByRole('button', { name: /^Сохранить/ })).not.toBeInTheDocument()
    await act(async () => { await user.click(within(bar).getByRole('button', { name: 'Этап' })) })
    await waitFor(() => expect(mocks.addStage).toHaveBeenCalledWith('smm', expect.objectContaining({ rev: 3, name: 'Новый этап', afterId: null })))
    expect(await screen.findByRole('textbox', { name: 'Название этапа' })).toBeInTheDocument()
  })
})

const projectSmm = (isMayor: boolean) => ({
  townId: 'smm', name: 'WeBrand · СММ', color: '#2DD4BF', stage: 'Бизнес', isMayor, mayorName: isMayor ? 'Тимур' : null, buildings: [],
})

function memberView(viewer: 'member' | 'mayor'): TownMemberView {
  const { jobs, attentionTarget: _a, crm: _c, ...town } = world.towns[0]
  return {
    viewer,
    canEdit: viewer === 'mayor',
    canDecide: viewer === 'mayor',
    town: { ...town, mayorId: viewer === 'mayor' ? 'u2' : null, rev: 3 },
    jobs,
    people: [{
      userId: 'u2', name: 'Тимур', gender: 'm', look, isMayor: viewer === 'mayor', presence: 'working',
      activity: { state: 'work', place: 'office', kind: null, kindLabel: 'Задача', townId: 'smm', townName: 'WeBrand · СММ', color: null, text: 'Задача · WeBrand СММ', source: 'task', since: null, task: null },
    }],
    momentum: world.portfolio[0].momentum,
    milestone: '8 новых договоров к концу декабря',
    requests: [],
    chronicle: [],
  }
}

describe('startupStep — стадия бизнеса на пути стартапа', () => {
  it('своё слово стадии → шаг пути; не на пути — ни один шаг', () => {
    expect(startupStep('Разработка', STARTUP_PATH)).toBe(2)
    expect(STARTUP_PATH[startupStep('Разработка', STARTUP_PATH)]).toBe('MVP')
    expect(startupStep('Запуск', STARTUP_PATH)).toBe(3)
    expect(startupStep('MVP', STARTUP_PATH)).toBe(2)
    expect(startupStep('пилоты', STARTUP_PATH)).toBe(3)
    expect(startupStep('Первые деньги', STARTUP_PATH)).toBe(4)
    expect(startupStep('Бизнес', STARTUP_PATH)).toBe(-1)
    expect(startupStep('', STARTUP_PATH)).toBe(-1)
    expect(startupStep('Идея', [])).toBe(-1)
  })
})

describe('assignBody', () => {
  it('собирает тело запроса и отсекает незаполненное', () => {
    const d = { townId: 'smm', buildingId: 'a', userId: 'u1', title: '  Съёмка  ', amount: '2', unit: 'h' as const, units: '' }
    expect(assignBody(d)).toEqual({ townId: 'smm', buildingId: 'a', userId: 'u1', title: 'Съёмка', amount: 2, unit: 'h', units: 0 })
    expect(assignBody({ ...d, userId: null })).toBeNull()
    expect(assignBody({ ...d, amount: '0' })).toBeNull()
    expect(assignBody({ ...d, title: ' ' })).toBeNull()
  })
})
