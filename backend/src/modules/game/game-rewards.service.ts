/**
 * «Игра» v3 — монеты и магазин наград без денег (05.12.2026, отзыв владельца п.11, 14, 15;
 * LOGIC.md §5). Формулы — game-rewards.logic.ts, схема — game-rewards.ddl.ts.
 *
 * Поток: сотрудник просит награду за монеты (монеты замораживаются) → основателю колокольчик
 * game_reward и Telegram → основатель вручает (когда) или отказывает (причина, монеты
 * вернулись) → сотруднику game_reward_decided. Пока заявка ждёт, автор может её отменить.
 * Публичные награды попадают в ленту главного города (game_events kind='reward').
 * Бонус монетами от основателя — game_events kind='coins' (1–100 монет, с причиной).
 *
 * Игра не пишет в CRM-деньги: ни «Финансов», ни зарплаты, ни KPI, ни «Смен». Выходной из
 * магазина основатель оформляет в «Сменах» сам.
 *
 * v3.1: заработанные монеты (за свой результат в срок, по ролям) и уровень — из ядра:
 * GameService.seasonCoins (те же правила, что в «Моём городе»). Ссылка — лениво через ModuleRef,
 * без цикла в DI; тесты подставляют свой источник: useXpSource. Результаты пересчитываются из
 * CRM и могут упасть — заработанные монеты не отнимаются (game_coin_peaks).
 *
 * Здания и декор в своём городе (владелец 05.12.2026, game_purchases): списание сразу, без
 * одобрения, под той же блокировкой человека, что и заявки, — баланс не уходит в минус, позиция
 * покупается один раз. Обмена монет на деньги нет (п.15): ни курса, ни сумм в ответах.
 *
 * Подключение к ядру (b1): в onModuleInit — GameService.registerRewards(rewardsHook()):
 * coins → CoinsView в /game/me; balances → people[].coins в /game/team; pendingClaims →
 * rewardClaims в team/world; catalog → rules.rewards; owned → купленное в «Моём городе» и
 * главном городе (без цен). REWARD_FEED_KINDS + rewardFeedItem (logic) — лента города.
 */
