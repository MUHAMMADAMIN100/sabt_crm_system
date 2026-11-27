import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployeeFormModal } from './FinForms';

const mocks = vi.hoisted(() => ({
  updateEmployee: vi.fn(),
  users: vi.fn(),
}));

vi.mock('@/services/api.service', () => ({
  financeApi: { updateEmployee: mocks.updateEmployee },
  usersApi: { list: mocks.users },
}));

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

// Строка ведомости прошлого месяца несёт оклад ТОГО месяца. Форма, открытая
// из неё, не должна отправлять оклад, если его не меняли: сервер записал бы
// старый оклад как новый с текущего месяца.
describe('employee form salary', () => {
  const employee = {
    id: 'emp-1', name: 'Тестовый Сотрудник', role: 'Монтажёр', category: 'Продакшн',
    salary: 4000, salaryHistory: { '2026-03': 4000 }, status: 'active', hireDate: '2026-03-01',
  };

  beforeEach(() => {
    mocks.updateEmployee.mockReset();
    mocks.users.mockReset();
    mocks.updateEmployee.mockResolvedValue({});
    mocks.users.mockResolvedValue([]);
  });

  it('does not send the salary when only another field was edited', async () => {
    const onClose = vi.fn();
    wrap(<EmployeeFormModal employee={employee} onClose={onClose} />);

    fireEvent.change(screen.getByDisplayValue('Монтажёр'), { target: { value: 'Режиссёр монтажа' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(mocks.updateEmployee).toHaveBeenCalledTimes(1));
    const [id, payload] = mocks.updateEmployee.mock.calls[0];
    expect(id).toBe('emp-1');
    expect(payload.role).toBe('Режиссёр монтажа');
    expect(payload).not.toHaveProperty('salary');
    expect(payload).not.toHaveProperty('salaryEffectiveYm');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('sends the new salary together with its effective month', async () => {
    wrap(<EmployeeFormModal employee={employee} onClose={() => undefined} />);

    fireEvent.change(screen.getByDisplayValue('4000'), { target: { value: '4500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(mocks.updateEmployee).toHaveBeenCalledTimes(1));
    const payload = mocks.updateEmployee.mock.calls[0][1];
    expect(payload.salary).toBe(4500);
    expect(payload.salaryEffectiveYm).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
  });
});
