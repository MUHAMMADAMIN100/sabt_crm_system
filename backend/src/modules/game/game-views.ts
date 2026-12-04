/**
 * «Игра» — сборка ответов API из фактов CRM, без базы (04.12.2026, docs/GAME_SPEC.md §4–§7).
 *
 * Здесь то, что game.service.ts делает с цифрами, но что можно проверить без
 * Postgres: к какому бизнесу относится задача, внимание основателя, распределение
 * людей, движение бизнеса, опыт с правилом «сам себе», серия, дома по роли,
 * приватность карточки человека, проверка карты бизнесов от основателя.
 * Покрыто game-views.spec.ts.
 *
 * Главная цель владельца (04.12.2026): «чтобы моё внимание уделялось всем проектам,
 * я явно видел сверху, куда всё двигается и как, и лучше управлял командой и её
 * энергией». WeBrand — главный бизнес (kind 'agency'), Namo, Sabt, Samad — проекты.
 */
import { DEV_PROJECT_TYPES } from '../../common/sales-segment';
import { addDays, dayOfWeek, daysBetween, monthEnd, monthStart, weekStart } from '../goals/goals.logic';
import {
  ATTENTION_POINTS, COIN_POINTS, CRAFT_LABELS, CRM_NAME_PATTERNS, DEFAULT_MAYOR, DEFAULT_TOWNS, SELF_MADE_XP_CAP, STAGE_TYPE_BY_SOURCE,
  STARTUP_PATH, STARTUP_TEAM_ROLES, STARTUP_TOWN_IDS, STARTUP_V2_GOALS, UTILITY_CHANNELS, WORKDAY_HOURS, XP_POINTS, defaultCitadelCoins,
} from './game-defaults';
import type { CitadelLevelDef, GameCitadelSettings } from './game-defaults';
import { hasMoney } from './game-rewards.logic';
import {
  buildUtilities, energyOf, expectedByNow, firstName, funnelView, houseStage, houseState, normRole, paceText, pctOf, shiftMood,
  shiftStatusText, taskTiming, townPlanPct,
} from './game.logic';
import type {
  ActivityView, AllocationItem, AutoPropertyKey, BuildingKind, BuildingSource, CityHouse, CraftKind, CraftView, CraftWeight, CrmStatus,
  EnergyView, FactRequest, FactRequestKind, GamePerson, GamePropertyDef, House, MyProjectTown, PersonPropertyView, PropertyIcon,
  QuestTask, StageInput, StagePatch, Town, TownBuilding, UtilityChannel, UtilityKey, Utilities,
} from './game.types';

// ─── Бизнес задачи ─────────────────────────────────────────────────────

/** Что известно о задаче для отнесения к бизнесу. */
export interface TaskBizRef {
  projectId: string | null;
  /** projects.projectType ('SMM', 'Web сайт', …). */
  projectType: string | null;
  /** game_task_links.townId — задача закреплена за зданием из «Игры». */
  linkTown: string | null;
}

export interface TownIndex {
  townIds: Set<string>;
  byProject: Map<string, string>;
  byDirection: Map<'smm' | 'development', string>;
  /** Главный бизнес (WeBrand): kind 'agency'. */
  main: Set<string>;
}

/** Направление проекта по типу: SMM → smm, типы разработки → development. */
export function directionOfProjectType(projectType: string | null | undefined): 'smm' | 'development' | null {
  if (!projectType) return null;
  if (projectType === 'SMM') return 'smm';
  return (DEV_PROJECT_TYPES as string[]).includes(projectType) ? 'development' : null;
}

export function buildTownIndex(towns: Pick<Town, 'id' | 'kind' | 'crm'>[]): TownIndex {
  const idx: TownIndex = { townIds: new Set(), byProject: new Map(), byDirection: new Map(), main: new Set() };
  for (const t of towns || []) {
    if (!t?.id) continue;
    idx.townIds.add(t.id);
    if (t.kind === 'agency') idx.main.add(t.id);
    for (const pid of t.crm?.projectIds || []) if (!idx.byProject.has(pid)) idx.byProject.set(pid, t.id);
    for (const d of t.crm?.directions || []) if (!idx.byDirection.has(d)) idx.byDirection.set(d, t.id);
  }
  return idx;
}

/**
 * К какому бизнесу относится задача (решение владельца 04.12.2026):
 *  1) закреплена за зданием в «Игре» (game_task_links) — этот бизнес;
 *  2) её проект — в crm.projectIds бизнеса;
 *  3) WeBrand (smm / dev): направление проекта (SMM или типы разработки) совпадает
 *     с crm.directions, а сам проект не отнесён к другому бизнесу (п. 2 раньше).
 * Без проекта и без закрепления — ни к какому (null).
 */
export function townOfTask(t: TaskBizRef, idx: TownIndex): string | null {
  if (t.linkTown && idx.townIds.has(t.linkTown)) return t.linkTown;
  if (!t.projectId) return null;
  const own = idx.byProject.get(t.projectId);
  if (own) return own;
  const dir = directionOfProjectType(t.projectType);
  return dir ? idx.byDirection.get(dir) ?? null : null;
}

/**
 * Автоподбор проектов CRM для бизнесов-проектов (04.12.2026): только тем городам,
 * у которых projectIds пусты и есть слова в CRM_NAME_PATTERNS; имя проекта содержит
 * слово без учёта регистра (как ILIKE '%namo%'). Проект, уже отнесённый к другому
 * бизнесу, не берётся. Возвращает новые города и сколько проектов подобрано.
 */
export function autoMatchProjects(
  towns: Town[], projects: { id: string; name: string; archived?: boolean }[],
): { towns: Town[]; matched: number } {
  const taken = new Set<string>(towns.flatMap(t => t.crm?.projectIds || []));
  let matched = 0;
  const out = towns.map(t => {
    const words = CRM_NAME_PATTERNS[t.id];
    if (!words?.length || (t.crm?.projectIds || []).length) return t;
    const ids = (projects || [])
      .filter(p => !p.archived && !taken.has(p.id) && words.some(w => String(p.name || '').toLowerCase().includes(w)))
      .map(p => p.id);
    ids.forEach(id => taken.add(id));
    matched += ids.length;
    return ids.length ? { ...t, crm: { projectIds: ids, directions: t.crm?.directions || [] } } : t;
  });
  return { towns: out, matched };
}

// ─── Распределение людей и вложения в проекты ───────────────────────────

export interface WeekTaskRow extends TaskBizRef {
  uid: string;
  taskId: string;
  done: boolean;
}

export interface PersonAllocation {
  /** Все задачи недели человека (и без бизнеса). */
  total: number;
  byTown: Record<string, number>;
}

