import { Injectable, NotFoundException, ConflictException, ForbiddenException, BadRequestException, InternalServerErrorException, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike, DataSource, FindOptionsWhere } from 'typeorm';
import { Employee, EmployeeStatus } from './employee.entity';
import { SalaryHistory } from './salary-history.entity';
import { User, UserRole } from '../users/user.entity';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityAction } from '../activity-log/activity-log.entity';
import { AppGateway } from '../gateway/app.gateway';
import { MailService } from '../mail/mail.service';
import { TelegramService } from '../telegram/telegram.service';
import { hasGrant } from '../auth/permissions';
import { assignableRole } from '../auth/roles.helper';
import { directionScopeOf, isInDirectory } from '../../common/direction-scope';
import { escapeHtml } from '../../common/html-escape';
import { generateTempPassword } from '../../common/temp-password';
import { dushanbeToday, ymd } from './vacation';
import { USER_LEAVING, UserLeavingEvent } from '../../common/user-events';

/** Пометка дней отпуска, поставленных статусом, — их и только их убираем
 *  при смене дат; ручные отметки (больничный, отгул) не трогаем. */
const VACATION_ABSENCE_NOTE = 'Отпуск (статус)';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  founder: 'Основатель',
  smm_director: 'Руководитель SMM',
  smm_specialist: 'SMM специалист',
  sales_manager_smm: 'Менеджер продаж (СММ)',
  sales_manager_dev: 'Менеджер продаж (Разработка)',
  // Роли, добавленные позже, — подписи как на фронте (lib/permissions.ts).
  dev_director: 'Руководитель разработки',
  pm_dev: 'Проект-менеджер (Разработка)',
  stories_checker: 'Проверяющий сторис',
  developer: 'Разработчик',
  videographer: 'Видеограф',
  // «Монтажёр-дизайнер» (18.11.2026): роль designer слита с монтажёром.
  video_editor: 'Монтажёр-дизайнер',
  producer: 'Продюсер',
  targetologist: 'Таргетолог',
  employee: 'Сотрудник',
};

@Injectable()
export class EmployeesService implements OnModuleInit {
  private readonly logger = new Logger(EmployeesService.name);

  constructor(
    @InjectRepository(Employee) private repo: Repository<Employee>,
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(SalaryHistory) private salaryHistoryRepo: Repository<SalaryHistory>,
    private activityLog: ActivityLogService,
    private dataSource: DataSource,
    private gateway: AppGateway,
    private mailService: MailService,
    private telegramService: TelegramService,
    @Optional() private events?: EventEmitter2,
  ) {}

  /** Идемпотентно добавляем колонку isStoryMaker — это рантайм-замена
   *  миграции. Без неё entity знает о колонке, а БД нет → запросы падают.
   *  Плюс одноразовый seed флага для сотрудницы, которая переведена в роль
   *  сторисмейкера — чтобы не возиться руками в админке после деплоя. */
  async onModuleInit() {
    try {
      await this.repo.manager.query(
        `ALTER TABLE employees ADD COLUMN IF NOT EXISTS "isStoryMaker" boolean NOT NULL DEFAULT false`,
      );
    } catch (e: any) {
      this.logger.warn(`ALTER TABLE employees isStoryMaker failed: ${e?.message || e}`);
    }
    try {
      await this.repo.manager.query(
        `UPDATE employees SET "isStoryMaker" = true
         WHERE LOWER(email) = LOWER($1) AND "isStoryMaker" = false`,
        ['mayunusovaf@gmail.com'],
      );
    } catch (e: any) {
      this.logger.warn(`Seed isStoryMaker for mayunusovaf failed: ${e?.message || e}`);
    }
  }

  /** Убрать зарплату у тех, кому она не положена. Нативно её видят только
   *  основатель и со-основатель, но доступ можно выдать (или, наоборот,
   *  отнять) персонально в «Доступах сотрудников» — см. hasGrant. */
  private stripSalary<T extends Employee | Employee[]>(data: T, viewer?: any): T {
    if (hasGrant(viewer, 'employees.salary.view')) return data;
    const strip = (e: any) => { if (e) delete e.salary; return e; };
    return Array.isArray(data) ? (data.map(strip) as T) : (strip(data) as T);
  }

  /** Поля учётной записи, которые в справочнике сотрудников нужны только
   *  руководству (27.11.2026): личные доступы, блокировка и состояние входа.
   *  Остальным хватает имени, роли, фото и статуса. */
  private static readonly ACCOUNT_ADMIN_FIELDS = [
    'extraPermissions', 'deniedPermissions', 'mustChangePassword', 'twoFactorEnabled',
    'passwordChangedAt', 'blockReason', 'blockedAt', 'blockedById', 'blockedByName', 'blockedByRole',
  ];

