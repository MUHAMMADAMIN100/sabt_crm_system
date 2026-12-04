// Форма ответов API «Игры» (docs/GAME_SPEC.md). Единый контракт: копия —
// backend/src/modules/game/game.types.ts; меняя форму, правьте обе стороны и ТЗ.
// Все числа — из CRM (задачи, контент-план, продажи, «Смены», «Финансы», KPI,
// кабинет CEO) или из настроек основателя; игра ничего не выдумывает.

/** Тип здания (рисунок компонента Building). */
export type BuildingKind =
  | 'post' | 'office' | 'library' | 'studio' | 'workshop' | 'tower'
  | 'archive' | 'crossroad' | 'bank' | 'lab' | 'hall';

/** Внешность персонажа (компонент Npc). */
export interface NpcLook {
  skin: string;
  hair: string;
  hairStyle: 'short' | 'long' | 'bun' | 'cap' | 'curly';
  shirt: string;
  acc: 'camera' | 'phone' | 'headphones' | 'clipboard' | 'none';
  tie?: boolean;
  pants?: string;
}

export interface LevelInfo {
  level: number;
  /** Опыт на начало уровня и на начало следующего. */
  from: number;
  to: number;
  into: number;
  need: number;
  pct: number;
  /** Звание по роли («Контент-мейкер», у основателя — «Губернатор»). */
  title: string;
  /** Следующее звание и сколько уровней до него (null — максимум). */
  nextTitle: string | null;
  levelsToNextTitle: number | null;
}

/** «Коммуналка» дома: свет = ИИ, вода = Telegram, тепло = смена, сад = без переработок. */
export interface Utilities {
  ai: boolean | null;
  tg: boolean | null;
  /** null — сегодня не рабочий день / отпуск. */
  shift: boolean | null;
  rest: boolean | null;
  weekHours: number | null;
  offCount: number;
  /** «не хватает: свет, вода» / «всё подключено». */
  summary: string;
}

/** Статус по «Сменам» и опоздания — только себе и основателю. */
export interface CrmStatus {
  status: 'working' | 'paused' | 'closed' | 'absent' | 'off' | 'vacation' | 'sick';
  mood: 'ok' | 'late' | 'vacation' | 'absent';
  /** «пришла в 09:12, опоздала на 12 мин» — с правильным родом. */
  statusText: string;
  startedLabel: string | null;
  lateMin: number | null;
  lateMonth: number;
  fined: number;
  forgiven: number;
  /** Предупредил(а) заранее (одобренная заявка на опоздание сегодня). */
  lateNotice: boolean;
  /** KPI месяца, null — нет оценки. */
  kpiPct: number | null;
}

/**
 * Энергия человека (04.12.2026, главная цель владельца — «управлять командой и их энергией»).
 * Считается из CRM: очередь задач на 7 дней против 5 рабочих дней, переработки по «Сменам»
 * (>45 ч), опоздания месяца, просрочки, разброс по проектам (переключения), отпуск.
 */
export interface EnergyView {
  value: number;
  level: 'high' | 'mid' | 'low';
  /** «7 задач на неделю при норме 5», «52 ч за неделю», «работает в 3 проектах». */
  reasons: string[];
  /** Совет основателю: «снимите Sabt или дайте помощника». */
  advice: string | null;
}

/** Доля работы человека по бизнесам за неделю (по задачам проектов бизнеса). */
export interface AllocationItem {
  townId: string;
  name: string;
  color: string;
  share: number;
  tasks: number;
}

/** Зарплата месяца — только сам человек и основатель; под «Войти как» — null. */
export interface SalaryView {
  ym: string;
  salary: number;
  bonus: number;
  fine: number;
  advance: number;
  paid: number;
  toPay: number;
}

export interface GamePerson {
  id: string;
  name: string;
  /** Роль (ключ UserRole) и подпись («СММ-специалист»). */
  role: string;
  roleLabel: string;
  /** 'f' — для окончаний («пришла»). Берётся из настройки внешности. */
  gender: 'm' | 'f';
  look: NpcLook;
  xp: number;
  level: LevelInfo;
  weekXp: number;
  lastWeekXp: number;
  streak: number;
  bestStreak: number;
  util: Utilities;
  /** Энергия 0–100 (батарейка над персонажем) и почему такая. Видят сам человек и основатель. */
  energy: EnergyView | null;
  /** null, если смотрящему не положено (чужой человек для не-основателя). */
  crm: CrmStatus | null;
  salary: SalaryView | null;
}

