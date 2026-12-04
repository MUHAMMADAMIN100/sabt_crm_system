/**
 * «Игра» — начальные данные и постоянные правила (04.12.2026, docs/GAME_SPEC.md).
 *
 * Перенесено из макета (biz-tools/world-methods.js → seed(), people-methods.js →
 * seedPeople()). Числа опыта — по ТЗ §4: в макете были ещё «указ +25», «цель +100»
 * и «серия ×1,1» — их нет ни в ТЗ, ни в расчёте, поэтому и в правилах их нет
 * (игра не обещает того, чего не считает).
 *
 * Бизнесы и Цитадель — только начальное значение: основатель меняет их через
 * PUT /game/world и PUT /game/settings, сохраняется в game_settings.
 */
import { UserRole } from '../users/user.entity';
import { GOAL_COINS } from './game-goals.types';
import type {
  AchievementView, BuildingKind, BuildingSource, CraftKind, GamePropertyDef, GameWorldConfig, NpcLook, RoleCraftRule, RulesView,
  Town, TownBuilding,
} from './game.types';

// ─── Ключи game_settings ────────────────────────────────────────────────

export const GAME_SETTING_KEYS = {
  /** Бизнесы, здания, дороги, ручные цифры — GameWorldConfig. */
  world: 'world',
  /** Счёт фонда, сумма, уровень и уровни Цитадели — GameCitadelSettings. */
  citadel: 'citadel',
  /** Дата начала игры — GameStartSettings. */
  start: 'start',
  /** v3: каталог свойств / оснащения человека — GamePropertyDef[] (правит основатель). */
  props: 'props',
} as const;

/** С какого дня считаются опыт, уровни, серия, кирпичи, кристаллы, лента и сундуки (ТЗ §2).
 *  05.12.2026, владелец: «сезон с нуля» — команда приходит в игру, где ничего не построено
 *  (раньше было 2026-10-01; сохранённую дату раньше этой сервер один раз поднимает, season1At). */
export const START_DATE = '2026-12-05';

export interface GameStartSettings {
  startDate: string;
}

// ─── Опыт ───────────────────────────────────────────────────────────────

/** Опыт сотрудника (ТЗ §4). День сдачи и дедлайна — по Душанбе. */
export const XP_POINTS = {
  /** Закрыта в день дедлайна. */
  onTime: 10,
  /** Закрыта на день и больше раньше дедлайна. */
  early: 15,
  /** Закрыта после дня дедлайна. */
  late: 3,
  /** Звезда (похвала) от основателя. */
  praise: 20,
  /** Сундук: все квесты дня закрыты. */
  chest: 20,
  /** Заявка «сделали результат» подтверждена мэром или основателем (05.12.2026). */
  result: 10,
  /** v3: «изучил» по бизнесу одобрили (не больше WEEK_CAPS.learning в неделю). */
  learning: 5,
  /** v3: идею по бизнесу одобрили (не больше WEEK_CAPS.idea в неделю). */
  idea: 5,
  /** v3: монтаж / дизайн «чистовик» — прошёл проверку без правок: +5 × вес. */
  cleanPerWeight: 5,
  /** v3, продажи: лид поднялся на этаж воронки (раз на пару «лид — этап»). */
  leadStep: 5,
  /** v3, продажи: сделка выиграна (это же кристалл клану). */
  wonDeal: 50,
  /** v3, мэр: заявку решил за 24 ч (не больше WEEK_CAPS.pmQuick в неделю). */
  pmQuick: 3,
  /** v3: этап бизнеса дошёл до плана месяца — мэру (событие goal). */
  goal: 30,
  /** v3, съёмка: все карточки съёмочного дня (проект + день) сняты в срок — выезд. */
  shootDay: 20,
  /** v3, разработка: проект перешёл на новый этап — каждому, у кого за 14 дней были его задачи. */
  devStage: 30,
  /** v3, разработка: проект сдан (devStage 6). */
  devDone: 100,
} as const;

/** v3 (ревью): целей месяца с опытом у одного мэра — не больше (остальные — только золото клану). */
export const GOAL_XP_MONTH_CAP = 3;

/**
 * v3 (ревью): «Личное развитие» (game-goals) — опыт с лимитами: отметка не больше 1 раза в
 * день (до checkin), цель выполнена — от doneMinDays дней и не больше 1 в неделю (до done).
 */
export const GOAL_XP_CAPS = { checkin: 5, done: 50, doneMinDays: 14 } as const;

/** v3 (ревью): шагов лидов с опытом у одного человека за день — не больше. */
export const LEAD_STEPS_DAY_CAP = 10;

/**
 * v3.1 (05.12.2026, владелец): МОНЕТЫ — одна валюта всех ролей, только за свой результат В СРОК
 * (AUDIT.md C). Считаются из тех же событий CRM, что и опыт, но напрямую (не «опыт ÷ 10»):
 * опоздание, шаг лида, быстрое решение мэра, «изучил», идея и звезда монет не дают (только опыт
 * для уровня). Задача самому себе — без монет (как кирпич раньше). Основатель монет не зарабатывает.
 */
export const COIN_POINTS = {
  /** Задача (ролик, публикация, съёмка, этап) закрыта в срок или раньше — × вес. */
  onTime: 1,
  /** Монтаж / дизайн прошёл проверку без правок — бонус × вес. */
  cleanPerWeight: 1,
  /** Сундук дня: все дела дня закрыты. */
  chest: 2,
  /** Заявка «сделали результат» подтверждена («изучил» и идея — без монет). */
  result: 1,
  /** Съёмка: снято 100% плана съёмочного дня в срок. */
  shootDay: 3,
  /** Продажи: сделка выиграна и оплачена (с проектом CRM). */
  wonDeal: 5,
  /** Мэр: этап бизнеса принят в срок (дошёл до плана месяца). */
  goal: 3,
  /** Разработка: проект перешёл на новый этап — каждому из команды проекта. */
  devStage: 3,
  /** Разработка: проект сдан клиенту. */
  devDone: 10,
  /** Личное развитие: отметка дня (не чаще раза в день). */
  goalCheckin: GOAL_COINS.checkin,
  /** Личное развитие: цель выполнена (от GOAL_XP_CAPS.doneMinDays дней, раз в неделю). */
  goalDone: GOAL_COINS.done,
} as const;

