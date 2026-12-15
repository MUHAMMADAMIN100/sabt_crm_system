import { FinanceService } from './finance.service';
import {
  FinanceTransaction,
  FinanceTxStatus,
  FinanceTxType,
} from './finance-transaction.entity';
import {
  repairFinanceSalaryHistory,
  salaryForFinanceMonth,
  workedInFinanceMonth,
} from './finance-calculations';
import {
  NOTION_CONFIRMED_SALARY_HISTORY,
  NOTION_PAYROLL_HISTORY,
} from './notion-snapshot.data';
import {
  NOTION_HISTORY_TOTALS,
  NOTION_HISTORY_TRANSACTIONS,
} from './notion-history.data';
import { FinanceAccount } from './entities/finance-account.entity';
import { FinanceCategory } from './entities/finance-category.entity';
import { FinanceProject } from './entities/finance-project.entity';
import { FinanceEmployee } from './entities/finance-employee.entity';
import { FinanceSubscription } from './entities/finance-subscription.entity';
import { FinanceDebt } from './entities/finance-debt.entity';
import { FinancePlannedPayment } from './entities/finance-planned-payment.entity';
import { FinanceAsset } from './entities/finance-asset.entity';
import { FinanceBackup } from './entities/finance-backup.entity';
import { FinanceForecastAdjustment } from './entities/finance-forecast-adjustment.entity';
import { FinanceActivity } from './entities/finance-activity.entity';
import { FinancePayrollPeriod } from './entities/finance-payroll-period.entity';
import { FinanceInstallment } from './entities/finance-installment.entity';

// Как maps() в сервисе: долги без банковских — realDebts, подписки — sub.
const emptyMaps = {
  accounts: [],
  categories: [],
  projects: [],
  employees: [],
  subscriptions: [],
  debts: [],
  realDebts: [],
  acc: new Map(),
  cat: new Map(),
  proj: new Map(),
  emp: new Map(),
  sub: new Map(),
  debt: new Map(),
};

const repository = () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  count: jest.fn(),
  create: jest.fn((value) => value),
  save: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  createQueryBuilder: jest.fn(),
});

function transaction(
  overrides: Partial<FinanceTransaction>,
): FinanceTransaction {
  return {
    id: Math.random().toString(36),
    type: FinanceTxType.EXPENSE,
    amount: 0,
    date: '2026-07-01',
    status: FinanceTxStatus.COMPLETED,
    accountId: null,
    fromAccountId: null,
    toAccountId: null,
    categoryId: null,
    projectId: null,
    employeeId: null,
    debtId: null,
    subscriptionId: null,
    salaryYm: null,
    comment: null,
    source: null,
    externalId: null,
    affectsBalance: true,
    ...overrides,
  } as FinanceTransaction;
}

