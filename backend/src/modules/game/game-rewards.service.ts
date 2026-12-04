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
 * Опыт берём из того же расчёта, что видит человек: GameService.me / team (b1). Ссылка —
 * лениво через ModuleRef, без цикла в DI. GameService может передать себя сам: useXpSource.
 *
 * Владелец 05.12.2026 — монеты общая валюта всех ролей, ещё два способа их потратить:
 *  - здания и декор в своём городе (game_purchases): списание сразу, без одобрения, под той же
 *    блокировкой человека, что и заявки, — баланс не уходит в минус, позиция покупается один раз;
 *  - обмен на реальный бонус по курсу основателя (game_settings 'coinRate', по умолчанию выключен):
 *    заявка замораживает монеты (не больше одной ожидающей, perMonth в месяц) → основателю
 *    колокольчик и Telegram → подтвердил (списано, «Бонус X с. будет выплачен») или отклонил
 *    (монеты вернулись). Ни в «Финансы», ни в зарплату, ни в ленту — платит основатель сам;
 *    курс и суммы видит только сам человек и основатель.
 *
 * Для b1 (GameService): coinsFor — CoinsView в /game/me; balances — people[].coins в /game/team;
 * pendingClaims — rewardClaims в team/world; activeCatalog — rules.rewards;
 * REWARD_FEED_KINDS + rewardFeedItem (logic) — лента города; ownedBuildings — купленное в «Моём городе».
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
  buildCoinsView, buyBlock, claimBlock, claimView, coinBalance, coinsWord, exchangeBlock, exchangeView, normalizeCatalog,
  normalizeRate, normalizeShop, ownedView, somFor,
  validateClaimNote, validateDecision, validateGrant, validateRate, validateRewardCatalog, validateShopCatalog,
} from './game-rewards.logic';
import type { CoinExchangeRow, CoinGrantRow, CoinIncome, PurchaseRow, RewardClaimRow } from './game-rewards.logic';
import type { CoinExchange, CoinRate, OwnedBuilding, ShopItem, ShopView } from './game-rewards.types';
import type { GameViewer } from './game.service';
import type { CoinsView, MyGameView, RewardClaim, RewardDef, RewardsView, TeamView } from './game.types';

const TZ = 'Asia/Dushanbe';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 5000;

/** Откуда опыт: GameService (b1) — me() для себя, team() основателю для других. */
export interface RewardsXpSource {
  me(user: GameViewer): Promise<MyGameView>;
  team(user: GameViewer): Promise<TeamView>;
}

/** Опыт сезона для монет. level null — неизвестен (проверка уровня тогда не мешает). */
export interface XpInfo {
  xp: number;
  weekXp?: number;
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
const EX_COLS = `x.id::text AS id, x."userId"::text AS "userId", x.coins, x.som, x.status, x.reason,
  x."decidedBy"::text AS "decidedBy", x."decidedAt", x."createdAt"`;
const EX_RETURNING = `RETURNING id::text AS id, "userId"::text AS "userId", coins, som, status, reason,
  "decidedBy"::text AS "decidedBy", "decidedAt", "createdAt"`;

@Injectable()
export class GameRewardsService implements OnModuleInit {
  private readonly logger = new Logger(GameRewardsService.name);
  private xpSource: RewardsXpSource | null = null;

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
  }