/** «1 монета», «2 монеты», «5 монет» — для подсказок правил. */
export function coinsLabel(n: number): string {
  const a = Math.abs(Math.round(n)) % 100;
  const b = a % 10;
  const w = a > 10 && a < 20 ? 'монет' : b === 1 ? 'монета' : b >= 2 && b <= 4 ? 'монеты' : 'монет';
  return `+${n} ${w}`;
}

/** v3: сложность работы ×1 / ×2 / ×3 умножает опыт задачи (своя задача — без веса). */
export const CRAFT_WEIGHT_RULES = {
  /** storyPoints — больше не источник веса (исполнитель правит их сам); оставлено для совместимости. */
  points: [2, 7],
  /** estimatedHours: <3 → ×1, 3–8 → ×2, >8 → ×3. */
  hours: [3, 8],
} as const;

/** v3: сколько раз в неделю дают опыт «изучил», «идея» и быстрые решения мэра. */
export const WEEK_CAPS = { learning: 3, idea: 3, pmQuick: 10 } as const;

/** Опыт основателя — из недель «Кабинета CEO» (ТЗ §4). */
export const CEO_XP_POINTS = {
  priority: 30,
  oneOnOne: 20,
  delegated: 15,
  checkin: 25,
  leader: 50,
  strategyHour: 5,
} as const;

/** С какого индекса руководителя даётся +50. */
export const CEO_LEADER_XP_FROM = 70;

/**
 * Решение владельца 04.12.2026 — чтобы опыт и кирпичи не накручивали:
 *  - задача, которую человек поставил сам себе (selfMade: createdById = исполнитель),
 *    даёт не больше SELF_MADE_XP_CAP опыта и НЕ даёт кирпича;
 *  - кирпич считается за пару «задача — исполнитель» (у задачи с очередью
 *    исполнителей кирпич получает каждый, кто закрыл свой шаг в срок);
 *  - личные задачи (scope='personal' — заметки создателя) не считаются вовсе.
 */
export const SELF_MADE_XP_CAP = 5;

/** Правила опыта — подробности для подсказок (на экране сотрудника — 5 фраз RULES_SIMPLE). */
export const XP_RULES: [string, string][] = [
  ['Задача закрыта в срок (в день дедлайна)', `+${XP_POINTS.onTime} × вес`],
  ['Задача закрыта раньше срока (на день и больше)', `+${XP_POINTS.early} × вес`],
  ['Задача закрыта с опозданием', `+${XP_POINTS.late} × вес`],
  ['Вес сложности: лёгкая, средняя, сложная работа', '×1, ×2, ×3'],
  ['Монтаж или дизайн сдан без правок', `+${XP_POINTS.cleanPerWeight} × вес`],
  ['Задача, которую вы поставили сами себе', `не больше +${SELF_MADE_XP_CAP}, без кирпича`],
  ['Личная задача (заметка)', 'не считается'],
  ['Задача без дедлайна', 'не считается (как в KPI)'],
  ['Звезда от основателя', `+${XP_POINTS.praise}`],
  ['Все квесты дня закрыты — сундук', `+${XP_POINTS.chest} и украшение`],
  ['Результат бизнеса подтвердил мэр («сделали результат»)', `+${XP_POINTS.result}`],
  ['«Изучил» или идея по бизнесу одобрены', `+${XP_POINTS.learning} (до ${WEEK_CAPS.learning} в неделю)`],
  ['Монеты', 'за работу в срок (не за опыт) — тратятся на здания и призы'],
  ['Серия прервалась — закройте просрочку за 24 ч', 'серия вернётся (раз в неделю)'],
  ['Переработка (больше 45 ч в неделю)', 'опыта не даёт — сад завянет'],
];

export const CEO_XP_RULES: [string, string][] = [
  ['Приоритет недели выполнен', `+${CEO_XP_POINTS.priority}`],
  ['Встреча 1:1 проведена', `+${CEO_XP_POINTS.oneOnOne}`],
  ['Задача делегирована', `+${CEO_XP_POINTS.delegated} за каждую`],
  ['Итоги недели отправлены', `+${CEO_XP_POINTS.checkin}`],
  [`Индекс руководителя ${CEO_LEADER_XP_FROM}+`, `+${CEO_XP_POINTS.leader}`],
  ['Час на стратегию', `+${CEO_XP_POINTS.strategyHour} за каждый полный час`],
];

// ─── Звания ─────────────────────────────────────────────────────────────

/** Звания по роли (ключ UserRole): у сотрудников новое каждые 3 уровня, у
 *  основателя — каждые 4. Списки СММ, видеографа, монтажёра-дизайнера, продаж,
 *  разработчика и основателя — из макета; остальные роли — дописаны 04.12.2026
 *  в том же духе (в макете их не было). designer упразднена → video_editor. */
