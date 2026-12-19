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
import { SAMAD_PERM } from './samad-access';
import { SalesService } from '../sales/sales.service';
import { CallDto, CommentDto, EmailDto, MeetingResultDto } from '../sales/dto/sales.dto';

/**
 * /api/samad-clients/* — «База Samad» (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §2).
 *
 * Владелец 19.12.2026: вторая база клиентов — клиенты-застройщики проекта
 * Samad, копия «Базы клиентов», с нуля; доступ владелец включает сам одному-
 * двум менеджерам. Тела и ответы — те же, что у /clients/* и
 * /sales/leads/:id/*; сервисы те же, только с base = 'samad'.
 *
 * Доступ — право samad.clients через @RequirePerm на КАЖДОМ методе (на классе
 * PermissionsGuard его не читает). Внутри базы все с правом видят всех
 * клиентов Samad и делают всё; направления, KPI, передачи в работу, «Сегодня»
 * и аналитики здесь нет. Клиент WeBrand по id — 404.
 *
 * Порядок маршрутов: статические (list, board, stats, owners, settings,
 * call-request, leads/:id/…) — раньше :id.
 */
@ApiTags('Samad Clients')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('samad-clients')
export class SamadClientsController {
  constructor(
    private readonly clients: ClientsService,
    private readonly sales: SalesService,
  ) {}

  // ─── Списки и счётчики ─────────────────────────────────────────────────

  /** Как GET /clients/list: search, status, interest, sphere, source, owner,
   *  due, hold, page, pageSize, sort. */
  @Get('list')
  @RequirePerm(SAMAD_PERM)
  list(@Request() req, @Query() query: LeadListQuery) {
    return this.clients.list(query || {}, req.user, null, 'samad');
  }

  @Get('board')
  @RequirePerm(SAMAD_PERM)
  board(@Request() req, @Query('owner') owner?: string, @Query('search') search?: string) {
    return this.clients.board({ owner, search }, req.user, null, 'samad');
  }

  @Get('stats')
  @RequirePerm(SAMAD_PERM)
  stats() {
    return this.clients.stats(undefined, 'samad');
  }

  /** Кого можно поставить ответственным: [{ id, name, avatar }]. */
  @Get('owners')
  @RequirePerm(SAMAD_PERM)
  owners() {
    return this.clients.samadOwners();
  }

  /** Как GET /sales/settings, только чтение (без комиссий). */
  @Get('settings')
  @RequirePerm(SAMAD_PERM)
  settings() {
    return this.clients.samadSettings();
  }

  /** «Позвонить»: отметить / снять (body { ids, flag }). */
  @Post('call-request')
  @RequirePerm(SAMAD_PERM)
  callRequest(@Body() body: { ids: string[]; flag: boolean }, @Request() req) {
    return this.clients.setCallRequest(body?.ids || [], !!body?.flag, req.user, 'samad');
  }

  // ─── Действия над клиентом — как /sales/leads/:id/… ────────────────────

  @Post('leads/:id/calls')
  @RequirePerm(SAMAD_PERM)
  call(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CallDto, @Request() req) {
    return this.sales.logCall(id, dto, req.user, 'samad');
  }

  @Post('leads/:id/emails')
  @RequirePerm(SAMAD_PERM)
  email(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EmailDto, @Request() req) {
    return this.sales.logEmail(id, dto, req.user, 'samad');
  }

  @Post('leads/:id/meeting')
  @RequirePerm(SAMAD_PERM)
  meeting(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MeetingResultDto, @Request() req) {
    return this.sales.meetingResult(id, dto, req.user, 'samad');
  }

  @Get('leads/:id/events')
  @RequirePerm(SAMAD_PERM)
  events(@Param('id', ParseUUIDPipe) id: string, @Request() req) {
    return this.sales.events(id, req.user, 'samad');
  }

  @Post('leads/:id/comments')
  @RequirePerm(SAMAD_PERM)
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto, @Request() req) {
    return this.sales.addComment(id, dto, req.user, 'samad');
  }

  // ─── Клиенты ───────────────────────────────────────────────────────────

  /** Массив до 500 клиентов — как GET /clients. */
  @Get()
  @RequirePerm(SAMAD_PERM)
  findAll(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('interest') interest?: string,
    @Query('sphere') sphere?: string,
    @Query('ownerId') ownerId?: string,
    @Query('source') source?: string,
  ) {
    return this.clients.findAll({ search, status, interest, sphere, ownerId, source, base: 'samad' });
  }

  /** Новый клиент Samad: base = 'samad', направления нет; ответственный — по
   *  правилам базы Samad (samad-access.ts); дубли — только внутри базы Samad. */
  @Post()
  @RequirePerm(SAMAD_PERM)
  create(@Body() dto: CreateClientDto, @Request() req) {
    return this.clients.createWithAuth({ ...(dto as any), direction: null }, req.user, { via: viaOf(req), base: 'samad' });
  }

  @Get(':id')
  @RequirePerm(SAMAD_PERM)
  findOne(@Param('id') id: string) {
    return this.clients.findOne(id, undefined, 'samad');
  }

  /** «Взять себе» клиента без ответственного. */
  @Post(':id/claim')
  @RequirePerm(SAMAD_PERM)
  claim(@Param('id') id: string, @Request() req) {
    return this.clients.claim(id, req.user, 'samad');
  }

  @Patch(':id')
  @RequirePerm(SAMAD_PERM)
  update(@Param('id') id: string, @Body() dto: UpdateClientDto, @Request() req) {
    // Направления в базе Samad нет — поле не меняем.
    const { direction: _ignored, ...rest } = dto || {};
    return this.clients.updateWithAuth(id, rest as any, req.user, 'samad');
  }

  @Delete(':id')
  @RequirePerm(SAMAD_PERM)
  remove(@Param('id') id: string, @Request() req) {
    return this.clients.removeWithAuth(id, req.user, 'samad');
  }
}
