import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FinanceTransactionsPage from './FinanceTransactionsPage';

// QA 17.12.2026: страница за концом журнала показывала «Нет операций» без
// листалки; пустой результат с фильтрами не давал их сбросить.

const mocks = vi.hoisted(() => ({
  transactions: vi.fn(),
  categories: vi.fn(),
  accounts: vi.fn(),
  projects: vi.fn(),
  employees: vi.fn(),
  debts: vi.fn(),
}));

vi.mock('@/services/api.service', () => ({
  financeApi: {
    transactions: mocks.transactions,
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

const tx = (id: string, comment: string) => ({
  id, type: 'expense', amount: 300, date: '2026-11-20', status: 'completed',
  comment, categoryId: null, categoryName: 'Прочее', accountId: 'cash', accountName: 'Касса',
});

describe('«Транзакции»: таблица — пустые состояния и листалка', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.categories.mockResolvedValue([]);
    mocks.accounts.mockResolvedValue([]);
    mocks.projects.mockResolvedValue([]);
    mocks.employees.mockResolvedValue([]);
    mocks.debts.mockResolvedValue([]);
  });

  it('page past the end jumps to the last page instead of «Нет операций»', async () => {
    // 51 операция = 2 страницы; ссылка ведёт на 3-ю.
    mocks.transactions.mockImplementation((p: any) => Promise.resolve(
      p.page >= 3 ? { items: [], total: 51 } : { items: [tx(`t-${p.page}`, `Операция стр. ${p.page}`)], total: 51 },
    ));
    wrap(<FinanceTransactionsPage />, '/finance/transactions?view=table&page=3');

    expect(await screen.findByText('Операция стр. 2')).toBeInTheDocument();
    expect(screen.getByText('стр. 2 из 2')).toBeInTheDocument();
    expect(screen.queryByText(/Нет операций/)).not.toBeInTheDocument();
    expect(mocks.transactions).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
  });

  it('nothing found with filters: «Ничего не нашлось» and «Сбросить фильтры»', async () => {
    mocks.transactions.mockImplementation((p: any) => Promise.resolve(
      p.type ? { items: [], total: 0 } : { items: [tx('t-1', 'Такси')], total: 1 },
    ));
    wrap(<FinanceTransactionsPage />, '/finance/transactions?view=table&type=income');

    expect(await screen.findByText('Ничего не нашлось')).toBeInTheDocument();
    expect(screen.queryByText(/добавьте кнопками сверху/)).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' })); });

    expect(await screen.findByText('Такси')).toBeInTheDocument();
    expect((screen.getByRole('combobox', { name: 'Тип транзакции' }) as HTMLSelectElement).value).toBe('');
    await waitFor(() => expect(mocks.transactions).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, type: undefined })));
  });

  it('an empty journal without filters keeps the «add» hint', async () => {
    mocks.transactions.mockResolvedValue({ items: [], total: 0 });
    wrap(<FinanceTransactionsPage />, '/finance/transactions?view=table');
    expect(await screen.findByText('Нет операций — добавьте кнопками сверху')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сбросить фильтры' })).not.toBeInTheDocument();
  });
});
