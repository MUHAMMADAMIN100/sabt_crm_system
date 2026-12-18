import { Module } from '@nestjs/common';
import { CeoGuard } from '../ceo/ceo-access';
import { FinanceModule } from '../finance/finance.module';
import { SmmControlModule } from '../smm-control/smm-control.module';
import { TasksModule } from '../tasks/tasks.module';
import { SchemesController } from './schemes.controller';
import { SchemesService } from './schemes.service';

/**
 * «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md): доска основателя с
 * живыми цифрами разделов CRM и задачами из схем. Таблицы — миграция
 * 1852000000000-Schemes (дублируется в onModuleInit). Модули ниже раздел
 * только читает (деньги, «получено» менеджеров) и создаёт обычные задачи —
 * сам он никем не импортируется, кольца нет.
 */
@Module({
  imports: [FinanceModule, TasksModule, SmmControlModule],
  controllers: [SchemesController],
  providers: [SchemesService, CeoGuard],
})
export class SchemesModule {}
