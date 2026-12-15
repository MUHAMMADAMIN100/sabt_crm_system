// Карточка операции «Планирования» (11.12.2026): у каждого вида — свои
// действия и те же вызовы API, что на родной странице.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PlanItemActions from './PlanItemActions';

const api = vi.hoisted(() => ({
  accounts: vi.fn(), categories: vi.fn(), incomeDirectionDetail: vi.fn(), installments: vi.fn(),
  receivePlanned: vi.fn(), unreceivePlanned: vi.fn(), updatePlanned: vi.fn(), createPlanned: vi.fn(),
  payNow: vi.fn(), payDebt: vi.fn(), cancelDebtPayment: vi.fn(),
  createOperation: vi.fn(), markSubPaid: vi.fn(), unmarkSubPaid: vi.fn(), removeMonthExpenses: vi.fn(),
  setInstallmentMark: vi.fn(), addInstallmentPayment: vi.fn(), setInstallmentMonth: vi.fn(),
  setInstallmentDue: vi.fn(), removeInstallmentPayment: vi.fn(),
}));
vi.mock('@/services/api.service', () => ({ financeApi: api }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }) }));
import toast from 'react-hot-toast';

// Сегодня — 14 ноября 2026.
const NOW = new Date('2026-11-14T09:00:00');

function renderActions(item: any, extra: { ym?: string; onOpenForm?: any } = {}) {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PlanItemActions item={item} ym={extra.ym || '2026-11'} onClose={onClose} onOpenForm={extra.onOpenForm} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, onClose };
}
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
// Счёт по умолчанию ставится эффектом уже ПОСЛЕ загрузки списка: ждём и его,
// иначе кнопка ещё недоступна и нажатие уходит в пустоту — тесты падали через
// раз (16.12.2026). withDefault=false — поле без счёта по умолчанию (банк).
const accountsLoaded = (label: string, withDefault = true) =>
  waitFor(() => {
    const select = screen.getByLabelText(label) as HTMLSelectElement;
    expect(within(select).getAllByRole('option', { name: /^Алиф/ }).length).toBe(1);
    if (withDefault) expect(select.value).toBe('acc-alif');
  });
async function click(el: HTMLElement) { await act(async () => { fireEvent.click(el); }); }
/** Отмена денег — только после подтверждения: жмём кнопку в окне вопроса. */
async function confirm(label: string) {
  const dialog = await screen.findByRole('alertdialog');
  await click(within(dialog).getByRole('button', { name: label }));
}