  /** GameService (b1) может передать себя явно; тесты — подставить свой источник опыта. */
  useXpSource(src: RewardsXpSource | null): void {
    this.xpSource = src;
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

  /** CoinsView человека по его опыту сезона (для /game/me). Сбой базы — пустой вид, игра не падает. */
  async coinsFor(userId: string, xp: XpInfo, extra?: CoinIncome[]): Promise<CoinsView> {
    try {
      const [catalog, start, goals] = await Promise.all([this.catalog(), this.startDate(), this.goals()]);
      return await this.coinsView(this.ds, userId, xp, start, catalog, goals[userId] || null, extra);
    } catch (e: any) {
      this.logger.warn(`game coins failed: ${String(e?.message || e).slice(0, 160)}`);
      return { balance: 0, held: 0, earnedWeek: 0, recent: [], goal: null };
    }
  }

  /** Балансы монет по людям (для /game/team people[].coins): { userId: опыт сезона } → { userId: монеты }. */
  async balances(xpByUser: Record<string, number>): Promise<Record<string, number>> {
    const ids = Object.keys(xpByUser || {});
    if (!ids.length) return {};
    try {
      const start = await this.startDate();
      const [sums, grants] = await Promise.all([this.sums(this.ds, ids, start), this.grants(this.ds, ids, start)]);
      return Object.fromEntries(ids.map(id => [id, coinBalance({
        xp: num(xpByUser[id]),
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
    const [catalog, start, goals, xp, mine, toReview, names] = await Promise.all([
      this.catalog(),
      this.startDate(),
      this.goals(),
      this.xpOf(user, user.id),
      this.claimRows({ userId: user.id, sinceDays: MY_CLAIMS_DAYS }),
      founder ? this.claimRows({ status: 'pending' }) : Promise.resolve([] as RewardClaimRow[]),
      this.names(),
    ]);
    const [coins, used] = await Promise.all([
      this.coinsView(this.ds, user.id, xp, start, catalog, goals[user.id] || null),
      this.usedMonth(this.ds, user.id),
    ]);
    const level = xp.level ?? null;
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
    const xp = await this.xpOf(user, user.id);
    const row = await this.ds.transaction(async m => {
      // Одна трата человека за раз: двойное нажатие не потратит монеты дважды.
      await this.lockCoins(m, user.id);
      const [balance, used] = await Promise.all([this.balanceOf(m, user.id, xp, start), this.usedMonth(m, user.id)]);
      const why = claimBlock(def, { balance, level: xp.level ?? null, usedMonth: used[def.id] || 0, founder: false });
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
    const xp = await this.xpOf(user, user.id);
    return this.coinsFor(user.id, xp);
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
    const xp = await this.xpOf(user, target.id);
    return this.coinsFor(target.id, xp);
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

  /** GET /game/shop — каталог, купленное, баланс; курс — только себе. */
  async shop(user: GameViewer): Promise<ShopView> {
    this.assertMember(user);
    return this.shopView(user, await this.xpOf(user, user.id));
  }

  /** POST /game/shop/buy — списание сразу, атомарно; не в минус, каждая позиция один раз. */
  async buy(user: GameViewer, body: { itemId: string }): Promise<ShopView> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» ничего не купить');
    const [catalog, start] = await Promise.all([this.shopCatalog(), this.startDate()]);
    const item = catalog.find(i => i.id === String(body?.itemId || '') && i.active);
    if (!item) throw new BadRequestException('Такого здания нет в магазине');
    const xp = await this.xpOf(user, user.id);
    await this.ds.transaction(async m => {
      await this.lockCoins(m, user.id);
      const [balance, rows] = await Promise.all([this.balanceOf(m, user.id, xp, start), this.purchaseRows(m, user.id)]);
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
    return this.shopView(user, xp);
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
    return this.shopView(user, await this.xpOf(user, user.id));
  }

  // ─── Обмен монет на бонус ────────────────────────────────────────────

  /** PUT /game/coins/rate — курс и лимит в месяц; {} (без coinsPerUnit и unitSom) — обмен выключен → ShopView. */
  async setRate(user: GameViewer, body: { coinsPerUnit?: number | null; unitSom?: number | null; perMonth?: number } | null): Promise<ShopView> {
    this.assertFounder(user);
    let rate: CoinRate | null;
    try {
      rate = validateRate(body);
    } catch (e: any) {
      this.bad(e, 'Неверный курс');
    }
    await this.saveSetting(REWARD_SETTING_KEYS.coinRate, rate);
    this.changed([user.id]);
    return this.shopView(user, await this.xpOf(user, user.id));
  }

  /** POST /game/coins/exchange — заявка, монеты замораживаются; основателям колокольчик и Telegram. */
  async exchange(user: GameViewer, body: { coins: number }): Promise<CoinExchange> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» монеты не обменять');
    if (canManageGame(user)) throw new BadRequestException('Обмен — для команды: основатель платит бонус сам');
    const coins = Number(body?.coins);
    const [rate, start] = await Promise.all([this.rate(), this.startDate()]);
    if (!rate) throw new BadRequestException('Обмен монет пока выключен');
    const xp = await this.xpOf(user, user.id);
    const row = await this.ds.transaction(async m => {
      await this.lockCoins(m, user.id);
      const [balance, ex] = await Promise.all([this.balanceOf(m, user.id, xp, start), this.exchangeCounts(m, user.id)]);
      const why = exchangeBlock({ rate, balance, pending: ex.pending > 0, usedMonth: ex.month, founder: false }, coins);
      if (why) throw new BadRequestException(`Пока нельзя: ${why}`);
      const r = await m.query(
        `INSERT INTO game_coin_exchanges ("userId", coins, "coinsPerUnit", "unitSom", som) VALUES ($1, $2, $3, $4, $5) ${EX_RETURNING}`,
        [user.id, coins, rate.coinsPerUnit, rate.unitSom, somFor(coins, rate)],
      );
      return rowsOf(r)[0] as CoinExchangeRow | undefined;
    }).catch((e: any) => {
      // Уникальный индекс «одна ожидающая» — последняя страховка от гонки.
      if (e?.code === '23505') throw new BadRequestException('Пока нельзя: уже есть заявка — дождитесь решения');
      throw e;
    });
    if (!row) throw new BadRequestException('Заявка не сохранилась — попробуйте ещё раз');
    const users = (await this.data.activeUsers()) || [];
    const founders = users.filter(u => u.isFounder && u.id !== user.id).map(u => u.id);
    const who = firstName(user.name) || 'Сотрудник';
    for (const id of founders) {
      await this.notify(id, NotificationType.GAME_REWARD, '💱 Обмен монет',
        `${who}: ${row.coins} ${coinsWord(row.coins)} → бонус ${row.som} с. Подтвердите или отклоните.`, '/game/team');
    }
    this.changed([user.id, ...founders]);
    return exchangeView(row, gameNames(users));
  }

  /** GET /game/coins/exchanges — свои; основателю — все (ожидающие первыми, потом история). */
  async exchanges(user: GameViewer): Promise<CoinExchange[]> {
    this.assertMember(user);
    const [rows, names] = await Promise.all([
      this.exchangeRows(canManageGame(user) ? {} : { userId: user.id }),
      this.names(),
    ]);
    return rows.map(r => exchangeView(r, names));
  }

  /** POST /game/coins/exchanges/:id/approve — монеты списаны, сотруднику «Бонус X с. будет выплачен». */
  async approveExchange(user: GameViewer, id: string): Promise<CoinExchange> {
    this.assertFounder(user);
    const row = await this.decideExchange(String(id || ''), user.id, 'approved', null);
    await this.notify(row.userId, NotificationType.GAME_REWARD_DECIDED, '💱 Обмен подтверждён',
      `Бонус ${row.som} с. будет выплачен. Списано ${row.coins} ${coinsWord(row.coins)}.`, '/game/me');
    this.changed([user.id, row.userId]);
    return exchangeView(row, await this.names());
  }

  /** POST /game/coins/exchanges/:id/reject — отказ, монеты возвращаются. */
  async rejectExchange(user: GameViewer, id: string, body?: { reason?: string }): Promise<CoinExchange> {
    this.assertFounder(user);
    let reason: string | null;
    try {
      reason = validateDecision({ reason: body?.reason }).reason;
    } catch (e: any) {
      this.bad(e, 'Неверная причина');
    }
    const row = await this.decideExchange(String(id || ''), user.id, 'rejected', reason);
    await this.notify(row.userId, NotificationType.GAME_REWARD_DECIDED, 'Обмен монет отклонён',
      `${reason ? `${reason}. ` : ''}${row.coins} ${coinsWord(row.coins)} вернулись.`, '/game/me');
    this.changed([user.id, row.userId]);
    return exchangeView(row, await this.names());
  }

  // ─── Внутреннее ───────────────────────────────────────────────────────

  /** Все траты человека (награды, здания, обмен) — под одной блокировкой в транзакции. */
  private async lockCoins(m: Querier, userId: string): Promise<void> {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`game_reward:${userId}`]);
  }

  private async balanceOf(q: Querier, userId: string, xp: XpInfo, start: string): Promise<number> {
    const [sums, grants] = await Promise.all([this.sums(q, [userId], start), this.grants(q, [userId], start)]);
    return coinBalance({
      xp: num(xp?.xp),
      granted: (grants[userId] || []).reduce((s, g) => s + g.coins, 0),
      held: sums[userId]?.held || 0,
      spent: sums[userId]?.spent || 0,
    });
  }

  private async shopView(user: GameViewer, xp: XpInfo): Promise<ShopView> {
    const founder = canManageGame(user);
    const [catalog, start, rate, rows, ex] = await Promise.all([
      this.shopCatalog(), this.startDate(), this.rate(), this.purchaseRows(this.ds, user.id), this.exchangeCounts(this.ds, user.id),
    ]);
    const balance = await this.balanceOf(this.ds, user.id, xp, start);
    const owned = rows.map(r => r.itemId);
    const mine = new Set(owned);
    return {
      buildings: catalog.filter(i => founder || i.active).map(i => {
        const why = buyBlock(i, { balance, owned: mine.has(i.id) });
        return { ...i, owned: mine.has(i.id), canBuy: !why, why };
      }),
      owned,
      balance,
      rate,
      exchangeWhy: exchangeBlock({ rate, balance, pending: ex.pending > 0, usedMonth: ex.month, founder }),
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

  /** Ожидающие обмены и обмены этого месяца (ждут + подтверждены). */
  private async exchangeCounts(q: Querier, userId: string): Promise<{ pending: number; month: number }> {
    const r = await q.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
              COUNT(*) FILTER (WHERE status IN ('pending', 'approved')
                AND ("createdAt" AT TIME ZONE '${TZ}') >= date_trunc('month', now() AT TIME ZONE '${TZ}'))::int AS month
         FROM game_coin_exchanges
        WHERE "userId"::text = $1`,
      [userId],
    );
    const x = rowsOf(r)[0] || {};
    return { pending: num(x.pending), month: num(x.month) };
  }

  private async exchangeRows(opts: { userId?: string; status?: 'pending'; sinceDays?: number }): Promise<CoinExchangeRow[]> {
    const params: any[] = [];
    const where: string[] = [];
    if (opts.userId) {
      params.push(opts.userId);
      where.push(`x."userId"::text = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      where.push(`x.status = $${params.length}`);
    }
    if (opts.sinceDays) {
      params.push(Math.max(1, Math.floor(opts.sinceDays)));
      where.push(`x."createdAt" >= now() - make_interval(days => $${params.length}::int)`);
    }
    const r = await this.ds.query(
      `SELECT ${EX_COLS}, u.name AS "userName", d.name AS "decidedByName"
         FROM game_coin_exchanges x
         LEFT JOIN users u ON u.id = x."userId"
         LEFT JOIN users d ON d.id = x."decidedBy"
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY (x.status = 'pending') DESC, x."createdAt" DESC
        LIMIT 200`,
      params,
    );
    return rowsOf(r) as CoinExchangeRow[];
  }

  /** Атомарно: только pending; иначе понятная ошибка. */
  private async decideExchange(id: string, by: string, status: 'approved' | 'rejected', reason: string | null): Promise<CoinExchangeRow> {
    const r = await this.ds.query(
      `UPDATE game_coin_exchanges SET status = $2, reason = $3, "decidedBy" = $4, "decidedAt" = now()
        WHERE id::text = $1 AND status = 'pending' ${EX_RETURNING}`,
      [id, status, reason, by],
    );
    const row = rowsOf(r)[0] as CoinExchangeRow | undefined;
    if (row) return row;
    const e = rowsOf(await this.ds.query(`SELECT status FROM game_coin_exchanges WHERE id::text = $1`, [id]))[0];
    throw new BadRequestException(e ? 'По заявке уже решили' : 'Заявка не найдена');
  }

  private async shopCatalog(): Promise<ShopItem[]> {
    return normalizeShop(await this.setting(REWARD_SETTING_KEYS.shop));
  }

  private async rate(): Promise<CoinRate | null> {
    return normalizeRate(await this.setting(REWARD_SETTING_KEYS.coinRate));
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
    q: Querier, userId: string, xp: XpInfo, start: string, catalog: RewardDef[], goalId: string | null, extra?: CoinIncome[],
  ): Promise<CoinsView> {
    const [sums, grants] = await Promise.all([this.sums(q, [userId], start), this.grants(q, [userId], start)]);
    return buildCoinsView({
      xp: num(xp?.xp),
      weekXp: num(xp?.weekXp),
      level: xp?.level ?? null,
      grants: grants[userId] || [],
      held: sums[userId]?.held || 0,
      spent: sums[userId]?.spent || 0,
      weekStart: weekStart(todayDushanbe(new Date())),
      catalog,
      goalId,
      extra,
    });
  }

  /** Опыт и уровень — из того же расчёта, что видит человек (GameService). Нет источника — 0. */
  private async xpOf(viewer: GameViewer, userId: string): Promise<XpInfo> {
    const zero: XpInfo = { xp: 0, weekXp: 0, level: null };
    const src = await this.source();
    if (!src) return zero;
    try {
      if (userId === viewer.id) {
        const me = (await src.me(viewer))?.me;
        return me ? { xp: num(me.xp), weekXp: num(me.weekXp), level: me.level?.level ?? null } : zero;
      }
      if (!canManageGame(viewer)) return zero;
      const p = (await src.team(viewer))?.people?.find(x => x.id === userId);
      return p ? { xp: num(p.xp), weekXp: num(p.weekXp), level: p.level?.level ?? null } : zero;
    } catch (e: any) {
      this.logger.warn(`game rewards xp failed: ${String(e?.message || e).slice(0, 160)}`);
      return zero;
    }
  }

  private async source(): Promise<RewardsXpSource | null> {
    if (this.xpSource || !this.moduleRef) return this.xpSource;
    try {
      // Лениво: game.service импортирует этот файл — статический импорт дал бы цикл.
      const mod = await import('./game.service');
      this.xpSource = this.moduleRef.get(mod.GameService, { strict: false });
    } catch (e: any) {
      this.logger.warn(`game rewards: GameService not found: ${String(e?.message || e).slice(0, 120)}`);
    }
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

  /** held — ждут решения (награды и обмен, любой давности); spent — вручено, куплено и обменяно
   *  с начала сезона. */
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
           UNION ALL
           SELECT "userId"::text,
                  CASE WHEN status = 'pending' THEN coins ELSE 0 END,
                  CASE WHEN status = 'approved' AND ${since} THEN coins ELSE 0 END
             FROM game_coin_exchanges WHERE "userId"::text = ANY($1::text[])
         ) s
        GROUP BY uid`,
      [ids, start],
    );
    return Object.fromEntries(rowsOf(r).map((x: any) => [String(x.uid), { held: num(x.held), spent: num(x.spent) }]));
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