/** Дом сотрудника — его рабочий объект по роли. */
export interface House {
  id: string;
  name: string;
  kind: 'smm' | 'sales' | 'shoots' | 'edit' | 'dev' | 'tasks';
  plan: number;
  done: number;
  pct: number;
  /** Стадия стройки месяца. */
  stage: 'pit' | 'foundation' | 'walls' | 'roof' | 'done';
  state: 'ok' | 'slow' | 'behind' | 'late' | 'risk' | 'done';
  stateText: string;
  paceText: string;
  /** Месяцев (циклов) подряд по плану — высота и украшения дома. */
  level: number;
  isNew: boolean;
  risk: string | null;
  /** СММ: рилсы/посты; съёмки/монтаж: карточки. */
  parts: { name: string; done: number; plan: number }[];
  /** Продажи: этажи воронки. */
  funnel: { name: string; done: boolean; now: boolean }[] | null;
  /** Ссылка внутри CRM (проект, лид). */
  link: string | null;
}

export interface QuestTask {
  taskId: string;
  title: string;
  deadline: string | null;
  late: boolean;
  /** «Указ основателя». */
  fromFounder: boolean;
  xp: number;
  projectName: string | null;
  done: boolean;
}

export interface AchievementView {
  id: string;
  name: string;
  rule: string;
  tier: 'bronze' | 'silver' | 'gold';
  icon: 'check' | 'flame' | 'clock' | 'target' | 'users' | 'scroll' | 'star' | 'drop' | 'share' | 'chat' | 'compass' | 'chest';
  who: 'all' | 'ceo';
  unlocked: boolean;
}

export interface PraiseView {
  id: string;
  fromName: string;
  text: string;
  createdAt: string;
}

/** Цитадель для всех: суммы золота — только основателю (иначе null). */
export interface ResourceView {
  key: 'gold' | 'bricks' | 'crystals';
  name: string;
  what: string;
  value: number | null;
  need: number | null;
  pct: number;
  rateText: string | null;
}

export interface CitadelLevel {
  level: number;
  name: string;
  /** null у золота — смотрящему не положено видеть сумму. */
  need: { gold: number | null; bricks: number; crystals: number };
  task: string | null;
  unlocks: string;
  done: boolean;
  current: boolean;
}

export interface CitadelView {
  title: string;
  level: number;
  name: string;
  nextLevel: number | null;
  nextName: string | null;
  /** Требования следующего уровня. */
  req: { key: 'gold' | 'bricks' | 'crystals'; name: string; have: number | null; need: number | null; pct: number; days: number; etaText: string }[];
  ready: boolean;
  bottleneck: string | null;
  etaText: string;
  task: string | null;
  unlocks: string | null;
  /** Только основателю: счёт фонда и прогноз по взносам. */
  fund: { accountName: string; saved: number; need: number; left: number; months: { ym: string; amount: number }[]; etaPlan: string | null } | null;
  levels: CitadelLevel[];
  /** Настроен ли счёт фонда (иначе на экране — подсказка основателю). */
  configured: boolean;
}

export interface FeedItem {
  userId: string | null;
  name: string;
  kind: 'brick' | 'crystal' | 'gold' | 'praise' | 'citadel' | 'levelup' | 'late';
  amount: number;
  text: string;
  at: string;
}

export interface WarItem {
  townId: string;
  name: string;
  color: string;
  planPct: number;
  stars: number;
  nextText: string;
}

export interface CityHouse {
  userId: string;
  name: string;
  roleLabel: string;
  gender: 'm' | 'f';
  look: NpcLook;
  util: Utilities;
  /** По «Сменам», без опозданий для чужих: working — на работе, break — перерыв,
   *  away — дома (ушёл или ещё не отметился), vacation — отпуск/больничный, off — выходной. */
  presence: 'working' | 'break' | 'away' | 'vacation' | 'off';
  bricksWeek: number;
  isMe: boolean;
}