/** Задачи недели по людям и бизнесам. Пара «задача — человек» — одна единица работы. */
export function allocationByUser(rows: WeekTaskRow[], idx: TownIndex): Record<string, PersonAllocation> {
  const out: Record<string, PersonAllocation> = {};
  const seen = new Set<string>();
  for (const r of rows || []) {
    const key = `${r.uid}|${r.taskId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const a = (out[r.uid] ||= { total: 0, byTown: {} });
    a.total++;
    const town = townOfTask(r, idx);
    if (town) a.byTown[town] = (a.byTown[town] || 0) + 1;
  }
  return out;
}

/** Доли человека по бизнесам, % от ВСЕХ его задач недели (остальное — задачи без бизнеса). */
export function allocationItems(a: PersonAllocation | undefined, towns: Pick<Town, 'id' | 'name' | 'color'>[]): AllocationItem[] {
  if (!a || !a.total) return [];
  return towns
    .filter(t => (a.byTown[t.id] || 0) > 0)
    .map(t => ({ townId: t.id, name: t.name, color: t.color, tasks: a.byTown[t.id], share: Math.round((a.byTown[t.id] / a.total) * 100) }))
    .sort((x, y) => y.share - x.share || x.name.localeCompare(y.name, 'ru'));
}

/** «Сколько WeBrand отдаёт проектам»: % задач команды за неделю, ушедших в бизнесы не-WeBrand. */
export function investedShareOf(alloc: Record<string, PersonAllocation>, idx: TownIndex): number {
  let total = 0;
  let out = 0;
  for (const a of Object.values(alloc || {})) {
    total += a.total;
    for (const [town, n] of Object.entries(a.byTown)) if (!idx.main.has(town)) out += n;
  }
  return total ? Math.round((out / total) * 100) : 0;
}

// ─── Движение бизнеса ──────────────────────────────────────────────────

export interface BusinessDoneRow extends TaskBizRef {
  doneWeek: number;
  doneLastWeek: number;
  /** Последний день закрытой задачи (по Душанбе). */
  lastDay: string | null;
}

export interface TownMomentumInput {
  doneWeek: number;
  doneLastWeek: number;
  /** null — закрытых задач у бизнеса ещё не было. */
  daysIdle: number | null;
}

export function momentumInputs(rows: BusinessDoneRow[], idx: TownIndex, today: string): Record<string, TownMomentumInput> {
  const acc: Record<string, { w: number; l: number; last: string | null }> = {};
  for (const r of rows || []) {
    const town = townOfTask(r, idx);
    if (!town) continue;
    const a = (acc[town] ||= { w: 0, l: 0, last: null });
    a.w += Number(r.doneWeek) || 0;
    a.l += Number(r.doneLastWeek) || 0;
    if (r.lastDay && (!a.last || r.lastDay > a.last)) a.last = r.lastDay;
  }
  const out: Record<string, TownMomentumInput> = {};
  for (const id of idx.townIds) {
    const a = acc[id];
    out[id] = {
      doneWeek: a?.w ?? 0,
      doneLastWeek: a?.l ?? 0,
      daysIdle: a?.last ? Math.max(0, daysBetween(a.last, today)) : null,
    };
  }
  return out;
}

// ─── Внимание основателя ───────────────────────────────────────────────

export interface FounderActionRow extends TaskBizRef {
  kind: keyof typeof ATTENTION_POINTS;
  /** День действия по Душанбе. */
  day: string;
}

/**
 * Очки внимания за неделю [weekFrom, weekTo] и дни с последнего действия (до today)
 * по каждому бизнесу — вход для attentionOf().
 */
export function attentionInputs(
  actions: FounderActionRow[], towns: Pick<Town, 'id' | 'attentionTarget'>[], idx: TownIndex,
  weekFrom: string, weekTo: string, today: string,
): { townId: string; points: number; target: number; daysSince: number | null }[] {
  const points: Record<string, number> = {};
  const last: Record<string, string> = {};
  for (const a of actions || []) {
    const town = townOfTask(a, idx);
    if (!town || !a.day || a.day > today) continue;
    if (a.day >= weekFrom && a.day <= weekTo) points[town] = (points[town] || 0) + (ATTENTION_POINTS[a.kind] || 0);
    if (!last[town] || a.day > last[town]) last[town] = a.day;
  }
  return towns.map(t => ({
    townId: t.id,
    points: points[t.id] || 0,
    target: Math.max(0, Number(t.attentionTarget) || 0),
    daysSince: last[t.id] ? Math.max(0, daysBetween(last[t.id], today)) : null,
  }));
}

// ─── Ближайшая веха ────────────────────────────────────────────────────

/** Стартап — следующая стадия пути; WeBrand — цель и выполнение плана месяца. */
export function milestoneOf(t: Pick<Town, 'kind' | 'stage' | 'goal'> & { buildings: Pick<TownBuilding, 'fact' | 'plan'>[] }): string {
  if (t.kind !== 'agency') {
    const i = STARTUP_PATH.indexOf(t.stage);
    if (i < 0) return t.goal ? `${t.goal} (стадия: ${t.stage || 'не указана'})` : `Стадия: ${t.stage || 'не указана'}`;
    if (i >= STARTUP_PATH.length - 1) return `Последняя стадия пути — «${STARTUP_PATH[i]}»`;
    return `Следующая стадия: «${STARTUP_PATH[i + 1]}» (сейчас «${STARTUP_PATH[i]}»)`;
  }
  const pct = townPlanPct(t.buildings || []);
  return `${t.goal || 'План месяца'} — план месяца выполнен на ${pct}%`;
}

// ─── Опыт с правилом «сам себе» ─────────────────────────────────────────

export interface ClosedForXp {
  deadlineDay: string | null;
  factDay: string | null;
  selfMade: boolean;
  fromFounder?: boolean;
  /** v3: вес сложности ×1/×2/×3 (нет — ×1). На свою задачу не действует. */
  weight?: number | null;
  /** v3: монтаж / дизайн прошёл проверку без правок — +5 × вес. */
  clean?: boolean | null;
}

export interface ClosedXp {
  xp: number;
  /** v3.1: монеты за задачи в срок (× вес, + без правок); опоздание и задача самому себе — 0. */
  coins: number;
  /** Кирпичи: закрыто в срок или раньше, НЕ самому себе. */
  bricks: number;
  /** Закрытых задач со сроком (для «в срок, %»). */
  counted: number;
  onTimePct: number | null;
  /** Раньше срока, не самому себе (награда «Раньше срока»). */
  early: number;
  /** Указы основателя, закрытые в срок (награда «Указ выполнен»). */
  founderOnTime: number;
}

/**
 * Опыт и кирпичи по закрытым задачам (ТЗ §4) с решением владельца 04.12.2026:
 * задача, поставленная самому себе, даёт не больше SELF_MADE_XP_CAP опыта и не даёт
 * кирпича — чтобы не накручивали. Личные задачи сюда не попадают (их отсекает
 * чтение данных). «В срок, %» считается по всем задачам со сроком.
 */
export function xpOfClosed(rows: ClosedForXp[]): ClosedXp {
  const r: ClosedXp = { xp: 0, coins: 0, bricks: 0, counted: 0, onTimePct: null, early: 0, founderOnTime: 0 };
  let onTime = 0;
  for (const row of rows || []) {
    const t = taskTiming(row.deadlineDay, row.factDay);
    if (!t) continue;
    r.counted++;
    const w = craftWeight(row.weight);
    const full = XP_POINTS[t];
    r.xp += row.selfMade ? Math.min(full, SELF_MADE_XP_CAP) : full * w;
    if (!row.selfMade && row.clean && t !== 'late') r.xp += XP_POINTS.cleanPerWeight * w;
    if (t !== 'late') {
      onTime++;
      if (!row.selfMade) {
        r.bricks++;
        r.coins += COIN_POINTS.onTime * w + (row.clean ? COIN_POINTS.cleanPerWeight * w : 0);
      }
      if (!row.selfMade && row.fromFounder) r.founderOnTime++;
    }
    if (t === 'early' && !row.selfMade) r.early++;
  }
  r.onTimePct = r.counted ? Math.round((onTime / r.counted) * 100) : null;
  return r;
}

/**
 * v3.1: монеты за событие игры (game_events) — только за результат в срок (COIN_POINTS):
 * сундук дня, принятый результат бизнеса (не «изучил» и не идея), этап бизнеса по плану (мэру,
 * в пределах лимита — amount > 0), этап / сдача проекта разработки (craft с devStage), личное
 * развитие (отметка, выполненная цель — лимиты уже в выборке). Звезда и прочее — 0 (только опыт).
 */
export function eventCoins(e: { kind: string; amount: number; sub?: string | null; stage?: string | number | null }): number {
  const amount = Number(e.amount) || 0;
  switch (e.kind) {
    case 'chest': return COIN_POINTS.chest;
    case 'result': return e.sub === 'learning' || e.sub === 'idea' || amount <= 0 ? 0 : COIN_POINTS.result;
    case 'goal': return amount > 0 ? COIN_POINTS.goal : 0;
    case 'craft': {
      const stage = Number(e.stage);
      if (!(amount > 0) || !Number.isFinite(stage) || stage < 1) return 0;
      return stage >= 6 ? COIN_POINTS.devDone : COIN_POINTS.devStage;
    }
    case 'dev_checkin': return COIN_POINTS.goalCheckin;
    case 'dev_done': return COIN_POINTS.goalDone;
    default: return 0;
  }
}

// ─── Серия ─────────────────────────────────────────────────────────────

export interface MissedLite {
  day: string;
  taskId: string;
  title: string;
  deadlineAt: string | null;
  closedAt: string | null;
}

/**
 * Дни для streakOf(): рабочие дни по графику, отсутствия, пропущенные дедлайны и
 * «спасённые» дни. Спасти можно раз в неделю (пн–вс): просрочку закрыли не позже
 * 24 ч после срока — первый такой день недели считается обычным.
 */
export function streakDays(
  cal: { workdays: number[]; offDays: string[] } | null | undefined,
  missed: MissedLite[], from: string, to: string,
): { days: { date: string; workday: boolean; absent: boolean; missed: boolean; rescued: boolean }[]; lastRescueDay: string | null } {
  const out: { date: string; workday: boolean; absent: boolean; missed: boolean; rescued: boolean }[] = [];
  if (!from || !to || from > to) return { days: out, lastRescueDay: null };
  const workdays = new Set(cal?.workdays?.length ? cal.workdays : [1, 2, 3, 4, 5, 6]);
  const off = new Set(cal?.offDays || []);
  const byDay = new Map<string, MissedLite[]>();
  for (const m of missed || []) {
    const list = byDay.get(m.day) || [];
    list.push(m);
    byDay.set(m.day, list);
  }
  const usedWeeks = new Set<string>();
  let lastRescueDay: string | null = null;
  for (let d = from, guard = 0; d <= to && guard < 800; d = addDays(d, 1), guard++) {
    const list = byDay.get(d) || [];
    const isMissed = list.length > 0;
    let rescued = false;
    if (isMissed) {
      const wk = weekStart(d);
      const within24 = list.every(m => m.closedAt && m.deadlineAt
        && new Date(m.closedAt).getTime() - new Date(m.deadlineAt).getTime() <= 24 * 3600_000);
      if (within24 && !usedWeeks.has(wk)) {
        usedWeeks.add(wk);
        rescued = true;
        lastRescueDay = d;
      }
    }
    out.push({ date: d, workday: workdays.has(dayOfWeek(d)), absent: off.has(d), missed: isMissed, rescued });
  }
  return { days: out, lastRescueDay };
}

// ─── Дни и сроки ───────────────────────────────────────────────────────

/** Конец рабочего дня по Душанбе (UTC+5 круглый год). */
export const WORKDAY_END_HOUR = 18;
const DUSHANBE_OFFSET_H = 5;

/**
 * Срок задачи из «закрепить» (04.12.2026): работа на `hours` рабочих часов (день = 8 ч),
 * считая с сегодня по Душанбе; после 18:00 — с завтра. Срок — 18:00 по Душанбе того
 * дня, когда работа закончится (дни календарные — как «через сколько» в compute.ts).
 */
export function deadlineAfterHours(now: Date, hours: number): Date {
  const local = new Date(now.getTime() + DUSHANBE_OFFSET_H * 3600_000);
  const today = local.toISOString().slice(0, 10);
  const startDay = local.getUTCHours() < WORKDAY_END_HOUR ? today : addDays(today, 1);
  const off = Math.max(0, Math.ceil((Number(hours) || 0) / WORKDAY_HOURS) - 1);
  const day = addDays(startDay, off);
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, WORKDAY_END_HOUR - DUSHANBE_OFFSET_H, 0, 0));
}

/** Часы работы задачи «закрепить»: дни → по 8 ч. */
export function jobHours(amount: number, unit: 'h' | 'd'): number {
  const a = Math.max(0, Number(amount) || 0);
  return unit === 'd' ? a * WORKDAY_HOURS : a;
}

// ─── Энергия ───────────────────────────────────────────────────────────

export interface OpenTaskLite {
  deadlineDay: string | null;
  overdue: boolean;
}

/** Энергия человека из CRM: очередь на 7 дней, просрочки, часы, опоздания, бизнесы, отпуск. */
export function energyFor(i: {
  open: OpenTaskLite[] | null;
  today: string;
  weekHours: number | null;
  lateMonth: number;
  businesses: number;
  away: boolean;
  gender: 'm' | 'f';
}): EnergyView | null {
  if (!i.open) return i.away ? energyOf({ dueWeek: 0, overdue: 0, weekHours: null, lateMonth: 0, businesses: 0, away: true }, i.gender) : null;
  const horizon = addDays(i.today, 6);
  const dueWeek = i.open.filter(t => t.overdue || (!!t.deadlineDay && t.deadlineDay <= horizon)).length;
  const overdue = i.open.filter(t => t.overdue).length;
  return energyOf({
    dueWeek, overdue, weekHours: i.weekHours, lateMonth: Math.max(0, i.lateMonth || 0),
    businesses: Math.max(0, i.businesses || 0), away: i.away,
  }, i.gender);
}

/** Средняя энергия и кто «на нуле» / «полон сил» (имена). */
export function teamEnergy(people: { name: string; energy: EnergyView | null }[]): { avg: number; low: string[]; high: string[] } {
  const withE = people.filter(p => p.energy);
  const avg = withE.length ? Math.round(withE.reduce((a, p) => a + (p.energy as EnergyView).value, 0) / withE.length) : 0;
  return {
    avg,
    low: withE.filter(p => p.energy!.level === 'low').map(p => p.name),
    high: withE.filter(p => p.energy!.level === 'high').map(p => p.name),
  };
}

// ─── Приватность карточки человека (ТЗ §7) ──────────────────────────────

export interface PersonViewer {
  id: string;
  /** Основатель, не через «Войти как» (canManageGame). */
  founderView: boolean;
  /** Зарплату смотрящему скрыть (под «Войти как» или временный пароль). */
  payHidden: boolean;
}

/**
 * Что смотрящему положено (ТЗ §7):
 *  - энергия и статус CRM (смена, опоздания, KPI) — сам человек и основатель;
 *  - зарплаты в игре нет НИКОМУ (владелец 05.12.2026, v3.1 — поле удалено из контракта).
 */
export function applyPersonPrivacy(
  p: Omit<GamePerson, 'energy' | 'crm'>,
  hidden: { energy: EnergyView | null; crm: CrmStatus | null },
  viewer: PersonViewer,
): GamePerson {
  const self = viewer.id === p.id;
  const own = self || viewer.founderView;
  return {
    ...p,
    energy: own ? hidden.energy : null,
    crm: own ? hidden.crm : null,
  };
}

// ─── Дома по роли ──────────────────────────────────────────────────────

const PREP_NAMES: Record<string, string> = { shoot: 'Съёмка', edit: 'Монтаж', design: 'Дизайн' };

function houseBase(
  id: string, name: string, kind: House['kind'], plan: number, done: number, expected: number,
  extra: Partial<House> & { late?: number; lateWhat?: string | null; end: string; today: string },
): House {
  const pct = pctOf(done, plan);
  const st = houseState({ plan, done, expected, late: extra.late ?? 0, lateWhat: extra.lateWhat ?? null, risk: extra.risk ?? null });
  return {
    id, name, kind, plan, done, pct,
    stage: houseStage(pct),
    state: st.state,
    stateText: st.stateText,
    paceText: paceText({ plan, done, today: extra.today, end: extra.end, kind }),
    level: extra.level ?? 0,
    isNew: extra.isNew ?? false,
    risk: extra.risk ?? null,
    parts: extra.parts ?? [],
    funnel: extra.funnel ?? null,
    link: extra.link ?? null,
  };
}

export function houseFromSmm(f: {
  projectId: string; name: string; since: string | null;
  cycle: { start: string; end: string }; norm: { reels: number; posts: number; total: number };
  done: { reels: number; posts: number; total: number }; expected: number; streak: number;
}, today: string): House {
  return houseBase(f.projectId, f.name, 'smm', f.norm.total, f.done.total, f.expected, {
    today, end: f.cycle.end, level: f.streak,
    isNew: !!f.since && f.since >= f.cycle.start,
    parts: [
      { name: 'Рилсы', done: f.done.reels, plan: f.norm.reels },
      { name: 'Посты', done: f.done.posts, plan: f.norm.posts },
    ],
    link: `/smm/projects/${f.projectId}`,
  });
}

export function houseFromPrep(
  f: { projectId: string; name: string; plan: number; done: number; overdue: number; parts: { stage: string | null; plan: number; done: number }[] },
  kind: 'shoots' | 'edit', ym: string, today: string,
): House {
  const start = monthStart(ym);
  const end = monthEnd(ym);
  return houseBase(f.projectId, f.name, kind, f.plan, f.done, expectedByNow({ plan: f.plan, start, end, today }), {
    today, end, late: f.overdue, lateWhat: f.overdue ? `не готово карточек: ${f.overdue}` : null,
    parts: f.parts.map(p => ({ name: p.stage ? PREP_NAMES[p.stage] || p.stage : 'Без этапа', done: p.done, plan: p.plan })),
    link: `/projects/${f.projectId}`,
  });
}

export function houseFromLead(l: { leadId: string; name: string; status: string; onHold: boolean; nextStepAt: string | null }, now: Date): House {
  const f = funnelView(l.status);
  const won = l.status === 'won';
  const stepLate = !won && !!l.nextStepAt && new Date(l.nextStepAt).getTime() < now.getTime();
  const state: House['state'] = won ? 'done' : stepLate ? 'late' : l.onHold ? 'slow' : 'ok';
  const stateText = won ? 'сделка выиграна' : stepLate ? 'просрочен следующий шаг' : l.onHold ? 'на паузе' : `этап: ${f.stageName}`;
  return {
    id: l.leadId, name: l.name, kind: 'sales', plan: f.funnel.length, done: f.floors, pct: f.pct,
    stage: houseStage(f.pct), state, stateText,
    paceText: won ? 'договор подписан' : `этаж ${f.floors} из ${f.funnel.length}`,
    level: f.floors, isNew: false, risk: null, parts: [], funnel: f.funnel, link: '/clients',
  };
}

export function houseFromDev(f: { projectId: string; name: string; devStage: number | null; status: string; endDate: string | null; overdueTasks: number }, today: string): House {
  const stage = f.devStage ?? 0;
  const end = f.endDate || today;
  return houseBase(f.projectId, f.name, 'dev', 6, f.status === 'completed' ? 6 : stage, stage, {
    today, end, late: f.overdueTasks, lateWhat: f.overdueTasks ? `просроченных задач: ${f.overdueTasks}` : null,
    level: stage, link: `/dev/projects/${f.projectId}`,
  });
}

export function houseFromTasks(f: { projectId: string | null; projectName: string | null; plan: number; done: number; overdue: number }, ym: string, today: string): House {
  const start = monthStart(ym);
  const end = monthEnd(ym);
  return houseBase(f.projectId || 'no-project', f.projectName || 'Задачи без проекта', 'tasks', f.plan, f.done,
    expectedByNow({ plan: f.plan, start, end, today }), {
      today, end, late: f.overdue, lateWhat: f.overdue ? `просроченных задач: ${f.overdue}` : null,
      link: f.projectId ? `/projects/${f.projectId}` : '/tasks',
    });
}

/** Какие дома у роли (ТЗ §2). Вторая роль тоже считается. */
export function houseKindsOf(role: string | null | undefined, secondaryRole?: string | null): ('smm' | 'shoots' | 'edit' | 'sales' | 'dev')[] {
  const roles = [role, secondaryRole].filter(Boolean) as string[];
  const out = new Set<'smm' | 'shoots' | 'edit' | 'sales' | 'dev'>();
  for (const r of roles) {
    if (r === 'smm_specialist' || r === 'smm_director') out.add('smm');
    if (r === 'videographer') out.add('shoots');
    if (r === 'video_editor' || r === 'designer') out.add('edit');
    if (r === 'sales_manager_smm' || r === 'sales_manager_dev') out.add('sales');
    if (r === 'developer' || r === 'dev_director' || r === 'pm_dev') out.add('dev');
  }
  return [...out];
}

// ─── Карта бизнесов: проверка от основателя ─────────────────────────────

export const BUILDING_KINDS: BuildingKind[] = [
  'post', 'office', 'library', 'studio', 'workshop', 'tower', 'archive', 'crossroad', 'bank', 'lab', 'hall',
];
/** v3: revenue (деньги) больше не принимается — только штуки. */
export const SOURCE_TYPES: BuildingSource['type'][] = ['manual', 'tasks_done', 'won_deals', 'new_leads', 'content_published', 'casting_base', 'paid_clients'];

/** Денежная единица: «с.», «сом», «сомони», «$», «usd», «руб», «₽» (v3: в игре денег нет). */
export const MONEY_UNIT_RE = /^(с\.?|сом\.?|сомони|\$|usd|руб\.?|₽)$/i;
export const NO_MONEY_TEXT = 'В игре нет денег — укажите штуки (клиентов, оплат)';

/** Единица — деньги? */
export function isMoneyUnit(unit: unknown): boolean {
  return typeof unit === 'string' && MONEY_UNIT_RE.test(unit.trim());
}
const BUILDING_MODES = ['count', 'level'] as const;
const TOWN_KINDS: Town['kind'][] = ['agency', 'marketplace', 'startup'];
const DIRECTIONS = ['smm', 'development'] as const;

/** Ограничения размеров карты (04.12.2026): чтобы одна запись не раздула настройки. */
export const WORLD_LIMITS = { towns: 12, buildings: 30, roads: 60, districts: 12, projectIds: 100, team: 30, coord: 4000, number: 1e9 };

const ID_RE = /^[a-z0-9_-]{1,40}$/i;
const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function text(v: unknown, max: number, what: string, required = false): string {
  if (v === undefined || v === null) {
    if (required) throw new Error(`${what}: не заполнено`);
    return '';
  }
  if (typeof v !== 'string') throw new Error(`${what}: нужен текст`);
  const s = v.trim();
  if (required && !s) throw new Error(`${what}: не заполнено`);
  if (s.length > max) throw new Error(`${what}: не длиннее ${max} символов`);
  return s;
}

function numIn(v: unknown, min: number, max: number, what: string): number {
  if (!finite(v) || v < min || v > max) throw new Error(`${what}: число от ${min} до ${max}`);
  return v;
}

/**
 * Проверить карту бизнесов из PUT /game/world и вернуть её в чистом виде (лишние
 * поля отброшены). Ошибка — Error с понятным текстом для основателя.
 * У зданий с источником CRM (не manual) fact обнуляется: его считает сервер.
 */
export function validateWorldTowns(input: unknown): Town[] {
  if (!Array.isArray(input)) throw new Error('Города: нужен список');
  if (!input.length) throw new Error('Города: нужен хотя бы один бизнес');
  if (input.length > WORLD_LIMITS.towns) throw new Error(`Города: не больше ${WORLD_LIMITS.towns}`);
  const townIds = new Set<string>();
  return input.map((raw, ti) => {
    const w = `Город ${ti + 1}`;
    if (!isObj(raw)) throw new Error(`${w}: неверный формат`);
    const id = text(raw.id, 40, `${w}, id`, true);
    if (!ID_RE.test(id)) throw new Error(`${w}: id — латиница, цифры, «-» и «_»`);
    if (townIds.has(id)) throw new Error(`${w}: id «${id}» повторяется`);
    townIds.add(id);
    const kind = raw.kind as Town['kind'];
    if (!TOWN_KINDS.includes(kind)) throw new Error(`${w}: вид бизнеса — agency, marketplace или startup`);
    const color = text(raw.color, 9, `${w}, цвет`, true);
    if (!COLOR_RE.test(color)) throw new Error(`${w}: цвет в виде #RRGGBB`);
    const hall = isObj(raw.hall) ? raw.hall : null;
    if (!hall) throw new Error(`${w}: нет ратуши (hall)`);

    const districts = raw.districts ?? [];
    if (!Array.isArray(districts) || districts.length > WORLD_LIMITS.districts) throw new Error(`${w}: районов не больше ${WORLD_LIMITS.districts}`);

    const buildingsRaw = raw.buildings ?? [];
    if (!Array.isArray(buildingsRaw)) throw new Error(`${w}: здания — список`);
    if (buildingsRaw.length > WORLD_LIMITS.buildings) throw new Error(`${w}: зданий не больше ${WORLD_LIMITS.buildings}`);
    const bIds = new Set<string>();
    const buildings: TownBuilding[] = buildingsRaw.map((b: unknown, bi: number) => {
      const bw = `${w}, здание ${bi + 1}`;
      if (!isObj(b)) throw new Error(`${bw}: неверный формат`);
      const bid = text(b.id, 40, `${bw}, id`, true);
      if (!ID_RE.test(bid)) throw new Error(`${bw}: id — латиница, цифры, «-» и «_»`);
      if (bIds.has(bid)) throw new Error(`${bw}: id «${bid}» повторяется`);
      bIds.add(bid);
      if (!BUILDING_KINDS.includes(b.type)) throw new Error(`${bw}: неизвестный тип здания`);
      const bcolor = text(b.color, 9, `${bw}, цвет`, true);
      if (!COLOR_RE.test(bcolor)) throw new Error(`${bw}: цвет в виде #RRGGBB`);
      const src = isObj(b.source) ? b.source : { type: 'manual' };
      if (src.type === 'revenue') throw new Error(`${bw}: ${NO_MONEY_TEXT}`);
      if (!SOURCE_TYPES.includes(src.type)) throw new Error(`${bw}: неизвестный источник цифры`);
      if (src.direction !== undefined && src.direction !== null && !(DIRECTIONS as readonly string[]).includes(src.direction)) {
        throw new Error(`${bw}: направление — smm или development`);
      }
      const source: BuildingSource = src.direction ? { type: src.type, direction: src.direction } : { type: src.type };
      const level = numIn(b.level ?? 1, 1, 10, `${bw}, уровень`);
      if (b.mode !== undefined && b.mode !== null && !(BUILDING_MODES as readonly string[]).includes(b.mode)) {
        throw new Error(`${bw}: вид цифры — count или level`);
      }
      // Дом-продукт растёт подтверждёнными улучшениями — цифру не считает CRM.
      if (b.mode === 'level' && source.type !== 'manual') throw new Error(`${bw}: дом-продукт (level) — только с ручной цифрой`);
      const out: TownBuilding = {
        id: bid,
        type: b.type,
        color: bcolor,
        name: text(b.name, 80, `${bw}, название`, true),
        unit: noMoneyUnit(text(b.unit, 30, `${bw}, единица`), bw),
        plan: numIn(b.plan ?? 0, 0, WORLD_LIMITS.number, `${bw}, план`),
        fact: source.type === 'manual' ? numIn(b.fact ?? 0, 0, WORLD_LIMITS.number, `${bw}, факт`) : 0,
        level: Math.round(level),
        x: numIn(b.x, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${bw}, x`),
        y: numIn(b.y, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${bw}, y`),
        source,
      };
      if (b.mode === 'count' || b.mode === 'level') out.mode = b.mode;
      if (b.auto === true) out.auto = true;
      return out;
    });

    const roadsRaw = raw.roads ?? [];
    if (!Array.isArray(roadsRaw) || roadsRaw.length > WORLD_LIMITS.roads) throw new Error(`${w}: дорог не больше ${WORLD_LIMITS.roads}`);
    const roads = roadsRaw.map((r: unknown, ri: number) => {
      if (!Array.isArray(r) || r.length !== 2 || !bIds.has(r[0]) || !bIds.has(r[1])) {
        throw new Error(`${w}, дорога ${ri + 1}: соединяет два здания этого города`);
      }
      return [r[0], r[1]] as [string, string];
    });

    const crmRaw = isObj(raw.crm) ? raw.crm : {};
    const projectIds = crmRaw.projectIds ?? [];
    if (!Array.isArray(projectIds) || projectIds.length > WORLD_LIMITS.projectIds) throw new Error(`${w}: проектов CRM не больше ${WORLD_LIMITS.projectIds}`);
    for (const pid of projectIds) if (typeof pid !== 'string' || !UUID_RE.test(pid)) throw new Error(`${w}: неверный id проекта CRM`);
    const directions = crmRaw.directions ?? [];
    if (!Array.isArray(directions) || directions.some((d: unknown) => !(DIRECTIONS as readonly string[]).includes(d as string))) {
      throw new Error(`${w}: направления — smm и/или development`);
    }

    return {
      id,
      brand: text(raw.brand, 60, `${w}, бренд`),
      name: text(raw.name, 80, `${w}, название`, true),
      kind,
      stage: text(raw.stage, 40, `${w}, стадия`),
      sub: text(raw.sub, 200, `${w}, описание`),
      color,
      goal: text(raw.goal, 200, `${w}, цель`),
      hall: {
        x: numIn(hall.x, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${w}, ратуша x`),
        y: numIn(hall.y, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${w}, ратуша y`),
      },
      districts: districts.map((d: unknown, di: number) => {
        if (!Array.isArray(d) || d.length !== 3) throw new Error(`${w}, район ${di + 1}: [название, x, y]`);
        return [
          text(d[0], 60, `${w}, район ${di + 1}`, true),
          numIn(d[1], -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${w}, район ${di + 1} x`),
          numIn(d[2], -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${w}, район ${di + 1} y`),
        ] as [string, number, number];
      }),
      buildings,
      roads,
      crm: { projectIds: [...new Set(projectIds as string[])], directions: [...new Set(directions as ('smm' | 'development')[])] },
      attentionTarget: Math.round(numIn(raw.attentionTarget ?? 0, 0, 100, `${w}, цель внимания %`)),
      team: teamOf(raw.team, w),
      mayorId: mayorOf(raw.mayorId, w),
      rev: finite(raw.rev) && raw.rev >= 0 ? Math.floor(raw.rev) : 0,
    };
  });
}

