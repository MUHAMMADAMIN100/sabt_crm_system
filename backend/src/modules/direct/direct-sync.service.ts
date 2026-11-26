import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DirectService } from './direct.service';
import { InstagramApi, type InstagramAccount } from './instagram.api';
import { syncedEvent } from './instagram-sync';
import type { DirectEvent } from './instagram-events';

/** Старше — не тянем: старую переписку не переносим (решение 04.11), ответить можно только 24 часа. */
export const SYNC_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Переписок за один проход — остальные в следующий (пределы запросов Meta). */
export const SYNC_MAX_CONVERSATIONS = 10;
/** Сообщений с подробностями на переписку за проход (Instagram отдаёт 20 последних). */
const SYNC_MAX_MESSAGES = 20;

/**
 * Подтягивание переписок (26.11.2026): раз в 2 минуты CRM спрашивает у
 * Instagram список переписок и забирает сообщения, о которых Meta не прислала
 * уведомление, — чаты в «Запросах» и пропущенные вебхуки. Дальше — тот же путь,
 * что у уведомлений: чат, ИИ-ассистент, уведомления менеджерам.
 */
@Injectable()
export class DirectSync {
  private readonly logger = new Logger(DirectSync.name);
  /** Переписка Instagram → время обновления, которое уже разобрали. */
  private readonly seen = new Map<string, number>();
  private running = false;

  constructor(
    private readonly instagram: InstagramApi,
    private readonly direct: DirectService,
  ) {}

  @Cron('*/2 * * * *')
  async tick(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || this.running) return;
    this.running = true;
    try {
      await this.run();
    } finally {
      this.running = false;
    }
  }

  async run(): Promise<void> {
    for (const account of await this.instagram.accounts()) {
      if (account.invalid || !account.accountId) continue;
      await this.syncAccount(account).catch(e => this.logger.warn(`Подтягивание переписок @${account.username ?? account.accountId}: ${e?.message || e}`));
    }
  }

  async syncAccount(account: InstagramAccount): Promise<void> {
    const since = Date.now() - SYNC_WINDOW_MS;
    const changed = (await this.instagram.conversations(account))
      .filter(c => c.updatedAt.getTime() > since && this.seen.get(c.id) !== c.updatedAt.getTime())
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, SYNC_MAX_CONVERSATIONS);
    let pulled = 0;
    for (const conversation of changed) {
      try {
        const refs = (await this.instagram.conversationMessages(account, conversation.id)).filter(m => m.createdAt.getTime() > since);
        const missing = await this.direct.unknownMessageIds(refs.map(m => m.id));
        const events: DirectEvent[] = [];
        for (const mid of missing.slice(0, SYNC_MAX_MESSAGES)) {
          const event = syncedEvent(account.accountId!, await this.instagram.message(account, mid));
          if (event) events.push(event);
        }
        events.sort((a, b) => (a.kind === 'message' && b.kind === 'message' ? a.sentAt.getTime() - b.sentAt.getTime() : 0));
        if (events.length) pulled += (await this.direct.applySynced(events)) ?? 0;
        this.seen.set(conversation.id, conversation.updatedAt.getTime());
      } catch (e: any) {
        this.logger.warn(`Переписка ${conversation.id} не подтянута: ${e?.message || e}`);
      }
    }
    if (pulled) this.logger.log(`Подтянуто сообщений без уведомления Meta: ${pulled} (@${account.username ?? account.accountId})`);
  }
}
