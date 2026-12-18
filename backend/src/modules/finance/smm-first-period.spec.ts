import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FinanceService } from './finance.service';
import { FinanceTransaction, FinanceTxStatus } from './finance-transaction.entity';
import { FinanceAccount } from './entities/finance-account.entity';
import { FinanceCategory } from './entities/finance-category.entity';
import { FinanceProject } from './entities/finance-project.entity';
import { FinanceEmployee } from './entities/finance-employee.entity';
import { FinanceSubscription } from './entities/finance-subscription.entity';
import { FinanceDebt } from './entities/finance-debt.entity';
import { FinancePlannedPayment } from './entities/finance-planned-payment.entity';
import { FinancePayrollPeriod } from './entities/finance-payroll-period.entity';
import { FinanceInstallment } from './entities/finance-installment.entity';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { projectChanges, tariffFor } from './project-history.logic';
import {
  cycleDueDate, cycleTariff, firstCycleYm, firstDueOf, firstPeriodFields, firstPeriodRange,
  hasFirstPeriodRules, nextCycleYm,
} from './smm-first-period.logic';
import { FinClient, FinPlan, calendarDueCycle, calendarPays, paymentItems } from '../smm-control/smm-payments.logic';

/** SMM: первый неполный месяц и день, когда ждём деньги (решение владельца
 *  18.12.2026). Пример владельца — клиенты Almusi: ЛИБОСА АЛМОСИ, тариф
 *  8 300 с., договор 14 декабря; за 14–31 декабря платят половину (4 150 с.),
 *  с января — тариф. Сервис собирается по позициям, как в smm-prepay.spec.ts. */

const almusi = (over: Record<string, any> = {}) => ({
  tariff: 8_300, contractDate: '2026-12-14', history: null as any,
  firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1, ...over,
});
const legacy = (over: Record<string, any> = {}) => almusi({ firstDueDate: null, firstPeriodAmount: null, payDay: null, ...over });