/** Единица здания без денег: «с.», «сомони» и т.п. — ошибка с понятным текстом. */
function noMoneyUnit(unit: string, w: string): string {
  if (isMoneyUnit(unit)) throw new Error(`${w}: ${NO_MONEY_TEXT}`);
  return unit;
}

/** Мэр бизнеса: id человека или null. */
function mayorOf(v: unknown, w: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new Error(`${w}: неверный id мэра`);
  return v;
}

/** Команда бизнеса: список id пользователей (без повторов, не больше 30). */
function teamOf(v: unknown, w: string): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error(`${w}: команда — список людей`);
  const ids = [...new Set(v)];
  if (ids.length > WORLD_LIMITS.team) throw new Error(`${w}: в команде не больше ${WORLD_LIMITS.team} человек`);
  for (const id of ids) if (typeof id !== 'string' || !UUID_RE.test(id)) throw new Error(`${w}: неверный id человека в команде`);
  return ids as string[];
}

const DEFAULT_BY_ID = new Map(DEFAULT_TOWNS.map(t => [t.id, t]));

/** Кто подходит в команду стартапа по ролям (основная или вторая роль; без основателей). */
export function teamByRoles(
  townId: string, users: { id: string; role: string; secondaryRole?: string | null; isFounder?: boolean }[],
): string[] {
  const roles = new Set(STARTUP_TEAM_ROLES[townId] || []);
  if (!roles.size) return [];
  return users
    .filter(u => !u.isFounder && (roles.has(normRole(u.role)) || (!!u.secondaryRole && roles.has(normRole(u.secondaryRole)))))
    .map(u => u.id)
    .slice(0, WORLD_LIMITS.team);
}