import { BadRequestException, ForbiddenException, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { clearResponseCache } from '../../common/response-cache';
import { escapeHtml } from '../../common/html-escape';
import { AppGateway } from '../gateway/app.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification.entity';
import { TelegramService } from '../telegram/telegram.service';
import { todayDushanbe, weekStart } from '../goals/goals.logic';
import { GAME_FORBIDDEN, canManageGame, canSeeGame } from './game-access';
import { GameDataService } from './game-data.service';
import { GAME_SETTING_KEYS, START_DATE } from './game-defaults';
import { firstName, gameNames } from './game.logic';
import { GAME_REWARDS_DDL, GAME_REWARD_NOTIFICATION_TYPES } from './game-rewards.ddl';
import {
  MY_CLAIMS_DAYS, REWARD_EVENT_KINDS, REWARD_SETTING_KEYS,
  buildCoinsView, buyBlock, claimBlock, claimView, coinBalance, coinsOf, coinsWord, normalizeCatalog,
  normalizeShop, ownedView,
  validateClaimNote, validateDecision, validateGrant, validateRewardCatalog, validateShopCatalog,
} from './game-rewards.logic';
import type { CoinGrantRow, CoinIncome, PurchaseRow, RewardClaimRow } from './game-rewards.logic';
import type { OwnedBuilding, ShopItem, ShopView } from './game-rewards.types';
import type { EarnedCoins, GameRewardsHook, GameViewer } from './game.service';
import type { CoinsView, OwnedHouseView, RewardClaim, RewardDef, RewardsView } from './game.types';

const TZ = 'Asia/Dushanbe';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 5000;

/** Откуда заработанные монеты и уровень: GameService.seasonCoins (v3.1). */
export interface RewardsXpSource {
  seasonCoins(userIds: string[]): Promise<Record<string, EarnedCoins>>;
}

/** Ядро игры: источник опыта и место, куда магазин регистрирует свой крючок. */
type GameCore = RewardsXpSource & { registerRewards(hook: GameRewardsHook | null): void };

/** v3.1: заработанные монеты (за результат в срок) и уровень. level null — неизвестен (проверка уровня не мешает). */
export interface EarnedInfo {
  /** Монеты за результат в срок за сезон. */
  coins: number;
  /** За эту неделю (пн–вс). */
  weekCoins?: number;
  level?: number | null;
}

type Querier = { query: (sql: string, params?: any[]) => Promise<any> };

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
/** UPDATE … RETURNING в TypeORM/pg приходит как [rows, count]. */
const rowsOf = (r: any): any[] => (Array.isArray(r) && r.length === 2 && Array.isArray(r[0]) && typeof r[1] === 'number' ? r[0] : Array.isArray(r) ? r : []);

const CLAIM_COLS = `c.id::text AS id, c."userId"::text AS "userId", c."rewardId", c."rewardName", c.icon, c.price,
  c.note, c.status, c.reason, c."when", c."decidedBy"::text AS "decidedBy", c."decidedAt", c."createdAt"`;
const RETURNING = `RETURNING id::text AS id, "userId"::text AS "userId", "rewardId", "rewardName", icon, price, note,
  status, reason, "when", "decidedBy"::text AS "decidedBy", "decidedAt", "createdAt"`;

@Injectable()
export class GameRewardsService implements OnModuleInit {
  private readonly logger = new Logger(GameRewardsService.name);
  private xpSource: RewardsXpSource | null = null;
  private v31At: Promise<string | null> | null = null;

  constructor(
    private ds: DataSource,
    private data: GameDataService,
    private gateway: AppGateway,
    @Optional() private moduleRef?: ModuleRef,
    @Optional() private notifications?: NotificationsService,
    @Optional() private telegram?: TelegramService,
  ) {}

  /** Схема — как миграция 1845: если миграция отстала, магазин не падает. Всё идемпотентно. */
  async onModuleInit() {
    for (const sql of GAME_REWARDS_DDL) {
      await this.ds.query(sql).catch((e: any) => this.logger.warn(`game rewards DDL failed: ${String(e?.message || e).slice(0, 200)}`));
    }
    try {
      const rows: Array<{ typname: string }> = await this.ds.query(
        `SELECT t.typname
           FROM pg_attribute a
           JOIN pg_class c ON c.oid = a.attrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
           JOIN pg_type t ON t.oid = a.atttypid AND t.typtype = 'e'
          WHERE c.relname = 'notifications' AND a.attname = 'type' AND NOT a.attisdropped`,
      );
      const type = rows?.[0]?.typname;
      if (type) {
        for (const v of GAME_REWARD_NOTIFICATION_TYPES) {
          await this.ds.query(`ALTER TYPE "${type}" ADD VALUE IF NOT EXISTS '${v}'`);
        }
      }
    } catch (e: any) {
      this.logger.warn(`notification types for game rewards failed: ${String(e?.message || e).slice(0, 200)}`);
    }
    await this.attachToGame();
  }

  /** GameService (b1) может передать себя явно; тесты — подставить свой источник опыта. */
  useXpSource(src: RewardsXpSource | null): void {
    this.xpSource = src;
  }

  /**
   * Крючок для GameService.registerRewards: сигнатуры ядра → методы магазина. v3.1: ядро передаёт
   * заработанные за результат монеты и уровень (по опыту); recent — поступления («+1 · рилс в срок»).
   */
  rewardsHook(): GameRewardsHook {
    return {
      coins: (userId: string, earned: EarnedCoins, recent?: CoinIncome[]) =>
        this.coinsFor(userId, { coins: num(earned?.coins), weekCoins: num(earned?.weekCoins), level: earned?.level ?? null },
          Array.isArray(recent) ? recent : undefined),
      balances: items => this.balances(Object.fromEntries((items || []).map(i => [String(i.userId), num(i.coins)]))),
      owned: ids => this.ownedMany(ids),
      pendingClaims: () => this.pendingClaims(),
      catalog: () => this.activeCatalog(),
    };
  }

  /** Подключиться к ядру: монеты в /game/me, people[].coins в /game/team, заявки, награды в правилах. */
  private async attachToGame(): Promise<void> {
    const game = await this.gameCore();
    if (!game) return;
    if (!this.xpSource) this.xpSource = game;
    try {
      game.registerRewards(this.rewardsHook());
    } catch (e: any) {
      this.logger.warn(`game rewards: registerRewards failed: ${String(e?.message || e).slice(0, 120)}`);
    }
  }

  /** GameService из модуля — лениво, через ModuleRef. */
  private async gameCore(): Promise<GameCore | null> {
    if (!this.moduleRef) return null;
    try {
      // Динамический импорт: game.service и этот файл не тянут друг друга статически.
      const mod = await import('./game.service');
      return (this.moduleRef.get(mod.GameService, { strict: false }) as GameCore | undefined) ?? null;
    } catch (e: any) {
      this.logger.warn(`game rewards: GameService not found: ${String(e?.message || e).slice(0, 120)}`);
      return null;
    }
  }

  // ─── Доступ ───────────────────────────────────────────────────────────

  private assertMember(user: GameViewer | null | undefined): asserts user is GameViewer {
    if (!canSeeGame(user)) throw new ForbiddenException('Игра доступна активным сотрудникам');
  }

  private assertFounder(user: GameViewer | null | undefined): asserts user is GameViewer {
    if (!canManageGame(user)) throw new ForbiddenException(GAME_FORBIDDEN);
    if (user?.impersonatorId) throw new ForbiddenException('Под «Войти как» награды не решаются');
  }

  private bad(e: any, fallback: string): never {
    throw new BadRequestException(String(e?.message || fallback));
  }

  // ─── Чтение для GameService (b1) ────────────────────────────────────────

  /** CoinsView человека по заработанному за сезон (для /game/me). Сбой базы — пустой вид, игра не падает. */
  async coinsFor(userId: string, earned: EarnedInfo, extra?: CoinIncome[]): Promise<CoinsView> {
    try {
      const [catalog, start, goals] = await Promise.all([this.catalog(), this.startDate(), this.goals()]);
      return await this.coinsView(this.ds, userId, earned, start, catalog, goals[userId] || null, extra);
    } catch (e: any) {
      this.logger.warn(`game coins failed: ${String(e?.message || e).slice(0, 160)}`);
      return { balance: 0, held: 0, earnedWeek: 0, recent: [], goal: null };
    }
  }

  /** Балансы монет по людям (для /game/team people[].coins): { userId: заработано за сезон } → { userId: баланс }. */
  async balances(earnedByUser: Record<string, number>): Promise<Record<string, number>> {
    const ids = Object.keys(earnedByUser || {});
    if (!ids.length) return {};
    try {
      const start = await this.startDate();
      const [sums, grants, peaks] = await Promise.all([
        this.sums(this.ds, ids, start), this.grants(this.ds, ids, start), this.peaks(earnedByUser, start),
      ]);
      return Object.fromEntries(ids.map(id => [id, coinBalance({
        earned: num(earnedByUser[id]),
        peak: peaks[id],
        granted: (grants[id] || []).reduce((s, g) => s + g.coins, 0),
        held: sums[id]?.held || 0,
        spent: sums[id]?.spent || 0,
      })]));
    } catch (e: any) {
      this.logger.warn(`game balances failed: ${String(e?.message || e).slice(0, 160)}`);
      return {};
    }
  }

  /** Заявки, ждущие решения основателя (для /game/team и /game/world rewardClaims). */
  async pendingClaims(): Promise<RewardClaim[]> {
    try {
      const [rows, names] = await Promise.all([this.claimRows({ status: 'pending' }), this.names()]);
      return rows.map(r => claimView(r, names));
    } catch (e: any) {
      this.logger.warn(`game pending claims failed: ${String(e?.message || e).slice(0, 160)}`);
      return [];
    }
  }

  /** Активные награды магазина (для /game/rules rewards). */
  async activeCatalog(): Promise<RewardDef[]> {
    try {
      return (await this.catalog()).filter(r => r.active);
    } catch {
      return [];
    }
  }

  // ─── GET /game/rewards ────────────────────────────────────────────────

  async view(user: GameViewer): Promise<RewardsView> {
    this.assertMember(user);
    const founder = canManageGame(user);
    const [catalog, start, goals, earned, mine, toReview, names] = await Promise.all([
      this.catalog(),
      this.startDate(),
      this.goals(),
      this.earnedOf(user, user.id),
      this.claimRows({ userId: user.id, sinceDays: MY_CLAIMS_DAYS }),
      founder ? this.claimRows({ status: 'pending' }) : Promise.resolve([] as RewardClaimRow[]),
      this.names(),
    ]);
    const [coins, used] = await Promise.all([
      this.coinsView(this.ds, user.id, earned, start, catalog, goals[user.id] || null),
      this.usedMonth(this.ds, user.id),
    ]);
    const level = earned.level ?? null;
    return {
      coins,
      catalog: catalog.filter(r => founder || r.active).map(r => {
        const why = claimBlock(r, { balance: coins.balance, level, usedMonth: used[r.id] || 0, founder });
        return { ...r, canClaim: !why, why };
      }),
      claims: mine.map(r => claimView(r, names)),
      toReview: toReview.map(r => claimView(r, names)),
    };
  }

  // ─── Сотрудник ────────────────────────────────────────────────────────

  /** POST /game/rewards/claim — заявка, монеты замораживаются; основателям колокольчик и Telegram. */
  async claim(user: GameViewer, body: { rewardId: string; note?: string }): Promise<RewardClaim> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» награду не попросить');
    if (canManageGame(user)) throw new BadRequestException('Награды получает команда — основатель их вручает');
    let note: string;
    try {
      note = validateClaimNote(body?.note);
    } catch (e: any) {
      this.bad(e, 'Неверное пожелание');
    }
    const [catalog, start] = await Promise.all([this.catalog(), this.startDate()]);
    const def = catalog.find(r => r.id === String(body?.rewardId || '') && r.active);
    if (!def) throw new BadRequestException('Такой награды нет в магазине');
    const earned = await this.earnedOf(user, user.id);
    const peak = (await this.peaks({ [user.id]: earned.coins }, start))[user.id];
    const row = await this.ds.transaction(async m => {
      // Одна трата человека за раз: двойное нажатие не потратит монеты дважды.
      await this.lockCoins(m, user.id);
      const [balance, used] = await Promise.all([this.balanceOf(m, user.id, earned, start, peak), this.usedMonth(m, user.id)]);
      const why = claimBlock(def, { balance, level: earned.level ?? null, usedMonth: used[def.id] || 0, founder: false });
      if (why) throw new BadRequestException(`Пока нельзя: ${why}`);
      const r = await m.query(
        `INSERT INTO game_reward_claims ("userId", "rewardId", "rewardName", icon, price, note)
         VALUES ($1, $2, $3, $4, $5, $6) ${RETURNING}`,
        [user.id, def.id, def.name, def.icon, def.price, note],
      );
      return rowsOf(r)[0] as RewardClaimRow | undefined;
    });
    if (!row) throw new BadRequestException('Заявка не сохранилась — попробуйте ещё раз');
    const users = (await this.data.activeUsers()) || [];
    const founders = users.filter(u => u.isFounder && u.id !== user.id).map(u => u.id);
    const who = firstName(user.name) || 'Сотрудник';
    for (const id of founders) {
      await this.notify(id, NotificationType.GAME_REWARD, '🎁 Заявка на награду',
        `${who}: «${def.name}» за ${def.price} ${coinsWord(def.price)}${note ? ` — «${note}»` : ''}. Вручите или откажите.`, '/game/team');
    }
    this.changed([user.id, ...founders]);
    return claimView(row, gameNames(users));
  }

  /** POST /game/rewards/claims/:id/cancel — автор, пока заявка ждёт; монеты возвращаются. */
  async cancel(user: GameViewer, id: string): Promise<RewardClaim> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» заявку не отменить');
    const r = await this.ds.query(
      `UPDATE game_reward_claims SET status = 'cancelled', "decidedAt" = now()
        WHERE id::text = $1 AND "userId"::text = $2 AND status = 'pending' ${RETURNING}`,
      [String(id || ''), user.id],
    );
    const row = rowsOf(r)[0] as RewardClaimRow | undefined;
    if (!row) await this.explainMissing(String(id || ''), user.id);
    this.changed([user.id]);
    return claimView(row!, await this.names());
  }

  /** POST /game/rewards/goal — цель-копилка; null — снять. */
  async setGoal(user: GameViewer, body: { rewardId: string | null }): Promise<CoinsView> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» цель не меняется');
    const rid = body?.rewardId ?? null;
    if (rid === null) {
      await this.ds.query(
        `UPDATE game_settings SET value = value - $1::text, "updatedAt" = now()
          WHERE key = $2 AND jsonb_typeof(value) = 'object'`,
        [user.id, REWARD_SETTING_KEYS.goals],
      );
    } else {
      const catalog = await this.catalog();
      if (!catalog.some(r => r.id === String(rid) && r.active)) throw new BadRequestException('Такой награды нет в магазине');
      await this.ds.query(
        `INSERT INTO game_settings (key, value, "updatedAt") VALUES ($1, jsonb_build_object($2::text, $3::text), now())
         ON CONFLICT (key) DO UPDATE
           SET value = (CASE WHEN jsonb_typeof(game_settings.value) = 'object' THEN game_settings.value ELSE '{}'::jsonb END)
                       || jsonb_build_object($2::text, $3::text),
               "updatedAt" = now()`,
        [REWARD_SETTING_KEYS.goals, user.id, String(rid)],
      );
    }
    this.changed([user.id]);
    return this.coinsFor(user.id, await this.earnedOf(user, user.id));
  }

  // ─── Основатель ───────────────────────────────────────────────────────

  /** POST /game/rewards/claims/:id/approve — вручить (когда); публичная награда — в ленту. */
  async approve(user: GameViewer, id: string, body?: { when?: string; reason?: string }): Promise<RewardClaim> {
    this.assertFounder(user);
    let when: string | null;
    try {
      when = validateDecision({ when: body?.when }).when;
    } catch (e: any) {
      this.bad(e, 'Неверная дата');
    }
    const row = await this.decide(String(id || ''), user.id, 'approved', { when, reason: null });
    const def = (await this.catalog()).find(r => r.id === row.rewardId);
    if (def?.public) {
      await this.addEvent({
        userId: row.userId, actorId: user.id, kind: REWARD_EVENT_KINDS.reward, amount: null, text: row.rewardName,
        meta: { claimId: row.id, rewardId: row.rewardId, icon: row.icon },
      }).catch((e: any) => this.logger.warn(`game reward feed failed: ${String(e?.message || e).slice(0, 120)}`));
    }
    await this.notify(row.userId, NotificationType.GAME_REWARD_DECIDED, '🎁 Награда ваша',
      `«${row.rewardName}»${when ? ` — ${when}` : ''}`, '/game/me');
    this.changed([user.id, row.userId]);
    return claimView(row, await this.names());
  }

  /** POST /game/rewards/claims/:id/reject — отказ с причиной; монеты возвращаются. */
  async reject(user: GameViewer, id: string, body?: { when?: string; reason?: string }): Promise<RewardClaim> {
    this.assertFounder(user);
    let reason: string | null;
    try {
      reason = validateDecision({ reason: body?.reason }).reason;
    } catch (e: any) {
      this.bad(e, 'Неверная причина');
    }
    const row = await this.decide(String(id || ''), user.id, 'rejected', { when: null, reason });
    await this.notify(row.userId, NotificationType.GAME_REWARD_DECIDED, 'Награду пока не вручили',
      `«${row.rewardName}»${reason ? `: ${reason}` : ''}. Монеты вернулись.`, '/game/me');
    this.changed([user.id, row.userId]);
    return claimView(row, await this.names());
  }

  /** PUT /game/rewards/catalog — весь каталог (до 30), без сумм денег. */
  async saveCatalog(user: GameViewer, items: unknown): Promise<RewardDef[]> {
    this.assertFounder(user);
    let list: RewardDef[];
    try {
      list = validateRewardCatalog(items);
    } catch (e: any) {
      this.bad(e, 'Неверный каталог');
    }
    await this.saveSetting(REWARD_SETTING_KEYS.catalog, list);
    this.changed([user.id]);
    return list;
  }

  /** POST /game/coins/grant — бонус монетами (1–100, с причиной); сотруднику колокольчик и Telegram. */
  async grant(user: GameViewer, body: { userId: string; coins: number; reason: string }): Promise<CoinsView> {
    this.assertFounder(user);
    let clean: { coins: number; reason: string };
    try {
      clean = validateGrant(body);
    } catch (e: any) {
      this.bad(e, 'Неверный бонус');
    }
    const targetId = String(body?.userId || '');
    if (targetId === user.id) throw new BadRequestException('Себе бонус не выдаётся');
    const users = (await this.data.activeUsers()) || [];
    const target = users.find(u => u.id === targetId);
    if (!target) throw new BadRequestException('Сотрудник не найден или отключён');
    await this.addEvent({
      userId: target.id, actorId: user.id, kind: REWARD_EVENT_KINDS.coins, amount: clean.coins, text: clean.reason,
      meta: { source: 'grant' },
    });
    await this.notify(target.id, NotificationType.GAME_REWARD_DECIDED, '🪙 Бонус от основателя',
      `+${clean.coins} ${coinsWord(clean.coins)}: «${clean.reason}»`, '/game/me');
    this.changed([user.id, target.id]);
    return this.coinsFor(target.id, await this.earnedOf(user, target.id));
  }

  // ─── Здания за монеты ─────────────────────────────────────────────────

  /** Купленные здания и декор человека — для «Моего города» (b1). Сбой базы — пусто. */
  async ownedBuildings(userId: string): Promise<OwnedBuilding[]> {
    try {
      return (await this.purchaseRows(this.ds, userId)).map(ownedView);
    } catch (e: any) {
      this.logger.warn(`game owned buildings failed: ${String(e?.message || e).slice(0, 160)}`);
      return [];
    }
  }

  /** v3.1: купленное многими (главный город) — одним запросом, без цен. Сбой базы — пусто. */
  async ownedMany(userIds: string[]): Promise<Record<string, OwnedHouseView[]>> {
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (!ids.length) return {};
    try {
      const r = await this.ds.query(
        `SELECT "userId"::text AS uid, "itemId", name, kind, style, "createdAt" FROM game_purchases
          WHERE "userId"::text = ANY($1::text[]) ORDER BY "createdAt" LIMIT ${MAX_ROWS}`,
        [ids],
      );
      const out: Record<string, OwnedHouseView[]> = {};
      for (const row of rowsOf(r) as (PurchaseRow & { uid: string })[]) {
        const o = ownedView(row);
        (out[String(row.uid)] ||= []).push({ itemId: o.itemId, name: o.name, kind: o.kind, styleKey: o.styleKey });
      }
      return out;
    } catch (e: any) {
      this.logger.warn(`game owned many failed: ${String(e?.message || e).slice(0, 160)}`);
      return {};
    }
  }

  /** GET /game/shop — каталог, купленное, баланс (без денег и курса). */
  async shop(user: GameViewer): Promise<ShopView> {
    this.assertMember(user);
    return this.shopView(user, await this.earnedOf(user, user.id));
  }

  /** POST /game/shop/buy — списание сразу, атомарно; не в минус, каждая позиция один раз. */
  async buy(user: GameViewer, body: { itemId: string }): Promise<ShopView> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» ничего не купить');
    const [catalog, start] = await Promise.all([this.shopCatalog(), this.startDate()]);
    const item = catalog.find(i => i.id === String(body?.itemId || '') && i.active);
    if (!item) throw new BadRequestException('Такого здания нет в магазине');
    const earned = await this.earnedOf(user, user.id);
    const peak = (await this.peaks({ [user.id]: earned.coins }, start))[user.id];
    await this.ds.transaction(async m => {
      await this.lockCoins(m, user.id);
      const [balance, rows] = await Promise.all([this.balanceOf(m, user.id, earned, start, peak), this.purchaseRows(m, user.id)]);
      const why = buyBlock(item, { balance, owned: rows.some(r => r.itemId === item.id) });
      if (why) throw new BadRequestException(`Пока нельзя: ${why}`);
      const r = await m.query(
        `INSERT INTO game_purchases ("userId", "itemId", name, kind, style, price) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ("userId", "itemId") DO NOTHING RETURNING id::text AS id`,
        [user.id, item.id, item.name, item.kind, item.styleKey, item.price],
      );
      if (!rowsOf(r)[0]) throw new BadRequestException('Пока нельзя: уже есть в вашем городе');
    });
    this.changed([user.id]);
    return this.shopView(user, earned);
  }

  /** PUT /game/shop/catalog { buildings } — весь каталог зданий (до 40), без сумм денег → ShopView. */
  async saveShop(user: GameViewer, items: unknown): Promise<ShopView> {
    this.assertFounder(user);
    let list: ShopItem[];
    try {
      list = validateShopCatalog(items);
    } catch (e: any) {
      this.bad(e, 'Неверный каталог');
    }
    await this.saveSetting(REWARD_SETTING_KEYS.shop, list);
    this.changed([user.id]);
    return this.shopView(user, await this.earnedOf(user, user.id));
  }

  // ─── Внутреннее ───────────────────────────────────────────────────────

  /** Все траты человека (награды, здания) — под одной блокировкой в транзакции. */
  private async lockCoins(m: Querier, userId: string): Promise<void> {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`game_reward:${userId}`]);
  }

  /** Баланс внутри транзакции: peak читают заранее (вне транзакции — его запись не должна её сорвать). */
  private async balanceOf(q: Querier, userId: string, earned: EarnedInfo, start: string, peak?: number): Promise<number> {
    const [sums, grants] = await Promise.all([this.sums(q, [userId], start), this.grants(q, [userId], start)]);
    return coinBalance({
      earned: num(earned?.coins),
      peak,
      granted: (grants[userId] || []).reduce((s, g) => s + g.coins, 0),
      held: sums[userId]?.held || 0,
      spent: sums[userId]?.spent || 0,
    });
  }

  private async shopView(user: GameViewer, earned: EarnedInfo): Promise<ShopView> {
    const founder = canManageGame(user);
    const [catalog, start, rows] = await Promise.all([this.shopCatalog(), this.startDate(), this.purchaseRows(this.ds, user.id)]);
    const peak = (await this.peaks({ [user.id]: num(earned?.coins) }, start))[user.id];
    const balance = await this.balanceOf(this.ds, user.id, earned, start, peak);
    const owned = rows.map(r => r.itemId);
    const mine = new Set(owned);
    return {
      buildings: catalog.filter(i => founder || i.active).map(i => {
        const why = buyBlock(i, { balance, owned: mine.has(i.id) });
        return { ...i, owned: mine.has(i.id), canBuy: !why, why };
      }),
      owned,
      balance,
    };
  }

  private async purchaseRows(q: Querier, userId: string): Promise<PurchaseRow[]> {
    const r = await q.query(
      `SELECT "itemId", name, kind, style, "createdAt" FROM game_purchases
        WHERE "userId"::text = $1 ORDER BY "createdAt" LIMIT 200`,
      [userId],
    );
    return rowsOf(r) as PurchaseRow[];
  }

  private async shopCatalog(): Promise<ShopItem[]> {
    return normalizeShop(await this.setting(REWARD_SETTING_KEYS.shop));
  }

  private async saveSetting(key: string, value: unknown): Promise<void> {
    await this.ds.query(
      `INSERT INTO game_settings (key, value, "updatedAt") VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`,
      [key, JSON.stringify(value)],
    );
  }

  /** Атомарно: только pending; иначе понятная ошибка. */
  private async decide(id: string, by: string, status: 'approved' | 'rejected', d: { when: string | null; reason: string | null }): Promise<RewardClaimRow> {
    const r = await this.ds.query(
      `UPDATE game_reward_claims SET status = $2, "when" = $3, reason = $4, "decidedBy" = $5, "decidedAt" = now()
        WHERE id::text = $1 AND status = 'pending' ${RETURNING}`,
      [id, status, d.when, d.reason, by],
    );
    const row = rowsOf(r)[0] as RewardClaimRow | undefined;
    if (!row) await this.explainMissing(id, null);
    return row!;
  }

  /** Заявки нет / чужая / уже решена — всегда исключение. */
  private async explainMissing(id: string, ownerId: string | null): Promise<never> {
    const r = await this.ds.query(`SELECT "userId"::text AS "userId", status FROM game_reward_claims WHERE id::text = $1`, [id]);
    const row = rowsOf(r)[0];
    if (!row) throw new BadRequestException('Заявка не найдена');
    if (ownerId && row.userId !== ownerId) throw new ForbiddenException('Отменить может только автор заявки');
    throw new BadRequestException('По заявке уже решили');
  }

  private async coinsView(
    q: Querier, userId: string, earned: EarnedInfo, start: string, catalog: RewardDef[], goalId: string | null, extra?: CoinIncome[],
  ): Promise<CoinsView> {
    const [sums, grants, peaks] = await Promise.all([
      this.sums(q, [userId], start), this.grants(q, [userId], start), this.peaks({ [userId]: num(earned?.coins) }, start),
    ]);
    return buildCoinsView({
      earned: num(earned?.coins),
      peak: peaks[userId],
      weekEarned: num(earned?.weekCoins),
      level: earned?.level ?? null,
      grants: grants[userId] || [],
      held: sums[userId]?.held || 0,
      spent: sums[userId]?.spent || 0,
      weekStart: weekStart(todayDushanbe(new Date())),
      catalog,
      goalId,
      extra,
    });
  }

  /**
   * v3.1: заработанные монеты и уровень — из ядра (GameService.seasonCoins, те же правила, что в
   * «Моём городе»). Чужие — только основателю. Нет источника или сбой — 0.
   */
  private async earnedOf(viewer: GameViewer, userId: string): Promise<EarnedInfo> {
    const zero: EarnedInfo = { coins: 0, weekCoins: 0, level: null };
    if (userId !== viewer.id && !canManageGame(viewer)) return zero;
    const src = await this.source();
    if (!src) return zero;
    try {
      const e = (await src.seasonCoins([userId]))?.[userId];
      return e ? { coins: num(e.coins), weekCoins: num(e.weekCoins), level: e.level ?? null } : zero;
    } catch (e: any) {
      this.logger.warn(`game rewards earned failed: ${String(e?.message || e).slice(0, 160)}`);
      return zero;
    }
  }

  private async source(): Promise<RewardsXpSource | null> {
    if (!this.xpSource) this.xpSource = await this.gameCore();
    return this.xpSource;
  }

  private async setting(key: string): Promise<any> {
    const r = await this.ds.query(`SELECT value FROM game_settings WHERE key = $1`, [key]);
    return rowsOf(r)[0]?.value;
  }

  private async catalog(): Promise<RewardDef[]> {
    return normalizeCatalog(await this.setting(REWARD_SETTING_KEYS.catalog));
  }

  private async goals(): Promise<Record<string, string>> {
    const v = await this.setting(REWARD_SETTING_KEYS.goals);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }

  /** Начало сезона — как GameService.config: сохранённая дата или START_DATE. */
  private async startDate(): Promise<string> {
    const v = await this.setting(GAME_SETTING_KEYS.start);
    const d = v?.startDate;
    return typeof d === 'string' && DAY_RE.test(d) ? d : START_DATE;
  }

  /** held — заявки на награды ждут решения (любой давности); spent — вручено и куплено с начала сезона. */
  private async sums(q: Querier, ids: string[], start: string): Promise<Record<string, { held: number; spent: number }>> {
    const since = `("createdAt" AT TIME ZONE '${TZ}')::date >= $2::date`;
    const r = await q.query(
      `SELECT uid, COALESCE(SUM(held), 0)::int AS held, COALESCE(SUM(spent), 0)::int AS spent
         FROM (
           SELECT "userId"::text AS uid,
                  CASE WHEN status = 'pending' THEN price ELSE 0 END AS held,
                  CASE WHEN status = 'approved' AND ${since} THEN price ELSE 0 END AS spent
             FROM game_reward_claims WHERE "userId"::text = ANY($1::text[])
           UNION ALL
           SELECT "userId"::text, 0, CASE WHEN ${since} THEN price ELSE 0 END
             FROM game_purchases WHERE "userId"::text = ANY($1::text[])
         ) s
        GROUP BY uid`,
      [ids, start],
    );
    return Object.fromEntries(rowsOf(r).map((x: any) => [String(x.uid), { held: num(x.held), spent: num(x.spent) }]));
  }

  /**
   * Монеты из опыта, которые уже не отнять (game_coin_peaks, на сезон): читаем память и поднимаем
   * её, если опыт вырос. Опыт упал (задачу переоткрыли, карточку сняли) — память остаётся.
   * Только вне транзакций трат; сбой — пусто (тогда считаем по текущему опыту).
   */
  private async peaks(earnedByUser: Record<string, number>, start: string): Promise<Record<string, number>> {
    const ids = Object.keys(earnedByUser || {});
    if (!ids.length) return {};
    let peak: Record<string, number> = {};
    // v3.1: строки, записанные до перехода (память v3 «опыт ÷ 10»), не читаются и перезаписываются.
    const v31 = await this.coinsV31At();
    try {
      const r = await this.ds.query(
        `SELECT "userId"::text AS uid, coins FROM game_coin_peaks
          WHERE "userId"::text = ANY($1::text[]) AND "seasonStart" = $2::date
            AND ($3::timestamptz IS NULL OR "updatedAt" >= $3::timestamptz)`,
        [ids, start, v31],
      );
      peak = Object.fromEntries(rowsOf(r).map((x: any) => [String(x.uid), num(x.coins)]));
    } catch (e: any) {
      this.logger.warn(`game coin peaks failed: ${String(e?.message || e).slice(0, 160)}`);
      return {};
    }
    const up = ids.filter(id => coinsOf(earnedByUser[id]) > (peak[id] || 0));
    if (up.length) {
      // Сбой записи не теряет прочитанную память: считаем по ней и текущему опыту.
      await this.ds.query(
        `INSERT INTO game_coin_peaks ("userId", "seasonStart", coins)
         SELECT t.uid::uuid, $3::date, t.coins FROM unnest($1::text[], $2::int[]) AS t(uid, coins)
         ON CONFLICT ("userId") DO UPDATE
           SET "seasonStart" = EXCLUDED."seasonStart", coins = EXCLUDED.coins, "updatedAt" = now()
         WHERE game_coin_peaks."seasonStart" <> EXCLUDED."seasonStart" OR game_coin_peaks.coins < EXCLUDED.coins
            OR ($4::timestamptz IS NOT NULL AND game_coin_peaks."updatedAt" < $4::timestamptz)`,
        [up, up.map(id => coinsOf(earnedByUser[id])), start, v31],
      ).catch((e: any) => this.logger.warn(`game coin peaks save failed: ${String(e?.message || e).slice(0, 160)}`));
    }
    return peak;
  }

  /**
   * v3.1: момент перехода на монеты «за результат в срок» (game_settings, ставится один раз).
   * Память пиков старше него — от v3 (опыт ÷ 10) и завысила бы баланс. Сбой — null (как раньше).
   */
  private coinsV31At(): Promise<string | null> {
    if (!this.v31At) {
      const key = REWARD_SETTING_KEYS.coinsV31;
      this.v31At = (async () => {
        await this.ds.query(
          `INSERT INTO game_settings (key, value, "updatedAt") VALUES ($1, jsonb_build_object($2::text, $3::text), now())
           ON CONFLICT (key) DO NOTHING`,
          [key, 'at', new Date().toISOString()],
        );
        const at = (await this.setting(key))?.at;
        return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : null;
      })().catch((e: any) => {
        this.logger.warn(`game coins v3.1 mark failed: ${String(e?.message || e).slice(0, 160)}`);
        this.v31At = null;
        return null;
      });
    }
    return this.v31At;
  }

  /** Бонусы монетами от основателя с начала сезона. */
  private async grants(q: Querier, ids: string[], start: string): Promise<Record<string, CoinGrantRow[]>> {
    const r = await q.query(
      `SELECT "userId"::text AS uid, COALESCE(amount, 0)::float AS coins, text AS reason,
              to_char(("createdAt" AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day, "createdAt" AS at
         FROM game_events
        WHERE kind = '${REWARD_EVENT_KINDS.coins}' AND "userId"::text = ANY($1::text[])
          AND ("createdAt" AT TIME ZONE '${TZ}')::date >= $2::date
        ORDER BY "createdAt" DESC
        LIMIT ${MAX_ROWS}`,
      [ids, start],
    );
    const out: Record<string, CoinGrantRow[]> = {};
    for (const x of rowsOf(r)) {
      const at = x.at instanceof Date ? x.at.toISOString() : String(x.at || '');
      (out[String(x.uid)] ||= []).push({ coins: Math.max(0, Math.round(num(x.coins))), reason: x.reason ?? null, day: String(x.day || ''), at });
    }
    return out;
  }

  /** Сколько раз человек брал каждую награду в этом месяце (ждут + вручены). */
  private async usedMonth(q: Querier, userId: string): Promise<Record<string, number>> {
    const r = await q.query(
      `SELECT "rewardId", COUNT(*)::int AS n
         FROM game_reward_claims
        WHERE "userId"::text = $1 AND status IN ('pending', 'approved')
          AND ("createdAt" AT TIME ZONE '${TZ}') >= date_trunc('month', now() AT TIME ZONE '${TZ}')
        GROUP BY "rewardId"`,
      [userId],
    );
    return Object.fromEntries(rowsOf(r).map((x: any) => [String(x.rewardId), num(x.n)]));
  }

  private async claimRows(opts: { userId?: string; status?: 'pending'; sinceDays?: number }): Promise<RewardClaimRow[]> {
    const params: any[] = [];
    const where: string[] = [];
    if (opts.userId) {
      params.push(opts.userId);
      where.push(`c."userId"::text = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      where.push(`c.status = $${params.length}`);
    }
    if (opts.sinceDays) {
      params.push(Math.max(1, Math.floor(opts.sinceDays)));
      where.push(`c."createdAt" >= now() - make_interval(days => $${params.length}::int)`);
    }
    const r = await this.ds.query(
      `SELECT ${CLAIM_COLS}, u.name AS "userName", d.name AS "decidedByName"
         FROM game_reward_claims c
         LEFT JOIN users u ON u.id = c."userId"
         LEFT JOIN users d ON d.id = c."decidedBy"
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY c."createdAt" DESC
        LIMIT 200`,
      params,
    );
    return rowsOf(r) as RewardClaimRow[];
  }

  /** Имена игры (только имя; у тёзок — «Имя Ф.»). */
  private async names(): Promise<Map<string, string>> {
    return gameNames((await this.data.activeUsers()) || []);
  }

  private async addEvent(e: { userId: string; actorId: string; kind: string; amount: number | null; text: string; meta: Record<string, any> }): Promise<void> {
    await this.ds.query(
      `INSERT INTO game_events ("userId", "actorId", kind, amount, text, meta) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [e.userId, e.actorId, e.kind, e.amount, String(e.text || '').slice(0, 300), JSON.stringify(e.meta || {})],
    );
  }

  /** Колокольчик и Telegram; ошибка доставки не ломает действие. */
  private async notify(userId: string, type: NotificationType, title: string, message: string, link: string): Promise<void> {
    await this.notifications?.create({ userId, type, title, message, link })
      .catch((e: any) => this.logger.warn(`game reward bell failed: ${String(e?.message || e).slice(0, 120)}`));
    await this.telegram?.sendToUser(
      userId, `<b>${escapeHtml(title)}</b>\n\n${escapeHtml(message)}\n\n👉 ${this.telegram.appUrl}${link}`,
    ).catch((e: any) => this.logger.warn(`game reward telegram failed: ${String(e?.message || e).slice(0, 120)}`));
  }

  /** После изменения: сбросить кэш ответов (в т.ч. /game/me) и сообщить вкладкам. */
  private changed(userIds: (string | null | undefined)[]): void {
    clearResponseCache();
    for (const id of [...new Set(userIds.filter((x): x is string => !!x))]) {
      try {
        this.gateway.notifyUser(id, 'game:changed', { at: Date.now() });
      } catch (e: any) {
        this.logger.warn(`game:changed failed: ${String(e?.message || e).slice(0, 120)}`);
      }
    }
  }
}
