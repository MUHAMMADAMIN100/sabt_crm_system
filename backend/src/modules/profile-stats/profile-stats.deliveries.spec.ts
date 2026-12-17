import { ProfileStatsService } from './profile-stats.service';
import { closedOnTimeSql, NOT_CONTENT_PLAN_COPY_SQL } from '../tasks/task-ontime.sql';

/** Владелец 17.12.2026 («разберись с задачами в срок»): серия «в срок
 *  подряд» в профиле считает задачи как KPI — в срок по дню срока, копии
 *  публикаций из контент-плана не считаются. */
describe('профиль: сдачи задач для серии «в срок подряд»', () => {
  function make() {
    const svc: any = Object.create(ProfileStatsService.prototype);
    const calls: Array<{ sql: string; params: any[] }> = [];
    svc.q = jest.fn(async (sql: string, params: any[]) => {
      calls.push({ sql, params });
      return sql.includes('FROM tasks t') ? [{ due: '2026-12-10', onTime: true }] : [];
    });
    return { svc, calls };
  }

  it('в срок — по дню срока, копии плана отсеяны, «сегодня» передано', async () => {
    const { svc, calls } = make();
    const out = await svc.deliveries('u1', 'tasks', '2026-12-17');
    const tasks = calls.find(c => c.sql.includes('FROM tasks t'))!;
    expect(tasks.sql).toContain(closedOnTimeSql('COALESCE(t."completedAt", t."reviewedAt", t."updatedAt")', 't.deadline'));
    expect(tasks.sql).not.toContain('<= t.deadline)');
    expect(tasks.sql).toContain(NOT_CONTENT_PLAN_COPY_SQL);
    expect(tasks.params).toEqual(['u1', '2026-12-17']);
    expect(out).toEqual([{ due: '2026-12-10', onTime: true, kind: 'task' }]);
  });
});
