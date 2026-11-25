import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  UpdateDateColumn, ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { Project } from '../projects/project.entity';
import { User } from '../users/user.entity';

/** Тип единицы контента — соответствует deliverables в SmmTariff. */
export enum ContentItemType {
  REEL     = 'reel',
  STORY    = 'story',
  POST     = 'post',
  DESIGN   = 'design',
  AD       = 'ad',
  VIDEO    = 'video',
  CAROUSEL = 'carousel',
  OTHER    = 'other',
}

/** Статус позиции контент-плана (пайплайн от планирования до публикации). */
export enum ContentPlanStatus {
  PLANNED       = 'planned',
  PREPARING     = 'preparing',
  IN_PRODUCTION = 'in_production',
  ON_REVIEW     = 'on_review',
  ON_APPROVAL   = 'on_approval',
  APPROVED      = 'approved',
  PUBLISHED     = 'published',
  CANCELLED     = 'cancelled',
}

/** Состояние согласования с клиентом — ортогонально основному статусу. */
export enum ContentApprovalStatus {
  PENDING            = 'pending',
  APPROVED           = 'approved',
  CHANGES_REQUESTED  = 'changes_requested',
  REJECTED           = 'rejected',
}

@Entity('content_plan_items')
export class ContentPlanItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column()
  projectId: string;

  @Column({ type: 'enum', enum: ContentItemType, default: ContentItemType.POST })
  contentType: ContentItemType;

  /** Тема / заголовок единицы контента. */
  @Column()
  topic: string;

  /** Под-формат: vertical, square, carousel-3, и т.д. — свободный текст. */
  @Column({ nullable: true })
  format: string;

  /** Дедлайн на подготовку (когда материал должен быть готов к ревью). */
  @Column({ type: 'timestamp', nullable: true })
  preparationDeadline: Date;

  /** Дата публикации (когда выйдет в эфир). */
  @Index()
  @Column({ type: 'timestamp', nullable: true })
  publishDate: Date;

  /** Время съёмки в умном СММ-календаре ('HH:MM') — отдельно от Доски проектов
   *  и tz-безопасно. null = элемент в «Весь день» (без часа). */
  @Column({ type: 'varchar', length: 5, nullable: true })
  publishTime: string | null;

  /** Длительность съёмки в минутах (умный календарь) — высота карточки и
   *  превью-подсветки при перетаскивании. null = по умолчанию 60 мин. */
  @Column({ type: 'int', nullable: true })
  durationMin: number | null;

  /** Исполнитель — SMM-специалист / дизайнер. */
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'assigneeId' })
  assignee: User;

  @Column({ nullable: true })
  assigneeId: string;

  /** PM, отвечающий за позицию (обычно совпадает с менеджером проекта). */
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'pmId' })
  pm: User;

  @Column({ nullable: true })
  pmId: string;

  @Index()
  @Column({ type: 'enum', enum: ContentPlanStatus, default: ContentPlanStatus.PLANNED })
  status: ContentPlanStatus;

  /** Ссылка на готовый файл (Google Drive, Figma, R2, и т.д.). */
  @Column({ type: 'text', nullable: true })
  fileLink: string;

  /** Сценарий / текст ролика (раскадровка, хук → сцены → CTA). Отдельно от
   *  подписи (caption) и рабочих комментариев (comments). */
  @Column({ type: 'text', nullable: true })
  scriptText: string;

  /** Подпись к публикации. */
  @Column({ type: 'text', nullable: true })
  caption: string;

  @Column({ type: 'enum', enum: ContentApprovalStatus, default: ContentApprovalStatus.PENDING })
  approvalStatus: ContentApprovalStatus;

  /** Свободные комментарии PM/исполнителя. Не путать с задачными комментариями. */
  @Column({ type: 'text', nullable: true })
  comments: string;

  /** ID связанной автоматически созданной задачи. Создаётся при сохранении
   *  элемента контент-плана с указанным assignee и publishDate. Позволяет
   *  при апдейте/удалении плана синхронизировать задачу. */
  @Column({ type: 'uuid', nullable: true })
  taskId: string;

  /** Если задано — эта позиция является авто-СЪЁМКОЙ для рилса с этим id (связь + признак съёмки
   *  в умном календаре). Съёмка двигается независимо от рилса, но удаляется вместе с ним. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  shootForItemId: string | null;

  /** Этап подготовки — заполнен ТОЛЬКО у карточек подготовки (shootForItemId):
   *    shoot  — съёмка   (видеограф),
   *    edit   — монтаж   (монтажёр-дизайнер),
   *    design — макет    (монтажёр-дизайнер; до 18.11.2026 — дизайнер).
   *  Раньше этап выводили из типа родителя, но у рилса теперь две карточки
   *  подготовки (съёмка и монтаж), и тип родителя их не различает. */
  @Column({ type: 'varchar', length: 8, nullable: true })
  prepStage: 'shoot' | 'edit' | 'design' | null;

  /** «Другое место» у съёмки (07.11.2026): если снимают не по адресу
   *  проекта. Пусто — снимают по адресу из карточки проекта
   *  (smmData.shootAddress). Видеограф видит его в Telegram и по ссылке. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  shootPlace: string | null;

  /** TikTok (14.11.2026): публикацию дублируют в TikTok. Когда отметили
   *  «выложено в TikTok»; пусто — ещё не выложено. Instagram — это status
   *  «published». Нужен ли TikTok — решает проект (smmData.tiktokOff) и дата
   *  публикации (с TIKTOK_FROM), см. ContentPlanService.smmCalendar. */
  @Column({ type: 'timestamptz', nullable: true })
  tiktokAt: Date | null;

  /** Когда карточка стала «опубликовано/готово» (15.11.2026). Ставится при
   *  переходе статуса в published и снимается, когда статус из него уходит
   *  (ContentPlanService, publishedAtPatch). KPI «в срок» считает по
   *  COALESCE("publishedAt", "updatedAt"). Колонку добавляет onModuleInit
   *  сервиса (ADD COLUMN IF NOT EXISTS) + разовое заполнение из updatedAt. */
  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