export const TITLES: Record<string, string[]> = {
  founder: ['Староста', 'Мэр', 'Губернатор', 'Магнат', 'Император'],
  admin: ['Смотритель', 'Управляющий', 'Хранитель порядка', 'Мастер систем', 'Легенда порядка'],
  smm_director: ['Старший автор', 'Шеф контента', 'Директор ленты', 'Стратег соцсетей', 'Легенда СММ'],
  smm_specialist: ['Новичок ленты', 'Автор', 'Контент-мейкер', 'Мастер контента', 'Гуру соцсетей'],
  sales_manager_smm: ['Стажёр продаж', 'Переговорщик', 'Охотник за сделками', 'Мастер продаж', 'Легенда продаж'],
  sales_manager_dev: ['Стажёр продаж', 'Переговорщик', 'Охотник за сделками', 'Мастер продаж', 'Легенда продаж'],
  dev_director: ['Тимлид', 'Техлид', 'Главный архитектор', 'Директор кода', 'Легенда разработки'],
  pm_dev: ['Стажёр проектов', 'Контролёр', 'Хранитель качества', 'Мастер проектов', 'Легенда проектов'],
  developer: ['Джуниор', 'Разработчик', 'Мастер кода', 'Архитектор', 'Легенда кода'],
  videographer: ['Стажёр-оператор', 'Оператор', 'Режиссёр рилсов', 'Мастер кадра', 'Легенда съёмок'],
  video_editor: ['Стажёр монтажа', 'Монтажёр', 'Мастер склейки', 'Художник монтажа', 'Легенда монтажа'],
  producer: ['Помощник продюсера', 'Продюсер', 'Организатор съёмок', 'Мастер продакшна', 'Легенда продакшна'],
  targetologist: ['Стажёр рекламы', 'Таргетолог', 'Охотник за охватами', 'Мастер рекламы', 'Легенда рекламы'],
  stories_checker: ['Наблюдатель', 'Контролёр сторис', 'Страж сторис', 'Мастер контроля', 'Легенда контроля'],
  employee: ['Помощник', 'Менеджер', 'Друг клиентов', 'Мастер сервиса', 'Легенда сервиса'],
};

/** Если роли нет в TITLES. */
export const DEFAULT_TITLES = ['Новичок', 'Мастер', 'Эксперт', 'Профи', 'Легенда'];

/** Подписи ролей в игре («СММ-специалист»). */
export const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.ADMIN]: 'Администратор',
  [UserRole.FOUNDER]: 'Основатель',
  [UserRole.SMM_DIRECTOR]: 'Руководитель СММ',
  [UserRole.SMM_SPECIALIST]: 'СММ-специалист',
  // Упразднена 18.11.2026 — её люди теперь «Монтажёр-дизайнер».
  [UserRole.DESIGNER]: 'Монтажёр-дизайнер',
  [UserRole.SALES_MANAGER_SMM]: 'Менеджер продаж (СММ)',
  [UserRole.SALES_MANAGER_DEV]: 'Менеджер продаж (разработка)',
  [UserRole.DEV_DIRECTOR]: 'Руководитель разработки',
  [UserRole.PM_DEV]: 'Проект-менеджер (разработка)',
  [UserRole.DEVELOPER]: 'Разработчик',
  [UserRole.VIDEOGRAPHER]: 'Видеограф',
  [UserRole.VIDEO_EDITOR]: 'Монтажёр-дизайнер',
  [UserRole.PRODUCER]: 'Продюсер',
  [UserRole.TARGETOLOGIST]: 'Таргетолог',
  [UserRole.STORIES_CHECKER]: 'Проверяющий сторис',
  [UserRole.EMPLOYEE]: 'Сотрудник',
};

export function roleLabel(role: string | null | undefined): string {
  return (ROLE_LABELS as Record<string, string>)[role || ''] || 'Сотрудник';
}

// ─── Награды ────────────────────────────────────────────────────────────

/** 12 наград из макета: tier bronze|silver|gold, who all|ceo. */
export const ACHIEVEMENTS: Omit<AchievementView, 'unlocked'>[] = [
  { id: 'first-100', name: 'Сотня', rule: '100 задач закрыто', tier: 'bronze', who: 'all', icon: 'check' },
  { id: 'streak-7', name: 'Неделя чистоты', rule: '7 дней без просрочек', tier: 'bronze', who: 'all', icon: 'flame' },
  { id: 'streak-30', name: 'Месяц без просрочек', rule: '30 дней без просрочек', tier: 'gold', who: 'all', icon: 'flame' },
  { id: 'early-bird', name: 'Раньше срока', rule: '10 задач сдано раньше срока', tier: 'silver', who: 'all', icon: 'clock' },
  { id: 'goal-hit', name: 'Цель взята', rule: 'Цель месяца выполнена', tier: 'silver', who: 'all', icon: 'target' },
  { id: 'team-quest', name: 'Командный игрок', rule: 'Командный квест выполнен', tier: 'silver', who: 'all', icon: 'users' },
  { id: 'mayor-order', name: 'Указ выполнен', rule: '5 указов основателя в срок', tier: 'bronze', who: 'all', icon: 'scroll' },
  { id: 'level-10', name: 'Легенда', rule: '10-й уровень', tier: 'gold', who: 'all', icon: 'star' },
  { id: 'fire-fighter', name: 'Пожарный', rule: '3 пожара потушено делегированием', tier: 'bronze', who: 'ceo', icon: 'drop' },
  { id: 'delegator', name: 'Делегатор', rule: '5 задач делегировано за неделю', tier: 'silver', who: 'ceo', icon: 'share' },
  { id: 'one-on-one', name: 'Ближе к людям', rule: 'Все 1:1 месяца проведены', tier: 'silver', who: 'ceo', icon: 'chat' },
  { id: 'strategist', name: 'Стратег', rule: '30% времени на стратегию 4 недели подряд', tier: 'gold', who: 'ceo', icon: 'compass' },
];

// ─── Город, ресурсы, Цитадель ───────────────────────────────────────────

