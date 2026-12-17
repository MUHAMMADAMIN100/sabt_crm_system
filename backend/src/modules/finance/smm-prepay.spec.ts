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
import {
  checkPrepay, coverOf, prepayGroupOf, prepayHistoryText, prepayMonths, prepayPeriodLabel, splitPrepay,
} from './smm-prepay.logic';
import { paymentItems } from '../smm-control/smm-payments.logic';
import { reportPlanGot } from './finance-report';

/** Оплата SMM вперёд на несколько месяцев со скидкой (решение владельца
 *  17.12.2026). Пример из макета: Tojiron, тариф 5 500 с., платит 17 декабря
 *  за декабрь–февраль со скидкой 10% — 14 850 с. Сервис собирается по
 *  позициям, как в finance-income-qa.spec.ts. */

const NB = ' ';

describe('Оплата вперёд — расчёты', () => {
  const three = [{ ym: '2026-12', tariff: 5_500 }, { ym: '2027-01', tariff: 5_500 }, { ym: '2027-02', tariff: 5_500 }];

  it('месяцы подряд через Новый год', () => {
    expect(prepayMonths('2026-12', 3)).toEqual(['2026-12', '2027-01', '2027-02']);
    expect(prepayMonths('плохо', 3)).toEqual([]);
  });

  it('14 850 за 3 × 5 500: по 4 950 в месяц, скидка по 550', () => {
    const rows = splitPrepay(14_850, three);
    expect(rows.map(r => r.amount)).toEqual([4_950, 4_950, 4_950]);
    expect(rows.map(r => r.discount)).toEqual([550, 550, 550]);
    expect(rows.every(r => coverOf(r) === 5_500)).toBe(true);
  });

  it('копейки округления добирает последний месяц — сумма долей равна операции', () => {
    const rows = splitPrepay(10_000, three.map(m => ({ ...m, tariff: 3_500 })));
    expect(rows.map(r => r.amount)).toEqual([3_333.33, 3_333.33, 3_333.34]);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBeCloseTo(10_000, 2);
    expect(rows.map(r => r.discount)).toEqual([166.67, 166.67, 166.66]);
  });

  it('после смены тарифа месяцы делятся пропорционально своему тарифу', () => {
    const rows = splitPrepay(9_000, [{ ym: '2027-01', tariff: 4_000 }, { ym: '2027-02', tariff: 6_000 }]);
    expect(rows.map(r => r.amount)).toEqual([3_600, 5_400]);
    expect(rows.map(r => r.discount)).toEqual([400, 600]);
  });

  it('проверка ввода: число месяцев, сумма больше полной цены, нет тарифа', () => {
    expect(checkPrepay(14_850, three)).toMatchObject({ ok: true, full: 16_500, discount: 1_650 });
    expect(checkPrepay(16_500, three)).toMatchObject({ ok: true, discount: 0 });
    expect(checkPrepay(5_000, three.slice(0, 1)).error).toBe('Оплата вперёд — от 2 до 12 месяцев');
    expect(checkPrepay(17_000, three).error).toBe(`Получено больше полной цены (16${NB}500 с.) — проверьте сумму или число месяцев`);
    expect(checkPrepay(0, three).error).toBe('Сумма должна быть больше нуля');
    expect(checkPrepay(1_000, three.map(m => ({ ...m, tariff: 0 }))).ok).toBe(false);
  });

  it('сводка группы и текст для истории проекта', () => {
    const plans = splitPrepay(14_850, three).map(r => ({ ...r, prepay: true, receivedTxId: 'tx-p', status: 'received' }));
    const g = prepayGroupOf([...plans, { ym: '2026-11', amount: 5_500, receivedTxId: 'tx-old', status: 'received' }], 'tx-p');
    expect(g).toEqual({ txId: 'tx-p', fromYm: '2026-12', toYm: '2027-02', months: 3, total: 14_850, discount: 1_650 });
    expect(prepayHistoryText(g!)).toBe(`дек. 2026 – фев. 2027: 14${NB}850 с., скидка 1${NB}650 с.`);
    expect(prepayPeriodLabel('2027-01', '2027-03')).toBe('янв.–мар.');
    expect(prepayHistoryText({ fromYm: '2027-01', toYm: '2027-03', total: 16_500, discount: 0 })).toBe(`янв.–мар.: 16${NB}500 с.`);
    expect(prepayGroupOf(plans, null)).toBeNull();
  });
});