export interface CityView {
  viewer: 'ceo' | 'employee';
  clanName: string;
  members: number;
  resources: ResourceView[];
  citadel: CitadelView;
  builders: { total: number; busy: number; text: string };
  houses: CityHouse[];
  donations: { userId: string; name: string; bricks: number }[];
  feed: FeedItem[];
  war: WarItem[];
  warTotal: number;
  warMax: number;
}

export interface MyGameView {
  me: GamePerson;
  /** Бизнес-стройки человека (Namo, Sabt, Samad…), пусто — нет таких. */
  projects: MyProjectTown[];
  /** mine — свои заявки за 30 дней; toReview — ждут решения (только мэру и основателю). */
  requests: { mine: FactRequest[]; toReview: FactRequest[] };
  houses: House[];
  quests: QuestTask[];
  questBonus: number;
  chestAvailable: boolean;
  chestOpened: boolean;
  decorations: string[];
  restore: { taskId: string; title: string; text: string } | null;
  achievements: AchievementView[];
  praise: PraiseView[];
  builders: { total: number; busy: number };
  bricksWeek: number;
  citadelPct: number;
  /** Нормы продаж месяца (только у менеджеров продаж). */
  norms: { key: string; label: string; value: number; target: number; percent: number }[] | null;
}

// ---- Бизнесы (города) ----
export interface BuildingSource {
  /** casting_base — сколько анкет в базе кастинга CRM (Namo «База лиц»), 04.12.2026. */
  type: 'manual' | 'tasks_done' | 'won_deals' | 'new_leads' | 'revenue' | 'content_published' | 'casting_base';
  direction?: 'smm' | 'development';
}

export interface TownBuilding {
  id: string;
  type: BuildingKind;
  color: string;
  name: string;
  unit: string;
  plan: number;
  /** Для manual — число основателя; для остальных сервер подставляет факт из CRM. */
  fact: number;
  level: number;
  x: number;
  y: number;
  source: BuildingSource;
  /** 'level' — дом-продукт (сайт, бот, канал, MVP, прототип): fact = сколько улучшений
   *  подтверждено; 0 — пустой участок, каждое подтверждённое улучшение достраивает дом.
   *  Нет поля — 'count' (обычная цифра «сделано из плана»). 05.12.2026. */
  mode?: 'count' | 'level';
}

export interface Town {
  id: string;
  brand: string;
  name: string;
  kind: 'agency' | 'marketplace' | 'startup';
  stage: string;
  sub: string;
  color: string;
  goal: string;
  hall: { x: number; y: number };
  districts: [string, number, number][];
  buildings: TownBuilding[];
  roads: [string, string][];
  /** Что в CRM относится к бизнесу: проекты CRM и направления клиентов (smm / development).
   *  По ним считаются внимание основателя, распределение людей и движение проекта. */
  crm: { projectIds: string[]; directions: ('smm' | 'development')[] };
  /** Целевая доля внимания основателя, % (сумма по бизнесам ≈ 100). */
  attentionTarget: number;
  /** Команда бизнеса — наши же люди (id пользователей). Для Namo, Sabt, Samad задаётся
   *  в настройках бизнеса; пусто — команда считается по задачам. (04.12.2026) */
  team: string[];
  /** «Мэр» бизнеса — подтверждает результаты команды и сам вписывает цифры (владелец 05.12:
   *  PM Самад для Namo, Sabt, Samad). null — только основатель. */
  mayorId: string | null;
}

/** Заявка сотрудника «сделали результат» — мэр (или основатель) подтверждает, и здание растёт. */
export interface FactRequest {
  id: string;
  townId: string;
  townName: string;
  buildingId: string;
  buildingName: string;
  unit: string;
  userId: string;
  userName: string;
  /** На сколько вырос результат (для 'level' — 1 улучшение). */
  delta: number;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  reason: string | null;
}

/** Бизнес-стройка в «Моём городе»: бизнесы, где человек в команде или мэр. */
export interface MyProjectTown {
  townId: string;
  name: string;
  color: string;
  stage: string;
  isMayor: boolean;
  mayorName: string | null;
  buildings: { id: string; type: BuildingKind; name: string; unit: string; fact: number; plan: number; mode: 'count' | 'level'; source: BuildingSource['type'] }[];
}

