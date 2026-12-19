import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * База клиентов Sabt (19.12.2026, docs/SABT_CLIENTS_SPEC.md §1 п.1).
 *
 * Владелец 19.12.2026: у «Базы клиентов» две базы — «База WeBrand» (нынешняя)
 * и «База Sabt» (клиенты-застройщики проекта Sabt, с нуля). Таблица одна —
 * client_leads, новая колонка base: 'webrand' (по умолчанию — все нынешние
 * клиенты) или 'sabt'. Данные не меняются: колонка с постоянным DEFAULT
 * добавляется без перезаписи таблицы, у всех строк становится 'webrand'.
 * Индекс — под фильтр base, который теперь есть во всех списках и отчётах.
 *
 * Всё IF NOT EXISTS: тот же DDL выполняет ClientsService.onModuleInit, чтобы
 * сервер не падал, если миграция отстала.
 */
export const CLIENT_LEAD_BASE_DDL: string[] = [
  `ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS base varchar(16) NOT NULL DEFAULT 'webrand'`,
  `CREATE INDEX IF NOT EXISTS idx_client_leads_base ON client_leads (base)`,
];

export class ClientLeadBase1853000000000 implements MigrationInterface {
  name = 'ClientLeadBase1853000000000';

  async up(q: QueryRunner): Promise<void> {
    if (!(await q.hasTable('client_leads'))) return;
    for (const sql of CLIENT_LEAD_BASE_DDL) await q.query(sql);
  }

  // Назад — только своё: индекс и колонка (клиенты Sabt при этом смешаются с WeBrand).
  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS idx_client_leads_base`);
    await q.query(`ALTER TABLE IF EXISTS client_leads DROP COLUMN IF EXISTS base`);
  }
}
