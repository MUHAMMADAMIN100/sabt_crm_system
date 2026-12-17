import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DebtFormModal, EmployeeFormModal, ProjectFormModal, SubFormModal } from './FinForms';

// QA 17.12.2026: непонятная сумма («1234,567», «0.125», «-500») раньше молча
// сохранялась нулём. Теперь поле красное, «Не понял сумму», сохранить нельзя;
// пустое поле значит то же, что и раньше.

const mocks = vi.hoisted(() => ({
  createSubscription: vi.fn(),
  updateEmployee: vi.fn(),
  createProject: vi.fn(),
  createDebt: vi.fn(),
  users: vi.fn(),
}));

vi.mock('@/services/api.service', () => ({
  financeApi: {
    createSubscription: mocks.createSubscription,
    updateEmployee: mocks.updateEmployee,
    createProject: mocks.createProject,
    createDebt: mocks.createDebt,
  },
  usersApi: { list: mocks.users },
}));

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

describe('FinForms: unparsable amounts are not saved as zero', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.createSubscription.mockResolvedValue({});
    mocks.updateEmployee.mockResolvedValue({});
    mocks.createProject.mockResolvedValue({});
    mocks.createDebt.mockResolvedValue({});
    mocks.users.mockResolvedValue([]);
  });

  it('subscription: «1234,567» blocks saving with a hint, a valid amount saves', async () => {
    wrap(<SubFormModal onClose={() => undefined} />);
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Хостинг' } });
    const amount = screen.getByLabelText('Сумма / мес');
    fireEvent.change(amount, { target: { value: '1234,567' } });

    expect(screen.getByText('Не понял сумму')).toBeInTheDocument();
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Добавить' })).toBeDisabled();

    fireEvent.change(amount, { target: { value: '1 234,56' } });
    expect(screen.queryByText('Не понял сумму')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));
    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalledTimes(1));
    expect(mocks.createSubscription.mock.calls[0][0]).toMatchObject({ name: 'Хостинг', amount: 1234.56 });
  });

  it('subscription: an empty amount keeps its old meaning (0) and is not flagged', async () => {
    wrap(<SubFormModal onClose={() => undefined} />);
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Домен' } });
    expect(screen.queryByText('Не понял сумму')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));
    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalledTimes(1));
    expect(mocks.createSubscription.mock.calls[0][0]).toMatchObject({ amount: 0 });
  });

  it('employee: salary «0.125» or a negative salary is not sent', () => {
    const employee = {
      id: 'emp-1', name: 'Тестовый Сотрудник', role: 'Монтажёр', category: 'Продакшн',
      salary: 4000, salaryHistory: { '2026-03': 4000 }, status: 'active', hireDate: '2026-03-01',
    } as any;
    wrap(<EmployeeFormModal employee={employee} onClose={() => undefined} />);
    const salary = screen.getByLabelText('ЗП / мес');

    fireEvent.change(salary, { target: { value: '0.125' } });
    expect(screen.getByText('Не понял сумму')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();

    fireEvent.change(salary, { target: { value: '-500' } });
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(mocks.updateEmployee).not.toHaveBeenCalled();
  });

  it('project: an unparsable tariff disables «Добавить»', () => {
    wrap(<ProjectFormModal direction="smm" onClose={() => undefined} />);
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Новый клиент' } });
    fireEvent.change(screen.getByLabelText('Тариф / сумма'), { target: { value: '1234,567' } });
    expect(screen.getByText('Не понял сумму')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить' })).toBeDisabled();
  });

  it('debt: «Уже отдали раньше» that cannot be read is not saved as 0', () => {
    wrap(<DebtFormModal onClose={() => undefined} />);
    fireEvent.change(screen.getByPlaceholderText('Имя'), { target: { value: 'Мухаммад' } });
    fireEvent.change(screen.getByLabelText('Сумма долга'), { target: { value: '5000' } });
    expect(screen.getByRole('button', { name: 'Добавить' })).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText('Уже отдали раньше'), { target: { value: '0.125' } });
    expect(screen.getByText('Не понял сумму')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить' })).toBeDisabled();
  });
});
