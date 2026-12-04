// «Игра» — сборка ответов API на фейковых данных (04.12.2026, docs/GAME_SPEC.md §6–§7):
// приватность (зарплата, статус CRM, суммы золота), правило «сам себе», энергия команды,
// портфель основателя, похвала и «закрепить». База не нужна: GameDataService и
// GameStoreService подменены объектами с готовыми ответами.
import { clearResponseCache } from '../../common/response-cache';
import { NotificationType } from '../notifications/notification.entity';
import { GameService } from './game.service';
import { DEFAULT_TOWNS } from './game-defaults';

const NOW = new Date('2026-12-04T06:00:00Z'); // пятница, 11:00 по Душанбе
const TODAY = '2026-12-04';

const FOUNDER = { id: 'f1', name: 'Мухаммад', role: 'founder', isActive: true, isBlocked: false };
const SABRINA = { id: 'u1', name: 'Сабрина Каримова', role: 'smm_specialist', isActive: true, isBlocked: false };
const TIMUR = { id: 'u2', name: 'Тимур', role: 'developer', isActive: true, isBlocked: false };

const active = [FOUNDER, SABRINA, TIMUR].map(u => ({
  id: u.id, name: u.name, role: u.role, secondaryRole: null, isFounder: u.role === 'founder', gender: null, avatar: null,
}));

const shift = (status: string, extra: any = {}) => ({
  status, workday: true, startedLabel: '09:00', startsAt: '09:00', floating: false, late: false, lateMin: null,
  excused: false, absenceKind: null, pauseKind: null, todayMinutes: 120, vacation: null, ...extra,
});

const by = <T>(ids: string[], f: (id: string) => T | undefined) =>
  Object.fromEntries(ids.map(id => [id, f(id)]).filter(([, v]) => v !== undefined));

