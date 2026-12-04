import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GatewayModule } from '../gateway/gateway.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CeoGuard } from './ceo-access';
import { CeoController } from './ceo.controller';
import { CeoSetting, CeoWeek, CeoWeekPriority } from './ceo.entity';
import { CeoScheduler } from './ceo.scheduler';
import { CeoService } from './ceo.service';

/**
 * «Кабинет CEO» (28.11.2026, docs/CEO_SPEC.md): личный кабинет основателя —
 * неделя (план и чек-ин), индексы руководителя и развития, динамика,
 * настройки и напоминания. Задачи, встречи, смены и КР «Компаса» читает
 * напрямую из базы (только чтение); задачи для приоритетов и 1:1 фронт
 * создаёт через обычный API задач. TelegramService — из глобального
 * TelegramModule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([CeoSetting, CeoWeek, CeoWeekPriority]),
    NotificationsModule,
    GatewayModule,
  ],
  controllers: [CeoController],
  providers: [CeoService, CeoScheduler, CeoGuard],
  // «Игра» (04.12.2026, docs/GAME_SPEC.md §2): городок основателя читает
  // неделю CEO через CeoService.week — формулы индексов не дублируем.
  exports: [CeoService],
})
export class CeoModule {}
