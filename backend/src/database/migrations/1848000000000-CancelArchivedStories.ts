import { MigrationInterface, QueryRunner } from 'typeorm';

/** Пометка — у задачи в deletionReason, у карточки в comments; по ней откат. */
export const ARCHIVED_STORY_REASON = 'Сторис архивного проекта — отменена 17.12.2026';

/** Незакрытая карточка сторис в архивном проекте (ci — карточка, p — проект). */
const ARCHIVED_STORY_CARD = `ci."contentType"::text = 'story'
     AND ci.status::text NOT IN ('published', 'cancelled')
     AND (p."isArchived" OR p.status::text = 'archived')`;

/**
 * Владелец 17.12.2026: «да, отмени и эти сторис». Из тарифов весной–летом
 * сгенерировались карточки сторис («История #N», по 30–50 на проект) — к
 * декабрю их ~610 «запланированных» в 45 архивных проектах. Сторис ведутся
 * отметками в «Сторис», а не этими карточками, поэтому их никто не закрывал,
 * а их задачи-копии (~520) висели «новыми» в общем списке задач.
 *
 * Разово отменяем такие карточки и их незакрытые копии. Ничего не удаляем:
 * у копии пометка в deletionReason, у карточки — строкой в comments; down()
 * возвращает их «новыми»/«запланированными». Сначала копии (их ищем по ещё
 * не отменённой карточке), потом карточки. Повторный запуск пустой.
 */
export const CANCEL_ARCHIVED_STORY_COPIES_SQL = `
  UPDATE tasks t
     SET status = 'cancelled',
         "deletionReason" = '${ARCHIVED_STORY_REASON}',
         "updatedAt" = (now() AT TIME ZONE 'UTC')
    FROM content_plan_items ci
    JOIN projects p ON p.id = ci."projectId"
   WHERE ci."taskId" = t.id
     AND ${ARCHIVED_STORY_CARD}
     AND t.status::text IN ('new', 'in_progress')`;

export const CANCEL_ARCHIVED_STORY_CARDS_SQL = `
  UPDATE content_plan_items ci
     SET status = 'cancelled',
         comments = CASE WHEN COALESCE(ci.comments, '') = '' THEN '${ARCHIVED_STORY_REASON}'
                         ELSE ci.comments || chr(10) || '${ARCHIVED_STORY_REASON}' END,
         "updatedAt" = (now() AT TIME ZONE 'UTC')
    FROM projects p
   WHERE p.id = ci."projectId"
     AND ${ARCHIVED_STORY_CARD}`;

export class CancelArchivedStories1848000000000 implements MigrationInterface {
  name = 'CancelArchivedStories1848000000000';

  async up(q: QueryRunner): Promise<void> {
    for (const t of ['tasks', 'content_plan_items', 'projects']) {
      if (!(await q.hasTable(t))) return;
    }
    await q.query(CANCEL_ARCHIVED_STORY_COPIES_SQL);
    await q.query(CANCEL_ARCHIVED_STORY_CARDS_SQL);
  }

  // Назад — по пометке.
  async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE content_plan_items
          SET status = 'planned',
              comments = NULLIF(btrim(replace(comments, $1, ''), chr(10) || ' '), '')
        WHERE status::text = 'cancelled' AND comments LIKE '%' || $1 || '%'`,
      [ARCHIVED_STORY_REASON],
    );
    await q.query(
      `UPDATE tasks SET status = 'new', "deletionReason" = NULL
        WHERE status::text = 'cancelled' AND "deletionReason" = $1`,
      [ARCHIVED_STORY_REASON],
    );
  }
}