/** Задача CRM, привязанная к зданию («закрепить»). */
export interface Job {
  id: string;
  npc: string;
  b: string;
  title: string;
  amount: number;
  unit: 'h' | 'd';
  units: number;
  late: boolean;
  deadline: string | null;
}

/**
 * Взгляд сверху на портфель (04.12.2026): куда движется каждый бизнес и куда уходит
 * внимание основателя. WeBrand — главный, приносит деньги; Namo, Sabt, Samad — проекты.
 */
export interface PortfolioTown {
  townId: string;
  name: string;
  brand: string;
  kind: 'agency' | 'marketplace' | 'startup';
  /** Движение: задачи и цифры этой недели против прошлой; «стоит» — нет активности N дней. */
  momentum: { dir: 'up' | 'flat' | 'down' | 'stopped'; text: string; doneWeek: number; doneLastWeek: number; daysIdle: number };
  /** Внимание основателя за неделю: доля его действий по бизнесу против цели. */
  attention: { share: number; target: number; points: number; daysSince: number | null; text: string };
  /** Кто работает и сколько (доля задач недели), средняя энергия этих людей. */
  team: { userId: string; name: string; share: number; energy: number }[];
  energyAvg: number | null;
  /** Ближайшая веха: план месяца или следующая стадия стартапа. */
  milestone: string;
  /** Только WeBrand и только основателю: выручка и прибыль месяца из «Финансов». */
  money: { revenue: number; profit: number; ym: string } | null;
}

export interface WorldView {
  portfolio: PortfolioTown[];
  /** Заявки «сделали результат», ждущие решения (основателю — все). */
  requests: FactRequest[];
  /** Три главных хода основателя по всему портфелю: где нужен его ход прямо сейчас. */
  moves: { text: string; townId: string | null; userId: string | null; kind: 'attention' | 'energy' | 'stalled' | 'overdue' | 'free' }[];
  /** Часы команды, ушедшие на проекты кроме WeBrand, за неделю (по задачам) — «сколько WeBrand отдаёт проектам». */
  investedShare: number;
  towns: (Town & { jobs: Job[] })[];
  team: {
    id: string; name: string; role: string; roleLabel: string; gender: 'm' | 'f'; look: NpcLook;
    /** Где сейчас по «Сменам» (экран основателя). */
    presence: CityHouse['presence'];
    /** «пришёл в 09:05 — вовремя, сейчас перерыв»; null — смены нет. */
    statusText: string | null;
  }[];
  /** Путь стартапа (для kind !== 'agency'). */
  startupPath: string[];
}

/** Конфиг, который основатель сохраняет через PUT /game/world. */
export interface GameWorldConfig {
  towns: Town[];
}

// ---- Основатель ----
export interface CeoTownView {
  me: GamePerson;
  week: { weekStart: string; label: string; isCheckinDay: boolean; submitted: boolean; streak: number };
  leader: { value: number | null; color: string; parts: { key: string; label: string; got: number; max: number; text: string }[] };
  growth: { value: number | null; color: string; parts: { key: string; label: string; got: number; max: number; text: string }[] };
  priorities: { id: string; title: string; done: boolean; taskId: string | null; keyResultTitle: string | null }[];
  fires: { taskId: string; title: string; fromUserId: string | null; fromName: string; priority: string }[];
  oneOnOnes: { taskId: string; userId: string | null; name: string; at: string; held: boolean }[];
  builders: { total: number; busy: number };
  clan: { resources: ResourceView[]; citadel: CitadelView };
  towns: { id: string; name: string; color: string; level: number; late: number }[];
}

export interface TeamView {
  people: (GamePerson & { late: number; doneWeek: number; onTimePct: number | null; houses: number; trend: 'up' | 'down' | 'flat'; allocation: AllocationItem[] })[];
  /** Средняя энергия команды и кто «на нуле». */
  energy: { avg: number; low: string[]; high: string[] };
  free: string[];
  utilities: { noLight: string[]; noWater: string[]; noHeat: string[]; noGarden: string[] };
  citadel: CitadelView;
}

export interface RulesView {
  xpRules: [string, string][];
  ceoXpRules: [string, string][];
  levels: { level: number; from: number }[];
  titles: Record<string, string[]>;
  achievements: AchievementView[];
  citadelLevels: CitadelLevel[];
}
