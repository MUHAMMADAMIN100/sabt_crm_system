import {
  ARCHIVED_STORY_REASON, CANCEL_ARCHIVED_STORY_CARDS_SQL, CANCEL_ARCHIVED_STORY_COPIES_SQL,
  CancelArchivedStories1848000000000,
} from '../../database/migrations/1848000000000-CancelArchivedStories';

/** Владелец 17.12.2026: «да, отмени и эти сторис» — незакрытые карточки
 *  сторис архивных проектов и их копии разово отменяются, не удаляются. */
describe('сторис архивных проектов: разовая отмена', () => {
  const card = [
    `ci."contentType"::text = 'story'`,
    `ci.status::text NOT IN ('published', 'cancelled')`,
    `(p."isArchived" OR p.status::text = 'archived')`,
  ];

  it('копии: только незакрытые задачи незакрытых сторис архивных проектов, с пометкой', () => {
    for (const c of card) expect(CANCEL_ARCHIVED_STORY_COPIES_SQL).toContain(c);
    expect(CANCEL_ARCHIVED_STORY_COPIES_SQL).toContain(`ci."taskId" = t.id`);
    expect(CANCEL_ARCHIVED_STORY_COPIES_SQL).toContain(`t.status::text IN ('new', 'in_progress')`);
    expect(CANCEL_ARCHIVED_STORY_COPIES_SQL).toContain(`"deletionReason" = '${ARCHIVED_STORY_REASON}'`);
  });

  it('карточки: те же условия, пометка в комментарии без потери старого текста', () => {
    for (const c of card) expect(CANCEL_ARCHIVED_STORY_CARDS_SQL).toContain(c);
    expect(CANCEL_ARCHIVED_STORY_CARDS_SQL).toContain(`SET status = 'cancelled'`);
    expect(CANCEL_ARCHIVED_STORY_CARDS_SQL).toContain(`ci.comments || chr(10) || '${ARCHIVED_STORY_REASON}'`);
  });

  it('ничего не удаляет; пометка без кавычек', () => {
    expect(CANCEL_ARCHIVED_STORY_COPIES_SQL + CANCEL_ARCHIVED_STORY_CARDS_SQL).not.toMatch(/DELETE/i);
    expect(ARCHIVED_STORY_REASON).not.toContain("'");
  });

  it('сначала копии (их ищем по ещё не отменённой карточке), потом карточки; откат — по пометке', async () => {
    const q = { query: jest.fn(async () => []), hasTable: jest.fn(async () => true) };
    const m = new CancelArchivedStories1848000000000();
    await m.up(q as any);
    expect(q.query.mock.calls.map((c: any[]) => c[0])).toEqual([CANCEL_ARCHIVED_STORY_COPIES_SQL, CANCEL_ARCHIVED_STORY_CARDS_SQL]);
    q.query.mockClear();
    await m.down(q as any);
    expect(q.query).toHaveBeenCalledTimes(2);
    expect(q.query.mock.calls.every((c: any[]) => (c as any[])[1]?.[0] === ARCHIVED_STORY_REASON)).toBe(true);
  });

  it('таблиц нет — ничего не делаем', async () => {
    const q = { query: jest.fn(), hasTable: jest.fn(async () => false) };
    await new CancelArchivedStories1848000000000().up(q as any);
    expect(q.query).not.toHaveBeenCalled();
  });
});
