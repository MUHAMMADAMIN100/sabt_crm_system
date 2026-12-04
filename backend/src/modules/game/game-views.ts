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
  ATTENTION_POINTS, CRM_NAME_PATTERNS, DEFAULT_MAYOR, DEFAULT_TOWNS, SELF_MADE_XP_CAP, STARTUP_PATH, STARTUP_TEAM_ROLES,
  STARTUP_TOWN_IDS, STARTUP_V2_GOALS, WORKDAY_HOURS, XP_POINTS,
} from './game-defaults';
import type { CitadelLevelDef, GameCitadelSettings } from './game-defaults';
import {
  buildUtilities, energyOf, expectedByNow, firstName, funnelView, houseStage, houseState, normRole, paceText, pctOf, shiftMood,
  shiftStatusText, taskTiming, townPlanPct,
} from './game.logic';
import type {
  AllocationItem, BuildingKind, BuildingSource, CrmStatus, EnergyView, FactRequest, GamePerson, House, MyProjectTown,
  SalaryView, Town, TownBuilding, Utilities,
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
}

export interface ClosedXp {
  xp: number;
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
  const r: ClosedXp = { xp: 0, bricks: 0, counted: 0, onTimePct: null, early: 0, founderOnTime: 0 };
  let onTime = 0;
  for (const row of rows || []) {
    const t = taskTiming(row.deadlineDay, row.factDay);
    if (!t) continue;
    r.counted++;
    const full = XP_POINTS[t];
    r.xp += row.selfMade ? Math.min(full, SELF_MADE_XP_CAP) : full;
    if (t !== 'late') {
      onTime++;
      if (!row.selfMade) r.bricks++;
      if (!row.selfMade && row.fromFounder) r.founderOnTime++;
    }
    if (t === 'early' && !row.selfMade) r.early++;
  }
  r.onTimePct = r.counted ? Math.round((onTime / r.counted) * 100) : null;
  return r;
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
 *  - зарплата — сам человек (кроме «Войти как» и временного пароля) и основатель.
 */
export function applyPersonPrivacy(
  p: Omit<GamePerson, 'energy' | 'crm' | 'salary'>,
  hidden: { energy: EnergyView | null; crm: CrmStatus | null; salary: SalaryView | null },
  viewer: PersonViewer,
): GamePerson {
  const self = viewer.id === p.id;
  const own = self || viewer.founderView;
  return {
    ...p,
    energy: own ? hidden.energy : null,
    crm: own ? hidden.crm : null,
    salary: viewer.founderView ? hidden.salary : self && !viewer.payHidden ? hidden.salary : null,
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
const SOURCE_TYPES: BuildingSource['type'][] = ['manual', 'tasks_done', 'won_deals', 'new_leads', 'revenue', 'content_published', 'casting_base'];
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
        unit: text(b.unit, 30, `${bw}, единица`),
        plan: numIn(b.plan ?? 0, 0, WORLD_LIMITS.number, `${bw}, план`),
        fact: source.type === 'manual' ? numIn(b.fact ?? 0, 0, WORLD_LIMITS.number, `${bw}, факт`) : 0,
        level: Math.round(level),
        x: numIn(b.x, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${bw}, x`),
        y: numIn(b.y, -WORLD_LIMITS.coord, WORLD_LIMITS.coord, `${bw}, y`),
        source,
      };
      if (b.mode === 'count' || b.mode === 'level') out.mode = b.mode;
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
    };
  });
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
      need: {
        gold: numIn(need.gold ?? 0, 0, WORLD_LIMITS.number, `${w}, золото`),
        bricks: Math.round(numIn(need.bricks ?? 0, 0, 1e6, `${w}, кирпичи`)),
        crystals: Math.round(numIn(need.crystals ?? 0, 0, 1e5, `${w}, кристаллы`)),
      },
      task: text(raw.task, 200, `${w}, задача`) || null,
      unlocks: text(raw.unlocks, 200, `${w}, что открывает`),
    };
    if (raw.employeeBuilders !== undefined && raw.employeeBuilders !== null) {
      def.employeeBuilders = Math.round(numIn(raw.employeeBuilders, 1, 5, `${w}, строители`));
    }
    return def;
  });
  return out.sort((a, b) => a.level - b.level);
}

/** Сохранённые настройки Цитадели → полные (пусто — по умолчанию). */
export function normalizeCitadel(value: unknown, fallback: GameCitadelSettings): GameCitadelSettings {
  if (!isObj(value)) return fallback;
  const levels = Array.isArray(value.levels) && value.levels.length ? (value.levels as CitadelLevelDef[]) : fallback.levels;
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
    fined: late?.fined ?? 0,
    forgiven: late?.forgiven ?? 0,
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

/** Деньги бизнеса: «Оплаты» (bank) и доход из «Финансов» — видят только мэр и основатель. */
export function isMoneyBuilding(b: Pick<TownBuilding, 'type' | 'source'>): boolean {
  return b.type === 'bank' || b.source?.type === 'revenue';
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
 * set — новая цифра, add — прибавить. Нет бизнеса или здания — null.
 */
export function withBuildingFact(
  world: unknown, townId: string, buildingId: string, change: { set: number } | { add: number },
): Record<string, any> | null {
  if (!isObj(world) || !Array.isArray(world.towns)) return null;
  let found = false;
  const towns = world.towns.map((t: any) => {
    if (!isObj(t) || t.id !== townId || !Array.isArray(t.buildings)) return t;
    return {
      ...t,
      buildings: t.buildings.map((b: any) => {
        if (!isObj(b) || b.id !== buildingId) return b;
        found = true;
        const cur = finite(b.fact) ? b.fact : 0;
        const next = 'set' in change ? change.set : cur + change.add;
        return { ...b, fact: Math.min(WORLD_LIMITS.number, Math.max(0, Math.round(next * 10) / 10)) };
      }),
    };
  });
  return found ? { ...world, towns } : null;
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
    buildingName: b?.name || r.buildingId,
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
  };
}

/**
 * «Мой город» → бизнес-стройки: бизнесы, где человек в команде или мэр.
 * Деньги («Оплаты») — только мэру этого бизнеса и основателю (§7).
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
          .filter(b => isMayor || founderView || !isMoneyBuilding(b))
          .map(b => ({
            id: b.id, type: b.type, name: b.name, unit: b.unit, fact: b.fact, plan: b.plan,
            mode: b.mode === 'level' ? 'level' as const : 'count' as const, source: b.source?.type || 'manual',
          })),
      };
    });
}
