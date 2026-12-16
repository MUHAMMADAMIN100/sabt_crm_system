import { ContentPlanService } from './content-plan.service';

/** Заявка Навруза 08.12.2026 (проект Sabt): авторасстановка ставила рилсы,
 *  опубликованные в ноябре, на свободные дни декабря, и в «Не запланировано»
 *  висели одни старые — новые расставить было некуда. Плюс «проект на паузе»
 *  (09.12.2026): в общем календаре его нет, авторасстановка пропускает.
 *  Сервис без базы: SQL — заглушка (как content-plan.stubs.spec.ts). */

const P1 = '00000000-0000-4000-8000-000000000021';
const P2 = '00000000-0000-4000-8000-000000000022';
const P3 = '00000000-0000-4000-8000-000000000023';
const ITEM = '00000000-0000-4000-8000-000000000031';
const DEC = { start: '2026-12-01', end: '2026-12-31' };

function make(opts: { item?: any; projects?: any[]; today?: string } = {}) {
  const calls: Array<{ sql: string; params: any[] }> = [];
  const projectRepo = {
    find: jest.fn(async () => opts.projects ?? []),
    findOne: jest.fn(async ({ where }: any) => (opts.projects ?? []).find(p => p.id === where.id) ?? null),
  };
  const repo: any = {
    manager: {
      query: jest.fn(async (sql: string, params: any[] = []) => { calls.push({ sql, params }); return []; }),
      getRepository: () => projectRepo,
    },
    findOne: jest.fn(async () => (opts.item ? { ...opts.item } : null)),
    update: jest.fn(async () => undefined),
    save: jest.fn(async (v: any) => v),
    create: (v: any) => v,
  };
  const svc: any = Object.create(ContentPlanService.prototype);
  svc.repo = repo;
  svc.logger = { warn: jest.fn(), log: jest.fn() };
  svc.todayDushanbe = () => opts.today ?? '2026-12-09';
  svc.currentYm = () => '2026-12';
  svc.ensurePrepForItem = jest.fn(async () => undefined);
  svc.logItemAction = jest.fn(async () => undefined);
  svc.emitTasksChanged = jest.fn();
  return { svc, repo, calls, projectRepo };
}

const RULES = {
  reelDays: [0, 1, 2, 3, 4, 5, 6], postDays: [0, 1, 2, 3, 4, 5, 6], reelTime: '19:00', postTime: '12:00',
  shootLead: 2, shootTime: '11:00', sep: true, spread: false, auto: true,
};

