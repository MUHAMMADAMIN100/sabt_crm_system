/**
 * «Игра» v3 — монеты и магазин наград без денег (05.12.2026, отзыв владельца п.11, 14, 15).
 * Чистые функции: каталог по умолчанию, проверки, баланс, «почему нельзя», цель-копилка,
 * вид заявки и строка ленты. База и уведомления — game-rewards.service.ts.
 *
 * Правила (LOGIC.md §5):
 *  - заработано = floor(опыт сезона / 10) + бонусы монетами от основателя;
 *  - balance = заработано − held (заявки ждут) − потрачено (вручено), не меньше 0;
 *  - цена — только в монетах; суммы денег в названии, описании, причинах сервер не пускает;
 *  - монеты и награды не пишут ничего в «Финансы», зарплату, KPI и «Смены».
 */
import { firstName } from './game.logic';
import type { CoinsView, FeedItem, RewardClaim, RewardDef, RewardIcon } from './game.types';
import type {
  CoinExchange, CoinExchangeStatus, CoinRate, OwnedBuilding, ShopDecorStyle, ShopItem, ShopStyle,
} from './game-rewards.types';

export const REWARD_ICONS: RewardIcon[] = [
  'sun', 'clock', 'lunch', 'book', 'pick', 'crown', 'chat', 'gift', 'star', 'home', 'cup', 'medal',
];

/** Ключи game_settings: каталог (RewardDef[]), цели-копилки ({ userId: rewardId }),
 *  магазин зданий (ShopItem[]) и курс обмена монет (CoinRate | нет записи — выключен). */
export const REWARD_SETTING_KEYS = { catalog: 'rewards', goals: 'reward_goals', shop: 'shop', coinRate: 'coinRate' } as const;

/** События game_events (kind — varchar, без миграции): бонус монетами и вручённая награда. */
export const REWARD_EVENT_KINDS = { coins: 'coins', reward: 'reward' } as const;
/** Для ленты главного города (b1 добавляет в выборку событий и зовёт rewardFeedItem). */
export const REWARD_FEED_KINDS = ['reward', 'coins'] as const;

export const MAX_REWARDS = 30;
export const MAX_GRANT = 100;
/** Свои заявки в «Наградах» — за 60 дней. */
export const MY_CLAIMS_DAYS = 60;

export const NO_MONEY_TEXT = 'В игре нет денег — только призы без сумм';

/** Каталог по умолчанию (владелец 05.12.2026): только неденежные призы, цена в монетах. */
export const DEFAULT_REWARDS: RewardDef[] = [
  { id: 'early2h', name: 'Уйти на 2 часа раньше', icon: 'clock', price: 30, note: 'День согласуйте с основателем', active: true, stockMonth: 2, minLevel: null, public: false, order: 1 },
  { id: 'pick_task', name: 'Выбрать задачу на неделю', icon: 'pick', price: 25, note: 'Сами выбираете, чем заняться', active: true, stockMonth: 1, minLevel: null, public: false, order: 2 },
  { id: 'hero_week', name: 'Звание «Герой недели»', icon: 'crown', price: 40, note: 'Звание видно в главном городе неделю', active: true, stockMonth: 1, minLevel: null, public: true, order: 3 },
  { id: 'one_on_one', name: '1:1 с основателем о росте', icon: 'chat', price: 40, note: 'Полчаса о ваших целях и росте', active: true, stockMonth: 1, minLevel: null, public: false, order: 4 },
  { id: 'team_lunch', name: 'Обед с командой', icon: 'lunch', price: 60, note: 'Общий обед всей командой', active: true, stockMonth: 1, minLevel: null, public: true, order: 5 },
  { id: 'day_off', name: 'Выходной день', icon: 'sun', price: 120, note: 'Дату согласуйте, оформляет основатель', active: true, stockMonth: 1, minLevel: null, public: true, order: 6 },
  { id: 'course', name: 'Курс или книга на выбор', icon: 'book', price: 100, note: 'Для роста в работе', active: true, stockMonth: 1, minLevel: null, public: true, order: 7 },
  { id: 'decor', name: 'Редкое украшение дома', icon: 'star', price: 15, note: 'Украшение для вашего дома в городе', active: true, stockMonth: null, minLevel: null, public: false, order: 8 },
];

