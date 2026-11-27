import { projectListFields } from '../../common/project-list-fields';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DailyReport } from './daily-report.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification.entity';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityAction } from '../activity-log/activity-log.entity';
import { DirectionScope, directionScopeOf, isInDirection } from '../../common/direction-scope';
import { hasGrant } from '../auth/permissions';
import { PROJECT_LIST_FIELDS } from '../../common/project-list-fields';
import { AppGateway } from '../gateway/app.gateway';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(DailyReport) private repo: Repository<DailyReport>,
    private notificationsService: NotificationsService,
    private activityLog: ActivityLogService,
    private gateway: AppGateway,
  ) {}

  /** Реалтайм: отчёт появляется у руководителя сразу после отправки. */
  private notifyChanged() {
    this.gateway.broadcast('reports:changed', {});
  }

  /** Поля отчёта, которые задаёт сам сотрудник (27.11.2026). Тело запроса
   *  приходит без DTO, поэтому берём только их: автор, id и служебные даты
   *  из запроса не принимаются. */
  private static readonly EDITABLE_FIELDS = [
    'date', 'projectId', 'taskId', 'description', 'timeSpent', 'comments', 'files',
  ] as const;

  private pickEditable(dto: any): Record<string, any> {
    const out: Record<string, any> = {};
    if (!dto || typeof dto !== 'object') return out;
    for (const f of ReportsService.EDITABLE_FIELDS) {
      if (dto[f] !== undefined) out[f] = dto[f];
    }
    return out;
  }

  /** Проект и задача в ответе — только поля для списков (27.11.2026): в
   *  отчёте можно указать любой проект и задачу, а полные карточки
   *  показывают там, где проверяются права на них. */
  private slim<T extends DailyReport>(report: T): T {
    if (report?.project) {
      const p: any = report.project;
      (report as any).project = Object.fromEntries(PROJECT_LIST_FIELDS.map(f => [f, p[f]]));
    }
    if (report?.task) {
      const t: any = report.task;
      (report as any).task = { id: t.id, title: t.title, status: t.status, projectId: t.projectId ?? null };
    }
    return report;
  }

  findAll(filters: {
    employeeId?: string; projectId?: string; from?: string; to?: string;
    /** Скоуп направления: руководитель разработки видит отчёты только своей
     *  команды и своих проектов, без SMM. */
    scope?: DirectionScope | null;
  }) {
    const qb = this.repo.createQueryBuilder('r')
      .leftJoinAndSelect('r.employee', 'employee')
      .leftJoin('r.project', 'project').addSelect(projectListFields('project'))
      .leftJoinAndSelect('r.task', 'task');

    if (filters.scope) {
      qb.andWhere(
        `(employee.role IN (:...dirRoles) OR employee."secondaryRole" IN (:...dirRoles))`,
        { dirRoles: filters.scope.teamRoles },
      );
    }
    if (filters.employeeId) qb.andWhere('r.employeeId = :employeeId', { employeeId: filters.employeeId });
    if (filters.projectId) qb.andWhere('r.projectId = :projectId', { projectId: filters.projectId });
    if (filters.from) qb.andWhere('r.date >= :from', { from: filters.from });
    if (filters.to) qb.andWhere('r.date <= :to', { to: filters.to });

    return qb.orderBy('r.date', 'DESC').getMany();
  }

  async findOne(id: string) {
    const report = await this.repo.findOne({
      where: { id },
      relations: ['employee', 'project', 'task'],
    });
    if (!report) throw new NotFoundException('Report not found');
    return report;
  }

  /** Отчёт для GET /reports/:id (15.11.2026). Раньше любой сотрудник читал
   *  чужой отчёт по id, а вместе с ним — проект целиком (деньги, бриф). Свой
   *  отчёт — всегда; чужой — по праву reports.view, руководителю направления
   *  — только своей команды. Проект — лишь поля для списков. */
  async findOneForViewer(id: string, viewer: any) {
    const report = await this.findOne(id);
    if (report.employeeId !== viewer?.id) {
      if (!hasGrant(viewer, 'reports.view')) throw new ForbiddenException('Нет доступа к отчёту');
      const scope = directionScopeOf(viewer);
      if (scope && !isInDirection(scope, report.employee)) {
        throw new ForbiddenException('Нет доступа к отчёту');
      }
    }
    return this.slim(report);
  }

  async create(dto: { date: string; projectId?: string; taskId?: string; description: string; timeSpent: number; comments?: string; files?: string[] }, userId: string) {
    if (dto.timeSpent != null && dto.timeSpent <= 0) {
      throw new BadRequestException('timeSpent must be positive');
    }
    const report = this.repo.create({ ...this.pickEditable(dto), employeeId: userId } as Partial<DailyReport>);
    const savedReport = await this.repo.save(report);

    // TypeORM save может вернуть массив или объект, обрабатываем оба случая
    const result = Array.isArray(savedReport) ? savedReport[0] : savedReport;

    // Notify managers
    await this.notificationsService.create({
      userId: userId,
      type: NotificationType.NEW_REPORT,
      title: 'Отчёт отправлен',
      message: `Ваш отчёт за ${dto.date} принят`,
      link: `/reports/${result.id}`,
    });

    await this.activityLog.log({
      userId,
      action: ActivityAction.REPORT_CREATE,
      entity: 'report',
      entityId: result.id,
      details: { date: dto.date, projectId: dto.projectId, taskId: dto.taskId },
    });

    this.notifyChanged();
    return this.slim(await this.findOne(result.id));
  }

  async update(id: string, dto: { date?: string; projectId?: string; taskId?: string; description?: string; timeSpent?: number; comments?: string; files?: string[] }, userId: string) {
    const report = await this.findOne(id);
    if (report.employeeId !== userId) throw new ForbiddenException('Not your report');
    const patch: any = this.pickEditable(dto);
    if (Object.keys(patch).length) await this.repo.update(id, patch);

    await this.activityLog.log({
      userId,
      action: ActivityAction.REPORT_UPDATE,
      entity: 'report',
      entityId: id,
      details: patch,
    });

    this.notifyChanged();
    return this.slim(await this.findOne(id));
  }

  async remove(id: string) {
    await this.activityLog.log({
      action: ActivityAction.REPORT_DELETE,
      entity: 'report',
      entityId: id,
    });
    await this.repo.delete(id);
    this.notifyChanged();
    return { message: 'Report deleted' };
  }

  async getMyReports(userId: string) {
    const list = await this.repo.find({
      where: { employeeId: userId },
      relations: ['project', 'task'],
      order: { date: 'DESC' },
    });
    return list.map(r => this.slim(r));
  }
}