// ─── Сервис ───────────────────────────────────────────────────────────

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

const project = (overrides: Record<string, any>) => ({
  id: 'S', name: 'Tojiron', direction: 'smm', tariff: 5_500, contractDate: '2026-10-17', cycleAnchor: '2026-11-17',
  archived: false, status: 'active', retentionMonths: null, multiMonth: false, note: null, history: null, stages: null,
  ...overrides,
});

function build() {
  const txRepo = repository();
  const accRepo = repository();
  const catRepo = repository();
  const projRepo = repository();
  const ppRepo = repository();
  const managerQuery = jest.fn().mockResolvedValue([]);
  const repos = new Map<any, any>([
    [FinanceTransaction, txRepo], [FinanceAccount, accRepo], [FinanceCategory, catRepo],
    [FinanceProject, projRepo], [FinanceEmployee, repository()], [FinanceSubscription, repository()],
    [FinanceDebt, repository()], [FinancePlannedPayment, ppRepo], [FinancePayrollPeriod, repository()],
    [FinanceInstallment, repository()],
  ]);
  const em = { query: managerQuery, getRepository: (entity: any) => repos.get(entity) };
  const ds = {
    transaction: jest.fn(async (...args: any[]) => args[args.length - 1](em)),
    query: jest.fn().mockResolvedValue([]),
  };
  const service = new FinanceService(
    txRepo as any, accRepo as any, catRepo as any, projRepo as any, repository() as any, repository() as any,
    repository() as any, ppRepo as any, repository() as any, repository() as any, repository() as any,
    repository() as any, repository() as any, ds as any, {} as any, { sendToUser: jest.fn() } as any, repository() as any,
  );
  accRepo.findOne.mockResolvedValue({ id: 'acc-1', archived: false });
  catRepo.findOne.mockResolvedValue({ id: 'cat-smm', name: 'SMM' });
  txRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'tx-p' }));
  return { service, txRepo, projRepo, ppRepo, managerQuery, em };
}

const owner = { id: 'u-owner', name: 'Мухаммад' };

