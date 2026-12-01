/**
 * ИИ-ассистент «Директа» (23.11.2026,
 * docs/superpowers/specs/2026-11-23-direct-ai-leads-design.md): отвечает
 * новым клиентам, берёт имя и номер, передаёт клиента менеджеру продаж
 * нужного направления, следит, чтобы менеджер связался за 30 минут.
 */
import { ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { readFile } from 'fs/promises';
import { extname } from 'path';
import { Repository } from 'typeorm';
import { DirectConversation, DirectSetting } from '../direct.entity';
import { DirectService } from '../direct.service';
import { DirectFiles } from '../direct-files';
import { InstagramApi } from '../instagram.api';
import { canReply, isTop } from '../direct-access';
import { User } from '../../users/user.entity';
import { ClientsService } from '../../clients/clients.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { NotificationType } from '../../notifications/notification.entity';
import { TelegramService } from '../../telegram/telegram.service';
import { AllChatFailed } from '../../voice-assistant/ai/chat';
import { transcribe } from '../../voice-assistant/ai/speech';
import { AiDirection, AiHandoverReason, DirectAiHandover, DirectAiSession } from './direct-ai.entity';
import { AgentTurn, runAgent } from './direct-ai.agent';
import { AI_LABEL, DEFAULT_ABOUT } from './direct-ai.prompt';
import { ASSIST_QUIET_MS, chooseReturning, mayAssist, mayEngage, STAFF_QUIET_MS } from './direct-ai.rules';
import { DirectAiDistribution } from './direct-ai.distribution';

/** Клиент дописал, пока ИИ сочинял, — ответ пишется заново, но не больше
 *  стольких раз подряд: иначе тому, кто пишет без остановки, ИИ не ответит. */
export const MAX_REWRITES = 2;
/** Ход идёт дольше — больше не переписываем: уходит готовый ответ (ревью 24.11.2026). */
const REWRITE_BUDGET_MS = 10_000;
/** Ответ не уходит раньше «печатает…», но и не ждёт его дольше. */
const PRESENCE_WAIT_MS = 3000;
/** Передача клиента ждёт его профиль (@ник) не дольше. */
const PROFILE_WAIT_MS = 5000;
/** Как часто проверять, скачано ли голосовое. */
const VOICE_POLL_MS = 500;
/** Сколько сообщений переписки видит ИИ. */
const HISTORY_LIMIT = 40;
/** Файл голосового скачивается фоном — ждём его не дольше. */
const VOICE_WAIT_MS = 15_000;
const SETTINGS_KEY = 'ai';
const STATUS_KEY = 'ai_status';
/** Сигнал «ИИ не работает» основателю — не чаще раза в час. */
const FAILURE_ALERT_EVERY_MS = 60 * 60 * 1000;
const MAX_ABOUT = 4000;

const CLIENT_SPEECH_PROMPT = 'Сообщение клиента digital-агентства WebRand (Душанбе): сайт, СММ, таргет, '
  + 'логотип, брендинг, дизайн, съёмка, интернет-магазин, Instagram, сомони. Русский или таджикский язык.';

const REASON_TEXT: Record<AiHandoverReason, string> = {
  phone_received: 'клиент оставил номер',
  phone_refused: 'клиент не дал номер',
  needs_human: 'нужен менеджер',
  not_sales: 'не про продажи',
  silent: 'клиент замолчал на час',
  ai_failed: 'ИИ не смог ответить',
};

/** Менеджера нет — после этих передач ИИ продолжает отвечать клиенту (решение владельца 25.11.2026). */
const CONTINUE_REASONS = new Set<AiHandoverReason>(['phone_received', 'phone_refused', 'needs_human']);
/** После этих передач клиент ждёт ответа менеджера в Директе. */
const WAITING_REASONS = new Set<AiHandoverReason>(['phone_refused', 'needs_human', 'ai_failed']);
/** ИИ отпустил чат без человека в разговоре — объявить менеджерам. */
const ANNOUNCE_ON_STOP = new Set(['disabled', 'error', 'staff_app']);
/** Общий срок хода ИИ (расшифровка + ответ). */
export const AI_TURN_TIMEOUT_MS = 90_000;

/** Ответ ИИ не ушёл в Instagram — это не «ИИ не отвечает». */
class SendFailed extends Error {}

const STOP_TEXT: Record<string, string> = {
  staff_crm: 'сотрудник ответил клиенту',
  staff_app: 'ответили из приложения Instagram',
  manual: 'остановлен вручную',
  taken: 'чат взял менеджер',
  disabled: 'ИИ выключен для аккаунта',
  error: 'сбой при передаче клиента — ответьте клиенту сами',
};

const KIND_TEXT: Record<string, string> = {
  image: 'фото', video: 'видео', audio: 'голосовое', file: 'файл', sticker: 'стикер',
  share: 'публикация', reel: 'рилс', story: 'сторис', link: 'ссылка',
};

export interface AiSettings {
  accounts: Record<string, { enabled: boolean }>;
  about: string;
}

const esc = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const frontBase = () => String(process.env.FRONTEND_URL || 'https://crm.webrand.tj').split(',')[0].trim().replace(/\/$/, '');
const rowsOf = (res: any): any[] => (Array.isArray(res?.[0]) ? res[0] : Array.isArray(res) ? res : []);
/** Дождаться дела, но не дольше ms; ошибка дела — тоже конец ожидания. */
const within = (work: Promise<unknown>, ms: number): Promise<void> => {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<void>(resolve => { timer = setTimeout(resolve, ms); });
  return Promise.race([work.then(() => undefined, () => undefined), limit]).finally(() => clearTimeout(timer));
};

@Injectable()
export class DirectAiService implements OnModuleInit {
  private readonly logger = new Logger(DirectAiService.name);
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** «Просмотрено» + «печатает…», ушедшие клиенту: ответ ИИ их не обгоняет. */
  private readonly presence = new Map<string, Promise<void>>();
  private presenceWaitMs = PRESENCE_WAIT_MS;
  private profileWaitMs = PROFILE_WAIT_MS;
  private settingsCache: { at: number; value: AiSettings } | null = null;
  private ticking = false;
  /** Ход ИИ — подменяется в тестах. */
  private agent = runAgent;
  private turnTimeoutMs = AI_TURN_TIMEOUT_MS;
  private rewriteBudgetMs = REWRITE_BUDGET_MS;

  constructor(
    @InjectRepository(DirectAiSession) private readonly sessions: Repository<DirectAiSession>,
    @InjectRepository(DirectAiHandover) private readonly handoversRepo: Repository<DirectAiHandover>,
    @InjectRepository(DirectConversation) private readonly conversations: Repository<DirectConversation>,
    @InjectRepository(DirectSetting) private readonly settings: Repository<DirectSetting>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly direct: DirectService,
    private readonly files: DirectFiles,
    private readonly instagram: InstagramApi,
    private readonly clients: ClientsService,
    private readonly notifications: NotificationsService,
    private readonly telegram: TelegramService,
    private readonly distribution: DirectAiDistribution,
  ) {}

  onModuleInit(): void {
    this.direct.setClientMessageHandler((conversationId, messageId) => this.handleClient(conversationId, messageId));
    this.direct.onStaffOutgoing((conversationId, source, binds) => {
      this.stop(conversationId, source === 'crm' ? 'staff_crm' : 'staff_app')
        // Ответ из CRM, который чат не закрепляет (руководство): ИИ замолчал,
        // а чат по-прежнему ничей — менеджеры узнают о клиенте (28.11.2026).
        .then(stopped => (stopped && source === 'crm' && binds === false ? this.announceIfFree(conversationId) : undefined))
        .catch(e => this.logger.warn(`ИИ не остановлен в чате ${conversationId}: ${e?.message || e}`));
    });
  }

  // ─── Новое сообщение клиента ──────────────────────────────────────────

  /** Берёт ли ИИ сообщение: true — ИИ ответит сам, менеджеров не беспокоим. */
  async handleClient(conversationId: string, _messageId: string): Promise<boolean> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (!conversation) return false;
    const settings = await this.loadSettings();
    const aiEnabled = !!settings.accounts[conversation.accountId]?.enabled;
    const session = await this.sessions.findOne({ where: { conversationId } });
    if (conversation.assigneeId) return this.assistClient(conversationId, aiEnabled, session);
    const lastStaffOutAt = !session || session.state !== 'active' ? await this.direct.lastStaffOutAt(conversationId) : null;
    // Лид, заведённый самим ИИ, пока менеджера нет, — не повод молчать.
    const ownLead = !!conversation.leadId && (await this.ownLead(conversationId, conversation.leadId));
    const leadId = ownLead ? null : conversation.leadId;
    const engage = mayEngage({
      aiEnabled,
      assigneeId: conversation.assigneeId,
      leadId,
      sessionState: session?.state ?? null,
      stopReason: session?.stopReason ?? null,
      resumeDone: ownLead,
      lastStaffOutAt,
    }, new Date());
    if (!engage) {
      if (session?.state === 'active') await this.stop(conversationId, aiEnabled ? 'taken' : 'disabled');
      return false;
    }
    this.showTyping(conversationId);
    if (!session) {
      await this.sessions.insert({ conversationId, state: 'active' }).catch(() => undefined); // гонка двух сообщений — запись уже есть
      await this.direct.pushConversation(conversationId);
    } else if (session.state === 'stopped') {
      // Команда не писала клиенту сутки — ИИ снова ведёт чат, номер просит заново (24.11.2026).
      const res = await this.sessions.query(
        `UPDATE direct_ai_sessions SET state = 'active', "stopReason" = NULL, "phoneAsks" = 0, "busyUntil" = NULL, "busyToken" = NULL,
                error = NULL, "updatedAt" = now()
          WHERE "conversationId" = $1 AND state = 'stopped' RETURNING "conversationId"`,
        [conversationId],
      );
      if (rowsOf(res).length) {
        await this.direct.addSystemEvent(conversationId, 'ИИ снова ведёт чат: команда не писала клиенту больше суток');
        await this.direct.pushConversation(conversationId);
      }
    } else if (session.state === 'done') {
      // Передал клиента, а менеджера так и нет — ИИ продолжает отвечать (25.11.2026).
      const res = await this.sessions.query(
        `UPDATE direct_ai_sessions SET state = 'active', "busyUntil" = NULL, "busyToken" = NULL, error = NULL, "updatedAt" = now()
          WHERE "conversationId" = $1 AND state = 'done' RETURNING "conversationId"`,
        [conversationId],
      );
      if (rowsOf(res).length) {
        await this.direct.addSystemEvent(conversationId, 'ИИ продолжает отвечать клиенту: менеджера пока нет');
        await this.direct.pushConversation(conversationId);
      }
    }
    this.schedule(conversationId);
    return true;
  }

  /** Чат закреплён за менеджером: ИИ отвечает сразу, днём и ночью, если менеджер
   *  не писал клиенту последние 10 минут (решение владельца 26.11.2026). Менеджер
   *  узнаёт о сообщении как обычно — поэтому false. */
  private async assistClient(conversationId: string, aiEnabled: boolean, session: DirectAiSession | null): Promise<boolean> {
    const lastStaffOutAt = await this.direct.lastStaffOutAt(conversationId);
    if (!mayAssist({ aiEnabled, stopReason: session?.stopReason ?? null, lastStaffOutAt }, new Date())) return false;
    this.showTyping(conversationId);
    if (!session) {
      await this.sessions.insert({ conversationId, state: 'active' }).catch(() => undefined);
    } else if (session.state !== 'active') {
      await this.sessions.query(
        `UPDATE direct_ai_sessions SET state = 'active', "stopReason" = NULL, "busyUntil" = NULL, "busyToken" = NULL, error = NULL, "updatedAt" = now()
          WHERE "conversationId" = $1 AND state IN ('stopped', 'done') AND COALESCE("stopReason", '') <> 'manual'`,
        [conversationId],
      );
    }
    this.schedule(conversationId);
    return false;
  }

  /** Клиент сразу видит, что его прочитали и отвечают (решение владельца 24.11.2026). */
  private showTyping(conversationId: string): void {
    let shown: Promise<void>;
    try {
      shown = this.direct.showAiTyping(conversationId).catch(() => undefined);
    } catch {
      shown = Promise.resolve();
    }
    this.presence.set(conversationId, shown);
  }

  /** Ход — сразу, без паузы (решение владельца 24.11.2026). Один ответ на
   *  несколько сообщений подряд дают захват хода (claim) и переписывание в
   *  respond, а не таймер: он лишь даёт stop() снять запланированный ход. */
  private schedule(conversationId: string): void {
    const prev = this.timers.get(conversationId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      this.timers.delete(conversationId);
      this.respond(conversationId).catch(e => this.logger.error(`Ход ИИ в чате ${conversationId}: ${e?.message || e}`));
    }, 0);
    timer.unref?.();
    this.timers.set(conversationId, timer);
  }

  // ─── Ход ИИ ──────────────────────────────────────────────────────────

  async respond(conversationId: string): Promise<void> {
    const session = await this.claim(conversationId);
    if (!session) return;
    let plan: { reason: AiHandoverReason; topic: string | null; summary: string | null } | null = null;
    /** Сообщения клиента, на которые ушёл ответ: пришедшее помимо них ждёт следующего хода. */
    let answered: string[] | null = null;
    const started = Date.now();
    try {
      const busy = await this.humanIn(conversationId);
      if (busy) {
        if (busy !== 'gone') await this.stop(conversationId, busy);
        return;
      }
      let turn: Awaited<ReturnType<DirectAiService['think']>>;
      for (let rewrites = 0; ; rewrites++) {
        // Общий срок хода — один на все переписывания: дольше — клиент уходит
        // людям, а не ждёт (ревью 23.11 и 24.11.2026).
        turn = await this.withDeadline(this.think(conversationId, session), started + this.turnTimeoutMs - Date.now());
        if (!turn) return;
        // Ответ не обгоняет «печатает…»; ждём ДО проверок ниже — чтобы ответ
        // сотрудника за это время тоже остановил ИИ.
        await this.typingShown(conversationId);

        // Пока ИИ думал, в чат мог написать человек, чат могли взять, а ход — перехватить.
        const fresh = await this.sessions.findOne({ where: { conversationId } });
        if (!fresh || fresh.state !== 'active') return;
        const late = await this.humanIn(conversationId);
        if (late) {
          if (late !== 'gone') await this.stop(conversationId, late);
          return;
        }
        if (!(await this.confirmClaim(conversationId, session.busyToken))) return;
        // Клиент дописал, пока ИИ сочинял: этот ответ не уходит — ИИ пишет
        // заново с учётом всех сообщений (решение владельца 24.11.2026).
        if (rewrites >= MAX_REWRITES || Date.now() - started > this.rewriteBudgetMs) break;
        if (!(await this.clientWroteMore(conversationId, turn.seenIds))) break;
      }
      const { result, lastClientAt, seenIds, assist } = turn;

      const sent = result.reply ? await this.direct.sendAiText(conversationId, result.reply) : null;
      if (sent?.status === 'failed') throw new SendFailed('ответ ИИ не ушёл в Instagram');
      const phone = result.phone ?? session.phone;
      await this.sessions.update(conversationId, {
        name: result.name ?? session.name,
        phone,
        direction: result.direction ?? session.direction,
        phoneAsks: (session.phoneAsks || 0) + (result.askedPhone ? 1 : 0),
        summary: result.handover?.summary ?? session.summary,
        answeredUntil: lastClientAt,
        lastAiAt: result.reply ? new Date() : session.lastAiAt ?? null,
        error: null,
      });
      await this.markStatus(true);

      if (assist) {
        // Чат менеджера: клиента не передаём; номер — в лид и «Позвонить» ему же.
        if (result.phone) await this.assistPhone(conversationId, result.phone, result.name ?? session.name ?? null);
        answered = seenIds;
      } else if (result.handover) {
        plan = { reason: result.handover.reason, topic: result.handover.topic, summary: result.handover.summary };
      } else if (phone) {
        // Решение 8: номер получен — ИИ благодарит и замолкает. Модель не передала — передаём кодом.
        plan = { reason: 'phone_received', topic: null, summary: session.summary ?? null };
      } else {
        answered = seenIds;
      }
    } catch (error: any) {
      const reason = this.explain(error);
      this.logger.warn(`ИИ не ответил в чате ${conversationId}: ${reason}`);
      await this.sessions.update(conversationId, { error: reason.slice(0, 500) }).catch(() => undefined);
      // «ИИ не отвечает» — про сам ИИ; сбой отправки в Instagram — не он.
      if (!(error instanceof SendFailed)) await this.markStatus(false, reason).catch(() => undefined);
      // Клиент не должен остаться без ответа: сразу к менеджеру.
      plan = { reason: 'ai_failed', topic: null, summary: null };
    } finally {
      await this.release(conversationId).catch(() => undefined);
    }
    if (plan) {
      // Передача сломалась — ИИ замолкает, чат людям (не крутим прощание по кругу).
      await this.handover(conversationId, plan.reason, { topic: plan.topic, summary: plan.summary }).catch(async e => {
        this.logger.error(`Передача клиента в чате ${conversationId}: ${e?.message || e}`);
        await this.stop(conversationId, 'error').catch(() => undefined);
      });
    } else if (answered && (await this.clientWroteMore(conversationId, answered).catch(() => false))) {
      // Проверка — после release: сообщение, пришедшее раньше, не смогло взять ход
      // (он был занят) и ждёт здесь; пришедшее позже возьмёт ход само.
      this.schedule(conversationId);
    }
  }

  /** «Печатает…» этого чата ушло клиенту (или срок ожидания вышел). */
  private async typingShown(conversationId: string): Promise<void> {
    const shown = this.presence.get(conversationId);
    if (!shown) return;
    await within(shown, this.presenceWaitMs);
    if (this.presence.get(conversationId) === shown) this.presence.delete(conversationId);
  }

  /** Расшифровать голосовые, собрать переписку, спросить ИИ. null — отвечать не на что. */
  private async think(conversationId: string, session: DirectAiSession) {
    await this.transcribePending(conversationId, session.answeredUntil);
    const { turns, lastClientAt, seenIds = [], clientLast = false } = await this.history(conversationId);
    if (!lastClientAt) return null;
    // Отвечать есть на что: клиент писал позже ответа — или последним в чат
    // пришло его сообщение (Meta прислала его позже, со старым временем).
    const newer = !session.answeredUntil || new Date(session.answeredUntil) < lastClientAt;
    if (!newer && !clientLast) return null;
    const settings = await this.loadSettings();
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    const assistManager = conversation?.assigneeId ? await this.managerName(conversation.assigneeId) : null;
    const handedOver = !assistManager && !!conversation?.leadId && (await this.ownLead(conversationId, conversation.leadId));
    const result = await this.agent({
      about: settings.about || DEFAULT_ABOUT,
      history: turns,
      known: {
        name: session.name, phone: session.phone, direction: session.direction,
        phoneAsks: assistManager ? 2 : session.phoneAsks || 0, handedOver, assistManager,
      },
      now: new Date(),
    });
    return { result, lastClientAt, seenIds, assist: !!assistManager };
  }

  private withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('ИИ не ответил вовремя')), Math.max(0, ms));
    });
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }

  /** Человек уже в разговоре, или ИИ выключен? Сотрудник писал клиенту (из CRM
   *  или приложения), чат закрепили / завели лид. Ловит и гонку: админ ответил в
   *  первые секунды, раньше, чем ИИ взял чат (его ответ чат не закрепляет). */
  private async humanIn(conversationId: string): Promise<'staff_crm' | 'taken' | 'disabled' | 'gone' | null> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (!conversation) return 'gone';
    const staffAt = await this.direct.lastStaffOutAt(conversationId);
    // Чат менеджера — ИИ молчит только в живом разговоре (10 минут, 26.11.2026).
    const quiet = conversation.assigneeId ? ASSIST_QUIET_MS : STAFF_QUIET_MS;
    if (staffAt && Date.now() - staffAt.getTime() < quiet) return 'staff_crm';
    if (!conversation.assigneeId && conversation.leadId && !(await this.ownLead(conversationId, conversation.leadId))) return 'taken';
    const settings = await this.loadSettings();
    if (!settings.accounts[conversation.accountId]?.enabled) return 'disabled';
    return null;
  }

  private explain(error: any): string {
    if (error instanceof AllChatFailed) {
      if (!error.errors.length) return 'на сервере нет ключа ИИ (OPENAI_API_KEY)';
      const kinds = new Set(error.errors.map(e => e.failure));
      if (kinds.has('billing')) return 'закончился баланс OpenAI';
      if (kinds.has('auth')) return 'ключ OpenAI не действует';
      if (kinds.has('quota')) return 'превышен лимит запросов OpenAI';
      return `сбой ИИ: ${error.message.slice(0, 200)}`;
    }
    return String(error?.message || error).slice(0, 300);
  }

  // ─── Передача клиента ─────────────────────────────────────────────────

  async handover(conversationId: string, reason: AiHandoverReason, opts: { topic?: string | null; summary?: string | null }): Promise<void> {
    // Передаёт один процесс: ход ИИ, страховка и крон тишины могут сойтись.
    if (!(await this.claimHandover(conversationId))) return;
    // Номер в первом же сообщении: профиль ещё грузится параллельно с ИИ, а
    // @ник нужен лиду и чтобы узнать повторного клиента (24.11.2026).
    await within(this.direct.profileReady(conversationId), this.profileWaitMs);
    const session = await this.sessions.findOne({ where: { conversationId } });
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (!conversation) return;
    // Лид ИИ, заведённый без менеджера (ИИ продолжал отвечать), — тот же лид.
    const ownLead = conversation.leadId && (await this.ownLead(conversationId, conversation.leadId)) ? conversation.leadId : null;
    // Клиента уже взял человек — передача не перебивает.
    if (conversation.assigneeId || (conversation.leadId && !ownLead)) return;
    // Замолчал, но номер уже есть — это «номер получен»: лид, «Позвонить», контроль.
    if (reason === 'silent' && session?.phone) reason = 'phone_received';
    const summary = opts.summary ?? session?.summary ?? null;
    const direction: AiDirection = session?.direction ?? 'unknown';
    const who = session?.name || conversation.contactName || (conversation.contactUsername ? `@${conversation.contactUsername}` : 'Клиент из Instagram');
    const link = `/direct?c=${conversationId}`;

    if (reason === 'not_sales') {
      const topic = opts.topic || 'другое';
      await this.direct.addSystemEvent(conversationId, `ИИ: пишут не про продажи — ${topic}${summary ? `. ${summary}` : ''}`);
      await this.handoversRepo.save(this.handoversRepo.create({ conversationId, reason, direction, topic, onShift: false }));
      await this.direct.pushConversation(conversationId);
      await this.signalFounders(`Директ: написали не про продажи (${topic})`, `${who}${summary ? ` — ${summary}` : ''}`, link);
      return;
    }

    // Кому: вернувшийся клиент — своему менеджеру, иначе — по очереди.
    let manager: { id: string; name: string } | null = null;
    let onShift = false;
    let attach: { id: string; status: string; ownerChanged: boolean } | null = null;
    let previous: string | null = null;
    let leadDirection: string | null = direction !== 'unknown' ? direction : null;
    const pick = async () => {
      const picked = await this.distribution.pick(direction);
      manager = picked ? { id: picked.manager.id, name: picked.manager.name } : null;
      onShift = !!picked?.onShift;
      if (!leadDirection && picked?.manager.directions.length === 1) leadDirection = picked.manager.directions[0];
    };
    if (ownLead) {
      attach = { id: ownLead, status: 'new', ownerChanged: true };
      if (session?.phone) {
        await this.sessions.query(`UPDATE client_leads SET "contactPhone" = COALESCE("contactPhone", $2), "updatedAt" = now() WHERE id = $1`, [ownLead, session.phone]);
      }
      await pick();
    } else if (reason !== 'silent') {
      const found = await this.distribution.findLeads(session?.phone ?? null, conversation.contactUsername);
      const choice = chooseReturning(found, direction);
      previous = choice.previous;
      if (choice.attach) {
        const old = found.find(l => l.id === choice.attach)!;
        const owner = await this.distribution.owner(old.ownerId);
        if (owner) {
          manager = { id: owner.id, name: owner.name };
          onShift = owner.onShift;
        } else {
          await pick();
        }
        attach = { id: old.id, status: old.status, ownerChanged: !owner };
      } else {
        await pick();
      }
    } else {
      await pick();
    }
    const chosen = manager as { id: string; name: string } | null;
    // Менеджера нет — ИИ продолжает отвечать клиенту, пока чат кому-то не передадут.
    const keepTalking = !chosen && CONTINUE_REASONS.has(reason);

    // Клиент уже передан без менеджера, менеджера по-прежнему нет, причина та же
    // (27.11.2026): нового ничего. Отметку в ленте, запись в журнале и сигнал
    // основателю не повторяем на каждое сообщение клиента — ИИ просто отвечает дальше.
    if (keepTalking && ownLead && (await this.handedOverRecently(conversationId, ownLead, reason))) {
      await this.sessions.query(
        `UPDATE direct_ai_sessions SET state = 'active', "updatedAt" = now() WHERE "conversationId" = $1 AND state = 'done'`,
        [conversationId],
      );
      await this.direct.pushConversation(conversationId);
      return;
    }

    // Сначала чат: успел взять человек — лид не заводим, никого не беспокоим.
    const event = chosen
      ? `ИИ передал клиента: ${chosen.name} — ${REASON_TEXT[reason]}`
      : `ИИ не нашёл менеджера продаж — ${REASON_TEXT[reason]}. ${keepTalking ? 'ИИ продолжает отвечать клиенту' : 'Клиент ждёт'}`;
    if (!(await this.direct.assignFromAi(conversationId, chosen?.id ?? null, event))) return;

    let leadId: string | null = null;
    let leadStatus: string | null = null;
    if (attach) {
      await this.markLeadToCall(attach.id, attach.ownerChanged ? chosen?.id ?? null : null);
      leadId = attach.id;
      leadStatus = attach.status;
    } else if (reason !== 'silent') {
      const lead = await this.clients.create({
        name: who,
        contactPerson: session?.name ?? null,
        contactPhone: session?.phone ?? null,
        contactInstagram: conversation.contactUsername ? `@${conversation.contactUsername}` : null,
        leadSource: 'Instagram',
        channel: 'Instagram',
        status: 'new',
        problem: summary,
        direction: leadDirection,
        ownerId: chosen?.id ?? null,
        fromAi: true,
        previousLeadId: previous,
        callRequested: true,
        callRequestedAt: new Date(),
        callRequestedByName: AI_LABEL,
      } as any, chosen?.id ?? null, { name: AI_LABEL } as any, { via: 'direct', force: true });
      leadId = lead.id;
      leadStatus = 'new';
    }
    if (leadId) await this.direct.linkLead(conversationId, leadId);
    // Клиент без номера ждёт ответа в Директе — пусть чат будет в «Ждут ответа».
    if (WAITING_REASONS.has(reason) && !keepTalking) await this.direct.markWaiting(conversationId);

    const handoverAt = new Date();
    const start = leadId && chosen
      ? (onShift ? handoverAt : await this.distribution.clockFor(chosen.id, handoverAt))
      : null;
    await this.handoversRepo.save(this.handoversRepo.create({
      conversationId, leadId, managerId: chosen?.id ?? null, reason, direction, topic: null, onShift, clockStartAt: start, leadStatus,
    }));

    const info = { who, phone: session?.phone ?? null, username: conversation.contactUsername, summary, reason };
    if (chosen) await this.notifyManager(chosen.id, conversationId, leadId ? 'lead' : 'silent', info);
    else await this.signalFounders('Директ: ИИ не нашёл менеджера продаж', `${who}${info.phone ? `, ${info.phone}` : ''} — ${REASON_TEXT[reason]}. ${keepTalking ? 'ИИ продолжает отвечать клиенту. ' : ''}Передайте чат вручную.`, link);
    if (keepTalking && leadId) {
      await this.sessions.query(
        `UPDATE direct_ai_sessions SET state = 'active', "phoneAsks" = GREATEST("phoneAsks", $2), "updatedAt" = now()
          WHERE "conversationId" = $1 AND state = 'done'`,
        [conversationId, reason === 'phone_refused' ? 2 : 0],
      );
      await this.direct.pushConversation(conversationId);
    }
  }

  /** Захват передачи: из active в done один раз. */
  private async claimHandover(conversationId: string): Promise<boolean> {
    const res = await this.sessions.query(
      `UPDATE direct_ai_sessions SET state = 'done', "busyUntil" = NULL, "busyToken" = NULL, "updatedAt" = now()
        WHERE "conversationId" = $1 AND state = 'active' RETURNING "conversationId"`,
      [conversationId],
    );
    return rowsOf(res).length > 0;
  }

  /** Этот лид уже передавали без менеджера по той же причине за последний час?
   *  Через час сигнал повторится — как и сигнал «ИИ не отвечает» (не чаще раза в час). */
  private async handedOverRecently(conversationId: string, leadId: string, reason: AiHandoverReason): Promise<boolean> {
    const [row] = await this.sessions.query(
      `SELECT reason FROM direct_ai_handovers
        WHERE "conversationId" = $1 AND "leadId" = $2 AND "managerId" IS NULL
          AND "createdAt" > now() - interval '1 hour'
        ORDER BY "createdAt" DESC LIMIT 1`,
      [conversationId, leadId],
    );
    return row?.reason === reason;
  }

  /** Повторный клиент: «Позвонить» на старом лиде; новый владелец — если прежний больше не ведёт клиентов. */
  private async markLeadToCall(leadId: string, newOwnerId: string | null): Promise<void> {
    await this.users.query(
      `UPDATE client_leads SET "callRequested" = true, "callRequestedAt" = now(), "callRequestedByName" = $2,
              "ownerId" = COALESCE($3::uuid, "ownerId"), "updatedAt" = now()
        WHERE id = $1`,
      [leadId, AI_LABEL, newOwnerId],
    );
  }

  // ─── Остановка ───────────────────────────────────────────────────────

  async stop(conversationId: string, reason: string, byName?: string): Promise<boolean> {
    const res = await this.sessions.query(
      `UPDATE direct_ai_sessions SET state = 'stopped', "stopReason" = $2, "busyUntil" = NULL, "updatedAt" = now()
        WHERE "conversationId" = $1 AND state = 'active' RETURNING "conversationId"`,
      [conversationId, reason],
    );
    if (!rowsOf(res).length) return false;
    const timer = this.timers.get(conversationId);
    if (timer) clearTimeout(timer);
    this.timers.delete(conversationId);
    this.presence.delete(conversationId);
    const text = reason === 'manual' && byName ? `остановил(а) ${byName}` : STOP_TEXT[reason] ?? reason;
    await this.direct.addSystemEvent(conversationId, `ИИ остановлен: ${text}`);
    await this.direct.pushConversation(conversationId);
    if (reason === 'error') {
      await this.signalFounders('ИИ не смог передать клиента', 'Чат свободен — передайте его менеджеру или ответьте сами.', `/direct?c=${conversationId}`);
    }
    // ИИ отпустил чат, а человек сам за него не взялся — менеджеры узнают о
    // клиенте, как узнали бы без ИИ (пока ИИ вёл чат, пуши молчали).
    if (ANNOUNCE_ON_STOP.has(reason)) await this.announceIfFree(conversationId);
    return true;
  }

  private async announceIfFree(conversationId: string): Promise<void> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (conversation && !conversation.assigneeId) await this.direct.announceFree(conversationId);
  }

  /** Кнопка «Остановить ИИ»: тот, кто вправе писать в этот чат. */
  async stopManual(user: User, conversationId: string): Promise<{ stopped: boolean }> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (!conversation) throw new NotFoundException('Чат не найден');
    if (!canReply(user, conversation.assigneeId)) throw new ForbiddenException('Остановить ИИ может тот, кто вправе писать в этот чат');
    return { stopped: await this.stop(conversationId, 'manual', user.name) };
  }

  // ─── Поминутный крон ──────────────────────────────────────────────────

  @Cron('* * * * *')
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      // Страховка: ИИ ведёт чат, а клиент ждёт ответа дольше 3 минут — к людям.
      await this.step('зависшие', async () => {
        for (const id of await this.stuckConversations()) await this.handover(id, 'ai_failed', {});
      });
      await this.step('неотвеченные', async () => {
        for (const id of await this.pendingConversations()) if (!this.timers.has(id)) await this.respond(id);
      });
      await this.step('замолчавшие', async () => {
        for (const id of await this.silentConversations()) await this.handover(id, 'silent', {});
      });
      await this.step('связался ли', () => this.markContacted());
      await this.step('начало отсчёта', () => this.refreshClocks());
      await this.step('30 минут', async () => {
        for (const h of await this.dueAlerts()) if (await this.claimAlert(h.id)) await this.alert(h);
      });
    } finally {
      this.ticking = false;
    }
  }

  private async step(name: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e: any) {
      this.logger.warn(`Крон ИИ (${name}): ${e?.message || e}`);
    }
  }

  /** Клиент написал, а ИИ не ответил (перезапуск сервера посреди паузы). */
  private async pendingConversations(): Promise<string[]> {
    const rows: any[] = await this.sessions.query(
      `SELECT s."conversationId" FROM direct_ai_sessions s
        WHERE s.state = 'active' AND (s."busyUntil" IS NULL OR s."busyUntil" < now())
          AND EXISTS (SELECT 1 FROM direct_messages m WHERE m."conversationId" = s."conversationId" AND m.direction = 'in'
                        AND m."sentAt" > COALESCE(s."answeredUntil", 'epoch'::timestamptz)
                        AND m."createdAt" < now() - interval '20 seconds')
        LIMIT 20`,
    );
    return rows.map(r => r.conversationId);
  }

  /** Клиент ждёт ответа ИИ дольше 3 минут, а хода нет (сбой, зависание, пустой ответ). */
  private async stuckConversations(): Promise<string[]> {
    const rows: any[] = await this.sessions.query(
      `SELECT s."conversationId" FROM direct_ai_sessions s
         JOIN direct_conversations c ON c.id = s."conversationId"
        WHERE s.state = 'active' AND (s."busyUntil" IS NULL OR s."busyUntil" < now())
          AND c."waitingSince" IS NOT NULL AND c."waitingSince" < now() - interval '3 minutes'
          -- Закреплённый чат ждёт менеджера и после ответа ИИ (28.11.2026):
          -- сбой ИИ там — только неотвеченное им сообщение клиента.
          AND (c."assigneeId" IS NULL OR EXISTS (
                SELECT 1 FROM direct_messages m WHERE m."conversationId" = s."conversationId" AND m.direction = 'in'
                   AND m."sentAt" > COALESCE(s."answeredUntil", 'epoch'::timestamptz)))
        LIMIT 20`,
    );
    return rows.map(r => r.conversationId);
  }

  /** ИИ ответил, а клиент молчит час — чат менеджеру без лида. */
  private async silentConversations(): Promise<string[]> {
    const rows: any[] = await this.sessions.query(
      `SELECT s."conversationId" FROM direct_ai_sessions s
        WHERE s.state = 'active' AND (s."busyUntil" IS NULL OR s."busyUntil" < now())
          AND COALESCE(s."lastAiAt", s."createdAt") < now() - interval '1 hour'
          -- Клиент уже передан (лид есть, менеджера нет) — основатель знает, тишина не повод.
          AND NOT EXISTS (SELECT 1 FROM direct_conversations c WHERE c.id = s."conversationId" AND (c."leadId" IS NOT NULL OR c."assigneeId" IS NOT NULL))
          AND NOT EXISTS (SELECT 1 FROM direct_messages m WHERE m."conversationId" = s."conversationId" AND m.direction = 'in'
                            AND m."sentAt" > COALESCE(s."answeredUntil", 'epoch'::timestamptz))
        LIMIT 20`,
    );
    return rows.map(r => r.conversationId);
  }

  /** «Связался»: написал в чат, снял «Позвонить», сменил этап или поработал с лидом. */
  private async markContacted(): Promise<void> {
    await this.sessions.query(
      `UPDATE direct_ai_handovers h SET "contactedAt" = now()
         FROM client_leads l
        WHERE l.id = h."leadId" AND h."contactedAt" IS NULL AND h."createdAt" > now() - interval '3 days'
          AND (l."callRequested" = false OR l.status::text <> COALESCE(h."leadStatus", 'new')
               OR l."lastActivityAt" > h."createdAt" + interval '10 seconds'
               OR EXISTS (SELECT 1 FROM direct_messages m WHERE m."conversationId" = h."conversationId"
                            AND m.direction = 'out' AND m."byAi" = false AND m."sentAt" > h."createdAt"))`,
    );
  }

  /** Менеджер открыл смену раньше начала дня по графику — отсчёт с начала смены. */
  private async refreshClocks(): Promise<void> {
    await this.sessions.query(
      `UPDATE direct_ai_handovers h
          SET "clockStartAt" = GREATEST(ws."startedAt" AT TIME ZONE 'UTC', h."createdAt")
         FROM work_shifts ws
        WHERE ws."employeeId"::text = h."managerId"::text AND ws."endedAt" IS NULL
          AND h."leadId" IS NOT NULL AND h."contactedAt" IS NULL AND h."alertedAt" IS NULL
          AND h."createdAt" > now() - interval '3 days'
          AND (h."clockStartAt" IS NULL OR h."clockStartAt" > GREATEST(ws."startedAt" AT TIME ZONE 'UTC', h."createdAt"))`,
    );
  }

  private async dueAlerts(): Promise<{ id: string; conversationId: string; managerId: string; leadId: string }[]> {
    return this.sessions.query(
      `SELECT h.id, h."conversationId", h."managerId", h."leadId" FROM direct_ai_handovers h
        WHERE h."contactedAt" IS NULL AND h."alertedAt" IS NULL AND h."leadId" IS NOT NULL AND h."managerId" IS NOT NULL
          AND h."clockStartAt" IS NOT NULL AND h."clockStartAt" <= now() - interval '30 minutes'
          AND h."createdAt" > now() - interval '3 days'
        LIMIT 20`,
    );
  }

  private async claimAlert(id: string): Promise<boolean> {
    const res = await this.sessions.query(
      `UPDATE direct_ai_handovers SET "alertedAt" = now() WHERE id = $1 AND "alertedAt" IS NULL RETURNING id`, [id],
    );
    return rowsOf(res).length > 0;
  }

  private async alert(h: { conversationId: string; managerId: string; leadId: string }): Promise<void> {
    const [row] = await this.users.query(
      `SELECT u.name AS manager, l.name AS lead, l."contactPhone" AS phone
         FROM users u, client_leads l WHERE u.id = $1 AND l.id = $2`,
      [h.managerId, h.leadId],
    );
    const lead = row?.lead || 'клиент';
    const phone = row?.phone ? `, ${row.phone}` : '';
    const link = `/direct?c=${h.conversationId}`;
    await this.notifications.create({
      userId: h.managerId, type: NotificationType.DIRECT_MESSAGE,
      title: `Позвоните клиенту из Instagram: ${lead}`,
      message: `Прошло 30 минут после передачи${phone}`, link, data: { conversationId: h.conversationId },
    }).catch(e => this.logger.warn(`Напоминание менеджеру не создано: ${e?.message || e}`));
    await this.telegram.sendToUser(h.managerId,
      `⏰ <b>Позвоните клиенту из Instagram:</b> ${esc(lead)}${esc(phone)}\nПрошло 30 минут после передачи.\n<a href="${frontBase()}${link}">Открыть чат</a>`);
    await this.signalFounders(
      `Менеджер не связался с клиентом за 30 минут`,
      `${row?.manager || 'Менеджер'} — ${lead}${phone} (клиент от ИИ в Директе)`, link,
    );
  }

  /** Имя менеджера для клиента: «Сабрина», а не «Сабрина Облокулова». */
  private async managerName(userId: string): Promise<string> {
    const user = await this.users.findOne({ where: { id: userId } });
    return String(user?.name || '').trim().split(/\s+/)[0] || 'менеджер';
  }

  /** Чат менеджера: клиент сам написал номер — в лид (нет лида — новый, у этого
   *  менеджера) и «Позвонить» ему же (26.11.2026). */
  private async assistPhone(conversationId: string, phone: string, name: string | null): Promise<void> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (!conversation?.assigneeId) return;
    const who = name || conversation.contactName || (conversation.contactUsername ? `@${conversation.contactUsername}` : 'Клиент из Instagram');
    if (conversation.leadId) {
      await this.users.query(
        `UPDATE client_leads SET "contactPhone" = COALESCE(NULLIF("contactPhone", ''), $2), "callRequested" = true,
                "callRequestedAt" = now(), "callRequestedByName" = $3, "updatedAt" = now()
          WHERE id = $1`,
        [conversation.leadId, phone, AI_LABEL],
      );
    } else {
      const lead = await this.clients.create({
        name: who, contactPerson: name, contactPhone: phone,
        contactInstagram: conversation.contactUsername ? `@${conversation.contactUsername}` : null,
        leadSource: 'Instagram', channel: 'Instagram', status: 'new', ownerId: conversation.assigneeId, fromAi: true,
        callRequested: true, callRequestedAt: new Date(), callRequestedByName: AI_LABEL,
      } as any, conversation.assigneeId, { name: AI_LABEL } as any, { via: 'direct', force: true });
      await this.direct.linkLead(conversationId, lead.id);
    }
    await this.direct.addSystemEvent(conversationId, `ИИ: клиент оставил номер ${phone} — «Позвонить» у менеджера`);
    await this.notifyManager(conversation.assigneeId, conversationId, 'lead', {
      who, phone, username: conversation.contactUsername, summary: null, reason: 'phone_received',
    });
  }

  /** Лид чата завёл сам ИИ, когда менеджера не нашлось, и у лида до сих пор нет
   *  владельца — ИИ продолжает вести клиента (решение владельца 25.11.2026). */
  private async ownLead(conversationId: string, leadId: string): Promise<boolean> {
    const [row] = await this.sessions.query(
      `SELECT EXISTS (SELECT 1 FROM direct_ai_handovers h JOIN client_leads l ON l.id = h."leadId"
          WHERE h."conversationId" = $1 AND h."leadId" = $2 AND h."managerId" IS NULL AND l."ownerId" IS NULL
            AND h.reason IN ('phone_received', 'phone_refused', 'needs_human')) AS own`,
      [conversationId, leadId],
    );
    return !!row?.own;
  }

  /** Клиент прислал то, чего ИИ не видел? Сверяем по самим сообщениям, а не
   *  по времени Meta: уведомления приходят не по порядку, у фото, отправленных
   *  разом, время одно (ревью 24.11.2026). 10 минут — больше любого хода. */
  private async clientWroteMore(conversationId: string, seenIds: string[]): Promise<boolean> {
    const [row] = await this.sessions.query(
      `SELECT EXISTS (SELECT 1 FROM direct_messages WHERE "conversationId" = $1 AND direction = 'in'
          AND "createdAt" > now() - interval '10 minutes' AND NOT (id = ANY($2::uuid[]))) AS fresh`,
      [conversationId, seenIds],
    );
    return !!row?.fresh;
  }

  // ─── Захват хода ─────────────────────────────────────────────────────

  private async claim(conversationId: string): Promise<DirectAiSession | null> {
    const res = await this.sessions.query(
      `UPDATE direct_ai_sessions SET "busyUntil" = now() + interval '3 minutes', "busyToken" = $2
        WHERE "conversationId" = $1 AND state = 'active' AND ("busyUntil" IS NULL OR "busyUntil" < now())
        RETURNING *`,
      [conversationId, randomUUID()],
    );
    return (rowsOf(res)[0] as DirectAiSession) ?? null;
  }

  /** Ход всё ещё наш (его не перехватил другой процесс) — продлеваем и отвечаем. */
  private async confirmClaim(conversationId: string, token: string | null): Promise<boolean> {
    if (!token) return false;
    const res = await this.sessions.query(
      `UPDATE direct_ai_sessions SET "busyUntil" = now() + interval '3 minutes'
        WHERE "conversationId" = $1 AND "busyToken" = $2 AND state = 'active' RETURNING "conversationId"`,
      [conversationId, token],
    );
    return rowsOf(res).length > 0;
  }

  private async release(conversationId: string): Promise<void> {
    await this.sessions.query(`UPDATE direct_ai_sessions SET "busyUntil" = NULL, "busyToken" = NULL WHERE "conversationId" = $1`, [conversationId]);
  }

  /** Разговоры ИИ, которые он сейчас ведёт в аккаунте. */
  private async activeSessionsOf(accountId: string): Promise<string[]> {
    const rows: any[] = await this.sessions.query(
      `SELECT s."conversationId" FROM direct_ai_sessions s JOIN direct_conversations c ON c.id = s."conversationId"
        WHERE s.state = 'active' AND c."accountId" = $1`,
      [accountId],
    );
    return rows.map(r => r.conversationId);
  }

  // ─── Переписка для ИИ ─────────────────────────────────────────────────

  /** Переписка в том порядке, в каком она дошла до CRM: сообщение, которое
   *  Meta прислала позже, ИИ видит после своего ответа — как неотвеченное. */
  private async history(conversationId: string): Promise<{ turns: AgentTurn[]; lastClientAt: Date | null; seenIds: string[]; clientLast: boolean }> {
    const rows: any[] = await this.sessions.query(
      `SELECT m.id, m.direction, m.text, m."authorId", m."byAi", m."sentAt", m.transcript, m."deletedAt",
              COALESCE((SELECT array_agg(a.kind ORDER BY a."createdAt") FROM direct_attachments a WHERE a."messageId" = m.id), '{}') AS kinds
         FROM direct_messages m
        WHERE m."conversationId" = $1 AND m.direction IN ('in', 'out')
        ORDER BY m."createdAt" DESC, m.id DESC
        LIMIT ${HISTORY_LIMIT}`,
      [conversationId],
    );
    rows.reverse();
    let lastClientAt: Date | null = null;
    const seenIds: string[] = [];
    const turns: AgentTurn[] = [];
    for (const r of rows) {
      const at = new Date(r.sentAt);
      if (r.direction === 'in') {
        seenIds.push(r.id);
        if (!lastClientAt || at > lastClientAt) lastClientAt = at;
      }
      const text = this.turnText(r);
      if (!text) continue;
      turns.push({ role: r.direction === 'in' ? 'client' : r.byAi ? 'ai' : 'staff', text, at });
    }
    return { turns, lastClientAt, seenIds, clientLast: rows[rows.length - 1]?.direction === 'in' };
  }

  private turnText(r: { text: string | null; transcript: string | null; deletedAt: Date | null; kinds: string[] }): string {
    if (r.deletedAt) return '[сообщение удалено]';
    const parts: string[] = [];
    for (const kind of r.kinds || []) {
      if (kind === 'audio') parts.push(r.transcript ? `[голосовое]: ${r.transcript}` : '[голосовое сообщение — не удалось распознать]');
      else parts.push(`[${KIND_TEXT[kind] || 'вложение'}]`);
    }
    if (r.text) parts.push(r.text);
    return parts.join(' ').trim();
  }

  /** Голосовые клиента без расшифровки — расшифровать (файл качается фоном, ждём его). */
  private async transcribePending(conversationId: string, since: Date | null): Promise<void> {
    const pending: { id: string }[] = await this.sessions.query(
      `SELECT m.id FROM direct_messages m
        WHERE m."conversationId" = $1 AND m.direction = 'in' AND m.transcript IS NULL AND m."deletedAt" IS NULL
          -- Голосовое, что Meta прислала позже ответа (со старым временем), — тоже.
          AND (m."sentAt" > COALESCE($2::timestamptz, 'epoch'::timestamptz) OR m."createdAt" > now() - interval '10 minutes')
          AND EXISTS (SELECT 1 FROM direct_attachments a WHERE a."messageId" = m.id AND a.kind = 'audio')
        ORDER BY m."sentAt" LIMIT 3`,
      [conversationId, since],
    );
    for (const { id } of pending) {
      try {
        const stored = await this.waitStored(id);
        if (!stored) continue;
        const opened = await this.files.open(stored);
        const ext = extname(stored) || '.m4a';
        const { text } = await transcribe(await readFile(opened.path), '', {
          prompt: CLIENT_SPEECH_PROMPT, filename: `voice${ext}`, mime: opened.type,
        });
        if (!text) continue;
        await this.sessions.query(`UPDATE direct_messages SET transcript = $2 WHERE id = $1`, [id, text.slice(0, 4000)]);
        await this.direct.refreshMessage(conversationId, id);
      } catch (e: any) {
        this.logger.warn(`Голосовое ${id} не расшифровано: ${e?.message || e}`);
      }
    }
  }

  private async waitStored(messageId: string): Promise<string | null> {
    const until = Date.now() + VOICE_WAIT_MS;
    for (;;) {
      const [row] = await this.sessions.query(
        `SELECT "storedName" FROM direct_attachments WHERE "messageId" = $1 AND kind = 'audio' ORDER BY "createdAt" LIMIT 1`,
        [messageId],
      );
      if (row?.storedName) return row.storedName;
      if (Date.now() > until) return null;
      await new Promise(r => setTimeout(r, VOICE_POLL_MS));
    }
  }

  // ─── Уведомления ─────────────────────────────────────────────────────

  private async notifyManager(
    managerId: string, conversationId: string, kind: 'lead' | 'silent',
    info: { who: string; phone: string | null; username: string | null; summary: string | null; reason: AiHandoverReason },
  ): Promise<void> {
    const link = `/direct?c=${conversationId}`;
    const contact = [info.phone, info.username ? `@${info.username}` : null].filter(Boolean).join(', ');
    const title = kind === 'lead' ? `Новый клиент из Instagram: ${info.who}` : `Вам передан чат в Директе: ${info.who}`;
    const message = kind === 'lead'
      ? [contact, info.summary, info.phone ? 'Позвоните клиенту' : 'Клиент не оставил номер — продолжите в Директе'].filter(Boolean).join(' · ')
      : 'Клиент не оставил номер — продолжите разговор в Директе';
    await this.notifications.create({
      userId: managerId, type: NotificationType.DIRECT_NEW_CHAT, title, message, link, data: { conversationId },
    }).catch(e => this.logger.warn(`Уведомление менеджеру не создано: ${e?.message || e}`));
    const lines = [
      `🤖 <b>${esc(title)}</b>`,
      contact ? `Контакт: ${esc(contact)}` : null,
      info.summary ? `Что хочет: ${esc(info.summary)}` : null,
      kind === 'lead' && info.phone ? 'Позвоните клиенту.' : 'Продолжите разговор в Директе.',
      `<a href="${frontBase()}${link}">Открыть чат</a>`,
    ].filter(Boolean);
    await this.telegram.sendToUser(managerId, lines.join('\n'));
  }

  private async founders(): Promise<{ id: string }[]> {
    return this.users.query(`SELECT id FROM users WHERE role = 'founder' AND "isActive" = true AND COALESCE("isBlocked", false) = false`);
  }

  private async signalFounders(title: string, message: string, link: string | null): Promise<void> {
    for (const f of await this.founders()) {
      await this.notifications.create({
        userId: f.id, type: NotificationType.DIRECT_MESSAGE, title, message, link: link ?? undefined,
      } as any).catch(e => this.logger.warn(`Сигнал основателю не создан: ${e?.message || e}`));
      await this.telegram.sendToUser(f.id,
        `🤖 <b>${esc(title)}</b>\n${esc(message)}${link ? `\n<a href="${frontBase()}${link}">Открыть</a>` : ''}`);
    }
  }

  /** Состояние ИИ для настроек; сбой — сигнал основателю не чаще раза в час. */
  private async markStatus(ok: boolean, error?: string): Promise<void> {
    const row = await this.settings.findOne({ where: { key: STATUS_KEY } });
    const prev: any = row?.value ?? {};
    if (ok) {
      if (prev.ok === true) return;
      await this.settings.save({ key: STATUS_KEY, value: { ok: true, error: null, at: new Date().toISOString(), alertedAt: prev.alertedAt ?? null } } as any);
      return;
    }
    const alertedAt = prev.alertedAt ? new Date(prev.alertedAt).getTime() : 0;
    const alert = Date.now() - alertedAt > FAILURE_ALERT_EVERY_MS;
    await this.settings.save({
      key: STATUS_KEY,
      value: { ok: false, error: error ?? null, at: new Date().toISOString(), alertedAt: alert ? new Date().toISOString() : prev.alertedAt ?? null },
    } as any);
    if (alert) {
      await this.signalFounders('ИИ-ассистент Директа не отвечает', `${error || 'сбой ИИ'}. Клиентов сразу получают менеджеры.`, '/direct');
    }
  }

  // ─── Настройки ───────────────────────────────────────────────────────

  async loadSettings(): Promise<AiSettings> {
    if (this.settingsCache && Date.now() - this.settingsCache.at < 30_000) return this.settingsCache.value;
    const row = await this.settings.findOne({ where: { key: SETTINGS_KEY } });
    const v: any = row?.value ?? {};
    const value: AiSettings = {
      accounts: v.accounts && typeof v.accounts === 'object' ? v.accounts : {},
      about: typeof v.about === 'string' && v.about.trim() ? v.about : DEFAULT_ABOUT,
    };
    this.settingsCache = { at: Date.now(), value };
    return value;
  }

  private assertTop(user: User): void {
    if (!isTop(user)) throw new ForbiddenException('Настройки ИИ — у основателя и администратора');
  }

  async getSettings(user: User) {
    this.assertTop(user);
    const settings = await this.loadSettings();
    const accounts = (await this.instagram.accounts()).filter(a => a.accountId);
    const status: any = (await this.settings.findOne({ where: { key: STATUS_KEY } }))?.value ?? {};
    return {
      accounts: accounts.map(a => ({
        accountId: a.accountId as string,
        username: a.username,
        primary: a.primary,
        enabled: !!settings.accounts[a.accountId as string]?.enabled,
      })),
      about: settings.about,
      defaultAbout: DEFAULT_ABOUT,
      hasKey: !!String(process.env.OPENAI_API_KEY || '').trim(),
      status: { ok: status.ok ?? null, error: status.error ?? null, at: status.at ?? null },
    };
  }

  async saveSettings(user: User, dto: { accountId?: string; enabled?: boolean; about?: string }) {
    this.assertTop(user);
    const current = await this.loadSettings();
    const next: AiSettings = { accounts: { ...current.accounts }, about: current.about };
    if (dto.accountId !== undefined) {
      const known = (await this.instagram.accounts()).some(a => a.accountId === dto.accountId);
      if (!known) throw new NotFoundException('Аккаунт Instagram не подключён');
      next.accounts[dto.accountId] = { enabled: !!dto.enabled };
    }
    if (dto.about !== undefined) {
      const about = String(dto.about).trim().slice(0, MAX_ABOUT);
      next.about = about || DEFAULT_ABOUT;
    }
    await this.settings.save({ key: SETTINGS_KEY, value: next } as any);
    this.settingsCache = null;
    // Выключили — разговоры ИИ этого аккаунта отдаются людям сразу, с уведомлением.
    if (dto.accountId !== undefined && !dto.enabled) {
      for (const id of await this.activeSessionsOf(dto.accountId)) await this.stop(id, 'disabled');
    }
    return this.getSettings(user);
  }

  /** Журнал передач: кто, кому, почему, когда. */
  async handoversLog(user: User, limit = 30) {
    this.assertTop(user);
    const rows: any[] = await this.sessions.query(
      `SELECT h.id, h."conversationId", h."leadId", h.reason, h.direction, h.topic, h."onShift", h."createdAt",
              h."contactedAt", h."alertedAt", u.name AS manager, c."contactName", c."contactUsername", l.name AS lead
         FROM direct_ai_handovers h
         LEFT JOIN users u ON u.id = h."managerId"
         LEFT JOIN direct_conversations c ON c.id = h."conversationId"
         LEFT JOIN client_leads l ON l.id = h."leadId"
        ORDER BY h."createdAt" DESC LIMIT $1`,
      [Math.min(Math.max(Number(limit) || 30, 1), 100)],
    );
    return rows.map(r => ({
      id: r.id,
      conversationId: r.conversationId,
      client: r.contactName || (r.contactUsername ? `@${r.contactUsername}` : 'Клиент'),
      manager: r.manager ?? null,
      lead: r.leadId ? { id: r.leadId, name: r.lead } : null,
      reason: r.reason,
      reasonText: REASON_TEXT[r.reason as AiHandoverReason] ?? r.reason,
      topic: r.topic,
      onShift: r.onShift,
      at: r.createdAt,
      contactedAt: r.contactedAt,
      alertedAt: r.alertedAt,
    }));
  }
}