function make(opts: { settings?: Record<string, any>; projects?: any[]; closed?: Record<string, any[]>; users?: any[]; requests?: any[]; approve?: string } = {}) {
  clearResponseCache();
  const calls: Record<string, any[]> = {
    saveSetting: [], addEvent: [], addLink: [], notify: [], telegram: [], create: [], changed: [],
    season: [], bricks: [], events: [], createReq: [], approve: [], reject: [], setFact: [], reqQuery: [],
  };
  const people = [...active, ...(opts.users || [])];
  const reqs: any[] = opts.requests || [];
  const dueSoon = (n: number, overdue = 0) => Array.from({ length: n }, (_, i) => ({
    uid: 'u2', taskId: `o${i}`, title: `Задача ${i}`, status: 'new', deadlineDay: i < overdue ? '2026-12-02' : '2026-12-07',
    overdue: i < overdue, projectId: null, projectType: null, linkTown: null,
  }));
  const data: any = {
    activeUsers: async () => people,
    taskFacts: async (ids: string[]) => by(ids, id => ({ closed: opts.closed?.[id] || [], missed: [] })),
    openTasks: async (id: string) => (id === 'u2' ? dueSoon(7, 2).map(t => ({ ...t, deadlineAt: null, fromFounder: false, projectName: null, priority: 'medium', createdById: 'f1' })) : []),
    workCalendar: async (ids: string[]) => by(ids, () => ({ workdays: [1, 2, 3, 4, 5, 6], floating: false, offDays: [] })),
    shiftToday: async (ids: string[]) => by(ids, id => (id === 'f1' ? undefined : shift('working', id === 'u2' ? { late: true, lateMin: 12, startedLabel: '09:12' } : {}))),
    lateMonth: async (ids: string[]) => by(ids, id => ({ lateDays: [], late: id === 'u2' ? 3 : 0, fined: 0, forgiven: 0 })),
    weekHours: async (ids: string[]) => by(ids, id => ({ minutes: id === 'u2' ? 52 * 60 : 30 * 60, hours: id === 'u2' ? 52 : 30, days: {} })),
    kpi: async (ids: string[]) => by(ids, () => ({ pct: 80, noData: false, items: [] })),
    aiLight: async (ids: string[]) => by(ids, () => ({ allowed: true, lastUsedAt: null, usedLast7: false })),
    telegramLinked: async (ids: string[]) => by(ids, () => true),
    salary: async (id: string) => ({ ym: '2026-12', salary: 5000, bonus: 0, fine: 0, advance: 1000, vacation: 0, installment: 0, paid: 1000, toPay: 4000, _for: id }),
    bricks: async (o: any) => { calls.bricks.push(o?.fromIso); return { total: 700, last7: 20, last30: 90 }; },
    crystals: async () => ({ total: 10, last7: 1, last30: 4 }),
    fundBalance: async (acc: string | null) => (acc ? { accountId: acc, name: 'Фонд «Студия»', balance: 50000 } : null),
    fundMonths: async (acc: string | null) => (acc ? [{ ym: '2026-10', amount: 10000, balance: 30000 }, { ym: '2026-11', amount: 15000, balance: 45000 }, { ym: '2026-12', amount: 5000, balance: 50000 }] : null),
    bricksWeekByUser: async () => ({ u1: 4, u2: 1 }),
    buildingFacts: async () => ({ smm: { a: 12 } }),
    housesSmm: async () => [], housesPrep: async () => [], housesDev: async () => [], housesTasks: async () => [],
    housesSales: async () => ({ direction: null, leads: [], norms: null }),
    ceoWeek: async () => null,
    ceoWeeks: async () => [],
  };
  const store: any = {
    settings: async () => opts.settings || { citadel: { accountId: 'acc1' } },
    saveSetting: async (k: string, v: any) => { calls.saveSetting.push([k, v]); },
    saveAutoWorld: async (v: any) => { calls.saveSetting.push(['world', v]); },
    crmProjects: async () => opts.projects || [],
    userStates: async () => ({}),
    markLevel: async () => 'same',
    xpEvents: async () => [],
    events: async (o: any) => { calls.events.push(o); return []; },
    seasonReset: async (d: string, level: number) => { calls.season.push([d, level]); },
    factRequests: async (o: any) => {
      calls.reqQuery.push(o);
      return reqs.filter(r => (!o.userId || r.userId === o.userId) && (!o.status || r.status === o.status)
        && (!o.townIds || o.townIds.includes(r.townId)));
    },
    factRequest: async (id: string) => reqs.find(r => r.id === id) || null,
    createFactRequest: async (r: any) => {
      calls.createReq.push(r);
      return { id: 'r-new', userName: people.find(u => u.id === r.userId)?.name ?? null, status: 'pending', createdAt: '2026-12-04T06:00:00.000Z', decidedAt: null, decidedByName: null, reason: null, ...r };
    },
    approveFactRequest: async (...a: any[]) => { calls.approve.push(a); return opts.approve || 'ok'; },
    rejectFactRequest: async (...a: any[]) => { calls.reject.push(a); return true; },
    setBuildingFact: async (...a: any[]) => { calls.setFact.push(a); return true; },
    weekTasks: async () => [
      { uid: 'u2', taskId: 't1', projectId: 'p-web', projectType: 'Web сайт', linkTown: null, done: false },
      { uid: 'u2', taskId: 't2', projectId: 'p-sabt', projectType: null, linkTown: null, done: false },
      { uid: 'u2', taskId: 't3', projectId: 'p-namo', projectType: null, linkTown: null, done: true },
      { uid: 'u1', taskId: 't4', projectId: 'p-smm', projectType: 'SMM', linkTown: null, done: true },
    ],
    businessDone: async () => [{ projectId: 'p-smm', projectType: 'SMM', linkTown: null, doneWeek: 6, doneLastWeek: 3, lastDay: TODAY }],
    founderActions: async () => [{ kind: 'task', projectId: 'p-smm', projectType: 'SMM', linkTown: null, day: '2026-12-02' }],
    openTasksMany: async (ids: string[]) => by(ids, id => (id === 'u2' ? dueSoon(7, 2) : [])),
    houseCounts: async () => ({ u1: { smm: 3, dev: 0, sales: 0, prep: 0, tasks: 1 }, u2: { smm: 0, dev: 2, sales: 0, prep: 0, tasks: 2 } }),
    salaries: async () => ({ u1: { ym: '2026-12', salary: 5000, bonus: 0, fine: 0, advance: 0, paid: 0, toPay: 5000 }, u2: { ym: '2026-12', salary: 7000, bonus: 0, fine: 0, advance: 0, paid: 0, toPay: 7000 } }),
    financeMonth: async () => ({ ym: '2026-12', income: 120000, profit: 40000, plans: { smm: 100000, development: 50000 } }),
    jobs: async () => [],
    addEvent: async (e: any) => { calls.addEvent.push(e); },
    addLink: async (l: any) => { calls.addLink.push(l); },
    user: async (id: string) => [FOUNDER, SABRINA, TIMUR, ...(opts.users || [])].find(u => u.id === id) || null,
    accountExists: async () => true,
    activeUserIds: async () => active.map(u => u.id),
    openChest: async () => true,
  };
  const gateway: any = { notifyUser: (id: string, ev: string) => calls.changed.push([id, ev]) };
  const notifications: any = {
    create: async (n: any) => { calls.notify.push(n); },
    createIfNotRecent: async (n: any) => { calls.notify.push(n); return true; },
  };
  const telegram: any = { appUrl: 'https://crm.test', sendToUser: async (id: string, html: string) => { calls.telegram.push([id, html]); } };
  const tasks: any = { create: async (dto: any, uid: string) => { calls.create.push([dto, uid]); return { id: 'task-new' }; } };
  const svc = new GameService(data, store, { query: async () => [] } as any, gateway, notifications, telegram, tasks);
  (svc as any).now = () => NOW;
  return { svc, calls, data, store };
}

