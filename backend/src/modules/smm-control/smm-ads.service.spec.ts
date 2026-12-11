import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SmmAdsService } from './smm-ads.service';

/** Реклама «Контроля» (09.12.2026): кто ведёт, проверки, остановка, бюджет компании. */
const PROJECT = {
  id: 'p', name: 'Chrono', projectType: 'SMM', managerId: 'lead', members: [],
  smmData: { salesManagerId: 'm1', smmSpecialistIds: ['spec'], adsRunning: true, adsSince: '2026-10-12' },
};

function make(rows: any[] = [], project: any = PROJECT) {
  const svc: any = Object.create(SmmAdsService.prototype);
  const queries: Array<{ sql: string; params: any[] }> = [];
  svc.projectRepo = {
    findOne: jest.fn(async () => project),
    manager: { query: jest.fn(async (sql: string, params: any[]) => { queries.push({ sql, params }); return []; }) },
  };
  svc.repo = {
    create: jest.fn((x: any) => ({ ...x })),
    save: jest.fn(async (x: any) => ({ ...x, id: 'new' })),
    update: jest.fn(async () => ({})),
    delete: jest.fn(async () => ({})),
  };
  svc.ds = {
    query: jest.fn(async (sql: string, params: any[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM project_ads')) return rows;
      return [];
    }),
  };
  return { svc: svc as SmmAdsService, raw: svc, queries };
}

const NEW = { start: '2026-12-01', end: '2026-12-20', budget: 1500 };
const RUNNING = {
  id: 'a1', projectId: 'p', start: '2020-01-01', end: '2099-12-20', status: 'running',
  budget: '1500.00', spent: null, result: null, budgetSource: 'client', reportedAt: null, reportedById: null,
};

describe('Реклама «Контроля»: кто ведёт', () => {
  it('SMM-специалист проекта и его МП по SMM — можно; чужие — 403', async () => {
    await expect(make([{ ...RUNNING, id: 'new' }]).svc.create('p', NEW, { id: 'spec', role: 'smm_specialist' })).resolves.toBeTruthy();
    await expect(make([{ ...RUNNING, id: 'new' }]).svc.create('p', NEW, { id: 'm1', role: 'sales_manager_smm' })).resolves.toBeTruthy();
    await expect(make().svc.create('p', NEW, { id: 'm2', role: 'sales_manager_smm' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make().svc.create('p', NEW, { id: 'x', role: 'smm_specialist' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make().svc.create('p', NEW, { id: 'v', role: 'producer' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('кто не ведёт проект, в окне видит даты без сумм', async () => {
    const res: any = await make([RUNNING]).svc.projectAds('p', { id: 'v', role: 'producer' });
    expect(res.canEdit).toBe(false);
    expect(res.campaigns[0]).toMatchObject({ start: '2020-01-01', phase: 'running' });
    expect(res.campaigns[0]).not.toHaveProperty('budget');
    expect(res.totals).toEqual({ count: 1 });
  });

  it('только SMM-проекты', async () => {
    await expect(make([], { ...PROJECT, projectType: 'WEB' }).svc.create('p', NEW, { id: 'f', role: 'founder' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Реклама «Контроля»: запись', () => {
  it('новая реклама: даты как у Telegram-помощника и снятие старой отметки «идёт»', async () => {
    const { svc, raw, queries } = make([{ ...RUNNING, id: 'new' }]);
    await svc.create('p', { ...NEW, spent: '200' }, { id: 'f', role: 'founder' });
    const saved = raw.repo.save.mock.calls[0][0];
    expect(saved).toMatchObject({ startDate: '2026-12-01T09:00', endDate: '2026-12-20T18:00', budget: 1500, spent: 200, reportedById: 'f' });
    const unset = queries.find(q => q.sql.includes('UPDATE projects'));
    expect(unset?.params[0]).toBe(JSON.stringify({ adsRunning: false, adsById: 'f' }));
    expect(unset?.params[2]).toEqual(['adsSince']);
  });

  it('проверки: без суммы, конец раньше начала', async () => {
    await expect(make().svc.create('p', { ...NEW, budget: '' }, { id: 'f', role: 'founder' }))
      .rejects.toThrow('Сумма запуска: укажите сумму');
    await expect(make().svc.create('p', { ...NEW, end: '2026-11-30' }, { id: 'f', role: 'founder' }))
      .rejects.toThrow('Конец рекламы раньше начала');
  });

  it('«Остановить» — конец сегодня и статус «завершена»; запланированную не остановить', async () => {
    const { svc, raw } = make([RUNNING]);
    await svc.update('p', 'a1', { stop: true }, { id: 'f', role: 'founder' });
    const set = raw.repo.update.mock.calls[0][1];
    expect(set.status).toBe('finished');
    expect(set.endDate).toMatch(/^\d{4}-\d{2}-\d{2}T18:00$/);
    await expect(make([{ ...RUNNING, start: '2099-01-01' }]).svc.update('p', 'a1', { stop: true }, { id: 'f', role: 'founder' }))
      .rejects.toThrow('Остановить можно только идущую рекламу');
  });

  it('отчёт: потрачено и итог запоминают, кто внёс; статус не трогаем', async () => {
    const { svc, raw } = make([RUNNING]);
    await svc.update('p', 'a1', { spent: 1420, result: ' 45 сообщений ' }, { id: 'spec', role: 'smm_specialist' });
    const set = raw.repo.update.mock.calls[0][1];
    expect(set).toMatchObject({ spent: 1420, result: '45 сообщений', reportedById: 'spec' });
    expect(set).not.toHaveProperty('status');
  });

  it('платит компания: правка суммы двигает бюджет проекта на разницу, удаление — вычитает', async () => {
    const company = { ...RUNNING, budgetSource: 'company' };
    const a = make([company]);
    await a.svc.update('p', 'a1', { budget: 2000 }, { id: 'f', role: 'founder' });
    expect(a.queries.find(q => q.sql.includes('UPDATE projects SET budget'))?.params).toEqual([500, 'p']);
    const b = make([company]);
    await b.svc.remove('p', 'a1', { id: 'f', role: 'founder' });
    expect(b.queries.find(q => q.sql.includes('UPDATE projects SET budget'))?.params).toEqual([-1500, 'p']);
  });
});

describe('Реклама «Контроля»: отчёт месяца', () => {
  // 11.12.2026: в фильтре «Реклама идёт · 3», а отчёт писал «рекламы не было» — старые отметки не попадали.
  function withProjects(projects: any[]) {
    const m = make([]);
    const qb: any = { leftJoinAndSelect: () => qb, where: () => qb, andWhere: () => qb, getMany: async () => projects };
    m.raw.projectRepo.createQueryBuilder = () => qb;
    return m;
  }
  const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date()).slice(0, 7);
  const OLD_MARK = { ...PROJECT, smmData: { ...PROJECT.smmData, adsSince: null } };
  const NO_ADS = { ...PROJECT, id: 'q', name: 'Sabt', smmData: { smmSpecialistIds: ['spec'] } };

  it('старая отметка «идёт» без дат — отдельным списком', async () => {
    const r = await withProjects([OLD_MARK, NO_ADS]).svc.monthReport(thisMonth(), { id: 'f', role: 'founder' });
    expect(r.items).toEqual([]);
    expect(r.undated).toEqual([{ projectId: 'p', project: 'Chrono', since: null }]);
  });

  it('будущий месяц — без старых отметок', async () => {
    const r = await withProjects([OLD_MARK]).svc.monthReport('2099-01', { id: 'f', role: 'founder' });
    expect(r.undated).toEqual([]);
  });
});
