// Форма ответов API «Игры» (docs/GAME_SPEC.md). Единый контракт: копия —
// backend/src/modules/game/game.types.ts; меняя форму, правьте обе стороны и ТЗ.
// Все числа — из CRM (задачи, контент-план, продажи, «Смены», «Финансы», KPI,
// кабинет CEO) или из настроек основателя; игра ничего не выдумывает.
//
// v3 (05.12.2026, отзыв владельца): В ИГРЕ НЕТ ДЕНЕГ — ни сумм, ни сомони, ни зарплаты,
// ни выручки, ни прибыли, ни фонда, ни штрафов, ни обмена монет на деньги — ни у кого
// (включая основателя). v3.1: денежные поля удалены из контракта (SalaryView, GamePerson.salary,
// PortfolioTown.money, CitadelView.fund / configured).
// v3.1: одна валюта — МОНЕТЫ (за свой результат в срок, по ролям); золото, кирпичи и кристаллы
// помечены @deprecated (сервер их больше не считает как ресурсы) — удалить после волны.
// Игра не пишет в «Финансы», зарплату, KPI и «Смены» — награды и монеты только игровые.
// Сотруднику — просто: на экране уровень, монеты, сундук, дома; цифры и формулы — в подсказках.
// Новое v3: ремесло роли (CraftView), развитие бизнеса (FactRequest.kind), свойства человека
// (GamePropertyDef / PersonPropertyView), «чем занят сейчас» (ActivityView), монеты и награды
// (CoinsView / RewardDef / RewardClaim), схема ↔ город (StageInput, Town.rev).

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

/**
 * «Коммуналка» дома: свет = ИИ, вода = Telegram, тепло = смена, сад = без переработок.
 * v3: ai / tg / shift / rest — это состояние ПРИБОРОВ свет / вода / тепло / сад с учётом
 * свойств человека и ручных отметок основателя (см. UtilityChannel, PersonPropertyView).
 */
export interface Utilities {
  /** Свет (v3: прибор light — ИИ, интернет, подписки для работы). */
  ai: boolean | null;
  /** Вода (v3: прибор water — Telegram). */
  tg: boolean | null;
  /** Тепло (v3: прибор heat — смена). null — сегодня не рабочий день / отпуск. */
  shift: boolean | null;
  /** Сад (v3: прибор garden — без переработок). */
  rest: boolean | null;
  weekHours: number | null;
  offCount: number;
  /** «не хватает: свет, вода» / «всё подключено». v3: себе и основателю — «нет: интернет»,
   *  остальным — «не всё подключено» (без причин). */
  summary: string;
  /** v3: четыре прибора с тем, чего не хватает (missing — только себе и основателю). */
  channels?: UtilityChannel[];
  /** v3: оснащение, которое у человека есть (ноутбук, камера…) — значки у дома, видят все. */
  gear?: { id: string; name: string; icon: PropertyIcon }[];
}

// ---- v3: свойства / оснащение человека (п.10) ----

/** Прибор дома: свет, вода, тепло, сад. */
export type UtilityKey = 'light' | 'water' | 'heat' | 'garden';

/** Свойство, которое CRM определяет сама: ИИ (ai_usage за 7 дн.), Telegram привязан,
 *  смена сегодня, отдых (не больше 45 ч за неделю). */
export type AutoPropertyKey = 'ai' | 'tg' | 'shift' | 'rest';

/** Значок свойства или оснащения. */
export type PropertyIcon =
  | 'wifi' | 'bolt' | 'sparkles' | 'instagram' | 'telegram' | 'clock' | 'leaf'
  | 'laptop' | 'camera' | 'phone' | 'mic' | 'headphones' | 'lamp' | 'chair' | 'book' | 'key' | 'star';

/**
 * Свойство в каталоге основателя (game_settings['props']). По умолчанию:
 * Интернет, ИИ-помощник, Подписки для работы (Instagram, CapCut…) → свет; Telegram → вода;
 * Смена → тепло; Отдых → сад; Ноутбук, Камера → оснащение (utility = null).
 */