/** Рабочий день в часах — для «через сколько» (как H = 8 в макете). */
export const WORKDAY_HOURS = 8;

/** Сад вянет, если за календарную неделю пн–вс в «Сменах» больше стольких часов. */
export const OVERWORK_HOURS = 45;

/** Свет горит, если к ИИ обращались за столько последних дней. */
export const AI_LIGHT_DAYS = 7;

/** Квестов дня не больше. */
export const QUESTS_MAX = 3;

/** Строители: у основателя — 3 (= приоритеты недели), у сотрудника — 2
 *  (одновременно в работе). Цитадель ур. 3 даёт сотрудникам 3 (см. levels). */
export const BUILDERS = { ceo: 3, employee: 2 } as const;

/** Битва месяца: ★ — план бизнеса 50%+, ★★ — 75%+, ★★★ — 100%. */
export const WAR_STARS = [50, 75, 100];

/** Коммуналка дома: свет = ИИ, вода = Telegram, тепло = смена, сад = без переработок. */
export const UTILITY_NAMES: { key: 'ai' | 'tg' | 'shift' | 'rest'; name: string }[] = [
  { key: 'ai', name: 'Свет' },
  { key: 'tg', name: 'Вода' },
  { key: 'shift', name: 'Тепло' },
  { key: 'rest', name: 'Сад' },
];

/** Ресурс клана (ТЗ §2). v3.1 (владелец 05.12.2026): одна валюта — монеты команды за сезон;
 *  золота, кирпичей и кристаллов как ресурсов больше нет. */
export const RESOURCES = {
  coins: { name: 'Монеты', what: 'монеты всей команды за сезон — за работу в срок' },
} as const;

/** Этажи дома продажника = этапы воронки (как LEAD_FUNNEL в clients/client-lead.entity.ts),
 *  подписи — как на сайте (frontend/src/lib/salesStages.ts). */
export const GAME_FUNNEL = ['new', 'waiting', 'meeting', 'proposal', 'contract', 'won'] as const;
export const LEAD_STAGE_LABELS: Record<string, string> = {
  new: 'Новый', waiting: 'Контакт', meeting: 'Встреча', proposal: 'КП', contract: 'Договор', won: 'Выиграно',
};

/** Украшения за сундук — по порядку (выбор украшений — этап 2). */
export const CHEST_DECORATIONS = ['Фонарь', 'Клумба', 'Скамейка', 'Дерево', 'Флаг', 'Колодец', 'Беседка', 'Фонтан'];

/** Что нужно для уровня Цитадели. v3.1: только монеты команды за сезон. */
export interface CitadelNeed {
  coins: number;
  /** @deprecated v3.1: ресурсов кроме монет нет — в старых сохранённых настройках, не читается. */
  gold?: number;
  /** @deprecated v3.1: см. gold. */
  bricks?: number;
  /** @deprecated v3.1: см. gold. */
  crystals?: number;
}

/** Уровень Цитадели в настройках. */
export interface CitadelLevelDef {
  level: number;
  name: string;
  need: CitadelNeed;
  /** Задача уровня («Найти помещение…»), null — нет. */
  task: string | null;
  unlocks: string;
  /** Сколько строителей у сотрудников с этого уровня (иначе BUILDERS.employee). */
  employeeBuilders?: number;
}

/** game_settings['citadel']. */
export interface GameCitadelSettings {
  title: string;
  /** @deprecated v3: денег в игре нет — счёт фонда не читается, всегда null. */
  accountId: string | null;
  /** @deprecated v3: суммы на студию нет — всегда 0. */
  need: number;
  /** Текущий уровень (улучшает основатель, когда требования выполнены). */
  level: number;
  levels: CitadelLevelDef[];
}

/** Цитадель «Своя студия» — уровни из макета (people-methods.js, clan.levels). */
export const DEFAULT_CITADEL: GameCitadelSettings = {
  title: 'Своя студия',
  accountId: null,
  need: 0,
  // 05.12.2026, «сезон с нуля»: Цитадель начинается с первого уровня.
  level: 1,
  // v3.1: каждый уровень — монеты всей команды за сезон (одна валюта, без денег).
  levels: [
    { level: 1, name: 'Котлован', need: { coins: 0 }, task: null, unlocks: 'Клан основан' },
    { level: 2, name: 'Фундамент', need: { coins: 1000 }, task: null,
      unlocks: 'Украшения: фонари и сад во всех городах' },
    { level: 3, name: 'Стены', need: { coins: 3000 },
      task: 'Найти помещение для студии — 3 варианта к 20 декабря',
      unlocks: 'Квартал «Студия» в каждом городе', employeeBuilders: 3 },
    { level: 4, name: 'Башни', need: { coins: 6000 }, task: 'Купить свет, камеры и фон',
      unlocks: 'Здания 5-го уровня, праздник команды (решает основатель)' },
    { level: 5, name: 'Флаг', need: { coins: 10000 }, task: 'Открыть студию',
      unlocks: 'Своя студия WeBrand открыта' },
  ],
};

/** Монет команды для уровня по умолчанию (старые настройки без coins); выше 5-го — +5000 за уровень. */
export function defaultCitadelCoins(level: number): number {
  const d = DEFAULT_CITADEL.levels.find(l => l.level === level);
  if (d) return d.need.coins;
  const top = DEFAULT_CITADEL.levels[DEFAULT_CITADEL.levels.length - 1];
  return level > top.level ? top.need.coins + (level - top.level) * 5000 : 0;
}

// ─── Бизнесы (города) ──────────────────────────────────────────────────

/** Путь стартапа (WorldView.startupPath). */
export const STARTUP_PATH = ['Идея', 'Исследование', 'MVP', 'Пилоты', 'Первые клиенты', 'Рост'];

