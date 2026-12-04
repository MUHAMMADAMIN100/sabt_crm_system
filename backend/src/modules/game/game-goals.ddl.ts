/**
 * «Личное развитие» в игре (05.12.2026) — схема. Выполняет
 * GameGoalsService.onModuleInit; всё IF NOT EXISTS, существующие таблицы не
 * меняются. Новые таблицы ни на что в CRM не влияют.
 *
 * game_goals          — цели развития: автор, название, вид, сколько дней
 *                       до флага, статус и решение основателя.
 * game_goal_checkins  — отметки «сделал сегодня»: одна строка на цель и день
 *                       (первичный ключ goalId + day — второй раз за день не
 *                       запишется даже при двойном нажатии).
 *
 * Опыт за отметки пишется в общую game_events (kind dev_checkin / dev_done),
 * как остальной опыт игры.
 */
export const GAME_GOALS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS game_goals (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     title varchar(80) NOT NULL,
     kind varchar(12) NOT NULL DEFAULT 'personal',
     "targetDays" smallint NOT NULL,
     status varchar(12) NOT NULL DEFAULT 'pending',
     reason varchar(300),
     "decidedBy" uuid,
     "approvedAt" timestamptz,
     "doneAt" timestamptz,
     "createdAt" timestamptz DEFAULT now(),
     "updatedAt" timestamptz DEFAULT now()
   )`,
  // «Мои цели» и лимит открытых целей одного человека.
  `CREATE INDEX IF NOT EXISTS "IDX_game_goals_user" ON game_goals ("userId", status)`,
  // Очередь основателя: только ждущие одобрения.
  `CREATE INDEX IF NOT EXISTS "IDX_game_goals_pending" ON game_goals ("createdAt") WHERE status = 'pending'`,

  `CREATE TABLE IF NOT EXISTS game_goal_checkins (
     "goalId" uuid NOT NULL REFERENCES game_goals(id) ON DELETE CASCADE,
     "userId" uuid NOT NULL,
     day date NOT NULL,
     "createdAt" timestamptz DEFAULT now(),
     PRIMARY KEY ("goalId", day)
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_game_goal_checkins_user" ON game_goal_checkins ("userId", day DESC)`,
];
