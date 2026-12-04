import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Тела /api/game/rewards/* и /api/game/coins/grant (v3, 05.12.2026). ValidationPipe глобально
 * с whitelist + forbidNonWhitelisted: лишнее поле — 400. Суммы денег в текстах и форму
 * каталога проверяет сервис (game-rewards.logic.ts).
 */

const REWARD_ID = /^[a-z0-9_-]{1,40}$/;

export class RewardClaimDto {
  @ApiProperty() @IsString() @Matches(REWARD_ID)
  rewardId: string;

  @ApiPropertyOptional({ description: 'Пожелание («в пятницу 15-го»)' })
  @IsOptional() @IsString() @MaxLength(200)
  note?: string;
}

export class RewardDecisionDto {
  @ApiPropertyOptional({ description: 'Когда вручат («пт, 15 дек»)' })
  @IsOptional() @IsString() @MaxLength(60)
  when?: string;

  @ApiPropertyOptional({ description: 'Причина отказа' })
  @IsOptional() @IsString() @MaxLength(200)
  reason?: string;
}

export class RewardGoalDto {
  @ApiPropertyOptional({ description: 'Награда-цель; null — снять цель', nullable: true })
  @IsOptional() @IsString() @Matches(REWARD_ID)
  rewardId: string | null;
}

export class RewardCatalogDto {
  @ApiProperty({ description: 'Весь каталог — форма RewardDef из game.types.ts; проверяет сервис' })
  @IsArray() @ArrayMaxSize(30)
  items: unknown[];
}

export class CoinGrantDto {
  @ApiProperty() @IsUUID()
  userId: string;

  @ApiProperty({ description: 'Монеты, 1–100' })
  @IsInt() @Min(1) @Max(100)
  coins: number;

  @ApiProperty({ description: 'За что — увидит сотрудник' })
  @IsString() @MinLength(1) @MaxLength(200)
  reason: string;
}

// ─── Здания за монеты и обмен на бонус (владелец, 05.12.2026) ─────────────

export class ShopBuyDto {
  @ApiProperty({ description: 'id позиции (клиент создаёт «it-…»)' }) @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/)
  itemId: string;
}

export class ShopCatalogDto {
  @ApiProperty({ description: 'Весь каталог — ShopItemInput из game-rewards.types.ts ({ id, name, styleKey, price, kind }); проверяет сервис' })
  @IsArray() @ArrayMaxSize(40)
  buildings: unknown[];
}

export class CoinRateDto {
  @ApiPropertyOptional({ description: 'Монет за единицу; null вместе с unitSom — выключить обмен', nullable: true })
  @IsOptional() @IsInt() @Min(1) @Max(10_000)
  coinsPerUnit?: number | null;

  @ApiPropertyOptional({ description: 'Сомони за единицу', nullable: true })
  @IsOptional() @IsInt() @Min(1) @Max(100_000)
  unitSom?: number | null;

  @ApiPropertyOptional({ description: 'Обменов в месяц, по умолчанию 1' })
  @IsOptional() @IsInt() @Min(1) @Max(10)
  perMonth?: number;
}

export class CoinExchangeDto {
  @ApiProperty({ description: 'Монет, кратно coinsPerUnit' })
  @IsInt() @Min(1) @Max(1_000_000)
  coins: number;
}

export class CoinExchangeRejectDto {
  @ApiPropertyOptional({ description: 'Причина отказа' })
  @IsOptional() @IsString() @MaxLength(200)
  reason?: string;
}
