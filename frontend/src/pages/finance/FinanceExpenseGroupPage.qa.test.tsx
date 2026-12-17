import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import FinanceExpenseGroupPage from './FinanceExpenseGroupPage';
import { money } from './finlib';

// QA 17.12.2026: ведомость и подписки — месяц начисления обязателен,
// непонятная сумма не молчит, поле штрафа не теряет сумму при ошибке,
// окно отпуска закрывается только после ответа сервера, тап мимо окна
// с набранной суммой его не закрывает, «без списания» — с подтверждением.

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));

const mocks = vi.hoisted(() => ({
  expenseDetail: vi.fn(),
  employees: vi.fn(),
  employeePayouts: vi.fn(),
  accounts: vi.fn(),
  categories: vi.fn(),
  salaryPeriod: vi.fn(),
  createOperation: vi.fn(),
  addEmployeeDeduction: vi.fn(),
  markSubPaid: vi.fn(),
}));

vi.mock('@/services/api.service', () => ({ financeApi: mocks }));

const employee = {
  id: 'emp-1', name: 'Бехруз Миров', role: 'Менеджер', hireDate: '2026-03-26', status: 'active',
  salary: 5_000, advance: 0, bonus: 0, fine: 0, paid: 0, toPay: 5_000, frozen: false,
};

const salaryData = () => ({
  cards: { fund: 5_000, advances: 0, bonuses: 0, fines: 0, paid: 0, toPay: 5_000 },
  rows: [{ ...employee }],
  fired: [],
  allPaid: false,
  period: { ym: '2026-07', status: 'open', latestOpenYm: '2026-07' },
});

