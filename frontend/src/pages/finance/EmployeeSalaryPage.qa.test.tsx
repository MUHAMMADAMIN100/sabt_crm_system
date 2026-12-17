import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EmployeeSalaryPage from './EmployeeSalaryPage';

// QA 17.12.2026: по прямой ссылке и после обновления страницы имя берётся
// из справочника сотрудников, а не «Сотрудник».

const mocks = vi.hoisted(() => ({ employees: vi.fn(), employeePayouts: vi.fn() }));
vi.mock('@/services/api.service', () => ({ financeApi: mocks }));

function renderPage(entry: { pathname: string; state?: unknown }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/finance/salary/:id" element={<EmployeeSalaryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Страница сотрудника: имя — QA 17.12.2026', () => {
  beforeEach(() => {
    mocks.employees.mockReset();
    mocks.employeePayouts.mockReset();
    mocks.employees.mockResolvedValue([{ id: 'emp-1', name: 'Бехруз Миров', status: 'active' }]);
    mocks.employeePayouts.mockResolvedValue({ rows: [], periods: [], salaryChanges: [] });
  });

  it('по прямой ссылке имя берётся из справочника', async () => {
    renderPage({ pathname: '/finance/salary/emp-1' });
    expect(await screen.findByRole('heading', { name: 'Бехруз Миров' })).toBeInTheDocument();
    expect(mocks.employees).toHaveBeenCalled();
  });

  it('при переходе из ведомости имя из перехода, справочник не запрашивается', async () => {
    renderPage({ pathname: '/finance/salary/emp-1', state: { name: 'Бехруз Миров' } });
    expect(await screen.findByRole('heading', { name: 'Бехруз Миров' })).toBeInTheDocument();
    expect(mocks.employees).not.toHaveBeenCalled();
  });
});
