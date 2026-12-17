import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FinanceTransactionsPage from './FinanceTransactionsPage';

// Решение владельца 18.12.2026: на телефоне «Таблица» журнала — короткие
// строки по дням (значок, статья, кто и описание, сумма, счёт). Нажатие
// раскрывает подробности, там «Изменить» и «Отменить».

const mocks = vi.hoisted(() => ({
  transactions: vi.fn(),
  removeTransaction: vi.fn(),
  categories: vi.fn(),
  accounts: vi.fn(),
  projects: vi.fn(),
  employees: vi.fn(),
  debts: vi.fn(),
}));

vi.mock('@/services/api.service', () => ({
  financeApi: {
    transactions: mocks.transactions,
    removeTransaction: mocks.removeTransaction,
    categories: mocks.categories,
    accounts: mocks.accounts,
    projects: mocks.projects,
    employees: mocks.employees,
    debts: mocks.debts,
  },
}));

function wrap(children: ReactNode, route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const advance = {
  id: 'tx-advance', type: 'expense', amount: 600, date: '2026-12-17', status: 'completed',
  comment: 'Аванс', categoryName: 'Зарплата', accountId: 'cash', accountName: 'Cash',
  employeeId: 'emp-1', employeeName: 'Азам', salaryYm: '2026-11',
};
const payment = {
  id: 'tx-pay', type: 'income', amount: 10000, date: '2026-12-16', status: 'completed',
  comment: 'Оплата проекта — Ердамчи', categoryName: 'Development', accountId: 'dc', accountName: 'Dushanbe city',
  projectId: 'p-1', projectName: 'Ердамчи',
};
const transfer = {
  id: 'tx-move', type: 'transfer', amount: 2000, date: '2026-12-16', status: 'completed',
  comment: '', fromAccountName: 'Alif', toAccountName: 'Cash',
};

describe('«Транзакции» на телефоне — короткие строки', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    // Узкий экран: useNarrow() видит телефон.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true, writable: true,
      value: vi.fn().mockImplementation((q: string) => ({
        matches: /max-width/.test(q), media: q, onchange: null,
        addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
      })),
    });
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.transactions.mockResolvedValue({ items: [advance, payment, transfer], total: 3 });
    mocks.removeTransaction.mockResolvedValue({ ok: true });
    mocks.categories.mockResolvedValue([]);
    mocks.accounts.mockResolvedValue([]);
    mocks.projects.mockResolvedValue([]);
    mocks.employees.mockResolvedValue([]);
    mocks.debts.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as any).matchMedia;
  });

  it('one short row per operation, grouped by day; no wide table', async () => {
    wrap(<FinanceTransactionsPage />, '/finance/transactions?view=table');

    const row = await screen.findByRole('button', { name: /Зарплата/ });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    // Кто, описание и месяц зарплаты — одной строкой; сумма со знаком и счёт.
    expect(row).toHaveTextContent('Азам · Аванс · ЗП за ноябрь');
    expect(row).toHaveTextContent(/−600\sс\./);
    expect(row).toHaveTextContent('Cash');
    // Пустых полей «На счёт —», «Месяц ЗП —» больше нет.
    expect(screen.queryByText('Месяц ЗП')).not.toBeInTheDocument();

    // Клиент уже в описании — второй раз не пишем.
    const income = screen.getByRole('button', { name: /Development/ });
    expect(income).toHaveTextContent('Оплата проекта — Ердамчи');
    expect(income).not.toHaveTextContent('Ердамчи · Оплата');
    expect(income).toHaveTextContent(/\+10\s000\sс\./);

    // Перевод: со счёта → на счёт.
    expect(screen.getByRole('button', { name: /Перевод/ })).toHaveTextContent('Alif → Cash');

    // Два дня — два заголовка, перевод и оплата в одном дне.
    const days = screen.getAllByRole('heading', { level: 3 });
    expect(days.map((d) => d.textContent)).toEqual([expect.stringMatching(/^17 декабря/), expect.stringMatching(/^16 декабря/)]);
    expect(within(screen.getByRole('region', { name: days[1].textContent! })).getAllByRole('button')).toHaveLength(2);
  });

  it('tap opens details with «Изменить» and «Отменить»; cancel asks first', async () => {
    wrap(<FinanceTransactionsPage />, '/finance/transactions?view=table');

    const row = await screen.findByRole('button', { name: /Зарплата/ });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    await act(async () => { fireEvent.click(row); });
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const details = screen.getByRole('region', { name: /Подробности операции — Аванс/ });
    expect(within(details).getByRole('button', { name: /Изменить/ })).toBeInTheDocument();

    await act(async () => { fireEvent.click(within(details).getByRole('button', { name: /Отменить/ })); });
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Отменить операцию «Аванс»');
    expect(mocks.removeTransaction).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить операцию' })); });
    await waitFor(() => expect(mocks.removeTransaction).toHaveBeenCalledWith('tx-advance'));
  });

  it('a cancelled operation shows «Отменено» and no cancel button', async () => {
    mocks.transactions.mockResolvedValue({ items: [{ ...advance, status: 'cancelled' }], total: 1 });
    wrap(<FinanceTransactionsPage />, '/finance/transactions?view=table&status=all');

    const row = await screen.findByRole('button', { name: /Зарплата/ });
    expect(row).toHaveTextContent('Отменено');
    await act(async () => { fireEvent.click(row); });
    const details = screen.getByRole('region', { name: /Подробности операции/ });
    expect(within(details).queryByRole('button', { name: /Отменить/ })).not.toBeInTheDocument();
    expect(within(details).queryByRole('button', { name: /Изменить/ })).not.toBeInTheDocument();
  });
});