  /** Убрать служебные поля учётки у связанного user — всем, кроме основателя
   *  и администратора (основная или вторая роль). Свою запись не трогаем. */
  private stripAccount<T extends Employee | Employee[]>(data: T, viewer?: any): T {
    const top = [viewer?.role, viewer?.secondaryRole]
      .some(r => EmployeesService.ELEVATED_ROLES.includes(r as UserRole));
    // Открытый раздел «Сотрудники» (employees.view) — как в stripPrivate.
    if (top || (viewer && hasGrant(viewer, 'employees.view'))) return data;
    const strip = (e: any) => {
      const u = e?.user;
      if (u && u.id !== viewer?.id) {
        for (const f of EmployeesService.ACCOUNT_ADMIN_FIELDS) delete u[f];
      }
      return e;
    };
    return Array.isArray(data) ? (data.map(strip) as T) : (strip(data) as T);
  }

  /** Личные данные карточки (27.11.2026): контакты, дата рождения, заметка
   *  и поля учётной записи. Их видят те, у кого открыт раздел «Сотрудники»
   *  (employees.view), и сам сотрудник в своей карточке. Остальным список
   *  нужен только для выбора человека: имя, должность, отдел, статус, роль. */
  private static readonly PRIVATE_FIELDS = [
    'email', 'phone', 'telegram', 'telegramChatId', 'instagram',
    'birthDate', 'hireDate', 'bio', 'vacationPaid',
  ] as const;

  private stripPrivate<T extends Employee | Employee[]>(data: T, viewer?: any): T {
    if (!viewer || hasGrant(viewer, 'employees.view')) return data;
    const strip = (e: any) => {
      if (!e || (e.userId && e.userId === viewer.id)) return e;
      for (const f of EmployeesService.PRIVATE_FIELDS) delete e[f];
      if (e.user) {
        const u = e.user;
        e.user = {
          id: u.id, name: u.name, role: u.role, secondaryRole: u.secondaryRole ?? null,
          avatar: u.avatar ?? null, isActive: u.isActive, isBlocked: u.isBlocked,
          ...(u.teamId !== undefined ? { teamId: u.teamId ?? null } : {}),
        };
      }
      return e;
    };
    return Array.isArray(data) ? (data.map(strip) as T) : (strip(data) as T);
  }

  /** Карточка (или список) для ответа API — те же правила, что при просмотре:
   *  без оклада и служебных полей учётки для тех, кому они не положены. */
  forViewer<T extends Employee | Employee[]>(data: T, viewer?: any): T {
    return this.stripPrivate(this.stripAccount(this.stripSalary(data, viewer), viewer), viewer);
  }

  async findAll(search?: string, department?: string, status?: EmployeeStatus, viewer?: any) {
    const where: FindOptionsWhere<Employee> = {};
    if (department) where.department = department;
    if (status) where.status = status;
    if (search) where.fullName = ILike(`%${search}%`);
    let list = await this.repo.find({ where, order: { createdAt: 'DESC' }, relations: ['user'] });
    // Руководитель направления видит только свою команду: SMM-сотрудники не
    // должны попадать ни в списки, ни в выбор исполнителя задачи. Сотрудники
    // без учётки (user = null) — служебные записи, их тоже скрываем.
    const scope = directionScopeOf(viewer);
    if (scope) {
      list = list.filter(emp => isInDirectory(scope, emp.user as any));
    }
    // Legacy data: employee.avatar мог не синхронизироваться с user.avatar
    // (старые загрузки до фикса). Coalesce: если у employee нет картинки —
    // подставляем из связанного user.
    for (const emp of list) {
      if (!emp.avatar && emp.user?.avatar) emp.avatar = emp.user.avatar;
    }
    return this.forViewer(list, viewer);
  }

  async findOne(id: string, viewer?: any) {
    let emp = await this.repo.findOne({ where: { id }, relations: ['user'] });
    // Сводки и уведомления ссылаются на человека по id учётной записи
    // (27.11.2026) — для просмотра находим карточку и по нему. Правки идут
    // только по id самой карточки (внутренние вызовы без viewer).
    if (!emp && viewer) emp = await this.repo.findOne({ where: { userId: id }, relations: ['user'] });
    if (!emp) throw new NotFoundException('Employee not found');
    // 27.11.2026: карточка по прямой ссылке — тот же круг, что в списке
    // (findAll): руководитель направления открывает свою команду и себя.
    const scope = directionScopeOf(viewer);
    if (scope && emp.userId !== viewer?.id && !isInDirectory(scope, emp.user as any)) {
      throw new NotFoundException('Employee not found');
    }
    if (!emp.avatar && emp.user?.avatar) emp.avatar = emp.user.avatar;
    return viewer ? this.forViewer(emp, viewer) : emp;
  }

  /** Привилегированные роли — их выдача равносильна передаче ключей от всей
   *  системы, поэтому назначать их может только руководство. */
  private static readonly ELEVATED_ROLES = [UserRole.ADMIN, UserRole.FOUNDER];

  /** Актор — руководство (admin/founder/co_founder), а не сотрудник, которому
   *  доступ к разделу «Сотрудники» выдали персональным грантом. */
  private isTopActor(actor?: { role?: string }): boolean {
    return EmployeesService.ELEVATED_ROLES.includes(actor?.role as UserRole);
  }

