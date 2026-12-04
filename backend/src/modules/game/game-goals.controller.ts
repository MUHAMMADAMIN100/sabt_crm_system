import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NoImpersonation } from '../auth/impersonation';
import { GAME_NO_IMPERSONATION, GameFounderGuard, GameMemberGuard } from './game-access';
import { GameGoalsService } from './game-goals.service';
import { GOAL_LIMITS } from './game-goals.types';
import type { GoalKind } from './game-goals.types';

/** POST /game/goals. Пробелы и длину в символах ещё раз проверяет сервис (cleanGoalInput). */
export class GameGoalCreateDto {
  @ApiProperty({ description: 'Цель, до 80 символов: «читать 20 минут», «английский»' })
  @IsString() @MaxLength(GOAL_LIMITS.titleMax * 2)
  title: string;

  @ApiProperty({ enum: ['personal', 'business'] })
  @IsIn(['personal', 'business'])
  kind: GoalKind;

  @ApiProperty({ description: 'Сколько дней отметить до флага, 7–90' })
  @IsInt() @Min(GOAL_LIMITS.daysMin) @Max(GOAL_LIMITS.daysMax)
  targetDays: number;
}

/** POST /game/goals/:id/reject. */
export class GameGoalRejectDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(GOAL_LIMITS.reasonMax)
  reason?: string;
}

/**
 * «Личное развитие» в игре (05.12.2026): цели, ежедневные отметки, одобрение
 * основателя. Охрана — на каждом методе, как в game.controller.ts (правило
 * CLAUDE.md §5); изменения под «Войти как» запрещены (@NoImpersonation).
 * Одобрить и отклонить — только основатель (GameFounderGuard; сервис
 * проверяет ещё раз). Отметить — только автор цели, убрать — автор или
 * основатель (проверяет сервис).
 */
@ApiTags('Game')
@ApiBearerAuth()
@Controller('game/goals')
export class GameGoalsController {
  constructor(private service: GameGoalsService) {}

  /** Свои цели; основателю — ещё чужие на одобрение. */
  @Get()
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  list(@Request() req: any) {
    return this.service.list(req.user);
  }

  @Post()
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  create(@Body() body: GameGoalCreateDto, @Request() req: any) {
    return this.service.create(req.user, body);
  }

  @Post(':id/approve')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  approve(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.service.approve(req.user, id);
  }

  @Post(':id/reject')
  @UseGuards(JwtAuthGuard, GameFounderGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() body: GameGoalRejectDto, @Request() req: any) {
    return this.service.reject(req.user, id, body?.reason);
  }

  /** «Сделал сегодня» — только за сегодня по Душанбе, раз в день. */
  @Post(':id/checkin')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  checkin(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.service.checkin(req.user, id);
  }

  @Post(':id/archive')
  @UseGuards(JwtAuthGuard, GameMemberGuard)
  @NoImpersonation(GAME_NO_IMPERSONATION)
  archive(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.service.archive(req.user, id);
  }
}