describe('Оплата вперёд — запись', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('одна операция на всю сумму, по месяцу на каждый оплаченный месяц, ожидаемый план декабря закрыт', async () => {
    const { service, txRepo, projRepo, ppRepo, managerQuery } = build();
    projRepo.findOne.mockResolvedValue(project({}));
    ppRepo.find.mockResolvedValue([
      { id: 'pp-nov', projectId: 'S', ym: '2026-11', partNo: 1, status: 'received', amount: 5_500, receivedTxId: 'tx-nov' },
      { id: 'pp-dec', projectId: 'S', ym: '2026-12', partNo: 1, status: 'expected', amount: 5_500, dueDate: '2026-12-17', auto: true },
    ]);
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);

    const res = await service.prepaySmm(
      { projectId: 'S', startYm: '2026-12', months: 3, amount: 14_850, accountId: 'acc-1', date: '2026-12-17' }, owner);

    expect(res).toMatchObject({ fromYm: '2026-12', toYm: '2027-02', months: 3, total: 14_850, full: 16_500, discount: 1_650 });
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), ['fin-smm:S']);
    // Деньги — одной операцией дохода на всю сумму, датой оплаты.
    expect(txRepo.save).toHaveBeenCalledTimes(1);
    expect(txRepo.save.mock.calls[0][0]).toMatchObject({
      type: FinanceTxType.INCOME, amount: 14_850, date: '2026-12-17', accountId: 'acc-1', projectId: 'S',
      comment: `Оплата вперёд дек. 2026 – фев. 2027: 14${NB}850 с., скидка 1${NB}650 с. — Tojiron`,
    });
    expect(ppRepo.delete).toHaveBeenCalledWith(['pp-dec']);
    const saved = ppRepo.save.mock.calls.map((c: any[]) => c[0]);
    expect(saved).toEqual([
      expect.objectContaining({ ym: '2026-12', amount: 4_950, discount: 550, status: 'received', receivedTxId: 'tx-p', prepay: true, auto: false, dueDate: '2026-12-17' }),
      expect.objectContaining({ ym: '2027-01', amount: 4_950, discount: 550, prepay: true, dueDate: null }),
      expect.objectContaining({ ym: '2027-02', amount: 4_950, discount: 550, prepay: true, dueDate: null }),
    ]);
    // История проекта: кто и что.
    const hist = projRepo.update.mock.calls[0][1].history;
    expect(hist[hist.length - 1]).toMatchObject({
      by: 'u-owner', byName: 'Мухаммад',
      changes: [{ field: 'prepaid', from: null, to: `дек. 2026 – фев. 2027: 14${NB}850 с., скидка 1${NB}650 с.` }],
    });
    expect(follow).toHaveBeenCalledWith('S');
  });

  it('месяц, за который уже есть оплата, второй раз вперёд не оплачивается', async () => {
    const { service, txRepo, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(project({}));
    ppRepo.find.mockResolvedValue([
      { id: 'pp-jan', projectId: 'S', ym: '2027-01', partNo: 1, status: 'received', amount: 5_500, receivedTxId: 'tx-jan' },
    ]);
    await expect(service.prepaySmm({ projectId: 'S', startYm: '2026-12', months: 3, amount: 14_850, accountId: 'acc-1', date: '2026-12-17' }))
      .rejects.toThrow('За январь 2027 уже есть оплата');
    expect(txRepo.save).not.toHaveBeenCalled();
  });

  it('больше полной цены, один месяц, не SMM и будущая дата — отказ без записи', async () => {
    const { service, txRepo, projRepo } = build();
    projRepo.findOne.mockResolvedValue(project({}));
    const base = { projectId: 'S', startYm: '2026-12', months: 3, amount: 14_850, accountId: 'acc-1', date: '2026-12-17' };
    await expect(service.prepaySmm({ ...base, amount: 17_000 })).rejects.toThrow('Получено больше полной цены');
    await expect(service.prepaySmm({ ...base, months: 1 })).rejects.toThrow('от 2 до 12 месяцев');
    await expect(service.prepaySmm({ ...base, date: '2026-12-18' })).rejects.toThrow('не может быть в будущем');
    projRepo.findOne.mockResolvedValue(project({ direction: 'development' }));
    await expect(service.prepaySmm(base)).rejects.toThrow('только у SMM-проектов');
    expect(txRepo.save).not.toHaveBeenCalled();
  });
});

