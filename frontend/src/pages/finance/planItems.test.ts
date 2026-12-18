import { describe, expect, it } from 'vitest';
import { buildLateOther, buildMonthItems, type PlanSources } from './planItems';

// Сегодня — 14 ноября 2026, календарь — ноябрь.
const TODAY = '2026-11-14';
const base = (over: Partial<PlanSources> = {}): PlanSources => ({
  calYm: '2026-11', today: TODAY,
  planned: [], projects: [], debts: [], subscriptions: [], salary: null, txItems: [], installments: [],
  ...over,
});
const smm = (over: any = {}) => ({
  id: 'p-smm', name: 'Chrono', direction: 'smm', tariff: 5000, contractDate: '2026-06-05',
  status: 'active', archived: false, retentionMonths: null, ...over,
});
const dev = (over: any = {}) => ({
  id: 'p-dev', name: 'Сайт', direction: 'development', tariff: 30000, contractDate: '2026-10-01',
  status: 'active', archived: false, ...over,
});
const byId = (items: any[], id: string) => items.find((x) => x.id === id);
const ids = (items: any[]) => items.map((x) => x.id).sort();
const total = (items: any[], type: string) => items.filter((x) => x.type === type).reduce((s, x) => s + Number(x.amount), 0);

describe('Планирование: плановые оплаты', () => {
  it('ожидаемая оплата — в срок, полученная — в день прихода денег, без повтора операции', () => {
    const items = buildMonthItems(base({
      projects: [dev()],
      planned: [
        { id: 'a', projectId: 'p-dev', ym: '2026-11', dueDate: '2026-11-20', status: 'expected', amount: 10000 },
        { id: 'b', projectId: 'p-dev', ym: '2026-11', dueDate: '2026-11-03', status: 'received', amount: 5000, receivedTxId: 't1' },
      ],
      txItems: [{ id: 't1', type: 'income', projectId: 'p-dev', date: '2026-11-07', amount: 5000, status: 'completed' }],
    }));
    expect(byId(items, 'pp-a')).toMatchObject({ date: '2026-11-20', done: false, type: 'income' });
    expect(byId(items, 'pp-b')).toMatchObject({ date: '2026-11-07', done: true });
    expect(byId(items, 'tx-t1')).toBeUndefined();
  });

  it('оплата за декабрь, пришедшая в ноябре, считается один раз — в ноябре', () => {
    const plan = { id: 'dec', projectId: 'p-dev', ym: '2026-12', dueDate: '2026-12-10', status: 'received', amount: 7000, receivedTxId: 't-early' };
    const tx = { id: 't-early', type: 'income', projectId: 'p-dev', date: '2026-11-28', amount: 7000, status: 'completed' };
    const nov = buildMonthItems(base({ projects: [dev()], planned: [plan], txItems: [tx] }));
    const dec = buildMonthItems(base({ calYm: '2026-12', projects: [dev()], planned: [plan], txItems: [] }));
    expect(byId(nov, 'tx-t-early')).toMatchObject({ amount: 7000, done: false });
    expect(total(nov, 'income')).toBe(7000);
    expect(byId(dec, 'pp-dec')).toBeUndefined();
    expect(total(dec, 'income')).toBe(0);
  });

  it('оплата за октябрь, пришедшая в ноябре, не задваивает октябрь', () => {
    const plan = { id: 'oct', projectId: 'p-dev', ym: '2026-10', status: 'received', amount: 3000, receivedTxId: 't-late' };
    const tx = { id: 't-late', type: 'income', projectId: 'p-dev', date: '2026-11-03', amount: 3000, status: 'completed' };
    const oct = buildMonthItems(base({ calYm: '2026-10', projects: [dev()], planned: [plan], txItems: [] }));
    const nov = buildMonthItems(base({ projects: [dev()], planned: [plan], txItems: [tx] }));
    expect(oct).toHaveLength(0);
    expect(byId(nov, 'tx-t-late')).toMatchObject({ done: true, amount: 3000 });
  });

  it('полученное без операции («вне счёта») остаётся в своём месяце', () => {
    const items = buildMonthItems(base({
      projects: [dev()],
      planned: [{ id: 'off', projectId: 'p-dev', ym: '2026-11', status: 'received', amount: 2000, receivedTxId: null }],
    }));
    expect(byId(items, 'pp-off')).toMatchObject({ date: '2026-11-01', done: true });
  });

  it('у проекта на паузе ожидаемое скрыто, полученное остаётся; без срока — день договора', () => {
    const items = buildMonthItems(base({
      projects: [dev({ status: 'paused', contractDate: '2026-10-31' })],
      planned: [
        { id: 'e', projectId: 'p-dev', ym: '2026-11', status: 'expected', amount: 1000 },
        { id: 'r', projectId: 'p-dev', ym: '2026-11', status: 'received', amount: 1000, receivedTxId: null },
      ],
    }));
    expect(byId(items, 'pp-e')).toBeUndefined();
    // 31-е в ноябре — последний день месяца.
    expect(byId(items, 'pp-r')).toMatchObject({ date: '2026-11-30' });
  });

  it('транш долга — на день из настройки (по умолчанию 10-е), банк — «Рассрочка»', () => {
    const items = buildMonthItems(base({
      debts: [
        { id: 'd1', name: 'Мухаммад', kind: 'person', remaining: 5000 },
        { id: 'b1', name: 'Алиф кредит', kind: 'bank', dueDay: 25, counterparty: 'Алиф', remaining: 9000, monthlyPayment: 1500 },
      ],
      planned: [
        { id: 't', debtId: 'd1', ym: '2026-11', status: 'expected', amount: 1000 },
        { id: 'bk', debtId: 'b1', ym: '2026-11', status: 'expected', amount: 1500 },
      ],
    }));
    expect(byId(items, 'pp-t')).toMatchObject({ date: '2026-11-10', type: 'expense', comment: 'Мухаммад · транш' });
    expect(byId(items, 'pp-bk')).toMatchObject({ date: '2026-11-25', comment: 'Алиф кредит' });
  });

  it('долг «вернуть до»: в день срока — остаток вне траншей', () => {
    const items = buildMonthItems(base({
      debts: [{ id: 'd1', name: 'Мухаммад', kind: 'person', remaining: 5000, dueDate: '2026-11-30' }],
      planned: [{ id: 't', debtId: 'd1', ym: '2026-12', status: 'expected', amount: 2000 }],
    }));
    expect(byId(items, 'due-d1')).toMatchObject({ date: '2026-11-30', amount: 3000 });
  });

  // 11.12.2026: «Уйдёт» сходится с «Расходом» — платёж банку за декабрь,
  // отданный 28 ноября, раньше не попадал в «Уйдёт» ни в ноябре, ни в декабре.
  it('платёж банку или долгу, отданный в другом месяце, считается один раз — в месяце операции', () => {
    const debts = [{ id: 'b1', name: 'Алиф кредит', kind: 'bank', dueDay: 10, remaining: 9000 }];
    const plan = { id: 'bk-dec', debtId: 'b1', ym: '2026-12', dueDate: '2026-12-10', status: 'received', amount: 1500, receivedTxId: 't-bank' };
    const tx = { id: 't-bank', type: 'expense', debtId: 'b1', date: '2026-11-28', amount: 1500, status: 'completed', comment: 'Алиф кредит' };
    const nov = buildMonthItems(base({ debts, planned: [plan], txItems: [tx] }));
    const dec = buildMonthItems(base({ calYm: '2026-12', debts, planned: [plan], txItems: [] }));
    expect(byId(nov, 'tx-t-bank')).toMatchObject({ amount: 1500, type: 'expense' });
    expect(total(nov, 'expense')).toBe(1500);
    expect(total(dec, 'expense')).toBe(0);
  });

  it('платёж по долгу в месяце плана — одной строкой транша; приход с долгом — не расход', () => {
    const debts = [{ id: 'd1', name: 'Мухаммад', kind: 'person', remaining: 5000 }];
    const items = buildMonthItems(base({
      debts,
      planned: [{ id: 'paid', debtId: 'd1', ym: '2026-11', dueDate: '2026-11-05', status: 'received', amount: 1000, receivedTxId: 't-d' }],
      txItems: [
        { id: 't-d', type: 'expense', debtId: 'd1', date: '2026-11-05', amount: 1000, status: 'completed' },
        { id: 't-in', type: 'income', debtId: 'd1', date: '2026-11-02', amount: 8000, status: 'completed' },
      ],
    }));
    expect(ids(items)).toEqual(['pp-paid']);
    expect(total(items, 'expense')).toBe(1000);
  });
});