/**
 * 04.12.2026, владелец: «Namo, Sabt, Samad — с нуля, с примерными данными, команда
 * наша же». Один раз: шаги стартапов заменяются простыми примерами из DEFAULT_TOWNS
 * (стадия «Идея», «сделано» 0); подобранные проекты CRM и доля внимания остаются;
 * пустая команда заполняется по ролям. Стартапа нет на карте — добавляется в конец.
 */
export function restartStartups(
  towns: Town[], users: { id: string; role: string; secondaryRole?: string | null; isFounder?: boolean }[],
): Town[] {
  const fresh = (id: string): Town => JSON.parse(JSON.stringify(DEFAULT_BY_ID.get(id)));
  const ids = STARTUP_TOWN_IDS as readonly string[];
  const out = towns.map(t => {
    if (!ids.includes(t.id) || !DEFAULT_BY_ID.has(t.id)) return t;
    const def = fresh(t.id);
    return {
      ...def,
      crm: t.crm ? { projectIds: [...(t.crm.projectIds || [])], directions: [...(t.crm.directions || [])] } : def.crm,
      attentionTarget: finite(t.attentionTarget) ? t.attentionTarget : def.attentionTarget,
      team: t.team?.length ? [...t.team] : teamByRoles(t.id, users),
    };
  });
  for (const id of ids) {
    if (out.length >= WORLD_LIMITS.towns) break;
    if (!out.some(t => t.id === id) && DEFAULT_BY_ID.has(id)) out.push({ ...fresh(id), team: teamByRoles(id, users) });
  }
  return out;
}

/** Кто участвует в выборе мэра: активные люди CRM (порядок — как в списке, по имени). */
export interface MayorCandidate {
  id: string;
  name: string;
  role: string;
  isFounder?: boolean;
}

/**
 * Мэр стартапов по умолчанию (владелец 05.12.2026): активный человек, у которого любое
 * слово имени — «Самад» (без учёта регистра); нет такого — первый с ролью pm_dev; иначе null.
 */
export function defaultMayor(users: MayorCandidate[]): string | null {
  const byName = users.find(u => String(u.name || '').toLowerCase().split(/\s+/).includes(DEFAULT_MAYOR.name));
  if (byName) return byName.id;
  return users.find(u => normRole(u.role) === DEFAULT_MAYOR.role)?.id ?? null;
}

const V2_GOALS = new Set(STARTUP_V2_GOALS);

/**
 * 05.12.2026, владелец: «стартапы v3». Один раз: у Namo, Sabt, Samad здания, дороги,
 * районы и стадия — из DEFAULT_TOWNS (дома-продукты, «Оплаты», база лиц из кастинга).
 * Сохраняются проекты CRM, команда, доля внимания и мэр; мэра нет — по умолчанию
 * (defaultMayor). Цель меняется, только если это старая цель v2 (свою основатель не теряет).
 * Стартапа нет на карте — не добавляем: значит, основатель его убрал.
 */
export function startupsV3(towns: Town[], users: MayorCandidate[]): Town[] {
  const ids = STARTUP_TOWN_IDS as readonly string[];
  const mayor = defaultMayor(users);
  return towns.map(t => {
    if (!ids.includes(t.id) || !DEFAULT_BY_ID.has(t.id)) return t;
    const def: Town = JSON.parse(JSON.stringify(DEFAULT_BY_ID.get(t.id)));
    return {
      ...t,
      stage: def.stage,
      districts: def.districts,
      buildings: def.buildings,
      roads: def.roads,
      goal: !t.goal || V2_GOALS.has(t.goal) ? def.goal : t.goal,
      crm: t.crm ? { projectIds: [...(t.crm.projectIds || [])], directions: [...(t.crm.directions || [])] } : def.crm,
      attentionTarget: finite(t.attentionTarget) ? t.attentionTarget : def.attentionTarget,
      team: [...(t.team || [])],
      mayorId: t.mayorId || mayor,
    };
  });
}

/**
 * Сохранённая карта → полная: старые записи без crm / attentionTarget получают
 * значения по умолчанию своего города (или пустые). Битая запись — карта по умолчанию.
 */
export function normalizeStoredTowns(value: unknown, fallback: Town[]): Town[] {
  const towns = isObj(value) && Array.isArray(value.towns) ? value.towns : null;
  if (!towns || !towns.length) return fallback;
  return towns.filter(isObj).map((t: any) => {
    const def = DEFAULT_BY_ID.get(String(t.id));
    const crm = isObj(t.crm) ? t.crm : null;
    return {
      ...t,
      buildings: Array.isArray(t.buildings) ? t.buildings : [],
      roads: Array.isArray(t.roads) ? t.roads : [],
      districts: Array.isArray(t.districts) ? t.districts : [],
      crm: {
        projectIds: Array.isArray(crm?.projectIds) ? crm!.projectIds.filter((x: unknown) => typeof x === 'string') : [...(def?.crm.projectIds || [])],
        directions: Array.isArray(crm?.directions)
          ? crm!.directions.filter((x: unknown) => (DIRECTIONS as readonly string[]).includes(x as string))
          : [...(def?.crm.directions || [])],
      },
      attentionTarget: finite(t.attentionTarget) ? t.attentionTarget : def?.attentionTarget ?? 0,
      team: Array.isArray(t.team) ? [...new Set(t.team.filter((x: unknown) => typeof x === 'string' && UUID_RE.test(x)))] : [],
      mayorId: typeof t.mayorId === 'string' && UUID_RE.test(t.mayorId) ? t.mayorId : null,
    } as Town;
  });
}

// ─── Настройки Цитадели ────────────────────────────────────────────────

/** Проверить уровни Цитадели от основателя (PUT /game/settings). */
export function validateCitadelLevels(input: unknown): CitadelLevelDef[] {
  if (!Array.isArray(input) || input.length < 2 || input.length > 10) throw new Error('Уровни Цитадели: от 2 до 10');
  const seen = new Set<number>();
  const out = input.map((raw, i) => {
    const w = `Уровень ${i + 1}`;
    if (!isObj(raw)) throw new Error(`${w}: неверный формат`);
    const level = numIn(raw.level, 1, 10, `${w}, номер`);
    if (!Number.isInteger(level) || seen.has(level)) throw new Error(`${w}: номер повторяется или не целый`);
    seen.add(level);
    const need = isObj(raw.need) ? raw.need : {};
    const def: CitadelLevelDef = {
      level,
      name: text(raw.name, 40, `${w}, название`, true),
      // v3.1: одна валюта — монеты команды за сезон; старые gold / bricks / crystals не принимаются.
      need: { coins: Math.round(numIn(need.coins ?? 0, 0, 1e7, `${w}, монеты`)) },
      task: text(raw.task, 200, `${w}, задача`) || null,
      unlocks: text(raw.unlocks, 200, `${w}, что открывает`),
    };
    // v3.1: строителей в игре нет — employeeBuilders не принимается.
    return def;
  });
  return out.sort((a, b) => a.level - b.level);
}

const UNLOCKS_STALE_RE = /строител/i;

/** «Что открывает» уровня Цитадели без строителей и денег (старые сохранённые уровни). */
export function cleanUnlocks(unlocks: unknown, level: number, defaults: CitadelLevelDef[]): string {
  const s = typeof unlocks === 'string' ? unlocks : '';
  const bad = (t: string) => UNLOCKS_STALE_RE.test(t) || hasMoney(t);
  if (!bad(s)) return s;
  const def = defaults.find(d => d.level === level)?.unlocks;
  if (def && !bad(def)) return def;
  return s.split(/[,;]/).map(x => x.trim()).filter(x => x && !bad(x)).join(', ');
}

/** Сохранённые настройки Цитадели → полные (пусто — по умолчанию). */
export function normalizeCitadel(value: unknown, fallback: GameCitadelSettings): GameCitadelSettings {
  if (!isObj(value)) return fallback;
  const raw = Array.isArray(value.levels) && value.levels.length ? (value.levels as CitadelLevelDef[]) : fallback.levels;
  // v3.1: старые уровни (золото / кирпичи / кристаллы) → монеты команды по уровню по умолчанию.
  // v3.1: строителей нет — старые employeeBuilders не читаются, «что открывает» со строителями или
  // деньгами — текст по умолчанию для этого уровня (иначе без этой части).
  const levels = raw.map(l => {
    const c = Number((l?.need as any)?.coins);
    const { employeeBuilders: _b, ...rest } = (l || {}) as CitadelLevelDef;
    return {
      ...rest,
      need: { coins: Number.isFinite(c) && c >= 0 ? Math.round(c) : defaultCitadelCoins(Number(l?.level)) },
      unlocks: cleanUnlocks(rest.unlocks, Number(rest.level), fallback.levels),
    };
  });
  return {
    title: typeof value.title === 'string' && value.title ? value.title : fallback.title,
    accountId: typeof value.accountId === 'string' && value.accountId ? value.accountId : null,
    need: finite(value.need) && value.need > 0 ? value.need : fallback.need,
    level: finite(value.level) && value.level >= 1 ? Math.round(value.level) : fallback.level,
    levels,
  };
}

