import { Module } from '@nestjs/common';
import { ClientsModule } from './clients.module';
import { SalesModule } from '../sales/sales.module';
import { SamadClientsController } from './samad-clients.controller';

/**
 * «База Samad» (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md): маршруты /api/samad-clients.
 * Отдельный модуль, чтобы не было кольца: контроллеру нужны и ClientsService
 * (ClientsModule), и SalesService (SalesModule импортирует ClientsModule).
 * Сам модуль никто не импортирует, кроме AppModule.
 */
@Module({
  imports: [ClientsModule, SalesModule],
  controllers: [SamadClientsController],
})
export class SamadClientsModule {}