describe('FinanceService correctness', () => {
  let service: FinanceService;
  let txRepo: ReturnType<typeof repository>;
  let accountRepo: ReturnType<typeof repository>;
  let categoryRepo: ReturnType<typeof repository>;
  let projectRepo: ReturnType<typeof repository>;
  let employeeRepo: ReturnType<typeof repository>;
  let subscriptionRepo: ReturnType<typeof repository>;
  let debtRepo: ReturnType<typeof repository>;
  let plannedPaymentRepo: ReturnType<typeof repository>;
  let assetRepo: ReturnType<typeof repository>;
  let backupRepo: ReturnType<typeof repository>;
  let forecastAdjustmentRepo: ReturnType<typeof repository>;
  let activityRepo: ReturnType<typeof repository>;
  let payrollPeriodRepo: ReturnType<typeof repository>;
  let installmentRepo: ReturnType<typeof repository>;
  let dataSource: { transaction: jest.Mock };
  let managerQuery: jest.Mock;

  beforeEach(() => {
    txRepo = repository();
    accountRepo = repository();
    categoryRepo = repository();
    projectRepo = repository();
    employeeRepo = repository();
    subscriptionRepo = repository();
    debtRepo = repository();
    plannedPaymentRepo = repository();
    assetRepo = repository();
    backupRepo = repository();
    forecastAdjustmentRepo = repository();
    activityRepo = repository();
    payrollPeriodRepo = repository();
    installmentRepo = repository();
    payrollPeriodRepo.findOne.mockImplementation(async (options: any) => {
      const ym = options?.where?.ym;
      const status = options?.where?.status;
      if (status === 'open') return null;
      return ym ? {
        ym, status: 'open', closedAt: null, closedById: null, reopenedAt: null,
      } : null;
    });
    payrollPeriodRepo.save.mockImplementation(async (value: any) => value);
    managerQuery = jest.fn().mockResolvedValue([]);
    dataSource = {
      transaction: jest.fn(async (...args: any[]) => {
        const callback = args[args.length - 1];
        return callback({
          query: managerQuery,
          getRepository: (entity: any) => {
            const repos = new Map<any, any>([
              [FinanceTransaction, txRepo],
              [FinanceAccount, accountRepo],
              [FinanceCategory, categoryRepo],
              [FinanceProject, projectRepo],
              [FinanceEmployee, employeeRepo],
              [FinanceSubscription, subscriptionRepo],
              [FinanceDebt, debtRepo],
              [FinancePlannedPayment, plannedPaymentRepo],
              [FinanceAsset, assetRepo],
              [FinanceBackup, backupRepo],
              [FinanceForecastAdjustment, forecastAdjustmentRepo],
              [FinanceActivity, activityRepo],
              [FinancePayrollPeriod, payrollPeriodRepo],
              [FinanceInstallment, installmentRepo],
            ]);
            return repos.get(entity);
          },
        });
      }),
    };

    service = new FinanceService(
      txRepo as any,
      accountRepo as any,
      categoryRepo as any,
      projectRepo as any,
      employeeRepo as any,
      subscriptionRepo as any,
      debtRepo as any,
      plannedPaymentRepo as any,
      assetRepo as any,
      backupRepo as any,
      forecastAdjustmentRepo as any,
      payrollPeriodRepo as any,
      // Штрафы за опоздания и Telegram добавились в сервис позже теста.
      { find: jest.fn().mockResolvedValue([]), findOne: jest.fn().mockResolvedValue(null), save: jest.fn(async (v: any) => v) } as any,
      dataSource as any,
      {} as any,
      { sendToUser: jest.fn().mockResolvedValue(undefined), appUrl: 'https://crm.test' } as any,
    );
  });

  async function payoutHistory(
    employee: Record<string, any>,
    transactions: FinanceTransaction[],
  ) {
    employeeRepo.findOne.mockResolvedValue({
      id: 'employee-1', name: 'Сотрудник', salary: 5_000,
      hireDate: '2026-03-01', terminationDate: null, status: 'active',
      employmentHistory: null, salaryHistory: { '2026-03': 5_000 },
      salarySnapshots: null, legacyPayrollHistory: null,
      advances: null, bonuses: null, fines: null,
      ...employee,
    });
    jest.spyOn(service as any, 'maps').mockResolvedValue(emptyMaps);
    txRepo.find.mockResolvedValue(transactions);
    return service.employeePayoutHistory('employee-1', 0);
  }

  it('subtracts only posted partial subscription payments from the monthly obligation', async () => {
    jest.spyOn(service as any, 'maps').mockResolvedValue(emptyMaps);
    jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([]);

    txRepo.find
      .mockResolvedValueOnce([
        transaction({ amount: 40, subscriptionId: 'sub-1' }),
        transaction({ amount: 60, subscriptionId: 'sub-1', status: FinanceTxStatus.PENDING }),
        transaction({ amount: 100, subscriptionId: 'sub-1', status: FinanceTxStatus.CANCELLED }),
      ])
      .mockResolvedValueOnce([]);
    subscriptionRepo.find.mockResolvedValue([{
      id: 'sub-1',
      name: 'Сервис',
      amount: 100,
      active: true,
      paidMarks: null,
    }]);
    plannedPaymentRepo.find.mockResolvedValue([]);

    const result = await service.expenseSummary('2026-07');

    expect(result.subscriptions).toMatchObject({
      monthly: 100,
      spent: 40,
      paidCount: 0,
      toPay: 60,
    });
  });

  it('counts on the overview only subscriptions live in the month, like the expense page', async () => {
    const subs = [
      { id: 'rent', name: 'Аренда', amount: 6_000, active: true, dueDate: null, endDate: null, paidMarks: null },
      { id: 'ended', name: 'Подписка', amount: 500, active: true, dueDate: null, endDate: '2026-10-31', paidMarks: null },
      { id: 'future', name: 'Сервис', amount: 300, active: true, dueDate: '2026-12-05', endDate: null, paidMarks: null },
    ];
    // Расчёт месяца берёт подписки из справочников (maps), «Регулярные / мес» — из таблицы:
    // в проде это одни и те же строки, в тесте подставляем их в оба места (16.12.2026).
    jest.spyOn(service as any, 'maps').mockResolvedValue({
      ...emptyMaps,
      subscriptions: subs,
      sub: new Map(subs.map(x => [x.id, x])),
    });
    jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([]);
    jest.spyOn(service as any, 'installmentsByEmployee').mockResolvedValue(new Map());
    txRepo.find.mockResolvedValue([]);
    plannedPaymentRepo.find.mockResolvedValue([]);
    assetRepo.find.mockResolvedValue([]);
    subscriptionRepo.find.mockResolvedValue(subs);

    // Ноябрь — текущий месяц: аренда ещё не оплачена, она в «осталось».
    jest.useFakeTimers().setSystemTime(new Date('2026-11-20T07:00:00Z'));
    (dataSource as any).query = jest.fn().mockResolvedValue([]);
    try {
      const overview = await service.overview('2026-11');
      const expense = await service.expenseSummary('2026-11');

      // Ноябрь: действует только аренда — 6 000, и на «Обзоре», и на «Расходе».
      expect(overview.stats.subsMonthly).toBe(6_000);
      expect(overview.expensePlan.find(x => x.group === 'rent_subs')?.plan).toBe(6_000);
      expect(expense.subscriptions.monthly).toBe(6_000);
      expect(expense.month.lines.rent.total).toBe(6_000);
    } finally {
      jest.useRealTimers();
    }
  });

  it('uses the requested month for debt dueMonth', async () => {
    const debt = {
      id: 'debt-1',
      totalAmount: 500,
      paidBefore: 0,
      monthlyPayment: 100,
    };
    jest.spyOn(service as any, 'maps').mockResolvedValue({
      ...emptyMaps,
      debts: [debt],
      realDebts: [debt],
      debt: new Map([[debt.id, debt]]),
    });
    jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([]);

    txRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    subscriptionRepo.find.mockResolvedValue([]);
    plannedPaymentRepo.find.mockResolvedValue([
      { id: 'june', debtId: debt.id, ym: '2026-06', amount: 75, status: 'expected' },
      { id: 'july', debtId: debt.id, ym: '2026-07', amount: 100, status: 'expected' },
    ]);

    const result = await service.expenseSummary('2026-06');

    expect(result.debts.dueMonth).toBe(75);
  });

  // «Расход» (11.12.2026, владелец: «на карточке одна зарплата, внутри
  // другая, на графике третья»): зарплата месяца — ведомость прошлого месяца,
  // одно правило для карточки, ведомости, «Всего», графика и периода.
  describe('«Расход»: один расчёт месяца', () => {
    const emp = {
      id: 'e1', name: 'Сотрудник', role: 'designer', userId: null, category: null,
      salary: 5_000, hireDate: '2026-03-01', terminationDate: null, status: 'active',
      employmentHistory: null, salaryHistory: { '2026-03': 5_000 }, salarySnapshots: null,
      advances: null, bonuses: null, fines: null, vacations: null,
    };
    const sub = { id: 'sub-1', name: 'Аренда', amount: 1_000, active: true, dueDate: null, endDate: null, paidMarks: null };
    const txs = [
      // Октябрь: аванс в октябре, доплата 10 ноября, 500 ещё не выдали.
      transaction({ id: 'adv-oct', amount: 2_000, employeeId: 'e1', date: '2026-10-20', salaryYm: '2026-10', comment: 'Аванс' }),
      transaction({ id: 'pay-oct', amount: 2_500, employeeId: 'e1', date: '2026-11-10', salaryYm: '2026-10', comment: 'Зарплата' }),
      // Аванс за ноябрь — это уже «Расход» декабря.
      transaction({ id: 'adv-nov', amount: 1_000, employeeId: 'e1', date: '2026-11-20', salaryYm: '2026-11', comment: 'Аванс' }),
      transaction({ id: 'rent-nov', amount: 400, subscriptionId: 'sub-1', date: '2026-11-05' }),
      transaction({ id: 'other-nov', amount: 300, date: '2026-11-12' }),
    ];

    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-25T07:00:00Z'));
      jest.spyOn(service as any, 'maps').mockResolvedValue({
        ...emptyMaps,
        employees: [emp], emp: new Map([[emp.id, emp]]),
        subscriptions: [sub], sub: new Map([[sub.id, sub]]),
      });
      jest.spyOn(service as any, 'installmentsByEmployee').mockResolvedValue(new Map());
      // Как SQL salaryTxForMonth: месяц начисления, у старых — по дате.
      jest.spyOn(service as any, 'salaryTxForMonth').mockImplementation(async (ym: any) =>
        txs.filter(t => t.employeeId && (t.salaryYm === ym || (!t.salaryYm && t.date.startsWith(ym)))));
      txRepo.find.mockImplementation(async (options: any) => {
        const range = options?.where?.date;
        if (!range) return txs;
        const [from, to] = range.value ?? range._value;
        return txs.filter(t => t.date >= from && t.date <= to);
      });
      employeeRepo.find.mockResolvedValue([emp]);
      subscriptionRepo.find.mockResolvedValue([sub]);
      plannedPaymentRepo.find.mockResolvedValue([]);
      (dataSource as any).query = jest.fn().mockResolvedValue([]);
    });
    afterEach(() => jest.useRealTimers());

    it('карточка «Зарплата» = ведомость прошлого месяца (выплачено + к выплате), а не деньги по дате', async () => {
      const summary = await service.expenseSummary('2026-11');
      const payroll = await service.expenseDetail('salary', '2026-10') as any;

      // Было: по дате в ноябре 2 500 + 1 000 = 3 500. Стало: за октябрь 5 000.
      expect(summary.salary).toMatchObject({ payrollYm: '2026-10', payDate: '2026-11-10', paid: 4_500, toPay: 500, total: 5_000 });
      expect(summary.month.lines.salary).toEqual({ fact: 4_500, left: 500, total: 5_000 });
      expect(payroll.cards.paid).toBe(summary.salary.paid);
      expect(payroll.cards.toPay).toBe(summary.salary.toPay);
      expect(payroll.cards.paid + payroll.cards.toPay).toBe(summary.month.lines.salary.total);
    });

    it('«Всего расходов» = сумма карточек', async () => {
      const { month } = await service.expenseSummary('2026-11');
      expect(month.lines.rent).toEqual({ fact: 400, left: 600, total: 1_000 });
      expect(month.lines.other).toEqual({ fact: 300, left: 0, total: 300 });
      expect(month.total).toEqual({ fact: 5_200, left: 1_100, total: 6_300 });
      const sum = Object.values(month.lines).reduce((acc: number, l: any) => acc + l.total, 0);
      expect(month.total.total).toBe(sum);
    });

    it('зарплата вне ведомости (без сотрудника, уволенному) — в карточке отдельно, деньги не теряются', async () => {
      const extra = [
        // Выплата за октябрь сотруднику, которого нет в октябрьской ведомости.
        transaction({ id: 'gone', amount: 100, employeeId: 'fired', date: '2026-11-15', salaryYm: '2026-10', comment: 'Зарплата' }),
        // Категория «Зарплата» без сотрудника — по дате.
        transaction({ id: 'no-emp', amount: 50, categoryId: 'cat-salary', date: '2026-11-16' }),
      ];
      const all = [...txs, ...extra];
      txRepo.find.mockImplementation(async (options: any) => {
        const range = options?.where?.date;
        if (!range) return all;
        const [from, to] = range.value;
        return all.filter(t => t.date >= from && t.date <= to);
      });
      const cat = { id: 'cat-salary', key: 'salary', name: 'Зарплата' };
      jest.spyOn(service as any, 'maps').mockResolvedValue({
        ...emptyMaps,
        employees: [emp], emp: new Map([[emp.id, emp]]),
        subscriptions: [sub], sub: new Map([[sub.id, sub]]),
        categories: [cat], cat: new Map([[cat.id, cat]]),
      });

      const summary = await service.expenseSummary('2026-11');
      const payroll = await service.expenseDetail('salary', '2026-10') as any;

      expect(summary.salary.outsidePayroll).toBe(150);
      expect(summary.month.lines.salary).toEqual({ fact: 4_650, left: 500, total: 5_150 });
      // Ведомость — без них; на карточке они отдельной строкой «вне ведомости».
      expect(payroll.cards.paid + payroll.cards.toPay + summary.salary.outsidePayroll).toBe(summary.month.lines.salary.total);
      expect(summary.month.lines.other.total).toBe(300);
    });

    // «Обзор» (16.12.2026, владелец: «за ноябрь плачу 10 декабря… чтобы
    // цифры совпадали»): «Расход по статьям» — тот же расчёт месяца.
    it('«Обзор»: «Расход по статьям» = карточки «Расхода», зарплата со счетов разложена по ведомостям', async () => {
      assetRepo.find.mockResolvedValue([]);
      const overview: any = await service.overview('2026-11');
      const { month } = await service.expenseSummary('2026-11');
      const row = (g: string) => overview.expensePlan.find((x: any) => x.group === g);

      // Было: зарплата «потрачено 3 500 / план 5 000» — деньги ноября по дате
      // против ведомости ноября (её выдадут 10 декабря). Стало: ведомость за
      // октябрь, как карточка «Расхода»: выплачено 4 500 из 5 000.
      expect(row('salary')).toEqual({ group: 'salary', plan: 5_000, fact: 4_500 });
      expect(row('rent_subs')).toEqual({ group: 'rent_subs', plan: month.lines.rent.total, fact: month.lines.rent.fact });
      expect(row('debts')).toEqual({ group: 'debts', plan: month.lines.debts.total, fact: month.lines.debts.fact });
      expect(row('installments')).toEqual({ group: 'installments', plan: month.lines.installments.total, fact: month.lines.installments.fact });
      expect(row('other')).toEqual({ group: 'other', plan: month.lines.other.total, fact: month.lines.other.fact });
      expect(overview.expenseMonth).toMatchObject({ payrollYm: '2026-10', payDate: '2026-11-10', total: month.total });

      // Со счетов на зарплату в ноябре — 3 500: за октябрь 2 500 и аванс за
      // ноябрь 1 000; ещё 2 000 за октябрь выдали авансом в октябре.
      expect(overview.stats.salaryCash).toMatchObject({ total: 3_500, payrollYm: '2026-10', forPayroll: 2_500, ahead: 1_000, other: 0, payrollPaidBefore: 2_000 });
      // Ведомость ноября (выдадут 10 декабря): всего 5 000, авансом 1 000.
      expect(overview.stats).toMatchObject({ salaryPlan: 5_000, salaryAccruedPaid: 1_000, salaryToPay: 4_000 });
    });

    it('подписка «оплачена без списания» — в «оплачено» карточки, в окне разбивки и в «Всего»', async () => {
      const marked = { ...sub, id: 'sub-2', name: 'Capcut', amount: 100, paidMarks: [{ ym: '2026-11', date: '2026-11-10' }] };
      jest.spyOn(service as any, 'maps').mockResolvedValue({
        ...emptyMaps,
        employees: [emp], emp: new Map([[emp.id, emp]]),
        subscriptions: [sub, marked], sub: new Map([[sub.id, sub], [marked.id, marked]]),
      });
      subscriptionRepo.find.mockResolvedValue([sub, marked]);
      const summary = await service.expenseSummary('2026-11');
      // Было: 1 000 (100 с. Capcut не было ни в «оплачено», ни в «осталось»).
      expect(summary.month.lines.rent).toEqual({ fact: 500, left: 600, total: 1_100 });
      expect(summary.subscriptions).toMatchObject({ monthly: 1_100, outside: 100 });
      const hover = await service.breakdown('2026-11', 'group', 'rent_subs');
      expect(hover.total).toBe(500);
      expect(hover.items.map((x: any) => x.label)).toContain('Capcut · без списания');
    });

    it('график и период — те же числа, что карточки', async () => {
      const { month } = await service.expenseSummary('2026-11');
      const chart = await service.expenseChart('2026-11', 0);
      const row = chart.rows.find(r => r.ym === '2026-11')!;
      for (const [key, line] of Object.entries(month.lines) as Array<[string, any]>) {
        expect({ key, fact: row.fact[key], left: row.left[key] }).toEqual({ key, fact: line.fact, left: line.left });
      }
      expect(row.payrollYm).toBe('2026-10');

      const plan = await service.expensePlan(3);
      expect(plan.rows[0]).toMatchObject({ ym: '2026-11', salary: 500, rent: 600, total: month.total.left });
    });
  });

  it('excludes future, pending and cancelled transactions from the current account balance', async () => {
    accountRepo.find.mockResolvedValue([{
      id: 'account-1',
      key: 'cash',
      name: 'Наличные',
      startBalance: 100,
      position: 0,
      createdAt: new Date('2020-01-01'),
    }]);
    txRepo.find.mockResolvedValue([
      transaction({ type: FinanceTxType.INCOME, amount: 50, accountId: 'account-1', date: '2000-01-01' }),
      transaction({ type: FinanceTxType.EXPENSE, amount: 10, accountId: 'account-1', date: '2000-01-02' }),
      transaction({ type: FinanceTxType.INCOME, amount: 20, accountId: 'account-1', date: '2000-01-03', status: null as any }),
      transaction({ type: FinanceTxType.INCOME, amount: 500, accountId: 'account-1', date: '2000-01-04', status: FinanceTxStatus.PENDING }),
      transaction({ type: FinanceTxType.INCOME, amount: 500, accountId: 'account-1', date: '2000-01-05', status: FinanceTxStatus.CANCELLED }),
      transaction({ type: FinanceTxType.INCOME, amount: 1000, accountId: 'account-1', date: '2999-01-01' }),
      transaction({
        type: FinanceTxType.INCOME,
        amount: 9_000,
        accountId: 'account-1',
        date: '1999-01-01',
        source: 'notion',
        externalId: 'historical-income',
        affectsBalance: false,
      }),
      transaction({
        type: FinanceTxType.EXPENSE,
        amount: 8_000,
        accountId: 'account-1',
        date: '1999-01-02',
        source: 'notion',
        externalId: 'historical-expense',
        affectsBalance: false,
      }),
    ]);

    const result = await service.accountsBalances();

    expect(result.perAccount[0]).toMatchObject({
      income: 70,
      expense: 10,
      balance: 160,
    });
    expect(result.total.balance).toBe(160);
  });

  it('rejects a new salary payment in a globally closed payroll period', async () => {
    payrollPeriodRepo.findOne.mockResolvedValue({
      ym: '2026-07', status: 'closed', closedAt: new Date(), closedById: 'owner',
      reopenedAt: null,
    });

    await expect(service.createOperation({
      type: FinanceTxType.EXPENSE,
      amount: 500,
      date: '2026-08-10',
      salaryYm: '2026-07',
      accountId: 'account-1',
      employeeId: 'employee-1',
    })).rejects.toThrow('Зарплатный период 2026-07 закрыт');

    expect(txRepo.save).not.toHaveBeenCalled();
  });

  it('rejects payroll field edits in a globally closed period', async () => {
    payrollPeriodRepo.findOne.mockResolvedValue({
      ym: '2026-07', status: 'closed', closedAt: new Date(), closedById: 'owner',
      reopenedAt: null,
    });
    employeeRepo.findOne.mockResolvedValue({ id: 'employee-1', salarySnapshots: null });

    await expect(service.setEmployeeFine('employee-1', {
      ym: '2026-07', amount: 100,
    })).rejects.toThrow('Зарплатный период 2026-07 закрыт');
  });

  it('rejects editing and cancelling a salary transaction in a closed period', async () => {
    payrollPeriodRepo.findOne.mockResolvedValue({
      ym: '2026-07', status: 'closed', closedAt: new Date(), closedById: 'owner',
      reopenedAt: null,
    });
    const salaryTx = transaction({
      id: 'salary-closed', employeeId: 'employee-1', salaryYm: '2026-07',
      accountId: 'account-1', amount: 500,
    });
    txRepo.findOne.mockResolvedValue(salaryTx);

    await expect(service.updateTransaction(salaryTx.id, { amount: 600 }))
      .rejects.toThrow('Зарплатный период 2026-07 закрыт');
    await expect(service.removeTransaction(salaryTx.id))
      .rejects.toThrow('Зарплатный период 2026-07 закрыт');

    expect(txRepo.update).not.toHaveBeenCalled();
    expect(txRepo.save).not.toHaveBeenCalled();
  });

  it('keeps the previous month primary after the 10th until it is closed', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-12T07:00:00Z'));
    try {
      payrollPeriodRepo.findOne.mockImplementation(async (options: any) => {
        if (options?.where?.ym === '2026-07') return {
          ym: '2026-07', status: 'open', closedAt: null,
          closedById: null, reopenedAt: null,
        };
        if (options?.where?.ym === '2026-08') return {
          ym: '2026-08', status: 'open', closedAt: null,
          closedById: null, reopenedAt: null,
        };
        return null;
      });

      await expect(service.salaryPeriodState()).resolves.toMatchObject({
        ym: '2026-07', status: 'open', latestOpenYm: '2026-07',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('income chart: past — received, current — received + waiting, future — plan by the calendar rules', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-13T07:00:00Z'));
    try {
      const smm = {
        id: 'p-smm', name: 'Chrono', direction: 'smm', tariff: 5_000, contractDate: '2026-06-05',
        cycleAnchor: null, archived: false, status: 'active', retentionMonths: null,
      };
      const dev = {
        id: 'p-dev', name: 'Сайт', direction: 'development', tariff: 30_000, contractDate: '2026-10-01',
        cycleAnchor: null, archived: false, status: 'active', retentionMonths: null,
      };
      const paused = { ...smm, id: 'p-pause', name: 'Пауза', status: 'paused' };
      jest.spyOn(service as any, 'maps').mockResolvedValue({
        ...emptyMaps, projects: [smm, dev, paused],
        proj: new Map<string, any>([[smm.id, smm], [dev.id, dev], [paused.id, paused]]),
      });
      txRepo.find.mockResolvedValue([
        transaction({ type: FinanceTxType.INCOME, amount: 5_000, date: '2026-10-05', projectId: 'p-smm' }),
        transaction({ type: FinanceTxType.INCOME, amount: 10_000, date: '2026-11-02', projectId: 'p-dev' }),
        // Отменённая не считается.
        transaction({ type: FinanceTxType.INCOME, amount: 99_000, date: '2026-11-03', projectId: 'p-dev', status: FinanceTxStatus.CANCELLED }),
        // Будущая дата — ещё не пришла, но ждём.
        transaction({ type: FinanceTxType.INCOME, amount: 7_000, date: '2026-11-25', projectId: 'p-dev' }),
      ]);
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'pp1', projectId: 'p-dev', ym: '2026-12', partNo: 2, status: 'expected', dueDate: '2026-12-10', amount: 13_000, receivedTxId: null },
      ]);

      const res = await service.incomeChart('2026-11');
      const row = (ym: string) => res.rows.find((r: any) => r.ym === ym)!;

      expect(res.from).toBe('2026-10'); // раньше первого дохода CRM не начинаем
      expect(res.rows).toHaveLength(12);
      expect(row('2026-10')).toMatchObject({ kind: 'fact', fact: { smm: 5_000, development: 0 }, left: { smm: 0 } });
      // Ноябрь: разработка пришла 10 000 и ждём 7 000; SMM — прогноз по тарифу (срок 5-го прошёл).
      expect(row('2026-11')).toMatchObject({
        kind: 'current', fact: { smm: 0, development: 10_000 }, left: { smm: 5_000, development: 7_000 },
      });
      // Декабрь: плановая оплата разработки и тариф SMM; проект на паузе не прогнозируем.
      expect(row('2026-12')).toMatchObject({ kind: 'plan', fact: { smm: 0 }, left: { smm: 5_000, development: 13_000, design: 0, maintenance: 0 } });
    } finally {
      jest.useRealTimers();
    }
  });

  describe('«Доход» — обслуживание: получено и ждём одинаково везде (11.12.2026)', () => {
    // Владелец 11.12.2026: «обслуживание — суммы платят, а здесь 0 сомони».
    // Сайт A оплачен в «Транзакциях» без плана; сайт B за ноябрь заплатил
    // 2 декабря (через «Получено» — план ноября), за декабрь ещё нет; ещё
    // 200 с. «Обслуживание» без сайта; сайт C на паузе.
    const siteA = { id: 'A', name: 'Сайт A', direction: 'maintenance', tariff: 500, contractDate: '2026-06-20', cycleAnchor: null, archived: false, status: 'active', retentionMonths: null };
    const siteB = { id: 'B', name: 'Сайт B', direction: 'maintenance', tariff: 300, contractDate: '2026-09-10', cycleAnchor: null, archived: false, status: 'active', retentionMonths: null };
    const siteC = { id: 'C', name: 'Сайт C', direction: 'maintenance', tariff: 900, contractDate: '2026-06-01', cycleAnchor: null, archived: false, status: 'paused', retentionMonths: null };
    const maintCat = { id: 'c-m', key: 'maintenance', name: 'Обслуживание' };

    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-11T07:00:00Z'));
      jest.spyOn(service as any, 'maps').mockResolvedValue({
        ...emptyMaps, projects: [siteA, siteB, siteC], categories: [maintCat],
        proj: new Map<string, any>([[siteA.id, siteA], [siteB.id, siteB], [siteC.id, siteC]]),
        cat: new Map<string, any>([[maintCat.id, maintCat]]),
      });
      txRepo.find.mockResolvedValue([
        transaction({ id: 'tx-a', type: FinanceTxType.INCOME, amount: 500, date: '2026-12-05', projectId: 'A', categoryId: 'c-m' }),
        transaction({ id: 'tx-b', type: FinanceTxType.INCOME, amount: 300, date: '2026-12-02', projectId: 'B', categoryId: 'c-m' }),
        transaction({ id: 'tx-free', type: FinanceTxType.INCOME, amount: 200, date: '2026-12-08', categoryId: 'c-m' }),
      ]);
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'pp-b-nov', projectId: 'B', ym: '2026-11', partNo: 1, status: 'received', dueDate: null, amount: 300, receivedTxId: 'tx-b' },
      ]);
    });
    afterEach(() => jest.useRealTimers());

    it('страница «Обслуживание»: оплата из журнала закрывает месяц, «получено» — деньги декабря', async () => {
      const res: any = await service.incomeDirectionDetail('maintenance', '2026-12');
      // Окно таблицы содержит выбранный месяц: август — январь.
      expect(res.months).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
      const cell = (id: string, ym: string) => res.rows.find((r: any) => r.project.id === id).cells.find((c: any) => c.ym === ym).plans[0];
      expect(cell('A', '2026-12')).toMatchObject({ status: 'received', amount: 500, journal: true, receivedAt: '2026-12-05' });
      expect(cell('A', '2026-10')).toMatchObject({ status: 'expected', virtual: true });
      expect(cell('B', '2026-11')).toMatchObject({ status: 'received', receivedAt: '2026-12-02', journal: false });
      expect(cell('B', '2026-12')).toMatchObject({ status: 'expected', amount: 300, virtual: true, dueDate: '2026-12-10' });
      // Было: получено 0 с. (только план с месяцем «декабрь»), ждём 800 с.
      expect(res.stats).toMatchObject({ received: 1_000, receivedOther: 200, expected: 300 });
      expect(res.rows.map((r: any) => r.project.id)).toEqual(['A', 'B']);
    });

    it('карточка «Дохода» и график показывают те же суммы', async () => {
      const dirs = await service.incomeDirections('2026-12');
      expect(dirs.find(d => d.direction === 'maintenance')).toMatchObject({ received: 1_000, expected: 300, projectCount: 2, pausedCount: 1 });
      const chart = await service.incomeChart('2026-12');
      const dec = chart.rows.find((r: any) => r.ym === '2026-12')!;
      expect(dec.fact.maintenance).toBe(1_000);
      expect(dec.left.maintenance).toBe(300);
      // Январь: оба сайта по тарифу, сайт на паузе — нет.
      expect(chart.rows.find((r: any) => r.ym === '2027-01')!.left.maintenance).toBe(800);
    });

    it('прошедший октябрь: «не пришло» = красные ячейки таблицы, на странице и на карточке; график прежний', async () => {
      // Тестировщик 11.12.2026: в октябре у сайта без оплаты ячейка красная
      // «просроч.», а над таблицей «Не пришло за месяц: 0 с.». Одна операция
      // июля без сайта — чтобы октябрь попал в окно графика.
      txRepo.find.mockResolvedValue([
        transaction({ id: 'tx-jul', type: FinanceTxType.INCOME, amount: 100, date: '2026-07-03', categoryId: 'c-m' }),
      ]);
      const res: any = await service.incomeDirectionDetail('maintenance', '2026-10');
      const cell = (id: string, ym: string) => res.rows.find((r: any) => r.project.id === id).cells.find((c: any) => c.ym === ym).plans[0];
      // Октябрь прошёл, оплаты нет — на сайте эти ячейки красные «просроч.».
      expect(cell('A', '2026-10')).toMatchObject({ status: 'expected', amount: 500, virtual: true });
      expect(cell('B', '2026-10')).toMatchObject({ status: 'expected', amount: 300, virtual: true });
      // Было: 0 с. Стало: сумма красных ячеек.
      expect(res.stats.expected).toBe(800);
      // Карточка «Обслуживание» на «Доходе» за октябрь — та же цифра.
      const dirs = await service.incomeDirections('2026-10');
      expect(dirs.find(d => d.direction === 'maintenance')!.expected).toBe(800);
      // Ноябрь: B оплатил через «Получено», A — нет.
      const nov: any = await service.incomeDirectionDetail('maintenance', '2026-11');
      expect(nov.stats.expected).toBe(500);
      // «Планирование» и график прошлые долги обслуживания не добавляют.
      const chart = await service.incomeChart('2026-12');
      expect(chart.rows.find((r: any) => r.ym === '2026-10')!.left.maintenance).toBe(0);
    });
  });

  // «Обзор» = «Доход» (16.12.2026). Было: часть Payk на 55 000 с. со сроком
  // 06.01.2027, записанная в декабрь, попадала в декабрь — «Development
  // 30 000 / 95 000», «ожидается ещё 70 500», прогноз января 32 450. На
  // «Доходе» и графике — по сроку: 40 000, ждём 10 000, январь с Payk.
  describe('«Обзор»: доход как на «Доходе»', () => {
    const dev: any = { id: 'd1', name: 'Payk', direction: 'development', tariff: 210_000, status: 'active', archived: false, contractDate: '2026-07-01', cycleAnchor: null, retentionMonths: null };
    const loyal: any = { id: 'd2', name: 'Пайк лоялность', direction: 'development', tariff: 55_000, status: 'active', archived: false, contractDate: '2026-11-01', cycleAnchor: null, retentionMonths: null };
    const txs = [
      transaction({ id: 'tx-loyal', type: FinanceTxType.INCOME, amount: 30_000, date: '2026-12-01', projectId: 'd2' }),
    ];
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-16T07:00:00Z'));
      jest.spyOn(service as any, 'maps').mockResolvedValue({
        ...emptyMaps, projects: [dev, loyal], proj: new Map<string, any>([[dev.id, dev], [loyal.id, loyal]]),
      });
      jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([]);
      jest.spyOn(service as any, 'installmentsByEmployee').mockResolvedValue(new Map());
      txRepo.find.mockImplementation(async (options: any) => {
        const range = options?.where?.date;
        if (!range) return txs;
        const [from, to] = range.value ?? range._value;
        return txs.filter(t => t.date >= from && t.date <= to);
      });
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'pp-loyal-got', projectId: 'd2', ym: '2026-12', partNo: 1, status: 'received', dueDate: '2026-12-01', amount: 30_000, receivedTxId: 'tx-loyal' },
        { id: 'pp-loyal', projectId: 'd2', ym: '2026-12', partNo: 2, status: 'expected', dueDate: '2026-12-15', amount: 10_000, receivedTxId: null },
        { id: 'pp-payk', projectId: 'd1', ym: '2026-12', partNo: 1, status: 'expected', dueDate: '2027-01-06', amount: 55_000, receivedTxId: null },
      ]);
      subscriptionRepo.find.mockResolvedValue([]);
      assetRepo.find.mockResolvedValue([]);
      (dataSource as any).query = jest.fn().mockResolvedValue([]);
    });
    afterEach(() => jest.useRealTimers());

    it('Development 30 000 / 40 000, ждём 10 000, прогноз января — с Payk', async () => {
      const overview: any = await service.overview('2026-12');
      const cards = await service.incomeDirections('2026-12');
      const devCard = cards.find(c => c.direction === 'development')!;
      expect(devCard).toMatchObject({ received: 30_000, expected: 10_000 });
      expect(overview.incomePlan.find((x: any) => x.direction === 'development')).toMatchObject({ fact: 30_000, plan: 40_000 });
      expect(overview.stats.expectedThisMonth).toBe(10_000);
      const jan = await service.incomeDirections('2027-01');
      const janTotal = jan.reduce((s, d) => s + d.received + d.expected, 0);
      expect(janTotal).toBe(55_000);
      expect(overview.stats.forecastNextMonth).toBe(janTotal);
    });
  });

  it('uses salaryHistory instead of a legacy snapshot amount in a closed payroll row', async () => {
    employeeRepo.find.mockResolvedValue([{
      id: 'employee-1', name: 'Сотрудник', salary: 5_000,
      hireDate: '2026-03-01', terminationDate: null, status: 'active',
      employmentHistory: null,
      salaryHistory: { '2026-03': 5_000 },
      salarySnapshots: {
        '2026-06': {
          salary: 1_500,
          advance: 1_500,
          bonus: 0,
          fine: 0,
          paid: 3_500,
          paidAt: '2026-07-10',
        },
      },
    }]);
    jest.spyOn(service as any, 'maps').mockResolvedValue(emptyMaps);
    jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([]);
    txRepo.find.mockResolvedValue([]);

    const result = await service.expenseDetail('salary', '2026-06');

    expect(result.rows[0]).toMatchObject({
      salary: 5_000,
      advance: 1_500,
      paid: 5_000,
      frozen: true,
    });
    expect(result.cards.fund).toBe(5_000);
  });

  it('makes the current month primary after the previous month is closed', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-12T07:00:00Z'));
    try {
      payrollPeriodRepo.findOne.mockImplementation(async (options: any) => {
        if (options?.where?.ym === '2026-07') return {
          ym: '2026-07', status: 'closed', closedAt: new Date('2026-08-10'),
          closedById: 'owner', reopenedAt: null,
        };
        if (options?.where?.ym === '2026-08') return {
          ym: '2026-08', status: 'open', closedAt: null, closedById: null, reopenedAt: null,
        };
        return null;
      });

      await expect(service.salaryPeriodState('2026-07')).resolves.toMatchObject({
        ym: '2026-07', status: 'closed', latestOpenYm: '2026-08',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('creates an SMM remainder due 15 days after the first partial payment', async () => {
    const project = {
      id: 'american-marketplace', name: 'Американский Маркетплей',
      direction: 'smm', tariff: 3_500, contractDate: '2026-08-01',
      cycleAnchor: null, archived: false, status: 'active',
    };
    const firstPart = {
      id: 'part-1', projectId: project.id, ym: '2026-08', partNo: 1,
      amount: 2_000, status: 'received', receivedTxId: 'income-1', auto: true,
      dueDate: null, createdAt: new Date('2026-08-05T08:00:00Z'),
    };
    projectRepo.findOne.mockResolvedValue(project);
    plannedPaymentRepo.find.mockResolvedValue([firstPart]);
    txRepo.findOne.mockResolvedValue(transaction({
      id: 'income-1', type: FinanceTxType.INCOME, amount: 2_000,
      date: '2026-08-05', projectId: project.id,
    }));

    await (service as any).ensureSmmFollowUps(project.id);

    expect(plannedPaymentRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      projectId: project.id,
      ym: '2026-08',
      partNo: 2,
      amount: 1_500,
      status: 'expected',
      dueDate: '2026-08-20',
      auto: true,
    }));
  });

  it('keeps the SMM remainder deadline anchored to part 1 after another partial payment', async () => {
    const project = {
      id: 'american-marketplace', name: 'Американский Маркетплей',
      direction: 'smm', tariff: 3_500, contractDate: '2026-08-01',
      cycleAnchor: null, archived: false, status: 'active',
    };
    const firstPart = {
      id: 'part-1', projectId: project.id, ym: '2026-08', partNo: 1,
      amount: 2_000, status: 'received', receivedTxId: 'income-1', auto: true,
      dueDate: null, createdAt: new Date('2026-08-05T08:00:00Z'),
    };
    const secondPartial = {
      id: 'part-2-partial', projectId: project.id, ym: '2026-08', partNo: 2,
      amount: 500, status: 'received', receivedTxId: 'income-2', auto: false,
      dueDate: null, createdAt: new Date('2026-08-12T08:00:00Z'),
    };
    projectRepo.findOne.mockResolvedValue(project);
    plannedPaymentRepo.find.mockResolvedValue([firstPart, secondPartial]);
    txRepo.findOne.mockImplementation(async (options: any) => {
      const id = options?.where?.id;
      return transaction({
        id,
        type: FinanceTxType.INCOME,
        amount: id === 'income-1' ? 2_000 : 500,
        date: id === 'income-1' ? '2026-08-05' : '2026-08-12',
        projectId: project.id,
      });
    });

    await (service as any).ensureSmmFollowUps(project.id);

    expect(plannedPaymentRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      projectId: project.id,
      partNo: 2,
      amount: 1_000,
      status: 'expected',
      dueDate: '2026-08-20',
    }));
  });

  it('moves savings between accounts without changing the total balance', async () => {
    accountRepo.find.mockResolvedValue([
      {
        id: 'operating',
        key: 'operating',
        name: 'Рабочий',
        startBalance: 100,
        position: 0,
        createdAt: new Date('2020-01-01'),
      },
      {
        id: 'reserve',
        key: 'reserve',
        name: 'Резерв',
        startBalance: 0,
        position: 1,
        createdAt: new Date('2020-01-01'),
      },
    ]);
    txRepo.find.mockResolvedValue([
      transaction({
        type: FinanceTxType.SAVING,
        amount: 30,
        fromAccountId: 'operating',
        toAccountId: 'reserve',
        date: '2000-01-01',
      }),
    ]);

    const result = await service.accountsBalances();

    expect(result.perAccount[0]).toMatchObject({ balance: 70, transferOut: 30, saving: 0 });
    expect(result.perAccount[1]).toMatchObject({ balance: 30, transferIn: 30, saving: 30 });
    expect(result.total.balance).toBe(100);
    expect(result.total.income).toBe(0);
    expect(result.total.expense).toBe(0);
  });

  it('preserves the balance effect of legacy one-account savings', async () => {
    accountRepo.find.mockResolvedValue([{
      id: 'reserve',
      key: 'reserve',
      name: 'Резерв',
      startBalance: 10,
      position: 0,
      createdAt: new Date('2020-01-01'),
    }]);
    txRepo.find.mockResolvedValue([
      transaction({
        type: FinanceTxType.SAVING,
        amount: 25,
        accountId: 'reserve',
        date: '2000-01-01',
      }),
    ]);

    const result = await service.accountsBalances();

    expect(result.perAccount[0]).toMatchObject({ balance: 35, saving: 25 });
    expect(result.total.balance).toBe(35);
  });

  it('imports only missing pre-cutover Notion rows and creates one safety snapshot', async () => {
    const rows = [
      {
        externalId: 'already-there',
        date: '2026-05-01',
        type: 'income',
        amount: 100,
        accountKey: 'cash',
        fromKey: null,
        toKey: null,
        categoryKey: 'smm',
        name: 'Существующая строка',
        comment: '',
      },
      {
        externalId: 'new-row',
        date: '2026-05-02',
        type: 'expense',
        amount: 25,
        accountKey: 'cash',
        fromKey: null,
        toKey: null,
        categoryKey: 'other_expense',
        name: 'Покупка',
        comment: 'для офиса',
      },
      {
        externalId: 'after-cutover',
        date: '2026-06-01',
        type: 'expense',
        amount: 999,
        accountKey: 'cash',
        fromKey: null,
        toKey: null,
        categoryKey: 'other_expense',
        name: 'Не импортировать',
        comment: '',
      },
    ] as any;
    const existing = transaction({
      id: 'existing-id',
      type: FinanceTxType.INCOME,
      amount: 100,
      date: '2026-05-01',
      accountId: 'cash-id',
      categoryId: 'smm-id',
      source: 'notion',
      externalId: 'already-there',
      affectsBalance: false,
    });
    txRepo.find
      .mockResolvedValueOnce([existing])
      .mockResolvedValueOnce([
        existing,
        transaction({
          id: 'new-id',
          type: FinanceTxType.EXPENSE,
          amount: 25,
          date: '2026-05-02',
          accountId: 'cash-id',
          categoryId: 'other-expense-id',
          source: 'notion',
          externalId: 'new-row',
          affectsBalance: false,
        }),
      ]);
    accountRepo.find.mockResolvedValue([{ id: 'cash-id', key: 'cash', name: 'Cash' }]);
    categoryRepo.find.mockResolvedValue([
      { id: 'smm-id', key: 'smm', name: 'SMM', type: 'income' },
      { id: 'other-expense-id', key: null, name: 'Прочее', type: 'expense' },
    ]);
    txRepo.save.mockResolvedValue([]);
    activityRepo.save.mockImplementation(async value => value);
    jest.spyOn(service as any, 'exportAllWithManager').mockResolvedValue({ version: 2 });
    const backupSpy = jest.spyOn(service as any, 'saveBackupWithManager')
      .mockResolvedValue({ id: 'backup-1' });

    const first = await (service as any).importNotionHistoricalTransactions(rows);
    const second = await (service as any).importNotionHistoricalTransactions(rows);

    expect(first).toMatchObject({
      imported: 1,
      alreadyPresent: 1,
      cutoffRejected: 1,
      safetyBackupId: 'backup-1',
    });
    expect(second).toMatchObject({
      imported: 0,
      alreadyPresent: 2,
      cutoffRejected: 1,
      safetyBackupId: null,
    });
    expect(backupSpy).toHaveBeenCalledTimes(1);
    expect(managerQuery).toHaveBeenCalledTimes(2);
    expect(managerQuery).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock($1)',
      [20_260_201],
    );
    expect(txRepo.save).toHaveBeenCalledTimes(1);
    const importedRows = txRepo.save.mock.calls[0][0];
    expect(importedRows).toEqual([
      expect.objectContaining({
        externalId: 'new-row',
        source: 'notion',
        affectsBalance: false,
        accountId: 'cash-id',
        categoryId: 'other-expense-id',
        counterparty: 'Покупка',
        comment: 'Покупка — для офиса',
        status: FinanceTxStatus.COMPLETED,
      }),
    ]);
    expect(importedRows).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ externalId: 'after-cutover' }),
    ]));
    expect(backupSpy.mock.invocationCallOrder[0]).toBeLessThan(txRepo.save.mock.invocationCallOrder[0]);
    expect(activityRepo.save).toHaveBeenCalledTimes(1);
    expect(activityRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      route: 'SYSTEM notion-historical-transactions-v1',
      details: expect.objectContaining({
        imported: 1,
        safetyBackupId: 'backup-1',
        affectsBalance: false,
      }),
    }));
  });

  it('fails atomically when an existing Notion row differs from the canonical dataset', async () => {
    const rows = [{
      externalId: 'canonical-row',
      date: '2026-05-03',
      type: 'income',
      amount: 100,
      accountKey: 'cash',
      fromKey: null,
      toKey: null,
      categoryKey: 'smm',
      name: 'Каноническая строка',
      comment: '',
    }] as any;
    txRepo.find.mockResolvedValue([
      transaction({
        id: 'damaged-row',
        type: FinanceTxType.INCOME,
        amount: 99,
        date: '2026-05-03',
        accountId: 'cash-id',
        categoryId: 'smm-id',
        source: 'notion',
        externalId: 'canonical-row',
        affectsBalance: false,
      }),
    ]);
    accountRepo.find.mockResolvedValue([{ id: 'cash-id', key: 'cash', name: 'Cash' }]);
    categoryRepo.find.mockResolvedValue([
      { id: 'smm-id', key: 'smm', name: 'SMM', type: 'income' },
    ]);
    const backupSpy = jest.spyOn(service as any, 'saveBackupWithManager');

    await expect((service as any).importNotionHistoricalTransactions(rows))
      .rejects.toThrow(
        'Архив Notion canonical-row: существующая операция не совпадает с источником (сумма)',
      );

    expect(managerQuery).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock($1)',
      [20_260_201],
    );
    expect(backupSpy).not.toHaveBeenCalled();
    expect(txRepo.save).not.toHaveBeenCalled();
    expect(activityRepo.save).not.toHaveBeenCalled();
  });

  it('uses the Notion archive from zero, then resets to the CRM balance in June', async () => {
    expect((service as any).notionHistoryTotals(NOTION_HISTORY_TRANSACTIONS))
      .toMatchObject(NOTION_HISTORY_TOTALS);
    const historical = NOTION_HISTORY_TRANSACTIONS.map(row => transaction({
      id: row.externalId,
      type: row.type as FinanceTxType,
      amount: row.amount,
      date: row.date,
      accountId: row.accountKey ? 'cash-id' : null,
      fromAccountId: row.fromKey ? 'cash-id' : null,
      toAccountId: row.toKey ? 'cash-id-2' : null,
      categoryId: row.categoryKey ? `category-${row.categoryKey}` : null,
      category: row.categoryKey,
      comment: row.name,
      source: 'notion',
      externalId: row.externalId,
      affectsBalance: false,
    }));
    const crmRows = [
      transaction({
        id: 'crm-income',
        type: FinanceTxType.INCOME,
        amount: 50,
        date: '2026-06-10',
        accountId: 'cash-id',
      }),
      transaction({
        id: 'crm-expense',
        type: FinanceTxType.EXPENSE,
        amount: 10,
        date: '2026-06-11',
        accountId: 'cash-id',
      }),
    ];
    jest.spyOn(service, 'accountsBalances').mockResolvedValue({
      perAccount: [{
        id: 'cash-id',
        key: 'cash',
        name: 'Cash',
        startBalance: 1_000,
        income: 50,
        expense: 10,
        saving: 0,
        transferIn: 0,
        transferOut: 0,
        balance: 1_040,
      }],
      total: { startBalance: 1_000, income: 50, expense: 10, balance: 1_040 },
    });
    projectRepo.find.mockResolvedValue([]);
    employeeRepo.find.mockResolvedValue([]);
    subscriptionRepo.find.mockResolvedValue([]);
    debtRepo.find.mockResolvedValue([]);
    plannedPaymentRepo.find.mockResolvedValue([]);
    forecastAdjustmentRepo.find.mockResolvedValue([]);
    categoryRepo.find.mockResolvedValue([
      { id: 'category-salary', key: 'salary', name: 'Зарплата', type: 'expense' },
    ]);
    txRepo.find.mockResolvedValue([...historical, ...crmRows]);

    const archive = await service.forecast('2026-02', 5, 'base');
    const current = await service.forecast('2026-06', 3, 'base');

    expect(archive.availableFrom).toBe('2026-02');
    expect(archive.rows.map(row => ({
      ym: row.ym,
      income: row.income,
      expense: row.expense,
    }))).toEqual([
      { ym: '2026-02', income: 8_550, expense: 1_313.02 },
      { ym: '2026-03', income: 12_900, expense: 15_461 },
      { ym: '2026-04', income: 38_214, expense: 33_034.79 },
      { ym: '2026-05', income: 38_230, expense: 45_120.81 },
      { ym: '2026-06', income: 50, expense: 10 },
    ]);
    expect(archive.rows.map(row => row.closingBalance)).toEqual([
      7_236.98,
      4_675.98,
      9_855.19,
      2_964.38,
      1_040,
    ]);
    expect(archive.rows[0]).toMatchObject({
      openingBalance: 0,
      balanceBasis: 'notion_history',
      balanceReset: false,
    });
    expect(archive.rows[4]).toMatchObject({
      openingBalance: 1_000,
      closingBalance: 1_040,
      balanceBasis: 'crm_cutover',
      balanceReset: true,
    });
    expect(archive.rows[0].incomeSources[0]).toMatchObject({
      imported: true,
      source: 'notion',
      date: '2026-02-19',
      accountName: 'Cash',
      kind: 'Архив Notion · получено',
    });
    expect(archive.rows.flatMap(row => row.expenseSources)
      .find(source => source.categoryName === 'Зарплата')).toMatchObject({
      imported: true,
      salary: true,
      kind: 'Архив Notion · оплачено',
    });
    expect(current.rows[0]).toMatchObject({
      ym: '2026-06',
      openingBalance: 1_000,
      income: 50,
      expense: 10,
      closingBalance: 1_040,
      balanceBasis: 'crm_cutover',
      balanceReset: false,
    });
  });

  it('cancels a ledger transaction instead of deleting it', async () => {
    const row = transaction({ id: 'tx-1', amount: 25 });
    txRepo.findOne.mockResolvedValue(row);
    plannedPaymentRepo.find.mockResolvedValue([]);

    await service.removeTransaction(row.id);

    expect(txRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      id: row.id,
      status: FinanceTxStatus.CANCELLED,
    }));
    expect(txRepo.delete).not.toHaveBeenCalled();
  });

  it('does not allow imported historical transactions to be edited or cancelled', async () => {
    const imported = transaction({
      id: 'notion-row',
      source: 'notion',
      externalId: 'notion-page',
      affectsBalance: false,
    });
    txRepo.findOne.mockResolvedValue(imported);

    await expect(service.updateTransaction(imported.id, { amount: 50 }))
      .rejects.toThrow('Историческую импортированную операцию нельзя изменить вручную');
    await expect(service.removeTransaction(imported.id))
      .rejects.toThrow('Историческую импортированную операцию нельзя отменить вручную');
    expect(txRepo.update).not.toHaveBeenCalled();
    expect(txRepo.save).not.toHaveBeenCalled();
  });

  it('returns all-time salary changes and keeps legacy advance history', async () => {
    employeeRepo.findOne.mockResolvedValue({
      id: 'employee-1',
      name: 'Сотрудник',
      salary: 5_000,
      hireDate: '2026-01-10',
      terminationDate: null,
      status: 'active',
      employmentHistory: null,
      salaryHistory: {
        '2026-01': 3_000,
        '2026-04': 4_000,
        '2026-05': 4_000,
        '2026-07': 5_000,
      },
      salarySnapshots: null,
      advances: { '2026-02': 500 },
      bonuses: null,
      fines: { '2026-03': 100 },
    });
    jest.spyOn(service as any, 'maps').mockResolvedValue({
      ...emptyMaps,
      accounts: [{ id: 'account-1', key: 'cash', name: 'Наличные' }],
      acc: new Map([['account-1', { id: 'account-1', key: 'cash', name: 'Наличные' }]]),
    });
    txRepo.find.mockResolvedValue([
      transaction({
        id: 'salary-old',
        employeeId: 'employee-1',
        amount: 3_000,
        date: '2026-02-10',
        salaryYm: '2026-01',
        comment: 'Зарплата',
        account: 'cash',
      }),
      transaction({
        id: 'advance-old',
        employeeId: 'employee-1',
        amount: 300,
        date: '2026-03-20',
        salaryYm: '2026-03',
        comment: 'Аванс — на дорогу',
        accountId: 'account-1',
      }),
      transaction({
        id: 'cancelled',
        employeeId: 'employee-1',
        amount: 999,
        date: '2026-04-01',
        salaryYm: '2026-04',
        comment: 'Аванс',
        status: FinanceTxStatus.CANCELLED,
      }),
      transaction({
        id: 'future',
        employeeId: 'employee-1',
        amount: 999,
        date: '2999-08-01',
        salaryYm: '2999-08',
        comment: 'Аванс',
      }),
    ]);

    const result = await service.employeePayoutHistory('employee-1', 0);

    expect(result.rows).toHaveLength(2);
    expect(result.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'salary-old',
        accountName: 'Наличные',
        salaryYm: '2026-01',
      }),
      expect.objectContaining({
        id: 'advance-old',
        kind: 'advance',
        note: 'на дорогу',
      }),
    ]));
    expect(result.salaryChanges).toEqual([
      { effectiveYm: '2026-07', salary: 5_000, previousSalary: 4_000, delta: 1_000, isCurrent: true, isFuture: false },
      { effectiveYm: '2026-04', salary: 4_000, previousSalary: 3_000, delta: 1_000, isCurrent: false, isFuture: false },
      { effectiveYm: '2026-01', salary: 3_000, previousSalary: null, delta: null, isCurrent: false, isFuture: false },
    ]);
    expect(result.periods.find(period => period.ym === '2026-02')).toMatchObject({
      advance: 500,
    });
  });

  it('does not treat an advance as a salary-rate change', async () => {
    const result = await payoutHistory({}, [transaction({
      id: 'advance', employeeId: 'employee-1', amount: 1_500,
      date: '2026-07-20', salaryYm: '2026-07', comment: 'Аванс',
    })]);

    expect(result.salaryChanges).toEqual([
      expect.objectContaining({ salary: 5_000, previousSalary: null, delta: null }),
    ]);
    expect(result.periods[0]).toMatchObject({
      ym: '2026-07', salary: 5_000, previousSalary: 5_000, salaryDelta: 0,
      advance: 1_500, finalPayment: 0, totalPaid: 1_500, remaining: 3_500,
    });
  });

  it('ignores a legacy snapshot amount when the installed monthly rate is unchanged', async () => {
    const result = await payoutHistory({
      salarySnapshots: {
        '2026-07': {
          // Старая ошибочная запись: аванс попал в поле salary снимка.
          salary: 1_500,
          advance: 1_500,
          bonus: 0,
          fine: 0,
          paid: 5_000,
          paidAt: '2026-08-05',
          paidIncludesAdvance: true,
        },
      },
    }, [
      transaction({
        id: 'advance', employeeId: 'employee-1', amount: 1_500,
        date: '2026-07-25', salaryYm: '2026-07', comment: 'Аванс',
      }),
      transaction({
        id: 'final', employeeId: 'employee-1', amount: 3_500,
        date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
      }),
    ]);

    expect(result.salaryChanges).toHaveLength(1);
    expect(result.periods[0]).toMatchObject({
      salary: 5_000,
      previousSalary: 5_000,
      salaryDelta: 0,
      advance: 1_500,
      finalPayment: 3_500,
      totalPaid: 5_000,
      remaining: 0,
    });
  });

  it('reports a real salary increase from the installed monthly rates', async () => {
    const result = await payoutHistory({
      salaryHistory: { '2026-03': 4_000, '2026-07': 5_000 },
    }, [transaction({
      id: 'salary', employeeId: 'employee-1', amount: 5_000,
      date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
    })]);

    expect(result.salaryChanges[0]).toMatchObject({
      effectiveYm: '2026-07', previousSalary: 4_000, salary: 5_000, delta: 1_000,
    });
    expect(result.periods[0]).toMatchObject({
      previousSalary: 4_000, salary: 5_000, salaryDelta: 1_000,
    });
  });

  it('reports a real salary decrease from the installed monthly rates', async () => {
    const result = await payoutHistory({
      salary: 4_000,
      salaryHistory: { '2026-03': 5_000, '2026-07': 4_000 },
    }, [transaction({
      id: 'salary', employeeId: 'employee-1', amount: 4_000,
      date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
    })]);

    expect(result.salaryChanges[0]).toMatchObject({
      effectiveYm: '2026-07', previousSalary: 5_000, salary: 4_000, delta: -1_000,
    });
    expect(result.periods[0]).toMatchObject({
      previousSalary: 5_000, salary: 4_000, salaryDelta: -1_000,
    });
  });

  it('combines advance and final salary paid on different dates', async () => {
    const result = await payoutHistory({}, [
      transaction({
        id: 'advance', employeeId: 'employee-1', amount: 1_500,
        date: '2026-07-25', salaryYm: '2026-07', comment: 'Аванс',
      }),
      transaction({
        id: 'final', employeeId: 'employee-1', amount: 3_500,
        date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
      }),
    ]);

    expect(result.periods).toHaveLength(1);
    expect(result.periods[0]).toMatchObject({
      ym: '2026-07', advance: 1_500, finalPayment: 3_500,
      totalPaid: 5_000, remaining: 0, salaryDelta: 0,
    });
  });

  it('attributes a current-calendar-month payment to its earlier salary period', async () => {
    const result = await payoutHistory({}, [transaction({
      id: 'july-paid-in-august', employeeId: 'employee-1', amount: 3_500,
      date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
    })]);

    expect(result.rows[0]).toMatchObject({ date: '2026-08-05', salaryYm: '2026-07' });
    expect(result.periods[0]).toMatchObject({
      ym: '2026-07', finalPayment: 3_500, totalPaid: 3_500, remaining: 1_500,
    });
  });

  it('shows the remaining debt after only part of salary is paid', async () => {
    const result = await payoutHistory({}, [transaction({
      id: 'partial', employeeId: 'employee-1', amount: 2_000,
      date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
    })]);

    expect(result.periods[0]).toMatchObject({
      salary: 5_000, finalPayment: 2_000, totalPaid: 2_000, remaining: 3_000,
    });
  });

  it('keeps premium and fine separate from salary-rate changes', async () => {
    const result = await payoutHistory({
      fines: { '2026-07': 200 },
    }, [
      transaction({
        id: 'premium', employeeId: 'employee-1', amount: 500,
        date: '2026-08-05', salaryYm: '2026-07', comment: 'Премия — за результат',
      }),
      transaction({
        id: 'salary', employeeId: 'employee-1', amount: 4_800,
        date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
      }),
    ]);

    expect(result.salaryChanges).toHaveLength(1);
    expect(result.rows.find(row => row.id === 'premium')).toMatchObject({
      kind: 'bonus', kindLabel: 'Премия', note: 'за результат',
    });
    expect(result.periods[0]).toMatchObject({
      salary: 5_000, bonus: 500, bonusPaid: 500, fine: 200,
      accrued: 5_300, totalPaid: 5_300, remaining: 0, salaryDelta: 0,
    });
  });

  it('takes a journal premium (since 03.09.2026) paid together with salary', async () => {
    const result = await payoutHistory({
      bonuses: { '2026-07': 500 }, fines: { '2026-07': 200 },
    }, [
      transaction({
        id: 'salary', employeeId: 'employee-1', amount: 5_300,
        date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата',
      }),
    ]);

    expect(result.periods[0]).toMatchObject({
      salary: 5_000, bonus: 500, bonusPaid: 0, fine: 200,
      accrued: 5_300, totalPaid: 5_300, remaining: 0, salaryDelta: 0,
    });
  });

  it('sums several final payments inside one salary period', async () => {
    const result = await payoutHistory({}, [
      transaction({
        id: 'part-1', employeeId: 'employee-1', amount: 1_000,
        date: '2026-08-03', salaryYm: '2026-07', comment: 'Зарплата — часть 1',
      }),
      transaction({
        id: 'part-2', employeeId: 'employee-1', amount: 2_500,
        date: '2026-08-05', salaryYm: '2026-07', comment: 'Зарплата — часть 2',
      }),
    ]);

    expect(result.periods).toHaveLength(1);
    expect(result.periods[0]).toMatchObject({
      finalPayment: 3_500, totalPaid: 3_500, remaining: 1_500,
    });
  });

  it('keeps a fixed salary when an advance is followed by the final payment', async () => {
    employeeRepo.findOne.mockResolvedValue({
      id: 'employee-1',
      name: 'Сотрудник',
      salary: 5_000,
      hireDate: '2026-03-10',
      terminationDate: null,
      status: 'active',
      employmentHistory: null,
      salaryHistory: { '2026-03': 5_000 },
      salarySnapshots: {
        '2026-06': {
          salary: 5_000,
          advance: 1_000,
          bonus: 0,
          fine: 0,
          // Legacy-снимок хранил здесь только финальную выплату.
          paid: 4_000,
          paidAt: '2026-07-10',
        },
      },
      advances: { '2026-06': 1_000 },
      bonuses: null,
      fines: null,
    });
    jest.spyOn(service as any, 'maps').mockResolvedValue(emptyMaps);
    txRepo.find.mockResolvedValue([
      transaction({
        id: 'salary-final',
        employeeId: 'employee-1',
        amount: 4_000,
        date: '2026-07-10',
        salaryYm: '2026-06',
        comment: 'Зарплата',
      }),
    ]);

    const result = await service.employeePayoutHistory('employee-1', 0);

    expect(result.salaryChanges).toEqual([
      expect.objectContaining({ effectiveYm: '2026-03', salary: 5_000, previousSalary: null }),
    ]);
    expect(result.periods.find(period => period.ym === '2026-06')).toMatchObject({
      salary: 5_000,
      advance: 1_000,
      recordedPaid: 5_000,
    });
  });

  it('does not add an advance twice when it already exists in the operation journal', async () => {
    employeeRepo.findOne.mockResolvedValue({
      id: 'employee-1',
      name: 'Сотрудник',
      salary: 4_000,
      hireDate: '2026-03-10',
      terminationDate: null,
      status: 'active',
      employmentHistory: null,
      salaryHistory: { '2026-03': 4_000 },
      salarySnapshots: {
        '2026-06': {
          salary: 4_000,
          advance: 1_000,
          bonus: 0,
          fine: 0,
          paid: 4_000,
          paidAt: '2026-07-10',
        },
      },
      advances: null,
      bonuses: null,
      fines: null,
    });
    jest.spyOn(service as any, 'maps').mockResolvedValue(emptyMaps);
    txRepo.find.mockResolvedValue([
      transaction({
        id: 'advance',
        employeeId: 'employee-1',
        amount: 1_000,
        date: '2026-07-01',
        salaryYm: '2026-06',
        comment: 'Аванс',
      }),
      transaction({
        id: 'salary-final',
        employeeId: 'employee-1',
        amount: 3_000,
        date: '2026-07-10',
        salaryYm: '2026-06',
        comment: 'Зарплата',
      }),
    ]);

    const result = await service.employeePayoutHistory('employee-1', 0);

    expect(result.periods.find(period => period.ym === '2026-06')).toMatchObject({
      salary: 4_000,
      advance: 1_000,
      paidByOperations: 4_000,
      recordedPaid: 4_000,
    });
  });

  it('keeps the closed snapshot total when only part of the old journal survived', async () => {
    employeeRepo.findOne.mockResolvedValue({
      id: 'employee-1',
      name: 'Сотрудник',
      salary: 5_000,
      hireDate: '2026-03-10',
      terminationDate: null,
      status: 'active',
      employmentHistory: null,
      salaryHistory: { '2026-03': 5_000 },
      salarySnapshots: {
        '2026-06': {
          salary: 5_000,
          advance: 1_000,
          bonus: 0,
          fine: 0,
          // Legacy: paid — финальная часть, отдельная операция не сохранилась.
          paid: 4_000,
          paidAt: '2026-07-10',
        },
      },
      advances: null,
      bonuses: null,
      fines: null,
    });
    jest.spyOn(service as any, 'maps').mockResolvedValue(emptyMaps);
    txRepo.find.mockResolvedValue([
      transaction({
        id: 'advance-only',
        employeeId: 'employee-1',
        amount: 1_000,
        date: '2026-07-01',
        salaryYm: '2026-06',
        comment: 'Аванс',
      }),
    ]);

    const result = await service.employeePayoutHistory('employee-1', 0);

    expect(result.periods.find(period => period.ym === '2026-06')).toMatchObject({
      salary: 5_000,
      advance: 1_000,
      paidByOperations: 1_000,
      recordedPaid: 5_000,
    });
  });

  it('returns a Notion payroll total as a separate historical fact, not a salary rate', async () => {
    employeeRepo.findOne.mockResolvedValue({
      id: 'employee-1',
      name: 'Сотрудник',
      salary: 5_000,
      hireDate: '2026-03-10',
      terminationDate: null,
      status: 'active',
      employmentHistory: null,
      salaryHistory: { '2026-06': 4_000, '2026-07': 5_000 },
      salarySnapshots: null,
      legacyPayrollHistory: {
        '2026-05': { paid: 2_350, source: 'notion' },
      },
      advances: null,
      bonuses: null,
      fines: null,
    });
    jest.spyOn(service as any, 'maps').mockResolvedValue(emptyMaps);
    txRepo.find.mockResolvedValue([
      transaction({
        id: 'later-advance',
        employeeId: 'employee-1',
        amount: 500,
        date: '2026-05-20',
        salaryYm: '2026-05',
        comment: 'Аванс',
      }),
    ]);

    const result = await service.employeePayoutHistory('employee-1', 0);

    expect(result.periods).toEqual([
      expect.objectContaining({
        ym: '2026-05',
        salary: null,
        accrued: null,
        recordedPaid: 2_350,
        paidByOperations: 500,
        legacyCrmPaid: 500,
        legacySource: 'notion',
        frozen: false,
      }),
    ]);
    expect(result.salaryChanges).toEqual([
      expect.objectContaining({ effectiveYm: '2026-07', salary: 5_000 }),
      expect.objectContaining({ effectiveYm: '2026-06', salary: 4_000 }),
    ]);
  });

  it('normalizes legacy backup account keys before restore', () => {
    const normalized = (service as any).normalizeImportData({
      version: 1,
      accounts: [{ id: 'account-1', key: 'cash' }],
      categories: [],
      projects: [{ id: 'project-1', archived: true, status: 'active' }],
      employees: [{
        id: 'employee-1', status: 'inactive', salary: 5_000,
        hireDate: '2026-06-11',
      }],
      subscriptions: [],
      debts: [],
      transactions: [{ id: 'tx-1', account: 'cash', accountId: null }],
    });

    expect(normalized).toMatchObject({
      version: 2,
      transactions: [{ id: 'tx-1', accountId: 'account-1' }],
      projects: [{ id: 'project-1', archived: true, status: 'archived' }],
      employees: [{
        id: 'employee-1', status: 'fired',
        salaryHistory: { '2026-06': 5_000 },
      }],
      plannedPayments: [],
      assets: [],
      forecastAdjustments: [],
    });
  });

  it('forces restored Notion history to remain balance-neutral', () => {
    const backup = {
      version: 2,
      accounts: [{ id: 'account-1', key: 'cash' }],
      categories: [{ id: 'category-1', key: 'smm' }],
      projects: [],
      employees: [],
      subscriptions: [],
      debts: [],
      plannedPayments: [],
      transactions: [{
        id: 'tx-1',
        source: 'notion',
        externalId: 'page-1',
        affectsBalance: true,
        amount: 100,
        accountId: 'account-1',
      }],
    };

    const normalized = (service as any).normalizeImportData(backup);

    expect(normalized.transactions[0]).toMatchObject({
      source: 'notion',
      externalId: 'page-1',
      affectsBalance: false,
    });
    expect(() => (service as any).validateImport(normalized)).not.toThrow();
  });

  it('validates Notion metadata and unique source/externalId pairs in backups', () => {
    const valid = {
      version: 2,
      accounts: [{ id: 'account-1', key: 'cash' }],
      categories: [{ id: 'category-1', key: 'smm' }],
      projects: [],
      employees: [],
      subscriptions: [],
      debts: [],
      plannedPayments: [],
      transactions: [{
        id: 'tx-1',
        source: 'notion',
        externalId: 'page-1',
        affectsBalance: false,
        amount: 100,
      }],
    };
    const copy = () => JSON.parse(JSON.stringify(valid));

    const missingExternalId = copy();
    missingExternalId.transactions[0].externalId = null;
    expect(() => (service as any).validateImport(missingExternalId))
      .toThrow('архив Notion требует externalId');

    const balanceChanging = copy();
    balanceChanging.transactions[0].affectsBalance = true;
    expect(() => (service as any).validateImport(balanceChanging))
      .toThrow('архив Notion должен иметь affectsBalance=false');

    const duplicated = copy();
    duplicated.transactions.push({ ...duplicated.transactions[0], id: 'tx-2' });
    expect(() => (service as any).validateImport(duplicated))
      .toThrow('повторяющаяся пара source/externalId notion/page-1');
  });

  it('rejects an unsupported backup version before restore', () => {
    expect(() => (service as any).normalizeImportData({ version: 99 }))
      .toThrow('Версия резервной копии 99 не поддерживается');
  });

  // ─── Проверка финансов 14.11.2026 ─────────────────────────────────
  describe('проверка 14.11.2026', () => {
    const closed = (ym: string) => payrollPeriodRepo.findOne.mockImplementation(async (o: any) => ({
      ym: o?.where?.ym, status: o?.where?.ym === ym ? 'closed' : 'open', closedAt: null, closedById: null, reopenedAt: null,
    }));

    it('сотрудника, принятого в закрытом месяце, можно править, пока дату приёма не меняют', async () => {
      closed('2026-10');
      const emp = { id: 'e1', name: 'Бехруз', status: 'active', salary: 5000, salaryHistory: { '2026-10': 5000 },
        hireDate: '2026-10-20', terminationDate: null, employmentHistory: null };
      employeeRepo.findOne.mockResolvedValue(emp);
      employeeRepo.save.mockImplementation(async (v: any) => v);
      await expect(service.updateEmployee('e1', { name: 'Бехруз Миров', hireDate: '2026-10-20', terminationDate: null }))
        .resolves.toMatchObject({ name: 'Бехруз Миров' });
      await expect(service.updateEmployee('e1', { hireDate: '2026-11-01' }))
        .rejects.toThrow('Зарплатный период 2026-10 закрыт');
    });

    it('та же дата договора не сбрасывает дату цикла оплаты, новая — сбрасывает', async () => {
      const proj: any = { id: 'p1', name: 'Chrono', direction: 'smm', tariff: 3500, status: 'active', archived: false,
        contractDate: '2026-06-20', cycleAnchor: '2026-11-05' };
      projectRepo.findOne.mockResolvedValue(proj);
      projectRepo.save.mockImplementation(async (v: any) => v);
      await service.updateProject('p1', { tariff: 4000, contractDate: '2026-06-20' });
      expect(proj).toMatchObject({ tariff: 4000, cycleAnchor: '2026-11-05' });
      await service.updateProject('p1', { contractDate: '2026-06-25' });
      expect(proj).toMatchObject({ contractDate: '2026-06-25', cycleAnchor: null });
    });

    // 03.12.2026: этапы-доработки у проекта разработки.
    describe('этапы проекта разработки', () => {
      const chrono = (over: any = {}): any => ({
        id: 'p1', name: 'Chrono.tj', direction: 'development', tariff: 10000, status: 'active', archived: false,
        history: null, stages: null, ...over,
      });
      beforeEach(() => {
        projectRepo.save.mockImplementation(async (v: any) => v);
        plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
        plannedPaymentRepo.create.mockImplementation((v: any) => v);
      });

      it('новый этап — в проект и в историю', async () => {
        const p = chrono();
        projectRepo.findOne.mockResolvedValue(p);
        const st = await service.addProjectStage('p1', { name: 'Интеграция с 1С', amount: 25000 }, { id: 'f1', name: 'Владелец' });
        expect(p.stages).toEqual([expect.objectContaining({ id: st.id, name: 'Интеграция с 1С', amount: 25000 })]);
        expect(p.history[0]).toMatchObject({ byName: 'Владелец', changes: [{ field: 'stageAdded', from: null, to: 'Интеграция с 1С — 25 000 с.' }] });
      });

      it('часть оплаты привязывается только к своему этапу', async () => {
        projectRepo.findOne.mockResolvedValue(chrono({ stages: [{ id: 's1', name: 'Интеграция', amount: 25000, createdAt: 'x' }] }));
        const pp: any = await service.createPlannedPayment({ projectId: 'p1', ym: '2026-12', amount: 15000, stageId: 's1' });
        expect(pp.stageId).toBe('s1');
        await expect(service.createPlannedPayment({ projectId: 'p1', ym: '2026-12', amount: 1, stageId: 'чужой' }))
          .rejects.toThrow('Этап не найден');
      });

      it('этап с частями оплаты не удаляется', async () => {
        projectRepo.findOne.mockResolvedValue(chrono({ stages: [{ id: 's1', name: 'Интеграция', amount: 25000, createdAt: 'x' }] }));
        plannedPaymentRepo.count.mockResolvedValue(2);
        await expect(service.removeProjectStage('p1', 's1')).rejects.toThrow('У этапа есть части оплаты');
        plannedPaymentRepo.count.mockResolvedValue(0);
        await expect(service.removeProjectStage('p1', 's1')).resolves.toEqual({ ok: true });
      });

      it('полученную часть можно перенести в другой этап — сумма не меняется', async () => {
        projectRepo.findOne.mockResolvedValue(chrono({ stages: [{ id: 's1', name: 'Интеграция', amount: 25000, createdAt: 'x' }] }));
        const pp: any = { id: 'pp1', projectId: 'p1', status: 'received', amount: 10000, stageId: null };
        plannedPaymentRepo.findOne.mockResolvedValue(pp);
        await expect(service.updatePlannedPayment('pp1', { stageId: 's1' })).resolves.toMatchObject({ stageId: 's1', amount: 10000 });
        await expect(service.updatePlannedPayment('pp1', { amount: 5 })).rejects.toThrow('Полученную оплату нельзя править');
      });
    });

    // 02.12.2026: тариф поменяли — ожидаемая оплата пересчитывается, правка
    // пишется в историю проекта.
    describe('смена тарифа SMM и история проекта', () => {
      const akis = (over: any = {}): any => ({
        id: 'p1', name: 'Akispharma', direction: 'smm', tariff: 5500, status: 'active', archived: false,
        contractDate: '2026-10-29', cycleAnchor: '2026-11-02', retentionMonths: 3, multiMonth: false, note: null, history: null, ...over,
      });
      const plansOf = (dec: any = {}) => [
        { id: 'nov', projectId: 'p1', ym: '2026-11', partNo: 1, status: 'received', amount: 5500, receivedTxId: 't1', auto: false },
        { id: 'dec', projectId: 'p1', ym: '2026-12', partNo: 1, status: 'expected', amount: 5500, dueDate: '2026-12-02', auto: false, ...dec },
      ];

      beforeEach(() => {
        projectRepo.save.mockImplementation(async (v: any) => v);
        plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
      });

      it('ожидаемая оплата неоплаченного месяца встаёт на новый тариф, оплаченный — нет', async () => {
        const proj = akis();
        const plans = plansOf();
        projectRepo.findOne.mockResolvedValue(proj);
        plannedPaymentRepo.find.mockResolvedValue(plans);
        await service.updateProject('p1', { tariff: 3500 }, { id: 'u1', name: 'Владелец' });
        expect(plans[1].amount).toBe(3500);
        expect(plans[0].amount).toBe(5500);
        expect(proj.history).toEqual([expect.objectContaining({
          by: 'u1', byName: 'Владелец',
          changes: [{ field: 'tariff', from: 5500, to: 3500, fromYm: '2026-12' }],
        })]);
      });

      it('договорённость на другую сумму не трогает', async () => {
        const plans = plansOf({ amount: 4000 });
        projectRepo.findOne.mockResolvedValue(akis());
        plannedPaymentRepo.find.mockResolvedValue(plans);
        await service.updateProject('p1', { tariff: 3500 });
        expect(plans[1].amount).toBe(4000);
      });

      it('сохранение без смены тарифа подтягивает устаревший авто-план', async () => {
        const proj = akis({ tariff: 3500 });
        const plans = plansOf({ auto: true });
        projectRepo.findOne.mockResolvedValue(proj);
        plannedPaymentRepo.find.mockResolvedValue(plans);
        await service.updateProject('p1', { name: 'Akispharma' });
        expect(plans[1].amount).toBe(3500);
        expect(proj.history).toBeNull();
      });

      it('пауза и архив тоже попадают в историю', async () => {
        const proj = akis();
        projectRepo.findOne.mockResolvedValue(proj);
        plannedPaymentRepo.find.mockResolvedValue([]);
        await service.updateProject('p1', { status: 'paused' });
        expect(proj.history[0].changes).toEqual([{ field: 'status', from: 'active', to: 'paused' }]);
        await expect(service.projectHistory('p1')).resolves.toMatchObject({ history: [expect.objectContaining({ changes: expect.any(Array) })] });
      });
    });

    it('правка названия банковского кредита не трогает график, правка платежа — перестраивает', async () => {
      const bank: any = { id: 'b1', name: 'Алиф', kind: 'bank', totalAmount: 12000, paidBefore: 0, monthlyPayment: 1000, dueDay: 15 };
      debtRepo.findOne.mockResolvedValue(bank);
      debtRepo.save.mockImplementation(async (v: any) => v);
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'late', debtId: 'b1', ym: '2026-10', status: 'expected', amount: 1000 },
      ]);
      plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
      await service.updateDebt('b1', { name: 'Кредит Алиф', note: 'на технику' });
      expect(plannedPaymentRepo.delete).not.toHaveBeenCalled();
      await service.updateDebt('b1', { monthlyPayment: 1500 });
      expect(plannedPaymentRepo.delete).toHaveBeenCalledWith(['late']);
    });

    it('новый банковский кредит: первый платёж не раньше сегодняшнего дня', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-14T07:00:00Z'));
      try {
        const saved: any = { id: 'b2', name: 'Кредит', kind: 'bank', totalAmount: 3000, paidBefore: 0, monthlyPayment: 1000, dueDay: 10 };
        debtRepo.count.mockResolvedValue(0);
        debtRepo.save.mockResolvedValue(saved);
        debtRepo.findOne.mockResolvedValue(saved);
        plannedPaymentRepo.find.mockResolvedValue([]);
        plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
        await service.createDebt({ name: 'Кредит', kind: 'bank', totalAmount: 3000, monthlyPayment: 1000, dueDay: 10 });
        const plans = plannedPaymentRepo.save.mock.calls.at(-1)![0];
        expect(plans.map((x: any) => x.dueDate)).toEqual(['2026-12-10', '2027-01-10', '2027-02-10']);
      } finally {
        jest.useRealTimers();
      }
    });

    it('платёж банку из журнала не принимается — его отмечают в «Рассрочках»', async () => {
      debtRepo.findOne.mockResolvedValue({ id: 'b1', kind: 'bank' });
      accountRepo.findOne.mockResolvedValue({ id: 'acc', archived: false });
      await expect(service.createOperation({ type: 'expense', amount: 1000, date: '2026-11-14', accountId: 'acc', debtId: 'b1' } as any))
        .rejects.toThrow('Платёж банку отмечается в «Рассрочках»');
      expect(txRepo.save).not.toHaveBeenCalled();
    });

    it('операция на архивный или несуществующий счёт не проводится', async () => {
      accountRepo.findOne.mockResolvedValueOnce({ id: 'old', archived: true });
      await expect(service.createOperation({ type: 'income', amount: 500, date: '2026-11-14', accountId: 'old' } as any))
        .rejects.toThrow('Счёт не найден или в архиве');
      accountRepo.findOne.mockResolvedValueOnce(null);
      await expect(service.createOperation({ type: 'income', amount: 500, date: '2026-11-14', accountId: 'nope' } as any))
        .rejects.toThrow('Счёт не найден или в архиве');
      expect(txRepo.save).not.toHaveBeenCalled();
    });

    it('доход «Обслуживание» без проекта считается в своём направлении', () => {
      const m: any = { ...emptyMaps, cat: new Map([['c-m', { id: 'c-m', key: 'maintenance' }]]) };
      expect((service as any).directionOf(transaction({ type: FinanceTxType.INCOME, categoryId: 'c-m' }), m)).toBe('maintenance');
    });

    it('частичное «Получено» у SMM: остаток без старого срока — его поставит правило +15 дней', async () => {
      const plan: any = { id: 'pp', projectId: 'p1', debtId: null, ym: '2026-11', partNo: 1, amount: 3500, status: 'expected', dueDate: '2026-11-05' };
      const created: any[] = [];
      plannedPaymentRepo.findOne.mockImplementation(async (o: any) => (o?.where?.id === 'pp' ? plan : null));
      plannedPaymentRepo.create.mockImplementation((v: any) => v);
      plannedPaymentRepo.save.mockImplementation(async (v: any) => { created.push(v); return v; });
      projectRepo.findOne.mockResolvedValue({ id: 'p1', name: 'Chrono', direction: 'smm' });
      categoryRepo.findOne.mockResolvedValue({ id: 'c-smm', key: 'smm', name: 'SMM' });
      // «Получено» проверяет счёт, как обычная операция (11.12.2026).
      accountRepo.findOne.mockResolvedValue({ id: 'acc', archived: false });
      txRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'tx-1' }));
      jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
      await service.receivePlannedPayment('pp', { accountId: 'acc', date: '2026-11-05', amount: 2000 });
      const rest = created.find((x) => x.status === 'expected');
      expect(rest).toMatchObject({ amount: 1500, partNo: 2, dueDate: null });
    });

    it('откат не удаляет следующий цикл, если прошлый оплачен в следующем месяце', async () => {
      // Октябрьский цикл оплачен 3 ноября → следующий план на декабрь.
      const plans: any[] = [
        { id: 'oct', projectId: 'p1', ym: '2026-10', status: 'received', amount: 3500, receivedTxId: 't-oct', auto: false },
        { id: 'dec', projectId: 'p1', ym: '2026-12', status: 'expected', amount: 3500, auto: true, dueDate: '2026-12-03' },
      ];
      projectRepo.findOne.mockResolvedValue({ id: 'p1', name: 'Chrono', direction: 'smm', tariff: 3500, contractDate: '2026-06-01', cycleAnchor: '2026-11-03' });
      projectRepo.save.mockImplementation(async (v: any) => v);
      plannedPaymentRepo.find.mockResolvedValue(plans);
      txRepo.findOne.mockResolvedValue({ id: 't-oct', date: '2026-11-03' });
      await (service as any).resyncSmmAfterUndo('p1');
      expect(plannedPaymentRepo.delete).not.toHaveBeenCalled();
    });

    it('правка суммы операции, связанной с оплатой SMM, меняет план и не создаёт второй', async () => {
      const manual: any = { id: 'pp', projectId: 'p1', ym: '2026-11', partNo: 1, amount: 3500, status: 'received', receivedTxId: 't1', auto: false };
      txRepo.findOne.mockResolvedValue(transaction({ id: 't1', type: FinanceTxType.INCOME, amount: 3000, projectId: 'p1', date: '2026-11-05' }));
      plannedPaymentRepo.findOne.mockImplementation(async (o: any) => (o?.where?.auto === false ? manual : null));
      plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
      const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
      await (service as any).syncSmmPartLink('t1');
      expect(manual.amount).toBe(3000);
      expect(plannedPaymentRepo.create).not.toHaveBeenCalled();
      expect(follow).toHaveBeenCalledWith('p1');
    });
  });

  describe('проверка 15.11.2026', () => {
    // Сервис с рассрочками: в общем beforeEach их нет (старые тесты
    // собирают сервис без последнего аргумента).
    const withInstallments = () => new FinanceService(
      txRepo as any, accountRepo as any, categoryRepo as any, projectRepo as any, employeeRepo as any,
      subscriptionRepo as any, debtRepo as any, plannedPaymentRepo as any, assetRepo as any, backupRepo as any,
      forecastAdjustmentRepo as any, payrollPeriodRepo as any,
      { find: jest.fn().mockResolvedValue([]), findOne: jest.fn().mockResolvedValue(null), save: jest.fn(async (v: any) => v) } as any,
      dataSource as any,
      {} as any,
      { sendToUser: jest.fn().mockResolvedValue(undefined), appUrl: 'https://crm.test' } as any,
      installmentRepo as any,
    );
    const smmProject = (over: any = {}) => ({
      id: 'p1', name: 'Chrono', direction: 'smm', tariff: 3500, status: 'active', archived: false,
      contractDate: '2026-06-05', cycleAnchor: '2026-11-05', ...over,
    });

    it('F1: возврат SMM с паузы — срок сдвинут, месяц цикла прежний, пауза запомнена', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-20T07:00:00Z'));
      try {
        const plan: any = { id: 'dec', projectId: 'p1', ym: '2026-12', partNo: 1, status: 'expected', amount: 3500, dueDate: '2026-12-05', auto: true };
        const proj: any = smmProject({ status: 'paused', pausedAt: '2026-11-20' });
        projectRepo.findOne.mockResolvedValue(proj);
        projectRepo.save.mockImplementation(async (v: any) => v);
        plannedPaymentRepo.find.mockResolvedValue([plan]);
        plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
        const query = jest.fn().mockResolvedValue([]);
        (dataSource as any).query = query;
        await service.updateProject('p1', { status: 'active' });
        expect(plan).toMatchObject({ ym: '2026-12', dueDate: '2027-01-04' });
        expect(query).toHaveBeenCalledWith(expect.stringContaining('"smmCycle"'), ['p1', JSON.stringify([{ from: '2026-11-20', days: 30 }])]);
        expect(proj).toMatchObject({ status: 'active', pausedAt: null, cycleAnchor: '2026-11-05' });
      } finally {
        jest.useRealTimers();
      }
    });

    it('F1: сверка после паузы не откатывает срок и не создаёт второй план цикла', async () => {
      const plans: any[] = [
        { id: 'nov', projectId: 'p1', ym: '2026-11', partNo: 1, status: 'received', amount: 3500, receivedTxId: 't-nov', auto: false },
        { id: 'dec', projectId: 'p1', ym: '2026-12', partNo: 1, status: 'expected', amount: 3500, dueDate: '2027-01-04', auto: true },
      ];
      projectRepo.findOne.mockResolvedValue(smmProject());
      plannedPaymentRepo.find.mockResolvedValue(plans);
      plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
      txRepo.findOne.mockResolvedValue({ id: 't-nov', date: '2026-11-05' });
      // Состояние цикла читается внутри транзакции сверки, после блокировки.
      managerQuery.mockImplementation(async (sql: string) =>
        (String(sql).includes('smmCycle') ? [{ s: { pauses: [{ from: '2026-11-20', days: 30 }] } }] : []));
      await (service as any).ensureSmmFollowUps('p1');
      expect(plans[1].dueDate).toBe('2027-01-04');
      expect(plannedPaymentRepo.create).not.toHaveBeenCalled();
      expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), ['fin-smm:p1']);
    });

    it('F13: удалённый вручную план следующего цикла сверка не создаёт снова', async () => {
      projectRepo.findOne.mockResolvedValue(smmProject());
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'nov', projectId: 'p1', ym: '2026-11', partNo: 1, status: 'received', amount: 3500, receivedTxId: 't-nov', auto: false },
      ]);
      txRepo.findOne.mockResolvedValue({ id: 't-nov', date: '2026-11-05' });
      managerQuery.mockImplementation(async (sql: string) =>
        (String(sql).includes('smmCycle') ? [{ s: { dismissed: [{ ym: '2026-12', kind: 'next' }] } }] : []));
      await (service as any).ensureSmmFollowUps('p1');
      expect(plannedPaymentRepo.save).not.toHaveBeenCalled();
    });

    it('F13: удаление ожидаемого плана SMM запоминается', async () => {
      const dec = { id: 'dec', projectId: 'p1', ym: '2026-12', partNo: 1, status: 'expected', amount: 3500, auto: true, receivedTxId: null };
      plannedPaymentRepo.findOne.mockResolvedValue(dec);
      plannedPaymentRepo.find.mockResolvedValue([dec]);
      projectRepo.findOne.mockResolvedValue(smmProject({ cycleAnchor: null }));
      const query = jest.fn().mockResolvedValue([]);
      (dataSource as any).query = query;
      await service.removePlannedPayment('dec');
      expect(query).toHaveBeenCalledWith(expect.stringContaining('{dismissed}'), ['p1', JSON.stringify([{ ym: '2026-12', kind: 'next' }])]);
    });

    it('F14: оплата до правки договора оставляет месяц цикла, день — из договора', async () => {
      const p: any = { id: 'p1', tariff: 3500, contractDate: '2026-06-25', cycleAnchor: null };
      txRepo.findOne.mockResolvedValue({ id: 't', date: '2026-11-05' });
      const cover = await (service as any).recomputeSmmAnchor(p, [
        { ym: '2026-10', status: 'received', amount: 3500, receivedTxId: 't' },
      ], { contractFrom: '2026-11-15' });
      expect(cover).toBe('2026-11-05');
      expect(p.cycleAnchor).toBe('2026-11-25');
      expect(projectRepo.update).toHaveBeenCalledWith('p1', { cycleAnchor: '2026-11-25' });
    });

    it('F2: полная оплата SMM из журнала закрывает ожидаемый план своего месяца', async () => {
      txRepo.findOne.mockResolvedValue(transaction({
        id: 't1', type: FinanceTxType.INCOME, amount: 3500, projectId: 'p1', date: '2026-12-05', categoryId: 'c-smm1',
      }));
      plannedPaymentRepo.findOne.mockResolvedValue(null);
      categoryRepo.findOne.mockResolvedValue({ id: 'c-smm1', key: 'smm1' });
      projectRepo.findOne.mockResolvedValue(smmProject());
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'dec', projectId: 'p1', ym: '2026-12', partNo: 1, status: 'expected', amount: 3500, dueDate: '2026-12-05' },
      ]);
      jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
      await (service as any).syncSmmPartLink('t1');
      expect(plannedPaymentRepo.save).toHaveBeenCalledWith(expect.objectContaining({
        ym: '2026-12', partNo: 1, amount: 3500, status: 'received', receivedTxId: 't1', auto: true,
      }));
      expect(plannedPaymentRepo.delete).toHaveBeenCalledWith('dec');
    });

    it('оплата части 2 из журнала в следующем месяце закрывает план своего цикла', async () => {
      txRepo.findOne.mockResolvedValue(transaction({
        id: 't2', type: FinanceTxType.INCOME, amount: 1500, projectId: 'p1', date: '2026-12-08', categoryId: 'c-smm2',
      }));
      plannedPaymentRepo.findOne.mockResolvedValue(null);
      categoryRepo.findOne.mockResolvedValue({ id: 'c-smm2', key: 'smm2' });
      projectRepo.findOne.mockResolvedValue(smmProject());
      // Часть 1 пришла 25.11 — срок части 2 (+15 дней, сдвиг паузы) уже в декабре.
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'nov-2', projectId: 'p1', ym: '2026-11', partNo: 2, status: 'expected', amount: 1500, dueDate: '2026-12-10' },
        { id: 'dec-1', projectId: 'p1', ym: '2026-12', partNo: 1, status: 'expected', amount: 3500, dueDate: '2026-12-05' },
      ]);
      jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
      await (service as any).syncSmmPartLink('t2');
      expect(plannedPaymentRepo.save).toHaveBeenCalledWith(expect.objectContaining({
        ym: '2026-11', partNo: 2, amount: 1500, status: 'received', receivedTxId: 't2',
      }));
      expect(plannedPaymentRepo.delete).toHaveBeenCalledWith('nov-2');
      expect(plannedPaymentRepo.delete).not.toHaveBeenCalledWith('dec-1');
    });

    it('правка суммы оплаты из журнала не переносит её из цикла', async () => {
      txRepo.findOne.mockResolvedValue(transaction({
        id: 't2', type: FinanceTxType.INCOME, amount: 1600, projectId: 'p1', date: '2026-12-08', categoryId: 'c-smm2',
      }));
      plannedPaymentRepo.findOne.mockImplementation(async (opts: any) =>
        (opts?.where?.auto ? { id: 'rcv', projectId: 'p1', ym: '2026-11', partNo: 2, status: 'received', receivedTxId: 't2', auto: true } : null));
      categoryRepo.findOne.mockResolvedValue({ id: 'c-smm2', key: 'smm2' });
      jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
      await (service as any).syncSmmPartLink('t2', '2026-12-08');
      expect(plannedPaymentRepo.update).toHaveBeenCalledWith('rcv', expect.objectContaining({ ym: '2026-11', amount: 1600 }));
    });

    it('F3: отмена операции платежа по рассрочке убирает платёж из рассрочки', async () => {
      const svc = withInstallments();
      txRepo.findOne.mockResolvedValue(transaction({ id: 'tx-inst', type: FinanceTxType.INCOME, amount: 500 }));
      plannedPaymentRepo.find.mockResolvedValue([]);
      managerQuery.mockResolvedValueOnce([{ id: 'inst-1' }]);
      installmentRepo.findOne.mockResolvedValue({
        id: 'inst-1', purchaseTxId: null,
        payments: [
          { id: 'pay-1', date: '2026-11-10', amount: 500, txId: 'tx-inst' },
          { id: 'pay-2', date: '2026-10-10', amount: 300, txId: 'tx-other' },
        ],
      });
      installmentRepo.save.mockImplementation(async (v: any) => v);
      await svc.removeTransaction('tx-inst');
      expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('finance_installments'), ['tx-inst', JSON.stringify([{ txId: 'tx-inst' }])]);
      expect(installmentRepo.save).toHaveBeenCalledWith(expect.objectContaining({
        id: 'inst-1', payments: [expect.objectContaining({ id: 'pay-2' })],
      }));
    });

    it('F4: «Отменить выплату» (kind=salary) не трогает аванс и бонус', async () => {
      const qb: any = {
        where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          transaction({ id: 'adv', employeeId: 'e1', amount: 1000, comment: 'Аванс' }),
          transaction({ id: 'bon', employeeId: 'e1', amount: 300, comment: 'Бонус — съёмка' }),
          transaction({ id: 'sal', employeeId: 'e1', amount: 4000, comment: 'Зарплата' }),
        ]),
        update: jest.fn().mockReturnThis(), set: jest.fn().mockReturnThis(),
        whereInIds: jest.fn().mockReturnThis(), execute: jest.fn().mockResolvedValue({}),
      };
      txRepo.createQueryBuilder.mockReturnValue(qb);
      jest.spyOn(service as any, 'refreshSalarySnapshot').mockResolvedValue(undefined);
      const res = await service.removeMonthExpenses({ ym: '2026-10', employeeId: 'e1', kind: 'salary' });
      expect(res.removed).toBe(1);
      expect(qb.whereInIds).toHaveBeenCalledWith(['sal']);
    });

    it('F5: настроенный штраф 0 — автоштраф не выставляется', async () => {
      // Время зафиксировано (10:00 по Душанбе = час запуска): раньше час брался
      // от «сейчас», и на границе часа тест проходил по чужой причине.
      jest.useFakeTimers().setSystemTime(new Date('2026-11-13T05:00:00Z'));
      try {
        const view = jest.spyOn(service, 'lateOfDay').mockResolvedValue({ pending: [], fined: [], forgiven: [] } as any);
        (dataSource as any).query = jest.fn().mockResolvedValue([{ autoFine: true, fineAmount: '0', runHour: 10, noticeDaysBefore: 0 }]);
        await service.autoFineLate();
        expect(view).not.toHaveBeenCalled();
        // Контроль: та же настройка с суммой 50 до разбора опозданий доходит.
        (dataSource as any).query = jest.fn().mockResolvedValue([{ autoFine: true, fineAmount: '50', runHour: 10, noticeDaysBefore: 0 }]);
        await service.autoFineLate().catch(() => undefined);
        expect(view).toHaveBeenCalledWith(undefined, 50);
      } finally {
        jest.useRealTimers();
      }
    });

    it('F5: человек, уже разобранный параллельно, второй штраф не получает', async () => {
      jest.spyOn(service, 'lateOfDay').mockResolvedValue({
        date: '2026-11-14', amountPerLate: 50, fined: [], forgiven: [],
        pending: [{ userId: 'u1', name: 'А', role: 'smm', arrivedAt: '09:50', startsAt: '09:00', lateMinutes: 50, employeeId: 'e1', linked: true, decision: null, amount: 50 }],
      } as any);
      const lateRepo = (service as any).lateRepo;
      lateRepo.create = jest.fn((v: any) => v);
      lateRepo.save = jest.fn().mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' }));
      const add = jest.spyOn(service, 'addEmployeeDeduction');
      const res = await service.applyLateFines({ date: '2026-11-14', amount: 50 });
      expect(res).toMatchObject({ created: 0, finedUserIds: [] });
      expect(add).not.toHaveBeenCalled();
    });

    it('F7: при переплате в снимок идёт фактически удержанная рассрочка', async () => {
      const svc = withInstallments();
      const emp: any = {
        id: 'e1', name: 'Бехруз', salary: 5000, salaryHistory: { '2026-01': 5000 }, hireDate: '2026-01-10',
        terminationDate: null, status: 'active', employmentHistory: null, salarySnapshots: null,
        bonuses: null, fines: null, vacations: null,
      };
      employeeRepo.findOne.mockResolvedValue(emp);
      employeeRepo.save.mockImplementation(async (v: any) => v);
      installmentRepo.find.mockResolvedValue([{
        id: 'i1', name: 'Телефон', employeeId: 'e1', totalAmount: 6000, monthlyAmount: 1000, startYm: '2026-10',
        paidBefore: 0, method: 'salary', overrides: null, payments: null, marks: null, dueDates: null,
      }]);
      jest.spyOn(svc as any, 'salaryTxForMonth').mockResolvedValue([
        transaction({ employeeId: 'e1', amount: 4500, salaryYm: '2026-10', comment: 'Зарплата', date: '2026-11-10' }),
      ]);
      await (svc as any).refreshSalarySnapshot('e1', '2026-10');
      expect(emp.salarySnapshots['2026-10']).toMatchObject({ paid: 4500, installment: 500, installments: { i1: 500 } });
    });

    describe('выдано лишнее (01.12.2026)', () => {
      const empOf = (over: Record<string, any> = {}): any => ({
        id: 'e1', name: 'Бехруз', salary: 5000, salaryHistory: { '2026-01': 5000 }, hireDate: '2026-01-10',
        terminationDate: null, status: 'active', employmentHistory: null, salarySnapshots: null,
        bonuses: { '2026-10': 1000 }, fines: null, vacations: null, ...over,
      });
      const rowOf = (svc: any, emp: any, amount: number, insts: any[] = []) => svc.salaryRowOf(emp, '2026-10', {
        salaryTx: [transaction({ employeeId: 'e1', amount, salaryYm: '2026-10', comment: 'Аванс', date: '2026-10-20' })],
        instMap: new Map([['e1', insts]]),
        vacCtx: { vacations: [], schedules: [] },
      });
      const phone = {
        id: 'i1', name: 'Телефон', employeeId: 'e1', totalAmount: 6000, monthlyAmount: 1000, startYm: '2026-10',
        paidBefore: 0, method: 'salary', overrides: null, payments: null, marks: null, dueDates: null,
      };

      it('оклад 5000 + бонус 1000, выдали 6100 — лишнее 100', () => {
        expect(rowOf(service, empOf(), 6100)).toMatchObject({ toPay: 0, overpaid: 100, overpaidInstallment: 0 });
        expect(rowOf(service, empOf(), 6000)).toMatchObject({ toPay: 0, overpaid: 0 });
        expect(rowOf(service, empOf(), 5900)).toMatchObject({ toPay: 100, overpaid: 0 });
      });

      it('после фиксации месяца лишнее за счёт рассрочки не пропадает', async () => {
        const svc: any = withInstallments();
        const emp = empOf();
        employeeRepo.findOne.mockResolvedValue(emp);
        employeeRepo.save.mockImplementation(async (v: any) => v);
        installmentRepo.find.mockResolvedValue([phone]);
        // Положено 6000 − 1000 рассрочки = 5000, выдали 5200.
        const before = rowOf(svc, emp, 5200, [phone]);
        expect(before).toMatchObject({ frozen: false, overpaid: 200, overpaidInstallment: 200 });

        jest.spyOn(svc, 'salaryTxForMonth').mockResolvedValue([
          transaction({ employeeId: 'e1', amount: 5200, salaryYm: '2026-10', comment: 'Аванс', date: '2026-10-20' }),
        ]);
        await svc.refreshSalarySnapshot('e1', '2026-10');
        expect(emp.salarySnapshots['2026-10']).toMatchObject({ installment: 800, installmentPlanned: 1000 });
        expect(rowOf(svc, emp, 5200, [phone])).toMatchObject({ frozen: true, installment: 800, overpaid: 200, overpaidInstallment: 200 });

        // Повторный пересчёт плановую сумму не теряет.
        await svc.refreshSalarySnapshot('e1', '2026-10');
        expect(emp.salarySnapshots['2026-10']).toMatchObject({ installment: 800, installmentPlanned: 1000 });
      });

      it('старые снимки без отметки о составе выплат лишнего не показывают', () => {
        const emp = empOf({ salarySnapshots: { '2026-10': { salary: 5000, paid: 9000, advance: 1000 } } });
        expect(rowOf(service, emp, 9000)).toMatchObject({ frozen: true, overpaid: 0, overpaidInstallment: 0 });
      });
    });

    // 02.12.2026: «удержано» — только после отметки «получил», недобор
    // прошлого месяца — «не списано» и «Удержать и эти N с.».
    describe('рассрочка в ведомости: получил / не списано', () => {
      const phone = (over: Record<string, any> = {}): any => ({
        id: 'i1', name: 'Телефон', employeeId: 'e1', totalAmount: 6000, monthlyAmount: 715, startYm: '2026-10',
        paidBefore: 0, method: 'salary', overrides: null, payments: null, marks: null, dueDates: null, ...over,
      });
      const empOf = (snaps: any): any => ({
        id: 'e1', name: 'Алиева', salary: 4000, salaryHistory: { '2026-01': 4000 }, hireDate: '2026-01-10',
        terminationDate: null, status: 'active', employmentHistory: null, salarySnapshots: snaps,
        bonuses: null, fines: null, vacations: null,
      });
      const novPaid = {
        '2026-11': { salary: 4000, paid: 3450, installment: 550, installments: { i1: 550 }, installmentPlanned: 715, paidAt: '2026-12-10', paidIncludesAdvance: true },
      };
      const rowOf = (emp: any, ym: string, inst: any) => (service as any).salaryRowOf(emp, ym, {
        salaryTx: [], instMap: new Map([['e1', [inst]]]), vacCtx: { vacations: [], schedules: [] },
      });

      it('выплаченный месяц: «на рассрочку», пока не отметили «получил»', () => {
        const [part] = rowOf(empOf(novPaid), '2026-11', phone()).installmentParts;
        expect(part).toMatchObject({ amount: 550, received: false, missed: { ym: '2026-11', amount: 165, got: 550 } });
        const [marked] = rowOf(empOf(novPaid), '2026-11', phone({ marks: { '2026-11': { date: '2026-12-11' } } })).installmentParts;
        expect(marked).toMatchObject({ received: true, receivedAt: '2026-12-11' });
      });

      it('открытый месяц показывает недобор прошлого, поднятая сумма его закрывает', () => {
        const [part] = rowOf(empOf(novPaid), '2026-12', phone()).installmentParts;
        expect(part).toMatchObject({ amount: 715, planned: 715, received: false, missed: { ym: '2026-11', amount: 165, got: 550 }, caughtUp: null });
        const [caught] = rowOf(empOf(novPaid), '2026-12', phone({ overrides: { '2026-12': 880 } })).installmentParts;
        expect(caught).toMatchObject({ amount: 880, missed: null, caughtUp: { ym: '2026-11', amount: 165 } });
      });

      it('«получил» ставится и после выплаты зарплаты, на суммы не влияет', async () => {
        const inst = phone();
        installmentRepo.findOne.mockResolvedValue(inst);
        installmentRepo.save.mockImplementation(async (v: any) => v);
        employeeRepo.findOne.mockResolvedValue(empOf(novPaid));
        const svc: any = withInstallments();
        const res = await svc.setInstallmentMark('i1', { ym: '2026-11', on: true });
        expect(res.marks['2026-11']).toEqual({ date: expect.any(String) });
        expect(res.overrides).toEqual({});

        const off = await svc.setInstallmentMark('i1', { ym: '2026-11', on: false });
        expect(off.marks).toEqual({});
      });

      it('если из выплаченной зарплаты ничего не удержали — отметить нельзя', async () => {
        installmentRepo.findOne.mockResolvedValue(phone());
        employeeRepo.findOne.mockResolvedValue(empOf({ '2026-11': { paid: 4000, paidAt: '2026-12-10' } }));
        const svc: any = withInstallments();
        await expect(svc.setInstallmentMark('i1', { ym: '2026-11', on: true })).rejects.toThrow('ничего не удержали');
      });
    });

    it('месяц, закрытый авансом, открывается для правок без движения денег', async () => {
      const emp: any = {
        id: 'e1', name: 'Бехруз',
        salarySnapshots: { '2026-10': { paid: 5000 }, '2026-11': { paid: 4000, advance: 4000, paidIncludesAdvance: true } },
      };
      employeeRepo.findOne.mockResolvedValue(emp);
      employeeRepo.save.mockImplementation(async (v: any) => v);
      const open = jest.spyOn(service as any, 'assertPayrollPeriodOpen').mockResolvedValue({ status: 'open' });
      jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([
        transaction({ employeeId: 'e1', amount: 4000, salaryYm: '2026-11', comment: 'Аванс' }),
      ]);
      txRepo.save.mockClear();
      txRepo.createQueryBuilder.mockClear();

      await expect(service.unlockEmployeeMonth('e1', '2026-11')).resolves.toMatchObject({ unlocked: true });
      expect(emp.salarySnapshots).toEqual({ '2026-10': { paid: 5000 } });
      expect(open).toHaveBeenCalledWith('2026-11', expect.anything());
      expect(txRepo.save).not.toHaveBeenCalled();
      expect(txRepo.createQueryBuilder).not.toHaveBeenCalled();

      // Повторный вызов ничего не меняет.
      employeeRepo.save.mockClear();
      await expect(service.unlockEmployeeMonth('e1', '2026-11')).resolves.toMatchObject({ unlocked: false });
      expect(employeeRepo.save).not.toHaveBeenCalled();
    });

    it('месяц, где выплата записана только в снимке, не открывается', async () => {
      const emp: any = { id: 'e1', name: 'Бехруз', salarySnapshots: { '2026-03': { paid: 4000, advance: 1000 } } };
      employeeRepo.findOne.mockResolvedValue(emp);
      employeeRepo.save.mockClear();
      jest.spyOn(service as any, 'assertPayrollPeriodOpen').mockResolvedValue({ status: 'open' });
      jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([]);
      await expect(service.unlockEmployeeMonth('e1', '2026-03')).rejects.toThrow('без операций');
      expect(emp.salarySnapshots['2026-03']).toMatchObject({ paid: 4000 });
      expect(employeeRepo.save).not.toHaveBeenCalled();
    });

    it('в закрытом периоде месяц одного сотрудника не открыть', async () => {
      const emp: any = { id: 'e1', name: 'Бехруз', salarySnapshots: { '2026-11': { paid: 4000 } } };
      employeeRepo.findOne.mockResolvedValue(emp);
      employeeRepo.save.mockClear();
      jest.spyOn(service as any, 'assertPayrollPeriodOpen').mockRejectedValue(new Error('Зарплатный период 2026-11 закрыт'));
      await expect(service.unlockEmployeeMonth('e1', '2026-11')).rejects.toThrow('закрыт');
      await expect(service.unlockEmployeeMonth('e1')).rejects.toThrow('Укажите месяц');
      expect(emp.salarySnapshots).toEqual({ '2026-11': { paid: 4000 } });
      expect(employeeRepo.save).not.toHaveBeenCalled();
    });

    it('F9: к концу срока остаток ровно 0, неполный месяц не считается', () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-15T07:00:00Z'));
      try {
        expect((service as any).decorateAsset({ id: 'a', price: 1000, serviceMonths: 3, purchaseDate: '2026-08-01', status: 'in_use' }))
          .toMatchObject({ depreciated: 1000, residual: 0, wornOut: true });
        expect((service as any).decorateAsset({ id: 'b', price: 1000, serviceMonths: 3, purchaseDate: '2026-10-20', status: 'in_use' }))
          .toMatchObject({ monthsElapsed: 0, depreciated: 0, residual: 1000 });
      } finally {
        jest.useRealTimers();
      }
    });

    it('F11: план разработки в доходе по направлениям — платежи месяца, а не сумма договора', async () => {
      const dev: any = { id: 'd1', name: 'Сайт', direction: 'development', tariff: 370050, status: 'active', archived: false };
      jest.spyOn(service as any, 'maps').mockResolvedValue({ ...emptyMaps, projects: [dev], proj: new Map([['d1', dev]]) });
      plannedPaymentRepo.find.mockResolvedValue([
        { id: 'a', projectId: 'd1', ym: '2026-11', status: 'expected', amount: 20000 },
        { id: 'b', projectId: 'd1', ym: '2026-11', status: 'received', amount: 10000, receivedTxId: 't' },
        { id: 'c', projectId: 'd1', ym: '2026-12', status: 'expected', amount: 50000 },
      ]);
      txRepo.find.mockResolvedValue([]);
      const rows = await service.incomeDirections('2026-11');
      expect(rows.find(r => r.direction === 'development')).toMatchObject({ plan: 30000, expected: 20000 });
    });

    it('F15: перестройка графика банка начинается с самого раннего неоплаченного месяца', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-11-14T07:00:00Z'));
      try {
        debtRepo.findOne.mockResolvedValue({ id: 'b1', name: 'Кредит', kind: 'bank', totalAmount: 3000, paidBefore: 0, monthlyPayment: 1000, dueDay: 10 });
        plannedPaymentRepo.find.mockResolvedValue([{ id: 'oct', debtId: 'b1', ym: '2026-10', status: 'expected', amount: 1000 }]);
        plannedPaymentRepo.save.mockImplementation(async (v: any) => v);
        await (service as any).regenerateDebtSchedule('b1');
        const plans = plannedPaymentRepo.save.mock.calls.at(-1)![0];
        expect(plans.map((x: any) => x.dueDate)).toEqual(['2026-10-10', '2026-11-10', '2026-12-10']);
      } finally {
        jest.useRealTimers();
      }
    });

    it('F16: «Получено» и «Оплатить сразу» будущей датой не принимаются', async () => {
      await expect(service.receivePlannedPayment('pp', { accountId: 'acc', date: '2999-01-01' }))
        .rejects.toThrow('не может быть в будущем');
      await expect(service.payNow({ projectId: 'p1', accountId: 'acc', ym: '2999-01', amount: 100, date: '2999-01-01' }))
        .rejects.toThrow('не может быть в будущем');
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('S5: правка корректировки прогноза — только свои поля и с проверкой', async () => {
      const created = new Date('2026-11-01T00:00:00Z');
      forecastAdjustmentRepo.findOne.mockResolvedValue({
        id: 'a1', name: 'Аренда', type: 'expense', amount: 100, startYm: '2026-11', endYm: null,
        recurrence: 'once', scenario: 'all', note: null, createdAt: created,
      });
      forecastAdjustmentRepo.save.mockImplementation(async (v: any) => v);
      const saved = await service.updateForecastAdjustment('a1', { amount: '250', id: 'hacked', createdAt: 'x' });
      expect(saved).toMatchObject({ id: 'a1', amount: 250, createdAt: created });
      await expect(service.updateForecastAdjustment('a1', { type: 'loan' })).rejects.toThrow('Неверный тип');
      await expect(service.updateForecastAdjustment('a1', { endYm: '2026-01' })).rejects.toThrow('раньше месяца начала');
    });

    it('F6: «Моя зарплата» — история закрытых месяцев как в ведомости', async () => {
      const emp: any = {
        id: 'e1', userId: 'u1', name: 'Бехруз', role: null, category: null, salary: 5000,
        salaryHistory: { '2026-01': 5000 }, hireDate: '2026-01-10', terminationDate: null, status: 'active',
        employmentHistory: null, bonuses: null, fines: null, vacations: null, advances: null,
        // Старый снимок: в «окладе» лежит аванс, paid — без аванса.
        salarySnapshots: { '2026-09': { salary: 1000, advance: 1000, paid: 4000, bonus: 0, fine: 0, paidAt: '2026-10-10' } },
      };
      employeeRepo.findOne.mockResolvedValue(emp);
      jest.spyOn(service as any, 'salaryTxForMonth').mockResolvedValue([]);
      txRepo.find.mockResolvedValue([
        transaction({ employeeId: 'e1', amount: 1000, comment: 'Аванс', date: '2026-09-25', salaryYm: '2026-09' }),
        transaction({ employeeId: 'e1', amount: 4000, comment: 'Зарплата', date: '2026-10-10', salaryYm: '2026-09' }),
      ]);
      const res: any = await service.mySalary('u1', '2026-11');
      expect(res.history[0]).toMatchObject({ ym: '2026-09', salary: 5000, paid: 5000 });
    });

    it('«Моя зарплата»: привязка строки по имени попадает в журнал финансов', async () => {
      const emp: any = { id: 'e1', userId: null, name: 'Петров Иван', status: 'active' };
      employeeRepo.findOne.mockResolvedValue(null);
      employeeRepo.find.mockResolvedValue([emp]);
      employeeRepo.save.mockImplementation(async (v: any) => v);
      (dataSource as any).query = jest.fn(async (sql: string) => sql.includes('WHERE id = $1')
        ? [{ name: 'Иван Петров' }]
        : [{ id: 'u1', name: 'Иван Петров' }]);
      (dataSource as any).getRepository = (entity: any) => (entity === FinanceActivity ? activityRepo : undefined);
      activityRepo.create.mockImplementation((v: any) => v);

      const found = await (service as any).resolveMyEmployee('u1');

      expect(found).toMatchObject({ id: 'e1', userId: 'u1' });
      expect(activityRepo.save).toHaveBeenCalledWith(expect.objectContaining({
        userId: 'u1', action: 'Зарплатная строка привязана к аккаунту по имени', details: { employeeId: 'e1' },
      }));
    });
  });
});

