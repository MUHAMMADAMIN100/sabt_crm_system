import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { dushanbeDay } from '../clients/sales-kpi.logic';
import { addDays } from '../goals/goals.logic';
import { SchemesService } from './schemes.service';

// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3): сервис без базы —
// запросы отвечает заглушка по куску SQL, деньги — заглушка «Финансов».

const USERS = [
  { id: 'f', name: 'Бобоев Мухаммад', role: 'founder' },
  { id: 's1', name: 'Дилноза', role: 'smm_director' },
  { id: 'dv', name: 'Фарход', role: 'dev_director' },
  { id: 'sam', name: 'Самад Расулов', role: 'pm_dev' },
  { id: 'sm', name: 'Сабрина', role: 'sales_manager_smm' },
  { id: 'off', name: 'Ушедший', role: 'developer', isActive: false },
];

const MONEY = {
  ym: '2026-12',
  income: 80000,
  expense: 30000,
  dirs: [
    { direction: 'smm', received: 28500, expected: 6000, plan: 34500, projectCount: 10, pausedCount: 2, pausedTariff: 5000 },
    { direction: 'development', received: 40000, expected: 20000, plan: 60000, projectCount: 3, pausedCount: 0, pausedTariff: 0 },
    { direction: 'design', received: 10000, expected: 0, plan: 10000, projectCount: 1, pausedCount: 0, pausedTariff: 0 },
    { direction: 'maintenance', received: 0, expected: 1000, plan: 1000, projectCount: 2, pausedCount: 1, pausedTariff: 0 },
  ],
  late: [
    { projectId: 'p1', name: 'Клиент А', direction: 'smm', date: '2026-12-05', amount: 3000 },
    { projectId: 'p2', name: 'Клиент Б', direction: 'maintenance', date: '2026-12-01', amount: 1000 },
  ],
  payers: { smm: 8, development: 2, design: 1, maintenance: 0 },
  smmRenewal: { prev: 9, kept: 8 },
};

// «База Samad» (19.12.2026): клиент (выиграно), двое в работе (одна создана
// 01.01 по Душанбе — не новая за декабрь), одна на паузе, одна проигрыш.
const SAMAD_ROWS = [
  { status: 'won', onHold: false, createdAt: '2026-11-20T08:00:00Z' },
  { status: 'new', onHold: false, createdAt: '2026-12-05T08:00:00Z' },
  { status: 'contract', onHold: false, createdAt: '2026-12-31T20:00:00Z' },
  { status: 'meeting', onHold: true, createdAt: '2026-11-02T08:00:00Z' },
  { status: 'lost', onHold: false, createdAt: '2026-12-10T08:00:00Z' },
];

function make(opts: { boardRow?: any; finance?: any; noFinance?: boolean; linkFails?: boolean; samadFails?: boolean } = {}) {
  const query = jest.fn(async (sql: string, params?: any[]) => {
    const s = String(sql);
    if (s.includes('CREATE ')) return [];
    if (s.includes("c.base = 'samad'")) {
      if (opts.samadFails) throw new Error('db down');
      return SAMAD_ROWS;
    }
    if (s.includes('FROM users ORDER BY name')) return USERS;
    if (s.includes("goal_settings WHERE key = 'leaders'")) return [];
    if (s.includes('INSERT INTO business_schemes')) return [{ updatedAt: new Date('2026-12-18T10:00:00Z') }];
    if (s.includes('FROM business_schemes')) return opts.boardRow ? [opts.boardRow] : [];
    if (s.includes('INSERT INTO business_scheme_tasks')) {
      if (opts.linkFails) throw new Error('db down');
      return [];
    }
    if (s.includes('GROUP BY st.scheme')) return [{ scheme: 'smm', open: 2 }];
    if (s.includes('LIMIT 200')) {
      return [
        { id: 't1', scheme: 'smm', key: 'money:late', title: 'Позвонить', assigneeId: 'sm', assigneeFullName: 'Сабрина', dueDate: '2026-12-20', status: 'new' },
        { id: 't2', scheme: 'dev', key: 'tasks', title: 'Сдать', assigneeId: 'off', assigneeFullName: 'Тимур Алиев', dueDate: null, status: 'done' },
      ];
    }
    if (s.includes('won_at')) return [{ n: params?.[2] === 'smm' ? 3 : params?.[2] === 'development' ? 2 : 5 }];
    if (s.includes('lost_at')) return [{ lostReason: 'price', direction: 'smm', lostAt: '2026-12-10T05:00:00Z' }];
    if (s.includes('lp.status_to AS "statusTo"')) return [];
    if (s.includes('c."leadSource"')) {
      return [{ id: 'L1', status: 'won', ownerId: 'sm', leadSource: 'Instagram', direction: 'smm', createdAt: '2026-12-05T10:00:00Z' }];
    }
    if (s.includes('content_plan_items')) return [{ total: 10, ontime: 8 }];
    if (s.includes('"devStage"')) return [{ active: 4, pause: 1, review: 2 }];
    if (s.includes('casting_talents')) return [{ n: 120 }];
    if (s.includes("game_settings WHERE key = 'world'")) return [{ value: { towns: [{ id: 'cast', mayorId: 's1' }, { id: 'smm', mayorId: null }] } }];
    return [];
  });
  const finance = opts.noFinance ? undefined : (opts.finance ?? { schemesMoney: jest.fn().mockResolvedValue(MONEY) });
  const tasks = { create: jest.fn(async (dto: any) => ({ id: 'task-1', title: dto.title, status: 'new' })) };
  const payments = { receivedByMonth: jest.fn().mockResolvedValue({ '2026-12': 8000, '2026-11': 4000 }) };
  const svc = new SchemesService({ query } as any, finance as any, tasks as any, payments as any);
  return { svc, query, finance, tasks, payments };
}