  /** Основатель ли действующий — по основной или второй роли. */
  private isFounderActor(actor?: { role?: string; secondaryRole?: string | null }): boolean {
    return actor?.role === UserRole.FOUNDER || actor?.secondaryRole === UserRole.FOUNDER;
  }

  /** Учётку основателя трогает только сам основатель, учётку администратора
   *  (роль или вторая роль admin, помощник админа) — тоже только основатель
   *  (15.11.2026): иначе админ правил, разжаловал и удалял других админов.
   *  Свою карточку админ правит по прежним правилам.
   *  Раньше эти эндпоинты были закрыты ролью, и проверка была не нужна; теперь
   *  доступ к ним выдаётся галочкой в «Доступах сотрудников», поэтому защита
   *  обязана быть внутри сервиса. */
  private assertCanTouch(
    target: { id?: string; role?: string | null; secondaryRole?: string | null } | null | undefined,
    targetEmp: { isSubAdmin?: boolean | null } | null | undefined,
    actor?: { id?: string; role?: string; secondaryRole?: string | null },
  ) {
    if (this.isFounderActor(actor)) return;
    const roles: Array<string | null | undefined> = [target?.role, target?.secondaryRole];
    if (roles.includes(UserRole.FOUNDER)) {
      throw new ForbiddenException(
        'Изменять учётную запись основателя может только сам основатель',
      );
    }
    if (target?.id && actor?.id && target.id === actor.id) return;
    if (roles.includes(UserRole.ADMIN) || !!targetEmp?.isSubAdmin) {
      throw new ForbiddenException(
        'Изменять учётную запись администратора может только основатель',
      );
    }
  }

  async create(dto: CreateEmployeeDto, actor?: { id?: string; role?: string; secondaryRole?: string | null }) {
    // Проверяем дубликат email в employees
    const existing = await this.repo.findOne({ where: { email: dto.email } });
    if (existing) throw new ConflictException('Сотрудник с таким email уже существует');

    // Resolve role: explicit > position-derived > default EMPLOYEE.
    // Упразднённую роль (designer, 18.11.2026) не назначаем — переводим.
    const explicitRole = assignableRole((dto as any).role as UserRole | undefined);
    const derivedRole = this.positionToRole(dto.position);
    let newRole = explicitRole || derivedRole || UserRole.EMPLOYEE;

    // Сотрудник с грантом «Сотрудники — добавление» не может завести админа
    // или основателя: иначе, зная пароль новой учётки (он приходит в ответе),
    // он вошёл бы под ней и получил бы полный доступ. Привилегированные роли
    // назначает только основатель — как в правке карточки (15.11.2026);
    // остальным роль принудительно понижается.
    if (EmployeesService.ELEVATED_ROLES.includes(newRole) && !this.isFounderActor(actor)) {
      newRole = derivedRole && !EmployeesService.ELEVATED_ROLES.includes(derivedRole)
        ? derivedRole
        : UserRole.EMPLOYEE;
    }

    // Вторая роль при создании — валидируем значение (привилегированные
    // вторые роли запрещены всем, см. forbiddenSecondary).
    const rawSecondary = assignableRole((dto as any).secondaryRole as string | undefined);
    const forbiddenSecondary = [UserRole.ADMIN, UserRole.FOUNDER];
    const newSecondary: UserRole | null =
      rawSecondary
      && Object.values(UserRole).includes(rawSecondary as UserRole)
      && !forbiddenSecondary.includes(rawSecondary as UserRole)
      && rawSecondary !== newRole
        ? (rawSecondary as UserRole)
        : null;

    // Ищем существующего User по email, если нет — создаём
    let savedUser = await this.userRepo.findOne({ where: { email: dto.email } });
    // Временный пароль новой учётки — случайный (15.11.2026). Раньше всем
    // ставился общий «Sabt@2024», и зная его, можно было войти в любую
    // свежую учётку. Показываем один раз в ответе — его передают сотруднику.
    let tempPassword: string | undefined;
    if (!savedUser) {
      tempPassword = generateTempPassword(12);
      const user = this.userRepo.create({
        name: dto.fullName,
        email: dto.email,
        password: tempPassword,
        role: newRole,
        secondaryRole: newSecondary,
        // Временный пароль видел создавший — при первом входе свой.
        mustChangePassword: true,
      });
      savedUser = await this.userRepo.save(user);
    } else if (savedUser.role !== newRole || (savedUser.secondaryRole || null) !== newSecondary) {
      // У email уже есть учётка — «создание» превращается в смену её роли.
      // Роль учётки — права в системе (15.11.2026): менять её может только
      // руководство, учётку админа/основателя — только основатель, а свою
      // роль так не меняет никто (карточку завести можно, роль остаётся).
      if (savedUser.id !== actor?.id) {
        if (!this.isTopActor(actor)) {
          throw new ForbiddenException(
            'Учётная запись с таким email уже есть — менять её роль может только администратор или основатель',
          );
        }
        this.assertCanTouch(savedUser, null, actor);
        await this.userRepo.update(savedUser.id, { role: newRole, secondaryRole: newSecondary });
      }
    }

    const vacation = this.normalizeVacation({ status: EmployeeStatus.ACTIVE, vacationFrom: null, vacationUntil: null }, dto);
    const { role: _r, secondaryRole: _sr, ...empDto } = dto as any;
    const emp = this.repo.create({ ...empDto, userId: savedUser.id } as Partial<Employee>);
    const saved = await this.repo.save(emp as Employee);
    if (vacation !== undefined) {
      await this.syncVacationAbsences(savedUser.id, vacation);
      await this.syncVacationRecord(saved, null, vacation, !!dto.vacationPaid);
    }

    await this.activityLog.log({
      action: ActivityAction.EMPLOYEE_CREATE,
      entity: 'employee',
      entityId: saved.id,
      entityName: saved.fullName,
      details: { email: saved.email, position: saved.position, department: saved.department },
    });

    this.gateway.broadcast('employees:changed', {});
    // tempPassword — только если учётку создали сейчас; больше нигде не
    // хранится в открытом виде и повторно не отдаётся.
    return tempPassword ? { ...saved, tempPassword } : saved;
  }

