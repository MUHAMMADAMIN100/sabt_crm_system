import { Body, Controller, Get, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NoImpersonation } from '../auth/impersonation';
import { CeoGuard } from '../ceo/ceo-access';
import { CreateSchemeTaskDto, SaveBoardDto } from './schemes.dto';
import { SchemesService } from './schemes.service';

/** Под «Войти как» раздел не открывается и ничего не пишет. */
export const SCHEMES_NO_IMPERSONATION = '«Схемы бизнеса» личные — под чужой учёткой они не открываются';

/**
 * «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3). Только основатель
 * (CeoGuard → 403 остальным, «Войти как» → 403 ещё до сервиса). Тело PUT
 * /schemes/board — до 1 МБ (свой парсер в main.ts), остальное — обычные 100 КБ.
 */
@ApiTags('Schemes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, CeoGuard)
@NoImpersonation(SCHEMES_NO_IMPERSONATION)
@Controller('schemes')
export class SchemesController {
  constructor(private service: SchemesService) {}

  /** Сохранённая доска; ещё не сохраняли — { board: null, updatedAt: null }. */
  @Get('board')
  board() {
    return this.service.board();
  }

  /** Доска целиком, последняя запись побеждает. */
  @Put('board')
  saveBoard(@Body() body: SaveBoardDto, @Request() req: any) {
    return this.service.saveBoard(req.user, body.board);
  }

  /** Живые цифры месяца (?ym=ГГГГ-ММ, пусто — текущий месяц по Душанбе). */
  @Get('data')
  data(@Query('ym') ym?: string) {
    return this.service.data(ym);
  }

  /** Последние задачи из схем — свежие сверху. */
  @Get('tasks')
  tasks() {
    return this.service.listTasks();
  }

  /** Задача из схемы — обычная задача CRM с уведомлением исполнителю. */
  @Post('tasks')
  createTask(@Body() body: CreateSchemeTaskDto, @Request() req: any) {
    return this.service.createTask(req.user, body);
  }
}