describe('Оплата вперёд — месяцы закрыты, следующий платёж после них', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  const prepaid = () => [
    { id: 'p1', projectId: 'S', ym: '2026-12', partNo: 1, status: 'received', amount: '4950.00', discount: '550.00', prepay: true, receivedTxId: 'tx-p', dueDate: '2026-12-17' },
    { id: 'p2', projectId: 'S', ym: '2027-01', partNo: 1, status: 'received', amount: '4950.00', discount: '550.00', prepay: true, receivedTxId: 'tx-p', dueDate: null },
    { id: 'p3', projectId: 'S', ym: '2027-02', partNo: 1, status: 'received', amount: '4950.00', discount: '550.00', prepay: true, receivedTxId: 'tx-p', dueDate: null },
  ];

  it('скидка — не долг: остатка нет, план марта по тарифу на день оплаты', async () => {
    const { service, txRepo, projRepo, ppRepo, em } = build();
    projRepo.findOne.mockResolvedValue(project({}));
    ppRepo.find.mockResolvedValue(prepaid());
    txRepo.findOne.mockResolvedValue({ id: 'tx-p', date: '2026-12-17', status: FinanceTxStatus.COMPLETED });

    const created = await (service as any).smmFollowUpsIn(em, 'S', {});

    const saved = ppRepo.save.mock.calls.map((c: any[]) => c[0]);
    // Было: 4 950 < 5 500 — каждый оплаченный месяц получал «остаток 550».
    expect(saved.some((x: any) => x.partNo === 2)).toBe(false);
    expect(saved).toEqual([expect.objectContaining({ ym: '2027-03', partNo: 1, amount: 5_500, status: 'expected', dueDate: '2027-03-17', auto: true })]);
    expect(created?.next).toMatchObject({ ym: '2027-03' });
    // Якорь цикла — день оплаты.
    expect(projRepo.update).toHaveBeenCalledWith('S', { cycleAnchor: '2026-12-17' });
  });

  it('страница SMM за январь: месяц оплачен заранее, «ждём» 0, деньги — в декабре', async () => {
    const { service, txRepo, ppRepo } = build();
    const client = project({ cycleAnchor: '2026-12-17' });
    jest.spyOn(service as any, 'maps').mockResolvedValue({
      accounts: [], categories: [], projects: [client], employees: [], subscriptions: [], debts: [], realDebts: [],
      acc: new Map(), cat: new Map(), proj: new Map([['S', client]]), emp: new Map(), sub: new Map(), debt: new Map(),
    });
    ppRepo.find.mockResolvedValue([
      ...prepaid(),
      { id: 'p4', projectId: 'S', ym: '2027-03', partNo: 1, status: 'expected', amount: '5500.00', discount: '0', prepay: false, receivedTxId: null, dueDate: '2027-03-17', auto: true },
    ]);
    txRepo.find.mockResolvedValue([
      { id: 'tx-p', type: FinanceTxType.INCOME, amount: '14850.00', date: '2026-12-17', status: FinanceTxStatus.COMPLETED, projectId: 'S', affectsBalance: true },
    ]);

    const jan: any = await service.incomeDirectionDetail('smm', '2027-01');
    const row = jan.rows[0];
    expect(row).toMatchObject({ fullyPaid: true, remaining: 0, overdue: 0, monthPaid: 4_950, cycleYm: '2027-01' });
    expect(row.prepaid).toMatchObject({ fromYm: '2026-12', toYm: '2027-02', total: 14_850, discount: 1_650, isFirst: false });
    // Январь деньгами не получен: вся оплата — доход декабря.
    expect(jan.summary.receivedCash).toBe(0);

    const dec: any = await service.incomeDirectionDetail('smm', '2026-12');
    expect(dec.rows[0].prepaid).toMatchObject({ isFirst: true });
    expect(dec.summary.receivedCash).toBe(14_850);
  });

  it('менеджер: «оплачено» один раз, а не на каждый месяц; скидка закрывает срок по дню договора', () => {
    const client = { id: 'S', name: 'Tojiron', direction: 'smm', tariff: 5_500, contractDate: '2026-10-17', cycleAnchor: '2026-12-17', archived: false, status: 'active' };
    const plans = prepaid().map(x => ({ ...x, amount: 4_950, discount: 550, paidAt: '2026-12-17' }));
    const paid = paymentItems(client, plans, '2026-12-17').filter(i => i.state === 'paid');
    expect(paid).toHaveLength(1);
    // Без ожидаемых планов срок считается по дню договора: январь и февраль
    // закрыты деньгами и скидкой — «ждём» нет (раньше февраль ждал 5 500).
    const open = paymentItems(client, plans, '2027-01-20').filter(i => i.state !== 'paid');
    expect(open).toEqual([]);
  });
});

