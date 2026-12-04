/**
 * «Личное развитие» в игре (владелец, 05.12.2026).
 *
 * Сотрудник ставит себе цель развития — личную («читать 20 минут», «спорт»)
 * или по бизнесу («изучить рекламу Instagram»). Основатель одобряет или
 * отклоняет с причиной; у самого основателя цель сразу активна. Дальше каждый
 * день «сделал сегодня» — одна отметка в день на цель, только за сегодня по
 * Душанбе. От отметок растёт дом цели (goalStage), на targetDays-й отметке —
 * флаг: цель выполнена.
 *
 * Опыт: +5 за отметку, +50 за выполненную цель — строкой в общую game_events,
 * тем же форматом, что пишет GameStoreService (userId, actorId, kind, amount,
 * text, meta). Название цели в событие не пишется: лента города его не увидит.
 *
 * «Кабинет CEO» (смотрели 05.12.2026): привычек и ежедневных отметок там нет —
 * только недельный чек-ин с индексом развития (часы обучения, ментор,
 * рефлексия, энергия, сон) и серия недель подряд (checkinStreak). Отсюда взята
 * идея серии — dayStreak, её дневной аналог. Данные CEO не переиспользуются:
 * там часы за неделю, а опыт основателя за недели CEO игра уже начисляет сама.
 *
 * Приватность: свою цель видит автор и основатель; остальным — только число
 * домов развития (houseCounts), без названий.
 */
