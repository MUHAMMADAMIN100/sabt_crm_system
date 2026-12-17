import { CONTENT_TYPE_LABEL } from './content-plan.service';
import {
  CANCEL_ORPHAN_COPIES_SQL, CancelOrphanContentCopies1847000000000, ORPHAN_COPY_REASON,
} from '../../database/migrations/1847000000000-CancelOrphanContentCopies';

/** Владелец 17.12.2026: «сирот тоже отмени» — копии публикаций без карточки
 *  контент-плана разово отменяются, не удаляются. */
describe('копии-сироты: разовая отмена', () => {
  it('только открытые копии без исполнителя, на которые не ссылается ни одна карточка', () => {
    expect(CANCEL_ORPHAN_COPIES_SQL).toContain(`SET status = 'cancelled'`);
    expect(CANCEL_ORPHAN_COPIES_SQL).toContain(`t.status::text IN ('new', 'in_progress')`);
    expect(CANCEL_ORPHAN_COPIES_SQL).toContain(`t."assigneeId" IS NULL`);
    expect(CANCEL_ORPHAN_COPIES_SQL).toContain(`NOT EXISTS (SELECT 1 FROM task_assignees ta WHERE ta."taskId" = t.id)`);
    expect(CANCEL_ORPHAN_COPIES_SQL).toContain(`NOT EXISTS (SELECT 1 FROM content_plan_items ci WHERE ci."taskId" = t.id)`);
    expect(CANCEL_ORPHAN_COPIES_SQL).not.toMatch(/DELETE/i);
  });

  it('название — «<тип>: …» с теми же подписями, что ставит контент-план', () => {
    const m = CANCEL_ORPHAN_COPIES_SQL.match(/t\.title ~ '\^\(([^)]+)\): '/);
    expect(m).not.toBeNull();
    expect(m![1].split('|').sort()).toEqual([...new Set(Object.values(CONTENT_TYPE_LABEL))].sort());
  });

  it('каждой отменённой — пометка, по ней откат', async () => {
    expect(CANCEL_ORPHAN_COPIES_SQL).toContain(`"deletionReason" = '${ORPHAN_COPY_REASON}'`);
    expect(ORPHAN_COPY_REASON).not.toContain("'");
    const q = { query: jest.fn(async () => []), hasTable: jest.fn(async () => true) };
    const m = new CancelOrphanContentCopies1847000000000();
    await m.up(q as any);
    expect(q.query).toHaveBeenCalledWith(CANCEL_ORPHAN_COPIES_SQL);
    await m.down(q as any);
    expect(q.query).toHaveBeenLastCalledWith(expect.stringContaining(`SET status = 'new'`), [ORPHAN_COPY_REASON]);
  });

  it('таблиц нет — ничего не делаем', async () => {
    const q = { query: jest.fn(), hasTable: jest.fn(async () => false) };
    await new CancelOrphanContentCopies1847000000000().up(q as any);
    expect(q.query).not.toHaveBeenCalled();
  });
});
