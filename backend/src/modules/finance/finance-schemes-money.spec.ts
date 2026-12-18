import { BadRequestException } from '@nestjs/common';
import { FinanceService } from './finance.service';
import { FinanceTransaction, FinanceTxStatus, FinanceTxType } from './finance-transaction.entity';

/** «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3.2): деньги месяца для
 *  доски считаются теми же расчётами, что «Доход» и «Обзор». Сервис
 *  собирается по позициям, как в finance-income-qa.spec.ts. */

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
    id: 'tx-1', type: FinanceTxType.INCOME, amount: 0, date: '2026-12-01', status: FinanceTxStatus.COMPLETED,
    accountId: 'acc-1', fromAccountId: null, toAccountId: null, categoryId: null, projectId: null,
    employeeId: null, debtId: null, subscriptionId: null, salaryYm: null, comment: null, source: null,
    externalId: null, affectsBalance: true,
    ...overrides,
  } as FinanceTransaction;
}

const project = (overrides: Record<string, any>) => ({
  name: 'Проект', cycleAnchor: null, archived: false, status: 'active', retentionMonths: null,
  multiMonth: false, note: null, history: null, stages: null, ...overrides,
});

function build() {
  const txRepo = repository();
  const ppRepo = repository();
  const ds = { transaction: jest.fn(), query: jest.fn().mockResolvedValue([]) };
  const service = new FinanceService(
    txRepo as any, repository() as any, repository() as any, repository() as any, repository() as any, repository() as any,
    repository() as any, ppRepo as any, repository() as any, repository() as any, repository() as any,
    repository() as any, repository() as any, ds as any, {} as any, { sendToUser: jest.fn() } as any, repository() as any,
  );
  return { service, txRepo, ppRepo };
}

function mockMaps(service: FinanceService, projects: any[]) {
  jest.spyOn(service as any, 'maps').mockResolvedValue({
    accounts: [], categories: [], projects, employees: [], subscriptions: [], debts: [], realDebts: [],
    acc: new Map(), cat: new Map(), proj: new Map<string, any>(projects.map(p => [p.id, p] as [string, any])),
    emp: new Map(), sub: new Map(), debt: new Map(),
  });
}

describe('FinanceService.schemesMoney — деньги месяца для «Схем бизнеса»', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  const setup = () => {
    const { service, txRepo, ppRepo } = build();
    mockMaps(service, [
      // Заплатил в ноябре и в декабре.
      project({ id: 'S1', name: 'Кафе', direction: 'smm', tariff: 5_000, contractDate: '2026-10-05' }),
      // Заплатил в ноябре, декабрьский срок 10.12 прошёл — просрочено.
      project({ id: 'S2', name: 'Салон', direction: 'smm', tariff: 3_000, contractDate: '2026-10-10' }),
      // Заплатил в ноябре и встал на паузу — не продлил.
      project({ id: 'S3', name: 'Магазин', direction: 'smm', tariff: 4_000, contractDate: '2026-09-03', status: 'paused' }),
      // Сайт: часть со сроком 08.12 не пришла, отдельно пришло 5 000.
      project({ id: 'D1', name: 'Сайт', direction: 'development', tariff: 20_000, contractDate: '2026-11-20' }),
    ]);
    ppRepo.find.mockResolvedValue([
      { id: 'pp1', projectId: 'D1', ym: '2026-12', partNo: 1, status: 'expected', dueDate: '2026-12-08', amount: 10_000, receivedTxId: null },
    ]);
    txRepo.find.mockResolvedValue([
      transaction({ id: 't-s1-nov', amount: 5_000, date: '2026-11-05', projectId: 'S1' }),
      transaction({ id: 't-s2-nov', amount: 3_000, date: '2026-11-10', projectId: 'S2' }),
      transaction({ id: 't-s3-nov', amount: 4_000, date: '2026-11-03', projectId: 'S3' }),
      transaction({ id: 't-s1-dec', amount: 5_000, date: '2026-12-05', projectId: 'S1' }),
      transaction({ id: 't-d1-dec', amount: 5_000, date: '2026-12-12', projectId: 'D1' }),
      transaction({ id: 't-exp', type: FinanceTxType.EXPENSE, amount: 7_000, date: '2026-12-02' }),
      // Датирована будущим — ещё не «получено».
      transaction({ id: 't-future', amount: 9_000, date: '2026-12-25', projectId: 'S1' }),
    ]);
    return service;
  };

  it('доход и расход месяца — проведённые на сегодня операции с датой в месяце', async () => {
    const m = await setup().schemesMoney('2026-12');
    expect(m.ym).toBe('2026-12');
    expect(m.income).toBe(10_000);
    expect(m.expense).toBe(7_000);
  });

  it('направления — ровно карточки «Дохода»', async () => {
    const service = setup();
    const m = await service.schemesMoney('2026-12');
    const cards = await service.incomeDirections('2026-12');
    expect(m.dirs).toEqual(cards.map(c => ({
      direction: c.direction, received: c.received, expected: c.expected, plan: c.plan,
      projectCount: c.projectCount, pausedCount: c.pausedCount, pausedTariff: c.pausedTariff,
    })));
    expect(m.dirs.find(d => d.direction === 'smm')).toMatchObject({ received: 5_000, projectCount: 2, pausedCount: 1, pausedTariff: 4_000 });
  });

  it('просрочено — как в «Планировании»: не пришедшие в срок оплаты действующих клиентов', async () => {
    const m = await setup().schemesMoney('2026-12');
    expect(m.late).toEqual(expect.arrayContaining([
      { projectId: 'S2', name: 'Салон', direction: 'smm', date: '2026-12-10', amount: 3_000 },
      { projectId: 'D1', name: 'Сайт', direction: 'development', date: '2026-12-08', amount: 10_000 },
    ]));
    // Оплативший и клиент на паузе в просрочке не появляются.
    expect(m.late.some(l => l.projectId === 'S1' || l.projectId === 'S3')).toBe(false);
    expect(m.late.every(l => l.date <= '2026-12-31')).toBe(true);
  });

  it('оплатившие клиенты — разные проекты по направлению', async () => {
    const m = await setup().schemesMoney('2026-12');
    expect(m.payers).toEqual({ smm: 1, development: 1, design: 0, maintenance: 0 });
  });

  it('продление SMM: платили в ноябре — 3, остались (заплатили или в работе) — 2', async () => {
    const m = await setup().schemesMoney('2026-12');
    expect(m.smmRenewal).toEqual({ prev: 3, kept: 2 });
  });

  it('неверный месяц — 400', async () => {
    await expect(setup().schemesMoney('2026-13')).rejects.toBeInstanceOf(BadRequestException);
  });
});
