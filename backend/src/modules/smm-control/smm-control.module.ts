import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SmmProjectCheck } from './smm-project-check.entity';
import { Project } from '../projects/project.entity';
import { SmmControlService } from './smm-control.service';
import { SmmControlController } from './smm-control.controller';
import { SmmPaymentsService } from './smm-payments.service';
import { SmmPaymentsController } from './smm-payments.controller';
import { SalesPlan } from './sales-plan.entity';
import { SalesPlanService } from './sales-plan.service';
import { SalesPlanController } from './sales-plan.controller';
import { SmmAdsService } from './smm-ads.service';
import { ProjectAd } from '../project-ads/project-ad.entity';

@Module({
  imports: [TypeOrmModule.forFeature([SmmProjectCheck, Project, SalesPlan, ProjectAd])],
  providers: [SmmControlService, SmmPaymentsService, SalesPlanService, SmmAdsService],
  controllers: [SmmControlController, SmmPaymentsController, SalesPlanController],
  // Сроки оплат нужны календарю менеджеров. Этот модуль никого не
  // импортирует, поэтому кольца зависимостей здесь быть не может.
  exports: [SmmPaymentsService],
})
export class SmmControlModule {}
