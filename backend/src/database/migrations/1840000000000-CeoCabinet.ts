import { MigrationInterface, QueryRunner } from 'typeorm';
import { addEnumValues } from '../migration-helpers';

/**
 * «Кабинет CEO» (28.11.2026, docs/CEO_SPEC.md §3): все 10 таблиц модуля
 * сразу — неделя, приоритеты, настройки (этап 1), компетенции, журнал
 * развития, обзоры (этап 2), опрос команды (этап 3), чтобы следующие этапы
 * обошлись без новой схемы. Плюс пять типов уведомлений.
 *
 * Всё IF NOT EXISTS: CeoService.onModuleInit дублирует эту схему, чтобы
 * сервер не падал, если миграция отстала. Существующие таблицы не меняются.
 */
export class CeoCabinet1840000000000 implements MigrationInterface {
  name = 'CeoCabinet1840000000000';

  async up(q: QueryRunner): Promise<void> {
    for (const sql of CEO_DDL) await q.query(sql);
    if (await q.hasTable('notifications')) {
      await addEnumValues(q, 'notifications', 'type', CEO_NOTIFICATION_TYPES);
    }
  }

  async down(q: QueryRunner): Promise<void> {
    // Значения enum в Postgres не удаляются — оставляем, они безвредны.
    await q.query(`DROP TABLE IF EXISTS ceo_survey_responses`);
    await q.query(`DROP TABLE IF EXISTS ceo_survey_participants`);
    await q.query(`DROP TABLE IF EXISTS ceo_surveys`);
    await q.query(`DROP TABLE IF EXISTS ceo_reviews`);
    await q.query(`DROP TABLE IF EXISTS ceo_learning`);
    await q.query(`DROP TABLE IF EXISTS ceo_competency_ratings`);
    await q.query(`DROP TABLE IF EXISTS ceo_competencies`);
    await q.query(`DROP TABLE IF EXISTS ceo_week_priorities`);
    await q.query(`DROP TABLE IF EXISTS ceo_weeks`);
    await q.query(`DROP TABLE IF EXISTS ceo_settings`);
  }
}

export const CEO_NOTIFICATION_TYPES = ['ceo_plan', 'ceo_checkin', 'ceo_review', 'ceo_survey', 'ceo_survey_results'];