// ─── Статус CRM и коммуналка ────────────────────────────────────────────

/** Смена сегодня, как её отдаёт GameDataService.shiftToday. */
export interface ShiftLite {
  status: CrmStatus['status'];
  workday: boolean;
  startedLabel: string | null;
  lateMin: number | null;
  excused: boolean;
  vacation: { from: string | null; until: string | null } | null;
}

/** Тепло = смена: работает / перерыв — дым из трубы; не пришёл в рабочий день — холодно;
 *  смена закрыта, выходной, отпуск, у основателя смен нет — не считается (null). */
export function shiftHeat(s: ShiftLite | null | undefined): boolean | null {
  if (!s) return null;
  if (s.status === 'working' || s.status === 'paused') return true;
  if (s.status === 'absent') return s.workday ? false : null;
  return null;
}

/** Статус по «Сменам», опоздания и KPI (только себе и основателю). Смены нет — null. */
export function crmStatusOf(
  s: ShiftLite | null | undefined,
  late: { late: number; fined: number; forgiven: number } | undefined,
  kpiPct: number | null | undefined,
  gender: 'm' | 'f',
): CrmStatus | null {
  if (!s) return null;
  return {
    status: s.status,
    mood: shiftMood(s.status, s.lateMin),
    statusText: shiftStatusText({ status: s.status, startedLabel: s.startedLabel, lateMin: s.lateMin, vacationTill: s.vacation?.until ?? null }, gender),
    startedLabel: s.startedLabel,
    lateMin: s.lateMin,
    lateMonth: late?.late ?? 0,
    // v3: штрафы — это деньги, в игре их нет.
    fined: 0,
    forgiven: 0,
    lateNotice: !!s.excused,
    kpiPct: kpiPct ?? null,
  };
}

/** До этого момента свет = просто право на ИИ (журнал ai_usage ещё не набрал неделю). */
export const AI_LOG_GRACE_UNTIL = Date.parse('2026-12-11T00:00:00+05:00');

/** Коммуналка дома: свет = ИИ (есть право и пользовался за 7 дней; нет права — не считается),
 *  вода = Telegram, тепло = смена, сад = не больше 45 ч за неделю (у кого смен нет — null). */
export function utilitiesOf(i: {
  ai: { allowed: boolean; usedLast7: boolean } | undefined;
  tg: boolean | undefined;
  shift: ShiftLite | null | undefined;
  weekHours: number | null | undefined;
}): Utilities {
  return buildUtilities({
    // Журнал ИИ (ai_usage) начат 04.12.2026: первую неделю «пользовался» ещё не известно —
    // свет горит у всех, у кого есть право, иначе в первый день все дома тёмные.
    ai: i.ai ? (i.ai.allowed ? (i.ai.usedLast7 || Date.now() < AI_LOG_GRACE_UNTIL) : null) : null,
    tg: i.tg === undefined ? null : i.tg,
    shift: shiftHeat(i.shift),
    weekHours: i.shift ? (i.weekHours ?? 0) : null,
  });
}

// ─── Сезон (05.12.2026, «сезон с нуля») ────────────────────────────────

/**
 * Сундуки и украшения сезона: при чтении не учитываем то, что было до startDate.
 * chests — { 'YYYY-MM-DD': true }; украшение добавляется тем же UPDATE, что и сундук
 * (game-store.openChest, раз в день, по порядку дней), поэтому украшения до сезона —
 * первые N в списке, где N — сундуки до startDate. В базе ничего не стирается.
 */
export function seasonState<T extends { chests: Record<string, any>; decorations: string[] }>(s: T, startDate: string): T {
  const days = Object.keys(s.chests || {});
  const before = days.filter(d => d < startDate).length;
  if (!before) return s;
  return {
    ...s,
    chests: Object.fromEntries(days.filter(d => d >= startDate).map(d => [d, s.chests[d]])),
    decorations: (s.decorations || []).slice(Math.min(before, (s.decorations || []).length)),
  };
}

// ─── Заявки «сделали результат» и цифра мэра (05.12.2026) ──────────────

/**
 * Старое денежное здание (до v3): «Оплаты» с суммой, доход из «Финансов» или денежная единица.
 * v3: такие здания разовая правка карты (noMoneyTowns) превращает в штуки — после неё их нет.
 */
export function isMoneyBuilding(b: Pick<TownBuilding, 'source'> & { unit?: string }): boolean {
  return b.source?.type === 'revenue' || isMoneyUnit(b.unit);
}

/** Для разовой правки: ещё и «Оплата» (bank) без единицы — тоже деньги. */
function legacyMoney(b: Pick<TownBuilding, 'type' | 'source' | 'name'> & { unit?: string }): boolean {
  return isMoneyBuilding(b) || (b.type === 'bank' && /оплат|выручк|доход/i.test(String(b.name || '')) && !String(b.unit || '').trim());
}

/** Цифру можно растить заявкой или вписать рукой: ручное здание или дом-продукт, не CRM. */
export function isHandFact(b: Pick<TownBuilding, 'source' | 'mode'>): boolean {
  return b.mode === 'level' || !b.source || b.source.type === 'manual';
}

/** Кто решает по бизнесу: мэр этого бизнеса или основатель. */
export function canDecideTown(town: Pick<Town, 'mayorId'> | undefined, userId: string, founder: boolean): boolean {
  return founder || (!!town?.mayorId && town.mayorId === userId);
}

/** Кто может подать заявку: команда бизнеса, мэр или основатель. */
export function canRequestTown(town: Pick<Town, 'mayorId' | 'team'> | undefined, userId: string, founder: boolean): boolean {
  if (!town) return false;
  return founder || town.mayorId === userId || (town.team || []).includes(userId);
}

/**
 * Проверка заявки: delta > 0 и ≤ 1e9 (у дома-продукта ровно 1 улучшение), заметка ≤ 300.
 * Ошибка — Error с понятным текстом. Возвращает чистые delta и note.
 */
export function validateFactRequest(b: Pick<TownBuilding, 'source' | 'mode'>, delta: unknown, note: unknown): { delta: number; note: string } {
  if (!isHandFact(b)) throw new Error('Эту цифру считает CRM — заявка не нужна');
  const n = typeof note === 'string' ? note.trim() : '';
  if (note !== undefined && note !== null && typeof note !== 'string') throw new Error('Комментарий — текст');
  if (n.length > 300) throw new Error('Комментарий — не длиннее 300 символов');
  if (b.mode === 'level') {
    if (delta !== 1) throw new Error('Дом-продукт растёт на одно улучшение за заявку');
    return { delta: 1, note: n };
  }
  if (!finite(delta) || delta <= 0 || delta > WORLD_LIMITS.number) throw new Error(`Результат — число больше 0 и не больше ${WORLD_LIMITS.number}`);
  return { delta: Math.round(delta * 10) / 10, note: n };
}

/** Прямая цифра мэра или основателя: 0…1e9, у дома-продукта — целое. */
export function validateFactValue(b: Pick<TownBuilding, 'source' | 'mode'>, fact: unknown): number {
  if (!isHandFact(b)) throw new Error('Эту цифру считает CRM — вписывать её не нужно');
  if (!finite(fact) || fact < 0 || fact > WORLD_LIMITS.number) throw new Error(`Цифра — от 0 до ${WORLD_LIMITS.number}`);
  return b.mode === 'level' ? Math.round(fact) : Math.round(fact * 10) / 10;
}

/**
 * Изменить «сделано» здания в сохранённой карте (game_settings.world) — копия, без мутаций.
 * set — новая цифра, add — прибавить. Нет бизнеса или здания — null. v3: версия города
 * (rev) растёт — черновик основателя со старой цифрой не затрёт новую (409 при PUT /game/world).
 */
export function withBuildingFact(
  world: unknown, townId: string, buildingId: string, change: { set: number } | { add: number },
): Record<string, any> | null {
  if (!isObj(world) || !Array.isArray(world.towns)) return null;
  let found = false;
  const towns = world.towns.map((t: any) => {
    if (!isObj(t) || t.id !== townId || !Array.isArray(t.buildings) || !t.buildings.some((b: any) => isObj(b) && b.id === buildingId)) return t;
    found = true;
    return {
      ...t,
      buildings: t.buildings.map((b: any) => {
        if (!isObj(b) || b.id !== buildingId) return b;
        const cur = finite(b.fact) ? b.fact : 0;
        const next = 'set' in change ? change.set : cur + change.add;
        return { ...b, fact: Math.min(WORLD_LIMITS.number, Math.max(0, Math.round(next * 10) / 10)) };
      }),
      rev: (finite(t.rev) && t.rev >= 0 ? Math.floor(t.rev) : 0) + 1,
    };
  });
  return found ? { ...world, towns } : null;
}

/**
 * Канон города для сравнения «поменялся ли»: через тот же валидатор, без rev, planAt и цифр
 * «сделано». Цифры сервер меняет атомарно (заявки, цифра мэра) и поднимает rev сам; своя
 * «быстрая цифра» основателя версию не поднимает — его открытый черновик остаётся годным.
 */
function townCanon(t: unknown): string | null {
  try {
    const v = validateWorldTowns([t])[0];
    return stableJson({ ...v, rev: 0, buildings: v.buildings.map(b => ({ ...b, fact: 0 })) });
  } catch {
    return null;
  }
}

/** JSON с ключами по алфавиту (порядок ключей не влияет на сравнение). */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/**
 * v3, PUT /game/world под блокировкой карты: присланные города (next, после валидатора) против
 * сохранённых (stored). sentRev — версии, которые прислал клиент (старый клиент без rev — без
 * проверки). Версия не совпала — conflict (ids городов). Иначе: rev растёт только у изменённых
 * городов; planAt этапов переносится из сохранённой карты, новый этап или новый план — day.
 */
export function mergeWorldSave(
  next: Town[], stored: Town[], sentRev: Map<string, number>, day: string,
): { towns: Town[] } | { conflict: string[] } {
  const byId = new Map(stored.map(t => [t.id, t]));
  const revOf = (t: Town | undefined) => (t && finite(t.rev) && t.rev >= 0 ? Math.floor(t.rev) : 0);
  const conflict = next.filter(t => byId.has(t.id) && sentRev.has(t.id) && sentRev.get(t.id) !== revOf(byId.get(t.id))).map(t => t.id);
  if (conflict.length) return { conflict };
  return {
    towns: next.map(t => {
      const s = byId.get(t.id);
      const sb = new Map((s?.buildings || []).map(b => [b.id, b]));
      const buildings = t.buildings.map(b => {
        const old = sb.get(b.id);
        const planAt = !old || old.plan !== b.plan ? day : old.planAt;
        return isDay(planAt) ? { ...b, planAt } : b;
      });
      const same = !!s && townCanon(t) !== null && townCanon(t) === townCanon(s);
      return { ...t, buildings, rev: same ? revOf(s) : revOf(s) + 1 };
    }),
  };
}

/** Строка game_fact_requests с именами (game-store.factRequests). */
export interface FactRequestRow {
  id: string;
  townId: string;
  buildingId: string;
  userId: string;
  userName: string | null;
  delta: number;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  reason: string | null;
  /** v3: вид заявки, коротко что, ссылка, задача из идеи, опыт автору. */
  kind?: FactRequestKind;
  title?: string;
  link?: string | null;
  taskId?: string | null;
  xp?: number | null;
}

/** Заявка для экрана: названия бизнеса, здания и единица — из текущей карты. */
export function factRequestView(r: FactRequestRow, towns: Pick<Town, 'id' | 'name' | 'buildings'>[]): FactRequest {
  const town = towns.find(t => t.id === r.townId);
  const b = town?.buildings?.find(x => x.id === r.buildingId);
  return {
    id: r.id,
    townId: r.townId,
    townName: town?.name || r.townId,
    buildingId: r.buildingId,
    buildingName: r.buildingId ? (b?.name || r.buildingId) : '',
    unit: b?.unit || '',
    userId: r.userId,
    userName: firstName(r.userName) || 'Сотрудник',
    delta: r.delta,
    note: r.note || '',
    status: r.status,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    decidedByName: r.decidedByName ? firstName(r.decidedByName) : null,
    reason: r.reason,
    kind: r.kind || 'result',
    title: r.title || '',
    link: r.link ?? null,
    taskId: r.taskId ?? null,
    xp: r.xp ?? null,
  };
}

