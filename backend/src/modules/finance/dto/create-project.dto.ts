import {
  IsBoolean, IsEnum, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FIRST_PERIOD_ERRORS } from '../smm-first-period.logic';

export enum FinanceProjectDirection {
  SMM = 'smm',
  DEVELOPMENT = 'development',
  DESIGN = 'design',
  MAINTENANCE = 'maintenance',
}

export enum FinanceProjectStatus {
  LEAD = 'lead',
  ACTIVE = 'active',
  /** Клиент приостановил работу — неизвестно, продолжит ли: деньги и
   *  напоминания заморожены, раз в 2 недели ревизия «спросить клиента». */
  PAUSED = 'paused',
  DONE = 'done',
  ARCHIVED = 'archived',
}

export class CreateProjectDto {
  @ApiProperty() @IsString() @MaxLength(200)
  name: string;

  @ApiPropertyOptional({ enum: FinanceProjectDirection }) @IsOptional() @IsEnum(FinanceProjectDirection)
  direction?: FinanceProjectDirection;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  tariff?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  note?: string;

  /** Ревью 18.12.2026: несуществующий день («2026-02-30») — отказ 400, а не
   *  ошибка базы 500. */
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }, { message: 'Не понял дату контракта' })
  contractDate?: string;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  archived?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  multiMonth?: boolean;

  @ApiPropertyOptional({ enum: FinanceProjectStatus }) @IsOptional() @IsEnum(FinanceProjectStatus)
  status?: FinanceProjectStatus;

  /** SMM/обслуживание: ориентировочный срок сотрудничества в месяцах (1..60).
   *  null — «бессрочно». */
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(60)
  retentionMonths?: number | null;

  /** SMM, «Ждём первую оплату» (решение владельца 18.12.2026): когда ждём
   *  деньги за первый цикл. null — очистить (срок по дате контракта).
   *  Ревью 18.12.2026: только дата ГГГГ-ММ-ДД — с временем отказ (обрезка
   *  времени сдвинула бы день относительно Душанбе), «2026-12», «20261220» и
   *  неделя — тоже отказ, а не молча пусто. "" — null. */
  @ApiPropertyOptional({ nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsISO8601({ strict: true }, { message: FIRST_PERIOD_ERRORS.badDueDate })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: FIRST_PERIOD_ERRORS.badDueDate })
  firstDueDate?: string | null;

  /** SMM, сумма за первый неполный месяц (18.12.2026). null или 0 — полный
   *  тариф. Строка из формы — числом, "" — null (ревью 18.12.2026). */
  @ApiPropertyOptional({ nullable: true })
  @Transform(({ value }) => toNumberOrNull(value))
  @IsOptional() @IsNumber({}, { message: 'Сумма за первый месяц — числом' }) @Min(0)
  firstPeriodAmount?: number | null;

  /** SMM, «дальше ждём оплату N-го числа каждого месяца» (18.12.2026), 1..31.
   *  null — как раньше: от даты прошлой оплаты. Только целое число (строка
   *  цифр из формы — числом); 1.5, 0, 32 — отказ. */
  @ApiPropertyOptional({ nullable: true })
  @Transform(({ value }) => toNumberOrNull(value))
  @IsOptional() @IsInt({ message: 'День оплаты — целое число от 1 до 31' }) @Min(1) @Max(31)
  payDay?: number | null;
}

/** Число из тела запроса (ревью 18.12.2026): "" и null — null, строка с
 *  числом — число, остальное — как есть (его отклонит проверка). */
function toNumberOrNull(value: unknown): unknown {
  if (value === '' || value === null) return null;
  if (typeof value === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(value)) return Number(value);
  return value;
}
