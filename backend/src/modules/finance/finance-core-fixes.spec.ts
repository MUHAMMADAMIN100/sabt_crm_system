import { FinanceService, LINKED_BANK_EDIT, LINKED_INSTALLMENT_EDIT, SNAPSHOT_ONLY_PAYOUTS } from './finance.service';
import { FinanceTransaction, FinanceTxStatus, FinanceTxType } from './finance-transaction.entity';
import { reportFallbackExpenseGroup, reportRecipientName } from './finance-report';
import { impersonationStore } from '../auth/impersonation';
import { FinanceAccount } from './entities/finance-account.entity';
import { FinanceCategory } from './entities/finance-category.entity';
import { FinanceProject } from './entities/finance-project.entity';
import { FinanceEmployee } from './entities/finance-employee.entity';
import { FinanceSubscription } from './entities/finance-subscription.entity';
import { FinanceDebt } from './entities/finance-debt.entity';
import { FinancePlannedPayment } from './entities/finance-planned-payment.entity';
import { FinancePayrollPeriod } from './entities/finance-payroll-period.entity';
import { FinanceInstallment } from './entities/finance-installment.entity';

/** Проверка основы финансов 11.12.2026: найденные ошибки и их исправления.
 *  Сервис собирается по позициям, как в finance.service.spec.ts. */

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
    type: FinanceTxType.EXPENSE,
    amount: 500,
    date: '2026-12-05',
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

/** Цепочка createQueryBuilder(...).where().andWhere()...getMany(). */
function queryBuilder(rows: any[]) {
  const qb: any = {};
  for (const m of ['where', 'andWhere', 'orWhere', 'orderBy', 'addOrderBy', 'select', 'addSelect', 'leftJoin', 'take', 'skip']) {
    qb[m] = jest.fn(() => qb);
  }
  qb.getMany = jest.fn().mockResolvedValue(rows);
  qb.getOne = jest.fn().mockResolvedValue(rows[0] ?? null);
  qb.getCount = jest.fn().mockResolvedValue(rows.length);
  return qb;
}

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
  const activityRepo = repository();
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
  return { service, txRepo, accRepo, catRepo, projRepo, empRepo, debtRepo, ppRepo, payrollPeriodRepo, instRepo, lateRepo, activityRepo, ds, telegram, managerQuery };
}

describe('правка операции, связанной с рассрочкой или банком', () => {
  it('платёж по рассрочке: сумму, дату и тип не изменить — 400 с подсказкой', async () => {
    const { service, txRepo, instRepo } = build();
    txRepo.findOne.mockResolvedValue(transaction({ type: FinanceTxType.INCOME, amount: 300 }));
    instRepo.query.mockResolvedValue([{ id: 'inst-1' }]);

    await expect(service.updateTransaction('tx-1', { amount: 400 })).rejects.toThrow(LINKED_INSTALLMENT_EDIT);
    await expect(service.updateTransaction('tx-1', { date: '2026-12-06' })).rejects.toThrow(LINKED_INSTALLMENT_EDIT);
    await expect(service.updateTransaction('tx-1', { type: FinanceTxType.EXPENSE })).rejects.toThrow(LINKED_INSTALLMENT_EDIT);
    expect(instRepo.query.mock.calls[0][1]).toEqual([JSON.stringify([{ txId: 'tx-1' }])]);
    expect(txRepo.update).not.toHaveBeenCalled();
  });

  it('платёж по рассрочке: комментарий и счёт менять можно (сумма и дата те же)', async () => {
    const { service, txRepo, instRepo, accRepo } = build();
    txRepo.findOne.mockResolvedValue(transaction({ type: FinanceTxType.INCOME, amount: 300 }));
    instRepo.query.mockResolvedValue([{ id: 'inst-1' }]);
    accRepo.findOne.mockResolvedValue({ id: 'acc-2', archived: false });

    await service.updateTransaction('tx-1', {
      amount: 300, date: '2026-12-05', type: FinanceTxType.INCOME, comment: 'наличными', accountId: 'acc-2',
    });
    expect(txRepo.update).toHaveBeenCalledWith('tx-1', expect.objectContaining({ comment: 'наличными', accountId: 'acc-2' }));
  });

  it('платёж банку: сумму и дату не изменить — 400', async () => {
    const { service, txRepo, debtRepo } = build();
    txRepo.findOne.mockResolvedValue(transaction({ debtId: 'bank-1' }));
    debtRepo.findOne.mockResolvedValue({ id: 'bank-1', kind: 'bank' });

    await expect(service.updateTransaction('tx-1', { amount: 450 })).rejects.toThrow(LINKED_BANK_EDIT);
    await expect(service.updateTransaction('tx-1', { date: '2026-12-01' })).rejects.toThrow(LINKED_BANK_EDIT);
    expect(txRepo.update).not.toHaveBeenCalled();
  });

  it('обычный расход нельзя перенести на банк — как и создать', async () => {
    const { service, txRepo, debtRepo } = build();
    txRepo.findOne.mockResolvedValue(transaction({}));
    debtRepo.findOne.mockResolvedValue({ id: 'bank-1', kind: 'bank' });

    await expect(service.updateTransaction('tx-1', { debtId: 'bank-1' }))
      .rejects.toThrow('Платёж банку отмечается в «Рассрочках»');
  });

  it('обычная операция без связей — сумма меняется как раньше', async () => {
    const { service, txRepo } = build();
    txRepo.findOne.mockResolvedValue(transaction({}));

    await service.updateTransaction('tx-1', { amount: 700 });
    expect(txRepo.update).toHaveBeenCalledWith('tx-1', expect.objectContaining({ amount: 700 }));
  });
});

