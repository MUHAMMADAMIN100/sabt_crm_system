import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Журнал ошибок CRM и отзывы сотрудников (решение владельца 03.12.2026).
 *
 * crm_error_logs — ошибки сайта и сервера: одна строка на «отпечаток»
 * (источник + текст + место), повторы увеличивают count. Новая ошибка —
 * сообщение основателю в Telegram.
 * crm_feedback — кнопка «Сообщить о проблеме» на каждой странице: текст
 * сотрудника, где он был (страница, заголовок, последние страницы, размер
 * экрана, версия сайта) и необязательный скриншот.
 *
 * Всё IF NOT EXISTS: CrmFeedbackService.onModuleInit дублирует схему, чтобы
 * сервер не падал, если миграция отстала. Существующие таблицы не меняются.
 */
export class CrmFeedback1842000000000 implements MigrationInterface {
  name = 'CrmFeedback1842000000000';

  async up(q: QueryRunner): Promise<void> {
    for (const sql of CRM_FEEDBACK_DDL) await q.query(sql);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS crm_feedback`);
    await q.query(`DROP TABLE IF EXISTS crm_error_logs`);
  }
}

/** Схема — общая для миграции и CrmFeedbackService.onModuleInit. */
export const CRM_FEEDBACK_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS crm_error_logs (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     fingerprint varchar(64) NOT NULL UNIQUE,
     source varchar(10) NOT NULL,
     kind varchar(40) NOT NULL DEFAULT 'error',
     message text NOT NULL,
     stack text NULL,
     path varchar(500) NULL,
     method varchar(10) NULL,
     status smallint NULL,
     "userId" uuid NULL,
     "userName" varchar(200) NULL,
     "userAgent" varchar(300) NULL,
     "appVersion" varchar(64) NULL,
     meta jsonb NOT NULL DEFAULT '{}',
     count integer NOT NULL DEFAULT 1,
     "firstAt" timestamptz NOT NULL DEFAULT now(),
     "lastAt" timestamptz NOT NULL DEFAULT now(),
     "resolvedAt" timestamptz NULL,
     "notifiedAt" timestamptz NULL
   )`,
  `CREATE INDEX IF NOT EXISTS crm_error_logs_last_idx ON crm_error_logs ("lastAt" DESC)`,

  `CREATE TABLE IF NOT EXISTS crm_feedback (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NULL REFERENCES users(id) ON DELETE SET NULL,
     "userName" varchar(200) NULL,
     "userRole" varchar(40) NULL,
     kind varchar(16) NOT NULL DEFAULT 'idea',
     text text NOT NULL,
     status varchar(16) NOT NULL DEFAULT 'new',
     "ownerNote" text NULL,
     context jsonb NOT NULL DEFAULT '{}',
     image text NULL,
     "createdAt" timestamptz NOT NULL DEFAULT now(),
     "updatedAt" timestamptz NOT NULL DEFAULT now(),
     "resolvedAt" timestamptz NULL
   )`,
  `CREATE INDEX IF NOT EXISTS crm_feedback_status_idx ON crm_feedback (status, "createdAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS crm_feedback_user_idx ON crm_feedback ("userId", "createdAt" DESC)`,
];
