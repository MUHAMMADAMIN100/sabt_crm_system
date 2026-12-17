import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FinancePlanningPage from './FinancePlanningPage';

const api = vi.hoisted(() => ({
  plannedPayments: vi.fn(), projects: vi.fn(), installmentsCalendar: vi.fn(), debts: vi.fn(),
  incomeDirectionDetail: vi.fn(), subscriptions: vi.fn(), expenseDetail: vi.fn(), transactions: vi.fn(),
  accounts: vi.fn(), receivePlanned: vi.fn(), unreceivePlanned: vi.fn(), markSubPaid: vi.fn(),
  unmarkSubPaid: vi.fn(), updatePlanned: vi.fn(), updateSubscription: vi.fn(), updateTransaction: vi.fn(),
  setInstallmentDue: vi.fn(), categories: vi.fn(), employees: vi.fn(),
  // Действия карточки (11.12.2026) — те же, что на родных страницах.
  createOperation: vi.fn(), payNow: vi.fn(), payDebt: vi.fn(), cancelDebtPayment: vi.fn(),
  removeMonthExpenses: vi.fn(), installments: vi.fn(), addInstallmentPayment: vi.fn(),
  setInstallmentMark: vi.fn(), setInstallmentMonth: vi.fn(), removeInstallmentPayment: vi.fn(), createPlanned: vi.fn(),
}));
vi.mock('@/services/api.service', () => ({ financeApi: api }));

const NOW = new Date('2026-11-14T09:00:00');

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/finance/planning?ym=2026-11']}><FinancePlanningPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const cellOf = (day: number) => {
  const cell = [...document.querySelectorAll('.pln-cell')].find((c) => c.querySelector('.pln-dayhead .n')?.textContent === String(day));
  if (!cell) throw new Error(`нет клетки ${day}`);
  return cell as HTMLElement;
};
const norm = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ');