describe('workedInFinanceMonth', () => {
  it('does not add an employee to months before hiring', () => {
    expect(workedInFinanceMonth({
      hireDate: '2026-07-24',
      status: 'active',
    }, '2026-06')).toBe(false);
    expect(workedInFinanceMonth({
      hireDate: '2026-07-24',
      status: 'active',
    }, '2026-07')).toBe(true);
  });

  it('keeps the termination month but excludes following months', () => {
    const employee = {
      hireDate: '2026-05-01',
      terminationDate: '2026-07-10',
      status: 'fired',
    };
    expect(workedInFinanceMonth(employee, '2026-07')).toBe(true);
    expect(workedInFinanceMonth(employee, '2026-08')).toBe(false);
  });

  it('shows a legacy fired employee only in a frozen historical month', () => {
    const employee = {
      hireDate: '2026-05-01',
      status: 'fired',
      salarySnapshots: { '2026-06': { paid: 5_000 } },
    };
    expect(workedInFinanceMonth(employee, '2026-06')).toBe(true);
    expect(workedInFinanceMonth(employee, '2026-07')).toBe(false);
  });

  it('does not fill the gap between two employment periods', () => {
    const employee = {
      hireDate: '2026-07-20',
      status: 'active',
      employmentHistory: [{
        hireDate: '2026-01-10',
        terminationDate: '2026-03-15',
      }],
    };
    expect(workedInFinanceMonth(employee, '2026-02')).toBe(true);
    expect(workedInFinanceMonth(employee, '2026-05')).toBe(false);
    expect(workedInFinanceMonth(employee, '2026-07')).toBe(true);
  });

  it('keeps a frozen legacy month visible after rehire', () => {
    const employee = {
      hireDate: '2026-07-20',
      status: 'active',
      salarySnapshots: { '2026-06': { paid: 5_000 } },
    };
    expect(workedInFinanceMonth(employee, '2026-06')).toBe(true);
  });
});

