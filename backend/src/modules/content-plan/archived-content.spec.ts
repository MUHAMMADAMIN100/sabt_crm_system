import {
  ARCHIVED_CONTENT_REASON, CANCEL_ARCHIVED_CONTENT_CARDS_SQL, CANCEL_ARCHIVED_CONTENT_COPIES_SQL,
  CancelArchivedContent1849000000000,
} from '../../database/migrations/1849000000000-CancelArchivedContent';
import { ARCHIVED_STORY_REASON } from '../../database/migrations/1848000000000-CancelArchivedStories';

/** Владелец 17.12.2026: «рилсы с постами тоже отмени» — запланированные
 *  публикации (не сторис) архивных проектов и их копии разово отменяются. */
describe('рилсы и посты архивных проектов: разовая отмена', () => {
  const card = [
    `ci."contentType"::text IS DISTINCT FROM 'story'`,
    `ci.status::text = 'planned'`,
    `(p."isArchived" OR p.status::text = 'archived')`,
  ];

  it('копии: только незакрытые задачи запланированных публикаций архивных проектов, с пометкой', () => {
    for (const c of card) expect(CANCEL_ARCHIVED_CONTENT_COPIES_SQL).toContain(c);
    expect(CANCEL_ARCHIVED_CONTENT_COPIES_SQL).toContain(`ci."taskId" = t.id`);
    expect(CANCEL_ARCHIVED_CONTENT_COPIES_SQL).toContain(`t.status::text IN ('new', 'in_progress')`);
    expect(CANCEL_ARCHIVED_CONTENT_COPIES_SQL).toContain(`"deletionReason" = '${ARCHIVED_CONTENT_REASON}'`);
  });

  it('карточки: те же условия, пометка в комментарии без потери старого текста', () => {
    for (const c of card) expect(CANCEL_ARCHIVED_CONTENT_CARDS_SQL).toContain(c);
    expect(CANCEL_ARCHIVED_CONTENT_CARDS_SQL).toContain(`SET status = 'cancelled'`);
    expect(CANCEL_ARCHIVED_CONTENT_CARDS_SQL).toContain(`ci.comments || chr(10) || '${ARCHIVED_CONTENT_REASON}'`);
  });

  it('вышедшие и уже отменённые не трогает; ничего не удаляет; пометка своя и без кавычек', () => {
    const sql = CANCEL_ARCHIVED_CONTENT_COPIES_SQL + CANCEL_ARCHIVED_CONTENT_CARDS_SQL;
    expect(sql).not.toMatch(/DELETE/i);
    expect(sql).not.toContain(`'published'`);
    expect(ARCHIVED_CONTENT_REASON).not.toContain("'");
    // Откат сторис и откат рилсов/постов не должны задевать друг друга.
    expect(ARCHIVED_CONTENT_REASON.includes(ARCHIVED_STORY_REASON)).toBe(false);
    expect(ARCHIVED_STORY_REASON.includes(ARCHIVED_CONTENT_REASON)).toBe(false);
  });

  it('сначала копии (их ищем по ещё не отменённой карточке), потом карточки; откат — по пометке', async () => {
    const q = { query: jest.fn(async () => []), hasTable: jest.fn(async () => true) };
    const m = new CancelArchivedContent1849000000000();
    await m.up(q as any);
    expect(q.query.mock.calls.map((c: any[]) => c[0])).toEqual([CANCEL_ARCHIVED_CONTENT_COPIES_SQL, CANCEL_ARCHIVED_CONTENT_CARDS_SQL]);
    q.query.mockClear();
    await m.down(q as any);
    expect(q.query).toHaveBeenCalledTimes(2);
    expect(q.query.mock.calls.every((c: any[]) => (c as any[])[1]?.[0] === ARCHIVED_CONTENT_REASON)).toBe(true);
  });

  it('таблиц нет — ничего не делаем', async () => {
    const q = { query: jest.fn(), hasTable: jest.fn(async () => false) };
    await new CancelArchivedContent1849000000000().up(q as any);
    expect(q.query).not.toHaveBeenCalled();
  });
});
