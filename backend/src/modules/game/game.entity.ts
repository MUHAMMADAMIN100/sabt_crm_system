import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { NpcLook } from './game.types';

/**
 * «Игра» (04.12.2026, docs/GAME_SPEC.md §3): настройки, связи задач со
 * зданиями, состояние игрока, события и журнал запросов к ИИ. Таблицы создаёт
 * миграция 1844000000000-Game (и дублирует GameService.onModuleInit). Связи —
 * простые uuid, внешние ключи живут в миграции (как у «Кабинета CEO»).
 *
 * Кирпичи, кристаллы и опыт здесь НЕ хранятся — считаются из CRM при чтении.
 */

/** numeric из Postgres приходит строкой — отдаём числом. */
const numeric = {
  to: (v: number | null | undefined) => v,
  from: (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v)),
};

/** Настройки основателя по ключам: 'world', 'citadel', 'start' (game-defaults.ts). */
@Entity('game_settings')
export class GameSetting {
  @PrimaryColumn({ type: 'varchar', length: 40 })
  key: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  value: any;

  @UpdateDateColumn({ type: 'timestamptz', nullable: true })
  updatedAt: Date | null;
}

/** Задача CRM, закреплённая за зданием бизнеса («закрепить» в городе бизнеса). */
@Entity('game_task_links')
export class GameTaskLink {
  @PrimaryColumn('uuid')
  taskId: string;

  @Column({ type: 'varchar', length: 40 })
  townId: string;

  @Column({ type: 'varchar', length: 40 })
  buildingId: string;

  /** Сколько займёт: число часов или дней (см. unit). */
  @Column({ type: 'numeric', precision: 6, scale: 1, transformer: numeric })
  amount: number;

  /** 'h' — часы, 'd' — рабочие дни (8 ч). */
  @Column({ type: 'varchar', length: 1, default: 'h' })
  unit: 'h' | 'd';

  /** Сколько единиц плана здания даст задача. */
  @Column({ type: 'numeric', precision: 8, scale: 1, default: 1, transformer: numeric })
  units: number;

  @CreateDateColumn({ type: 'timestamptz', nullable: true })
  createdAt: Date | null;
}

/** Личное состояние игрока: сундуки по дням, украшения, восстановление серии. */
@Entity('game_user_state')
export class GameUserState {
  @PrimaryColumn('uuid')
  userId: string;

  /** { 'YYYY-MM-DD': true } — в какие дни сундук уже открыт. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  chests: Record<string, any>;

  /** Полученные украшения (названия). */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  decorations: string[];

  /** Когда последний раз «спасли» серию (раз в неделю). */
  @Column({ type: 'timestamptz', nullable: true })
  restoreUsedAt: Date | null;

  /** Внешность и пол, выбранные человеком (04.12.2026: в ТЗ пол «из настройки
   *  внешности», а хранить её было негде). null — defaultLook() и guessGender(). */
  @Column({ type: 'jsonb', nullable: true })
  look: (Partial<NpcLook> & { gender?: 'm' | 'f' }) | null;

  /** Последний уровень, о котором уже поздравили (04.12.2026). null — ещё не
   *  смотрел «Мой город»: первый раз уровень запоминается без поздравления. */
  @Column({ type: 'smallint', nullable: true })
  lastLevel: number | null;

  /** v3: свойства / оснащение — отметки основателя { [propId]: { has, note, at, by } } (п.10). */
  @Column({ type: 'jsonb', nullable: true })
  props: Record<string, { has: boolean; note?: string | null; at?: string; by?: string }> | null;

  @UpdateDateColumn({ type: 'timestamptz', nullable: true })
  updatedAt: Date | null;
}

/** praise | chest | citadel | levelup (§3); result — подтверждённая заявка «сделали результат» (05.12.2026).
 *  v3: craft — бонус ремесла (опыт), goal — этап бизнеса дошёл до плана месяца (золото клану, опыт мэру),
 *  coins — бонус монетами от основателя, reward — вручена награда (зона наград).
 *  v3.1: dev_checkin / dev_done — личное развитие (game-goals): отметка дня и выполненная цель. */
export type GameEventKind =
  | 'praise' | 'chest' | 'citadel' | 'levelup' | 'result' | 'craft' | 'goal' | 'coins' | 'reward' | 'dev_checkin' | 'dev_done';

/** События игры: лента главного города и похвала в «Моём городе». */
@Entity('game_events')
@Index('IDX_game_events_created', ['createdAt'])
@Index('IDX_game_events_user', ['userId', 'createdAt'])
export class GameEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Чьё событие (кого похвалили, кто открыл сундук); у Цитадели — null. */
  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  /** Кто сделал (основатель при похвале и улучшении Цитадели). */
  @Column({ type: 'uuid', nullable: true })
  actorId: string | null;

  @Column({ type: 'varchar', length: 20 })
  kind: GameEventKind;

  /** Опыт (похвала, сундук) или новый уровень. */
  @Column({ type: 'numeric', precision: 12, scale: 1, nullable: true, transformer: numeric })
  amount: number | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  text: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  meta: Record<string, any>;

  @CreateDateColumn({ type: 'timestamptz', nullable: true })
  createdAt: Date | null;
}

/** Одна строка на запрос к ИИ-помощнику — «свет» в доме (за 7 дней). */
@Entity('ai_usage')
@Index('IDX_ai_usage_user', ['userId', 'createdAt'])
export class AiUsage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @CreateDateColumn({ type: 'timestamptz', nullable: true })
  createdAt: Date | null;
}

/**
 * Заявка «сделали результат» (05.12.2026): сотрудник из команды бизнеса сообщает, что
 * цифра здания выросла на delta; мэр бизнеса или основатель подтверждает — fact += delta
 * в game_settings.world, автору +10 опыта (событие 'result'). Таблицу создаёт GAME_DDL.
 */
@Entity('game_fact_requests')
@Index('IDX_game_fact_requests_status_town', ['status', 'townId'])
export class GameFactRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40 })
  townId: string;

  @Column({ type: 'varchar', length: 40 })
  buildingId: string;

  @Column('uuid')
  userId: string;

  @Column({ type: 'numeric', precision: 14, scale: 1, transformer: numeric })
  delta: number;

  @Column({ type: 'varchar', length: 300, default: '' })
  note: string;

  /** pending | approved | rejected */
  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status: 'pending' | 'approved' | 'rejected';

  /** v3: result | learning | idea. */
  @Column({ type: 'varchar', length: 10, default: 'result' })
  kind: 'result' | 'learning' | 'idea';

  /** v3: коротко, что сделано / изучено / предложено. */
  @Column({ type: 'varchar', length: 120, default: '' })
  title: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  link: string | null;

  /** v3: задача CRM из одобренной идеи. */
  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  /** v3: опыт автору после одобрения (0 — лимит недели). */
  @Column({ type: 'smallint', nullable: true })
  xp: number | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null;

  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', nullable: true })
  createdAt: Date | null;
}
