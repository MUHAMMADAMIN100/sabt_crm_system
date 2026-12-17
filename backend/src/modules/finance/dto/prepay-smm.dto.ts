import { IsISO8601, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Оплата SMM вперёд на несколько месяцев со скидкой (17.12.2026). */
export class PrepaySmmDto {
  @ApiProperty() @IsUUID()
  projectId: string;

  /** Первый оплаченный месяц (цикл), 'YYYY-MM'. */
  @ApiProperty({ example: '2026-12' }) @IsString() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  startYm: string;

  /** Сколько месяцев оплачено: 2–12. */
  @ApiProperty({ example: 3 }) @Type(() => Number) @IsInt() @Min(2) @Max(12)
  months: number;

  /** Сколько пришло денег (уже со скидкой). */
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0)
  amount: number;

  @ApiProperty() @IsUUID()
  accountId: string;

  @ApiPropertyOptional() @IsOptional() @IsISO8601()
  date?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  comment?: string;
}
