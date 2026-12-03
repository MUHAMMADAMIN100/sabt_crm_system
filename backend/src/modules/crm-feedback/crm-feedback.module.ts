import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { NotificationsModule } from '../notifications/notifications.module';
import { CrmOwnerGuard } from './crm-feedback.access';
import { CrmErrorsController, CrmFeedbackController } from './crm-feedback.controller';
import { CrmErrorsInterceptor } from './crm-errors.interceptor';
import { CrmFeedbackService } from './crm-feedback.service';

/**
 * Журнал ошибок CRM и отзывы сотрудников (решение владельца 03.12.2026):
 * ошибки сайта и сервера с сообщением основателю в Telegram, кнопка
 * «Сообщить о проблеме» на каждой странице. Таблицы — миграция
 * 1842000000000-CrmFeedback (дублируется в onModuleInit). TelegramService —
 * из глобального TelegramModule.
 */
@Module({
  imports: [NotificationsModule],
  controllers: [CrmErrorsController, CrmFeedbackController],
  providers: [
    CrmFeedbackService,
    CrmOwnerGuard,
    { provide: APP_INTERCEPTOR, useClass: CrmErrorsInterceptor },
  ],
  exports: [CrmFeedbackService],
})
export class CrmFeedbackModule {}
