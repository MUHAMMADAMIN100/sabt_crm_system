import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CrmFeedbackService } from './crm-feedback.service';

/**
 * Сбои сервера — в журнал ошибок CRM (03.12.2026). Пишем только настоящие
 * поломки: 5xx и исключения не-HTTP. 4xx (нет доступа, неверные данные,
 * лимит запросов) — обычная работа, не пишем. Ошибку всегда пробрасываем
 * дальше без изменений; запись идёт фоном и запрос не задерживает.
 */
@Injectable()
export class CrmErrorsInterceptor implements NestInterceptor {
  constructor(private service: CrmFeedbackService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') return next.handle();
    return next.handle().pipe(
      catchError((err: any) => {
        const status = err instanceof HttpException ? err.getStatus() : 500;
        if (status >= 500) {
          const req = context.switchToHttp().getRequest();
          const url = String(req?.originalUrl || req?.url || '');
          if (!url.includes('/crm-errors')) {
            void this.service.record({
              source: 'server',
              kind: err?.name || 'Error',
              message: String(err?.message || err || 'Ошибка сервера'),
              stack: typeof err?.stack === 'string' ? err.stack : null,
              path: url.split('?')[0],
              method: req?.method || null,
              status,
              userAgent: req?.headers?.['user-agent'] || null,
            }, req?.user || null);
          }
        }
        return throwError(() => err);
      }),
    );
  }
}