describe('Планирование: аренда и подписки', () => {
  const rent = { id: 's1', name: 'Аренда офиса', kind: 'rent', amount: 6000, active: true, dueDay: 5 };

  it('не оплачена — на день оплаты, оплачена отметкой — на дату отметки', () => {
    expect(byId(buildMonthItems(base({ subscriptions: [rent] })), 'sub-s1'))
      .toMatchObject({ date: '2026-11-05', amount: 6000, done: false });
    const marked = { ...rent, paidMarks: [{ ym: '2026-11', date: '2026-11-04' }] };
    expect(byId(buildMonthItems(base({ subscriptions: [marked] })), 'sub-s1'))
      .toMatchObject({ date: '2026-11-04', done: true });
  });

  it('оплачена операциями полностью — на день оплаты, сделано', () => {
    const items = buildMonthItems(base({
      subscriptions: [rent],
      txItems: [{ id: 'x', type: 'expense', subscriptionId: 's1', date: '2026-11-06', amount: 6000, status: 'completed' }],
    }));
    expect(byId(items, 'sub-s1')).toMatchObject({ date: '2026-11-06', amount: 6000, done: true });
    expect(byId(items, 'tx-x')).toBeUndefined();
  });

  it('оплачена частично — оплаченное «ушло», в срок — только остаток', () => {
    const items = buildMonthItems(base({
      subscriptions: [rent],
      txItems: [
        { id: 'x', type: 'expense', subscriptionId: 's1', date: '2026-11-03', amount: 2000, status: 'completed' },
        { id: 'y', type: 'expense', subscriptionId: 's1', date: '2026-11-04', amount: 500, status: 'cancelled' },
      ],
    }));
    expect(byId(items, 'subpaid-s1')).toMatchObject({ date: '2026-11-03', amount: 2000, done: true });
    expect(byId(items, 'sub-s1')).toMatchObject({ date: '2026-11-05', amount: 4000, done: false });
    expect(total(items, 'expense')).toBe(6000);
  });

  // QA 17.12.2026: дата оплаты — самая поздняя из операций, а не последней
  // в списке (порядок задаёт сервер, обычно «свежие сверху»).
  it('оплачена несколькими операциями — на дату самой поздней, в любом порядке', () => {
    const full = buildMonthItems(base({
      subscriptions: [rent],
      txItems: [
        { id: 'late', type: 'expense', subscriptionId: 's1', date: '2026-11-08', amount: 3000, status: 'completed' },
        { id: 'early', type: 'expense', subscriptionId: 's1', date: '2026-11-03', amount: 3000, status: 'completed' },
      ],
    }));
    expect(byId(full, 'sub-s1')).toMatchObject({ date: '2026-11-08', done: true });

    const partial = buildMonthItems(base({
      subscriptions: [rent],
      txItems: [
        { id: 'b', type: 'expense', subscriptionId: 's1', date: '2026-11-04', amount: 1000, status: 'completed' },
        { id: 'a', type: 'expense', subscriptionId: 's1', date: '2026-11-02', amount: 1000, status: 'completed' },
      ],
    }));
    expect(byId(partial, 'subpaid-s1')).toMatchObject({ date: '2026-11-04', amount: 2000, done: true });
  });

  it('до начала и после окончания не показывается; без дня — день начала', () => {
    const sub = { id: 's2', name: 'Сервер', kind: 'subscription', amount: 300, active: true, dueDate: '2026-11-17', endDate: '2027-01-31' };
    expect(buildMonthItems(base({ calYm: '2026-10', subscriptions: [sub] }))).toHaveLength(0);
    expect(byId(buildMonthItems(base({ subscriptions: [sub] })), 'sub-s2')).toMatchObject({ date: '2026-11-17' });
    expect(buildMonthItems(base({ calYm: '2027-02', subscriptions: [sub] }))).toHaveLength(0);
    expect(buildMonthItems(base({ subscriptions: [{ ...sub, active: false }] }))).toHaveLength(0);
  });
});

