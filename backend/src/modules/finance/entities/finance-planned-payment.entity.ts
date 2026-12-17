import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

/** Статус плановой оплаты: ожидается / получена. */
export type PlannedPaymentStatus = 'expected' | 'received';

/** Плановая оплата: SMM части 1/2, ячейки матриц Development/Design,
 *  график погашения долгов. Ссылается на проект ИЛИ долг (plain uuid, без
 *  TypeORM-связей — как и остальной finance-модуль). Источник правды по
 *  «ожидается/получено»; при получении создаётся связанная транзакция. */
@Entity('finance_planned_payments')
export class FinancePlannedPayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Проект/клиент (для доходов). */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  /** Долг (для графика погашения по месяцам). */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  debtId: string | null;

  /** Месяц, к которому относится оплата — 'YYYY-MM'. */
  @Index()
  @Column({ type: 'varchar', length: 7 })
  ym: string;

  /** Часть оплаты (SMM: 1 = аванс, 2 = остаток). */
  @Column({ type: 'int', default: 1 })
  partNo: number;

  /** Сумма в сомони (TJS). */
  @Column({ type: 'decimal', precision: 15, scale: 2, default: 0 })
  amount: number;

  @Column({ type: 'varchar', length: 16, default: 'expected' })
  status: PlannedPaymentStatus;

  /** Срок оплаты (для ожидаемых): к этой дате платёж должен быть получен.
   *  Часть 2 = дата оплаты части 1 + 15 дней; новый цикл = день контракта. */
  @Column({ type: 'date', nullable: true })
  dueDate: string | null;

  /** Связанная транзакция (доход для проекта / расход для долга). */
  @Column({ type: 'uuid', nullable: true })
  receivedTxId: string | null;

  /** Этап проекта разработки (03.12.2026); NULL — основной договор. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  stageId: string | null;

  /** Создана автоматически из операции в журнале (SMM часть 1/2). */
  @Column({ type: 'boolean', default: false })
  auto: boolean;

  /** Скидка этого месяца при оплате вперёд (17.12.2026): месяц закрыт, когда
   *  деньги + скидка ≥ тарифу (smm-prepay.logic coverOf). Обычно 0. */
  @Column({ type: 'decimal', precision: 15, scale: 2, default: 0 })
  discount: number;

  /** Месяц оплачен вперёд одной операцией вместе с соседними (17.12.2026):
   *  все планы предоплаты ссылаются на одну операцию (receivedTxId) и
   *  отменяются вместе. */
  @Column({ type: 'boolean', default: false })
  prepay: boolean;

  @CreateDateColumn()
  createdAt: Date;
}
