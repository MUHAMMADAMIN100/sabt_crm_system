import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/** Этап проекта разработки (03.12.2026): название и сумма доработки. */
export class CreateProjectStageDto {
  @ApiProperty({ example: 'Интеграция с 1С' }) @IsString() @MinLength(1) @MaxLength(120)
  name: string;

  @ApiProperty({ example: 25000 }) @Type(() => Number) @IsNumber() @Min(0.01) @Max(1_000_000_000)
  amount: number;
}

export class UpdateProjectStageDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) @Max(1_000_000_000)
  amount?: number;
}
