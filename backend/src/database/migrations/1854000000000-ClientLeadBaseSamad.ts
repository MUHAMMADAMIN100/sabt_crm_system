import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * «База Sabt» → «База Samad» (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md).
 *
 * Владелец 19.12.2026: «это уже не база Sabt, а база Samad» — база
 * клиентов-застройщиков принадлежит проекту Samad. Вторая база жила под
 * именем Sabt несколько часов; переименовываем и данные:
 *  - client_leads.base 'sabt' → 'samad' (клиенты, если их уже завели);
 *  - выданное право 'sabt.clients' → 'samad.clients' в users.extraPermissions
 *    и users.deniedPermissions (jsonb-списки): порядок ключей сохраняется,
 *    повтор ключа не создаётся.
 * Ничего не удаляется. Повторный запуск ничего не меняет.
 *
 * ВАЖНО (авария 19.12.2026): наружу — только класс миграции. TypeORM при старте
 * берёт из файла миграции КАЖДУЮ экспортированную функцию как миграцию и падает
 * на имени без метки времени — сервер не поднимается. Первая версия этого файла
 * экспортировала renameLeadBaseSql и уронила сервер на 7 минут. Проверка —
 * database/migration-files.spec.ts.
 */
function renameLeadBaseSql(from: string, to: string): { leads: string; users: string[] } {
  const perm = (b: string) => `${b}.clients`;
  return {
    leads: `UPDATE client_leads SET base = '${to}' WHERE base = '${from}'`,
    users: ['extraPermissions', 'deniedPermissions'].map(col => `
      UPDATE users SET "${col}" = (
        SELECT COALESCE(jsonb_agg(k ORDER BY i), '[]'::jsonb) FROM (
          SELECT DISTINCT ON (k) k, i FROM (
            SELECT CASE WHEN x = '${perm(from)}' THEN '${perm(to)}' ELSE x END AS k, i
              FROM jsonb_array_elements_text("${col}") WITH ORDINALITY AS t(x, i)
          ) a ORDER BY k, i
        ) b
      )
      WHERE jsonb_typeof("${col}") = 'array' AND "${col}" ? '${perm(from)}'`),
  };
}

async function run(q: QueryRunner, from: string, to: string): Promise<void> {
  const sql = renameLeadBaseSql(from, to);
  if (await q.hasTable('client_leads')) await q.query(sql.leads);
  if (!(await q.hasTable('users'))) return;
  // Колонки прав добавляет AuthService.onModuleInit — уже после миграций: на
  // чистой базе их может ещё не быть.
  const cols = ['extraPermissions', 'deniedPermissions'];
  for (let k = 0; k < cols.length; k++) {
    if (await q.hasColumn('users', cols[k])) await q.query(sql.users[k]);
  }
}

export class ClientLeadBaseSamad1854000000000 implements MigrationInterface {
  name = 'ClientLeadBaseSamad1854000000000';

  async up(q: QueryRunner): Promise<void> {
    await run(q, 'sabt', 'samad');
  }

  // Назад — те же правки обратно.
  async down(q: QueryRunner): Promise<void> {
    await run(q, 'samad', 'sabt');
  }
}
