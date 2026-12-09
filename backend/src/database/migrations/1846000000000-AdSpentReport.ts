import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Отчёт по рекламе в «СММ → Контроль» (09.12.2026, просьба владельца): у
 * рекламной кампании проекта кроме дат и суммы запуска есть «Потрачено» и
 * «Итог» своими словами, а также кто и когда внёс отчёт. Таблица project_ads
 * та же, что у Telegram-помощника. Существующие данные не меняются; ту же
 * схему выполняет ProjectAdsService.onModuleInit (IF NOT EXISTS).
 */
export class AdSpentReport1846000000000 implements MigrationInterface {
  name = 'AdSpentReport1846000000000';

  async up(q: QueryRunner): Promise<void> {
    if (!(await q.hasTable('project_ads'))) return;
    await q.query(`ALTER TABLE project_ads ADD COLUMN IF NOT EXISTS "spent" numeric(15,2) NULL`);
    await q.query(`ALTER TABLE project_ads ADD COLUMN IF NOT EXISTS "result" text NULL`);
    await q.query(`ALTER TABLE project_ads ADD COLUMN IF NOT EXISTS "reportedAt" timestamptz NULL`);
    await q.query(`ALTER TABLE project_ads ADD COLUMN IF NOT EXISTS "reportedById" uuid NULL`);
  }

  // Колонки с отчётами назад не убираем: откат кода их просто не читает.
  async down(): Promise<void> {}
}