describe('авторасстановка не берёт вышедшее', () => {
  it('опубликованный рилс из «Не запланировано» на дату не ставится', async () => {
    const { svc, repo } = make({
      item: { id: ITEM, projectId: P1, status: 'published', publishDate: null, shootForItemId: null, contentType: 'reel' },
    });
    const res = await svc.placeItems({ id: P1 }, [{ itemId: ITEM, date: '2026-12-20', type: 'reel' }], RULES, DEC, '2026-12-16');
    expect(res).toEqual({ placed: 0, skipped: 1 });
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('отменённый — тоже нет, а запланированный ставится', async () => {
    const cancelled = make({
      item: { id: ITEM, projectId: P1, status: 'cancelled', publishDate: null, shootForItemId: null, contentType: 'reel' },
    });
    expect(await cancelled.svc.placeItems({ id: P1 }, [{ itemId: ITEM, date: '2026-12-20', type: 'reel' }], RULES, DEC, '2026-12-16'))
      .toEqual({ placed: 0, skipped: 1 });

    const planned = make({
      item: { id: ITEM, projectId: P1, status: 'planned', publishDate: null, shootForItemId: null, contentType: 'reel' },
    });
    expect(await planned.svc.placeItems({ id: P1 }, [{ itemId: ITEM, date: '2026-12-20', type: 'reel' }], RULES, DEC, '2026-12-16'))
      .toEqual({ placed: 1, skipped: 0 });
    expect(planned.repo.update).toHaveBeenCalledWith(ITEM, expect.objectContaining({ publishDate: new Date('2026-12-20') }));
  });

  it('утренний проход берёт в запас только невышедшее', async () => {
    const { svc, calls } = make();
    await svc.autoPlanProject({ id: P1, smmData: { autoPlan: RULES, normReels: 4, normPosts: 0 } }, DEC, '2026-12-01');
    const backlogSql = calls.find(c => /"publishDate" IS NULL/.test(c.sql))?.sql ?? '';
    expect(backlogSql).toMatch(/status::text NOT IN \('published', 'cancelled'\)/);
  });
});

describe('цикл расставляется один раз', () => {
  it('отметка внутри окна — цикл уже расставлен', () => {
    expect(ContentPlanService.cycleAlreadyPlanned('2026-12-01', DEC)).toBe(true);
    // День начала цикла сменили 6 → 1: окно сдвинулось, месяц тот же.
    expect(ContentPlanService.cycleAlreadyPlanned('2026-12-06', DEC)).toBe(true);
    expect(ContentPlanService.cycleAlreadyPlanned('2026-11-01', DEC)).toBe(false);
    expect(ContentPlanService.cycleAlreadyPlanned(null, DEC)).toBe(false);
    expect(ContentPlanService.cycleAlreadyPlanned('мусор', DEC)).toBe(false);
  });

  it('утренний проход: пауза и уже расставленный цикл пропускаются', async () => {
    const auto = (lastCycle: string | null) => ({ cycleStartDay: 1, autoPlan: { ...RULES, lastCycle } });
    const { svc } = make({
      projects: [
        { id: P1, name: 'Пауза', status: 'on_hold', smmData: auto(null) },
        { id: P2, name: 'Сдвинули цикл', status: 'in_progress', smmData: auto('2026-12-06') },
        { id: P3, name: 'Новый цикл', status: 'in_progress', smmData: auto('2026-11-01') },
      ],
    });
    svc.autoPlanProject = jest.fn(async () => 2);
    const out = await svc.autoPlanTick();
    expect(svc.autoPlanProject).toHaveBeenCalledTimes(1);
    expect(svc.autoPlanProject.mock.calls[0][0].id).toBe(P3);
    expect(out.map((o: any) => o.projectName)).toEqual(['Новый цикл']);
  });
});

describe('календарь: пауза и «Не запланировано»', () => {
  const projects = [
    { id: P1, name: 'Работает', status: 'in_progress', projectType: 'SMM', smmData: {} },
    { id: P2, name: 'На паузе', status: 'on_hold', projectType: 'SMM', smmData: { pausedAt: '2026-12-09' } },
  ];

  it('общий календарь: проект на паузе в списке (paused), его карточек нет, сторис — есть', async () => {
    const { svc, calls } = make({ projects });
    const res = await svc.smmCalendar('2026-12-01', '2026-12-31');
    const paused = res.projects.find((p: any) => p.id === P2);
    expect(paused).toMatchObject({ paused: true, pausedAt: '2026-12-09' });
    expect(res.projects.find((p: any) => p.id === P1)).toMatchObject({ paused: false, pausedAt: null });
    const withIds = calls.filter(c => /ANY\(\$1::uuid\[\]\)/.test(c.sql));
    const content = withIds.filter(c => !/story_logs/.test(c.sql));
    expect(content.length).toBeGreaterThan(0);
    for (const c of content) expect(c.params[0]).toEqual([P1]);
    // Сторис пауза не трогает: их ведёт «Архив историй» (и KPI сторис).
    expect(withIds.find(c => /story_logs/.test(c.sql))?.params[0]).toEqual([P1, P2]);
  });

  it('страница одного проекта на паузе — его карточки на месте', async () => {
    const { svc, calls } = make({ projects: [projects[1]] });
    await svc.smmCalendar('2026-12-01', '2026-12-31', undefined, P2);
    const idLists = calls.filter(c => /ANY\(\$1::uuid\[\]\)/.test(c.sql)).map(c => c.params[0]);
    expect(idLists.length).toBeGreaterThan(0);
    for (const ids of idLists) expect(ids).toEqual([P2]);
  });

  it('в «Не запланировано» не попадает вышедшее и отменённое', async () => {
    const { svc, calls } = make({ projects });
    await svc.smmCalendar('2026-12-01', '2026-12-31');
    const sql = calls.find(c => /ci\."shootForItemId" IS NULL AND ci\."publishDate" IS NULL/.test(c.sql))?.sql ?? '';
    expect(sql).toMatch(/ci\.status::text NOT IN \('published', 'cancelled'\)/);
  });

  it('в «Не запланировано» не попадает готовая и отменённая подготовка', async () => {
    const { svc, calls } = make({ projects });
    await svc.smmCalendar('2026-12-01', '2026-12-31');
    const sql = calls.find(c => /ci\."shootForItemId" IS NOT NULL AND ci\."publishDate" IS NULL/.test(c.sql))?.sql ?? '';
    expect(sql).not.toBe('');
    expect(sql).toMatch(/ci\.status::text NOT IN \('published', 'cancelled'\)/);
  });
});
