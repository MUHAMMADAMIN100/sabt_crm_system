import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import FinanceIncomeGroupPage from './FinanceIncomeGroupPage'

// Владелец 11.12.2026: «обслуживание — суммы платят, а здесь 0 сомони».
// Оплата сайта из «Транзакций» без плана закрывает свой месяц, а итоги
// называют выбранный месяц, а не текущий.

const mocks = vi.hoisted(() => ({
  incomeDirectionDetail: vi.fn(),
  projects: vi.fn(),
  accounts: vi.fn(),
  financeManagers: vi.fn(),
}))

vi.mock('@/services/api.service', () => ({
  financeApi: {
    incomeDirectionDetail: mocks.incomeDirectionDetail, projects: mocks.projects, accounts: mocks.accounts,
  },
  smmPaymentsApi: { financeManagers: mocks.financeManagers, linkClient: vi.fn() },
  projectsApi: { setSmmManager: vi.fn() },
}))
vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: { id: 'u1', role: 'founder' } }) }))

const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
const cell = (ym: string, plan?: any) => ({ ym, plans: plan ? [plan] : [], received: 0, expected: 0 })

const DATA = {
  kind: 'matrix',
  months: MONTHS,
  rows: [{
    project: { id: 's1', name: 'Сайт клиники', direction: 'maintenance', tariff: 500, contractDate: '2026-06-20', status: 'active', archived: false },
    paidLife: 500, scheduledLife: 500, parts: [], stages: [],
    cells: MONTHS.map((ym) => cell(ym, ym === '2026-10'
      ? { id: 'journal:s1:2026-10', amount: 500, status: 'received', txId: 't1', dueDate: '2026-10-07', virtual: false, journal: true, receivedAt: '2026-10-07' }
      : undefined)),
  }],
  totals: { tariff: 500, perMonth: [] },
  stats: { expected: 0, received: 700, receivedOther: 200, total: 500 },
}

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/finance/income/maintenance?ym=2026-10']}>
      <Routes><Route path="/finance/income/:direction" element={<FinanceIncomeGroupPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('«Доход → Обслуживание»: оплата из «Транзакций» и выбранный месяц', () => {
  beforeEach(() => {
    mocks.incomeDirectionDetail.mockReset().mockResolvedValue(DATA)
    mocks.projects.mockReset().mockResolvedValue([])
    mocks.accounts.mockReset().mockResolvedValue([{ id: 'cash', name: 'Касса', archived: false }])
    mocks.financeManagers.mockReset().mockResolvedValue({ canAssign: false, canLink: false, clients: [], managers: [], projects: [] })
  })

  it('итоги — за месяц из адреса; деньги не из таблицы названы', async () => {
    renderPage()
    expect(await screen.findByText('Получено за месяц')).toBeInTheDocument()
    expect(mocks.incomeDirectionDetail).toHaveBeenCalledWith('maintenance', '2026-10', undefined)
    expect(screen.getByText(/^октябрь 2026 · 200\sс\. — не из таблицы$/)).toBeInTheDocument()
    // Октябрь прошёл — «ожидается» за него называется «не пришло».
    expect(screen.getByText('Не пришло за месяц')).toBeInTheDocument()
  })

  it('месяц, оплаченный в «Транзакциях», — «оплачено»; окно говорит, где править', async () => {
    const user = userEvent.setup()
    renderPage()
    const paid = await screen.findByTitle(/Оплачено .* · из «Транзакций»/)
    await act(async () => { await user.click(paid) })
    expect(screen.getByText(/Внесена в «Транзакциях» без плана/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Отменить оплату' })).not.toBeInTheDocument()
  })

  it('прошедший октябрь без оплаты: ячейка «просроч.», «Не пришло за месяц» — её сумма', async () => {
    // Тестировщик 11.12.2026: ячейка красная, а над таблицей было «0 с.».
    // Сумму считает сервер; страница показывает её рядом с красной ячейкой.
    mocks.incomeDirectionDetail.mockResolvedValue({
      ...DATA,
      rows: [{
        ...DATA.rows[0], paidLife: 0,
        cells: MONTHS.map((ym) => cell(ym, ym === '2026-10'
          ? { id: 'virtual:s1:2026-10', amount: 500, status: 'expected', txId: null, dueDate: '2026-10-20', virtual: true, journal: false, receivedAt: null }
          : undefined)),
      }],
      stats: { expected: 500, received: 0, receivedOther: 0, total: 500 },
    })
    renderPage()
    const over = await screen.findByTitle(/^Просрочено — было до/)
    expect(over).toHaveTextContent('просроч.')
    expect(screen.getByText('Не пришло за месяц').parentElement).toHaveTextContent(/500\sс\./)
  })
})
