import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, UseInterceptors, Request, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ContentPlanService } from './content-plan.service';
import { CreateContentPlanDto } from './dto/create-content-plan.dto';
import { UpdateContentPlanDto } from './dto/update-content-plan.dto';
import {
  ContentPlanStatus, ContentApprovalStatus, ContentItemType,
} from './content-plan-item.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePerm } from '../auth/guards/permissions.guard';
import { RolesGuard, Roles } from '../auth/guards/roles.guard';
import { UserRole } from '../users/user.entity';
import { cachedResponse } from '../../common/response-cache';
import { ClearCacheOnWriteInterceptor } from '../../common/clear-cache-on-write.interceptor';

const EDIT_ROLES = [
  UserRole.ADMIN,
  UserRole.FOUNDER,
  UserRole.SMM_DIRECTOR,
  UserRole.SMM_SPECIALIST,
];

@ApiTags('Content Plan')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
// Перенос, статус, заготовки и очистка в умном календаре события изменения
// не шлют — кэш календаря сбрасываем на любой записи здесь (08.11.2026).
@UseInterceptors(ClearCacheOnWriteInterceptor)
@Controller('content-plan')
export class ContentPlanController {
  constructor(private service: ContentPlanService) {}

  /** Список — только по проектам, которые пользователь видит (15.11.2026):
   *  с projectId — 403 на чужой проект; без него — только видимые проекты
   *  и свои карточки (ContentPlanService.findAll). */
  @Get()
  findAll(
    @Request() req,
    @Query('projectId') projectId?: string,
    @Query('status') status?: ContentPlanStatus,
    @Query('approvalStatus') approvalStatus?: ContentApprovalStatus,
    @Query('assigneeId') assigneeId?: string,
    @Query('contentType') contentType?: ContentItemType,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.findAll({ projectId, status, approvalStatus, assigneeId, contentType, from, to }, req.user);
  }

  /** «Мои задачи производства» — карточки, где я исполнитель: съёмки у
   *  видеографа, монтаж и макеты у монтажёра-дизайнера. Роль не проверяем:
   *  отбор идёт по назначению, чужого человек не увидит. Отдельный эндпоинт
   *  нужен, чтобы не открывать производству календарь всего агентства. */
  @Get('my-work')
  myWork(@Request() req, @Query('from') from: string, @Query('to') to: string) {
    return this.service.myWork(req.user.id, from, to);
  }

  /** Кому руководитель видеографии может передать съёмку. */
  @Get('shoot-assignees')
  shootAssignees(@Request() req) {
    return this.service.shootAssignees(req.user);
  }

  /** Назначить основного видеографа: за ним закрепляются новые съёмки, а
   *  будущие незакрытые разово переезжают к нему. */
  @Patch('default-videographer')
  setDefaultVideographer(@Request() req, @Body() body: { userId?: string | null }) {
    return this.service.setDefaultVideographer(body?.userId ?? null, req.user);
  }

  /** Передать съёмку другому видеографу (или оставить у себя — userId=null).
   *  Право проверяется в сервисе: исполнитель своей съёмки, руководитель, топ. */
  @Patch('shoot/:id/assignee')
  reassignShoot(@Request() req, @Param('id') id: string, @Body() body: { userId?: string | null }) {
    return this.service.reassignShoot(id, body?.userId ?? null, req.user);
  }

  /** Назначить исполнителя карточке подготовки (съёмка / монтаж / дизайн) —
   *  перетаскиванием в «Задачах недели». Роль по этапу и право — в сервисе.
   *  Литеральный сегмент объявлен ДО ':id'. */
  @Patch('prep/:id/assignee')
  assignPrep(@Request() req, @Param('id') id: string, @Body() body: { userId?: string | null }) {
    return this.service.assignPrep(id, body?.userId ?? null, req.user);
  }

  /** Своя карточка: отметка «готово/не готово» и перенос на другой день.
   *  Только эти два действия и только у своей — поэтому это не smart-item,
   *  закрытый ролями СММ. Отмена задачи исполнителю не даётся. */
  @Patch('my-work/:id')
  updateMyWork(@Request() req, @Param('id') id: string, @Body() body: { done?: boolean; date?: string }) {
    return this.service.updateMyWork(req.user.id, id, body || {});
  }

  @Get('plan-fact/:projectId')
  getPlanFact(@Param('projectId') projectId: string, @Request() req) {
    return this.service.getPlanFactByProject(projectId, req.user);
  }