/**
 * «Мой город» → бизнес-стройки: бизнесы, где человек в команде или мэр.
 * v3: денежных зданий нет — все здания видны всей команде; canEdit — мэр и основатель.
 */
export function projectTownsFor(
  userId: string, towns: Town[], founderView: boolean, names: Map<string, string>,
): MyProjectTown[] {
  return towns
    .filter(t => t.mayorId === userId || (t.team || []).includes(userId))
    .map(t => {
      const isMayor = t.mayorId === userId;
      return {
        townId: t.id,
        name: t.name,
        color: t.color,
        stage: t.stage,
        isMayor,
        mayorName: t.mayorId ? names.get(t.mayorId) ?? null : null,
        buildings: (t.buildings || [])
          .filter(b => !isMoneyBuilding(b))
          .map(b => ({
            id: b.id, type: b.type, name: b.name, unit: b.unit, fact: b.fact, plan: b.plan,
            mode: b.mode === 'level' ? 'level' as const : 'count' as const, source: b.source?.type || 'manual',
          })),
        canEdit: isMayor || founderView,
      };
    });
}

// ═══ v3 (05.12.2026, отзыв владельца) ═══════════════════════════════════

// ─── Вес сложности ─────────────────────────────────────────────────────

/** Вес 1/2/3 из числа (нет или мусор — 1). */
export function craftWeight(v: unknown): CraftWeight {
  const n = Math.round(Number(v));
  return n >= 3 ? 3 : n === 2 ? 2 : 1;
}

// ─── Деньги из игры (п.15) ─────────────────────────────────────────────

/** Районы с «деньгами» в названии → без денег. */
const DISTRICT_NO_MONEY: Record<string, string> = {
  'Клиенты и деньги': 'Клиенты', 'Деньги': 'Клиенты', 'Сдача и деньги': 'Сдача', 'Пилот и деньги': 'Пилот',
};

/** Здания «Оплат» по умолчанию в v3 (§6): название, источник, план. */
const NO_MONEY_DEFAULTS: Record<string, { name: string; plan: number; direction?: 'smm' | 'development' }> = {
  'smm|i': { name: 'Оплатили', plan: 11, direction: 'smm' },
  'dev|f': { name: 'Оплатили', plan: 3, direction: 'development' },
  'cast|e': { name: 'Платящие клиенты', plan: 3 },
  'sabt|d': { name: 'Платящие клиенты', plan: 5 },
  'samad|d': { name: 'Платящие клиенты', plan: 1 },
};

/**
 * Разовая правка карты (settings.world.noMoneyAt): денежные здания → штуки.
 * revenue → paid_clients той же направленности (план — из таблицы или 5); ручное «Оплаты» с
 * суммой → «Платящие клиенты», manual, план 1–5, сделано 0. Старые суммы никуда не копируются.
 * Районы «… и деньги» → без денег. Картинка bank остаётся (это не деньги).
 */
export function noMoneyTowns(towns: Town[], opts: { once?: boolean } = { once: true }): Town[] {
  // Разовая правка (once) узнаёт и «Оплату» без единицы по названию; страховка при каждом
  // чтении — только явные деньги (revenue, денежная единица), чтобы не трогать здания основателя.
  const money = opts.once === false ? isMoneyBuilding : legacyMoney;
  return towns.map(t => ({
    ...t,
    districts: (t.districts || []).map(d => (Array.isArray(d) && DISTRICT_NO_MONEY[d[0]] ? [DISTRICT_NO_MONEY[d[0]], d[1], d[2]] as [string, number, number] : d)),
    buildings: (t.buildings || []).map(b => {
      if (!money(b)) return b;
      const def = NO_MONEY_DEFAULTS[`${t.id}|${b.id}`];
      const crm = b.source?.type === 'revenue';
      const direction = b.source?.direction ?? def?.direction;
      const out: TownBuilding = {
        ...b,
        name: def?.name || (crm ? 'Оплатили' : 'Платящие клиенты'),
        unit: 'клиентов',
        plan: def?.plan ?? 5,
        fact: 0,
        source: crm || def?.direction ? (direction ? { type: 'paid_clients', direction } : { type: 'paid_clients' }) : { type: 'manual' },
      };
      delete out.mode;
      return out;
    }),
  }));
}

/**
 * Цитадель без денег (идемпотентно): счёта фонда и суммы на студию нет; v3.1 — в уровнях только
 * монеты команды (золото в сомони, кирпичи и кристаллы из старых настроек не сохраняются).
 */
export function noMoneyCitadel(c: GameCitadelSettings): GameCitadelSettings {
  const sorted = [...(c.levels || [])].sort((a, b) => a.level - b.level);
  return {
    ...c,
    accountId: null,
    need: 0,
    levels: sorted.map(l => {
      const coins = Number(l.need?.coins);
      return { ...l, need: { coins: Number.isFinite(coins) && coins >= 0 ? Math.round(coins) : defaultCitadelCoins(l.level) } };
    }),
  };
}

// ─── Заявки по бизнесу: result / learning / idea (п.5) ──────────────────

const LINK_RE = /^https?:\/\/\S{3,}$/i;

export interface CleanRequest {
  kind: FactRequestKind;
  buildingId: string;
  delta: number;
  title: string;
  note: string;
  link: string | null;
}

/**
 * Проверка заявки v3. result — здание обязательно (ручное или дом-продукт), delta > 0;
 * learning / idea — здание по желанию, title обязателен (до 120), delta = 0; ссылка http(s) до 500.
 */
export function validateRequestInput(
  town: Pick<Town, 'buildings'>, body: { kind?: unknown; buildingId?: unknown; delta?: unknown; title?: unknown; note?: unknown; link?: unknown },
): CleanRequest {
  const kind: FactRequestKind = body.kind === 'learning' || body.kind === 'idea' ? body.kind : 'result';
  if (body.kind !== undefined && body.kind !== null && body.kind !== kind) throw new Error('Вид заявки — result, learning или idea');
  const title = text(body.title, 120, 'Коротко, что сделано', kind !== 'result');
  const rawLink = text(body.link, 500, 'Ссылка');
  if (rawLink && !LINK_RE.test(rawLink)) throw new Error('Ссылка — адрес http(s)://…');
  const bid = typeof body.buildingId === 'string' ? body.buildingId.trim() : '';
  const building = bid ? (town.buildings || []).find(b => b.id === bid) : undefined;
  if (bid && !building) throw new Error('Здание не найдено');
  if (kind === 'result') {
    if (!building) throw new Error('Выберите здание, где вырос результат');
    const clean = validateFactRequest(building, body.delta, body.note);
    return { kind, buildingId: building.id, delta: clean.delta, title, note: clean.note, link: rawLink || null };
  }
  const note = text(body.note, 300, 'Комментарий');
  return { kind, buildingId: building ? building.id : '', delta: 0, title, note, link: rawLink || null };
}

// ─── Свойства / оснащение человека (п.10) ───────────────────────────────

const PROP_ID_RE = /^[a-z0-9_-]{1,40}$/;
const PROP_ICONS: PropertyIcon[] = [
  'wifi', 'bolt', 'sparkles', 'instagram', 'telegram', 'clock', 'leaf', 'laptop', 'camera', 'phone', 'mic', 'headphones', 'lamp',
  'chair', 'book', 'key', 'star',
];
const UTILITY_KEYS: UtilityKey[] = ['light', 'water', 'heat', 'garden'];
const AUTO_KEYS: AutoPropertyKey[] = ['ai', 'tg', 'shift', 'rest'];
const ROLE_RE = /^[a-z_]{2,40}$/;

/** Каталог свойств из game_settings (битая запись — по умолчанию; встроенные всегда есть). */
export function normalizePropsCatalog(value: unknown, defaults: GamePropertyDef[]): GamePropertyDef[] {
  const list = Array.isArray(value) ? value : isObj(value) && Array.isArray(value.items) ? value.items : null;
  if (!list) return defaults;
  try {
    const clean = validatePropsCatalog(list, defaults);
    return clean;
  } catch {
    return defaults;
  }
}

/** PUT /game/props/catalog: до 30 свойств; встроенные удалить нельзя (можно переименовать и сменить значок). */
export function validatePropsCatalog(input: unknown, defaults: GamePropertyDef[]): GamePropertyDef[] {
  if (!Array.isArray(input)) throw new Error('Свойства: нужен список');
  if (input.length > 30) throw new Error('Свойств не больше 30');
  const seen = new Set<string>();
  const builtIn = new Map(defaults.filter(d => d.builtIn).map(d => [d.id, d]));
  const out = input.map((raw, i) => {
    const w = `Свойство ${i + 1}`;
    if (!isObj(raw)) throw new Error(`${w}: неверный формат`);
    const id = text(raw.id, 40, `${w}, id`, true);
    if (!PROP_ID_RE.test(id)) throw new Error(`${w}: id — латиница, цифры, «-» и «_»`);
    if (seen.has(id)) throw new Error(`${w}: id «${id}» повторяется`);
    seen.add(id);
    const name = text(raw.name, 40, `${w}, название`, true);
    const icon: PropertyIcon = PROP_ICONS.includes(raw.icon) ? raw.icon : 'star';
    const base = builtIn.get(id);
    // Встроенные: прибор, авто и «кому нужно» — как задумано; меняются только название и значок.
    if (base) return { ...base, name, icon };
    const utility: UtilityKey | null = raw.utility === null || raw.utility === undefined ? null
      : UTILITY_KEYS.includes(raw.utility) ? raw.utility : (() => { throw new Error(`${w}: прибор — свет, вода, тепло, сад или нет`); })();
    const auto: AutoPropertyKey | null = AUTO_KEYS.includes(raw.auto) ? raw.auto : null;
    const roles = Array.isArray(raw.roles) ? [...new Set(raw.roles.filter((r: unknown) => typeof r === 'string' && ROLE_RE.test(r)))] as string[] : [];
    return { id, name, icon, utility, auto, roles: roles.slice(0, 20), builtIn: false };
  });
  for (const id of builtIn.keys()) if (!seen.has(id)) throw new Error(`Встроенное свойство «${builtIn.get(id)!.name}» удалить нельзя`);
  return out;
}

/** Отметка основателя у человека: { has, note, at, by }. */
export interface PropMark {
  has: boolean;
  note?: string | null;
  at?: string;
  by?: string;
}

/** Что CRM знает сама (как старая коммуналка): ai, tg, shift, rest; null — не считается. */
export type AutoProps = Record<AutoPropertyKey, boolean | null>;

/**
 * Свойства человека: ручная отметка основателя важнее автоопределения; не нужно роли — null;
 * ручное без отметки — null («не отмечено»). who: founder — всё; self — без autoHas и note.
 */
export function personProps(
  catalog: GamePropertyDef[], marks: Record<string, PropMark> | null | undefined, auto: AutoProps, role: string,
  who: 'founder' | 'self',
): PersonPropertyView[] {
  return catalog.map(p => {
    const needed = !p.roles.length || p.roles.includes(role) || (role === 'video_editor' && p.roles.includes('designer'));
    const autoHas = p.auto ? auto[p.auto] ?? null : null;
    const mark = marks?.[p.id];
    let has: boolean | null = null;
    let source: PersonPropertyView['source'] = 'none';
    if (!needed) {
      has = null;
    } else if (mark && typeof mark.has === 'boolean') {
      has = mark.has;
      source = 'founder';
    } else if (p.auto && autoHas !== null) {
      has = autoHas;
      source = 'auto';
    }
    return {
      id: p.id, name: p.name, icon: p.icon, utility: p.utility, has, source,
      autoHas: who === 'founder' ? autoHas : null,
      note: who === 'founder' ? (mark?.note ?? null) : null,
    };
  });
}

