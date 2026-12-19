import {
  BOARD_LIMITS, CohortLeadRow, LATE_ITEMS_MAX, LateRow, LostLeadRow, SamadLeadRow, UserRow,
  boardProblem, cleanYm, dueDeadline, dueProblem, finScopes, funnelOwners, lateSummary, leadFunnel,
  newLeadsByScope, openTaskCounts, peopleOf, periodWindows, samadLeadCounts, schemeName, schemeOwners, schemeScope, taskDescription,
} from './schemes-data.logic';
import type { SavedBoard } from './schemes.types';

// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3): правила без базы.

const board = (nodes: Record<string, unknown>[]): SavedBoard => ({ v: 2, nodes, links: [], groups: {} });

describe('периоды', () => {
  it('месяц, 3 и 12 месяцев — все заканчиваются выбранным месяцем', () => {
    const w = periodWindows('2026-12');
    expect(w.m).toEqual({ months: ['2026-12'], from: '2026-12-01', to: '2026-12-31' });
    expect(w.q).toEqual({ months: ['2026-10', '2026-11', '2026-12'], from: '2026-10-01', to: '2026-12-31' });
    expect(w.y.months).toHaveLength(12);
    expect(w.y.from).toBe('2026-01-01');
    expect(w.y.to).toBe('2026-12-31');
  });

  it('через границу года и в феврале', () => {
    const w = periodWindows('2026-02');
    expect(w.m.to).toBe('2026-02-28');
    expect(w.q.months).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(w.y.from).toBe('2025-03-01');
  });

  it('месяц из запроса: пусто — текущий, неверный — null', () => {
    expect(cleanYm(undefined, '2026-12-18')).toBe('2026-12');
    expect(cleanYm('', '2026-12-18')).toBe('2026-12');
    expect(cleanYm('2026-11', '2026-12-18')).toBe('2026-11');
    expect(cleanYm('2026-13', '2026-12-18')).toBeNull();
    expect(cleanYm('11.2026', '2026-12-18')).toBeNull();
    expect(cleanYm(['2026-11'], '2026-12-18')).toBeNull();
  });
});

describe('области доски', () => {
  it('деньги по направлениям «Финансов»: СММ отдельно, разработка = сайты + дизайн + обслуживание', () => {
    expect(finScopes({ smm: 100, development: 50, design: 20.5, maintenance: 10 }))
      .toEqual({ _: 180.5, smm: 100, dev: 80.5 });
    // '_' — свой итог (весь доход месяца), если он передан.
    expect(finScopes({ smm: 100, development: 50 }, 200)).toEqual({ _: 200, smm: 100, dev: 50 });
    expect(finScopes(null)).toEqual({});
  });

  it('область схемы: по id, по началу id и по родителю в доске', () => {
    expect(schemeScope('smm')).toBe('smm');
    expect(schemeScope('namo_base')).toBe('namo');
    expect(schemeScope('dev~head')).toBe('dev');
    expect(schemeScope('total')).toBeNull();
    expect(schemeScope('wb')).toBeNull();
    expect(schemeScope('d1x9')).toBeNull();
    expect(schemeScope('d1x9', board([{ id: 'd1x9', parent: 'sabt' }]))).toBe('sabt');
    // Родитель — не свой проект: области нет.
    expect(schemeScope('d1x9', board([{ id: 'd1x9', parent: 'wb' }]))).toBeNull();
  });

  it('открытые задачи: всего, по схеме и по области', () => {
    const rows = [
      { scheme: 'smm', open: 2 }, { scheme: 'namo_base', open: 1 },
      { scheme: 'dx', open: 3 }, { scheme: 'zz', open: 0 },
    ];
    const out = openTaskCounts(rows, board([{ id: 'dx', parent: 'samad' }]));
    expect(out).toEqual({ _: 6, smm: 2, namo_base: 1, dx: 3, dev: 0, namo: 1, sabt: 0, samad: 3 });
    expect(out.zz).toBeUndefined();
    expect(openTaskCounts([])).toEqual({ _: 0, smm: 0, dev: 0, namo: 0, sabt: 0, samad: 0 });
  });
});

