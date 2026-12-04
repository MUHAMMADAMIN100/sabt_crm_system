import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
  MinLength,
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
  /** @deprecated v3: денег в игре нет — счёт фонда игнорируется. */
  @ApiPropertyOptional({ description: 'v3: не используется (денег в игре нет)' })
  @IsOptional() @IsString() @MaxLength(64)
  accountId?: string | null;

  /** @deprecated v3: суммы на студию нет — игнорируется. */
  @ApiPropertyOptional({ description: 'v3: не используется (денег в игре нет)' }) @IsOptional() @IsNumber() @Min(0) @Max(1e9)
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

/**
 * POST /game/requests — заявка по бизнесу (v3): result «сделали результат» (здание и delta),
 * learning «изучил», idea «идея» (title, здание по желанию). Границы проверяет сервис.
 */
export class GameRequestDto {
  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  townId: string;

  @ApiPropertyOptional({ enum: ['result', 'learning', 'idea'] }) @IsOptional() @IsIn(['result', 'learning', 'idea'])
  kind?: 'result' | 'learning' | 'idea';

  @ApiPropertyOptional({ description: "Здание; у learning / idea — по желанию ('' — весь бизнес)" })
  @IsOptional() @IsString() @Matches(/^([a-z0-9_-]{1,40})?$/i)
  buildingId?: string;

  @ApiPropertyOptional({ description: 'result: на сколько вырос результат; у дома-продукта (level) — 1' })
  @IsOptional() @IsNumber() @Min(0) @Max(1e9)
  delta?: number;

  @ApiPropertyOptional({ description: 'Коротко, что сделано / изучено / предложено' })
  @IsOptional() @IsString() @MaxLength(120)
  title?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300)
  note?: string;

  @ApiPropertyOptional({ description: 'Ссылка http(s)' }) @IsOptional() @IsString() @MaxLength(500)
  link?: string;
}

/** POST /game/requests/:id/approve (v3, тело по желанию): у идеи — сразу задача CRM. */
export class GameApproveDto {
  @ApiPropertyOptional({ description: '{ assigneeId, title?, deadline? } — проверяет сервис' })
  @IsOptional() @IsObject()
  createTask?: { assigneeId: string; title?: string; deadline?: string | null };
}

// ── v3: схема ↔ город (п.12). Поля этапа проверяет сервис (stageFields): деньги — 400. ──

export class GameStageDto {
  @ApiProperty() @IsInt() @Min(0)
  rev: number;

  @ApiProperty() @IsString() @MaxLength(40)
  name: string;

  @ApiProperty() @IsString() @MaxLength(30)
  unit: string;

  @ApiProperty() @IsNumber() @Min(0) @Max(1e9)
  plan: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20)
  type?: any;

  @ApiPropertyOptional({ enum: ['count', 'level'] }) @IsOptional() @IsIn(['count', 'level'])
  mode?: 'count' | 'level';

  @ApiPropertyOptional() @IsOptional() @IsObject()
  source?: any;

  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^([a-z0-9_-]{1,40})?$/i)
  afterId?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  insert?: boolean;

  @ApiPropertyOptional({ description: 'Вставка: какую связь afterId → insertTo разорвать' })
  @IsOptional() @IsString() @Matches(/^([a-z0-9_-]{1,40})?$/i)
  insertTo?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-4000) @Max(4000)
  x?: number;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-4000) @Max(4000)
  y?: number;
}

export class GameStagePatchDto {
  @ApiProperty() @IsInt() @Min(0)
  rev: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40)
  name?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30)
  unit?: string;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(1e9)
  plan?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20)
  type?: any;

  @ApiPropertyOptional({ enum: ['count', 'level'] }) @IsOptional() @IsIn(['count', 'level'])
  mode?: 'count' | 'level';

  @ApiPropertyOptional() @IsOptional() @IsObject()
  source?: any;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-4000) @Max(4000)
  x?: number;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-4000) @Max(4000)
  y?: number;
}

export class GameRoadDto {
  @ApiProperty() @IsInt() @Min(0)
  rev: number;

  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  from: string;

  @ApiProperty() @IsString() @Matches(/^[a-z0-9_-]{1,40}$/i)
  to: string;
}

// ── v3: свойства / оснащение человека (п.10). Форму элементов проверяет сервис. ──

export class GamePropsCatalogDto {
  @ApiProperty({ description: 'GamePropertyDef[] — весь каталог' }) @IsArray() @ArrayMaxSize(30)
  items: unknown[];
}

export class GamePersonPropsDto {
  @ApiProperty({ description: '{ id, has: true | false | null, note? }[]' }) @IsArray() @ArrayMaxSize(30)
  items: { id: string; has: boolean | null; note?: string | null }[];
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
