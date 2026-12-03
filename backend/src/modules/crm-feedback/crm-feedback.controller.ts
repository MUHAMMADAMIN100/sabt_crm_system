import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NoImpersonation } from '../auth/impersonation';
import { CrmOwnerGuard } from './crm-feedback.access';
import { ClientErrorDto, CreateFeedbackDto, ResolveErrorDto, UpdateFeedbackDto } from './crm-feedback.dto';
import { CrmFeedbackService } from './crm-feedback.service';

/** Журнал ошибок CRM (03.12.2026): сайт присылает свои ошибки, основатель
 *  смотрит журнал и отмечает «Решено». */
@ApiTags('CRM errors')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('crm-errors')
export class CrmErrorsController {
  constructor(private service: CrmFeedbackService) {}

  /** Любой вошедший: ошибка на сайте. Ответ всегда «ок» — сайт не ждёт. */
  @Post()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  report(@Body() body: ClientErrorDto, @Request() req: any) {
    return this.service.reportClientError(body, req.user);
  }

  @Get()
  @UseGuards(CrmOwnerGuard)
  list(@Query('status') status?: string) {
    return this.service.listErrors(status);
  }

  @Patch(':id')
  @UseGuards(CrmOwnerGuard)
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() body: ResolveErrorDto) {
    return this.service.setErrorResolved(id, body.resolved);
  }
}

/** Отзывы сотрудников о CRM (03.12.2026): кнопка на каждой странице. */
@ApiTags('CRM feedback')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('crm-feedback')
export class CrmFeedbackController {
  constructor(private service: CrmFeedbackService) {}

  /** Отзыв пишет сам сотрудник — под «Войти как» он ушёл бы от чужого имени. */
  @Post()
  @NoImpersonation('Отзыв отправляет сам сотрудник — выйдите из «Войти как»')
  create(@Body() body: CreateFeedbackDto, @Request() req: any) {
    return this.service.createFeedback(req.user, body);
  }

  @Get('mine')
  mine(@Request() req: any) {
    return this.service.myFeedback(req.user);
  }

  @Get('counts')
  @UseGuards(CrmOwnerGuard)
  counts() {
    return this.service.counts();
  }

  @Get()
  @UseGuards(CrmOwnerGuard)
  list(@Query('status') status?: string) {
    return this.service.listFeedback(status);
  }

  @Get(':id/image')
  @UseGuards(CrmOwnerGuard)
  image(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.feedbackImage(id);
  }

  @Patch(':id')
  @UseGuards(CrmOwnerGuard)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateFeedbackDto, @Request() req: any) {
    return this.service.updateFeedback(id, body, req.user);
  }
}
