import { projectListFields } from '../../common/project-list-fields';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, In } from 'typeorm';
import { Task, TaskStatus } from '../tasks/task.entity';
import { Project, ProjectStatus } from '../projects/project.entity';
import { ProjectPayment } from '../projects/payment.entity';
import { User } from '../users/user.entity';
import { TimeLog } from '../time-tracker/time-log.entity';
import { DailyReport } from '../reports/daily-report.entity';
import { Employee, EmployeeStatus } from '../employees/employee.entity';
import { SalaryHistory } from '../employees/salary-history.entity';
import { WorkSession } from '../auth/work-session.entity';
import { ProjectAd, BudgetSource } from '../project-ads/project-ad.entity';
import { StoryLog } from '../stories/story.entity';
import { getSalesSegment, isSalesManager } from '../../common/sales-segment';
import { AccessUser, isAssignedSalesManager } from '../projects/project-access';
import { DirectionScope } from '../../common/direction-scope';

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(Task) private taskRepo: Repository<Task>,
    @InjectRepository(Project) private projectRepo: Repository<Project>,
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(TimeLog) private timeRepo: Repository<TimeLog>,
    @InjectRepository(DailyReport) private reportRepo: Repository<DailyReport>,
    @InjectRepository(Employee) private employeeRepo: Repository<Employee>,
    @InjectRepository(WorkSession) private sessionRepo: Repository<WorkSession>,
    @InjectRepository(SalaryHistory) private salaryHistoryRepo: Repository<SalaryHistory>,
    @InjectRepository(ProjectPayment) private paymentRepo: Repository<ProjectPayment>,
    @InjectRepository(ProjectAd) private adRepo: Repository<ProjectAd>,
    @InjectRepository(StoryLog) private storyRepo: Repository<StoryLog>,
  ) {}

  /** SQL-фрагменты скоупа направления: подставляются в сводные запросы, чтобы
   *  руководитель направления видел цифры только своей сферы. Без скоупа
   *  (null) возвращаются пустые условия — поведение как было. */
  private scopeSql(scope?: DirectionScope | null) {
    if (!scope) {
      return { params: [] as any[], projects: '', tasks: '', teamUsers: '' };
    }
    return {
      params: [scope.projectTypes, scope.teamRoles],
      // $1 — типы проектов направления, $2 — роли команды направления.
      projects: ` AND "projectType" = ANY($1)`,
      // Задачи направления: привязанные к его проектам ЛИБО поставленные
      // внутри команды (безпроектные поручения руководителя тоже считаются).
      tasks: ` AND (
        "projectId" IN (SELECT id FROM projects WHERE "projectType" = ANY($1))
        OR ("projectId" IS NULL AND (
          "assigneeId" IN (SELECT id FROM users WHERE role = ANY($2) OR "secondaryRole" = ANY($2))
          OR "createdById" IN (SELECT id FROM users WHERE role = ANY($2) OR "secondaryRole" = ANY($2))
        ))
      )`,
      teamUsers: ` AND (role = ANY($2) OR "secondaryRole" = ANY($2))`,
    };
  }

  async getDashboardOverview(scope?: DirectionScope | null) {
    const s = this.scopeSql(scope);
    const [counts, hoursRow] = await Promise.all([
      this.taskRepo.manager.query(`
        SELECT
          (SELECT COUNT(*)::int FROM projects WHERE "isArchived" = false${s.projects})                          AS "totalProjects",
          (SELECT COUNT(*)::int FROM projects WHERE status = 'in_progress' AND "isArchived" = false${s.projects}) AS "activeProjects",
          (SELECT COUNT(*)::int FROM tasks t WHERE true${s.tasks})                                              AS "totalTasks",
          (SELECT COUNT(*)::int FROM tasks t WHERE status = 'done'${s.tasks})                                   AS "doneTasks",
          (SELECT COUNT(*)::int FROM employees e WHERE ${scope
            ? `EXISTS (SELECT 1 FROM users u WHERE u.id = e."userId" AND (u.role = ANY($2) OR u."secondaryRole" = ANY($2)))`
            : 'true'})                                                                                          AS "totalEmployees",
          (SELECT COUNT(*)::int FROM users WHERE "isActive" = true${s.teamUsers})                               AS "totalUsers",
          -- Просроченные: дедлайн прошёл И задача всё ещё в активной работе.
          -- Статусы review/on_pm_review/on_client_approval/approved/published —
          -- исполнитель уже отдал работу, эти не считаем просрочкой.
          -- Истории контент-плана и КП-задачи онбординга не считаем —
          -- так счётчик совпадает со списком GET /tasks/overdue.
          (SELECT COUNT(*)::int FROM tasks t WHERE t.deadline < NOW()
              -- ::text обязателен: в списке есть легаси-статусы, которых нет в
              -- enum'е tasks_status_enum, и Postgres падал бы на приведении
              -- литерала к типу колонки ещё до сравнения.
              AND t.status::text NOT IN ('done','cancelled','review','on_pm_review','on_client_approval','approved','published')
              AND (t."originStage" IS NULL OR t."originStage" <> 'kp_creation')
              AND NOT EXISTS (
                SELECT 1 FROM content_plan_items cpi
                WHERE cpi."taskId" = t.id AND cpi."contentType" = 'story'
              )
              AND t.title NOT ILIKE 'История:%'${s.tasks})
              AS "overdueTasks"
      `, s.params),
      this.timeRepo
        .createQueryBuilder('tl')
        .select('SUM(tl.timeSpent)', 'total')
        .where("DATE_TRUNC('month', tl.date) = DATE_TRUNC('month', NOW())")
        .getRawOne(),
    ]);

    const c = counts?.[0] || {};
    return {
      totalProjects: c.totalProjects || 0,
      activeProjects: c.activeProjects || 0,
      totalTasks: c.totalTasks || 0,
      doneTasks: c.doneTasks || 0,
      completionRate: c.totalTasks ? Math.round((c.doneTasks / c.totalTasks) * 100) : 0,
      totalEmployees: c.totalEmployees || 0,
      totalUsers: c.totalUsers || 0,
      overdueTasks: c.overdueTasks || 0,
      hoursThisMonth: parseFloat(hoursRow?.total || '0'),
    };
  }

  /** Ограничить выборку проектов направлением (типы проектов). */
  private scopeProjects(qb: any, alias: string, scope?: DirectionScope | null) {
    if (scope) {
      qb.andWhere(`${alias}."projectType" IN (:...dirTypes)`, { dirTypes: scope.projectTypes });
    }
    return qb;
  }

  /** Ограничить выборку задач направлением: задачи его проектов плюс
   *  безпроектные поручения внутри команды направления. */
  private scopeTasks(qb: any, alias: string, scope?: DirectionScope | null) {
    if (scope) {
      qb.andWhere(
        `(${alias}."projectId" IN (SELECT id FROM projects WHERE "projectType" IN (:...dirTypes))
          OR (${alias}."projectId" IS NULL AND (
            ${alias}."assigneeId" IN (SELECT id FROM users WHERE role IN (:...dirRoles) OR "secondaryRole" IN (:...dirRoles))
            OR ${alias}."createdById" IN (SELECT id FROM users WHERE role IN (:...dirRoles) OR "secondaryRole" IN (:...dirRoles))
          )))`,
        { dirTypes: scope.projectTypes, dirRoles: scope.teamRoles },
      );
    }
    return qb;
  }

  /** Ограничить выборку сотрудников командой направления. */
  private scopeTeam(qb: any, alias: string, scope?: DirectionScope | null) {
    if (scope) {
      qb.andWhere(
        `(${alias}.role IN (:...dirRoles) OR ${alias}."secondaryRole" IN (:...dirRoles))`,
        { dirRoles: scope.teamRoles },
      );
    }
    return qb;
  }

  async getProjectsByStatus(scope?: DirectionScope | null) {
    const qb = this.projectRepo
      .createQueryBuilder('p')
      .select('p.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('p.isArchived = false');
    this.scopeProjects(qb, 'p', scope);
    return qb.groupBy('p.status').getRawMany();
  }

  async getTasksByStatus(scope?: DirectionScope | null) {
    const qb = this.taskRepo
      .createQueryBuilder('t')
      .select('t.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('1 = 1');
    this.scopeTasks(qb, 't', scope);
    return qb.groupBy('t.status').getRawMany();
  }

  async getTasksByPriority(scope?: DirectionScope | null) {
    const qb = this.taskRepo
      .createQueryBuilder('t')
      .select('t.priority', 'priority')
      .addSelect('COUNT(*)', 'count')
      .where('1 = 1');
    this.scopeTasks(qb, 't', scope);
    return qb.groupBy('t.priority').getRawMany();
  }

  async getEmployeeActivity(from?: string, to?: string, scope?: DirectionScope | null) {
    // Default to TODAY only — chart resets daily
    const today = new Date().toISOString().split('T')[0];
    const fromDate = from || today;
    const toDate = to || today;

    const qb = this.sessionRepo
      .createQueryBuilder('ws')
      .leftJoin('ws.user', 'u')
      .leftJoin(Employee, 'emp', 'emp.userId = u.id')
      .select('COALESCE(emp.fullName, u.name)', 'name')
      .addSelect('u.id', 'id')
      .addSelect('SUM(ws.durationHours)', 'totalHours')
      .where('ws.logoutAt IS NOT NULL')
      .andWhere('ws.date >= :fromDate', { fromDate })
      .andWhere('ws.date <= :toDate', { toDate })
      .groupBy('u.id, u.name, emp.fullName')
      .orderBy('"totalHours"', 'DESC')
      .limit(10);
    this.scopeTeam(qb, 'u', scope);

    const data = await qb.getRawMany();
    return data.map(d => ({ ...d, totalHours: parseFloat(d.totalHours || '0') }));
  }

  async getHoursPerDay(employeeId?: string, days = 30, scope?: DirectionScope | null) {
    const safeDays = Math.max(1, Math.min(365, Number(days) || 30));
    const qb = this.timeRepo
      .createQueryBuilder('tl')
      .select('tl.date::date', 'date')
      .addSelect('SUM(tl.timeSpent)', 'hours')
      .where("tl.date >= NOW() - make_interval(days => :days)", { days: safeDays })
      .groupBy('tl.date::date')
      .orderBy('tl.date::date', 'ASC');

    if (employeeId) qb.andWhere('tl.employeeId = :employeeId', { employeeId });
    // Руководитель направления — часы только своей команды (15.11.2026):
    // чужой ?employeeId= даёт пустой график, как и прочие ручки со скоупом.
    if (scope) {
      qb.andWhere(
        `tl."employeeId" IN (SELECT id FROM users WHERE role IN (:...dirRoles) OR "secondaryRole" IN (:...dirRoles))`,
        { dirRoles: scope.teamRoles },
      );
    }

    const data = await qb.getRawMany();
    return data.map(d => ({ ...d, hours: parseFloat(d.hours || '0') }));
  }

  async getProjectsPerformance(page = 1, limit = 10, scope?: DirectionScope | null) {
    const [projects, total] = await this.projectRepo.findAndCount({
      where: scope
        ? { isArchived: false, projectType: In(scope.projectTypes) as any }
        : { isArchived: false },
      relations: ['members'],
      order: { createdAt: 'DESC' },
      take: limit,
      skip: (page - 1) * limit,
    });

    // Задачи считаем в базе (27.11.2026). Раньше ради двух чисел проекты
    // грузились вместе со всеми своими задачами целиком, и каждая задача
    // повторялась на каждого участника проекта.
    const ids = projects.map(p => p.id);
    const countRows: Array<{ projectId: string; total: string; done: string }> = ids.length
      ? await this.taskRepo
        .createQueryBuilder('t')
        .select('t.projectId', 'projectId')
        .addSelect('COUNT(*)', 'total')
        .addSelect('SUM(CASE WHEN t.status = :doneStatus THEN 1 ELSE 0 END)', 'done')
        .where('t.projectId IN (:...ids)', { ids })
        .setParameter('doneStatus', TaskStatus.DONE)
        .groupBy('t.projectId')
        .getRawMany()
      : [];
    const counts = new Map(countRows.map(r => [r.projectId, { total: Number(r.total) || 0, done: Number(r.done) || 0 }]));

    const data = projects.map(p => ({
      id: p.id,
      name: p.name,
      status: p.status,
      progress: p.progress,
      taskCount: counts.get(p.id)?.total || 0,
      doneTasks: counts.get(p.id)?.done || 0,
      members: p.members?.map(m => ({ id: m.id, name: m.name, avatar: m.avatar })) || [],
    }));

    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getEmployeeEfficiency(page = 1, limit = 10, scope?: DirectionScope | null) {
    const offset = (page - 1) * limit;
    // Задачи и часы — отдельными подзапросами (15.11.2026). Раньше задачи и
    // time_logs джойнились в один GROUP BY: строки перемножались, и «сделано»
    // умножалось на число записей времени, а часы — на число задач.
    const qb = this.userRepo
      .createQueryBuilder('u')
      .innerJoin(Employee, 'e', 'e.userId = u.id AND e.status = :empStatus', { empStatus: 'active' })
      .select('u.id', 'id')
      .addSelect('e.id', 'employeeEntityId')
      .addSelect('u.name', 'name')
      .addSelect('e.fullName', 'fullName')
      .addSelect('e.position', 'position')
      .addSelect('(SELECT COUNT(*) FROM tasks tk WHERE tk."assigneeId" = u.id)', 'totalTasks')
      .addSelect(`(SELECT COUNT(*) FROM tasks tk WHERE tk."assigneeId" = u.id AND tk.status = 'done')`, 'doneTasks')
      .addSelect('(SELECT COALESCE(SUM(tlg."timeSpent"), 0) FROM time_logs tlg WHERE tlg."employeeId" = u.id)', 'totalHours')
      .where('u.isActive = true')
      .andWhere('u.role NOT IN (:...adminRoles)', { adminRoles: ['admin', 'founder'] })
      .orderBy('"doneTasks"', 'DESC')
      .addOrderBy('u.id', 'ASC') // стабильная пагинация при равных значениях
      .limit(limit)
      .offset(offset);
    this.scopeTeam(qb, 'u', scope);
    const data = await qb.getRawMany();

    const countQb = this.userRepo
      .createQueryBuilder('u')
      .innerJoin(Employee, 'e', 'e.userId = u.id AND e.status = :empStatus', { empStatus: 'active' })
      .where('u.isActive = true')
      .andWhere('u.role NOT IN (:...adminRoles)', { adminRoles: ['admin', 'founder'] });
    this.scopeTeam(countQb, 'u', scope);
    const totalCount = await countQb.getCount();

    const mapped = data.map(d => ({
      ...d,
      name: d.fullName || d.name,
      employeeEntityId: d.employeeEntityId,
      totalHours: parseFloat(d.totalHours || '0'),
      doneTasks: parseInt(d.doneTasks || '0'),
      totalTasks: parseInt(d.totalTasks || '0'),
    }));

    return { data: mapped, total: totalCount, page, limit, totalPages: Math.ceil(totalCount / limit) };
  }

  async getEmployeeWorkload(scope?: DirectionScope | null) {
    const qb = this.userRepo
      .createQueryBuilder('u')
      .innerJoin(Employee, 'e', 'e.userId = u.id AND e.status = :empStatus', { empStatus: 'active' })
      .leftJoin('u.tasks', 't', "t.status NOT IN ('done','cancelled')")
      .select('e.id', 'employeeId')
      .addSelect('u.id', 'userId')
      .addSelect('u.name', 'name')
      // Роль — для кабинета руководителя SMM (27.11.2026): он отбирает свою
      // команду по роли, а не только по тексту должности.
      .addSelect('u.role', 'role')
      .addSelect('e.fullName', 'fullName')
      .addSelect('e.position', 'position')
      .addSelect('e.department', 'department')
      .addSelect('u.avatar', 'avatar')
      .addSelect('COUNT(DISTINCT t.id)', 'activeTasks')
      .addSelect("SUM(CASE WHEN t.priority = 'critical' THEN 1 ELSE 0 END)", 'criticalTasks')
      // Истории КП и kp_creation-задачи не считаем просрочкой — единая
      // логика с GET /tasks/overdue и dashboard overview.
      .addSelect(`SUM(CASE WHEN t.deadline < NOW()
        AND t.status::text NOT IN ('done','cancelled','review','on_pm_review','on_client_approval','approved','published')
        AND (t."originStage" IS NULL OR t."originStage" <> 'kp_creation')
        AND t.title NOT ILIKE 'История:%'
        AND NOT EXISTS (
          SELECT 1 FROM content_plan_items cpi
          WHERE cpi."taskId" = t.id AND cpi."contentType" = 'story'
        ) THEN 1 ELSE 0 END)`, 'overdueTasks')
      .where('u.isActive = true')
      .andWhere('u.role NOT IN (:...adminRoles)', { adminRoles: ['admin', 'founder'] })
      .groupBy('e.id, u.id, u.name, u.role, e.fullName, e.position, e.department, u.avatar')
      .orderBy('"activeTasks"', 'DESC');
    this.scopeTeam(qb, 'u', scope);
    const data = await qb.getRawMany();

    return data.map(d => ({
      // Primary `id` is the EMPLOYEE id — used for /employees/:id routes
      id: d.employeeId,
      employeeId: d.employeeId,
      userId: d.userId,
      name: d.fullName || d.name,
      role: d.role,
      position: d.position,
      department: d.department,
      avatar: d.avatar,
      activeTasks: parseInt(d.activeTasks || '0'),
      criticalTasks: parseInt(d.criticalTasks || '0'),
      overdueTasks: parseInt(d.overdueTasks || '0'),
    }));
  }

  async getMonthlyReport(year: number, month: number) {
    const from = `${year}-${String(month).padStart(2, '0')}-01`;
    const to = new Date(year, month, 0).toISOString().split('T')[0];

    const [projectsData, tasksData, hoursData] = await Promise.all([
      this.projectRepo
        .createQueryBuilder('p')
        .where('p.createdAt BETWEEN :from AND :to', { from, to })
        .getCount(),
      this.taskRepo
        .createQueryBuilder('t')
        .select('t.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .where('t.createdAt BETWEEN :from AND :to', { from, to })
        .groupBy('t.status')
        .getRawMany(),
      this.timeRepo
        .createQueryBuilder('tl')
        .select('SUM(tl.timeSpent)', 'total')
        .where('tl.date BETWEEN :from AND :to', { from, to })
        .getRawOne(),
    ]);

    return {
      period: { from, to, year, month },
      newProjects: projectsData,
      tasksByStatus: tasksData,
      totalHours: parseFloat(hoursData?.total || '0'),
    };
  }

  async getDepartmentStats() {
    return this.employeeRepo
      .createQueryBuilder('e')
      .select('e.department', 'department')
      .addSelect('COUNT(*)', 'count')
      .addSelect('e.status', 'status')
      .groupBy('e.department, e.status')
      .orderBy('count', 'DESC')
      .getRawMany();
  }

  /** Compute total payroll cost for a date range using salary history.
   *  For each employee, sum (effective monthly salary at month M) for every
   *  month that intersects [from, to]. Falls back to current employee.salary
   *  if the employee has no history records (legacy data before tracking). */
  private async computePayrollForPeriod(
    employees: Employee[],
    from: Date,
    to: Date,
  ): Promise<number> {
    if (!employees.length) return 0;

    // Compute the list of (year, month) buckets between from and to inclusive
    const months: { y: number; m: number }[] = [];
    const cur = new Date(from.getFullYear(), from.getMonth(), 1);
    const end = new Date(to.getFullYear(), to.getMonth(), 1);
    while (cur <= end) {
      months.push({ y: cur.getFullYear(), m: cur.getMonth() });
      cur.setMonth(cur.getMonth() + 1);
    }
    if (months.length === 0) return 0;

    // Load all salary history rows for these employees, ordered by date desc
    const history = await this.salaryHistoryRepo.find({
      where: { employeeId: In(employees.map(e => e.id)) },
      order: { effectiveFrom: 'DESC' },
    });
    const byEmp: Record<string, SalaryHistory[]> = {};
    for (const h of history) {
      (byEmp[h.employeeId] ||= []).push(h);
    }

    let total = 0;
    for (const emp of employees) {
      const empHistory = byEmp[emp.id] || [];
      for (const { y, m } of months) {
        // Effective salary on the FIRST day of this month
        const monthStart = new Date(y, m, 1);
        // Find the most recent history record with effectiveFrom <= monthStart
        const effective = empHistory.find(h => new Date(h.effectiveFrom) <= monthStart);
        const salaryThatMonth = effective ? Number(effective.salary) : Number(emp.salary || 0);
        total += salaryThatMonth;
      }
    }
    return total;
  }

  /** Founder's payroll & revenue dashboard.
   *  - Without period: returns lifetime totals (legacy behavior).
   *  - With period (from/to ISO yyyy-MM-dd): revenue from project_payments
   *    in the window, payroll from salary_history per month in the window. */
  async getPayrollStats(fromStr?: string, toStr?: string) {
    const allEmployees = await this.employeeRepo.find({
      // В отпуске — тоже в штате (27.10.2026).
      where: { status: In([EmployeeStatus.ACTIVE, EmployeeStatus.VACATION]) as any },
      relations: ['user'],
    });
    // Exclude top management from payroll — they're owners, not regular staff
    const TOP_ROLES = ['founder', 'admin'];
    const employees = allEmployees.filter(e => !TOP_ROLES.includes(e.user?.role || ''));

    // Include both active and archived projects when looking at history,
    // because completed projects should still show up in revenue reports.
    const projects = await this.projectRepo.find({
      select: ['id', 'name', 'budget', 'paidAmount', 'status', 'endDate', 'isArchived'],
    });

    const monthlyPayroll = employees.reduce((sum, e) => sum + Number(e.salary || 0), 0);
    const totalBudget = projects.reduce((sum, p) => sum + Number(p.budget || 0), 0);
    const lifetimePaid = projects.reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);

    let from: Date | null = null;
    let to: Date | null = null;
    let revenueForPeriod = 0;
    let payrollForPeriod = 0;
    let projectsInPeriod = projects;
    let paymentsList: Array<{ id: string; projectId: string; projectName: string; amount: number; paidAt: string; note: string | null }> = [];

    if (fromStr && toStr) {
      from = new Date(fromStr + 'T00:00:00');
      to = new Date(toStr + 'T23:59:59');

      const periodPayments = await this.paymentRepo.find({
        where: { paidAt: Between(from, to) },
        relations: ['project'],
        order: { paidAt: 'DESC' },
      });
      revenueForPeriod = periodPayments.reduce((s, p) => s + Number(p.amount), 0);
      paymentsList = periodPayments.map(p => ({
        id: p.id,
        projectId: p.projectId,
        projectName: p.project?.name || '—',
        amount: Number(p.amount),
        paidAt: new Date(p.paidAt).toISOString().slice(0, 10),
        note: p.note,
      }));

      payrollForPeriod = await this.computePayrollForPeriod(employees, from, to);

      // Per-project totals: sum payments per project IN PERIOD
      const projectPaidInPeriod: Record<string, number> = {};
      for (const p of periodPayments) {
        projectPaidInPeriod[p.projectId] = (projectPaidInPeriod[p.projectId] || 0) + Number(p.amount);
      }
      projectsInPeriod = projects
        .filter(p => projectPaidInPeriod[p.id] !== undefined || (!p.isArchived))
        .map(p => ({
          ...p,
          paidAmount: projectPaidInPeriod[p.id] !== undefined ? projectPaidInPeriod[p.id] : Number(p.paidAmount || 0),
        }) as any);
    }

    const employeeList = employees.map(e => ({
      id: e.id,
      userId: e.userId,
      fullName: e.fullName,
      position: e.position,
      department: e.department,
      salary: Number(e.salary || 0),
      avatar: e.user?.avatar || null,
    }));

    return {
      // Period info
      from: fromStr || null,
      to: toStr || null,
      // Aggregates always present
      monthlyPayroll,
      totalPayroll: monthlyPayroll, // legacy alias
      totalBudget,
      lifetimePaid,
      // Period-specific (zeros if no period)
      revenueForPeriod,
      payrollForPeriod,
      profitForPeriod: revenueForPeriod - payrollForPeriod,
      // Lists
      employeeCount: employees.length,
      employeeList,
      projects: projectsInPeriod.map((p: any) => ({
        id: p.id,
        name: p.name,
        budget: Number(p.budget) || 0,
        status: p.status,
        paidAmount: Number(p.paidAmount) || 0,
        endDate: p.endDate,
        isArchived: p.isArchived,
      })),
      payments: paymentsList,
    };
  }

  /** Sales-manager dashboard data: every project with money + collections context.
   *  МП видит ТОЛЬКО проекты своего направления (СММ ↔ разработка) — и в
   *  таблице, и в итогах/графиках; топ-роли — всё. */
  /** Панель «Продажи». ownOf — менеджер продаж (основной или второй
   *  ролью, не руководство): «Продажи, этап 2» (15.11.2026, деньги только
   *  своих) — только проекты, где он ответственный менеджер
   *  (salesManagerId или smmData.salesManagerId; то же правило, что у
   *  оплат проекта и календаря денег). Раньше МП видел суммы всех проектов
   *  своего направления. Руководство и прочие — как раньше (сегмент роли). */
  async getSalesStats(viewerRole?: string, viewerId?: string, ownOf?: AccessUser | null) {
    // Архивные проекты в панели продаж не показываем (просьба отдела продаж):
    // это рабочий список, закрытые проекты живут в «Архиве». Итоги считаются
    // по тому же списку — цифры всегда сходятся с таблицей.
    const allProjects = await this.projectRepo.find({
      where: { isArchived: false },
      relations: ['manager', 'salesManager'],
      order: { createdAt: 'DESC' },
    });
    const ownOnly = !!ownOf?.id;
    // Свой проект — независимо от сегмента: ответственным за SMM-проект
    // может быть и МП разработки (решение 11.10.2026).
    const segment = ownOnly ? null : getSalesSegment(viewerRole);
    let projects = ownOnly
      ? allProjects.filter(p => isAssignedSalesManager(ownOf, p))
      : segment
        ? allProjects.filter(p => segment.projectTypes.includes(p.projectType as string))
        : allProjects;

    // Личный архив менеджера продаж: скрытый им проект должен уйти и из панели
    // «Продажи» (и из таблицы, и из сумм), иначе он «пропал из проектов, но
    // остался в продажах» — как заметило ревью.
    if (isSalesManager(viewerRole) && viewerId) {
      const hiddenRows: Array<{ project_id: string }> = await this.projectRepo.manager
        .query(`SELECT project_id FROM project_hidden WHERE user_id = $1`, [viewerId])
        .catch(() => []);
      if (hiddenRows.length) {
        const hidden = new Set(hiddenRows.map(r => r.project_id));
        projects = projects.filter(p => !hidden.has(p.id));
      }
    }

    // Дата последней полученной оплаты — колонка «Дата оплаты» в SalesDashboard
    // (тот же агрегат, что в projects.service.findAll).
    const payRows: Array<{ projectId: string; last: string }> = await this.projectRepo.manager.query(
      `SELECT "projectId", MAX("paidAt")::text AS last FROM project_payments
       WHERE amount > 0 GROUP BY "projectId"`,
    ).catch(() => []);
    const payMap: Record<string, string> = Object.fromEntries(payRows.map(r => [r.projectId, r.last]));

    const now = new Date();
    const twoWeeks = new Date(now.getTime() + 14 * 86400000);

    let totalBudget = 0;
    let totalPaid = 0;
    let totalOutstanding = 0;
    let outstandingCount = 0;
    let overdueOutstanding = 0;
    let fullyPaidCount = 0;
    let upcomingDeadlineOutstanding = 0;

    const projectList = projects.map(p => {
      const budget = Number(p.budget || 0);
      const paid = Number(p.paidAmount || 0);
      const remaining = Math.max(0, budget - paid);
      const endDate = p.endDate ? new Date(p.endDate) : null;
      const isOverdue = !!endDate && endDate < now && remaining > 0;
      const isUpcoming = !!endDate && endDate >= now && endDate <= twoWeeks && remaining > 0;

      totalBudget += budget;
      totalPaid += paid;
      totalOutstanding += remaining;
      if (remaining > 0) outstandingCount++;
      if (isOverdue) overdueOutstanding += remaining;
      if (budget > 0 && remaining === 0) fullyPaidCount++;
      if (isUpcoming) upcomingDeadlineOutstanding += remaining;

      return {
        id: p.id,
        name: p.name,
        projectType: p.projectType,
        status: p.status,
        isArchived: p.isArchived,
        budget,
        paidAmount: paid,
        remaining,
        endDate: p.endDate,
        startDate: p.startDate,
        // Используется в SalesDashboard: МП может редактировать дату следующей
        // оплаты прямо из таблицы; cron-напоминание создаётся отдельно.
        nextPaymentDate: p.nextPaymentDate || null,
        lastPaymentAt: payMap[p.id] ?? null,
        managerName: p.manager?.name || null,
        salesManagerName: p.salesManager?.name || null,
        salesManagerId: p.salesManagerId || null,
        clientInfo: p.clientInfo || null,
        isOverdue,
        isUpcoming,
        paidPct: budget > 0 ? Math.round((paid / budget) * 100) : 0,
        createdAt: p.createdAt,
      };
    });

    // Revenue by month (last 6 months) — from project_payments.
    // Для МП график тоже строго по проектам его направления.
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    const revenueQb = this.paymentRepo
      .createQueryBuilder('pp')
      .select(`TO_CHAR(pp."paidAt", 'YYYY-MM')`, 'month')
      .addSelect('SUM(pp.amount)', 'total')
      .addSelect('COUNT(*)', 'count')
      .where('pp."paidAt" >= :from', { from: sixMonthsAgo })
      .groupBy('month')
      .orderBy('month', 'ASC');
    if (segment || ownOnly) {
      const ids = projects.map(p => p.id);
      if (ids.length === 0) revenueQb.andWhere('1 = 0');
      else revenueQb.andWhere('pp."projectId" IN (:...ids)', { ids });
    }
    const monthlyRows = await revenueQb.getRawMany();

    const monthlyRevenue = monthlyRows.map(r => ({
      month: r.month as string,
      total: Number(r.total),
      count: Number(r.count),
    }));

    // By project type
    const byType: Record<string, { count: number; budget: number; paid: number; outstanding: number }> = {};
    for (const p of projectList) {
      const t = p.projectType || '—';
      byType[t] ||= { count: 0, budget: 0, paid: 0, outstanding: 0 };
      byType[t].count++;
      byType[t].budget += p.budget;
      byType[t].paid += p.paidAmount;
      byType[t].outstanding += p.remaining;
    }
    const byTypeList = Object.entries(byType).map(([type, v]) => ({ type, ...v }));

    return {
      // 'own' — только свои проекты менеджера (15.11.2026), 'all' — как раньше.
      scope: ownOnly ? 'own' as const : 'all' as const,
      totalBudget,
      totalPaid,
      totalOutstanding,
      outstandingCount,
      overdueOutstanding,
      upcomingDeadlineOutstanding,
      fullyPaidCount,
      projectCount: projects.length,
      projects: projectList,
      monthlyRevenue,
      byType: byTypeList,
    };
  }

  async getAvgCompletionTime(): Promise<{ avgHours: number; avgDays: number; totalDone: number }> {
    const row = await this.taskRepo.manager.query(`
      SELECT
        COUNT(*)::int AS "totalDone",
        COALESCE(
          AVG(EXTRACT(EPOCH FROM ("reviewedAt" - "createdAt")) / 3600),
          0
        ) AS "avgHours"
      FROM tasks
      WHERE status = 'done'
        AND "reviewedAt" IS NOT NULL
        AND "createdAt" IS NOT NULL
    `);
    const avgHours = parseFloat(row[0]?.avgHours || '0');
    return {
      avgHours: Math.round(avgHours),
      avgDays: Math.round(avgHours / 24 * 10) / 10,
      totalDone: row[0]?.totalDone ?? 0,
    };
  }

  /**
   * Income vs Expense report — global or per-project, broken down by month.
   * Income = client payments (positive deltas).
   * Expense = payroll + company-paid ads.
   * If projectId provided, scope all data to that project (payments, salaries
   * are pro-rated to project members, ads filtered to that project).
   */
  async getIncomeExpense(fromStr?: string, toStr?: string, projectId?: string) {
    const now = new Date();
    const from = fromStr ? new Date(fromStr + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const to = toStr ? new Date(toStr + 'T23:59:59') : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

    // 1. Income: payments
    const paymentsQ = this.paymentRepo.createQueryBuilder('p')
      .where('p."paidAt" BETWEEN :from AND :to', { from, to });
    if (projectId) paymentsQ.andWhere('p."projectId" = :pid', { pid: projectId });
    const payments = await paymentsQ.getMany();

    // 2. Payroll expense (per month, excluding top roles)
    const allEmployees = await this.employeeRepo.find({
      // В отпуске — тоже в штате (27.10.2026).
      where: { status: In([EmployeeStatus.ACTIVE, EmployeeStatus.VACATION]) as any },
      relations: ['user'],
    });
    const TOP_ROLES = ['founder', 'admin'];
    let employees = allEmployees.filter(e => !TOP_ROLES.includes(e.user?.role || ''));

    // If filtering by project — only include employees who are members of that project
    if (projectId) {
      const project = await this.projectRepo.findOne({
        where: { id: projectId },
        relations: ['members'],
      });
      const memberIds = new Set((project?.members || []).map(m => m.id));
      employees = employees.filter(e => e.userId && memberIds.has(e.userId));
    }

    // 3. Company-paid ads expense
    const adsQ = this.adRepo.createQueryBuilder('a')
      .where('a."budgetSource" = :src', { src: BudgetSource.COMPANY })
      .andWhere('a."startDate" <= :to AND a."endDate" >= :from', { from, to });
    if (projectId) adsQ.andWhere('a."projectId" = :pid', { pid: projectId });
    const ads = await adsQ.getMany();

    // Build monthly buckets between from and to
    const buckets: { key: string; year: number; month: number; income: number; payroll: number; ads: number }[] = [];
    const cur = new Date(from.getFullYear(), from.getMonth(), 1);
    const end = new Date(to.getFullYear(), to.getMonth(), 1);
    while (cur <= end) {
      buckets.push({
        key: `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`,
        year: cur.getFullYear(),
        month: cur.getMonth(),
        income: 0,
        payroll: 0,
        ads: 0,
      });
      cur.setMonth(cur.getMonth() + 1);
    }

    // Distribute payments
    for (const p of payments) {
      const d = new Date(p.paidAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const b = buckets.find(x => x.key === key);
      if (b) b.income += Number(p.amount);
    }

    // Compute payroll per month using salary history
    const history = await this.salaryHistoryRepo.find({
      where: { employeeId: In(employees.map(e => e.id)) },
      order: { effectiveFrom: 'DESC' },
    });
    const byEmp: Record<string, SalaryHistory[]> = {};
    for (const h of history) (byEmp[h.employeeId] ||= []).push(h);

    for (const b of buckets) {
      const monthStart = new Date(b.year, b.month, 1);
      let monthlyTotal = 0;
      for (const emp of employees) {
        const empHistory = byEmp[emp.id] || [];
        const effective = empHistory.find(h => new Date(h.effectiveFrom) <= monthStart);
        const salary = effective ? Number(effective.salary) : Number(emp.salary || 0);
        monthlyTotal += salary;
      }
      b.payroll = monthlyTotal;
    }

    // Distribute ad budgets — assign full budget to the start month
    for (const a of ads) {
      const d = new Date(a.startDate);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const b = buckets.find(x => x.key === key);
      if (b) b.ads += Number(a.budget || 0);
    }

    const series = buckets.map(b => ({
      month: b.key,
      income: Math.round(b.income),
      payroll: Math.round(b.payroll),
      ads: Math.round(b.ads),
      expense: Math.round(b.payroll + b.ads),
      profit: Math.round(b.income - b.payroll - b.ads),
    }));

    const totalIncome = series.reduce((s, x) => s + x.income, 0);
    const totalPayroll = series.reduce((s, x) => s + x.payroll, 0);
    const totalAds = series.reduce((s, x) => s + x.ads, 0);
    const totalExpense = totalPayroll + totalAds;
    const totalProfit = totalIncome - totalExpense;

    return {
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
      projectId: projectId || null,
      series,
      totals: {
        income: totalIncome,
        payroll: totalPayroll,
        ads: totalAds,
        expense: totalExpense,
        profit: totalProfit,
      },
    };
  }

  /** Aggregated stories per day across all projects (global founder view) */
  async getStoriesGlobal(fromStr: string, toStr: string) {
    const stories = await this.storyRepo.createQueryBuilder('s')
      .leftJoin('s.project', 'project').addSelect(projectListFields('project'))
      .where('s.date BETWEEN :from AND :to', { from: fromStr, to: toStr })
      .getMany();

    // Group by date → array of { projectName, projectColor, count }
    const byDate: Record<string, Array<{ projectId: string; projectName: string; projectColor: string; count: number }>> = {};
    for (const s of stories) {
      const dateKey = typeof s.date === 'string' ? (s.date as string).slice(0, 10) : new Date(s.date).toISOString().slice(0, 10);
      const pid = s.projectId;
      const pname = s.project?.name || pid;
      const pcolor = (s.project as any)?.color || '#6B4FCF';
      if (!byDate[dateKey]) byDate[dateKey] = [];
      const existing = byDate[dateKey].find(x => x.projectId === pid);
      if (existing) existing.count += s.storiesCount || 0;
      else byDate[dateKey].push({ projectId: pid, projectName: pname, projectColor: pcolor, count: s.storiesCount || 0 });
    }

    return Object.entries(byDate).map(([date, projects]) => ({
      date,
      total: projects.reduce((s, p) => s + p.count, 0),
      projects,
    }));
  }

  /** Period helper */
  private periodRange(period: 'week' | 'month'): { from: Date; to: Date; label: string } {
    const now = new Date();
    const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    const from = new Date(to);
    if (period === 'week') {
      from.setDate(from.getDate() - 6);
    } else {
      from.setDate(from.getDate() - 29);
    }
    from.setHours(0, 0, 0, 0);
    return {
      from, to,
      label: period === 'week' ? 'За неделю' : 'За месяц',
    };
  }

  /** Project report — projects with stories/posts/tasks counts in period.
   *  If projectId provided — returns single project with deeper detail. */
  async getProjectReport(period: 'week' | 'month' = 'week', projectId?: string) {
    const { from, to, label } = this.periodRange(period);

    const where: any = projectId ? { id: projectId } : { isArchived: false };
    const projects = await this.projectRepo.find({
      where,
      relations: ['manager', 'members', 'tasks', 'tasks.assignee'],
    });

    const result = await Promise.all(projects.map(async (p) => {
      // Stories in period
      const storiesRows = await this.storyRepo
        .createQueryBuilder('s')
        .select('COALESCE(SUM(s."storiesCount"), 0)', 'total')
        .where('s.projectId = :pid', { pid: p.id })
        .andWhere('s.date BETWEEN :from AND :to', {
          from: from.toISOString().slice(0, 10),
          to: to.toISOString().slice(0, 10),
        })
        .getRawOne();
      const storiesCount = Number(storiesRows?.total || 0);

      // Tasks done/total/created/in_progress in period (filter by createdAt or completedAt)
      const tasksInPeriod = (p.tasks || []).filter(t => {
        const ca = new Date(t.createdAt);
        return ca >= from && ca <= to;
      });
      const tasksDoneInPeriod = (p.tasks || []).filter(t => {
        if (t.status !== TaskStatus.DONE) return false;
        const completedAt = new Date((t as any).reviewedAt || (t as any).updatedAt || t.createdAt);
        return completedAt >= from && completedAt <= to;
      });

      // Total stats (all time)
      const totalTasks = p.tasks?.length || 0;
      const totalDone = p.tasks?.filter(t => t.status === TaskStatus.DONE).length || 0;
      const progressPct = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;

      // Ad campaigns active in period
      const adsCount = await this.adRepo.count({
        where: { projectId: p.id },
      });

      const baseInfo = {
        id: p.id,
        name: p.name,
        type: p.projectType || '—',
        managerName: p.manager?.name || '—',
        membersCount: p.members?.length || 0,
        status: p.status,
        progress: progressPct,
        endDate: p.endDate ? new Date(p.endDate).toLocaleDateString('ru-RU') : '—',
        period: {
          stories: storiesCount,
          tasksCreated: tasksInPeriod.length,
          tasksDone: tasksDoneInPeriod.length,
          ads: adsCount,
        },
        totals: {
          tasks: totalTasks,
          done: totalDone,
        },
      };

      // For single-project report — include detailed task list & members
      if (projectId) {
        return {
          ...baseInfo,
          description: p.description || null,
          budget: Number(p.budget || 0),
          paidAmount: Number(p.paidAmount || 0),
          startDate: p.startDate ? new Date(p.startDate).toLocaleDateString('ru-RU') : '—',
          membersList: (p.members || []).map(m => ({ name: m.name, email: m.email })),
          tasksDoneInPeriodList: tasksDoneInPeriod.slice(0, 50).map(t => ({
            title: t.title,
            assignee: t.assignee?.name || '—',
            priority: t.priority,
            reviewedAt: t.reviewedAt ? new Date(t.reviewedAt).toLocaleDateString('ru-RU') : '—',
          })),
          tasksCreatedInPeriodList: tasksInPeriod.slice(0, 50).map(t => ({
            title: t.title,
            assignee: t.assignee?.name || '—',
            status: t.status,
            priority: t.priority,
          })),
        };
      }

      return baseInfo;
    }));

    // Aggregate totals
    const totals = {
      projectCount: result.length,
      stories: result.reduce((s, p) => s + p.period.stories, 0),
      tasksCreated: result.reduce((s, p) => s + p.period.tasksCreated, 0),
      tasksDone: result.reduce((s, p) => s + p.period.tasksDone, 0),
    };

    return {
      period,
      label,
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
      projects: result.sort((a, b) => b.period.tasksDone - a.period.tasksDone),
      totals,
    };
  }

  /** Employee report — every employee with productivity stats in period.
   *  If employeeId provided — returns single employee with deeper detail. */
  async getEmployeeReport(period: 'week' | 'month' = 'week', employeeId?: string) {
    const { from, to, label } = this.periodRange(period);

    const where: any = employeeId ? { id: employeeId } : { status: In([EmployeeStatus.ACTIVE, EmployeeStatus.VACATION]) };
    const employees = await this.employeeRepo.find({
      where,
      relations: ['user'],
    });

    const result = await Promise.all(employees.map(async (emp) => {
      if (!emp.userId) {
        return {
          id: emp.id,
          name: emp.fullName,
          position: emp.position || '—',
          tasksAssigned: 0,
          tasksDone: 0,
          tasksOverdue: 0,
          tasksReview: 0,
          hoursLogged: 0,
          stories: 0,
          efficiency: 0,
          doneTasksList: [],
        };
      }

      // Tasks
      const allTasks = await this.taskRepo.find({
        where: { assigneeId: emp.userId },
        relations: ['project'],
      });

      const tasksInPeriod = allTasks.filter(t => {
        const ca = new Date(t.createdAt);
        return ca >= from && ca <= to;
      });

      const doneInPeriod = allTasks.filter(t => {
        if (t.status !== TaskStatus.DONE) return false;
        const completedAt = new Date((t as any).reviewedAt || (t as any).updatedAt || t.createdAt);
        return completedAt >= from && completedAt <= to;
      });

      // Просроченные — только активные (NEW / IN_PROGRESS). DONE/CANCELLED
      // финальные, не считаются. «Истории» контент-плана и КП-задачи
      // онбординга не считаем — единая логика с GET /tasks/overdue.
      const closedForOverdue: TaskStatus[] = [TaskStatus.DONE, TaskStatus.CANCELLED];
      const overdueTasks = allTasks.filter(t =>
        t.deadline && new Date(t.deadline) < new Date() &&
        !closedForOverdue.includes(t.status) &&
        !(t.title || '').startsWith('История:') &&
        (t as any).originStage !== 'kp_creation',
      );

      // В упрощённой 4-статусной модели «на проверке» больше не существует
      // отдельным статусом — все активные задачи это IN_PROGRESS.
      const reviewTasks: typeof allTasks = [];

      // Hours logged in period
      const hoursRow = await this.timeRepo
        .createQueryBuilder('tl')
        .select('COALESCE(SUM(tl."timeSpent"), 0)', 'total')
        .where('tl."employeeId" = :uid', { uid: emp.userId })
        .andWhere('tl.date BETWEEN :from AND :to', { from, to })
        .getRawOne();
      const hoursLogged = Math.round(Number(hoursRow?.total || 0) * 10) / 10;

      // Stories in period
      const storiesRow = await this.storyRepo
        .createQueryBuilder('s')
        .select('COALESCE(SUM(s."storiesCount"), 0)', 'total')
        .where('s."employeeId" = :uid', { uid: emp.userId })
        .andWhere('s.date BETWEEN :from AND :to', {
          from: from.toISOString().slice(0, 10),
          to: to.toISOString().slice(0, 10),
        })
        .getRawOne();
      const stories = Number(storiesRow?.total || 0);

      const efficiency = tasksInPeriod.length > 0
        ? Math.round((doneInPeriod.length / tasksInPeriod.length) * 100)
        : 0;

      const baseInfo = {
        id: emp.id,
        name: emp.fullName,
        position: emp.position || '—',
        role: emp.user?.role || '—',
        tasksAssigned: tasksInPeriod.length,
        tasksDone: doneInPeriod.length,
        tasksOverdue: overdueTasks.length,
        tasksReview: reviewTasks.length,
        hoursLogged,
        stories,
        efficiency,
        doneTasksList: doneInPeriod.slice(0, 20).map(t => ({
          title: t.title,
          project: t.project?.name || '—',
          status: t.status,
        })),
      };

      // For single-employee report — include richer details
      if (employeeId) {
        return {
          ...baseInfo,
          email: emp.email,
          phone: emp.phone,
          telegram: emp.telegram,
          department: emp.department,
          hireDate: emp.hireDate ? new Date(emp.hireDate).toLocaleDateString('ru-RU') : '—',
          birthDate: emp.birthDate ? new Date(emp.birthDate).toLocaleDateString('ru-RU') : null,
          allTasksInPeriod: tasksInPeriod.slice(0, 100).map(t => ({
            title: t.title,
            project: t.project?.name || '—',
            status: t.status,
            priority: t.priority,
            createdAt: new Date(t.createdAt).toLocaleDateString('ru-RU'),
            deadline: t.deadline ? new Date(t.deadline).toLocaleDateString('ru-RU') : '—',
          })),
          overdueTasksList: overdueTasks.slice(0, 50).map(t => ({
            title: t.title,
            project: t.project?.name || '—',
            deadline: t.deadline ? new Date(t.deadline).toLocaleDateString('ru-RU') : '—',
          })),
        };
      }

      return baseInfo;
    }));

    // Skip top management from list view (but allow single fetch)
    const TOP_ROLES = ['founder', 'admin'];
    const filtered = employeeId
      ? result
      : result.filter(r => !TOP_ROLES.includes((r as any).role || ''));

    const totals = {
      employeeCount: filtered.length,
      tasksAssigned: filtered.reduce((s, e) => s + e.tasksAssigned, 0),
      tasksDone: filtered.reduce((s, e) => s + e.tasksDone, 0),
      hoursLogged: Math.round(filtered.reduce((s, e) => s + e.hoursLogged, 0) * 10) / 10,
      stories: filtered.reduce((s, e) => s + e.stories, 0),
    };

    return {
      period,
      label,
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
      employees: filtered.sort((a, b) => b.tasksDone - a.tasksDone),
      totals,
    };
  }
}
