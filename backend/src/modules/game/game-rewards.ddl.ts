/**
 * «Игра» v3 — схема магазина наград (05.12.2026, LOGIC.md §5). Общая для миграции
 * 1845000000000-GameRewards и GameRewardsService.onModuleInit: всё IF NOT EXISTS,
 * существующие таблицы не меняются. Денег здесь нет: price — цена в игровых монетах.
 *
 * game_reward_claims — заявки «хочу награду»: pending (монеты заморожены) → approved
 *   (вручено) | rejected (отказ, монеты вернулись) | cancelled (отменил сам).
 * Каталог и цели-копилки — в game_settings ('rewards', 'reward_goals'), бонусы монетами —
 * game_events kind='coins' (varchar, без миграции).
 *
 * Владелец 05.12.2026 — ещё два способа потратить монеты:
 * game_purchases — здания и декор в своём городе: списание сразу, каждая позиция один раз
 *   (уникально userId+itemId — двойного списания нет). Каталог — game_settings 'shop'.
 * game_coin_exchanges — обмен монет на бонус по курсу основателя (game_settings 'coinRate'):
 *   pending (монеты заморожены, у человека не больше одной) → approved | rejected (вернулись).
 *   som — сколько выплатит основатель сам; в «Финансы» и зарплату не пишется.
 */
export const GAME_REWARDS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS game_reward_claims (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     "rewardId" varchar(40) NOT NULL,
     "rewardName" varchar(60) NOT NULL,
     icon varchar(10) NOT NULL DEFAULT 'gift',
     price int NOT NULL,
     note varchar(200) NOT NULL DEFAULT '',
     status varchar(10) NOT NULL DEFAULT 'pending',
     reason varchar(200),
     "when" varchar(60),
     "decidedBy" uuid,
     "decidedAt" timestamptz,
     "createdAt" timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS "IDX_game_reward_claims_user" ON game_reward_claims ("userId", "createdAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "IDX_game_reward_claims_status" ON game_reward_claims (status, "createdAt")`,
  `CREATE TABLE IF NOT EXISTS game_purchases (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     "itemId" varchar(40) NOT NULL,
     name varchar(60) NOT NULL,
     kind varchar(10) NOT NULL DEFAULT 'building',
     style varchar(20) NOT NULL,
     price int NOT NULL,
     "createdAt" timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_game_purchases_user_item" ON game_purchases ("userId", "itemId")`,
  `CREATE TABLE IF NOT EXISTS game_coin_exchanges (
     id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
     "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     coins int NOT NULL,
     "coinsPerUnit" int NOT NULL,
     "unitSom" int NOT NULL,
     som int NOT NULL,
     status varchar(10) NOT NULL DEFAULT 'pending',
     reason varchar(200),
     "decidedBy" uuid,
     "decidedAt" timestamptz,
     "createdAt" timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_game_coin_exchanges_pending" ON game_coin_exchanges ("userId") WHERE status = 'pending'`,
  `CREATE INDEX IF NOT EXISTS "IDX_game_coin_exchanges_status" ON game_coin_exchanges (status, "createdAt")`,
];

/** Типы уведомлений (то же — в enum NotificationType): основателю — заявка, сотруднику — решение. */
export const GAME_REWARD_NOTIFICATION_TYPES = ['game_reward', 'game_reward_decided'];
