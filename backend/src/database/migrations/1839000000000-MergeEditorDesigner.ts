import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * «Монтажёр-дизайнер» (18.11.2026, решение владельца): отдельных «Монтажёра»
 * и «Дизайнера» в команде больше нет — монтаж рилсов и макеты постов делает
 * один человек. Роль одна: ключ video_editor, подпись «Монтажёр-дизайнер».
 * Значение designer остаётся в UserRole (и в старом PG-enum, если он ещё
 * есть — удалять значения enum не стоит того), но больше не назначается:
 * auth/roles.helper.ts → assignableRole.
 *
 * Перенос:
 *   1. users: role и secondaryRole designer → video_editor; вторая роль,
 *      совпавшая с основной, снимается (как в RemoveUnusedRoles 1809).
 *      users.role и users."secondaryRole" — varchar(50), схему не меняем.
 *   2. projects.smmData: videoEditorIds и designerIds — теперь один список
 *      «Монтажёр-дизайнер». Где есть хотя бы один из ключей-массивов, оба
 *      становятся объединением без повторов (порядок: сначала монтажёры).
 *      По videoEditorIds раздаётся монтаж, по designerIds — дизайн; так обе
 *      карточки подготовки уходят одному и тому же человеку проекта.
 *   3. Должность текстом, которую видно в интерфейсе: employees.position
 *      (карточка сотрудника) и finance_employees.role («Должность» в
 *      «Финансах»). Ровно «Дизайнер» / «Монтажёр» (и «Монтажер») →
 *      «Монтажёр-дизайнер». Составные («UI/UX Дизайнер», «Видеограф /
 *      Монтажёр») не трогаем — это осознанно вписанный текст.
 *
 * Перед переносом прежние значения сохраняются в таблицы *_backup_1839 —
 * down() возвращает их. Повторный запуск безопасен: снимок делается один раз
 * (IF NOT EXISTS), сам перенос идемпотентен. Удалить снимки можно, когда
 * слияние проверено в работе.
 */
export class MergeEditorDesigner1839000000000 implements MigrationInterface {
  name = 'MergeEditorDesigner1839000000000';

  async up(q: QueryRunner): Promise<void> {
    // ── 1. Роли ────────────────────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS users_roles_backup_1839 AS
        SELECT id, role::text AS role, "secondaryRole"::text AS "secondaryRole", now() AS saved_at
          FROM users
    `);
    await q.query(`UPDATE users SET role = 'video_editor' WHERE role::text = 'designer'`);
    await q.query(`UPDATE users SET "secondaryRole" = 'video_editor' WHERE "secondaryRole"::text = 'designer'`);
    // Вторая роль совпала с основной (монтажёр + дизайнер) — убираем дубль.
    await q.query(`
      UPDATE users SET "secondaryRole" = NULL
       WHERE "secondaryRole" IS NOT NULL AND "secondaryRole"::text = role::text
    `);

    // ── 2. Команда проектов: один список монтажёров-дизайнеров ─────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS projects_crew_backup_1839 AS
        SELECT id, "smmData"->'videoEditorIds' AS "videoEditorIds",
               "smmData"->'designerIds' AS "designerIds", now() AS saved_at
          FROM projects
         WHERE jsonb_typeof("smmData") = 'object'
           AND (jsonb_exists("smmData", 'videoEditorIds') OR jsonb_exists("smmData", 'designerIds'))
    `);
    await q.query(`${CREW_UNION_SQL}
      UPDATE projects p
         SET "smmData" = p."smmData" || jsonb_build_object('videoEditorIds', uni.ids, 'designerIds', uni.ids)
        FROM uni
       WHERE uni.id = p.id
         AND (p."smmData"->'videoEditorIds' IS DISTINCT FROM uni.ids
              OR p."smmData"->'designerIds' IS DISTINCT FROM uni.ids)
    `);

