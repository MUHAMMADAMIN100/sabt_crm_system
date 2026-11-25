import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  UpdateDateColumn, OneToMany, BeforeInsert, BeforeUpdate,
} from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { Exclude } from 'class-transformer';
import { Task } from '../tasks/task.entity';
import { Comment } from '../comments/comment.entity';
import { Notification } from '../notifications/notification.entity';
import { TimeLog } from '../time-tracker/time-log.entity';
import { DailyReport } from '../reports/daily-report.entity';

export enum UserRole {
  ADMIN           = 'admin',
  FOUNDER         = 'founder',
  /** Руководитель СММ — полный доступ ко ВСЕМ SMM-проектам (создание/
   *  редактирование/удаление, задачи, участники), но БЕЗ финансов. */
  SMM_DIRECTOR    = 'smm_director',
  SMM_SPECIALIST  = 'smm_specialist',
  /** УПРАЗДНЕНА 18.11.2026: слита с VIDEO_EDITOR в «Монтажёр-дизайнер».
   *  Значение оставлено ради старых записей; не назначается (assignableRole). */
  DESIGNER        = 'designer',
  /** Менеджер продаж по SMM-направлению. */
  SALES_MANAGER_SMM = 'sales_manager_smm',
  /** Менеджер продаж по направлению разработки. */
  SALES_MANAGER_DEV = 'sales_manager_dev',
  /** Руководитель направления разработки: все dev-проекты, доска
   *  «Разработка», задачи команде. Зеркало smm_director для dev. */
  DEV_DIRECTOR    = 'dev_director',
  /** Проект-менеджер по разработке — «тестировщик» направления: видит ВСЕ
   *  dev-проекты компании (без членства), анализирует их и фиксирует
   *  недостатки задачами-замечаниями. Без SMM-доски и финансов. */
  PM_DEV          = 'pm_dev',
  DEVELOPER       = 'developer',
  /** Видеограф — исполнитель производства контента. */
  VIDEOGRAPHER    = 'videographer',
  /** «Монтажёр-дизайнер» (18.11.2026): монтаж рилсов и макеты постов —
   *  один человек. Получил всё, что было у роли designer. */
  VIDEO_EDITOR    = 'video_editor',
  /** Продюсер (29.10.2026) — один на команду, отвечает за съёмки. В CRM
   *  почти не работает: съёмки приходят в Telegram накануне и по субботам. */
  PRODUCER        = 'producer',
  /** Таргетолог — запуск рекламы (этап «Реклама»). */
  TARGETOLOGIST   = 'targetologist',
  /** Проверяющий сторис — контролёр: ТОЛЬКО смотрит, кто отметил сторис,
   *  а кто нет (срез по людям и по проектам). Ничего не отмечает и не
   *  редактирует; доступа к проектам и задачам у роли нет. */
  STORIES_CHECKER = 'stories_checker',
  EMPLOYEE        = 'employee',
}