describe('Планирование: зарплата', () => {
  const salary = { cards: { toPay: 12000, fund: 30000, paid: 18000 }, rows: [{}, {}, {}] };

  it('выплаты — на свои дни одной строкой, остаток за прошлый месяц — сегодня, если 10-е прошло', () => {
    const items = buildMonthItems(base({
      salary,
      txItems: [
        { id: 'a', type: 'expense', employeeId: 'e1', employeeName: 'Бехруз', date: '2026-11-10', amount: 8000, status: 'completed' },
        { id: 'b', type: 'expense', employeeId: 'e2', employeeName: 'Фарзона', date: '2026-11-10', amount: 10000, status: 'completed' },
        { id: 'c', type: 'expense', employeeId: 'e3', date: '2026-11-11', amount: 999, status: 'cancelled' },
      ],
    }));
    // Подпись короткая (11.12.2026): кому и сколько — в карточке операции.
    expect(byId(items, 'salpaid-2026-11-10')).toMatchObject({ amount: 18000, done: true, salaryYm: '2026-10', comment: 'Зарплаты' });
    expect(byId(items, 'salpaid-2026-11-11')).toBeUndefined();
    expect(byId(items, 'salary-2026-11')).toMatchObject({ date: TODAY, amount: 12000, done: false });
  });

  it('в будущем месяце остаток — на 10-е; выплаченный месяц без остатка', () => {
    expect(byId(buildMonthItems(base({ calYm: '2026-12', salary })), 'salary-2026-12')).toMatchObject({ date: '2026-12-10' });
    expect(buildMonthItems(base({ salary: { cards: { toPay: 0 } } }))).toHaveLength(0);
  });
});

