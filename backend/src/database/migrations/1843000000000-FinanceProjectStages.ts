import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Этапы проекта разработки (решение владельца 03.12.2026): у проекта кроме
 * основного договора бывают доработки со своим названием и суммой.
 * finance_projects.stages — список этапов, finance_planned_payments."stageId" —
 * к какому этапу относится часть оплаты (пусто — основной договор).
 * Существующие данные не меняются.
 */
export class FinanceProjectStages1843000000000 implements MigrationInterface {
  name = 'FinanceProjectStages1843000000000';

  async up(q: QueryRunner): Promise<void> {
    // На чистой базе таблицы создаёт FinanceService.onModuleInit.
    if (await q.hasTable('finance_projects')) {
      await q.query(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "stages" jsonb NULL`);
    }
    if (await q.hasTable('finance_planned_payments')) {
      await q.query(`ALTER TABLE finance_planned_payments ADD COLUMN IF NOT EXISTS "stageId" varchar(40) NULL`);
    }
  }

  async down(q: QueryRunner): Promise<void> {
    if (await q.hasTable('finance_planned_payments')) {
      await q.query(`ALTER TABLE finance_planned_payments DROP COLUMN IF EXISTS "stageId"`);
    }
    if (await q.hasTable('finance_projects')) {
      await q.query(`ALTER TABLE finance_projects DROP COLUMN IF EXISTS "stages"`);
    }
  }
}
