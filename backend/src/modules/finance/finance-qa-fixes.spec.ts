import { DUPLICATE_OPERATION, FINE_SETTINGS_UNREADABLE, FinanceService, vacationEntryId } from './finance.service';
import { FinanceScheduler } from './finance.scheduler';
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

/** QA финансов 17.12.2026: дубли выплат, проверка параметров и видимость
 *  сбоев. Сервис собирается по позициям, как в finance-core-fixes.spec.ts,
 *  последним — журнал ошибок CRM (crmErrors). */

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
  const crmErrors = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new FinanceService(
    txRepo as any, accRepo as any, catRepo as any, projRepo as any, empRepo as any, subRepo as any,
    debtRepo as any, ppRepo as any, repository() as any, repository() as any, repository() as any,
    payrollPeriodRepo as any, lateRepo as any, ds as any, {} as any, telegram as any, instRepo as any,
    crmErrors as any,
  );
  return { service, txRepo, accRepo, empRepo, payrollPeriodRepo, instRepo, lateRepo, ds, managerQuery, crmErrors };
}

/** Цепочка createQueryBuilder для removeMonthExpenses: выборка и отмена. */
function cancelQueryBuilder(rows: FinanceTransaction[]) {
  const qb: any = {};
  for (const m of ['where', 'andWhere', 'update', 'set', 'whereInIds']) qb[m] = jest.fn(() => qb);
  qb.getMany = jest.fn().mockResolvedValue(rows);
  qb.execute = jest.fn().mockResolvedValue({});
  return qb;
}

