import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NoImpersonation } from '../auth/impersonation';
import { GAME_NO_IMPERSONATION, GameFounderGuard, GameMemberGuard } from './game-access';
import { GameService } from './game.service';
import {
  GameApproveDto, GameAssignDto, GameFactDto, GamePersonPropsDto, GamePraiseDto, GamePropsCatalogDto, GameRejectDto, GameRequestDto,
  GameRoadDto, GameSettingsDto, GameStageDto, GameStagePatchDto, GameWorldDto,
} from './dto/game.dto';

/**
 * «Игра» — городок-стратегия поверх CRM (04.12.2026, docs/GAME_SPEC.md §6).
 * JwtAuthGuard и охрана доступа — на каждом методе (на классе @Roles и guard
 * прав в этом проекте не читаются, правило CLAUDE.md §5). Изменения под
 * «Войти как» запрещены (@NoImpersonation). Только основателю — GameFounderGuard
 * (основатель, не через «Войти как»); сервис проверяет ещё раз.
 */
@ApiTags('Game')
@ApiBearerAuth()
@Controller('game')
export class GameController {
  constructor(private service: GameService) {}

  // ── Чтение ──────────────────────────────────────────────────────────

  /** «Мой город»: дома, квесты, сундук, уровень, ремесло, свойства (v3: без зарплаты). */
  @Get('me')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  me(@Request() req: any) {
    return this.service.me(req.user);
  }

  /** Главный город: Цитадель, ресурсы, дома всех с коммуналкой, лента, битва месяца. */
  @Get('city')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  city(@Request() req: any) {
    return this.service.city(req.user);
  }

  /** v3: «чем занят сейчас» — лёгкий опрос раз в 60 с (задача — себе и основателю). */
  @Get('city/activity')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  cityActivity(@Request() req: any) {
    return this.service.cityActivity(req.user);
  }

  /** v3: город бизнеса для команды, мэра и основателя (без денег и внимания основателя). */
  @Get('towns/:id')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  town(@Param('id') id: string, @Request() req: any) {
    return this.service.townView(req.user, id);
  }

  @Get('rules')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  rules(@Request() req: any) {
    return this.service.rules(req.user);
  }

  /** Город основателя: приоритеты недели, пожары, 1:1, индексы, ресурсы клана. */
  @Get('ceo')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  ceo(@Request() req: any) {
    return this.service.ceo(req.user);
  }

  /** Города команды: уровень, серия, энергия, распределение по бизнесам, свойства (v3: без зарплаты). */
  @Get('team')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  team(@Request() req: any) {
    return this.service.team(req.user);
  }

  /** Карта бизнесов: портфель, ходы основателя, города с задачами. */
  @Get('world')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  world(@Request() req: any) {
    return this.service.world(req.user);
  }

  // ── Изменения ───────────────────────────────────────────────────────

  @Put('world')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  saveWorld(@Body() body: GameWorldDto, @Request() req: any) {
    return this.service.saveWorld(req.user, body.towns);
  }

  /** «Закрепить» человека за зданием — создаёт обычную задачу CRM. */
  @Post('assign')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  assign(@Body() body: GameAssignDto, @Request() req: any) {
    return this.service.assign(req.user, body);
  }

  @Post('citadel/upgrade')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  upgradeCitadel(@Request() req: any) {
    return this.service.upgradeCitadel(req.user);
  }

  @Put('settings')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  saveSettings(@Body() body: GameSettingsDto, @Request() req: any) {
    return this.service.saveSettings(req.user, body);
  }

  @Post('praise')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  praise(@Body() body: GamePraiseDto, @Request() req: any) {
    return this.service.praise(req.user, body);
  }

  /** Сундук открывает сам сотрудник. */
  @Post('chest/open')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation('Сундук открывает сам сотрудник — выйдите из «Войти как»')
  openChest(@Request() req: any) {
    return this.service.openChest(req.user);
  }

  // ── Заявки «сделали результат» и цифра мэра (05.12.2026) ──────────────
  // Охрана — GameMemberGuard: кто подаёт и кто решает (команда, мэр, основатель),
  // проверяет сервис по карте бизнесов.

  @Post('requests')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  createRequest(@Body() body: GameRequestDto, @Request() req: any) {
    return this.service.createRequest(req.user, body);
  }

  @Post('requests/:id/approve')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  approveRequest(@Param('id', ParseUUIDPipe) id: string, @Body() body: GameApproveDto, @Request() req: any) {
    return this.service.approveRequest(req.user, id, body);
  }

  @Post('requests/:id/reject')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  rejectRequest(@Param('id', ParseUUIDPipe) id: string, @Body() body: GameRejectDto, @Request() req: any) {
    return this.service.rejectRequest(req.user, id, body?.reason);
  }

  @Post('fact')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  setFact(@Body() body: GameFactDto, @Request() req: any) {
    return this.service.setFact(req.user, body);
  }

  // ── v3: схема ↔ город (п.12). Права (основатель, мэр) и версию схемы проверяет сервис. ──

  @Post('towns/:id/stages')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  addStage(@Param('id') id: string, @Body() body: GameStageDto, @Request() req: any) {
    return this.service.addStage(req.user, id, body);
  }

  @Patch('towns/:id/stages/:bid')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  patchStage(@Param('id') id: string, @Param('bid') bid: string, @Body() body: GameStagePatchDto, @Request() req: any) {
    return this.service.patchStage(req.user, id, bid, body);
  }

  @Delete('towns/:id/stages/:bid')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  deleteStage(@Param('id') id: string, @Param('bid') bid: string, @Query('rev') rev: string, @Request() req: any) {
    return this.service.deleteStage(req.user, id, bid, Number(rev));
  }

  @Post('towns/:id/roads')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  addRoad(@Param('id') id: string, @Body() body: GameRoadDto, @Request() req: any) {
    return this.service.road(req.user, id, body, 'add');
  }

  @Delete('towns/:id/roads')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  removeRoad(@Param('id') id: string, @Body() body: GameRoadDto, @Request() req: any) {
    return this.service.road(req.user, id, body, 'remove');
  }

  // ── v3: свойства / оснащение человека (п.10) — только основатель. ──

  @Get('props')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  props(@Request() req: any) {
    return this.service.props(req.user);
  }

  @Put('props/catalog')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  savePropsCatalog(@Body() body: GamePropsCatalogDto, @Request() req: any) {
    return this.service.savePropsCatalog(req.user, body.items);
  }

  @Put('people/:userId/props')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  setPersonProps(@Param('userId', ParseUUIDPipe) userId: string, @Body() body: GamePersonPropsDto, @Request() req: any) {
    return this.service.setPersonProps(req.user, userId, body);
  }
}