    // ── 3. Должность текстом ───────────────────────────────────────────
    if (await q.hasTable('employees')) {
      await q.query(`
        CREATE TABLE IF NOT EXISTS employees_position_backup_1839 AS
          SELECT id, position, now() AS saved_at
            FROM employees
           WHERE btrim(position) IN (${OLD_TITLES_SQL})
      `);
      await q.query(`UPDATE employees SET position = '${NEW_TITLE}' WHERE btrim(position) IN (${OLD_TITLES_SQL})`);
    }
    if (await q.hasTable('finance_employees')) {
      await q.query(`
        CREATE TABLE IF NOT EXISTS finance_employees_role_backup_1839 AS
          SELECT id, role, now() AS saved_at
            FROM finance_employees
           WHERE btrim(role) IN (${OLD_TITLES_SQL})
      `);
      await q.query(`UPDATE finance_employees SET role = '${NEW_TITLE}' WHERE btrim(role) IN (${OLD_TITLES_SQL})`);
    }
  }

  /** Откат — из снимков, сделанных в up() (таблицы *_backup_1839). Роли и
   *  должности возвращаем только тем, кого перенос мог задеть, чтобы не
   *  затереть правки, сделанные после него. */
  async down(q: QueryRunner): Promise<void> {
    if (await q.hasTable('users_roles_backup_1839')) {
      await q.query(`
        UPDATE users u
           SET role = b.role,
               "secondaryRole" = b."secondaryRole"
          FROM users_roles_backup_1839 b
         WHERE b.id = u.id
           AND (b.role = 'designer' OR b."secondaryRole" = 'designer' OR b."secondaryRole" = b.role)
      `);
    }
    if (await q.hasTable('projects_crew_backup_1839')) {
      // Ключ, которого не было (NULL в снимке), снова убираем.
      await q.query(`
        UPDATE projects p
           SET "smmData" = (p."smmData" - 'videoEditorIds' - 'designerIds')
               || jsonb_strip_nulls(jsonb_build_object('videoEditorIds', b."videoEditorIds", 'designerIds', b."designerIds"))
          FROM projects_crew_backup_1839 b
         WHERE b.id = p.id AND jsonb_typeof(p."smmData") = 'object'
      `);
    }
    if (await q.hasTable('employees_position_backup_1839')) {
      await q.query(`
        UPDATE employees e SET position = b.position
          FROM employees_position_backup_1839 b
         WHERE b.id = e.id AND e.position = '${NEW_TITLE}'
      `);
    }
    if (await q.hasTable('finance_employees_role_backup_1839')) {
      await q.query(`
        UPDATE finance_employees f SET role = b.role
          FROM finance_employees_role_backup_1839 b
         WHERE b.id = f.id AND f.role = '${NEW_TITLE}'
      `);
    }
  }
}

/** Новая должность и старые, которые она заменяет (ровно так, без
 *  составных; «Монтажер» — то же слово без «ё»). */
const NEW_TITLE = 'Монтажёр-дизайнер';
const OLD_TITLES = ['Дизайнер', 'дизайнер', 'Монтажёр', 'монтажёр', 'Монтажер', 'монтажер'];
const OLD_TITLES_SQL = OLD_TITLES.map(t => `'${t}'`).join(', ');

/** CTE uni(id, ids): для проектов, где videoEditorIds или designerIds —
 *  массив, ids = их объединение без повторов и пустых значений, в порядке
 *  первого появления (сначала videoEditorIds, затем designerIds). */
const CREW_UNION_SQL = `
  WITH src AS (
    SELECT p.id,
           (CASE WHEN jsonb_typeof(p."smmData"->'videoEditorIds') = 'array'
                 THEN p."smmData"->'videoEditorIds' ELSE '[]'::jsonb END)
           || (CASE WHEN jsonb_typeof(p."smmData"->'designerIds') = 'array'
                    THEN p."smmData"->'designerIds' ELSE '[]'::jsonb END) AS arr
      FROM projects p
     WHERE jsonb_typeof(p."smmData") = 'object'
       AND (jsonb_typeof(p."smmData"->'videoEditorIds') = 'array'
            OR jsonb_typeof(p."smmData"->'designerIds') = 'array')
  ),
  uni AS (
    SELECT s.id,
           COALESCE((
             SELECT jsonb_agg(d.v ORDER BY d.ord)
               FROM (SELECT e.v, MIN(e.ord) AS ord
                       FROM jsonb_array_elements_text(s.arr) WITH ORDINALITY AS e(v, ord)
                      WHERE e.v IS NOT NULL AND e.v <> ''
                      GROUP BY e.v) d
           ), '[]'::jsonb) AS ids
      FROM src s
  )`;
