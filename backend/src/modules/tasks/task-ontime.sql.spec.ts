import { CONTENT_TYPE_LABEL } from '../content-plan/content-plan.service';
import { closedOnTimeSql, CONTENT_COPY_TITLE_LABELS, dushanbeDateSql, NOT_CONTENT_PLAN_COPY_SQL } from './task-ontime.sql';

/** Владелец 17.12.2026 («разберись с задачами в срок»): «в срок» — по дню
 *  срока, копии публикаций из контент-плана в задачи не идут. */
describe('задачи в срок — общие куски SQL', () => {
  it('в срок — закрыта не позже дня срока по Душанбе, а не часа', () => {
    const sql = closedOnTimeSql('closed_at', 'deadline');
    expect(sql).toBe(`${dushanbeDateSql('closed_at')} <= ${dushanbeDateSql('deadline')}`);
    expect(dushanbeDateSql('x')).toBe(`((x) AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dushanbe')::date`);
    expect(sql).not.toMatch(/closed_at\s*<=\s*deadline/);
  });

  it('копия плана — по ссылке из карточки', () => {
    expect(NOT_CONTENT_PLAN_COPY_SQL).toContain(`SELECT 1 FROM content_plan_items cpi WHERE cpi."taskId" = t.id`);
  });

  it('сирота — по названию «<тип>: …» и только без исполнителя', () => {
    expect(NOT_CONTENT_PLAN_COPY_SQL).toContain(`t."assigneeId" IS NULL`);
    expect(NOT_CONTENT_PLAN_COPY_SQL).toContain(`NOT EXISTS (SELECT 1 FROM task_assignees ta0 WHERE ta0."taskId" = t.id)`);
    expect(NOT_CONTENT_PLAN_COPY_SQL).toContain(`t.title ~ '^(Reel|История|Пост|Дизайн|Реклама|Видео|Карусель|Контент): '`);
  });

  it('подписи типов совпадают с теми, что контент-план ставит в название задачи', () => {
    expect([...CONTENT_COPY_TITLE_LABELS].sort()).toEqual([...new Set(Object.values(CONTENT_TYPE_LABEL))].sort());
  });

  it('то же правило, что в SQL, на примерах названий', () => {
    const re = new RegExp(`^(${CONTENT_COPY_TITLE_LABELS.join('|')}): `);
    expect(re.test('Reel: Рилс 4')).toBe(true);
    expect(re.test('Пост: День Государственного флага')).toBe(true);
    expect(re.test('выложить рилс асан в тт')).toBe(false);
    expect(re.test('Постинг в канал')).toBe(false);
  });
});
