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
import { BadRequestException } from '@nestjs/common';
import { projectChanges, tariffFor } from './project-history.logic';
import {
  FIRST_PERIOD_ERRORS, cycleDueDate, cycleTariff, dueDateForMonth, firstCycleYm, firstDueOf, firstPeriodError,
  firstPeriodFields, firstPeriodRange, FirstPeriodLike, hasFirstPeriodRules, isCalendarCycles, isStrictDay, monthlyDueDay,
  nextCycleYm,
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

  it('договор 1-го числа — весь месяц (своя сумма бывает и тогда); без даты — ничего', () => {
    // Ревью 18.12.2026: галочка первого месяца — при любой дате договора.
    expect(firstPeriodRange(almusi({ contractDate: '2026-12-01' }))).toEqual({
      from: '2026-12-01', to: '2026-12-31', days: 31, monthDays: 31, prorata: 8_300, half: 4_150,
    });
    expect(firstPeriodRange(almusi({ contractDate: null }))).toBeNull();
    // Договор 1-го и сумма через API — первый месяц по этой сумме, дальше тариф.
    const p = almusi({ contractDate: '2026-12-01', firstDueDate: null, firstPeriodAmount: 5_000, payDay: null });
    expect(cycleTariff(p, '2026-12')).toBe(5_000);
    expect(cycleTariff(p, '2027-01')).toBe(8_300);
    expect(cycleDueDate(p, '2026-12', 1)).toBe('2026-12-01');
    expect(cycleDueDate(p, '2027-01', 1)).toBe('2027-01-01');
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
    // Ревью 18.12.2026: без дня оплаты после первого цикла — день договора
    // (месяцы календарные), а не день прошлой оплаты.
    expect(cycleDueDate(almusi({ payDay: null }), '2027-01', 20)).toBe('2027-01-14');
    // Старый проект без полей — прежний день (его выбирает вызывающий).
    expect(cycleDueDate(legacy(), '2027-01', 20)).toBe('2027-01-20');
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

  // H (ревью 18.12.2026): «Ждём оплату» — строго ГГГГ-ММ-ДД, иначе 400 «Не понял
  // дату «Ждём оплату»», а не молча пусто или ошибка базы 500.
  it.each([CreateProjectDto, UpdateProjectDto])('%p: «Ждём оплату» только ГГГГ-ММ-ДД, понятный текст отказа', async (type) => {
    const base = { name: 'ЛИБОСА АЛМОСИ' };
    for (const bad of ['2026-12-20T00:00:00Z', '2026-12-20 10:00', '2026-02-30', '2026-12-45', '20261220', '20.12.2026', '2026-12', 'завтра']) {
      const errors = await validate(plainToInstance(type as any, { ...base, firstDueDate: bad }));
      const e = errors.find(x => x.property === 'firstDueDate');
      expect(e).toBeDefined();
      expect(Object.values(e!.constraints || {})).toContain(FIRST_PERIOD_ERRORS.badDueDate);
    }
    await expect(ok(type, { ...base, firstDueDate: '2028-02-29' }, 'firstDueDate')).resolves.toBe(true);
    // Пустая строка из формы — очистить поле, не ошибка.
    const blank = plainToInstance(type as any, { ...base, firstDueDate: '' }) as any;
    expect(blank.firstDueDate).toBeNull();
    await expect(ok(type, { ...base, firstDueDate: '' }, 'firstDueDate')).resolves.toBe(true);
    // Сумма и день строкой из формы — числом; "" — пусто.
    const parsed = plainToInstance(type as any, { ...base, firstPeriodAmount: '4150.00', payDay: '10' }) as any;
    expect(parsed).toMatchObject({ firstPeriodAmount: 4_150, payDay: 10 });
    expect((plainToInstance(type as any, { ...base, firstPeriodAmount: '', payDay: '' }) as any))
      .toMatchObject({ firstPeriodAmount: null, payDay: null });
    await expect(ok(type, { ...base, firstPeriodAmount: '4 150' }, 'firstPeriodAmount')).resolves.toBe(false);
  });

  it.each([CreateProjectDto, UpdateProjectDto])('%p: несуществующая дата договора — 400, а не 500 от базы', async (type) => {
    const base = { name: 'ЛИБОСА АЛМОСИ' };
    await expect(ok(type, { ...base, contractDate: '2026-12-14' }, 'contractDate')).resolves.toBe(true);
    await expect(ok(type, { ...base, contractDate: '2026-02-30' }, 'contractDate')).resolves.toBe(false);
    await expect(ok(type, { ...base, contractDate: '2026-13-01' }, 'contractDate')).resolves.toBe(false);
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

  // B (ревью 18.12.2026): срок января не раньше первой оплаты — при дне
  // оплаты 1 январь ждём 05.01 вместе с декабрём, а не 01.01 (раньше декабря).
  it('деньги за декабрь ждём 5 января: в январе и декабрь (4 150), и январь (8 300) — оба к 5-му', () => {
    const c = { ...finClient({ firstDueDate: '2027-01-05' }), retentionMonths: null };
    const pays = calendarPays(c, [], [], '2027-01-01', '2027-01-31', '2027-01-10');
    expect(pays.map(x => [x.date, x.ym, x.amount, x.state])).toEqual([
      ['2027-01-05', '2026-12', 4_150, 'late'],
      ['2027-01-05', '2027-01', 8_300, 'late'],
    ]);
  });

  it('план первого цикла со сроком в январе закрывает декабрь, а не январь', () => {
    const c = { ...finClient({ firstDueDate: '2027-01-05' }), retentionMonths: null };
    const plans = [finPlan({ id: 'dec', status: 'expected', dueDate: '2027-01-05', paidAt: null })];
    const pays = calendarPays(c, plans, [], '2026-12-01', '2027-01-31', '2026-12-18');
    expect(pays.map(x => [x.key, x.date, x.amount])).toEqual([
      ['fc:A:2027-01', '2027-01-05', 8_300],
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
  const crmErrors = { record: jest.fn().mockResolvedValue(undefined) };
  const ds = {
    transaction: jest.fn(async (...args: any[]) => args[args.length - 1](em)),
    query: jest.fn().mockResolvedValue([]),
  };
  const service = new FinanceService(
    txRepo as any, accRepo as any, catRepo as any, projRepo as any, repository() as any, repository() as any,
    repository() as any, ppRepo as any, repository() as any, repository() as any, repository() as any,
    repository() as any, repository() as any, ds as any, {} as any, { sendToUser: jest.fn() } as any, repository() as any,
    // Журнал ошибок CRM — последним, необязательным (ревью 18.12.2026).
    crmErrors as any,
  );
  return { service, txRepo, accRepo, projRepo, ppRepo, em, ds, crmErrors };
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

  // Ошибка из симуляции 18.12.2026: без дня оплаты первая оплата в январе
  // ставила следующий план на февраль — январь пропадал (у пяти клиентов
  // Алмоси 5 × 8 300 = 41 500 с.). Теперь январь всегда есть; у старого
  // проекта без полей — как раньше (срок катится от оплаты).
  it('опоздали с декабрём до 5 января: январь не пропускается ни с днём оплаты, ни без него; старый проект — как раньше', async () => {
    // [проект, сколько заплатили за декабрь, месяц следующего плана, его срок]
    for (const [p, paid, ym, due] of [
      [project(), 4_150, '2027-01', '2027-01-01'],
      [project({ payDay: null }), 4_150, '2027-01', '2027-01-14'],
      // Только «Ждём оплату 05.01» без суммы первого месяца — тоже январь.
      [project({ firstDueDate: '2027-01-05', firstPeriodAmount: null, payDay: null }), 8_300, '2027-01', '2027-01-14'],
      // Было и остаётся у старых проектов: срок катится от даты оплаты.
      [oldProject(), 8_300, '2027-02', '2027-02-05'],
    ] as const) {
      const { service, txRepo, projRepo, ppRepo, em } = build();
      projRepo.findOne.mockResolvedValue(p);
      ppRepo.find.mockResolvedValue([
        { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: paid, receivedTxId: 'tx1', auto: false },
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

// ─── В3: сервер и сайт — одна таблица (ревью 18.12.2026) ──────────────────
// Та же таблица слово в слово — в frontend/src/pages/finance/smmFirstPeriod.test.ts
// (MIRROR_CASES): меняя ответ здесь, меняйте и там. Циклы — декабрь…март,
// прежний день (fallbackDay) — 5-е, следующий цикл — после декабря при оплате
// в январе.
const MIRROR_YMS = ['2026-12', '2027-01', '2027-02', '2027-03'];
const ERR_NO_CONTRACT = 'Укажите дату контракта: без неё «Ждём оплату», сумма первого месяца и день оплаты не действуют';
const MIRROR_CASES: Array<[string, FirstPeriodLike, Record<string, any>]> = [
  ['Алмоси: 4 150, ждём 20.12, дальше 1-го', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2026-12-20', firstPeriodAmount: 4150, payDay: 1 },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-20', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2026-12-20', '2027-01-01', '2027-02-01', '2027-03-01'] }],
  ['Алмоси: ждём 05.01, без дня оплаты', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2027-01-05', firstPeriodAmount: 4150, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2027-01-05', rules: true, calendar: true, dueDay: 14, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2027-01-05', '2027-01-14', '2027-02-14', '2027-03-14'] }],
  ['ждём 05.01 и день 1 — январь не раньше декабря', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2027-01-05', firstPeriodAmount: 4150, payDay: 1 },
    { firstCycleYm: '2026-12', firstDueOf: '2027-01-05', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2027-01-05', '2027-01-05', '2027-02-01', '2027-03-01'] }],
  ['договор 31.12 без дня оплаты', { tariff: 9300, contractDate: '2026-12-31', firstDueDate: null, firstPeriodAmount: 300, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-31', rules: true, calendar: true, dueDay: 31, error: null, next: '2027-01', amounts: [300, 9300, 9300, 9300], dues: ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31'] }],
  ['день оплаты 31 без суммы', { tariff: 6000, contractDate: '2027-01-15', firstDueDate: null, firstPeriodAmount: null, payDay: 31 },
    { firstCycleYm: '2027-01', firstDueOf: '2027-01-15', rules: true, calendar: true, dueDay: 31, error: null, next: '2027-01', amounts: [6000, 6000, 6000, 6000], dues: ['2026-12-05', '2027-01-15', '2027-02-28', '2027-03-31'] }],
  ['договор 1-го с суммой', { tariff: 8300, contractDate: '2026-12-01', firstDueDate: null, firstPeriodAmount: 5000, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-01', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [5000, 8300, 8300, 8300], dues: ['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01'] }],
  ['только «Ждём оплату»', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2027-01-05', firstPeriodAmount: null, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2027-01-05', rules: true, calendar: true, dueDay: 14, error: null, next: '2027-01', amounts: [8300, 8300, 8300, 8300], dues: ['2027-01-05', '2027-01-14', '2027-02-14', '2027-03-14'] }],
  ['старый без полей', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: null, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: false, calendar: false, dueDay: null, error: null, next: '2027-02', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['старый, тариф сменился', { tariff: 9000, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: 0, payDay: '', history: [{ at: '2026-12-20T00:00:00.000Z', by: null, byName: null, changes: [{ field: 'tariff', from: 8300, to: 9000, fromYm: '2027-02' }] }] },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: false, calendar: false, dueDay: null, error: null, next: '2027-02', amounts: [8300, 8300, 9000, 9000], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['сумма первого месяца и смена тарифа', { tariff: 9000, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: 4150, payDay: 10, history: [{ at: '2026-12-20T00:00:00.000Z', by: null, byName: null, changes: [{ field: 'tariff', from: 8300, to: 9000, fromYm: '2027-02' }] }] },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: true, calendar: true, dueDay: 10, error: null, next: '2027-01', amounts: [4150, 8300, 9000, 9000], dues: ['2026-12-14', '2027-01-10', '2027-02-10', '2027-03-10'] }],
  ['строки из базы', { tariff: '8300.00', contractDate: '2026-12-14', firstDueDate: '2026-12-20', firstPeriodAmount: '4150.00', payDay: '1' },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-20', rules: true, calendar: true, dueDay: 1, error: null, next: '2027-01', amounts: [4150, 8300, 8300, 8300], dues: ['2026-12-20', '2027-01-01', '2027-02-01', '2027-03-01'] }],
  ['мусор в полях', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2026-12-45', firstPeriodAmount: '4 150', payDay: 32 },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: false, calendar: false, dueDay: null, error: null, next: '2027-02', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['несуществующая дата договора', { tariff: 8300, contractDate: '2026-02-30', firstDueDate: null, firstPeriodAmount: 4150, payDay: null },
    { firstCycleYm: null, firstDueOf: null, rules: true, calendar: false, dueDay: null, error: ERR_NO_CONTRACT, next: '2027-02', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-05', '2027-01-05', '2027-02-05', '2027-03-05'] }],
  ['день оплаты без договора', { tariff: 8300, contractDate: null, firstDueDate: null, firstPeriodAmount: null, payDay: 10 },
    { firstCycleYm: null, firstDueOf: null, rules: true, calendar: true, dueDay: 10, error: ERR_NO_CONTRACT, next: '2027-01', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-10', '2027-01-10', '2027-02-10', '2027-03-10'] }],
  ['«Ждём оплату» раньше договора', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: '2026-12-10', firstPeriodAmount: null, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-10', rules: true, calendar: true, dueDay: 14, error: 'Дату оплаты нельзя поставить раньше даты договора', next: '2027-01', amounts: [8300, 8300, 8300, 8300], dues: ['2026-12-10', '2027-01-14', '2027-02-14', '2027-03-14'] }],
  ['сумма больше тарифа', { tariff: 8300, contractDate: '2026-12-14', firstDueDate: null, firstPeriodAmount: 41500, payDay: null },
    { firstCycleYm: '2026-12', firstDueOf: '2026-12-14', rules: true, calendar: true, dueDay: 14, error: 'Сумма за первый месяц больше тарифа — первый месяц неполный', next: '2027-01', amounts: [41500, 8300, 8300, 8300], dues: ['2026-12-14', '2027-01-14', '2027-02-14', '2027-03-14'] }],
];

describe('Первый неполный месяц — сервер и сайт отвечают одинаково (В3)', () => {
  it.each(MIRROR_CASES)('%s', (_name, p, want) => {
    expect({
      firstCycleYm: firstCycleYm(p),
      firstDueOf: firstDueOf(p),
      rules: hasFirstPeriodRules(p),
      calendar: isCalendarCycles(p),
      dueDay: monthlyDueDay(p),
      error: firstPeriodError(p),
      next: nextCycleYm(p, '2026-12', '2027-01'),
      amounts: MIRROR_YMS.map(ym => cycleTariff(p, ym)),
      dues: MIRROR_YMS.map(ym => cycleDueDate(p, ym, 5)),
    }).toEqual(want);
  });
});

// ─── Старые проекты — как раньше (тест-сравнение) ────────────────────────
// Прежние формулы (до 18.12.2026), записанные заново: тариф месяца по
// истории, срок — прежний день вызывающего, следующий цикл — через месяц от
// max(последний покрытый цикл, месяц якоря). Новые поля пусты в любом виде.
describe('Старые проекты без новых полей — суммы и сроки прежние', () => {
  const shift = (ym: string, d: number) => {
    const [y, m] = ym.split('-').map(Number);
    const x = new Date(Date.UTC(y, m - 1 + d, 1));
    return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const oldNext = (lastYm: string, anchorYm: string | null) => shift(anchorYm && anchorYm > lastYm ? anchorYm : lastYm, 1);
  const empties = [
    { firstDueDate: null, firstPeriodAmount: null, payDay: null },
    { firstDueDate: undefined, firstPeriodAmount: undefined, payDay: undefined },
    { firstDueDate: '', firstPeriodAmount: '', payDay: '' },
    { firstDueDate: null, firstPeriodAmount: 0, payDay: null },
    { firstDueDate: null, firstPeriodAmount: '0.00', payDay: null },
  ];
  const histories = [null, [{ at: 'x', by: null, byName: null, changes: [{ field: 'tariff', from: 5_500, to: 8_300, fromYm: '2027-01' }] }]];

  it('договор 1–31 числа, любой месяц: те же сумма, срок и следующий цикл', () => {
    let checks = 0;
    for (const empty of empties) for (const history of histories) for (const day of [1, 14, 28, 29, 30, 31]) {
      for (const cm of ['2026-01', '2026-02', '2026-12']) {
        const contractDate = dueDateForMonth(cm, day);
        const p: any = { tariff: 8_300, contractDate, history, ...empty };
        expect(hasFirstPeriodRules(p)).toBe(false);
        expect(isCalendarCycles(p)).toBe(false);
        expect(firstPeriodError(p)).toBeNull();
        for (let i = -1; i < 14; i++) {
          const ym = shift(cm, i);
          expect(cycleTariff(p, ym)).toBe(tariffFor(p, ym));
          for (const fb of [null, 1, day, 31]) expect(cycleDueDate(p, ym, fb)).toBe(fb ? dueDateForMonth(ym, fb) : null);
          for (const anchorYm of [null, ym, shift(ym, 1), shift(ym, -1)]) expect(nextCycleYm(p, ym, anchorYm)).toBe(oldNext(ym, anchorYm));
          checks++;
        }
      }
    }
    expect(checks).toBeGreaterThan(1_000);
  });
});

// ─── Январь у клиентов Алмоси (ошибка из симуляции) ───────────────────────
const ALMOSI = ['ЛИБОСА АЛМОСИ', 'РЕСТОРАН АЛМОСИ', 'СУМБУСА АЛМОСИ', 'СУПЕРМАРКЕТ АЛМОСИ', 'ФИКСПАРК АЛМОСИ'];

describe('Январь у клиентов Алмоси — без дня оплаты, первая оплата 5 января', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2027-01-06T07:00:00Z')));
  afterEach(() => jest.useRealTimers());
  const alm = (over: Record<string, any> = {}) => project({ firstDueDate: '2027-01-05', payDay: null, ...over });

  it('цепочка циклов: декабрь 4 150 к 05.01, дальше каждый месяц 8 300 к 14-му — без пропусков', () => {
    const p = alm();
    let ym = '2026-12';
    const chain: string[] = [];
    for (let i = 0; i < 6; i++) {
      chain.push(`${ym}:${cycleTariff(p, ym)}@${cycleDueDate(p, ym, null)}`);
      ym = nextCycleYm(p, ym, '2027-01');
    }
    expect(chain).toEqual([
      '2026-12:4150@2027-01-05', '2027-01:8300@2027-01-14', '2027-02:8300@2027-02-14',
      '2027-03:8300@2027-03-14', '2027-04:8300@2027-04-14', '2027-05:8300@2027-05-14',
    ]);
  });

  it('5 клиентов заплатили за декабрь 5 января — в январе ждём 5 × 8 300 = 41 500 к 14-му (было: январь пропадал)', async () => {
    let january = 0;
    for (const [i, name] of ALMOSI.entries()) {
      const { service, txRepo, projRepo, ppRepo, em } = build();
      const id = `alm-${i}`;
      projRepo.findOne.mockResolvedValue(alm({ id, name }));
      ppRepo.find.mockResolvedValue([
        { id: `dec-${i}`, projectId: id, ym: '2026-12', partNo: 1, status: 'received', amount: '4150.00', receivedTxId: `tx-${i}`, auto: false },
      ]);
      txRepo.findOne.mockResolvedValue({ id: `tx-${i}`, date: '2027-01-05', status: FinanceTxStatus.COMPLETED });
      await (service as any).smmFollowUpsIn(em, id, {});
      const next = savedPlans(ppRepo);
      expect(next).toEqual([expect.objectContaining({ projectId: id, ym: '2027-01', partNo: 1, amount: 8_300, dueDate: '2027-01-14', status: 'expected', auto: true })]);
      january += next.filter((x: any) => x.ym === '2027-01').reduce((s: number, x: any) => s + x.amount, 0);
    }
    expect(january).toBe(41_500);
  });

  it('календарь менеджера 6 января: декабрь оплачен, январь 8 300 ждём 14-го', () => {
    const c = { ...finClient({ firstDueDate: '2027-01-05', payDay: null, cycleAnchor: '2027-01-05' }), retentionMonths: null };
    const plans = [finPlan({ id: 'dec', paidAt: '2027-01-05' })];
    const pays = calendarPays(c, plans, [], '2027-01-01', '2027-01-31', '2027-01-06');
    expect(pays.map(x => [x.date, x.ym, x.amount, x.state, x.source])).toEqual([
      ['2027-01-05', '2026-12', 4_150, 'paid', 'plan'],
      ['2027-01-14', '2027-01', 8_300, 'wait', 'forecast'],
    ]);
    expect(paymentItems(c, plans, '2027-01-06').filter(i => i.state !== 'paid'))
      .toEqual([expect.objectContaining({ date: '2027-01-14', state: 'wait' })]);
  });
});

// ─── A: прижатие к концу месяца и B: не раньше первой оплаты ─────────────
describe('Срок цикла: 31-е в коротком месяце и не раньше первой оплаты', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2027-02-20T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('договор 31.12 без дня оплаты: январь 31-го, февраль 28-го, март снова 31-го, апрель 30-го (не залипает на 28-м)', () => {
    const p = almusi({ contractDate: '2026-12-31', firstDueDate: null, firstPeriodAmount: 270, payDay: null });
    expect(['2027-01', '2027-02', '2027-03', '2027-04'].map(ym => cycleDueDate(p, ym, null)))
      .toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(cycleDueDate(almusi({ payDay: 31 }), '2028-02', null)).toBe('2028-02-29');
  });

  it('сверка: февраль оплачен 28-го — мартовский план к 31-му, а не к 28-му', async () => {
    const { service, txRepo, projRepo, ppRepo, em } = build();
    projRepo.findOne.mockResolvedValue(project({ contractDate: '2026-12-31', firstDueDate: null, firstPeriodAmount: 270, payDay: null, cycleAnchor: '2027-02-28' }));
    ppRepo.find.mockResolvedValue([
      { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: 270, receivedTxId: 'tx0', auto: false },
      { id: 'jan', projectId: 'A', ym: '2027-01', partNo: 1, status: 'received', amount: 8_300, receivedTxId: 'tx1', auto: true },
      { id: 'feb', projectId: 'A', ym: '2027-02', partNo: 1, status: 'received', amount: 8_300, receivedTxId: 'tx2', auto: true },
    ]);
    txRepo.findOne.mockResolvedValue({ id: 'tx2', date: '2027-02-28', status: FinanceTxStatus.COMPLETED });
    await (service as any).smmFollowUpsIn(em, 'A', {});
    expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({ ym: '2027-03', amount: 8_300, dueDate: '2027-03-31' })]);
  });

  it('ждём 05.01, дальше 1-го: январь к 05.01 (не 01.01 — раньше декабря), февраль к 01.02', () => {
    const p = almusi({ firstDueDate: '2027-01-05', payDay: 1 });
    const dues = ['2026-12', '2027-01', '2027-02'].map(ym => cycleDueDate(p, ym, null));
    expect(dues).toEqual(['2027-01-05', '2027-01-05', '2027-02-01']);
    // Порядок сроков совпадает с порядком циклов.
    expect([...dues].sort()).toEqual(dues);
  });
});

// ─── C, D, K2, H: проверка карточки (400) ────────────────────────────────
describe('Первый неполный месяц — отказы 400 с понятным текстом', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-18T07:00:00Z')));
  afterEach(() => jest.useRealTimers());
  const create = (over: Record<string, any>) => {
    const { service, projRepo, ppRepo } = build();
    projRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'A' }));
    return { run: () => service.createProject({ name: 'ЛИБОСА АЛМОСИ', direction: 'smm', tariff: 8_300, contractDate: '2026-12-14', ...over }, owner), ppRepo, projRepo };
  };
  const rejects = async (promise: Promise<unknown>, text: string) => {
    const err = await promise.then(() => null, (e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toBe(text);
  };

  it('C: любое из трёх полей без даты договора — отказ, ничего не сохранено', async () => {
    for (const fields of [{ payDay: 10 }, { firstPeriodAmount: 4_150 }, { firstDueDate: '2026-12-20' }]) {
      const c = create({ contractDate: undefined, ...fields });
      await rejects(c.run(), FIRST_PERIOD_ERRORS.noContract);
      expect(c.projRepo.save).not.toHaveBeenCalled();
      expect(c.ppRepo.save).not.toHaveBeenCalled();
    }
    // Без новых полей проект без даты договора — как раньше.
    await expect(create({ contractDate: undefined }).run()).resolves.toMatchObject({ name: 'ЛИБОСА АЛМОСИ' });
  });

  it('C: у проекта с полями стереть дату договора нельзя', async () => {
    const { service, projRepo } = build();
    projRepo.findOne.mockResolvedValue(project());
    await rejects(service.updateProject('A', { contractDate: null }), FIRST_PERIOD_ERRORS.noContract);
    expect(projRepo.save).not.toHaveBeenCalled();
  });

  it('D: сумма первого месяца больше тарифа (41 500 вместо 4 150) — отказ; равна тарифу — можно', async () => {
    await rejects(create({ firstPeriodAmount: 41_500 }).run(), FIRST_PERIOD_ERRORS.overTariff);
    await expect(create({ firstPeriodAmount: 8_300 }).run()).resolves.toMatchObject({ firstPeriodAmount: 8_300 });
    const { service, projRepo } = build();
    projRepo.findOne.mockResolvedValue(project());
    await rejects(service.updateProject('A', { tariff: 4_000 }), FIRST_PERIOD_ERRORS.overTariff);
  });

  it('K2: «Ждём оплату» раньше даты договора — отказ; и перенос договора позже неё — тоже', async () => {
    await rejects(create({ firstDueDate: '2026-12-10' }).run(), FIRST_PERIOD_ERRORS.dueBeforeContract);
    await expect(create({ firstDueDate: '2026-12-14' }).run()).resolves.toMatchObject({ firstDueDate: '2026-12-14' });
    const { service, projRepo } = build();
    // Каждый вызов — свежий проект: отказанная правка не должна влиять на следующую.
    projRepo.findOne.mockImplementation(async () => project());
    await rejects(service.updateProject('A', { firstDueDate: '2026-12-01' }), FIRST_PERIOD_ERRORS.dueBeforeContract);
    await rejects(service.updateProject('A', { contractDate: '2026-12-25' }), FIRST_PERIOD_ERRORS.dueBeforeContract);
  });

  it('H: «Ждём оплату» не ГГГГ-ММ-ДД или несуществующий день — «Не понял дату «Ждём оплату»», а не 500', async () => {
    for (const bad of ['2026-12-20T00:00:00Z', '2026-02-30', '20.12.2026', '2026-12-45']) {
      await rejects(create({ firstDueDate: bad }).run(), FIRST_PERIOD_ERRORS.badDueDate);
    }
    expect(isStrictDay('2026-12-20')).toBe(true);
    expect(isStrictDay('2026-12-20T00:00:00Z')).toBe(false);
    expect(isStrictDay('2026-02-30')).toBe(false);
    // Пусто — очистить, не ошибка.
    await expect(create({ firstDueDate: '' }).run()).resolves.toMatchObject({ firstDueDate: null });
  });
});

// ─── K1, K3, K4, E, F: планы под правку карточки ─────────────────────────
describe('Первый неполный месяц — планы при правках и отменах', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-18T07:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('E: новый проект и план — одной транзакцией под блокировкой fin-smm:<id>; ответ firstPeriodPlan = ok', async () => {
    const { service, projRepo, ppRepo, em, ds } = build();
    projRepo.save.mockImplementation(async (v: any) => ({ ...v, id: 'A' }));
    const res: any = await service.createProject({
      name: 'ЛИБОСА АЛМОСИ', direction: 'smm', tariff: 8_300, contractDate: '2026-12-14', firstDueDate: '2026-12-20', firstPeriodAmount: 4_150,
    }, owner);
    expect(ds.transaction).toHaveBeenCalledTimes(1);
    expect(em.query).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), ['fin-smm:A']);
    expect(res.firstPeriodPlan).toBe('ok');
    expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({ ym: '2026-12', amount: 4_150, dueDate: '2026-12-20' })]);
  });

  it('E: повторное сохранение тех же полей — второго плана нет, план не перезаписан', async () => {
    const { service, projRepo, ppRepo } = build();
    const dec = { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: '4150.00', dueDate: '2026-12-20', auto: false };
    projRepo.findOne.mockResolvedValue(project());
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([dec]);
    const res: any = await service.updateProject('A', { firstDueDate: '2026-12-20', firstPeriodAmount: 4_150 });
    expect(res.firstPeriodPlan).toBe('ok');
    expect(ppRepo.save).not.toHaveBeenCalled();
  });

  it('F: в декабре две ожидаемые оплаты — план не трогаем, ответ skipped (сайт покажет тост)', async () => {
    const { service, projRepo, ppRepo } = build();
    const plans = [
      { id: 'a', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: 4_000, dueDate: '2026-12-20', auto: false },
      { id: 'b', projectId: 'A', ym: '2026-12', partNo: 2, status: 'expected', amount: 4_300, dueDate: '2026-12-28', auto: false },
    ];
    projRepo.findOne.mockResolvedValue(oldProject());
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue(plans);
    const res: any = await service.updateProject('A', { firstPeriodAmount: 4_150 });
    expect(res.firstPeriodPlan).toBe('skipped');
    expect(ppRepo.save).not.toHaveBeenCalled();
  });

  it('K1: договор перенесли с 14.12 на 10.01 — открытый план декабря переезжает в январь (4 150 к 10.01), второго нет', async () => {
    const { service, projRepo, ppRepo } = build();
    const dec = { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: 4_150, dueDate: '2026-12-14', auto: false };
    projRepo.findOne.mockResolvedValue(project({ firstDueDate: null }));
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([dec]);
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
    const res: any = await service.updateProject('A', { contractDate: '2027-01-10' });
    expect(res.firstPeriodPlan).toBe('ok');
    expect(dec).toMatchObject({ ym: '2027-01', amount: 4_150, dueDate: '2027-01-10' });
    expect(savedPlans(ppRepo)).toEqual([dec]);
    expect(follow).toHaveBeenCalledWith('A');
  });

  it('K1: в новом месяце уже есть план — прежний не дублируем и не молчим: skipped', async () => {
    const { service, projRepo, ppRepo } = build();
    const dec = { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: 4_150, dueDate: '2026-12-14', auto: false };
    const jan = { id: 'jan', projectId: 'A', ym: '2027-01', partNo: 1, status: 'expected', amount: 8_300, dueDate: '2027-01-10', auto: false };
    projRepo.findOne.mockResolvedValue(project({ firstDueDate: null }));
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([dec, jan]);
    jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
    const res: any = await service.updateProject('A', { contractDate: '2027-01-10' });
    expect(res.firstPeriodPlan).toBe('skipped');
    expect(dec.ym).toBe('2026-12');
    expect(ppRepo.save).not.toHaveBeenCalled();
  });

  it('K1: прежний первый месяц уже оплачен — планы не трогаем, покрытие пересчитывает сверка', async () => {
    const { service, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(project({ firstDueDate: null }));
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([
      { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'received', amount: 4_150, receivedTxId: 'tx1', auto: false },
    ]);
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
    const res: any = await service.updateProject('A', { contractDate: '2027-01-10' });
    expect(res.firstPeriodPlan).toBe('received');
    expect(ppRepo.save).not.toHaveBeenCalled();
    expect(follow).toHaveBeenCalledWith('A');
  });

  it('K3: клиенту, который платил от даты оплаты, задали день 10 — срок открытого авто-плана января на 10-е, декабрь не создаём', async () => {
    const { service, txRepo, projRepo, ppRepo, em } = build();
    // Ноябрь оплачен 3 декабря (опоздание) — по прежнему правилу следующий план январский.
    const p = oldProject({ contractDate: '2026-06-14', cycleAnchor: '2026-12-03', payDay: 10 });
    const jan = { id: 'jan', projectId: 'A', ym: '2027-01', partNo: 1, status: 'expected', amount: 8_300, dueDate: '2027-01-03', auto: true };
    projRepo.findOne.mockResolvedValue(p);
    ppRepo.find.mockResolvedValue([
      { id: 'nov', projectId: 'A', ym: '2026-11', partNo: 1, status: 'received', amount: 8_300, receivedTxId: 'tx-nov', auto: true },
      jan,
    ]);
    txRepo.findOne.mockResolvedValue({ id: 'tx-nov', date: '2026-12-03', status: FinanceTxStatus.COMPLETED });
    const created = await (service as any).smmFollowUpsIn(em, 'A', {});
    expect(created).toBeNull();
    expect(savedPlans(ppRepo)).toEqual([jan]);
    expect(jan.dueDate).toBe('2027-01-10');
  });

  it('K3: ручной план и удалённый вручную не трогаем; оплаченные не двигаем', async () => {
    {
      const { service, txRepo, projRepo, ppRepo, em } = build();
      const jan = { id: 'jan', projectId: 'A', ym: '2027-01', partNo: 1, status: 'expected', amount: 8_300, dueDate: '2027-01-03', auto: false };
      projRepo.findOne.mockResolvedValue(oldProject({ contractDate: '2026-06-14', cycleAnchor: '2026-12-03', payDay: 10 }));
      ppRepo.find.mockResolvedValue([
        { id: 'nov', projectId: 'A', ym: '2026-11', partNo: 1, status: 'received', amount: 8_300, receivedTxId: 'tx-nov', auto: true },
        jan,
      ]);
      txRepo.findOne.mockResolvedValue({ id: 'tx-nov', date: '2026-12-03', status: FinanceTxStatus.COMPLETED });
      await (service as any).smmFollowUpsIn(em, 'A', {});
      expect(ppRepo.save).not.toHaveBeenCalled();
      expect(jan.dueDate).toBe('2027-01-03');
    }
    {
      const { service, txRepo, projRepo, ppRepo, em } = build();
      projRepo.findOne.mockResolvedValue(oldProject({ contractDate: '2026-06-14', cycleAnchor: '2026-12-03', payDay: 10 }));
      ppRepo.find.mockResolvedValue([
        { id: 'nov', projectId: 'A', ym: '2026-11', partNo: 1, status: 'received', amount: 8_300, receivedTxId: 'tx-nov', auto: true },
      ]);
      txRepo.findOne.mockResolvedValue({ id: 'tx-nov', date: '2026-12-03', status: FinanceTxStatus.COMPLETED });
      // Январский план удалили вручную — декабрь (раньше него) тоже не создаём.
      await (service as any).smmFollowUpsIn(em, 'A', { dismissed: [{ ym: '2027-01', kind: 'next' }] });
      expect(ppRepo.save).not.toHaveBeenCalled();
    }
  });

  it('K3: смена дня оплаты в карточке зовёт сверку; сама карточка планы не создаёт', async () => {
    const { service, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(oldProject({ contractDate: '2026-06-14', cycleAnchor: '2026-12-03' }));
    projRepo.save.mockImplementation(async (v: any) => v);
    ppRepo.find.mockResolvedValue([]);
    const follow = jest.spyOn(service as any, 'ensureSmmFollowUps').mockResolvedValue(undefined);
    await service.updateProject('A', { payDay: 10 });
    expect(follow).toHaveBeenCalledWith('A');
    expect(ppRepo.save).not.toHaveBeenCalled();
  });

  it('K4: отменили оплату за декабрь — декабрь снова ждёт 4 150 к 20-му, январский авто-план-сирота удалён', async () => {
    const { service, projRepo, ppRepo } = build();
    projRepo.findOne.mockResolvedValue(project());
    ppRepo.find.mockResolvedValue([
      { id: 'jan', projectId: 'A', ym: '2027-01', partNo: 1, status: 'expected', amount: 8_300, dueDate: '2027-01-01', auto: true },
    ]);
    await (service as any).resyncSmmAfterUndo('A');
    expect(ppRepo.delete).toHaveBeenCalledWith(['jan']);
    expect(savedPlans(ppRepo)).toEqual([expect.objectContaining({
      projectId: 'A', ym: '2026-12', partNo: 1, amount: 4_150, dueDate: '2026-12-20', status: 'expected', auto: false,
    })]);
  });

  it('K4: план декабря вернулся «в ждём» (↩) — второй не создаём; удалённый вручную — не возвращаем; старый проект — как раньше', async () => {
    {
      const { service, projRepo, ppRepo } = build();
      projRepo.findOne.mockResolvedValue(project());
      ppRepo.find.mockResolvedValue([
        { id: 'dec', projectId: 'A', ym: '2026-12', partNo: 1, status: 'expected', amount: '4150.00', dueDate: '2026-12-20', auto: false },
      ]);
      await (service as any).resyncSmmAfterUndo('A');
      expect(ppRepo.save).not.toHaveBeenCalled();
    }
    {
      const { service, projRepo, ppRepo, ds } = build();
      projRepo.findOne.mockResolvedValue(project());
      ppRepo.find.mockResolvedValue([]);
      ds.query.mockResolvedValue([{ s: { dismissed: [{ ym: '2026-12', kind: 'next' }] } }]);
      await (service as any).resyncSmmAfterUndo('A');
      expect(ppRepo.save).not.toHaveBeenCalled();
    }
    {
      const { service, projRepo, ppRepo, ds } = build();
      projRepo.findOne.mockResolvedValue(oldProject());
      ppRepo.find.mockResolvedValue([]);
      await (service as any).resyncSmmAfterUndo('A');
      expect(ppRepo.save).not.toHaveBeenCalled();
      expect(ds.transaction).not.toHaveBeenCalled();
    }
  });
});

// ─── В1: оплата вперёд не из неполного первого месяца ─────────────────────
describe('Оплата вперёд и первый неполный месяц', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-18T07:00:00Z')));
  afterEach(() => jest.useRealTimers());
  const PREPAY_ERR = 'Предоплату можно внести с первого полного месяца';

  it('с декабря или захватывая декабрь — отказ; с января — эта проверка не мешает', async () => {
    for (const startYm of ['2026-12', '2026-11']) {
      const { service, projRepo, ppRepo } = build();
      projRepo.findOne.mockResolvedValue(project());
      const err = await service.prepaySmm({ projectId: 'A', accountId: 'acc', startYm, months: 3, amount: 20_750 }).then(() => null, (e) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect(err.message).toBe(PREPAY_ERR);
      expect(ppRepo.save).not.toHaveBeenCalled();
    }
    const { service, projRepo } = build();
    projRepo.findOne.mockResolvedValue(project());
    const err = await service.prepaySmm({ projectId: 'A', accountId: 'acc', startYm: '2027-01', months: 3, amount: 24_900 }).then(() => null, (e) => e);
    expect(String(err?.message ?? '')).not.toBe(PREPAY_ERR);
    // Старый проект — без этого ограничения.
    const old = build();
    old.projRepo.findOne.mockResolvedValue(oldProject());
    const err2 = await old.service.prepaySmm({ projectId: 'A', accountId: 'acc', startYm: '2026-12', months: 3, amount: 24_900 }).then(() => null, (e) => e);
    expect(String(err2?.message ?? '')).not.toBe(PREPAY_ERR);
  });
});

// ─── G: сбой сверки цикла — в журнал ошибок CRM ──────────────────────────
describe('Сбой сверки цикла SMM виден основателю', () => {
  it('ошибка в ensureSmmFollowUps пишется в журнал ошибок CRM, а не только в лог', async () => {
    const { service, ds, crmErrors } = build();
    ds.transaction.mockRejectedValue(new Error('deadlock detected'));
    await expect((service as any).ensureSmmFollowUps('A')).resolves.toBeUndefined();
    expect(crmErrors.record).toHaveBeenCalledWith(expect.objectContaining({
      source: 'server', kind: 'SmmFollowUpError', path: 'finance/smm-follow-up/A',
      message: expect.stringContaining('deadlock detected'),
    }));
  });

  it('журнал сам упал — сверка всё равно не бросает', async () => {
    const { service, ds, crmErrors } = build();
    ds.transaction.mockRejectedValue(new Error('deadlock detected'));
    crmErrors.record.mockRejectedValue(new Error('db down'));
    await expect((service as any).ensureSmmFollowUps('A')).resolves.toBeUndefined();
  });
});
