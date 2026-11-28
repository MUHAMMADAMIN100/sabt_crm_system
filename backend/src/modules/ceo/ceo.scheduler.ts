import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { escapeHtml } from '../../common/html-escape';
import { weekStart } from '../goals/goals.logic';
import { NotificationType } from '../notifications/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { TelegramService } from '../telegram/telegram.service';
import { dueReminders, dushanbeClock } from './ceo.logic';
import { CeoService } from './ceo.service';
import type { CeoReminderKey } from './ceo.types';

const TZ = 'Asia/Dushanbe';
/** Окно дедупликации: ключ содержит неделю, а неделя — 7 дней. */
const DEDUP_HOURS = 8 * 24;

const TEXTS: Record<CeoReminderKey, { type: NotificationType; title: string; message: string; link: string; button: string }> = {
  plan: {
    type: NotificationType.CEO_PLAN,
    title: 'Спланируйте неделю',
    message: '3 главных приоритета, часы на стратегию и встречи 1:1 — 5 минут.',
    link: '/ceo?tab=week',
    button: 'Составить план',
  },
  checkin: {
    type: NotificationType.CEO_CHECKIN,
    title: 'Чек-ин недели — 10 минут',
    message: 'Большая часть цифр уже подставлена из CRM: проверьте их и запишите выводы недели.',
    link: '/ceo?checkin=1',
    button: 'Заполнить чек-ин',
  },
  repeat: {
    type: NotificationType.CEO_CHECKIN,
    title: 'Чек-ин недели ещё не отправлен',
    message: 'Осталось 10 минут: цифры из CRM уже на месте.',
    link: '/ceo?checkin=1',
    button: 'Заполнить чек-ин',
  },
};

/**
 * Напоминания «Кабинета CEO» (28.11.2026, docs/CEO_SPEC.md §7), этап 1:
 * план недели (пн 09:00), чек-ин (пт 17:00) и повтор (сб 12:00) — дни и
 * время основатель меняет в настройках, поэтому проверяем раз в час.
 * Только если условие ещё в силе: плана нет / чек-ин не отправлен. Ровно
 * один раз за слот — ключ дедупликации с неделей.
 */
@Injectable()
export class CeoScheduler {
  private readonly logger = new Logger(CeoScheduler.name);

  constructor(
    private ceo: CeoService,
    private notifications: NotificationsService,
    private telegram: TelegramService,
  ) {}

  @Cron('0 * * * *', { timeZone: TZ })
  async hourly() {
    try {
      const n = await this.run();
      if (n) this.logger.log(`ceo reminders: ${n}`);
    } catch (e: any) {
      this.logger.warn(`ceo reminders failed: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  async run(now: Date = new Date()): Promise<number> {
    const clock = dushanbeClock(now);
    const week = weekStart(clock.date);
    let sent = 0;
    for (const userId of await this.ceo.ceoIds()) {
      try {
        const reminders = await this.ceo.remindersOf(userId);
        const due = dueReminders(reminders, clock.dow, clock.minutes);
        if (!due.length) continue;
        const state = await this.ceo.weekState(userId, week);
        for (const key of due) {
          if (key === 'plan' ? state.hasPlan : state.submitted) continue;
          sent += await this.notify(userId, key, `ceo-${key}:${week}`, reminders.telegram);
        }
      } catch (e: any) {
        this.logger.warn(`ceo reminder failed for ${userId}: ${String(e?.message || e).slice(0, 160)}`);
      }
    }
    return sent;
  }

  /** Колокольчик и Telegram. Telegram — только если уведомление создано. */
  private async notify(userId: string, key: CeoReminderKey, alertKey: string, telegram: boolean): Promise<number> {
    const t = TEXTS[key];
    const created = await this.notifications.createIfNotRecent({
      userId, type: t.type, title: t.title, message: t.message, link: t.link, data: { alertKey },
    }, DEDUP_HOURS);
    if (!created) return 0;
    if (telegram) {
      const url = `${this.telegram.appUrl}${t.link}`;
      this.telegram.sendToUser(
        userId,
        `🗓 <b>${escapeHtml(t.title)}</b>\n${escapeHtml(t.message)}\n\n👉 <a href="${escapeHtml(url)}">${escapeHtml(t.button)}</a>`,
      ).catch(() => {});
    }
    return 1;
  }
}
