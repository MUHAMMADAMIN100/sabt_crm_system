import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FinanceSettingsPage from './FinanceSettingsPage';

// «Резервные копии» (11.12.2026): выгрузка, импорт, восстановление и сброс —
// только основателю; финансист с правом finance.manage видит только список
// снимков и «Создать снимок сейчас».

const auth = vi.hoisted(() => ({ user: null as any }));
vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: auth.user }) }));

const fin = vi.hoisted(() => ({
  accounts: vi.fn(), accountsBalances: vi.fn(), categories: vi.fn(), projects: vi.fn(),
  employees: vi.fn(), subscriptions: vi.fn(), debts: vi.fn(), backups: vi.fn(),
}));
vi.mock('@/services/api.service', () => ({
  financeApi: fin,
  usersApi: { list: vi.fn().mockResolvedValue([]) },
}));

function renderBackups() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/finance/settings?tab=backups']}>
        <FinanceSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Настройки финансов → Резервные копии', () => {
  beforeEach(() => {
    Object.values(fin).forEach((m) => m.mockReset());
    fin.accounts.mockResolvedValue([]);
    fin.accountsBalances.mockResolvedValue({ perAccount: [] });
    fin.categories.mockResolvedValue([]);
    fin.projects.mockResolvedValue([]);
    fin.employees.mockResolvedValue([]);
    fin.subscriptions.mockResolvedValue([]);
    fin.debts.mockResolvedValue([]);
    fin.backups.mockResolvedValue([
      { id: 'b1', kind: 'auto', createdAt: '2026-12-10T21:00:00.000Z', stats: { transactions: 12 } },
    ]);
  });

  it('основатель видит выгрузку, импорт, восстановление и сброс', async () => {
    auth.user = { id: 'f', role: 'founder', isActive: true };
    renderBackups();
    expect(await screen.findByRole('button', { name: /Восстановить снимок/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Скачать снимок/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Экспорт JSON/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Импорт JSON/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сбросить все данные' })).toBeInTheDocument();
  });

  it('финансист с finance.manage — только список и «Создать снимок»', async () => {
    auth.user = { id: 'e', role: 'employee', isActive: true, extraPermissions: ['finance.manage'] };
    renderBackups();
    expect(await screen.findByText('Снимки данных')).toBeInTheDocument();
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Создать снимок сейчас/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Восстановить снимок/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Скачать снимок/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Экспорт JSON/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Импорт JSON/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сбросить все данные' })).not.toBeInTheDocument();
    expect(screen.getByText(/может только основатель/)).toBeInTheDocument();
  });

  it('основатель через «Войти как» — кнопок нет', async () => {
    auth.user = { id: 'f', role: 'founder', isActive: true, impersonator: { id: 'a', name: 'Админ' } };
    renderBackups();
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Восстановить снимок/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сбросить все данные' })).not.toBeInTheDocument();
  });
});
