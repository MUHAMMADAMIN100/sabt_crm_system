import { contentOntime, runSource, tasksOntime } from './goal-sources';
import { closedOnTimeSql, NOT_CONTENT_PLAN_COPY_SQL } from '../tasks/task-ontime.sql';

/** Решение владельца 17.12.2026: в целях «публикации в срок» и «задачи в
 *  срок» сегодняшнее идёт в счёт, только когда сделано; несделанное ждёт
 *  конца дня — как в KPI. */

function db() {
  const calls: Array<{ sql: string; params: any[] }> = [];
  return {
    calls,
    query: jest.fn(async (sql: string, params: any[] = []) => { calls.push({ sql, params }); return [{ total: 0, ontime: 0 }]; }),
  };
}
const WIN = { from: '2026-12-01', to: '2026-12-17' };

describe('цели «в срок»: сегодняшнее ждёт конца дня', () => {
  it('публикации: сегодняшняя — только опубликованная', async () => {
    const d = db();
    await contentOntime(d as any, WIN, { userId: 'u1' }, '2026-12-17');
    expect(d.calls[0].sql).toContain(`(ci."publishDate"::date < $4::date OR ci.status::text = 'published')`);
    expect(d.calls[0].params[3]).toBe('2026-12-17');
  });

  it('задачи: срок сегодня (по Душанбе) — только сданные', async () => {
    const d = db();
    await tasksOntime(d as any, WIN, { userId: 'u1' }, '2026-12-17');
    expect(d.calls[0].sql).toContain(`(t.deadline AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dushanbe')::date < $6::date`);
    expect(d.calls[0].sql).not.toContain('now()');
    expect(d.calls[0].params[5]).toBe('2026-12-17');
  });

  it('без даты «сегодня» — берётся сегодняшний день по Душанбе', async () => {
    const d = db();
    await tasksOntime(d as any, WIN, {});
    expect(d.calls[0].params[5]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('runSource передаёт «сегодня» из зависимостей', async () => {
    const d = db();
    await runSource(d as any, 'content_ontime', WIN, {}, { today: '2026-12-17' } as any);
    await runSource(d as any, 'tasks_ontime', WIN, {}, { today: '2026-12-17' } as any);
    expect(d.calls[0].params[3]).toBe('2026-12-17');
    expect(d.calls[1].params[5]).toBe('2026-12-17');
  });
});

/** Владелец 17.12.2026 («разберись с задачами в срок»): как в KPI — в срок
 *  по дню срока, копии публикаций из контент-плана не считаются. */
describe('цели «задачи в срок»: по дню, без копий плана', () => {
  it('в срок — по дню срока, копии плана отсеяны', async () => {
    const d = db();
    await tasksOntime(d as any, WIN, {}, '2026-12-17');
    expect(d.calls[0].sql).toContain(closedOnTimeSql('COALESCE(t."completedAt", t."reviewedAt", t."updatedAt")', 't.deadline'));
    expect(d.calls[0].sql).not.toContain('<= t.deadline)');
    expect(d.calls[0].sql).toContain(NOT_CONTENT_PLAN_COPY_SQL);
  });
});
