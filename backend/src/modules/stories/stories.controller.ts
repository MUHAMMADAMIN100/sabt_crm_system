import { Controller, Get, Post, Body, Query, UseGuards, Request, ForbiddenException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { StoriesService, storiesHiddenFor } from './stories.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard, RequirePerm } from '../auth/guards/permissions.guard';
import { Roles, RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/user.entity';
import { cachedResponse } from '../../common/response-cache';

/** Короткий кэш сторис (08.11.2026): панели и проверка просят одно и то же
 *  по многу раз. Отметка сторис шлёт stories:changed — кэш сбрасывается
 *  сразу, так что минута здесь — только верхняя граница. */
const STORIES_TTL = 60_000;
/** «Сегодня» по Душанбе — от него зависят сводки проверки (будущие дни не
 *  считаются), поэтому оно в ключе: в полночь кэш не переживёт смену дня. */
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());

/** Сводка проверки (названия SMM-проектов и кто сколько выложил) — только
 *  SMM-стороне (28.11.2026): проверяющий, руководство, SMM-команда, продюсер,
 *  менеджеры продаж СММ. Право stories.view есть у всех ролей, поэтому
 *  одного его мало. Специалистам сводка нужна ИИ-помощнику («отметь до нормы»). */
export const STORIES_CHECK_ROLES = [
  UserRole.STORIES_CHECKER, UserRole.ADMIN, UserRole.FOUNDER, UserRole.SMM_DIRECTOR,
  UserRole.SMM_SPECIALIST, UserRole.PRODUCER, UserRole.SALES_MANAGER_SMM,
];

@ApiTags('Stories')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('stories')
export class StoriesController {
  constructor(private service: StoriesService) {}

  @Get('my')
  getMy(@Request() req, @Query('from') from: string, @Query('to') to: string) {
    // Свои отметки — ключ по человеку.
    return cachedResponse(`stories:my:${req.user.id}:${from}:${to}`, STORIES_TTL,
      () => this.service.getByEmployee(req.user.id, from, to));
  }

  @Get()
  @RequirePerm('stories.view')
  getAll(@Request() req, @Query('from') from: string, @Query('to') to: string) {
    // Ролям только разработки — пустой список (28.11.2026), их экраны это переживают.
    if (storiesHiddenFor(req.user)) return [];
    // Ответ одинаков для всех, у кого есть право stories.view (проверено гардом).
    return cachedResponse(`stories:all:${from}:${to}`, STORIES_TTL, () => this.service.getAll(from, to));
  }

  /** Сводка «кто отмечал сторис, а кто нет» — страница «Проверка сторис». */
  @Get('check')
  @Roles(...STORIES_CHECK_ROLES)
  @RequirePerm('stories.view')
  check(@Request() req, @Query('from') from: string, @Query('to') to: string) {
    if (storiesHiddenFor(req.user)) throw new ForbiddenException('Недостаточно прав');
    return cachedResponse(`stories:check:${from}:${to}:${todayKey()}`, STORIES_TTL, () => this.service.check(from, to));
  }

  /** Один день проверки — карточки SMM-специалистов с их проектами. */
  @Get('check/day')
  @Roles(...STORIES_CHECK_ROLES)
  @RequirePerm('stories.view')
  checkDay(@Request() req, @Query('date') date: string) {
    if (storiesHiddenFor(req.user)) throw new ForbiddenException('Недостаточно прав');
    return cachedResponse(`stories:check-day:${date}:${todayKey()}`, STORIES_TTL, () => this.service.checkDay(date));
  }

  @Post()
  @RequirePerm('stories.manage')
  upsert(@Request() req, @Body() body: { projectId: string; date: string; storiesCount: number }) {
    return this.service.upsert(req.user.id, body.projectId, body.date, body.storiesCount, req.user);
  }
}
