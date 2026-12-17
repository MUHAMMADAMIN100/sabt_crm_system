import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Оплата SMM вперёд на несколько месяцев со скидкой (решение владельца
 * 17.12.2026). У плановой оплаты появляются скидка месяца (discount) и признак
 * предоплаты (prepay). Существующие строки получают 0 и false — их суммы и
 * статусы не меняются.
 */
export class SmmPrepay1850000000000 implements MigrationInterface {
  name = 'SmmPrepay1850000000000';

  async up(q: QueryRunner): Promise<void> {
    // На чистой базе таблицу создаёт FinanceService.onModuleInit.
    if (!(await q.hasTable('finance_planned_payments'))) return;
    await q.query(`ALTER TABLE finance_planned_payments ADD COLUMN IF NOT EXISTS discount numeric(15,2) NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE finance_planned_payments ADD COLUMN IF NOT EXISTS prepay boolean NOT NULL DEFAULT false`);
  }

  async down(q: QueryRunner): Promise<void> {
    if (!(await q.hasTable('finance_planned_payments'))) return;
    await q.query(`ALTER TABLE finance_planned_payments DROP COLUMN IF EXISTS prepay`);
    await q.query(`ALTER TABLE finance_planned_payments DROP COLUMN IF EXISTS discount`);
  }
}