describe('Планирование: прочие операции', () => {
  it('разовые — прошедшие сделаны, будущие ждём; отменённые и привязанные не показываются', () => {
    const items = buildMonthItems(base({
      projects: [dev({ status: 'paused' })],
      txItems: [
        { id: 'p', type: 'expense', date: '2026-11-02', amount: 900, status: 'completed', comment: 'Реклама' },
        { id: 'f', type: 'expense', date: '2026-11-25', amount: 1200, status: 'completed', comment: 'Налоги' },
        { id: 'c', type: 'expense', date: '2026-11-03', amount: 500, status: 'cancelled' },
        { id: 'tr', type: 'transfer', date: '2026-11-03', amount: 500, status: 'completed' },
        { id: 'pi', type: 'income', projectId: 'p-dev', date: '2026-11-20', amount: 4000, status: 'completed' },
        { id: 'pp', type: 'income', projectId: 'p-dev', date: '2026-11-02', amount: 4000, status: 'completed' },
      ],
    }));
    expect(ids(items)).toEqual(['tx-f', 'tx-p', 'tx-pp']);
    expect(byId(items, 'tx-p').done).toBe(true);
    expect(byId(items, 'tx-f').done).toBe(false);
  });

  it('несколько мелких расходов за день — одной строкой «Прочее»', () => {
    const items = buildMonthItems(base({
      txItems: [
        { id: 'a', type: 'expense', date: '2026-11-02', amount: 20, status: 'completed', comment: 'Такси' },
        { id: 'b', type: 'expense', date: '2026-11-02', amount: 150, status: 'completed', comment: 'Вода' },
        { id: 'c', type: 'expense', date: '2026-11-02', amount: 900, status: 'completed', comment: 'Реклама' },
      ],
    }));
    expect(ids(items)).toEqual(['misc-2026-11-02', 'tx-c']);
    expect(byId(items, 'misc-2026-11-02')).toMatchObject({ amount: 170, done: true });
    // id операций — чтобы каждую открыть из карточки (11.12.2026).
    expect([...byId(items, 'misc-2026-11-02').txIds].sort()).toEqual(['a', 'b']);
  });
});