import {
  BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit, Optional,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { clearResponseCache } from '../../common/response-cache';
import { escapeHtml } from '../../common/html-escape';
import { AppGateway } from '../gateway/app.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification.entity';
import { TelegramService } from '../telegram/telegram.service';
import { addDays, todayDushanbe } from '../goals/goals.logic';
import { canManageGame, canSeeGame, GAME_FORBIDDEN } from './game-access';
import type { GameUser } from './game-access';
import { firstName } from './game.logic';
import { GAME_GOALS_DDL } from './game-goals.ddl';
import { GOAL_LIMITS, GOAL_XP } from './game-goals.types';
import type {
  Goal, GoalCreateInput, GoalHouseCount, GoalKind, GoalStage, GoalStatus, GoalsView,
} from './game-goals.types';

// ─── Чистая логика (тесты — game-goals.spec.ts) ───────────────────────────

export interface GoalsViewer extends GameUser {
  id: string;
  name?: string | null;
}

/** Отказ: код ответа и текст человеку. null — можно. */
export type GoalDenial = { status: 400 | 403 | 404; text: string } | null;

export const GOAL_TEXTS = {
  notOwner: 'Отмечать может только автор цели',
  pending: 'Цель ждёт одобрения основателя — отмечать можно после него',
  rejected: 'Цель отклонена — поставьте новую',
  archived: 'Цель в архиве',
  done: 'Цель уже выполнена — на доме флаг',
  checkedToday: 'Сегодня уже отмечено — до завтра',
  decided: 'Цель уже решена',
  notFound: 'Цель не найдена',
  archiveForbidden: 'Убрать цель может автор или основатель',
} as const;

const OPEN_STATUSES: GoalStatus[] = ['pending', 'active'];

/**
 * Стадия дома: 0 — участок (нет отметок), 5 — флаг (отметок ≥ targetDays);
 * между ними 1–4 (фундамент, стены, крыша, почти готово) — по четвертям пути.
 */
export function goalStage(checkins: number, targetDays: number): GoalStage {
  const n = Math.max(0, Math.floor(Number(checkins) || 0));
  const t = Math.max(1, Math.floor(Number(targetDays) || 1));
  if (n <= 0) return 0;
  if (n >= t) return 5;
  return (1 + Math.floor((4 * n) / t)) as GoalStage;
}

/** Дней подряд: от сегодня (если отмечено) или от вчера — назад, пока отмечено. */
export function dayStreak(days: Iterable<string>, today: string): number {
  const set = new Set(days);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/** Проверка и чистка новой цели: пробелы схлопнуты, длина — в символах. */
export function cleanGoalInput(raw: unknown): { value: GoalCreateInput } | { error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = String(r.title ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return { error: 'Напишите цель — например, «читать 20 минут»' };
  if (Array.from(title).length > GOAL_LIMITS.titleMax) return { error: `Цель — не длиннее ${GOAL_LIMITS.titleMax} символов` };
  const kind = r.kind;
  if (kind !== 'personal' && kind !== 'business') return { error: 'Вид цели: личная или по бизнесу' };
  const days = Number(r.targetDays);
  if (!Number.isInteger(days) || days < GOAL_LIMITS.daysMin || days > GOAL_LIMITS.daysMax) {
    return { error: `Срок цели — от ${GOAL_LIMITS.daysMin} до ${GOAL_LIMITS.daysMax} дней` };
  }
  return { value: { title, kind: kind as GoalKind, targetDays: days } };
}

/** Причина отказа: пустая — null, длинная — обрезана. */
export function cleanReason(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return s ? Array.from(s).slice(0, GOAL_LIMITS.reasonMax).join('') : null;
}

/** Лимит: открытых (ждут одобрения + активных) целей у человека — не больше 3. */
export function openLimitError(openCount: number): string | null {
  return openCount >= GOAL_LIMITS.maxOpen
    ? `Уже ${GOAL_LIMITS.maxOpen} цели в работе — выполните или уберите одну, чтобы поставить новую`
    : null;
}

/** Цель основателя сразу активна, остальных — ждёт одобрения. */
export function initialStatus(user: GameUser | null | undefined): GoalStatus {
  return canManageGame(user) ? 'active' : 'pending';
}

/** Отметить «сделал сегодня»: только автор, только активная, раз в день. */
export function checkinDenial(goal: { userId: string; status: GoalStatus }, userId: string, checkedToday: boolean): GoalDenial {
  if (goal.userId !== userId) return { status: 403, text: GOAL_TEXTS.notOwner };
  if (goal.status !== 'active') {
    const text = goal.status === 'pending' ? GOAL_TEXTS.pending
      : goal.status === 'done' ? GOAL_TEXTS.done
        : goal.status === 'rejected' ? GOAL_TEXTS.rejected : GOAL_TEXTS.archived;
    return { status: 400, text };
  }
  if (checkedToday) return { status: 400, text: GOAL_TEXTS.checkedToday };
  return null;
}

/** Одобрить или отклонить: только основатель (не через «Войти как») и только ждущую. */
export function decideDenial(user: GameUser | null | undefined, goal: { status: GoalStatus } | null): GoalDenial {
  if (!canManageGame(user)) return { status: 403, text: GAME_FORBIDDEN };
  if (!goal) return { status: 404, text: GOAL_TEXTS.notFound };
  if (goal.status !== 'pending') return { status: 400, text: GOAL_TEXTS.decided };
  return null;
}

/** Убрать в архив: автор или основатель; уже убранную — нет. */
export function archiveDenial(user: GoalsViewer | null | undefined, goal: { userId: string; status: GoalStatus } | null): GoalDenial {
  if (!goal) return { status: 404, text: GOAL_TEXTS.notFound };
  if (!user?.id || (goal.userId !== user.id && !canManageGame(user))) return { status: 403, text: GOAL_TEXTS.archiveForbidden };
  if (goal.status === 'archived') return { status: 400, text: GOAL_TEXTS.archived };
  return null;
}

/** Строка базы → Goal для API. days — дни отметок этой цели (YYYY-MM-DD). */
export function toGoal(row: GoalRow, days: string[], today: string): Goal {
  const checkins = days.length;
  return {
    id: row.id,
    userId: row.userId,
    userName: firstName(row.userName) || 'Сотрудник',
    title: row.title,
    kind: row.kind === 'business' ? 'business' : 'personal',
    targetDays: row.targetDays,
    status: row.status,
    checkins,
    checkedToday: days.includes(today),
    streak: dayStreak(days, today),
    stage: goalStage(checkins, row.targetDays),
    createdAt: row.createdAt,
    approvedAt: row.approvedAt,
    reason: row.reason,
  };
}

export interface GoalRow {
  id: string;
  userId: string;
  userName: string | null;
  title: string;
  kind: string;
  targetDays: number;
  status: GoalStatus;
  reason: string | null;
  createdAt: string;
  approvedAt: string | null;
}

// ─── Сервис ───────────────────────────────────────────────────────────────

const STATUSES: GoalStatus[] = ['pending', 'active', 'done', 'rejected', 'archived'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK = '/game/me';

/** UPDATE … RETURNING у драйвера pg через TypeORM приходит [rows, count]; SELECT — rows. */
function rowsOf(r: any): any[] {
  if (Array.isArray(r) && r.length === 2 && Array.isArray(r[0]) && typeof r[1] === 'number') return r[0];
  return Array.isArray(r) ? r : [];
}
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const iso = (v: unknown): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
};

const GOAL_SELECT = `
  SELECT g.id::text AS id, g."userId"::text AS "userId", u.name AS "userName", g.title, g.kind,
         g."targetDays"::int AS "targetDays", g.status, g.reason, g."createdAt", g."approvedAt"
    FROM game_goals g
    LEFT JOIN users u ON u.id = g."userId"`;
const GOAL_ORDER = `
  ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 WHEN 'done' THEN 2 ELSE 3 END, g."createdAt" DESC`;

function denied(d: GoalDenial): never {
  const text = d?.text || GAME_FORBIDDEN;
  if (d?.status === 404) throw new NotFoundException(text);
  if (d?.status === 403) throw new ForbiddenException(text);
  throw new BadRequestException(text);
}

@Injectable()
export class GameGoalsService implements OnModuleInit {
  private readonly logger = new Logger(GameGoalsService.name);

  constructor(
    private ds: DataSource,
    @Optional() private gateway?: AppGateway,
    @Optional() private notifications?: NotificationsService,
    @Optional() private telegram?: TelegramService,
  ) {}

  /** Схема — как у GameService: идемпотентно, сбой не роняет сервер. */
  async onModuleInit() {
    for (const sql of GAME_GOALS_DDL) {
      await this.ds.query(sql).catch((e: any) => this.logger.warn(`game goals DDL failed: ${String(e?.message || e).slice(0, 200)}`));
    }
  }

  /** Сейчас — отдельным методом, чтобы тесты могли зафиксировать день. */
  protected now(): Date {
    return new Date();
  }

  private today(): string {
    return todayDushanbe(this.now());
  }

  private assertMember(user: GoalsViewer | null | undefined): asserts user is GoalsViewer {
    if (!canSeeGame(user)) throw new ForbiddenException('Игра доступна активным сотрудникам');
  }

  // ── Чтение ──────────────────────────────────────────────────────────

  /** GET /game/goals: свои цели; основателю — ещё чужие на одобрение. */
  async list(user: GoalsViewer): Promise<GoalsView> {
    this.assertMember(user);
    const [mine, toApprove] = await Promise.all([
      this.rows(
        `g."userId" = $1 AND (g.status IN ('pending', 'active', 'done')
           OR (g.status = 'rejected' AND g."updatedAt" > now() - interval '30 days'))`,
        [user.id],
      ),
      canManageGame(user) ? this.rows(`g.status = 'pending' AND g."userId" <> $1`, [user.id]) : Promise.resolve([]),
    ]);
    const days = await this.daysOf([...mine, ...toApprove].map(r => r.id));
    const today = this.today();
    return {
      mine: mine.map(r => toGoal(r, days[r.id] || [], today)),
      toApprove: toApprove.map(r => toGoal(r, days[r.id] || [], today)),
    };
  }

  /**
   * Для главного города: число домов развития по людям — без названий целей.
   * userIds не передан — по всем. Сбой базы — пусто, город не падает.
   */
  async houseCounts(userIds?: string[]): Promise<Record<string, GoalHouseCount>> {
    const ids = Array.isArray(userIds) ? [...new Set(userIds.filter(x => typeof x === 'string' && UUID_RE.test(x)))] : null;
    if (ids && !ids.length) return {};
    try {
      const r: any[] = await this.ds.query(
        `SELECT "userId"::text AS uid,
                COUNT(*) FILTER (WHERE status = 'active')::int AS building,
                COUNT(*) FILTER (WHERE status = 'done')::int AS built
           FROM game_goals
          WHERE status IN ('active', 'done') ${ids ? `AND "userId" = ANY($1::uuid[])` : ''}
          GROUP BY "userId"`,
        ids ? [ids] : [],
      );
      const out: Record<string, GoalHouseCount> = {};
      for (const x of rowsOf(r)) out[x.uid] = { building: num(x.building), built: num(x.built) };
      return out;
    } catch (e: any) {
      this.logger.warn(`game goals houseCounts failed: ${String(e?.message || e).slice(0, 200)}`);
      return {};
    }
  }

  // ── Изменения ───────────────────────────────────────────────────────

  /** POST /game/goals. Лимит открытых целей — под замком на человека (двойное нажатие). */
  async create(user: GoalsViewer, dto: unknown): Promise<Goal> {
    this.assertMember(user);
    const clean = cleanGoalInput(dto);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const { title, kind, targetDays } = clean.value;
    const status = initialStatus(user);
    const active = status === 'active';
    const id: string = await this.ds.transaction(async m => {
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`game_goals:${user.id}`]);
      const open = num(rowsOf(await m.query(
        `SELECT COUNT(*)::int AS n FROM game_goals WHERE "userId" = $1 AND status = ANY($2::text[])`,
        [user.id, OPEN_STATUSES]))[0]?.n);
      const err = openLimitError(open);
      if (err) throw new BadRequestException(err);
      const r = rowsOf(await m.query(
        `INSERT INTO game_goals ("userId", title, kind, "targetDays", status, "decidedBy", "approvedAt")
         VALUES ($1, $2, $3, $4, $5, $6, ${active ? 'now()' : 'NULL'}) RETURNING id::text AS id`,
        [user.id, title, kind, targetDays, status, active ? user.id : null]));
      return String(r[0]?.id || '');
    });
    if (!active) {
      const founders = (await this.founderIds()).filter(f => f !== user.id);
      const who = firstName(user.name) || 'Сотрудник';
      const what = kind === 'business' ? 'по бизнесу' : 'личная';
      for (const f of founders) {
        await this.notify(f, '🌱 Цель развития на одобрение', `${who}: «${title}» (${what}, ${targetDays} дн.). Одобрите или отклоните.`);
      }
      this.changed([user.id, ...founders]);
    } else {
      this.changed([user.id]);
    }
    return this.one(id);
  }

  async approve(user: GoalsViewer, id: string): Promise<Goal> {
    const goal = await this.head(id);
    const d = decideDenial(user, goal);
    if (d) denied(d);
    const r = rowsOf(await this.ds.query(
      `UPDATE game_goals SET status = 'active', "decidedBy" = $2, "approvedAt" = now(), reason = NULL, "updatedAt" = now()
        WHERE id = $1 AND status = 'pending' RETURNING "userId"::text AS "userId", title`,
      [id, user.id]));
    if (!r.length) denied({ status: 400, text: GOAL_TEXTS.decided });
    await this.notify(r[0].userId, '✅ Цель развития одобрена', `«${r[0].title}» — отмечайте каждый день «сделал сегодня», дом будет расти.`);
    this.changed([r[0].userId, user.id]);
    return this.one(id);
  }

  async reject(user: GoalsViewer, id: string, reason?: unknown): Promise<Goal> {
    const goal = await this.head(id);
    const d = decideDenial(user, goal);
    if (d) denied(d);
    const why = cleanReason(reason);
    const r = rowsOf(await this.ds.query(
      `UPDATE game_goals SET status = 'rejected', "decidedBy" = $2, reason = $3, "updatedAt" = now()
        WHERE id = $1 AND status = 'pending' RETURNING "userId"::text AS "userId", title`,
      [id, user.id, why]));
    if (!r.length) denied({ status: 400, text: GOAL_TEXTS.decided });
    await this.notify(r[0].userId, 'Цель развития не одобрена', `«${r[0].title}»${why ? `: ${why}` : ''}`);
    this.changed([r[0].userId, user.id]);
    return this.one(id);
  }

  /**
   * POST /game/goals/:id/checkin — «сделал сегодня». Под блокировкой цели:
   * отметка (второй раз за день не вставится — первичный ключ), +5 опыта;
   * на targetDays-й отметке — статус done, флаг и +50.
   */
  async checkin(user: GoalsViewer, id: string): Promise<Goal> {
    this.assertMember(user);
    const today = this.today();
    const res = await this.ds.transaction(async m => {
      const g = rowsOf(await m.query(
        `SELECT "userId"::text AS "userId", status, "targetDays"::int AS "targetDays"
           FROM game_goals WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!g) return { status: 404, text: GOAL_TEXTS.notFound } as GoalDenial;
      const d = checkinDenial({ userId: g.userId, status: g.status }, user.id, false);
      if (d) return d;
      const ins = rowsOf(await m.query(
        `INSERT INTO game_goal_checkins ("goalId", "userId", day) VALUES ($1, $2, $3::date)
         ON CONFLICT ("goalId", day) DO NOTHING RETURNING day`, [id, user.id, today]));
      if (!ins.length) return { status: 400, text: GOAL_TEXTS.checkedToday } as GoalDenial;
      await this.addXp(m, user.id, 'dev_checkin', GOAL_XP.checkin, 'Отметка развития', { goalId: id, day: today });
      const n = num(rowsOf(await m.query(
        `SELECT COUNT(*)::int AS n FROM game_goal_checkins WHERE "goalId" = $1`, [id]))[0]?.n);
      if (n >= num(g.targetDays)) {
        await m.query(`UPDATE game_goals SET status = 'done', "doneAt" = now(), "updatedAt" = now() WHERE id = $1`, [id]);
        await this.addXp(m, user.id, 'dev_done', GOAL_XP.done, 'Дом развития достроен', { goalId: id, targetDays: num(g.targetDays) });
      } else {
        await m.query(`UPDATE game_goals SET "updatedAt" = now() WHERE id = $1`, [id]);
      }
      return null;
    });
    if (res) denied(res);
    this.changed([user.id]);
    return this.one(id);
  }

  /** POST /game/goals/:id/archive — автор или основатель. */
  async archive(user: GoalsViewer, id: string): Promise<Goal> {
    this.assertMember(user);
    const d = archiveDenial(user, await this.head(id));
    if (d) denied(d);
    const r = rowsOf(await this.ds.query(
      `UPDATE game_goals SET status = 'archived', "updatedAt" = now()
        WHERE id = $1 AND status <> 'archived' RETURNING "userId"::text AS "userId"`, [id]));
    if (!r.length) denied({ status: 400, text: GOAL_TEXTS.archived });
    this.changed([r[0].userId, user.id]);
    return this.one(id);
  }

  // ── Внутреннее ──────────────────────────────────────────────────────

  private async rows(where: string, params: unknown[]): Promise<GoalRow[]> {
    const r: any[] = await this.ds.query(`${GOAL_SELECT} WHERE ${where} ${GOAL_ORDER} LIMIT 200`, params);
    return rowsOf(r).map(x => ({
      id: x.id,
      userId: x.userId,
      userName: x.userName ?? null,
      title: String(x.title || ''),
      kind: String(x.kind || 'personal'),
      targetDays: num(x.targetDays),
      status: (STATUSES.includes(x.status) ? x.status : 'pending') as GoalStatus,
      reason: x.reason ?? null,
      createdAt: iso(x.createdAt) || new Date(0).toISOString(),
      approvedAt: iso(x.approvedAt),
    }));
  }

  /** Статус и автор — для проверок прав до изменения. */
  private async head(id: string): Promise<{ userId: string; status: GoalStatus } | null> {
    const g = rowsOf(await this.ds.query(
      `SELECT "userId"::text AS "userId", status FROM game_goals WHERE id = $1`, [id]))[0];
    return g ? { userId: g.userId, status: g.status } : null;
  }

  private async one(id: string): Promise<Goal> {
    const [row] = await this.rows(`g.id = $1`, [id]);
    if (!row) throw new NotFoundException(GOAL_TEXTS.notFound);
    const days = await this.daysOf([id]);
    return toGoal(row, days[id] || [], this.today());
  }

  /** Дни отметок по целям — одним запросом. */
  private async daysOf(goalIds: string[]): Promise<Record<string, string[]>> {
    const ids = [...new Set(goalIds)];
    if (!ids.length) return {};
    const r: any[] = await this.ds.query(
      `SELECT "goalId"::text AS gid, to_char(day, 'YYYY-MM-DD') AS day
         FROM game_goal_checkins WHERE "goalId" = ANY($1::uuid[]) ORDER BY day`, [ids]);
    const out: Record<string, string[]> = {};
    for (const x of rowsOf(r)) (out[x.gid] ||= []).push(String(x.day));
    return out;
  }

  /** Опыт — строкой в game_events, тем же форматом, что GameStoreService.addEvent. */
  private async addXp(
    m: { query: (sql: string, params?: unknown[]) => Promise<any> },
    userId: string, kind: 'dev_checkin' | 'dev_done', amount: number, text: string, meta: Record<string, unknown>,
  ): Promise<void> {
    await m.query(
      `INSERT INTO game_events ("userId", "actorId", kind, amount, text, meta) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [userId, userId, kind, amount, text.slice(0, 300), JSON.stringify(meta)]);
  }

  private async founderIds(): Promise<string[]> {
    try {
      const r: any[] = await this.ds.query(
        `SELECT id::text AS id FROM users
          WHERE role::text = 'founder' AND "isActive" = true AND COALESCE("isBlocked", false) = false`);
      return rowsOf(r).map(x => String(x.id));
    } catch (e: any) {
      this.logger.warn(`game goals founders failed: ${String(e?.message || e).slice(0, 120)}`);
      return [];
    }
  }

  /** Колокольчик и Telegram, как у заявок игры (тип game_request); ошибка доставки не ломает действие. */
  private async notify(userId: string, title: string, message: string): Promise<void> {
    await this.notifications?.create({
      userId, type: NotificationType.GAME_REQUEST, title, message, link: LINK,
    }).catch((e: any) => this.logger.warn(`game goals bell failed: ${String(e?.message || e).slice(0, 120)}`));
    await this.telegram?.sendToUser(
      userId, `<b>${escapeHtml(title)}</b>\n\n${escapeHtml(message)}\n\n👉 ${this.telegram.appUrl}${LINK}`,
    ).catch((e: any) => this.logger.warn(`game goals telegram failed: ${String(e?.message || e).slice(0, 120)}`));
  }

  /** После изменения: сбросить кэш ответов (опыт в «Моём городе») и сообщить вкладкам. */
  private changed(userIds: (string | null | undefined)[]) {
    clearResponseCache();
    for (const id of [...new Set(userIds.filter((x): x is string => !!x))]) {
      try {
        this.gateway?.notifyUser(id, 'game:changed', { at: Date.now() });
      } catch (e: any) {
        this.logger.warn(`game:changed failed: ${String(e?.message || e).slice(0, 120)}`);
      }
    }
  }
}
