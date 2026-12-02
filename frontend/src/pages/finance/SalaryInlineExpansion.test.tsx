import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FinanceExpenseGroupPage from './FinanceExpenseGroupPage';

const mocks = vi.hoisted(() => ({
  expenseDetail: vi.fn(),
  employees: vi.fn(),
  employeePayouts: vi.fn(),
  accounts: vi.fn(),
  categories: vi.fn(),
  unlockEmployeeMonth: vi.fn(),
  setInstallmentMonth: vi.fn(),
}));

vi.mock('@/services/api.service', () => ({
  financeApi: {
    expenseDetail: mocks.expenseDetail,
    employees: mocks.employees,
    employeePayouts: mocks.employeePayouts,
    accounts: mocks.accounts,
    categories: mocks.categories,
    unlockEmployeeMonth: mocks.unlockEmployeeMonth,
    setInstallmentMonth: mocks.setInstallmentMonth,
  },
}));

describe('salary employee inline expansion', () => {
  beforeEach(() => {
    mocks.expenseDetail.mockReset();
    mocks.employees.mockReset();
    mocks.employeePayouts.mockReset();
    mocks.accounts.mockReset();
    mocks.categories.mockReset();
    mocks.unlockEmployeeMonth.mockReset();
    mocks.setInstallmentMonth.mockReset();
    mocks.accounts.mockResolvedValue([{ id: 'cash', name: 'Cash', archived: false }]);
    mocks.categories.mockResolvedValue([{ id: 'salary', key: 'salary', name: 'Зарплата' }]);
    const employee = {
      id: 'emp-1',
      name: 'Бехруз Миров',
      role: 'Руководитель',
      hireDate: '2026-03-26',
      salary: 5_000,
      salaryHistory: { '2026-03': 4_000, '2026-07': 5_000 },
      advance: 0,
      bonus: 0,
      fine: 0,
      paid: 0,
      toPay: 5_000,
      frozen: false,
      status: 'active',
    };
    mocks.expenseDetail.mockResolvedValue({
      cards: { fund: 5_000, advances: 0, bonuses: 0, fines: 0, paid: 0, toPay: 5_000 },
      rows: [employee],
      fired: [],
      allPaid: false,
    });
    mocks.employees.mockResolvedValue([employee]);
    mocks.employeePayouts.mockResolvedValue({
      currentSalary: 5_000,
      salaryChanges: [
        { effectiveYm: '2026-07', salary: 5_000, previousSalary: 4_000, delta: 1_000 },
        { effectiveYm: '2026-03', salary: 4_000, previousSalary: null, delta: null },
      ],
      rows: [],
      periods: [],
      totals: { advance: 0, paidByOperations: 0 },
    });
  });

  // С 02.09.2026 строка действующего сотрудника раскрывает месяц (аванс,
  // бонус, штраф, отпускные), а полная история — на странице сотрудника
  // («Детальная информация»). В строке история осталась у уволенных.
  it('toggles the month panel by clicking the free row area without an arrow or name button', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/finance/expense/salary?ym=2026-07']}>
          <Routes>
            <Route path="/finance/expense/:kind" element={<FinanceExpenseGroupPage />} />
            <Route path="/finance/salary/:id" element={<p>Страница сотрудника</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const name = await screen.findByText('Бехруз Миров');
    const row = name.closest('tr');
    expect(row).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Бехруз Миров' })).not.toBeInTheDocument();
    expect(name.closest('td')?.querySelector('svg')).toBeNull();
    expect(row).toHaveAttribute('aria-expanded', 'false');

    await act(async () => { await user.click(row!); });
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Детальная информация/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => { await user.click(row!); });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /Детальная информация/ })).not.toBeInTheDocument();

    await act(async () => { await user.click(row!); });
    await act(async () => { await user.click(screen.getByRole('button', { name: /Детальная информация/ })); });
    expect(screen.getByText('Страница сотрудника')).toBeInTheDocument();
  });

  it('does not toggle history from nested inputs and action buttons', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/finance/expense/salary?ym=2026-07']}>
          <Routes>
            <Route path="/finance/expense/:kind" element={<FinanceExpenseGroupPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const name = await screen.findByText('Бехруз Миров');
    const row = name.closest('tr')!;
    const fineInput = row.querySelector('input')!;

    await act(async () => { await user.click(fineInput); });
    expect(row).toHaveAttribute('aria-expanded', 'false');

    await act(async () => {
      await user.click(within(row).getByRole('button', { name: 'Выплатить' }));
    });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Выплата ЗП · Бехруз Миров')).toBeInTheDocument();
  });

  it('toggles the month panel with Enter and Space on the focused row', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/finance/expense/salary?ym=2026-07']}>
          <Routes>
            <Route path="/finance/expense/:kind" element={<FinanceExpenseGroupPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const name = await screen.findByText('Бехруз Миров');
    const row = name.closest('tr')!;
    row.focus();
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Детальная информация/ })).toBeInTheDocument();

    fireEvent.keyDown(row, { key: ' ' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(row).toHaveFocus();

    fireEvent.keyDown(row, { key: ' ' });
    expect(row).toHaveAttribute('aria-expanded', 'true');
  });

  // Аванс закрыл всю сумму (01.12.2026): строка «выплачено», но исправить
  // её должно быть можно — раньше был только просмотр.
  const coveredByAdvance = (frozen: boolean) => ({
    cards: { fund: 4_000, advances: 4_000, bonuses: 950, fines: 400, paid: 4_000, toPay: 0 },
    rows: [{
      id: 'emp-1', name: 'Бехруз Миров', role: 'Менеджер', hireDate: '2026-03-26', status: 'active',
      salary: 4_000, advance: 4_000, bonus: 950, fine: 400, installment: 715, paid: 4_000, toPay: 0,
      frozen, paidAt: frozen ? '2026-11-20' : null,
      advanceEntries: [{ id: 'adv-1', date: '2026-11-20', amount: 4_000, accountId: 'cash', comment: 'Аванс' }],
    }],
    fired: [], allPaid: true,
    period: { ym: '2026-11', status: 'open', latestOpenYm: '2026-11' },
  });
  const renderNovember = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/finance/expense/salary?ym=2026-11']}>
        <Routes>
          <Route path="/finance/expense/:kind" element={<FinanceExpenseGroupPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  it('keeps a month fully covered by an advance editable while it is not frozen', async () => {
    const user = userEvent.setup();
    mocks.expenseDetail.mockResolvedValue(coveredByAdvance(false));
    renderNovember();

    const row = (await screen.findByText('Бехруз Миров')).closest('tr')!;
    expect(within(row).queryByTitle('Отменить выплату')).not.toBeInTheDocument();
    await act(async () => { await user.click(within(row).getByTitle('Открыть для правок')); });

    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTitle('Отменить операцию — вернуть деньги на счёт')).toBeInTheDocument();
    expect(screen.getByTitle('Добавить бонус')).toBeInTheDocument();
    expect(mocks.unlockEmployeeMonth).not.toHaveBeenCalled();
  });

  it('shows how much was issued above the amount due', async () => {
    const user = userEvent.setup();
    const data = coveredByAdvance(false);
    mocks.expenseDetail.mockResolvedValue({
      ...data, rows: [{ ...data.rows[0], overpaid: 165, overpaidInstallment: 165 }],
    });
    renderNovember();

    const row = (await screen.findByText('Бехруз Миров')).closest('tr')!;
    expect(within(row).getByText('лишнее')).toBeInTheDocument();
    await act(async () => { await user.click(row); });
    expect(screen.getByText(/больше, чем положено за месяц\. Поэтому рассрочки удержится на .* меньше/)).toBeInTheDocument();
  });

  it('does not show an excess when the amounts match', async () => {
    mocks.expenseDetail.mockResolvedValue(coveredByAdvance(false));
    renderNovember();
    const row = (await screen.findByText('Бехруз Миров')).closest('tr')!;
    expect(within(row).queryByText('лишнее')).not.toBeInTheDocument();
  });

  // Рассрочка (02.12.2026): «удержано» — только после отметки «получил»
  // на странице рассрочек, до неё — «на рассрочку».
  const phonePart = (over: Record<string, any> = {}) => ({
    id: 'i1', name: 'Телефон', amount: 715, monthly: 715, planned: 715, total: 5_000, paid: 1_000, remaining: 4_000,
    endDate: null, done: false, skipped: false, custom: false, received: false, receivedAt: null,
    missed: null, caughtUp: null, ...over,
  });
  const withPart = (part: Record<string, any>) => {
    const data = coveredByAdvance(false);
    return { ...data, rows: [{ ...data.rows[0], installmentParts: [part] }] };
  };

  it('shows «на рассрочку» until the owner marks the installment received', async () => {
    mocks.expenseDetail.mockResolvedValue(withPart(phonePart()));
    renderNovember();
    const row = (await screen.findByText('Бехруз Миров')).closest('tr')!;
    expect(within(row).getByText('на рассрочку')).toBeInTheDocument();
    expect(within(row).queryByText('✓ удержано')).not.toBeInTheDocument();
  });

  it('shows «✓ удержано» once the owner marked it received', async () => {
    mocks.expenseDetail.mockResolvedValue(withPart(phonePart({ received: true, receivedAt: '2026-12-10' })));
    renderNovember();
    const row = (await screen.findByText('Бехруз Миров')).closest('tr')!;
    expect(within(row).getByText('✓ удержано')).toBeInTheDocument();
    expect(within(row).queryByText('на рассрочку')).not.toBeInTheDocument();
  });

  it('shows what was not deducted last month and adds it to this month on request', async () => {
    const user = userEvent.setup();
    mocks.setInstallmentMonth.mockResolvedValue({});
    mocks.expenseDetail.mockResolvedValue(withPart(phonePart({ missed: { ym: '2026-10', amount: 165, got: 550 } })));
    renderNovember();
    const row = (await screen.findByText('Бехруз Миров')).closest('tr')!;
    expect(within(row).getByText(/не списано/)).toBeInTheDocument();

    await act(async () => { await user.click(row); });
    expect(screen.getByText(/Не списано за октябрь/)).toBeInTheDocument();
    await act(async () => { await user.click(screen.getByRole('button', { name: /Удержать и эти/ })); });
    await waitFor(() => expect(mocks.setInstallmentMonth).toHaveBeenCalledWith('i1', { ym: '2026-11', amount: 880 }));
  });

  it('unlocks a frozen month covered by an advance after confirmation', async () => {
    const user = userEvent.setup();
    mocks.expenseDetail.mockResolvedValue(coveredByAdvance(true));
    mocks.unlockEmployeeMonth.mockResolvedValue({ ok: true, unlocked: true });
    renderNovember();

    const row = (await screen.findByText('Бехруз Миров')).closest('tr')!;
    await act(async () => { await user.click(within(row).getByTitle('Открыть для правок')); });
    expect(mocks.unlockEmployeeMonth).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('button', { name: 'Открыть' });
    await act(async () => { await user.click(confirm); });

    await waitFor(() => expect(mocks.unlockEmployeeMonth).toHaveBeenCalledWith('emp-1', '2026-11'));
    await waitFor(() => expect(row).toHaveAttribute('aria-expanded', 'true'));
  });

  it('shows a fired employee history inline and returns focus to the row after «Свернуть»', async () => {
    const user = userEvent.setup();
    const firedEmployee = {
      id: 'emp-1', name: 'Бехруз Миров', role: 'Руководитель',
      hireDate: '2026-03-26', salary: 5_000, status: 'fired',
    };
    mocks.expenseDetail.mockResolvedValue({
      cards: { fund: 0, advances: 0, bonuses: 0, fines: 0, paid: 0, toPay: 0 },
      rows: [], fired: [firedEmployee], allPaid: true,
    });
    mocks.employees.mockResolvedValue([firedEmployee]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/finance/expense/salary?ym=2026-07']}>
          <Routes>
            <Route path="/finance/expense/:kind" element={<FinanceExpenseGroupPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const firedToggle = await screen.findByRole('button', { name: /Уволенные сотрудники/ });
    await act(async () => { await user.click(firedToggle); });
    const row = screen.getByText('Бехруз Миров').closest('tr')!;
    row.focus();
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('region', { name: 'История зарплаты — Бехруз Миров' })).toBeInTheDocument();
    await screen.findByText('Повышение оклада');

    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Свернуть' }));
    });
    await waitFor(() => expect(row).toHaveFocus());
    expect(row).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps fired employees in one accessible full-width section', async () => {
    const user = userEvent.setup();
    const firedEmployee = {
      id: 'emp-fired', name: 'Сотрудник Архивный', role: 'Менеджер',
      hireDate: '2025-03-01', salary: 3_000, status: 'fired',
    };
    mocks.expenseDetail.mockResolvedValue({
      cards: { fund: 0, advances: 0, bonuses: 0, fines: 0, paid: 0, toPay: 0 },
      rows: [], fired: [firedEmployee], allPaid: true,
    });
    mocks.employees.mockResolvedValue([firedEmployee]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/finance/expense/salary?ym=2026-07']}>
          <Routes>
            <Route path="/finance/expense/:kind" element={<FinanceExpenseGroupPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const toggle = await screen.findByRole('button', { name: /Уволенные сотрудники/ });
    expect(toggle).toHaveClass('fin-secondary-table-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'fired-employees-table');
    expect(toggle.closest('section')).toHaveClass('fin-secondary-table-section');

    await act(async () => { await user.click(toggle); });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('fired-employees-table')).toBeInTheDocument();
    expect(screen.getByText('Сотрудник Архивный')).toBeInTheDocument();
  });
});