describe('Планирование: прогноз SMM и обслуживания', () => {
  it('без плана и оплаты — тариф на день договора; оплата или план месяц закрывают', () => {
    const only = buildMonthItems(base({ projects: [smm()] }));
    expect(byId(only, 'fc-p-smm-2026-11')).toMatchObject({ date: '2026-11-05', amount: 5000, done: false, direction: 'smm' });

    const paid = buildMonthItems(base({
      projects: [smm()],
      txItems: [{ id: 'x', type: 'income', projectId: 'p-smm', date: '2026-11-06', amount: 5000, status: 'completed' }],
    }));
    expect(byId(paid, 'fc-p-smm-2026-11')).toBeUndefined();

    const planned = buildMonthItems(base({
      projects: [smm()],
      planned: [{ id: 'pl', projectId: 'p-smm', ym: '2026-11', dueDate: '2026-11-08', status: 'expected', amount: 2500 }],
    }));
    expect(byId(planned, 'fc-p-smm-2026-11')).toBeUndefined();
    expect(byId(planned, 'pp-pl')).toBeTruthy();
  });

  it('удалённая (отменённая) оплата месяц не закрывает', () => {
    const items = buildMonthItems(base({
      projects: [smm()],
      txItems: [{ id: 'x', type: 'income', projectId: 'p-smm', date: '2026-11-06', amount: 5000, status: 'cancelled' }],
    }));
    expect(byId(items, 'fc-p-smm-2026-11')).toMatchObject({ amount: 5000 });
  });

  it('не прогнозирует прошлые месяцы, до начала договора, за сроком удержания и на паузе', () => {
    expect(buildMonthItems(base({ calYm: '2026-10', projects: [smm()] }))).toHaveLength(0);
    expect(buildMonthItems(base({ projects: [smm({ contractDate: '2026-12-01' })] }))).toHaveLength(0);
    expect(buildMonthItems(base({ calYm: '2027-02', projects: [smm({ retentionMonths: 2 })] }))).toHaveLength(0);
    expect(buildMonthItems(base({ calYm: '2027-01', projects: [smm({ retentionMonths: 2 })] }))).toHaveLength(1);
    expect(buildMonthItems(base({ projects: [smm({ status: 'paused' })] }))).toHaveLength(0);
    expect(buildMonthItems(base({ projects: [dev()] }))).toHaveLength(0);
  });
});

describe('Планирование: рассрочки сотрудников', () => {
  it('«платит отдельно» — ожидаемый приход (просроченный — сегодня), «из зарплаты» — пометка', () => {
    const items = buildMonthItems(base({
      installments: [
        { key: 'i1:2026-11', installmentId: 'i1', ym: '2026-11', date: '2026-11-03', amount: 1000, outstanding: 600, status: 'overdue', method: 'separate', employeeName: 'Бехруз', name: 'Телефон', remaining: 3000 },
        { key: 'i2:2026-11', installmentId: 'i2', ym: '2026-11', date: '2026-11-10', amount: 500, outstanding: 500, status: 'planned', method: 'salary', employeeName: 'Фарзона', name: 'Ноутбук', remaining: 2000 },
      ],
    }));
    // Просрочено — флагом для янтарной точки, без слова в подписи (11.12.2026).
    expect(byId(items, 'inst-i1:2026-11')).toMatchObject({
      date: TODAY, amount: 600, type: 'income', done: false, overdue: true, comment: 'Рассрочка · Бехруз',
    });
    expect(byId(items, 'inst-i2:2026-11')).toMatchObject({ type: 'note', amount: 500, overdue: false, comment: 'Рассрочка · Фарзона' });
    expect(total(items, 'income')).toBe(600);
  });
});

