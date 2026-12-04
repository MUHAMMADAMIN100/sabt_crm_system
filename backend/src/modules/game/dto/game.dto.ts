import {
  ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Тела запросов /api/game/* (04.12.2026, docs/GAME_SPEC.md §6). ValidationPipe
 * глобально с whitelist + forbidNonWhitelisted: лишнее поле — 400.
 * Форма городов (PUT /game/world) глубже, чем умеет class-validator без десятка
 * классов, — её проверяет сервис (validateWorldTowns): размеры, типы зданий,
 * id, координаты, дороги, связь с CRM.
 */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export class GameWorldDto {
  @ApiProperty({ description: 'Города (бизнесы) — форма Town из game.types.ts' })
  @IsArray() @ArrayMaxSize(12)
  towns: unknown[];
}

export class GameAssignDto {
  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  townId: string;

  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  buildingId: string;

  @ApiProperty() @IsUUID()
  userId: string;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200)
  title: string;

  @ApiProperty({ description: 'Сколько займёт (часы или дни, см. unit)' })
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0.5) @Max(999)
  amount: number;

  @ApiProperty({ enum: ['h', 'd'] }) @IsIn(['h', 'd'])
  unit: 'h' | 'd';

  @ApiProperty({ description: 'Сколько единиц плана здания даст задача' })
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0.1) @Max(1_000_000)
  units: number;
}

export class GameSettingsDto {
  @ApiPropertyOptional({ description: 'Счёт фонда в «Финансах»; null — снять' })
  @IsOptional() @IsString() @MaxLength(64)
  accountId?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(1) @Max(1e9)
  need?: number;

  @ApiPropertyOptional({ description: 'Уровни Цитадели (форма CitadelLevelDef) — проверяет сервис' })
  @IsOptional() @IsArray() @ArrayMaxSize(10)
  levels?: unknown[];

  @ApiPropertyOptional({ example: '2026-10-01' }) @IsOptional() @Matches(ISO_DAY, { message: 'startDate — дата YYYY-MM-DD' })
  startDate?: string;
}

export class GamePraiseDto {
  @ApiProperty() @IsUUID()
  userId: string;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(300)
  text: string;
}

/** POST /game/requests — «сделали результат» (05.12.2026). Границы delta проверяет сервис. */
export class GameRequestDto {
  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  townId: string;

  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  buildingId: string;

  @ApiProperty({ description: 'На сколько вырос результат; у дома-продукта (level) — 1' })
  @IsNumber() @Min(0.1) @Max(1e9)
  delta: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300)
  note?: string;
}

/** POST /game/requests/:id/reject. */
export class GameRejectDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300)
  reason?: string;
}

/** POST /game/fact — мэр или основатель вписывает «сделано». */
export class GameFactDto {
  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  townId: string;

  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  buildingId: string;

  @ApiProperty() @IsNumber() @Min(0) @Max(1e9)
  fact: number;
}
