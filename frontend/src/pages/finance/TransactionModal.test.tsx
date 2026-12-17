import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TransactionModal from './TransactionModal';

const mocks = vi.hoisted(() => ({
  accounts: vi.fn(),
  categories: vi.fn(),
  projects: vi.fn(),
  employees: vi.fn(),
  debts: vi.fn(),
  updateTransaction: vi.fn(),
  removeTransaction: vi.fn(),
}));

vi.mock('@/services/api.service', () => ({
  financeApi: {
    accounts: mocks.accounts,
    categories: mocks.categories,
    projects: mocks.projects,
    employees: mocks.employees,
    debts: mocks.debts,
    updateTransaction: mocks.updateTransaction,
    removeTransaction: mocks.removeTransaction,
  },
}));

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

describe('transaction edit form', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.accounts.mockResolvedValue([{ id: 'acc-1', name: 'Наличные' }]);
    mocks.categories.mockResolvedValue([{ id: 'cat-salary', key: 'salary', name: 'Зарплата', type: 'expense' }]);
    mocks.projects.mockResolvedValue([]);
    mocks.employees.mockResolvedValue([{ id: 'emp-1', name: 'Тестовый Сотрудник', status: 'active' }]);
    mocks.debts.mockResolvedValue([]);
    mocks.updateTransaction.mockResolvedValue({});
    mocks.removeTransaction.mockResolvedValue({ ok: true, cancelled: true });
  });

  // Старая выплата без месяца начисления: ведомость считает её по
  // календарному месяцу даты (июль), а правило «до 10-го — прошлый месяц»
  // дало бы июнь. Правка такой операции не должна переносить её в июнь.
  it('keeps the calendar month of an old salary payout without an accrual month', async () => {
    const onClose = vi.fn();
    wrap(<TransactionModal onClose={onClose} initial={{
      id: 'tx-1', type: 'expense', amount: 1000, date: '2026-07-05', status: 'completed',
      employeeId: 'emp-1', salaryYm: null, categoryId: 'cat-salary', accountId: 'acc-1', comment: 'Зарплата',
    }} />);

    const month = document.querySelector('input[type="month"]') as HTMLInputElement | null;
    expect(month).not.toBeNull();
    expect(month!.value).toBe('2026-07');

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(mocks.updateTransaction).toHaveBeenCalledTimes(1));
    expect(mocks.updateTransaction).toHaveBeenCalledWith('tx-1', expect.objectContaining({
      employeeId: 'emp-1', salaryYm: '2026-07', amount: 1000, date: '2026-07-05',
    }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('cancels the operation from the edit form after a confirmation', async () => {
    const onClose = vi.fn();
    wrap(<TransactionModal onClose={onClose} initial={{
      id: 'tx-2', type: 'expense', amount: 250, date: '2026-11-20', status: 'completed',
      categoryId: null, accountId: 'acc-1', comment: 'Такси',
    }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Отменить операцию' }));
    const confirm = await screen.findByRole('alertdialog');
    // Пока не подтвердили — операция цела.
    expect(mocks.removeTransaction).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Отменить операцию' }));

    await waitFor(() => expect(mocks.removeTransaction).toHaveBeenCalledWith('tx-2'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('offers no cancellation for a new operation or an imported archive row', () => {
    const fresh = wrap(<TransactionModal onClose={() => undefined} initialType="expense" />);
    expect(screen.getByRole('dialog', { name: 'Новая операция' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отменить операцию' })).not.toBeInTheDocument();
    fresh.unmount();

    wrap(<TransactionModal onClose={() => undefined} initial={{
      id: 'notion:tx-3', source: 'notion', imported: true, affectsBalance: false,
      type: 'expense', amount: 900, date: '2026-03-10', status: 'completed',
      categoryId: null, accountId: 'acc-1', comment: 'Аренда из старого учёта',
    }} />);
    expect(screen.getByRole('dialog', { name: 'Изменить операцию' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отменить операцию' })).not.toBeInTheDocument();
  });

  // QA 17.12.2026: стёртая дата уходила пустой строкой (сервер отвечал
  // английской 400), а непонятная сумма просто гасила кнопку без объяснения.
  it('requires a date before saving', () => {
    wrap(<TransactionModal onClose={() => undefined} initial={{
      id: 'tx-4', type: 'expense', amount: 300, date: '2026-11-20', status: 'completed',
      categoryId: null, accountId: 'acc-1', comment: 'Такси',
    }} />);
    const date = screen.getByLabelText('Дата');
    expect(screen.queryByText('Укажите дату')).not.toBeInTheDocument();

    fireEvent.change(date, { target: { value: '' } });
    expect(screen.getByText('Укажите дату')).toBeInTheDocument();
    expect(date).toHaveAttribute('aria-invalid', 'true');
    const save = screen.getByRole('button', { name: 'Сохранить' });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(mocks.updateTransaction).not.toHaveBeenCalled();
  });

  it('explains an amount it cannot read instead of only greying out the button', () => {
    wrap(<TransactionModal onClose={() => undefined} initial={{
      id: 'tx-5', type: 'expense', amount: 300, date: '2026-11-20', status: 'completed',
      categoryId: null, accountId: 'acc-1', comment: 'Такси',
    }} />);
    const amount = screen.getByLabelText('Сумма, сомони');

    fireEvent.change(amount, { target: { value: '1234,567' } });
    expect(screen.getByText('Не понял сумму')).toBeInTheDocument();
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();

    fireEvent.change(amount, { target: { value: '0' } });
    expect(screen.getByText('Сумма должна быть больше нуля')).toBeInTheDocument();

    fireEvent.change(amount, { target: { value: '350' } });
    expect(screen.queryByText('Не понял сумму')).not.toBeInTheDocument();
    expect(screen.queryByText('Сумма должна быть больше нуля')).not.toBeInTheDocument();
  });

  it('a new empty form shows no amount hint until something is typed', () => {
    wrap(<TransactionModal onClose={() => undefined} initialType="expense" />);
    expect(screen.queryByText('Не понял сумму')).not.toBeInTheDocument();
    expect(screen.queryByText('Укажите дату')).not.toBeInTheDocument();
  });

  // QA 17.12.2026: у «Зарплаты» без сотрудника «Сохранить» гасла молча.
  it('says why the save button is disabled for a salary payout without an employee', async () => {
    wrap(<TransactionModal onClose={() => undefined} initial={{
      id: 'tx-6', type: 'expense', amount: 1000, date: '2026-12-10', status: 'completed',
      categoryId: 'cat-salary', accountId: 'acc-1', comment: 'Зарплата',
    }} />);
    expect(await screen.findByText('Выберите сотрудника')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();
  });

  it('shows no hint while the form can be saved', async () => {
    wrap(<TransactionModal onClose={() => undefined} initial={{
      id: 'tx-7', type: 'expense', amount: 250, date: '2026-11-20', status: 'completed',
      categoryId: null, accountId: 'acc-1', comment: 'Такси',
    }} />);
    await waitFor(() => expect(mocks.categories).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeEnabled();
    expect(document.querySelector('.modal-foot-hint')).toBeNull();
  });
});
