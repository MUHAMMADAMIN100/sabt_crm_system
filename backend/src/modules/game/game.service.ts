/**
 * «Игра» — сборка ответов API (04.12.2026, docs/GAME_SPEC.md §6–§7).
 *
 * Игра ничего не выдумывает: цифры — из GameDataService (задачи, смены, KPI,
 * «Финансы», кабинет CEO), GameStoreService (свои таблицы и массовые факты
 * портфеля) и настроек основателя. Формулы — game.logic.ts и game-views.ts.
 *
 * Главная цель владельца (04.12.2026): «чтобы моё внимание уделялось всем
 * проектам, я явно видел сверху, куда всё двигается и как, и лучше управлял
 * командой и её энергией». Поэтому в world() — портфель: движение каждого
 * бизнеса, внимание основателя против цели, кто где работает и с какой
 * энергией, три главных хода; в team() — энергия каждого.
 *
 * Скорость (владелец 04.12.2026: «оптимизируй, чтобы быстрее работало»):
 *  - независимые чтения — разом (Promise.all), данные по людям — одним
 *    массовым вызовом на всех, без запросов в цикле по человеку;
 *  - ответы — кэш 60 с с userId и датой в ключе; общие тяжёлые факты без личного
 *    (кирпичи, кристаллы, фонд по месяцам, вклад недели, факты зданий) — 5 мин
 *    общим ключом;
 *  - любое изменение игры поднимает gameGen (он в каждом ключе) — кэш игры
 *    сбрасывается сразу; любое событие изменения CRM (AppGateway.broadcast)
 *    чистит весь кэш ответов (common/response-cache.ts).
 *
 * Приватность (§7): энергия и статус CRM чужого человека — только основателю; ceo,
 * team, world и все изменения, кроме сундука, заявок и схемы мэра, — только основателю
 * (canManageGame). Под «Войти как» игра ничего не пишет (уровень, события) — «не
 * оставляет следов».
 *
 * v3 (05.12.2026, владелец): В ИГРЕ НЕТ ДЕНЕГ — ни у кого, включая основателя. Зарплата,
 * выручка, прибыль, фонд и штрафы не читаются и не отдаются (поля контракта — null / 0);
 * здания «Оплаты» — штуки (paid_clients / «Платящие клиенты»), «золото» Цитадели —
 * результаты бизнесов. Игра не пишет в «Финансы», зарплату, KPI и «Смены».
 * Новое v3: ремесло роли (вес сложности, шаг дня), заявки «изучил» и «идея», город
 * бизнеса для команды и мэра, свойства человека (приборы дома), «чем занят сейчас»,
 * правка схемы по этапам (Town.rev), крючок для магазина наград (registerRewards).
 *
 * 05.12.2026, владелец: «сезон с нуля» (START_DATE, отметка season1At), мэр бизнеса
 * (Town.mayorId) и заявки «сделали результат»: человек из команды бизнеса сообщает
 * результат, мэр или основатель подтверждает — цифра здания растёт, автору +10 опыта.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { cachedResponse } from '../../common/response-cache';
import { escapeHtml } from '../../common/html-escape';
import { GAME_DDL, GAME_NOTIFICATION_TYPES } from '../../database/migrations/1844000000000-Game';
import { AppGateway } from '../gateway/app.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification.entity';
import { TelegramService } from '../telegram/telegram.service';
import { TasksService } from '../tasks/tasks.service';
import type { CreateTaskDto } from '../tasks/dto/create-task.dto';
import type { TaskScope } from '../tasks/task.entity';
import { isCeo } from '../ceo/ceo-access';
import type { CeoWeekView } from '../ceo/ceo.types';
import { addDays, dayOfWeek, monthEnd, monthStart, todayDushanbe, weekStart, ymOf } from '../goals/goals.logic';
import {
  BUILDERS, CEO_CHECKIN_DAY, CEO_XP_RULES, COIN_POINTS, CRAFT_RULES, GAME_SETTING_KEYS, RULES_SIMPLE, START_DATE, STARTUP_PATH, TITLES, WEEK_CAPS,
  XP_POINTS, XP_RULES, SELF_MADE_XP_CAP, ATTENTION_LOOKBACK_DAYS, craftOfRole, defaultCitadel, defaultLook, defaultProps, defaultWorld,
  roleLabel,
} from './game-defaults';
import type { WorldFlag } from './game-store.service';
import type { GameCitadelSettings } from './game-defaults';
import {
  GameDataService,
} from './game-data.service';
import type {
  ActiveUserFact, ActivityFact, ClosedTaskFact, LateMonthFact, OpenTaskFact, BuildingFacts, ShiftTodayFact,
  WeekHoursFact, CeoWeekFact, SalesNormsFact,
} from './game-data.service';
import { GameStoreService } from './game-store.service';
import { GameGoalsService } from './game-goals.service';
import type { JobRow, OpenTaskRow, UserStateRow, XpEventRow } from './game-store.service';
import { canManageGame, canSeeGame, GAME_FORBIDDEN } from './game-access';
import type { GameUser } from './game-access';
import {
  achievementViews, attentionOf, buildersText, ceoWeekXp, chestReady, citadelLevelsView, citadelReq, dayLabel,
  employeeBuilders, fmtNum, guessGender, levelOf, levelThresholds, momentumOf, nextDecoration, normRole,
  firstName, gameNames, pickQuests, portfolioMoves, presenceOf, resourceViews, restoreAllowed, restoreText, streakOf, townPlanPct, trendOf,
  warNextText, warStars,
} from './game.logic';
import type { CeoWeekXpInput, CitadelResources, QuestCandidate } from './game.logic';
import {
  allocationByUser, allocationItems, attentionInputs, autoMatchProjects, buildTownIndex, crmStatusOf,
  deadlineAfterHours, energyFor, houseFromDev, houseFromLead, houseFromPrep, houseFromSmm, houseFromTasks, houseKindsOf,
  investedShareOf, jobHours, milestoneOf, momentumInputs, normalizeCitadel, normalizeStoredTowns, restartStartups, streakDays,
  teamEnergy, utilitiesOf, validateCitadelLevels, validateWorldTowns, xpOfClosed, applyPersonPrivacy,
  canDecideTown, canRequestTown, factRequestView, projectTownsFor, seasonState, startupsV3,
  validateFactValue, townOfTask, directionOfProjectType,
  noMoneyTowns, noMoneyCitadel, validateRequestInput, normalizePropsCatalog, validatePropsCatalog, personProps, utilitiesWithProps,
  activityOf, activityPublic, addStage, patchStage, deleteStage, roadOp, craftUnits, stepQuest, mergeWorldSave,
} from './game-views';
import type { ActivityWork, AutoProps, FactRequestRow, PersonAllocation, PersonViewer, PropMark, TownIndex } from './game-views';
import { moneyFreeText } from './game-rewards.logic';
import type {
  ActivityView, CeoTownView, CitadelView, CityActivityView, CityHouse, CityView, CoinsView, CraftKind, CraftView, CrmStatus, EnergyView,
  FactRequest, FeedItem, GamePerson, GamePropertyDef, House, Job, MyGameView, NpcLook, OwnedHouseView, PersonPropertyView, PortfolioTown, PropsView,
  QuestTask, ResourceView, RewardClaim, RewardDef, RulesView, StageInput, StagePatch, TeamView, Town, TownMemberView, Utilities, WarItem,
  WorldView,
} from './game.types';

/** Ответы — минуту (ТЗ §6). */
const TTL = 60_000;
/** Тяжёлые общие факты без личного — 5 минут (владелец 04.12.2026: «быстрее»). */
const HEAVY_TTL = 5 * 60_000;
/** Поколение кэша игры: растёт при каждом изменении игры — старые ключи больше не читаются. */
let gameGen = 0;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY_RE.test(v);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const maxDay = (a: string, b: string) => (a > b ? a : b);
const inWeek = (day: string | null | undefined, ws: string) => !!day && day >= ws && day <= addDays(ws, 6);
/** Свои заявки в «Моём городе» — за 30 дней. */
const MY_REQUESTS_DAYS = 30;
/** v3.1: подписи поступлений монет по виду события (без чисел). */
const COIN_EVENT_TEXT: Record<string, string> = {
  chest: 'сундук дня', result: 'результат принят', goal: 'этап бизнеса по плану', craft: 'этап проекта сдан',
  dev_checkin: 'отметка развития', dev_done: 'цель развития выполнена',
};

/**
 * v3: крючок магазина наград (зона наград, game-rewards.*). Регистрируется своим сервисом через
 * GameService.registerRewards(hook) в onModuleInit; нет крючка — монет и заявок в ответах нет.
 */
export interface GameRewardsHook {
  /** Монеты человека (v3.1): заработано за результат в срок (earned) + бонусы − held − потрачено.
   *  recent — последние поступления из CRM («+1 · Рилс для Namo»). */
  coins(userId: string, earned: EarnedCoins, recent?: CoinIncomeRow[]): Promise<CoinsView | null>;
  /** Баланс монет многих (экран «Команда»): заработано за сезон по людям. */
  balances?(items: { userId: string; coins: number; weekCoins: number }[]): Promise<Record<string, number>>;
  /** v3.1: купленные за монеты здания и декор по людям (главный город, «Мой город»). */
  owned?(userIds: string[]): Promise<Record<string, OwnedHouseView[]>>;
  /** Заявки на награды, ждущие решения основателя. */
  pendingClaims?(): Promise<RewardClaim[]>;
  /** Активные награды магазина (экран «Правила»). */
  catalog?(): Promise<RewardDef[]>;
}

/** v3.1: монеты за результат в срок (не «опыт ÷ 10») и опыт — только для уровня. */
export interface EarnedCoins {
  /** Монеты за сезон и за эту неделю (пн–вс). */
  coins: number;
  weekCoins: number;
  /** Опыт сезона и уровень по нему (для минимального уровня наград). */
  xp: number;
  weekXp: number;
  level: number | null;
}

/** Поступление монет для «последних»: текст без числа (фронт рисует «+delta ·»), момент ISO. */
export interface CoinIncomeRow {
  text: string;
  delta: number;
  at: string;
}

/** Кто смотрит: req.user (полная учётка из JwtStrategy). */
export interface GameViewer extends GameUser {
  id: string;
  name?: string | null;
  secondaryRole?: string | null;
  mustChangePassword?: boolean | null;
}

interface GameConfig {
  towns: Town[];
  citadel: GameCitadelSettings;
  startDate: string;
  /** v3: каталог свойств человека. */
  props: GamePropertyDef[];
}

interface ClanFacts {
  /** v3.1: монеты всей команды (без основателей) за сезон и за последние 30 дней; null — сбой. */
  coins: { total: number; last30: number } | null;
}

interface WorldFacts {
  facts: BuildingFacts;
}

/** Общее по людям для экранов основателя (team, world, ceo) — одним набором массовых чтений. */
interface PeopleCore {
  users: ActiveUserFact[];
  /** Команда без основателей. */
  team: ActiveUserFact[];
  idx: TownIndex;
  alloc: Record<string, PersonAllocation>;
  open: Record<string, OpenTaskRow[]> | null;
  shifts: Record<string, ShiftTodayFact | null>;
  late: Record<string, LateMonthFact>;
  hours: Record<string, WeekHoursFact>;
  states: Record<string, UserStateRow>;
  energy: Record<string, EnergyView | null>;
  gender: Record<string, 'm' | 'f'>;
  /** v3: чем занят каждый (полный вид — основателю). */
  activity: Record<string, ActivityView>;
}

interface PersonInput {
  /** name — имя для игры (без фамилии); fullName — полное, только чтобы угадать пол. */
  user: { id: string; name: string; role: string; fullName?: string };
  state?: UserStateRow;
  xp: number;
  weekXp: number;
  lastWeekXp: number;
  streak: number;
  bestStreak: number;
  util: Utilities;
  energy: EnergyView | null;
  crm: CrmStatus | null;
}

@Injectable()
export class GameService implements OnModuleInit {
  private readonly logger = new Logger(GameService.name);
  /** Один процесс на Railway: защита от двойного нажатия «Улучшить Цитадель». */
  private upgrading = false;
  /** v3: магазин наград (зона наград) — регистрирует себя сам. */
  private rewards: GameRewardsHook | null = null;

  constructor(
    private data: GameDataService,
    private store: GameStoreService,
    private ds: DataSource,
    private gateway: AppGateway,
    @Optional() private notifications?: NotificationsService,
    @Optional() private telegram?: TelegramService,
    @Optional() private tasks?: TasksService,
    // v3.1: дома личного развития в главном городе (только числа, без названий целей).
    @Optional() private goals?: GameGoalsService,
  ) {}

