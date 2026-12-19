/**
 * «Схемы бизнеса» — чистые правила без базы (18.12.2026, docs/SCHEMES_SPEC.md §3).
 *
 * Своих правил подсчёта здесь нет: воронка, источники и причины отказа — функции
 * «Продаж» (sales-analytics.logic), деньги приходят готовыми из «Финансов»
 * (FinanceService.schemesMoney). Здесь — только разложить строки по периодам и
 * областям доски, проверить доску и вход задачи.
 *
 * Даты — календарные дни по Душанбе, 'YYYY-MM-DD' (сервер и CI живут в UTC).
 */
import { dushanbeDay } from '../clients/sales-kpi.logic';
import { buildFunnel, bySource, groupMilestones, lostReasonCounts, Milestone, sumOrNull } from '../sales/sales-analytics.logic';
import { addDays, isYm, monthEnd, monthStart, shiftYm } from '../goals/goals.logic';
import { defaultMayor } from '../game/game-views';
import { firstName, gameNames } from '../game/game.logic';
import type {
  Funnel, FunnelOwnerKey, LateItem, MetValues, OwnerScope, Per, Person, SavedBoard, Scope, Steps,
} from './schemes.types';

// ─── Периоды ───────────────────────────────────────────────────────────────

export interface PeriodWindow {
  /** Месяцы периода по порядку, 'YYYY-MM'. */
  months: string[];
  /** Первый и последний день, 'YYYY-MM-DD'. */
  from: string;
  to: string;
}

/** Длина периода в месяцах: месяц, 3 месяца, 12 месяцев — все заканчиваются ym. */
export const PER_MONTHS: Record<Per, number> = { m: 1, q: 3, y: 12 };

export function periodWindows(ym: string): Record<Per, PeriodWindow> {
  const make = (n: number): PeriodWindow => {
    const months = Array.from({ length: n }, (_, i) => shiftYm(ym, i - n + 1));
    return { months, from: monthStart(months[0]), to: monthEnd(ym) };
  };
  return { m: make(PER_MONTHS.m), q: make(PER_MONTHS.q), y: make(PER_MONTHS.y) };
}

/** Месяц из запроса: пусто — текущий по Душанбе; не 'YYYY-MM' — null (400). */
export function cleanYm(raw: unknown, today: string): string | null {
  if (raw === undefined || raw === null || raw === '') return today.slice(0, 7);
  return isYm(raw) ? String(raw) : null;
}

// ─── Области доски ─────────────────────────────────────────────────────────

/** Направления «Финансов», которые на доске — «Разработка» WeBrand: всё, что
 *  не СММ (сайты, обслуживание, дизайн). Так «СММ + Разработка» = WeBrand. */
export const DEV_FIN_DIRS = ['development', 'design', 'maintenance'] as const;
const OWN_SCOPES = ['smm', 'dev', 'namo', 'sabt', 'samad'] as const;
const PROJECT_SCOPES = ['namo', 'sabt', 'samad'] as const;

/** Значения по направлениям «Финансов» → '_' (сумма всех), 'smm', 'dev'. */
export function finScopes(byDir: Record<string, number> | null | undefined, all?: number): MetValues {
  if (!byDir) return {};
  const v = (d: string) => Number(byDir[d]) || 0;
  const smm = r2(v('smm'));
  const dev = r2(DEV_FIN_DIRS.reduce((s, d) => s + v(d), 0));
  return { _: r2(all ?? smm + dev), smm, dev };
}

/** Область схемы по её id: 'smm', 'dev' и свои проекты — сами; 'namo_base' —
 *  по началу id; иначе по родителю в сохранённой доске (новое направление
 *  проекта). Не нашли — null: задача считается только в '_' и по id схемы. */
