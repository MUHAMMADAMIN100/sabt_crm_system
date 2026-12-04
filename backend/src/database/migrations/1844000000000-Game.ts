import { MigrationInterface, QueryRunner } from 'typeorm';
import { addEnumValues } from '../migration-helpers';

/**
 * «Игра» — городок-стратегия поверх CRM (04.12.2026, docs/GAME_SPEC.md §3).
 *
 * game_settings   — настройки основателя по ключам: 'world' (бизнесы, здания,
 *                   дороги, ручные цифры), 'citadel' (счёт фонда, сумма,
 *                   уровень, уровни), 'start' (дата начала игры).
 * game_task_links — задача CRM, закреплённая за зданием бизнеса («закрепить»):
 *                   сколько времени и сколько единиц плана она даст.
 * game_user_state — сундуки, украшения, когда последний раз восстанавливали серию
 *                   и выбранная внешность с полом (look; null — по умолчанию из id и роли).
 * game_events     — похвала основателя, открытый сундук, улучшение Цитадели,
 *                   новый уровень (лента главного города).
 * ai_usage        — одна строка на запрос к ИИ-помощнику («свет» в доме).
 *
 * Кирпичи, кристаллы и опыт НЕ хранятся — считаются из CRM при чтении.
 * game_fact_requests — заявки «сделали результат» (05.12.2026): мэр или основатель
 *                   подтверждает, цифра здания растёт. v3: ещё «изучил» и «идея» (kind),
 *                   title, link, задача из идеи, опыт автору.
 * game_user_state.props (v3) — свойства / оснащение человека, отметки основателя.
 * Плюс типы уведомлений: game_praise, game_levelup, game_citadel, game_request (05.12.2026).
 *
 * Всё IF NOT EXISTS: GameService.onModuleInit дублирует эту схему, чтобы
 * сервер не падал, если миграция отстала. Существующие таблицы не меняются.
 */
export class Game1844000000000 implements MigrationInterface {
  name = 'Game1844000000000';

  async up(q: QueryRunner): Promise<void> {
    for (const sql of GAME_DDL) await q.query(sql);
    if (await q.hasTable('notifications')) {
      await addEnumValues(q, 'notifications', 'type', GAME_NOTIFICATION_TYPES);
    }
  }

  async down(): Promise<void> {
    // 04.12.2026: откат НЕ удаляет таблицы игры — в них настройки основателя,
    // сундуки и похвала. Таблицы новые и ни на что не влияют; если они
    // действительно не нужны — убрать вручную. Значения enum в Postgres
    // не удаляются — они безвредны.
  }
}

/** Новые типы уведомлений «Игры» (то же — в enum NotificationType). */
export const GAME_NOTIFICATION_TYPES = ['game_praise', 'game_levelup', 'game_citadel', 'game_request'];

/** Схема модуля — общая для миграции и GameService.onModuleInit. */
export const GAME_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS game_settings (
     key varchar(40) PRIMARY KEY,
     value jsonb NOT NULL DEFAULT '{}',
     "updatedAt" timestamptz DEFAULT now()
   )`,

  `CREATE TABLE IF NOT EXISTS game_task_links (
     "taskId" uuid PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
     "townId" varchar(40) NOT NULL,
     "buildingId" varchar(40) NOT NULL,
     amount numeric(6,1) NOT NULL,
     unit varchar(1) NOT NULL DEFAULT 'h',
     units numeric(8,1) NOT NULL DEFAULT 1,
     "createdAt" timestamptz DEFAULT now()
   )`,

  `CREATE TABLE IF NOT EXISTS game_user_state (
     "userId" uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     chests jsonb NOT NULL DEFAULT '{}',
     decorations jsonb NOT NULL DEFAULT '[]',
     "restoreUsedAt" timestamptz,
     look jsonb,
     "updatedAt" timestamptz DEFAULT now()
   )`,
  // Последний уровень, о котором человеку уже сказали (04.12.2026): вырос —
  // событие levelup, колокольчик и Telegram. NULL — ещё не смотрели, без поздравления.
  `ALTER TABLE game_user_state ADD COLUMN IF NOT EXISTS "lastLevel" smallint`,

  `CREATE TABLE IF NOT EXISTS game_events (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid REFERENCES users(id) ON DELETE CASCADE,
     "actorId" uuid,
     kind varchar(20) NOT NULL,
     amount numeric(12,1),
     text varchar(300),
     meta jsonb NOT NULL DEFAULT '{}',
     "createdAt" timestamptz DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_game_events_created" ON game_events ("createdAt" DESC)`,
  // Похвала и события одного человека («Мой город») — без полного просмотра ленты.
  `CREATE INDEX IF NOT EXISTS "IDX_game_events_user" ON game_events ("userId", "createdAt" DESC)`,

  `CREATE TABLE IF NOT EXISTS ai_usage (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL,
     "createdAt" timestamptz DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_ai_usage_user" ON ai_usage ("userId", "createdAt" DESC)`,

  // 05.12.2026: заявки «сделали результат» — сотрудник сообщает, что цифра здания выросла,
  // мэр бизнеса (или основатель) подтверждает. Новая таблица, ни на что не влияет.
  `CREATE TABLE IF NOT EXISTS game_fact_requests (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "townId" varchar(40) NOT NULL,
     "buildingId" varchar(40) NOT NULL,
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     delta numeric(14,1) NOT NULL,
     note varchar(300) NOT NULL DEFAULT '',
     status varchar(10) NOT NULL DEFAULT 'pending',
     reason varchar(300),
     "decidedBy" uuid,
     "decidedAt" timestamptz,
     "createdAt" timestamptz DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_game_fact_requests_status_town" ON game_fact_requests (status, "townId")`,

  // v3 (05.12.2026, отзыв владельца). Только ADD COLUMN IF NOT EXISTS — старые строки не меняются.
  // Свойства / оснащение человека: отметки основателя { [propId]: { has, note, at, by } }.
  `ALTER TABLE game_user_state ADD COLUMN IF NOT EXISTS props jsonb`,
  // Заявки по бизнесу трёх видов: result («сделали результат»), learning («изучил»), idea («идея»).
  // У learning / idea здания может не быть — buildingId = ''.
  `ALTER TABLE game_fact_requests ADD COLUMN IF NOT EXISTS kind varchar(10) NOT NULL DEFAULT 'result'`,
  `ALTER TABLE game_fact_requests ADD COLUMN IF NOT EXISTS title varchar(120) NOT NULL DEFAULT ''`,
  `ALTER TABLE game_fact_requests ADD COLUMN IF NOT EXISTS link varchar(500)`,
  `ALTER TABLE game_fact_requests ADD COLUMN IF NOT EXISTS "taskId" uuid`,
  `ALTER TABLE game_fact_requests ADD COLUMN IF NOT EXISTS xp smallint`,
  // Бонусы ремесла и цели бизнеса идемпотентны: один ключ — одно событие.
  `CREATE INDEX IF NOT EXISTS "IDX_game_events_key" ON game_events ((meta->>'key')) WHERE meta ? 'key'`,
  // v3 (ревью): цель месяца и бонус ремесла — строго одно событие на ключ, даже при параллельных
  // запросах (вставка — ON CONFLICT DO NOTHING). С начала сезона v3: старые строки не мешают.
  `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_game_events_kind_key" ON game_events (kind, (meta->>'key'))
     WHERE kind IN ('goal', 'craft') AND meta ? 'key' AND "createdAt" >= '2026-12-05 00:00:00+05'`,
];