/**
 * Приборы дома из свойств: горит, если ни одно свойство прибора не false; все null — не
 * считается (null). missing — названия «нет» (себе и основателю; остальным пусто).
 * Коммуналка (Utilities) получает ai/tg/shift/rest = свет/вода/тепло/сад и оснащение (gear).
 */
export function utilitiesWithProps(base: Utilities, props: PersonPropertyView[], who: 'founder' | 'self' | 'other'): Utilities {
  const channels: UtilityChannel[] = UTILITY_CHANNELS.map(c => {
    const list = props.filter(p => p.utility === c.key);
    const off = list.filter(p => p.has === false);
    const on: boolean | null = off.length ? false : list.some(p => p.has === true) ? true : null;
    return { key: c.key, name: c.name, on, missing: who === 'other' ? [] : off.map(p => p.name) };
  });
  const by = (k: UtilityKey) => channels.find(c => c.key === k)!.on;
  const offChannels = channels.filter(c => c.on === false);
  const missing = channels.flatMap(c => c.missing);
  const summary = !offChannels.length ? 'всё подключено'
    : who === 'other' ? 'не всё подключено'
      : `нет: ${(missing.length ? missing : offChannels.map(c => c.name)).map(x => x.toLowerCase()).join(', ')}`;
  return {
    ...base,
    ai: by('light'), tg: by('water'), shift: by('heat'), rest: by('garden'),
    summary, offCount: offChannels.length, channels,
    gear: props.filter(p => p.utility === null && p.has === true).map(p => ({ id: p.id, name: p.name, icon: p.icon })),
  };
}

// ─── «Чем занят сейчас» (п.7, 8) ───────────────────────────────────────

/** Что известно о текущей работе человека (из GameDataService.activityFacts). */
export interface ActivityWork {
  source: 'timer' | 'meeting' | 'shoot' | 'task';
  taskId: string | null;
  title: string;
  projectName: string | null;
  since: string | null;
  townId: string | null;
  /** Вид по карточке контент-плана: edit/design/shoot, публикация — smm; dev-проект — dev. */
  kind: CraftKind | 'meeting' | null;
}

/**
 * ActivityView: состояние по «Сменам» → место; при работе — что делает (таймер → встреча →
 * съёмка → задача в работе → «В офисе»). Задачу и время видят сам человек и основатель.
 */
export function activityOf(i: {
  presence: CityHouse['presence'];
  /** Статус смены (vacation / sick различаем только себе и основателю). */
  shiftStatus: string | null;
  work: ActivityWork | null;
  roleCraft: CraftKind;
  towns: Pick<Town, 'id' | 'name' | 'color'>[];
  mayorOf: string[];
  full: boolean;
  gender: 'm' | 'f';
}): ActivityView {
  const base = { kind: null, kindLabel: null, townId: null, townName: null, color: null, source: null, since: null, task: null };
  // Нет смены (основатель), но идёт таймер или встреча — значит, работает.
  const working = i.presence === 'working' || (i.presence === 'off' && !i.shiftStatus && !!i.work && i.work.source !== 'task');
  if (!working) {
    if (i.presence === 'break') return { ...base, state: 'break', place: 'office', text: 'Перерыв', source: 'shift' };
    if (i.presence === 'away') return { ...base, state: 'sleep', place: 'home', text: 'Дома, спит', source: 'shift' };
    if (i.presence === 'vacation') {
      const text = !i.full ? 'Отдыхает' : i.shiftStatus === 'sick' ? 'Больничный' : 'Отпуск';
      return { ...base, state: 'vacation', place: 'home', text, source: 'shift' };
    }
    return { ...base, state: 'off', place: 'home', text: 'Выходной', source: i.presence === 'off' && i.shiftStatus ? 'shift' : null };
  }
  const w = i.work;
  if (!w) return { ...base, state: 'work', place: 'office', text: 'В офисе', source: 'shift' };
  const town = w.townId ? i.towns.find(t => t.id === w.townId) ?? null : null;
  let kind: CraftKind | 'meeting' = w.kind || i.roleCraft;
  if (!w.kind && town && i.mayorOf.includes(town.id)) kind = 'pm';
  const place = w.source === 'meeting' ? 'meeting' : w.source === 'shoot' ? 'field' : 'office';
  const label = CRAFT_LABELS[kind] || 'Задача';
  const head = place === 'field' ? 'На выезде' : label;
  return {
    state: 'work',
    place,
    kind,
    kindLabel: label,
    townId: town?.id ?? null,
    townName: town?.name ?? null,
    color: town?.color ?? null,
    text: town ? `${head} · ${town.name}` : head,
    source: w.source,
    since: i.full ? w.since : null,
    task: i.full && w.taskId ? { id: w.taskId, title: w.title.slice(0, 60), projectName: w.projectName } : null,
  };
}

/** Активность для чужих глаз: без задачи и времени (на случай, если собрана полной). */
export function activityPublic(a: ActivityView): ActivityView {
  return {
    ...a,
    task: null,
    since: null,
    text: a.state === 'vacation' ? 'Отдыхает' : a.text,
  };
}

// ─── Схема ↔ город (п.12) ──────────────────────────────────────────────

const GRID_X = [90, 330, 570, 810, 1050];
const SLOT = 132;
const SLOT_GAP = 20;

/** Следующий свободный id этапа: a…z, потом s1, s2… */
export function nextStageId(buildings: Pick<TownBuilding, 'id'>[]): string {
  const used = new Set(buildings.map(b => b.id));
  for (let c = 97; c <= 122; c++) if (!used.has(String.fromCharCode(c))) return String.fromCharCode(c);
  for (let n = 1; ; n++) if (!used.has(`s${n}`)) return `s${n}`;
}

/** Конец цепочки: последнее здание без исходящей дороги (иначе последнее в списке). */
export function chainEnd(town: Pick<Town, 'buildings' | 'roads'>): string | null {
  const list = town.buildings || [];
  if (!list.length) return null;
  const from = new Set((town.roads || []).map(r => r[0]));
  for (let i = list.length - 1; i >= 0; i--) if (!from.has(list[i].id)) return list[i].id;
  return list[list.length - 1].id;
}

/**
 * Авто-место нового этапа: сетка x ∈ {90, 330, 570, 810, 1050}, y = 70 + 200·k; участок
 * свободен, если не задевает (с отступом 20) ни здание, ни ратушу; ближайший к якорю
 * (afterId или конец цепочки), при равенстве — меньший y, потом меньший x.
 */
export function autoPlace(town: Pick<Town, 'buildings' | 'roads' | 'hall'>, anchorId: string | null): { x: number; y: number } {
  const boxes = [
    ...(town.buildings || []).map(b => ({ x: b.x, y: b.y })),
    ...(town.hall ? [{ x: town.hall.x, y: town.hall.y }] : []),
  ];
  const anchor = (town.buildings || []).find(b => b.id === anchorId) || null;
  const ax = anchor ? anchor.x : GRID_X[0];
  const ay = anchor ? anchor.y : 70;
  const free = (x: number, y: number) => boxes.every(b => Math.abs(b.x - x) >= SLOT + SLOT_GAP || Math.abs(b.y - y) >= SLOT + SLOT_GAP);
  let best: { x: number; y: number; d: number } | null = null;
  for (let k = 0; 70 + 200 * k <= WORLD_LIMITS.coord - SLOT; k++) {
    const y = 70 + 200 * k;
    for (const x of GRID_X) {
      if (!free(x, y)) continue;
      const d = (x - ax) ** 2 + (y - ay) ** 2;
      if (!best || d < best.d || (d === best.d && (y < best.y || (y === best.y && x < best.x)))) best = { x, y, d };
    }
  }
  if (!best) throw new Error('На карте нет свободного места');
  return { x: best.x, y: best.y };
}

/** Проверка полей этапа (новый или правка). Деньги — 400 с понятным текстом. */
function stageFields(
  b: { name?: unknown; unit?: unknown; plan?: unknown; type?: unknown; mode?: unknown; source?: unknown },
  partial: boolean,
): Partial<Pick<TownBuilding, 'name' | 'unit' | 'plan' | 'type' | 'mode' | 'source'>> {
  const out: Partial<Pick<TownBuilding, 'name' | 'unit' | 'plan' | 'type' | 'mode' | 'source'>> = {};
  if (!partial || b.name !== undefined) out.name = text(b.name, 40, 'Название этапа', true);
  if (!partial || b.unit !== undefined) out.unit = noMoneyUnit(text(b.unit, 30, 'Единица'), 'Единица');
  if (!partial || b.plan !== undefined) out.plan = numIn(b.plan ?? 0, 0, WORLD_LIMITS.number, 'План');
  if (b.type !== undefined && b.type !== null) {
    if (!BUILDING_KINDS.includes(b.type as BuildingKind)) throw new Error('Неизвестный тип здания');
    out.type = b.type as BuildingKind;
  }
  if (b.mode !== undefined && b.mode !== null) {
    if (!(BUILDING_MODES as readonly string[]).includes(b.mode as string)) throw new Error('Вид цифры — count или level');
    out.mode = b.mode as 'count' | 'level';
  }
  if (b.source !== undefined && b.source !== null) {
    if (!isObj(b.source)) throw new Error('Источник цифры — неверный формат');
    if (b.source.type === 'revenue') throw new Error(NO_MONEY_TEXT);
    if (!SOURCE_TYPES.includes(b.source.type)) throw new Error('Неизвестный источник цифры');
    const dir = b.source.direction;
    if (dir !== undefined && dir !== null && !(DIRECTIONS as readonly string[]).includes(dir)) throw new Error('Направление — smm или development');
    out.source = dir ? { type: b.source.type, direction: dir } : { type: b.source.type };
  }
  return out;
}

/** Новый этап: id, тип по источнику, цвет города, авто-место, дорога после afterId (или в разрыв). */
export function addStage(town: Town, input: StageInput, opts: { founder: boolean; day?: string }): { town: Town; id: string } {
  const f = stageFields(input as any, false);
  const source: BuildingSource = f.source || { type: 'manual' };
  if (!opts.founder && source.type !== 'manual') throw new Error('Мэр добавляет этапы с ручной цифрой; связь с CRM — у основателя');
  const mode = f.mode === 'level' ? 'level' : undefined;
  if (mode === 'level' && source.type !== 'manual') throw new Error('Дом-продукт (level) — только с ручной цифрой');
  const buildings = town.buildings || [];
  if (buildings.length >= WORLD_LIMITS.buildings) throw new Error(`Этапов не больше ${WORLD_LIMITS.buildings}`);
  const afterId = input.afterId === undefined || input.afterId === null || input.afterId === '' ? null : String(input.afterId);
  if (afterId && !buildings.some(b => b.id === afterId)) throw new Error('Этап «после» не найден');
  const anchor = afterId ?? chainEnd(town);
  const id = nextStageId(buildings);
  const own = input.x !== undefined && input.x !== null && input.y !== undefined && input.y !== null;
  const pos = own
    ? { x: numIn(input.x, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, 'x'), y: numIn(input.y, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, 'y') }
    : autoPlace(town, anchor);
  const type = f.type || (mode === 'level' ? 'lab' : STAGE_TYPE_BY_SOURCE[source.type] || 'office');
  const b: TownBuilding = {
    id, type, color: COLOR_RE.test(town.color) ? town.color : '#60A5FA', name: f.name!, unit: f.unit || '', plan: f.plan ?? 0,
    fact: 0, level: 1, x: pos.x, y: pos.y, source,
  };
  if (mode) b.mode = mode;
  if (!own) b.auto = true;
  if (isDay(opts.day)) b.planAt = opts.day;
  let roads = [...(town.roads || [])];
  if (anchor) {
    // Вставка в связь: режем именно afterId → insertTo; без insertTo (старый клиент) — первую из afterId.
    const insertTo = input.insertTo === undefined || input.insertTo === null || input.insertTo === '' ? null : String(input.insertTo);
    const insert = !!afterId && (!!input.insert || !!insertTo);
    const cut = !insert ? -1 : insertTo ? roads.findIndex(r => r[0] === afterId && r[1] === insertTo) : roads.findIndex(r => r[0] === afterId);
    if (insertTo && insert && cut < 0) throw new Error('Связь для вставки не найдена — обновите схему');
    if (cut >= 0) {
      const to = roads[cut][1];
      roads.splice(cut, 1, [afterId!, id], [id, to]);
    } else {
      roads.push([anchor, id]);
    }
  }
  if (roads.length > WORLD_LIMITS.roads) throw new Error(`Дорог не больше ${WORLD_LIMITS.roads}`);
  return { town: { ...town, buildings: [...buildings, b], roads, rev: (town.rev || 0) + 1 }, id };
}

