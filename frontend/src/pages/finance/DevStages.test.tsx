import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import FinanceIncomeGroupPage from './FinanceIncomeGroupPage'

// Этапы проекта разработки (решение владельца 03.12.2026): Chrono.tj
// оплатил основной договор, потом заказал доработку «Интеграция с 1С».

const mocks = vi.hoisted(() => ({
  incomeDirectionDetail: vi.fn(),
  projects: vi.fn(),
  accounts: vi.fn(),
  addProjectStage: vi.fn(),
  financeManagers: vi.fn(),
}))

vi.mock('@/services/api.service', () => ({
  financeApi: {
    incomeDirectionDetail: mocks.incomeDirectionDetail, projects: mocks.projects, accounts: mocks.accounts,
    addProjectStage: mocks.addProjectStage,
  },
  smmPaymentsApi: { financeManagers: mocks.financeManagers, linkClient: vi.fn() },
  projectsApi: { setSmmManager: vi.fn() },
}))
vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: { id: 'u1', role: 'founder' } }) }))

const part = (id: string, amount: number, status: string, effDate: string, stageId: string | null) =>
  ({ id, amount, status, ym: effDate.slice(0, 7), effDate, dueDate: null, receivedAt: status === 'received' ? effDate : null, virtual: false, txId: null, stageId })

const DATA = {
  kind: 'matrix',
  months: ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'],
  rows: [{
    project: { id: 'p1', name: 'Chrono.tj', direction: 'development', tariff: 10000, total: 35000, note: null, contractDate: '2026-09-01', status: 'active', archived: false },
    paidLife: 20000, scheduledLife: 35000, cells: [],
    parts: [
      part('a', 4000, 'received', '2026-09-19', null),
      part('b', 6000, 'received', '2026-10-06', null),
      part('c', 10000, 'received', '2026-12-03', 's1'),
      part('d', 15000, 'expected', '2027-01-20', 's1'),
    ],
    stages: [
      { id: null, name: 'Основной договор', amount: 10000, paid: 10000, scheduled: 10000, remaining: 0, done: true },
      { id: 's1', name: 'Интеграция с 1С', amount: 25000, paid: 10000, scheduled: 25000, remaining: 15000, done: false },
    ],
  }],
  totals: { tariff: 35000, perMonth: [] },
  stats: { expected: 15000, received: 10000, total: 35000 },
}

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/finance/income/development?ym=2026-12']}>
      <Routes><Route path="/finance/income/:direction" element={<FinanceIncomeGroupPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('«Доход → Разработка»: этапы-доработки', () => {
  beforeEach(() => {
    mocks.incomeDirectionDetail.mockReset().mockResolvedValue(DATA)
    mocks.projects.mockReset().mockResolvedValue([])
    mocks.accounts.mockReset().mockResolvedValue([{ id: 'cash', name: 'Касса', archived: false }])
    mocks.financeManagers.mockReset().mockResolvedValue({ canAssign: false, canLink: false, clients: [], managers: [], projects: [] })
    mocks.addProjectStage.mockReset().mockResolvedValue({ id: 's2' })
  })

  it('договор и доработка — отдельными этапами со своим «осталось»', async () => {
    renderPage()
    const card = (await screen.findByText('Chrono.tj')).closest('.fin-project-parts') as HTMLElement
    expect(within(card).getByText('Основной договор')).toBeInTheDocument()
    expect(within(card).getByText('оплачен')).toBeInTheDocument()
    expect(within(card).getByText('Интеграция с 1С')).toBeInTheDocument()
    expect(within(card).getByText(/40%, осталось 15\s000\sс\./)).toBeInTheDocument()
    expect(within(card).getByText(/Всего по проекту 35\s000\sс\./)).toBeInTheDocument()
    expect(within(card).getByText('57%')).toBeInTheDocument()
  })

  it('«Новый этап» — название и сумма', async () => {
    const user = userEvent.setup()
    renderPage()
    const card = (await screen.findByText('Chrono.tj')).closest('.fin-project-parts') as HTMLElement
    await act(async () => { await user.click(within(card).getByRole('button', { name: /Новый этап/ })) })
    await act(async () => { await user.type(screen.getByLabelText('Название этапа'), 'Дизайн лендинга') })
    await act(async () => { await user.type(screen.getByLabelText('Сумма этапа, сомони'), '5000') })
    expect(screen.getByText(/Сумма проекта станет 40\s000\sс\./)).toBeInTheDocument()
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Добавить этап' })) })
    expect(mocks.addProjectStage).toHaveBeenCalledWith('p1', { name: 'Дизайн лендинга', amount: 5000 })
  })
})