/** Схема модуля — общая для миграции и CeoService.onModuleInit. */
export const CEO_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS ceo_settings (
     "userId" uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     norms jsonb NOT NULL DEFAULT '{}',
     reminders jsonb NOT NULL DEFAULT '{}',
     "updatedAt" timestamptz NOT NULL DEFAULT now()
   )`,

  `CREATE TABLE IF NOT EXISTS ceo_weeks (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     "weekStart" date NOT NULL,
     status varchar(12) NOT NULL DEFAULT 'plan',
     "strategyHoursPlan" numeric(4,1) NULL,
     "strategyHours" numeric(4,1) NULL,
     "workHours" numeric(4,1) NULL,
     "oneOnOneHeld" smallint NULL,
     "oneOnOnePlanned" smallint NULL,
     delegated smallint NULL,
     fires smallint NULL,
     "learningHours" numeric(4,1) NULL,
     "mentorMeetings" smallint NULL,
     energy smallint NULL,
     "sleepHours" numeric(3,1) NULL,
     win text NULL,
     lesson text NULL,
     "stopDoing" text NULL,
     "nextFocus" text NULL,
     "autoValues" jsonb NOT NULL DEFAULT '{}',
     "manualFields" text[] NOT NULL DEFAULT '{}',
     "leaderIndex" smallint NULL,
     "growthIndex" smallint NULL,
     "normsSnapshot" jsonb NULL,
     "submittedAt" timestamptz NULL,
     "createdAt" timestamptz NOT NULL DEFAULT now(),
     "updatedAt" timestamptz NOT NULL DEFAULT now(),
     CONSTRAINT "UQ_ceo_weeks_user_week" UNIQUE ("userId", "weekStart")
   )`,

  `CREATE TABLE IF NOT EXISTS ceo_week_priorities (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "weekId" uuid NOT NULL REFERENCES ceo_weeks(id) ON DELETE CASCADE,
     position smallint NOT NULL,
     title varchar(200) NOT NULL,
     "keyResultId" uuid NULL REFERENCES goal_key_results(id) ON DELETE SET NULL,
     "taskId" uuid NULL REFERENCES tasks(id) ON DELETE SET NULL,
     done boolean NOT NULL DEFAULT false,
     "doneAt" timestamptz NULL,
     "carryCount" smallint NOT NULL DEFAULT 0,
     CONSTRAINT "UQ_ceo_week_priorities_pos" UNIQUE ("weekId", position)
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_ceo_week_priorities_task" ON ceo_week_priorities ("taskId")`,

  `CREATE TABLE IF NOT EXISTS ceo_competencies (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     title varchar(120) NOT NULL,
     target smallint NOT NULL DEFAULT 8,
     plan text NULL,
     metric text NULL,
     "dueDate" date NULL,
     status varchar(16) NOT NULL DEFAULT 'not_started',
     "sortOrder" int NOT NULL DEFAULT 0,
     "archivedAt" timestamptz NULL,
     "createdAt" timestamptz NOT NULL DEFAULT now(),
     "updatedAt" timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_ceo_competencies_user" ON ceo_competencies ("userId")`,

  `CREATE TABLE IF NOT EXISTS ceo_competency_ratings (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "competencyId" uuid NOT NULL REFERENCES ceo_competencies(id) ON DELETE CASCADE,
     ym varchar(7) NOT NULL,
     score smallint NOT NULL,
     comment text NULL,
     CONSTRAINT "UQ_ceo_competency_ratings_ym" UNIQUE ("competencyId", ym)
   )`,

  `CREATE TABLE IF NOT EXISTS ceo_learning (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     date date NOT NULL,
     kind varchar(12) NOT NULL,
     title varchar(200) NOT NULL,
     hours numeric(4,1) NULL,
     finished boolean NOT NULL DEFAULT false,
     "competencyId" uuid NULL REFERENCES ceo_competencies(id) ON DELETE SET NULL,
     takeaway text NULL,
     "createdAt" timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_ceo_learning_user_date" ON ceo_learning ("userId", date)`,

  `CREATE TABLE IF NOT EXISTS ceo_reviews (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     period varchar(8) NOT NULL,
     "periodKey" varchar(7) NOT NULL,
     snapshot jsonb NOT NULL DEFAULT '{}',
     manual jsonb NOT NULL DEFAULT '{}',
     growth text NULL,
     lesson text NULL,
     "nextFocus" text NULL,
     "closedAt" timestamptz NULL,
     "createdAt" timestamptz NOT NULL DEFAULT now(),
     "updatedAt" timestamptz NOT NULL DEFAULT now(),
     CONSTRAINT "UQ_ceo_reviews_period" UNIQUE ("userId", period, "periodKey")
   )`,

  `CREATE TABLE IF NOT EXISTS ceo_surveys (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "ownerId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     "periodKey" varchar(7) NOT NULL,
     status varchar(8) NOT NULL DEFAULT 'open',
     questions jsonb NOT NULL,
     "invitedCount" int NOT NULL DEFAULT 0,
     "opensAt" timestamptz NOT NULL,
     "closesAt" timestamptz NOT NULL,
     CONSTRAINT "UQ_ceo_surveys_period" UNIQUE ("ownerId", "periodKey")
   )`,

  // Кто ответил — только факт; с ответами не связан ничем (ни id, ни временем).
  `CREATE TABLE IF NOT EXISTS ceo_survey_participants (
     "surveyId" uuid NOT NULL REFERENCES ceo_surveys(id) ON DELETE CASCADE,
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     PRIMARY KEY ("surveyId", "userId")
   )`,

  // Ответы без userId и без времени — анонимность (§2).
  `CREATE TABLE IF NOT EXISTS ceo_survey_responses (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "surveyId" uuid NOT NULL REFERENCES ceo_surveys(id) ON DELETE CASCADE,
     answers jsonb NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_ceo_survey_responses_survey" ON ceo_survey_responses ("surveyId")`,
];