export function schemeScope(scheme: string, board?: SavedBoard | null): Exclude<Scope, '_'> | null {
  const s = String(scheme || '');
  const head = s.split(/[_~]/)[0];
  if ((OWN_SCOPES as readonly string[]).includes(head)) return head as Exclude<Scope, '_'>;
  const node = Array.isArray(board?.nodes) ? board!.nodes.find(n => n && n.id === s) : null;
  const parent = node && typeof node.parent === 'string' ? node.parent : null;
  if (parent && (PROJECT_SCOPES as readonly string[]).includes(parent)) return parent as Exclude<Scope, '_'>;
  return null;
}

/** «Открытые задачи» из схем: '_' — все; по областям; и по id каждой схемы
 *  (у схемы с id области — число области). */
export function openTaskCounts(rows: Array<{ scheme: string; open: number }>, board?: SavedBoard | null): MetValues {
  const out: MetValues = { _: 0 };
  const byScope: Record<string, number> = {};
  for (const r of rows || []) {
    const n = Number(r?.open) || 0;
    if (!r?.scheme || n <= 0) continue;
    out._! += n;
    out[r.scheme] = (out[r.scheme] || 0) + n;
    const sc = schemeScope(r.scheme, board);
    if (sc) byScope[sc] = (byScope[sc] || 0) + n;
  }
  for (const sc of OWN_SCOPES) out[sc] = byScope[sc] || 0;
  return out;
}

// ─── Воронки «Продаж» ──────────────────────────────────────────────────────

export type LeadDir = 'smm' | 'development';

/** Заявка, созданная в окне 12 месяцев (когорта воронки). */
export interface CohortLeadRow {
  id: string;
  status: string;
  ownerId: string | null;
  leadSource: string | null;
  direction: string | null;
  createdAt: Date | string;
}

/** Проигранная заявка: когда проиграна и почему (код LOST_REASONS). */
export interface LostLeadRow {
  lostReason: string | null;
  direction: string | null;
  lostAt: Date | string;
}

/** Менеджер продаж и его направление (по роли продаж). */
export interface SalesManagerRow { id: string; name: string; direction: LeadDir | null }

/** Подписи причин проигрыша — как LOST_REASONS в frontend/src/lib/salesStages.ts. */
export const LOST_LABEL: Record<string, string> = {
  price: 'Дорого', competitor: 'Есть подрядчик', not_lpr: 'Говорили не с ЛПР',
  no_response: 'Пропал, не отвечает', not_needed: 'Не нужно сейчас', other: 'Другое',
};

/** Топ источников и причин — пять строк, как в прототипе. */
export const TOP_N = 5;

const dayOf = (v: Date | string): string => dushanbeDay(new Date(v));
const inWin = (day: string, w: PeriodWindow) => day >= w.from && day <= w.to;

export interface LeadFunnelInput {
  windows: Record<Per, PeriodWindow>;
  cohort: CohortLeadRow[];
  milestones: Milestone[];
  lost: LostLeadRow[];
  managers: SalesManagerRow[];
  /** «Получено» менеджером по месяцам (как план продаж); нет данных — null. */
  received: Map<string, Record<string, number> | null>;
  /** Имена людей как в «Игре». */
  names: Map<string, string>;
}

export type LeadFunnel = Pick<Funnel, 'steps' | 'got' | 'who' | 'from' | 'lost'> & { lostLeads: number };

/**
 * Воронка направления — те же функции, что «Продажи → Аналитика»: заявки,
 * созданные в периоде, и до какого этапа дошли (текущий этап или веха);
 * источники; причины проигрыша — проигранные в периоде; менеджеры продаж
 * направления — их заявки, выигранные и «получено» по плану продаж.
 */