async function rejects(p: Promise<unknown>): Promise<boolean> {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
}

describe('GameService — приватность (ТЗ §7)', () => {
  it('сотрудник видит свою зарплату и свой статус CRM', async () => {
    const { svc } = make();
    const v = await svc.me(SABRINA);
    expect(v.me.salary!.toPay).toBe(4000);
    expect(v.me.crm!.status).toBe('working');
    expect(v.me.energy).toBeTruthy();
  });

  it('под «Войти как» зарплаты нет', async () => {
    const { svc } = make();
    const v = await svc.me({ ...SABRINA, impersonatorId: 'f1' });
    expect(v.me.salary).toBeNull();
  });

  it('сотруднику — золото только в процентах, без сумм и без фонда', async () => {
    const { svc } = make();
    const c = await svc.city(SABRINA);
    expect(c.viewer).toBe('employee');
    const gold = c.resources.find(r => r.key === 'gold')!;
    expect(gold.value).toBeNull();
    expect(gold.need).toBeNull();
    expect(gold.pct).toBeGreaterThan(0);
    expect(c.citadel.fund).toBeNull();
    expect(c.citadel.levels.every(l => l.need.gold === null)).toBe(true);
    expect(c.citadel.req.find(r => r.key === 'gold')!.have).toBeNull();
  });

  it('основателю — суммы золота и фонд', async () => {
    const { svc } = make();
    const c = await svc.city(FOUNDER);
    expect(c.viewer).toBe('ceo');
    expect(c.resources.find(r => r.key === 'gold')!.value).toBe(50000);
    expect(c.citadel.fund!.saved).toBe(50000);
  });

  it('в главном городе у чужих домов — только коммуналка и присутствие', async () => {
    const { svc } = make();
    const c = await svc.city(SABRINA);
    const timur: any = c.houses.find(h => h.userId === 'u2');
    expect(timur.presence).toBe('working');
    expect(timur.salary).toBeUndefined();
    expect(timur.crm).toBeUndefined();
    expect(timur.energy).toBeUndefined();
    expect(c.houses.find(h => h.userId === 'u1')!.isMe).toBe(true);
  });

  it('города команды, карта и город основателя — только основателю', async () => {
    const { svc } = make();
    expect(await rejects(svc.team(SABRINA))).toBe(true);
    expect(await rejects(svc.world(SABRINA))).toBe(true);
    expect(await rejects(svc.ceo(SABRINA))).toBe(true);
    expect(await rejects(svc.team({ ...FOUNDER, impersonatorId: 'x' }))).toBe(true);
    expect(await rejects(svc.praise(SABRINA, { userId: 'u2', text: 'молодец' }))).toBe(true);
  });
});

