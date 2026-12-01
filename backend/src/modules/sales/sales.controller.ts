import {
  Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Put, Query, Request, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePerm } from '../auth/guards/permissions.guard';
import { SalesService } from './sales.service';
import { SalesAnalyticsService } from './sales-analytics.service';
import { isSalesOwner } from './sales-access';
import { DataSource } from 'typeorm';
import { loadPayHiddenReason } from '../auth/pay-visibility';
import {
  CallDto, CommentDto, EmailDto, HandoffDto, LinkProjectDto, MeetingResultDto, SalesSettingsDto,
} from './dto/sales.dto';

/**
 * /api/sales/* (15.11.2026) — договор docs/SALES_SPEC.md §5.
 *
 * Права — @RequirePerm на КАЖДОМ обработчике (классовый @Roles RolesGuard не
 * читает). Тонкие правила — в сервисах:
 *  - действия над лидом: владелец / ничей лид своего направления / руководство;
 *  - «Заявки от продаж»: основатель и руководители направлений, связь с
 *    проектом — основатель;
 *  - аналитика — только основатель (21.11.2026: раздел «Продажи» админу
 *    закрыт; clients.kpi.all у админа остаётся ради KPI в «Базе клиентов»);
 *  - настройки: читать — clients.view (полный вид — основателю, остальным —
 *    нормы и свой процент), менять — только основатель.
 */
@ApiTags('Sales')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('sales')
export class SalesController {
  constructor(
    private readonly sales: SalesService,
    private readonly analyticsService: SalesAnalyticsService,
    private readonly ds: DataSource,
  ) {}

  @Get('agenda')
  @RequirePerm('clients.view')
  agenda(@Request() req) {
    return this.sales.agenda(req.user);
  }

  @Post('leads/:id/calls')
  @RequirePerm('clients.edit')
  call(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CallDto, @Request() req) {
    return this.sales.logCall(id, dto, req.user);
  }

  @Post('leads/:id/emails')
  @RequirePerm('clients.edit')
  email(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EmailDto, @Request() req) {
    return this.sales.logEmail(id, dto, req.user);
  }

  @Post('leads/:id/meeting')
  @RequirePerm('clients.edit')
  meeting(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MeetingResultDto, @Request() req) {
    return this.sales.meetingResult(id, dto, req.user);
  }

  @Get('leads/:id/events')
  @RequirePerm('clients.view')
  events(@Param('id', ParseUUIDPipe) id: string, @Request() req) {
    return this.sales.events(id, req.user);
  }

  @Post('leads/:id/comments')
  @RequirePerm('clients.edit')
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto, @Request() req) {
    return this.sales.addComment(id, dto, req.user);
  }

  @Post('leads/:id/handoff')
  @RequirePerm('clients.edit')
  handoff(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HandoffDto, @Request() req) {
    return this.sales.handoff(id, dto, req.user);
  }

  @Get('handoffs')
  @RequirePerm('projects.edit')
  handoffs(@Query('status') status: string | undefined, @Request() req) {
    return this.sales.handoffs(req.user, status);
  }

  @Post('handoffs/:leadId/link')
  @RequirePerm('projects.edit')
  link(@Param('leadId', ParseUUIDPipe) leadId: string, @Body() dto: LinkProjectDto, @Request() req) {
    return this.sales.linkProject(leadId, dto, req.user);
  }

  @Get('analytics')
  @RequirePerm('clients.kpi.all')
  async analytics(
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('direction') direction: string | undefined,
    @Request() req,
  ) {
    if (!isSalesOwner(req?.user)) throw new ForbiddenException('Аналитика продаж доступна только основателю');
    return this.analyticsService.analytics(from, to, direction);
  }

  @Get('settings')
  @RequirePerm('clients.view')
  async settings(@Request() req) {
    const res = await this.analyticsService.getSettings(req.user);
    // Свой процент комиссии — личные деньги: при «Войти как» без права на
    // зарплаты и при не сменённом временном пароле не отдаём (28.11.2026).
    if (!isSalesOwner(req?.user) && await loadPayHiddenReason(req.user, this.ds.manager)) {
      return { ...res, commission: {} };
    }
    return res;
  }

  @Put('settings')
  @RequirePerm('clients.kpi.all')
  saveSettings(@Body() dto: SalesSettingsDto, @Request() req) {
    return this.analyticsService.saveSettings(req.user, dto);
  }
}