describe('QA 17.12.2026 п.1 — антидубль операции с обязательством', () => {
  const salaryPayout = {
    type: FinanceTxType.EXPENSE, amount: 3000, date: '2026-12-10', accountId: 'acc-1',
    employeeId: 'emp-1', salaryYm: '2026-11', comment: 'Зарплата',
  };

  function prepare() {
    const ctx = build();
    ctx.accRepo.findOne.mockResolvedValue({ id: 'acc-1', archived: false });
    ctx.empRepo.findOne.mockResolvedValue({ id: 'emp-1', salarySnapshots: null });
    jest.spyOn(ctx.service as any, 'assertPayrollPeriodOpen').mockResolvedValue(undefined);
    jest.spyOn(ctx.service as any, 'syncSmmPartLink').mockResolvedValue(undefined);
    jest.spyOn(ctx.service as any, 'syncDebtPaymentLink').mockResolvedValue(undefined);
    const refresh = jest.spyOn(ctx.service as any, 'refreshSalarySnapshot').mockResolvedValue(undefined);
    return { ...ctx, refresh };
  }

  it('та же выплата ЗП в течение 60 секунд — 400, второй раз не записывается', async () => {
    const { service, managerQuery, txRepo, refresh } = prepare();
    managerQuery.mockImplementation(async (sql: string) => (String(sql).includes('FROM finance_transactions') ? [{ id: 'tx-prev' }] : []));

    await expect(service.createOperation({ ...salaryPayout })).rejects.toThrow(DUPLICATE_OPERATION);

    // Сначала блокировка по подписи, потом поиск такой же операции за минуту.
    expect(managerQuery.mock.calls[0][0]).toContain('pg_advisory_xact_lock');
    expect(managerQuery.mock.calls[0][1][0]).toContain('fin-op:expense|3000|2026-12-10|acc-1|emp-1');
    const dupCall = managerQuery.mock.calls.find(c => String(c[0]).includes('FROM finance_transactions'))!;
    expect(dupCall[0]).toContain(`interval '60 seconds'`);
    expect(dupCall[1]).toEqual(['expense', 3000, '2026-12-10', 'acc-1', 'emp-1', null, null, null, '2026-11', null, 'Зарплата']);
    expect(txRepo.save).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('первая выплата проходит: запись в той же транзакции, снимок месяца пересчитан', async () => {
    const { service, managerQuery, txRepo, refresh, ds } = prepare();

    await service.createOperation({ ...salaryPayout });

    expect(ds.transaction).toHaveBeenCalledTimes(1);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('FROM finance_transactions'), expect.any(Array));
    expect(txRepo.save).toHaveBeenCalledWith(expect.objectContaining({ employeeId: 'emp-1', amount: 3000, salaryYm: '2026-11' }));
    expect(refresh).toHaveBeenCalledWith('emp-1', '2026-11');
  });

  it('обычный расход без привязки на дубль не проверяется — две поездки на такси бывают', async () => {
    const { service, managerQuery, txRepo, ds } = prepare();

    await service.createOperation({ type: FinanceTxType.EXPENSE, amount: 50, date: '2026-12-10', accountId: 'acc-1', comment: 'Такси' });

    expect(ds.transaction).not.toHaveBeenCalled();
    expect(managerQuery).not.toHaveBeenCalled();
    expect(txRepo.save).toHaveBeenCalledWith(expect.objectContaining({ amount: 50, comment: 'Такси' }));
  });
});

describe('QA 17.12.2026 п.2 — «Удержать» отпуск дважды не удваивает удержание', () => {
  it('повтор с теми же решениями заменяет запись, а не дописывает вторую', async () => {
    const { service, empRepo } = build();
    const emp: any = {
      id: 'emp-1', userId: 'u-1', salary: 2600, salaryHistory: null, salarySnapshots: null,
      vacationEntries: null, vacations: null,
    };
    empRepo.findOne.mockResolvedValue(emp);
    empRepo.save.mockImplementation(async (v: any) => v);
    jest.spyOn(service as any, 'assertPayrollPeriodOpen').mockResolvedValue(undefined);
    // Оба запроса видят решения «до записи» — как при двойном клике.
    jest.spyOn(service as any, 'vacationContext').mockResolvedValue({
      vacations: [{ id: 'vac-1', userId: 'u-1', dateFrom: '2026-12-07', dateUntil: '2026-12-09', paid: false, decisions: null }],
      schedules: [],
    });
    const dto = { vacationId: 'vac-1', ym: '2026-12', action: 'withhold' as const, amount: 500 };

    await service.decideVacationHint('emp-1', dto);
    await service.decideVacationHint('emp-1', dto);

    expect(emp.vacationEntries['2026-12']).toHaveLength(1);
    expect(emp.vacationEntries['2026-12'][0]).toMatchObject({ id: vacationEntryId('vac-1', '2026-12'), amount: 500 });
    expect(emp.vacations['2026-12']).toBe(500);
  });
});

describe('QA 17.12.2026 п.3 — отмена решения по опозданию без даты или сотрудника', () => {
  it('нет даты или сотрудника — 400, ни одно решение не трогаем', async () => {
    const { service, lateRepo } = build();

    await expect(service.cancelLateDecision({})).rejects.toThrow('Укажите дату и сотрудника');
    await expect(service.cancelLateDecision({ date: '2026-12-10' })).rejects.toThrow('Укажите дату и сотрудника');
    await expect(service.cancelLateDecision({ userId: '3f1c2a64-6b1e-4c39-9a51-6f1d2b7c8e90' })).rejects.toThrow('Укажите дату и сотрудника');
    await expect(service.cancelLateDecision({ date: '10.12.2026', userId: '3f1c2a64-6b1e-4c39-9a51-6f1d2b7c8e90' })).rejects.toThrow('Укажите дату и сотрудника');
    await expect(service.cancelLateDecision({ date: '2026-12-10', userId: 'not-a-uuid' })).rejects.toThrow('Укажите дату и сотрудника');
    expect(lateRepo.findOne).not.toHaveBeenCalled();
    expect(lateRepo.delete).not.toHaveBeenCalled();
  });

  it('с датой и сотрудником ищет именно его решение', async () => {
    const { service, lateRepo } = build();
    lateRepo.findOne.mockResolvedValue({ id: 'd-1', decision: 'forgiven', employeeId: null, entryId: null, ym: '2026-12' });
    const userId = '3f1c2a64-6b1e-4c39-9a51-6f1d2b7c8e90';

    await expect(service.cancelLateDecision({ date: '2026-12-10', userId })).resolves.toEqual({ ok: true });
    expect(lateRepo.findOne).toHaveBeenCalledWith({ where: { date: '2026-12-10', userId } });
    expect(lateRepo.delete).toHaveBeenCalledWith({ id: 'd-1' });
  });
});

describe('QA 17.12.2026 п.4 — сумма штрафа не подменяется сотней при сбое базы', () => {
  it('ошибка чтения настроек смен — ошибка, а не 100; штраф не проводится', async () => {
    const { service, ds, lateRepo } = build();
    ds.query.mockRejectedValue(new Error('relation "shift_settings" does not exist'));
    const add = jest.spyOn(service, 'addEmployeeDeduction');

    await expect((service as any).configuredFineAmount()).rejects.toThrow(FINE_SETTINGS_UNREADABLE);
    await expect(service.applyLateFines({ date: '2026-12-10' })).rejects.toThrow(FINE_SETTINGS_UNREADABLE);
    await expect(service.lateOfDay('2026-12-10')).rejects.toThrow(FINE_SETTINGS_UNREADABLE);
    expect(lateRepo.save).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  it('настроенный 0 по-прежнему 0, а не 100', async () => {
    const { service, ds } = build();
    ds.query.mockResolvedValue([{ fineAmount: '0' }]);
    await expect((service as any).configuredFineAmount()).resolves.toBe(0);
  });

  it('автоштраф по крону при сбое базы не падает, а пишет в журнал ошибок CRM', async () => {
    const { service, ds, crmErrors } = build();
    ds.query.mockRejectedValue(new Error('connection terminated'));
    const view = jest.spyOn(service, 'lateOfDay');

    await expect(service.autoFineLate()).resolves.toBeUndefined();
    expect(view).not.toHaveBeenCalled();
    expect(crmErrors.record).toHaveBeenCalledWith(expect.objectContaining({
      source: 'server', path: 'cron:finance/auto-fine-late',
      message: expect.stringContaining('Финансы: автоштраф за опоздание не проведён — connection terminated'),
    }));
  });
});

describe('QA 17.12.2026 п.5 — сбои кронов финансов видны в журнале ошибок CRM', () => {
  function scheduler() {
    const crmErrors = { record: jest.fn().mockResolvedValue(undefined) };
    const s = new FinanceScheduler(
      { find: jest.fn() } as any, { find: jest.fn() } as any, { find: jest.fn() } as any, { find: jest.fn() } as any,
      { find: jest.fn() } as any, { find: jest.fn() } as any, {} as any, {} as any, undefined, crmErrors as any,
    );
    return { s, crmErrors };
  }

  it('одна проверка упала — остальные напоминания всё равно отправлены', async () => {
    const { s, crmErrors } = scheduler();
    const ok = { due: 1, notified: 2 };
    const projects = jest.spyOn(s as any, 'checkProjectPayments').mockRejectedValue(new Error('timeout'));
    const subs = jest.spyOn(s as any, 'checkSubscriptionsDue').mockResolvedValue(ok);
    const salary = jest.spyOn(s as any, 'checkSalaryDue').mockResolvedValue(ok);
    const paused = jest.spyOn(s as any, 'checkPausedRevisions').mockResolvedValue(ok);
    const inst = jest.spyOn(s as any, 'checkInstallmentsDue').mockResolvedValue(ok);

    const res = await s.runDueCheck();

    expect(projects).toHaveBeenCalled();
    for (const spy of [subs, salary, paused, inst]) expect(spy).toHaveBeenCalledTimes(1);
    expect(res).toEqual({ due: 4, notified: 8, failed: ['оплаты проектов'] });
    expect(crmErrors.record).toHaveBeenCalledTimes(1);
    expect(crmErrors.record).toHaveBeenCalledWith(expect.objectContaining({
      source: 'server', path: 'cron:finance/reminders/projects',
      message: expect.stringContaining('оплаты проектов'),
    }));
  });

  it('всё прошло — журнал ошибок не трогаем', async () => {
    const { s, crmErrors } = scheduler();
    for (const m of ['checkProjectPayments', 'checkSubscriptionsDue', 'checkSalaryDue', 'checkPausedRevisions', 'checkInstallmentsDue']) {
      jest.spyOn(s as any, m).mockResolvedValue({ due: 0, notified: 0 });
    }
    await expect(s.runDueCheck()).resolves.toEqual({ due: 0, notified: 0, failed: [] });
    expect(crmErrors.record).not.toHaveBeenCalled();
  });

  it('ночной автоснимок не создан — запись в журнал ошибок CRM', async () => {
    const { service, crmErrors } = build();
    jest.spyOn(service as any, 'createBackupSnapshot').mockRejectedValue(new Error('disk full'));

    await expect(service.autoBackup()).resolves.toBeUndefined();
    expect(crmErrors.record).toHaveBeenCalledWith(expect.objectContaining({
      source: 'server', path: 'cron:finance/auto-backup', method: 'CRON',
      message: 'Финансы: автоснимок в 02:00 не создан — disk full',
    }));
  });
});

describe('QA 17.12.2026 п.6 — «Отменить выплату» месяца не трогает импортированную историю', () => {
  it('из Notion и «до CRM» не отменяются, свои — отменяются', async () => {
    const { service, txRepo } = build();
    const qb = cancelQueryBuilder([
      transaction({ id: 'own', employeeId: 'e1', amount: 4000, comment: 'Зарплата' }),
      transaction({ id: 'notion', employeeId: 'e1', amount: 4000, comment: 'Зарплата', source: 'notion', externalId: 'n-1' }),
      transaction({ id: 'before-crm', employeeId: 'e1', amount: 4000, comment: 'Зарплата', affectsBalance: false }),
    ]);
    txRepo.createQueryBuilder.mockReturnValue(qb);
    jest.spyOn(service as any, 'assertPayrollPeriodOpen').mockResolvedValue(undefined);
    jest.spyOn(service as any, 'refreshSalarySnapshot').mockResolvedValue(undefined);

    const res = await service.removeMonthExpenses({ ym: '2026-11', employeeId: 'e1', kind: 'salary' });

    expect(res).toMatchObject({ ok: true, removed: 1, skippedImported: 2 });
    expect(qb.whereInIds).toHaveBeenCalledWith(['own']);
  });

  it('в месяце только импортированная история — понятная ошибка, ничего не отменено', async () => {
    const { service, txRepo } = build();
    const qb = cancelQueryBuilder([
      transaction({ id: 'notion', employeeId: 'e1', amount: 4000, comment: 'Зарплата', source: 'notion', externalId: 'n-1' }),
    ]);
    txRepo.createQueryBuilder.mockReturnValue(qb);
    jest.spyOn(service as any, 'assertPayrollPeriodOpen').mockResolvedValue(undefined);
    const refresh = jest.spyOn(service as any, 'refreshSalarySnapshot').mockResolvedValue(undefined);

    await expect(service.removeMonthExpenses({ ym: '2026-11', employeeId: 'e1', kind: 'salary' }))
      .rejects.toThrow('импортированная история');
    expect(qb.execute).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('QA 17.12.2026 п.7 — неотменённые операции рассрочки видны в ответе (failedTx)', () => {
  it('удаление рассрочки: операция, которую не удалось отменить, — в failedTx', async () => {
    const { service, instRepo } = build();
    instRepo.findOne.mockResolvedValue({
      id: 'inst-1', employeeId: 'e1', purchaseTxId: 'tx-buy', debtId: null,
      payments: [{ id: 'p1', date: '2026-12-01', amount: 300, txId: 'tx-pay' }],
    });
    jest.spyOn(service, 'removeTransaction').mockImplementation(async (id: string) => {
      if (id === 'tx-pay') throw new Error('Зарплатный период 2026-11 закрыт');
      return { ok: true } as any;
    });

    const res = await service.removeInstallment('inst-1');

    expect(instRepo.delete).toHaveBeenCalledWith('inst-1');
    expect(res).toEqual({ ok: true, cancelled: 1, failedTx: ['tx-pay'] });
  });

  it('удаление рассрочки: всё отменилось — failedTx пустой', async () => {
    const { service, instRepo } = build();
    instRepo.findOne.mockResolvedValue({ id: 'inst-1', employeeId: 'e1', purchaseTxId: 'tx-buy', debtId: null, payments: null });
    jest.spyOn(service, 'removeTransaction').mockResolvedValue({ ok: true } as any);

    await expect(service.removeInstallment('inst-1')).resolves.toEqual({ ok: true, cancelled: 1, failedTx: [] });
  });

  it('удаление платежа рассрочки: доход не отменился — в failedTx', async () => {
    const { service, instRepo } = build();
    instRepo.findOne.mockResolvedValue({
      id: 'inst-1', employeeId: 'e1', name: 'Телефон', totalAmount: 3000, monthlyAmount: 500, startYm: '2026-10',
      paidBefore: 0, method: 'separate', payments: [{ id: 'p1', date: '2026-12-01', amount: 300, txId: 'tx-p1' }],
    });
    instRepo.save.mockImplementation(async (v: any) => v);
    jest.spyOn(service, 'removeTransaction').mockRejectedValue(new Error('Операция не найдена'));

    const res = await service.removeInstallmentPayment('inst-1', 'p1');

    expect(res.failedTx).toEqual(['tx-p1']);
    expect(res.payments).toEqual([]);
  });
});