describe('GameService — правило «сам себе» (решение владельца 04.12.2026)', () => {
  it('задача самому себе даёт не больше +5 опыта', async () => {
    const { svc } = make({
      closed: {
        u1: [
          { taskId: 'a', title: 'Отчёт', projectId: null, fromFounder: false, selfMade: false, deadlineDay: '2026-12-03', deadlineAt: null, factDay: '2026-12-03', factAt: '' },
          { taskId: 'b', title: 'Себе', projectId: null, fromFounder: false, selfMade: true, deadlineDay: '2026-12-05', deadlineAt: null, factDay: '2026-12-02', factAt: '' },
        ],
      },
    });
    const v = await svc.me(SABRINA);
    expect(v.me.xp).toBe(10 + 5);
    expect(v.me.weekXp).toBe(15);
  });
});

describe('GameService — энергия команды', () => {
  it('энергия каждого и «на нуле» — в TeamView, по именам', async () => {
    // После недели журнала ИИ (с 11.12.2026) свет = «пользовался за 7 дней».
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-20T12:00:00+05:00'));
    // Тимур: 7 задач на неделю, 52 ч, 2 просрочки, 3 опоздания, три бизнеса (Разработка, Sabt, Namo).
    const { svc } = make({ projects: [{ id: 'p-sabt', name: 'Sabt', projectType: null, archived: false }, { id: 'p-namo', name: 'Namo', projectType: null, archived: false }] });
    const t = await svc.team(FOUNDER);
    expect(t.people.map(p => p.id).sort()).toEqual(['u1', 'u2']);
    const timur = t.people.find(p => p.id === 'u2')!;
    expect(timur.energy!.level).toBe('low');
    expect(timur.salary!.toPay).toBe(7000);
    expect(timur.crm!.lateMonth).toBe(3);
    expect(timur.houses).toBe(2);
    expect(t.energy.low).toEqual(['Тимур']);
    expect(t.energy.avg).toBeGreaterThan(0);
    // в игре только имена, без фамилий (04.12.2026)
    expect(t.free).toEqual(['Сабрина']);
    expect(t.utilities.noLight).toEqual(['Сабрина', 'Тимур']);
    nowSpy.mockRestore();
  });
});

