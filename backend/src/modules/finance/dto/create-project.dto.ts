import { IsBoolean, IsEnum, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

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

  @ApiPropertyOptional() @IsOptional() @IsISO8601()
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
   *  деньги за первый цикл. null — очистить (срок по дате контракта). */
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsISO8601()
  firstDueDate?: string | null;

  /** SMM, сумма за первый неполный месяц (18.12.2026). null или 0 — полный
   *  тариф. */
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  firstPeriodAmount?: number | null;

  /** SMM, «дальше ждём оплату N-го числа каждого месяца» (18.12.2026), 1..31.
   *  null — как раньше: от даты прошлой оплаты. */
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31)
  payDay?: number | null;
}