// ─── Без денег ──────────────────────────────────────────────────────────

/** Число с денежной единицей («500 с.», «100 сомони», «20$», «$20», «300 руб») и денежные слова.
 *  Одиночное «с» после числа — деньги, только если дальше конец или знак: «1:1 с основателем» — не деньги. */
const MONEY_RES: RegExp[] = [
  /\d[\d\s.,]*\s*(?:с\.|с(?=\s*$|[^\sа-яёa-z])|сом(?:они)?(?![а-яё])|смн|tjs|руб|₽|\$|€|usd|eur|долл)/i,
  /[$₽€]\s*\d/,
  /сомони|рубл|долл|денежн|наличны/i,
];

export function hasMoney(text: string | null | undefined): boolean {
  const s = String(text ?? '');
  return MONEY_RES.some(re => re.test(s));
}

/** Короткий текст: обрезать пробелы, проверить длину и деньги. Ошибка — Error с текстом для 400. */
export function cleanText(v: unknown, max: number, what: string, required = false): string {
  if (v !== undefined && v !== null && typeof v !== 'string') throw new Error(`${what} — текст`);
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (required && !s) throw new Error(`${what} — обязательно`);
  if (s.length > max) throw new Error(`${what} — не длиннее ${max} символов`);
  if (hasMoney(s)) throw new Error(NO_MONEY_TEXT);
  return s;
}

// ─── Каталог ────────────────────────────────────────────────────────────

const ID_RE = /^[a-z0-9_-]{1,40}$/;
const isInt = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Одна награда из тела PUT /game/rewards/catalog. */
export function validateRewardDef(raw: unknown, index: number): RewardDef {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = index + 1;
  const id = String(r.id ?? '');
  if (!ID_RE.test(id)) throw new Error(`Награда ${n}: id — латиница, цифры, _ и -, до 40 символов`);
  const name = cleanText(r.name, 60, `Награда ${n}: название`, true);
  const note = cleanText(r.note, 200, `Награда ${n}: пояснение`);
  const icon = String(r.icon ?? '') as RewardIcon;
  if (!REWARD_ICONS.includes(icon)) throw new Error(`Награда ${n}: неизвестная иконка`);
  if (!isInt(r.price, 1, 10_000)) throw new Error(`Награда ${n}: цена — целое число монет от 1 до 10 000`);
  if (r.stockMonth !== null && r.stockMonth !== undefined && !isInt(r.stockMonth, 1, 100)) {
    throw new Error(`Награда ${n}: «раз в месяц» — от 1 до 100 или без ограничения`);
  }
  if (r.minLevel !== null && r.minLevel !== undefined && !isInt(r.minLevel, 1, 50)) {
    throw new Error(`Награда ${n}: уровень — от 1 до 50 или всем`);
  }
  if (r.order !== undefined && !isInt(r.order, -1000, 1000)) throw new Error(`Награда ${n}: порядок — целое число`);
  for (const k of ['active', 'public'] as const) {
    if (r[k] !== undefined && typeof r[k] !== 'boolean') throw new Error(`Награда ${n}: ${k} — да или нет`);
  }
  return {
    id,
    name,
    icon,
    price: r.price as number,
    note,
    active: r.active !== false,
    stockMonth: (r.stockMonth ?? null) as number | null,
    minLevel: (r.minLevel ?? null) as number | null,
    public: r.public === true,
    order: (r.order ?? n) as number,
  };
}

/** Весь каталог: до 30 наград, id без повторов; порядок — по order. */
export function validateRewardCatalog(items: unknown): RewardDef[] {
  if (!Array.isArray(items)) throw new Error('Каталог — список наград');
  if (items.length > MAX_REWARDS) throw new Error(`В каталоге не больше ${MAX_REWARDS} наград`);
  const out = items.map((x, i) => validateRewardDef(x, i));
  const seen = new Set<string>();
  for (const r of out) {
    if (seen.has(r.id)) throw new Error(`Награда «${r.name}»: id повторяется`);
    seen.add(r.id);
  }
  return sortCatalog(out);
}

