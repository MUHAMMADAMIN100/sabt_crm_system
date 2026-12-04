import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NpcLook, WorldView } from '@/types/game'

// «Город бизнеса» (04.12.2026): обычный просмотр — новый вид (design/town), нажатие на здание или
// человека — окно над ним; «Дать задачу» → окно «Закрепить» создаёт задачу через POST /game/assign.
// «Изменить карту» — прежняя карта с инструментами; «сделано» у зданий с цифрой из CRM не правится руками.
const mocks = vi.hoisted(() => ({
  user: { id: 'f1', name: 'Владелец', role: 'founder', isActive: true } as any,
  world: vi.fn(), saveWorld: vi.fn(), assign: vi.fn(), city: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/game.api', () => ({
  gameKeys: {
    all: ['game'], me: ['game', 'me'], city: ['game', 'city'], ceo: ['game', 'ceo'],
    team: ['game', 'team'], world: ['game', 'world'], rules: ['game', 'rules'],
  },
  gameApi: { world: mocks.world, saveWorld: mocks.saveWorld, assign: mocks.assign, city: mocks.city },
}))
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import TownPage from './TownPage'
import { assignBody } from './town/AssignDialog'
import { useTownDraft } from './town/draftStore'

const look: NpcLook = { skin: '#E0AC83', hair: '#2F3A4A', hairStyle: 'short', shirt: '#2DD4BF', acc: 'camera' }

const world: WorldView = {
  portfolio: [{
    townId: 'smm', name: 'WeBrand · СММ', brand: 'WeBrand', kind: 'agency',
    momentum: { dir: 'up', text: '12 задач против 8 на прошлой неделе', doneWeek: 12, doneLastWeek: 8, daysIdle: 0 },
    attention: { share: 40, target: 50, points: 8, daysSince: 1, text: 'в норме: 40% при цели 50%' },
    team: [{ userId: 'u2', name: 'Тимур', share: 100, energy: 64 }], energyAvg: 64,
    milestone: '8 новых договоров к концу декабря', money: { revenue: 120000, profit: 40000, ym: '2026-12' },
  }],
  moves: [],
  investedShare: 20,
  team: [
    { id: 'u1', name: 'Мадина', role: 'smm_specialist', roleLabel: 'СММ-специалист', gender: 'f', look, presence: 'working', statusText: 'пришла в 09:05 — вовремя' },
    { id: 'u2', name: 'Тимур', role: 'developer', roleLabel: 'Разработчик', gender: 'm', look, presence: 'break', statusText: null },
  ],
  startupPath: ['Идея', 'Исследование', 'MVP', 'Пилоты', 'Первые деньги', 'Рост'],
  requests: [],
  towns: [{
    id: 'smm', brand: 'WeBrand', name: 'WeBrand · СММ', kind: 'agency', stage: 'Бизнес',
    sub: 'Маркетинговое агентство', color: '#2DD4BF', goal: 'Цель декабря: 8 новых договоров',
    hall: { x: 70, y: 440 }, districts: [['Квартал продаж', 90, 28]],
    buildings: [
      { id: 'a', type: 'post', color: '#60A5FA', name: 'Заявки', unit: 'заявок', plan: 40, fact: 34, level: 3, x: 90, y: 70, source: { type: 'new_leads', direction: 'smm' } },
      { id: 'b', type: 'office', color: '#60A5FA', name: 'Договоры', unit: 'договоров', plan: 8, fact: 6, level: 2, x: 330, y: 110, source: { type: 'manual' } },
      { id: 'i', type: 'bank', color: '#4ADE80', name: 'Оплата', unit: 'с.', plan: 50000, fact: 12000, level: 2, x: 330, y: 460, source: { type: 'revenue', direction: 'smm' } },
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
    useTownDraft.setState({ draft: null })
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
    expect(within(pop).getByTitle(/считается из CRM/)).toBeInTheDocument()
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

    const free = await openPop(user, /^Мадина, на работе/, 'Мадина')
    expect(within(free).getByText('Задач нет — можно дать задачу')).toBeInTheDocument()
    await act(async () => { await user.click(within(free).getByRole('button', { name: 'Дать задачу в «Договоры»' })) })
    const dlg = await screen.findByRole('dialog', { name: 'Закрепить за «Договоры»' })
    expect(within(dlg).getByRole('radio', { name: /^Мадина/ })).toBeChecked()
  })

  it('«Изменить карту» — прежняя карта с инструментами; «Сделано» из выручки только для чтения; после «Сохранить» — снова новый вид', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('button', { name: /^Почта «Заявки»/ })
    expect(screen.queryByRole('toolbar', { name: 'Инструменты' })).not.toBeInTheDocument()

    await act(async () => { await user.click(screen.getByRole('button', { name: 'Изменить карту' })) })
    const tools = screen.getByRole('toolbar', { name: 'Инструменты' })
    for (const name of ['Выбрать', 'Построить', 'Дорога']) expect(within(tools).getByRole('button', { name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Готово' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Настройки бизнеса' })).toBeInTheDocument()

    const pop = await openPop(user, /^Банк «Оплата»/, 'Здание «Оплата»')
    await act(async () => { await user.click(within(within(pop).getByRole('group', { name: 'Правка здания' })).getByRole('button', { name: 'Настроить' })) })
    // редактор грузится по требованию (lazy) — ждём его
    let panel = await screen.findByRole('complementary', { name: 'Настройка здания' })
    const fact = within(panel).getByLabelText('Сделано')
    expect(fact).toHaveAttribute('readonly')
    expect(fact).toHaveValue('12000')
    expect(within(panel).getByLabelText('Откуда цифра')).toHaveValue('revenue')
    expect(within(panel).getByText(/из CRM/)).toBeInTheDocument()

    // другое здание — настройка переключается на него
    await openPop(user, /^Офис «Договоры»/, 'Здание «Договоры»')
    panel = await screen.findByRole('complementary', { name: 'Настройка здания' })
    await waitFor(() => expect(within(panel).getByLabelText('Сделано')).not.toHaveAttribute('readonly'))

    await act(async () => { await user.click(within(panel).getByRole('button', { name: 'Сдвинуть вправо' })) })
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Сохранить изменения' })) })
    await waitFor(() => expect(mocks.saveWorld).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Инструменты' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Изменить карту' })).toBeInTheDocument()
  })

  it('не основателю город не показывается', async () => {
    mocks.user = { id: 'e1', name: 'Мадина', role: 'smm_specialist', isActive: true }
    renderPage()
    expect(screen.getByRole('heading', { name: 'Город бизнеса — для основателя' })).toBeInTheDocument()
    expect(mocks.world).not.toHaveBeenCalled()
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
