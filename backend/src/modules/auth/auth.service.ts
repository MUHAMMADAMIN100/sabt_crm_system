import { Injectable, UnauthorizedException, ConflictException, NotFoundException, BadRequestException, ForbiddenException, HttpException, HttpStatus, OnModuleInit, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, ILike } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { authenticator } = require('otplib');
import * as QRCode from 'qrcode';
import { User, UserRole } from '../users/user.entity';
import { Employee, EmployeeStatus } from '../employees/employee.entity';
import { dushanbeToday, vacationNow } from '../employees/vacation';
import { assignableRole, effectiveRoleOf } from './roles.helper';
import { WorkSession } from './work-session.entity';
import { RefreshToken } from './refresh-token.entity';
import { SecurityEventType } from './security-event.entity';
import { SecurityAuditService } from './security-audit.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityAction } from '../activity-log/activity-log.entity';
import { MailService } from '../mail/mail.service';
import { AppGateway } from '../gateway/app.gateway';
import type { Request } from 'express';
import { IMPERSONATION_TTL, impersonationDenial } from './impersonation';
import { LEGACY_DEFAULT_PASSWORD } from '../../common/temp-password';

/** Время жизни refresh-токена.
 *
 *  По решению владельца вход на устройстве живёт «навсегда»: сотрудник
 *  логинится один раз, и сессия сбрасывается только явным «Выйти»,
 *  блокировкой аккаунта или сменой пароля (все три пути отзывают токены,
 *  см. revokeAllRefresh). 10 лет здесь — «бессрочно» на практике, притом
 *  ротация при каждом заходе выпускает свежий токен с новым сроком, так
 *  что активная сессия не истечёт никогда. */