export function sortCatalog(list: RewardDef[]): RewardDef[] {
  return [...list].sort((a, b) => a.order - b.order || a.price - b.price || a.name.localeCompare(b.name, 'ru'));
}

/** Сохранённый каталог: нет записи — по умолчанию; битые награды молча пропускаем. */
export function normalizeCatalog(stored: unknown): RewardDef[] {
  if (!Array.isArray(stored)) return sortCatalog(DEFAULT_REWARDS);
  const out: RewardDef[] = [];
  const seen = new Set<string>();
  stored.slice(0, MAX_REWARDS).forEach((x, i) => {
    try {
      const r = validateRewardDef(x, i);
      if (!seen.has(r.id)) {
        seen.add(r.id);
        out.push(r);
      }
    } catch {
      // битая запись — не показываем
    }
  });
  return sortCatalog(out);
}

// ─── Заявки, решения, бонус ──────────────────────────────────────────────

export function validateClaimNote(note: unknown): string {
  return cleanText(note, 200, 'Пожелание');
}

export function validateDecision(body: { when?: unknown; reason?: unknown } | null | undefined): { when: string | null; reason: string | null } {
  const when = cleanText(body?.when, 60, 'Когда');
  const reason = cleanText(body?.reason, 200, 'Причина');
  return { when: when || null, reason: reason || null };
}

export function validateGrant(body: { coins?: unknown; reason?: unknown } | null | undefined): { coins: number; reason: string } {
  if (!isInt(body?.coins, 1, MAX_GRANT)) throw new Error(`Бонус — от 1 до ${MAX_GRANT} монет`);
  const reason = cleanText(body?.reason, 200, 'За что', true);
  return { coins: body!.coins as number, reason };
}

// ─── Монеты ─────────────────────────────────────────────────────────────

/** «1 монета», «3 монеты», «40 монет». */
export function coinsWord(n: number): string {
  const a = Math.abs(Math.trunc(n)) % 100;
  const b = a % 10;
  if (a >= 11 && a <= 14) return 'монет';
  if (b === 1) return 'монета';
  if (b >= 2 && b <= 4) return 'монеты';
  return 'монет';
}

/** Монеты из опыта: каждые 10 опыта — монета. */
export function coinsFromXp(xp: number): number {
  return Math.floor(Math.max(0, Number(xp) || 0) / 10);
}

export function coinBalance(i: { xp: number; granted: number; held: number; spent: number }): number {
  const earned = coinsFromXp(i.xp) + Math.max(0, i.granted || 0);
  return Math.max(0, earned - Math.max(0, i.held || 0) - Math.max(0, i.spent || 0));
}

export interface ClaimContext {
  balance: number;
  /** null — уровень неизвестен (проверка уровня не мешает). */
  level: number | null;
  /** Сколько раз брал эту награду в этом месяце (ждут + вручены). */
  usedMonth: number;
  /** Основатель награды не берёт — он их вручает. */
  founder: boolean;
}

/** Почему нельзя взять награду; null — можно. */
export function claimBlock(def: RewardDef, c: ClaimContext): string | null {
  if (c.founder) return 'Награды получает команда';
  if (!def.active) return 'Сейчас недоступна';
  if (def.minLevel && c.level !== null && c.level < def.minLevel) return `с ${def.minLevel}-го уровня`;
  if (def.stockMonth !== null && c.usedMonth >= def.stockMonth) {
    return def.stockMonth === 1 ? 'уже брали в этом месяце' : `в этом месяце — не больше ${def.stockMonth} раз`;
  }
  if (c.balance < def.price) {
    const left = def.price - c.balance;
    return `ещё ${left} ${coinsWord(left)}`;
  }
  return null;
}