describe('Планирование: «Просрочено» других месяцев', () => {
  it('не полученные оплаты и не отданные транши прошлых месяцев', () => {
    const late = buildLateOther({
      calYm: '2026-11', today: TODAY,
      projects: [dev()], debts: [{ id: 'd1', name: 'Мухаммад', kind: 'person' }],
      planned: [
        { id: 'a', projectId: 'p-dev', ym: '2026-10', dueDate: '2026-10-15', status: 'expected', amount: 3000 },
        { id: 'b', debtId: 'd1', ym: '2026-10', status: 'expected', amount: 1000 },
        { id: 'c', projectId: 'p-dev', ym: '2026-10', status: 'received', amount: 3000 },
        { id: 'n', projectId: 'p-dev', ym: '2026-11', dueDate: '2026-11-02', status: 'expected', amount: 3000 },
        { id: 'f', projectId: 'p-dev', ym: '2026-12', dueDate: '2026-12-02', status: 'expected', amount: 3000 },
      ],
      smmRows: [],
    });
    expect(ids(late)).toEqual(['pp-a', 'pp-b']);
    expect(late.find((x) => x.id === 'pp-b')).toMatchObject({ date: '2026-10-10', type: 'expense' });
  });

  it('долг «вернуть до» с прошедшим сроком прошлого месяца — в «Просрочено», остаток вне траншей', () => {
    const late = buildLateOther({
      calYm: '2026-11', today: TODAY, projects: [], smmRows: [],
      debts: [
        { id: 'd1', name: 'Мухаммад', kind: 'person', remaining: 5000, dueDate: '2026-10-31' },
        { id: 'd2', name: 'Закрыт', kind: 'person', remaining: 0, dueDate: '2026-10-31' },
        { id: 'd3', name: 'Ещё не срок', kind: 'person', remaining: 900, dueDate: '2026-12-20' },
        { id: 'b1', name: 'Банк', kind: 'bank', remaining: 9000, dueDate: '2026-10-01' },
      ],
      planned: [{ id: 't', debtId: 'd1', ym: '2026-12', dueDate: '2026-12-05', status: 'expected', amount: 2000 }],
    });
    expect(ids(late)).toEqual(['due-d1']);
    expect(late[0]).toMatchObject({ date: '2026-10-31', amount: 3000, type: 'expense' });
  });

  it('SMM: просрочка по дню договора — да, по сохранённому плану — не второй раз', () => {
    const late = buildLateOther({
      calYm: '2026-11', today: TODAY,
      projects: [smm()], debts: [],
      planned: [{ id: 'oct', projectId: 'p-smm', ym: '2026-10', dueDate: '2026-10-05', status: 'expected', amount: 5000 }],
      smmRows: [
        { project: { id: 'p-smm', name: 'Chrono' }, due: { date: '2026-10-05', state: 'late', planned: true }, overdue: 5000 },
        { project: { id: 'p-kb', name: 'Комерцбанк' }, due: { date: '2026-10-20', state: 'late', planned: false }, overdue: 8000 },
        { project: { id: 'p-x', name: 'В этом месяце' }, due: { date: '2026-11-02', state: 'late', planned: false }, overdue: 4000 },
      ],
    });
    expect(ids(late)).toEqual(['pp-oct', 'smmdue-p-kb-2026-10-20']);
    expect(late.reduce((s, x) => s + x.amount, 0)).toBe(13000);
  });
});

// Тот же случай проверяет сервер (smm-payments.logic.spec, «одно правило
// сроков»): «Панель», карточка проекта, «Календарь» и «Контроль» менеджера
// должны показать то же, что здесь.
describe('Планирование: договор 5-го, октябрь оплачен 20-го, плана на ноябрь нет', () => {
  const proj = smm({ contractDate: '2026-08-05', tariff: 4000 });
  const oct = { id: 'oct', projectId: 'p-smm', ym: '2026-10', dueDate: '2026-10-05', status: 'received', amount: 4000, receivedTxId: 't-oct' };
  const tx = { id: 't-oct', type: 'income', projectId: 'p-smm', date: '2026-10-20', amount: 4000, status: 'completed' };

  it('ноябрь: прогноз на день договора, 5-е — уже просрочено; другого долга нет', () => {
    const items = buildMonthItems(base({ projects: [proj], planned: [oct] }));
    expect(items.map((x) => [x.date, x.amount, x.done])).toEqual([['2026-11-05', 4000, false]]);
    // строка SMM: срок по дню оплаты — 20 ноября, ещё не наступил
    const late = buildLateOther({
      calYm: '2026-11', today: TODAY, planned: [oct], projects: [proj], debts: [],
      smmRows: [{ project: { id: 'p-smm', name: 'Chrono' }, due: { date: '2026-11-20', state: 'wait', planned: false }, overdue: 0 }],
    });
    expect(late).toEqual([]);
  });

  it('октябрь: получено в день прихода денег, 20-го', () => {
    const items = buildMonthItems(base({ calYm: '2026-10', projects: [proj], planned: [oct], txItems: [tx] }));
    expect(items.map((x) => [x.id, x.date, x.done])).toEqual([['pp-oct', '2026-10-20', true]]);
  });
});