/* Слитые роли (18.11.2026): designer → video_editor «Монтажёр-дизайнер».
 * Значение designer в enum осталось (старые записи, PG-enum), назначать его
 * нельзя — см. RETIRED_ROLES / assignableRole в auth/roles.helper.ts и
 * миграцию MergeEditorDesigner.
 *
 * Удалённые роли (25.09.2026): co_founder, video_director, storymaker,
 * organizer, scriptwriter, qa, publisher. Существующие пользователи
 * мигрируются (RemoveUnusedRoles):
 *   video_director → videographer; storymaker → smm_specialist;
 *   co_founder → admin; остальные → employee.
 * «Сторисмейкер» как доступ ко всем SMM-проектам остался флагом
 * employees.isStoryMaker, а не ролью.
 *
 * Удалённые роли (12.06.2026): project_manager, head_smm, targetologist,
 * marketer. Существующие пользователи мигрируются:
 *   head_smm → smm_director; остальные → employee.
 * «Менеджер проекта» теперь назначается ЛЮБОМУ сотруднику в форме проекта
 * (project.managerId) и даёт права руководителя этого проекта без
 * отдельной роли. См. миграцию RemoveLegacyRoles. */

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ unique: true })
  email: string;

  @Column()
  @Exclude()
  password: string;

  @Column({ type: 'varchar', length: 50, default: UserRole.EMPLOYEE })
  role: UserRole;

  /** Дополнительная (вторая) роль — например видеограф, который ещё и
   *  монтажёр. Права = объединение обеих ролей (см. RolesGuard).
   *  Назначать может только admin/founder/co_founder. Привилегированные
   *  роли (admin/founder/co_founder) второй ролью не назначаются.
   *  KPI-таргеты и дашборд — по основной роли. */
  @Column({ type: 'varchar', length: 50, nullable: true })
  secondaryRole: UserRole | null;

  /** Персональные доступы ПОВЕРХ роли — выдаёт основатель/сооснователь/админ
   *  на странице «Доступы сотрудников». Расширяют права (не отнимают).
   *  Список ключей-возможностей (см. auth/permissions.ts GRANTABLE). */
  @Column({ type: 'jsonb', nullable: true })
  extraPermissions: string[] | null;

  /** Персональные ЗАПРЕТЫ — снимают возможность, которая есть у сотрудника
   *  по роли. Сильнее и роли, и выданного гранта (см. hasGrant). Список
   *  ключей-возможностей (auth/permissions.ts GRANTABLE). */
  @Column({ type: 'jsonb', nullable: true })
  deniedPermissions: string[] | null;

  /** FCM-токены устройств мобильного приложения (мульти-девайс, максимум 5).
   *  Регистрирует POST /users/register-fcm. select:false — колонка не
   *  попадает ни в какие выборки/ответы API; читается только явным select
   *  в register/unregister/sendPush (@Exclude не спасает для plain-объектов). */
  @Exclude()
  @Column({ type: 'jsonb', nullable: true, select: false })
  fcmTokens: string[] | null;

  /** Персональная тема интерфейса в формате realtimecolors —
   *  5 hex-цветов через дефис: text-background-primary-secondary-accent
   *  (например "18181b-fafafa-4f46e5-71717a-22c55e"). NULL — дефолт.
   *  Из этих 5 цветов фронт генерирует весь surface-масштаб и красит
   *  ВЕСЬ интерфейс. Персонально на сотрудника, ни на кого не влияет. */
  // 128 символов: вмещает пару тем (10 цветов: 5 светлая + 5 тёмная = 69 симв.).
  @Column({ type: 'varchar', length: 128, nullable: true })
  themeColor: string | null;

  /** Персональные обои интерфейса — data URI (base64 JPEG/PNG/WEBP).
   *  Лежат в БАЗЕ, а не на диске: диск на Railway эфемерный и чистится при
   *  редеплое (так пропадают аватары), а фон должен переживать обновления.
   *
   *  select: false — колонка тяжёлая (сотни килобайт), а User джойнится
   *  почти в каждый ответ (исполнители задач, участники проектов, авторы
   *  комментариев). Без этого один список задач тащил бы обои всех
   *  участников. Читаем явным addSelect только там, где картинка нужна. */
  @Column({ type: 'text', nullable: true, select: false })
  backgroundImage: string | null;

  /** Затемнение поверх обоев, 0..90 %. На светлом фото без него не читаются
   *  ни текст, ни таблицы, поэтому настройка обязательная, а не украшение. */
  @Column({ type: 'int', default: 40 })
  backgroundDim: number;

  /** Масштаб обоев, 30..200 % от «заполнить экран». 100 — картинка растянута
   *  на весь экран (как было раньше), меньше — уменьшена и вокруг виден фон
   *  темы: так логотип не обрезается по краям. */
  @Column({ type: 'int', default: 100 })
  backgroundScale: number;

  /** Соотношение сторон картинки (ширина/высота), считает браузер при
   *  загрузке. Нужно, чтобы выразить масштаб относительно «заполнить экран»:
   *  cover зависит и от пропорций картинки, и от размера окна. */
  @Column({ type: 'numeric', precision: 6, scale: 3, nullable: true })
  backgroundRatio: string | null;

  /** Когда пароль менялся последний раз. Рабочий токен бессрочный, поэтому
   *  отзывать его иначе нечем: токены, выданные ДО этой метки, считаются
   *  недействительными (см. jwt.strategy). Так смена пароля по-прежнему
   *  выкидывает все чужие устройства. */
  @Column({ type: 'timestamp', nullable: true })
  passwordChangedAt: Date | null;

  /** Пароль надо сменить при входе (15.11.2026): остался старый общий
   *  «Sabt@2024» или пароль выдал администратор (временный при создании,
   *  сброс). Фронт закрывает CRM окном смены пароля; смена снимает флаг. */
  @Column({ default: false })
  mustChangePassword: boolean;

  /** Основной видеограф агентства: все новые съёмки закрепляются за ним, а он
   *  передаёт их напарнику, когда не успевает. Флаг, а не имя в коде, — чтобы
   *  сменить человека можно было без деплоя. Одновременно он ровно один. */
  @Column({ default: false })
  isDefaultVideographer: boolean;

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: false })
  isBlocked: boolean;

  /** TOTP-secret (Base32), используется otplib для генерации/проверки кода.
   *  NULL → 2FA не настроена. Хранится как есть (для генерации кода нужен
   *  плейн-секрет). Если БД утечёт — атакующий получит TOTP, но без email
   *  и пароля жертвы он бесполезен. */
  @Column({ type: 'varchar', nullable: true })
  @Exclude()
  twoFactorSecret: string | null;

  /** Включена ли 2FA пользователем. Только после успешной проверки первого кода. */
  @Column({ default: false })
  twoFactorEnabled: boolean;

  @Column({ type: 'timestamp', nullable: true })
  blockedAt: Date;

  @Column({ nullable: true })
  blockedById: string;

  @Column({ nullable: true })
  blockedByName: string;

  @Column({ nullable: true })
  blockedByRole: string;

  @Column({ type: 'text', nullable: true })
  blockReason: string;

  /** Что показывать вместо инициалов. Для новых загрузок — ключ
   *  «db:<uuid>»: сама картинка лежит в avatarImage, а по ключу её
   *  отдаёт /api/avatars/<uuid>. Старые значения — имя файла на диске,
   *  их продолжаем отдавать из /uploads/avatars. */
  @Column({ nullable: true })
  avatar: string;

  /** Фотография сотрудника как data URI. В БД, а не на диске: диск на
   *  Railway эфемерный — при каждом редеплое аватарки исчезали, и людям
   *  приходилось загружать их заново. select:false — картинка не должна
   *  ездить в каждом списке пользователей, её забирают по URL. */
  @Column({ type: 'text', nullable: true, select: false })
  avatarImage: string | null;

  @Column({ nullable: true })
  @Exclude()
  resetPasswordToken: string;

  @Column({ nullable: true })
  @Exclude()
  resetPasswordExpires: Date;

  /** Команда сотрудника. m:1 — один сотрудник в одной команде.
   *  ON DELETE SET NULL — при удалении команды сотрудник остаётся
   *  «без команды». */
  @Column({ nullable: true })
  teamId: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => Task, task => task.assignee)
  tasks: Task[];

  @OneToMany(() => Comment, comment => comment.author)
  comments: Comment[];

  @OneToMany(() => Notification, notif => notif.user)
  notifications: Notification[];

  @OneToMany(() => TimeLog, log => log.employee)
  timeLogs: TimeLog[];

  @OneToMany(() => DailyReport, report => report.employee)
  reports: DailyReport[];

  @BeforeInsert()
  @BeforeUpdate()
  async hashPassword() {
    if (this.password && !this.password.startsWith('$2a$') && !this.password.startsWith('$2b$')) {
      this.password = await bcrypt.hash(this.password, 12);
    }
  }

  async validatePassword(password: string): Promise<boolean> {
    return bcrypt.compare(password, this.password);
  }
}