/** Цель-копилка: выбранная; иначе самая дешёвая из тех, на что не хватает; всё по карману — самая дорогая. */
export function goalOf(catalog: RewardDef[], goalId: string | null | undefined, balance: number, level: number | null): CoinsView['goal'] {
  const active = catalog.filter(r => r.active);
  const chosen = goalId ? active.find(r => r.id === goalId) : undefined;
  let pick = chosen;
  if (!pick) {
    const reachable = active.filter(r => !r.minLevel || level === null || level >= r.minLevel);
    const pool = reachable.length ? reachable : active;
    const byPrice = [...pool].sort((a, b) => a.price - b.price || a.order - b.order);
    pick = byPrice.find(r => r.price > balance) || byPrice[byPrice.length - 1];
  }
  if (!pick) return null;
  const left = Math.max(0, pick.price - balance);
  const pct = pick.price > 0 ? Math.min(100, Math.round((Math.min(balance, pick.price) / pick.price) * 100)) : 100;
  return { rewardId: pick.id, name: pick.name, icon: pick.icon, price: pick.price, left, pct, chosen: !!chosen };
}

/** Поступление монет для «последних»: «+2 · рилс в срок» (фронт сам рисует «+delta ·»). */
export interface CoinIncome {
  text: string;
  delta: number;
  at: string;
}

export interface CoinGrantRow {
  coins: number;
  reason: string | null;
  /** День по Душанбе (YYYY-MM-DD) — для «за неделю». */
  day: string;
  at: string;
}

export interface CoinsInput {
  xp: number;
  weekXp: number;
  level: number | null;
  grants: CoinGrantRow[];
  held: number;
  spent: number;
  /** Понедельник текущей недели (YYYY-MM-DD). */
  weekStart: string;
  catalog: RewardDef[];
  goalId: string | null;
  /** Поступления из опыта, если их считает GameService (задачи в срок, сундук). */
  extra?: CoinIncome[];
}

export function buildCoinsView(i: CoinsInput): CoinsView {
  const granted = i.grants.reduce((s, g) => s + Math.max(0, g.coins || 0), 0);
  const balance = coinBalance({ xp: i.xp, granted, held: i.held, spent: i.spent });
  const grantedWeek = i.grants.filter(g => g.day >= i.weekStart).reduce((s, g) => s + Math.max(0, g.coins || 0), 0);
  const recent: CoinIncome[] = [
    ...i.grants.map(g => ({ text: g.reason ? `бонус: ${g.reason.slice(0, 60)}` : 'бонус от основателя', delta: g.coins, at: g.at })),
    ...(i.extra || []).filter(x => x && x.delta > 0),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 10);
  return {
    balance,
    held: Math.max(0, i.held || 0),
    earnedWeek: coinsFromXp(i.weekXp) + grantedWeek,
    recent,
    goal: goalOf(i.catalog, i.goalId, balance, i.level),
  };
}

// ─── Заявка и лента ──────────────────────────────────────────────────────

export interface RewardClaimRow {
  id: string;
  userId: string;
  rewardId: string;
  rewardName: string;
  icon: string;
  price: number;
  note: string | null;
  status: RewardClaim['status'];
  reason: string | null;
  when: string | null;
  decidedBy: string | null;
  decidedAt: string | Date | null;
  createdAt: string | Date | null;
  /** Из JOIN users — полное имя; в игру идёт только имя. */
  userName?: string | null;
  decidedByName?: string | null;
}

const isoOf = (v: string | Date | null | undefined): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** names — имена игры (id → «Имя» / «Имя Ф.» у тёзок); нет в списке — только имя из CRM. */
export function claimView(row: RewardClaimRow, names?: Map<string, string>): RewardClaim {
  const icon = (REWARD_ICONS.includes(row.icon as RewardIcon) ? row.icon : 'gift') as RewardIcon;
  const decidedByName = row.decidedBy
    ? names?.get(row.decidedBy) || firstName(row.decidedByName) || 'Основатель'
    : null;
  return {
    id: row.id,
    rewardId: row.rewardId,
    rewardName: row.rewardName,
    icon,
    price: Number(row.price) || 0,
    userId: row.userId,
    userName: names?.get(row.userId) || firstName(row.userName) || 'Сотрудник',
    note: row.note || '',
    status: row.status,
    createdAt: isoOf(row.createdAt) || new Date(0).toISOString(),
    decidedAt: isoOf(row.decidedAt),
    decidedByName,
    reason: row.reason ?? null,
    when: row.when ?? null,
  };
}

