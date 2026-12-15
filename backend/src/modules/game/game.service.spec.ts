// «Игра» — сборка ответов API на фейковых данных (04.12.2026, docs/GAME_SPEC.md §6–§7):
// приватность (статус CRM, «чем занят»), правило «сам себе», энергия команды, портфель
// основателя, похвала и «закрепить». v3 (05.12.2026): денег в игре нет ни у кого (зарплата,
// выручка, фонд), заявки «изучил» / «идея», город бизнеса, схема, свойства, ремесло.
// База не нужна: GameDataService и GameStoreService подменены объектами с готовыми ответами.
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

function make(opts: {
  settings?: Record<string, any>; projects?: any[]; closed?: Record<string, any[]>; users?: any[]; requests?: any[]; approve?: string;
  activity?: Record<string, any>; approvedWithXp?: number; states?: Record<string, any>; jobs?: any[];
  authors?: Map<string, Set<string>>;
} = {}) {
  clearResponseCache();
  const calls: Record<string, any[]> = {
    saveSetting: [], addEvent: [], addLink: [], notify: [], telegram: [], create: [], changed: [],
    season: [], bricks: [], events: [], createReq: [], approve: [], reject: [], setFact: [], reqQuery: [],
    goals: [], setTask: [], setProps: [], mutate: [], unlink: [], facts: [],
  };
  // Сохранённая карта (для правки схемы под блокировкой) — последнее, что записали.
  let storedWorld: any = opts.settings?.world ? JSON.parse(JSON.stringify(opts.settings.world)) : null;
  let worldDirty = false;
  const people = [...active, ...(opts.users || [])];
  const reqs: any[] = opts.requests || [];
  const dueSoon = (n: number, overdue = 0) => Array.from({ length: n }, (_, i) => ({
    uid: 'u2', taskId: `o${i}`, title: `Задача ${i}`, status: 'new', deadlineDay: i < overdue ? '2026-12-02' : '2026-12-07',
    overdue: i < overdue, projectId: null, projectType: null, linkTown: null,
  }));
  const data: any = {
    activeUsers: async () => people,
    taskFacts: async (ids: string[], from: string) => {
      calls.facts.push(from);
      return by(ids, id => ({ closed: opts.closed?.[id] || [], missed: [] }));
    },
    openTasks: async (id: string) => (id === 'u2' ? dueSoon(7, 2).map(t => ({ ...t, deadlineAt: null, fromFounder: false, projectName: null, priority: 'medium', createdById: 'f1' })) : []),
    workCalendar: async (ids: string[]) => by(ids, () => ({ workdays: [1, 2, 3, 4, 5, 6], floating: false, offDays: [] })),
    shiftToday: async (ids: string[]) => by(ids, id => (id === 'f1' ? undefined : shift('working', id === 'u2' ? { late: true, lateMin: 12, startedLabel: '09:12' } : {}))),
    lateMonth: async (ids: string[]) => by(ids, id => ({ lateDays: [], late: id === 'u2' ? 3 : 0, fined: 0, forgiven: 0 })),
    weekHours: async (ids: string[]) => by(ids, id => ({ minutes: id === 'u2' ? 52 * 60 : 30 * 60, hours: id === 'u2' ? 52 : 30, days: {} })),
    kpi: async (ids: string[]) => by(ids, () => ({ pct: 80, noData: false, items: [] })),
    aiLight: async (ids: string[]) => by(ids, () => ({ allowed: true, lastUsedAt: null, usedLast7: false })),
    telegramLinked: async (ids: string[]) => by(ids, () => true),
    // v3: зарплаты и фонда в игре нет — сервис их не читает (методов нет вовсе).
    bricks: async (o: any) => { calls.bricks.push(o?.fromIso); return { total: 700, last7: 20, last30: 90 }; },
    crystals: async () => ({ total: 10, last7: 1, last30: 4 }),
    activityFacts: async (ids: string[]) => by(ids, id => opts.activity?.[id]),
    craftItems: async () => [],
    stepSignals: async () => ({ timeLog: false, card: false, lead: false, ids: [] }),
    leadSteps: async () => [],
    shootDays: async () => [],
    devStages: async () => [],
    bricksWeekByUser: async () => ({ u1: 4, u2: 1 }),
    buildingFacts: async () => ({ smm: { a: 12 } }),
    housesSmm: async () => [], housesPrep: async () => [], housesDev: async () => [], housesTasks: async () => [],
    housesSales: async () => ({ direction: null, leads: [], norms: null }),
    ceoWeek: async () => null,
    ceoWeeks: async () => [],
  };
  const store: any = {
    // Карту, изменённую под блокировкой (правка схемы, PUT карты), читаем обратно — как база.
    settings: async () => (worldDirty ? { ...(opts.settings || {}), world: storedWorld } : opts.settings || { citadel: { accountId: 'acc1' } }),
    saveSetting: async (k: string, v: any) => { calls.saveSetting.push([k, v]); if (k === 'world') storedWorld = JSON.parse(JSON.stringify(v)); },
    saveAutoWorld: async (v: any) => { calls.saveSetting.push(['world', v]); storedWorld = JSON.parse(JSON.stringify(v)); },
    crmProjects: async () => opts.projects || [],
    userStates: async () => opts.states || {},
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
    gold: async () => ({ total: 12, last30: 6 }),
    ensureGoals: async (items: any[]) => { calls.goals.push(...items); return 0; },
    ensureCraft: async () => 0,
    craftKeys: async () => new Set<string>(),
    approvedResultAuthors: async () => opts.authors || new Map(),
    quickDecisions: async () => [],
    approvedWithXp: async () => opts.approvedWithXp ?? 0,
    setRequestTask: async (...a: any[]) => { calls.setTask.push(a); },
    setProps: async (uid: string, items: any[], by: string) => {
      calls.setProps.push([uid, items, by]);
      return Object.fromEntries(items.filter(i => i.has !== null).map(i => [i.id, { has: i.has, note: i.note ?? null, by }]));
    },
    mutateTown: async (townId: string, fn: (t: any) => any) => {
      calls.mutate.push(townId);
      const w = storedWorld;
      const i = w.towns.findIndex((t: any) => t.id === townId);
      if (i < 0) return null;
      const next = fn(JSON.parse(JSON.stringify(w.towns[i])));
      w.towns[i] = next;
      worldDirty = true;
      return next;
    },
    unlinkBuilding: async (...a: any[]) => { calls.unlink.push(a); },
    // Вся карта под блокировкой (PUT /game/world): fn получает сохранённую карту.
    replaceWorld: async (fn: (w: any) => any, fallback: any) => {
      const next = fn(JSON.parse(JSON.stringify(storedWorld || fallback)));
      storedWorld = JSON.parse(JSON.stringify(next));
      worldDirty = true;
      calls.saveSetting.push(['world', next]);
      return next;
    },
    jobs: async () => opts.jobs || [],
    addEvent: async (e: any) => { calls.addEvent.push(e); },
    addLink: async (l: any) => { calls.addLink.push(l); },
    user: async (id: string) => [FOUNDER, SABRINA, TIMUR, ...(opts.users || [])].find(u => u.id === id) || null,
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
  it('v3.1: зарплаты нет ни у кого — поля нет вовсе; свой статус CRM — есть', async () => {
    const { svc } = make();
    const v = await svc.me(SABRINA);
    expect('salary' in v.me).toBe(false);
    expect(v.me.crm!.status).toBe('working');
    expect(v.me.crm!.fined).toBe(0);
    expect(v.me.energy).toBeTruthy();
    expect('salary' in (await svc.me({ ...SABRINA, impersonatorId: 'f1' })).me).toBe(false);
    expect('salary' in (await svc.ceo(FOUNDER)).me).toBe(false);
  });

  it('v3.1: Цитадель — монеты всей команды за сезон (одна валюта) для всех; фонда нет', async () => {
    const t = (taskId: string, deadlineDay: string, factDay: string, extra: any = {}) => ({
      taskId, title: taskId, projectId: null, fromFounder: false, selfMade: false, deadlineDay, deadlineAt: null, factDay, factAt: '', ...extra,
    });
    const { svc } = make({
      closed: {
        // Рилс ×2 в срок и без правок: 2 + 2; поздняя задача — 0; своя задача — 0.
        u1: [t('reel', '2026-12-04', '2026-12-04', { weight: 2, clean: true }), t('late', '2026-12-01', '2026-12-03'), t('self', '2026-12-05', '2026-12-04', { selfMade: true })],
        u2: [t('stage', '2026-12-05', '2026-12-04')],
      },
    });
    for (const who of [SABRINA, FOUNDER]) {
      const c = await svc.city(who);
      expect(c.resources).toHaveLength(1);
      expect(c.resources[0]).toMatchObject({ key: 'coins', name: 'Монеты', value: 5, need: 1000 });
      expect(c.citadel.req).toHaveLength(1);
      expect(c.citadel.req[0]).toMatchObject({ key: 'coins', have: 5, need: 1000 });
      expect('fund' in c.citadel).toBe(false);
      expect('configured' in c.citadel).toBe(false);
      expect(c.citadel.bottleneck).toBeNull();
      expect(c.citadel.levels.map(l => l.need)).toEqual([0, 1000, 3000, 6000, 10000].map(coins => ({ coins })));
      expect(JSON.stringify(c)).not.toMatch(/"(gold|crystals)"/);
    }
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

  it('v3.1: дом в главном городе — ключ роли и уровень, как в «Моём городе» (стадия дома и стиль)', async () => {
    const t = (i: number) => ({
      taskId: `t${i}`, title: `t${i}`, projectId: null, fromFounder: false, selfMade: false,
      deadlineDay: '2026-12-04', deadlineAt: null, factDay: '2026-12-04', factAt: '', weight: 3,
    });
    const { svc } = make({ closed: { u1: Array.from({ length: 30 }, (_, i) => t(i)) } });
    const me = (await svc.me(SABRINA)).me;
    const c = await svc.city(SABRINA);
    const mine = c.houses.find(h => h.userId === 'u1')!;
    expect(me.level.level).toBeGreaterThan(1);
    expect(mine.level).toBe(me.level.level);
    expect(mine.role).toBe(me.role);
    expect(c.houses.find(h => h.userId === 'u2')!.level).toBe(1);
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
    expect('salary' in timur).toBe(false);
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

  it('по записи на каждый город, доли — проценты; v3: денег нет даже у WeBrand', async () => {
    const { svc } = make({ settings, projects: [{ id: 'p-sabt', name: 'Sabt', projectType: null, archived: false }, { id: 'p-namo', name: 'Namo', projectType: null, archived: false }] });
    const w = await svc.world(FOUNDER);
    expect(w.portfolio.map(p => p.townId)).toEqual(['smm', 'dev', 'cast', 'sabt', 'samad']);
    const smm = w.portfolio.find(p => p.townId === 'smm')!;
    expect(w.portfolio.every(p => !('money' in p))).toBe(true);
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
    // Факт здания из CRM подставлен; «Оплатили» — клиенты штуками, план 11.
    const smmTown = w.towns.find(t => t.id === 'smm')!;
    expect(smmTown.buildings.find(b => b.id === 'a')!.fact).toBe(12);
    expect(smmTown.buildings.find(b => b.id === 'i')).toMatchObject({ name: 'Оплатили', unit: 'клиентов', plan: 11, source: { type: 'paid_clients', direction: 'smm' } });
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

const ALL_MARKS = { crmAutoAt: '2026-12-04', factsCleanAt: '2026-12-04', startupsV2At: '2026-12-04', startupsV3At: '2026-12-05', noMoneyAt: '2026-12-05' };

describe('GameService — сезон с нуля (05.12.2026)', () => {
  it('один раз: дата начала 2026-12-05, Цитадель уровень 1, отметка season1At; монеты команды и лента — с даты начала', async () => {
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
    // v3.1: Цитадель — монеты команды с даты начала сезона.
    expect(calls.facts).toContain('2026-12-05');
    expect(calls.facts).not.toContain('2026-10-01');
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
    expect(calls.facts).toContain('2026-12-10');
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
    expect(calls.createReq[0]).toEqual({ townId: 'cast', buildingId: 'b', userId: ALI.id, delta: 1, note: 'новая главная', kind: 'result', title: '', link: null });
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

  it('в ленту — штуки, не деньги; решает только мэр или основатель; свою — основатель; решённую — нельзя', async () => {
    const { svc, calls } = mk({ requests: [req({ id: 'r2', buildingId: 'e', delta: 2 }), req({ id: 'r3', userId: SAMAD.id }), req({ id: 'r4', status: 'approved' })] });
    await svc.approveRequest(asUser(FOUNDER), 'r2');
    expect(calls.approve[0][3]).toBe('Namo · Платящие клиенты: +2 клиентов');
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

  it('«Мой город»: бизнес-стройки и заявки; v3 — все здания видны всем, денег нет', async () => {
    const { svc } = mk({ requests: [req(), req({ id: 'r5', townId: 'sabt', buildingId: 'b', userId: TIMUR.id })] });
    const ali = await svc.me(asUser(ALI));
    expect(ali.projects.map(p => p.townId)).toEqual(['cast']);
    expect(ali.projects[0]).toMatchObject({ isMayor: false, mayorName: 'Самад', stage: 'Разработка' });
    expect(ali.projects[0].buildings.map(b => b.name)).toContain('Платящие клиенты');
    expect(ali.projects[0].canEdit).toBe(false);
    expect(ali.requests.mine.map(r => r.id)).toEqual(['r1']);
    expect(ali.requests.toReview).toEqual([]);
    const samad = await svc.me(asUser(SAMAD));
    expect(samad.projects[0].isMayor).toBe(true);
    expect(samad.projects[0].canEdit).toBe(true);
    expect(samad.requests.toReview.map(r => r.id)).toEqual(['r1']);
    const founder = await svc.me(asUser(FOUNDER));
    expect(founder.projects).toEqual([]);
    expect(founder.requests.toReview.map(r => r.id).sort()).toEqual(['r1', 'r5']);
    const w = await svc.world(asUser(FOUNDER));
    expect(w.requests.map(r => r.id).sort()).toEqual(['r1', 'r5']);
  });
});

// ═══ v3 (05.12.2026, отзыв владельца) ═══════════════════════════════════

const MONEY_RE = /\d\s?(с\.|сомони)/;

describe('GameService v3 — денег в игре нет (п.15, п.4)', () => {
  it('ответы /game/* не содержат сумм в сомони и зарплаты — ни у сотрудника, ни у основателя', async () => {
    const { svc } = make();
    const all = [
      await svc.me(SABRINA), await svc.me(FOUNDER), await svc.city(SABRINA), await svc.city(FOUNDER),
      await svc.team(FOUNDER), await svc.world(FOUNDER), await svc.ceo(FOUNDER), await svc.rules(SABRINA), await svc.rules(FOUNDER),
    ];
    for (const v of all) {
      const json = JSON.stringify(v);
      expect(MONEY_RE.test(json)).toBe(false);
      expect(/"salary":\{/.test(json)).toBe(false);
      expect(/"revenue"/.test(json)).toBe(false);
      // v3.1: ни зарплаты, ни выручки / прибыли, ни фонда, ни курса обмена — даже полей.
      expect(/"(salary|money|profit|fund|rate|exchange)"/.test(json)).toBe(false);
    }
  });

  it('разовая правка: старая карта с «Оплатами» в сомони → штуки, отметка noMoneyAt; Цитадель без фонда', async () => {
    const towns = JSON.parse(JSON.stringify(DEFAULT_TOWNS));
    const smm = towns.find((t: any) => t.id === 'smm');
    Object.assign(smm.buildings.find((b: any) => b.id === 'i'), { name: 'Оплата', unit: 'с.', plan: 0, source: { type: 'revenue', direction: 'smm' } });
    Object.assign(towns.find((t: any) => t.id === 'cast').buildings.find((b: any) => b.id === 'e'), { name: 'Оплаты', unit: 'с.', plan: 10000, fact: 3000 });
    const { noMoneyAt: _n, ...marks } = ALL_MARKS;
    const citadel = { accountId: 'acc1', need: 180000, level: 2, levels: DEFAULT_TOWNS && [
      { level: 1, name: 'Котлован', need: { gold: 0, bricks: 0, crystals: 0 }, task: null, unlocks: '' },
      { level: 2, name: 'Фундамент', need: { gold: 45000, bricks: 600, crystals: 8 }, task: null, unlocks: '' },
      { level: 3, name: 'Стены', need: { gold: 72000, bricks: 1500, crystals: 20 }, task: null, unlocks: '' },
    ] };
    const { svc, calls } = make({ settings: { citadel, world: { towns, ...marks, season1At: '2026-12-05' } } });
    const w = await svc.world(FOUNDER);
    const saved = calls.saveSetting.filter(([k]) => k === 'world').pop()![1];
    expect(saved.noMoneyAt).toBe(TODAY);
    expect(MONEY_RE.test(JSON.stringify(saved))).toBe(false);
    expect(w.towns.find(t => t.id === 'cast')!.buildings.find(b => b.id === 'e')).toMatchObject({ name: 'Платящие клиенты', plan: 3, fact: 0, unit: 'клиентов' });
    const cit = calls.saveSetting.filter(([k]) => k === 'citadel').pop()![1];
    expect(cit).toMatchObject({ accountId: null, need: 0 });
    // v3.1: старые уровни (золото в сомони, кирпичи, кристаллы) → только монеты команды.
    expect(cit.levels.map((l: any) => l.need)).toEqual([{ coins: 0 }, { coins: 1000 }, { coins: 3000 }]);
  });

  it('настройки: счёт фонда и сумма игнорируются; уровни — только монеты (золото и прочее не сохраняются)', async () => {
    const { svc, calls } = make();
    await svc.saveSettings(FOUNDER, { accountId: 'acc9', need: 500000 });
    expect(calls.saveSetting.filter(([k]) => k === 'citadel').every(([, v]) => v.accountId === null)).toBe(true);
    const levels = [
      { level: 1, name: 'А', need: { coins: 0 }, unlocks: '' },
      { level: 2, name: 'Б', need: { coins: 800, gold: 45000, bricks: 1, crystals: 1 }, unlocks: '' },
    ];
    const from = calls.saveSetting.length;
    await svc.saveSettings(FOUNDER, { levels });
    const saved = calls.saveSetting.slice(from).find(([k]) => k === 'citadel')![1];
    expect(saved.levels.map((l: any) => l.need)).toEqual([{ coins: 0 }, { coins: 800 }]);
    expect(await rejects(svc.saveSettings(FOUNDER, { levels: [{ level: 1, name: 'А', need: { coins: -5 }, unlocks: '' }, levels[1]] }))).toBe(true);
  });
});

describe('GameService v3 — заявки «изучил» и «идея» (п.5)', () => {
  const SAMAD = { id: '1b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b', name: 'Завков Самад', role: 'pm_dev', isActive: true, isBlocked: false };
  const ALI = { id: '2b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b', name: 'Бобоев Али', role: 'developer', isActive: true, isBlocked: false };
  const users = [SAMAD, ALI].map(u => ({ ...u, secondaryRole: null, isFounder: false, gender: null, avatar: null }));
  const world = () => ({
    ...ALL_MARKS, season1At: '2026-12-05',
    towns: JSON.parse(JSON.stringify(DEFAULT_TOWNS)).map((t: any) => (t.id === 'cast' ? { ...t, team: [ALI.id], mayorId: SAMAD.id, rev: 2 } : t)),
  });
  const req = (extra: any = {}) => ({
    id: 'r1', townId: 'cast', buildingId: '', userId: ALI.id, userName: ALI.name, delta: 0, note: '', status: 'pending',
    createdAt: '2026-12-04T05:00:00.000Z', decidedAt: null, decidedByName: null, reason: null, kind: 'learning', title: 'Разбор конкурентов', ...extra,
  });
  const mk = (o: any = {}) => make({ settings: { citadel: {}, world: world() }, users, ...o });
  const asUser = (u: any) => ({ ...u, impersonatorId: null });

  it('«изучил» без здания: запись и колокольчик мэру; одобрение +5, лимит недели — 0', async () => {
    const { svc, calls } = mk();
    await svc.createRequest(asUser(ALI), { townId: 'cast', kind: 'learning', title: 'Разбор конкурентов', link: 'https://x.tj/a' });
    expect(calls.createReq[0]).toMatchObject({ kind: 'learning', buildingId: '', delta: 0, title: 'Разбор конкурентов', link: 'https://x.tj/a' });
    expect(calls.notify[0]).toMatchObject({ userId: SAMAD.id, title: '📚 Заявка «изучил»', link: '/game/town/cast' });
    const a = mk({ requests: [req()] });
    await a.svc.approveRequest(asUser(SAMAD), 'r1');
    expect(a.calls.approve[0][2]).toBe(5);
    expect(a.calls.approve[0][3]).toBe('Namo: изучил «Разбор конкурентов»');
    const capped = mk({ requests: [req()], approvedWithXp: 3 });
    await capped.svc.approveRequest(asUser(SAMAD), 'r1');
    expect(capped.calls.approve[0][2]).toBe(0);
  });

  it('идея: при одобрении — задача CRM исполнителю и связь с заявкой; задача не для идеи — 400', async () => {
    const { svc, calls } = mk({ requests: [req({ kind: 'idea', title: 'Бот для записи', buildingId: 'c' }), req({ id: 'r2' })] });
    await svc.approveRequest(asUser(FOUNDER), 'r1', { createTask: { assigneeId: ALI.id } });
    expect(calls.create[0][0]).toMatchObject({ title: 'Бот для записи', assigneeId: ALI.id, scope: 'business' });
    expect(calls.setTask[0]).toEqual(['r1', 'task-new']);
    expect(calls.addLink[0]).toMatchObject({ taskId: 'task-new', townId: 'cast', buildingId: 'c' });
    expect(await rejects(svc.approveRequest(asUser(FOUNDER), 'r2', { createTask: { assigneeId: ALI.id } }))).toBe(true);
  });

  it('город бизнеса: команда видит без внимания и проектов CRM, чужой — 403', async () => {
    const { svc } = mk({ requests: [req({ status: 'approved' })], activity: { [ALI.id]: { source: 'task', taskId: 't1', title: 'API бота', projectId: null, projectName: null, projectType: null, linkTown: 'cast', prepStage: null, since: null } } });
    const v = await svc.townView(asUser(ALI), 'cast');
    expect(v).toMatchObject({ viewer: 'member', canEdit: false, canDecide: false });
    expect((v.town as any).attentionTarget).toBeUndefined();
    expect((v.town as any).crm).toBeUndefined();
    expect(v.town.rev).toBe(2);
    expect(v.people.map(p => [p.name, p.isMayor]).sort()).toEqual([['Али', false], ['Самад', true]]);
    expect(v.people.find(p => p.userId === ALI.id)!.activity.task).toMatchObject({ id: 't1' });
    expect(v.chronicle.map(r => r.id)).toEqual(['r1']);
    const mayor = await svc.townView(asUser(SAMAD), 'cast');
    expect(mayor).toMatchObject({ viewer: 'mayor', canEdit: true });
    expect(mayor.people.find(p => p.userId === ALI.id)!.activity.task).toBeNull();
    expect(await rejects(svc.townView(asUser(SABRINA), 'cast'))).toBe(true);
    expect(MONEY_RE.test(JSON.stringify(v))).toBe(false);
  });

  it('схема: мэр добавляет этап (дом в городе), чужая версия — 409, команда — 403, удаляет только основатель', async () => {
    const { svc, calls } = mk();
    const t = await svc.addStage(asUser(SAMAD), 'cast', { rev: 2, name: 'Отзывы', unit: 'отзывов', plan: 10 } as any);
    expect(t.rev).toBe(3);
    expect(t.buildings.find(b => b.id === 'f')).toMatchObject({ name: 'Отзывы', auto: true });
    expect(t.attentionTarget).toBe(0);
    let err: any = null;
    try { await svc.addStage(asUser(SAMAD), 'cast', { rev: 2, name: 'Ещё', unit: 'шт', plan: 1 } as any); } catch (e) { err = e; }
    expect(!!err).toBe(true);
    // В jest — настоящий ConflictException (409) со свежим городом; в лёгком прогоне Nest подменён.
    if (typeof err?.getStatus === 'function' && typeof err.getStatus() === 'number') {
      expect(err.getStatus()).toBe(409);
      expect(err.getResponse().town.rev).toBe(3);
    }
    expect(await rejects(svc.addStage(asUser(ALI), 'cast', { rev: 3, name: 'X', unit: 'шт', plan: 1 } as any))).toBe(true);
    expect(await rejects(svc.addStage(asUser(SAMAD), 'cast', { rev: 3, name: 'Оплата', unit: 'с.', plan: 1 } as any))).toBe(true);
    expect(await rejects(svc.deleteStage(asUser(SAMAD), 'cast', 'f', 3))).toBe(true);
    const d = await svc.deleteStage(asUser(FOUNDER), 'cast', 'f', 3);
    expect(d.buildings.some(b => b.id === 'f')).toBe(false);
    expect(calls.unlink[0]).toEqual(['cast', 'f']);
    const r = await svc.road(asUser(SAMAD), 'cast', { rev: 4, from: 'a', to: 'e' }, 'add');
    expect(r.roads.some(x => x[0] === 'a' && x[1] === 'e')).toBe(true);
  });

  it('гонка: мэр добавил этап → PUT карты со старой версией — 409, этап мэра цел; основатель узнаёт о правке', async () => {
    const { svc, calls } = mk();
    const w = await svc.world(FOUNDER);
    const draft: any[] = JSON.parse(JSON.stringify(w.towns)).map((t: any) => { delete t.jobs; return t; });
    expect(draft.find(t => t.id === 'cast').rev).toBe(2);
    calls.changed.length = 0;
    await svc.addStage(asUser(SAMAD), 'cast', { rev: 2, name: 'Отзывы', unit: 'отзывов', plan: 10 } as any);
    expect(calls.changed.some(([u]) => u === FOUNDER.id)).toBe(true);
    const before = calls.saveSetting.filter(([k]) => k === 'world').length;
    let err: any = null;
    try { await svc.saveWorld(FOUNDER, draft); } catch (e) { err = e; }
    expect(!!err).toBe(true);
    if (typeof err?.getStatus === 'function' && typeof err.getStatus() === 'number') {
      expect(err.getStatus()).toBe(409);
      expect(err.getResponse().towns.find((t: any) => t.id === 'cast').buildings.some((b: any) => b.name === 'Отзывы')).toBe(true);
    }
    expect(calls.saveSetting.filter(([k]) => k === 'world')).toHaveLength(before);
    // свежая карта — сохраняется; версия растёт только у изменённого города
    const fresh: any[] = JSON.parse(JSON.stringify((await svc.world(FOUNDER)).towns)).map((t: any) => { delete t.jobs; return t; });
    const cast = fresh.find(t => t.id === 'cast');
    expect(cast.rev).toBe(3);
    cast.goal = 'Цель: 10 отзывов';
    const saved = await svc.saveWorld(FOUNDER, fresh);
    expect(saved.towns.find(t => t.id === 'cast')!.rev).toBe(4);
    expect(saved.towns.find(t => t.id === 'smm')!.rev || 0).toBe(fresh.find(t => t.id === 'smm').rev || 0);
  });

  it('город бизнеса: название чужой задачи команде не отдаётся, своя — видна, основателю — все', async () => {
    const job = (npc: string, title: string) => ({ taskId: `t-${npc}`, townId: 'cast', buildingId: 'b', assigneeId: npc, title, amount: 2, unit: 'h', units: 1, late: false, deadlineAt: null });
    const { svc } = mk({ jobs: [job(ALI.id, 'Сайт: форма'), job(SAMAD.id, 'Договор с клиникой')] });
    const v = await svc.townView(asUser(ALI), 'cast');
    expect(v.jobs.find(j => j.npc === ALI.id)!.title).toBe('Сайт: форма');
    expect(v.jobs.find(j => j.npc === SAMAD.id)).toMatchObject({ title: '', b: 'b', units: 1 });
    const f = await svc.townView(asUser(FOUNDER), 'cast');
    expect(f.jobs.map(j => j.title).sort()).toEqual(['Договор с клиникой', 'Сайт: форма']);
  });

  it('цель месяца мэра: ручной этап — только если двигали заявки команды; новый план этого месяца — нет', async () => {
    const reached = (extra: any = {}) => {
      const w = world();
      const cast = w.towns.find((t: any) => t.id === 'cast');
      const b = cast.buildings.find((x: any) => x.id === 'b');
      Object.assign(b, { plan: 1, fact: 1, ...extra });
      return w;
    };
    const run = async (o: any) => {
      const { svc, calls } = make({ settings: { citadel: {}, world: o.world }, users, authors: o.authors });
      await svc.world(FOUNDER);
      return calls.goals.filter((g: any) => g.key.startsWith('goal:cast:b:'));
    };
    expect(await run({ world: reached() })).toHaveLength(0);
    expect(await run({ world: reached(), authors: new Map([['cast:b', new Set([SAMAD.id])]]) })).toHaveLength(0);
    const ok = await run({ world: reached(), authors: new Map([['cast:b', new Set([ALI.id])]]) });
    expect(ok).toHaveLength(1);
    expect(ok[0]).toMatchObject({ userId: SAMAD.id, xp: 30 });
    expect(await run({ world: reached({ planAt: '2026-12-02' }), authors: new Map([['cast:b', new Set([ALI.id])]]) })).toHaveLength(0);
  });
});

describe('GameService v3 — свойства, «чем занят», ремесло, награды', () => {
  const act = { source: 'timer', taskId: 't9', title: 'Монтаж рилса', projectId: 'p-smm', projectName: 'Салон', projectType: 'SMM', linkTown: null, prepStage: 'edit', since: '2026-12-04T05:00:00.000Z' };

  it('свойства: основатель отмечает «нет интернета» — у человека гаснет свет; себе — без заметок; чужим — без причин', async () => {
    const states = { u1: { userId: 'u1', chests: {}, decorations: [], restoreUsedAt: null, look: null, lastLevel: null, props: { internet: { has: false, note: 'нет дома' } } } };
    const { svc, calls, data } = make({ states });
    // ИИ-помощником человек пользовался (16.12.2026): тест зависел от
    // «первой недели» журнала ИИ (AI_LOG_GRACE_UNTIL = 11.12.2026) и после неё
    // падал — к «интернету» добавлялся «ии-помощник».
    (data as any).aiLight = async (ids: string[]) => by(ids, () => ({ allowed: true, lastUsedAt: null, usedLast7: true }));
    const out = await svc.setPersonProps(FOUNDER, 'u1', { items: [{ id: 'internet', has: false, note: 'нет дома' }] });
    expect(calls.setProps[0]).toEqual(['u1', [{ id: 'internet', has: false, note: 'нет дома' }], 'f1']);
    expect(out.find(p => p.id === 'internet')).toMatchObject({ has: false, source: 'founder', note: 'нет дома' });
    expect(await rejects(svc.setPersonProps(FOUNDER, 'u1', { items: [{ id: 'nope', has: true }] }))).toBe(true);
    expect(await rejects(svc.setPersonProps(SABRINA as any, 'u2', { items: [{ id: 'internet', has: true }] }))).toBe(true);
    const me = await svc.me(SABRINA);
    expect(me.me.util.ai).toBe(false);
    expect(me.me.util.summary).toBe('нет: интернет');
    expect(me.me.props!.find(p => p.id === 'internet')).toMatchObject({ has: false, note: null, autoHas: null });
    const team = await svc.team(FOUNDER);
    expect(team.propsCatalog!.length).toBeGreaterThan(0);
    expect(team.people.find(p => p.id === 'u1')!.props!.find(p => p.id === 'internet')!.note).toBe('нет дома');
    const city = await svc.city({ ...TIMUR, impersonatorId: null } as any);
    const sab = city.houses.find(h => h.userId === 'u1')!;
    expect(sab.util.summary).toBe('не всё подключено');
    expect(sab.util.channels!.every(c => !c.missing.length)).toBe(true);
    expect((await svc.props(FOUNDER)).people.map(p => p.userId).sort()).toEqual(['u1', 'u2']);
  });

  it('«чем занят»: своя задача видна себе и основателю, чужим — только вид работы и бизнес', async () => {
    const { svc } = make({ activity: { u1: act } });
    const own = await svc.cityActivity(SABRINA);
    expect(own.people.find(p => p.userId === 'u1')!.activity).toMatchObject({ state: 'work', kind: 'edit', townName: 'WeBrand · СММ', task: { id: 't9' } });
    const other = await svc.cityActivity({ ...TIMUR, impersonatorId: null } as any);
    expect(other.people.find(p => p.userId === 'u1')!.activity).toMatchObject({ kind: 'edit', text: 'Монтаж · WeBrand · СММ', task: null, since: null });
    const city = await svc.city({ ...TIMUR, impersonatorId: null } as any);
    expect(city.houses.find(h => h.userId === 'u1')!.activity!.task).toBeNull();
    const w = await svc.world(FOUNDER);
    expect(w.team.find(p => p.id === 'u1')!.activity!.task!.id).toBe('t9');
  });

  it('ремесло и правила: у СММ — «Лента», правила сотрудника — 5 фраз, своё ремесло первым', async () => {
    const { svc } = make();
    const me = await svc.me(SABRINA);
    expect(me.craft).toMatchObject({ kind: 'smm', name: 'Лента', stepToday: false });
    expect((await svc.me(FOUNDER)).craft).toBeUndefined();
    const r = await svc.rules(SABRINA);
    expect(r.simple).toHaveLength(5);
    expect(r.myCraft!.kind).toBe('smm');
    expect(r.crafts![0].kind).toBe('smm');
    expect((await svc.rules(FOUNDER)).myCraft).toBeNull();
  });

  it('крючок наград: монеты в «Моём городе» и у команды, заявки — основателю', async () => {
    const { svc } = make();
    const claim: any = { id: 'c1', rewardId: 'lunch', rewardName: 'Обед с командой', status: 'pending' };
    svc.registerRewards({
      coins: async (_uid, earned) => ({ balance: earned.coins, held: 0, earnedWeek: earned.weekCoins, recent: [], goal: null }),
      balances: async items => Object.fromEntries(items.map(i => [i.userId, 7])),
      pendingClaims: async () => [claim],
      catalog: async () => [{ id: 'lunch', name: 'Обед с командой', icon: 'lunch', price: 60, note: '', active: true, stockMonth: null, minLevel: null, public: true, order: 1 }],
    });
    const me = await svc.me(SABRINA);
    expect(me.coins).toMatchObject({ balance: 0 });
    expect(me.me.coins).toBe(0);
    const team = await svc.team(FOUNDER);
    expect(team.people.every(p => p.coins === 7)).toBe(true);
    expect(team.rewardClaims).toEqual([claim]);
    expect((await svc.world(FOUNDER)).rewardClaims).toEqual([claim]);
    expect((await svc.rules(SABRINA)).rewards!.map(r => r.id)).toEqual(['lunch']);
    expect(Object.keys(await svc.seasonCoins(['u1', 'u2'])).sort()).toEqual(['u1', 'u2']);
  });

  it('v3.1: монеты за результат в срок (не опыт ÷ 10), последние поступления — в магазин', async () => {
    const t = (taskId: string, deadlineDay: string, factDay: string, extra: any = {}) => ({
      taskId, title: `Задача ${taskId}`, projectId: null, fromFounder: false, selfMade: false, deadlineDay, deadlineAt: null, factDay,
      factAt: `${factDay}T06:00:00.000Z`, ...extra,
    });
    const { svc, store, data } = make({ closed: { u1: [t('a', '2026-12-04', '2026-12-04', { weight: 3 }), t('b', '2026-12-01', '2026-12-02')] } });
    store.xpEvents = async () => [
      { userId: 'u1', kind: 'chest', amount: 20, day: '2026-12-03', coins: 2, at: '2026-12-03T10:00:00.000Z' },
      { userId: 'u1', kind: 'praise', amount: 20, day: '2026-12-03', coins: 0 },
    ];
    data.shootDays = async () => [{ userId: 'u1', day: '2026-12-02' }];
    data.leadSteps = async () => [{ userId: 'u1', day: '2026-12-02', to: 'meeting', wonOk: false }, { userId: 'u1', day: '2026-12-02', to: 'won', wonOk: true }];
    let got: any = null;
    svc.registerRewards({ coins: async (_uid, earned, recent) => { got = { earned, recent }; return { balance: earned.coins, held: 0, earnedWeek: 0, recent: [], goal: null }; } });
    const me = await svc.me(SABRINA);
    // 3 (задача ×3 в срок) + 2 (сундук) + 3 (выезд) + 5 (оплаченная сделка); поздняя задача, звезда, шаг лида — 0.
    expect(got.earned.coins).toBe(3 + 2 + 3 + 5);
    expect(got.earned.xp).toBe(me.me.xp);
    expect(got.earned.xp).not.toBe(got.earned.coins * 10);
    expect(got.recent.map((r: any) => [r.text, r.delta])).toEqual([
      ['Задача a', 3], ['сундук дня', 2], ['сделка оплачена', 5], ['выезд снят по плану', 3],
    ]);
    expect((await svc.seasonCoins(['u1'])).u1).toMatchObject({ coins: 13 });
  });

  it('v3.1: купленное за монеты и дома развития — в «Моём городе» и главном городе, без цен и названий целей', async () => {
    const { svc } = make();
    const w = { itemId: 'workshop', name: 'Мастерская', kind: 'building' as const, styleKey: 'workshop' };
    svc.registerRewards({
      coins: async () => ({ balance: 0, held: 0, earnedWeek: 0, recent: [], goal: null }),
      owned: async ids => Object.fromEntries(ids.filter(id => id === 'u1').map(id => [id, [w]])),
    });
    (svc as any).goals = { houseCounts: async () => ({ u1: { building: 1, built: 2 } }) };
    expect((await svc.me(SABRINA)).owned).toEqual([w]);
    expect((await svc.me(TIMUR as any)).owned).toEqual([]);
    const c = await svc.city(SABRINA);
    const u1 = c.houses.find(h => h.userId === 'u1')!;
    expect(u1.owned).toEqual([w]);
    expect(u1.devHouses).toEqual({ building: 1, built: 2 });
    expect(c.houses.find(h => h.userId === 'u2')!.devHouses).toEqual({ building: 0, built: 0 });
    expect(JSON.stringify(c.houses)).not.toMatch(/price/);
  });
});
