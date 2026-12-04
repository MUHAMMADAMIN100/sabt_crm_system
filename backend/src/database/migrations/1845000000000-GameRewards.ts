import { MigrationInterface, QueryRunner } from 'typeorm';
import { addEnumValues } from '../migration-helpers';
import { GAME_REWARDS_DDL, GAME_REWARD_NOTIFICATION_TYPES } from '../../modules/game/game-rewards.ddl';

/**
 * «Игра» v3 — магазин наград без денег (05.12.2026, отзыв владельца п.11).
 *
 * game_reward_claims — заявки сотрудников на награды за игровые монеты; решает основатель.
 * game_purchases — здания и декор за монеты в своём городе (05.12.2026, уникально на человека
 * и позицию); game_coin_peaks — заработанные из опыта монеты сезона (не пропадают, если опыт
 * пересчитался вниз). Обе — из GAME_REWARDS_DDL. Обмена монет на деньги нет (п.15).
 * Плюс типы уведомлений game_reward (основателю) и game_reward_decided (сотруднику).
 *
 * Схема — IF NOT EXISTS, ту же выполняет GameRewardsService.onModuleInit. В «Финансы»,
 * зарплату, KPI и «Смены» ничего не пишется.
 */
export class GameRewards1845000000000 implements MigrationInterface {
  name = 'GameRewards1845000000000';

  async up(q: QueryRunner): Promise<void> {
    for (const sql of GAME_REWARDS_DDL) await q.query(sql);
    if (await q.hasTable('notifications')) {
      await addEnumValues(q, 'notifications', 'type', GAME_REWARD_NOTIFICATION_TYPES);
    }
  }

  async down(): Promise<void> {
    // Откат не удаляет заявки на награды — это история команды. Таблица новая и ни на что
    // не влияет; значения enum в Postgres не удаляются — они безвредны.
  }
}