describe('Планирование: обслуживание оплачивают за каждый месяц отдельно (11.12.2026)', () => {
  const site = { id: 'p-site', name: 'Сайт', direction: 'maintenance', tariff: 500, contractDate: '2026-06-20', status: 'active', archived: false, retentionMonths: null };
  const DEC = { calYm: '2026-12', today: '2026-12-11' };

  it('оплата ноября, пришедшая 3 декабря, декабрь не закрывает — прогноз декабря остаётся', () => {
    const items = buildMonthItems(base({
      ...DEC, projects: [site],
      planned: [{ id: 'nov', projectId: 'p-site', ym: '2026-11', status: 'received', amount: 500, receivedTxId: 't-nov' }],
      txItems: [{ id: 't-nov', type: 'income', projectId: 'p-site', date: '2026-12-03', amount: 500, status: 'completed' }],
    }));
    expect(byId(items, 'tx-t-nov')).toMatchObject({ amount: 500, done: true });
    expect(byId(items, 'fc-p-site-2026-12')).toMatchObject({ date: '2026-12-20', amount: 500, done: false });
    expect(total(items, 'income')).toBe(1000);
  });

  it('оплата из «Транзакций» без плана закрывает свой месяц', () => {
    const items = buildMonthItems(base({
      ...DEC, projects: [site],
      txItems: [{ id: 't-dec', type: 'income', projectId: 'p-site', date: '2026-12-05', amount: 500, status: 'completed' }],
    }));
    expect(byId(items, 'fc-p-site-2026-12')).toBeUndefined();
    expect(total(items, 'income')).toBe(500);
  });

  it('у SMM поздняя оплата закрывает месяц прихода, как и раньше', () => {
    const items = buildMonthItems(base({
      ...DEC, projects: [smm()],
      planned: [{ id: 'nov', projectId: 'p-smm', ym: '2026-11', dueDate: '2026-11-05', status: 'received', amount: 5000, receivedTxId: 't-nov' }],
      txItems: [{ id: 't-nov', type: 'income', projectId: 'p-smm', date: '2026-12-03', amount: 5000, status: 'completed' }],
    }));
    expect(byId(items, 'fc-p-smm-2026-12')).toBeUndefined();
  });
});

describe('Планирование: оплата SMM вперёд (17.12.2026)', () => {
  // Клиент 10 ноября заплатил за ноябрь–январь 13 500 со скидкой 10%: одна
  // операция, у каждого месяца — доля 4 500 и скидка 500.
  const share = (id: string, ym: string, dueDate: string | null) => ({
    id, projectId: 'p-smm', ym, dueDate, status: 'received', amount: 4500, discount: 500, prepay: true, receivedTxId: 't-pre',
  });
  const planned = [share('nov', '2026-11', '2026-11-05'), share('dec', '2026-12', null), share('jan', '2027-01', null)];
  const tx = { id: 't-pre', type: 'income', projectId: 'p-smm', date: '2026-11-10', amount: 13500, status: 'completed', comment: 'Оплата вперёд нояб.–янв.' };

  it('в месяце оплаты — вся операция, а не доля месяца', () => {
    const nov = buildMonthItems(base({ projects: [smm({ tariff: 5000 })], planned, txItems: [tx] }));
    expect(byId(nov, 'tx-t-pre')).toMatchObject({ amount: 13500, date: '2026-11-10', done: true });
    expect(byId(nov, 'pp-nov')).toBeUndefined();
    expect(total(nov, 'income')).toBe(13500);
  });

  it('оплаченные вперёд месяцы — без прихода и без прогноза по тарифу', () => {
    for (const calYm of ['2026-12', '2027-01']) {
      const items = buildMonthItems(base({ calYm, projects: [smm({ tariff: 5000 })], planned, txItems: [] }));
      expect(total(items, 'income')).toBe(0);
    }
  });
});

