import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NoImpersonation } from '../auth/impersonation';
import { GAME_NO_IMPERSONATION, GameFounderGuard, GameMemberGuard } from './game-access';
import {
  CoinExchangeDto, CoinExchangeRejectDto, CoinGrantDto, CoinRateDto, RewardCatalogDto, RewardClaimDto, RewardDecisionDto,
  RewardGoalDto, ShopBuyDto, ShopCatalogDto,
} from './game-rewards.dto';
import { GameRewardsService } from './game-rewards.service';

/**
 * «Игра» v3 — монеты и награды без денег (05.12.2026, LOGIC.md §5, §8).
 * JwtAuthGuard и охрана доступа — на каждом методе (правило CLAUDE.md §5); изменения под
 * «Войти как» запрещены (@NoImpersonation). Решения по заявкам, каталог и бонус —
 * только основателю (GameFounderGuard); сервис проверяет ещё раз.
 * 05.12.2026: здания за монеты (shop) и обмен монет на бонус по курсу основателя (coins/*).
 */
@ApiTags('Game')
@ApiBearerAuth()
@Controller('game')
export class GameRewardsController {
  constructor(private service: GameRewardsService) {}

  /** Магазин: монеты, каталог (можно ли взять и почему), свои заявки; основателю — ждущие решения. */
  @Get('rewards')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  rewards(@Request() req: any) {
    return this.service.view(req.user);
  }

  @Post('rewards/claim')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  claim(@Body() body: RewardClaimDto, @Request() req: any) {
    return this.service.claim(req.user, body);
  }

  @Post('rewards/claims/:id/cancel')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.service.cancel(req.user, id);
  }

  @Post('rewards/claims/:id/approve')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() body: RewardDecisionDto, @Request() req: any) {
    return this.service.approve(req.user, id, body);
  }

  @Post('rewards/claims/:id/reject')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() body: RewardDecisionDto, @Request() req: any) {
    return this.service.reject(req.user, id, body);
  }

  @Put('rewards/catalog')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  saveCatalog(@Body() body: RewardCatalogDto, @Request() req: any) {
    return this.service.saveCatalog(req.user, body.items);
  }

  @Post('rewards/goal')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  goal(@Body() body: RewardGoalDto, @Request() req: any) {
    return this.service.setGoal(req.user, body);
  }

  /** Бонус монетами от основателя (1–100, с причиной). */
  @Post('coins/grant')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  grant(@Body() body: CoinGrantDto, @Request() req: any) {
    return this.service.grant(req.user, body);
  }

  // ─── Здания за монеты ───

  /** Каталог зданий, купленное, баланс; курс обмена — только себе. */
  @Get('shop')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  shop(@Request() req: any) {
    return this.service.shop(req.user);
  }

  @Post('shop/buy')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  buy(@Body() body: ShopBuyDto, @Request() req: any) {
    return this.service.buy(req.user, body);
  }

  @Put('shop/catalog')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  saveShop(@Body() body: ShopCatalogDto, @Request() req: any) {
    return this.service.saveShop(req.user, body.buildings);
  }

  // ─── Обмен монет на бонус ───

  @Put('coins/rate')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  setRate(@Body() body: CoinRateDto, @Request() req: any) {
    return this.service.setRate(req.user, body);
  }

  @Post('coins/exchange')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  exchange(@Body() body: CoinExchangeDto, @Request() req: any) {
    return this.service.exchange(req.user, body);
  }

  /** Свои заявки обмена; основателю — все (ожидающие первыми). */
  @Get('coins/exchanges')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  exchanges(@Request() req: any) {
    return this.service.exchanges(req.user);
  }

  @Post('coins/exchanges/:id/approve')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  approveExchange(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.service.approveExchange(req.user, id);
  }

  @Post('coins/exchanges/:id/reject')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  rejectExchange(@Param('id', ParseUUIDPipe) id: string, @Body() body: CoinExchangeRejectDto, @Request() req: any) {
    return this.service.rejectExchange(req.user, id, body);
  }
}