describe('воронки «Продаж»', () => {
  const win = periodWindows('2026-12');
  const cohort: CohortLeadRow[] = [
    { id: 'L1', status: 'won', ownerId: 'm1', leadSource: 'Instagram', direction: 'smm', createdAt: '2026-12-05T10:00:00Z' },
    // 30.11 19:30 UTC = 01.12 00:30 по Душанбе — заявка декабря.
    { id: 'L2', status: 'lost', ownerId: 'm1', leadSource: 'instagram ', direction: 'smm', createdAt: '2026-11-30T19:30:00Z' },
    { id: 'L3', status: 'new', ownerId: 'm2', leadSource: null, direction: 'smm', createdAt: '2026-10-15T08:00:00Z' },
    { id: 'L4', status: 'proposal', ownerId: 'd1', leadSource: 'Сайт', direction: 'development', createdAt: '2026-12-02T08:00:00Z' },
    // 30.11 18:59 UTC = 30.11 23:59 по Душанбе — ещё ноябрь.
    { id: 'L5', status: 'waiting', ownerId: null, leadSource: null, direction: 'smm', createdAt: '2026-11-30T18:59:00Z' },
    { id: 'L6', status: 'contract', ownerId: 'm1', leadSource: 'Instagram', direction: 'smm', createdAt: '2026-01-10T08:00:00Z' },
    // Старше 12 месяцев — не считается нигде.
    { id: 'L7', status: 'won', ownerId: 'm1', leadSource: 'Instagram', direction: 'smm', createdAt: '2025-12-31T08:00:00Z' },
  ];
  const lost: LostLeadRow[] = [
    { lostReason: 'price', direction: 'smm', lostAt: '2026-12-10T05:00:00Z' },
    { lostReason: 'weird', direction: 'smm', lostAt: '2026-12-11T05:00:00Z' },
    { lostReason: 'price', direction: 'smm', lostAt: '2026-11-10T05:00:00Z' },
    { lostReason: 'price', direction: 'development', lostAt: '2026-12-10T05:00:00Z' },
  ];
  const input = (received = new Map<string, Record<string, number> | null>([
    ['m1', { '2026-12': 1000, '2026-11': 500, '2026-10': 200 }],
    ['m2', null],
    ['d1', { '2026-12': 3000 }],
  ])) => ({
    windows: win,
    cohort,
    milestones: [{ leadId: 'L2', statusTo: 'meeting' }],
    lost,
    managers: [
      { id: 'm1', name: 'Сабрина Каримова', direction: 'smm' as const },
      { id: 'm2', name: 'Азиз Валиев', direction: 'smm' as const },
      { id: 'd1', name: 'Нигина', direction: 'development' as const },
    ],
    received,
    names: new Map([['m1', 'Сабрина'], ['m2', 'Азиз'], ['d1', 'Нигина']]),
  });

  it('этапы: заявки периода и до какого этапа дошли (проигранная — по вехе)', () => {
    const f = leadFunnel('smm', input());
    expect(f.steps.m).toEqual([2, 2, 2, 1, 1, 1]);
    expect(f.steps.q).toEqual([4, 3, 2, 1, 1, 1]);
    expect(f.steps.y).toEqual([5, 4, 3, 2, 2, 1]);
  });

  it('источники: регистр и пробелы — один источник, пусто — «Не указан»', () => {
    const f = leadFunnel('smm', input());
    expect(f.from.m).toEqual([['Instagram', 2, 1]]);
    expect(f.from.q).toEqual([['Instagram', 2, 1], ['Не указан', 2, 0]]);
  });

  it('причины проигрыша — проигранные в периоде, неизвестная — «Другое»', () => {
    const f = leadFunnel('smm', input());
    expect(f.lost.m).toEqual([['Дорого', 1], ['Другое', 1]]);
    expect(f.lost.q).toEqual([['Дорого', 2], ['Другое', 1]]);
    expect(f.lostLeads).toBe(2);
  });

  it('менеджеры направления по имени: заявки, выигранные и «получено» по плану продаж', () => {
    const f = leadFunnel('smm', input());
    expect(f.who.m).toEqual([['Азиз', 0, 0, 0], ['Сабрина', 2, 1, 1000]]);
    expect(f.who.q).toEqual([['Азиз', 1, 0, 0], ['Сабрина', 2, 1, 1700]]);
    expect(f.got).toEqual({ m: 1000, q: 1700, y: 1700 });
  });

  it('нет данных «получено» ни у кого — got пусто (а не 0)', () => {
    const f = leadFunnel('smm', input(new Map()));
    expect(f.got).toEqual({ m: null, q: null, y: null });
  });

  it('разработка — свои заявки, менеджеры и причины', () => {
    const f = leadFunnel('development', input());
    expect(f.steps.m).toEqual([1, 1, 1, 1, 0, 0]);
    expect(f.who.m).toEqual([['Нигина', 1, 0, 3000]]);
    expect(f.got.m).toBe(3000);
    expect(f.lost.m).toEqual([['Дорого', 1]]);
    expect(f.lostLeads).toBe(1);
  });

  it('новые заявки месяца: все (и без направления), СММ, разработка', () => {
    const rows = [...cohort, { id: 'L8', status: 'new', ownerId: null, leadSource: null, direction: null, createdAt: '2026-12-03T00:00:00Z' }];
    expect(newLeadsByScope(rows, win.m)).toEqual({ _: 4, smm: 2, dev: 1 });
  });
});