describe('Планирование: SMM — первый неполный месяц и день оплаты (18.12.2026)', () => {
  // Almusi: договор 14 декабря, тариф 8 300 с.; за 14–31 декабря — 4 150,
  // первую оплату ждём 20 декабря, дальше — 1-го числа каждого месяца.
  const TODAY_DEC = '2026-12-18';
  const almusi = (over: any = {}) => smm({
    id: 'p-alm', name: 'РЕСТОРАН АЛМОСИ', tariff: 8300, contractDate: '2026-12-14',
    firstPeriodAmount: 4150, firstDueDate: '2026-12-20', payDay: 1, ...over,
  });
  const month = (calYm: string, over: Partial<PlanSources> = {}) =>
    buildMonthItems(base({ calYm, today: TODAY_DEC, projects: [almusi()], ...over }));

  it('прогноз декабря — 4 150 на 20-е, января — 8 300 на 1-е', () => {
    expect(byId(month('2026-12'), 'fc-p-alm-2026-12')).toMatchObject({ date: '2026-12-20', amount: 4150, done: false, direction: 'smm' });
    expect(byId(month('2027-01'), 'fc-p-alm-2027-01')).toMatchObject({ date: '2027-01-01', amount: 8300 });
    expect(byId(month('2027-02'), 'fc-p-alm-2027-02')).toMatchObject({ date: '2027-02-01', amount: 8300 });
    expect(total(month('2026-12'), 'income')).toBe(4150);
  });

  it('план первого месяца его закрывает, январь остаётся прогнозом', () => {
    const planned = [{ id: 'pl', projectId: 'p-alm', ym: '2026-12', partNo: 1, dueDate: '2026-12-20', status: 'expected', amount: 4150 }];
    const dec = month('2026-12', { planned });
    expect(byId(dec, 'fc-p-alm-2026-12')).toBeUndefined();
    expect(byId(dec, 'pp-pl')).toMatchObject({ amount: 4150, date: '2026-12-20' });
    expect(byId(month('2027-01', { planned }), 'fc-p-alm-2027-01')).toMatchObject({ amount: 8300 });
  });

  it('первую оплату ждём 5 января — в декабре прогноза нет, в январе две оплаты', () => {
    const projects = [almusi({ firstDueDate: '2027-01-05', payDay: 10 })];
    expect(month('2026-12', { projects }).filter((x) => String(x.id).startsWith('fc-'))).toHaveLength(0);
    const jan = month('2027-01', { projects });
    expect(byId(jan, 'fc-p-alm-2026-12')).toMatchObject({ date: '2027-01-05', amount: 4150 });
    expect(byId(jan, 'fc-p-alm-2027-01')).toMatchObject({ date: '2027-01-10', amount: 8300 });
  });

  it('без дня оплаты: декабрь оплачен 5 января — январь 8 300 на 14-е (день договора) не пропадает', () => {
    // Ревью 18.12.2026: раньше январь терялся — у 5 клиентов Алмоси 41 500.
    const projects = [almusi({ firstDueDate: '2027-01-05', payDay: null })];
    const planned = [{ id: 'pl', projectId: 'p-alm', ym: '2026-12', partNo: 1, dueDate: '2027-01-05', status: 'received', amount: 4150 }];
    const jan = month('2027-01', { projects, planned });
    expect(byId(jan, 'fc-p-alm-2026-12')).toBeUndefined();
    expect(byId(jan, 'fc-p-alm-2027-01')).toMatchObject({ date: '2027-01-14', amount: 8300 });
    expect(byId(month('2027-02', { projects, planned }), 'fc-p-alm-2027-02')).toMatchObject({ date: '2027-02-14', amount: 8300 });
  });

  it('договор 31-го: в феврале — 28-е, в марте снова 31-е', () => {
    const projects = [almusi({ contractDate: '2026-12-31', firstPeriodAmount: 270, firstDueDate: null, payDay: null })];
    expect(byId(month('2027-02', { projects }), 'fc-p-alm-2027-02')).toMatchObject({ date: '2027-02-28', amount: 8300 });
    expect(byId(month('2027-03', { projects }), 'fc-p-alm-2027-03')).toMatchObject({ date: '2027-03-31', amount: 8300 });
  });

  it('план более позднего месяца уже стоит — более ранний цикл не прогнозируем (как сервер)', () => {
    const planned = [{ id: 'pf', projectId: 'p-alm', ym: '2027-02', partNo: 1, dueDate: '2027-02-01', status: 'expected', amount: 8300 }];
    expect(byId(month('2027-01', { planned }), 'fc-p-alm-2027-01')).toBeUndefined();
    expect(byId(month('2027-03', { planned }), 'fc-p-alm-2027-03')).toMatchObject({ date: '2027-03-01', amount: 8300 });
  });

  it('проект без новых полей — как раньше: тариф на день договора', () => {
    const items = month('2027-01', { projects: [almusi({ firstPeriodAmount: null, firstDueDate: null, payDay: null })] });
    expect(byId(items, 'fc-p-alm-2027-01')).toMatchObject({ date: '2027-01-14', amount: 8300 });
    expect(byId(month('2026-12', { projects: [almusi({ firstPeriodAmount: null, firstDueDate: null, payDay: null })] }), 'fc-p-alm-2026-12'))
      .toMatchObject({ date: '2026-12-14', amount: 8300 });
  });
});
