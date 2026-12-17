import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import { InstallmentFormModal } from './InstallmentsSection';

// QA 17.12.2026: стёртая «Дата покупки» больше не уходит на сервер пустой
// строкой (400 «purchase.date must match…»); если при удалении рассрочки
// сервер не смог отменить связанные операции (failedTx) — говорим об этом.

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

const mocks = vi.hoisted(() => ({
  accounts: vi.fn(),
  employees: vi.fn(),
  createInstallment: vi.fn(),
  updateInstallment: vi.fn(),
  removeInstallment: vi.fn(),
}));
vi.mock('@/services/api.service', () => ({ financeApi: mocks }));

function renderForm(row: any = null) {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <InstallmentFormModal row={row} openYm="2026-12" onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onClose };
}

/** Поле формы по подписи: <div class="field"><label>…</label><input/></div>. */
const fieldOf = (label: string) => screen.getByText(label, { selector: 'label' }).parentElement as HTMLElement;

const phoneRow = {
  installment: {
    id: 'i1', name: 'Телефон', employeeId: 'emp-1', totalAmount: 5_000, monthlyAmount: 1_000,
    paidBefore: 0, method: 'salary', startYm: '2026-12', purchaseTxId: 'tx-buy',
  },
  history: [],
};

describe('Рассрочка сотрудника: QA 17.12.2026', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    mocks.accounts.mockResolvedValue([{ id: 'cash', name: 'Касса', archived: false }]);
    mocks.employees.mockResolvedValue([{ id: 'emp-1', name: 'Бехруз Миров', status: 'active' }]);
  });

  it('без даты покупки «Добавить» неактивна; с датой покупка уходит с этой датой', async () => {
    const user = userEvent.setup();
    mocks.createInstallment.mockResolvedValue({ id: 'i1' });
    const { onClose } = renderForm();

    await screen.findByRole('option', { name: 'Бехруз Миров' });
    await screen.findByRole('option', { name: 'Касса' });
    await act(async () => {
      await user.selectOptions(within(fieldOf('Сотрудник')).getByRole('combobox'), 'emp-1');
      await user.type(screen.getByPlaceholderText('например, iPhone 15'), 'Телефон');
      await user.type(within(fieldOf('Стоимость')).getByRole('textbox'), '5000');
      await user.type(within(fieldOf('В месяц')).getByRole('textbox'), '1000');
    });

    const submit = screen.getByRole('button', { name: 'Добавить' });
    const date = fieldOf('Дата покупки').querySelector('input[type="date"]') as HTMLInputElement;
    expect(submit).toBeEnabled();

    fireEvent.change(date, { target: { value: '' } });
    expect(submit).toBeDisabled();
    expect(screen.getByText('Укажите дату покупки')).toBeInTheDocument();

    fireEvent.change(date, { target: { value: '2026-12-01' } });
    expect(submit).toBeEnabled();
    await act(async () => { await user.click(submit); });

    await waitFor(() => expect(mocks.createInstallment).toHaveBeenCalledTimes(1));
    const body = mocks.createInstallment.mock.calls[0][0];
    expect(body.purchase).toEqual({ accountId: 'cash', date: '2026-12-01' });
    expect(body.employeeId).toBe('emp-1');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('удаление: операции не отменились — предупреждение вместо «Рассрочка удалена»', async () => {
    const user = userEvent.setup();
    mocks.removeInstallment.mockResolvedValue({ ok: true, failedTx: ['tx-buy', 'tx-pay'] });
    const { onClose } = renderForm(phoneRow);

    await act(async () => { await user.click(screen.getByRole('button', { name: 'Удалить' })); });
    const dialog = await screen.findByRole('alertdialog');
    await act(async () => { await user.click(within(dialog).getByRole('button', { name: 'Удалить' })); });

    await waitFor(() => expect(mocks.removeInstallment).toHaveBeenCalledWith('i1'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      'Рассрочка удалена, но 2 операции не отменились — проверьте журнал операций',
      expect.anything(),
    ));
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('удаление без сбоев — обычное «Рассрочка удалена»', async () => {
    const user = userEvent.setup();
    mocks.removeInstallment.mockResolvedValue({ ok: true, failedTx: [] });
    renderForm(phoneRow);

    await act(async () => { await user.click(screen.getByRole('button', { name: 'Удалить' })); });
    const dialog = await screen.findByRole('alertdialog');
    await act(async () => { await user.click(within(dialog).getByRole('button', { name: 'Удалить' })); });

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Рассрочка удалена'));
    expect(toast.error).not.toHaveBeenCalled();
  });
});
