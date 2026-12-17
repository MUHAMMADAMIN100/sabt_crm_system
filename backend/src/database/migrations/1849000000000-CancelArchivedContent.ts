import { MigrationInterface, QueryRunner } from 'typeorm';

/** Пометка — у задачи в deletionReason, у карточки в comments; по ней откат. */
export const ARCHIVED_CONTENT_REASON = 'Публикация архивного проекта — отменена 17.12.2026';

/**
 * Запланированная карточка (не сторис — их отменила 1848) в архивном проекте
 * (ci — карточка, p — проект). Только «запланировано»: на 17.12.2026 других
 * незакрытых статусов у таких карточек нет, поэтому откат возвращает ровно
 * «запланировано».
 */
const ARCHIVED_CONTENT_CARD = `ci."contentType"::text IS DISTINCT FROM 'story'
     AND ci.status::text = 'planned'
     AND (p."isArchived" OR p.status::text = 'archived')`;

/**
 * Владелец 17.12.2026: «рилсы с постами тоже отмени». После сторис в архивных
 * проектах остались запланированные рилсы (~141), посты (~81) и 1 дизайн —
 * по проектам, которые уже не ведём. Их задачи-копии висели «новыми».
 *
 * Разово отменяем такие карточки и их незакрытые копии. Ничего не удаляем:
 * у копии пометка в deletionReason, у карточки — строкой в comments; down()
 * возвращает их «новыми»/«запланированными». Сначала копии (их ищем по ещё
 * не отменённой карточке), потом карточки. Повторный запуск пустой.
 */
export const CANCEL_ARCHIVED_CONTENT_COPIES_SQL = `
  UPDATE tasks t
     SET status = 'cancelled',
         "deletionReason" = '${ARCHIVED_CONTENT_REASON}',
         "updatedAt" = (now() AT TIME ZONE 'UTC')
    FROM content_plan_items ci
    JOIN projects p ON p.id = ci."projectId"
   WHERE ci."taskId" = t.id
     AND ${ARCHIVED_CONTENT_CARD}
     AND t.status::text IN ('new', 'in_progress')`;

export const CANCEL_ARCHIVED_CONTENT_CARDS_SQL = `
  UPDATE content_plan_items ci
     SET status = 'cancelled',
         comments = CASE WHEN COALESCE(ci.comments, '') = '' THEN '${ARCHIVED_CONTENT_REASON}'
                         ELSE ci.comments || chr(10) || '${ARCHIVED_CONTENT_REASON}' END,
         "updatedAt" = (now() AT TIME ZONE 'UTC')
    FROM projects p
   WHERE p.id = ci."projectId"
     AND ${ARCHIVED_CONTENT_CARD}`;

export class CancelArchivedContent1849000000000 implements MigrationInterface {
  name = 'CancelArchivedContent1849000000000';

  async up(q: QueryRunner): Promise<void> {
    for (const t of ['tasks', 'content_plan_items', 'projects']) {
      if (!(await q.hasTable(t))) return;
    }
    await q.query(CANCEL_ARCHIVED_CONTENT_COPIES_SQL);
    await q.query(CANCEL_ARCHIVED_CONTENT_CARDS_SQL);
  }

  // Назад — по пометке.
  async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE content_plan_items
          SET status = 'planned',
              comments = NULLIF(btrim(replace(comments, $1, ''), chr(10) || ' '), '')
        WHERE status::text = 'cancelled' AND comments LIKE '%' || $1 || '%'`,
      [ARCHIVED_CONTENT_REASON],
    );
    await q.query(
      `UPDATE tasks SET status = 'new', "deletionReason" = NULL
        WHERE status::text = 'cancelled' AND "deletionReason" = $1`,
      [ARCHIVED_CONTENT_REASON],
    );
  }
}