/** Правка этапа: x/y → auto = false; источник меняет только основатель. */
export function patchStage(town: Town, bid: string, patch: StagePatch, opts: { founder: boolean; day?: string }): Town {
  const cur = (town.buildings || []).find(b => b.id === bid);
  if (!cur) throw new Error('Этап не найден');
  const f = stageFields(patch as any, true);
  if (f.source && !opts.founder) throw new Error('Связь этапа с CRM меняет основатель');
  const next: TownBuilding = { ...cur, ...f };
  if (f.source && f.source.type !== 'manual' && cur.source?.type === 'manual') next.fact = 0;
  // Сменили план — цель этого месяца по этапу не засчитывается (анти-накрутка «снизил план»).
  if (f.plan !== undefined && f.plan !== cur.plan && isDay(opts.day)) next.planAt = opts.day;
  if (next.mode === 'level' && next.source?.type !== 'manual') throw new Error('Дом-продукт (level) — только с ручной цифрой');
  if (patch.x !== undefined || patch.y !== undefined) {
    next.x = numIn(patch.x ?? cur.x, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, 'x');
    next.y = numIn(patch.y ?? cur.y, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, 'y');
    next.auto = false;
  }
  return { ...town, buildings: town.buildings.map(b => (b.id === bid ? next : b)), rev: (town.rev || 0) + 1 };
}

/** Удалить этап вместе с его дорогами (задачи CRM остаются — отвязывает сервис). */
export function deleteStage(town: Town, bid: string): Town {
  if (!(town.buildings || []).some(b => b.id === bid)) throw new Error('Этап не найден');
  return {
    ...town,
    buildings: town.buildings.filter(b => b.id !== bid),
    roads: (town.roads || []).filter(r => r[0] !== bid && r[1] !== bid),
    rev: (town.rev || 0) + 1,
  };
}

/** Соединить или разъединить два этапа. */
export function roadOp(town: Town, from: string, to: string, op: 'add' | 'remove'): Town {
  const ids = new Set((town.buildings || []).map(b => b.id));
  if (!ids.has(from) || !ids.has(to)) throw new Error('Дорога соединяет два этапа этого бизнеса');
  if (from === to) throw new Error('Этап нельзя соединить сам с собой');
  const roads = town.roads || [];
  const has = roads.some(r => r[0] === from && r[1] === to);
  if (op === 'add') {
    if (has) throw new Error('Эти этапы уже соединены');
    if (roads.length >= WORLD_LIMITS.roads) throw new Error(`Дорог не больше ${WORLD_LIMITS.roads}`);
    return { ...town, roads: [...roads, [from, to]], rev: (town.rev || 0) + 1 };
  }
  if (!has) throw new Error('Такой дороги нет');
  return { ...town, roads: roads.filter(r => !(r[0] === from && r[1] === to)), rev: (town.rev || 0) + 1 };
}

// ─── Ремесло роли (п.3, 14) ────────────────────────────────────────────

const DEV_STAGE_NAMES = ['ТЗ', 'Проект', 'Производство', 'Проверка', 'Показ', 'Сдача'];
const PREP_TITLES: Record<string, string> = { edit: 'Ролик', design: 'Макет', shoot: 'Съёмка' };

/** Карточка подготовки для ремесла (из GameDataService.craftItems). */
export interface CraftItemLite {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  projectType: string | null;
  stage: 'shoot' | 'edit' | 'design';
  status: string;
  deadlineAt: string | null;
  deadlineDay: string | null;
  weight: number;
  rework: boolean;
  movedToday: boolean;
}

/** Открытая задача для ремесла «Задачи». */
export interface CraftTaskLite {
  taskId: string;
  title: string;
  status: 'new' | 'in_progress';
  deadlineAt: string | null;
  overdue: boolean;
  projectId: string | null;
  projectName: string | null;
  weight?: number;
}

/**
 * Единицы ремесла — до 6 работ в процессе (старые первыми). Монтаж/дизайн — карточки
 * («В работе → На проверке → Сдан»), съёмка — выезды (проект + день), СММ — клиенты по
 * циклу, продажи — лиды по этажам воронки, разработка — проекты по этапам, мэр — бизнесы
 * по цепочке зданий, остальные — открытые задачи. Опыт за единицу — только для подсказки.
 */
export function craftUnits(i: {
  kind: CraftKind;
  items: CraftItemLite[];
  houses: House[];
  tasks: CraftTaskLite[];
  mayorTowns: Pick<Town, 'id' | 'name' | 'color' | 'buildings' | 'roads'>[];
  idx: TownIndex;
  towns: Pick<Town, 'id' | 'name' | 'color'>[];
  moved: Set<string>;
  now: Date;
}): CraftView['units'] {
  const town = (projectId: string | null, projectType: string | null) => {
    const id = townOfTask({ projectId, projectType, linkTown: null }, i.idx);
    const t = id ? i.towns.find(x => x.id === id) : null;
    return { townId: t?.id ?? null, townName: t?.name ?? null, color: t?.color ?? null };
  };
  const late = (at: string | null) => !!at && new Date(at).getTime() < i.now.getTime();
  const units: CraftView['units'] = [];
  if (i.kind === 'edit') {
    for (const it of i.items.filter(x => x.stage !== 'shoot')) {
      const w = craftWeight(it.weight);
      const onReview = it.status === 'on_review' || it.status === 'on_approval';
      units.push({
        id: it.id, title: `${PREP_TITLES[it.stage] || 'Работа'}: ${it.title || it.projectName}`.slice(0, 80),
        ...town(it.projectId, it.projectType), weight: w,
        stages: ['В работе', 'На проверке', 'Сдан'], stage: onReview ? 1 : 0,
        clean: it.rework ? false : null, deadline: it.deadlineAt, late: late(it.deadlineAt),
        movedToday: it.movedToday || i.moved.has(it.id),
        xpIfOnTime: XP_POINTS.onTime * w + (it.rework ? 0 : XP_POINTS.cleanPerWeight * w),
        link: `/projects/${it.projectId}`,
      });
    }
  } else if (i.kind === 'shoot') {
    const byDay = new Map<string, CraftItemLite[]>();
    for (const it of i.items.filter(x => x.stage === 'shoot')) {
      const key = `${it.projectId}:${it.deadlineDay || '-'}`;
      byDay.set(key, [...(byDay.get(key) || []), it]);
    }
    for (const [key, list] of byDay) {
      const first = list[0];
      const w = craftWeight(Math.max(...list.map(x => x.weight)));
      const started = list.some(x => x.status === 'preparing' || x.status === 'in_production');
      units.push({
        id: key, title: `Выезд: ${first.projectName || first.title}`.slice(0, 80), ...town(first.projectId, first.projectType), weight: w,
        stages: ['Запланирован', 'Снимаем', 'Снято'], stage: started ? 1 : 0, clean: null,
        deadline: first.deadlineAt, late: late(first.deadlineAt), movedToday: list.some(x => x.movedToday || i.moved.has(x.id)),
        xpIfOnTime: list.reduce((a, x) => a + XP_POINTS.onTime * craftWeight(x.weight), 0),
        link: `/projects/${first.projectId}`,
      });
    }
  } else if (i.kind === 'smm' || i.kind === 'sales' || i.kind === 'dev') {
    const want: House['kind'] = i.kind === 'smm' ? 'smm' : i.kind === 'sales' ? 'sales' : 'dev';
    for (const h of i.houses.filter(x => x.kind === want && x.state !== 'done')) {
      let stages = ['Старт', 'Половина', 'План'];
      let stage = h.pct >= 100 ? 2 : h.pct >= 50 ? 1 : 0;
      let xp = Math.max(0, h.plan - h.done) * XP_POINTS.onTime;
      if (want === 'sales' && h.funnel) {
        stages = h.funnel.map(f => f.name);
        stage = Math.max(0, h.funnel.findIndex(f => f.now));
        xp = Math.max(0, stages.length - 1 - stage) * XP_POINTS.leadStep + XP_POINTS.wonDeal;
      } else if (want === 'dev') {
        stages = DEV_STAGE_NAMES;
        stage = Math.min(5, Math.max(0, h.done - 1));
        xp = 0;
      }
      const t = want === 'sales' ? { townId: null, townName: null, color: null } : town(h.id, want === 'smm' ? 'SMM' : null);
      units.push({
        id: h.id, title: h.name.slice(0, 80), ...t, weight: 1, stages, stage, clean: null, deadline: null,
        late: h.state === 'late', movedToday: i.moved.has(h.id), xpIfOnTime: xp, link: h.link,
      });
    }
  } else if (i.kind === 'pm') {
    for (const t of i.mayorTowns) {
      const chain = orderedBuildings(t);
      const cur = chain.findIndex(b => !(b.plan > 0) || b.fact < b.plan);
      units.push({
        id: t.id, title: t.name, townId: t.id, townName: t.name, color: t.color, weight: 1,
        stages: chain.map(b => b.name), stage: cur < 0 ? Math.max(0, chain.length - 1) : cur, clean: null, deadline: null,
        late: false, movedToday: i.moved.has(t.id), xpIfOnTime: XP_POINTS.goal, link: `/game/town/${t.id}`,
      });
    }
  }
  if (!units.length || i.kind === 'tasks') {
    for (const t of i.tasks) {
      const w = craftWeight(t.weight);
      units.push({
        id: t.taskId, title: t.title.slice(0, 80), ...town(t.projectId, null), weight: w,
        stages: ['Новая', 'В работе', 'Сдана'], stage: t.status === 'in_progress' ? 1 : 0, clean: null,
        deadline: t.deadlineAt, late: t.overdue, movedToday: i.moved.has(t.taskId), xpIfOnTime: XP_POINTS.onTime * w,
        link: `/tasks?task=${t.taskId}`,
      });
    }
  }
  return units
    .sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999'))
    .slice(0, 6);
}

/** Здания по цепочке дорог (от начала), остальные — в конце по порядку списка. */
export function orderedBuildings<B extends Pick<TownBuilding, 'id'>>(t: { buildings: B[]; roads: [string, string][] }): B[] {
  const list = t.buildings || [];
  const to = new Set((t.roads || []).map(r => r[1]));
  const next = new Map<string, string>();
  for (const r of t.roads || []) if (!next.has(r[0])) next.set(r[0], r[1]);
  const out: B[] = [];
  const seen = new Set<string>();
  const start = list.find(b => !to.has(b.id)) || list[0];
  let cur: string | undefined = start?.id;
  while (cur && !seen.has(cur)) {
    const b = list.find(x => x.id === cur);
    if (!b) break;
    out.push(b);
    seen.add(cur);
    cur = next.get(cur);
  }
  for (const b of list) if (!seen.has(b.id)) out.push(b);
  return out;
}

/**
 * Квест «шаг дня» по самой старой многодневной работе. done — любой шаг дня (LOGIC §1, п.14):
 * время по задаче, карточка ушла дальше, лид поднялся, закрыта задача — по любой своей работе,
 * не обязательно по этой (у СММ, разработчика и мэра единица — клиент, проект, бизнес).
 */
export function stepQuest(units: CraftView['units'], stepToday: boolean): QuestTask | null {
  const u = units[0];
  if (!u) return null;
  return {
    taskId: `step:${u.id}`, title: `Двинуть «${u.title}»`.slice(0, 120), deadline: u.deadline, late: u.late,
    fromFounder: false, xp: 0, projectName: u.townName, done: u.movedToday || stepToday,
    kind: 'step', weight: u.weight, unitId: u.id,
  };
}
