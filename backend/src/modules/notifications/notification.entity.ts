import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  ManyToOne, JoinColumn,
} from 'typeorm';
import { User } from '../users/user.entity';

export enum NotificationType {
  NEW_TASK             = 'new_task',
  TASK_COMMENT         = 'task_comment',
  STATUS_CHANGE        = 'status_change',
  DEADLINE_APPROACHING = 'deadline_approaching',
  DEADLINE_TOMORROW    = 'deadline_tomorrow',
  NEW_REPORT           = 'new_report',
  PROJECT_ASSIGNED     = 'project_assigned',
  TASK_COMPLETED       = 'task_completed',
  TASK_RETURNED        = 'task_returned',
  TASK_OVERDUE         = 'task_overdue',
  REVIEW_NEEDED        = 'review_needed',
  INACTIVITY_24H       = 'inactivity_24h',
  PAYMENT_REMINDER     = 'payment_reminder',
  DAILY_UNCOMPLETED    = 'daily_uncompleted',
  MANAGER_ASSIGNED     = 'manager_assigned',
  MANAGER_REMOVED      = 'manager_removed',
  MEMBER_REMOVED       = 'member_removed',
  // Wave 6: алерты по рискам и операционным проблемам
  PROJECT_NO_TARIFF       = 'project_no_tariff',
  LAUNCH_INCOMPLETE       = 'launch_incomplete',
  TASK_DOUBLE_RETURN      = 'task_double_return',
  EMPLOYEE_INACTIVE_2D    = 'employee_inactive_2d',
  PM_OVERLOAD             = 'pm_overload',
  TARIFF_LIMIT_EXCEEDED   = 'tariff_limit_exceeded',
  PAYMENT_OVERDUE_SOON    = 'payment_overdue_soon',
  WEEK_NO_CONTENT         = 'week_no_content',
  TOO_MANY_PM_REVIEWS     = 'too_many_pm_reviews',
  /** Напоминание о дне рождения сотрудника. */
  BIRTHDAY                = 'birthday',
  /** «Директ»: написал новый человек (миграция 1822000000000). */
  DIRECT_NEW_CHAT         = 'direct_new_chat',
  /** «Директ»: новое сообщение в чате, который уже прочитали. */
  DIRECT_MESSAGE          = 'direct_message',
  /** «Директ»: коллега упомянул в заметке (миграция 1828000000000). */
  DIRECT_MENTION          = 'direct_mention',
  /** «Директ»: сработало напоминание «вернуться к клиенту». */
  DIRECT_REMINDER         = 'direct_reminder',
  /** «Компас»: руководителю — отметить статус недели (миграция 1836000000000). */
  GOAL_CHECKIN            = 'goal_checkin',
  /** «Компас»: основателю — дайджест целей и «поставьте цели на месяц». */
  GOAL_DIGEST             = 'goal_digest',
  /** «Кабинет CEO»: основателю — спланировать неделю (миграция 1840000000000). */
  CEO_PLAN                = 'ceo_plan',
  /** «Кабинет CEO»: основателю — заполнить чек-ин недели. */
  CEO_CHECKIN             = 'ceo_checkin',
  /** «Кабинет CEO»: оценить компетенции и закрыть обзор (этап 2). */
  CEO_REVIEW              = 'ceo_review',
  /** «Кабинет CEO»: сотруднику — анонимный опрос о руководителе (этап 3). */
  CEO_SURVEY              = 'ceo_survey',
  /** «Кабинет CEO»: основателю — опрос закрыт, итоги (этап 3). */
  CEO_SURVEY_RESULTS      = 'ceo_survey_results',
  /** «Игра»: сотруднику — звезда (похвала) от основателя (миграция 1844000000000, 04.12.2026). */
  GAME_PRAISE             = 'game_praise',
  /** «Игра»: новый уровень. */
  GAME_LEVELUP            = 'game_levelup',
  /** «Игра»: Цитадель «Своя студия» улучшена — всем. */
  GAME_CITADEL            = 'game_citadel',
  /** «Игра»: заявка «сделали результат» — мэру (или основателю) на решение, автору — решение (05.12.2026). */
  GAME_REQUEST            = 'game_request',
  /** «Игра» v3: основателю — заявка на награду за монеты (миграция 1845000000000). */
  GAME_REWARD             = 'game_reward',
  /** «Игра» v3: сотруднику — награду вручили / отказали, бонус монетами. */
  GAME_REWARD_DECIDED     = 'game_reward_decided',
}

@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, user => user.notifications, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Column()
  userId: string;

  @Column({ type: 'enum', enum: NotificationType })
  type: NotificationType;

  @Column()
  title: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ default: false })
  isRead: boolean;

  @Column({ nullable: true })
  link: string;

  @Column({ type: 'jsonb', nullable: true })
  data: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
