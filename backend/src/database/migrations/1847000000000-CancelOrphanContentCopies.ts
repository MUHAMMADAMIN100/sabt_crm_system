import { MigrationInterface, QueryRunner } from 'typeorm';

/** Пометка отменённых сирот — по ней их можно найти и вернуть. */
export const ORPHAN_COPY_REASON = 'Копия публикации без карточки контент-плана — отменена 17.12.2026';

/**
 * Владелец 17.12.2026: «сирот тоже отмени». Контент-план к каждой карточке
 * с датой заводил служебную задачу-копию («Reel: …», «Пост: …»). У ~600 копий
 * карточки уже нет (удалили или пересоздали старым кодом — сейчас карточка
 * удаляется вместе с задачей), исполнителя нет, закрыть их «по публикации»
 * нельзя — они висели «новыми» в общем списке задач.
 *
 * Разово отменяем такие копии: название «<тип>: …» (подписи как
 * CONTENT_TYPE_LABEL в content-plan.service.ts), без исполнителя и
 * со-исполнителей, ни одна карточка на неё не ссылается, ещё не закрыта.
 * Ничего не удаляем; каждой ставим deletionReason — по нему их можно найти.
 * Повторный запуск пустой: отменённые уже не «новые».
 */
export const CANCEL_ORPHAN_COPIES_SQL = `
  UPDATE tasks t
     SET status = 'cancelled',
         "deletionReason" = '${ORPHAN_COPY_REASON}',
         "updatedAt" = (now() AT TIME ZONE 'UTC')
   WHERE t.status::text IN ('new', 'in_progress')
     AND t."assigneeId" IS NULL
     AND t.title ~ '^(Reel|История|Пост|Дизайн|Реклама|Видео|Карусель|Контент): '
     AND NOT EXISTS (SELECT 1 FROM task_assignees ta WHERE ta."taskId" = t.id)
     AND NOT EXISTS (SELECT 1 FROM content_plan_items ci WHERE ci."taskId" = t.id)`;

export class CancelOrphanContentCopies1847000000000 implements MigrationInterface {
  name = 'CancelOrphanContentCopies1847000000000';

  async up(q: QueryRunner): Promise<void> {
    if (!(await q.hasTable('tasks')) || !(await q.hasTable('content_plan_items'))) return;
    await q.query(CANCEL_ORPHAN_COPIES_SQL);
  }

  // Назад — по пометке: снова «новые».
  async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE tasks SET status = 'new', "deletionReason" = NULL
        WHERE status::text = 'cancelled' AND "deletionReason" = $1`,
      [ORPHAN_COPY_REASON],
    );
  }
}
