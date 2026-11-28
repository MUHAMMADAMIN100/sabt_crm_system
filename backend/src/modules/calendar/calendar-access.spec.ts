import { CalendarService } from './calendar.service';

/** 28.11.2026: календарь, выданный лично сотруднику без руководящей роли и
 *  сегмента продаж, показывает только его задачи — как список задач. */
function chain() {
  const where: Array<{ sql: string; params?: any }> = [];
  const qb: any = {};
  for (const m of ['leftJoinAndSelect', 'leftJoin', 'addSelect']) qb[m] = jest.fn(() => qb);
  qb.where = jest.fn((sql: string, params?: any) => { where.push({ sql, params }); return qb; });
  qb.andWhere = jest.fn((sql: string, params?: any) => { where.push({ sql, params }); return qb; });
  qb.getMany = jest.fn(async () => []);
  return { qb, where };
}

function make() {
  const tasks = chain();
  const projects = chain();
  const leads = chain();
  const svc: any = Object.create(CalendarService.prototype);
  svc.logger = { warn: jest.fn() };
  svc.taskRepo = { createQueryBuilder: jest.fn(() => tasks.qb), manager: { query: jest.fn(async () => []) } };
  svc.projectRepo = { createQueryBuilder: jest.fn(() => projects.qb) };
  svc.leadRepo = { createQueryBuilder: jest.fn(() => leads.qb) };
  svc.payments = { forManager: jest.fn(async () => []) };
  return { svc: svc as CalendarService, tasks };
}

const OWN = 'task_assignees ta_own';
const ownClause = (where: Array<{ sql: string; params?: any }>) => where.find(w => w.sql.includes(OWN));

describe('Календарь: личный доступ без руководящей роли', () => {
  it('исполнитель видит только свои задачи', async () => {
    const { svc, tasks } = make();
    await svc.getEvents('2026-11-01', '2026-11-30', undefined, undefined, undefined, 'u-1', 'videographer', null);
    const own = ownClause(tasks.where);
    expect(own).toBeTruthy();
    expect(own!.sql).toContain(`"assigneeId" = :calOwnId`);
    expect(own!.sql).toContain(`"fromFounder" = true`);
    expect(own!.params).toEqual({ calOwnId: 'u-1' });
  });

  it('руководство, руководитель направления и менеджер продаж — как раньше, без этого условия', async () => {
    const cases: Array<[string, string | null]> = [
      ['founder', null], ['smm_director', null], ['employee', 'smm_director'],
      ['dev_director', null], ['sales_manager_smm', null], ['videographer', 'sales_manager_dev'],
    ];
    for (const [role, second] of cases) {
      const { svc, tasks } = make();
      await svc.getEvents('2026-11-01', '2026-11-30', undefined, undefined, undefined, 'u-1', role, second);
      expect(ownClause(tasks.where)).toBeUndefined();
    }
  });
});
