import { FinanceService, LINKED_BANK_EDIT, LINKED_INSTALLMENT_EDIT } from './finance.service';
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
  return { service, txRepo, accRepo, catRepo, empRepo, debtRepo, ppRepo, payrollPeriodRepo, instRepo, lateRepo, activityRepo, ds, telegram, managerQuery };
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
