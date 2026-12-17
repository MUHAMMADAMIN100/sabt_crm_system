import { FinanceService } from './finance.service';
import { FinanceTransaction, FinanceTxStatus, FinanceTxType } from './finance-transaction.entity';
import { FinanceAccount } from './entities/finance-account.entity';
import { FinanceCategory } from './entities/finance-category.entity';
import { FinanceProject } from './entities/finance-project.entity';
import { FinanceEmployee } from './entities/finance-employee.entity';
import { FinanceSubscription } from './entities/finance-subscription.entity';
import { FinanceDebt } from './entities/finance-debt.entity';
import { FinancePlannedPayment } from './entities/finance-planned-payment.entity';
import { FinancePayrollPeriod } from './entities/finance-payroll-period.entity';
import { FinanceInstallment } from './entities/finance-installment.entity';
import { receivedOutsideMonth } from './income-expected.logic';
import { ProjectHistoryEntry } from './project-history.logic';

/** QA доходов 17.12.2026: «ждём» Дизайна как на карточке, тариф цикла по
 *  истории проекта (обслуживание, SMM, «Прогноз»), оплаченный заранее цикл в
 *  «Прогнозе», аванс в снимке закрытого месяца и «Оплатить сразу» для SMM.
 *  Сервис собирается по позициям, как в finance-qa-fixes.spec.ts. */

const repository = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  count: jest.fn().mockResolvedValue(0),
  create: jest.fn((value) => value),
  save: jest.fn(async (value) => value),
  update: jest.fn(),
  delete: jest.fn(),
  query: jest.fn().mockResolvedValue([]),
  createQueryBuilder: jest.fn(),
});