describe('п.3 — «Переоткрыть месяц» не теряет выплаты, записанные только в снимке', () => {
  const snap = (paid: number) => ({ '2026-05': { salary: paid, bonus: 0, advance: 0, fine: 0, vacation: 0, paid, paidAt: '2026-06-10' } });

  it('у сотрудника выплата только в снимке (без операций) — 400, ни один снимок не снят', async () => {
    const { service, empRepo, txRepo, payrollPeriodRepo } = build();
    payrollPeriodRepo.findOne.mockResolvedValue({ ym: '2026-05', status: 'closed', closedAt: new Date(), closedById: 'f', reopenedAt: null });
    empRepo.find.mockResolvedValue([
      { id: 'e-old', name: 'Старый Сотрудник', salarySnapshots: snap(5000) },
      { id: 'e-new', name: 'Новый Сотрудник', salarySnapshots: snap(3000) },
    ]);
    txRepo.createQueryBuilder.mockReturnValue(queryBuilder([
      transaction({ id: 'pay-1', employeeId: 'e-new', salaryYm: '2026-05', amount: 3000, date: '2026-06-10' }),
    ]));

    const err = await service.reopenSalaryMonth('2026-05').catch((e) => e);
    expect(String(err?.message)).toContain(SNAPSHOT_ONLY_PAYOUTS);
    expect(String(err?.message)).toContain('Старый Сотрудник');
    expect(String(err?.message)).not.toContain('Новый Сотрудник');
    expect(empRepo.save).not.toHaveBeenCalled();
    expect(payrollPeriodRepo.save).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'open', reopenedAt: expect.any(Date) }));
  });

  it('все выплаты есть операциями — месяц переоткрывается, снимки сняты', async () => {
    const { service, empRepo, txRepo, payrollPeriodRepo } = build();
    payrollPeriodRepo.findOne.mockResolvedValue({ ym: '2026-05', status: 'closed', closedAt: new Date(), closedById: 'f', reopenedAt: null });
    empRepo.find.mockResolvedValue([{ id: 'e-new', name: 'Новый Сотрудник', salarySnapshots: snap(3000) }]);
    txRepo.createQueryBuilder.mockReturnValue(queryBuilder([
      transaction({ id: 'adv', employeeId: 'e-new', salaryYm: '2026-05', amount: 1000, date: '2026-05-25' }),
      transaction({ id: 'pay', employeeId: 'e-new', salaryYm: '2026-05', amount: 2000, date: '2026-06-10' }),
    ]));

    const res = await service.reopenSalaryMonth('2026-05');
    expect(res).toEqual(expect.objectContaining({ ok: true, reopened: 1, status: 'open' }));
    expect(empRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'e-new', salarySnapshots: null }));
  });
});

describe('п.4 — счёт с остатком не в архив', () => {
  function withAccount(startBalance: number, txs: FinanceTransaction[]) {
    const ctx = build();
    const account = { id: 'acc-1', name: 'Алиф', startBalance, archived: false, position: 0 };
    ctx.accRepo.findOne.mockResolvedValue(account);
    ctx.accRepo.find.mockResolvedValue([account]);
    ctx.txRepo.find.mockResolvedValue(txs);
    return ctx;
  }

  it('на счёте 1 200 с. — 400, счёт не сохранён', async () => {
    const { service, accRepo } = withAccount(1000, [
      transaction({ id: 'in', type: FinanceTxType.INCOME, amount: 500, date: '2026-07-01' }),
      transaction({ id: 'out', type: FinanceTxType.EXPENSE, amount: 300, date: '2026-07-02' }),
    ]);
    await expect(service.updateAccount('acc-1', { archived: true }))
      .rejects.toThrow(/^На счёте 1\D?200 с\. — сначала переведите их на другой счёт$/);
    expect(accRepo.save).not.toHaveBeenCalled();
  });

  it('остаток 0 — архивируется', async () => {
    const { service, accRepo } = withAccount(300, [
      transaction({ id: 'out', type: FinanceTxType.EXPENSE, amount: 300, date: '2026-07-02' }),
    ]);
    await service.updateAccount('acc-1', { archived: true });
    expect(accRepo.save).toHaveBeenCalledWith(expect.objectContaining({ archived: true }));
  });

  it('вернуть из архива и переименовать — без проверки остатка', async () => {
    const { service, accRepo, txRepo } = withAccount(1000, []);
    accRepo.findOne.mockResolvedValue({ id: 'acc-1', name: 'Алиф', startBalance: 1000, archived: true });
    await service.updateAccount('acc-1', { archived: false, name: 'Алиф банк' });
    expect(txRepo.find).not.toHaveBeenCalled();
    expect(accRepo.save).toHaveBeenCalledWith(expect.objectContaining({ archived: false, name: 'Алиф банк' }));
  });
});