/**
 * Строка ленты главного города для событий наград (b1 зовёт из feedItem для kind 'reward' | 'coins').
 * Чисел монет в ленте нет — лента общая, сколько дали, видят только сам человек и основатель.
 */
export function rewardFeedItem(e: {
  userId: string | null; userName: string | null; actorName: string | null; kind: string; text: string | null; createdAt: string;
}, name?: string): FeedItem | null {
  const who = name || firstName(e.userName) || 'Сотрудник';
  if (e.kind === REWARD_EVENT_KINDS.reward) {
    return { userId: e.userId, name: who, kind: 'reward', amount: 0, text: `награда «${e.text || 'приз'}» 🎉`, at: e.createdAt };
  }
  if (e.kind === REWARD_EVENT_KINDS.coins) {
    return { userId: e.userId, name: who, kind: 'praise', amount: 0, text: `бонус от основателя${e.text ? `: «${e.text}»` : ''}`, at: e.createdAt };
  }
  return null;
}

// ─── Здания за монеты (владелец, 05.12.2026) ──────────────────────────────

export const SHOP_BUILDING_STYLES = ['studio', 'office', 'workshop', 'library', 'tower', 'bank', 'lab', 'hall'] as const;
export const SHOP_DECOR_STYLES: ShopDecorStyle[] = ['tree', 'fountain', 'lamp', 'flowers'];
export const SHOP_STYLES: ShopStyle[] = [...SHOP_BUILDING_STYLES, ...SHOP_DECOR_STYLES];
export const MAX_SHOP_ITEMS = 40;
export const MAX_SHOP_PRICE = 100_000;
/** id позиции: клиент генерирует «it-…». */
const SHOP_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Каталог по умолчанию: 8 зданий и 4 декора, 30–300 монет. Каждую позицию — один раз.
 *  styleKey — ключи рисунков фронта (SHOP_STYLES в services/game-coins.api.ts). */
export const DEFAULT_SHOP: ShopItem[] = [
  { id: 'workshop', name: 'Мастерская', kind: 'building', styleKey: 'workshop', price: 80, note: 'Место для своих идей', active: true, order: 1 },
  { id: 'library', name: 'Библиотека', kind: 'building', styleKey: 'library', price: 100, note: 'Книги и тишина', active: true, order: 2 },
  { id: 'office', name: 'Офис', kind: 'building', styleKey: 'office', price: 120, note: 'Свой кабинет в городе', active: true, order: 3 },
  { id: 'studio', name: 'Студия', kind: 'building', styleKey: 'studio', price: 150, note: 'Своя студия в городе', active: true, order: 4 },
  { id: 'lab', name: 'Лаборатория', kind: 'building', styleKey: 'lab', price: 180, note: 'Для смелых опытов', active: true, order: 5 },
  { id: 'bank', name: 'Сокровищница', kind: 'building', styleKey: 'bank', price: 220, note: 'Хранилище побед', active: true, order: 6 },
  { id: 'hall', name: 'Ратуша', kind: 'building', styleKey: 'hall', price: 260, note: 'Центр вашего города', active: true, order: 7 },
  { id: 'tower', name: 'Башня', kind: 'building', styleKey: 'tower', price: 300, note: 'Самое высокое здание города', active: true, order: 8 },
  { id: 'lamp', name: 'Фонари', kind: 'decor', styleKey: 'lamp', price: 30, note: 'Свет на улице', active: true, order: 9 },
  { id: 'tree', name: 'Сад', kind: 'decor', styleKey: 'tree', price: 40, note: 'Деревья у дома', active: true, order: 10 },
  { id: 'flowers', name: 'Клумба', kind: 'decor', styleKey: 'flowers', price: 50, note: 'Цветы у входа', active: true, order: 11 },
  { id: 'fountain', name: 'Фонтан', kind: 'decor', styleKey: 'fountain', price: 60, note: 'Фонтан на площади', active: true, order: 12 },
];

