import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * История проекта «Финансов» (02.12.2026): каждое изменение карточки —
 * кто, когда, что было и что стало. Записи тарифа хранят месяц, с которого
 * действует новая сумма: прошлые оплаченные циклы SMM — по старому тарифу.
 */
export class FinanceProjectHistory1841000000000 implements MigrationInterface {
  name = 'FinanceProjectHistory1841000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // На чистой базе finance_projects создаёт FinanceService.onModuleInit.
    if (!(await queryRunner.hasTable('finance_projects'))) return;
    await queryRunner.query(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "history" jsonb NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('finance_projects'))) return;
    await queryRunner.query(`ALTER TABLE finance_projects DROP COLUMN IF EXISTS "history"`);
  }
}
