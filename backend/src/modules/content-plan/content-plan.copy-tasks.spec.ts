import { ContentPlanService } from './content-plan.service';
import { ContentPlanStatus } from './content-plan-item.entity';
import { CANCEL_COPIES_SQL, CLOSE_PUBLISHED_COPIES_SQL, REOPEN_COPIES_SQL } from './copy-tasks.sql';
import { dushanbeToday } from '../employees/vacation';

/** Решение владельца 17.12.2026: задача-копия публикации закрывается вместе
 *  с ней — вышла → «готово», отменена → отменена, вернули в работу → снова
 *  «новая». */

const P = '00000000-0000-4000-8000-000000000001';

function make(items: any[]) {
  const byId = new Map(items.map(i => [i.id, { ...i }]));
  const sql: Array<{ sql: string; params: any[] }> = [];
  const repo: any = {
    findOne: async ({ where: { id } }: any) => (byId.has(id) ? { ...byId.get(id) } : null),
    update: async (id: string, set: any) => { Object.assign(byId.get(id), set); },
    manager: {
      query: jest.fn(async (q: string, params: any[] = []) => {
        sql.push({ sql: q, params });
        return /^\s*UPDATE tasks/.test(q) ? [[], 2] : [];
      }),
    },
    createQueryBuilder: () => {
      const qb: any = { where: () => qb, andWhere: () => qb, getMany: async () => [] };
      return qb;
    },
  };
  const svc: any = Object.create(ContentPlanService.prototype);
  svc.repo = repo;
  svc.logger = { warn: jest.fn(), log: jest.fn() };
  svc.logItemAction = jest.fn();
  svc.emitTasksChanged = jest.fn();
  svc.ensurePrepForItem = jest.fn();
  svc.shootChanged = jest.fn();
  return { svc, byId, sql, repo };
}

const day = (iso: string) => new Date(`${iso}T00:00:00`);
const reel = (over: Record<string, any> = {}) => ({
  id: 'reel', projectId: P, status: 'planned', publishDate: day(dushanbeToday()),
  shootForItemId: null, prepStage: null, assigneeId: 'u', taskId: 'task-1', ...over,
});

describe('копии публикаций: SQL', () => {
  it('вышла — копия «готово», сдана в момент публикации; закрытые не трогаем', () => {
    expect(CLOSE_PUBLISHED_COPIES_SQL).toContain(`SET status = 'done'`);
    expect(CLOSE_PUBLISHED_COPIES_SQL).toContain(`"completedAt" = COALESCE(ci."publishedAt" AT TIME ZONE 'UTC', ci."updatedAt"`);
    // Аналитика датирует сданное по updatedAt — то же время, не день выкладки.
    expect(CLOSE_PUBLISHED_COPIES_SQL).toContain(`"updatedAt" = COALESCE(ci."publishedAt" AT TIME ZONE 'UTC', ci."updatedAt"`);
    expect(CLOSE_PUBLISHED_COPIES_SQL).toContain(`ci."taskId" = t.id`);
    expect(CLOSE_PUBLISHED_COPIES_SQL).toContain(`ci.status::text = 'published'`);
    expect(CLOSE_PUBLISHED_COPIES_SQL).toContain(`t.status::text NOT IN ('done', 'cancelled')`);
    expect(CLOSE_PUBLISHED_COPIES_SQL).toContain(`($1::uuid[] IS NULL OR ci.id = ANY($1::uuid[]))`);
  });

  it('отменена — копия отменена', () => {
    expect(CANCEL_COPIES_SQL).toContain(`SET status = 'cancelled'`);
    expect(CANCEL_COPIES_SQL).toContain(`ci.status::text = 'cancelled'`);
    expect(CANCEL_COPIES_SQL).toContain(`t.status::text NOT IN ('done', 'cancelled')`);
  });

  it('открыть снова — только по id карточек и только закрытые копии', () => {
    expect(REOPEN_COPIES_SQL).toContain(`SET status = 'new'`);
    expect(REOPEN_COPIES_SQL).toContain(`"completedAt" = NULL`);
    expect(REOPEN_COPIES_SQL).toContain(`ci.status::text NOT IN ('published', 'cancelled')`);
    expect(REOPEN_COPIES_SQL).toContain(`t.status::text IN ('done', 'cancelled')`);
    expect(REOPEN_COPIES_SQL).toContain(`AND ci.id = ANY($1::uuid[])`);
    expect(REOPEN_COPIES_SQL).not.toContain('IS NULL OR');
  });
});

