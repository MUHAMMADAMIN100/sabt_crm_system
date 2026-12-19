import { Module } from '@nestjs/common';
import { ClientsModule } from './clients.module';
import { SalesModule } from '../sales/sales.module';
import { SabtClientsController } from './sabt-clients.controller';

/**
 * «База Sabt» (19.12.2026, docs/SABT_CLIENTS_SPEC.md): маршруты /api/sabt-clients.
 * Отдельный модуль, чтобы не было кольца: контроллеру нужны и ClientsService
 * (ClientsModule), и SalesService (SalesModule импортирует ClientsModule).
 * Сам модуль никто не импортирует, кроме AppModule.
 */
@Module({
  imports: [ClientsModule, SalesModule],
  controllers: [SabtClientsController],
})
export class SabtClientsModule {}
