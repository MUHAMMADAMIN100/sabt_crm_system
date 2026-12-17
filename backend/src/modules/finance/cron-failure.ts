import { Logger } from '@nestjs/common';
import { CrmFeedbackService } from '../crm-feedback/crm-feedback.service';

/**
 * Сбой крона финансов — в журнал ошибок CRM (QA 17.12.2026).
 *
 * Ночной автоснимок (02:00), утренние напоминания (09:00) и автоштраф за
 * опоздание при сбое писали только logger.warn, а логи сервера владелец не
 * видит. Теперь сбой попадает в «Ошибки» CRM, а новая ошибка — основателю в
 * Telegram (лимит и повторы считает сам CrmFeedbackService). Запись в журнал
 * никогда не бросает: крон не должен падать из-за отчёта о падении.
 */
export async function reportFinanceCronFailure(
  logger: Logger,
  crmErrors: CrmFeedbackService | null | undefined,
  job: string,
  what: string,
  error: unknown,
): Promise<void> {
  const err = error as { message?: unknown; stack?: unknown; name?: unknown } | null | undefined;
  const text = String((err && err.message) || error || 'без текста').slice(0, 300);
  logger.error(`Финансы: ${what} — ${text}`);
  if (!crmErrors) return;
  try {
    await crmErrors.record({
      source: 'server',
      kind: 'CronError',
      message: `Финансы: ${what} — ${text}`,
      stack: typeof err?.stack === 'string' ? err.stack : null,
      path: `cron:finance/${job}`,
      method: 'CRON',
      status: null,
    });
  } catch (e: any) {
    logger.warn(`crm error log for ${job} failed: ${String(e?.message || e).slice(0, 160)}`);
  }
}
