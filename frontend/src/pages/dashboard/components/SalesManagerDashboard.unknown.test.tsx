import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SalesManagerDashboard from './SalesManagerDashboard'

// Решение владельца 25.12.2026: прошедшие дела по клиентам (старые базы) на
// «Сегодня» — не красное «Просрочено», а серое «Не определено» в конце ленты.
// Просроченная оплата клиента — долг, она остаётся в «Просрочено».
// Решение владельца 26.12.2026: менеджер с простым меню записывает звонок и
// встречу на «Сегодня» окном «Записать итог»; со второй ролью — по-старому.

const mocks = vi.hoisted(() => ({ agenda: vi.fn(), calendar: vi.fn(), user: null as null | { role: string; secondaryRole: string | null } }))

vi.mock('@/services/sales.api', () => ({ salesApi: { agenda: mocks.agenda } }))
vi.mock('@/services/api.service', () => ({
  projectsApi: { sendPaymentRequest: vi.fn() },
  smmPaymentsApi: { calendar: mocks.calendar },
}))
vi.mock('@/components/sales/LeadDrawer', () => ({ default: () => null }))
vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/components/sales/CallSheet', () => ({
  default: ({ lead }: any) => (lead ? <div data-testid="call-sheet">{lead.name}</div> : null),
}))
vi.mock('@/components/sales/ResultSheet', () => ({
  default: ({ lead, initialKind }: any) => <div data-testid="result-sheet">{initialKind}:{lead.name}</div>,
}))
vi.mock('@/components/sales/MeetingResultSheet', () => ({ default: () => null }))
vi.mock('@/components/sales/LeadCreateModal', () => ({ default: () => null }))
vi.mock('@/components/sales/LeadPickerModal', () => ({ default: () => null }))
vi.mock('@/components/sales/salesHooks', () => ({ useLeadUpdate: () => ({ mutate: vi.fn(), isPending: false }) }))
vi.mock('@/pages/profile/SalesPlanCard', () => ({ default: () => null }))
vi.mock('./SalesKpi', () => ({ default: () => null }))
vi.mock('./OwnTasks', () => ({
  useOwnTasks: () => ({ of: () => [], byDay: {}, toggle: vi.fn(), move: vi.fn() }),
  OwnDayTasks: () => null,
  OwnPopover: () => null,
  OwnMark: () => null,
  OwnBox: () => null,
  CellLines: () => null,
  CellPlus: () => null,
  PayDot: () => null,
  ownLines: () => [],
}))
vi.mock('./SalesPayCalendar', async importOriginal => ({
  ...((await importOriginal()) as Record<string, unknown>),
  default: () => null,
}))

const item = (over: Record<string, unknown>) => ({
  id: 'a1', kind: 'callback', at: '2026-08-14T12:00:00.000Z', leadId: 'L1', leadName: 'Green Light',
  status: 'new', onHold: false, note: null, phone: null, potential: null, ...over,
})

function renderToday() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><SalesManagerDashboard /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('«Сегодня»: прошедшие дела по клиентам — «Не определено»', () => {
  beforeEach(() => {
    mocks.agenda.mockReset()
    mocks.calendar.mockReset()
    mocks.user = null
  })

  it('прошедший перезвон — в серой группе «Не определено», без «Просрочено»', async () => {
    mocks.agenda.mockResolvedValue({ overdue: [item({})], today: [], tomorrow: [], attention: [] })
    mocks.calendar.mockResolvedValue({ today: '', from: '', to: '', clients: 0, items: [] })
    renderToday()

    const heading = await screen.findByRole('heading', { name: /Не определено · 1/ })
    expect(heading.className).not.toMatch(/red|rose/)
    expect(screen.queryByRole('heading', { name: /Просрочено/ })).toBeNull()
    expect(screen.getByText(/1 не определено/)).toBeInTheDocument()
    expect(screen.getByText('дел нет')).toBeInTheDocument()
    // Строка — без красного фона, с днём дела.
    const row = screen.getByText('Green Light').closest('li')!
    expect(row.className).not.toMatch(/red/)
    expect(within(row).getByText(/авг/)).toBeInTheDocument()
  })

  it('просроченная оплата остаётся в «Просрочено», дело по клиенту — в «Не определено» ниже', async () => {
    mocks.agenda.mockResolvedValue({ overdue: [item({})], today: [], tomorrow: [], attention: [] })
    mocks.calendar.mockResolvedValue({
      today: '', from: '', to: '', clients: 1,
      items: [{ key: 'p1', clientId: 'c1', name: 'Клиент А', projectId: null, direction: 'smm', date: '2026-08-01', ym: '2026-08', amount: 1000, partNo: 1, state: 'late', source: 'plan' }],
    })
    renderToday()

    const overdue = await screen.findByRole('heading', { name: /Просрочено · 1/ })
    const unknown = screen.getByRole('heading', { name: /Не определено · 1/ })
    expect(overdue.compareDocumentPosition(unknown) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(/· 1 просрочено/)).toBeInTheDocument()
  })

  it('менеджер с простым меню: звонок и встреча — «Записать итог» и одно окно', async () => {
    mocks.user = { role: 'sales_manager_dev', secondaryRole: null }
    mocks.agenda.mockResolvedValue({
      overdue: [item({}), item({ id: 'm1', kind: 'meeting', leadId: 'L2', leadName: 'Доктор', status: 'waiting' })],
      today: [], tomorrow: [], attention: [],
    })
    mocks.calendar.mockResolvedValue({ today: '', from: '', to: '', clients: 0, items: [] })
    renderToday()

    const callRow = (await screen.findByText('Green Light')).closest('li')!
    fireEvent.click(within(callRow).getByRole('button', { name: 'Записать итог' }))
    expect(await screen.findByTestId('result-sheet')).toHaveTextContent('call:Green Light')
    expect(screen.queryByTestId('call-sheet')).toBeNull()

    const meetRow = screen.getByText('Доктор').closest('li')!
    expect(within(meetRow).queryByRole('button', { name: 'Состоялась' })).toBeNull()
    fireEvent.click(within(meetRow).getByRole('button', { name: 'Записать итог' }))
    expect(await screen.findByTestId('result-sheet')).toHaveTextContent('meeting:Доктор')
    // Кнопка в шапке — тем же словом.
    expect(screen.queryByRole('button', { name: /Записать звонок/ })).toBeNull()
  })

  it('продажи второй ролью: прежние «Записать» и «Записать звонок»', async () => {
    mocks.user = { role: 'sales_manager_dev', secondaryRole: 'dev_director' }
    mocks.agenda.mockResolvedValue({ overdue: [item({})], today: [], tomorrow: [], attention: [] })
    mocks.calendar.mockResolvedValue({ today: '', from: '', to: '', clients: 0, items: [] })
    renderToday()

    const row = (await screen.findByText('Green Light')).closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Записать' }))
    expect(await screen.findByTestId('call-sheet')).toHaveTextContent('Green Light')
    expect(screen.queryByTestId('result-sheet')).toBeNull()
    expect(screen.getByRole('button', { name: /Записать звонок/ })).toBeInTheDocument()
  })
})