const REFRESH_TTL_DAYS = 3650;

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(Employee) private employeeRepo: Repository<Employee>,
    @InjectRepository(WorkSession) private sessionRepo: Repository<WorkSession>,
    @InjectRepository(RefreshToken) private refreshRepo: Repository<RefreshToken>,
    private jwtService: JwtService,
    private activityLog: ActivityLogService,
    private mailService: MailService,
    private gateway: AppGateway,
    private audit: SecurityAuditService,
  ) {}

  /** Рантайм-миграция: расширяем themeColor до 128 символов — теперь там пара
   *  тем (светлая+тёмная, до 69 симв.). Идемпотентно, без отдельной миграции. */
  async onModuleInit() {
    try {
      await this.userRepo.manager.query(
        `ALTER TABLE users ALTER COLUMN "themeColor" TYPE varchar(128)`,
      );
    } catch (e: any) {
      this.logger.warn(`themeColor widen failed: ${e?.message || e}`);
    }
    try {
      await this.userRepo.manager.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS "extraPermissions" jsonb`,
      );
    } catch (e: any) {
      this.logger.warn(`extraPermissions column add failed: ${e?.message || e}`);
    }
    try {
      // Персональные ЗАПРЕТЫ доступов — снимают право, которое есть по роли.
      await this.userRepo.manager.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS "deniedPermissions" jsonb`,
      );
    } catch (e: any) {
      this.logger.warn(`deniedPermissions column add failed: ${e?.message || e}`);
    }
    try {
      // Метка смены пароля: по ней отвергаются токены, выданные раньше.
      await this.userRepo.manager.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS "passwordChangedAt" timestamp`,
      );
    } catch (e: any) {
      this.logger.warn(`passwordChangedAt column add failed: ${e?.message || e}`);
    }
    try {
      // Обязательная смена пароля при входе (15.11.2026, миграция 1833).
      await this.userRepo.manager.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS "mustChangePassword" boolean NOT NULL DEFAULT false`,
      );
    } catch (e: any) {
      this.logger.warn(`mustChangePassword column add failed: ${e?.message || e}`);
    }
    try {
      // FCM-токены устройств мобильного приложения (пуш-уведомления).
      await this.userRepo.manager.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS "fcmTokens" jsonb`,
      );
    } catch (e: any) {
      this.logger.warn(`fcmTokens column add failed: ${e?.message || e}`);
    }
  }

  // ─── Refresh tokens ──────────────────────────────────────────────────

  /** Хешируем сырой токен sha256 — в БД храним только hash. */
  private hashToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  /** Выпустить новый refresh: сгенерировать 256-битный random, сохранить hash. */
  async issueRefreshToken(userId: string, req?: Request | null): Promise<string> {
    const raw = crypto.randomBytes(48).toString('hex');
    const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000);
    const ip = req ? this.extractIp(req) : null;
    const ua = req?.headers?.['user-agent']?.toString().slice(0, 500) || null;
    await this.refreshRepo.save(this.refreshRepo.create({
      userId,
      tokenHash: this.hashToken(raw),
      revokedAt: null,
      replacedBy: null,
      expiresAt,
      ip,
      userAgent: ua,
    }));
    return raw;
  }

  /** Отозвать цепочку ротаций, выросшую из этого токена: он сам и все, кем
   *  его последовательно заменяли. Так кража гасится целиком, но сессии на
   *  других устройствах (у них своя цепочка) остаются живы. */
  private async revokeChain(start: RefreshToken): Promise<number> {
    const now = new Date();
    let current: RefreshToken | null = start;
    const seen = new Set<string>();
    let count = 0;
    // Ограничение на длину прохода — защита от кольца в данных.
    while (current && !seen.has(current.id) && seen.size < 500) {
      seen.add(current.id);
      if (!current.revokedAt) {
        await this.refreshRepo.update({ id: current.id }, { revokedAt: now });
      }
      count++;
      const nextId: string | null = current.replacedBy;
      current = nextId ? await this.refreshRepo.findOne({ where: { id: nextId } }) : null;
    }
    return count;
  }

  /** Использовать refresh: проверить, отозвать старый, выпустить новый.
   *  Возвращает {accessToken, refreshToken, user}. Предъявлен уже-отозванный
   *  токен — гасим цепочку, из которой он вырос (см. revokeChain); сессии на
   *  других устройствах при этом не трогаем. */
  async refresh(rawRefreshToken: string, req?: Request | null) {
    if (!rawRefreshToken) throw new UnauthorizedException('No refresh token');
    const hash = this.hashToken(rawRefreshToken);
    const found = await this.refreshRepo.findOne({ where: { tokenHash: hash } });
    if (!found) {
      await this.audit.log({ type: SecurityEventType.REFRESH_REUSE, req, details: { reason: 'unknown_hash' } });
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (found.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh expired');
    }
    if (found.revokedAt) {
      // Токен уже был использован для ротации. Два принципиально разных случая:
      //
      //  1) Гонка вкладок: сотрудник открыл систему в двух вкладках, обе
      //     одновременно пошли продлевать сессию одним и тем же токеном.
      //     Первая успела, вторая пришла с «уже использованным». Это НЕ
      //     кража — без грейс-окна мы разлогинивали человека на всех
      //     устройствах на ровном месте (главная причина «постоянно
      //     просит вход заново»).
      //
      //  2) Настоящее повторное использование спустя время — признак
      //     украденного токена: отзываем все сессии пользователя.
      const ageMs = Date.now() - new Date(found.revokedAt).getTime();
      // Окно с большим запасом: вкладка может «спать» неделями — закрыл
      // крышку ноутбука в пятницу, открыл в понедельник; уехал в отпуск и
      // вернулся. Сутки не хватало: вкладка просыпалась со своим прошлым
      // токеном, и человека выбрасывало со ВСЕХ устройств разом.
      const GRACE_MS = 30 * 24 * 60 * 60 * 1000;
      // Грейс — ТОЛЬКО для токена, отозванного ротацией (replacedBy заполнен).
      // Токены, отозванные logout/блокировкой/сменой пароля, идут без
      // replacedBy — им грейс давать нельзя, иначе «Выйти» не выходил бы.
      if (!found.replacedBy || ageMs > GRACE_MS) {
        // Гасим ТОЛЬКО эту цепочку ротаций, а не все сессии человека.
        // Раньше один протухший токен с забытой вкладки выкидывал сотрудника
        // и с телефона, и со второго компьютера — цена ошибки была куда выше
        // пользы. Украденный токен всё равно обезврежен: и он сам, и всё, что
        // из него выросло, отозвано.
        const revoked = await this.revokeChain(found);
        await this.audit.log({
          type: SecurityEventType.REFRESH_REUSE,
          userId: found.userId,
          req,
          details: { reason: 'reuse_of_revoked', revokedInChain: revoked },
        });
        throw new UnauthorizedException('Refresh token reused — session revoked');
      }
      // Внутри грейс-окна продолжаем как с валидным токеном: обе вкладки
      // получают свои свежие пары и живут дальше.
    }
    const user = await this.userRepo.findOne({ where: { id: found.userId } });
    if (!user || !user.isActive || user.isBlocked) throw new UnauthorizedException('User inactive');

    // Rotation: помечаем старый, выпускаем новый.
    const newRaw = await this.issueRefreshToken(user.id, req);
    const newHash = this.hashToken(newRaw);
    const newRow = await this.refreshRepo.findOne({ where: { tokenHash: newHash } });
    await this.refreshRepo.update({ id: found.id }, { revokedAt: new Date(), replacedBy: newRow?.id || null });

    // Роль — та же, что у входа и /auth/me: помощник админа = admin (15.11.2026).
    const employee = await this.employeeRepo.findOne({ where: { userId: user.id } });
    const role = effectiveRoleOf(user.role, employee?.isSubAdmin);
    const accessToken = this.jwtService.sign({ sub: user.id, email: user.email, role });
    await this.audit.log({ type: SecurityEventType.TOKEN_REFRESH, userId: user.id, req });
    return { accessToken, refreshToken: newRaw, user: { ...this.sanitize(user), role } };
  }

  /** Отозвать все refresh'ы пользователя — на logout / при смене пароля. */
  async revokeAllRefresh(userId: string): Promise<void> {
    await this.refreshRepo.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  /** IP клиента — req.ip: main.ts ставит `trust proxy 1`, и Express берёт
   *  адрес, дописанный нашим прокси. Левый X-Forwarded-For подделывает сам
   *  клиент — так обходили блокировку входа по IP (15.11.2026). */
  private extractIp(req: Request): string | null {
    return req.ip || req.socket?.remoteAddress || null;
  }

  async getSecurityLog(opts: { type?: SecurityEventType; limit?: number } = {}) {
    const events = await this.audit.list(opts);
    return { events };
  }

  async register(dto: RegisterDto, req?: Request | null) {
    // Открытая регистрация ОТКЛЮЧЕНА. Новых сотрудников добавляет
    // администратор / основатель / сооснователь через раздел
    // «Сотрудники». Единственное исключение — bootstrap самого первого
    // владельца: register открыт, только пока в базе нет НИ ОДНОГО
    // пользователя (15.11.2026). Раньше условием было «нет основателя» —
    // и стоило основателю сменить себе роль, регистрация открывалась всем.
    const [{ count: usersCount }] = await this.userRepo.manager.query(
      `SELECT COUNT(*)::int AS count FROM users`,
    );
    if (usersCount > 0) {
      throw new ForbiddenException(
        'Регистрация закрыта. Обратитесь к администратору для создания учётной записи.',
      );
    }

    const exists = await this.userRepo.findOne({ where: { email: dto.email } });
    if (exists) throw new ConflictException('Email already in use');

    // SECURITY: запрещаем self-register на привилегированные роли.
    // ADMIN, SMM_DIRECTOR, менеджеры продаж —
    // назначаются администратором/основателем через /users, а не
    // выдаются открытой формой регистрации.
    const PRIVILEGED_ROLES_BLOCKED_FROM_REGISTER = [
      UserRole.ADMIN,
      UserRole.SMM_DIRECTOR,
      UserRole.SALES_MANAGER_SMM,
      UserRole.SALES_MANAGER_DEV,
    ];
    if (dto.role && PRIVILEGED_ROLES_BLOCKED_FROM_REGISTER.includes(dto.role)) {
      throw new ForbiddenException(
        'Эта роль назначается администратором. Зарегистрируйтесь как сотрудник, затем дождитесь назначения роли.',
      );
    }

    // Enforce single founder per system (::text cast avoids enum resolution errors)
    if (dto.role === UserRole.FOUNDER) {
      const [{ count }] = await this.userRepo.manager.query(
        `SELECT COUNT(*)::int AS count FROM users WHERE role::text = 'founder'`,
      );
      if (count > 0) throw new ConflictException('В системе уже зарегистрирован основатель');
    }

    const user = this.userRepo.create({
      name: dto.name,
      email: dto.email,
      password: dto.password,
      // Упразднённая роль (designer, 18.11.2026) → «Монтажёр-дизайнер».
      role: assignableRole(dto.role) || UserRole.EMPLOYEE,
    });
    await this.userRepo.save(user);

    // Auto-create employee record
    const existingEmployee = await this.employeeRepo.findOne({ where: { email: dto.email } });
    if (!existingEmployee) {
      const employee = this.employeeRepo.create({
        fullName: dto.name,
        email: dto.email,
        position: dto.position || 'Сотрудник',
        department: 'Общий',
        phone: dto.phone || null,
        telegram: dto.telegram || null,
        instagram: dto.instagram || null,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
        hireDate: new Date(),
        status: EmployeeStatus.ACTIVE,
        userId: user.id,
      });
      await this.employeeRepo.save(employee);
    } else {
      existingEmployee.userId = user.id;
      if (dto.telegram) existingEmployee.telegram = dto.telegram;
      if (dto.instagram) existingEmployee.instagram = dto.instagram;
      if (dto.phone) existingEmployee.phone = dto.phone;
      await this.employeeRepo.save(existingEmployee);
    }

    this.gateway.broadcast('employees:changed', {});

    await this.activityLog.log({
      userId: user.id,
      userName: user.name,
      action: ActivityAction.REGISTER,
      entity: 'user',
      entityId: user.id,
      entityName: user.name,
      details: { email: user.email, role: user.role },
    });

    const token = this.jwtService.sign({ sub: user.id, email: user.email, role: user.role });
    const refreshToken = await this.issueRefreshToken(user.id, req);
    await this.audit.log({ type: SecurityEventType.LOGIN_SUCCESS, userId: user.id, email: user.email, req, details: { via: 'register' } });
    const emp = await this.employeeRepo.findOne({ where: { userId: user.id } });
    return {
      token,
      refreshToken,
      user: {
        ...this.sanitize(user),
        position: emp?.position || null,
        department: emp?.department || null,
      },
    };
  }

  /** Находит пользователя по логину: полный email (без учёта регистра) ИЛИ
   *  только логин (часть до @) — на любом домене. Если по логину несколько
   *  кандидатов (один логин на разных доменах) — возвращаем null (нужен полный
   *  email). */
  private async resolveLoginUser(input: string | undefined | null): Promise<User | null> {
    const raw = (input || '').trim();
    if (!raw) return null;
    if (raw.includes('@')) {
      return this.userRepo.findOne({ where: { email: ILike(raw) } });
    }
    // Только логин (без @) — ищем по части до @ на любом домене.
    const esc = raw.replace(/[\\%_]/g, m => '\\' + m);
    const candidates = await this.userRepo.find({ where: { email: ILike(`${esc}@%`) } });
    const exact = candidates.filter(
      u => (u.email.split('@')[0] || '').toLowerCase() === raw.toLowerCase(),
    );
    return exact.length === 1 ? exact[0] : null;
  }

  async login(dto: LoginDto, req?: Request | null) {
    // Распознавание логина: можно ввести полный email (любой домен, без учёта
    // регистра) ИЛИ только логин (часть до @) — тогда находим пользователя по
    // совпадению логина на любом домене (gmail/icloud/…). Так вход работает не
    // только для gmail.
    const user = await this.resolveLoginUser(dto.email);
    // Ключ блокировки — один на аккаунт (15.11.2026): email найденного
    // пользователя, иначе введённое без пробелов и в нижнем регистре.
    // Раньше «Ivan@x.tj», «ivan@x.tj» и «ivan» считались разными, и каждый
    // вариант давал свои 5 попыток.
    const lockKey = (user?.email || dto.email || '').trim().toLowerCase() || null;

    // ─── Account lockout: проверяем ДО валидации пароля ────────────────
    // 5 неудач по email или 20 с одного IP за 15 минут → блок на 15 мин.
    // Это защищает и от bruteforce конкретного аккаунта, и от перебора
    // паролей по списку email с одного IP.
    const ip = req ? this.extractIp(req) : null;
    const lock = await this.audit.checkLoginLockout(lockKey, ip);
    if (lock.locked) {
      await this.audit.log({
        type: SecurityEventType.LOGIN_BLOCKED,
        email: lockKey,
        req,
        details: { reason: `lockout_by_${lock.by}`, count: lock.count },
      });
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: lock.by === 'email'
            ? 'Слишком много неудачных попыток входа. Попробуйте через 15 минут.'
            : 'Слишком много неудачных попыток с вашего IP. Попробуйте через 15 минут.',
          retryAfterSec: lock.retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!user || !(await user.validatePassword(dto.password))) {
      await this.audit.log({
        type: SecurityEventType.LOGIN_FAIL,
        email: lockKey,
        userId: user?.id ?? null,
        req,
        details: { reason: user ? 'bad_password' : 'unknown_email' },
      });
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.isBlocked) {
      await this.audit.log({ type: SecurityEventType.LOGIN_BLOCKED, userId: user.id, email: user.email, req });
      const blockedByLabel = user.blockedByRole === 'founder'
        ? 'основатель компании'
        : user.blockedByRole === 'admin'
          ? 'администратор'
          : (user.blockedByName || 'администрация');
      const reasonText = user.blockReason ? `\nПричина: ${user.blockReason}` : '';
      throw new UnauthorizedException(`Вас заблокировал ${blockedByLabel}${user.blockedByName ? ` (${user.blockedByName})` : ''}.${reasonText}`);
    }
    if (!user.isActive) throw new UnauthorizedException('Account is deactivated');

    // 2FA: если включена, требуем поле twoFactorCode в DTO.
    if (user.twoFactorEnabled && user.twoFactorSecret) {
      const code = (dto as any).twoFactorCode as string | undefined;
      if (!code) throw new UnauthorizedException('2FA_REQUIRED');
      const ok = authenticator.check(code, user.twoFactorSecret);
      if (!ok) {
        // С email — чтобы неверный код считался в блокировку входа (15.11.2026).
        await this.audit.log({ type: SecurityEventType.TWO_FACTOR_FAIL, userId: user.id, email: lockKey, req });
        throw new UnauthorizedException('Invalid 2FA code');
      }
    }

    // Check if employee is sub-admin — grant admin access (but don't downgrade founder/co_founder)
    const employee = await this.employeeRepo.findOne({ where: { userId: user.id } });
    const effectiveRole = effectiveRoleOf(user.role, employee?.isSubAdmin);

    // Вошли старым общим паролем — сменить при входе (15.11.2026). Миграция
    // 1833 отметила такие учётки разово; это — страховка для пропущенных.
    if (dto.password === LEGACY_DEFAULT_PASSWORD && !user.mustChangePassword) {
      user.mustChangePassword = true;
      await this.userRepo.update(user.id, { mustChangePassword: true })
        .catch((e: any) => this.logger.warn(`mustChangePassword flag failed: ${e?.message || e}`));
    }

    const token = this.jwtService.sign({ sub: user.id, email: user.email, role: effectiveRole });
    const sanitized = this.sanitize(user);

    // Закрываем все «висящие» сессии пользователя (если в прошлый раз он
    // не вышел явно). logoutAt = lastSeenAt (реальное время последней
    // активности по heartbeat), либо loginAt если heartbeat'ов не было.
    const open = await this.sessionRepo.find({ where: { userId: user.id, logoutAt: IsNull() } });
    for (const s of open) {
      const end = s.lastSeenAt ? new Date(s.lastSeenAt) : new Date(s.loginAt);
      s.logoutAt = end;
      const ms = Math.max(0, end.getTime() - new Date(s.loginAt).getTime());
      s.durationHours = parseFloat((ms / 3600000).toFixed(4));
    }
    if (open.length > 0) await this.sessionRepo.save(open);

    // Start work session. Дата смены — по Душанбе (15.11.2026): сервер в UTC,
    // и вход до 05:00 по Душанбе записывался во вчерашний день.
    const now = new Date();
    const today = dushanbeToday();
    const session = this.sessionRepo.create({
      userId: user.id,
      loginAt: now,
      lastSeenAt: now,
      date: today,
    });
    await this.sessionRepo.save(session);

    await this.activityLog.log({
      userId: user.id,
      userName: user.name,
      action: ActivityAction.LOGIN,
      entity: 'user',
      entityId: user.id,
      entityName: user.name,
      details: { role: effectiveRole },
    });
    await this.audit.log({ type: SecurityEventType.LOGIN_SUCCESS, userId: user.id, email: user.email, req });

    const refreshToken = await this.issueRefreshToken(user.id, req);

    return {
      token,
      refreshToken,
      user: {
        ...sanitized,
        role: effectiveRole,
        position: employee?.position || null,
        department: employee?.department || null,
        isSubAdmin: employee?.isSubAdmin || false,
        isStoryMaker: employee?.isStoryMaker || false,
      },
    };
  }

  // ─── 2FA (TOTP) ──────────────────────────────────────────────────────

  /** Сгенерировать новый secret и QR-картинку. 2FA НЕ включается до
   *  успешной проверки первого кода в enable2FA(). */
  async setup2FA(userId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    // Включённую 2FA не перенастраиваем (15.11.2026): setup затирал секрет и
    // выключал защиту без кода — украденной сессии хватало, чтобы снять 2FA.
    // Сначала «Отключить» с кодом из приложения, потом настроить заново.
    if (user.twoFactorEnabled) {
      throw new BadRequestException('Двухфакторная защита уже включена. Чтобы настроить заново, сначала отключите её кодом из приложения.');
    }
    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.keyuri(user.email, 'sabt CRM', secret);
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl);
    // Сохраняем секрет, но enabled остаётся false — пользователь должен
    // подтвердить кодом из приложения, что QR действительно отсканирован.
    await this.userRepo.update(userId, { twoFactorSecret: secret, twoFactorEnabled: false });
    return { secret, otpauthUrl, qrDataUrl };
  }

  async enable2FA(userId: string, code: string, req?: Request | null) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user || !user.twoFactorSecret) throw new BadRequestException('2FA setup not started');
    if (!authenticator.check(code, user.twoFactorSecret)) {
      await this.audit.log({ type: SecurityEventType.TWO_FACTOR_FAIL, userId, req });
      throw new BadRequestException('Invalid 2FA code');
    }
    await this.userRepo.update(userId, { twoFactorEnabled: true });
    await this.audit.log({ type: SecurityEventType.TWO_FACTOR_ENABLED, userId, req });
    return { ok: true };
  }

  async disable2FA(userId: string, code: string, req?: Request | null) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.twoFactorEnabled && user.twoFactorSecret) {
      if (!authenticator.check(code, user.twoFactorSecret)) {
        await this.audit.log({ type: SecurityEventType.TWO_FACTOR_FAIL, userId, req });
        throw new BadRequestException('Invalid 2FA code');
      }
    }
    await this.userRepo.update(userId, { twoFactorEnabled: false, twoFactorSecret: null });
    await this.audit.log({ type: SecurityEventType.TWO_FACTOR_DISABLED, userId, req });
    return { ok: true };
  }

  /** Heartbeat от активной вкладки — обновляет lastSeenAt текущей
   *  открытой сессии. Если открытой сессии нет (редкий race), молча игнорируем. */
  async heartbeat(userId: string): Promise<void> {
    const session = await this.sessionRepo.findOne({
      where: { userId, logoutAt: IsNull() },
      order: { loginAt: 'DESC' },
    });
    if (session) {
      session.lastSeenAt = new Date();
      await this.sessionRepo.save(session);
    }
  }

  async logout(userId: string, req?: Request | null) {
    const session = await this.sessionRepo.findOne({
      where: { userId, logoutAt: IsNull() },
      order: { loginAt: 'DESC' },
    });
    if (session) {
      const now = new Date();
      session.logoutAt = now;
      session.lastSeenAt = now;
      const ms = now.getTime() - new Date(session.loginAt).getTime();
      session.durationHours = parseFloat((ms / 3600000).toFixed(4));
      await this.sessionRepo.save(session);
    }

    // Отзываем все активные refresh-токены этого пользователя — украденный
    // refresh теперь бесполезен сразу после logout, а не через 30 дней.
    await this.revokeAllRefresh(userId);

    const user = await this.userRepo.findOne({ where: { id: userId } });
    await this.activityLog.log({
      userId,
      userName: user?.name,
      action: ActivityAction.LOGOUT,
      entity: 'user',
      entityId: userId,
    });
    await this.audit.log({ type: SecurityEventType.LOGOUT, userId, email: user?.email, req });

    return { message: 'Logged out' };
  }

  async founderExists(): Promise<boolean> {
    const [{ count }] = await this.userRepo.manager.query(
      `SELECT COUNT(*)::int AS count FROM users WHERE role::text = 'founder'`,
    );
    return count > 0;
  }

  // ─── «Войти как» (13.11.2026) ─────────────────────────────────────
  /** Выдать основателю/админу вход в кабинет сотрудника. Свой вход у него
   *  не трогаем: токен сотрудника живёт в отдельной куке поверх основной,
   *  и «Вернуться» просто её убирает. Правило — impersonationDenial.
   *  Следов не оставляем нигде — ни входа, ни отказа (решение владельца). */
  async impersonate(actorId: string, targetId: string) {
    const actor = await this.userRepo.findOne({ where: { id: actorId } });
    if (!actor) throw new UnauthorizedException();
    const target = await this.userRepo.findOne({ where: { id: targetId } });
    if (!target) throw new NotFoundException('Сотрудник не найден');
    const targetEmp = await this.employeeRepo.findOne({ where: { userId: target.id } });
    const denial = impersonationDenial(actor, target, targetEmp);
    if (denial) throw new ForbiddenException(denial);
    const token = this.jwtService.sign(
      { sub: target.id, email: target.email, role: target.role, imp: actor.id },
      { expiresIn: IMPERSONATION_TTL },
    );
    const me = await this.getMe(target.id);
    return {
      token,
      user: { ...me, impersonator: { id: actor.id, name: actor.name, role: actor.role }, canImpersonate: false },
    };
  }

  async getMe(userId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    const employee = await this.employeeRepo.findOne({ where: { userId } });
    const effectiveRole = effectiveRoleOf(user.role, employee?.isSubAdmin);
    const sanitized = this.sanitize(user);
    // Единая тема оформления на всю компанию — цвета основателя. Персональный
    // выбор темы отключён, поэтому всем отдаём themeColor основателя.
    let themeColor: string | null = (sanitized as any).themeColor ?? null;
    try {
      const founder = await this.userRepo.findOne({
        where: { role: UserRole.FOUNDER },
        order: { createdAt: 'ASC' },
      });
      themeColor = founder?.themeColor ?? null;
    } catch { /* при ошибке оставляем собственный themeColor */ }
    return {
      ...sanitized,
      themeColor,
      role: effectiveRole,
      position: employee?.position || null,
      department: employee?.department || null,
      isSubAdmin: employee?.isSubAdmin || false,
      isStoryMaker: employee?.isStoryMaker || false,
      // Идёт отпуск — фронт открывает только профиль (27.10.2026).
      vacation: vacationNow(employee),
      // Кнопка «Войти как» — по роли из базы, как проверяет сервер (у
      // помощника админа роль на фронте «admin», но входить он не может).
      canImpersonate: [UserRole.FOUNDER, UserRole.ADMIN].includes(user.role)
        || [UserRole.FOUNDER, UserRole.ADMIN].includes((user as any).secondaryRole),
    };
  }

  /** Персональная тема интерфейса в realtimecolors-формате:
   *  5 hex-цветов через дефис (text-background-primary-secondary-accent),
   *  напр. "18181b-fafafa-4f46e5-71717a-22c55e". null/'' — сброс к дефолту.
   *  Валидируем строго по regex, чтобы в БД не попал мусор. */
  async setThemeColor(userId: string, themeColor: string | null) {
    const raw = (themeColor || '').trim().toLowerCase();
    // 5 цветов (легаси, один набор на обе темы) ИЛИ 10 цветов
    // (5 светлая + 5 тёмная — раздельные наборы для режимов).
    const valid = /^[0-9a-f]{6}(-[0-9a-f]{6}){4}((-[0-9a-f]{6}){5})?$/.test(raw);
    const value = valid ? raw : null;
    await this.userRepo.update(userId, { themeColor: value });
    return { themeColor: value };
  }

  async changePassword(userId: string, oldPassword: string, newPassword: string) {
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException('Новый пароль должен содержать минимум 8 символов');
    }
    if (newPassword === LEGACY_DEFAULT_PASSWORD) {
      throw new BadRequestException('Этот пароль знает вся команда — придумайте другой');
    }
    if (newPassword === oldPassword) {
      throw new BadRequestException('Новый пароль совпадает с текущим');
    }
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user || !(await user.validatePassword(oldPassword))) {
      // 400, а не 401 (15.11.2026): на 401 фронт считает сессию истёкшей и
      // идёт продлевать вход, а человек просто ошибся в текущем пароле.
      throw new BadRequestException('Неверный текущий пароль');
    }
    user.password = newPassword;
    user.passwordChangedAt = new Date();
    // Свой пароль задан — обязательная смена выполнена.
    user.mustChangePassword = false;
    await this.userRepo.save(user);

    // Security: при смене пароля отзываем ВСЕ refresh-токены этого юзера.
    // Без этого украденный refresh-cookie продолжал бы выдавать access-токены
    // ещё 30 дней даже после того как жертва сменила пароль чтобы заблокировать
    // атакующего. Помечаем как closed_loop для аудит-трейла.
    await this.revokeAllRefresh(userId);

    await this.activityLog.log({
      userId,
      userName: user.name,
      action: ActivityAction.PASSWORD_CHANGE,
      entity: 'user',
      entityId: userId,
    });

    return { message: 'Password changed' };
  }

  async forgotPassword(email: string) {
    // Always return the same message to prevent user enumeration
    const user = await this.userRepo.findOne({ where: { email } });
    if (!user) return { message: 'If email exists, reset link was sent' };

    const token = crypto.randomBytes(32).toString('hex');
    // В базе — только sha256 токена (15.11.2026): утёкшая выгрузка таблицы
    // не должна давать готовые ссылки сброса пароля. Сам токен уходит в письмо.
    user.resetPasswordToken = this.hashToken(token);
    user.resetPasswordExpires = new Date(Date.now() + 3600000);
    await this.userRepo.save(user);

    // Send token only via email — never return it in the response.
    // Письмо — не дожидаясь (15.11.2026): отправка с повторами шла секунды,
    // и по времени ответа было видно, есть ли такой аккаунт.
    this.mailService.sendPasswordReset(user.email, user.name, token)
      .catch((e: any) => this.logger.error(`password reset mail failed: ${e?.message || e}`));

    return { message: 'If email exists, reset link was sent' };
  }

  async resetPassword(token: string, newPassword: string) {
    // Ищем по хешу: в базе лежит sha256, а не сам токен (15.11.2026).
    const user = token
      ? await this.userRepo.findOne({ where: { resetPasswordToken: this.hashToken(token) } })
      : null;
    if (!user || user.resetPasswordExpires < new Date()) {
      throw new UnauthorizedException('Invalid or expired token');
    }
    if (newPassword === LEGACY_DEFAULT_PASSWORD) {
      throw new BadRequestException('Этот пароль знает вся команда — придумайте другой');
    }
    user.password = newPassword;
    user.passwordChangedAt = new Date();
    // Пароль задал сам человек по ссылке из письма — смена не нужна.
    user.mustChangePassword = false;
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    await this.userRepo.save(user);

    // Security: forgot-password flow часто запускается ИМЕННО потому, что
    // юзер подозревает компрометацию. Отзываем все refresh-токены, чтобы
    // украденная cookie сразу перестала работать (а не жила 30 дней).
    await this.revokeAllRefresh(user.id);

    await this.activityLog.log({
      userId: user.id,
      userName: user.name,
      action: ActivityAction.PASSWORD_RESET,
      entity: 'user',
      entityId: user.id,
    });

    return { message: 'Password updated' };
  }

  async getSessions(userId: string, days = 7) {
    const from = new Date();
    from.setDate(from.getDate() - days + 1);
    from.setHours(0, 0, 0, 0);
    const sessions = await this.sessionRepo.find({
      where: { userId },
      order: { loginAt: 'DESC' },
      take: 30,
    });
    return sessions.filter(s => new Date(s.loginAt) >= from);
  }

  /** Пользователь для ответа API. Ответ — простой объект, @Exclude на нём не
   *  срабатывает, поэтому секреты и тяжёлые поля убираем здесь явно
   *  (15.11.2026): секрет 2FA уходил в /login, /me, /refresh — с ним второй
   *  фактор терял смысл. Картинки и FCM-токены обычно и так не выбраны
   *  (select:false), но если их когда-то подгрузят — наружу не уйдут. */
  private sanitize(user: User) {
    const {
      password, resetPasswordToken, resetPasswordExpires,
      twoFactorSecret, fcmTokens, avatarImage, backgroundImage,
      ...rest
    } = user as User;
    return rest;
  }

}