  /** Календарь производства СММ за месяц: публикации + съёмки, только
   *  SMM-проекты. Команде разработки календарь СММ не отдаём — у неё свой
   *  календарь на доске задач (решение владельца 14.10.2026). Менеджеры по
   *  продажам — оба вида (решение 11.10.2026, подтверждено 15.10.2026) —
   *  только смотрят: у изменяющих ручек ниже их ролей нет. Объявлено ДО
   *  ':id', иначе перехватит вайлдкард. */
  @Get('smm-calendar')
  // Продюсер (09.11.2026) ведёт в умном календаре производство.
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV, UserRole.PRODUCER)
  smmCalendar(@Request() req, @Query('from') from?: string, @Query('to') to?: string, @Query('projectId') projectId?: string) {
    // Около девяти запросов на ±год — каждый экран СММ просит одно и то же.
    // Короткий кэш (08.11.2026): в ключе смотрящий — от него зависит
    // projects[].mine; месяц по Душанбе — им сервис заполняет пустые from/to.
    // Сбрасывается любым событием изменения и записью через этот контроллер.
    const actorId = req.user?.id;
    const ym = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dushanbe' }).slice(0, 7);
    const key = `smm-calendar:${actorId || '-'}:${from || ''}:${to || ''}:${projectId || ''}:${ym}`;
    return cachedResponse(key, 60_000, () => this.service.smmCalendar(from, to, actorId, projectId));
  }

  /** Перенос старой съёмочной сессии (наследие «Доски проектов») по датам —
   *  drag в умном календаре. Литеральный сегмент объявлен ДО ':id'. */
  @Patch('shoot-session/:id')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER)
  updateShootSession(@Param('id') id: string, @Body() body: any, @Request() req) {
    // Свой проект / продюсер / руководство — проверяет сервис (15.11.2026).
    return this.service.updateShootSession(id, body || {}, req.user);
  }

  /** Умный календарь: догенерировать заготовки под норму цикла (рилсы/посты)
   *  в «Не запланировано». Только SMM-роли и только SMM-проекты. */
  @Post('smart-generate')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST)
  smartGenerate(@Body() body: { projectId: string; reels?: number; posts?: number; addOnly?: boolean }, @Request() req) {
    return this.service.smartGenerateStubs(body?.projectId, body?.reels ?? 0, body?.posts ?? 0, req.user, body?.addOnly === true);
  }

  /** Умный календарь: полностью очистить контент проекта (сброс теста). */
  @Post('smart-clear')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER)
  smartClear(@Body() body: { projectId: string }, @Request() req) {
    // Удаляет ВЕСЬ контент проекта, включая вышедшие публикации, без
    // возможности вернуть — с 28.11.2026 только админ и основатель.
    return this.service.smartClearProject(body?.projectId, req.user);
  }

  /** Умный календарь: быстрый апдейт позиции (перенос даты / статус) без
   *  побочных эффектов. Объявлено ДО ':id'. Только SMM-роли. */
  /** Авторасстановка: сохранить правила проекта (дни, время, съёмка) и
   *  поставить публикации на даты из планировщика. */
  @Post('auto-plan/:projectId')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST)
  applyAutoPlan(@Param('projectId') projectId: string, @Body() body: any, @Request() req) {
    return this.service.applyAutoPlan(projectId, body || {}, req.user);
  }

  @Patch('smart-item/:id')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER)
  smartUpdateItem(@Param('id', ParseUUIDPipe) id: string, @Body() body: { publishDate?: string | null; status?: ContentPlanStatus; publishTime?: string | null; durationMin?: number | null; shootPlace?: string | null; tiktok?: boolean }, @Request() req) {
    // Продюсеру сервис даёт только карточки производства (09.11.2026).
    // tiktok — «выложено в TikTok» у публикации (14.11.2026).
    return this.service.smartUpdateItem(id, body || {}, {
      id: req.user?.id, name: req.user?.name, role: req.user?.role ?? null, secondaryRole: req.user?.secondaryRole ?? null,
    });
  }

  /** История задачи: перенос, закрытие, отмена. Видна всем, кто видит задачу. */
  @Get('item/:id/history')
  itemHistory(@Param('id') id: string, @Request() req) { return this.service.itemHistory(id, req.user); }

  /** Карточка — исполнителю и тем, кто видит проект; проект в ответе —
   *  только «списочные» поля (без денег и брифа), 15.11.2026. */
  @Get(':id')
  findOne(@Param('id') id: string, @Request() req) { return this.service.findOneForUser(id, req.user); }

  @Post()
  @RequirePerm('content-plan.create')
  create(@Body() dto: CreateContentPlanDto, @Request() req) {
    return this.service.create(dto as any, req.user?.id, req.user);
  }

  @Patch(':id')
  @RequirePerm('content-plan.edit')
  update(@Param('id') id: string, @Body() dto: UpdateContentPlanDto, @Request() req) {
    return this.service.update(id, dto as any, req.user?.id, req.user);
  }

  @Delete(':id')
  @RequirePerm('content-plan.delete')
  remove(@Param('id') id: string, @Request() req) { return this.service.remove(id, req.user); }
}