  /** Проверяет и дописывает даты отпуска в dto. undefined — статус и даты не
   *  трогали; null — отпуска нет (даты сброшены); иначе — даты «с — по». */
  private normalizeVacation(
    emp: { status?: EmployeeStatus | null; vacationFrom?: unknown; vacationUntil?: unknown },
    dto: { status?: EmployeeStatus; vacationFrom?: string | null; vacationUntil?: string | null; vacationPaid?: boolean },
  ): { from: string; until: string } | null | undefined {
    const touched = dto.status !== undefined || dto.vacationFrom !== undefined || dto.vacationUntil !== undefined;
    if (!touched) return undefined;
    const next = dto.status ?? emp.status;
    if (next !== EmployeeStatus.VACATION) {
      const had = emp.status === EmployeeStatus.VACATION || !!ymd(emp.vacationFrom) || !!ymd(emp.vacationUntil);
      if (!had) { delete dto.vacationFrom; delete dto.vacationUntil; delete dto.vacationPaid; return undefined; }
      dto.vacationFrom = null; dto.vacationUntil = null; dto.vacationPaid = false;
      return null;
    }
    const from = ymd(dto.vacationFrom !== undefined ? dto.vacationFrom : emp.vacationFrom) || dushanbeToday();
    const until = ymd(dto.vacationUntil !== undefined ? dto.vacationUntil : emp.vacationUntil);
    if (!until) throw new BadRequestException('Укажите, по какое число отпуск');
    if (until < from) throw new BadRequestException('Дата «по» раньше даты «с»');
    const days = Math.round((Date.parse(until) - Date.parse(from)) / 86400000) + 1;
    if (days > 366) throw new BadRequestException('Отпуск не может быть длиннее года');
    dto.vacationFrom = from; dto.vacationUntil = until;
    return { from, until };
  }