describe('копии публикаций: сверка', () => {
  it('все карточки — закрыть вышедшие и отменённые, открывать не пробует', async () => {
    const { svc, sql } = make([]);
    const n = await svc.syncCopyTasks(null);
    expect(sql.map(c => c.sql)).toEqual([CLOSE_PUBLISHED_COPIES_SQL, CANCEL_COPIES_SQL]);
    expect(sql.every(c => c.params[0] === null)).toBe(true);
    expect(n).toBe(4);
  });

  it('по карточкам со сменой статуса — ещё и открыть вернувшиеся в работу', async () => {
    const { svc, sql } = make([]);
    await svc.syncCopyTasks(['a', 'b'], true);
    expect(sql.map(c => c.sql)).toEqual([CLOSE_PUBLISHED_COPIES_SQL, CANCEL_COPIES_SQL, REOPEN_COPIES_SQL]);
    expect(sql.every(c => JSON.stringify(c.params[0]) === '["a","b"]')).toBe(true);
  });

  it('пустой список — без запросов; сбой базы — 0 и предупреждение', async () => {
    const { svc, sql, repo } = make([]);
    expect(await svc.syncCopyTasks([])).toBe(0);
    expect(sql).toHaveLength(0);
    repo.manager.query.mockRejectedValueOnce(new Error('нет связи'));
    expect(await svc.syncCopyTasks(null)).toBe(0);
    expect(svc.logger.warn).toHaveBeenCalled();
  });
});

describe('копии публикаций: смена статуса карточки', () => {
  it('умный календарь: «опубликовано» — копия закрывается по этой карточке', async () => {
    const { svc } = make([reel()]);
    svc.syncCopyTasks = jest.fn(async () => 1);
    await svc.smartUpdateItem('reel', { status: ContentPlanStatus.PUBLISHED });
    expect(svc.syncCopyTasks).toHaveBeenCalledWith(['reel'], false);
  });

  it('умный календарь: вернули из «опубликовано» в план — копию открыть', async () => {
    const { svc } = make([reel({ status: 'published' })]);
    svc.syncCopyTasks = jest.fn(async () => 1);
    await svc.smartUpdateItem('reel', { status: ContentPlanStatus.PLANNED });
    expect(svc.syncCopyTasks).toHaveBeenCalledWith(['reel'], true);
  });

  it('открываем только при выходе из «вышла/отменена»: смена между рабочими статусами — нет', () => {
    expect(ContentPlanService.leftFinal('published', 'planned')).toBe(true);
    expect(ContentPlanService.leftFinal('cancelled', 'planned')).toBe(true);
    expect(ContentPlanService.leftFinal('planned', 'in_production')).toBe(false);
    expect(ContentPlanService.leftFinal('planned', 'published')).toBe(false);
    expect(ContentPlanService.leftFinal('published', 'cancelled')).toBe(false);
    expect(ContentPlanService.leftFinal('published', null)).toBe(false);
  });

  it('умный календарь: только перенос даты — копию не трогаем', async () => {
    const { svc } = make([reel()]);
    svc.syncCopyTasks = jest.fn(async () => 0);
    await svc.smartUpdateItem('reel', { publishDate: '2026-12-20' });
    expect(svc.syncCopyTasks).not.toHaveBeenCalled();
  });

  it('«Мои задачи»: исполнитель отметил «готово» и вернул — копия идёт следом', async () => {
    const { svc } = make([reel()]);
    svc.syncCopyTasks = jest.fn(async () => 1);
    await svc.updateMyWork('u', 'reel', { done: true });
    expect(svc.syncCopyTasks).toHaveBeenLastCalledWith(['reel'], false);
    await svc.updateMyWork('u', 'reel', { done: false });
    expect(svc.syncCopyTasks).toHaveBeenLastCalledWith(['reel'], true);
    expect(svc.syncCopyTasks).toHaveBeenCalledTimes(2);
  });
});
