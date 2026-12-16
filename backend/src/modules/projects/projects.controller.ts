import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { SetDevStageDto } from './dto/set-dev-stage.dto';
import { SetStoriesArchiveDto } from './dto/set-stories-archive.dto';
import { SetPauseDto } from './dto/set-pause.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../auth/guards/roles.guard';
import { PermissionsGuard, RequirePerm } from '../auth/guards/permissions.guard';
import { UserRole } from '../users/user.entity';
import { ProjectStatus } from './project.entity';

// Fix import
export { UpdateProjectDto } from './dto/create-project.dto';

@ApiTags('Projects')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('projects')
export class ProjectsController {
  constructor(private service: ProjectsService) {}

  @Get()
  findAll(
    @Query('search') search?: string,
    @Query('status') status?: ProjectStatus,
    @Query('managerId') managerId?: string,
    @Query('archived') archived?: string,
    @Request() req?,
  ) {
    return this.service.findAll(search, status, managerId, archived === 'true', req?.user);
  }

  @Get('stats')
  getStats() { return this.service.getStats(); }

  /** Схема «кто ведёт какие проекты»: SMM-специалисты с их активными
   *  проектами + непривязанные проекты. Смотрят руководство, руководитель SMM
   *  и сам СММ-специалист (он ВИДИТ схему, но переставлять проекты не может —
   *  переназначение через setSmmProfile ему запрещено). Объявлено ДО ':id'. */
  @Get('smm-specialist-load')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV)
  smmSpecialistLoad() {
    return this.service.smmSpecialistLoad();
  }

  /** «Схема менеджеров»: менеджеры по продажам с их SMM-проектами +
   *  проекты без менеджера. Видят те же, кто видит «Схему» специалистов.
   *  Объявлено ДО ':id'. */
  @Get('smm-manager-load')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV)
  smmManagerLoad() {
    return this.service.smmManagerLoad();
  }

  /** Карточка проекта — только тем, кто его видит (15.11.2026): роль и
   *  направление, свой проект, команда производства, исполнители. */
  @Get(':id')
  findOne(@Param('id') id: string, @Request() req) {
    return this.service.findOneForUser(id, req.user);
  }

  @Post()
  @RequirePerm('projects.create')
  create(@Body() dto: CreateProjectDto, @Request() req) {
    return this.service.create(dto, req.user.id, req.user.role, req.user.secondaryRole);
  }

  @Patch(':id')
  @RequirePerm('projects.edit')
  update(@Param('id') id: string, @Body() dto: UpdateProjectDto, @Request() req) {
    return this.service.update(id, dto, req.user);
  }

  /** Этап разработки на доске «Разработка» ([10%]…[100%]). Доступ уже, чем
   *  projects.edit: pm_dev двигает карточки, не имея права редактировать проект. */
  @Patch(':id/dev-stage')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.DEV_DIRECTOR, UserRole.PM_DEV, UserRole.DEVELOPER)
  setDevStage(@Param('id') id: string, @Body() dto: SetDevStageDto, @Request() req) {
    return this.service.setDevStage(id, dto.devStage, req.user);
  }

  /** Архив историй сторисмейкера (не настоящий архив проекта). Доступ:
   *  сторисмейкер (двигает свой кабинет) + руководитель SMM + топ. */
  @Patch(':id/stories-archive')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST)
  setStoriesArchived(@Param('id') id: string, @Body() dto: SetStoriesArchiveDto, @Request() req) {
    return this.service.setStoriesArchived(id, dto.archived, req.user);
  }

  /** Проект на паузе (16.12.2026, заявка Навруза): серый в списке, в общем
   *  календаре его не видно, авторасстановка пропускает. Ставят те же, кто
   *  правит проект: SMM-специалист своего проекта и руководство. */
  @Patch(':id/pause')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST)
  setPaused(@Param('id') id: string, @Body() dto: SetPauseDto, @Request() req) {
    return this.service.setPaused(id, dto.paused, req.user);
  }

  /** Настройки месячного цикла SMM-проекта (Умный календарь): день старта
   *  (1..31) + норма за цикл (рилсы/посты). null у поля — сбросить его.
   *  Только SMM-роли: у проектов разработки циклов и норм нет (14.10.2026). */
  @Patch(':id/smm-cycle')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST)
  setSmmCycle(
    @Param('id') id: string,
    @Body() body: { day?: number | null; normReels?: number | null; normPosts?: number | null; storiesPerMonth?: number | null },
    @Request() req,
  ) {
    return this.service.setSmmCycle(id, body || {}, req.user);
  }

  /** Профиль клиента SMM-проекта: владелец, значимый день (дата + коммент),
   *  начало сотрудничества, предпочтения, история подписчиков по месяцам. */
  @Get(':id/smm-profile')
  async getSmmProfile(@Param('id') id: string, @Request() req) {
    // Профиль (адрес съёмок, команда, контакты) — тем, кто видит проект.
    await this.service.assertCanView(id, req.user);
    return this.service.getSmmProfile(id, req.user);
  }

  /** Ответственный менеджер SMM-проекта. Назначает только владелец. */
  @Patch(':id/smm-manager')
  @Roles(UserRole.FOUNDER)
  setSmmManager(@Param('id') id: string, @Body() body: { managerId?: string | null }) {
    return this.service.setSmmManager(id, typeof body?.managerId === 'string' && body.managerId ? body.managerId : null);
  }

  /** Редактируют SMM-команда и владелец/руководство. Клиент проекта
   *  разработки хранится отдельно (clientInfo, PATCH /projects/:id). */
  @Patch(':id/smm-profile')
  // Продюсеру — только производство: адрес съёмок и команда (проверяет сервис).
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER)
  setSmmProfile(
    @Param('id') id: string,
    @Body() body: { ownerName?: string | null; keyDate?: string | null; keyDateNote?: string | null; collabSince?: string | null; preferences?: string | null; followers?: { ym: string; value: number }[]; smmSpecialistIds?: string[];
      videographerIds?: string[]; videoEditorIds?: string[]; designerIds?: string[];
      shootAddress?: string | null; shootMapUrl?: string | null; shootContact?: string | null; tiktok?: boolean; telegram?: boolean },
    @Request() req,
  ) {
    return this.service.setSmmProfile(id, body || {}, req.user);
  }

  /** Архив/восстановление — по гранту projects.archive: нативные роли те же,
   *  что раньше в @Roles, плюс персональная выдача через «Доступы
   *  сотрудников» (области ролей сужаются в сервисе). */
  @Patch(':id/archive')
  @RequirePerm('projects.archive')
  archive(@Param('id') id: string, @Request() req) {
    return this.service.archive(id, req.user);
  }

  @Patch(':id/restore')
  @RequirePerm('projects.archive')
  restore(@Param('id') id: string, @Request() req) {
    return this.service.restore(id, req.user);
  }

  @Delete(':id')
  @RequirePerm('projects.delete')
  remove(@Param('id') id: string, @Request() req) {
    return this.service.remove(id, req.user);
  }

  @Get(':id/payments')
  @RequirePerm('projects.payments.view')
  listPayments(@Param('id') id: string, @Request() req) {
    // Оплаты — только по проектам своего направления (15.11.2026).
    return this.service.listPayments(id, req.user);
  }

  @Post(':id/send-payment-request')
  @RequirePerm('projects.payments.request')
  sendPaymentRequest(
    @Param('id') id: string,
    @Body() body: { message?: string },
    @Request() req,
  ) {
    return this.service.sendPaymentRequest(
      id,
      { id: req.user.id, name: req.user.name, role: req.user.role, secondaryRole: req.user.secondaryRole ?? null },
      body?.message,
    );
  }

  // ─── Wave 7: Launch Setup checklist ───────────────────────────────
  @Get(':id/launch-checklist')
  async getLaunchChecklist(@Param('id') id: string, @Request() req) {
    await this.service.assertCanView(id, req.user);
    return this.service.getLaunchChecklist(id);
  }

  @Patch(':id/launch-checklist')
  @RequirePerm('projects.launch.manage')
  setManualLaunchItem(
    @Param('id') id: string,
    @Body() body: { item: string; value: boolean },
  ) {
    return this.service.setManualLaunchItem(id, body.item, body.value);
  }

  // ─── Доступы к аккаунтам клиента ──────────────────────────────────
  // Роли перечислены в сервисе (CLIENT_ACCESS_ROLES) и проверяются там же:
  // так правило одно и то же для чтения и для записи, и его нельзя обойти,
  // добавив новую ручку мимо @Roles.
  @Get(':id/client-access')
  getClientAccess(@Param('id') id: string, @Request() req) {
    return this.service.getClientAccess(id, req.user);
  }

  /** Пароль — отдельно и только по действию («Показать», «Скопировать»,
   *  «Изменить»), чтобы не приезжал при каждом открытии карточки. */
  @Get(':id/client-access/password')
  getClientAccessPassword(@Param('id') id: string, @Request() req) {
    return this.service.getClientAccessPassword(id, req.user);
  }

  @Patch(':id/client-access')
  saveClientAccess(@Param('id') id: string, @Body() body: any, @Request() req) {
    return this.service.saveClientAccess(id, body, req.user);
  }

  // ─── SMM-бриф клиента (вкладка «Бриф» в карточке SMM-проекта) ─────
  @Patch(':id/brief')
  // Менеджеры продаж заполняют бриф клиента при заведении проекта.
  @RequirePerm('projects.brief.manage')
  saveBrief(
    @Param('id') id: string,
    @Body() body: any,
    @Request() req,
  ) {
    return this.service.saveBrief(id, body, req.user);
  }

  @Delete(':id/brief')
  @RequirePerm('projects.brief.clear')
  clearBrief(@Param('id') id: string, @Request() req) {
    return this.service.clearBrief(id, req.user);
  }

  /** Сгенерировать (или вернуть существующую) публичную ссылку для
   *  клиента — по этой ссылке он заполнит бриф без авторизации. */
  @Post(':id/brief/share-link')
  @Roles(
    UserRole.ADMIN, UserRole.FOUNDER,
    UserRole.SMM_DIRECTOR,
    UserRole.SMM_SPECIALIST,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV,
  )
  async briefShareLink(@Param('id') id: string, @Request() req) {
    const { token } = await this.service.generateBriefShareToken(id, req.user);
    // Базовый URL фронта — берём из заголовка Origin (правильный для CORS-
    // разрешённых доменов) или из APP_URL / CORS_ORIGINS как fallback.
    const origin = req.headers?.origin
      || (process.env.APP_URL || '').trim()
      || (process.env.CORS_ORIGINS || '').split(',')[0]?.trim()
      || 'https://sabt-crm-system-frontend.vercel.app';
    return { token, url: `${origin.replace(/\/+$/, '')}/public/brief/${token}` };
  }
}