describe('salaryForFinanceMonth', () => {
  it('uses the latest rate effective in the selected month', () => {
    const employee = {
      salary: 7_000,
      salaryHistory: {
        '2026-01': 5_000,
        '2026-07': 7_000,
      },
    };
    expect(salaryForFinanceMonth(employee, '2026-06')).toBe(5_000);
    expect(salaryForFinanceMonth(employee, '2026-07')).toBe(7_000);
  });
});

describe('repairFinanceSalaryHistory', () => {
  it('removes an advance/final-payment snapshot that was saved as a rate', () => {
    expect(repairFinanceSalaryHistory({
      salary: 1_500,
      hireDate: '2026-04-30',
      salaryHistory: {
        '2026-04': 1_500,
        '2026-06': 2_000,
        '2026-07': 1_500,
      },
      salarySnapshots: {
        '2026-06': { salary: 2_000 },
      },
    }, {
      asOfYm: '2026-08',
      baselineSalary: 1_500,
    })).toEqual({ '2026-04': 1_500 });
  });

  it('repairs the old snapshot decrease but keeps the real current raise', () => {
    expect(repairFinanceSalaryHistory({
      salary: 5_000,
      hireDate: '2026-03-26',
      salaryHistory: {
        '2026-03': 5_000,
        '2026-06': 3_500,
        '2026-07': 5_000,
      },
      salarySnapshots: {
        '2026-06': { salary: 3_500 },
      },
    }, {
      asOfYm: '2026-08',
      baselineSalary: 4_000,
      confirmedRates: { '2026-03': 4_000 },
    })).toEqual({
      '2026-03': 4_000,
      '2026-07': 5_000,
    });
  });

  it('preserves an explicitly entered rate even when a snapshot has the same amount', () => {
    expect(repairFinanceSalaryHistory({
      salary: 5_000,
      hireDate: '2026-03-01',
      salaryHistory: { '2026-03': 4_000, '2026-07': 5_000 },
      salarySnapshots: { '2026-07': { salary: 5_000 } },
    }, {
      asOfYm: '2026-08',
      baselineSalary: 4_000,
      explicitRates: { '2026-07': 5_000 },
    })).toEqual({ '2026-03': 4_000, '2026-07': 5_000 });
  });
});

describe('legacy Notion payroll facts', () => {
  it('contains only pre-June months and preserves the source totals', () => {
    const totals: Record<string, number> = {};
    for (const employee of NOTION_PAYROLL_HISTORY) {
      for (const [ym, amount] of Object.entries(employee.paidByYm)) {
        expect(ym < '2026-06').toBe(true);
        totals[ym] = (totals[ym] || 0) + amount;
      }
    }
    expect(totals).toEqual({
      '2026-03': 6_800,
      '2026-04': 12_900,
      '2026-05': 22_350,
    });
    expect(NOTION_CONFIRMED_SALARY_HISTORY).toEqual([
      { name: 'Навруз Марданов Шаймарданович', effectiveYm: '2026-03', salary: 4_000 },
    ]);
  });
});