describe('Оплата вперёд — отмена только целиком', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-17T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('«↩» у любого месяца: операция отменена, декабрь снова ждёт 5 500, январь и февраль убраны', async () => {
    const { service, txRepo, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(project({ history: [] }));
    const group = [
      { id: 'p2', projectId: 'S', ym: '2027-01', partNo: 1, status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p', dueDate: null },
      { id: 'p1', projectId: 'S', ym: '2026-12', partNo: 1, status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p', dueDate: '2026-12-17' },
      { id: 'p3', projectId: 'S', ym: '2027-02', partNo: 1, status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p', dueDate: null },
    ];
    ppRepo.findOne.mockResolvedValue(group[0]);
    ppRepo.find.mockResolvedValue(group);
    const resync = jest.spyOn(service as any, 'resyncSmmAfterUndo').mockResolvedValue(undefined);

    const res: any = await service.unreceivePlannedPayment('p2', owner);

    expect(txRepo.update).toHaveBeenCalledWith('tx-p', { status: FinanceTxStatus.CANCELLED });
    expect(ppRepo.delete).toHaveBeenCalledWith(['p2', 'p3']);
    expect(ppRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      id: 'p1', status: 'expected', amount: 5_500, discount: 0, prepay: false, receivedTxId: null, dueDate: '2026-12-17',
    }));
    expect(res).toMatchObject({ id: 'p1', status: 'expected', amount: 5_500 });
    const hist = projRepo.update.mock.calls[0][1].history;
    expect(hist[0].changes[0]).toMatchObject({ field: 'prepaidCancelled', to: null });
    expect(resync).toHaveBeenCalledWith('S');
  });

  it('удаление операции в журнале снимает всю оплату вперёд, обычные планы — как раньше', async () => {
    const { service, txRepo, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(project({ history: [] }));
    const group = [
      { id: 'p1', projectId: 'S', ym: '2026-12', partNo: 1, status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p', dueDate: null },
      { id: 'p2', projectId: 'S', ym: '2027-01', partNo: 1, status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p', dueDate: null },
    ];
    txRepo.findOne.mockResolvedValue({ id: 'tx-p', type: FinanceTxType.INCOME, amount: 9_900, date: '2026-12-17', status: FinanceTxStatus.COMPLETED, projectId: 'S', affectsBalance: true });
    // Как в базе: каждый find — новые объекты.
    ppRepo.find.mockImplementation(async () => group.map(x => ({ ...x })));
    jest.spyOn(service as any, 'resyncSmmAfterUndo').mockResolvedValue(undefined);

    await service.removeTransaction('tx-p');

    expect(ppRepo.delete).toHaveBeenCalledWith(['p2']);
    expect(ppRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', status: 'expected', amount: 5_500, prepay: false }));
    // Первый месяц не «возвращён» второй раз обычным правилом.
    expect(ppRepo.save).toHaveBeenCalledTimes(1);
  });

  it('правка суммы операции в журнале делит её заново и пересчитывает скидку', async () => {
    const { service, txRepo, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(project({}));
    ppRepo.find.mockResolvedValue([
      { id: 'p1', projectId: 'S', ym: '2026-12', status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p' },
      { id: 'p2', projectId: 'S', ym: '2027-01', status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p' },
      { id: 'p3', projectId: 'S', ym: '2027-02', status: 'received', amount: 4_950, discount: 550, prepay: true, receivedTxId: 'tx-p' },
    ]);
    txRepo.findOne.mockResolvedValue({ id: 'tx-p', type: FinanceTxType.INCOME, amount: '15675.00', date: '2026-12-17', status: FinanceTxStatus.COMPLETED, projectId: 'S', affectsBalance: true });
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);

    await (service as any).syncSmmPartLink('tx-p', '2026-12-17');

    expect(ppRepo.update.mock.calls).toEqual([
      ['p1', { amount: 5_225, discount: 275 }],
      ['p2', { amount: 5_225, discount: 275 }],
      ['p3', { amount: 5_225, discount: 275 }],
    ]);
    expect(follow).toHaveBeenCalledWith('S');
  });
});

describe('Оплата вперёд — Excel-отчёт «Клиенты — оплаты»', () => {
  it('у каждого оплаченного месяца — его доля: операция одна, считается один раз', () => {
    const tx = { no: 812, date: '2026-12-17', amount: 14_850, account: 'Душанбе Сити' };
    const months = ['2026-12', '2027-01', '2027-02'].map(() => ({ amount: 4_950, receivedTx: tx, prepay: true }));
    // Было: 3 × 14 850 = 44 550 в «Получено всего».
    expect(months.reduce((s, p) => s + reportPlanGot(p), 0)).toBe(14_850);
    // Обычная оплата — как раньше: сумма операции (доплата сверх плана видна).
    expect(reportPlanGot({ amount: 5_500, receivedTx: { ...tx, amount: 6_000 }, prepay: false })).toBe(6_000);
    expect(reportPlanGot({ amount: 5_500, receivedTx: null })).toBe(5_500);
  });
});
