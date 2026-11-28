import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

/**
 * «Кабинет CEO», этап 1 (28.11.2026, docs/CEO_SPEC.md §3): настройки, недели
 * и приоритеты. Таблицы создаёт миграция 1840000000000-CeoCabinet (и
 * дублирует CeoService.onModuleInit); там же — таблицы следующих этапов,
 * их сущности появятся вместе с экранами. Связи — простые uuid, внешние
 * ключи живут в миграции.
 */

/** numeric из Postgres приходит строкой — отдаём числом. */
const numeric = {
  to: (v: number | null | undefined) => v,
  from: (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v)),
};

@Entity('ceo_settings')
export class CeoSetting {
  @PrimaryColumn('uuid')
  userId: string;

  /** Цели и баллы показателей (§5); пусто — по умолчанию. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  norms: Record<string, any>;

  /** Дни, время и вкл/выкл напоминаний (§7); пусто — по умолчанию. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  reminders: Record<string, any>;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('ceo_weeks')
@Unique('UQ_ceo_weeks_user_week', ['userId', 'weekStart'])
export class CeoWeek {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  /** Понедельник по Душанбе (weekStart из goals.logic). */
  @Column({ type: 'date' })
  weekStart: string;

  /** plan | draft | submitted */
  @Column({ type: 'varchar', length: 12, default: 'plan' })
  status: string;

  @Column({ type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: numeric })
  strategyHoursPlan: number | null;

  @Column({ type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: numeric })
  strategyHours: number | null;

  @Column({ type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: numeric })
  workHours: number | null;

  @Column({ type: 'smallint', nullable: true })
  oneOnOneHeld: number | null;

  @Column({ type: 'smallint', nullable: true })
  oneOnOnePlanned: number | null;

  @Column({ type: 'smallint', nullable: true })
  delegated: number | null;

  @Column({ type: 'smallint', nullable: true })
  fires: number | null;

  @Column({ type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: numeric })
  learningHours: number | null;

  @Column({ type: 'smallint', nullable: true })
  mentorMeetings: number | null;

  @Column({ type: 'smallint', nullable: true })
  energy: number | null;

  @Column({ type: 'numeric', precision: 3, scale: 1, nullable: true, transformer: numeric })
  sleepHours: number | null;

  @Column({ type: 'text', nullable: true })
  win: string | null;

  @Column({ type: 'text', nullable: true })
  lesson: string | null;

  @Column({ type: 'text', nullable: true })
  stopDoing: string | null;

  @Column({ type: 'text', nullable: true })
  nextFocus: string | null;

  /** Что подставила CRM (снимок при отправке) + «не пожар» и «добавить пожар». */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  autoValues: Record<string, any>;

  /** Какие авто-поля основатель поправил. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  manualFields: string[];

  @Column({ type: 'smallint', nullable: true })
  leaderIndex: number | null;

  @Column({ type: 'smallint', nullable: true })
  growthIndex: number | null;

  /** Нормы, по которым посчитаны индексы отправленной недели. */
  @Column({ type: 'jsonb', nullable: true })
  normsSnapshot: Record<string, any> | null;

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('ceo_week_priorities')
@Unique('UQ_ceo_week_priorities_pos', ['weekId', 'position'])
@Index('IDX_ceo_week_priorities_task', ['taskId'])
export class CeoWeekPriority {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  weekId: string;

  /** 1..3 */
  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  /** «Работает на» — результат «Компаса». */
  @Column({ type: 'uuid', nullable: true })
  keyResultId: string | null;

  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  @Column({ type: 'boolean', default: false })
  done: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  doneAt: Date | null;

  /** Сколько недель подряд переносится (для «разбейте или делегируйте»). */
  @Column({ type: 'smallint', default: 0 })
  carryCount: number;
}