describe('GameService — портфель основателя', () => {
  const settings = {
    citadel: { accountId: 'acc1' },
    world: undefined as any,
  };

  it('автоподбор проектов по имени сохраняется в settings.world', async () => {
    const { svc, calls } = make({ settings, projects: [{ id: 'p-sabt', name: 'Sabt', projectType: null, archived: false }, { id: 'p-namo', name: 'Namo', projectType: null, archived: false }] });
    const w = await svc.world(FOUNDER);
    const saved = calls.saveSetting.find(([k]) => k === 'world');
    expect(!!saved).toBe(true);
    expect(saved![1].towns.find((t: any) => t.id === 'sabt').crm.projectIds).toEqual(['p-sabt']);
    expect(w.towns.find(t => t.id === 'cast')!.crm.projectIds).toEqual(['p-namo']);
  });

  it('по записи на каждый город, доли — проценты, деньги только у WeBrand', async () => {
    const { svc } = make({ settings, projects: [{ id: 'p-sabt', name: 'Sabt', projectType: null, archived: false }, { id: 'p-namo', name: 'Namo', projectType: null, archived: false }] });
    const w = await svc.world(FOUNDER);
    expect(w.portfolio.map(p => p.townId)).toEqual(['smm', 'dev', 'cast', 'sabt', 'samad']);
    const smm = w.portfolio.find(p => p.townId === 'smm')!;
    expect(smm.money).toEqual({ revenue: 120000, profit: 40000, ym: '2026-12' });
    expect(w.portfolio.find(p => p.townId === 'dev')!.money!.revenue).toBe(120000);
    expect(w.portfolio.find(p => p.townId === 'sabt')!.money).toBeNull();
    expect(smm.momentum.dir).toBe('up');
    expect(smm.attention.points).toBe(3);
    expect(smm.attention.share).toBe(100);
    const sabt = w.portfolio.find(p => p.townId === 'sabt')!;
    expect(sabt.team).toEqual([{ userId: 'u2', name: 'Тимур', share: 33, energy: sabt.team[0].energy }]);
    expect(sabt.attention.daysSince).toBeNull();
    // Samad: Тимур — разработчик, в команде по роли, хотя задач там нет
    expect(w.portfolio.find(p => p.townId === 'samad')!.team.map(x => [x.userId, x.share])).toEqual([['u2', 0]]);
    // 05.12.2026: стартапы v3 — Samad на стадии «Прототип», мэра нет (нет «Самада» и pm_dev).
    expect(w.towns.find(t => t.id === 'samad')!.stage).toBe('Прототип');
    expect(w.towns.find(t => t.id === 'samad')!.mayorId).toBeNull();
    expect(w.requests).toEqual([]);
    // Тимур: 2 из 3 задач — Sabt и Namo; Сабрина: 1 — СММ. Всего 4 → 50% не в WeBrand.
    expect(w.investedShare).toBe(50);
    expect(w.moves.length).toBeGreaterThan(0);
    expect(w.moves.length).toBeLessThanOrEqual(3);
    // Факт здания из CRM подставлен, план «Оплаты» с нулём — план дохода направления.
    const smmTown = w.towns.find(t => t.id === 'smm')!;
    expect(smmTown.buildings.find(b => b.id === 'a')!.fact).toBe(12);
    expect(smmTown.buildings.find(b => b.id === 'i')!.plan).toBe(100000);
  });
});

describe('GameService — изменения', () => {
  it('похвала: событие, колокольчик game_praise и Telegram с экранированием', async () => {
    const { svc, calls } = make();
    expect(await svc.praise(FOUNDER, { userId: 'u1', text: 'Отчёт <лучший>' })).toEqual({ ok: true });
    expect(calls.addEvent[0]).toMatchObject({ userId: 'u1', actorId: 'f1', kind: 'praise', amount: 20 });
    expect(calls.notify[0]).toMatchObject({ userId: 'u1', type: NotificationType.GAME_PRAISE, link: '/game/me' });
    expect(calls.telegram[0][1]).toContain('Отчёт &lt;лучший&gt;');
    expect(calls.changed.some(([id]) => id === 'u1')).toBe(true);
  });

  it('«закрепить» создаёт задачу CRM и связь со зданием', async () => {
    const { svc, calls } = make();
    const w = await svc.assign(FOUNDER, { townId: 'smm', buildingId: 'g', userId: 'u1', title: 'Отчёт клиенту', amount: 2, unit: 'd', units: 1 });
    const [dto, uid] = calls.create[0];
    expect(uid).toBe('f1');
    expect(dto).toMatchObject({ title: 'Отчёт клиенту', scope: 'business', assigneeId: 'u1', deadline: '2026-12-05T13:00:00.000Z' });
    expect(calls.addLink[0]).toEqual({ taskId: 'task-new', townId: 'smm', buildingId: 'g', amount: 2, unit: 'd', units: 1 });
    expect(Array.isArray(w.portfolio)).toBe(true);
  });

  it('«закрепить» в несуществующее здание — ошибка, задача не создаётся', async () => {
    const { svc, calls } = make();
    expect(await rejects(svc.assign(FOUNDER, { townId: 'smm', buildingId: 'zzz', userId: 'u1', title: 'X', amount: 1, unit: 'h', units: 1 }))).toBe(true);
    expect(calls.create).toHaveLength(0);
  });

  it('карта с неизвестным типом здания не сохраняется', async () => {
    const { svc, calls } = make();
    const w = await svc.world(FOUNDER);
    // чтение могло один раз сохранить карту (обнуление ручных цифр) — считаем только сохранения после
    const before = calls.saveSetting.filter(([k]) => k === 'world').length;
    const towns: any[] = JSON.parse(JSON.stringify(w.towns)).map((t: any) => { delete t.jobs; return t; });
    towns[0].buildings[0].type = 'castle';
    expect(await rejects(svc.saveWorld(FOUNDER, towns))).toBe(true);
    expect(calls.saveSetting.filter(([k]) => k === 'world')).toHaveLength(before);
  });

  it('сундук без закрытых квестов не открывается', async () => {
    const { svc } = make();
    expect(await rejects(svc.openChest(TIMUR))).toBe(true);
  });
});

