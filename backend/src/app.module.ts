import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HealthController } from './health.controller';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CacheModule } from '@nestjs/cache-manager';
import { join } from 'path';

import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { CommentsModule } from './modules/comments/comments.module';
import { TimeTrackerModule } from './modules/time-tracker/time-tracker.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ReportsModule } from './modules/reports/reports.module';
import { FilesModule } from './modules/files/files.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { CalendarModule } from './modules/calendar/calendar.module';
import { GatewayModule } from './modules/gateway/gateway.module';
import { StoriesModule } from './modules/stories/stories.module';
import { MailModule } from './modules/mail/mail.module';
import { ActivityLogModule } from './modules/activity-log/activity-log.module';
import { TelegramModule } from './modules/telegram/telegram.module';
import { MetaWebhookModule } from './modules/meta-webhook/meta-webhook.module';
import { DirectModule } from './modules/direct/direct.module';
import { VoiceAssistantModule } from './modules/voice-assistant/voice-assistant.module';
import { TaskResultsModule } from './modules/task-results/task-results.module';
import { TaskChecklistsModule } from './modules/task-checklists/task-checklists.module';
import { AiAssistantModule } from './modules/ai-assistant/ai-assistant.module';
import { ClientsModule } from './modules/clients/clients.module';
import { SalesModule } from './modules/sales/sales.module';
import { SamadClientsModule } from './modules/clients/samad-clients.module';
import { ProjectAdsModule } from './modules/project-ads/project-ads.module';
import { ProjectAnnouncementsModule } from './modules/project-announcements/project-announcements.module';
import { SmmTariffsModule } from './modules/smm-tariffs/smm-tariffs.module';
import { ContentPlanModule } from './modules/content-plan/content-plan.module';
import { ProductionDigestModule } from './modules/production-digest/production-digest.module';
import { ProducerModule } from './modules/producer/producer.module';
import { WorkShiftsModule } from './modules/work-shifts/work-shifts.module';
import { RiskAnalyticsModule } from './modules/risk-analytics/risk-analytics.module';
import { FinanceModule } from './modules/finance/finance.module';
import { OrganizerDirectoryModule } from './modules/organizer-directory/organizer-directory.module';
import { TeamsModule } from './modules/teams/teams.module';
import { KpiModule } from './modules/kpi/kpi.module';
import { NotesModule } from './modules/notes/notes.module';
import { DevTrackerModule } from './modules/dev-tracker/dev-tracker.module';
import { SmmControlModule } from './modules/smm-control/smm-control.module';
import { TransportModule } from './modules/transport/transport.module';
import { ProfileStatsModule } from './modules/profile-stats/profile-stats.module';
import { GoalsModule } from './modules/goals/goals.module';
import { CastingModule } from './modules/casting/casting.module';
import { CeoModule } from './modules/ceo/ceo.module';
import { CrmFeedbackModule } from './modules/crm-feedback/crm-feedback.module';
import { SchemesModule } from './modules/schemes/schemes.module';
import { GameModule } from './modules/game/game.module';
import { DbIndexesService } from './common/db-indexes.service';

@Module({
  controllers: [HealthController],
  providers: [
    DbIndexesService,
    // Без APP_GUARD конфигурация ThrottlerModule и endpoint-декораторы
    // @Throttle остаются неактивными.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // LoggerModule удалён (15.11.2026): его логгер никто не внедрял, а он
    // открывал второй DailyRotateFile на те же logs/*.log, что и логгер
    // из main.ts, — два писателя ротировали одни файлы.
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.get('DATABASE_URL'),
        entities: [join(__dirname, '**', '*.entity.{ts,js}')],
        migrations: [join(__dirname, 'database/migrations/*.{ts,js}')],
        synchronize: process.env.NODE_ENV !== 'production',
        migrationsRun: process.env.NODE_ENV === 'production',
        // 'each' — каждая миграция выполняется в собственной транзакции,
        // а миграции с `transaction = false` (например ALTER TYPE ADD VALUE
        // в Postgres) могут пропустить transaction-wrapper. По умолчанию
        // TypeORM ставит 'all' (одна транзакция на все миграции), что
        // запрещает per-migration override и ломает наш security wave.
        migrationsTransactionMode: 'each',
        logging: false,
        ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
        // 12 соединений (08.11.2026, было 5): страница финансов шлёт 5–8
        // запросов, каждый — несколько чтений; при пяти они стояли в очереди.
        poolSize: 12,
        connectTimeoutMS: 10000,
        extra: {
          max: 12,
          min: 1,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 10000,
        },
      }),
      inject: [ConfigService],
    }),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    // Dashboard делает несколько параллельных API-запросов. 300/min защищает
    // от простого flood, не ограничивая нормальную работу одного пользователя.
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 300 }]),
    CacheModule.register({ isGlobal: true, ttl: 300000 }),
    AuthModule,
    UsersModule,
    EmployeesModule,
    ProjectsModule,
    TasksModule,
    CommentsModule,
    TimeTrackerModule,
    NotificationsModule,
    ReportsModule,
    FilesModule,
    AnalyticsModule,
    CalendarModule,
    GatewayModule,
    StoriesModule,
    MailModule,
    ActivityLogModule,
    TelegramModule,
    MetaWebhookModule,
    DirectModule,
    VoiceAssistantModule,
    TaskResultsModule,
    TaskChecklistsModule,
    AiAssistantModule,
    ClientsModule,
    SalesModule,
    // «База Samad» (19.12.2026): /api/samad-clients — клиенты-застройщики проекта Samad.
    SamadClientsModule,
    ProjectAdsModule,
    ProjectAnnouncementsModule,
    SmmTariffsModule,
    ContentPlanModule,
    ProductionDigestModule,
    ProducerModule,
    WorkShiftsModule,
    RiskAnalyticsModule,
    FinanceModule,
    TeamsModule,
    KpiModule,
    NotesModule,
    OrganizerDirectoryModule,
    DevTrackerModule,
    SmmControlModule,
    TransportModule,
    ProfileStatsModule,
    GoalsModule,
    CastingModule,
    CeoModule,
    // «Игра» — городок-стратегия поверх CRM (04.12.2026, docs/GAME_SPEC.md).
    GameModule,
    // Журнал ошибок CRM и отзывы сотрудников (03.12.2026).
    CrmFeedbackModule,
    // «Схемы бизнеса» — доска основателя с живыми цифрами (18.12.2026, docs/SCHEMES_SPEC.md).
    SchemesModule,
  ],
})
export class AppModule {}
