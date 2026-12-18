import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3) — доска основателя.
 *
 * business_schemes — сохранённая доска: одна строка id = 'main', сама доска —
 * jsonb как её пишет сайт (последняя запись побеждает).
 * business_scheme_tasks — какие обычные задачи CRM выданы из схем: задача,
 * схема (id направления на доске) и кнопка, с которой выдана. Задачу удалили —
 * связь уходит вместе с ней.
 *
 * Всё IF NOT EXISTS: SchemesService.onModuleInit выполняет ту же схему, чтобы
 * сервер не падал, если миграция отстала. Существующие таблицы не меняются.
 */
export class Schemes1852000000000 implements MigrationInterface {
  name = 'Schemes1852000000000';

  async up(q: QueryRunner): Promise<void> {
    for (const sql of SCHEMES_DDL) await q.query(sql);
  }

  async down(q: QueryRunner): Promise<void> {
    // Только свои таблицы раздела.
    await q.query(`DROP TABLE IF EXISTS business_scheme_tasks`);
    await q.query(`DROP TABLE IF EXISTS business_schemes`);
  }
}

/** Схема — общая для миграции и SchemesService.onModuleInit. */
export const SCHEMES_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS business_schemes (
     id text PRIMARY KEY,
     board jsonb NOT NULL,
     "updatedAt" timestamptz NOT NULL DEFAULT now(),
     "updatedBy" uuid NULL REFERENCES users(id) ON DELETE SET NULL
   )`,

  `CREATE TABLE IF NOT EXISTS business_scheme_tasks (
     "taskId" uuid PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
     scheme varchar(80) NOT NULL,
     "key" varchar(80) NOT NULL,
     "createdBy" uuid NULL REFERENCES users(id) ON DELETE SET NULL,
     "createdAt" timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS business_scheme_tasks_created_idx ON business_scheme_tasks ("createdAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS business_scheme_tasks_scheme_idx ON business_scheme_tasks (scheme)`,
];