function transaction(overrides: Partial<FinanceTransaction>): FinanceTransaction {
  return {
    id: 'tx-1',
    type: FinanceTxType.INCOME,
    amount: 0,
    date: '2026-12-01',
    status: FinanceTxStatus.COMPLETED,
    accountId: 'acc-1',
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

/** Запись истории проекта «тариф from → to с месяца fromYm». */
const tariffChange = (from: number, to: number, fromYm: string): ProjectHistoryEntry[] => [{
  at: '2026-12-01T06:00:00Z', by: 'u1', byName: 'Владелец',
  changes: [{ field: 'tariff', from, to, fromYm }],
}];

const project = (overrides: Record<string, any>) => ({
  name: 'Проект', cycleAnchor: null, archived: false, status: 'active', retentionMonths: null,
  multiMonth: false, note: null, history: null, stages: null, ...overrides,
});

function build() {
  const txRepo = repository();
  const accRepo = repository();
  const catRepo = repository();
  const projRepo = repository();
  const empRepo = repository();
  const subRepo = repository();
  const debtRepo = repository();
  const ppRepo = repository();
  const payrollPeriodRepo = repository();
  const instRepo = repository();
  const lateRepo = repository();
  const managerQuery = jest.fn().mockResolvedValue([]);
  const repos = new Map<any, any>([
    [FinanceTransaction, txRepo], [FinanceAccount, accRepo], [FinanceCategory, catRepo],
    [FinanceProject, projRepo], [FinanceEmployee, empRepo], [FinanceSubscription, subRepo],
    [FinanceDebt, debtRepo], [FinancePlannedPayment, ppRepo], [FinancePayrollPeriod, payrollPeriodRepo],
    [FinanceInstallment, instRepo],
  ]);
  const ds = {
    transaction: jest.fn(async (...args: any[]) => {
      const callback = args[args.length - 1];
      return callback({ query: managerQuery, getRepository: (entity: any) => repos.get(entity) });
    }),
    query: jest.fn().mockResolvedValue([]),
  };
  const telegram = { sendToUser: jest.fn().mockResolvedValue(undefined), appUrl: 'https://crm.test' };
  const service = new FinanceService(
    txRepo as any, accRepo as any, catRepo as any, projRepo as any, empRepo as any, subRepo as any,
    debtRepo as any, ppRepo as any, repository() as any, repository() as any, repository() as any,
    payrollPeriodRepo as any, lateRepo as any, ds as any, {} as any, telegram as any, instRepo as any,
  );
  return { service, txRepo, accRepo, catRepo, projRepo, empRepo, ppRepo, payrollPeriodRepo, instRepo, ds, managerQuery };
}

/** Справочники «Финансов» (maps) с этими проектами. */
function mockMaps(service: FinanceService, projects: any[]) {
  jest.spyOn(service as any, 'maps').mockResolvedValue({
    accounts: [], categories: [], projects, employees: [], subscriptions: [], debts: [], realDebts: [],
    acc: new Map(), cat: new Map(), proj: new Map<string, any>(projects.map(p => [p.id, p] as [string, any])),
    emp: new Map(), sub: new Map(), debt: new Map(),
  });
}

describe('QA 17.12.2026 п.1 — «ждём» Дизайна на странице = карточка «Дохода»', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('план со сроком в январе и разовый клиент без плана декабрь не раздувают', async () => {
    const { service, txRepo, ppRepo } = build();
    // Помесячный клиент: часть со сроком 20.12 и часть, записанная в декабрь,
    // но со сроком 06.01. Разовый клиент с договором в декабре заплатил 3 000 из 8 000.
    const d1 = project({ id: 'D1', name: 'Брендбук', direction: 'design', tariff: 20_000, contractDate: '2026-11-01', multiMonth: true });
    const d2 = project({ id: 'D2', name: 'Логотип', direction: 'design', tariff: 8_000, contractDate: '2026-12-03' });
    mockMaps(service, [d1, d2]);
    ppRepo.find.mockResolvedValue([
      { id: 'pp1', projectId: 'D1', ym: '2026-12', partNo: 1, status: 'expected', dueDate: '2026-12-20', amount: 4_000, receivedTxId: null },
      { id: 'pp2', projectId: 'D1', ym: '2026-12', partNo: 2, status: 'expected', dueDate: '2027-01-06', amount: 10_000, receivedTxId: null },
    ]);
    txRepo.find.mockResolvedValue([
      transaction({ id: 'tx-d2', amount: 3_000, date: '2026-12-05', projectId: 'D2' }),
    ]);

    const page: any = await service.incomeDirectionDetail('design', '2026-12');
    const card = (await service.incomeDirections('2026-12')).find(d => d.direction === 'design')!;

    // Было: 14 000 (оба плана с месяцем «декабрь») + 5 000 (8 000 − 3 000) = 19 000.
    expect(page.stats).toMatchObject({ expected: 4_000, received: 3_000 });
    expect(card).toMatchObject({ expected: 4_000, received: 3_000 });
  });
});

describe('QA 17.12.2026 п.3 — «Прогноз»: цикл, оплаченный заранее, второй раз не ждём', () => {
  it('receivedOutsideMonth: деньги пришли в другом месяце или вне счёта — вычитаем', () => {
    const dates = new Map([['tx-dec', '2026-12-05'], ['tx-jan-early', '2026-12-16'], ['tx-jan', '2027-01-04']]);
    const plans = [
      { ym: '2027-01', status: 'received', amount: 5_000, receivedTxId: 'tx-jan-early' },
      { ym: '2027-01', status: 'received', amount: 700, receivedTxId: null },
      { ym: '2027-01', status: 'expected', amount: 1_000, receivedTxId: null },
      { ym: '2026-12', status: 'received', amount: 5_000, receivedTxId: 'tx-dec' },
    ];
    expect(receivedOutsideMonth(plans, '2027-01', dates)).toBe(5_700);
  });

  it('receivedOutsideMonth: операция датирована этим месяцем или отменена — не вычитаем', () => {
    const dates = new Map([['tx-jan', '2027-01-04']]);
    expect(receivedOutsideMonth([
      // Уже в поступлениях января — второй раз не вычитаем.
      { ym: '2027-01', status: 'received', amount: 5_000, receivedTxId: 'tx-jan' },
      // Операция отменена (среди проведённых её нет) — денег не было.
      { ym: '2027-01', status: 'received', amount: 3_000, receivedTxId: 'tx-cancelled' },
    ], '2027-01', dates)).toBe(0);
  });

  it('январь, оплаченный в декабре, не прогнозируется; обслуживание — по тарифу своего месяца', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z'));
    try {
      const { service, txRepo, projRepo, ppRepo } = build();
      const smm = project({ id: 'S', name: 'Клиент SMM', direction: 'smm', tariff: 5_000, contractDate: '2026-10-05' });
      // Обслуживание: 1 000 до января, с января 800 (история проекта).
      const site = project({
        id: 'M', name: 'Сайт', direction: 'maintenance', tariff: 800, contractDate: '2026-10-01',
        history: tariffChange(1_000, 800, '2027-01'),
      });
      projRepo.find.mockResolvedValue([smm, site]);
      ppRepo.find.mockResolvedValue([
        { id: 'pp-dec', projectId: 'S', ym: '2026-12', partNo: 1, status: 'received', amount: 5_000, receivedTxId: 'tx-dec', dueDate: '2026-12-05' },
        // Цикл января клиент оплатил 16 декабря.
        { id: 'pp-jan', projectId: 'S', ym: '2027-01', partNo: 1, status: 'received', amount: 5_000, receivedTxId: 'tx-jan', dueDate: '2027-01-05' },
        { id: 'pp-feb', projectId: 'S', ym: '2027-02', partNo: 1, status: 'expected', amount: 5_000, receivedTxId: null, dueDate: '2027-02-16' },
      ]);
      txRepo.find.mockResolvedValue([
        transaction({ id: 'tx-dec', amount: 5_000, date: '2026-12-05', projectId: 'S' }),
        transaction({ id: 'tx-jan', amount: 5_000, date: '2026-12-16', projectId: 'S' }),
      ]);
      jest.spyOn(service, 'accountsBalances').mockResolvedValue({
        perAccount: [], total: { startBalance: 0, income: 0, expense: 0, balance: 0 },
      } as any);

      const res = await service.forecast('2026-12', 3, 'base');
      const source = (ym: string, key: string) => res.rows.find(r => r.ym === ym)!.incomeSources.find((s: any) => s.key === key);

      // Было: «Регулярный доход» января 5 000 — второй раз за уже полученный цикл.
      expect(source('2027-01', 'recurring:S')).toBeUndefined();
      expect(source('2026-12', 'recurring:S')).toBeUndefined();
      expect(source('2027-02', 'plan:pp-feb')).toMatchObject({ amount: 5_000 });
      // Было: 800 и в декабре — сегодняшний тариф вместо тарифа месяца.
      expect(source('2026-12', 'recurring:M')).toMatchObject({ amount: 1_000 });
      expect(source('2027-01', 'recurring:M')).toMatchObject({ amount: 800 });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('QA 17.12.2026 п.4 — тариф прошлого цикла по истории проекта', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('«Обслуживание»: ячейки и «не пришло» за ноябрь — по старому тарифу, как «план» карточки', async () => {
    const { service, ppRepo, txRepo } = build();
    const site = project({
      id: 'M', name: 'Сайт', direction: 'maintenance', tariff: 800, contractDate: '2026-10-10',
      history: tariffChange(1_000, 800, '2026-12'),
    });
    mockMaps(service, [site]);
    ppRepo.find.mockResolvedValue([]);
    txRepo.find.mockResolvedValue([]);

    const dec: any = await service.incomeDirectionDetail('maintenance', '2026-12');
    const cell = (ym: string) => dec.rows[0].cells.find((c: any) => c.ym === ym).plans[0];
    // Было: 800 во всех месяцах.
    expect(cell('2026-10')).toMatchObject({ amount: 1_000, virtual: true });
    expect(cell('2026-11')).toMatchObject({ amount: 1_000, virtual: true });
    expect(cell('2026-12')).toMatchObject({ amount: 800, virtual: true });

    const nov: any = await service.incomeDirectionDetail('maintenance', '2026-11');
    expect(nov.stats.expected).toBe(1_000);
    const card = (await service.incomeDirections('2026-11')).find(d => d.direction === 'maintenance')!;
    expect(card).toMatchObject({ expected: 1_000, plan: 1_000 });
  });

  it('SMM: срок без плана за прошлый цикл — тариф того цикла', async () => {
    const { service, ppRepo, txRepo } = build();
    const client = project({
      id: 'S', name: 'Клиент', direction: 'smm', tariff: 3_000, contractDate: '2026-10-20',
      history: tariffChange(5_000, 3_000, '2026-12'),
    });
    mockMaps(service, [client]);
    ppRepo.find.mockResolvedValue([]);
    txRepo.find.mockResolvedValue([]);

    const res: any = await service.incomeDirectionDetail('smm', '2026-12');
    const row = res.rows[0];
    expect(row.due).toMatchObject({ date: '2026-11-20', state: 'late', planned: false });
    // Было: 3 000 — сегодняшний тариф за ноябрьский цикл.
    expect(row).toMatchObject({ remaining: 5_000, overdue: 5_000 });
    expect(res.summary).toMatchObject({ expected: 5_000, overdue: 5_000 });
  });
});

describe('QA 17.12.2026 п.5 — закрытие месяца ЗП: аванс только выданный', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  function prepare(salaryTx: FinanceTransaction[]) {
    const ctx = build();
    const employee: any = {
      id: 'e1', name: 'Сотрудник', role: null, status: 'active', salary: 5_000, salaryHistory: null,
      // Старое поле «аванс за месяц» (POST employees/:id/advance) — не выплата.
      advances: { '2026-11': 1_000 }, salarySnapshots: null, bonuses: null, fines: null, vacations: null,
    };
    ctx.payrollPeriodRepo.findOne.mockImplementation(async (o: any) => ({
      ym: o?.where?.ym, status: 'open', closedAt: null, closedById: null, reopenedAt: null,
    }));
    ctx.empRepo.find.mockResolvedValue([employee]);
    jest.spyOn(ctx.service as any, 'salaryTxForMonth').mockResolvedValue(salaryTx);
    return { ...ctx, employee };
  }

  it('без аванс-операций старое поле advances в снимок не попадает — нет лишнего «выплачено»', async () => {
    const salary = transaction({
      id: 'tx-sal', type: FinanceTxType.EXPENSE, amount: 5_000, date: '2026-12-10',
      employeeId: 'e1', salaryYm: '2026-11', comment: 'Зарплата',
    });
    const { service, employee, empRepo } = prepare([salary]);

    await service.closeSalaryMonth('2026-11', 'u1');

    expect(empRepo.save).toHaveBeenCalledTimes(1);
    // Было: advance 1 000 → закрытый месяц показывал «выплачено» 6 000.
    expect(employee.salarySnapshots['2026-11']).toMatchObject({ advance: 0, paid: 5_000, paidIncludesAdvance: true });
    const row = (service as any).salaryRowOf(employee, '2026-11', {
      salaryTx: [salary], instMap: new Map(), vacCtx: { vacations: [], schedules: [] },
    });
    expect(row).toMatchObject({ frozen: true, advance: 0, paid: 5_000, overpaid: 0 });
  });

  it('выданный операцией аванс по-прежнему в снимке', async () => {
    const { service, employee } = prepare([
      transaction({ id: 'tx-adv', type: FinanceTxType.EXPENSE, amount: 1_000, date: '2026-11-25', employeeId: 'e1', salaryYm: '2026-11', comment: 'Аванс' }),
      transaction({ id: 'tx-sal', type: FinanceTxType.EXPENSE, amount: 4_000, date: '2026-12-10', employeeId: 'e1', salaryYm: '2026-11', comment: 'Зарплата' }),
    ]);

    await service.closeSalaryMonth('2026-11', 'u1');

    expect(employee.salarySnapshots['2026-11']).toMatchObject({ advance: 1_000, paid: 5_000 });
  });
});

describe('QA 17.12.2026 п.6 — «Оплатить сразу» по SMM закрывает ожидаемый план своего цикла', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  function prepare(direction: string) {
    const ctx = build();
    ctx.accRepo.findOne.mockResolvedValue({ id: 'acc-1', archived: false });
    ctx.projRepo.findOne.mockResolvedValue(project({ id: 'S', name: 'Клиент', direction, tariff: 5_000, contractDate: '2026-10-05' }));
    ctx.catRepo.findOne.mockResolvedValue({ id: 'cat', name: 'SMM' });
    const dupQb: any = {};
    for (const m of ['where', 'andWhere']) dupQb[m] = jest.fn(() => dupQb);
    dupQb.getOne = jest.fn().mockResolvedValue(null);
    ctx.ppRepo.createQueryBuilder.mockReturnValue(dupQb);
    ctx.txRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'tx-new' }));
    // Устаревшая страница: остаток цикла уже стоит ожидаемым планом.
    ctx.ppRepo.find.mockResolvedValue([
      { id: 'pp-rest', projectId: 'S', ym: '2026-12', partNo: 2, status: 'expected', amount: 2_000, dueDate: '2026-12-20' },
    ]);
    jest.spyOn(ctx.service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
    return ctx;
  }

  it('SMM: полученная часть есть, ожидаемый остаток того же месяца снят', async () => {
    const { service, ppRepo, managerQuery } = prepare('smm');

    const res = await service.payNow({ projectId: 'S', ym: '2026-12', partNo: 2, amount: 2_000, accountId: 'acc-1', date: '2026-12-16' });

    expect(res).toMatchObject({ status: 'received', receivedTxId: 'tx-new', amount: 2_000 });
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), ['fin-smm:S']);
    expect(ppRepo.find).toHaveBeenCalledWith({ where: { projectId: 'S', ym: '2026-12', status: 'expected' } });
    expect(ppRepo.delete).toHaveBeenCalledWith('pp-rest');
  });

  it('разработка: планы месяца не трогаем, как раньше', async () => {
    const { service, ppRepo, managerQuery } = prepare('development');

    await service.payNow({ projectId: 'S', ym: '2026-12', amount: 2_000, accountId: 'acc-1', date: '2026-12-16' });

    expect(managerQuery).not.toHaveBeenCalled();
    expect(ppRepo.find).not.toHaveBeenCalled();
    expect(ppRepo.delete).not.toHaveBeenCalled();
  });
});
