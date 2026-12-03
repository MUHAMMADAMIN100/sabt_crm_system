import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CRM_FEEDBACK_DDL } from '../../database/migrations/1842000000000-CrmFeedback';
import { TelegramService } from '../telegram/telegram.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification.entity';
import {
  clampText, errorFingerprint, errorTelegramText, FEEDBACK_KINDS, FEEDBACK_STATUSES, feedbackUpdateText, isClientNoise,
  sanitizeFeedbackContext, shouldNotify, underHourlyCap, validFeedbackImage,
} from './crm-feedback.logic';

export interface CrmUser { id?: string | null; name?: string | null; role?: string | null; impersonatorId?: string | null }

export interface ErrorInput {
  source: 'server' | 'client';
  kind?: string | null;
  message: string;
  stack?: string | null;
  path?: string | null;
  method?: string | null;
  status?: number | null;
  userAgent?: string | null;
  appVersion?: string | null;
  meta?: Record<string, any> | null;
}

/** Не чаще стольких записей об ошибках от одного человека в минуту —
 *  зациклившаяся страница не забьёт журнал. */
const CLIENT_REPORTS_PER_MINUTE = 20;
/** Отзывов от одного человека за 10 минут. */
const FEEDBACK_PER_10_MIN = 10;

/**
 * Журнал ошибок CRM и отзывы сотрудников (решение владельца 03.12.2026).
 * Ошибки: сервер (5xx из перехватчика) и сайт (window.onerror и т. п.),
 * одна строка на отпечаток, новая — основателю в Telegram. Отзывы: кнопка
 * «Сообщить о проблеме» на каждой странице, с контекстом, где был человек.
 * Видит всё только основатель (CrmOwnerGuard); сотрудник — свои отзывы.
 */
@Injectable()
export class CrmFeedbackService implements OnModuleInit {
  private readonly logger = new Logger(CrmFeedbackService.name);
  private readonly sentAt: number[] = [];
  /** Новые ошибки, о которых не сообщили из-за лимита 10 в час. */
  private suppressed = 0;
  private readonly perUser = new Map<string, number[]>();

  constructor(
    private ds: DataSource,
    @Optional() private telegram?: TelegramService,
    @Optional() private notifications?: NotificationsService,
  ) {}

  async onModuleInit() {
    try {
      for (const sql of CRM_FEEDBACK_DDL) await this.ds.query(sql);
    } catch (e: any) {
      this.logger.warn(`crm feedback schema: ${String(e?.message || e).slice(0, 200)}`);
    }
  }