describe('«База Samad» (19.12.2026)', () => {
  const w = periodWindows('2026-12').m;

  it('клиенты — выиграно; в работе — без проигранных и пауз; новые — по дню Душанбе', () => {
    const rows: SamadLeadRow[] = [
      { status: 'won', onHold: false, createdAt: '2026-12-02T08:00:00Z' },
      { status: 'won', onHold: true, createdAt: '2026-10-01T08:00:00Z' },
      { status: 'new', onHold: false, createdAt: '2026-11-30T20:00:00Z' },     // 01.12 по Душанбе — новая
      { status: 'proposal', onHold: null, createdAt: '2026-12-31T19:30:00Z' }, // 01.01 по Душанбе — не новая
      { status: 'meeting', onHold: true, createdAt: '2026-12-15T08:00:00Z' },
      { status: 'lost', onHold: true, createdAt: '2026-11-15T08:00:00Z' },
    ];
    expect(samadLeadCounts(rows, w)).toEqual({ clients: 2, work: 2, pause: 1, fresh: 3 });
  });

  it('пустая база — нули', () => {
    expect(samadLeadCounts([], w)).toEqual({ clients: 0, work: 0, pause: 0, fresh: 0 });
  });
});

describe('просрочено', () => {
  const rows: LateRow[] = [
    { projectId: 'p1', name: 'Клиент А', direction: 'smm', date: '2026-12-05', amount: 3000 },
    { projectId: 'p1', name: 'Клиент А', direction: 'smm', date: '2026-11-05', amount: 3000 },
    { projectId: 'p2', name: 'Клиент Б', direction: 'development', date: '2026-12-01', amount: 10000 },
    { projectId: 'p3', name: 'Клиент В', direction: 'smm', date: '2026-12-10', amount: 1500.5 },
  ];

  it('сумма и число оплат; список — по клиенту, самый ранний срок, крупные сверху', () => {
    expect(lateSummary(rows, ['smm'])).toEqual({
      amount: 7500.5,
      count: 3,
      items: [
        { name: 'Клиент А', amount: 6000, due: '2026-11-05' },
        { name: 'Клиент В', amount: 1500.5, due: '2026-12-10' },
      ],
    });
    expect(lateSummary(rows, ['development', 'design', 'maintenance']))
      .toEqual({ amount: 10000, count: 1, items: [{ name: 'Клиент Б', amount: 10000, due: '2026-12-01' }] });
    expect(lateSummary([], ['smm'])).toEqual({ amount: 0, count: 0, items: [] });
  });

  it('список не длиннее LATE_ITEMS_MAX, сумма — по всем', () => {
    const many: LateRow[] = Array.from({ length: LATE_ITEMS_MAX + 5 }, (_, i) => (
      { projectId: `p${i}`, name: `К${i}`, direction: 'smm', date: '2026-12-01', amount: 100 }));
    const s = lateSummary(many, ['smm']);
    expect(s.items).toHaveLength(LATE_ITEMS_MAX);
    expect(s.count).toBe(LATE_ITEMS_MAX + 5);
    expect(s.amount).toBe(100 * (LATE_ITEMS_MAX + 5));
  });
});