function renderAt(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/finance/expense/:kind" element={<FinanceExpenseGroupPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Ведомость за июль 2026, строка сотрудника. */
async function openSalary() {
  renderAt('/finance/expense/salary?ym=2026-07');
  return (await screen.findByText('Бехруз Миров')).closest('tr') as HTMLTableRowElement;
}

/** Ведомость с раскрытой строкой сотрудника (аванс, бонус, штраф, отпускные). */
async function openSalaryMonth(user: ReturnType<typeof userEvent.setup>) {
  const row = await openSalary();
  await act(async () => { await user.click(row); });
  expect(row).toHaveAttribute('aria-expanded', 'true');
  return row;
}

const fieldOf = (label: string) => screen.getByText(label, { selector: '.lbl' }).closest('.fld') as HTMLElement;
const modalOf = (title: string) => screen.getByText(title).closest('.modal') as HTMLElement;

describe('Ведомость: проверки QA 17.12.2026', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    mocks.expenseDetail.mockResolvedValue(salaryData());
    mocks.employees.mockResolvedValue([employee]);
    mocks.accounts.mockResolvedValue([{ id: 'cash', name: 'Касса', archived: false }]);
    mocks.categories.mockResolvedValue([{ id: 'salary', key: 'salary', name: 'Зарплата' }]);
    mocks.salaryPeriod.mockResolvedValue({ latestOpenYm: '2026-07' });
  });

  it('выплата ЗП: без месяца начисления кнопка неактивна, с месяцем — выплата и тост «Выплачено»', async () => {
    const user = userEvent.setup();
    mocks.createOperation.mockResolvedValue({ id: 'tx-1' });
    const row = await openSalary();
    await act(async () => { await user.click(within(row).getByRole('button', { name: 'Выплатить' })); });

    const modal = modalOf('Выплата ЗП · Бехруз Миров');
    const month = modal.querySelector('input[type="month"]') as HTMLInputElement;
    const submit = within(modal).getByRole('button', { name: 'Выплатить' });
    await waitFor(() => expect(submit).toBeEnabled());

    fireEvent.change(month, { target: { value: '' } });
    expect(submit).toBeDisabled();
    expect(within(modal).getByText('Укажите месяц зарплаты')).toBeInTheDocument();

    fireEvent.change(month, { target: { value: '2026-07' } });
    expect(submit).toBeEnabled();
    expect(within(modal).queryByText('Укажите месяц зарплаты')).not.toBeInTheDocument();

    await act(async () => { await user.click(submit); });
    await waitFor(() => expect(mocks.createOperation).toHaveBeenCalledWith(
      expect.objectContaining({ salaryYm: '2026-07', amount: 5_000, employeeId: 'emp-1', accountId: 'cash' }),
    ));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`Выплачено ${money(5_000)} — Бехруз Миров`));
  });

  it('выплата ЗП: тап мимо окна с суммой окно не закрывает, «Отмена» — закрывает', async () => {
    const user = userEvent.setup();
    const row = await openSalary();
    await act(async () => { await user.click(within(row).getByRole('button', { name: 'Выплатить' })); });

    const modal = modalOf('Выплата ЗП · Бехруз Миров');
    fireEvent.click(modal.parentElement as HTMLElement);
    expect(screen.getByText('Выплата ЗП · Бехруз Миров')).toBeInTheDocument();

    await act(async () => { await user.click(within(modal).getByRole('button', { name: 'Отмена' })); });
    expect(screen.queryByText('Выплата ЗП · Бехруз Миров')).not.toBeInTheDocument();
  });

  it('аванс: пустая сумма — «Введите сумму»; в окне без месяца кнопка неактивна', async () => {
    const user = userEvent.setup();
    await openSalaryMonth(user);
    const advance = fieldOf('Аванс');

    await act(async () => { await user.click(within(advance).getByTitle('Выдать — откроется выбор счёта')); });
    expect(toast.error).toHaveBeenCalledWith('Введите сумму');
    expect(screen.queryByText('Выдать аванс · Бехруз Миров')).not.toBeInTheDocument();

    await act(async () => { await user.type(within(advance).getByRole('textbox'), '1000'); });
    await act(async () => { await user.click(within(advance).getByTitle('Выдать — откроется выбор счёта')); });

    const modal = modalOf('Выдать аванс · Бехруз Миров');
    const submit = within(modal).getByRole('button', { name: 'Выдать аванс' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.change(modal.querySelector('input[type="month"]') as HTMLInputElement, { target: { value: '' } });
    expect(submit).toBeDisabled();
    expect(within(modal).getByText('Укажите месяц зарплаты')).toBeInTheDocument();

    // Сумма набрана — тап мимо окна его не закрывает.
    fireEvent.click(modal.parentElement as HTMLElement);
    expect(screen.getByText('Выдать аванс · Бехруз Миров')).toBeInTheDocument();
  });

  it('штраф: непонятная сумма — «Введите сумму»; при ошибке сервера сумма остаётся, ✕ у несохранённой записи недоступен', async () => {
    const user = userEvent.setup();
    await openSalaryMonth(user);
    const fine = fieldOf('Штраф');
    const input = within(fine).getByRole('textbox') as HTMLInputElement;
    const addBtn = within(fine).getByTitle('Добавить удержание');

    await act(async () => { await user.type(input, 'abc'); });
    await act(async () => { await user.click(addBtn); });
    expect(toast.error).toHaveBeenCalledWith('Введите сумму');
    expect(mocks.addEmployeeDeduction).not.toHaveBeenCalled();

    let reject: (e: unknown) => void = () => undefined;
    mocks.addEmployeeDeduction.mockImplementation(() => new Promise((_, rej) => { reject = rej; }));
    await act(async () => { await user.clear(input); await user.type(input, '300'); });
    await act(async () => { await user.click(addBtn); });

    expect(mocks.addEmployeeDeduction).toHaveBeenCalledWith('emp-1', { kind: 'fine', ym: '2026-07', amount: 300 });
    expect(within(fine).getByTitle('Сохраняется…')).toBeDisabled();
    expect(within(fine).getByTitle('Добавить удержание')).toBeDisabled();
    expect(input).toHaveValue('300');

    await act(async () => { reject(new Error('Сервер не принял')); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Сервер не принял'));
    expect(input).toHaveValue('300');
    await waitFor(() => expect(within(fine).getByTitle('Добавить удержание')).toBeEnabled());

    mocks.addEmployeeDeduction.mockResolvedValue({ ok: true });
    await act(async () => { await user.click(within(fine).getByTitle('Добавить удержание')); });
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('отпуск: окно остаётся открытым при ошибке сервера; тап мимо закрывает только пустое окно', async () => {
    const user = userEvent.setup();
    await openSalaryMonth(user);
    const vacation = fieldOf('Отпускные / нерабочие');
    const title = 'Период нерабочих · Бехруз Миров';

    await act(async () => { await user.click(within(vacation).getByRole('button', { name: /Добавить период/ })); });
    fireEvent.click(modalOf(title).parentElement as HTMLElement);
    expect(screen.queryByText(title)).not.toBeInTheDocument();

    await act(async () => { await user.click(within(vacation).getByRole('button', { name: /Добавить период/ })); });
    const modal = modalOf(title);
    const amount = modal.querySelector('input[inputmode="decimal"]') as HTMLInputElement;
    await act(async () => { await user.type(amount, '500'); });
    fireEvent.click(modal.parentElement as HTMLElement);
    expect(screen.getByText(title)).toBeInTheDocument();

    mocks.addEmployeeDeduction.mockRejectedValue(new Error('Нет связи'));
    await act(async () => { await user.click(within(modal).getByRole('button', { name: 'Добавить' })); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Нет связи'));
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(amount).toHaveValue('500');
    await waitFor(() => expect(within(modal).getByRole('button', { name: 'Добавить' })).toBeEnabled());

    mocks.addEmployeeDeduction.mockResolvedValue({ ok: true });
    await act(async () => { await user.click(within(modal).getByRole('button', { name: 'Добавить' })); });
    await waitFor(() => expect(screen.queryByText(title)).not.toBeInTheDocument());
  });
});

describe('Аренда и подписки: «без списания» — QA 17.12.2026', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.accounts.mockResolvedValue([{ id: 'cash', name: 'Касса', archived: false }]);
    mocks.categories.mockResolvedValue([]);
    mocks.expenseDetail.mockResolvedValue({
      rows: [{ id: 's1', name: 'Аренда офиса', kind: 'rent', amount: 3_000, paidMonth: 0, active: true, dueDay: 5 }],
      monthly: 3_000,
      hiddenCount: 0,
    });
    mocks.markSubPaid.mockResolvedValue({ ok: true });
  });

  it('отметка без списания — только после подтверждения', async () => {
    const user = userEvent.setup();
    renderAt('/finance/expense/rent_subs?ym=2026-07');
    const mark = await screen.findByRole('button', { name: 'Отметить оплаченным без списания' });

    await act(async () => { await user.click(mark); });
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Отметить «Аренда офиса» оплаченной без списания денег?')).toBeInTheDocument();
    await act(async () => { await user.click(within(dialog).getByRole('button', { name: 'Отмена' })); });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(mocks.markSubPaid).not.toHaveBeenCalled();

    await act(async () => { await user.click(mark); });
    const again = await screen.findByRole('alertdialog');
    await act(async () => { await user.click(within(again).getByRole('button', { name: 'Отметить' })); });
    await waitFor(() => expect(mocks.markSubPaid).toHaveBeenCalledWith('s1', { ym: '2026-07', date: expect.any(String) }));
  });
});