  /** Скользящее окно «не больше N за период» на человека (в памяти). */
  private allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    const list = (this.perUser.get(key) || []).filter(t => t > now - windowMs);
    if (list.length >= limit) { this.perUser.set(key, list); return false; }
    list.push(now);
    this.perUser.set(key, list);
    return true;
  }

  private userLabel(user?: CrmUser | null): string | null {
    if (!user?.id) return null;
    const name = clampText(user.name, 180) || 'Сотрудник';
    return user.impersonatorId ? `${name} (через «Войти как»)` : name;
  }

  // ─── Журнал ошибок ──────────────────────────────────────────────

  /** Ошибка с сайта: шум (обрыв связи, расширения) не пишем. */
  async reportClientError(input: Omit<ErrorInput, 'source'>, user?: CrmUser | null) {
    const message = clampText(input.message, 1000);
    if (!message || isClientNoise(message, input.stack)) return { ok: true, skipped: true };
    if (!this.allow(`err:${user?.id || 'anon'}`, CLIENT_REPORTS_PER_MINUTE, 60_000)) return { ok: true, skipped: true };
    await this.record({ ...input, source: 'client', message }, user);
    return { ok: true };
  }

  /** Записать ошибку (повтор — счётчик) и, если она новая или вернулась после
   *  «Решено», сообщить основателю. Сам журнал не должен ронять запрос. */
  async record(input: ErrorInput, user?: CrmUser | null): Promise<void> {
    // «Войти как» не оставляет следов (решение владельца 13.11.2026) — и в
    // журнале ошибок тоже.
    if (user?.impersonatorId) return;
    try {
      const message = clampText(input.message, 1000) || 'Без текста';
      const fp = errorFingerprint(input.source, message, input.path, input.method);
      const rows: any[] = await this.ds.query(
        `WITH prev AS (SELECT "resolvedAt" FROM crm_error_logs WHERE fingerprint = $1)
         INSERT INTO crm_error_logs
           (fingerprint, source, kind, message, stack, path, method, status, "userId", "userName", "userAgent", "appVersion", meta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (fingerprint) DO UPDATE SET
           count = crm_error_logs.count + 1,
           "lastAt" = now(),
           "resolvedAt" = NULL,
           "userId" = EXCLUDED."userId",
           "userName" = EXCLUDED."userName",
           "userAgent" = COALESCE(EXCLUDED."userAgent", crm_error_logs."userAgent"),
           "appVersion" = COALESCE(EXCLUDED."appVersion", crm_error_logs."appVersion"),
           stack = COALESCE(EXCLUDED.stack, crm_error_logs.stack),
           meta = EXCLUDED.meta
         RETURNING id, (xmax = 0) AS inserted, (SELECT "resolvedAt" FROM prev) AS "prevResolvedAt"`,
        [
          fp, input.source, clampText(input.kind, 40) || 'error', message, clampText(input.stack, 6000),
          clampText(input.path, 500), clampText(input.method, 10), input.status ?? null,
          user?.id ?? null, this.userLabel(user), clampText(input.userAgent, 300), clampText(input.appVersion, 64),
          JSON.stringify(input.meta || {}),
        ],
      );
      const row = rows?.[0];
      if (!row || !shouldNotify({ inserted: !!row.inserted, prevResolvedAt: row.prevResolvedAt })) return;
      if (!underHourlyCap(this.sentAt, Date.now())) { this.suppressed++; return; }
      this.sentAt.push(Date.now());
      const suppressed = this.suppressed;
      this.suppressed = 0;
      await this.notifyFounders(errorTelegramText({
        source: input.source, message, path: input.path, method: input.method, status: input.status,
        userName: this.userLabel(user), reappeared: !row.inserted, suppressed,
      }, this.telegram?.appUrl));
      await this.ds.query(`UPDATE crm_error_logs SET "notifiedAt" = now() WHERE id = $1`, [row.id]);
    } catch (e: any) {
      this.logger.warn(`crm error log failed: ${String(e?.message || e).slice(0, 200)}`);
    }
  }

  private async founderIds(): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.ds.query(
      `SELECT id::text AS id FROM users
        WHERE role::text = 'founder' AND "isActive" = true AND COALESCE("isBlocked", false) = false`,
    );
    return rows.map(r => r.id);
  }

  private async notifyFounders(text: string) {
    if (!this.telegram) return;
    for (const id of await this.founderIds()) await this.telegram.sendToUser(id, text);
  }

  async listErrors(status: string | undefined) {
    const where = status === 'resolved' ? `"resolvedAt" IS NOT NULL` : status === 'all' ? 'true' : `"resolvedAt" IS NULL`;
    return this.ds.query(
      `SELECT id, source, kind, message, stack, path, method, status, "userName", "userAgent", "appVersion",
              meta, count, "firstAt", "lastAt", "resolvedAt", "notifiedAt"
         FROM crm_error_logs WHERE ${where} ORDER BY "lastAt" DESC LIMIT 300`,
    );
  }

  async setErrorResolved(id: string, resolved: boolean) {
    const rows = await this.ds.query(
      `UPDATE crm_error_logs SET "resolvedAt" = ${resolved ? 'now()' : 'NULL'} WHERE id = $1 RETURNING id, "resolvedAt"`,
      [id],
    );
    const row = Array.isArray(rows?.[0]) ? rows[0][0] : rows?.[0];
    if (!row) throw new NotFoundException('Ошибка не найдена');
    return row;
  }

  // ─── Отзывы сотрудников ─────────────────────────────────────────

  async createFeedback(user: CrmUser, dto: { text: string; kind?: string; context?: any; image?: string | null }) {
    if (!user?.id) throw new BadRequestException('Нужен вход в CRM');
    const text = clampText(dto.text, 4000);
    if (!text || text.length < 3) throw new BadRequestException('Напишите, что случилось или что улучшить');
    const kind = (FEEDBACK_KINDS as readonly string[]).includes(String(dto.kind)) ? String(dto.kind) : 'idea';
    let image: string | null = null;
    if (dto.image) {
      image = validFeedbackImage(dto.image);
      if (!image) throw new BadRequestException('Скриншот не подошёл: нужна картинка до 1,5 МБ');
    }
    if (!this.allow(`fb:${user.id}`, FEEDBACK_PER_10_MIN, 600_000)) {
      throw new BadRequestException('Слишком много отзывов подряд — попробуйте через несколько минут');
    }
    const rows: any[] = await this.ds.query(
      `INSERT INTO crm_feedback ("userId", "userName", "userRole", kind, text, context, image)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, kind, text, status, "createdAt"`,
      [user.id, clampText(user.name, 200), clampText(user.role, 40), kind, text,
        JSON.stringify(sanitizeFeedbackContext(dto.context)), image],
    );
    return rows[0];
  }

  /** Свои отзывы — сотрудник видит, что с ними стало. */
  async myFeedback(user: CrmUser) {
    if (!user?.id) return [];
    return this.ds.query(
      `SELECT id, kind, text, status, "ownerNote", "createdAt", "updatedAt", "resolvedAt"
         FROM crm_feedback WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 30`,
      [user.id],
    );
  }

  async listFeedback(status: string | undefined) {
    const valid = (FEEDBACK_STATUSES as readonly string[]).includes(String(status));
    return this.ds.query(
      `SELECT id, "userId", "userName", "userRole", kind, text, status, "ownerNote", context,
              (image IS NOT NULL) AS "hasImage", "createdAt", "updatedAt", "resolvedAt"
         FROM crm_feedback ${valid ? 'WHERE status = $1' : ''}
        ORDER BY "createdAt" DESC LIMIT 500`,
      valid ? [status] : [],
    );
  }

  async feedbackImage(id: string) {
    const rows: any[] = await this.ds.query(`SELECT image FROM crm_feedback WHERE id = $1`, [id]);
    if (!rows[0]?.image) throw new NotFoundException('Скриншота нет');
    return { image: rows[0].image };
  }

  /** Владелец сменил статус или ответил — автор узнаёт сам (03.12.2026):
   *  колокольчик в CRM и Telegram. Себе (отзыв самого владельца) не шлём. */
  async updateFeedback(id: string, dto: { status?: string; ownerNote?: string | null }, actor?: CrmUser | null) {
    const sets: string[] = [`"updatedAt" = now()`];
    const params: any[] = [id];
    if (dto.status !== undefined) {
      if (!(FEEDBACK_STATUSES as readonly string[]).includes(dto.status)) throw new BadRequestException('Неизвестный статус');
      params.push(dto.status);
      sets.push(`status = $${params.length}`);
      sets.push(`"resolvedAt" = ${['done', 'rejected'].includes(dto.status) ? 'now()' : 'NULL'}`);
    }
    if (dto.ownerNote !== undefined) {
      params.push(clampText(dto.ownerNote, 2000));
      sets.push(`"ownerNote" = $${params.length}`);
    }
    const rows = await this.ds.query(
      `WITH prev AS (SELECT status, "ownerNote" FROM crm_feedback WHERE id = $1)
       UPDATE crm_feedback SET ${sets.join(', ')} WHERE id = $1
       RETURNING id, status, "ownerNote", "updatedAt", "resolvedAt", "userId", text,
                 (SELECT status FROM prev) AS "prevStatus", (SELECT "ownerNote" FROM prev) AS "prevNote"`,
      params,
    );
    const row = Array.isArray(rows?.[0]) ? rows[0][0] : rows?.[0];
    if (!row) throw new NotFoundException('Отзыв не найден');
    const statusChanged = row.status !== row.prevStatus;
    const noteChanged = !!row.ownerNote && row.ownerNote !== row.prevNote;
    if ((statusChanged || noteChanged) && row.userId && row.userId !== actor?.id) {
      await this.notifyAuthor(row.userId, feedbackUpdateText({
        status: row.status, text: row.text, ownerNote: row.ownerNote, statusChanged, noteChanged,
      }, this.telegram?.appUrl));
    }
    const { userId: _u, text: _t, prevStatus: _p, prevNote: _n, ...out } = row;
    return out;
  }

  private async notifyAuthor(userId: string, m: { title: string; message: string; telegram: string }) {
    try {
      await this.notifications?.create({
        userId, type: NotificationType.STATUS_CHANGE, title: m.title, message: m.message,
        link: '/?feedback=mine', data: { kind: 'crm_feedback' },
      });
    } catch (e: any) {
      this.logger.warn(`feedback bell failed: ${String(e?.message || e).slice(0, 160)}`);
    }
    await this.telegram?.sendToUser(userId, m.telegram);
  }

  /** Счётчики для кнопки основателя: новые отзывы и открытые ошибки. */
  async counts() {
    const [f, e] = await Promise.all([
      this.ds.query(`SELECT count(*)::int AS n FROM crm_feedback WHERE status = 'new'`),
      this.ds.query(`SELECT count(*)::int AS n FROM crm_error_logs WHERE "resolvedAt" IS NULL`),
    ]);
    return { feedbackNew: Number(f?.[0]?.n) || 0, errorsOpen: Number(e?.[0]?.n) || 0 };
  }
}