// ─── 05.12.2026: сезон с нуля, стартапы v3, мэр, заявки «сделали результат» ───

const ALL_MARKS = { crmAutoAt: '2026-12-04', factsCleanAt: '2026-12-04', startupsV2At: '2026-12-04', startupsV3At: '2026-12-05' };

describe('GameService — сезон с нуля (05.12.2026)', () => {
  it('один раз: дата начала 2026-12-05, Цитадель уровень 1, отметка season1At; кирпичи и лента — с даты начала', async () => {
    const { svc, calls } = make({
      settings: {
        citadel: { accountId: 'acc1', level: 3 }, start: { startDate: '2026-10-01' },
        world: { towns: JSON.parse(JSON.stringify(DEFAULT_TOWNS)), ...ALL_MARKS },
      },
    });
    const c = await svc.city(FOUNDER);
    expect(calls.season).toEqual([['2026-12-05', 1]]);
    const saved = calls.saveSetting.filter(([k]) => k === 'world').map(([, v]) => v);
    expect(saved.some(v => v.season1At === TODAY && v.startupsV3At === '2026-12-05')).toBe(true);
    expect(calls.bricks).toContain('2026-12-05');
    expect(calls.bricks).not.toContain('2026-10-01');
    expect(calls.events.find(e => e.kinds.includes('result'))).toMatchObject({ fromIso: '2026-12-05' });
    expect(c.citadel.level).toBe(1);
  });

  it('отметка season1At уже стоит — дата основателя и Цитадель не трогаются', async () => {
    const { svc, calls } = make({
      settings: {
        citadel: { accountId: 'acc1', level: 3 }, start: { startDate: '2026-12-10' },
        world: { towns: JSON.parse(JSON.stringify(DEFAULT_TOWNS)), ...ALL_MARKS, season1At: '2026-12-05' },
      },
    });
    const c = await svc.city(FOUNDER);
    expect(calls.season).toEqual([]);
    expect(calls.bricks).toContain('2026-12-10');
    expect(c.citadel.level).toBe(3);
  });

  it('сбой чтения настроек — разовые правки не запускаются', async () => {
    const { svc, calls, store } = make();
    store.settings = async () => null;
    await svc.city(FOUNDER);
    expect(calls.season).toEqual([]);
    expect(calls.saveSetting.filter(([k]) => k === 'world')).toHaveLength(0);
  });

  it('первый запуск: стартапы v3 и сезон сохраняются в карту', async () => {
    const { svc, calls } = make({ settings: { citadel: { accountId: 'acc1' } } });
    await svc.world(FOUNDER);
    const last = calls.saveSetting.filter(([k]) => k === 'world').pop()![1];
    expect(last.startupsV3At).toBe(TODAY);
    expect(last.season1At).toBe(TODAY);
    expect(last.towns.find((t: any) => t.id === 'cast').buildings[0].source.type).toBe('casting_base');
  });
});