describe('PlanItemActions', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    Object.values(api).forEach((f) => { f.mockReset(); f.mockResolvedValue({}); });
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    api.accounts.mockResolvedValue([{ id: 'acc-alif', name: 'Алиф', archived: false }, { id: 'acc-old', name: 'Старый', archived: true }]);
    api.categories.mockResolvedValue([{ id: 'c-rent', key: 'rent' }, { id: 'c-sub', key: 'subscription' }]);
    api.incomeDirectionDetail.mockResolvedValue({ rows: [] });
    api.installments.mockResolvedValue({ rows: [] });
  });
  // Незакрытый вопрос (свой корень React вне render) не должен переходить в
  // следующий тест: закрываем его «Оставить как есть».
  afterEach(async () => {
    for (const d of screen.queryAllByRole('alertdialog')) {
      const keep = within(d).queryByRole('button', { name: 'Оставить как есть' });
      if (keep) await act(async () => { fireEvent.click(keep); });
    }
    vi.useRealTimers();
  });

  describe('плановая оплата клиента — как «Доход → …»', () => {
    const plan = {
      id: 'pp-p1', planId: 'p1', date: '2026-11-03', amount: 10000, type: 'income', done: false,
      comment: 'Сайт', direction: 'development', projectId: 'p-dev', planYm: '2026-11', planDueDate: '2026-11-03',
    };

    it('частичная оплата: receivePlanned с суммой, тост и закрытие', async () => {
      const { onClose } = renderActions(plan);
      await accountsLoaded('На счёт');
      expect((screen.getByLabelText('На счёт') as HTMLSelectElement).value).toBe('acc-alif');
      expect(screen.queryByRole('option', { name: 'Старый' })).not.toBeInTheDocument();
      // Просрочено — дата по умолчанию сегодня.
      expect((screen.getByLabelText('Когда пришли деньги') as HTMLInputElement).value).toBe('2026-11-14');
      expect(screen.getByText('Срок прошёл')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Получено, сомони'), { target: { value: '4000' } });
      expect(screen.getByText(/Частичная оплата/)).toBeInTheDocument();
      await click(btn('Отметить полученной'));
      expect(api.receivePlanned).toHaveBeenCalledWith('p1', { accountId: 'acc-alif', date: '2026-11-14', amount: 4000 });
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(toast.success).toHaveBeenCalled();
    });

    it('больше плана и дата в будущем — кнопка недоступна', async () => {
      renderActions(plan);
      await accountsLoaded('На счёт');
      fireEvent.change(screen.getByLabelText('Получено, сомони'), { target: { value: '12000' } });
      expect(btn('Отметить полученной')).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Получено, сомони'), { target: { value: '10000' } });
      fireEvent.change(screen.getByLabelText('Когда пришли деньги'), { target: { value: '2026-11-20' } });
      expect(btn('Отметить полученной')).toBeDisabled();
      expect(screen.getByText(/Дата не может быть позже сегодняшней/)).toBeInTheDocument();
    });

    it('«Изменить сумму или срок» — updatePlanned только с изменённым', async () => {
      renderActions(plan);
      fireEvent.click(btn('Изменить сумму или срок'));
      fireEvent.change(screen.getByLabelText('Срок оплаты'), { target: { value: '2026-11-28' } });
      await click(btn('Сохранить план'));
      expect(api.updatePlanned).toHaveBeenCalledWith('p1', { dueDate: '2026-11-28' });
    });

    it('ссылка ведёт на страницу направления за месяц плана', () => {
      renderActions(plan);
      expect(screen.getByRole('link', { name: 'Открыть «Development»' })).toHaveAttribute('href', '/finance/income/development?ym=2026-11');
    });

    it('полученная: «Отменить оплату» после подтверждения — unreceivePlanned', async () => {
      const { onClose } = renderActions({ ...plan, done: true, date: '2026-11-06' });
      fireEvent.click(btn('Отменить оплату'));
      await confirm('Отменить оплату');
      await waitFor(() => expect(api.unreceivePlanned).toHaveBeenCalledWith('p1'));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it('двойной клик по «Отменить оплату» — один вопрос и один запрос', async () => {
      renderActions({ ...plan, done: true });
      // Та же кнопка дважды (16.12.2026): после первого нажатия открыт вопрос
      // с кнопкой «Отменить оплату», и поиск по имени находил две кнопки —
      // тест падал и оставлял вопрос открытым для следующих тестов.
      const cancelBtn = btn('Отменить оплату');
      fireEvent.click(cancelBtn);
      fireEvent.click(cancelBtn);
      await screen.findByRole('alertdialog');
      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
      await confirm('Отменить оплату');
      await waitFor(() => expect(api.unreceivePlanned).toHaveBeenCalledTimes(1));
    });

    it('«Оставить как есть» — ничего не отменяет', async () => {
      renderActions({ ...plan, done: true });
      fireEvent.click(btn('Отменить оплату'));
      const dialog = await screen.findByRole('alertdialog');
      await click(within(dialog).getByRole('button', { name: 'Оставить как есть' }));
      expect(api.unreceivePlanned).not.toHaveBeenCalled();
    });

    it('ошибка сервера — тост с ошибкой, карточка открыта', async () => {
      api.receivePlanned.mockRejectedValue({ response: { data: { message: 'Дата позже сегодняшней' } } });
      const { onClose } = renderActions(plan);
      await accountsLoaded('На счёт');
      await click(btn('Отметить полученной'));
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(onClose).not.toHaveBeenCalled();
      await waitFor(() => expect(btn('Отметить полученной')).not.toBeDisabled());
    });
  });

  describe('платёж банку — как «Рассрочки»', () => {
    const bank = {
      id: 'pp-b1', planId: 'b1', date: '2026-11-15', amount: 2500, type: 'expense', done: false, comment: 'Платёж банку · Алиф',
      debtId: 'd-bank', debtKind: 'bank', debtRemaining: 20000, debt: { id: 'd-bank', name: 'Кредит', kind: 'bank' },
    };

    it('счёт выбирают сами, потом receivePlanned', async () => {
      renderActions(bank);
      await accountsLoaded('С какого счёта', false);
      expect((screen.getByLabelText('С какого счёта') as HTMLSelectElement).value).toBe('');
      expect(btn('Оплатили банку')).toBeDisabled();
      fireEvent.change(screen.getByLabelText('С какого счёта'), { target: { value: 'acc-alif' } });
      await click(btn('Оплатили банку'));
      expect(api.receivePlanned).toHaveBeenCalledWith('b1', { accountId: 'acc-alif', date: '2026-11-14' });
      expect(screen.getByRole('link', { name: 'Открыть «Рассрочки»' })).toHaveAttribute('href', '/finance/expense/installments');
    });

    it('оплаченный: отмена — unreceivePlanned', async () => {
      renderActions({ ...bank, done: true, date: '2026-11-10' });
      fireEvent.click(btn('Отменить оплату'));
      await confirm('Отменить оплату');
      await waitFor(() => expect(api.unreceivePlanned).toHaveBeenCalledWith('b1'));
    });
  });

  describe('долг — как «Долги»', () => {
    const debt = { id: 'd1', name: 'Фарход', kind: 'debt', remaining: 3000 };
    const tranche = {
      id: 'pp-t1', planId: 't1', date: '2026-11-20', amount: 2000, type: 'expense', done: false, comment: 'Транш · Фарход',
      debtId: 'd1', debt, debtKind: 'debt', debtRemaining: 3000,
    };

    it('транш: «Отдать» — payDebt, не receivePlanned', async () => {
      renderActions(tranche);
      await accountsLoaded('Со счёта');
      expect((screen.getByLabelText('Сколько отдаём') as HTMLInputElement).value).toBe('2000');
      await click(btn(/^Отдать/));
      expect(api.payDebt).toHaveBeenCalledWith('d1', { amount: 2000, accountId: 'acc-alif', date: '2026-11-14' });
      expect(api.receivePlanned).not.toHaveBeenCalled();
    });

    it('больше остатка — ошибка и кнопка недоступна', async () => {
      renderActions(tranche);
      await accountsLoaded('Со счёта');
      fireEvent.change(screen.getByLabelText('Сколько отдаём'), { target: { value: '5000' } });
      expect(screen.getByText(/больше, чем осталось отдать/)).toBeInTheDocument();
      expect(btn(/^Отдать/)).toBeDisabled();
    });

    it('«Изменить план долга» открывает форму долга', () => {
      const onOpenForm = vi.fn();
      renderActions(tranche, { onOpenForm });
      fireEvent.click(btn('Изменить план долга'));
      expect(onOpenForm).toHaveBeenCalledWith({ kind: 'debt', debt });
    });

    it('«вернуть до» — тоже payDebt', async () => {
      renderActions({ id: 'due-d1', date: '2026-11-30', amount: 1000, type: 'expense', done: false, comment: 'Вернуть долг', debtId: 'd1', debt, debtKind: 'debt', debtRemaining: 1000 });
      await accountsLoaded('Со счёта');
      await click(btn(/^Отдать/));
      expect(api.payDebt).toHaveBeenCalledWith('d1', { amount: 1000, accountId: 'acc-alif', date: '2026-11-14' });
    });

    it('отданный транш: отмена — cancelDebtPayment', async () => {
      renderActions({ ...tranche, done: true, receivedTxId: 'tx9', date: '2026-11-05' });
      fireEvent.click(btn('Отменить оплату'));
      await confirm('Отменить оплату');
      await waitFor(() => expect(api.cancelDebtPayment).toHaveBeenCalledWith('d1', 'tx9'));
    });
  });

  describe('аренда и подписки — как «Аренда и подписки»', () => {
    const sub = { id: 's1', name: 'Аренда офиса', kind: 'rent', amount: 6000, dueDay: 25 };
    const rent = {
      id: 'sub-s1', date: '2026-11-25', amount: 6000, type: 'expense', done: false, comment: 'Аренда офиса',
      subscriptionId: 's1', sub, subAmount: 6000, subPaid: 0, subPaidMark: false,
    };

    it('«Оплатить» — расход со счёта (createOperation) с категорией аренды', async () => {
      const { onClose } = renderActions(rent);
      await accountsLoaded('Со счёта');
      await waitFor(() => expect(btn(/^Оплатить/)).not.toBeDisabled());
      expect((screen.getByLabelText('Дата списания') as HTMLInputElement).value).toBe('2026-11-14');
      await click(btn(/^Оплатить/));
      expect(api.createOperation).toHaveBeenCalledWith({
        type: 'expense', amount: 6000, date: '2026-11-14', accountId: 'acc-alif',
        categoryId: 'c-rent', subscriptionId: 's1', comment: 'Аренда офиса',
      });
      await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it('пока категории грузятся — «Оплатить» недоступна', async () => {
      api.categories.mockReturnValue(new Promise(() => {}));
      renderActions(rent);
      await accountsLoaded('Со счёта');
      expect(btn(/^Оплатить/)).toBeDisabled();
    });

    it('статьи не загрузились — «Оплатить» недоступна, «Повторить» загружает снова', async () => {
      api.categories.mockRejectedValueOnce(new Error('сбой'));
      renderActions(rent);
      await accountsLoaded('Со счёта');
      expect(await screen.findByText('Не удалось загрузить статьи')).toBeInTheDocument();
      expect(btn(/^Оплатить/)).toBeDisabled();
      await click(btn(/^Оплатить/));
      expect(api.createOperation).not.toHaveBeenCalled();

      // Повтор удался — кнопка доступна, расход уходит со статьёй аренды.
      await click(btn('Повторить'));
      await waitFor(() => expect(btn(/^Оплатить/)).not.toBeDisabled());
      expect(screen.queryByText('Не удалось загрузить статьи')).not.toBeInTheDocument();
      await click(btn(/^Оплатить/));
      expect(api.createOperation).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 'c-rent', subscriptionId: 's1' }));
    });

    it('нет статьи «Аренда» — «Оплатить» недоступна, подсказка', async () => {
      api.categories.mockResolvedValue([{ id: 'c-sub', key: 'subscription' }]);
      renderActions(rent);
      await accountsLoaded('Со счёта');
      expect(await screen.findByText('Нет статьи «Аренда» — без неё оплату здесь не записать.')).toBeInTheDocument();
      expect(btn(/^Оплатить/)).toBeDisabled();
    });

    it('прошлый месяц — дата по умолчанию день оплаты в нём', () => {
      renderActions({ ...rent, date: '2026-10-25' }, { ym: '2026-10' });
      expect((screen.getByLabelText('Дата списания') as HTMLInputElement).value).toBe('2026-10-25');
    });

    it('частично оплачено — по умолчанию остаток, «Доплатить»', () => {
      renderActions({ ...rent, amount: 2000, subPaid: 4000 });
      expect((screen.getByLabelText('Сумма, сомони') as HTMLInputElement).value).toBe('2000');
      expect(btn(/^Доплатить/)).toBeInTheDocument();
    });

    it('«Отметить оплаченной без списания» — markSubPaid на сегодня', async () => {
      renderActions(rent);
      await click(btn('Отметить оплаченной без списания'));
      expect(api.markSubPaid).toHaveBeenCalledWith('s1', { ym: '2026-11', date: '2026-11-14' });
    });

    it('оплаченная: отмена снимает оплаты месяца и отметку', async () => {
      renderActions({ ...rent, done: true, subPaid: 6000, subPaidMark: true, date: '2026-11-10' });
      expect(screen.getByText('Оплачено')).toBeInTheDocument();
      fireEvent.click(btn('Отменить оплату'));
      await confirm('Отменить оплату');
      await waitFor(() => expect(api.unmarkSubPaid).toHaveBeenCalledWith('s1', { ym: '2026-11' }));
      expect(api.removeMonthExpenses).toHaveBeenCalledWith({ ym: '2026-11', subscriptionId: 's1' });
    });

    it('«Изменить позицию» открывает форму позиции', () => {
      const onOpenForm = vi.fn();
      renderActions(rent, { onOpenForm });
      fireEvent.click(btn('Изменить позицию'));
      expect(onOpenForm).toHaveBeenCalledWith({ kind: 'sub', sub });
      expect(screen.getByRole('link', { name: 'Открыть «Аренда и подписки»' })).toHaveAttribute('href', '/finance/expense/rent_subs?ym=2026-11');
    });
  });

  it('зарплата — только ссылка на ведомость нужного месяца, своей выплаты нет', () => {
    renderActions({ id: 'salary-rest', date: '2026-11-14', amount: 12000, type: 'expense', done: false, salaryYm: '2026-10', comment: 'Зарплаты за окт.' });
    expect(screen.getByRole('link', { name: 'Открыть зарплату за октябрь 2026' })).toHaveAttribute('href', '/finance/expense/salary?ym=2026-10');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  describe('прогноз SMM — как «Отметить оплату» на «Доход → SMM»', () => {
    const fc = { id: 'fc-p-smm-2026-11', date: '2026-11-18', amount: 5000, type: 'income', done: false, comment: 'Chrono', direction: 'smm', projectId: 'p-smm' };

    it('плана нет — payNow частью 1 на тариф', async () => {
      api.incomeDirectionDetail.mockResolvedValue({ rows: [{ project: { id: 'p-smm', tariff: 5000 }, part1: null, part2: null, nextDue: null }] });
      renderActions(fc);
      await screen.findByRole('button', { name: 'Записать оплату' });
      await accountsLoaded('На счёт');
      expect(api.incomeDirectionDetail).toHaveBeenCalledWith('smm', '2026-11');
      await click(btn('Записать оплату'));
      expect(api.payNow).toHaveBeenCalledWith({ projectId: 'p-smm', ym: '2026-11', partNo: 1, amount: 5000, accountId: 'acc-alif', date: '2026-11-14' });
    });

    it('есть ожидаемая часть — receivePlanned на неё', async () => {
      api.incomeDirectionDetail.mockResolvedValue({ rows: [{
        project: { id: 'p-smm', tariff: 5000 },
        part1: { plannedId: 'pl-1', amount: 2500, status: 'expected', dueDate: '2026-11-18' }, part2: null, nextDue: null,
      }] });
      renderActions(fc);
      await screen.findByRole('button', { name: 'Отметить полученной' });
      await accountsLoaded('На счёт');
      await click(btn('Отметить полученной'));
      expect(api.receivePlanned).toHaveBeenCalledWith('pl-1', { accountId: 'acc-alif', date: '2026-11-14' });
    });

    it('сбой загрузки данных SMM — ошибка и «Повторить», а не «клиента нет»', async () => {
      api.incomeDirectionDetail.mockRejectedValue({ response: { data: { message: 'Сервер недоступен' } } });
      renderActions(fc);
      expect(await screen.findByText(/Не удалось загрузить данные SMM: Сервер недоступен/)).toBeInTheDocument();
      expect(screen.queryByText(/Клиента нет в таблице SMM/)).not.toBeInTheDocument();
      api.incomeDirectionDetail.mockResolvedValue({ rows: [] });
      await click(btn('Повторить'));
      expect(await screen.findByText(/Клиента нет в таблице SMM/)).toBeInTheDocument();
    });

    it('клиента нет в таблице — подсказка и ссылка', async () => {
      renderActions(fc);
      expect(await screen.findByText(/Клиента нет в таблице SMM/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Открыть «SMM»' })).toHaveAttribute('href', '/finance/income/smm?ym=2026-11');
    });
  });

  describe('прогноз обслуживания — как ячейка «Доход → Обслуживание»', () => {
    const fc = { id: 'fc-p-m-2026-11', date: '2026-11-20', amount: 3000, type: 'income', done: false, comment: 'Поддержка', direction: 'maintenance', projectId: 'p-m' };

    it('вся сумма — payNow', async () => {
      renderActions(fc);
      await accountsLoaded('На счёт');
      await click(btn('Отметить полученной'));
      expect(api.payNow).toHaveBeenCalledWith({ projectId: 'p-m', ym: '2026-11', amount: 3000, accountId: 'acc-alif', date: '2026-11-14' });
    });

    it('часть — план на тариф и «получено» на часть', async () => {
      api.createPlanned.mockResolvedValue({ id: 'new-plan' });
      renderActions(fc);
      await accountsLoaded('На счёт');
      fireEvent.change(screen.getByLabelText('Получено, сомони'), { target: { value: '1000' } });
      await click(btn('Отметить полученной'));
      expect(api.createPlanned).toHaveBeenCalledWith({ projectId: 'p-m', ym: '2026-11', amount: 3000, dueDate: '2026-11-20' });
      await waitFor(() => expect(api.receivePlanned).toHaveBeenCalledWith('new-plan', { accountId: 'acc-alif', date: '2026-11-14', amount: 1000 }));
    });

    it('часть: план создан, а «получено» упало — карточка закрывается (повтор не создаст второй план)', async () => {
      api.createPlanned.mockResolvedValue({ id: 'new-plan' });
      api.receivePlanned.mockRejectedValue({ response: { data: { message: 'Сбой' } } });
      const { onClose } = renderActions(fc);
      await accountsLoaded('На счёт');
      fireEvent.change(screen.getByLabelText('Получено, сомони'), { target: { value: '1000' } });
      await click(btn('Отметить полученной'));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(toast.error).toHaveBeenCalled();
    });
  });

  describe('рассрочка сотрудника — как окно месяца в «Рассрочках»', () => {
    const entry = (over: any = {}) => ({
      ym: '2026-11', date: '2026-12-10', amount: 500, paid: 0, outstanding: 500, status: 'planned', frozen: false, custom: false,
      cash: 0, withheld: 0, marked: false, paymentIds: [], paidAt: null, ...over,
    });
    const instRow = (method: string, e: any, payments: any[] = []) => ({
      installment: { id: 'i1', method, monthlyAmount: 500, marks: {}, payments }, remaining: 3000, done: false, schedule: [e],
    });
    const item = (method: string) => ({
      id: 'inst-i1-2026-11', date: '2026-12-10', amount: 500, type: 'note', done: false, comment: 'Рассрочка · Фарзона',
      installmentId: 'i1', installmentYm: '2026-11', installmentMethod: method,
    });

    it('из зарплаты — «✓ Получил» ставит отметку', async () => {
      api.installments.mockResolvedValue({ rows: [instRow('salary', entry())], latestOpenYm: '2026-11' });
      renderActions(item('salary'));
      await click(await screen.findByRole('button', { name: '✓ Получил' }));
      expect(api.setInstallmentMark).toHaveBeenCalledWith('i1', { ym: '2026-11', on: true });
    });

    it('удержано, но не отмечено — статус «На рассрочку» и «✓ Получил»', async () => {
      api.installments.mockResolvedValue({ rows: [instRow('salary', entry({ status: 'done', frozen: true, received: false, outstanding: 0 }))], latestOpenYm: '2026-12' });
      renderActions({ ...item('salary'), done: true });
      expect(await screen.findByText('На рассрочку')).toBeInTheDocument();
      expect(btn('✓ Получил')).toBeInTheDocument();
    });

    it('из зарплаты — сумма месяца меняется, пока месяц открыт', async () => {
      api.installments.mockResolvedValue({ rows: [instRow('salary', entry())], latestOpenYm: '2026-11' });
      renderActions(item('salary'));
      fireEvent.click(await screen.findByRole('button', { name: 'Изменить сумму месяца' }));
      fireEvent.change(screen.getByLabelText('Удержать из зарплаты за ноябрь'), { target: { value: '800' } });
      await click(btn('Сохранить сумму'));
      expect(api.setInstallmentMonth).toHaveBeenCalledWith('i1', { ym: '2026-11', amount: 800 });
    });

    it('платит отдельно — платёж на выбранный счёт', async () => {
      api.installments.mockResolvedValue({ rows: [instRow('separate', entry())], latestOpenYm: '2026-11' });
      renderActions({ ...item('separate'), type: 'income' });
      await screen.findByLabelText('Куда пришли деньги');
      await waitFor(() => expect(screen.getAllByRole('option', { name: /Алиф/ }).length).toBe(1));
      expect(btn(/^Получено/)).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Куда пришли деньги'), { target: { value: 'acc-alif' } });
      await click(btn(/^Получено/));
      expect(api.addInstallmentPayment).toHaveBeenCalledWith('i1', { amount: 500, date: '2026-11-14', accountId: 'acc-alif', ym: '2026-11' });
    });

    it('платит отдельно — перенос даты', async () => {
      api.installments.mockResolvedValue({ rows: [instRow('separate', entry())], latestOpenYm: '2026-11' });
      renderActions({ ...item('separate'), type: 'income' });
      fireEvent.click(await screen.findByRole('button', { name: 'Перенести дату' }));
      fireEvent.change(screen.getByLabelText('Дата платежа'), { target: { value: '2026-12-15' } });
      await click(btn('Сохранить дату'));
      expect(api.setInstallmentDue).toHaveBeenCalledWith('i1', { ym: '2026-11', date: '2026-12-15' });
    });

    it('отмена полученного платежа — removeInstallmentPayment после подтверждения', async () => {
      api.installments.mockResolvedValue({
        rows: [instRow('separate', entry({ paymentIds: ['pay1'], paid: 200, outstanding: 300 }), [{ id: 'pay1', amount: 200, date: '2026-11-05', txId: 'tx1' }])],
        latestOpenYm: '2026-11',
      });
      renderActions({ ...item('separate'), type: 'income' });
      fireEvent.click(await screen.findByRole('button', { name: /^Отменить получение/ }));
      await confirm('Отменить получение');
      await waitFor(() => expect(api.removeInstallmentPayment).toHaveBeenCalledWith('i1', 'pay1'));
    });
  });

  describe('обычная операция и «Прочее» — форма операции', () => {
    const tx = { id: 't5', type: 'expense', amount: 800, date: '2026-11-20', status: 'planned', comment: 'Хостинг' };

    it('«Изменить операцию» открывает форму операции', () => {
      const onOpenForm = vi.fn();
      renderActions({ id: 'tx-t5', date: '2026-11-20', amount: 800, type: 'expense', done: false, comment: 'Хостинг', tx }, { onOpenForm });
      fireEvent.click(btn('Изменить операцию'));
      expect(onOpenForm).toHaveBeenCalledWith({ kind: 'tx', tx });
    });

    it('операция из архива Notion не меняется', () => {
      renderActions({ id: 'tx-t5', date: '2026-05-20', amount: 800, type: 'expense', done: true, tx: { ...tx, source: 'notion' } }, { onOpenForm: vi.fn() });
      expect(screen.queryByRole('button', { name: 'Изменить операцию' })).not.toBeInTheDocument();
      expect(screen.getByText(/архива Notion/)).toBeInTheDocument();
    });

    it('«Прочее» — каждую операцию можно открыть', () => {
      const onOpenForm = vi.fn();
      const a = { id: 'm1', amount: 120, comment: 'Вода', status: 'completed' };
      const b = { id: 'm2', amount: 90, comment: 'Такси', status: 'completed' };
      renderActions({ id: 'misc-2026-11-12', date: '2026-11-12', amount: 210, type: 'expense', done: true, txs: [a, b] }, { onOpenForm });
      const list = screen.getByRole('list', { name: 'Операции дня' });
      fireEvent.click(within(list).getByRole('button', { name: /Такси/ }));
      expect(onOpenForm).toHaveBeenCalledWith({ kind: 'tx', tx: b });
    });
  });
});
