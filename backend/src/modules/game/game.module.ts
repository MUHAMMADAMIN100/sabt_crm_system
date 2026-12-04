import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GatewayModule } from '../gateway/gateway.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { TasksModule } from '../tasks/tasks.module';
import { WorkShiftsModule } from '../work-shifts/work-shifts.module';
import { FinanceModule } from '../finance/finance.module';
import { KpiModule } from '../kpi/kpi.module';
import { CeoModule } from '../ceo/ceo.module';
import { ClientsModule } from '../clients/clients.module';
import { GameFounderGuard, GameMemberGuard } from './game-access';
import { GameController } from './game.controller';
import { GameDataService } from './game-data.service';
import { AiUsage, GameEvent, GameFactRequest, GameSetting, GameTaskLink, GameUserState } from './game.entity';
import { GameService } from './game.service';
import { GameStoreService } from './game-store.service';

/**
 * «Игра» — городок-стратегия поверх CRM (04.12.2026, docs/GAME_SPEC.md).
 * Читает соседние модули только через их сервисы (смены, финансы, KPI,
 * кабинет CEO, продажи — см. шапку game-data.service.ts), задачи для
 * «закрепить» создаёт обычным TasksService.create. TelegramService — из
 * глобального TelegramModule. Схему создаёт миграция 1844 и дублирует
 * GameService.onModuleInit.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([GameSetting, GameTaskLink, GameUserState, GameEvent, AiUsage, GameFactRequest]),
    GatewayModule,
    NotificationsModule,
    TasksModule,
    WorkShiftsModule,
    FinanceModule,
    KpiModule,
    CeoModule,
    ClientsModule,
  ],
  controllers: [GameController],
  providers: [GameService, GameDataService, GameStoreService, GameFounderGuard, GameMemberGuard],
  exports: [GameService],
})
export class GameModule {}