const founder = { id: 'f', role: 'founder', secondaryRole: null, isActive: true };
const sqlCalls = (query: jest.Mock, part: string) => query.mock.calls.filter(c => String(c[0]).includes(part));

describe('SchemesService — доска', () => {
  const ok = { v: 2, nodes: [{ id: 'smm', name: 'СММ' }], links: [], groups: {} };

  it('ещё не сохраняли — пусто', async () => {
    const { svc } = make();
    await expect(svc.board()).resolves.toEqual({ board: null, updatedAt: null });
  });

  it('сохранённая доска и время', async () => {
    const { svc } = make({ boardRow: { board: ok, updatedAt: new Date('2026-12-18T09:00:00Z') } });
    await expect(svc.board()).resolves.toEqual({ board: ok, updatedAt: '2026-12-18T09:00:00.000Z' });
  });

  it('запись: доска целиком, кто сохранил, время из базы', async () => {
    const { svc, query } = make();
    await expect(svc.saveBoard(founder, ok)).resolves.toEqual({ updatedAt: '2026-12-18T10:00:00.000Z' });
    const [, params] = sqlCalls(query, 'INSERT INTO business_schemes')[0];
    expect(JSON.parse(params[0])).toEqual(ok);
    expect(params[1]).toBe('f');
  });

  it('неверная доска — 400, больше 1 МБ — 413, в базу не пишется', async () => {
    const { svc, query } = make();
    await expect(svc.saveBoard(founder, { ...ok, v: 1 })).rejects.toBeInstanceOf(BadRequestException);
    const big = { v: 2, nodes: [{ id: 'a', text: 'ж'.repeat(600_000) }], links: [], groups: {} };
    await expect(svc.saveBoard(founder, big)).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(sqlCalls(query, 'INSERT INTO business_schemes')).toHaveLength(0);
  });
});