export interface GamePropertyDef {
  /** [a-z0-9_-]{1,40}. */
  id: string;
  /** «Интернет», «Подписка Instagram». До 40 символов. */
  name: string;
  icon: PropertyIcon;
  /** К какому прибору относится; null — оснащение (просто значок у дома, прибор не гасит). */
  utility: UtilityKey | null;
  /** Считается из CRM сама; null — только ручная отметка основателя. */
  auto: AutoPropertyKey | null;
  /** Кому нужно (ключи UserRole); пусто — всем. Не нужно роли — у человека has = null. */
  roles: string[];
  /** Встроенное: нельзя удалить (можно переименовать и сменить значок). */
  builtIn: boolean;
}

/**
 * Свойство у конкретного человека. Итог: ручная отметка основателя важнее автоопределения.
 * Без отметки: авто — по CRM, ручное — has = null («не отмечено», прибор не гасит).
 */
export interface PersonPropertyView {
  id: string;
  name: string;
  icon: PropertyIcon;
  utility: UtilityKey | null;
  /** true — есть, false — нет (гасит прибор), null — не нужно роли / не отмечено / нет данных. */
  has: boolean | null;
  /** Откуда has: 'founder' — ручная отметка основателя, 'auto' — из CRM, 'none' — нет ни того, ни другого. */
  source: 'founder' | 'auto' | 'none';
  /** Что показала CRM для авто-свойства (только основателю; иначе null). */
  autoHas: boolean | null;
  /** Заметка основателя («ноутбук компании») — только основателю; иначе null. */
  note: string | null;
}

/** Прибор дома и почему он не горит. */
export interface UtilityChannel {
  key: UtilityKey;
  /** «Свет», «Вода», «Тепло», «Сад». */
  name: string;
  /** Горит, если ни одно свойство прибора не false; null — сегодня не считается (выходной, отпуск). */
  on: boolean | null;
  /** Чего не хватает («Интернет») — себе и основателю; остальным пусто. */
  missing: string[];
}

/** GET /game/props — основателю: каталог и отметки всех. */
export interface PropsView {
  catalog: GamePropertyDef[];
  people: { userId: string; name: string; props: PersonPropertyView[] }[];
}

/** PUT /game/people/:userId/props. has: null — снять отметку (вернуть автоопределение). */
export interface PersonPropsInput {
  items: { id: string; has: boolean | null; note?: string | null }[];
}

/** PUT /game/props/catalog — весь каталог; встроенные удалить нельзя (400). До 30 свойств. */
export interface PropsCatalogInput {
  items: GamePropertyDef[];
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
  /** @deprecated v3: штрафы — это деньги, в игре их нет. Сервер отдаёт 0, фронт не показывает. */
  fined: number;
  /** @deprecated v3: см. fined — всегда 0. */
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
  /** v3: свойства / оснащение (п.10) — себе (без autoHas и note) и основателю; иначе нет поля. */
  props?: PersonPropertyView[];
  /** v3: баланс монет — себе и основателю; иначе нет поля. У основателя монет нет. */
  coins?: number;
  /** v3: чем занят сейчас (п.7). */
  activity?: ActivityView;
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
  /** Опыт за квест (с весом сложности). На экране сотрудника — только в подсказке. */
  xp: number;
  projectName: string | null;
  /** task — закрыть задачу со сроком сегодня; step (v3) — «шаг дня» по многодневной работе:
   *  done = сегодня было движение (время по задаче, этап карточки, шаг лида). Нет поля — task. */
  done: boolean;
  /** v3: вид квеста (см. done). */
  kind?: 'task' | 'step';
  /** v3: вес сложности ×1 / ×2 / ×3. */
  weight?: CraftWeight;
  /** v3: для step — id единицы ремесла (CraftUnit.id). */
  unitId?: string | null;
}

// ---- v3: ремесло роли (п.3, 14) ----

/**
 * Ремесло — игровая механика роли. edit — монтажёр-дизайнер (ролики), design — его макеты
 * (только вид работы в активности), smm — СММ и проверка сторис, shoot — видеограф и продюсер,
 * sales — продажи, dev — разработка, pm — проект-менеджер (мэр), tasks — остальные.
 */
export type CraftKind = 'edit' | 'design' | 'smm' | 'shoot' | 'sales' | 'dev' | 'pm' | 'tasks';

