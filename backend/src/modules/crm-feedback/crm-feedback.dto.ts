import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { FEEDBACK_KINDS, FEEDBACK_STATUSES } from './crm-feedback.logic';

/** Ошибка с сайта (03.12.2026). Длины режет и сервис — здесь грубый предел. */
export class ClientErrorDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(5000)
  message: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000)
  stack?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40)
  kind?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  path?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  userAgent?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64)
  appVersion?: string;

  @ApiPropertyOptional() @IsOptional() @IsObject()
  meta?: Record<string, any>;
}

export class ResolveErrorDto {
  @ApiProperty() @IsBoolean()
  resolved: boolean;
}

/** Отзыв сотрудника о CRM: текст, тип, где он был и скриншот. */
export class CreateFeedbackDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(4000)
  text: string;

  @ApiPropertyOptional({ enum: FEEDBACK_KINDS }) @IsOptional() @IsIn(FEEDBACK_KINDS as unknown as string[])
  kind?: string;

  @ApiPropertyOptional() @IsOptional() @IsObject()
  context?: Record<string, any>;

  @ApiPropertyOptional({ description: 'data:image/jpeg;base64,… до ~1,5 МБ' }) @IsOptional() @IsString() @MaxLength(2_000_000)
  image?: string;
}

export class UpdateFeedbackDto {
  @ApiPropertyOptional({ enum: FEEDBACK_STATUSES }) @IsOptional() @IsIn(FEEDBACK_STATUSES as unknown as string[])
  status?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  ownerNote?: string;
}