  /** Схема — как миграция 1844: если миграция отстала, игра не падает. Всё идемпотентно. */
  async onModuleInit() {
    for (const sql of GAME_DDL) {
      await this.ds.query(sql).catch((e: any) => this.logger.warn(`game DDL failed: ${String(e?.message || e).slice(0, 200)}`));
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
        for (const v of GAME_NOTIFICATION_TYPES) {
          await this.ds.query(`ALTER TYPE "${type}" ADD VALUE IF NOT EXISTS '${v}'`);
        }
      }
    } catch (e: any) {
      this.logger.warn(`notification types for game failed: ${String(e?.message || e).slice(0, 200)}`);
    }
  }

  // ─── Время, доступ, кэш ────────────────────────────────────────────────

  /** Сейчас — отдельным методом, чтобы тесты могли зафиксировать день. */
  protected now(): Date {
    return new Date();
  }

  private today(): string {
    return todayDushanbe(this.now());
  }

  private assertMember(user: GameViewer | null | undefined): asserts user is GameViewer {
    if (!canSeeGame(user)) throw new ForbiddenException('Игра доступна активным сотрудникам');
  }

  private assertFounder(user: GameViewer | null | undefined): asserts user is GameViewer {
    if (!canManageGame(user)) throw new ForbiddenException(GAME_FORBIDDEN);
  }

  private viewerOf(user: GameViewer): PersonViewer {
    return {
      id: user.id,
      founderView: canManageGame(user),
      // v3: зарплаты в игре нет ни у кого — поле осталось для совместимости.
      payHidden: true,
    };
  }

  /** После изменения: сбросить кэш игры и сообщить вкладкам. */
  private changed(userIds: (string | null | undefined)[]) {
    gameGen++;
    for (const id of [...new Set(userIds.filter((x): x is string => !!x))]) {
      try {
        this.gateway.notifyUser(id, 'game:changed', { at: Date.now() });
      } catch (e: any) {
        this.logger.warn(`game:changed failed: ${String(e?.message || e).slice(0, 120)}`);
      }
    }
  }

  // ─── v3: крючок наград и опыт сезона для зоны наград ───────────────────

  /** Магазин наград регистрирует себя (game-rewards.*): монеты в «Моём городе», заявки основателю. */
  registerRewards(hook: GameRewardsHook | null): void {
    this.rewards = hook;
  }

  /** Сбросить кэш игры и сообщить вкладкам (для зоны наград после изменений). */
  invalidate(userIds: (string | null | undefined)[]): void {
    this.changed(userIds);
  }

  /**
   * v3.1: монеты сезона по людям — за свой результат в срок (COIN_POINTS: задачи в срок × вес,
   * без правок, сундук, выезд, оплаченная сделка, этап проекта, личное развитие) — и опыт для
   * уровня. Те же правила, что в «Моём городе» и «Команде». Источник для магазина наград.
   */
  async seasonCoins(userIds: string[]): Promise<Record<string, EarnedCoins>> {
    const ids = [...new Set((userIds || []).filter(Boolean))];
    if (!ids.length) return {};
    const cfg = await this.config();
    const today = this.today();
    const ws = weekStart(today);
    const [facts, xpEv, craft] = await Promise.all([
      this.data.taskFacts(ids, cfg.startDate, today),
      this.store.xpEvents(ids, cfg.startDate),
      this.craftXpRows(ids, cfg.startDate),
    ]);
    const out: Record<string, EarnedCoins> = {};
    for (const id of ids) {
      const ex = this.employeeXp(facts[id]?.closed || [], [...xpEv, ...craft].filter(e => e.userId === id), ws);
      out[id] = { coins: ex.coins, weekCoins: ex.weekCoins, xp: ex.xp, weekXp: ex.weekXp, level: levelOf(ex.xp, null).level };
    }
    return out;
  }

  // ─── Настройки ─────────────────────────────────────────────────────────

  /**
   * Карта бизнесов, Цитадель, дата начала (game_settings; пусто — по умолчанию).
   * Автоподбор проектов CRM (04.12.2026): пока основатель карту не сохранял, при
   * чтении стартапы без проектов получают проекты CRM по имени (namo, sabt/сабт,
   * samad/самад); найденное сохраняется в settings.world с отметкой crmAutoAt —
   * дальше подбор не повторяется, правит основатель.
   */
  private config(): Promise<GameConfig> {
    return cachedResponse(`game:cfg:${gameGen}`, TTL, async () => {
      const read = await this.store.settings([GAME_SETTING_KEYS.world, GAME_SETTING_KEYS.citadel, GAME_SETTING_KEYS.start, GAME_SETTING_KEYS.props]);
      // Сбой чтения настроек — игра по умолчанию, но разовые правки не запускаем: не затереть карту.
      const s = read || {};
      const storedWorld = s[GAME_SETTING_KEYS.world];
      let towns = normalizeStoredTowns(storedWorld, defaultWorld().towns);
      // Отметки разовых правок сервера — копятся здесь, чтобы следующая запись не стёрла предыдущую.
      const marks: Record<WorldFlag, string | null> = read ? {
        crmAutoAt: storedWorld?.crmAutoAt ?? null,
        factsCleanAt: storedWorld?.factsCleanAt ?? null,
        startupsV2At: storedWorld?.startupsV2At ?? null,
        startupsV3At: storedWorld?.startupsV3At ?? null,
        season1At: storedWorld?.season1At ?? null,
        noMoneyAt: storedWorld?.noMoneyAt ?? null,
      } : { crmAutoAt: 'skip', factsCleanAt: 'skip', startupsV2At: 'skip', startupsV3At: 'skip', season1At: 'skip', noMoneyAt: 'skip' };
      const saveOnce = (flag: WorldFlag, what: string) => {
        marks[flag] = this.today();
        return this.store.saveAutoWorld({ ...(storedWorld || {}), ...marks, towns }, flag)
          .catch((e: any) => this.logger.warn(`game: ${what} save failed: ${String(e?.message || e).slice(0, 160)}`));
      };
      if (!marks.crmAutoAt) {
        // Список проектов — общий кэш 5 мин: ничего не нашли — не перечитываем на каждый сброс кэша.
        const projects = await cachedResponse(`game:crmProjects:${gameGen}`, HEAVY_TTL, () => this.store.crmProjects());
        const m = autoMatchProjects(towns, projects);
        if (m.matched > 0) {
          towns = m.towns;
          await saveOnce('crmAutoAt', 'auto-match');
        }
      }
      // 04.12.2026 (проверка на проде): в первую карту попали «ручные» цифры из примеров
      // макета (Namo 59%, Sabt 31%…). Игра не выдумывает — один раз обнуляем ручное
      // «сделано» у всех зданий; дальше эти цифры вписывает только основатель.
      if (!marks.factsCleanAt) {
        towns = towns.map(t => ({
          ...t,
          buildings: t.buildings.map(b => (b.source?.type === 'manual' ? { ...b, fact: 0 } : b)),
        }));
        await saveOnce('factsCleanAt', 'facts reset');
      }
      // 04.12.2026, владелец: Namo, Sabt, Samad — заново, простыми примерами, команда —
      // наши люди по ролям. Один раз (startupsV2At); дальше карту правит только основатель.
      if (!marks.startupsV2At) {
        // Список людей не прочитался (сбой базы) — не трогаем: иначе команда навсегда пустая.
        // Шаг повторится при следующем сбросе кэша.
        const users = await this.data.activeUsers();
        if (users) {
          towns = restartStartups(towns, users);
          await saveOnce('startupsV2At', 'startups restart');
        }
      }
      // 05.12.2026, владелец: «стартапы v3» — реальные шаги Namo, Sabt, Samad (дома-продукты,
      // «Оплаты», база лиц из кастинга) и мэр. Проекты CRM, команда, доля внимания и мэр
      // сохраняются. Один раз (startupsV3At); людей не прочитали — повторим позже.
      if (!marks.startupsV3At) {
        const users = await this.data.activeUsers();
        if (users) {
          towns = startupsV3(towns, users);
          await saveOnce('startupsV3At', 'startups v3');
        }
      }
      // v3 (05.12.2026, владелец): денег в игре нет. Один раз (noMoneyAt): «Оплаты» с суммами →
      // «Оплатили» / «Платящие клиенты» штуками, районы «… и деньги» → без денег.
      if (!marks.noMoneyAt) {
        towns = noMoneyTowns(towns);
        await saveOnce('noMoneyAt', 'no money');
      } else {
        // Страховка: денежное здание не должно дойти до ответа, даже если карту правили мимо сервера.
        towns = noMoneyTowns(towns, { once: false });
      }
      let start = s[GAME_SETTING_KEYS.start];
      let citadel = normalizeCitadel(s[GAME_SETTING_KEYS.citadel], defaultCitadel());
      // v3: Цитадель без денег — золото = результаты бизнесов (штуки), счёта фонда нет.
      // Идемпотентно: сохраняем, только если что-то поменялось (и настройки прочитались).
      const noMoney = noMoneyCitadel(citadel);
      if (read && JSON.stringify(noMoney) !== JSON.stringify(citadel)) {
        await this.store.saveSetting(GAME_SETTING_KEYS.citadel, noMoney)
          .catch((e: any) => this.logger.warn(`game: citadel no money save failed: ${String(e?.message || e).slice(0, 160)}`));
      }
      citadel = noMoney;
      // 05.12.2026, владелец: «сезон с нуля» — команда приходит в игру, где ничего не построено.
      // Один раз (season1At): дата начала не раньше START_DATE, Цитадель — уровень 1. Опыт,
      // уровни, серия, кирпичи, кристаллы, лента и сундуки считаются от startDate. Деньги
      // фонда (счёт в «Финансах») не трогаем.
      if (!marks.season1At) {
        try {
          await this.store.seasonReset(START_DATE, 1);
          if (!isDay(start?.startDate) || start.startDate < START_DATE) start = { ...(start || {}), startDate: START_DATE };
          citadel = { ...citadel, level: 1 };
          await saveOnce('season1At', 'season 1');
        } catch (e: any) {
          this.logger.warn(`game: season 1 failed: ${String(e?.message || e).slice(0, 160)}`);
        }
      }
      return {
        towns,
        citadel,
        startDate: isDay(start?.startDate) ? start.startDate : START_DATE,
        props: normalizePropsCatalog(s[GAME_SETTING_KEYS.props], defaultProps()),
      };
    });
  }

  // ─── Общие тяжёлые факты (5 мин, без личного) ──────────────────────────

  /**
   * v3.1: Цитадель растёт от монет всей команды за сезон (без основателей) — по тем же правилам,
   * что и личные монеты (seasonCoins): потраченные монеты из Цитадели не вычитаются.
   */
  private async loadClan(cfg: GameConfig): Promise<ClanFacts> {
    try {
      const users = await this.data.activeUsers();
      if (!users) return { coins: null };
      const ids = users.filter(u => !u.isFounder).map(u => u.id);
      if (!ids.length) return { coins: { total: 0, last30: 0 } };
      const today = this.today();
      const from30 = maxDay(cfg.startDate, addDays(today, -29));
      const [facts, xpEv, craft] = await Promise.all([
        this.data.taskFacts(ids, cfg.startDate, today),
        this.store.xpEvents(ids, cfg.startDate),
        this.craftXpRows(ids, cfg.startDate),
      ]);
      let total = 0;
      let last30 = 0;
      for (const id of ids) {
        const closed = facts[id]?.closed || [];
        total += xpOfClosed(closed).coins;
        last30 += xpOfClosed(closed.filter(c => c.factDay >= from30)).coins;
      }
      for (const e of [...xpEv, ...craft]) {
        const c = Math.max(0, Number(e.coins) || 0);
        total += c;
        if (e.day >= from30) last30 += c;
      }
      return { coins: { total, last30 } };
    } catch (e: any) {
      this.logger.warn(`game clan coins failed: ${String(e?.message || e).slice(0, 160)}`);
      return { coins: null };
    }
  }

  private clan(cfg: GameConfig): Promise<ClanFacts> {
    return cachedResponse(`game:clan:${cfg.startDate}:${gameGen}`, HEAVY_TTL, () => this.loadClan(cfg));
  }

  private bricksWeek(ws: string): Promise<Record<string, number>> {
    return cachedResponse(`game:bricksWeek:${ws}:${gameGen}`, HEAVY_TTL, () => this.data.bricksWeekByUser(ws));
  }

  /** Факты зданий из CRM (штуки; v3 — без денег). */
  private worldFacts(cfg: GameConfig, ym: string): Promise<WorldFacts> {
    return cachedResponse(`game:facts:${ym}:${gameGen}`, HEAVY_TTL, async () => ({
      facts: await this.data.buildingFacts({ towns: cfg.towns }, ym),
    }));
  }

  private weekTasks(ws: string) {
    return cachedResponse(`game:weekTasks:${ws}:${gameGen}`, TTL, () => this.store.weekTasks(ws, addDays(ws, 6)));
  }

  /** Города с фактами CRM: у зданий-источников fact из CRM (штуки). */
  private townsWithFacts(towns: Town[], wf: WorldFacts): Town[] {
    return towns.map(t => ({
      ...t,
      buildings: (t.buildings || []).map(b => {
        if (!b.source || b.source.type === 'manual') return b;
        const fact = wf.facts?.[t.id]?.[b.id];
        return { ...b, fact: fact === null || fact === undefined ? 0 : Math.round(Number(fact) * 10) / 10 };
      }),
    }));
  }

  /**
   * v3: этапы, дошедшие до плана месяца, — событие goal (раз на здание и месяц): +1 золото
   * клану, +30 опыта мэру (не больше GOAL_XP_MONTH_CAP в месяц). Под «Войти как» не пишем.
   * v3 (ревью), анти-накрутка мэра: этап, созданный или с новым планом в этом месяце (planAt), не
   * считается; ручная цифра и дом-продукт не месячные — считаются, только если в этом месяце их
   * двигали одобренные заявки команды (не самого мэра). CRM-источники — месячный факт, как есть.
   */
  private async markGoals(towns: Town[], ym: string, user: GameViewer): Promise<void> {
    if (user.impersonatorId) return;
    const from = `${ym}-01`;
    const cand = towns.flatMap(t => (t.buildings || [])
      .filter(b => b.plan > 0 && b.fact >= b.plan && !(b.planAt && b.planAt >= from))
      .map(b => ({ t, b })));
    if (!cand.length) return;
    const hand = cand.some(x => !x.b.source || x.b.source.type === 'manual');
    const authors = hand
      ? await cachedResponse(`game:goalAuthors:${from}:${gameGen}`, TTL, () => this.store.approvedResultAuthors(from))
      : null;
    const items = cand
      .filter(({ t, b }) => {
        if (b.source && b.source.type !== 'manual') return true;
        const who = authors?.get(`${t.id}:${b.id}`);
        return !!who && [...who].some(uid => uid !== t.mayorId);
      })
      .map(({ t, b }) => ({
        key: `goal:${t.id}:${b.id}:${ym}`, userId: t.mayorId || null, xp: XP_POINTS.goal,
        text: `${t.name} · ${b.name}: план месяца`, meta: { townId: t.id, buildingId: b.id, ym },
      }));
    if (!items.length) return;
    try {
      const added = await this.store.ensureGoals(items);
      if (added > 0) gameGen++;
    } catch (e: any) {
      this.logger.warn(`game goals failed: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  // ─── Цитадель ──────────────────────────────────────────────────────────

  /** v3.1: Цитадель — одна полоса из монет всей команды за сезон (видят все); денег и фонда нет. */
  private citadelParts(cfg: GameConfig, clan: ClanFacts): { resources: ResourceView[]; citadel: CitadelView; pct: number } {
    const res: CitadelResources = { coins: clan.coins ? clan.coins.total : null };
    const rates = { coinsPerDay: (clan.coins?.last30 ?? 0) / 30 };
    const { level, levels, title } = cfg.citadel;
    const req = citadelReq(res, level, levels, rates);
    const cur = levels.find(l => l.level === level);
    const citadel: CitadelView = {
      title,
      level,
      name: cur?.name ?? `Уровень ${level}`,
      nextLevel: req.nextLevel,
      nextName: req.nextName,
      req: req.req,
      ready: req.ready,
      bottleneck: null,
      etaText: req.etaText,
      task: req.task,
      unlocks: req.unlocks,
      levels: citadelLevelsView(levels, level),
    };
    return {
      resources: resourceViews(res, level, levels, rates),
      citadel,
      pct: req.req.length ? Math.round(avg(req.req.map(r => r.pct))) : 100,
    };
  }

  // ─── Человек ───────────────────────────────────────────────────────────

  /** Люди CRM → для игры: name — только имя (у тёзок + буква фамилии), fullName — полное (для пола). */
  private withGameNames<T extends { id: string; name: string }>(users: T[]): (T & { fullName: string })[] {
    const names = gameNames(users);
    return users.map(u => ({ ...u, fullName: u.name, name: names.get(u.id) || u.name }));
  }

  /** Имена игры всех активных (id → «Имя» / «Имя Ф.» у тёзок) — общий кэш минуты. */
  private gameNameMap(): Promise<Map<string, string>> {
    return cachedResponse(`game:names:${gameGen}`, TTL, async () =>
      gameNames((await this.data.activeUsers()) || []));
  }

  /** Заявки для «Моего города»: свои за 30 дней; на решение — мэру по его бизнесам, основателю все. */
  private async myRequests(uid: string, founderView: boolean, towns: Town[]): Promise<{ mine: FactRequestRow[]; toReview: FactRequestRow[] }> {
    const mayorOf = towns.filter(t => t.mayorId === uid).map(t => t.id);
    const [mine, toReview] = await Promise.all([
      this.store.factRequests({ userId: uid, sinceDays: MY_REQUESTS_DAYS }),
      founderView ? this.store.factRequests({ status: 'pending' })
        : mayorOf.length ? this.store.factRequests({ status: 'pending', townIds: mayorOf }) : Promise.resolve([]),
    ]);
    return { mine, toReview };
  }

  private genderOf(name: string, state?: UserStateRow): 'm' | 'f' {
    const g = state?.look?.gender;
    return g === 'm' || g === 'f' ? g : guessGender(name);
  }

  private lookOf(userId: string, role: string, gender: 'm' | 'f', state?: UserStateRow): NpcLook {
    const base = defaultLook(userId, role, gender);
    const own = state?.look;
    if (!own) return base;
    const { gender: _g, ...rest } = own;
    return { ...base, ...rest } as NpcLook;
  }

  private person(p: PersonInput, viewer: PersonViewer): GamePerson {
    const role = normRole(p.user.role);
    const gender = this.genderOf(p.user.fullName || p.user.name, p.state);
    return applyPersonPrivacy({
      id: p.user.id,
      name: p.user.name,
      role,
      roleLabel: roleLabel(role),
      gender,
      look: this.lookOf(p.user.id, role, gender, p.state),
      xp: p.xp,
      level: levelOf(p.xp, role),
      weekXp: p.weekXp,
      lastWeekXp: p.lastWeekXp,
      streak: p.streak,
      bestStreak: p.bestStreak,
      util: p.util,
    }, { energy: p.energy, crm: p.crm }, viewer);
  }

  // ─── v3: свойства, активность, ремесло ─────────────────────────────────

  /** Что CRM знает о человеке сама: свет — ИИ, вода — Telegram, тепло — смена, сад — отдых. */
  private autoProps(util: Utilities): AutoProps {
    return { ai: util.ai, tg: util.tg, shift: util.shift, rest: util.rest };
  }

  /** Коммуналка с учётом свойств: who — кто смотрит (missing и причины — себе и основателю). */
  private utilWithProps(cfg: GameConfig, base: Utilities, role: string, marks: Record<string, PropMark> | null | undefined, who: 'founder' | 'self' | 'other') {
    const props = personProps(cfg.props, marks, this.autoProps(base), normRole(role), who === 'founder' ? 'founder' : 'self');
    return { props, util: utilitiesWithProps(base, props, who) };
  }

  /** Коммуналка для чужих глаз: без причин. */
  private utilPublic(u: Utilities): Utilities {
    const off = (u.channels || []).filter(c => c.on === false).length || u.offCount;
    return {
      ...u,
      summary: off ? 'не всё подключено' : 'всё подключено',
      channels: u.channels?.map(c => ({ ...c, missing: [] })),
    };
  }

  /** Работа человека для «чем занят»: вид по карточке / проекту / роли, бизнес по правилу ТЗ. */
  private workOf(f: ActivityFact | undefined, idx: TownIndex, roleCraft: CraftKind): ActivityWork | null {
    if (!f) return null;
    let kind: ActivityWork['kind'] = null;
    if (f.source === 'meeting') kind = 'meeting';
    else if (f.prepStage === 'edit' || f.prepStage === 'design' || f.prepStage === 'shoot') kind = f.prepStage;
    else if (f.prepStage === 'post') kind = 'smm';
    else if (roleCraft === 'sales') kind = 'sales';
    else if (directionOfProjectType(f.projectType) === 'development') kind = 'dev';
    return {
      source: f.source, taskId: f.taskId, title: f.title, projectName: f.projectName, since: f.since, kind,
      townId: townOfTask({ projectId: f.projectId, projectType: f.projectType, linkTown: f.linkTown }, idx),
    };
  }

  /** Активность многих людей разом (полный вид: задача и время — потом режет смотрящий). */
  private activities(
    cfg: GameConfig, users: { id: string; role: string; secondaryRole?: string | null }[],
    shifts: Record<string, ShiftTodayFact | null>, facts: Record<string, ActivityFact>, gender: Record<string, 'm' | 'f'>,
  ): Record<string, ActivityView> {
    const idx = buildTownIndex(cfg.towns);
    const out: Record<string, ActivityView> = {};
    for (const u of users) {
      const shift = shifts[u.id] ?? null;
      const craft = craftOfRole(normRole(u.role), u.secondaryRole)?.kind ?? 'tasks';
      out[u.id] = activityOf({
        presence: shift ? presenceOf(shift.status) : 'off',
        shiftStatus: shift?.status ?? null,
        work: this.workOf(facts[u.id], idx, craft),
        roleCraft: craft,
        towns: cfg.towns,
        mayorOf: cfg.towns.filter(t => t.mayorId === u.id).map(t => t.id),
        full: true,
        gender: gender[u.id] || 'm',
      });
    }
    return out;
  }

  /**
   * Опыт ремесла из CRM (повторно и идемпотентно): шаги лидов (+5, до 10 в день; договор +50 —
   * только с проектом CRM), быстрые решения мэра (+3, до 10 в неделю), выезд снят в срок (+20).
   * Бонус этапа разработки — событием craft (syncDevStages), его читает xpEvents.
   */
  private async craftXpRows(userIds: string[], fromIso: string): Promise<XpEventRow[]> {
    const [steps, quick, shoots] = await Promise.all([
      this.data.leadSteps(userIds, fromIso),
      this.store.quickDecisions(userIds, fromIso),
      this.data.shootDays(userIds, fromIso),
      this.syncDevStages(),
    ]);
    // v3.1: монеты — только оплаченная сделка (договор с проектом CRM) и выезд со 100% плана дня;
    // шаг лида и быстрое решение мэра — опыт для уровня, без монет.
    const rows: XpEventRow[] = steps.map(s => {
      const won = s.to === 'won' && s.wonOk;
      return {
        userId: s.userId, kind: 'craft', day: s.day,
        amount: XP_POINTS.leadStep + (won ? XP_POINTS.wonDeal : 0),
        coins: won ? COIN_POINTS.wonDeal : 0,
        ...(won ? { text: 'сделка оплачена' } : {}),
      };
    });
    for (const d of shoots) {
      rows.push({ userId: d.userId, kind: 'craft', day: d.day, amount: XP_POINTS.shootDay, coins: COIN_POINTS.shootDay, text: 'выезд снят по плану' });
    }
    const perWeek = new Map<string, number>();
    for (const q of [...quick].sort((a, b) => a.day.localeCompare(b.day))) {
      const key = `${q.userId}|${weekStart(q.day)}`;
      const n = perWeek.get(key) || 0;
      if (n >= WEEK_CAPS.pmQuick) continue;
      perWeek.set(key, n + 1);
      rows.push({ userId: q.userId, kind: 'craft', day: q.day, amount: XP_POINTS.pmQuick, coins: 0 });
    }
    return rows;
  }

  /**
   * v3, разработка: проект перешёл на новый этап (devStage) — +30 каждому, у кого за 14 дней были
   * его задачи; сдача (этап 6) — +100. Память — события craft с ключом dev:<проект>:<этап>:
   * первый раз проект только запоминается (без опыта задним числом). Не чаще раза в 5 минут.
   */
  private devSyncAt = 0;
  private async syncDevStages(): Promise<void> {
    const now = this.now().getTime();
    if (now - this.devSyncAt < HEAVY_TTL) return;
    this.devSyncAt = now;
    try {
      const [projects, seen] = await Promise.all([this.data.devStages(), this.store.craftKeys('dev:')]);
      if (!projects || !seen) return;
      const items: { key: string; userId: string | null; xp: number; text: string; meta: Record<string, any> }[] = [];
      for (const p of projects) {
        if (!(p.stage >= 1 && p.stage <= 6)) continue;
        const mark = `dev:${p.projectId}:${p.stage}`;
        if (seen.has(mark)) continue;
        const known = [...seen].some(k => k.startsWith(`dev:${p.projectId}:`));
        const xp = p.stage >= 6 ? XP_POINTS.devDone : XP_POINTS.devStage;
        const text = `${p.name || 'Проект'}: ${p.stage >= 6 ? 'проект сдан' : `этап ${p.stage}`}`.slice(0, 300);
        if (known) {
          for (const uid of p.people) items.push({ key: `${mark}:${uid}`, userId: uid, xp, text, meta: { projectId: p.projectId, devStage: p.stage } });
        }
        items.push({ key: mark, userId: null, xp: 0, text, meta: { projectId: p.projectId, devStage: p.stage } });
      }
      if (items.length && (await this.store.ensureCraft(items)) > 0) gameGen++;
    } catch (e: any) {
      this.logger.warn(`game dev stages failed: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  /** Ремесло человека: единицы в работе, итог месяца, шаг дня (нет у основателя). */
  private async craftFor(
    cfg: GameConfig, user: { id: string; role: string; secondaryRole?: string | null }, today: string,
    houses: House[], open: OpenTaskFact[] | null, closed: ClosedTaskFact[],
  ): Promise<CraftView | undefined> {
    const rule = craftOfRole(normRole(user.role), user.secondaryRole);
    if (!rule) return undefined;
    const kind = rule.kind;
    const ym = ymOf(today);
    const [items, signals] = await Promise.all([
      kind === 'edit' ? this.data.craftItems(user.id, ['edit', 'design'])
        : kind === 'shoot' ? this.data.craftItems(user.id, ['shoot']) : Promise.resolve([]),
      this.data.stepSignals(user.id, today),
    ]);
    const moved = new Set(signals.ids);
    const units = craftUnits({
      kind,
      items: items || [],
      houses,
      tasks: (open || []).map(t => ({
        taskId: t.taskId, title: t.title, status: t.status, deadlineAt: t.deadlineAt, overdue: t.overdue,
        projectId: t.projectId, projectName: t.projectName, weight: t.weight,
      })),
      mayorTowns: cfg.towns.filter(t => t.mayorId === user.id),
      idx: buildTownIndex(cfg.towns),
      towns: cfg.towns,
      moved,
      now: this.now(),
    });
    const month = closed.filter(c => c.factDay.slice(0, 7) === ym);
    const closedToday = closed.some(c => c.factDay === today);
    return {
      kind,
      name: rule.name,
      line: rule.line,
      units,
      month: {
        done: month.length,
        clean: kind === 'edit' ? month.filter(c => c.clean).length : null,
        xp: xpOfClosed(month).xp,
      },
      stepToday: closedToday || signals.timeLog || signals.card || signals.lead,
    };
  }

  /** Квесты дня v3: задачи со сроком сегодня; меньше трёх — плюс «шаг дня» по многодневной работе. */
  private questsV3(open: OpenTaskFact[], closed: ClosedTaskFact[], today: string, uid: string, craft: CraftView | undefined): QuestTask[] {
    const selfMade = new Set<string>([
      ...closed.filter(c => c.selfMade).map(c => c.taskId),
      ...open.filter(t => t.createdById === uid).map(t => t.taskId),
    ]);
    const quests = this.questsOf(open, closed, today)
      .map(q => (selfMade.has(q.taskId) ? { ...q, xp: Math.min(q.xp, SELF_MADE_XP_CAP), weight: 1 as const } : q));
    if (quests.length < 3 && craft && craft.kind !== 'tasks') {
      const multi = craft.units.filter(u => !quests.some(q => q.taskId === u.id));
      const step = stepQuest(multi, craft.stepToday);
      if (step) quests.push(step);
    }
    return quests;
  }

  /** Опыт сотрудника: задачи (с правилом «сам себе») + звёзды и сундуки; за неделю и прошлую.
   *  v3.1: монеты — отдельно, только за результат в срок (xpOfClosed.coins + монеты событий). */
  private employeeXp(closed: ClosedTaskFact[], events: XpEventRow[], ws: string) {
    const lastWs = addDays(ws, -7);
    const ev = (from?: string) => sum(events.filter(e => !from || inWeek(e.day, from)).map(e => e.amount));
    const evCoins = (from?: string) => sum(events.filter(e => !from || inWeek(e.day, from)).map(e => Math.max(0, Number(e.coins) || 0)));
    const all = xpOfClosed(closed);
    const week = xpOfClosed(closed.filter(c => inWeek(c.factDay, ws)));
    return {
      all,
      xp: all.xp + ev(),
      weekXp: week.xp + ev(ws),
      lastWeekXp: xpOfClosed(closed.filter(c => inWeek(c.factDay, lastWs))).xp + ev(lastWs),
      coins: all.coins + evCoins(),
      weekCoins: week.coins + evCoins(ws),
    };
  }

  /**
   * v3.1: последние поступления монет из CRM (до 10): задачи в срок — название задачи, события —
   * короткая подпись. Текст без числа: фронт рисует «+delta · text».
   */
  private coinIncomes(closed: ClosedTaskFact[], events: XpEventRow[]): CoinIncomeRow[] {
    const out: CoinIncomeRow[] = [];
    for (const c of closed) {
      const one = xpOfClosed([c]);
      if (one.coins > 0) out.push({ text: (c.title || 'задача в срок').slice(0, 60), delta: one.coins, at: c.factAt || `${c.factDay}T12:00:00.000Z` });
    }
    for (const e of events) {
      const delta = Math.max(0, Number(e.coins) || 0);
      if (!delta) continue;
      out.push({ text: e.text || COIN_EVENT_TEXT[e.kind] || 'монеты', delta, at: e.at || `${e.day}T12:00:00.000Z` });
    }
    return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 10);
  }

  /** Опыт основателя (ТЗ §4): отправленные недели «Кабинета CEO» + текущая неотправленная. */
  private founderXp(weeks: CeoWeekFact[] | null, cur: CeoWeekView | null, events: XpEventRow[], ws: string) {
    const list: { ws: string; input: CeoWeekXpInput }[] = (weeks || []).map(w => ({
      ws: w.weekStart,
      input: {
        prioritiesDone: w.prioritiesDone, oneOnOneHeld: w.oneOnOneHeld, delegated: w.delegated, submitted: true,
        leaderIndex: w.leaderIndex, strategyHours: w.strategyHours,
      },
    }));
    if (cur && cur.status !== 'submitted' && !list.some(x => x.ws === cur.weekStart)) {
      list.push({
        ws: cur.weekStart,
        input: {
          prioritiesDone: cur.prioritiesDone.done, oneOnOneHeld: cur.values.oneOnOneHeld, delegated: cur.values.delegated,
          submitted: false, leaderIndex: cur.leader.value, strategyHours: cur.values.strategyHours,
        },
      });
    }
    const lastWs = addDays(ws, -7);
    const weekOf = (w: string) => sum(list.filter(x => x.ws === w).map(x => ceoWeekXp(x.input)));
    const ev = (from?: string) => sum(events.filter(e => !from || inWeek(e.day, from)).map(e => e.amount));
    return {
      xp: sum(list.map(x => ceoWeekXp(x.input))) + ev(),
      weekXp: weekOf(ws) + ev(ws),
      lastWeekXp: weekOf(lastWs) + ev(lastWs),
    };
  }

  /** Новый уровень (ТЗ §3): событие, колокольчик, Telegram. Первый раз — только запомнить. */
  private async levelUp(user: GameViewer, level: number, title: string): Promise<void> {
    if (user.impersonatorId) return;
    try {
      const r = await this.store.markLevel(user.id, level);
      if (r !== 'up') return;
      await this.store.addEvent({ userId: user.id, actorId: null, kind: 'levelup', amount: level, text: title });
      // Лента главного города — сразу, без ожидания минутного кэша (сокет не шлём: это чтение).
      gameGen++;
      await this.notifications?.createIfNotRecent({
        userId: user.id,
        type: NotificationType.GAME_LEVELUP,
        title: `🎉 Новый уровень: ${level}`,
        message: `Вы в игре на ${level}-м уровне — звание «${title}»`,
        link: '/game/me',
        data: { alertKey: `game-levelup:${level}` },
      }, 24 * 365);
      await this.telegram?.sendToUser(
        user.id,
        `🎉 <b>Новый уровень в игре: ${level}</b>\nЗвание: ${escapeHtml(title)}\n\n👉 ${this.telegram.appUrl}/game/me`,
      );
    } catch (e: any) {
      this.logger.warn(`game levelup failed: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  // ─── Дома ──────────────────────────────────────────────────────────────

  private async housesFor(u: { id: string; role: string; secondaryRole?: string | null }, ym: string, today: string): Promise<{ houses: House[]; norms: SalesNormsFact | null }> {
    const kinds = houseKindsOf(u.role, u.secondaryRole);
    const now = this.now();
    const parts = await Promise.all(kinds.map(async (k): Promise<{ houses: House[]; norms?: SalesNormsFact | null }> => {
      if (k === 'smm') return { houses: ((await this.data.housesSmm(u.id, ym)) || []).map(f => houseFromSmm(f, today)) };
      if (k === 'shoots') return { houses: ((await this.data.housesPrep(u.id, ym, ['shoot'])) || []).map(f => houseFromPrep(f, 'shoots', ym, today)) };
      if (k === 'edit') return { houses: ((await this.data.housesPrep(u.id, ym, ['edit', 'design'])) || []).map(f => houseFromPrep(f, 'edit', ym, today)) };
      if (k === 'sales') {
        const s = await this.data.housesSales(u.id);
        return { houses: (s?.leads || []).map(l => houseFromLead(l, now)), norms: s?.norms ?? null };
      }
      return { houses: ((await this.data.housesDev(u.id)) || []).map(f => houseFromDev(f, today)) };
    }));
    let houses = parts.flatMap(p => p.houses);
    const norms = parts.find(p => p.norms)?.norms ?? null;
    if (!houses.length) houses = ((await this.data.housesTasks(u.id, ym)) || []).map(f => houseFromTasks(f, ym, today));
    return { houses, norms };
  }

  // ─── GET /game/me ──────────────────────────────────────────────────────

  async me(user: GameViewer): Promise<MyGameView> {
    this.assertMember(user);
    const today = this.today();
    return cachedResponse(`game:me:${user.id}:${user.impersonatorId ? 'imp' : 'own'}:${today}:${gameGen}`, TTL, () => this.buildMe(user, today));
  }

  private async buildMe(user: GameViewer, today: string): Promise<MyGameView> {
    const uid = user.id;
    const cfg = await this.config();
    const ym = ymOf(today);
    const ws = weekStart(today);
    const yesterday = addDays(today, -1);
    const streakFrom = maxDay(cfg.startDate, addDays(today, -120));
    const viewer = this.viewerOf(user);
    const founder = isCeo(user);
    // Бизнес-стройки человека: в команде или мэр (05.12.2026).
    const myTowns = cfg.towns.filter(t => t.mayorId === uid || (t.team || []).includes(uid));
    // v3: зарплата в игре не читается и не показывается никому (владелец 05.12.2026).
    const [
      facts, open, cal, shifts, late, hours, kpi, ai, tg, states0, xpEv, praise, wt, clan, bricksWeek,
      ceoCur, ceoWeeks, houses, wf, requests, names, craftXp, act,
    ] = await Promise.all([
      this.data.taskFacts([uid], cfg.startDate, today),
      this.data.openTasks(uid),
      this.data.workCalendar([uid], streakFrom, yesterday),
      this.data.shiftToday([uid]),
      this.data.lateMonth([uid], ym),
      this.data.weekHours([uid], ws),
      this.data.kpi([uid], ym),
      this.data.aiLight([uid]),
      this.data.telegramLinked([uid]),
      this.store.userStates([uid]),
      this.store.xpEvents([uid], cfg.startDate),
      this.store.events({ kinds: ['praise'], userId: uid, limit: 10, fromIso: cfg.startDate }),
      this.weekTasks(ws),
      this.clan(cfg),
      this.bricksWeek(ws),
      founder && !user.impersonatorId ? this.data.ceoWeek(user) : Promise.resolve(null),
      founder && !user.impersonatorId ? this.data.ceoWeeks(uid, cfg.startDate) : Promise.resolve(null),
      this.housesFor({ id: uid, role: String(user.role || ''), secondaryRole: user.secondaryRole }, ym, today),
      myTowns.length ? this.worldFacts(cfg, ym) : Promise.resolve(null),
      this.myRequests(uid, viewer.founderView, cfg.towns),
      myTowns.some(t => t.mayorId) ? this.gameNameMap() : Promise.resolve(new Map<string, string>()),
      founder ? Promise.resolve([] as XpEventRow[]) : this.craftXpRows([uid], cfg.startDate),
      this.data.activityFacts([uid]),
    ]);
    // Сундуки и украшения сезона — без того, что было до даты начала (в базе ничего не стёрто).
    const state = states0[uid] ? seasonState(states0[uid], cfg.startDate) : undefined;
    const closed = facts[uid]?.closed || [];
    const missed = facts[uid]?.missed || [];
    const shift = shifts[uid] ?? null;
    const gender = this.genderOf(String(user.name || ''), state);

    // Опыт: сотрудник — задачи (с весом) и бонусы ремесла, основатель — недели CEO (ТЗ §4).
    const ex = this.employeeXp(closed, [...xpEv, ...craftXp], ws);
    const fx = founder ? this.founderXp(ceoWeeks, ceoCur, xpEv, ws) : null;
    const xp = fx ? fx.xp : ex.xp;

    // Серия и «вернуть серию».
    const sd = streakDays(cal[uid], missed, streakFrom, yesterday);
    const st = streakOf(sd.days);
    let restore: MyGameView['restore'] = null;
    if (st.lastMissed && restoreAllowed(sd.lastRescueDay, today)) {
      const nowMs = this.now().getTime();
      const m = missed.find(x => x.day === st.lastMissed && !x.closedAt && x.deadlineAt
        && nowMs - new Date(x.deadlineAt).getTime() < 24 * 3600_000);
      if (m) restore = { taskId: m.taskId, title: m.title, text: restoreText(m.title, st.ifRescued) };
    }

    // v3: ремесло роли и квесты дня (задачи со сроком + «шаг дня» по многодневной работе).
    const craft = founder ? undefined : await this.craftFor(
      cfg, { id: uid, role: String(user.role || ''), secondaryRole: user.secondaryRole }, today, houses.houses, open, closed);
    const quests = this.questsV3(open || [], closed, today, uid, craft);
    const chestOpened = !!state?.chests?.[today];

    // Энергия.
    const alloc = allocationByUser(wt, buildTownIndex(cfg.towns));
    const energy = energyFor({
      open: open ? open.map(t => ({ deadlineDay: t.deadlineDay, overdue: t.overdue })) : null,
      today,
      weekHours: shift ? hours[uid]?.hours ?? null : null,
      lateMonth: late[uid]?.late ?? 0,
      businesses: Object.keys(alloc[uid]?.byTown || {}).length,
      away: shift?.status === 'vacation' || shift?.status === 'sick',
      gender,
    });

    // v3: свойства человека — себе без автоопределения и заметок основателя.
    const pu = this.utilWithProps(cfg, utilitiesOf({ ai: ai[uid], tg: tg[uid], shift, weekHours: hours[uid]?.hours }),
      String(user.role || ''), states0[uid]?.props, viewer.founderView ? 'founder' : 'self');
    const me = this.person({
      user: { id: uid, name: firstName(user.name), fullName: String(user.name || ''), role: String(user.role || '') },
      state,
      xp,
      weekXp: fx ? fx.weekXp : ex.weekXp,
      lastWeekXp: fx ? fx.lastWeekXp : ex.lastWeekXp,
      streak: st.streak,
      bestStreak: st.best,
      util: pu.util,
      energy,
      crm: crmStatusOf(shift, late[uid], kpi[uid]?.pct, gender),
    }, viewer);
    me.props = viewer.founderView ? pu.props : pu.props.map(p => ({ ...p, autoHas: null, note: null }));
    me.activity = this.activities(cfg, [{ id: uid, role: String(user.role || ''), secondaryRole: user.secondaryRole }],
      shifts, act, { [uid]: gender })[uid];

    await this.levelUp(user, me.level.level, me.level.title);

    // v3: монеты — у магазина наград (если подключён). v3.1: заработано — за результат в срок
    // (ex.coins), а не «опыт ÷ 10»; последние поступления — из задач и событий CRM.
    const [coins, ownedBy] = await Promise.all([
      this.rewards && !founder
        ? this.rewards.coins(uid, {
          coins: ex.coins, weekCoins: ex.weekCoins, xp, weekXp: me.weekXp, level: me.level.level,
        }, this.coinIncomes(closed, [...xpEv, ...craftXp])).catch((e: any) => {
          this.logger.warn(`game coins failed: ${String(e?.message || e).slice(0, 160)}`);
          return null;
        })
        : Promise.resolve(null),
      this.ownedOf([uid]),
    ]);
    if (coins) me.coins = coins.balance;

    const parts = this.citadelParts(cfg, clan);
    const total = founder ? BUILDERS.ceo : employeeBuilders(cfg.citadel.level, cfg.citadel.levels);
    const busy = founder
      ? (ceoCur?.priorities || []).filter(p => !p.done).length
      : (open || []).filter(t => t.status === 'in_progress').length;

    const projectTowns = wf ? this.townsWithFacts(myTowns, wf) : myTowns;
    return {
      me,
      projects: projectTownsFor(uid, projectTowns, viewer.founderView, names),
      requests: {
        mine: requests.mine.map(r => factRequestView(r, cfg.towns)),
        toReview: requests.toReview.map(r => factRequestView(r, cfg.towns)),
      },
      houses: houses.houses,
      quests,
      questBonus: XP_POINTS.chest,
      chestAvailable: chestReady(quests) && !chestOpened,
      chestOpened,
      decorations: state?.decorations || [],
      restore,
      achievements: achievementViews({
        doneTotal: closed.length,
        bestStreak: st.best,
        earlyTotal: ex.all.early,
        founderOnTime: ex.all.founderOnTime,
        level: me.level.level,
        ...(founder ? this.ceoAchievementStats(ceoWeeks, today) : {}),
      }, founder ? 'ceo' : 'employee'),
      praise: praise.map(p => ({ id: p.id, fromName: firstName(p.actorName) || 'Основатель', text: p.text || '', createdAt: p.createdAt })),
      builders: { total, busy },
      bricksWeek: bricksWeek[uid] ?? 0,
      citadelPct: parts.pct,
      norms: houses.norms
        ? houses.norms.items.map(i => ({ key: i.key, label: i.label, value: i.value, target: i.target, percent: i.percent }))
        : null,
      ...(craft ? { craft } : {}),
      ...(coins ? { coins } : {}),
      owned: ownedBy[uid] || [],
    };
  }

  /** v3.1: дома личного развития по людям (строятся / достроены) — без названий; сбой — пусто. */
  private async devHouseCounts(userIds: string[]): Promise<Record<string, { building: number; built: number }>> {
    if (!this.goals || !userIds.length) return {};
    try {
      return (await this.goals.houseCounts(userIds)) || {};
    } catch (e: any) {
      this.logger.warn(`game dev houses failed: ${String(e?.message || e).slice(0, 160)}`);
      return {};
    }
  }

  /** v3.1: купленное за монеты (без цен) — у магазина наград; нет крючка или сбой — пусто. */
  private async ownedOf(userIds: string[]): Promise<Record<string, OwnedHouseView[]>> {
    if (!this.rewards?.owned || !userIds.length) return {};
    return this.rewards.owned(userIds).catch((e: any) => {
      this.logger.warn(`game owned failed: ${String(e?.message || e).slice(0, 160)}`);
      return {} as Record<string, OwnedHouseView[]>;
    });
  }

  private questsOf(open: OpenTaskFact[], closed: ClosedTaskFact[], today: string) {
    const cands: QuestCandidate[] = [
      ...open.map(t => ({
        taskId: t.taskId, title: t.title, deadline: t.deadlineAt, deadlineDay: t.deadlineDay,
        fromFounder: t.fromFounder, projectName: t.projectName, done: false, weight: t.weight,
      })),
      ...closed.filter(c => c.factDay === today).map(c => ({
        taskId: c.taskId, title: c.title, deadline: c.deadlineAt, deadlineDay: c.deadlineDay,
        fromFounder: c.fromFounder, projectName: null, done: true, doneDay: c.factDay, weight: c.weight,
      })),
    ];
    return pickQuests(cands, today);
  }

  private ceoAchievementStats(weeks: CeoWeekFact[] | null, today: string) {
    const list = weeks || [];
    const ym = ymOf(today);
    const month = list.filter(w => w.weekStart.slice(0, 7) === ym);
    let run = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const w = list[i];
      if (!(Number(w.workHours) > 0) || (Number(w.strategyHours) || 0) / Number(w.workHours) < 0.3) break;
      run++;
    }
    return {
      delegatedWeekMax: Math.max(0, ...list.map(w => Number(w.delegated) || 0)),
      oneOnOneMonthAll: month.length > 0 && month.every(w => (Number(w.oneOnOnePlanned) || 0) > 0
        && (Number(w.oneOnOneHeld) || 0) >= (Number(w.oneOnOnePlanned) || 0)),
      strategyWeeksRun: run,
    };
  }

  // ─── GET /game/city ────────────────────────────────────────────────────

  async city(user: GameViewer): Promise<CityView> {
    this.assertMember(user);
    const today = this.today();
    return cachedResponse(`game:city:${user.id}:${canManageGame(user) ? 'ceo' : 'emp'}:${today}:${gameGen}`, TTL, () => this.buildCity(user, today));
  }

  /**
   * Общая часть главного города: дома всех с коммуналкой и «чем занят» — собрана полной
   * (причины приборов, задача), личное режет buildCity по смотрящему (§7).
   */
  private cityCore(today: string) {
    return cachedResponse(`game:cityCore:${today}:${gameGen}`, TTL, async () => {
      const cfg = await this.config();
      const ws = weekStart(today);
      const users = this.withGameNames((await this.data.activeUsers()) || []);
      const ids = users.map(u => u.id);
      const founderIds = users.filter(u => u.isFounder).map(u => u.id);
      const [shifts, ai, tg, hours, states, bricksWeek, act, devHouses, owned, levels] = await Promise.all([
        this.data.shiftToday(ids),
        this.data.aiLight(ids),
        this.data.telegramLinked(ids),
        this.data.weekHours(ids, ws),
        this.store.userStates(ids),
        this.bricksWeek(ws),
        this.data.activityFacts(ids),
        this.devHouseCounts(ids),
        this.ownedOf(ids),
        this.levelsOf(ids, founderIds, cfg.startDate, today),
      ]);
      const gender: Record<string, 'm' | 'f'> = {};
      for (const u of users) gender[u.id] = this.genderOf(u.fullName, states[u.id]);
      const activity = this.activities(cfg, users, shifts, act, gender);
      const houses = users.map(u => {
        const shift = shifts[u.id] ?? null;
        const role = normRole(u.role);
        const base = utilitiesOf({ ai: ai[u.id], tg: tg[u.id], shift, weekHours: hours[u.id]?.hours });
        return {
          userId: u.id,
          name: u.name,
          role,
          roleLabel: roleLabel(role),
          // v3.1: уровень — стадия дома на главном городе (тот же расчёт, что в «Моём городе»).
          level: levels[u.id] ?? 1,
          gender: gender[u.id],
          look: this.lookOf(u.id, role, gender[u.id], states[u.id]),
          util: this.utilWithProps(cfg, base, u.role, states[u.id]?.props, 'founder').util,
          presence: shift ? presenceOf(shift.status) : 'off',
          bricksWeek: bricksWeek[u.id] ?? 0,
          activity: activity[u.id],
          // v3.1: дома развития — числа (без названий целей), купленное за монеты — без цен.
          devHouses: { building: devHouses[u.id]?.building ?? 0, built: devHouses[u.id]?.built ?? 0 },
          owned: owned[u.id] || [],
        } as Omit<CityHouse, 'isMe'>;
      });
      return { houses, members: users.length };
    });
  }

  /**
   * v3.1: уровни людей для главного города — как в «Моём городе»: сотрудник — опыт задач и
   * событий (employeeXp), основатель — отправленные недели «Кабинета CEO» (founderXp).
   */
  private async levelsOf(ids: string[], founderIds: string[], fromIso: string, today: string): Promise<Record<string, number>> {
    if (!ids.length) return {};
    const ws = weekStart(today);
    const [facts, xpEv, craft, ceo] = await Promise.all([
      this.data.taskFacts(ids, fromIso, today),
      this.store.xpEvents(ids, fromIso),
      this.craftXpRows(ids.filter(id => !founderIds.includes(id)), fromIso),
      Promise.all(founderIds.map(async id => [id, await this.data.ceoWeeks(id, fromIso)] as const)),
    ]);
    const weeks = new Map(ceo);
    const out: Record<string, number> = {};
    for (const id of ids) {
      const xp = weeks.has(id)
        ? this.founderXp(weeks.get(id) ?? null, null, xpEv.filter(e => e.userId === id), ws).xp
        : this.employeeXp(facts[id]?.closed || [], [...xpEv, ...craft].filter(e => e.userId === id), ws).xp;
      out[id] = levelOf(xp, null).level;
    }
    return out;
  }

  private async buildCity(user: GameViewer, today: string): Promise<CityView> {
    const ceoView = canManageGame(user);
    const cfg = await this.config();
    const ym = ymOf(today);
    const [core, clan, wf, feed, myOpen, ceoCur] = await Promise.all([
      this.cityCore(today),
      this.clan(cfg),
      this.worldFacts(cfg, ym),
      this.store.events({ kinds: ['praise', 'levelup', 'citadel', 'result', 'goal', 'reward', 'coins'], limit: 20, fromIso: cfg.startDate }),
      ceoView ? Promise.resolve(null) : this.data.openTasks(user.id),
      ceoView ? this.data.ceoWeek(user) : Promise.resolve(null),
    ]);
    const parts = this.citadelParts(cfg, clan);
    const towns = this.townsWithFacts(cfg.towns, wf);
    await this.markGoals(towns, ym, user);
    // Битва месяца — только бизнесы с планом продаж (WeBrand, Namo); у стартапов — путь стадий.
    const war: WarItem[] = towns.filter(t => t.kind !== 'startup').map(t => {
      const planPct = townPlanPct(t.buildings);
      const stars = warStars(planPct);
      return { townId: t.id, name: t.name, color: t.color, planPct, stars, nextText: warNextText(stars) };
    });
    const total = ceoView ? BUILDERS.ceo : employeeBuilders(cfg.citadel.level, cfg.citadel.levels);
    const busy = ceoView
      ? (ceoCur?.priorities || []).filter(p => !p.done).length
      : (myOpen || []).filter(t => t.status === 'in_progress').length;
    // Личное (причины приборов, задача и время в «чем занят») — себе и основателю.
    const houses: CityHouse[] = core.houses.map(h => {
      const own = h.userId === user.id || ceoView;
      return {
        ...h,
        isMe: h.userId === user.id,
        util: own ? h.util : this.utilPublic(h.util),
        activity: h.activity ? (own ? h.activity : activityPublic(h.activity)) : undefined,
      };
    });
    return {
      viewer: ceoView ? 'ceo' : 'employee',
      clanName: 'WeBrand',
      members: core.members,
      resources: parts.resources,
      citadel: parts.citadel,
      builders: { total, busy, text: buildersText(busy, total, ceoView ? 'ceo' : 'employee') },
      houses,
      donations: houses.filter(h => h.bricksWeek > 0)
        .sort((a, b) => b.bricksWeek - a.bricksWeek || a.name.localeCompare(b.name, 'ru'))
        .slice(0, 10)
        .map(h => ({ userId: h.userId, name: h.name, bricks: h.bricksWeek })),
      feed: feed.map(e => this.feedItem(e)).filter((x): x is FeedItem => !!x),
      war,
      warTotal: sum(war.map(w => w.stars)),
      warMax: war.length * 3,
    };
  }

  /** GET /game/city/activity — лёгкий опрос «чем занят» (кэш 30 с); задача — себе и основателю. */
  async cityActivity(user: GameViewer): Promise<CityActivityView> {
    this.assertMember(user);
    const today = this.today();
    const ceoView = canManageGame(user);
    const all = await cachedResponse(`game:activity:${today}:${gameGen}`, 30_000, async () => {
      const cfg = await this.config();
      const users = (await this.data.activeUsers()) || [];
      const ids = users.map(u => u.id);
      const [shifts, act, states] = await Promise.all([
        this.data.shiftToday(ids), this.data.activityFacts(ids), this.store.userStates(ids),
      ]);
      const gender: Record<string, 'm' | 'f'> = {};
      for (const u of users) gender[u.id] = this.genderOf(u.name, states[u.id]);
      const activity = this.activities(cfg, users, shifts, act, gender);
      return {
        at: this.now().toISOString(),
        people: users.map(u => ({
          userId: u.id,
          presence: (shifts[u.id] ? presenceOf(shifts[u.id]!.status) : 'off') as CityHouse['presence'],
          activity: activity[u.id],
        })),
      };
    });
    return {
      at: all.at,
      people: all.people.map(p => ({
        ...p, activity: p.userId === user.id || ceoView ? p.activity : activityPublic(p.activity),
      })),
    };
  }

  private feedItem(e: { userId: string | null; userName: string | null; actorName: string | null; kind: string; amount: number; text: string | null; meta?: Record<string, any>; createdAt: string }): FeedItem | null {
    const who = firstName(e.userName) || 'Сотрудник';
    if (e.kind === 'praise') {
      return {
        userId: e.userId, name: who, kind: 'praise', amount: XP_POINTS.praise,
        text: `звезда от ${firstName(e.actorName) || 'основателя'}${e.text ? `: «${e.text}»` : ''}`, at: e.createdAt,
      };
    }
    if (e.kind === 'levelup') {
      return { userId: e.userId, name: who, kind: 'levelup', amount: e.amount, text: `новый уровень: ${fmtNum(e.amount)}`, at: e.createdAt };
    }
    if (e.kind === 'citadel') {
      return { userId: null, name: 'Цитадель', kind: 'citadel', amount: e.amount, text: e.text || `уровень ${fmtNum(e.amount)}`, at: e.createdAt };
    }
    if (e.kind === 'result') {
      // Одобренная заявка (результат, «изучил», идея): +1 золото клану. Без сумм — только штуки.
      const k = e.meta?.kind;
      const head = k === 'learning' ? 'изучил' : k === 'idea' ? 'идея одобрена' : 'сделали результат';
      return {
        userId: e.userId, name: who, kind: 'result', amount: 1,
        text: `${e.text || head}${e.actorName ? ` — подтвердил ${firstName(e.actorName)}` : ''}`, at: e.createdAt,
      };
    }
    if (e.kind === 'goal') {
      // v3.1: золота нет — этап бизнеса по плану месяца идёт в ленту как результат.
      return { userId: null, name: e.text?.split(' · ')[0] || 'Бизнес', kind: 'result', amount: 1, text: e.text || 'план месяца', at: e.createdAt };
    }
    if (e.kind === 'reward') {
      // Вручена награда из магазина (пишет зона наград; только публичные).
      if (e.meta?.public === false) return null;
      return { userId: e.userId, name: who, kind: 'reward', amount: 0, text: e.text || 'получил награду', at: e.createdAt };
    }
    if (e.kind === 'coins') {
      // Бонус монетами: в ленте — без числа.
      return { userId: e.userId, name: who, kind: 'reward', amount: 0, text: 'основатель наградил', at: e.createdAt };
    }
    return null;
  }

  // ─── Общее по людям для экранов основателя ─────────────────────────────

  private peopleCore(cfg: GameConfig, today: string): Promise<PeopleCore> {
    return cachedResponse(`game:people:founder:${today}:${gameGen}`, TTL, async () => {
      const ws = weekStart(today);
      const ym = ymOf(today);
      const [users0, wt] = await Promise.all([this.data.activeUsers(), this.weekTasks(ws)]);
      const users = this.withGameNames(users0 || []);
      const ids = users.map(u => u.id);
      const [open, shifts, late, hours, states, act] = await Promise.all([
        this.store.openTasksMany(ids),
        this.data.shiftToday(ids),
        this.data.lateMonth(ids, ym),
        this.data.weekHours(ids, ws),
        this.store.userStates(ids),
        this.data.activityFacts(ids),
      ]);
      const idx = buildTownIndex(cfg.towns);
      const alloc = allocationByUser(wt, idx);
      const energy: Record<string, EnergyView | null> = {};
      const gender: Record<string, 'm' | 'f'> = {};
      for (const u of users) {
        const shift = shifts[u.id] ?? null;
        gender[u.id] = this.genderOf(u.fullName, states[u.id]);
        energy[u.id] = energyFor({
          open: open ? (open[u.id] || []) : null,
          today,
          weekHours: shift ? hours[u.id]?.hours ?? null : null,
          lateMonth: late[u.id]?.late ?? 0,
          businesses: Object.keys(alloc[u.id]?.byTown || {}).length,
          away: shift?.status === 'vacation' || shift?.status === 'sick',
          gender: gender[u.id],
        });
      }
      const activity = this.activities(cfg, users, shifts, act, gender);
      return { users, team: users.filter(u => !u.isFounder), idx, alloc, open, shifts, late, hours, states, energy, gender, activity };
    });
  }

  /** Свободные: не в отпуске и без открытых задач. */
  private freeNames(core: PeopleCore): string[] {
    if (!core.open) return [];
    return core.team
      .filter(u => !(core.open![u.id] || []).length)
      .filter(u => !['vacation', 'sick'].includes(String(core.shifts[u.id]?.status || '')))
      .map(u => u.name);
  }

  // ─── GET /game/team ────────────────────────────────────────────────────

  async team(user: GameViewer): Promise<TeamView> {
    this.assertFounder(user);
    const today = this.today();
    return cachedResponse(`game:team:${user.id}:${today}:${gameGen}`, TTL, () => this.buildTeam(user, today));
  }

  private async buildTeam(user: GameViewer, today: string): Promise<TeamView> {
    const cfg = await this.config();
    const core = await this.peopleCore(cfg, today);
    const ym = ymOf(today);
    const ws = weekStart(today);
    const yesterday = addDays(today, -1);
    const streakFrom = maxDay(cfg.startDate, addDays(today, -120));
    const ids = core.team.map(u => u.id);
    // v3: зарплата в игре не читается и не показывается никому (владелец 05.12.2026).
    const [facts, cal, kpi, ai, tg, xpEv, houseCounts, clan, craftXp, claims] = await Promise.all([
      this.data.taskFacts(ids, cfg.startDate, today),
      this.data.workCalendar(ids, streakFrom, yesterday),
      this.data.kpi(ids, ym),
      this.data.aiLight(ids),
      this.data.telegramLinked(ids),
      this.store.xpEvents(ids, cfg.startDate),
      this.store.houseCounts(ids, monthStart(ym), monthEnd(ym)),
      this.clan(cfg),
      this.craftXpRows(ids, cfg.startDate),
      this.rewards?.pendingClaims ? this.rewards.pendingClaims().catch(() => null) : Promise.resolve(null),
    ]);
    const viewer = this.viewerOf(user);
    const allXp = [...xpEv, ...craftXp];
    const earned: Record<string, { coins: number; weekCoins: number }> = {};
    const people: TeamView['people'] = core.team.map(u => {
      const closed = facts[u.id]?.closed || [];
      const shift = core.shifts[u.id] ?? null;
      const ex = this.employeeXp(closed, allXp.filter(e => e.userId === u.id), ws);
      earned[u.id] = { coins: ex.coins, weekCoins: ex.weekCoins };
      const st = streakOf(streakDays(cal[u.id], facts[u.id]?.missed || [], streakFrom, yesterday).days);
      const monthClosed = xpOfClosed(closed.filter(c => c.factDay.slice(0, 7) === ym));
      const pu = this.utilWithProps(cfg, utilitiesOf({ ai: ai[u.id], tg: tg[u.id], shift, weekHours: core.hours[u.id]?.hours }),
        u.role, core.states[u.id]?.props, 'founder');
      const p = this.person({
        user: u, state: core.states[u.id], xp: ex.xp, weekXp: ex.weekXp, lastWeekXp: ex.lastWeekXp,
        streak: st.streak, bestStreak: st.best, util: pu.util, energy: core.energy[u.id] ?? null,
        crm: crmStatusOf(shift, core.late[u.id], kpi[u.id]?.pct, core.gender[u.id]),
      }, viewer);
      p.props = pu.props;
      p.activity = core.activity[u.id];
      return {
        ...p,
        late: core.late[u.id]?.late ?? 0,
        doneWeek: closed.filter(c => inWeek(c.factDay, ws)).length,
        onTimePct: monthClosed.onTimePct,
        houses: this.houseCount(u, houseCounts[u.id]),
        trend: trendOf(ex.weekXp, ex.lastWeekXp),
        allocation: allocationItems(core.alloc[u.id], cfg.towns),
      };
    });
    // v3: монеты команды — у магазина наград (если подключён); v3.1 — заработано за результат в срок.
    if (this.rewards?.balances) {
      const bal = await this.rewards.balances(people.map(p => ({ userId: p.id, coins: earned[p.id]?.coins ?? 0, weekCoins: earned[p.id]?.weekCoins ?? 0 })))
        .catch(() => null);
      if (bal) for (const p of people) if (bal[p.id] !== undefined) p.coins = bal[p.id];
    }
    const names = (pred: (p: GamePerson) => boolean) => people.filter(pred).map(p => p.name);
    return {
      people,
      energy: teamEnergy(people.map(p => ({ name: p.name, energy: p.energy }))),
      free: this.freeNames(core),
      utilities: {
        noLight: names(p => p.util.ai === false),
        noWater: names(p => p.util.tg === false),
        noHeat: names(p => p.util.shift === false),
        noGarden: names(p => p.util.rest === false),
      },
      citadel: this.citadelParts(cfg, clan).citadel,
      propsCatalog: cfg.props,
      ...(claims ? { rewardClaims: claims } : {}),
    };
  }

  private houseCount(u: { role: string; secondaryRole: string | null }, c: { smm: number; dev: number; sales: number; prep: number; tasks: number } | undefined): number {
    if (!c) return 0;
    const kinds = houseKindsOf(u.role, u.secondaryRole);
    const n = sum(kinds.map(k => (k === 'smm' ? c.smm : k === 'dev' ? c.dev : k === 'sales' ? c.sales : c.prep)));
    return n > 0 ? n : c.tasks;
  }

  // ─── GET /game/world ───────────────────────────────────────────────────

  async world(user: GameViewer): Promise<WorldView> {
    this.assertFounder(user);
    const today = this.today();
    return cachedResponse(`game:world:${user.id}:${today}:${gameGen}`, TTL, () => this.buildWorld(user, today));
  }

  private async buildWorld(user: GameViewer, today: string): Promise<WorldView> {
    const cfg = await this.config();
    const ym = ymOf(today);
    const ws = weekStart(today);
    // Движение — скользящие 7 дней против 7 дней до них: в понедельник неполная
    // календарная неделя иначе всегда выглядела бы «замедлением».
    const [core, done, actions, jobs, wf, pending, claims] = await Promise.all([
      this.peopleCore(cfg, today),
      this.businessDone(today),
      this.store.founderActions(user.id, addDays(today, -ATTENTION_LOOKBACK_DAYS)),
      this.store.jobs(),
      this.worldFacts(cfg, ym),
      this.store.factRequests({ status: 'pending' }),
      this.rewards?.pendingClaims ? this.rewards.pendingClaims().catch(() => null) : Promise.resolve(null),
    ]);
    const towns = this.townsWithFacts(cfg.towns, wf);
    await this.markGoals(towns, ym, user);
    const idx = core.idx;
    const mom = momentumInputs(done, idx, today);
    const att = attentionOf(attentionInputs(actions, towns, idx, ws, addDays(ws, 6), today));
    const nameOf = new Map(core.users.map(u => [u.id, u.name]));

    const portfolio: PortfolioTown[] = towns.map(t => {
      const m = mom[t.id] || { doneWeek: 0, doneLastWeek: 0, daysIdle: null };
      const momentum: PortfolioTown['momentum'] = m.daysIdle === null
        ? { dir: 'stopped', text: 'закрытых задач по бизнесу в CRM ещё не было', doneWeek: m.doneWeek, doneLastWeek: m.doneLastWeek, daysIdle: 0 }
        : momentumOf({ doneWeek: m.doneWeek, doneLastWeek: m.doneLastWeek, daysIdle: m.daysIdle });
      // Команда = закреплённые в настройках бизнеса (town.team, «наши же люди») +
      // все, у кого есть открытые задачи по нему. share — доля задач человека здесь.
      const pinned = new Set(t.team || []);
      const team = core.team
        .filter(u => pinned.has(u.id) || (core.alloc[u.id]?.byTown[t.id] || 0) > 0)
        .map(u => {
          const a = core.alloc[u.id];
          const here = a?.byTown[t.id] || 0;
          return { userId: u.id, name: u.name, share: a?.total ? Math.round((here / a.total) * 100) : 0, energy: core.energy[u.id]?.value ?? 0 };
        })
        .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name, 'ru'));
      return {
        townId: t.id,
        name: t.name,
        brand: t.brand,
        kind: t.kind,
        momentum,
        attention: att[t.id] ?? { share: 0, target: t.attentionTarget, points: 0, daysSince: null, text: 'вы здесь ещё ничего не делали' },
        team,
        energyAvg: team.length ? Math.round(avg(team.map(x => x.energy))) : null,
        milestone: milestoneOf(t),
        // Денег в игре нет — ни выручки, ни прибыли, даже основателю (v3.1: поля нет в контракте).
      };
    });

    const overdueOf = (uid: string) => (core.open?.[uid] || []).filter(x => x.overdue).length;
    const moves = portfolioMoves(
      portfolio,
      core.team.map(u => ({ userId: u.id, name: u.name, energy: core.energy[u.id] ?? null, overdue: overdueOf(u.id) })),
      this.freeNames(core),
    );

    const jobsByTown = new Map<string, Job[]>();
    for (const j of jobs) {
      const list = jobsByTown.get(j.townId) || [];
      list.push(this.jobOf(j));
      jobsByTown.set(j.townId, list);
    }

    return {
      portfolio,
      requests: pending.map(r => factRequestView(r, cfg.towns)),
      moves,
      investedShare: investedShareOf(this.teamAlloc(core), idx),
      towns: towns.map(t => ({ ...t, jobs: jobsByTown.get(t.id) || [] })),
      team: core.users.map(u => {
        const role = normRole(u.role);
        const shift = core.shifts[u.id] ?? null;
        return {
          id: u.id, name: nameOf.get(u.id) || u.name, role, roleLabel: roleLabel(role), gender: core.gender[u.id],
          look: this.lookOf(u.id, role, core.gender[u.id], core.states[u.id]),
          presence: shift ? presenceOf(shift.status) : 'off',
          statusText: crmStatusOf(shift, core.late[u.id], null, core.gender[u.id])?.statusText ?? null,
          activity: core.activity[u.id],
        };
      }),
      startupPath: [...STARTUP_PATH],
      ...(claims ? { rewardClaims: claims } : {}),
    };
  }

  /** Закрытые задачи по бизнесам: скользящие 7 дней против 7 до них (5 мин общим ключом). */
  private businessDone(today: string) {
    return cachedResponse(`game:bizDone:${today}:${gameGen}`, HEAVY_TTL,
      () => this.store.businessDone(addDays(today, -6), today, addDays(today, -13), addDays(today, -7)));
  }

  /** Распределение только команды (без основателей) — для «сколько WeBrand отдаёт проектам». */
  private teamAlloc(core: PeopleCore): Record<string, PersonAllocation> {
    const ids = new Set(core.team.map(u => u.id));
    return Object.fromEntries(Object.entries(core.alloc).filter(([uid]) => ids.has(uid)));
  }

  private jobOf(j: JobRow): Job {
    return {
      id: j.taskId, npc: j.assigneeId || '', b: j.buildingId, title: j.title, amount: j.amount, unit: j.unit,
      units: j.units, late: j.late, deadline: j.deadlineAt,
    };
  }

  // ─── GET /game/ceo ─────────────────────────────────────────────────────

  async ceo(user: GameViewer): Promise<CeoTownView> {
    this.assertFounder(user);
    const today = this.today();
    return cachedResponse(`game:ceo:${user.id}:${today}:${gameGen}`, TTL, () => this.buildCeo(user, today));
  }

  private async buildCeo(user: GameViewer, today: string): Promise<CeoTownView> {
    const uid = user.id;
    const cfg = await this.config();
    const ym = ymOf(today);
    const ws = weekStart(today);
    const yesterday = addDays(today, -1);
    const streakFrom = maxDay(cfg.startDate, addDays(today, -120));
    const [week, weeks, facts, cal, open, ai, tg, states, xpEv, clan, wt, jobs] = await Promise.all([
      this.data.ceoWeek(user),
      this.data.ceoWeeks(uid, cfg.startDate),
      this.data.taskFacts([uid], streakFrom, today),
      this.data.workCalendar([uid], streakFrom, yesterday),
      this.data.openTasks(uid),
      this.data.aiLight([uid]),
      this.data.telegramLinked([uid]),
      this.store.userStates([uid]),
      this.store.xpEvents([uid], cfg.startDate),
      this.clan(cfg),
      this.weekTasks(ws),
      this.store.jobs(),
    ]);
    const viewer = this.viewerOf(user);
    const fx = this.founderXp(weeks, week, xpEv, ws);
    const st = streakOf(streakDays(cal[uid], facts[uid]?.missed || [], streakFrom, yesterday).days);
    const gender = this.genderOf(String(user.name || ''), states[uid]);
    const alloc = allocationByUser(wt, buildTownIndex(cfg.towns));
    const me = this.person({
      user: { id: uid, name: firstName(user.name), fullName: String(user.name || ''), role: String(user.role || '') },
      state: states[uid], xp: fx.xp, weekXp: fx.weekXp, lastWeekXp: fx.lastWeekXp, streak: st.streak, bestStreak: st.best,
      util: utilitiesOf({ ai: ai[uid], tg: tg[uid], shift: null, weekHours: null }),
      energy: energyFor({
        open: open ? open.map(t => ({ deadlineDay: t.deadlineDay, overdue: t.overdue })) : null,
        today, weekHours: null, lateMonth: 0, businesses: Object.keys(alloc[uid]?.byTown || {}).length, away: false, gender,
      }),
      crm: null,
    }, viewer);
    await this.levelUp(user, me.level.level, me.level.title);

    const idx = (r: CeoWeekView['leader'] | undefined) => ({
      value: r?.value ?? null,
      color: r?.color ?? 'none',
      parts: (r?.parts || []).map(p => ({
        key: String(p.key), label: p.label, got: p.points ?? 0, max: p.weight,
        text: p.value === null ? 'нет данных' : `${fmtNum(p.value)} из ${fmtNum(p.target)}`,
      })),
    });
    const priorities = (week?.priorities || []).map(p => ({
      // v3.1: денег в игре нет — ключевой результат «Компаса» с суммой или «выручкой» не показываем.
      id: p.id, title: p.title, done: p.done, taskId: p.taskId, keyResultTitle: moneyFreeText(p.keyResult?.title),
    }));
    const parts = this.citadelParts(cfg, clan);
    const lateByTown = new Map<string, number>();
    for (const j of jobs) if (j.late) lateByTown.set(j.townId, (lateByTown.get(j.townId) || 0) + 1);
    return {
      me,
      week: {
        weekStart: ws,
        label: `${dayLabel(ws)} – ${dayLabel(addDays(ws, 6))}`,
        isCheckinDay: dayOfWeek(today) >= CEO_CHECKIN_DAY,
        submitted: week?.status === 'submitted',
        streak: week?.streak ?? 0,
      },
      leader: idx(week?.leader),
      growth: idx(week?.growth),
      priorities,
      fires: (week?.auto?.fires?.items || []).filter(i => !i.excluded).map(i => ({
        taskId: i.id, title: i.title, fromUserId: null, fromName: firstName(i.person), priority: 'high',
      })),
      oneOnOnes: (week?.auto?.oneOnOnePlanned?.items || []).map(i => ({
        taskId: i.id, userId: null, name: i.person || '', at: i.at || '', held: !!i.held,
      })),
      builders: { total: BUILDERS.ceo, busy: priorities.filter(p => !p.done).length },
      clan: { resources: parts.resources, citadel: parts.citadel },
      towns: cfg.towns.map(t => ({
        id: t.id, name: t.name, color: t.color,
        level: t.buildings?.length ? Math.round(avg(t.buildings.map(b => Number(b.level) || 1))) : 1,
        late: lateByTown.get(t.id) || 0,
      })),
    };
  }

  // ─── GET /game/rules ───────────────────────────────────────────────────

  async rules(user?: GameViewer | null): Promise<RulesView> {
    // v3: золото — штуки, его видят все; своё ремесло — первым.
    const my = user && !canManageGame(user) ? craftOfRole(normRole(String(user.role || '')), user.secondaryRole) : null;
    return cachedResponse(`game:rules:${my?.kind || 'ceo'}:${gameGen}`, TTL, async () => {
      const cfg = await this.config();
      const rewards = this.rewards?.catalog ? await this.rewards.catalog().catch(() => null) : null;
      return {
        xpRules: XP_RULES,
        ceoXpRules: CEO_XP_RULES,
        levels: levelThresholds(15),
        titles: TITLES,
        achievements: achievementViews({}, 'ceo'),
        citadelLevels: citadelLevelsView(cfg.citadel.levels, cfg.citadel.level),
        simple: RULES_SIMPLE,
        myCraft: my,
        crafts: my ? [my, ...CRAFT_RULES.filter(c => c.kind !== my.kind)] : CRAFT_RULES,
        ...(rewards ? { rewards: rewards.filter(r => r.active) } : {}),
      };
    });
  }

  // ─── Изменения ─────────────────────────────────────────────────────────

  /** PUT /game/world — карта бизнесов: проверка формы и размеров, сохранение. */
  async saveWorld(user: GameViewer, towns: unknown): Promise<WorldView> {
    this.assertFounder(user);
    let clean: Town[];
    try {
      clean = validateWorldTowns(towns);
    } catch (e: any) {
      throw new BadRequestException(String(e?.message || 'Неверная карта бизнесов'));
    }
    // Какие версии городов прислал клиент: старый клиент без rev — без проверки версии.
    const sentRev = new Map<string, number>();
    for (const t of Array.isArray(towns) ? towns : []) {
      if (t && typeof t === 'object' && typeof (t as any).id === 'string' && Number.isFinite((t as any).rev)) {
        sentRev.set((t as any).id, Math.floor((t as any).rev));
      }
    }
    // Разовые правки сервера (сезон, стартапы v3, без денег) — до сохранения: потом отметки
    // стоят, и они уже не тронут карту основателя.
    const cur = await this.config();
    const day = this.today();
    // v3: под блокировкой карты, как правки мэра и цифры: чужая версия города — 409 со свежей
    // картой (мэр успел добавить этап, одобрили заявку). rev растёт только у изменённых городов.
    let conflict: Town[] | null = null;
    let saved: Town[] = clean;
    await this.store.replaceWorld(world => {
      const stored = normalizeStoredTowns(world, cur.towns);
      const m = mergeWorldSave(clean, stored, sentRev, day);
      if ('conflict' in m) {
        conflict = noMoneyTowns(stored, { once: false });
        throw new Error('rev');
      }
      saved = m.towns;
      return {
        ...(world && typeof world === 'object' && !Array.isArray(world) ? world : {}),
        towns: m.towns, crmAutoAt: day, factsCleanAt: day, startupsV2At: day, startupsV3At: day, season1At: day, noMoneyAt: day,
      };
    }, this.worldValue(cur)).catch((e: any) => {
      if (!conflict) throw e;
    });
    if (conflict) throw new ConflictException({ message: 'Карту уже поменяли — обновите', towns: conflict });
    // Мэрам и командам открытых городов — обновить схему и город.
    this.changed([user.id, ...saved.flatMap(t => [t.mayorId, ...(t.team || [])])]);
    return this.world(user);
  }

  /**
   * POST /game/assign — «закрепить» человека за зданием: обычная задача CRM
   * (scope 'business', исполнитель, срок = сейчас + время, поставил основатель)
   * через TasksService.create — колокольчик, письмо и Telegram исполнителю как у
   * любой задачи; плюс строка в game_task_links.
   */
  async assign(user: GameViewer, body: { townId: string; buildingId: string; userId: string; title: string; amount: number; unit: 'h' | 'd'; units: number }): Promise<WorldView> {
    this.assertFounder(user);
    const cfg = await this.config();
    const town = cfg.towns.find(t => t.id === body.townId);
    if (!town) throw new BadRequestException('Бизнес не найден');
    const building = (town.buildings || []).find(b => b.id === body.buildingId);
    if (!building) throw new BadRequestException('Здание не найдено');
    const target = await this.store.user(body.userId);
    if (!target || !target.isActive || target.isBlocked) throw new BadRequestException('Сотрудник не найден или отключён');
    const title = String(body.title || '').trim();
    if (!title || title.length > 200) throw new BadRequestException('Название задачи — от 1 до 200 символов');
    const unit: 'h' | 'd' = body.unit === 'd' ? 'd' : 'h';
    const amount = Number(body.amount);
    const units = Number(body.units);
    const hours = jobHours(amount, unit);
    if (!(hours > 0) || hours > 2000) throw new BadRequestException('Время работы — больше нуля');
    if (!(units > 0) || units > 1_000_000) throw new BadRequestException('Сколько единиц плана — больше нуля');
    if (!this.tasks) throw new BadRequestException('Задачи CRM сейчас недоступны');
    const deadline = deadlineAfterHours(this.now(), hours);
    const dto = {
      title,
      description: `Из «Игры»: ${town.name} → ${building.name}. Время: ${fmtNum(amount)} ${unit === 'd' ? 'дн' : 'ч'}, `
        + `даст плану здания: ${fmtNum(units)}${building.unit ? ` ${building.unit}` : ''}.`,
      scope: 'business' as TaskScope,
      assigneeId: target.id,
      assigneeIds: [target.id],
      deadline: deadline.toISOString(),
    } as CreateTaskDto;
    const task: any = await this.tasks.create(dto, user.id, String(user.role || ''), user.secondaryRole ?? null, user as any);
    const taskId = String(task?.id || '');
    if (!taskId) throw new BadRequestException('Задача не создалась');
    await this.store.addLink({ taskId, townId: town.id, buildingId: building.id, amount, unit, units });
    this.changed([user.id, target.id]);
    return this.world(user);
  }

  /** POST /game/citadel/upgrade — только когда требования следующего уровня выполнены. */
  async upgradeCitadel(user: GameViewer): Promise<CityView> {
    this.assertFounder(user);
    if (this.upgrading) throw new BadRequestException('Цитадель уже улучшается');
    this.upgrading = true;
    try {
      const cfg = await this.config();
      // Проверка — по свежим цифрам, мимо 5-минутного кэша.
      const parts = this.citadelParts(cfg, await this.loadClan(cfg));
      if (!parts.citadel.ready || !parts.citadel.nextLevel) {
        throw new BadRequestException(parts.citadel.nextLevel
          ? `Требования уровня ${parts.citadel.nextLevel} ещё не выполнены: ${parts.citadel.etaText}`
          : 'Цитадель построена полностью');
      }
      const level = parts.citadel.nextLevel;
      const def = cfg.citadel.levels.find(l => l.level === level);
      await this.store.saveSetting(GAME_SETTING_KEYS.citadel, { ...cfg.citadel, level });
      await this.store.addEvent({
        userId: null, actorId: user.id, kind: 'citadel', amount: level,
        text: `${cfg.citadel.title}: уровень ${level}${def?.name ? ` «${def.name}»` : ''}`,
      });
      const ids = await this.store.activeUserIds();
      for (const id of ids) {
        await this.notifications?.createIfNotRecent({
          userId: id,
          type: NotificationType.GAME_CITADEL,
          title: `🏰 ${cfg.citadel.title}: уровень ${level}`,
          message: `${def?.name ? `«${def.name}». ` : ''}${def?.unlocks ? `Открыто: ${def.unlocks}` : 'Команда построила новый уровень'}`,
          link: '/game',
          data: { alertKey: `game-citadel:${level}` },
        }, 24 * 30).catch((e: any) => this.logger.warn(`game citadel bell failed: ${String(e?.message || e).slice(0, 120)}`));
      }
      this.changed([user.id, ...ids]);
      return this.city(user);
    } finally {
      this.upgrading = false;
    }
  }

  /**
   * PUT /game/settings — уровни Цитадели и дата начала игры. Денег в игре нет: счёт фонда и
   * сумма на студию не принимаются (accountId / need игнорируются); v3.1 — в уровнях только
   * монеты команды за сезон (need.coins).
   */
  async saveSettings(user: GameViewer, body: { accountId?: string | null; need?: number; levels?: unknown; startDate?: string }): Promise<CityView> {
    this.assertFounder(user);
    const cfg = await this.config();
    const next: GameCitadelSettings = { ...cfg.citadel, accountId: null, need: 0 };
    if (body.levels !== undefined) {
      try {
        next.levels = validateCitadelLevels(body.levels);
      } catch (e: any) {
        throw new BadRequestException(String(e?.message || 'Неверные уровни Цитадели'));
      }
      const max = Math.max(...next.levels.map(l => l.level));
      if (next.level > max) next.level = max;
    }
    if (body.startDate !== undefined) {
      const d = String(body.startDate || '');
      if (!isDay(d) || d < '2020-01-01' || d > this.today()) throw new BadRequestException('Дата начала игры — не позже сегодня');
      await this.store.saveSetting(GAME_SETTING_KEYS.start, { startDate: d });
    }
    if (body.levels !== undefined) {
      await this.store.saveSetting(GAME_SETTING_KEYS.citadel, next);
    }
    this.changed([user.id]);
    return this.city(user);
  }

  /** POST /game/praise — звезда от основателя: событие, колокольчик, Telegram. */
  async praise(user: GameViewer, body: { userId: string; text: string }): Promise<{ ok: true }> {
    this.assertFounder(user);
    const text = String(body.text || '').trim();
    if (!text || text.length > 300) throw new BadRequestException('Текст похвалы — от 1 до 300 символов');
    if (body.userId === user.id) throw new BadRequestException('Себя похвалить нельзя');
    const target = await this.store.user(body.userId);
    if (!target || !target.isActive || target.isBlocked) throw new BadRequestException('Сотрудник не найден или отключён');
    await this.store.addEvent({ userId: target.id, actorId: user.id, kind: 'praise', amount: XP_POINTS.praise, text });
    const from = String(user.name || 'Основатель');
    await this.notifications?.create({
      userId: target.id,
      type: NotificationType.GAME_PRAISE,
      title: '⭐ Звезда от основателя',
      message: `${from}: «${text}» (+${XP_POINTS.praise} опыта)`,
      link: '/game/me',
    }).catch((e: any) => this.logger.warn(`game praise bell failed: ${String(e?.message || e).slice(0, 120)}`));
    await this.telegram?.sendToUser(
      target.id,
      `⭐ <b>Звезда от основателя</b>\n\n«${escapeHtml(text)}»\n— ${escapeHtml(from)}\n\n+${XP_POINTS.praise} опыта в игре\n👉 ${this.telegram.appUrl}/game/me`,
    ).catch((e: any) => this.logger.warn(`game praise telegram failed: ${String(e?.message || e).slice(0, 120)}`));
    this.changed([user.id, target.id]);
    return { ok: true };
  }

  /** POST /game/chest/open — все квесты дня закрыты: +20 опыта (событие chest) и украшение. */
  async openChest(user: GameViewer): Promise<MyGameView> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Сундук открывает сам сотрудник');
    const today = this.today();
    const cfg = await this.config();
    const u = { id: user.id, role: String(user.role || ''), secondaryRole: user.secondaryRole };
    const [open, facts, states, houses] = await Promise.all([
      this.data.openTasks(user.id),
      this.data.taskFacts([user.id], today, today),
      this.store.userStates([user.id]),
      isCeo(user) ? Promise.resolve({ houses: [] as House[], norms: null }) : this.housesFor(u, ymOf(today), today),
    ]);
    const closed = facts[user.id]?.closed || [];
    // v3: те же квесты, что в «Моём городе» — с «шагом дня» по многодневной работе.
    const craft = isCeo(user) ? undefined : await this.craftFor(cfg, u, today, houses.houses, open, closed);
    const quests = this.questsV3(open || [], closed, today, user.id, craft);
    if (!chestReady(quests)) throw new BadRequestException('Сундук откроется, когда все квесты дня будут закрыты');
    const st = states[user.id] ? seasonState(states[user.id], cfg.startDate) : undefined;
    const decoration = nextDecoration(st?.decorations || []);
    const opened = await this.store.openChest(user.id, today, decoration);
    if (!opened) throw new BadRequestException('Сундук сегодня уже открыт');
    await this.store.addEvent({
      userId: user.id, actorId: user.id, kind: 'chest', amount: XP_POINTS.chest, text: decoration,
      meta: { day: today, decoration },
    });
    this.changed([user.id]);
    return this.me(user);
  }
  // ─── Заявки «сделали результат» и цифра мэра (05.12.2026) ──────────────

  /** Бизнес и здание из карты; нет — 400. */
  private townBuilding(cfg: GameConfig, townId: string, buildingId: string) {
    const town = cfg.towns.find(t => t.id === townId);
    if (!town) throw new BadRequestException('Бизнес не найден');
    const building = (town.buildings || []).find(b => b.id === buildingId);
    if (!building) throw new BadRequestException('Здание не найдено');
    return { town, building };
  }

  /** «+N единиц» для текстов: у дома-продукта — «+1 улучшение». */
  private deltaText(delta: number, unit: string, level: boolean): string {
    return level ? '+1 улучшение' : `+${fmtNum(delta)}${unit ? ` ${unit}` : ''}`;
  }

  /** Основатели (активные) — им тоже «game:changed»: открытая карта узнаёт о правке мэра. */
  private async founderIds(): Promise<string[]> {
    return ((await this.data.activeUsers()) || []).filter(u => u.isFounder).map(u => u.id);
  }

  /** Колокольчик и Telegram по заявке; ошибка доставки не ломает действие. */
  private async notifyRequest(userId: string, title: string, message: string, link: string, alertKey?: string): Promise<void> {
    await this.notifications?.create({
      userId, type: NotificationType.GAME_REQUEST, title, message, link, ...(alertKey ? { data: { alertKey } } : {}),
    }).catch((e: any) => this.logger.warn(`game request bell failed: ${String(e?.message || e).slice(0, 120)}`));
    await this.telegram?.sendToUser(
      userId, `<b>${escapeHtml(title)}</b>\n\n${escapeHtml(message)}\n\n👉 ${this.telegram.appUrl}${link}`,
    ).catch((e: any) => this.logger.warn(`game request telegram failed: ${String(e?.message || e).slice(0, 120)}`));
  }

  /** Сохранённая карта для атомарной записи: если строки 'world' ещё нет — текущая из config. */
  private worldValue(cfg: GameConfig) {
    return { towns: cfg.towns };
  }

  /** Текст заявки для колокольчика и ленты: что и где. Без денег — только штуки. */
  private requestWhat(town: Town | undefined, r: { kind?: string; buildingId: string; delta: number; title?: string }): string {
    const tName = town?.name || 'Бизнес';
    const b = r.buildingId ? town?.buildings.find(x => x.id === r.buildingId) : undefined;
    if (r.kind === 'learning') return `${tName}: изучил «${r.title || ''}»`;
    if (r.kind === 'idea') return `${tName}: идея «${r.title || ''}»`;
    return `${tName} · ${b?.name || r.buildingId}: ${this.deltaText(r.delta, b?.unit || '', b?.mode === 'level')}`;
  }

  /**
   * POST /game/requests — заявка по бизнесу (v3): result «сделали результат» (ручное здание
   * или дом-продукт), learning «изучил», idea «идея». Подаёт команда бизнеса, мэр или
   * основатель. Мэру (нет мэра — основателю) — колокольчик и Telegram.
   */
  async createRequest(
    user: GameViewer,
    body: { townId: string; kind?: string; buildingId?: string; delta?: number; title?: string; note?: string; link?: string },
  ): Promise<FactRequest> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» заявку не подать');
    const cfg = await this.config();
    const town = cfg.towns.find(t => t.id === String(body.townId || ''));
    if (!town) throw new BadRequestException('Бизнес не найден');
    if (!canRequestTown(town, user.id, canManageGame(user))) throw new ForbiddenException('Заявку подаёт команда этого бизнеса');
    let clean: ReturnType<typeof validateRequestInput>;
    try {
      clean = validateRequestInput(town, body);
    } catch (e: any) {
      throw new BadRequestException(String(e?.message || 'Неверная заявка'));
    }
    const row = await this.store.createFactRequest({
      townId: town.id, buildingId: clean.buildingId, userId: user.id, delta: clean.delta, note: clean.note,
      kind: clean.kind, title: clean.title, link: clean.link,
    });
    // Кому решать: мэр (если подал не он сам), иначе основатели.
    let to: string[] = town.mayorId && town.mayorId !== user.id ? [town.mayorId] : [];
    if (!to.length) to = ((await this.data.activeUsers()) || []).filter(u => u.isFounder && u.id !== user.id).map(u => u.id);
    const who = firstName(user.name) || 'Сотрудник';
    const what = this.requestWhat(town, clean);
    const head = clean.kind === 'learning' ? '📚 Заявка «изучил»' : clean.kind === 'idea' ? '💡 Новая идея' : '🏗 Заявка «сделали результат»';
    for (const id of to) {
      await this.notifyRequest(id, head, `${who}: ${what}${clean.note ? ` — «${clean.note}»` : ''}. Подтвердите или отклоните.`, `/game/town/${town.id}`);
    }
    this.changed([user.id, ...to]);
    return factRequestView(row, cfg.towns);
  }

  /** Заявка и право решать по ней (мэр её бизнеса или основатель; свою — только основатель). */
  private async decidable(user: GameViewer, id: string): Promise<{ cfg: GameConfig; row: FactRequestRow }> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» заявки не решаются');
    const row = await this.store.factRequest(String(id || ''));
    if (!row) throw new BadRequestException('Заявка не найдена');
    const cfg = await this.config();
    const town = cfg.towns.find(t => t.id === row.townId);
    const founder = canManageGame(user);
    if (!canDecideTown(town, user.id, founder)) throw new ForbiddenException('Решает мэр этого бизнеса или основатель');
    if (row.userId === user.id && !founder) throw new ForbiddenException('Свою заявку подтверждает основатель');
    if (row.status !== 'pending') throw new BadRequestException('По заявке уже решили');
    return { cfg, row };
  }

  /**
   * POST /game/requests/:id/approve — result: fact += delta атомарно, +10 опыта; learning и
   * idea: +5 опыта (не больше 3 в неделю каждого вида), запись в летописи. У идеи можно сразу
   * создать задачу CRM (createTask) — обычная задача, исполнитель получает уведомление.
   */
  async approveRequest(
    user: GameViewer, id: string, body?: { createTask?: { assigneeId: string; title?: string; deadline?: string | null } } | null,
  ): Promise<FactRequest> {
    const { cfg, row } = await this.decidable(user, id);
    const town = cfg.towns.find(t => t.id === row.townId);
    const kind = row.kind || 'result';
    const building = row.buildingId ? town?.buildings.find(b => b.id === row.buildingId) : undefined;
    if (kind === 'result' && (!town || !building)) throw new BadRequestException('Здание заявки больше не на карте');
    const ct = body?.createTask;
    if (ct && kind !== 'idea') throw new BadRequestException('Задачу из заявки можно создать только для идеи');
    let target: Awaited<ReturnType<GameStoreService['user']>> = null;
    if (ct) {
      target = await this.store.user(String(ct.assigneeId || ''));
      if (!target || !target.isActive || target.isBlocked) throw new BadRequestException('Исполнитель не найден или отключён');
      if (!this.tasks) throw new BadRequestException('Задачи CRM сейчас недоступны');
    }
    let xp: number = XP_POINTS.result;
    if (kind !== 'result') {
      const cap = kind === 'learning' ? WEEK_CAPS.learning : WEEK_CAPS.idea;
      const used = await this.store.approvedWithXp(row.userId, kind, weekStart(this.today()));
      xp = used >= cap ? 0 : kind === 'learning' ? XP_POINTS.learning : XP_POINTS.idea;
    }
    const what = this.requestWhat(town, row);
    const r = await this.store.approveFactRequest(row.id, user.id, xp, what, this.worldValue(cfg));
    if (r === 'decided' || r === 'not_found') throw new BadRequestException('По заявке уже решили');
    if (r === 'no_building') throw new BadRequestException('Здание заявки больше не на карте');
    let taskId: string | null = null;
    if (ct && target && this.tasks) {
      try {
        const deadline = ct.deadline && !Number.isNaN(Date.parse(ct.deadline)) ? new Date(ct.deadline).toISOString()
          : deadlineAfterHours(this.now(), 24 * 3).toISOString();
        const dto = {
          title: String(ct.title || row.title || 'Идея').trim().slice(0, 200),
          description: `Из «Игры»: идея по бизнесу ${town?.name || row.townId}${row.note ? ` — «${row.note}»` : ''}.`,
          scope: 'business' as TaskScope,
          assigneeId: target.id,
          assigneeIds: [target.id],
          deadline,
        } as CreateTaskDto;
        const task: any = await this.tasks.create(dto, user.id, String(user.role || ''), user.secondaryRole ?? null, user as any);
        taskId = task?.id ? String(task.id) : null;
        if (taskId) {
          await this.store.setRequestTask(row.id, taskId);
          if (row.buildingId) await this.store.addLink({ taskId, townId: row.townId, buildingId: row.buildingId, amount: 3, unit: 'd', units: 1 });
        }
      } catch (e: any) {
        this.logger.warn(`game idea task failed: ${String(e?.message || e).slice(0, 160)}`);
      }
    }
    const head = kind === 'learning' ? '📚 «Изучил» одобрено' : kind === 'idea' ? '💡 Идея одобрена' : '✅ Результат подтверждён';
    await this.notifyRequest(row.userId, head, `${what}${xp > 0 ? ` (+${xp} опыта)` : ''}`, '/game/me');
    this.changed([user.id, row.userId, target?.id, town?.mayorId, ...(town?.team || []), ...(await this.founderIds())]);
    const fresh = await this.store.factRequest(row.id);
    return factRequestView(fresh || { ...row, status: 'approved', xp, taskId }, cfg.towns);
  }

  /** POST /game/requests/:id/reject — только pending; причина ≤ 300. */
  async rejectRequest(user: GameViewer, id: string, reason?: string | null): Promise<FactRequest> {
    const why = String(reason ?? '').trim();
    if (why.length > 300) throw new BadRequestException('Причина — не длиннее 300 символов');
    const { cfg, row } = await this.decidable(user, id);
    const ok = await this.store.rejectFactRequest(row.id, user.id, why || null);
    if (!ok) throw new BadRequestException('По заявке уже решили');
    const town = cfg.towns.find(t => t.id === row.townId);
    const what = this.requestWhat(town, row);
    await this.notifyRequest(row.userId, 'Заявка не подтверждена', `${what}${why ? `: ${why}` : ''}`, '/game/me');
    this.changed([user.id, row.userId]);
    const fresh = await this.store.factRequest(row.id);
    return factRequestView(fresh || { ...row, status: 'rejected', reason: why || null }, cfg.towns);
  }

  // ─── v3: город бизнеса для команды и мэра (п.5) ────────────────────────

  /** Кто смотрит город бизнеса: основатель, мэр, команда; иначе 403. */
  private townViewer(user: GameViewer, town: Town | undefined): 'founder' | 'mayor' | 'member' {
    if (!town) throw new BadRequestException('Бизнес не найден');
    if (canManageGame(user)) return 'founder';
    if (town.mayorId === user.id) return 'mayor';
    if ((town.team || []).includes(user.id)) return 'member';
    throw new ForbiddenException('Город бизнеса видят его команда, мэр и основатель');
  }

  /**
   * GET /game/towns/:id — город бизнеса для его команды (п.5): здания с цифрами, дороги,
   * задачи, люди и чем заняты, движение и веха, заявки, летопись. Без денег, без внимания
   * основателя, без энергии, без проектов CRM.
   */
  async townView(user: GameViewer, townId: string): Promise<TownMemberView> {
    this.assertMember(user);
    const cfg = await this.config();
    const town0 = cfg.towns.find(t => t.id === String(townId || ''));
    const viewer = this.townViewer(user, town0);
    const town = town0!;
    const today = this.today();
    const ym = ymOf(today);
    const decide = viewer !== 'member';
    const ids = [...new Set([...(town.team || []), ...(town.mayorId ? [town.mayorId] : [])])];
    const [wf, jobs, done, users0, shifts, act, states, requests, chronicle] = await Promise.all([
      this.worldFacts(cfg, ym),
      this.store.jobs(),
      this.businessDone(today),
      this.data.activeUsers(),
      this.data.shiftToday(ids),
      this.data.activityFacts(ids),
      this.store.userStates(ids),
      decide ? this.store.factRequests({ status: 'pending', townIds: [town.id] })
        : this.store.factRequests({ userId: user.id, sinceDays: MY_REQUESTS_DAYS, townIds: [town.id] }),
      this.store.factRequests({ status: 'approved', townIds: [town.id], sinceDays: 30 }),
    ]);
    const withFacts = this.townsWithFacts([town], wf)[0];
    const users = this.withGameNames(users0 || []).filter(u => ids.includes(u.id));
    const gender: Record<string, 'm' | 'f'> = {};
    for (const u of users) gender[u.id] = this.genderOf(u.fullName, states[u.id]);
    const activity = this.activities(cfg, users, shifts, act, gender);
    const m = momentumInputs(done, buildTownIndex(cfg.towns), today)[town.id] || { doneWeek: 0, doneLastWeek: 0, daysIdle: null };
    const momentum: PortfolioTown['momentum'] = m.daysIdle === null
      ? { dir: 'stopped', text: 'закрытых задач по бизнесу в CRM ещё не было', doneWeek: m.doneWeek, doneLastWeek: m.doneLastWeek, daysIdle: 0 }
      : momentumOf({ doneWeek: m.doneWeek, doneLastWeek: m.doneLastWeek, daysIdle: m.daysIdle });
    const { attentionTarget: _a, crm: _c, ...rest } = withFacts;
    const full = viewer === 'founder';
    return {
      viewer,
      canEdit: decide,
      canDecide: decide,
      town: { ...rest, rev: withFacts.rev || 0 },
      // Название задачи CRM — только себе и основателю (как «чем занят»); чужим — здание, срок, просрочка.
      jobs: jobs.filter(j => j.townId === town.id).map(j => this.jobOf(j))
        .map(j => (full || j.npc === user.id ? j : { ...j, title: '' })),
      people: users.map(u => {
        const role = normRole(u.role);
        const shift = shifts[u.id] ?? null;
        const a = activity[u.id];
        return {
          userId: u.id, name: u.name, gender: gender[u.id], look: this.lookOf(u.id, role, gender[u.id], states[u.id]),
          isMayor: town.mayorId === u.id,
          presence: (shift ? presenceOf(shift.status) : 'off') as CityHouse['presence'],
          activity: full || u.id === user.id ? a : activityPublic(a),
        };
      }),
      momentum,
      milestone: milestoneOf(withFacts),
      requests: requests.map(r => factRequestView(r, cfg.towns)),
      chronicle: chronicle.map(r => factRequestView(r, cfg.towns)),
    };
  }

  // ─── v3: схема ↔ город (п.12) ──────────────────────────────────────────

  /** Город для ответа правки схемы: мэру — без внимания основателя и проектов CRM. */
  private townForEditor(t: Town, founder: boolean): Town {
    return founder ? t : { ...t, attentionTarget: 0, crm: { projectIds: [], directions: [] } };
  }

  /**
   * Правка схемы одного бизнеса под блокировкой карты: проверка прав и версии (rev), затем
   * op. Чужая rev — 409 «Схему уже поменяли — обновите» со свежим городом.
   */
  private async editTown(
    user: GameViewer, townId: string, rev: unknown, who: 'mayor' | 'founder', op: (t: Town, founder: boolean) => Town,
  ): Promise<Town> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» схема не меняется');
    const cfg = await this.config();
    const town = cfg.towns.find(t => t.id === String(townId || ''));
    if (!town) throw new BadRequestException('Бизнес не найден');
    const founder = canManageGame(user);
    if (!founder && (who === 'founder' || town.mayorId !== user.id)) {
      throw new ForbiddenException(who === 'founder' ? 'Это меняет только основатель' : 'Схему меняют мэр этого бизнеса и основатель');
    }
    let conflict: Town | null = null;
    let bad: string | null = null;
    const next = await this.store.mutateTown(town.id, cur => {
      if (Number(rev) !== (cur.rev || 0)) {
        conflict = cur;
        throw new Error('rev');
      }
      try {
        return op(cur, founder);
      } catch (e: any) {
        bad = String(e?.message || 'Неверная правка схемы');
        throw e;
      }
    }, this.worldValue(cfg)).catch((e: any) => {
      if (conflict || bad) return null;
      throw e;
    });
    if (conflict) {
      throw new ConflictException({ message: 'Схему уже поменяли — обновите', town: this.townForEditor(conflict, founder) });
    }
    if (bad) throw new BadRequestException(bad);
    if (!next) throw new BadRequestException('Бизнес не найден');
    this.changed([user.id, ...(town.team || []), town.mayorId, ...(await this.founderIds())]);
    return this.townForEditor(next, founder);
  }

  /** POST /game/towns/:id/stages — новый этап: в городе сразу дом на свободном участке. */
  async addStage(user: GameViewer, townId: string, body: StageInput): Promise<Town> {
    return this.editTown(user, townId, body?.rev, 'mayor', (t, founder) => addStage(t, body, { founder, day: this.today() }).town);
  }

  /** PATCH /game/towns/:id/stages/:bid — изменить этап (мэр — без источника цифры). */
  async patchStage(user: GameViewer, townId: string, bid: string, body: StagePatch): Promise<Town> {
    return this.editTown(user, townId, body?.rev, 'mayor', (t, founder) => patchStage(t, String(bid || ''), body, { founder, day: this.today() }));
  }

  /** DELETE /game/towns/:id/stages/:bid — удалить этап и его дороги (только основатель); задачи CRM остаются. */
  async deleteStage(user: GameViewer, townId: string, bid: string, rev: unknown): Promise<Town> {
    const t = await this.editTown(user, townId, rev, 'founder', cur => deleteStage(cur, String(bid || '')));
    await this.store.unlinkBuilding(String(townId), String(bid))
      .catch((e: any) => this.logger.warn(`game unlink failed: ${String(e?.message || e).slice(0, 160)}`));
    return t;
  }

  /** POST | DELETE /game/towns/:id/roads — соединить или разъединить этапы. */
  async road(user: GameViewer, townId: string, body: { rev: number; from: string; to: string }, op: 'add' | 'remove'): Promise<Town> {
    return this.editTown(user, townId, body?.rev, 'mayor', cur => roadOp(cur, String(body?.from || ''), String(body?.to || ''), op));
  }

  // ─── v3: свойства / оснащение человека (п.10) ──────────────────────────

  /** GET /game/props — основателю: каталог и отметки всех (с автоопределением и заметками). */
  async props(user: GameViewer): Promise<PropsView> {
    this.assertFounder(user);
    const cfg = await this.config();
    const today = this.today();
    const ws = weekStart(today);
    const users = this.withGameNames(((await this.data.activeUsers()) || []).filter(u => !u.isFounder));
    const ids = users.map(u => u.id);
    const [shifts, ai, tg, hours, states] = await Promise.all([
      this.data.shiftToday(ids), this.data.aiLight(ids), this.data.telegramLinked(ids), this.data.weekHours(ids, ws),
      this.store.userStates(ids),
    ]);
    return {
      catalog: cfg.props,
      people: users.map(u => {
        const base = utilitiesOf({ ai: ai[u.id], tg: tg[u.id], shift: shifts[u.id] ?? null, weekHours: hours[u.id]?.hours });
        return { userId: u.id, name: u.name, props: personProps(cfg.props, states[u.id]?.props, this.autoProps(base), normRole(u.role), 'founder') };
      }),
    };
  }

  /** PUT /game/props/catalog — весь каталог (до 30); встроенные удалить нельзя. */
  async savePropsCatalog(user: GameViewer, items: unknown): Promise<GamePropertyDef[]> {
    this.assertFounder(user);
    let clean: GamePropertyDef[];
    try {
      clean = validatePropsCatalog(items, defaultProps());
    } catch (e: any) {
      throw new BadRequestException(String(e?.message || 'Неверный каталог свойств'));
    }
    await this.store.saveSetting(GAME_SETTING_KEYS.props, clean);
    this.changed([user.id]);
    return clean;
  }

  /** PUT /game/people/:userId/props — основатель ставит «есть» / «нет» или снимает отметку (null). */
  async setPersonProps(user: GameViewer, userId: string, body: { items: { id: string; has: boolean | null; note?: string | null }[] }): Promise<PersonPropertyView[]> {
    this.assertFounder(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» свойства не меняются');
    const cfg = await this.config();
    const target = await this.store.user(String(userId || ''));
    if (!target || !target.isActive || target.isBlocked) throw new BadRequestException('Сотрудник не найден или отключён');
    const known = new Set(cfg.props.map(p => p.id));
    const items = Array.isArray(body?.items) ? body.items : [];
    if (!items.length || items.length > 30) throw new BadRequestException('Отметки: от 1 до 30');
    for (const it of items) {
      if (!it || !known.has(String(it.id))) throw new BadRequestException(`Свойство «${String(it?.id || '')}» не найдено`);
      if (it.has !== null && typeof it.has !== 'boolean') throw new BadRequestException('Отметка — есть, нет или снять');
      if (it.note !== undefined && it.note !== null && (typeof it.note !== 'string' || it.note.length > 120)) {
        throw new BadRequestException('Заметка — до 120 символов');
      }
    }
    const marks = await this.store.setProps(target.id, items.map(it => ({ id: String(it.id), has: it.has, note: it.note })), user.id);
    const today = this.today();
    const [shifts, ai, tg, hours] = await Promise.all([
      this.data.shiftToday([target.id]), this.data.aiLight([target.id]), this.data.telegramLinked([target.id]),
      this.data.weekHours([target.id], weekStart(today)),
    ]);
    const base = utilitiesOf({ ai: ai[target.id], tg: tg[target.id], shift: shifts[target.id] ?? null, weekHours: hours[target.id]?.hours });
    this.changed([user.id, target.id]);
    return personProps(cfg.props, marks, this.autoProps(base), normRole(target.role), 'founder');
  }

  /** POST /game/fact — мэр этого бизнеса или основатель сам вписывает «сделано» (ручное здание или дом-продукт). */
  async setFact(user: GameViewer, body: { townId: string; buildingId: string; fact: number }): Promise<{ ok: true }> {
    this.assertMember(user);
    if (user.impersonatorId) throw new ForbiddenException('Под «Войти как» цифры не меняются');
    const cfg = await this.config();
    const { town, building } = this.townBuilding(cfg, String(body.townId || ''), String(body.buildingId || ''));
    if (!canDecideTown(town, user.id, canManageGame(user))) throw new ForbiddenException('Цифру вписывает мэр этого бизнеса или основатель');
    let fact: number;
    try {
      fact = validateFactValue(building, body.fact);
    } catch (e: any) {
      throw new BadRequestException(String(e?.message || 'Неверная цифра'));
    }
    const ok = await this.store.setBuildingFact(town.id, building.id, fact, this.worldValue(cfg));
    if (!ok) throw new BadRequestException('Здание не найдено');
    this.changed([user.id, ...(town.team || []), town.mayorId, ...(await this.founderIds())]);
    return { ok: true };
  }
}