describe('п.5 — автоштраф за опоздание не обрывается на выплаченном месяце', () => {
  it('у одного месяц зафиксирован — его пропускаем, второго штрафуем', async () => {
    const { service, empRepo, lateRepo } = build();
    jest.spyOn(service, 'lateOfDay').mockResolvedValue({
      date: '2026-12-10', amountPerLate: 50, fined: [], forgiven: [],
      pending: [
        { userId: 'u-frozen', employeeId: 'e-frozen', arrivedAt: '09:40', startsAt: '09:00' },
        { userId: 'u-open', employeeId: 'e-open', arrivedAt: '09:30', startsAt: '09:00' },
      ],
    } as any);
    empRepo.findOne.mockImplementation(async ({ where }: any) => (where.id === 'e-frozen'
      ? { id: 'e-frozen', salarySnapshots: { '2026-12': { paid: 5000 } } }
      : { id: 'e-open', salarySnapshots: null }));
    lateRepo.save.mockImplementation(async (v: any) => ({ id: `d-${v.userId}`, ...v }));
    const add = jest.spyOn(service, 'addEmployeeDeduction').mockResolvedValue(undefined as any);

    const res = await service.applyLateFines({ date: '2026-12-10', amount: 50 });

    expect(res).toMatchObject({ created: 1, finedUserIds: ['u-open'], skippedFrozen: 1 });
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith('e-open', expect.objectContaining({ kind: 'fine', ym: '2026-12', amount: 50 }));
    // Решение по пропущенному не создано — он остаётся в «не разобрано».
    expect(lateRepo.save).not.toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-frozen' }));
  });
});

describe('п.6 — Excel-отчёт: «Кому» и статья «Транспорт»', () => {
  it('«Кому» — имя из ведомости (finance_employees), а не из пользователей CRM', () => {
    const emp = new Map([['emp-1', 'Самад Самадов']]);
    const users = new Map([['user-1', 'Самад (аккаунт)']]);
    expect(reportRecipientName('emp-1', id => emp.get(id), id => users.get(id))).toBe('Самад Самадов');
    // Старые записи с id пользователя — запасной вариант.
    expect(reportRecipientName('user-1', id => emp.get(id), id => users.get(id))).toBe('Самад (аккаунт)');
    expect(reportRecipientName(null, id => emp.get(id), id => users.get(id))).toBeNull();
  });

  it('в «Транспорт» — только категория «Транспорт» или оплаченная заявка транспорта', () => {
    expect(reportFallbackExpenseGroup('Транспорт', false)).toBe('transport');
    expect(reportFallbackExpenseGroup('Канцелярия', true)).toBe('transport');
    // Расход с «Кому выдано» в своей категории — не транспорт (раньше был).
    expect(reportFallbackExpenseGroup('Канцелярия', false)).toBe('other');
    expect(reportFallbackExpenseGroup(null, false)).toBe('other');
  });
});

