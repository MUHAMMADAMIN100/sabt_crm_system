import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SMM: первый неполный месяц и день, когда ждём деньги (решение владельца
 * 18.12.2026). У проекта «Финансов» три необязательных поля:
 *  • firstDueDate — «Ждём первую оплату» (дата);
 *  • firstPeriodAmount — сумма за первый неполный месяц;
 *  • payDay — «дальше ждём оплату N-го числа каждого месяца».
 * У существующих проектов все три NULL — суммы и сроки не меняются.
 * Те же колонки создаёт FinanceService.onModuleInit (ADD COLUMN IF NOT EXISTS).
 */
export class SmmFirstPeriod1851000000000 implements MigrationInterface {
  name = 'SmmFirstPeriod1851000000000';

  async up(q: QueryRunner): Promise<void> {
    // На чистой базе таблицу создаёт FinanceService.onModuleInit.
    if (!(await q.hasTable('finance_projects'))) return;
    await q.query(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "firstDueDate" date`);
    await q.query(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "firstPeriodAmount" numeric(15,2)`);
    await q.query(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "payDay" smallint`);
  }

  async down(q: QueryRunner): Promise<void> {
    if (!(await q.hasTable('finance_projects'))) return;
    await q.query(`ALTER TABLE finance_projects DROP COLUMN IF EXISTS "payDay"`);
    await q.query(`ALTER TABLE finance_projects DROP COLUMN IF EXISTS "firstPeriodAmount"`);
    await q.query(`ALTER TABLE finance_projects DROP COLUMN IF EXISTS "firstDueDate"`);
  }
}