/**
 * Вес сложности: ×1 лёгкая, ×2 средняя, ×3 сложная. Источник по порядку: storyPoints задачи
 * (≤2 / 3–7 / 8+), estimatedHours (<3 / 3–8 / >8), тип карточки контент-плана (макет, пост,
 * сторис ×1; рилс, карусель ×2; видео ×3), иначе ×1. На свою задачу (selfMade) вес не действует.
 */
export type CraftWeight = 1 | 2 | 3;

/** Многодневная работа — «стройка» (ролик, выезд, лид, проект, бизнес мэра, задача). */
export interface CraftUnit {
  /** taskId, id карточки контент-плана, leadId, projectId или townId — по ремеслу. */
  id: string;
  /** Своя работа — своё название («Рилс: открытие салона»). */
  title: string;
  townId: string | null;
  townName: string | null;
  color: string | null;
  weight: CraftWeight;
  /** Этапы стройки: монтаж — «В работе, На проверке, Сдан»; продажи — этажи воронки;
   *  разработка — этапы проекта; мэр — здания бизнеса по цепочке. */
  stages: string[];
  /** Индекс текущего этапа в stages. */
  stage: number;
  /** Без правок пока (монтаж/дизайн); null — проверки ещё не было или не про это ремесло. */
  clean: boolean | null;
  deadline: string | null;
  late: boolean;
  /** Сегодня было движение (шаг дня). */
  movedToday: boolean;
  /** Опыт при сдаче в срок, с бонусом «без правок» — для подсказки, не на экран. */
  xpIfOnTime: number;
  /** Ссылка внутри CRM. */
  link: string | null;
}

/** Ремесло человека в «Моём городе». */
export interface CraftView {
  kind: CraftKind;
  /** «Мастерская», «Лента», «Выезд», «Воронка», «Лаборатория», «Ратуша», «Задачи». */
  name: string;
  /** Одна фраза-правило: «Ролик сдан к дате без правок — монеты.» */
  line: string;
  /** Работы в процессе, до 6 (старые первыми). */
  units: CraftUnit[];
  /** Итог месяца: сдано работ; из них без правок (null — ремеслу не нужно); опыт ремесла. */
  month: { done: number; clean: number | null; xp: number };
  /** Сегодня сделан хотя бы один шаг (условие step-квеста). */
  stepToday: boolean;
}

