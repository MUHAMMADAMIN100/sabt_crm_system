import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePerm } from '../../auth/guards/permissions.guard';
import { DirectAiService } from './direct-ai.service';

/** Включить/выключить ИИ для аккаунта и/или поправить текст «О компании». */
export class DirectAiSettingsDto {
  @IsOptional() @Matches(/^\d{1,32}$/)
  accountId?: string;

  @IsOptional() @IsBoolean()
  enabled?: boolean;

  @IsOptional() @IsString() @MaxLength(4000)
  about?: string;
}

export class DirectAiLogQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;

  /** Метка против кэша — фронт шлёт её в каждом GET. */
  @IsOptional() @IsString()
  _t?: string;
}

/**
 * ИИ-ассистент «Директа» (23.11.2026). Доступ к «Директу» — clients.view;
 * настройки и журнал — основатель и админ (проверяет сервис), «Остановить
 * ИИ» — тот, кто вправе писать в чат.
 */
@ApiTags('Direct')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('direct')
export class DirectAiController {
  constructor(private readonly ai: DirectAiService) {}

  @Get('ai/settings')
  @RequirePerm('clients.view')
  settings(@Request() req) {
    return this.ai.getSettings(req.user);
  }

  @Put('ai/settings')
  @RequirePerm('clients.view')
  save(@Request() req, @Body() body: DirectAiSettingsDto) {
    return this.ai.saveSettings(req.user, body);
  }

  @Get('ai/handovers')
  @RequirePerm('clients.view')
  handovers(@Request() req, @Query() query: DirectAiLogQueryDto) {
    return this.ai.handoversLog(req.user, query.limit ?? 30);
  }

  @Post('conversations/:id/ai/stop')
  @RequirePerm('clients.view')
  stop(@Request() req, @Param('id', ParseUUIDPipe) id: string) {
    return this.ai.stopManual(req.user, id);
  }
}
