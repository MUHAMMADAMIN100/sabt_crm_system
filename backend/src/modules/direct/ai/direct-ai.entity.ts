import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * ИИ-ассистент «Директа» (23.11.2026, docs/superpowers/specs/2026-11-23-direct-ai-leads-design.md).
 * Схема на проде — миграция 1838000000000-DirectAi.
 */

export type AiSessionState = 'active' | 'done' | 'stopped';
export type AiDirection = 'smm' | 'development' | 'unknown';
export type AiHandoverReason = 'phone_received' | 'phone_refused' | 'needs_human' | 'not_sales' | 'silent' | 'ai_failed';

/** Разговор ИИ в одном чате: что он уже узнал и ведёт ли ещё клиента. */
@Entity('direct_ai_sessions')
@Index('IDX_direct_ai_sessions_state', ['state'])
export class DirectAiSession {
  @PrimaryColumn({ type: 'uuid' })
  conversationId: string;

  /** active — ИИ ведёт; done — передал клиента; stopped — вмешался человек. */
  @Column({ type: 'varchar', length: 12, default: 'active' })
  state: AiSessionState;

  @Column({ type: 'varchar', length: 200, nullable: true })
  name: string | null;

  /** Номер в виде «+992 XX XXX XX XX» (или «+<цифры>» для других стран). */
  @Column({ type: 'varchar', length: 32, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  direction: AiDirection | null;

  /** Сколько раз ИИ просил номер (не больше двух). */
  @Column({ type: 'int', default: 0 })
  phoneAsks: number;

  /** Что хочет клиент — 1–2 строки для менеджера. */
  @Column({ type: 'text', nullable: true })
  summary: string | null;

  /** Почему ИИ остановился: staff_crm, staff_app, manual. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  stopReason: string | null;

  /** Ход ИИ занят до этого момента (захват, чтобы не ответить дважды). */
  @Column({ type: 'timestamptz', nullable: true })
  busyUntil: Date | null;

  /** Метка того, кто захватил ход: перед отправкой ответа проверяем, что ход всё ещё наш. */
  @Column({ type: 'varchar', length: 36, nullable: true })
  busyToken: string | null;

  /** Время последнего сообщения клиента, на которое ИИ уже ответил. */
  @Column({ type: 'timestamptz', nullable: true })
  answeredUntil: Date | null;

  /** Когда ИИ последний раз написал клиенту. */
  @Column({ type: 'timestamptz', nullable: true })
  lastAiAt: Date | null;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** Кому и почему ИИ передал клиента; по ней же — очередь и контроль 30 минут. */
@Entity('direct_ai_handovers')
@Index('IDX_direct_ai_handovers_manager', ['managerId', 'createdAt'])
@Index('IDX_direct_ai_handovers_conversation', ['conversationId'])
export class DirectAiHandover {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  conversationId: string;

  @Column({ type: 'uuid', nullable: true })
  leadId: string | null;

  @Column({ type: 'uuid', nullable: true })
  managerId: string | null;

  @Column({ type: 'varchar', length: 20 })
  reason: AiHandoverReason;

  @Column({ type: 'varchar', length: 16, nullable: true })
  direction: AiDirection | null;

  /** Тема разговора не про продажи: вакансия, жалоба, сотрудничество… */
  @Column({ type: 'varchar', length: 80, nullable: true })
  topic: string | null;

  /** Был ли менеджер на смене в момент передачи. */
  @Column({ type: 'boolean', default: false })
  onShift: boolean;

  /** Этап лида в момент передачи: «связался» — если этап сменился. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  leadStatus: string | null;

  /** С какого момента идут 30 минут на звонок. NULL — ещё не начались. */
  @Column({ type: 'timestamptz', nullable: true })
  clockStartAt: Date | null;

  /** Менеджер связался с клиентом. */
  @Column({ type: 'timestamptz', nullable: true })
  contactedAt: Date | null;

  /** Сигнал «не связался за 30 минут» уже отправлен. */
  @Column({ type: 'timestamptz', nullable: true })
  alertedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
