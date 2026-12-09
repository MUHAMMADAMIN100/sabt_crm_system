import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/user.entity';
import { SmmControlService } from './smm-control.service';
import { SmmAdsService } from './smm-ads.service';

/** Раздел «СММ → Контроль»: доволен ли клиент, свежий ли аккаунт,
 *  сделано ли обязательное — по каждому SMM-проекту за месяц. */
@ApiTags('SMM control')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('smm-control')
export class SmmControlController {
  constructor(private service: SmmControlService, private ads: SmmAdsService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV)
  list(@Query('ym') ym: string, @Request() req) {
    return this.service.list(ym, req.user);
  }

  /** Отчёт по рекламе за месяц (09.12.2026): кампании, которые шли в месяце. */
  @Get('ads-report')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV)
  adsReport(@Query('ym') ym: string, @Request() req) {
    return this.ads.monthReport(ym, req.user);
  }

  /** Реклама проекта: кампании с датами, суммой запуска и отчётом. */
  @Get(':projectId/ads')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.PRODUCER,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV)
  projectAds(@Param('projectId', ParseUUIDPipe) projectId: string, @Request() req) {
    return this.ads.projectAds(projectId, req.user);
  }

  /** Запустить рекламу: { start, end, budget, spent?, result? }. Кто — решает SmmAdsService. */
  @Post(':projectId/ads')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.SALES_MANAGER_SMM)
  createAd(@Param('projectId', ParseUUIDPipe) projectId: string, @Body() body: any, @Request() req) {
    return this.ads.create(projectId, body || {}, req.user);
  }

  /** Правка рекламы: даты, сумма, отчёт или { stop: true }. */
  @Patch(':projectId/ads/:adId')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.SALES_MANAGER_SMM)
  updateAd(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('adId', ParseUUIDPipe) adId: string,
    @Body() body: any, @Request() req,
  ) {
    return this.ads.update(projectId, adId, body || {}, req.user);
  }

  @Delete(':projectId/ads/:adId')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST, UserRole.SALES_MANAGER_SMM)
  removeAd(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('adId', ParseUUIDPipe) adId: string,
    @Request() req,
  ) {
    return this.ads.remove(projectId, adId, req.user);
  }

  /** Отметка: { ym, mood?, moodNote?, contact?, report? }. */
  @Patch(':projectId')
  @Roles(UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR, UserRole.SMM_SPECIALIST,
    UserRole.SALES_MANAGER_SMM, UserRole.SALES_MANAGER_DEV)
  update(@Param('projectId') projectId: string, @Body() body: any, @Request() req) {
    return this.service.update(projectId, body || {}, req.user);
  }
}