describe('Первый неполный месяц — расчёты', () => {
  it('14–31 декабря за 4 150 при тарифе 8 300, январь и дальше — 8 300', () => {
    const p = almusi();
    expect(firstCycleYm(p)).toBe('2026-12');
    expect(cycleTariff(p, '2026-12')).toBe(4_150);
    expect(cycleTariff(p, '2027-01')).toBe(8_300);
    expect(cycleTariff(p, '2027-02')).toBe(8_300);
  });

  it('подсказки формы: 18 из 31 дня, «по дням» 4 820, «половина» 4 150', () => {
    expect(firstPeriodRange(almusi())).toEqual({
      from: '2026-12-14', to: '2026-12-31', days: 18, monthDays: 31, prorata: 4_820, half: 4_150,
    });
  });

  it('договор 1-го числа или без даты — неполного месяца нет', () => {
    expect(firstPeriodRange(almusi({ contractDate: '2026-12-01' }))).toBeNull();
    expect(firstPeriodRange(almusi({ contractDate: null }))).toBeNull();
  });

  it('смена тарифа не трогает первый неполный месяц', () => {
    const history = [{ at: 'x', by: null, byName: null, changes: [{ field: 'tariff', from: 8_300, to: 9_000, fromYm: '2026-12' }] }];
    const p = almusi({ tariff: 9_000, history });
    expect(cycleTariff(p, '2026-12')).toBe(4_150);
    expect(cycleTariff(p, '2027-01')).toBe(9_000);
  });

  it('все поля пустые — ровно tariffFor (и с историей тарифа)', () => {
    const history = [{ at: 'x', by: null, byName: null, changes: [{ field: 'tariff', from: 5_500, to: 8_300, fromYm: '2027-01' }] }];
    for (const p of [legacy(), legacy({ history }), legacy({ firstPeriodAmount: 0 }), legacy({ firstPeriodAmount: '0.00' })]) {
      expect(hasFirstPeriodRules(p)).toBe(false);
      for (const ym of ['2026-11', '2026-12', '2027-01', '2027-06']) expect(cycleTariff(p, ym)).toBe(tariffFor(p, ym));
    }
    // Без правил срок — только по прежнему дню (его выбирает вызывающий).
    expect(cycleDueDate(legacy(), '2026-12', 14)).toBe('2026-12-14');
    expect(cycleDueDate(legacy(), '2027-02', 31)).toBe('2027-02-28');
  });

  it('сроки: первый цикл — «Ждём первую оплату», дальше N-е число (31-е в феврале — 28-е)', () => {
    expect(firstDueOf(almusi())).toBe('2026-12-20');
    expect(firstDueOf(almusi({ firstDueDate: null }))).toBe('2026-12-14');
    expect(cycleDueDate(almusi(), '2026-12', 14)).toBe('2026-12-20');
    expect(cycleDueDate(almusi(), '2027-01', 14)).toBe('2027-01-01');
    expect(cycleDueDate(almusi({ payDay: 31 }), '2027-02', 14)).toBe('2027-02-28');
    // Деньги за декабрь ждём в январе — цикл всё равно декабрь.
    expect(cycleDueDate(almusi({ firstDueDate: '2027-01-05' }), '2026-12', 14)).toBe('2027-01-05');
    // Без дня оплаты после первого цикла — прежний день.
    expect(cycleDueDate(almusi({ payDay: null }), '2027-01', 20)).toBe('2027-01-20');
  });

  it('следующий цикл: с днём оплаты — следующий месяц даже при опоздавшей оплате, без него — как раньше', () => {
    expect(nextCycleYm(almusi(), '2026-12', '2027-01')).toBe('2027-01');
    expect(nextCycleYm(legacy(), '2026-12', '2027-01')).toBe('2027-02');
    expect(nextCycleYm(legacy(), '2026-12', '2026-12')).toBe('2027-01');
  });

  it('ввод чистится: «4150.00» — 4150, 0 — полный тариф, день 32 и мусор — пусто', () => {
    expect(firstPeriodFields(almusi({ firstPeriodAmount: '4150.00', payDay: '1', firstDueDate: '2026-12-20T00:00:00Z' })))
      .toEqual({ firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1 });
    expect(firstPeriodFields(almusi({ firstPeriodAmount: 0, payDay: 32, firstDueDate: 'завтра' })))
      .toEqual({ firstDueDate: null, firstPeriodAmount: null, payDay: null });
  });

  it('история проекта: три новых поля, «4150.00» и 4150 — не отличие', () => {
    expect(projectChanges(
      { tariff: 8_300, firstDueDate: null, firstPeriodAmount: null, payDay: null },
      { tariff: 8_300, firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1 },
    )).toEqual([
      { field: 'firstDueDate', from: null, to: '2026-12-20' },
      { field: 'firstPeriodAmount', from: null, to: 4_150 },
      { field: 'payDay', from: null, to: 1 },
    ]);
    expect(projectChanges({ firstPeriodAmount: '4150.00', payDay: 1 }, { firstPeriodAmount: 4_150, payDay: '1' })).toEqual([]);
  });
});

describe('Первый неполный месяц — проверка ввода (DTO)', () => {
  const ok = async (type: any, data: Record<string, unknown>, prop: string) =>
    !(await validate(plainToInstance(type, data))).some(e => e.property === prop);

  it.each([CreateProjectDto, UpdateProjectDto])('%p: null очищает, неверное — отказ', async (type) => {
    const base = { name: 'ЛИБОСА АЛМОСИ' };
    await expect(ok(type, { ...base, firstDueDate: '2026-12-20' }, 'firstDueDate')).resolves.toBe(true);
    await expect(ok(type, { ...base, firstDueDate: null }, 'firstDueDate')).resolves.toBe(true);
    await expect(ok(type, { ...base, firstDueDate: 'не-дата' }, 'firstDueDate')).resolves.toBe(false);
    await expect(ok(type, { ...base, firstPeriodAmount: 4_150 }, 'firstPeriodAmount')).resolves.toBe(true);
    await expect(ok(type, { ...base, firstPeriodAmount: null }, 'firstPeriodAmount')).resolves.toBe(true);
    await expect(ok(type, { ...base, firstPeriodAmount: -1 }, 'firstPeriodAmount')).resolves.toBe(false);
    await expect(ok(type, { ...base, payDay: 1 }, 'payDay')).resolves.toBe(true);
    await expect(ok(type, { ...base, payDay: null }, 'payDay')).resolves.toBe(true);
    await expect(ok(type, { ...base, payDay: 0 }, 'payDay')).resolves.toBe(false);
    await expect(ok(type, { ...base, payDay: 32 }, 'payDay')).resolves.toBe(false);
    await expect(ok(type, { ...base, payDay: 1.5 }, 'payDay')).resolves.toBe(false);
  });
});

