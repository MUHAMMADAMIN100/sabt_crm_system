import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';
import type { ProjectHistoryEntry } from '../project-history.logic';
import type { ProjectStage } from '../project-stages.logic';

/** Направление проекта/клиента для финансов. */
export type FinanceDirection = 'smm' | 'development' | 'design' | 'maintenance';

/** Проект/клиент финансового учёта. Собственная сущность финансов
 *  (не FK на CRM-проекты) — заводится в «Настройки → Проекты/Клиенты». */
@Entity('finance_projects')
export class FinanceProject {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 16, default: 'smm' })
  direction: FinanceDirection;

  /** Тариф (месячная сумма контракта) — для колонки «план» в обзоре. */
  @Column({ type: 'decimal', precision: 15, scale: 2, default: 0 })
  tariff: number;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Дата заключения контракта (ISO) — исходная, правится только вручную. */
  @Column({ type: 'date', nullable: true })
  contractDate: string | null;

  /** Якорь SMM-цикла: дата последней ПОЛНОЙ оплаты. Катится вперёд при каждой
   *  полной оплате (просрочка сдвигает день следующего платежа) и
   *  пересчитывается из оплат при их отмене. NULL — оплат ещё не было,
   *  якорём служит contractDate. */
  @Column({ type: 'date', nullable: true })
  cycleAnchor: string | null;

  /** SMM, «Ждём первую оплату» (решение владельца 18.12.2026): договор
   *  подписан в один день, а деньги за первый цикл (месяц даты контракта) ждём
   *  в другой. NULL — срок по дате контракта, как раньше. */
  @Column({ type: 'date', nullable: true })
  firstDueDate: string | null;

  /** SMM, сумма за первый неполный месяц (18.12.2026): договор 14 декабря —
   *  за 14–31 декабря платят половину, с января — тариф. NULL/0 — полный
   *  тариф. Правила — smm-first-period.logic (cycleTariff). */
  @Column({
    type: 'decimal', precision: 15, scale: 2, nullable: true,
    transformer: { to: (v: unknown) => v, from: (v: unknown) => (v == null ? null : Number(v)) },
  })
  firstPeriodAmount: number | null;

  /** SMM, «Дальше ждём оплату N-го числа каждого месяца» (18.12.2026): 1..31.
   *  Циклы после первого — календарные месяцы. NULL — как раньше: срок
   *  катится от даты оплаты, закрывшей прошлый цикл. */
  @Column({ type: 'smallint', nullable: true })
  payDay: number | null;

  /** Архивный проект — больше не работаем; уходит из активных таблиц. */
  @Column({ type: 'boolean', default: false })
  archived: boolean;

  /** Статус жизненного цикла: lead | active | paused | done | archived.
   *  paused — клиент приостановил работу: проект уходит из планов/прогнозов
   *  и напоминаний, раз в 2 недели приходит ревизия «уточнить у клиента». */
  @Column({ type: 'varchar', length: 16, nullable: true, default: 'active' })
  status: string | null;

  /** Дата постановки на паузу — для «на паузе с …», ревизий раз в 2 недели
   *  и сдвига сроков замороженных платежей при возврате в работу. */
  @Column({ type: 'date', nullable: true })
  pausedAt: string | null;

  /** design: брендбук/логобук — оплата по месяцам (матрица), иначе разовая. */
  @Column({ type: 'boolean', default: false })
  multiMonth: boolean;

  /** SMM/обслуживание: ориентировочный срок сотрудничества в месяцах — на
   *  сколько вперёд планируем доход в календаре. NULL — «бессрочно»
   *  (проецируем на 12 мес. вперёд с автопродлением). */
  @Column({ type: 'int', nullable: true })
  retentionMonths: number | null;

  /** Ответственный менеджер по продажам клиента не из SMM (разработка) —
   *  его деньги видны в календаре на «Панели» менеджера (17.10.2026). У SMM
   *  ответственный живёт в карточке проекта CRM (smmData.salesManagerId). */
  @Column({ type: 'uuid', nullable: true })
  salesManagerId: string | null;

  /** Кто вёл клиента раньше: [{ managerId, from }] — оплата засчитывается
   *  менеджеру, который отвечал за клиента в день оплаты (14.11.2026). */
  @Column({ type: 'jsonb', nullable: true })
  salesManagerHistory: Array<{ managerId: string | null; from: string }> | null;

  /** История изменений карточки (02.12.2026): [{ at, by, byName, changes:
   *  [{ field, from, to, fromYm? }] }]. По записям тарифа с fromYm прошлые
   *  оплаченные циклы SMM считаются по старому тарифу (project-history.logic). */
  @Column({ type: 'jsonb', nullable: true })
  history: ProjectHistoryEntry[] | null;

  /** Этапы-доработки сверх основного договора (03.12.2026): [{ id, name,
   *  amount, createdAt }]. Сумма проекта = tariff + этапы. */
  @Column({ type: 'jsonb', nullable: true })
  stages: ProjectStage[] | null;

  @Column({ type: 'int', default: 0 })
  position: number;

  @CreateDateColumn()
  createdAt: Date;
}
