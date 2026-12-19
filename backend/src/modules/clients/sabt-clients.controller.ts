import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Request, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePerm } from '../auth/guards/permissions.guard';
import { ClientsService } from './clients.service';
import { viaOf } from './clients.controller';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { LeadListQuery } from './lead-list';
import { SABT_PERM } from './sabt-access';
import { SalesService } from '../sales/sales.service';
import { CallDto, CommentDto, EmailDto, MeetingResultDto } from '../sales/dto/sales.dto';

/**
 * /api/sabt-clients/* — «База Sabt» (19.12.2026, docs/SABT_CLIENTS_SPEC.md §2).
 *
 * Владелец 19.12.2026: вторая база клиентов — клиенты-застройщики проекта
 * Sabt, копия «Базы клиентов», с нуля; доступ владелец включает сам одному-
 * двум менеджерам. Тела и ответы — те же, что у /clients/* и
 * /sales/leads/:id/*; сервисы те же, только с base = 'sabt'.
 *
 * Доступ — право sabt.clients через @RequirePerm на КАЖДОМ методе (на классе
 * PermissionsGuard его не читает). Внутри базы все с правом видят всех
 * клиентов Sabt и делают всё; направления, KPI, передачи в работу, «Сегодня»
 * и аналитики здесь нет. Клиент WeBrand по id — 404.
 *
 * Порядок маршрутов: статические (list, board, stats, owners, settings,
 * call-request, leads/:id/…) — раньше :id.
 */
@ApiTags('Sabt Clients')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('sabt-clients')
export class SabtClientsController {
  constructor(
    private readonly clients: ClientsService,
    private readonly sales: SalesService,
  ) {}

  // ─── Списки и счётчики ─────────────────────────────────────────────────

  /** Как GET /clients/list: search, status, interest, sphere, source, owner,
   *  due, hold, page, pageSize, sort. */
  @Get('list')
  @RequirePerm(SABT_PERM)
  list(@Request() req, @Query() query: LeadListQuery) {
    return this.clients.list(query || {}, req.user, null, 'sabt');
  }

  @Get('board')
  @RequirePerm(SABT_PERM)
  board(@Request() req, @Query('owner') owner?: string, @Query('search') search?: string) {
    return this.clients.board({ owner, search }, req.user, null, 'sabt');
  }

  @Get('stats')
  @RequirePerm(SABT_PERM)
  stats() {
    return this.clients.stats(undefined, 'sabt');
  }

  /** Кого можно поставить ответственным: [{ id, name, avatar }]. */
  @Get('owners')
  @RequirePerm(SABT_PERM)
  owners() {
    return this.clients.sabtOwners();
  }

  /** Как GET /sales/settings, только чтение (без комиссий). */
  @Get('settings')
  @RequirePerm(SABT_PERM)
  settings() {
    return this.clients.sabtSettings();
  }

  /** «Позвонить»: отметить / снять (body { ids, flag }). */
  @Post('call-request')
  @RequirePerm(SABT_PERM)
  callRequest(@Body() body: { ids: string[]; flag: boolean }, @Request() req) {
    return this.clients.setCallRequest(body?.ids || [], !!body?.flag, req.user, 'sabt');
  }

  // ─── Действия над клиентом — как /sales/leads/:id/… ────────────────────

  @Post('leads/:id/calls')
  @RequirePerm(SABT_PERM)
  call(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CallDto, @Request() req) {
    return this.sales.logCall(id, dto, req.user, 'sabt');
  }

  @Post('leads/:id/emails')
  @RequirePerm(SABT_PERM)
  email(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EmailDto, @Request() req) {
    return this.sales.logEmail(id, dto, req.user, 'sabt');
  }

  @Post('leads/:id/meeting')
  @RequirePerm(SABT_PERM)
  meeting(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MeetingResultDto, @Request() req) {
    return this.sales.meetingResult(id, dto, req.user, 'sabt');
  }

  @Get('leads/:id/events')
  @RequirePerm(SABT_PERM)
  events(@Param('id', ParseUUIDPipe) id: string, @Request() req) {
    return this.sales.events(id, req.user, 'sabt');
  }

  @Post('leads/:id/comments')
  @RequirePerm(SABT_PERM)
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto, @Request() req) {
    return this.sales.addComment(id, dto, req.user, 'sabt');
  }

  // ─── Клиенты ───────────────────────────────────────────────────────────

  /** Массив до 500 клиентов — как GET /clients. */
  @Get()
  @RequirePerm(SABT_PERM)
  findAll(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('interest') interest?: string,
    @Query('sphere') sphere?: string,
    @Query('ownerId') ownerId?: string,
    @Query('source') source?: string,
  ) {
    return this.clients.findAll({ search, status, interest, sphere, ownerId, source, base: 'sabt' });
  }

  /** Новый клиент Sabt: base = 'sabt', направления нет; ответственный — по
   *  правилам базы Sabt (sabt-access.ts); дубли — только внутри базы Sabt. */
  @Post()
  @RequirePerm(SABT_PERM)
  create(@Body() dto: CreateClientDto, @Request() req) {
    return this.clients.createWithAuth({ ...(dto as any), direction: null }, req.user, { via: viaOf(req), base: 'sabt' });
  }

  @Get(':id')
  @RequirePerm(SABT_PERM)
  findOne(@Param('id') id: string) {
    return this.clients.findOne(id, undefined, 'sabt');
  }

  /** «Взять себе» клиента без ответственного. */
  @Post(':id/claim')
  @RequirePerm(SABT_PERM)
  claim(@Param('id') id: string, @Request() req) {
    return this.clients.claim(id, req.user, 'sabt');
  }

  @Patch(':id')
  @RequirePerm(SABT_PERM)
  update(@Param('id') id: string, @Body() dto: UpdateClientDto, @Request() req) {
    // Направления в базе Sabt нет — поле не меняем.
    const { direction: _ignored, ...rest } = dto || {};
    return this.clients.updateWithAuth(id, rest as any, req.user, 'sabt');
  }

  @Delete(':id')
  @RequirePerm(SABT_PERM)
  remove(@Param('id') id: string, @Request() req) {
    return this.clients.removeWithAuth(id, req.user, 'sabt');
  }
}