export const shopKindOf = (style: ShopStyle): ShopItem['kind'] =>
  (SHOP_DECOR_STYLES as string[]).includes(style) ? 'decor' : 'building';

/** Одна позиция из тела PUT /game/shop/catalog { buildings }. kind считается по styleKey;
 *  note, active, order — необязательны (по умолчанию '', да, по порядку). */
export function validateShopItem(raw: unknown, index: number): ShopItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = index + 1;
  const id = String(r.id ?? '');
  if (!SHOP_ID_RE.test(id)) throw new Error(`Позиция ${n}: id — латиница, цифры, _ и -, до 40 символов`);
  const name = cleanText(r.name, 60, `Позиция ${n}: название`, true);
  const note = cleanText(r.note, 200, `Позиция ${n}: пояснение`);
  const styleKey = String(r.styleKey ?? '') as ShopStyle;
  if (!SHOP_STYLES.includes(styleKey)) throw new Error(`Позиция ${n}: неизвестный вид здания`);
  if (!isInt(r.price, 1, MAX_SHOP_PRICE)) throw new Error(`Позиция ${n}: цена — целое число монет от 1 до 100 000`);
  if (r.order !== undefined && !isInt(r.order, -1000, 1000)) throw new Error(`Позиция ${n}: порядок — целое число`);
  if (r.active !== undefined && typeof r.active !== 'boolean') throw new Error(`Позиция ${n}: active — да или нет`);
  return { id, name, kind: shopKindOf(styleKey), styleKey, price: r.price as number, note, active: r.active !== false, order: (r.order ?? n) as number };
}

const sortShop = (list: ShopItem[]): ShopItem[] =>
  [...list].sort((a, b) => a.order - b.order || a.price - b.price || a.name.localeCompare(b.name, 'ru'));

export function validateShopCatalog(items: unknown): ShopItem[] {
  if (!Array.isArray(items)) throw new Error('Каталог — список зданий');
  if (items.length > MAX_SHOP_ITEMS) throw new Error(`В каталоге не больше ${MAX_SHOP_ITEMS} позиций`);
  const out = items.map((x, i) => validateShopItem(x, i));
  const seen = new Set<string>();
  for (const r of out) {
    if (seen.has(r.id)) throw new Error(`Позиция «${r.name}»: id повторяется`);
    seen.add(r.id);
  }
  return sortShop(out);
}

/** Сохранённый каталог: нет записи — по умолчанию; битые позиции молча пропускаем. */
export function normalizeShop(stored: unknown): ShopItem[] {
  if (!Array.isArray(stored)) return sortShop(DEFAULT_SHOP);
  const out: ShopItem[] = [];
  const seen = new Set<string>();
  stored.slice(0, MAX_SHOP_ITEMS).forEach((x, i) => {
    try {
      const r = validateShopItem(x, i);
      if (!seen.has(r.id)) {
        seen.add(r.id);
        out.push(r);
      }
    } catch {
      // битая запись — не показываем
    }
  });
  return sortShop(out);
}

/** Почему нельзя купить; null — можно. */
export function buyBlock(item: ShopItem, c: { balance: number; owned: boolean }): string | null {
  if (c.owned) return 'уже есть в вашем городе';
  if (!item.active) return 'Сейчас недоступно';
  if (c.balance < item.price) {
    const left = item.price - c.balance;
    return `ещё ${left} ${coinsWord(left)}`;
  }
  return null;
}

export interface PurchaseRow {
  itemId: string;
  name: string;
  kind: string;
  /** Колонка style в game_purchases. */
  style: string;
  createdAt: string | Date | null;
}

export function ownedView(row: PurchaseRow): OwnedBuilding {
  const styleKey = (SHOP_STYLES.includes(row.style as ShopStyle) ? row.style : row.kind === 'decor' ? 'tree' : 'office') as ShopStyle;
  return { itemId: row.itemId, name: row.name, kind: shopKindOf(styleKey), styleKey, boughtAt: isoOf(row.createdAt) || new Date(0).toISOString() };
}