describe('люди и ответственные', () => {
  const users: UserRow[] = [
    { id: 'a', name: 'Азам Каримов', role: 'developer' },
    { id: 'b', name: 'Азам Назаров', role: 'video_editor' },
    { id: 'f', name: 'Бобоев Мухаммад', role: 'founder' },
    { id: 'adm', name: 'Администратор', role: 'admin' },
    { id: 'off', name: 'Фарида', role: 'smm_specialist', isActive: false },
    { id: 'blk', name: 'Шахзод', role: 'smm_specialist', isBlocked: true },
  ];

  it('форма «Кому»: только действующие, только имя, у тёзок — буква фамилии', () => {
    const { people, names } = peopleOf(users);
    expect(people).toEqual([
      { id: 'a', name: 'Азам К.', role: 'developer' },
      { id: 'b', name: 'Азам Н.', role: 'video_editor' },
      { id: 'f', name: 'Мухаммад', role: 'founder' },
    ]);
    expect(names.get('f')).toBe('Мухаммад');
    expect(names.has('off')).toBe(false);
  });

  const team: UserRow[] = [
    { id: 'f', name: 'Мухаммад', role: 'founder' },
    { id: 's1', name: 'Дилноза', role: 'smm_director' },
    { id: 'sam', name: 'Самад Расулов', role: 'pm_dev' },
    { id: 'dv', name: 'Фарход', role: 'dev_director' },
    { id: 'gone', name: 'Ушедший', role: 'smm_director', isActive: false },
  ];

  it('ответственные по умолчанию: руководители «Компаса», у проектов — мэр по умолчанию', () => {
    expect(schemeOwners({ users: team, leaders: { smm: 's1', dev: 'dv' }, mayors: {} }))
      .toEqual({ smm: 's1', dev: 'dv', namo: 'sam', sabt: 'sam', samad: 'sam' });
  });

  it('мэр города в «Игре» важнее; основатель, ушедший и чужой id — не ставятся', () => {
    const out = schemeOwners({
      users: team,
      leaders: { smm: 's1', dev: 'f' },
      mayors: { smm: 'nobody', dev: 'gone', cast: 's1', samad: 'f', sabt: 'dv' },
    });
    expect(out).toEqual({ smm: 's1', namo: 's1', sabt: 'dv', samad: 'sam' });
    expect(out.dev).toBeUndefined();
  });

  it('блок «Деньги»: СММ — менеджер продаж СММ, разработка — руководитель, заявки — менеджер разработки', () => {
    const withSales: UserRow[] = [
      ...team,
      { id: 'sm1', name: 'Сабрина', role: 'sales_manager_smm' },
      { id: 'sm0', name: 'Азиз', role: 'smm_specialist', secondaryRole: 'sales_manager_smm' },
      { id: 'sd', name: 'Нигина', role: 'sales_manager_dev' },
    ];
    expect(funnelOwners(withSales, { smm: 's1', dev: 'dv' })).toEqual({
      smm: { late: 'sm0', pause: 'sm0', churn: 'sm0', wait: 'sm0', lost: 'sm0' },
      dev: { late: 'dv', wait: 'dv', pause: 'dv', churn: 'dv', lost: 'sd' },
    });
  });

  it('без менеджеров продаж — ответственный за направление; никого — пусто', () => {
    expect(funnelOwners(team, { smm: 's1' })).toEqual({
      smm: { late: 's1', pause: 's1', churn: 's1', wait: 's1', lost: 's1' },
      dev: {},
    });
    expect(funnelOwners([], {})).toEqual({ smm: {}, dev: {} });
  });
});

