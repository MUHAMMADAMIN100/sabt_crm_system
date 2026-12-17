import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FinanceSettingsPage from './FinanceSettingsPage';

// QA 17.12.2026: ошибка справочника не закрывает «Резервные копии»;
// ошибка списка снимков — отдельным сообщением с «Повторить»; выгрузка JSON
// кладёт ссылку в документ и освобождает адрес файла не сразу.

const auth = vi.hoisted(() => ({ user: null as any }));
vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: auth.user }) }));

const fin = vi.hoisted(() => ({
  accounts: vi.fn(), accountsBalances: vi.fn(), categories: vi.fn(), projects: vi.fn(),
  employees: vi.fn(), subscriptions: vi.fn(), debts: vi.fn(), backups: vi.fn(), exportAll: vi.fn(),
}));
vi.mock('@/services/api.service', () => ({
  financeApi: fin,
  usersApi: { list: vi.fn().mockResolvedValue([]) },
}));

function renderSettings(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <FinanceSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Настройки финансов: QA 17.12.2026', () => {
  beforeEach(() => {
    Object.values(fin).forEach((m) => m.mockReset());
    auth.user = { id: 'f', role: 'founder', isActive: true };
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

  it('справочники не загрузились — «Резервные копии» всё равно работают', async () => {
    fin.accounts.mockRejectedValue(new Error('fail'));
    fin.categories.mockRejectedValue(new Error('fail'));
    renderSettings('/finance/settings?tab=backups');

    expect(await screen.findByText('Снимки данных')).toBeInTheDocument();
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Восстановить снимок/ })).toBeInTheDocument();
    expect(screen.queryByText('Не удалось загрузить данные')).not.toBeInTheDocument();

    // Ошибка видна только во вкладке, которой нужны эти данные, — вкладки остаются.
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Категории' })); });
    expect(await screen.findByText('Не удалось загрузить данные')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Резервные копии' })).toBeInTheDocument();
  });

  it('список снимков не загрузился — ошибка и «Повторить», а не «Снимков пока нет»', async () => {
    fin.backups.mockRejectedValueOnce(new Error('fail'));
    renderSettings('/finance/settings?tab=backups');

    expect(await screen.findByText('Не удалось загрузить список снимков')).toBeInTheDocument();
    expect(screen.queryByText(/Снимков пока нет/)).not.toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Повторить' })); });
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.queryByText('Не удалось загрузить список снимков')).not.toBeInTheDocument();
  });

  it('экспорт JSON: ссылка в документе в момент клика, адрес файла освобождается позже', async () => {
    fin.exportAll.mockResolvedValue({ transactions: [] });
    const urlApi = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void };
    const origCreate = urlApi.createObjectURL;
    const origRevoke = urlApi.revokeObjectURL;
    const revoke = vi.fn();
    urlApi.createObjectURL = vi.fn(() => 'blob:fin-export');
    urlApi.revokeObjectURL = revoke;
    // В момент click() ссылка на файл должна быть в документе.
    const connectedOnClick: boolean[] = [];
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      connectedOnClick.push(!!document.body.querySelector('a[download]'));
    });
    try {
      renderSettings('/finance/settings?tab=backups');
      const exportBtn = await screen.findByRole('button', { name: /Экспорт JSON/ });
      await act(async () => { fireEvent.click(exportBtn); });
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
      expect(connectedOnClick).toEqual([true]);
      expect(revoke).not.toHaveBeenCalled();
      await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:fin-export'), { timeout: 2500 });
      expect(document.querySelector('a[download]')).toBeNull();
    } finally {
      clickSpy.mockRestore();
      urlApi.createObjectURL = origCreate;
      urlApi.revokeObjectURL = origRevoke;
    }
  });
});