// ─── Сроки менеджеров и календарь (smm-payments.logic) ──────────────────

const finClient = (over: Partial<FinClient> = {}): FinClient => ({
  id: 'A', name: 'ЛИБОСА АЛМОСИ', direction: 'smm', tariff: 8_300, contractDate: '2026-12-14', cycleAnchor: null,
  archived: false, status: 'active', firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1, ...over,
});
const oldClient = (over: Partial<FinClient> = {}) => finClient({ firstDueDate: null, firstPeriodAmount: null, payDay: null, ...over });
const finPlan = (over: Partial<FinPlan> = {}): FinPlan => ({
  id: 'p1', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', dueDate: null, amount: 4_150, paidAt: '2026-12-20', ...over,
});

describe('Первый неполный месяц — сроки и прогноз календаря', () => {
  it('без планов: ждём 4 150 к 20 декабря, а не «просрочено с 14-го»', () => {
    const items = paymentItems(finClient(), [], '2026-12-18');
    expect(items).toEqual([expect.objectContaining({ date: '2026-12-20', state: 'wait', partNo: 1 })]);
    expect(calendarDueCycle(finClient(), [], '2026-12-18')?.ym).toBe('2026-12');
    // Было (поля пустые): срок по дню договора — 14 декабря, просрочено.
    expect(paymentItems(oldClient(), [], '2026-12-18')).toEqual([expect.objectContaining({ date: '2026-12-14', state: 'late' })]);
  });

  it('декабрь оплачен 4 150 — закрыт; дальше ждём 1 января', () => {
    const plans = [finPlan()];
    const open = paymentItems(finClient({ cycleAnchor: '2026-12-20' }), plans, '2026-12-25').filter(i => i.state !== 'paid');
    expect(open).toEqual([expect.objectContaining({ date: '2027-01-01', state: 'wait' })]);
    expect(calendarDueCycle(finClient({ cycleAnchor: '2026-12-20' }), plans, '2026-12-25')?.ym).toBe('2027-01');
  });

  it('прогноз: декабрь 4 150 на 20-е, январь 8 300 на 1-е', () => {
    const pays = calendarPays({ ...finClient(), retentionMonths: null }, [], [], '2026-12-01', '2027-01-31', '2026-12-18');
    expect(pays.map(x => [x.date, x.ym, x.amount, x.state, x.source])).toEqual([
      ['2026-12-20', '2026-12', 4_150, 'wait', 'forecast'],
      ['2027-01-01', '2027-01', 8_300, 'wait', 'forecast'],
    ]);
  });

  it('старый клиент без полей — прогноз как раньше: тариф на день договора', () => {
    const pays = calendarPays({ ...oldClient(), retentionMonths: null }, [], [], '2026-12-01', '2027-01-31', '2026-12-18');
    expect(pays.map(x => [x.date, x.ym, x.amount, x.state])).toEqual([
      ['2026-12-14', '2026-12', 8_300, 'late'],
      ['2027-01-14', '2027-01', 8_300, 'wait'],
    ]);
    // Явные null и отсутствующие ключи — одно и то же.
    const { firstDueDate, firstPeriodAmount, payDay, ...bare } = oldClient();
    expect(calendarPays({ ...bare, retentionMonths: null }, [], [], '2026-12-01', '2027-01-31', '2026-12-18')).toEqual(pays);
  });

  it('деньги за декабрь ждём 5 января: в январе и декабрь (4 150), и январь (8 300)', () => {
    const c = { ...finClient({ firstDueDate: '2027-01-05' }), retentionMonths: null };
    const pays = calendarPays(c, [], [], '2027-01-01', '2027-01-31', '2027-01-10');
    expect(pays.map(x => [x.date, x.ym, x.amount, x.state])).toEqual([
      ['2027-01-01', '2027-01', 8_300, 'late'],
      ['2027-01-05', '2026-12', 4_150, 'late'],
    ]);
  });

  it('план первого цикла со сроком в январе закрывает декабрь, а не январь', () => {
    const c = { ...finClient({ firstDueDate: '2027-01-05' }), retentionMonths: null };
    const plans = [finPlan({ id: 'dec', status: 'expected', dueDate: '2027-01-05', paidAt: null })];
    const pays = calendarPays(c, plans, [], '2026-12-01', '2027-01-31', '2026-12-18');
    expect(pays.map(x => [x.key, x.date, x.amount])).toEqual([
      ['fc:A:2027-01', '2027-01-01', 8_300],
      ['plan:dec', '2027-01-05', 4_150],
    ]);
  });

  it('не заплатили за неполный декабрь — в январе долг 4 150, а не тариф; январь 8 300 к 10-му', () => {
    const c = { ...finClient({ payDay: 10 }), retentionMonths: null };
    const pays = calendarPays(c, [], [], '2027-01-01', '2027-01-31', '2027-01-05');
    expect(pays.map(x => [x.key, x.date, x.ym, x.amount, x.state])).toEqual([
      ['due:A:2026-12-20', '2026-12-20', '2026-12', 4_150, 'late'],
      ['fc:A:2027-01', '2027-01-10', '2027-01', 8_300, 'wait'],
    ]);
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

const project = (over: Record<string, any> = {}) => ({
  id: 'A', name: 'ЛИБОСА АЛМОСИ', direction: 'smm', tariff: 8_300, contractDate: '2026-12-14', cycleAnchor: null,
  archived: false, status: 'active', retentionMonths: null, multiMonth: false, note: null, history: null, stages: null,
  firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1,
  ...over,
});
const oldProject = (over: Record<string, any> = {}) => project({ firstDueDate: null, firstPeriodAmount: null, payDay: null, ...over });

function build() {
  const txRepo = repository();
  const accRepo = repository();
  const catRepo = repository();
  const projRepo = repository();
  const ppRepo = repository();
  const repos = new Map<any, any>([
    [FinanceTransaction, txRepo], [FinanceAccount, accRepo], [FinanceCategory, catRepo],
    [FinanceProject, projRepo], [FinanceEmployee, repository()], [FinanceSubscription, repository()],
    [FinanceDebt, repository()], [FinancePlannedPayment, ppRepo], [FinancePayrollPeriod, repository()],
    [FinanceInstallment, repository()],
  ]);
  const em = { query: jest.fn().mockResolvedValue([]), getRepository: (entity: any) => repos.get(entity) };
  const ds = {
    transaction: jest.fn(async (...args: any[]) => args[args.length - 1](em)),
    query: jest.fn().mockResolvedValue([]),
  };
  const service = new FinanceService(
    txRepo as any, accRepo as any, catRepo as any, projRepo as any, repository() as any, repository() as any,
    repository() as any, ppRepo as any, repository() as any, repository() as any, repository() as any,
    repository() as any, repository() as any, ds as any, {} as any, { sendToUser: jest.fn() } as any, repository() as any,
  );
  return { service, txRepo, projRepo, ppRepo, em };
}

const owner = { id: 'u-owner', name: 'Мухаммад' };
const savedPlans = (ppRepo: any) => ppRepo.save.mock.calls.map((c: any[]) => c[0]);

describe('Первый неполный месяц — сверка цикла', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-20T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('оплата 4 150 закрывает декабрь: остатка нет, следующий план — январь 8 300 к 1-му', async () => {
    const { service, txRepo, projRepo, ppRepo, em } = build();
    projRepo.findOne.mockResolvedValue(project());
    ppRepo.find.mockResolvedValue([
      { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: '4150.00', discount: '0', receivedTxId: 'tx1', auto: false },
    ]);
    txRepo.findOne.mockResolvedValue({ id: 'tx1', date: '2026-12-20', status: FinanceTxStatus.COMPLETED });

    const created = await (service as any).smmFollowUpsIn(em, 'A', {});

    const saved = savedPlans(ppRepo);
    expect(saved.some((x: any) => x.partNo === 2)).toBe(false);
    expect(saved).toEqual([expect.objectContaining({ ym: '2027-01', partNo: 1, amount: 8_300, status: 'expected', dueDate: '2027-01-01', auto: true })]);
    expect(created?.next).toMatchObject({ ym: '2027-01' });
    expect(projRepo.update).toHaveBeenCalledWith('A', { cycleAnchor: '2026-12-20' });
  });

  it('авто-остаток 50% от прежнего правила удаляется, когда отметили первый неполный месяц', async () => {
    const { service, txRepo, projRepo, ppRepo, em } = build();
    projRepo.findOne.mockResolvedValue(project());
    ppRepo.find.mockResolvedValue([
      { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: 4_150, receivedTxId: 'tx1', auto: false },
      { id: 'rest', projectId: 'A', ym: '2026-12', partNo: 2, status: 'expected', amount: 4_150, dueDate: '2027-01-04', auto: true },
    ]);
    txRepo.findOne.mockResolvedValue({ id: 'tx1', date: '2026-12-20', status: FinanceTxStatus.COMPLETED });

    await (service as any).smmFollowUpsIn(em, 'A', {});

    expect(ppRepo.delete).toHaveBeenCalledWith(['rest']);
    expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({ ym: '2027-01', amount: 8_300, dueDate: '2027-01-01' })]);
  });

  it('старый проект без полей — как раньше: 4 150 из 8 300 оставляют остаток 4 150 через 15 дней', async () => {
    const { service, txRepo, projRepo, ppRepo, em } = build();
    projRepo.findOne.mockResolvedValue(oldProject());
    ppRepo.find.mockResolvedValue([
      { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: 4_150, receivedTxId: 'tx1', auto: false },
    ]);
    txRepo.findOne.mockResolvedValue({ id: 'tx1', date: '2026-12-20', status: FinanceTxStatus.COMPLETED });

    const created = await (service as any).smmFollowUpsIn(em, 'A', {});

    expect(created).toBeNull();
    expect(ppRepo.delete).not.toHaveBeenCalled();
    expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({ ym: '2026-12', partNo: 2, amount: 4_150, dueDate: '2027-01-04', auto: true })]);
  });

  it('опоздали с декабрём до 5 января: с днём оплаты январь не пропускается, без него — как раньше', async () => {
    for (const [p, ym, due] of [[project(), '2027-01', '2027-01-01'], [project({ payDay: null }), '2027-02', '2027-02-05']] as const) {
      const { service, txRepo, projRepo, ppRepo, em } = build();
      projRepo.findOne.mockResolvedValue(p);
      ppRepo.find.mockResolvedValue([
        { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: 4_150, receivedTxId: 'tx1', auto: false },
      ]);
      txRepo.findOne.mockResolvedValue({ id: 'tx1', date: '2027-01-05', status: FinanceTxStatus.COMPLETED });
      await (service as any).smmFollowUpsIn(em, 'A', {});
      expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({ ym, amount: 8_300, dueDate: due })]);
    }
  });
});

