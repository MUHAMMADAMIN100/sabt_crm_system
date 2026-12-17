/**
 * Задача-копия публикации закрывается вместе с ней — решение владельца
 * 17.12.2026 («да, закрывай копию автоматически при публикации»).
 *
 * Контент-план к каждой карточке с темой и датой заводит служебную задачу
 * («Reel: …», «Пост: …»; ссылка — content_plan_items."taskId"). Раньше её
 * никто не закрывал: к 17.12.2026 в списке задач висело больше тысячи
 * «новых» копий уже вышедших публикаций.
 *
 *  • карточка опубликована → копия «готово», сдана в момент публикации;
 *  • карточка отменена → копия отменена;
 *  • карточку вернули из «опубликовано»/«отменено» в работу → копия снова
 *    «новая». Только при такой смене статуса карточки, не в общей сверке и не
 *    при смене между рабочими статусами: копию, закрытую руками, не открываем.
 *
 * В KPI, целях и профиле копии не считаются (tasks/task-ontime.sql.ts) —
 * от закрытия цифры KPI не меняются.
 *
 * $1 — id карточек (uuid[]) или NULL — все карточки. Колонки времени у задач
 * и карточек — timestamp без пояса, в них UTC; publishedAt — timestamptz.
 */
const NOW_UTC = `(now() AT TIME ZONE 'UTC')`;

/** Время правки = время сдачи: аналитика датирует сданное по updatedAt, и
 *  разовое закрытие старых копий не должно лечь на день выкладки. */
const PUBLISHED_AT = `COALESCE(ci."publishedAt" AT TIME ZONE 'UTC', ci."updatedAt", ${NOW_UTC})`;

export const CLOSE_PUBLISHED_COPIES_SQL = `
  UPDATE tasks t
     SET status = 'done',
         "completedAt" = ${PUBLISHED_AT},
         "updatedAt" = ${PUBLISHED_AT}
    FROM content_plan_items ci
   WHERE ci."taskId" = t.id
     AND ci.status::text = 'published'
     AND t.status::text NOT IN ('done', 'cancelled')
     AND ($1::uuid[] IS NULL OR ci.id = ANY($1::uuid[]))`;

export const CANCEL_COPIES_SQL = `
  UPDATE tasks t
     SET status = 'cancelled',
         "updatedAt" = ${NOW_UTC}
    FROM content_plan_items ci
   WHERE ci."taskId" = t.id
     AND ci.status::text = 'cancelled'
     AND t.status::text NOT IN ('done', 'cancelled')
     AND ($1::uuid[] IS NULL OR ci.id = ANY($1::uuid[]))`;

/** Только по id карточек, у которых сейчас сменили статус. */
export const REOPEN_COPIES_SQL = `
  UPDATE tasks t
     SET status = 'new',
         "completedAt" = NULL,
         "updatedAt" = ${NOW_UTC}
    FROM content_plan_items ci
   WHERE ci."taskId" = t.id
     AND ci.status::text NOT IN ('published', 'cancelled')
     AND t.status::text IN ('done', 'cancelled')
     AND ci.id = ANY($1::uuid[])`;
