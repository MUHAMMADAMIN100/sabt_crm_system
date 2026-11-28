import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NoImpersonation } from '../auth/impersonation';
import { CEO_NO_IMPERSONATION, CeoGuard } from './ceo-access';
import { CeoService } from './ceo.service';
import { CeoCheckinDto, CeoPlanDto, CeoPriorityPatchDto, CeoSettingsDto, CeoWeekRefDto } from './dto/ceo.dto';

/**
 * «Кабинет CEO» (28.11.2026, docs/CEO_SPEC.md §4.8), этап 1. Только
 * основатель (CeoGuard → 403 остальным) и не через «Войти как». Каждый
 * основатель видит и правит только свои данные — сервис берёт req.user.id.
 */
@ApiTags('CEO')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CeoGuard)
@NoImpersonation(CEO_NO_IMPERSONATION)
@Controller('ceo')
export class CeoController {
  constructor(private service: CeoService) {}

  /** Неделя: план, факты, авто-значения с расшифровкой, превью индексов. */
  @Get('week')
  week(@Query('weekStart') weekStart: string, @Request() req: any) {
    return this.service.week(req.user, weekStart);
  }

  @Put('week/plan')
  plan(@Body() body: CeoPlanDto, @Request() req: any) {
    return this.service.savePlan(req.user, body);
  }

  /** Черновик чек-ина — возвращает пересчитанные индексы. */
  @Patch('week/checkin')
  checkin(@Body() body: CeoCheckinDto, @Request() req: any) {
    return this.service.saveCheckin(req.user, body);
  }

  @Post('week/submit')
  submit(@Body() body: CeoWeekRefDto, @Request() req: any) {
    return this.service.submit(req.user, body);
  }

  @Post('week/carry-over')
  carryOver(@Body() body: CeoWeekRefDto, @Request() req: any) {
    return this.service.carryOver(req.user, body);
  }

  @Patch('priorities/:id')
  patchPriority(@Param('id', ParseUUIDPipe) id: string, @Body() body: CeoPriorityPatchDto, @Request() req: any) {
    return this.service.patchPriority(req.user, id, body);
  }

  /** ?range=12w|6m|12m */
  @Get('trend')
  trend(@Query('range') range: string, @Request() req: any) {
    return this.service.trend(req.user, range);
  }

  /** Виджет «Я как CEO» на панели основателя. */
  @Get('widget')
  widget(@Request() req: any) {
    return this.service.widget(req.user);
  }

  /** Для плана недели: результаты «Компаса» месяца, люди для 1:1, открытые задачи. */
  @Get('options')
  options(@Query('weekStart') weekStart: string, @Request() req: any) {
    return this.service.options(req.user, weekStart);
  }

  @Get('settings')
  settings(@Request() req: any) {
    return this.service.settings(req.user);
  }

  @Put('settings')
  saveSettings(@Body() body: CeoSettingsDto, @Request() req: any) {
    return this.service.saveSettings(req.user, body);
  }
}