describe('Первый неполный месяц — карточка проекта', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-18T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('новый проект с «Ждём 20.12» и 4 150 — ожидаемый план декабря на 4 150 к 20-му и запись в истории', async () => {
    const { service, projRepo, ppRepo } = build();
    projRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'A' }));

    const p: any = await service.createProject({
      name: 'ЛИБОСА АЛМОСИ', direction: 'smm', tariff: 8_300, contractDate: '2026-12-14',
      firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1,
    }, owner);

    expect(p).toMatchObject({ firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1 });
    expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({
      projectId: 'A', ym: '2026-12', partNo: 1, amount: 4_150, dueDate: '2026-12-20', status: 'expected', auto: false,
    })]);
    expect(p.history[0].changes).toEqual([
      { field: 'created', from: null, to: 8_300 },
      { field: 'firstDueDate', from: null, to: '2026-12-20' },
      { field: 'firstPeriodAmount', from: null, to: 4_150 },
      { field: 'payDay', from: null, to: 1 },
    ]);
  });

  it('новый проект без полей — как раньше: плана нет, поля пустые', async () => {
    const { service, projRepo, ppRepo } = build();
    projRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'A' }));
    const p: any = await service.createProject({ name: 'Клиент', direction: 'smm', tariff: 8_300, contractDate: '2026-12-14' }, owner);
    expect(ppRepo.save).not.toHaveBeenCalled();
    expect(p).toMatchObject({ firstDueDate: null, firstPeriodAmount: null, payDay: null });
    expect(p.history[0].changes).toEqual([{ field: 'created', from: null, to: 8_300 }]);
  });

  it('разработке поля первого месяца не сохраняются', async () => {
    const { service, projRepo, ppRepo } = build();
    projRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'D' }));
    const p: any = await service.createProject({ name: 'Сайт', direction: 'development', tariff: 20_000, firstPeriodAmount: 5_000, payDay: 5 }, owner);
    expect(p).toMatchObject({ firstDueDate: null, firstPeriodAmount: null, payDay: null });
    expect(ppRepo.save).not.toHaveBeenCalled();
  });

  it('владелец отмечает Almusi: план декабря 4 150 к 20-му, в истории три изменения', async () => {
    const { service, projRepo, ppRepo } = build();
    const p = oldProject();
    projRepo.findOne.mockResolvedValue(p);
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([]);
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);

    await service.updateProject('A', { firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1 }, owner);

    expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({ ym: '2026-12', partNo: 1, amount: 4_150, dueDate: '2026-12-20', status: 'expected', auto: false })]);
    expect((p as any).history[0]).toMatchObject({
      byName: 'Мухаммад',
      changes: [
        { field: 'firstDueDate', from: null, to: '2026-12-20' },
        { field: 'firstPeriodAmount', from: null, to: 4_150 },
        { field: 'payDay', from: null, to: 1 },
      ],
    });
    // День оплаты поменяли — сверка цикла (оплат ещё нет, она ничего не создаст).
    expect(follow).toHaveBeenCalledWith('A');
  });

  it('существующий план декабря на 8 300 встаёт на 4 150; ручной срок остаётся, пока срок не меняли', async () => {
    const { service, projRepo, ppRepo } = build();
    const p = project({ firstPeriodAmount: null, payDay: null });
    const dec = { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: 8_300, dueDate: '2026-12-20', auto: false };
    projRepo.findOne.mockResolvedValue(p);
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([dec]);

    await service.updateProject('A', { firstPeriodAmount: 4_150 });

    expect(dec).toMatchObject({ amount: 4_150, dueDate: '2026-12-20' });
    expect(ppRepo.save).toHaveBeenCalledTimes(1);
  });

  it('поле убрали — план, поставленный этой логикой, возвращается к 8 300 и дате договора; ручную договорённость не трогаем', async () => {
    {
      const { service, projRepo, ppRepo } = build();
      const dec = { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: 4_150, dueDate: '2026-12-20', auto: false };
      projRepo.findOne.mockResolvedValue(project());
      projRepo.save.mockImplementation(async (v: any) => v);
      ppRepo.find.mockResolvedValue([dec]);
      jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
      await service.updateProject('A', { firstDueDate: null, firstPeriodAmount: null });
      expect(dec).toMatchObject({ amount: 8_300, dueDate: '2026-12-14' });
    }
    {
      const { service, projRepo, ppRepo } = build();
      const dec = { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: 5_000, dueDate: '2026-12-25', auto: false };
      projRepo.findOne.mockResolvedValue(project());
      projRepo.save.mockImplementation(async (v: any) => v);
      ppRepo.find.mockResolvedValue([dec]);
      await service.updateProject('A', { firstDueDate: null, firstPeriodAmount: null });
      expect(dec).toMatchObject({ amount: 5_000, dueDate: '2026-12-25' });
      expect(ppRepo.save).not.toHaveBeenCalled();
    }
  });

  it('в декабре уже есть оплата — планы не создаём, покрытие пересчитывает сверка', async () => {
    const { service, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(oldProject());
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([
      { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: 4_150, receivedTxId: 'tx1', auto: false },
    ]);
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);

    await service.updateProject('A', { firstPeriodAmount: 4_150 });

    expect(ppRepo.save).not.toHaveBeenCalled();
    expect(follow).toHaveBeenCalledWith('A');
  });

  it('смена тарифа: план первого неполного месяца остаётся 4 150, январский авто-план — по новому тарифу', async () => {
    const { service, projRepo, ppRepo } = build();
    const plans = [
      { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: 4_150, dueDate: '2026-12-20', auto: false },
      { id: 'jan', projectId: 'A', ym: '2027-01', partNo: 1, status: 'expected', amount: 8_300, dueDate: '2027-01-01', auto: true },
    ];
    projRepo.findOne.mockResolvedValue(project());
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue(plans);

    await service.updateProject('A', { tariff: 9_000 });

    expect(plans[0].amount).toBe(4_150);
    expect(plans[1].amount).toBe(9_000);
  });

  it('правка названия старого проекта ничего не меняет в планах и не пишет поля в историю', async () => {
    const { service, projRepo, ppRepo } = build();
    const p = oldProject();
    projRepo.findOne.mockResolvedValue(p);
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([]);
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
    await service.updateProject('A', { name: 'ЛИБОСА' });
    expect((p as any).history[0].changes).toEqual([{ field: 'name', from: 'ЛИБОСА АЛМОСИ', to: 'ЛИБОСА' }]);
    expect(ppRepo.save).not.toHaveBeenCalled();
    expect(follow).not.toHaveBeenCalled();
  });
});