  /** Дни отпуска — в табель смен как «отпуск», чтобы не выглядели прогулом.
   *  Ручные отметки дней (больничный, отгул) не перезаписываем. Отпуск сняли
   *  или сократили — освобождаем свои будущие дни, прошедшие оставляем. */
  private async syncVacationAbsences(userId: string | null | undefined, vacation: { from: string; until: string } | null) {
    if (!userId) return;
    try {
      if (vacation) {
        await this.repo.manager.query(
          `DELETE FROM shift_absences WHERE "employeeId" = $1 AND note = $2 AND (date < $3 OR date > $4)`,
          [userId, VACATION_ABSENCE_NOTE, vacation.from, vacation.until],
        );
        await this.repo.manager.query(
          `INSERT INTO shift_absences (id, "employeeId", date, kind, note, "createdAt")
           SELECT gen_random_uuid(), $1, d::date, 'vacation', $2, now()
           FROM generate_series($3::date, $4::date, interval '1 day') d
           ON CONFLICT ("employeeId", date) DO NOTHING`,
          [userId, VACATION_ABSENCE_NOTE, vacation.from, vacation.until],
        );
      } else {
        await this.repo.manager.query(
          `DELETE FROM shift_absences WHERE "employeeId" = $1 AND note = $2 AND date >= $3`,
          [userId, VACATION_ABSENCE_NOTE, dushanbeToday()],
        );
      }
    } catch (e: any) {
      this.logger.warn(`vacation absences not synced for ${userId}: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  /** Отпуск — отдельной записью (employee_vacations): статус после отпуска
   *  сам сбрасывается, а зарплату за месяц считают позже, и ведомости нужно
   *  знать, сколько дней человека не было и за чей счёт. Текущий отпуск
   *  узнаём по дате «с», которая была до правки. Сняли отпуск досрочно —
   *  как и в табеле, прошедшие дни остаются, будущие уходят. */
  private async syncVacationRecord(
    emp: { id: string; userId?: string | null; status?: EmployeeStatus | null },
    prevFrom: string | null,
    vacation: { from: string; until: string } | null,
    paid: boolean,
  ) {
    try {
      const q = (sql: string, params: unknown[]) => this.repo.manager.query(sql, params);
      const current: Array<{ id: string; dateFrom: string; dateUntil: string }> = emp.status === EmployeeStatus.VACATION && prevFrom
        ? await q(
          `SELECT id, to_char("dateFrom", 'YYYY-MM-DD') AS "dateFrom", to_char("dateUntil", 'YYYY-MM-DD') AS "dateUntil" FROM employee_vacations
            WHERE "employeeId" = $1 AND "dateFrom" = $2 ORDER BY "createdAt" DESC LIMIT 1`,
          [emp.id, prevFrom],
        )
        : [];
      const rec = current[0] ?? null;
      if (vacation) {
        // Прошлый отпуск уже кончился (крон ещё не сбросил статус), а ставят
        // новый — это новая запись, прошлую не переписываем.
        if (rec && vacation.from <= rec.dateUntil) {
          await q(
            `UPDATE employee_vacations SET "dateFrom" = $2, "dateUntil" = $3, paid = $4, "userId" = $5, "updatedAt" = now() WHERE id = $1`,
            [rec.id, vacation.from, vacation.until, paid, emp.userId ?? null],
          );
        } else {
          await q(
            `INSERT INTO employee_vacations ("employeeId", "userId", "dateFrom", "dateUntil", paid) VALUES ($1, $2, $3, $4, $5)`,
            [emp.id, emp.userId ?? null, vacation.from, vacation.until, paid],
          );
        }
      } else if (rec) {
        const today = dushanbeToday();
        if (rec.dateFrom >= today) {
          await q(`DELETE FROM employee_vacations WHERE id = $1`, [rec.id]);
        } else {
          await q(
            `UPDATE employee_vacations SET "dateUntil" = LEAST("dateUntil", $2::date - 1), "updatedAt" = now() WHERE id = $1`,
            [rec.id, today],
          );
        }
      }
    } catch (e: any) {
      this.logger.warn(`vacation record not synced for ${emp.id}: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  async update(id: string, dto: UpdateEmployeeDto, actor?: { id: string; name?: string; role?: string; secondaryRole?: string | null }) {
    const emp = await this.findOne(id);
    const oldPosition = emp.position;
    const oldSalary = Number(emp.salary || 0);
    const oldUser = emp.userId ? await this.userRepo.findOne({ where: { id: emp.userId } }) : null;
    const oldRole = oldUser?.role;
    // Учётку основателя и администратора правит только основатель.
    this.assertCanTouch(oldUser, emp, actor);
    // Отпуск: «В отпуске» требует даты «по», другой статус даты сбрасывает.
    const vacation = this.normalizeVacation(emp, dto);
    const changesVacation = vacation !== undefined && (
      (ymd(dto.vacationFrom) ?? null) !== (ymd(emp.vacationFrom) ?? null)
      || (ymd(dto.vacationUntil) ?? null) !== (ymd(emp.vacationUntil) ?? null)
      || (dto.vacationPaid !== undefined && !!dto.vacationPaid !== !!emp.vacationPaid)
    );

    // Смена email и включение/отключение учётной записи — операции уровня
    // администратора: подменив email, можно запросить сброс пароля на свой
    // адрес и войти под чужой учёткой, а status=inactive мгновенно лишает
    // человека доступа. Тому, кто правит карточки по гранту, это недоступно.
    if (!this.isTopActor(actor)) {
      const changesEmail = !!dto.email && !!oldUser && dto.email !== oldUser.email;
      // Статус (в т.ч. отпуск) закрывает человеку CRM — это решает руководство.
      const changesStatus = (dto.status !== undefined && dto.status !== emp.status) || changesVacation;
      if (changesEmail || changesStatus) {
        throw new ForbiddenException(
          'Менять email и статус учётной записи может только администратор или основатель',
        );
      }
      // Сменить себе роль через карточку сотрудника тоже нельзя.
      if ((dto as any).role && emp.userId && emp.userId === actor?.id) {
        throw new ForbiddenException('Нельзя менять собственную роль');
      }
    }

    // Strip role/secondaryRole from dto before updating employee
    // (обе роли принадлежат User, а не Employee)
    // userId тоже не принимаем (27.11.2026): к какой учётке привязана
    // карточка, решается при создании, а не правкой.
    const { role: rawRoleParam, secondaryRole: rawSecondaryParam, userId: _linkedUserId, ...empDto } = dto as any;
    // Упразднённую роль (designer, 18.11.2026) не назначаем — переводим.
    const newRoleParam = assignableRole(rawRoleParam as string | undefined);
    const secondaryRoleParam = assignableRole(rawSecondaryParam as string | null | undefined);
    try {
      await this.repo.update(id, empDto);
    } catch (e: any) {
      // Ошибку базы показываем как есть: без логов Railway иначе не понять,
      // что не так (так 27.10 молча падал статус «В отпуске»).
      const reason = String(e?.message || e).slice(0, 200);
      this.logger.error(`employee ${id} not updated: ${reason}`);
      throw new InternalServerErrorException(`Не удалось сохранить сотрудника: ${reason}`);
    }

    // ── Record salary history if salary actually changed ──────────────
    if (dto.salary !== undefined && Number(dto.salary) !== oldSalary) {
      await this.salaryHistoryRepo.save(this.salaryHistoryRepo.create({
        employeeId: id,
        salary: Number(dto.salary),
        effectiveFrom: new Date(),
        changedById: actor?.id,
      }));
    }

    // Синхронизируем User: обновляем все общие поля + role
    let resolvedRole: UserRole | undefined;
    let positionDidntMatchRole = false;

    if (emp.userId) {
      const userUpdate: Partial<User> = {};
      if (dto.fullName) userUpdate.name = dto.fullName;
      if (dto.email) userUpdate.email = dto.email;
      if ((dto as any).avatar !== undefined) userUpdate.avatar = (dto as any).avatar;
      // В отпуске войти можно (откроется только профиль) — закрывает вход
      // только «Неактивный».
      if (dto.status !== undefined) userUpdate.isActive = dto.status !== EmployeeStatus.INACTIVE;

      // Determine new role: explicit role param > position-derived
      if (newRoleParam && !this.isTopActor(actor)) {
        // Роль сотрудника — это его права в системе. Раздача ролей остаётся
        // за руководством, даже если правку карточек выдали грантом.
        throw new ForbiddenException('Менять роль сотрудника может только администратор или основатель');
      }
      if (newRoleParam) {
        // Роли admin/founder назначает только основатель.
        const isElevated = [UserRole.ADMIN, UserRole.FOUNDER].includes(newRoleParam as UserRole);
        const actorIsFounder = actor?.role === 'founder';
        if (isElevated && !actorIsFounder) {
          // Silently ignore escalation attempts from non-founder
        } else {
          resolvedRole = newRoleParam as UserRole;
        }
      } else if (
        dto.position && dto.position !== oldPosition
        // Роль по тексту должности — только когда правит руководство и не
        // себе (15.11.2026): иначе обладатель гранта «Сотрудники —
        // редактирование» вписывал себе «Руководитель SMM» и получал роль.
        && this.isTopActor(actor) && emp.userId !== actor?.id
      ) {
        const derived = this.positionToRole(dto.position);
        // Block escalation to admin/founder through position text — only explicit role
        // param from founder can grant these. Ignore silently, flag as unmatched.
        if (derived && ![UserRole.ADMIN, UserRole.FOUNDER].includes(derived)) {
          resolvedRole = derived;
        } else if (!derived) {
          positionDidntMatchRole = true;
        }
      }
      if (resolvedRole && resolvedRole !== oldRole) {
        // Enforce single founder in the system.
        // Use ::text cast to avoid enum resolution errors if migration hasn't run.
        if (resolvedRole === UserRole.FOUNDER) {
          const [{ count }] = await this.userRepo.manager.query(
            `SELECT COUNT(*)::int AS count FROM users WHERE role::text = 'founder'`,
          );
          if (count > 0) throw new ConflictException('В системе уже зарегистрирован основатель');
        }
        userUpdate.role = resolvedRole;
        // Если новая основная роль совпала с текущей второй — снимаем
        // вторую, чтобы роли не дублировались.
        if (oldUser?.secondaryRole === resolvedRole) {
          userUpdate.secondaryRole = null;
        }
      }

      // ── Вторая (дополнительная) роль ───────────────────────────────
      // Назначать/снимать может только admin/founder/co_founder.
      // Привилегированные роли второй ролью не назначаются; вторая роль
      // не может совпадать с основной. Пустая строка/null — снять.
      if (secondaryRoleParam !== undefined) {
        const actorCanAssign = ['admin', 'founder'].includes(actor?.role || '');
        if (actorCanAssign) {
          const value = (secondaryRoleParam || null) as UserRole | null;
          const forbidden = [UserRole.ADMIN, UserRole.FOUNDER];
          const primary = resolvedRole || oldRole;
          if (value === null) {
            userUpdate.secondaryRole = null;
          } else if (
            Object.values(UserRole).includes(value)
            && !forbidden.includes(value)
            && value !== primary
          ) {
            userUpdate.secondaryRole = value;
          }
          // Невалидное значение — молча игнорируем (как эскалацию роли).
        }
      }

      if (Object.keys(userUpdate).length > 0) {
        await this.userRepo.update(emp.userId, userUpdate);
        this.gateway.notifyUser(emp.userId, 'me:changed', userUpdate);
        // Сделали неактивным — его съёмки, монтаж и макеты переходят к
        // следующему (21.11.2026), а не висят на человеке, который не входит.
        if (userUpdate.isActive === false && oldUser?.isActive !== false) {
          await this.announceLeaving(emp.userId);
        }
      } else if (changesVacation || (dto.status !== undefined && dto.status !== emp.status)) {
        // Отпуск начался/кончился — открытая вкладка сама перезапросит профиль.
        this.gateway.notifyUser(emp.userId, 'me:changed', {});
      }
    }
    if (vacation !== undefined) {
      await this.syncVacationAbsences(emp.userId, vacation);
      const paid = dto.vacationPaid !== undefined ? !!dto.vacationPaid : !!emp.vacationPaid;
      await this.syncVacationRecord(emp, ymd(emp.vacationFrom), vacation, paid);
    }

    // Сумму оклада в ленту событий не пишем (15.11.2026): ленту видят те,
    // кому зарплаты не положены. Остаётся отметка, что оклад меняли.
    const { salary: _salary, ...loggedDto } = dto as any;
    await this.activityLog.log({
      userId: actor?.id,
      userName: actor?.name,
      action: ActivityAction.EMPLOYEE_UPDATE,
      entity: 'employee',
      entityId: id,
      entityName: emp.fullName,
      details: dto.salary !== undefined ? { ...loggedDto, salaryChanged: true } : loggedDto,
    });

    this.gateway.broadcast('employees:changed', {});

    // ── Notify the employee about position/role change via email + telegram ──
    const positionChanged = dto.position !== undefined && dto.position !== oldPosition;
    const roleChanged = !!resolvedRole && resolvedRole !== oldRole;
    if ((positionChanged || roleChanged) && emp.userId && oldUser) {
      const newPositionText = positionChanged ? dto.position! : emp.position;
      const newRoleText = roleChanged ? (ROLE_LABELS[resolvedRole!] || resolvedRole!) : undefined;
      const actorName = actor?.name;

      if (oldUser.email) {
        await this.mailService.sendPositionChanged(
          oldUser.email,
          oldUser.name,
          oldPosition || '—',
          newPositionText,
          newRoleText,
          actorName,
        ).catch(() => { /* logged inside */ });
      }

      // Текст от людей — через escapeHtml (15.11.2026): «<» в должности или
      // имени ломал разметку, и Telegram молча терял сообщение.
      const tg =
        `👤 <b>Изменены ваши данные</b>\n\n` +
        (positionChanged ? `🏷 Должность: <b>${escapeHtml(newPositionText)}</b>\n` : '') +
        (roleChanged ? `🎭 Роль: <b>${escapeHtml(newRoleText)}</b>\n` : '') +
        (actorName ? `\n👤 Изменил: ${escapeHtml(actorName)}` : '');
      await this.telegramService.sendToUser(emp.userId, tg).catch(() => {});
    }

    const updated = await this.findOne(id);
    // Attach warning to response so frontend can show a toast
    if (positionDidntMatchRole) {
      (updated as any)._warning = 'Должность не соответствует стандартной роли — роль осталась прежней';
    }
    return updated;
  }

  /** Сотрудник ушёл из работы — слушатели забирают у него открытую работу
   *  (см. common/user-events). Сбой передачи уход не отменяет. */
  private async announceLeaving(userId: string) {
    try {
      await this.events?.emitAsync(USER_LEAVING, { userId } as UserLeavingEvent);
    } catch (e) {
      this.logger.warn(`user.leaving ${userId} не обработано: ${(e as Error).message}`);
    }
  }

  async remove(id: string, actor?: { id?: string; role?: string; secondaryRole?: string | null }) {
    const emp = await this.findOne(id);
    const userId = emp.userId;

    // Удаление сотрудника сносит и его учётную запись. Основателя и
    // администраторов удаляет только основатель, себя удалить нельзя —
    // иначе один выданный грант позволял обезглавить компанию.
    // Удаление стирает следы человека без возврата, а резервные копии сейчас
    // не работают — поэтому только основатель (28.11.2026).
    if (!this.isFounderActor(actor)) {
      throw new ForbiddenException('Удалять сотрудников может только основатель. Чтобы закрыть вход — заблокируйте сотрудника или сделайте его неактивным');
    }
    const targetUser = userId ? await this.userRepo.findOne({ where: { id: userId } }) : null;
    this.assertCanTouch(targetUser, emp, actor);
    if (userId && actor?.id && userId === actor.id) {
      throw new ForbiddenException('Нельзя удалить собственную учётную запись');
    }

    await this.activityLog.log({
      action: ActivityAction.EMPLOYEE_DELETE,
      entity: 'employee',
      entityId: id,
      entityName: emp.fullName,
      details: { email: emp.email },
    });

    // Карточки подготовки — до удаления: потом ключ обнулит исполнителя, и
    // карточки станут ничьими, а не перейдут к коллеге (21.11.2026).
    if (userId) await this.announceLeaving(userId);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      if (userId) {
        // Снимаем назначение задач с этого пользователя
        await queryRunner.manager.query(
          `UPDATE tasks SET "assigneeId" = NULL WHERE "assigneeId" = $1`, [userId]
        );
        await queryRunner.manager.query(
          `UPDATE tasks SET "createdById" = NULL WHERE "createdById" = $1`, [userId]
        );
        // Удаляем связанные записи
        await queryRunner.manager.query(`DELETE FROM comments WHERE "authorId" = $1`, [userId]);
        await queryRunner.manager.query(`DELETE FROM time_logs WHERE "employeeId" = $1`, [userId]);
        await queryRunner.manager.query(`DELETE FROM daily_reports WHERE "employeeId" = $1`, [userId]);
        await queryRunner.manager.query(`DELETE FROM notifications WHERE "userId" = $1`, [userId]);
        await queryRunner.manager.query(`DELETE FROM work_sessions WHERE "userId" = $1`, [userId]);
        // activity_logs НЕ удаляем (15.11.2026): это журнал аудита, и стирать
        // его вместе с человеком нельзя. Ключ activity_logs.userId — ON DELETE
        // SET NULL, записи останутся с именем (userName) без ссылки.
      }
      await queryRunner.manager.remove(Employee, emp);
      if (userId) {
        await queryRunner.manager.delete(User, userId);
      }
      await queryRunner.commitTransaction();
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }

    this.gateway.broadcast('employees:changed', {});
    // С задач удалённого сняты исполнитель и автор — списки задач у всех
    // должны это увидеть без опроса страницы (08.11.2026).
    if (userId) this.gateway.broadcast('tasks:changed', { kind: 'bulk' });
    return { message: 'Employee deleted' };
  }

  async toggleSubAdmin(id: string, actor?: { id?: string; role?: string; secondaryRole?: string | null }) {
    // Помощник админа работает с правами admin (effectiveRoleOf), а роль
    // admin назначает только основатель — значит, и этот флаг (15.11.2026).
    if (!this.isFounderActor(actor)) {
      throw new ForbiddenException('Назначать помощника администратора может только основатель');
    }
    const emp = await this.findOne(id);
    emp.isSubAdmin = !emp.isSubAdmin;
    const saved = await this.repo.save(emp);

    await this.activityLog.log({
      action: ActivityAction.EMPLOYEE_SUB_ADMIN,
      entity: 'employee',
      entityId: id,
      entityName: emp.fullName,
      details: { isSubAdmin: saved.isSubAdmin },
    });

    return saved;
  }

  /** Переключает флаг «сторисмейкер». Открывает доступ к историям всех
   *  SMM-проектов без выдачи других прав роли. */
  async toggleStoryMaker(id: string) {
    const emp = await this.findOne(id);
    emp.isStoryMaker = !emp.isStoryMaker;
    const saved = await this.repo.save(emp);

    await this.activityLog.log({
      action: ActivityAction.EMPLOYEE_UPDATE,
      entity: 'employee',
      entityId: id,
      entityName: emp.fullName,
      details: { isStoryMaker: saved.isStoryMaker },
    });

    this.gateway.broadcast('employees:changed', {});
    return saved;
  }

  getDepartments() {
    return this.repo
      .createQueryBuilder('e')
      .select('DISTINCT e.department', 'department')
      .getRawMany();
  }

  getStats() {
    return this.repo
      .createQueryBuilder('e')
      .select('e.department', 'department')
      .addSelect('COUNT(*)', 'count')
      .addSelect('e.status', 'status')
      .groupBy('e.department, e.status')
      .getRawMany();
  }

  /** Maps a Russian position string to a UserRole enum value (normalized).
   *  Применяется только к чужой карточке и только руководством (см. update).
   *  Never returns FOUNDER or ADMIN — those are privileged roles and can only
   *  be set explicitly via the `role` parameter by an actor with sufficient
   *  rights, never inferred from free-text position. */
  private positionToRole(position: string): UserRole | undefined {
    if (!position) return undefined;
    const norm = position.toLowerCase().replace(/[\s\-—_]+/g, '').trim();

    // Руководители направлений. «Главный SMM» больше не роль —
    // руководящие SMM-должности теперь дают smm_director.
    if (norm.includes('руководительsmm') || norm.includes('главныйsmm') || norm.includes('headsmm')
      || (norm.includes('smm') && (norm.includes('главн') || norm.includes('head') || norm.includes('руковод')))) return UserRole.SMM_DIRECTOR;
    if (norm.includes('таргетолог') || norm.includes('targetolog')) return UserRole.TARGETOLOGIST;
    if (norm.includes('продюсер') || norm.includes('producer')) return UserRole.PRODUCER;
    if (norm.includes('smm')) return UserRole.SMM_SPECIALIST;
    // «Монтажёр-дизайнер» (18.11.2026): и дизайнер, и монтажёр — одна роль.
    if (norm.includes('дизайнер') || norm.includes('designer')) return UserRole.VIDEO_EDITOR;
    if (norm.includes('монтаж') || norm.includes('editor')) return UserRole.VIDEO_EDITOR;
    if (norm.includes('видеограф') || norm.includes('videograph')) return UserRole.VIDEOGRAPHER;
    if (norm.includes('продаж') || norm.includes('sales'))
      return norm.includes('разработ') || norm.includes('dev')
        ? UserRole.SALES_MANAGER_DEV
        : UserRole.SALES_MANAGER_SMM;
    if (norm.includes('разработчик') || norm.includes('developer') || norm.includes('программист')) return UserRole.DEVELOPER;
    if (norm.includes('сотрудник') || norm.includes('employee')) return UserRole.EMPLOYEE;
    // Explicitly NOT derived from position: FOUNDER, ADMIN
    return undefined;
  }

  /** Ensure a role enum value exists in PostgreSQL before writing it */
}
