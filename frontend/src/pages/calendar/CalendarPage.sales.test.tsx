import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Решение владельца 25.12.2026 (макет «Станет: календарь»): у менеджера
// продаж по умолчанию неделя, нет фильтра «Личные / Для бизнеса» и съёмок,
// в шапке «Назначить встречу», клик по встрече — подробности с «Записать
// итог». У основателя календарь прежний.
const mocks = vi.hoisted(() => ({ user: null as any, get: vi.fn() }))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/lib/api', () => ({
  default: { get: mocks.get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
  tokenStore: { getAccess: () => null },
}))
vi.mock('@/components/tasks/TaskForm', () => ({ default: () => null }))
vi.mock('@/components/sales/ResultSheet', () => ({
  default: ({ lead, initialKind }: any) => (
    <div>Окно итога: {initialKind} · {lead.name} · этап {lead.status} · {lead.nextContactAt ? 'время встречи передано' : 'без времени'}</div>
  ),
}))
vi.mock('@/components/sales/LeadPickerModal', () => ({
  default: ({ title }: any) => <div>Выбор клиента: {title}</div>,
}))
vi.mock('@/components/sales/MeetingScheduleModal', () => ({ default: () => null }))

import CalendarPage, { isPastEvent } from './CalendarPage'

const SALES = { id: 'm2', name: 'Сабрина', role: 'sales_manager_smm', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }
const FOUNDER = { id: 'f1', name: 'Владелец', role: 'founder', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }

/** Сегодня в 15:00 — встреча; съёмка тоже сегодня. */
const at15 = () => { const d = new Date(); d.setHours(15, 0, 0, 0); return d.toISOString() }
const EVENTS = () => [
  {
    id: 'client-meeting-C1', clientId: 'C1', clientBase: 'webrand', type: 'client_meeting',
    title: 'Встреча: Клиника «Шифо+»', description: 'Показать пакет СММ', date: at15(), startDate: at15(),
    status: 'meeting', assigneeName: 'Сабрина', assigneeId: 'm2', createdById: 'm2', scope: 'personal',
  },
  { id: 'shoot-1', type: 'shoot', title: 'Съёмка: Ресторан «Пайкар»', date: at15(), scope: 'general' },
]
const CLIENT = { id: 'C1', name: 'Клиника «Шифо+»', status: 'meeting', contactPhone: '+992 90 123 45 67', address: 'ул. Рудаки 45', owner: { id: 'm2', name: 'Сабрина' } }

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/calendar']}><CalendarPage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  mocks.get.mockReset().mockImplementation(async (url: string) => {
    if (url === '/calendar/events') return { data: EVENTS() }
    if (url === '/clients/C1') return { data: CLIENT }
    return { data: [] }
  })
})

describe('Календарь менеджера продаж', () => {
  beforeEach(() => { mocks.user = SALES })

  it('по умолчанию неделя, нет фильтра «Тип», есть «Назначить встречу»', async () => {
    renderPage()
    expect(screen.getByRole('button', { name: 'Неделя' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Месяц' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: /Личные/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Для бизнеса/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Тип:')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Назначить встречу/ }))
    expect(await screen.findByText('Выбор клиента: С кем встреча?')).toBeInTheDocument()
  })

  it('съёмок нет, встреча дня видна; по нажатию — подробности и «Записать итог»', async () => {
    renderPage()
    const meeting = await screen.findByRole('button', { name: /Встреча: Клиника «Шифо\+»/ })
    expect(screen.queryByText('Съёмка: Ресторан «Пайкар»')).not.toBeInTheDocument()
    fireEvent.click(meeting)
    // На телефоне подробности — окном (на компьютере — панель «Выбрано» справа).
    const sheet = await screen.findByRole('dialog', { name: 'Встреча с клиентом' })
    expect(await within(sheet).findByText('ул. Рудаки 45')).toBeInTheDocument()
    expect(within(sheet).getByRole('link', { name: '+992 90 123 45 67' })).toHaveAttribute('href', 'tel:+992901234567')
    expect(within(sheet).getByText('Ведёт Сабрина')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Открыть карточку' })).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Записать итог' }))
    // Этап — лида (meeting), время встречи передано: окно не перепишет nextContactAt.
    expect(await screen.findByText('Окно итога: meeting · Клиника «Шифо+» · этап meeting · время встречи передано')).toBeInTheDocument()
  })

  it('клиент не открылся — понятная ошибка, «Записать итог» недоступна', async () => {
    mocks.get.mockImplementation(async (url: string) => {
      if (url === '/calendar/events') return { data: EVENTS() }
      if (url === '/clients/C1') throw new Error('403')
      return { data: [] }
    })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Встреча: Клиника «Шифо\+»/ }))
    const sheet = await screen.findByRole('dialog', { name: 'Встреча с клиентом' })
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Не удалось открыть клиента')
    expect(within(sheet).getByRole('button', { name: 'Записать итог' })).toBeDisabled()
  })

  it('легенда одной строкой — без «Личная» и «Для бизнеса»', async () => {
    renderPage()
    expect(screen.getByText('Встреча с клиентом')).toBeInTheDocument()
    expect(screen.getByText('Звонок клиенту')).toBeInTheDocument()
    expect(screen.queryByText('Легенда:')).not.toBeInTheDocument()
  })
})

describe('Календарь основателя — как раньше', () => {
  beforeEach(() => { mocks.user = FOUNDER })

  it('месяц по умолчанию, фильтр «Тип» на месте, «Назначить встречу» нет', async () => {
    renderPage()
    expect(screen.getByRole('button', { name: 'Месяц' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Личные/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Для бизнеса/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Назначить встречу/ })).not.toBeInTheDocument()
    expect(screen.getByText('Легенда:')).toBeInTheDocument()
  })
})

describe('isPastEvent', () => {
  const now = new Date(2026, 11, 25, 12, 0)
  it('событие со временем — прошло после своего часа', () => {
    expect(isPastEvent({ date: new Date(2026, 11, 25, 11, 0).toISOString() }, now)).toBe(true)
    expect(isPastEvent({ date: new Date(2026, 11, 25, 15, 0).toISOString() }, now)).toBe(false)
  })
  it('событие без времени — прошло только со следующего дня', () => {
    expect(isPastEvent({ date: new Date(2026, 11, 25, 0, 0).toISOString() }, now)).toBe(false)
    expect(isPastEvent({ date: new Date(2026, 11, 24, 0, 0).toISOString() }, now)).toBe(true)
  })
  it('сделанное и оплаченное бледным не считается', () => {
    const past = new Date(2026, 11, 20, 10, 0).toISOString()
    expect(isPastEvent({ date: past, status: 'done' }, now)).toBe(false)
    expect(isPastEvent({ date: past, payState: 'paid' }, now)).toBe(false)
  })
})