describe('FinancePlanningPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    window.matchMedia = vi.fn().mockImplementation((q: string) => ({
      matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })) as any;
    Object.values(api).forEach((f) => f.mockReset());
    api.projects.mockResolvedValue([
      { id: 'p-dev', name: 'Сайт', direction: 'development', tariff: 30000, status: 'active', contractDate: '2026-10-01' },
      { id: 'p-smm', name: 'Chrono', direction: 'smm', tariff: 5000, status: 'active', contractDate: '2026-06-18' },
    ]);
    api.plannedPayments.mockResolvedValue([
      { id: 'late', projectId: 'p-dev', ym: '2026-11', dueDate: '2026-11-03', status: 'expected', amount: 10000 },
      { id: 'got', projectId: 'p-dev', ym: '2026-11', dueDate: '2026-11-02', status: 'received', amount: 4000, receivedTxId: 't-got' },
    ]);
    api.transactions.mockResolvedValue({ items: [
      { id: 't-got', type: 'income', projectId: 'p-dev', date: '2026-11-06', amount: 4000, status: 'completed' },
    ], total: 1 });
    api.subscriptions.mockResolvedValue([{ id: 's1', name: 'Аренда офиса', kind: 'rent', amount: 6000, active: true, dueDay: 25 }]);
    api.expenseDetail.mockResolvedValue({ cards: { toPay: 12000, fund: 30000, paid: 18000 }, rows: [{}, {}] });
    api.installmentsCalendar.mockResolvedValue([]);
    api.debts.mockResolvedValue([]);
    api.incomeDirectionDetail.mockResolvedValue({ rows: [] });
    api.accounts.mockResolvedValue([{ id: 'acc-alif', name: 'Алиф', archived: false }, { id: 'acc-old', name: 'Старый', archived: true }]);
    api.receivePlanned.mockResolvedValue({});
    api.unreceivePlanned.mockResolvedValue({});
    api.markSubPaid.mockResolvedValue({});
    api.updatePlanned.mockResolvedValue({});
    api.categories.mockResolvedValue([{ id: 'c-rent', key: 'rent' }]);
    api.employees.mockResolvedValue([]);
    api.createOperation.mockResolvedValue({});
    api.removeMonthExpenses.mockResolvedValue({});
  });
  afterEach(() => { vi.useRealTimers(); });

  it('собирает месяц: оплаты, прогноз SMM, аренду и остаток зарплаты за октябрь', async () => {
    renderPage();
    const inc = await screen.findByRole('region', { name: 'Придёт' });
    // 10 000 (просрочено) + 4 000 (пришло 6-го) + 5 000 (прогноз Chrono на 18-е).
    expect(norm(inc.textContent)).toContain('+19 000 с.');
    // Пришло + ждём = всего; «срок прошёл» — часть «ждём», янтарём (макет А2).
    expect(norm(inc.querySelector('.sb > span')?.textContent)).toBe('пришло 4 000 · ждём 15 000');
    expect(norm(inc.querySelector('.pln-late-link')?.textContent)).toBe('срок прошёл 10 000');
    // Аренда 6 000 + зарплата 12 000.
    const exp = screen.getByRole('region', { name: 'Уйдёт' });
    expect(norm(exp.textContent)).toContain('−18 000 с.');
    expect(norm(exp.querySelector('.sb')?.textContent)).toBe('ушло 0 · осталось 18 000');
    expect(exp.querySelector('.pln-late-link')).toBeNull();
    expect(within(cellOf(6)).getByText('Сайт')).toBeInTheDocument();
    expect(within(cellOf(18)).getByText('Chrono')).toBeInTheDocument();
    expect(within(cellOf(14)).getByText(/Зарплаты за окт/)).toBeInTheDocument();
    // Зарплата за прошлый месяц — ведомость октября.
    expect(api.expenseDetail).toHaveBeenCalledWith('salary', '2026-10');
    expect(api.transactions).toHaveBeenCalledWith({ from: '2026-11-01', to: '2026-11-30', status: 'all', pageSize: 1000 });
  });

  it('«Отметить полученной»: активный счёт и сегодняшняя дата для просроченного', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(within(cellOf(3)).getByText('Сайт'));
    const dialog = screen.getByRole('dialog', { name: 'Операция' });
    await waitFor(() => expect((within(dialog).getByLabelText('На счёт') as HTMLSelectElement).value).toBe('acc-alif'));
    expect(within(dialog).queryByRole('option', { name: 'Старый' })).not.toBeInTheDocument();
    expect((within(dialog).getByLabelText('Когда пришли деньги') as HTMLInputElement).value).toBe('2026-11-14');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Отметить полученной' })); });
    expect(api.receivePlanned).toHaveBeenCalledWith('late', { accountId: 'acc-alif', date: '2026-11-14' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Операция' })).not.toBeInTheDocument());
  });

  it('карточки «Просрочено» нет — только «Придёт» и «Уйдёт» (11.12.2026)', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    expect(screen.getByRole('region', { name: 'Уйдёт' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Просрочено' })).not.toBeInTheDocument();
  });

  it('строки календаря: приход зелёный, расход красный, сделанное приглушено, просроченное с точкой', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    const late = within(cellOf(3)).getByText('Сайт').closest('.pln-row') as HTMLElement;
    expect(late).toHaveClass('inc', 'late');
    expect(late.querySelector('.pln-dot')).not.toBeNull();
    expect(late.querySelector('.a')?.textContent).toBe('+10\u00a0000');
    const got = within(cellOf(6)).getByText('Сайт').closest('.pln-row') as HTMLElement;
    expect(got).toHaveClass('inc', 'done');
    expect(got.querySelector('.pln-dot')).toBeNull();
    const rent = within(cellOf(25)).getByText('Аренда офиса').closest('.pln-row') as HTMLElement;
    expect(rent).toHaveClass('exp', 'wait');
    expect(rent.querySelector('.a')?.textContent).toBe('−6\u00a0000');
    // Ни итогов дня, ни строки значков.
    expect(document.querySelector('.pln-legend')).toBeNull();
    expect(norm(cellOf(25).textContent)).toBe('25Аренда офиса−6 000');
  });

  it('«Срок прошёл 1» оставляет в календаре только просроченное', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(screen.getByRole('button', { name: 'Срок прошёл 1' }));
    expect(within(cellOf(3)).getByText('Сайт')).toBeInTheDocument();
    expect(within(cellOf(6)).queryByText('Сайт')).not.toBeInTheDocument();
    expect(within(cellOf(25)).queryByText('Аренда офиса')).not.toBeInTheDocument();
  });

  it('«Отменить оплату» у полученной — после подтверждения', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(within(cellOf(6)).getByText('Сайт'));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Операция' })).getByRole('button', { name: 'Отменить оплату' }));
    const ask = await screen.findByRole('alertdialog');
    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Отменить оплату' })); });
    await waitFor(() => expect(api.unreceivePlanned).toHaveBeenCalledWith('got'));
  });

  it('аренда: «Оплатить» — расход со счёта, как на «Аренда и подписки»', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(within(cellOf(25)).getByText('Аренда офиса'));
    const dialog = screen.getByRole('dialog', { name: 'Операция' });
    await waitFor(() => expect((within(dialog).getByLabelText('Со счёта') as HTMLSelectElement).value).toBe('acc-alif'));
    // Категории загрузились — кнопка доступна (без них расход ушёл бы без категории).
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /^Оплатить/ })).not.toBeDisabled());
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: /^Оплатить/ })); });
    expect(api.createOperation).toHaveBeenCalledWith({
      type: 'expense', amount: 6000, date: '2026-11-14', accountId: 'acc-alif',
      categoryId: 'c-rent', subscriptionId: 's1', comment: 'Аренда офиса',
    });
  });

  it('аренда: «Отметить оплаченной без списания» — только отметка', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(within(cellOf(25)).getByText('Аренда офиса'));
    const dialog = screen.getByRole('dialog', { name: 'Операция' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Отметить оплаченной без списания' })); });
    expect(api.markSubPaid).toHaveBeenCalledWith('s1', { ym: '2026-11', date: '2026-11-14' });
    expect(api.createOperation).not.toHaveBeenCalled();
  });

  it('оплаченная операциями аренда: отмена снимает оплаты месяца', async () => {
    api.transactions.mockResolvedValue({ items: [
      { id: 't-got', type: 'income', projectId: 'p-dev', date: '2026-11-06', amount: 4000, status: 'completed' },
      { id: 't-rent', type: 'expense', subscriptionId: 's1', date: '2026-11-10', amount: 6000, status: 'completed' },
    ], total: 2 });
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(await within(cellOf(10)).findByText('Аренда офиса'));
    const dialog = screen.getByRole('dialog', { name: 'Операция' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить оплату' }));
    const ask = await screen.findByRole('alertdialog');
    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Отменить оплату' })); });
    await waitFor(() => expect(api.removeMonthExpenses).toHaveBeenCalledWith({ ym: '2026-11', subscriptionId: 's1' }));
    // Отметки не было — снимать нечего.
    expect(api.unmarkSubPaid).not.toHaveBeenCalled();
  });

  it('прогноз SMM и зарплата: ссылки на родные страницы нужного месяца', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(within(cellOf(18)).getByText('Chrono'));
    expect(await within(screen.getByRole('dialog', { name: 'Операция' })).findByRole('link', { name: 'Открыть «SMM»' }))
      .toHaveAttribute('href', '/finance/income/smm?ym=2026-11');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Операция' })).getAllByRole('button', { name: 'Закрыть' })[0]);

    fireEvent.click(within(cellOf(14)).getByText(/Зарплаты за окт/));
    expect(within(screen.getByRole('dialog', { name: 'Операция' })).getByRole('link', { name: 'Открыть зарплату за октябрь 2026' }))
      .toHaveAttribute('href', '/finance/expense/salary?ym=2026-10');
  });

  it('прогноз SMM без плана — «Записать оплату» как на «Доход → SMM» (payNow)', async () => {
    api.incomeDirectionDetail.mockResolvedValue({ rows: [{ project: { id: 'p-smm', tariff: 5000 }, part1: null, part2: null, nextDue: null }] });
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(within(cellOf(18)).getByText('Chrono'));
    const dialog = screen.getByRole('dialog', { name: 'Операция' });
    const pay = await within(dialog).findByRole('button', { name: 'Записать оплату' });
    await waitFor(() => expect((within(dialog).getByLabelText('На счёт') as HTMLSelectElement).value).toBe('acc-alif'));
    await act(async () => { fireEvent.click(pay); });
    expect(api.payNow).toHaveBeenCalledWith({ projectId: 'p-smm', ym: '2026-11', partNo: 1, amount: 5000, accountId: 'acc-alif', date: '2026-11-14' });
  });

  it('обычная операция открывается формой операции', async () => {
    api.transactions.mockResolvedValue({ items: [
      { id: 't-got', type: 'income', projectId: 'p-dev', date: '2026-11-06', amount: 4000, status: 'completed' },
      { id: 't-host', type: 'expense', date: '2026-11-22', amount: 800, status: 'planned', comment: 'Хостинг' },
    ], total: 2 });
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    fireEvent.click(await within(cellOf(22)).findByText('Хостинг'));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Операция' })).getByRole('button', { name: 'Изменить операцию' }));
    expect(await screen.findByRole('dialog', { name: 'Изменить операцию' })).toBeInTheDocument();
  });

  it('перенос плановой оплаты сохраняет новый срок', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    const row = within(cellOf(3)).getByText('Сайт').closest('.pln-row') as HTMLElement;
    const dt = { effectAllowed: '', setData: vi.fn() };
    fireEvent.dragStart(row, { dataTransfer: dt });
    fireEvent.dragOver(cellOf(21), { dataTransfer: dt });
    await act(async () => { fireEvent.drop(cellOf(21), { dataTransfer: dt }); });
    expect(api.updatePlanned).toHaveBeenCalledWith('late', { dueDate: '2026-11-21' });
    // Полученную и прогноз двигать нельзя.
    expect(within(cellOf(6)).getByText('Сайт').closest('.pln-row')).toHaveAttribute('draggable', 'false');
    expect(within(cellOf(18)).getByText('Chrono').closest('.pln-row')).toHaveAttribute('draggable', 'false');
  });

  // QA 17.12.2026: день аренды — один на все месяцы; перетаскивание меняло
  // его молча. Теперь вопрос; «Отмена» возвращает строку на место.
  it('перенос аренды — только после вопроса «каждого месяца?»', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Придёт' });
    const dt = { effectAllowed: '', setData: vi.fn() };
    // Как в тесте выше: «взяли» и «навели» — отдельными событиями, чтобы
    // React успел запомнить перетаскиваемую строку до «отпустили».
    const dragRentTo = async (day: number) => {
      const row = within(cellOf(25)).getByText('Аренда офиса').closest('.pln-row') as HTMLElement;
      fireEvent.dragStart(row, { dataTransfer: dt });
      fireEvent.dragOver(cellOf(day), { dataTransfer: dt });
      await act(async () => { fireEvent.drop(cellOf(day), { dataTransfer: dt }); });
    };

    await dragRentTo(21);
    let ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('Перенести оплату «Аренда офиса» на 21-е число каждого месяца?');
    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Отмена' })); });
    expect(api.updateSubscription).not.toHaveBeenCalled();
    await waitFor(() => expect(within(cellOf(25)).getByText('Аренда офиса')).toBeInTheDocument());
    expect(within(cellOf(21)).queryByText('Аренда офиса')).not.toBeInTheDocument();

    await dragRentTo(21);
    ask = await screen.findByRole('alertdialog');
    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Перенести' })); });
    await waitFor(() => expect(api.updateSubscription).toHaveBeenCalledWith('s1', { dueDay: 21 }));
  });

  it('ошибка загрузки — «Повторить»', async () => {
    api.subscriptions.mockRejectedValue(new Error('сбой'));
    renderPage();
    expect(await screen.findByRole('button', { name: 'Повторить' })).toBeInTheDocument();
  });
});