describe('SchemesService — цифры месяца', () => {
  it('деньги и клиенты — из «Финансов» по областям', async () => {
    const { svc, finance } = make();
    const d = await svc.data('2026-12');
    expect(finance.schemesMoney).toHaveBeenCalledWith('2026-12');
    expect(d.ym).toBe('2026-12');
    expect(d.total).toEqual({ received: 80000, spent: 30000, waiting: 27000 });
    expect(d.met['fin.in']).toEqual({ _: 80000, smm: 28500, dev: 50000 });
    expect(d.met['fin.wait']).toEqual({ _: 27000, smm: 6000, dev: 21000 });
    expect(d.met['fin.late']).toEqual({ _: 4000, smm: 3000, dev: 1000 });
    expect(d.met['fin.spent']).toEqual({ _: 30000 });
    expect(d.met['fin.payers']).toEqual({ _: 11, smm: 8, dev: 3 });
    // Samad — из «Базы Samad», в итоги WeBrand («_») не входит.
    expect(d.met['cl.active']).toEqual({ _: 16, smm: 10, dev: 6, samad: 2 });
    expect(d.met['cl.pause']).toEqual({ _: 3, smm: 2, dev: 1, samad: 1 });
    // Меток в «Клиентах» нет — источника нет (на сайте «—»); Sabt своей базы не имеет.
    expect(d.met['cl.tag']).toEqual({});
  });

  it('«База Samad» не посчиталась — ключа samad нет (на доске «—»), остальное на месте', async () => {
    const { svc } = make({ samadFails: true });
    const d = await svc.data('2026-12');
    expect(d.met['sl.deals']).toEqual({ _: 5, smm: 3, dev: 2 });
    expect(d.met['cl.active']).toEqual({ _: 16, smm: 10, dev: 6 });
    expect(d.met['sl.new']).toEqual({ _: 1, smm: 1, dev: 0 });
  });

  it('заявки, сделки, контент, проекты, анкеты, открытые задачи', async () => {
    const { svc } = make();
    const d = await svc.data('2026-12');
    // Новые Samad за декабрь — 2 (и проигранная: заявка всё равно пришла в декабре).
    expect(d.met['sl.new']).toEqual({ _: 1, smm: 1, dev: 0, samad: 2 });
    // «Договоры» Samad — клиенты «Базы Samad» на этапе «Выиграно» за всё время; WeBrand — как было.
    expect(d.met['sl.deals']).toEqual({ _: 5, smm: 3, dev: 2, samad: 1 });
    expect(d.met['smm.content']).toEqual({ _: 80, smm: 80 });
    expect(d.met['dev.proj']).toEqual({ _: 4, dev: 4 });
    expect(d.met['cast.faces']).toEqual({ _: 120, namo: 120 });
    expect(d.met['tk.open']).toEqual({ _: 2, smm: 2, dev: 0, namo: 0, sabt: 0, samad: 0 });
  });

  it('воронки: этапы, менеджеры с «получено», деньги и клиенты направления', async () => {
    const { svc, payments } = make();
    const d = await svc.data('2026-12');
    expect(payments.receivedByMonth).toHaveBeenCalledWith('sm', '2026-01', '2026-12');
    const smm = d.funnels.smm;
    expect(smm.steps.m).toEqual([1, 1, 1, 1, 1, 1]);
    expect(smm.who.m).toEqual([['Сабрина', 1, 1, 8000]]);
    expect(smm.got).toEqual({ m: 8000, q: 12000, y: 12000 });
    expect(smm.lost.m).toEqual([['Дорого', 1]]);
    expect(smm.clients).toEqual({ active: 10, pause: 2, renewed: 8, prevActive: 9 });
    expect(smm.money).toEqual({
      in: 28500, waiting: 6000, plan: 34500,
      late: { amount: 3000, count: 1, items: [{ name: 'Клиент А', amount: 3000, due: '2026-12-05' }] },
      lostLeads: 1,
      pauseMonthly: 5000,
    });
    const dev = d.funnels.dev;
    expect(dev.clients).toEqual({ active: 4, pause: 1, review: 2 });
    expect(dev.money.in).toBe(50000);
    expect(dev.money.waiting).toBe(21000);
    expect(dev.money.plan).toBe(71000);
    expect(dev.money.late.amount).toBe(1000);
    expect(dev.money.pauseMonthly).toBeUndefined();
    // Менеджеров продаж разработки нет — «получено» пусто, а не 0.
    expect(dev.got.m).toBeNull();
  });

  it('люди и ответственные: только действующие, мэр «Игры» важнее руководителя', async () => {
    const { svc } = make();
    const d = await svc.data('2026-12');
    expect(d.people.map(p => p.id)).toEqual(['s1', 'f', 'sm', 'sam', 'dv']);
    expect(d.people.find(p => p.id === 'f')?.name).toBe('Мухаммад');
    expect(d.owners).toEqual({ smm: 's1', dev: 'dv', namo: 's1', sabt: 'sam', samad: 'sam' });
    expect(d.funnels.smm.owners).toEqual({ late: 'sm', pause: 'sm', churn: 'sm', wait: 'sm', lost: 'sm' });
    expect(d.funnels.dev.owners).toEqual({ late: 'dv', wait: 'dv', pause: 'dv', churn: 'dv', lost: 'dv' });
  });

  it('неверный месяц — 400', async () => {
    const { svc } = make();
    await expect(svc.data('2026-13')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('повторный запрос месяца — из кэша, открытые задачи — заново', async () => {
    const { svc, finance, query } = make();
    await svc.data('2026-12');
    await svc.data('2026-12');
    expect(finance.schemesMoney).toHaveBeenCalledTimes(1);
    expect(sqlCalls(query, 'GROUP BY st.scheme')).toHaveLength(2);
  });

  it('сбой «Финансов» не кэшируется', async () => {
    const schemesMoney = jest.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue(MONEY);
    const { svc } = make({ finance: { schemesMoney } });
    await expect(svc.data('2026-12')).rejects.toThrow('db down');
    await expect(svc.data('2026-12')).resolves.toMatchObject({ total: { received: 80000 } });
    expect(schemesMoney).toHaveBeenCalledTimes(2);
  });

  it('без «Финансов» денег нет — ключей нет, а не выдуманные цифры', async () => {
    const { svc } = make({ noFinance: true });
    const d = await svc.data('2026-12');
    expect(d.met['fin.in']).toEqual({});
    expect(d.met['fin.late']).toEqual({});
    // Samad считается из «Базы Samad», не из «Финансов».
    expect(d.met['cl.active']).toEqual({ samad: 2 });
    expect(d.funnels.smm.clients).toEqual({ active: 0, pause: 0 });
  });

  it('публикаций в месяце не было — «Контент в срок» пусто, а не 0 %', async () => {
    const { svc, query } = make();
    const base = query.getMockImplementation()!;
    query.mockImplementation(async (sql: string, params?: any[]) => (
      String(sql).includes('content_plan_items') ? [{ total: 0, ontime: 0 }] : base(sql, params)));
    const d = await svc.data('2026-12');
    expect(d.met['smm.content']).toEqual({});
  });
});

describe('SchemesService — задачи из схем', () => {
  const due = addDays(dushanbeDay(), 2);
  const dto = { scheme: 'smm', key: 'money:late', title: '  Позвонить клиентам  ', assigneeId: 'sm', dueDate: due };

  it('обычная задача CRM от основателя: срок 18:00 по Душанбе, описание — откуда она', async () => {
    const { svc, tasks, query } = make();
    const t = await svc.createTask(founder, dto);
    expect(tasks.create).toHaveBeenCalledTimes(1);
    const [taskDto, userId, role, secondaryRole, actor] = tasks.create.mock.calls[0] as any[];
    expect(taskDto).toEqual({
      title: 'Позвонить клиентам',
      description: 'Из «Схем бизнеса»: WeBrand · СММ → Просрочено.',
      scope: 'business',
      kind: 'task',
      priority: 'medium',
      fromFounder: true,
      assigneeId: 'sm',
      assigneeIds: ['sm'],
      deadline: new Date(`${due}T18:00:00+05:00`).toISOString(),
    });
    expect([userId, role, secondaryRole, actor]).toEqual(['f', 'founder', null, founder]);
    const [, params] = sqlCalls(query, 'INSERT INTO business_scheme_tasks')[0];
    expect(params).toEqual(['task-1', 'smm', 'money:late', 'f']);
    expect(t).toEqual({
      id: 'task-1', scheme: 'smm', key: 'money:late', title: 'Позвонить клиентам',
      assigneeId: 'sm', assigneeName: 'Сабрина', dueDate: due, status: 'new', done: false,
    });
  });

  it('название схемы — из сохранённой доски', async () => {
    const boardRow = { board: { v: 2, nodes: [{ id: 'smm', full: 'Отдел СММ' }], links: [], groups: {} }, updatedAt: new Date() };
    const { svc, tasks } = make({ boardRow });
    await svc.createTask(founder, dto);
    expect((tasks.create.mock.calls[0] as any[])[0].description).toBe('Из «Схем бизнеса»: Отдел СММ → Просрочено.');
  });

  it('ушедший или неизвестный сотрудник, прошедший срок, пустой текст — 400, задача не создаётся', async () => {
    const { svc, tasks } = make();
    await expect(svc.createTask(founder, { ...dto, assigneeId: 'off' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createTask(founder, { ...dto, assigneeId: 'nobody' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createTask(founder, { ...dto, dueDate: addDays(dushanbeDay(), -1) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.createTask(founder, { ...dto, title: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tasks.create).not.toHaveBeenCalled();
  });

  it('сбой записи связи со схемой не роняет ответ — задача уже у исполнителя', async () => {
    const { svc } = make({ linkFails: true });
    await expect(svc.createTask(founder, dto)).resolves.toMatchObject({ id: 'task-1' });
  });

  it('после новой задачи цифры месяца считаются заново', async () => {
    const { svc, finance } = make();
    await svc.data('2026-12');
    await svc.createTask(founder, dto);
    await svc.data('2026-12');
    expect(finance.schemesMoney).toHaveBeenCalledTimes(2);
  });

  it('список: имя как в «Игре», «сделано» по статусу', async () => {
    const { svc } = make();
    const list = await svc.listTasks();
    expect(list).toEqual([
      { id: 't1', scheme: 'smm', key: 'money:late', title: 'Позвонить', assigneeId: 'sm', assigneeName: 'Сабрина', dueDate: '2026-12-20', status: 'new', done: false },
      // Ушедший — не в списке людей: имя из учётки.
      { id: 't2', scheme: 'dev', key: 'tasks', title: 'Сдать', assigneeId: 'off', assigneeName: 'Тимур', dueDate: null, status: 'done', done: true },
    ]);
  });
});