export function leadFunnel(dir: LeadDir, inp: LeadFunnelInput): LeadFunnel {
  const ms = groupMilestones(inp.milestones || []);
  const cohort = (inp.cohort || []).filter(l => l.direction === dir).map(l => ({ ...l, day: dayOf(l.createdAt) }));
  const lost = (inp.lost || []).filter(l => l.direction === dir).map(l => ({ ...l, day: dayOf(l.lostAt) }));
  const managers = (inp.managers || []).filter(u => u.direction === dir)
    .map(u => ({ ...u, label: inp.names.get(u.id) || firstName(u.name) || 'Сотрудник' }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'));

  const steps = {} as Record<Per, Steps>;
  const got = {} as Record<Per, number | null>;
  const who = {} as LeadFunnel['who'];
  const from = {} as LeadFunnel['from'];
  const lostOut = {} as LeadFunnel['lost'];
  let lostLeads = 0;
  for (const p of ['m', 'q', 'y'] as Per[]) {
    const w = inp.windows[p];
    const leads = cohort.filter(l => inWin(l.day, w));
    steps[p] = buildFunnel(leads, ms).map(r => r.count) as Steps;
    from[p] = bySource(leads).slice(0, TOP_N).map(r => [r.source, r.leads, r.won] as [string, number, number]);
    const lostP = lost.filter(l => inWin(l.day, w));
    if (p === 'm') lostLeads = lostP.length;
    lostOut[p] = lostReasonCounts(lostP).slice(0, TOP_N)
      .map(r => [LOST_LABEL[r.reason] || LOST_LABEL.other, r.count] as [string, number]);
    const rows = managers.map(u => {
      const own = leads.filter(l => l.ownerId === u.id);
      const money = inp.received.get(u.id);
      const received = money ? r2(w.months.reduce((s, ym) => s + (Number(money[ym]) || 0), 0)) : null;
      return { name: u.label, leads: own.length, won: own.filter(l => l.status === 'won').length, received };
    });
    who[p] = rows.map(r => [r.name, r.leads, r.won, r.received ?? 0] as [string, number, number, number]);
    got[p] = sumOrNull(rows.map(r => r.received));
  }
  return { steps, got, who, from, lost: lostOut, lostLeads };
}

/** Новые заявки месяца ym: '_' — все (и без направления), smm, dev. */
export function newLeadsByScope(cohort: CohortLeadRow[], w: PeriodWindow): MetValues {
  const leads = (cohort || []).filter(l => inWin(dayOf(l.createdAt), w));
  return {
    _: leads.length,
    smm: leads.filter(l => l.direction === 'smm').length,
    dev: leads.filter(l => l.direction === 'development').length,
  };
}

// ─── «База Samad» ──────────────────────────────────────────────────────────

/** Заявка «Базы Samad» (client_leads.base = 'samad', docs/SAMAD_CLIENTS_SPEC.md). */
export interface SamadLeadRow {
  status: string;
  onHold?: boolean | null;
  createdAt: Date | string;
}

export interface SamadLeadCounts {
  /** Клиенты — заявки на этапе «Выиграно» (цель «Samad · Договоры» на доске). */
  clients: number;
  /** В работе — не выиграны, не проиграны и не на паузе. */
  work: number;
  /** На паузе — флаг onHold у заявки в работе. */
  pause: number;
  /** Новые — созданы в окне (месяц доски), по дню Душанбе. */
  fresh: number;
}

/** Владелец 19.12.2026: база клиентов-застройщиков — «База Samad», она
 *  подключена к «Схемам»: область Samad получает свои цифры, в итоги WeBrand
 *  они не входят. */
export function samadLeadCounts(rows: SamadLeadRow[], w: PeriodWindow): SamadLeadCounts {
  const out: SamadLeadCounts = { clients: 0, work: 0, pause: 0, fresh: 0 };
  for (const r of rows || []) {
    const st = String(r?.status || '');
    if (st === 'won') out.clients++;
    else if (st !== 'lost') { if (r.onHold) out.pause++; else out.work++; }
    if (r?.createdAt && inWin(dayOf(r.createdAt), w)) out.fresh++;
  }
  return out;
}

// ─── Деньги ────────────────────────────────────────────────────────────────

export interface LateRow { projectId: string; name: string; direction: string; date: string; amount: number }

/** Самое большее строк в списке «Просрочено» блока «Деньги». */
export const LATE_ITEMS_MAX = 30;

/**
 * «Просрочено» направления: сумма и число неоплаченных в срок оплат, список —
 * по клиенту (сумма его долгов, самый ранний срок), крупные сверху.
 */
export function lateSummary(rows: LateRow[], dirs: readonly string[]): { amount: number; count: number; items: LateItem[] } {
  const mine = (rows || []).filter(r => dirs.includes(r.direction));
  const byClient = new Map<string, LateItem>();
  for (const r of mine) {
    const cur = byClient.get(r.projectId);
    if (cur) {
      cur.amount = r2(cur.amount + (Number(r.amount) || 0));
      if (r.date < cur.due) cur.due = r.date;
    } else {
      byClient.set(r.projectId, { name: r.name, amount: r2(Number(r.amount) || 0), due: r.date });
    }
  }
  const items = [...byClient.values()]
    .sort((a, b) => b.amount - a.amount || a.due.localeCompare(b.due) || a.name.localeCompare(b.name, 'ru'))
    .slice(0, LATE_ITEMS_MAX);
  return { amount: r2(mine.reduce((s, r) => s + (Number(r.amount) || 0), 0)), count: mine.length, items };
}

// ─── Люди и ответственные ──────────────────────────────────────────────────

export interface UserRow {
  id: string;
  name: string;
  role: string;
  secondaryRole?: string | null;
  isActive?: boolean;
  isBlocked?: boolean;
}

/** Служебная учётка «Администратор» — не сотрудник (как в «Игре»). */
const isServiceAdmin = (u: UserRow) => u.role === 'admin' && /^\s*(администратор|admin)\s*$/i.test(u.name || '');

/** Действующие сотрудники: включены, не заблокированы, без служебной учётки. */
export function activeUsers(users: UserRow[]): UserRow[] {
  return (users || []).filter(u => u && u.isActive !== false && !u.isBlocked && !isServiceAdmin(u));
}

/** Люди для формы «Кому»: имя как в «Игре» (только имя, у тёзок — буква фамилии). */
export function peopleOf(users: UserRow[]): { people: Person[]; names: Map<string, string> } {
  const live = activeUsers(users);
  const names = gameNames(live.map(u => ({ id: u.id, name: u.name })));
  const people = live
    .map(u => ({ id: u.id, name: names.get(u.id) || firstName(u.name) || 'Сотрудник', role: String(u.role || '') }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return { people, names };
}

/** Город «Игры» каждой области: Namo в игре — город 'cast'. */
export const GAME_TOWN: Record<OwnerScope, string> = { smm: 'smm', dev: 'dev', namo: 'cast', sabt: 'sabt', samad: 'samad' };

export interface OwnerInput {
  users: UserRow[];
  /** Руководители отделов «Компаса» (id): smm, dev, sales. */
  leaders: Partial<Record<'smm' | 'dev' | 'sales', string | null>>;
  /** Мэры городов «Игры»: id города → id человека. */
  mayors: Record<string, string | null | undefined>;
}

const hasRole = (u: UserRow, role: string) => u.role === role || u.secondaryRole === role;

/**
 * Кому по умолчанию давать задачу из схемы (владелец меняет в форме):
 * направление WeBrand — мэр его города в «Игре», иначе руководитель отдела в
 * «Компасе»; свой проект — мэр бизнеса в «Игре», иначе мэр по умолчанию
 * («Самад», иначе первый pm_dev). Основатель сам себе по умолчанию не ставится.
 */
export function schemeOwners(inp: OwnerInput): Partial<Record<OwnerScope, string>> {
  const live = activeUsers(inp.users);
  const ok = new Set(live.filter(u => u.role !== 'founder').map(u => u.id));
  const valid = (id: string | null | undefined) => (id && ok.has(id) ? id : null);
  const fallbackMayor = valid(defaultMayor(live.map(u => ({ id: u.id, name: u.name, role: u.role }))));
  const out: Partial<Record<OwnerScope, string>> = {};
  for (const sc of OWN_SCOPES) {
    const mayor = valid(inp.mayors?.[GAME_TOWN[sc]]);
    const id = mayor
      || (sc === 'smm' ? valid(inp.leaders.smm) : sc === 'dev' ? valid(inp.leaders.dev) : fallbackMayor);
    if (id) out[sc] = id;
  }
  return out;
}

/** Первый по имени действующий сотрудник с ролью (основной или второй). */
function firstWithRole(users: UserRow[], role: string): string | null {
  const list = activeUsers(users).filter(u => hasRole(u, role))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));
  return list[0]?.id ?? null;
}

const compact = <T extends string>(o: Partial<Record<T, string | null | undefined>>): Partial<Record<T, string>> => {
  const out: Partial<Record<T, string>> = {};
  for (const [k, v] of Object.entries(o) as [T, string | null | undefined][]) if (v) out[k] = v;
  return out;
};

/**
 * Ответственные по умолчанию для задач из блока «Деньги»: оплаты и паузы СММ —
 * менеджер продаж СММ (он ведёт оплаты клиентов, smm-payments), иначе
 * ответственный за СММ; «Ждём» и просрочка разработки — ответственный за
 * разработку; потерянные заявки — менеджер продаж направления.
 */
export function funnelOwners(users: UserRow[], owners: Partial<Record<OwnerScope, string>>): Record<'smm' | 'dev', Partial<Record<FunnelOwnerKey, string>>> {
  const smmSales = firstWithRole(users, 'sales_manager_smm') || owners.smm || null;
  const devSales = firstWithRole(users, 'sales_manager_dev');
  const dev = owners.dev || devSales || null;
  return {
    smm: compact<FunnelOwnerKey>({ late: smmSales, pause: smmSales, churn: smmSales, wait: smmSales, lost: smmSales }),
    dev: compact<FunnelOwnerKey>({ late: dev, wait: dev, pause: owners.dev, churn: owners.dev, lost: devSales || owners.dev }),
  };
}

// ─── Доска ─────────────────────────────────────────────────────────────────

export const BOARD_LIMITS = { nodes: 3000, links: 6000, groups: 500, id: 80, bytes: 1_000_000 } as const;
const BOARD_KEYS = ['v', 'nodes', 'links', 'groups'];

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= BOARD_LIMITS.id;

/**
 * Проверка доски перед записью (§3.1): форма и размер; содержимое узлов
 * хранится как есть. Ошибка — { status, message } (400 или 413), иначе null.
 */
export function boardProblem(board: unknown): { status: 400 | 413; message: string } | null {
  const bad = (message: string) => ({ status: 400 as const, message });
  if (!isPlain(board)) return bad('Доска — объект { v, nodes, links, groups }');
  const extra = Object.keys(board).filter(k => !BOARD_KEYS.includes(k));
  if (extra.length) return bad(`Лишнее поле доски: ${extra[0].slice(0, 40)}`);
  if (board.v !== 2) return bad('Версия доски — 2');
  const { nodes, links, groups } = board as Record<string, unknown>;
  if (!Array.isArray(nodes)) return bad('nodes — список');
  if (nodes.length > BOARD_LIMITS.nodes) return bad(`На доске не больше ${BOARD_LIMITS.nodes} элементов`);
  for (const n of nodes) {
    if (!isPlain(n)) return bad('Элемент доски — объект');
    if (!isId(n.id)) return bad(`id элемента — строка до ${BOARD_LIMITS.id} символов`);
  }
  if (!Array.isArray(links)) return bad('links — список');
  if (links.length > BOARD_LIMITS.links) return bad(`На доске не больше ${BOARD_LIMITS.links} связей`);
  // Связь — [откуда, куда] или [откуда, куда, { c, dash }] (оформление связи в прототипе).
  for (const l of links) {
    if (!Array.isArray(l) || (l.length !== 2 && l.length !== 3) || !isId(l[0]) || !isId(l[1])
      || (l.length === 3 && !isPlain(l[2]))) {
      return bad(`Связь — пара id до ${BOARD_LIMITS.id} символов (и оформление)`);
    }
  }
  if (!isPlain(groups)) return bad('groups — объект');
  const gk = Object.keys(groups);
  if (gk.length > BOARD_LIMITS.groups) return bad(`Областей не больше ${BOARD_LIMITS.groups}`);
  for (const k of gk) {
    if (k.length > BOARD_LIMITS.id) return bad(`id области — до ${BOARD_LIMITS.id} символов`);
    if (!isPlain(groups[k])) return bad('Область — объект');
  }
  let bytes = 0;
  try { bytes = Buffer.byteLength(JSON.stringify(board), 'utf8'); } catch { return bad('Доска не сохраняется в JSON'); }
  if (bytes > BOARD_LIMITS.bytes) return { status: 413, message: 'Доска больше 1 МБ — удалите лишние элементы' };
  return null;
}

// ─── Задачи из схем ────────────────────────────────────────────────────────

/** Подписи схем по умолчанию — как на доске прототипа (своя доска важнее). */
export const DEFAULT_SCHEME_NAMES: Record<string, string> = {
  total: 'Всё вместе', wb: 'WeBrand', smm: 'WeBrand · СММ', dev: 'WeBrand · Разработка',
  namo: 'Namo', namo_base: 'Namo · База лиц', namo_cl: 'Namo · Клиенты',
  sabt: 'Sabt', sabt_cl: 'Sabt · Клиенты', sabt_pay: 'Sabt · Оплаты',
  samad: 'Samad', samad_pilot: 'Samad · Пилот', samad_deal: 'Samad · Договоры',
};

/** Название схемы: из сохранённой доски (full, иначе name), иначе по умолчанию. */
export function schemeName(scheme: string, board?: SavedBoard | null): string {
  const node = Array.isArray(board?.nodes) ? board!.nodes.find(n => n && n.id === scheme) : null;
  const pick = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
  return (node && (pick(node.full) || pick(node.name))) || DEFAULT_SCHEME_NAMES[scheme] || scheme;
}

/** Откуда в схеме задача: ключ кнопки → подпись. */
export const KEY_LABEL: Record<string, string> = {
  'money:late': 'Просрочено', 'money:pause': 'На паузе', 'money:churn': 'Не продлили',
  'money:wait': 'Ждём', 'money:lost': 'Потеряли заявок',
  tasks: 'Задачи', step: 'Этап воронки', metric: 'Цифра', res: 'Итог воронки',
};

/** Описание задачи: «Из «Схем бизнеса»: WeBrand · СММ → Просрочено.» */
export function taskDescription(name: string, key: string): string {
  const label = KEY_LABEL[key];
  return `Из «Схем бизнеса»: ${name}${label ? ` → ${label}` : ''}.`;
}

/** Срок задачи: день по Душанбе в 18:00 — как задачи из «Кабинета CEO». */
export function dueDeadline(day: string): string {
  return new Date(`${day}T18:00:00+05:00`).toISOString();
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Дальше года срок не ставим — скорее опечатка в годе. */
export const DUE_MAX_DAYS = 366;

/** Срок задачи из формы: настоящий день, не раньше сегодня и не дальше года. */
export function dueProblem(day: string, today: string): string | null {
  const t = ISO_DAY.test(String(day || '')) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== day) return 'Срок — дата ГГГГ-ММ-ДД';
  if (day < today) return 'Срок — не раньше сегодняшнего дня';
  if (day > addDays(today, DUE_MAX_DAYS)) return 'Срок — не дальше чем через год';
  return null;
}

// ─── Мелочи ────────────────────────────────────────────────────────────────

function r2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}