// ─── Обмен монет на бонус по курсу основателя ─────────────────────────────

export const MAX_EXCHANGE_UNITS = 100;
export const MAX_EXCHANGES_PER_MONTH = 10;

/** Тело PUT /game/coins/rate. coinsPerUnit и unitSom пустые — обмен выключен (null). */
export function validateRate(body: { coinsPerUnit?: unknown; unitSom?: unknown; perMonth?: unknown } | null | undefined): CoinRate | null {
  const c = body?.coinsPerUnit;
  const u = body?.unitSom;
  if ((c === null || c === undefined) && (u === null || u === undefined)) return null;
  if (!isInt(c, 1, 10_000)) throw new Error('Монет за единицу — целое число от 1 до 10 000');
  if (!isInt(u, 1, 100_000)) throw new Error('Сомони за единицу — целое число от 1 до 100 000');
  const p = body?.perMonth ?? 1;
  if (!isInt(p, 1, MAX_EXCHANGES_PER_MONTH)) throw new Error(`Обменов в месяц — от 1 до ${MAX_EXCHANGES_PER_MONTH}`);
  return { coinsPerUnit: c as number, unitSom: u as number, perMonth: p as number };
}

/** Сохранённый курс; битый или нет записи — обмен выключен. */
export function normalizeRate(stored: unknown): CoinRate | null {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null;
  try {
    return validateRate(stored as Record<string, unknown>);
  } catch {
    return null;
  }
}

export interface ExchangeContext {
  rate: CoinRate | null;
  balance: number;
  /** Есть ли ожидающая заявка обмена. */
  pending: boolean;
  /** Обменов в этом месяце (ждут + подтверждены). */
  usedMonth: number;
  founder: boolean;
}

/** Почему нельзя обменять coins монет (без coins — хотя бы coinsPerUnit); null — можно. */
export function exchangeBlock(c: ExchangeContext, coins?: number): string | null {
  if (c.founder) return 'Обмен — для команды';
  if (!c.rate) return 'Обмен монет пока выключен';
  if (c.pending) return 'уже есть заявка — дождитесь решения';
  if (c.usedMonth >= c.rate.perMonth) {
    return c.rate.perMonth === 1 ? 'уже меняли в этом месяце' : `в этом месяце — не больше ${c.rate.perMonth} обменов`;
  }
  const want = coins ?? c.rate.coinsPerUnit;
  if (!Number.isInteger(want) || want < c.rate.coinsPerUnit || want % c.rate.coinsPerUnit !== 0) {
    return `меняется кратно ${c.rate.coinsPerUnit} ${coinsWord(c.rate.coinsPerUnit)}`;
  }
  if (want > c.rate.coinsPerUnit * MAX_EXCHANGE_UNITS) return 'слишком много за один раз';
  if (c.balance < want) {
    const left = want - c.balance;
    return `ещё ${left} ${coinsWord(left)}`;
  }
  return null;
}

/** Сколько сомони за coins монет по курсу (coins кратно coinsPerUnit). */
export const somFor = (coins: number, rate: CoinRate): number => Math.floor(coins / rate.coinsPerUnit) * rate.unitSom;

export interface CoinExchangeRow {
  id: string;
  userId: string;
  coins: number;
  som: number;
  status: CoinExchangeStatus;
  reason: string | null;
  decidedBy: string | null;
  decidedAt: string | Date | null;
  createdAt: string | Date | null;
  userName?: string | null;
  decidedByName?: string | null;
}

export function exchangeView(row: CoinExchangeRow, names?: Map<string, string>): CoinExchange {
  return {
    id: row.id,
    userId: row.userId,
    userName: names?.get(row.userId) || firstName(row.userName) || 'Сотрудник',
    coins: Number(row.coins) || 0,
    som: Number(row.som) || 0,
    status: row.status,
    reason: row.reason ?? null,
    createdAt: isoOf(row.createdAt) || new Date(0).toISOString(),
    decidedAt: isoOf(row.decidedAt),
    decidedByName: row.decidedBy ? names?.get(row.decidedBy) || firstName(row.decidedByName) || 'Основатель' : null,
  };
}
