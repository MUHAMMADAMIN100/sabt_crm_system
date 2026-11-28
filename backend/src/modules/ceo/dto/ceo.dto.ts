import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max,
  MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CEO_AUTO_FIELDS, MAX_PRIORITIES } from '../ceo.logic';

/**
 * Тела запросов /api/ceo/* (28.11.2026, docs/CEO_SPEC.md §8). ValidationPipe
 * глобально с whitelist + forbidNonWhitelisted: лишнее поле — 400.
 * null в необязательном поле — «очистить значение».
 */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_MAX = 2000;

export class CeoWeekRefDto {
  @ApiProperty({ example: '2026-11-23' }) @Matches(ISO_DAY, { message: 'weekStart — дата YYYY-MM-DD' })
  weekStart: string;
}

export class CeoPriorityInputDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID()
  id?: string;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200)
  title: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  keyResultId?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  taskId?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  done?: boolean;
}

export class CeoPlanDto extends CeoWeekRefDto {
  @ApiProperty({ type: [CeoPriorityInputDto] })
  @IsArray() @ArrayMaxSize(MAX_PRIORITIES) @ValidateNested({ each: true }) @Type(() => CeoPriorityInputDto)
  priorities: CeoPriorityInputDto[];

  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(100)
  strategyHoursPlan?: number | null;
}

export class CeoPriorityDoneDto {
  @ApiProperty() @IsUUID()
  id: string;

  @ApiProperty() @IsBoolean()
  done: boolean;
}

export class CeoCheckinDto extends CeoWeekRefDto {
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(100)
  strategyHours?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(100)
  workHours?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100)
  oneOnOneHeld?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100)
  oneOnOnePlanned?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(500)
  delegated?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(500)
  fires?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(100)
  learningHours?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(50)
  mentorMeetings?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(5)
  energy?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(14)
  sleepHours?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  win?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  lesson?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  stopDoing?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  nextFocus?: string | null;

  /** Полный список задач «не пожар». */
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true })
  firesExcluded?: string[];

  /** «Добавить пожар»: пожаров сверх списка. */
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100)
  firesAdded?: number;

  /** Вернуть авто-значения CRM этим полям. */
  @ApiPropertyOptional({ enum: CEO_AUTO_FIELDS, isArray: true })
  @IsOptional() @IsArray() @ArrayMaxSize(CEO_AUTO_FIELDS.length) @IsIn(CEO_AUTO_FIELDS, { each: true })
  resetFields?: string[];

  @ApiPropertyOptional({ type: [CeoPriorityDoneDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_PRIORITIES) @ValidateNested({ each: true }) @Type(() => CeoPriorityDoneDto)
  priorities?: CeoPriorityDoneDto[];
}

export class CeoPriorityPatchDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  done?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(200)
  title?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  keyResultId?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  taskId?: string | null;
}

/** Нормы и напоминания проверяет сервис целиком (сумма баллов = 100 и т. п.). */
export class CeoSettingsDto {
  @ApiPropertyOptional() @IsOptional() @IsObject()
  norms?: Record<string, any>;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  resetNorms?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsObject()
  reminders?: Record<string, any>;
}