describe('доска', () => {
  const ok = { v: 2, nodes: [{ id: 'smm', name: 'СММ' }], links: [['smm', 'dev']], groups: { g1: { name: 'Область' } } };

  it('правильная доска проходит', () => {
    expect(boardProblem(ok)).toBeNull();
    expect(boardProblem({ v: 2, nodes: [], links: [], groups: {} })).toBeNull();
    // Связь с оформлением (цвет, пунктир) — как пишет прототип.
    expect(boardProblem({ ...ok, links: [['smm', 'dev', { c: '#f00', dash: true }]] })).toBeNull();
  });

  it('не объект, лишнее поле, другая версия — 400', () => {
    expect(boardProblem(null)?.status).toBe(400);
    expect(boardProblem([])?.status).toBe(400);
    expect(boardProblem({ ...ok, extra: 1 })).toEqual({ status: 400, message: 'Лишнее поле доски: extra' });
    expect(boardProblem({ ...ok, v: 1 })?.status).toBe(400);
  });

  it('элементы, связи и области: форма и пределы — 400', () => {
    expect(boardProblem({ ...ok, nodes: {} })?.status).toBe(400);
    expect(boardProblem({ ...ok, nodes: [{ name: 'без id' }] })?.status).toBe(400);
    expect(boardProblem({ ...ok, nodes: [{ id: 'x'.repeat(BOARD_LIMITS.id + 1) }] })?.status).toBe(400);
    expect(boardProblem({ ...ok, nodes: Array.from({ length: BOARD_LIMITS.nodes + 1 }, (_, i) => ({ id: `n${i}` })) })?.status).toBe(400);
    expect(boardProblem({ ...ok, links: [['smm']] })?.status).toBe(400);
    expect(boardProblem({ ...ok, links: [['smm', 5]] })?.status).toBe(400);
    expect(boardProblem({ ...ok, links: [['smm', 'dev', 'красный']] })?.status).toBe(400);
    expect(boardProblem({ ...ok, links: [['smm', 'dev', {}, {}]] })?.status).toBe(400);
    expect(boardProblem({ ...ok, groups: [] })?.status).toBe(400);
    expect(boardProblem({ ...ok, groups: { g: 'текст' } })?.status).toBe(400);
  });

  it('больше 1 МБ — 413', () => {
    const big = { v: 2, nodes: [{ id: 'a', text: 'ж'.repeat(300_000) }, { id: 'b', text: 'ж'.repeat(300_000) }], links: [], groups: {} };
    expect(boardProblem(big)?.status).toBe(413);
  });
});

describe('задачи из схем', () => {
  it('название схемы: из доски (полное, иначе короткое), иначе по умолчанию', () => {
    expect(schemeName('smm')).toBe('WeBrand · СММ');
    expect(schemeName('smm', board([{ id: 'smm', name: 'СММ', full: 'Отдел СММ' }]))).toBe('Отдел СММ');
    expect(schemeName('d1', board([{ id: 'd1', name: 'Новое' }]))).toBe('Новое');
    expect(schemeName('d2')).toBe('d2');
  });

  it('описание задачи: откуда она', () => {
    expect(taskDescription('WeBrand · СММ', 'money:late')).toBe('Из «Схем бизнеса»: WeBrand · СММ → Просрочено.');
    expect(taskDescription('Namo', 'n17')).toBe('Из «Схем бизнеса»: Namo.');
  });

  it('срок — 18:00 по Душанбе', () => {
    expect(dueDeadline('2026-12-20')).toBe('2026-12-20T13:00:00.000Z');
  });

  it('срок: настоящий день, не в прошлом, не дальше года', () => {
    const today = '2026-12-18';
    expect(dueProblem('2026-12-18', today)).toBeNull();
    expect(dueProblem('2027-12-19', today)).toBeNull();
    expect(dueProblem('2026-12-17', today)).toBe('Срок — не раньше сегодняшнего дня');
    expect(dueProblem('2027-12-20', today)).toBe('Срок — не дальше чем через год');
    expect(dueProblem('2027-02-30', today)).toBe('Срок — дата ГГГГ-ММ-ДД');
    expect(dueProblem('2026-13-01', today)).toBe('Срок — дата ГГГГ-ММ-ДД');
    expect(dueProblem('20.12.2026', today)).toBe('Срок — дата ГГГГ-ММ-ДД');
    expect(dueProblem(undefined as any, today)).toBe('Срок — дата ГГГГ-ММ-ДД');
  });
});