describe('GameService — заявки «сделали результат» и мэр (05.12.2026)', () => {
  const SAMAD = { id: '1b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b', name: 'Завков Самад', role: 'pm_dev', isActive: true, isBlocked: false };
  const ALI = { id: '2b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b', name: 'Бобоев Али', role: 'developer', isActive: true, isBlocked: false };
  const users = [SAMAD, ALI].map(u => ({ ...u, secondaryRole: null, isFounder: false, gender: null, avatar: null }));
  const world = () => ({
    ...ALL_MARKS, season1At: '2026-12-05',
    towns: JSON.parse(JSON.stringify(DEFAULT_TOWNS)).map((t: any) => (t.id === 'cast' ? { ...t, team: [ALI.id], mayorId: SAMAD.id } : t)),
  });
  const req = (extra: any = {}) => ({
    id: 'r1', townId: 'cast', buildingId: 'b', userId: ALI.id, userName: ALI.name, delta: 1, note: '', status: 'pending',
    createdAt: '2026-12-04T05:00:00.000Z', decidedAt: null, decidedByName: null, reason: null, ...extra,
  });
  const mk = (o: any = {}) => make({ settings: { citadel: { accountId: 'acc1' }, world: world() }, users, ...o });
  const asUser = (u: any) => ({ ...u, impersonatorId: null });

  it('команда подаёт заявку: запись, колокольчик game_request и Telegram мэру', async () => {
    const { svc, calls } = mk();
    const r = await svc.createRequest(asUser(ALI), { townId: 'cast', buildingId: 'b', delta: 1, note: 'новая главная' });
    expect(calls.createReq[0]).toEqual({ townId: 'cast', buildingId: 'b', userId: ALI.id, delta: 1, note: 'новая главная' });
    expect(r).toMatchObject({ buildingName: 'Сайт', townName: 'Namo', userName: 'Али', status: 'pending' });
    expect(calls.notify[0]).toMatchObject({ userId: SAMAD.id, type: NotificationType.GAME_REQUEST });
    expect(calls.telegram[0][0]).toBe(SAMAD.id);
    expect(calls.changed.some(([id]) => id === SAMAD.id)).toBe(true);
  });

  it('чужой, CRM-источник, дом-продукт не на 1 и «Войти как» — отказ', async () => {
    const { svc, calls } = mk();
    expect(await rejects(svc.createRequest(asUser(SABRINA), { townId: 'cast', buildingId: 'e', delta: 100 }))).toBe(true);
    expect(await rejects(svc.createRequest(asUser(ALI), { townId: 'cast', buildingId: 'a', delta: 5 }))).toBe(true);
    expect(await rejects(svc.createRequest(asUser(ALI), { townId: 'cast', buildingId: 'b', delta: 2 }))).toBe(true);
    expect(await rejects(svc.createRequest({ ...ALI, impersonatorId: 'f1' }, { townId: 'cast', buildingId: 'e', delta: 100 }))).toBe(true);
    expect(calls.createReq).toHaveLength(0);
  });

  it('без мэра заявка уходит основателю', async () => {
    const w = world();
    w.towns.find((t: any) => t.id === 'cast').mayorId = null;
    const { svc, calls } = make({ settings: { citadel: { accountId: 'acc1' }, world: w }, users });
    await svc.createRequest(asUser(ALI), { townId: 'cast', buildingId: 'e', delta: 2500 });
    expect(calls.notify.map(n => n.userId)).toEqual(['f1']);
  });

  it('мэр подтверждает: атомарно в хранилище, +10 опыта, автору — уведомление', async () => {
    const { svc, calls } = mk({ requests: [req()] });
    await svc.approveRequest(asUser(SAMAD), 'r1');
    const [id, decider, xp, text, fallback] = calls.approve[0];
    expect([id, decider, xp]).toEqual(['r1', SAMAD.id, 10]);
    expect(text).toContain('Сайт');
    expect(Array.isArray(fallback.towns)).toBe(true);
    expect(calls.notify[0]).toMatchObject({ userId: ALI.id, type: NotificationType.GAME_REQUEST });
    expect(calls.changed.some(([u]) => u === ALI.id)).toBe(true);
  });

  it('в ленту — без суммы денег; решает только мэр или основатель; свою — основатель; решённую — нельзя', async () => {
    const { svc, calls } = mk({ requests: [req({ id: 'r2', buildingId: 'e', delta: 3000 }), req({ id: 'r3', userId: SAMAD.id }), req({ id: 'r4', status: 'approved' })] });
    await svc.approveRequest(asUser(FOUNDER), 'r2');
    expect(calls.approve[0][3]).not.toContain('3');
    expect(await rejects(svc.approveRequest(asUser(ALI), 'r2'))).toBe(true);
    expect(await rejects(svc.approveRequest(asUser(SAMAD), 'r3'))).toBe(true);
    expect(await rejects(svc.approveRequest(asUser(SAMAD), 'r4'))).toBe(true);
    expect(await rejects(svc.rejectRequest(asUser(ALI), 'r2', 'нет'))).toBe(true);
    expect(calls.approve).toHaveLength(1);
  });

  it('гонка: хранилище говорит «уже решили» — ошибка, опыт не дан', async () => {
    const { svc, calls } = mk({ requests: [req()], approve: 'decided' });
    expect(await rejects(svc.approveRequest(asUser(SAMAD), 'r1'))).toBe(true);
    expect(calls.notify).toHaveLength(0);
  });

  it('отклонить с причиной: автору уведомление', async () => {
    const { svc, calls } = mk({ requests: [req()] });
    await svc.rejectRequest(asUser(SAMAD), 'r1', 'нет ссылки');
    expect(calls.reject[0]).toEqual(['r1', SAMAD.id, 'нет ссылки']);
    expect(calls.notify[0].userId).toBe(ALI.id);
    expect(await rejects(svc.rejectRequest(asUser(SAMAD), 'r1', 'x'.repeat(301)))).toBe(true);
  });

  it('цифра мэра: мэр и основатель — да, команда и CRM-источник — нет', async () => {
    const { svc, calls } = mk();
    expect(await svc.setFact(asUser(SAMAD), { townId: 'cast', buildingId: 'e', fact: 4200 })).toEqual({ ok: true });
    expect(calls.setFact[0].slice(0, 3)).toEqual(['cast', 'e', 4200]);
    await svc.setFact(asUser(FOUNDER), { townId: 'cast', buildingId: 'b', fact: 2.6 });
    expect(calls.setFact[1].slice(0, 3)).toEqual(['cast', 'b', 3]);
    expect(await rejects(svc.setFact(asUser(ALI), { townId: 'cast', buildingId: 'e', fact: 1 }))).toBe(true);
    expect(await rejects(svc.setFact(asUser(SAMAD), { townId: 'cast', buildingId: 'a', fact: 1 }))).toBe(true);
    expect(calls.setFact).toHaveLength(2);
  });

  it('«Мой город»: бизнес-стройки и заявки; «Оплаты» сотруднику не видны', async () => {
    const { svc } = mk({ requests: [req(), req({ id: 'r5', townId: 'sabt', buildingId: 'b', userId: TIMUR.id })] });
    const ali = await svc.me(asUser(ALI));
    expect(ali.projects.map(p => p.townId)).toEqual(['cast']);
    expect(ali.projects[0]).toMatchObject({ isMayor: false, mayorName: 'Самад', stage: 'Разработка' });
    expect(ali.projects[0].buildings.map(b => b.name)).not.toContain('Оплаты');
    expect(ali.requests.mine.map(r => r.id)).toEqual(['r1']);
    expect(ali.requests.toReview).toEqual([]);
    const samad = await svc.me(asUser(SAMAD));
    expect(samad.projects[0].isMayor).toBe(true);
    expect(samad.projects[0].buildings.map(b => b.name)).toContain('Оплаты');
    expect(samad.requests.toReview.map(r => r.id)).toEqual(['r1']);
    const founder = await svc.me(asUser(FOUNDER));
    expect(founder.projects).toEqual([]);
    expect(founder.requests.toReview.map(r => r.id).sort()).toEqual(['r1', 'r5']);
    const w = await svc.world(asUser(FOUNDER));
    expect(w.requests.map(r => r.id).sort()).toEqual(['r1', 'r5']);
  });
});