describe('Первый неполный месяц — строка таблицы SMM', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-18T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('Almusi: ждём 4 150 к 20 декабря; тот же клиент без полей — 8 300, просрочено с 14-го', async () => {
    const { service, txRepo, ppRepo } = build();
    const a = project();
    const b = oldProject({ id: 'B', name: 'РЕСТОРАН АЛМОСИ' });
    jest.spyOn(service as any, 'maps').mockResolvedValue({
      accounts: [], categories: [], projects: [a, b], employees: [], subscriptions: [], debts: [], realDebts: [],
      acc: new Map(), cat: new Map(), proj: new Map([['A', a], ['B', b]]), emp: new Map(), sub: new Map(), debt: new Map(),
    });
    ppRepo.find.mockResolvedValue([]);
    txRepo.find.mockResolvedValue([]);

    const res: any = await service.incomeDirectionDetail('smm', '2026-12');
    const rowA = res.rows.find((r: any) => r.project.id === 'A');
    const rowB = res.rows.find((r: any) => r.project.id === 'B');

    expect(rowA.project).toMatchObject({ firstDueDate: '2026-12-20', firstPeriodAmount: 4_150, payDay: 1 });
    expect(rowA).toMatchObject({ due: { date: '2026-12-20', state: 'wait', planned: false }, remaining: 4_150, overdue: 0, fullyPaid: false, alert: null });
    expect(rowB.project).toMatchObject({ firstDueDate: null, firstPeriodAmount: null, payDay: null });
    expect(rowB).toMatchObject({ due: { date: '2026-12-14', state: 'late', planned: false }, remaining: 8_300, overdue: 8_300, alert: 'pay' });
  });
});