/** Правило ремесла (экран «Правила»): одна фраза на экране, подробности — в подсказке. */
export interface RoleCraftRule {
  kind: CraftKind;
  name: string;
  line: string;
  /** Ключи UserRole, которым принадлежит ремесло. */
  roles: string[];
  /** Подробности для подсказки: [что сделал, что получил] («Сдал без правок», «+5 × вес»). */
  tips: [string, string][];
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

/** v3.1: ресурс клана один — 'coins' (монеты всей команды за сезон). Остальные ключи
 *  @deprecated: сервер их больше не отдаёт — удалить после волны. */
export type ResourceKey = 'coins' | 'gold' | 'bricks' | 'crystals';

/**
 * Ресурс клана. v3.1: один — монеты всей команды за сезон (за работу в срок), видят все.
 * Цитадель («Своя студия») растёт от них. Никогда не деньги.
 */
export interface ResourceView {
  key: ResourceKey;
  name: string;
  what: string;
  /** Сколько есть (штуки). v3: число для всех; null — источник не ответил. */
  value: number | null;
  /** Сколько нужно до следующего уровня Цитадели (штуки); null — максимум. */
  need: number | null;
  pct: number;
  rateText: string | null;
}

export interface CitadelLevel {
  level: number;
  name: string;
  /** v3.1: монеты команды за сезон для уровня. gold / bricks / crystals — @deprecated, не приходят. */
  need: { coins: number; gold?: number | null; bricks?: number; crystals?: number };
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
  /** Требования следующего уровня. v3.1: одна строка — монеты команды (key 'coins'). */
  req: { key: ResourceKey; name: string; have: number | null; need: number | null; pct: number; days: number; etaText: string }[];
  ready: boolean;
  /** @deprecated v3.1: ресурс один — узкого места нет, всегда null. */
  bottleneck: string | null;
  etaText: string;
  task: string | null;
  unlocks: string | null;
  levels: CitadelLevel[];
}

export interface FeedItem {
  userId: string | null;
  name: string;
  /** v3: + result (одобрена заявка: результат / изучил / идея; этап бизнеса по плану), reward
   *  (вручена награда из магазина — только public; бонус монетами — без числа), craft (бонус
   *  ремесла). brick / crystal / gold — @deprecated v3.1, сервер их не отдаёт. */
  kind: 'brick' | 'crystal' | 'gold' | 'praise' | 'citadel' | 'levelup' | 'late' | 'result' | 'reward' | 'craft';
  /** Служебное число (уровень и т.п.); на экране не рисовать (A13). НИКОГДА не деньги. */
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
  /** v3.1: роль — ключ UserRole (как GamePerson.role). Стиль дома (houseStyleFor) и сцену роли
   *  выбирать по ключу, а не по подписи — тогда дом в главном городе тот же, что в «Моём городе». */
  role?: string;
  roleLabel: string;
  /** v3.1: уровень человека (тот же расчёт, что в «Моём городе») — стадия дома на главном городе. */
  level?: number;
  gender: 'm' | 'f';
  look: NpcLook;
  util: Utilities;
  /** По «Сменам», без опозданий для чужих: working — на работе, break — перерыв,
   *  away — дома (ушёл или ещё не отметился), vacation — отпуск/больничный, off — выходной. */
  presence: 'working' | 'break' | 'away' | 'vacation' | 'off';
  /** @deprecated v3.1: кирпичей нет (одна валюта — монеты); пока приходит — не читать. */
  bricksWeek?: number;
  isMe: boolean;
  /** v3: чем занят сейчас — главный город соединяет все города (п.8). */
  activity?: ActivityView;
  /** v3.1: дома личного развития — только числа (строятся / достроены), без названий целей. */
  devHouses?: { building: number; built: number };
  /** v3.1: здания и декор, купленные за монеты в своём городе (без цен). */
  owned?: OwnedHouseView[];
}

/**
 * v3.1: купленное за монеты в своём городе (game_purchases) — без цен и сумм. styleKey — ключ
 * рисунка магазина (ShopStyle в game-rewards: studio | office | workshop | library | tower | bank |
 * lab | hall | tree | fountain | lamp | flowers).
 */
export interface OwnedHouseView {
  itemId: string;
  name: string;
  kind: 'building' | 'decor';
  styleKey: string;
}

// ---- v3: «чем занят сейчас» (п.7, 8) ----

/** Состояние по «Сменам»: work — на смене (working), break — перерыв, sleep — дома / ещё не
 *  отметился (away, «zzz»), off — выходной, vacation — отпуск или больничный (чужим — «Отдыхает»). */
export type ActivityState = 'work' | 'break' | 'sleep' | 'off' | 'vacation';

/** Где стоит человечек в главном городе: office — офис (работает, ходит), field — на выезде
 *  (съёмка), meeting — переговорная, home — у своего дома. */
export type ActivityPlace = 'office' | 'field' | 'meeting' | 'home';

/**
 * Что человек делает прямо сейчас. Источник (только при state = work), по порядку: идущий
 * таймер по задаче → встреча, время которой идёт → съёмка сегодня → задача «в работе» (самая
 * свежая) → ничего («В офисе»). Задача ушла из работы — активность исчезает.
 */
export interface ActivityView {
  state: ActivityState;
  place: ActivityPlace;
  /** Вид работы (meeting — встреча); null — не на смене или задачи в работе нет. */
  kind: CraftKind | 'meeting' | null;
  /** «Монтаж», «Съёмка», «Контент», «Продажи», «Разработка», «Управление», «Встреча», «Задача». */
  kindLabel: string | null;
  /** Бизнес работы (по закреплению → проектам бизнеса → направлению). */
  townId: string | null;
  townName: string | null;
  color: string | null;
  /** Одна строка по клику: «Монтаж · WeBrand СММ», «На выезде · Namo», «Дома, спит», «Выходной». */
  text: string;
  /** Откуда известно; null — не на смене. */
  source: 'timer' | 'meeting' | 'shoot' | 'task' | 'shift' | null;
  /** Когда началось (ISO) — себе и основателю; остальным null. */
  since: string | null;
  /** Задача — только себе и основателю; остальным null (видят лишь бизнес и вид работы). */
  task: { id: string; title: string; projectName: string | null } | null;
}

/** GET /game/city/activity — лёгкий опрос раз в 60 с для движения в главном городе. */
export interface CityActivityView {
  /** Момент расчёта (ISO). */
  at: string;
  people: { userId: string; presence: CityHouse['presence']; activity: ActivityView }[];
}

export interface CityView {
  viewer: 'ceo' | 'employee';
  clanName: string;
  members: number;
  resources: ResourceView[];
  citadel: CitadelView;
  builders: { total: number; busy: number; text: string };
  houses: CityHouse[];
  /** @deprecated v3.1: вклад кирпичами — кирпичей нет; пока приходит — не читать. */
  donations?: { userId: string; name: string; bricks: number }[];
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
  /** @deprecated v3.1: кирпичей нет; пока приходит — не читать. */
  bricksWeek?: number;
  /** Прогресс Цитадели к следующему уровню, % (v3.1 — по монетам команды). */
  citadelPct: number;
  /** Нормы продаж месяца (только у менеджеров продаж). */
  norms: { key: string; label: string; value: number; target: number; percent: number }[] | null;
  /** v3: ремесло роли — многодневные работы и шаг дня (нет у основателя). */
  craft?: CraftView;
  /** v3: монеты, цель-копилка и последние поступления (нет у основателя). */
  coins?: CoinsView;
  /** v3.1: здания и декор, купленные за монеты (для карты «Моего города»). Сцена роли берёт
   *  me.role, me.look, me.gender и me.activity (state, kindLabel, task). */
  owned?: OwnedHouseView[];
}

// ---- v3: монеты и награды без денег (п.11, 14) ----

/**
 * Монеты — одна игровая валюта всех ролей. v3.1: заработано = монеты за свой результат в срок
 * (по ролям: ролик к дате, публикация в срок, план съёмочного дня, оплаченная сделка, этап проекта,
 * сундук дня, личное развитие) + бонусы основателя; опыт — только для уровня. balance = заработано −
 * held − потрачено (не меньше 0). Тратятся на здания в своём городе и неденежные призы.
 * Видят только сам человек и основатель. В деньги не меняются — ни курса, ни обмена.
 */
export interface CoinsView {
  balance: number;
  /** Заморожено в заявках на награды (pending). */
  held: number;
  /** Заработано за эту неделю (пн–вс). */
  earnedWeek: number;
  /** Последние поступления, до 10: «+2 · рилс в срок», «+5 · бонус от основателя». */
  recent: { text: string; delta: number; at: string }[];
  /** Цель-копилка: выбранная награда, иначе самая дешёвая из ещё недоступных; null — каталог пуст. */
  goal: { rewardId: string; name: string; icon: RewardIcon; price: number; left: number; pct: number; chosen: boolean } | null;
}

export type RewardIcon =
  | 'sun' | 'clock' | 'lunch' | 'book' | 'pick' | 'crown' | 'chat' | 'gift' | 'star' | 'home' | 'cup' | 'medal';

/**
 * Награда в магазине (game_settings['rewards']). Каталог задаёт основатель. Только неденежные
 * призы: выходной, уйти раньше, обед с командой, курс или книга, выбор задачи, звание, 1:1.
 * Цена — только в монетах; суммы денег в name и note сервер отклоняет (400).
 */
export interface RewardDef {
  /** [a-z0-9_-]{1,40}. */
  id: string;
  /** «Выходной день». До 60 символов. */
  name: string;
  icon: RewardIcon;
  /** Цена в монетах, 1–10 000. */
  price: number;
  /** Короткое пояснение для подсказки («по согласованию, не в пятницу»). До 200 символов. */
  note: string;
  active: boolean;
  /** Сколько раз в месяц один человек может взять; null — без ограничения. */
  stockMonth: number | null;
  /** С какого уровня доступна; null — всем. */
  minLevel: number | null;
  /** Показывать вручение в ленте главного города. */
  public: boolean;
  /** Порядок в магазине. */
  order: number;
}

/** Заявка на награду: сотрудник просит → основатель подтверждает (или отказывает). */
export interface RewardClaim {
  id: string;
  rewardId: string;
  rewardName: string;
  icon: RewardIcon;
  /** Монеты на момент заявки. */
  price: number;
  userId: string;
  userName: string;
  /** Пожелание сотрудника («в пятницу 15-го»). */
  note: string;
  /** pending — ждёт (монеты заморожены), approved — вручено, rejected — отказ (монеты вернулись),
   *  cancelled — отменил сам (монеты вернулись). */
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  createdAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  reason: string | null;
  /** Когда вручат — текст основателя («пт, 15 дек»). */
  when: string | null;
}

/** GET /game/rewards. */
export interface RewardsView {
  coins: CoinsView;
  /** Активные награды; основателю — все (и неактивные). */
  catalog: (RewardDef & {
    /** Хватает монет, уровня и лимита месяца. */
    canClaim: boolean;
    /** Почему нельзя: «ещё 40 монет», «с 5-го уровня», «уже брали в этом месяце»; null — можно. */
    why: string | null;
  })[];
  /** Свои заявки за 60 дней. */
  claims: RewardClaim[];
  /** Ждут решения — только основателю (остальным пусто). */
  toReview: RewardClaim[];
}

/** POST /game/rewards/claim. */
export interface RewardClaimInput {
  rewardId: string;
  /** До 200 символов. */
  note?: string;
}

/** POST /game/rewards/claims/:id/approve | reject. */
export interface RewardDecisionInput {
  /** approve: когда вручат, до 60 символов. */
  when?: string;
  /** reject: причина, до 200 символов. */
  reason?: string;
}

/** POST /game/rewards/goal. null — снять цель. */
export interface RewardGoalInput {
  rewardId: string | null;
}

/** PUT /game/rewards/catalog — весь каталог, до 30 наград. */
export interface RewardCatalogInput {
  items: RewardDef[];
}

/** POST /game/coins/grant — бонус монетами от основателя (только плюс). */
export interface CoinGrantInput {
  userId: string;
  /** 1–100. */
  coins: number;
  /** За что, до 200 символов — увидит сотрудник. */
  reason: string;
}

// ---- Бизнесы (города) ----
export interface BuildingSource {
  /** casting_base — сколько анкет в базе кастинга CRM (Namo «База лиц»), 04.12.2026.
   *  paid_clients (v3) — сколько клиентов оплатили за месяц (штуки: COUNT DISTINCT клиентов
   *  с проведённым доходом по направлению; суммы не читаются).
   *  revenue — @deprecated v3: деньги в игре не считаются; разовая правка карты меняет на
   *  paid_clients, новые здания с revenue сервер отклоняет. */
  type: 'manual' | 'tasks_done' | 'won_deals' | 'new_leads' | 'revenue' | 'content_published' | 'casting_base' | 'paid_clients';
  direction?: 'smm' | 'development';
}

export interface TownBuilding {
  id: string;
  type: BuildingKind;
  color: string;
  name: string;
  /** Единица в штуках («клиентов», «анкет»). v3: денежные единицы (с., сомони, $, руб) запрещены. */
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
  /** v3: место выбрал сервер (авто-размещение нового этапа схемы на свободном участке).
   *  Основатель перетащил здание — false, больше само не двигается. Нет поля — false. */
  auto?: boolean;
  /** v3: день (YYYY-MM-DD), когда этап появился или сменился его план; ставит сервер.
   *  Цель месяца («этап дошёл до плана») в этот месяц не засчитывается. Нет — старый этап. */
  planAt?: string;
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
  /** v3: версия схемы — растёт на каждой правке этапов и дорог. Правка с чужой rev → 409
   *  «Схему уже поменяли — обновите». Нет поля — 0. */
  rev?: number;
}

// ---- v3: схема ↔ город (п.12) ----
// Этап схемы = здание города (TownBuilding), стрелка = дорога (Town.roads). Один источник
// данных: добавили этап в схеме — в городе сразу дом на свободном участке, соединили — дорога.

/** POST /game/towns/:id/stages — новый этап (основатель, мэр). */
export interface StageInput {
  /** Текущая Town.rev. */
  rev: number;
  /** До 40 символов. */
  name: string;
  /** Штуки; денежные единицы — 400. */
  unit: string;
  plan: number;
  /** Нет — по источнику: manual → office, level → lab, new_leads → post, won_deals → office,
   *  content_published → tower, paid_clients → bank, casting_base → library, tasks_done → workshop. */
  type?: BuildingKind;
  mode?: 'count' | 'level';
  /** Нет — manual. Мэру — только manual. revenue — 400. */
  source?: BuildingSource;
  /** После какого этапа: дорога [afterId, новый]. null / нет — в конец цепочки. */
  afterId?: string | null;
  /** true — вставить в разрыв: дорога afterId → X становится afterId → новый → X. */
  insert?: boolean;
  /** Какую связь разорвать при вставке: дорога afterId → insertTo (нет такой — 400).
   *  Нет поля — первая дорога из afterId (старый клиент). */
  insertTo?: string | null;
  /** Своё место; нет — авто-размещение (auto = true): сетка x ∈ {90, 330, 570, 810, 1050},
   *  y = 70 + 200·k, первый свободный участок ближе к afterId (или к последнему этапу). */
  x?: number;
  y?: number;
}

/** PATCH /game/towns/:id/stages/:bid — изменить этап. x/y → auto = false. Мэр не меняет source. */
export interface StagePatch {
  rev: number;
  name?: string;
  unit?: string;
  plan?: number;
  type?: BuildingKind;
  mode?: 'count' | 'level';
  source?: BuildingSource;
  x?: number;
  y?: number;
}

/** POST | DELETE /game/towns/:id/roads — соединить / разъединить этапы. */
export interface RoadInput {
  rev: number;
  from: string;
  to: string;
}

/**
 * GET /game/towns/:id — город бизнеса для его команды и мэра (п.5): смотреть, что двигается,
 * подавать результаты, идеи, «изучил». Без денег, без внимания основателя, без энергии.
 */
export interface TownMemberView {
  viewer: 'founder' | 'mayor' | 'member';
  /** Может править схему (основатель, мэр). */
  canEdit: boolean;
  /** Может подтверждать заявки (основатель, мэр). */
  canDecide: boolean;
  /** Город без attentionTarget и crm (rev всегда есть). */
  town: Omit<Town, 'attentionTarget' | 'crm'> & { rev: number };
  jobs: Job[];
  /** Команда и мэр: только имя (без фамилии и должности). Задачи в activity — null для не-основателя. */
  people: { userId: string; name: string; gender: 'm' | 'f'; look: NpcLook; isMayor: boolean; presence: CityHouse['presence']; activity: ActivityView }[];
  /** Движение бизнеса и ближайшая веха (как в портфеле). */
  momentum: PortfolioTown['momentum'];
  milestone: string;
  /** Участнику — свои заявки этого бизнеса; мэру и основателю — ждущие решения. */
  requests: FactRequest[];
  /** Летопись: одобренные результаты, идеи, «изучил» за 30 дней (новые первыми). */
  chronicle: FactRequest[];
}

/**
 * Заявка сотрудника по бизнесу — мэр (или основатель) подтверждает. v3 (п.5) — три вида:
 *  - result — «сделали результат»: здание растёт на delta, +10 опыта, +1 золото клану;
 *  - learning — «изучил» (конкуренты, урок, разбор): +5 опыта, книга в летописи города;
 *  - idea — «идея»: +5 опыта; при одобрении можно сразу создать задачу CRM (RequestApproveInput).
 * learning и idea дают опыт не больше 3 раз в неделю каждого вида.
 */
export interface FactRequest {
  id: string;
  townId: string;
  townName: string;
  /** v3: '' — заявка про весь бизнес (learning / idea без здания). */
  buildingId: string;
  /** '' — без здания. */
  buildingName: string;
  unit: string;
  userId: string;
  userName: string;
  /** На сколько вырос результат (для 'level' — 1 улучшение). v3: у learning / idea — 0. */
  delta: number;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  reason: string | null;
  /** v3: вид заявки; нет поля — result. */
  kind?: FactRequestKind;
  /** v3: коротко, что сделано / изучено / предложено (до 120 символов). */
  title?: string;
  /** v3: ссылка на материал (урок, документ, пост); null — нет. */
  link?: string | null;
  /** v3: задача CRM, созданная из одобренной идеи; null — нет. */
  taskId?: string | null;
  /** v3: опыт, который получил автор после одобрения (0 — лимит недели); null — ещё не решено. */
  xp?: number | null;
}

/** v3: вид заявки по бизнесу. */
export type FactRequestKind = 'result' | 'learning' | 'idea';

/** POST /game/requests (v3). result — buildingId обязателен и delta > 0 (у 'level' — 1);
 *  learning / idea — buildingId необязателен, title обязателен, delta не нужен. */
export interface FactRequestInput {
  townId: string;
  kind?: FactRequestKind;
  buildingId?: string;
  delta?: number;
  title?: string;
  /** До 300 символов. */
  note?: string;
  /** http(s), до 500 символов. */
  link?: string;
}

/** POST /game/requests/:id/approve (v3, тело необязательно). Только для idea: сразу задача CRM
 *  (обычная задача, исполнитель получает уведомление; закрепляется за зданием заявки). */
export interface RequestApproveInput {
  createTask?: { assigneeId: string; title?: string; deadline?: string | null };
}

/** Бизнес-стройка в «Моём городе»: бизнесы, где человек в команде или мэр. */
export interface MyProjectTown {
  townId: string;
  name: string;
  color: string;
  stage: string;
  isMayor: boolean;
  mayorName: string | null;
  /** v3: денежных зданий нет — все здания видны всей команде. */
  buildings: { id: string; type: BuildingKind; name: string; unit: string; fact: number; plan: number; mode: 'count' | 'level'; source: BuildingSource['type'] }[];
  /** v3: может править схему этого бизнеса (мэр, основатель). Открыть город (GET /game/towns/:id)
   *  могут все, у кого бизнес есть в этом списке. */
  canEdit?: boolean;
}

/** Задача CRM, привязанная к зданию («закрепить»). */
export interface Job {
  id: string;
  npc: string;
  b: string;
  title: string;
  /** Сколько займёт — часы или дни (см. unit). Не деньги. */
  amount: number;
  unit: 'h' | 'd';
  units: number;
  late: boolean;
  deadline: string | null;
}

/**
 * Взгляд сверху на портфель (04.12.2026): куда движется каждый бизнес и куда уходит
 * внимание основателя. WeBrand — главный бизнес; Namo, Sabt, Samad — проекты.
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
    /** v3: чем занят сейчас — основателю с задачей. */
    activity?: ActivityView;
  }[];
  /** Путь стартапа (для kind !== 'agency'). */
  startupPath: string[];
  /** v3: заявки на награды, ждущие решения основателя. */
  rewardClaims?: RewardClaim[];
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
  /** v3: каталог свойств — основатель отмечает у человека, что есть (people[].props). */
  propsCatalog?: GamePropertyDef[];
  /** v3: заявки на награды, ждущие решения. */
  rewardClaims?: RewardClaim[];
}

export interface RulesView {
  xpRules: [string, string][];
  ceoXpRules: [string, string][];
  levels: { level: number; from: number }[];
  titles: Record<string, string[]>;
  achievements: AchievementView[];
  citadelLevels: CitadelLevel[];
  /** v3 (п.9, 14): правила в 5 коротких фразах — то, что видно на экране сотрудника.
   *  «Работаешь — твой город растёт.» / «Каждая работа — дом. Сложная работа приносит больше.» /
   *  «За работу в срок получаешь монеты, а монеты меняешь на призы.» / «Закрыл дела дня — открой сундук.» /
   *  «Помог бизнесу — отправь результат, идею или то, что изучил.» Цифры — только в подсказках. */
  simple?: { icon: 'house' | 'weight' | 'coin' | 'chest' | 'idea'; text: string }[];
  /** v3: ремесло смотрящего (null — у основателя). */
  myCraft?: RoleCraftRule | null;
  /** v3: ремёсла всех ролей (своё — первым). */
  crafts?: RoleCraftRule[];
  /** v3: активные награды магазина (что можно получить). */
  rewards?: RewardDef[];
}