/**
 * Внимание основателя за неделю (04.12.2026, цель владельца — «моё внимание всем
 * проектам»): очки за его действия в CRM по бизнесу. Задача, поставленная им, — 3;
 * его комментарий к задаче бизнеса — 1; встреча по проекту бизнеса — 3; приоритет
 * недели («Кабинет CEO»), привязанный к задаче бизнеса, — 5.
 */
export const ATTENTION_POINTS = { task: 3, comment: 1, meeting: 3, priority: 5 } as const;

/** Сколько дней назад искать последнее действие основателя («N дней без внимания»). */
export const ATTENTION_LOOKBACK_DAYS = 60;

/**
 * Автоподбор проектов CRM для бизнесов-проектов при первом чтении карты (04.12.2026):
 * имя проекта содержит одно из слов (без учёта регистра, как ILIKE '%…%').
 * Подобранное сохраняется в game_settings.world, дальше правит основатель.
 */
export const CRM_NAME_PATTERNS: Record<string, string[]> = {
  cast: ['namo'],
  sabt: ['sabt', 'сабт'],
  samad: ['samad', 'самад'],
};

/** День чек-ина CEO по умолчанию (пятница, как DEFAULT_REMINDERS.checkin в ceo.logic). */
export const CEO_CHECKIN_DAY = 5;

const MANUAL: BuildingSource = { type: 'manual' };

/** Здание = этап бизнеса. x, y — левый верхний угол картинки 132×132 на карте 1264×740. */
function B(
  id: string, type: BuildingKind, color: string, name: string, unit: string,
  fact: number, plan: number, level: number, x: number, y: number, source: BuildingSource = MANUAL,
  opts: { mode?: 'count' | 'level'; startFact?: number } = {},
): TownBuilding {
  // 04.12.2026: «сделано» по умолчанию всегда 0 — цифры из примеров макета в CRM не идут;
  // у зданий из CRM факт считает сервер, ручные вписывают основатель и мэр.
  // 05.12.2026: стартовый факт — только явно (opts.startFact): MVP Sabt и прототип Samad уже есть = 1.
  void fact;
  const b: TownBuilding = { id, type, color, name, unit, fact: opts.startFact ?? 0, plan, level, x, y, source };
  if (opts.mode) b.mode = opts.mode;
  return b;
}

/** Дом-продукт (сайт, бот, канал, MVP, прототип): fact — подтверждённые улучшения из plan. */
const LEVEL = (startFact = 0) => ({ mode: 'level' as const, startFact });

/**
 * Пять городов из макета (world-methods.js → seed(), без задач — задачи
 * берутся из CRM через game_task_links). WeBrand — столица: районы СММ и
 * Разработка; Namo, Sabt, Samad.
 *
 * Источники (ТЗ §5): заявки, договоры, публикации и «Оплатили» СММ, заявки, сдача и
 * «Оплатили» разработки — из CRM; у них fact = 0 (его подставляет сервер). Остальное
 * manual — fact/plan как в макете, пока основатель не впишет свои.
 * v3 (05.12.2026, владелец): денег в игре нет — «Оплатили» = сколько клиентов оплатили
 * за месяц (штуки, paid_clients), а не сумма.
 */