describe('п.7 — «Получено», «Оплатить сразу», «Отдать» не проводят деньги на архивный счёт', () => {
  const ARCHIVED = { id: 'acc-old', name: 'Старая карта', archived: true };

  it('«Получено» на архивный счёт — 400, операции нет', async () => {
    const { service, ppRepo, accRepo, txRepo } = build();
    ppRepo.findOne.mockResolvedValue({ id: 'pp-1', projectId: 'p-1', debtId: null, ym: '2026-12', partNo: 1, amount: 1000, status: 'expected' });
    accRepo.findOne.mockResolvedValue(ARCHIVED);
    await expect(service.receivePlannedPayment('pp-1', { accountId: 'acc-old', date: '2026-07-01' }))
      .rejects.toThrow('Счёт не найден или в архиве');
    expect(txRepo.save).not.toHaveBeenCalled();
  });

  it('«Оплатить сразу» на несуществующий счёт — 400, операции нет', async () => {
    const { service, ppRepo, accRepo, txRepo } = build();
    ppRepo.createQueryBuilder.mockReturnValue(queryBuilder([]));
    accRepo.findOne.mockResolvedValue(null);
    await expect(service.payNow({ projectId: 'p-1', accountId: 'acc-none', ym: '2026-07', amount: 1000, date: '2026-07-01' }))
      .rejects.toThrow('Счёт не найден или в архиве');
    expect(txRepo.save).not.toHaveBeenCalled();
  });

  it('«Отдать» долг с архивного счёта — 400, операции нет', async () => {
    const { service, debtRepo, accRepo, txRepo, ppRepo } = build();
    debtRepo.findOne.mockResolvedValue({ id: 'd-1', name: 'Долг', kind: 'debt', totalAmount: 5000, paidBefore: 0 });
    txRepo.find.mockResolvedValue([]);
    ppRepo.createQueryBuilder.mockReturnValue(queryBuilder([]));
    accRepo.findOne.mockResolvedValue(ARCHIVED);
    await expect(service.payDebt('d-1', { accountId: 'acc-old', amount: 1000, date: '2026-07-01' }))
      .rejects.toThrow('Счёт не найден или в архиве');
    expect(txRepo.save).not.toHaveBeenCalled();
  });

  it('рабочий счёт — «Получено» проводится как раньше', async () => {
    const { service, ppRepo, accRepo, txRepo, catRepo, projRepo } = build();
    ppRepo.findOne.mockResolvedValue({ id: 'pp-1', projectId: null, debtId: 'd-1', ym: '2026-07', partNo: 1, amount: 1000, status: 'expected' });
    accRepo.findOne.mockResolvedValue({ id: 'acc-1', archived: false });
    catRepo.findOne.mockResolvedValue({ id: 'cat-debt', name: 'Долг' });
    projRepo.findOne.mockResolvedValue(null);
    txRepo.save.mockImplementation(async (v: any) => ({ id: 'tx-new', ...v }));
    const res = await service.receivePlannedPayment('pp-1', { accountId: 'acc-1', date: '2026-07-01' });
    expect(res).toEqual(expect.objectContaining({ status: 'received', receivedTxId: 'tx-new' }));
  });
});

describe('п.8а — «Скачал финансовый отчёт» не пишется под «Войти как»', () => {
  function withActivityRepo() {
    const ctx = build();
    (ctx.ds as any).getRepository = jest.fn(() => ctx.activityRepo);
    return ctx;
  }

  it('сам основатель — запись в журнал есть', async () => {
    const { service, activityRepo } = withActivityRepo();
    await (service as any).logReportDownload('f', { operations: 10, months: 2 });
    expect(activityRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'f', action: 'Скачал финансовый отчёт (Excel)', details: { input: { operations: 10, months: 2 } },
    }));
  });

  it('«Войти как» — записи нет', async () => {
    const { service, activityRepo } = withActivityRepo();
    await impersonationStore.run({ actorId: 'f', targetId: 'e' }, () =>
      (service as any).logReportDownload('e', { operations: 10, months: 2 }));
    expect(activityRepo.save).not.toHaveBeenCalled();
  });
});

describe('п.8б — категорию с операциями не удалить', () => {
  it('по категории 3 операции — 400, категория на месте', async () => {
    const { service, catRepo, txRepo } = build();
    catRepo.findOne.mockResolvedValue({ id: 'cat-1', name: 'Канцелярия', builtin: false });
    const qb = queryBuilder([{}, {}, {}]);
    txRepo.createQueryBuilder.mockReturnValue(qb);
    await expect(service.removeCategory('cat-1'))
      .rejects.toThrow('По категории есть 3 операции — сначала перенесите их в другую категорию');
    expect(catRepo.delete).not.toHaveBeenCalled();
    // Отменённые не считаются.
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('<> :cancelled'), { cancelled: FinanceTxStatus.CANCELLED });
  });

  it('одна операция — «её»', async () => {
    const { service, catRepo, txRepo } = build();
    catRepo.findOne.mockResolvedValue({ id: 'cat-1', name: 'Канцелярия', builtin: false });
    txRepo.createQueryBuilder.mockReturnValue(queryBuilder([{}]));
    await expect(service.removeCategory('cat-1'))
      .rejects.toThrow('По категории есть 1 операция — сначала перенесите её в другую категорию');
  });

  it('операций нет — удаляется', async () => {
    const { service, catRepo, txRepo } = build();
    catRepo.findOne.mockResolvedValue({ id: 'cat-1', name: 'Канцелярия', builtin: false });
    txRepo.createQueryBuilder.mockReturnValue(queryBuilder([]));
    await expect(service.removeCategory('cat-1')).resolves.toEqual({ ok: true });
    expect(catRepo.delete).toHaveBeenCalledWith('cat-1');
  });
});