export const DEFAULT_TOWNS: Town[] = [
  {
    id: 'smm', brand: 'WeBrand', name: 'WeBrand · СММ', kind: 'agency', stage: 'Бизнес',
    sub: 'Маркетинговое агентство: ведение соцсетей клиентов', color: '#2DD4BF',
    goal: 'Цель декабря: 8 новых договоров и ни одного просроченного отчёта', hall: { x: 70, y: 440 },
    districts: [['Квартал продаж', 90, 28], ['Производство', 600, 24], ['Клиенты', 520, 410]],
    buildings: [
      B('a', 'post', '#60A5FA', 'Заявки', 'заявок', 0, 40, 3, 90, 70, { type: 'new_leads', direction: 'smm' }),
      B('b', 'office', '#60A5FA', 'Договоры', 'договоров', 0, 8, 2, 330, 110, { type: 'won_deals', direction: 'smm' }),
      B('c', 'library', '#A78BFA', 'Контент-план', 'планов', 11, 11, 2, 570, 70),
      B('d', 'studio', '#2DD4BF', 'Съёмка', 'рилсов', 28, 36, 3, 810, 110),
      B('e', 'workshop', '#2DD4BF', 'Монтаж', 'рилсов', 22, 36, 2, 1050, 70),
      // Публикации СММ = рилсы и посты за месяц, поэтому единица — «публикаций».
      B('f', 'tower', '#2DD4BF', 'Публикация', 'публикаций', 0, 36, 2, 1060, 360, { type: 'content_published' }),
      B('g', 'archive', '#FB7185', 'Отчёт клиенту', 'отчётов', 4, 11, 1, 820, 450),
      B('h', 'crossroad', '#FBBF24', 'Продлили договор?', 'клиентов', 8, 11, 1, 580, 490),
      B('i', 'bank', '#4ADE80', 'Оплатили', 'клиентов', 0, 11, 2, 330, 460, { type: 'paid_clients', direction: 'smm' }),
    ],
    roads: [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f'], ['f', 'g'], ['g', 'h'], ['h', 'i']],
    crm: { projectIds: [], directions: ['smm'] },
    attentionTarget: 30,
    team: [],
    mayorId: null,
  },
  {
    id: 'dev', brand: 'WeBrand', name: 'WeBrand · Разработка', kind: 'agency', stage: 'Бизнес',
    sub: 'Сайты и приложения для клиентов агентства', color: '#A78BFA',
    goal: 'Цель декабря: сдать сайт клиники до 10 числа', hall: { x: 110, y: 450 },
    districts: [['Продажи', 110, 40], ['Мастерские', 640, 40], ['Сдача', 600, 410]],
    buildings: [
      B('a', 'post', '#60A5FA', 'Заявки', 'заявок', 0, 12, 2, 110, 90, { type: 'new_leads', direction: 'development' }),
      B('b', 'office', '#60A5FA', 'ТЗ и смета', 'смет', 4, 5, 1, 360, 70),
      B('c', 'workshop', '#A78BFA', 'Дизайн', 'макетов', 3, 4, 2, 610, 110),
      B('d', 'lab', '#A78BFA', 'Разработка', 'проектов', 2, 4, 1, 860, 70),
      B('e', 'archive', '#FB7185', 'Сдача', 'проектов', 0, 3, 1, 860, 430, { type: 'won_deals', direction: 'development' }),
      B('f', 'bank', '#4ADE80', 'Оплатили', 'клиентов', 0, 3, 2, 590, 460, { type: 'paid_clients', direction: 'development' }),
    ],
    roads: [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f']],
    crm: { projectIds: [], directions: ['development'] },
    attentionTarget: 25,
    team: [],
    mayorId: null,
  },
  // 05.12.2026, владелец («стартапы v3»): Namo, Sabt, Samad — реальные шаги. Дома-продукты
  // (mode 'level': сайт, бот, канал, MVP, прототип) достраиваются подтверждёнными улучшениями;
  // «Платящие клиенты» (v3) — штуки, не деньги: растут заявками команды. Команда — наши
  // люди (Town.team), мэр — PM (Town.mayorId) подтверждает заявки «сделали результат».
  {
    id: 'cast', brand: 'Namo', name: 'Namo', kind: 'marketplace', stage: 'Разработка',
    sub: 'Бренды и модели, актёры, UGC-авторы находят друг друга через нас', color: '#FB7185',
    goal: 'Первая цель: 300 анкет в базе, сайт, бот и канал запущены, первые оплаты', hall: { x: 110, y: 450 },
    districts: [['Лица', 90, 40], ['Продукт', 520, 40], ['Клиенты', 980, 40]],
    buildings: [
      B('a', 'library', '#FB7185', 'База лиц', 'анкет', 0, 300, 1, 90, 90, { type: 'casting_base' }),
      B('b', 'lab', '#FB7185', 'Сайт', 'улучшений', 0, 10, 1, 320, 120, MANUAL, LEVEL()),
      B('c', 'workshop', '#60A5FA', 'Телеграм-бот', 'улучшений', 0, 10, 1, 550, 90, MANUAL, LEVEL()),
      B('d', 'tower', '#60A5FA', 'Телеграм-канал', 'улучшений', 0, 10, 1, 780, 120, MANUAL, LEVEL()),
      B('e', 'bank', '#4ADE80', 'Платящие клиенты', 'клиентов', 0, 3, 1, 1010, 90),
    ],
    roads: [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e']],
    crm: { projectIds: [], directions: [] },
    attentionTarget: 15,
    team: [],
    mayorId: null,
  },
  {
    id: 'sabt', brand: 'Sabt', name: 'Sabt', kind: 'startup', stage: 'MVP',
    sub: 'Сервис для тех, кто работает по записи: запись, продажи, СММ', color: '#38BDF8',
    goal: 'Первая цель: 10 клиентов и первые оплаты', hall: { x: 110, y: 450 },
    districts: [['Продукт', 110, 40], ['Клиенты', 640, 40]],
    buildings: [
      B('a', 'lab', '#38BDF8', 'MVP', 'улучшений', 0, 10, 1, 110, 90, MANUAL, LEVEL(1)),
      B('b', 'post', '#60A5FA', 'Instagram', 'лидов', 0, 100, 1, 400, 110),
      B('c', 'office', '#60A5FA', 'Клиенты', 'клиентов', 0, 10, 1, 690, 90),
      B('d', 'bank', '#4ADE80', 'Платящие клиенты', 'клиентов', 0, 5, 1, 980, 110),
    ],
    roads: [['a', 'b'], ['b', 'c'], ['c', 'd']],
    crm: { projectIds: [], directions: [] },
    attentionTarget: 15,
    team: [],
    mayorId: null,
  },
  {
    id: 'samad', brand: 'Samad', name: 'Samad', kind: 'startup', stage: 'Прототип',
    sub: 'Продукт для застройщиков', color: '#F59E0B',
    goal: 'Первая цель: пилот с застройщиком и 2 договора', hall: { x: 110, y: 450 },
    districts: [['Продукт', 110, 40], ['Пилот', 640, 40]],
    buildings: [
      B('a', 'lab', '#F59E0B', 'Прототип', 'улучшений', 0, 10, 1, 110, 90, MANUAL, LEVEL(1)),
      B('b', 'office', '#60A5FA', 'Пилот', 'пилот', 0, 1, 1, 400, 110),
      B('c', 'archive', '#60A5FA', 'Договоры', 'договоров', 0, 2, 1, 690, 90),
      B('d', 'bank', '#4ADE80', 'Платящие клиенты', 'клиентов', 0, 1, 1, 980, 110),
    ],
    roads: [['a', 'b'], ['b', 'c'], ['c', 'd']],
    crm: { projectIds: [], directions: [] },
    attentionTarget: 15,
    team: [],
    mayorId: null,
  },
];

/** Стартапы, которые 04.12.2026 начались заново с простыми примерами. */
export const STARTUP_TOWN_IDS = ['cast', 'sabt', 'samad'] as const;

/** Цели стартапов из v2 (04.12.2026): v3 меняет их на новые, своё основателя — не трогает. */
export const STARTUP_V2_GOALS = [
  'Первая цель: 50 анкет в базе и 3 сделки с брендами',
  'Первая цель: 3 пилота в салонах и 5 первых клиентов',
  'Первая цель: пилот с одним застройщиком',
];

/** Мэр стартапов по умолчанию (владелец 05.12.2026): человек с именем «Самад», иначе первый pm_dev. */
export const DEFAULT_MAYOR = { name: 'самад', role: 'pm_dev' } as const;

/** Команда стартапа при первом запуске — по ролям (наши же люди). */
export const STARTUP_TEAM_ROLES: Record<string, string[]> = {
  cast: ['producer', 'videographer', 'sales_manager_smm'],
  sabt: ['developer', 'pm_dev', 'sales_manager_dev'],
  samad: ['developer', 'pm_dev', 'sales_manager_dev'],
};

/** game_settings['world'] по умолчанию. Копия — чтобы правки не портили константу. */
export const DEFAULT_WORLD: GameWorldConfig = { towns: DEFAULT_TOWNS };

export function defaultWorld(): GameWorldConfig {
  return JSON.parse(JSON.stringify(DEFAULT_WORLD));
}

export function defaultCitadel(): GameCitadelSettings {
  return JSON.parse(JSON.stringify(DEFAULT_CITADEL));
}

// ─── Внешность по умолчанию ────────────────────────────────────────────

/** Палитры — из персонажей макета. */
const SKINS = ['#F5D3B8', '#F1C9A5', '#E0AC83', '#C98E66'];
const HAIRS = ['#1B1B1F', '#2F3A4A', '#2B1E16', '#4A2F23', '#6B4A2E'];
const SHIRTS = ['#2DD4BF', '#FB7185', '#A78BFA', '#60A5FA', '#FBBF24', '#4ADE80', '#94A3B8'];
const STYLES_M: NpcLook['hairStyle'][] = ['short', 'cap', 'curly'];
const STYLES_F: NpcLook['hairStyle'][] = ['long', 'bun', 'curly'];
/** Рубашка основателя — как у «Вы» в макете. */
const FOUNDER_SHIRT = '#1E4263';

/** Аксессуар по роли: камера — видеограф, телефон — СММ, наушники — монтаж,
 *  планшет — руководители и менеджеры проектов, у разработчика — ничего. */
const ROLE_ACC: Record<string, NpcLook['acc']> = {
  videographer: 'camera',
  smm_specialist: 'phone',
  targetologist: 'phone',
  stories_checker: 'phone',
  video_editor: 'headphones',
  designer: 'headphones',
  pm_dev: 'clipboard',
  smm_director: 'clipboard',
  dev_director: 'clipboard',
  producer: 'clipboard',
  admin: 'clipboard',
  developer: 'none',
};

/** Галстук — у продажников и основателя. */
const TIE_ROLES = new Set<string>(['sales_manager_smm', 'sales_manager_dev', 'founder']);

/** FNV-1a: одно и то же число для одного id на сервере и в тестах. */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Внешность по умолчанию: цвет кожи, волос, причёска и рубашка — из id
 *  (у одного человека всегда одинаково), аксессуар и галстук — по роли. */
export function defaultLook(userId: string, role: string, gender: 'm' | 'f'): NpcLook {
  const h = hash32(String(userId || ''));
  const styles = gender === 'f' ? STYLES_F : STYLES_M;
  return {
    skin: SKINS[h % SKINS.length],
    hair: HAIRS[(h >>> 4) % HAIRS.length],
    hairStyle: styles[(h >>> 8) % styles.length],
    shirt: role === 'founder' ? FOUNDER_SHIRT : SHIRTS[(h >>> 12) % SHIRTS.length],
    acc: ROLE_ACC[role] ?? 'none',
    tie: TIE_ROLES.has(role),
  };
}

// ─── v3 (05.12.2026): ремесло роли, свойства, правила в 5 фраз ──────────

/** Ремесло роли: одна фраза на экране, подробности — в подсказке (tips). */
export const CRAFT_RULES: RoleCraftRule[] = [
  {
    kind: 'edit', name: 'Мастерская', roles: ['video_editor', 'designer'],
    line: 'Ролик сдан к дате без правок — монеты.',
    tips: [
      ['Ролик или макет сдан в срок', `${coinsLabel(COIN_POINTS.onTime)} × вес`],
      ['Сдан без правок', `ещё ${coinsLabel(COIN_POINTS.cleanPerWeight)} × вес`],
      ['Вес: макет, пост, сторис / рилс, карусель / видео', '×1 / ×2 / ×3'],
      ['Сдан с опозданием', 'без монет'],
    ],
  },
  {
    kind: 'smm', name: 'Лента', roles: ['smm_specialist', 'smm_director', 'stories_checker'],
    line: 'Публикации клиента вышли в срок — монеты.',
    tips: [
      ['Публикация в срок', coinsLabel(COIN_POINTS.onTime)],
      ['Цикл клиента выполнен по плану', 'дом растёт на этаж'],
      ['Публикация с опозданием', 'без монет'],
    ],
  },
  {
    kind: 'shoot', name: 'Выезд', roles: ['videographer', 'producer'],
    line: 'Снял весь план дня — монеты.',
    tips: [
      ['Съёмка в срок', `${coinsLabel(COIN_POINTS.onTime)} × вес`],
      ['Вес: пост / рилс / видео', '×1 / ×2 / ×3'],
      ['Снято 100% плана съёмочного дня', `ещё ${coinsLabel(COIN_POINTS.shootDay)}`],
    ],
  },
  {
    kind: 'sales', name: 'Воронка', roles: ['sales_manager_smm', 'sales_manager_dev'],
    line: 'Клиент подписал и оплатил — монеты.',
    tips: [
      ['Сделка выиграна и оплачена (проект создан)', coinsLabel(COIN_POINTS.wonDeal)],
      ['Задача в срок', `${coinsLabel(COIN_POINTS.onTime)} × вес`],
      ['Лид поднялся на этаж воронки', 'башня растёт'],
    ],
  },
  {
    kind: 'dev', name: 'Лаборатория', roles: ['developer', 'dev_director'],
    line: 'Этап проекта сдан в срок — монеты всей команде проекта.',
    tips: [
      ['Задача в срок', `${coinsLabel(COIN_POINTS.onTime)} × вес`],
      ['Вес по часам оценки: до 3 / 3–8 / больше 8', '×1 / ×2 / ×3'],
      ['Проект перешёл на новый этап', coinsLabel(COIN_POINTS.devStage)],
      ['Проект сдан', coinsLabel(COIN_POINTS.devDone)],
    ],
  },
  {
    kind: 'pm', name: 'Ратуша', roles: ['pm_dev'],
    line: 'Этап бизнеса принят в срок — монеты.',
    tips: [
      ['Этап бизнеса дошёл до плана месяца', `${coinsLabel(COIN_POINTS.goal)} (до ${GOAL_XP_MONTH_CAP} в месяц)`],
      ['Задача в срок', `${coinsLabel(COIN_POINTS.onTime)} × вес`],
      ['Решил заявку команды за 24 часа', 'команда не ждёт'],
    ],
  },
  {
    kind: 'tasks', name: 'Задачи', roles: [],
    line: 'Каждая задача в срок — монеты.',
    tips: [
      ['Задача в срок или раньше', `${coinsLabel(COIN_POINTS.onTime)} × вес`],
      ['С опозданием', 'без монет'],
    ],
  },
];

/** Ремесло роли (основной; вторая роль — если основная без ремесла). Основатель — null. */
export function craftOfRole(role: string | null | undefined, secondaryRole?: string | null): RoleCraftRule | null {
  const r = role === 'designer' ? 'video_editor' : String(role || '');
  if (r === 'founder' || r === 'admin') return null;
  const by = (x: string) => CRAFT_RULES.find(c => c.roles.includes(x)) ?? null;
  return by(r) || (secondaryRole ? by(secondaryRole === 'designer' ? 'video_editor' : secondaryRole) : null)
    || CRAFT_RULES.find(c => c.kind === 'tasks')!;
}

/** Подписи вида работы в «чем занят сейчас». */
export const CRAFT_LABELS: Record<CraftKind | 'meeting', string> = {
  edit: 'Монтаж', design: 'Дизайн', smm: 'Контент', shoot: 'Съёмка', sales: 'Продажи', dev: 'Разработка',
  pm: 'Управление', tasks: 'Задача', meeting: 'Встреча',
};

/** Правила для сотрудника — 5 коротких фраз (п.9, 14). Цифры — только в подсказках. */
export const RULES_SIMPLE: NonNullable<RulesView['simple']> = [
  { icon: 'house', text: 'Работаешь — твой город растёт.' },
  { icon: 'weight', text: 'Каждая работа — дом. Сложная работа приносит больше.' },
  { icon: 'coin', text: 'За работу в срок получаешь монеты, а монеты меняешь на призы.' },
  { icon: 'chest', text: 'Закрыл дела дня — открой сундук.' },
  { icon: 'idea', text: 'Помог бизнесу — отправь результат, идею или то, что изучил.' },
];

/** Каталог свойств по умолчанию (game_settings['props']; правит основатель, п.10). */
export const DEFAULT_PROPS: GamePropertyDef[] = [
  { id: 'internet', name: 'Интернет', icon: 'wifi', utility: 'light', auto: null, roles: [], builtIn: true },
  { id: 'ai', name: 'ИИ-помощник', icon: 'sparkles', utility: 'light', auto: 'ai', roles: [], builtIn: true },
  { id: 'subs', name: 'Подписки для работы', icon: 'instagram', utility: 'light', auto: null, roles: [], builtIn: true },
  { id: 'tg', name: 'Telegram', icon: 'telegram', utility: 'water', auto: 'tg', roles: [], builtIn: true },
  { id: 'shift', name: 'Смена', icon: 'clock', utility: 'heat', auto: 'shift', roles: [], builtIn: true },
  { id: 'rest', name: 'Отдых', icon: 'leaf', utility: 'garden', auto: 'rest', roles: [], builtIn: true },
  { id: 'laptop', name: 'Ноутбук', icon: 'laptop', utility: null, auto: null, roles: [], builtIn: true },
  { id: 'camera', name: 'Камера', icon: 'camera', utility: null, auto: null, roles: ['videographer', 'producer'], builtIn: true },
];

export function defaultProps(): GamePropertyDef[] {
  return JSON.parse(JSON.stringify(DEFAULT_PROPS));
}

/** Приборы дома по порядку. */
export const UTILITY_CHANNELS: { key: 'light' | 'water' | 'heat' | 'garden'; name: string; legacy: 'ai' | 'tg' | 'shift' | 'rest' }[] = [
  { key: 'light', name: 'Свет', legacy: 'ai' },
  { key: 'water', name: 'Вода', legacy: 'tg' },
  { key: 'heat', name: 'Тепло', legacy: 'shift' },
  { key: 'garden', name: 'Сад', legacy: 'rest' },
];

/** Тип здания нового этапа схемы по источнику цифры (§7). */
export const STAGE_TYPE_BY_SOURCE: Record<string, BuildingKind> = {
  manual: 'office', new_leads: 'post', won_deals: 'office', content_published: 'tower', paid_clients: 'bank',
  casting_base: 'library', tasks_done: 'workshop',
};
