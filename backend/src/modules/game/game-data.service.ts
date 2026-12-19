/**
 * «Игра» — чтение данных CRM (04.12.2026, docs/GAME_SPEC.md §2, §7).
 *
 * Только сырые факты, без текстов и без игровых формул: формулы — в
 * game.logic.ts, оформление — в game.service.ts. Игра ничего не выдумывает:
 * каждое число отсюда — из таблицы CRM или из сервиса соседнего модуля.
 * Только чтение (кроме журнала ИИ, который пишет сам ai-assistant).
 *
 * Модулю игры (game.module.ts) для этого сервиса нужны импорты модулей:
 *   WorkShiftsModule  — WorkShiftsService (my/team/month/schedules);
 *   (FinanceModule не нужен: денег в игре нет — зарплата, фонд, выручка не читаются; «Оплатили» —
 *   только число клиентов с доходом из finance_transactions, без сумм.)
 *   KpiModule         — KpiService (getUserKpi, getAllKpi, offDaysBulk);
 *   CeoModule         — CeoService (week), экспорт добавлен 04.12.2026;
 *   ClientsModule     — ClientsService (kpi — нормы продаж).
 * DataSource — из TypeOrmModule.forRoot (глобальный). Функции «Компаса»
 * (goals/goal-sources.ts) — обычные функции, модуль целей не нужен.
 *
 * Правила (04.12.2026):
 *  - часовой пояс — Asia/Dushanbe. Колонки `timestamp` без зоны (tasks,
 *    task_assignees) хранят UTC — день считаем как в KPI:
 *    `x AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dushanbe'`;
 *  - каждый метод переживает ошибку источника: warn в лог и «нет данных».
 *    Для чисел и списков «нет данных» = null; для словарей по людям —
 *    отсутствие ключа (при успехе ключ есть у каждого запрошенного);
 *  - задачи: без встреч (kind='meeting'), без отменённых и без личных
 *    (scope='personal' — заметки создателя, видны только ему);
 *  - приватность (§7) решает слой API: опоздания, KPI и цифры CEO отсюда отдаются
 *    как есть — кому их показывать, решает game.service;
 *  - v3 (05.12.2026, владелец): В ИГРЕ НЕТ ДЕНЕГ — ни зарплаты, ни фонда, ни выручки.
 *    Здание «Оплатили» (paid_clients) считает клиентов штуками: COUNT DISTINCT, суммы не читаются.
 */
import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WorkShiftsService } from '../work-shifts/work-shifts.service';
import { shiftDayStats } from '../work-shifts/shift-day-stats';
import { KpiService } from '../kpi/kpi.service';
import { CeoService } from '../ceo/ceo.service';
import { isCeo } from '../ceo/ceo-access';
import type { CeoUser } from '../ceo/ceo-access';
import type { CeoWeekView } from '../ceo/ceo.types';
import { ClientsService } from '../clients/clients.service';
import { ClientLeadDirection, LEAD_FUNNEL } from '../clients/client-lead.entity';
import { newLeads, wonDeals } from '../goals/goal-sources';
import {
  addDays, dayOfWeek, daysBetween, isYm, monthEnd, monthStart, shiftYm, todayDushanbe, weekStart as mondayOf, ymOf,
} from '../goals/goals.logic';
import { cycleOf } from '../smm-control/smm-control.service';
import { effectiveLimits } from '../projects/tariff-limits';
import { vacationNow } from '../employees/vacation';
import { hasGrant } from '../auth/permissions';
import { TIKTOK_FROM, tiktokOffRanges } from '../../common/tiktok';
import { DEV_PROJECT_TYPES, salesRoleOf } from '../../common/sales-segment';
import { LEAD_STEPS_DAY_CAP } from './game-defaults';
import type { GameWorldConfig } from './game.types';

// ─── Формы ответов ──────────────────────────────────────────────────────

/** Задача, закрытая человеком (основной исполнитель или шаг очереди). */
export interface ClosedTaskFact {
  taskId: string;
  title: string;
  projectId: string | null;
  fromFounder: boolean;
  /** Поставил сам себе (createdById = исполнитель). */
  selfMade: boolean;
  /** День дедлайна по Душанбе; null — задача без срока. */
  deadlineDay: string | null;
  deadlineAt: string | null;
  /** День и момент факта: COALESCE(doneAt шага, completedAt, reviewedAt, updatedAt). */
  factDay: string;
  factAt: string;
  /** v3: вес сложности 1/2/3 (estimatedHours → тип карточки → 1; storyPoints не берём). */
  weight?: number;
  /** v3: монтаж / дизайн прошёл проверку без правок. */
  clean?: boolean;
}

/** Пропущенный дедлайн: срок в этот день, к концу дня не закрыто. */
export interface MissedDeadlineFact {
  /** День дедлайна по Душанбе (только прошедшие дни — сегодня ещё идёт). */
  day: string;
  taskId: string;
  title: string;
  deadlineAt: string;
  /** Когда всё-таки закрыли (для «спасения» серии за 24 ч); null — открыта. */
  closedAt: string | null;
  closedDay: string | null;
}

export interface UserTaskFacts {
  closed: ClosedTaskFact[];
  missed: MissedDeadlineFact[];
}

/** Открытая задача человека — для квестов и «строителей». */
export interface OpenTaskFact {
  taskId: string;
  title: string;
  status: 'new' | 'in_progress';
  priority: string;
  deadlineAt: string | null;
  deadlineDay: string | null;
  /** Срок уже прошёл (сейчас, по времени сервера). */
  overdue: boolean;
  fromFounder: boolean;
  projectId: string | null;
  projectName: string | null;
  createdById: string | null;
  /** v3: вес сложности 1/2/3. */
  weight?: number;
}

/** Кирпичи или кристаллы: всего с даты начала и за последние 7 / 30 дней. */
export interface ResourceCountFact {
  total: number;
  last7: number;
  last30: number;
}

export interface CeoWeekFact {
  weekStart: string;
  submitted: boolean;
  prioritiesDone: number;
  prioritiesTotal: number;
  oneOnOneHeld: number | null;
  oneOnOnePlanned: number | null;
  delegated: number | null;
  fires: number | null;
  strategyHours: number | null;
  workHours: number | null;
  leaderIndex: number | null;
  growthIndex: number | null;
}

export interface SmmHouseFact {
  projectId: string;
  name: string;
  /** Начало проекта (startDate или создание). */
  since: string | null;
  /** Цикл, в который попадает ref (cycleStartDay; не задан — месяц). */
  cycle: { start: string; end: string; ref: string; day: number | null; elapsedDays: number; totalDays: number };
  /** План цикла: нормы проекта, запасной вариант — тариф. */
  norm: { reels: number; posts: number; total: number; source: 'project' | 'tariff' | 'none' };
  /** Опубликовано в цикле до ref (рилсы: reel+video; посты: post/design/carousel). */
  done: { reels: number; posts: number; total: number };
  /** Сколько должно было выйти к ref (как «по плану» в «Контроле»). */
  expected: number;
  /** Прошлые циклы, новые первыми (до 6). existed=false — проекта ещё не было. */
  history: { start: string; end: string; done: number; met: boolean; existed: boolean }[];
  /** Закрытых циклов подряд по плану (с самого свежего). */
  streak: number;
  /** Текущий цикл уже выполнен. */
  currentMet: boolean;
}

export type PrepStage = 'shoot' | 'edit' | 'design';

export interface PrepHouseFact {
  projectId: string;
  name: string;
  plan: number;
  done: number;
  /** Не готово, а день карточки уже прошёл. */
  overdue: number;
  /** stage = null — старые карточки без этапа. */
  parts: { stage: PrepStage | null; plan: number; done: number; overdue: number }[];
}

export interface SalesLeadFact {
  leadId: string;
  name: string;
  status: string;
  /** Этаж воронки 0..5: new, waiting, meeting, proposal, contract, won. */
  stage: number;
  onHold: boolean;
  direction: string | null;
  wonAt: string | null;
  nextStepAt: string | null;
  updatedAt: string | null;
}

export interface SalesNormsFact {
  overallPercent: number;
  /** Нет рабочих дней в периоде (выходной/отпуск) — норм нет. */
  restDay: boolean;
  items: { key: string; label: string; target: number; value: number; percent: number; done: boolean }[];
}

export interface SalesHousesFact {
  direction: 'smm' | 'development' | null;
  leads: SalesLeadFact[];
  /** Нормы месяца через ClientsService.kpi; null — не менеджер продаж или ошибка. */
  norms: SalesNormsFact | null;
}

export interface DevHouseFact {
  projectId: string;
  name: string;
  projectType: string;
  /** 1..6; null — этап не выставлен. */
  devStage: number | null;
  status: string;
  endDate: string | null;
  openTasks: number;
  overdueTasks: number;
}

export interface TaskHouseFact {
  /** null — задачи без проекта. */
  projectId: string | null;
  projectName: string | null;
  /** Задачи со сроком в месяце. */
  plan: number;
  done: number;
  onTime: number;
  overdue: number;
}

export interface ShiftTodayFact {
  status: 'working' | 'paused' | 'closed' | 'absent' | 'off' | 'vacation' | 'sick';
  /** Рабочий ли сегодня день по его графику. */
  workday: boolean;
  startedLabel: string | null;
  /** Начало смены по графику 'HH:MM'. */
  startsAt: string | null;
  floating: boolean;
  late: boolean;
  /** Минут от начала смены по графику (только если late). */
  lateMin: number | null;
  /** Одобренная заранее просьба «приду позже». */
  excused: boolean;
  absenceKind: string | null;
  pauseKind: string | null;
  todayMinutes: number;
  vacation: { from: string | null; until: string | null } | null;
}

export interface LateMonthFact {
  /** Дни опозданий месяца (уже без оправданных), 'YYYY-MM-DD'. */
  lateDays: string[];
  late: number;
  fined: number;
  forgiven: number;
}

export interface WeekHoursFact {
  minutes: number;
  hours: number;
  /** Минуты по дням пн–вс. */
  days: Record<string, number>;
}

export interface KpiFact {
  /** null — нет оценки (noData) или руководство. */
  pct: number | null;
  noData: boolean;
  items: { key: string; label: string; target: number; value: number; percent: number; done: boolean }[];
}

export interface AiLightFact {
  /** Право ai.chat (роль, вторая роль, доп. права, запреты). */
  allowed: boolean;
  lastUsedAt: string | null;
  usedLast7: boolean;
}

export interface ActiveUserFact {
  id: string;
  name: string;
  role: string;
  secondaryRole: string | null;
  isFounder: boolean;
  /** Пола в CRM нет — придёт из настройки внешности игры; пока null. */
  gender: 'm' | 'f' | null;
  avatar: string | null;
}

export interface WorkCalendarFact {
  /** Рабочие дни недели по текущему графику: 1 — пн … 7 — вс. */
  workdays: number[];
  floating: boolean;
  /** Дни отсутствия в окне (отгул, отпуск, больничный, праздник) — как у KPI. */
  offDays: string[];
}

/** v3: что человек делает сейчас (источник по порядку: таймер → встреча → съёмка → задача). */
export interface ActivityFact {
  source: 'timer' | 'meeting' | 'shoot' | 'task';
  taskId: string | null;
  title: string;
  projectId: string | null;
  projectName: string | null;
  projectType: string | null;
  linkTown: string | null;
  /** Карточка контент-плана задачи: этап подготовки; публикация — 'post'. */
  prepStage: 'shoot' | 'edit' | 'design' | 'post' | null;
  since: string | null;
}

/** v3: карточка подготовки в работе (монтаж, дизайн, съёмка) — единица ремесла. */
export interface CraftItemFact {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  projectType: string | null;
  stage: 'shoot' | 'edit' | 'design';
  status: string;
  /** Срок подготовки (или день публикации), ISO; день по Душанбе. */
  deadlineAt: string | null;
  deadlineDay: string | null;
  weight: number;
  /** Были правки: возврат задачи или «запрошены правки». */
  rework: boolean;
  movedToday: boolean;
}

/** v3: был ли сегодня «шаг» по многодневной работе. */
export interface StepSignals {
  timeLog: boolean;
  card: boolean;
  lead: boolean;
  /** id задач с временем сегодня, карточек с движением сегодня, лидов с шагом сегодня. */
  ids: string[];
}

/** v3: шаг лида вверх по воронке (первый раз на пару «лид — этап»). */
export interface LeadStepFact {
  userId: string;
  leadId: string;
  to: string;
  day: string;
  /** Выигрыш засчитан: лид и сейчас «won», по нему есть проект CRM, создан не в день выигрыша. */
  wonOk?: boolean;
}

/** v3, съёмка: выезд (проект + день), где все карточки сняты в срок — бонус выезда. */
export interface ShootDayFact {
  userId: string;
  projectId: string;
  /** День выезда (срок подготовки). */
  day: string;
}

/** v3, разработка: этап проекта и кто работал по нему за 14 дней (бонус этапа). */
export interface DevStageFact {
  projectId: string;
  name: string;
  stage: number;
  people: string[];
}

/** Факт здания из CRM: townId → buildingId → число (null — источник не ответил). */
export type BuildingFacts = Record<string, Record<string, number | null>>;

// ─── Чистые помощники (покрыты game-data.service.spec.ts) ─────────────────

const TZ = 'Asia/Dushanbe';
/** Начало игры по умолчанию (§2: game_settings.start, иначе 2026-10-01). */
export const GAME_DEFAULT_START = '2026-10-01';
/** Предохранитель от огромных выборок. */
const MAX_ROWS = 20000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PREP_STAGES: PrepStage[] = ['shoot', 'edit', 'design'];

const isDay = (v: unknown): v is string => typeof v === 'string' && DAY_RE.test(v);
const uniq = (ids: unknown): string[] =>
  Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === 'string' && !!x))] : [];
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const iso = (v: unknown): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
};
/** День по Душанбе для колонки `timestamp` без зоны, где лежит UTC. */
const DAY = (expr: string) => `((${expr}) AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}')::date`;

/** v3 (ревью): шаг дня по времени — от стольких минут за день (или таймер идёт столько). */
const STEP_MIN_MINUTES = 15;

/**
 * v3 (ревью): карточка «ушла дальше» сегодня ($day) — смена статуса в журнале (activity_logs,
 * TASK_STATUS) или опубликована сегодня. Любая правка updatedAt (комментарий, ссылка) — нет.
 */
const CARD_MOVED_SQL = (c: string, day: string) => `(${DAY(`${c}."publishedAt" AT TIME ZONE 'UTC'`)} = ${day}::date
  OR EXISTS (SELECT 1 FROM activity_logs al
              WHERE al.entity = 'content_plan_item' AND al."entityId"::text = ${c}.id::text
                AND al.action::text = 'TASK_STATUS' AND COALESCE(al.details->>'kind', 'status') = 'status'
                AND ${DAY('al."createdAt"')} = ${day}::date))`;
/** «Сейчас» в той же записи, что и колонки `timestamp` (UTC без зоны). */
const NOW_UTC = `(now() AT TIME ZONE 'UTC')`;

/** Окна циклов СММ-проекта: текущий (с днём ref) и `back` прошлых, новые
 *  первыми. День старта цикла не задан — циклы = календарные месяцы (как
 *  в «Контроле», smm-control.service.ts). */
export function smmCycleWindows(
  ref: string, ym: string, cycleStartDay: number | null, back = 6,
): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  if (cycleStartDay && cycleStartDay >= 1) {
    let w = cycleOf(ref, cycleStartDay);
    out.push(w);
    for (let i = 0; i < back; i++) {
      w = cycleOf(addDays(w.start, -1), cycleStartDay);
      out.push(w);
    }
    return out;
  }
  let m = ym;
  out.push({ start: monthStart(m), end: monthEnd(m) });
  for (let i = 0; i < back; i++) {
    m = shiftYm(m, -1);
    out.push({ start: monthStart(m), end: monthEnd(m) });
  }
  return out;
}

/** Сколько подряд true с начала списка (список — от свежего к старому). */
export function inRow(list: boolean[]): number {
  let n = 0;
  for (const ok of list) {
    if (!ok) break;
    n++;
  }
  return n;
}

/** Этаж воронки лида: 0 «Новый» … 5 «Выигран». Устаревшие статусы — туда,
 *  куда их перенесла миграция 1835 (negotiating, on_hold → waiting; unknown → new). */
export function leadStageIndex(status: string | null | undefined): number {
  const legacy: Record<string, string> = { negotiating: 'waiting', on_hold: 'waiting', unknown: 'new' };
  const s = legacy[String(status || '')] || String(status || '');
  const i = (LEAD_FUNNEL as readonly string[]).indexOf(s);
  return i < 0 ? 0 : i;
}

const minutesOf = (hhmm: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Минут опоздания от начала смены по графику; null — не опоздал или нет данных. */
export function lateMinutes(late: boolean, startedLabel: string | null, startsAt: string | null): number | null {
  if (!late) return null;
  const a = minutesOf(startedLabel);
  const b = minutesOf(startsAt);
  if (a === null || b === null) return null;
  return Math.max(0, a - b);
}

/** Статус дня для игры: строка WorkShiftsService.team() + отпуск из карточки
 *  + рабочий ли день по графику. Отработанная смена важнее отпуска. */
export function shiftStatusOf(
  row: { status?: string | null; absenceKind?: string | null } | null | undefined,
  onVacation: boolean,
  workday: boolean,
): ShiftTodayFact['status'] {
  const s = row?.status;
  if (s === 'working' || s === 'paused' || s === 'closed') return s;
  const kind = row?.absenceKind;
  if (kind === 'vacation') return 'vacation';
  if (kind === 'sick') return 'sick';
  if (kind) return 'off';
  if (onVacation) return 'vacation';
  if (!workday) return 'off';
  return 'absent';
}

/** Семь дней недели пн–вс начиная с понедельника недели дня `iso`. */
export function weekDaysOf(dayIso: string): string[] {
  const mon = mondayOf(dayIso);
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

/** Рабочие дни графика '1,2,3,4,5,6' → [1..6]; пусто — пн–сб (как DEFAULT_SCHEDULE смен). */
export function parseWorkdays(v: unknown): number[] {
  const days = String(v ?? '').split(',').map(x => Number(x.trim())).filter(n => n >= 1 && n <= 7);
  return days.length ? [...new Set(days)].sort((a, b) => a - b) : [1, 2, 3, 4, 5, 6];
}

/** Публикация в TikTok не нужна или есть — как tiktokOk в smm-control.service.ts. */
const tiktokOkSql = (param: string) => `AND (ci."tiktokAt" IS NOT NULL OR ci."publishDate"::date < '${TIKTOK_FROM}'::date
    OR EXISTS (SELECT 1 FROM jsonb_to_recordset(${param}::jsonb) AS toff(pid text, f date, t date)
                WHERE toff.pid = ci."projectId"::text AND ci."publishDate"::date >= toff.f
                  AND (toff.t IS NULL OR ci."publishDate"::date < toff.t)))`;

/** v3: вес карточки контент-плана — только по типу: макет, пост, сторис ×1; рилс, карусель ×2;
 *  видео ×3. durationMin не берём: это длительность СЪЁМКИ из календаря, её тянут мышкой (ревью). */
export const CONTENT_WEIGHT_SQL = (c: string) => `(CASE WHEN ${c}."contentType"::text = 'video' THEN 3
  WHEN ${c}."contentType"::text IN ('reel', 'carousel') THEN 2 ELSE 1 END)`;

/** v3: вес задачи — estimatedHours (<3 / 3–8 / >8), иначе тип связанной карточки контент-плана,
 *  иначе ×1. storyPoints не берём: исполнитель правит их сам, и у закрытых задач тоже (ревью).
 *  contentWeight — готовый вес карточки (из CTE без подзапроса на строку: индекса по
 *  content_plan_items.taskId нет); нет — подзапрос. */
export const TASK_WEIGHT_SQL = (t: string, contentWeight?: string) => `(CASE
  WHEN COALESCE(${t}."estimatedHours", 0) > 0 THEN (CASE WHEN ${t}."estimatedHours" < 3 THEN 1 WHEN ${t}."estimatedHours" <= 8 THEN 2 ELSE 3 END)
  ELSE COALESCE(${contentWeight || `(SELECT ${CONTENT_WEIGHT_SQL('cw')} FROM content_plan_items cw WHERE cw."taskId" = ${t}.id LIMIT 1)`}, 1) END)`;

/** Типы, которые идут в план СММ (рилсы и посты), — как в «Контроле». */
const SMM_PLAN_TYPES = `('reel', 'video', 'post', 'design', 'carousel')`;

/**
 * Пары «задача — человек» и факт закрытия (как KPI, kpi.service.ts:430-460):
 * исполнитель — основной (assigneeId) и каждый из очереди (task_assignees).
 * Если человек есть в очереди — берём его шаг: закрыт, когда закрыты все его
 * шаги или вся задача. Факт = COALESCE(doneAt шага, completedAt, reviewedAt,
 * updatedAt). uidParam — имя параметра с text[] или null (все люди).
 */
function taskFactsCte(uidParam: string | null): string {
  const byT = uidParam ? `AND t."assigneeId"::text = ANY(${uidParam})` : '';
  const byA = uidParam ? `WHERE ta."userId"::text = ANY(${uidParam})` : '';
  return `
  -- Карточка контент-плана с авто-задачей (syncTaskForItem): вес задачи — по типу карточки, а
  -- если саму карточку уже считает cfacts этому же человеку, задача — не второй факт (ревью).
  cweight AS (
    SELECT DISTINCT ON (cw."taskId") cw."taskId" AS tid, ${CONTENT_WEIGHT_SQL('cw')} AS w,
           (cw.status::text <> 'cancelled' AND cw."publishDate" IS NOT NULL AND cpr.id IS NOT NULL) AS counted,
           (cw."shootForItemId" IS NOT NULL) AS prep, cw."assigneeId"::text AS auid,
           CASE WHEN cw."contentType"::text <> 'story' THEN COALESCE(cpr."smmData"->'smmSpecialistIds', '[]'::jsonb)
                ELSE '[]'::jsonb END AS smm
      FROM content_plan_items cw
      LEFT JOIN projects cpr ON cpr.id = cw."projectId" AND cpr."projectType" = 'SMM'
     WHERE cw."taskId" IS NOT NULL
     ORDER BY cw."taskId"
  ),
  pairs AS (
    SELECT t.id AS tid, t."assigneeId"::text AS uid, false AS step_done, NULL::timestamp AS step_at
      FROM tasks t
     WHERE t."assigneeId" IS NOT NULL ${byT}
       AND NOT EXISTS (SELECT 1 FROM task_assignees x
                        WHERE x."taskId" = t.id AND x."userId"::text = t."assigneeId"::text)
    UNION ALL
    SELECT ta."taskId", ta."userId"::text, bool_and(ta."isDone"), MAX(ta."doneAt") FILTER (WHERE ta."isDone")
      FROM task_assignees ta ${byA}
     GROUP BY ta."taskId", ta."userId"
  ),
  tfacts AS (
    SELECT p.uid, t.id::text AS "taskId", t.title::text AS title, t."projectId"::text AS "projectId",
           COALESCE(t."fromFounder", false) AS "fromFounder",
           COALESCE(t."createdById"::text = p.uid, false) AS "selfMade",
           t.deadline,
           ${DAY('t.deadline')} AS deadline_day,
           CASE WHEN p.step_done THEN COALESCE(p.step_at, t."completedAt", t."reviewedAt", t."updatedAt")
                WHEN t.status::text = 'done' THEN COALESCE(t."completedAt", t."reviewedAt", t."updatedAt")
           END AS fact_at,
           ${TASK_WEIGHT_SQL('t', 'cwt.w')} AS weight,
           false AS clean
      FROM pairs p
      JOIN tasks t ON t.id = p.tid
      LEFT JOIN cweight cwt ON cwt.tid = t.id
     WHERE t.status::text <> 'cancelled'
       AND COALESCE(t.kind, 'task') <> 'meeting'
       AND COALESCE(t.scope::text, '') <> 'personal'
       AND NOT COALESCE(cwt.counted AND ((cwt.prep AND cwt.auid = p.uid)
             OR (NOT cwt.prep AND jsonb_typeof(cwt.smm) = 'array' AND jsonb_exists(cwt.smm, p.uid))), false)
  ),
  -- 04.12.2026 (проверка на проде: кирпичей с октября — 1): основная работа
  -- команды идёт не в «Задачах», а в карточках контент-плана. Поэтому карточка
  -- тоже факт работы, по тем же правилам, что KPI «в срок» (kpi.service.ts,
  -- CONTENT_ON_TIME_SQL):
  --   · публикация (без сторис и не карточка подготовки) — СММ-специалистам проекта;
  --   · карточка подготовки (съёмка/монтаж/дизайн) — её исполнителю.
  -- Срок — день publishDate; факт — publishedAt (у старых — updatedAt).
  cfacts AS (
    SELECT u.uid, ci.id::text AS "taskId", COALESCE(ci.topic::text, '') AS title, ci."projectId"::text AS "projectId",
           false AS "fromFounder", false AS "selfMade",
           ci."publishDate" AS deadline,
           ci."publishDate"::date AS deadline_day,
           CASE WHEN ci.status::text = 'published'
                THEN COALESCE(ci."publishedAt" AT TIME ZONE 'UTC', ci."updatedAt") END AS fact_at,
           -- v3 (ревью): публикация — одно действие, вес ×1; вес — за производство (подготовка).
           (CASE WHEN ci."shootForItemId" IS NULL THEN 1 ELSE ${CONTENT_WEIGHT_SQL('ci')} END) AS weight,
           -- v3: «чистовик» монтажа / дизайна — без запроса правок и без возврата задачи.
           (ci."prepStage" IN ('edit', 'design') AND COALESCE(ci."approvalStatus"::text, '') <> 'changes_requested'
             AND NOT EXISTS (SELECT 1 FROM tasks tr WHERE tr.id = ci."taskId" AND COALESCE(tr."reworkCount", 0) > 0)) AS clean
      FROM content_plan_items ci
      JOIN projects pr ON pr.id = ci."projectId" AND pr."projectType" = 'SMM'
      JOIN LATERAL (
        SELECT jsonb_array_elements_text(COALESCE(pr."smmData"->'smmSpecialistIds', '[]'::jsonb)) AS uid
         WHERE ci."shootForItemId" IS NULL AND ci."contentType"::text <> 'story'
        UNION
        SELECT ci."assigneeId"::text
         WHERE ci."shootForItemId" IS NOT NULL AND ci."assigneeId" IS NOT NULL
      ) u ON true
     WHERE ci.status::text <> 'cancelled'
       AND ci."publishDate" IS NOT NULL
       ${uidParam ? `AND u.uid = ANY(${uidParam})` : ''}
  ),
  facts AS (
    SELECT * FROM tfacts
    UNION ALL
    SELECT * FROM cfacts
  )`;
}

// ─── Сервис ───────────────────────────────────────────────────────────────

@Injectable()
export class GameDataService {
  private readonly logger = new Logger(GameDataService.name);

  constructor(
    private ds: DataSource,
    // Сервисы соседних модулей необязательные: забыли импорт модуля или
    // источник недоступен — метод вернёт «нет данных», сервер поднимется.
    @Optional() private shifts?: WorkShiftsService,
    @Optional() private kpiService?: KpiService,
    @Optional() private ceo?: CeoService,
    @Optional() private clients?: ClientsService,
  ) {}

  /** Ошибка источника не роняет игру: warn и запасное значение. */
  private async safe<T>(what: string, fallback: T, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e: any) {
      this.logger.warn(`game data: ${what} failed: ${String(e?.message || e).slice(0, 200)}`);
      return fallback;
    }
  }

  // ── Задачи ─────────────────────────────────────────────────────────────

  /**
   * По каждому человеку: задачи, закрытые в окне [fromIso, toIso] (день факта
   * по Душанбе), и пропущенные дедлайны с днём срока в окне (только прошедшие
   * дни: срок в этот день, а к его концу не закрыто — или закрыто позже).
   */
  async taskFacts(userIds: string[], fromIso: string, toIso: string): Promise<Record<string, UserTaskFacts>> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(fromIso) || !isDay(toIso) || fromIso > toIso) {
      return Object.fromEntries(ids.map(id => [id, { closed: [], missed: [] }]));
    }
    return this.safe('taskFacts', {} as Record<string, UserTaskFacts>, async () => {
      const yesterday = addDays(todayDushanbe(), -1);
      const [closed, missed] = await Promise.all([
        this.ds.query(
          `WITH ${taskFactsCte('$1::text[]')}
           SELECT uid, "taskId", title, "projectId", "fromFounder", "selfMade", weight, clean,
                  to_char(deadline_day, 'YYYY-MM-DD') AS "deadlineDay",
                  (deadline AT TIME ZONE 'UTC') AS "deadlineAt",
                  to_char(${DAY('fact_at')}, 'YYYY-MM-DD') AS "factDay",
                  (fact_at AT TIME ZONE 'UTC') AS "factAt"
             FROM facts
            WHERE fact_at IS NOT NULL
              AND ${DAY('fact_at')} BETWEEN $2::date AND $3::date
            ORDER BY fact_at
            LIMIT ${MAX_ROWS}`,
          [ids, fromIso, toIso],
        ),
        this.ds.query(
          `WITH ${taskFactsCte('$1::text[]')}
           SELECT uid, "taskId", title,
                  to_char(deadline_day, 'YYYY-MM-DD') AS day,
                  (deadline AT TIME ZONE 'UTC') AS "deadlineAt",
                  (fact_at AT TIME ZONE 'UTC') AS "closedAt",
                  to_char(${DAY('fact_at')}, 'YYYY-MM-DD') AS "closedDay"
             FROM facts
            WHERE deadline IS NOT NULL
              AND deadline_day BETWEEN $2::date AND LEAST($3::date, $4::date)
              AND (fact_at IS NULL OR ${DAY('fact_at')} > deadline_day)
            ORDER BY deadline
            LIMIT ${MAX_ROWS}`,
          [ids, fromIso, toIso, yesterday],
        ),
      ]);
      const out: Record<string, UserTaskFacts> = Object.fromEntries(ids.map(id => [id, { closed: [], missed: [] }]));
      for (const r of closed as any[]) {
        out[r.uid]?.closed.push({
          taskId: r.taskId, title: r.title ?? '', projectId: r.projectId ?? null,
          fromFounder: !!r.fromFounder, selfMade: !!r.selfMade,
          deadlineDay: r.deadlineDay ?? null, deadlineAt: iso(r.deadlineAt),
          factDay: r.factDay, factAt: iso(r.factAt),
          weight: Math.min(3, Math.max(1, Math.round(num(r.weight)) || 1)), clean: !!r.clean,
        });
      }
      for (const r of missed as any[]) {
        out[r.uid]?.missed.push({
          day: r.day, taskId: r.taskId, title: r.title ?? '',
          deadlineAt: iso(r.deadlineAt), closedAt: iso(r.closedAt), closedDay: r.closedDay ?? null,
        });
      }
      return out;
    });
  }

  /** Открытые задачи человека (new / in_progress): шаг очереди — только
   *  пока его шаг не закрыт. Для квестов дня и «строителей» (in_progress). */
  async openTasks(userId: string): Promise<OpenTaskFact[] | null> {
    if (!userId) return [];
    return this.safe('openTasks', null, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT t.id::text AS "taskId", t.title, t.status::text AS status, t.priority::text AS priority,
                (t.deadline AT TIME ZONE 'UTC') AS "deadlineAt",
                to_char(${DAY('t.deadline')}, 'YYYY-MM-DD') AS "deadlineDay",
                (t.deadline IS NOT NULL AND t.deadline < ${NOW_UTC}) AS overdue,
                COALESCE(t."fromFounder", false) AS "fromFounder",
                t."projectId"::text AS "projectId", p.name AS "projectName",
                t."createdById"::text AS "createdById", ${TASK_WEIGHT_SQL('t')} AS weight
           FROM tasks t
           LEFT JOIN projects p ON p.id = t."projectId"
          WHERE t.status::text IN ('new', 'in_progress')
            AND COALESCE(t.kind, 'task') <> 'meeting'
            AND COALESCE(t.scope::text, '') <> 'personal'
            AND ((t."assigneeId"::text = $1
                  AND NOT EXISTS (SELECT 1 FROM task_assignees x WHERE x."taskId" = t.id AND x."userId"::text = $1))
              OR EXISTS (SELECT 1 FROM task_assignees ta
                          WHERE ta."taskId" = t.id AND ta."userId"::text = $1 AND NOT ta."isDone"))
          ORDER BY t.deadline ASC NULLS LAST, t."createdAt" ASC
          LIMIT 500`,
        [userId],
      );
      return rows.map(r => ({
        taskId: r.taskId, title: r.title ?? '',
        status: r.status === 'in_progress' ? 'in_progress' : 'new',
        priority: r.priority ?? 'medium',
        deadlineAt: iso(r.deadlineAt), deadlineDay: r.deadlineDay ?? null,
        overdue: !!r.overdue, fromFounder: !!r.fromFounder,
        projectId: r.projectId ?? null, projectName: r.projectName ?? null,
        createdById: r.createdById ?? null,
        weight: Math.min(3, Math.max(1, Math.round(num(r.weight)) || 1)),
      }));
    });
  }

  /** Кирпичи клана: пары «задача — исполнитель», закрытые в срок (день
   *  факта ≤ дня дедлайна по Душанбе) с fromIso. Задачи без срока — не кирпич.
   *  Решение владельца 04.12.2026: задача, поставленная самому себе (selfMade),
   *  кирпича не даёт — чтобы не накручивали. */
  async bricks(opts: { fromIso: string }): Promise<ResourceCountFact | null> {
    const from = isDay(opts?.fromIso) ? opts.fromIso : GAME_DEFAULT_START;
    return this.safe('bricks', null, async () => {
      const today = todayDushanbe();
      const r: any[] = await this.ds.query(
        `WITH ${taskFactsCte(null)},
         ontime AS (
           SELECT ${DAY('fact_at')} AS day FROM facts
            WHERE fact_at IS NOT NULL AND deadline IS NOT NULL
              AND NOT "selfMade"
              AND ${DAY('fact_at')} <= deadline_day
              AND ${DAY('fact_at')} >= $1::date
         )
         SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE day > $2::date)::int AS last7,
                COUNT(*) FILTER (WHERE day > $3::date)::int AS last30
           FROM ontime`,
        [from, addDays(today, -7), addDays(today, -30)],
      );
      return { total: num(r[0]?.total), last7: num(r[0]?.last7), last30: num(r[0]?.last30) };
    });
  }

  /** Вклад недели: кирпичи каждого за неделю пн–вс, в которую входит день
   *  (без задач самому себе — решение владельца 04.12.2026). */
  async bricksWeekByUser(weekStartIso: string): Promise<Record<string, number>> {
    if (!isDay(weekStartIso)) return {};
    return this.safe('bricksWeekByUser', {} as Record<string, number>, async () => {
      const days = weekDaysOf(weekStartIso);
      const r: any[] = await this.ds.query(
        `WITH ${taskFactsCte(null)}
         SELECT uid, COUNT(*)::int AS n FROM facts
          WHERE fact_at IS NOT NULL AND deadline IS NOT NULL
            AND NOT "selfMade"
            AND ${DAY('fact_at')} <= deadline_day
            AND ${DAY('fact_at')} BETWEEN $1::date AND $2::date
          GROUP BY uid`,
        [days[0], days[6]],
      );
      return Object.fromEntries(r.map(x => [String(x.uid), num(x.n)]));
    });
  }

  // ── Ресурсы клана ──────────────────────────────────────────────────────

  /** Кристаллы: выигранные сделки с fromIso — функцией «Компаса» wonDeals
   *  (goal-sources.ts:307), без своей копии SQL. */
  async crystals(opts: { fromIso: string }): Promise<ResourceCountFact | null> {
    const from = isDay(opts?.fromIso) ? opts.fromIso : GAME_DEFAULT_START;
    return this.safe('crystals', null, async () => {
      const today = todayDushanbe();
      const since = (d: string) => (d > from ? d : from);
      const [total, last7, last30] = await Promise.all([
        wonDeals(this.ds, { from, to: today }),
        wonDeals(this.ds, { from: since(addDays(today, -6)), to: today }),
        wonDeals(this.ds, { from: since(addDays(today, -29)), to: today }),
      ]);
      if (total.value === null) return null;
      return { total: num(total.value), last7: num(last7.value), last30: num(last30.value) };
    });
  }

  // ── Дома ───────────────────────────────────────────────────────────────

  /**
   * Дома СММ-специалиста: его SMM-проекты (smmData.smmSpecialistIds), как в
   * «Контроле» (smm-control.service.ts:88-282): план цикла = normReels +
   * normPosts (запасной — тариф, effectiveLimits), сделано = опубликованные
   * рилсы и посты в цикле с учётом TikTok. Плюс до 6 прошлых циклов.
   */
  async housesSmm(userId: string, ym: string): Promise<SmmHouseFact[] | null> {
    if (!userId) return [];
    return this.safe('housesSmm', null, async () => {
      const today = todayDushanbe();
      const month = isYm(ym) ? ym : ymOf(today);
      const mEnd = monthEnd(month);
      const ref = mEnd < today ? mEnd : today;
      const projects: any[] = await this.ds.query(
        `SELECT p.id::text AS id, p.name, p."smmData" AS "smmData", p."customTariff" AS "customTariff",
                to_char(COALESCE(p."startDate", p."createdAt"::date), 'YYYY-MM-DD') AS since,
                st."reelsPerMonth" AS "tReels", st."postsPerMonth" AS "tPosts",
                COALESCE(st."isCustom", false) AS "tCustom", (st.id IS NOT NULL) AS "hasTariff"
           FROM projects p
           LEFT JOIN smm_tariffs st ON st.id::text = p."tariffId"::text
          WHERE p."projectType" = 'SMM'
            AND p."isArchived" = false
            AND p.status::text <> 'archived'
            AND COALESCE(p."isOneOffSystem", false) = false
            AND jsonb_exists(COALESCE(p."smmData"->'smmSpecialistIds', '[]'::jsonb), $1::text)
          ORDER BY p.name`,
        [userId],
      );
      if (!projects.length) return [];

      const plan = projects.map(p => {
        const sd: any = p.smmData || {};
        const day = Number(sd.cycleStartDay);
        const cycleDay = Number.isFinite(day) && day >= 1 ? day : null;
        let reels = num(sd.normReels);
        let posts = num(sd.normPosts);
        let source: SmmHouseFact['norm']['source'] = reels + posts > 0 ? 'project' : 'none';
        if (source === 'none' && p.hasTariff) {
          const lim = effectiveLimits(
            { reelsPerMonth: num(p.tReels), postsPerMonth: num(p.tPosts), isCustom: !!p.tCustom },
            p.customTariff,
          );
          reels = lim.reelsPerMonth;
          posts = lim.postsPerMonth;
          if (reels + posts > 0) source = 'tariff';
        }
        return { p, cycleDay, windows: smmCycleWindows(ref, month, cycleDay, 6), reels, posts, source };
      });
      const minStart = plan.reduce((a, x) => {
        const s = x.windows[x.windows.length - 1].start;
        return s < a ? s : a;
      }, monthStart(month));
      const tiktokOff = JSON.stringify(projects.flatMap(p =>
        tiktokOffRanges(p.smmData).map(r => ({ pid: p.id, f: r.from, t: r.to }))));
      const pubs: Array<{ pid: string; d: string; kind: 'reel' | 'post' }> = await this.ds.query(
        `SELECT ci."projectId"::text AS pid, to_char(ci."publishDate"::date, 'YYYY-MM-DD') AS d,
                CASE WHEN ci."contentType"::text IN ('reel', 'video') THEN 'reel' ELSE 'post' END AS kind
           FROM content_plan_items ci
          WHERE ci."projectId"::text = ANY($1::text[])
            AND ci."shootForItemId" IS NULL
            AND ci.status::text = 'published'
            AND ci."contentType"::text IN ${SMM_PLAN_TYPES}
            AND ci."publishDate"::date BETWEEN $2::date AND $3::date
            ${tiktokOkSql('$4')}`,
        [projects.map(p => p.id), minStart, ref, tiktokOff],
      );
      const byProject = new Map<string, Array<{ d: string; kind: string }>>();
      for (const r of pubs) {
        const list = byProject.get(r.pid) || [];
        list.push(r);
        byProject.set(r.pid, list);
      }

      return plan.map(({ p, cycleDay, windows, reels, posts, source }) => {
        const list = byProject.get(p.id) || [];
        const cur = windows[0];
        const inWin = (a: string, b: string) => list.filter(x => x.d >= a && x.d <= b);
        const nowList = inWin(cur.start, ref);
        const doneReels = nowList.filter(x => x.kind === 'reel').length;
        const donePosts = nowList.length - doneReels;
        const norm = reels + posts;
        const totalDays = daysBetween(cur.start, cur.end) + 1;
        const elapsedDays = Math.max(0, Math.min(totalDays, daysBetween(cur.start, ref) + 1));
        const since: string | null = p.since || null;
        const history = windows.slice(1).map(w => {
          const done = inWin(w.start, w.end).length;
          return { start: w.start, end: w.end, done, met: norm > 0 && done >= norm, existed: !since || w.end >= since };
        });
        return {
          projectId: p.id, name: p.name ?? '', since,
          cycle: { start: cur.start, end: cur.end, ref, day: cycleDay, elapsedDays, totalDays },
          norm: { reels, posts, total: norm, source },
          done: { reels: doneReels, posts: donePosts, total: nowList.length },
          expected: norm > 0 ? Math.floor(norm * elapsedDays / totalDays) : 0,
          history,
          streak: inRow(history.filter(h => h.existed).map(h => h.met)),
          currentMet: norm > 0 && nowList.length >= norm,
        };
      });
    });
  }

  /** Дома видеографа / монтажёра-дизайнера: карточки подготовки месяца
   *  (shootForItemId задан, исполнитель — он), по проектам. План — карточки
   *  с днём в месяце, сделано — published. Старые карточки без этапа
   *  (prepStage пуст) идут в любой запрошенный этап, как в CONTENT_ON_TIME_SQL. */
  async housesPrep(userId: string, ym: string, stages: PrepStage[]): Promise<PrepHouseFact[] | null> {
    if (!userId) return [];
    const want = (Array.isArray(stages) ? stages : []).filter(s => PREP_STAGES.includes(s));
    const list = want.length ? want : PREP_STAGES;
    return this.safe('housesPrep', null, async () => {
      const today = todayDushanbe();
      const month = isYm(ym) ? ym : ymOf(today);
      const rows: any[] = await this.ds.query(
        `SELECT ci."projectId"::text AS pid, p.name, ci."prepStage" AS stage,
                COUNT(*)::int AS plan,
                COUNT(*) FILTER (WHERE ci.status::text = 'published')::int AS done,
                COUNT(*) FILTER (WHERE ci.status::text <> 'published' AND ci."publishDate"::date < $4::date)::int AS overdue
           FROM content_plan_items ci
           JOIN projects p ON p.id = ci."projectId" AND p."isArchived" = false
          WHERE ci."shootForItemId" IS NOT NULL
            AND ci."assigneeId"::text = $1
            AND ci.status::text <> 'cancelled'
            AND (ci."prepStage" IS NULL OR ci."prepStage" = ANY($5::text[]))
            AND ci."publishDate" IS NOT NULL
            AND ci."publishDate"::date BETWEEN $2::date AND $3::date
          GROUP BY ci."projectId", p.name, ci."prepStage"
          ORDER BY p.name`,
        [userId, monthStart(month), monthEnd(month), today, list],
      );
      const byProject = new Map<string, PrepHouseFact>();
      for (const r of rows) {
        const h = byProject.get(r.pid) || { projectId: r.pid, name: r.name ?? '', plan: 0, done: 0, overdue: 0, parts: [] };
        const part = { stage: (PREP_STAGES.includes(r.stage) ? r.stage : null) as PrepStage | null, plan: num(r.plan), done: num(r.done), overdue: num(r.overdue) };
        h.parts.push(part);
        h.plan += part.plan;
        h.done += part.done;
        h.overdue += part.overdue;
        byProject.set(r.pid, h);
      }
      return [...byProject.values()];
    });
  }

  /** Дома продажника: его лиды не в проигрыше; выигранные — не старше 30
   *  дней (дата выигрыша — как wonDeals: первая веха won в lead_progress,
   *  иначе handoffAt, иначе updatedAt). Нормы месяца — ClientsService.kpi. */
  async housesSales(userId: string): Promise<SalesHousesFact | null> {
    if (!userId) return { direction: null, leads: [], norms: null };
    return this.safe('housesSales', null, async () => {
      const today = todayDushanbe();
      const wonSince = new Date(Date.now() - 30 * 86_400_000);
      const select = (wonAt: string) => `
        SELECT c.id::text AS id, c.name, c.status::text AS status, COALESCE(c."onHold", false) AS "onHold",
               c.direction::text AS direction, c."nextStepAt" AS "nextStepAt", c."updatedAt" AS "updatedAt",
               CASE WHEN c.status::text = 'won' THEN ${wonAt} END AS "wonAt"
          FROM client_leads c
         WHERE c."ownerId"::text = $1 AND c.status::text <> 'lost'
           AND c.base = 'webrand' -- «Игра» — только база WeBrand (19.12.2026)
         ORDER BY c."updatedAt" DESC
         LIMIT 1000`;
      let leads: any[];
      try {
        leads = await this.ds.query(select(`COALESCE(
                 (SELECT MIN(lp.created_at) FROM lead_progress lp
                   WHERE lp.lead_id = c.id AND lp.delta > 0
                     AND (lp.status_to = 'won' OR lp.stage_to = 'implementation')),
                 c."handoffAt", c."updatedAt")`), [userId]);
      } catch (e: any) {
        // Без журнала вех (старая база) — как запасной путь wonDeals.
        this.logger.warn(`game data: housesSales lead_progress failed: ${String(e?.message || e).slice(0, 160)}`);
        leads = await this.ds.query(select(`COALESCE(c."handoffAt", c."updatedAt")`), [userId]);
      }
      const facts: SalesLeadFact[] = leads
        .filter(r => r.status !== 'won' || (r.wonAt && new Date(r.wonAt).getTime() >= wonSince.getTime()))
        .map(r => ({
          leadId: r.id, name: r.name ?? '', status: r.status, stage: leadStageIndex(r.status),
          onHold: !!r.onHold, direction: r.direction ?? null,
          wonAt: iso(r.wonAt), nextStepAt: iso(r.nextStepAt), updatedAt: iso(r.updatedAt),
        }));

      const user: any = (await this.ds.query(
        `SELECT role::text AS role, "secondaryRole"::text AS "secondaryRole" FROM users WHERE id::text = $1`, [userId],
      ))[0];
      const salesRole = salesRoleOf(user);
      const direction = salesRole === 'sales_manager_smm' ? 'smm'
        : salesRole === 'sales_manager_dev' ? 'development' : null;
      const month = ymOf(today);
      const norms = salesRole && this.clients
        ? await this.safe('housesSales norms', null as SalesNormsFact | null, async () => {
          const k: any = await this.clients.kpi(
            userId, (direction as ClientLeadDirection) || undefined, monthStart(month), monthEnd(month),
          );
          return {
            overallPercent: num(k?.overallPercent),
            restDay: !!k?.restDay,
            items: (k?.items || []).map((i: any) => ({
              key: String(i.key), label: String(i.label ?? i.key), target: num(i.target),
              value: num(i.value), percent: num(i.percent), done: !!i.done,
            })),
          };
        })
        : null;
      return { direction, leads: facts, norms };
    });
  }

  /** Дома разработчика: dev-проекты (DEV_PROJECT_TYPES), где он менеджер
   *  или участник. Завершённые — 30 дней после последней правки. */
  async housesDev(userId: string): Promise<DevHouseFact[] | null> {
    if (!userId) return [];
    return this.safe('housesDev', null, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT p.id::text AS id, p.name, p."projectType" AS "projectType", p."devStage" AS "devStage",
                p.status::text AS status, to_char(p."endDate", 'YYYY-MM-DD') AS "endDate",
                (SELECT COUNT(*)::int FROM tasks t
                  WHERE t."projectId" = p.id AND t.status::text IN ('new', 'in_progress')
                    AND COALESCE(t.kind, 'task') <> 'meeting'
                    AND (t."assigneeId"::text = $1 OR EXISTS (SELECT 1 FROM task_assignees ta
                          WHERE ta."taskId" = t.id AND ta."userId"::text = $1))) AS "openTasks",
                (SELECT COUNT(*)::int FROM tasks t
                  WHERE t."projectId" = p.id AND t.status::text IN ('new', 'in_progress')
                    AND COALESCE(t.kind, 'task') <> 'meeting'
                    AND t.deadline IS NOT NULL AND t.deadline < ${NOW_UTC}
                    AND (t."assigneeId"::text = $1 OR EXISTS (SELECT 1 FROM task_assignees ta
                          WHERE ta."taskId" = t.id AND ta."userId"::text = $1))) AS "overdueTasks"
           FROM projects p
          WHERE p."projectType" = ANY($2::text[])
            AND p."isArchived" = false
            AND p.status::text <> 'archived'
            AND (p.status::text <> 'completed' OR p."updatedAt" >= ${NOW_UTC} - interval '30 days')
            AND (p."managerId"::text = $1
              OR EXISTS (SELECT 1 FROM project_members pm WHERE pm."projectsId" = p.id AND pm."usersId"::text = $1))
          ORDER BY p.name`,
        [userId, DEV_PROJECT_TYPES],
      );
      return rows.map(r => {
        const stage = Number(r.devStage);
        return {
          projectId: r.id, name: r.name ?? '', projectType: r.projectType ?? '',
          devStage: Number.isFinite(stage) && stage >= 1 && stage <= 6 ? stage : null,
          status: r.status ?? '', endDate: r.endDate ?? null,
          openTasks: num(r.openTasks), overdueTasks: num(r.overdueTasks),
        };
      });
    });
  }

  /** Запасной дом для остальных ролей: задачи человека со сроком в месяце
   *  по проектам (без проекта — projectId null). */
  async housesTasks(userId: string, ym: string): Promise<TaskHouseFact[] | null> {
    if (!userId) return [];
    return this.safe('housesTasks', null, async () => {
      const month = isYm(ym) ? ym : ymOf(todayDushanbe());
      const rows: any[] = await this.ds.query(
        `WITH ${taskFactsCte('$1::text[]')}
         SELECT f."projectId", p.name AS "projectName",
                COUNT(*)::int AS plan,
                COUNT(*) FILTER (WHERE f.fact_at IS NOT NULL)::int AS done,
                COUNT(*) FILTER (WHERE f.fact_at IS NOT NULL AND ${DAY('f.fact_at')} <= f.deadline_day)::int AS "onTime",
                COUNT(*) FILTER (WHERE f.fact_at IS NULL AND f.deadline < ${NOW_UTC})::int AS overdue
           FROM facts f
           LEFT JOIN projects p ON p.id::text = f."projectId"
          WHERE f.deadline IS NOT NULL
            AND f.deadline_day BETWEEN $2::date AND $3::date
          GROUP BY f."projectId", p.name
          ORDER BY plan DESC`,
        [[userId], monthStart(month), monthEnd(month)],
      );
      return rows.map(r => ({
        projectId: r.projectId ?? null, projectName: r.projectName ?? null,
        plan: num(r.plan), done: num(r.done), onTime: num(r.onTime), overdue: num(r.overdue),
      }));
    });
  }

  // ── Смены ──────────────────────────────────────────────────────────────

  /** Статус смены сегодня: WorkShiftsService.team() (вся команда без
   *  основателя), отпуск из карточки (vacationNow), отсутствия, график.
   *  У основателя смен нет — его ключ = null. */
  async shiftToday(userIds: string[]): Promise<Record<string, ShiftTodayFact | null>> {
    const ids = uniq(userIds);
    if (!ids.length || !this.shifts) return {};
    return this.safe('shiftToday', {} as Record<string, ShiftTodayFact | null>, async () => {
      const today = todayDushanbe();
      const [team, scheds, emps] = await Promise.all([
        this.shifts.team(today),
        this.safe('shiftToday schedules', null as any, () => this.shifts.schedules()),
        this.safe('shiftToday vacations', [] as any[], () => this.ds.query(
          `SELECT "userId"::text AS uid, status::text AS status,
                  to_char("vacationFrom", 'YYYY-MM-DD') AS "vacationFrom",
                  to_char("vacationUntil", 'YYYY-MM-DD') AS "vacationUntil"
             FROM employees WHERE "userId"::text = ANY($1::text[])`,
          [ids],
        )),
      ]);
      const rowOf = new Map<string, any>((team?.items || []).map((i: any) => [String(i.id), i]));
      const schedOf = new Map<string, any>((scheds?.items || []).map((i: any) => [String(i.id), i]));
      const empOf = new Map<string, any>(emps.map((e: any) => [String(e.uid), e]));
      const dow = dayOfWeek(today);
      const out: Record<string, ShiftTodayFact | null> = {};
      for (const id of ids) {
        const row = rowOf.get(id);
        if (!row) { out[id] = null; continue; }
        const sc = schedOf.get(id) || scheds?.company || null;
        const workday = parseWorkdays(sc?.workdays).includes(dow);
        const vac = vacationNow(empOf.get(id), today);
        const late = !!row.late;
        out[id] = {
          status: shiftStatusOf(row, !!vac, workday),
          workday,
          startedLabel: row.startedLabel ?? null,
          startsAt: row.startsAt ?? null,
          floating: !!row.floating,
          late,
          lateMin: lateMinutes(late, row.startedLabel ?? null, row.startsAt ?? null),
          excused: !!row.excused,
          absenceKind: row.absenceKind ?? null,
          pauseKind: row.pauseKind ?? null,
          todayMinutes: num(row.todayMinutes),
          vacation: vac ? { from: vac.from, until: vac.until } : null,
        };
      }
      return out;
    });
  }

  /** Опоздания месяца: lateDays табеля (уже без оправданных) + решения по
   *  штрафам (late_fine_decisions) с днём в месяце. */
  async lateMonth(userIds: string[], ym: string): Promise<Record<string, LateMonthFact>> {
    const ids = uniq(userIds);
    if (!ids.length || !this.shifts) return {};
    return this.safe('lateMonth', {} as Record<string, LateMonthFact>, async () => {
      const month = isYm(ym) ? ym : ymOf(todayDushanbe());
      // Один человек — его табель (дёшево), несколько — табель команды.
      const items: any[] = ids.length === 1
        ? [(await this.shifts.myMonth(ids[0], month)).item]
        : (await this.shifts.month(month)).items;
      const decisions: any[] = await this.safe('lateMonth decisions', [] as any[], () => this.ds.query(
        `SELECT "userId"::text AS uid, decision, COUNT(*)::int AS n
           FROM late_fine_decisions
          WHERE "userId"::text = ANY($1::text[]) AND date BETWEEN $2::date AND $3::date
          GROUP BY 1, 2`,
        [ids, monthStart(month), monthEnd(month)],
      ));
      const itemOf = new Map(items.filter(Boolean).map(i => [String(i.id), i]));
      const out: Record<string, LateMonthFact> = {};
      for (const id of ids) {
        const days: number[] = Array.isArray(itemOf.get(id)?.lateDays) ? itemOf.get(id).lateDays : [];
        const dec = (kind: string) => num(decisions.find(d => d.uid === id && d.decision === kind)?.n);
        out[id] = {
          lateDays: days.map(d => `${month}-${String(d).padStart(2, '0')}`),
          late: days.length,
          fined: dec('fined'),
          forgiven: dec('forgiven'),
        };
      }
      return out;
    });
  }

  /** Часы смен за календарную неделю пн–вс (правило дня — shiftDayStats,
   *  как в табеле и кабинете CEO). Идущая смена считается до «сейчас». */
  async weekHours(userIds: string[], weekStartIso: string): Promise<Record<string, WeekHoursFact>> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(weekStartIso)) return {};
    return this.safe('weekHours', {} as Record<string, WeekHoursFact>, async () => {
      const days = weekDaysOf(weekStartIso);
      const rows: any[] = await this.ds.query(
        `SELECT "employeeId"::text AS uid, "startedAt", "endedAt", "pauseKind", to_char(date, 'YYYY-MM-DD') AS day
           FROM work_shifts
          WHERE "employeeId"::text = ANY($1::text[]) AND date BETWEEN $2::date AND $3::date`,
        [ids, days[0], days[6]],
      );
      const groups = new Map<string, any[]>();
      for (const r of rows) {
        const k = `${r.uid}|${r.day}`;
        const list = groups.get(k) || [];
        list.push(r);
        groups.set(k, list);
      }
      const out: Record<string, WeekHoursFact> = {};
      for (const id of ids) {
        const byDay: Record<string, number> = {};
        let minutes = 0;
        for (const d of days) {
          const list = groups.get(`${id}|${d}`);
          const m = list ? Math.round(shiftDayStats(list).totalMinutes) : 0;
          byDay[d] = m;
          minutes += m;
        }
        out[id] = { minutes, hours: Math.round(minutes / 6) / 10, days: byDay };
      }
      return out;
    });
  }

  /** Для серии: рабочие дни по текущему графику и дни отсутствия в окне —
   *  тем же правилом, что KPI (KpiService.offDaysBulk). */
  async workCalendar(userIds: string[], fromIso: string, toIso: string): Promise<Record<string, WorkCalendarFact>> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(fromIso) || !isDay(toIso) || fromIso > toIso) return {};
    return this.safe('workCalendar', {} as Record<string, WorkCalendarFact>, async () => {
      const [scheds, off] = await Promise.all([
        this.shifts ? this.shifts.schedules() : Promise.resolve(null as any),
        this.kpiService ? this.kpiService.offDaysBulk(ids, fromIso, toIso) : Promise.resolve(new Map<string, Set<string>>()),
      ]);
      const schedOf = new Map<string, any>((scheds?.items || []).map((i: any) => [String(i.id), i]));
      const out: Record<string, WorkCalendarFact> = {};
      for (const id of ids) {
        const sc = schedOf.get(id) || scheds?.company || null;
        out[id] = {
          workdays: parseWorkdays(sc?.workdays),
          floating: !!sc?.floating,
          offDays: [...(off.get(id) || [])].sort(),
        };
      }
      return out;
    });
  }

  // ── KPI, зарплата, коммуналка ──────────────────────────────────────────

  /** KPI месяца: KpiService (у основателя и админа KPI нет → pct null). */
  async kpi(userIds: string[], ym: string): Promise<Record<string, KpiFact>> {
    const ids = uniq(userIds);
    if (!ids.length || !this.kpiService) return {};
    return this.safe('kpi', {} as Record<string, KpiFact>, async () => {
      const month = isYm(ym) ? ym : ymOf(todayDushanbe());
      const from = monthStart(month);
      const to = monthEnd(month);
      const list: any[] = ids.length <= 2
        ? await Promise.all(ids.map(id => this.kpiService.getUserKpi(id, from, to)))
        : await this.kpiService.getAllKpi(from, to);
      const byId = new Map(list.filter(Boolean).map(k => [String(k.userId), k]));
      const out: Record<string, KpiFact> = {};
      for (const id of ids) {
        const k = byId.get(id);
        const noData = !k || !!k.noData;
        out[id] = {
          pct: noData ? null : num(k.overallPercent),
          noData,
          items: (k?.items || []).map((i: any) => ({
            key: String(i.key), label: String(i.label ?? i.key), target: num(i.target),
            value: num(i.value), percent: num(i.percent), done: !!i.done,
          })),
        };
      }
      return out;
    });
  }

  /** Свет: право ai.chat (hasGrant: запрет > роль > доп. права) и запрос
   *  к ИИ за 7 дней (ai_usage). Нет таблицы — lastUsedAt null. */
  async aiLight(userIds: string[]): Promise<Record<string, AiLightFact>> {
    const ids = uniq(userIds);
    if (!ids.length) return {};
    return this.safe('aiLight', {} as Record<string, AiLightFact>, async () => {
      const [users, usage] = await Promise.all([
        this.ds.query(
          `SELECT id::text AS id, role::text AS role, "secondaryRole"::text AS "secondaryRole",
                  "extraPermissions", "deniedPermissions"
             FROM users WHERE id::text = ANY($1::text[])`,
          [ids],
        ) as Promise<any[]>,
        this.safe('aiLight usage', [] as any[], () => this.ds.query(
          `SELECT "userId"::text AS uid, MAX("createdAt") AS last
             FROM ai_usage WHERE "userId"::text = ANY($1::text[]) GROUP BY 1`,
          [ids],
        )),
      ]);
      const userOf = new Map(users.map(u => [u.id, u]));
      const lastOf = new Map(usage.map((u: any) => [String(u.uid), iso(u.last)]));
      const weekAgo = Date.now() - 7 * 86_400_000;
      const out: Record<string, AiLightFact> = {};
      for (const id of ids) {
        const u = userOf.get(id);
        const last = lastOf.get(id) ?? null;
        out[id] = {
          allowed: !!u && hasGrant({
            role: u.role, secondaryRole: u.secondaryRole,
            extraPermissions: Array.isArray(u.extraPermissions) ? u.extraPermissions : null,
            deniedPermissions: Array.isArray(u.deniedPermissions) ? u.deniedPermissions : null,
          }, 'ai.chat'),
          lastUsedAt: last,
          usedLast7: !!last && new Date(last).getTime() >= weekAgo,
        };
      }
      return out;
    });
  }

  /** Вода: привязан ли Telegram (employees.telegramChatId по employees.userId). */
  async telegramLinked(userIds: string[]): Promise<Record<string, boolean>> {
    const ids = uniq(userIds);
    if (!ids.length) return {};
    return this.safe('telegramLinked', {} as Record<string, boolean>, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT "userId"::text AS uid,
                bool_or(NULLIF(TRIM("telegramChatId"), '') IS NOT NULL) AS linked
           FROM employees WHERE "userId"::text = ANY($1::text[]) GROUP BY 1`,
        [ids],
      );
      const linked = new Map(rows.map(r => [String(r.uid), !!r.linked]));
      return Object.fromEntries(ids.map(id => [id, linked.get(id) ?? false]));
    });
  }

  // ── Бизнесы ────────────────────────────────────────────────────────────

  /**
   * Факты зданий с source ≠ manual за месяц:
   *  - won_deals / new_leads — функциями «Компаса» (goal-sources);
   *  - paid_clients (v3) — сколько клиентов оплатили за месяц, штуки (без сумм);
   *  - content_published — опубликованные рилсы и посты SMM-проектов с днём
   *    в месяце (те же типы и правило TikTok, что в «Контроле»);
   *  - tasks_done — сумма units закрытых в месяце задач из game_task_links
   *    этого здания (формула макета: работа задачи добавляет её units);
   *  - casting_base — сколько анкет в базе кастинга сейчас (не за месяц), без
   *    архивных; только число, без персональных данных (05.12.2026, Namo «База лиц»).
   */
  async buildingFacts(world: GameWorldConfig, ym: string): Promise<BuildingFacts> {
    const out: BuildingFacts = {};
    const towns = Array.isArray(world?.towns) ? world.towns : [];
    if (!towns.length) return out;
    return this.safe('buildingFacts', out, async () => {
      const month = isYm(ym) ? ym : ymOf(todayDushanbe());
      const win = { from: monthStart(month), to: monthEnd(month) };
      const memo = new Map<string, Promise<number | null>>();
      const once = (key: string, fn: () => Promise<number | null>) => {
        if (!memo.has(key)) memo.set(key, this.safe(`buildingFacts ${key}`, null as number | null, fn));
        return memo.get(key)!;
      };
      const leadDir = (d: unknown) => (d === 'smm' || d === 'development' ? d : null);
      const finDir = (d: unknown) => (d === 'smm' || d === 'development' || d === 'design' || d === 'maintenance' ? d : null);
      let links: Promise<Map<string, number> | null> | null = null;
      const linkUnits = () => (links ||= this.safe('buildingFacts tasks_done', null as Map<string, number> | null, async () => {
        const rows: any[] = await this.ds.query(
          `SELECT l."townId" AS town, l."buildingId" AS building, COALESCE(SUM(l.units), 0)::float AS units
             FROM game_task_links l
             JOIN tasks t ON t.id = l."taskId"
            WHERE t.status::text = 'done'
              AND ${DAY('COALESCE(t."completedAt", t."reviewedAt", t."updatedAt")')} BETWEEN $1::date AND $2::date
            GROUP BY 1, 2`,
          [win.from, win.to],
        );
        return new Map(rows.map(r => [`${r.town}|${r.building}`, num(r.units)]));
      }));

      for (const town of towns) {
        if (!town?.id) continue;
        const facts: Record<string, number | null> = {};
        for (const b of Array.isArray(town.buildings) ? town.buildings : []) {
          const type = b?.source?.type;
          if (!b?.id || !type || type === 'manual') continue;
          const dir = b.source.direction;
          if (type === 'won_deals') {
            facts[b.id] = await once(`won_deals:${leadDir(dir) || ''}`, async () =>
              (await wonDeals(this.ds, win, { direction: leadDir(dir) })).value);
          } else if (type === 'new_leads') {
            facts[b.id] = await once(`new_leads:${leadDir(dir) || ''}`, async () =>
              (await newLeads(this.ds, win, { direction: leadDir(dir) })).value);
          } else if (type === 'paid_clients') {
            // v3: сколько клиентов оплатили (штуки) — суммы не читаются.
            facts[b.id] = await once(`paid_clients:${finDir(dir) || ''}`, () => this.paidClients(win.from, win.to, finDir(dir)));
          } else if (type === 'revenue') {
            // v3: денег в игре нет — старое денежное здание цифры не получает.
            facts[b.id] = null;
          } else if (type === 'content_published') {
            facts[b.id] = await once('content_published', () => this.contentPublished(win.from, win.to));
          } else if (type === 'tasks_done') {
            const map = await linkUnits();
            facts[b.id] = map ? (map.get(`${town.id}|${b.id}`) ?? 0) : null;
          } else if (type === 'casting_base') {
            facts[b.id] = await once('casting_base', () => this.castingBase());
          }
        }
        out[town.id] = facts;
      }
      return out;
    });
  }

  /**
   * v3: «Оплатили» — сколько разных клиентов (финансовых проектов) провели доход за период
   * по направлению (как источник revenue «Компаса», но COUNT DISTINCT, без SUM(amount)).
   */
  private async paidClients(from: string, to: string, direction: string | null): Promise<number> {
    const r: any[] = await this.ds.query(
      `SELECT COUNT(DISTINCT t."projectId")::int AS n
         FROM finance_transactions t
         LEFT JOIN finance_projects fp ON fp.id = t."projectId"
         LEFT JOIN finance_categories fc ON fc.id = t."categoryId"
        WHERE t.type = 'income'
          AND (t.status IS NULL OR t.status = 'completed')
          AND t."projectId" IS NOT NULL
          AND t.date BETWEEN $1::date AND $2::date
          AND ($3::text IS NULL OR COALESCE(fp.direction,
                CASE WHEN fc.key IN ('smm', 'smm1', 'smm2') THEN 'smm'
                     WHEN fc.key IN ('development', 'design', 'maintenance') THEN fc.key END) = $3::text)`,
      [from, to, direction || null],
    );
    return num(r[0]?.n);
  }

  // ── v3: активность, ремесло, шаг дня ─────────────────────────────────

  /**
   * Что делает каждый прямо сейчас — четыре массовых чтения на всех: идущий таймер
   * (time_logs.isRunning), встреча, время которой идёт (−60…+10 мин от начала), съёмка
   * сегодня (карточка shoot, не снята), самая свежая задача «в работе». Нет — ключа нет.
   */
  async activityFacts(userIds: string[]): Promise<Record<string, ActivityFact>> {
    const ids = uniq(userIds);
    if (!ids.length) return {};
    return this.safe('activityFacts', {} as Record<string, ActivityFact>, async () => {
      const today = todayDushanbe();
      const taskCols = (t: string) => `${t}.id::text AS "taskId", ${t}.title, ${t}."projectId"::text AS "projectId",
        pr.name AS "projectName", pr."projectType" AS "projectType", l."townId" AS "linkTown",
        (SELECT CASE WHEN ci."shootForItemId" IS NULL THEN 'post' ELSE ci."prepStage" END
           FROM content_plan_items ci WHERE ci."taskId" = ${t}.id LIMIT 1) AS "prepStage"`;
      const joins = (t: string) => `LEFT JOIN projects pr ON pr.id = ${t}."projectId" LEFT JOIN game_task_links l ON l."taskId" = ${t}.id`;
      const mine = (t: string) => `(${t}."assigneeId"::text = u.uid OR EXISTS (SELECT 1 FROM task_assignees ta
        WHERE ta."taskId" = ${t}.id AND ta."userId"::text = u.uid AND NOT ta."isDone"))`;
      const [timers, meetings, shoots, tasks] = await Promise.all([
        this.ds.query(
          `SELECT DISTINCT ON (tl."employeeId") tl."employeeId"::text AS uid, ${taskCols('t')},
                  (tl."timerStartedAt" AT TIME ZONE 'UTC') AS since
             FROM time_logs tl
             JOIN tasks t ON t.id = tl."taskId"
             ${joins('t')}
            WHERE tl."isRunning" = true AND tl."employeeId"::text = ANY($1::text[])
            ORDER BY tl."employeeId", tl."timerStartedAt" DESC NULLS LAST`, [ids]),
        this.ds.query(
          `SELECT DISTINCT ON (u.uid) u.uid, ${taskCols('t')}, (t.deadline AT TIME ZONE 'UTC') AS since
             FROM unnest($1::text[]) AS u(uid)
             JOIN tasks t ON t.kind = 'meeting' AND t.status::text <> 'cancelled'
                  AND t.deadline BETWEEN ${NOW_UTC} - interval '60 minutes' AND ${NOW_UTC} + interval '10 minutes'
                  AND ${mine('t')}
             ${joins('t')}
            ORDER BY u.uid, t.deadline DESC`, [ids]),
        this.ds.query(
          `SELECT DISTINCT ON (ci."assigneeId") ci."assigneeId"::text AS uid, ci."taskId"::text AS "taskId",
                  COALESCE(ci.topic::text, '') AS title, ci."projectId"::text AS "projectId", pr.name AS "projectName",
                  pr."projectType" AS "projectType", NULL::text AS "linkTown", 'shoot' AS "prepStage",
                  (COALESCE(ci."preparationDeadline", ci."publishDate") AT TIME ZONE 'UTC') AS since
             FROM content_plan_items ci
             LEFT JOIN projects pr ON pr.id = ci."projectId"
            WHERE ci."prepStage" = 'shoot' AND ci."assigneeId"::text = ANY($1::text[])
              AND ci.status::text IN ('planned', 'preparing', 'in_production')
              AND ${DAY('COALESCE(ci."preparationDeadline", ci."publishDate")')} = $2::date
            ORDER BY ci."assigneeId", COALESCE(ci."preparationDeadline", ci."publishDate")`, [ids, today]),
        this.ds.query(
          `SELECT DISTINCT ON (u.uid) u.uid, ${taskCols('t')}, (t."updatedAt" AT TIME ZONE 'UTC') AS since
             FROM unnest($1::text[]) AS u(uid)
             JOIN tasks t ON t.status::text = 'in_progress' AND COALESCE(t.kind, 'task') <> 'meeting'
                  AND COALESCE(t.scope::text, '') <> 'personal' AND ${mine('t')}
             ${joins('t')}
            ORDER BY u.uid, t."updatedAt" DESC, t.deadline ASC NULLS LAST`, [ids]),
      ]);
      const out: Record<string, ActivityFact> = {};
      const put = (rows: any[], source: ActivityFact['source']) => {
        for (const r of rows || []) {
          const uid = String(r.uid || '');
          if (!uid || out[uid]) continue;
          const prep = ['shoot', 'edit', 'design', 'post'].includes(r.prepStage) ? r.prepStage : null;
          out[uid] = {
            source, taskId: r.taskId ?? null, title: String(r.title ?? '').slice(0, 200), projectId: r.projectId ?? null,
            projectName: r.projectName ?? null, projectType: r.projectType ?? null, linkTown: r.linkTown ?? null,
            prepStage: prep, since: iso(r.since),
          };
        }
      };
      put(timers as any[], 'timer');
      put(meetings as any[], 'meeting');
      put(shoots as any[], 'shoot');
      put(tasks as any[], 'task');
      return out;
    });
  }

  /** Карточки подготовки человека в работе (монтаж и дизайн или съёмка), старые первыми, до 30. */
  async craftItems(userId: string, stages: ('shoot' | 'edit' | 'design')[]): Promise<CraftItemFact[] | null> {
    if (!userId || !stages.length) return [];
    return this.safe('craftItems', null as CraftItemFact[] | null, async () => {
      const today = todayDushanbe();
      const rows: any[] = await this.ds.query(
        `SELECT ci.id::text AS id, COALESCE(ci.topic::text, '') AS title, ci."projectId"::text AS "projectId",
                COALESCE(pr.name, '') AS "projectName", pr."projectType" AS "projectType", ci."prepStage" AS stage,
                ci.status::text AS status,
                (COALESCE(ci."preparationDeadline", ci."publishDate") AT TIME ZONE 'UTC') AS "deadlineAt",
                to_char(${DAY('COALESCE(ci."preparationDeadline", ci."publishDate")')}, 'YYYY-MM-DD') AS "deadlineDay",
                ${CONTENT_WEIGHT_SQL('ci')} AS weight,
                (COALESCE(ci."approvalStatus"::text, '') = 'changes_requested'
                  OR EXISTS (SELECT 1 FROM tasks tr WHERE tr.id = ci."taskId" AND COALESCE(tr."reworkCount", 0) > 0)) AS rework,
                (${CARD_MOVED_SQL('ci', '$3')}) AS "movedToday"
           FROM content_plan_items ci
           LEFT JOIN projects pr ON pr.id = ci."projectId"
          WHERE ci."assigneeId"::text = $1 AND ci."prepStage" = ANY($2::text[])
            AND ci.status::text IN ('planned', 'preparing', 'in_production', 'on_review', 'on_approval')
          ORDER BY COALESCE(ci."preparationDeadline", ci."publishDate") ASC NULLS LAST, ci."createdAt" ASC
          LIMIT 30`,
        [userId, stages, today],
      );
      return rows.map(r => ({
        id: r.id, title: r.title, projectId: r.projectId, projectName: r.projectName, projectType: r.projectType ?? null,
        stage: r.stage, status: r.status, deadlineAt: iso(r.deadlineAt), deadlineDay: r.deadlineDay ?? null,
        weight: Math.min(3, Math.max(1, Math.round(num(r.weight)) || 1)), rework: !!r.rework, movedToday: !!r.movedToday,
      }));
    });
  }

  /**
   * Шаг дня: за сегодня по своим задачам набрано от 15 минут (или таймер идёт от 15 минут),
   * своя карточка сменила статус (журнал статусов или опубликована сегодня), лид поднялся.
   * v3 (ревью): пустой таймер и любая правка карточки (комментарий, ссылка) — не шаг.
   */
  async stepSignals(userId: string, today: string): Promise<StepSignals> {
    const none: StepSignals = { timeLog: false, card: false, lead: false, ids: [] };
    if (!userId || !isDay(today)) return none;
    return this.safe('stepSignals', none, async () => {
      const [logs0, cards, leads] = await Promise.all([
        this.ds.query(
          `SELECT tl."taskId"::text AS id,
                  SUM(CASE WHEN tl.date = $2::date THEN COALESCE(tl."timeSpent", 0) ELSE 0 END)::float AS h,
                  bool_or(tl."isRunning" = true AND tl."timerStartedAt" IS NOT NULL
                          AND tl."timerStartedAt" <= ${NOW_UTC} - interval '${STEP_MIN_MINUTES} minutes') AS run
             FROM time_logs tl
            WHERE tl."employeeId"::text = $1 AND (tl."isRunning" = true OR tl.date = $2::date)
            GROUP BY tl."taskId" LIMIT 100`, [userId, today]),
        this.ds.query(
          `SELECT ci.id::text AS id FROM content_plan_items ci
            WHERE ci."assigneeId"::text = $1 AND ci."prepStage" IS NOT NULL
              AND ${DAY('ci."updatedAt"')} = $2::date
              AND ${CARD_MOVED_SQL('ci', '$2')} LIMIT 100`, [userId, today]),
        this.ds.query(
          `SELECT DISTINCT e.lead_id::text AS id FROM lead_events e
            WHERE e.user_id::text = $1 AND e.kind = 'stage'
              AND (e.created_at AT TIME ZONE '${TZ}')::date = $2::date
              -- Клиенты Samad в «Игру» не идут (19.12.2026); удалённые лиды — как раньше.
              AND NOT EXISTS (SELECT 1 FROM client_leads cs WHERE cs.id = e.lead_id AND cs.base <> 'webrand')
              AND COALESCE(array_position(ARRAY['new','waiting','meeting','proposal','contract','won'], e.data->>'to'), 0)
                > COALESCE(array_position(ARRAY['new','waiting','meeting','proposal','contract','won'], e.data->>'from'), 0)
            LIMIT 100`, [userId, today]).catch(() => []),
      ]);
      const rows = logs0 as any[];
      const timeLog = rows.some(r => !!r.run) || rows.reduce((a, r) => a + num(r.h), 0) * 60 >= STEP_MIN_MINUTES;
      const logs = timeLog ? rows.filter(r => !!r.run || num(r.h) > 0) : [];
      const ids = [...logs, ...(cards as any[]), ...(leads as any[])].map(r => String(r.id));
      return { timeLog, card: (cards as any[]).length > 0, lead: (leads as any[]).length > 0, ids };
    });
  }

  /**
   * Шаги лидов вверх по воронке с fromIso: первый раз на пару «лид — этап» среди ВСЕХ событий
   * (самое раннее, до фильтра по людям и дате — в «Моём городе» и «Команде» опыт один и тот же;
   * пара, впервые достигнутая до сезона, после отката не считается снова), по автору события.
   * v3 (ревью): удалённые лиды не считаются; опыт — не больше LEAD_STEPS_DAY_CAP шагов в день;
   * выигрыш (wonOk) — только если лид и сейчас «won», по нему создан проект CRM и выигран не в
   * день создания лида.
   */
  async leadSteps(userIds: string[], fromIso: string): Promise<LeadStepFact[]> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(fromIso)) return [];
    return this.safe('leadSteps', [] as LeadStepFact[], async () => {
      const funnel = `ARRAY['new','waiting','meeting','proposal','contract','won']`;
      const rows: any[] = await this.ds.query(
        `WITH firsts AS (
           SELECT DISTINCT ON (e.lead_id, e.data->>'to') e.user_id::text AS uid, e.lead_id, e.data->>'to' AS "to", e.created_at
             FROM lead_events e
            WHERE e.kind = 'stage'
              AND COALESCE(array_position(${funnel}, e.data->>'to'), 0) > COALESCE(array_position(${funnel}, e.data->>'from'), 0)
            ORDER BY e.lead_id, e.data->>'to', e.created_at ASC
         ),
         mine AS (
           SELECT f.uid, f.lead_id, f."to", (f.created_at AT TIME ZONE '${TZ}')::date AS d, f.created_at,
                  (f."to" = 'won' AND l.status::text = 'won' AND l."projectId" IS NOT NULL
                    AND EXISTS (SELECT 1 FROM projects p WHERE p.id = l."projectId")
                    AND (l."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}')::date < (f.created_at AT TIME ZONE '${TZ}')::date) AS won_ok
             FROM firsts f
             JOIN client_leads l ON l.id = f.lead_id
            WHERE f.uid = ANY($1::text[]) AND (f.created_at AT TIME ZONE '${TZ}')::date >= $2::date
              AND l.base = 'webrand'
         )
         SELECT uid, lead_id::text AS lead, "to", to_char(d, 'YYYY-MM-DD') AS day, won_ok
           FROM (SELECT m.*, ROW_NUMBER() OVER (PARTITION BY uid, d ORDER BY created_at) AS n FROM mine m) x
          WHERE n <= ${LEAD_STEPS_DAY_CAP}
          LIMIT ${MAX_ROWS}`,
        [ids, fromIso],
      );
      return rows.map(r => ({ userId: r.uid, leadId: r.lead, to: String(r.to || ''), day: r.day, wonOk: !!r.won_ok }));
    });
  }

  /**
   * v3, съёмка: выезды (исполнитель + проект + день срока подготовки) с дня fromIso до вчера, где
   * ВСЕ карточки съёмки сняты (опубликованы) не позже дня выезда — бонус выезда.
   */
  async shootDays(userIds: string[], fromIso: string): Promise<ShootDayFact[]> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(fromIso)) return [];
    return this.safe('shootDays', [] as ShootDayFact[], async () => {
      const d = DAY('COALESCE(ci."preparationDeadline", ci."publishDate")');
      const rows: any[] = await this.ds.query(
        `SELECT ci."assigneeId"::text AS uid, ci."projectId"::text AS pid, to_char(${d}, 'YYYY-MM-DD') AS day
           FROM content_plan_items ci
          WHERE ci."prepStage" = 'shoot' AND ci."assigneeId"::text = ANY($1::text[])
            AND ci.status::text <> 'cancelled' AND COALESCE(ci."preparationDeadline", ci."publishDate") IS NOT NULL
            AND ${d} >= $2::date AND ${d} < $3::date
          GROUP BY 1, 2, 3
         HAVING bool_and(ci.status::text = 'published'
                  AND ${DAY('COALESCE(ci."publishedAt" AT TIME ZONE \'UTC\', ci."updatedAt")')} <= ${d})
          LIMIT ${MAX_ROWS}`,
        [ids, fromIso, todayDushanbe()],
      );
      return rows.map(r => ({ userId: r.uid, projectId: r.pid, day: r.day }));
    });
  }

  /** v3, разработка: этап (devStage) проектов разработки и кто работал по ним за 14 дней. */
  async devStages(): Promise<DevStageFact[] | null> {
    return this.safe('devStages', null as DevStageFact[] | null, async () => {
      const since = `${NOW_UTC} - interval '14 days'`;
      const rows: any[] = await this.ds.query(
        `SELECT p.id::text AS id, COALESCE(p.name, '') AS name, p."devStage"::int AS stage,
                ARRAY(SELECT DISTINCT x.uid FROM (
                  SELECT t."assigneeId"::text AS uid FROM tasks t
                   WHERE t."projectId" = p.id AND t."assigneeId" IS NOT NULL AND t.status::text <> 'cancelled'
                     AND COALESCE(t.kind, 'task') <> 'meeting' AND COALESCE(t."completedAt", t."updatedAt") >= ${since}
                  UNION
                  SELECT ta."userId"::text FROM task_assignees ta JOIN tasks t2 ON t2.id = ta."taskId"
                   WHERE t2."projectId" = p.id AND t2.status::text <> 'cancelled'
                     AND COALESCE(t2."completedAt", t2."updatedAt") >= ${since}
                ) x WHERE x.uid IS NOT NULL) AS people
           FROM projects p
          WHERE p."projectType" = ANY($1::text[]) AND p."isArchived" = false AND p."devStage" IS NOT NULL
          LIMIT 2000`,
        [DEV_PROJECT_TYPES],
      );
      return rows.map(r => ({
        projectId: r.id, name: r.name, stage: Math.round(num(r.stage)),
        people: (Array.isArray(r.people) ? r.people : []).map(String).filter(Boolean),
      }));
    });
  }

  /** Анкет в базе кастинга (casting_talents) без архива: удаление анкеты в CRM = архив. */
  private async castingBase(): Promise<number> {
    const r: any[] = await this.ds.query(`SELECT COUNT(*)::int AS n FROM casting_talents WHERE "isArchived" = false`);
    return num(r[0]?.n);
  }

  /** Опубликованные рилсы и посты всех SMM-проектов с днём в [from, to]. */
  private async contentPublished(from: string, to: string): Promise<number> {
    const projects: any[] = await this.ds.query(
      `SELECT id::text AS id, "smmData" FROM projects WHERE "projectType" = 'SMM'`,
    );
    const tiktokOff = JSON.stringify(projects.flatMap(p =>
      tiktokOffRanges(p.smmData).map(r => ({ pid: p.id, f: r.from, t: r.to }))));
    const r: any[] = await this.ds.query(
      `SELECT COUNT(*)::int AS n
         FROM content_plan_items ci
         JOIN projects p ON p.id = ci."projectId" AND p."projectType" = 'SMM'
        WHERE ci."shootForItemId" IS NULL
          AND ci.status::text = 'published'
          AND ci."contentType"::text IN ${SMM_PLAN_TYPES}
          AND ci."publishDate"::date BETWEEN $1::date AND $2::date
          ${tiktokOkSql('$3')}`,
      [from, to, tiktokOff],
    );
    return num(r[0]?.n);
  }

  // ── Основатель и люди ──────────────────────────────────────────────────

  /** Неделя CEO — CeoService.week (формулы индексов не дублируем). Только
   *  основатель и не через «Войти как»: иначе null. */
  async ceoWeek(founderUser: CeoUser): Promise<CeoWeekView | null> {
    if (!this.ceo || !founderUser?.id || founderUser.impersonatorId || !isCeo(founderUser)) return null;
    return this.safe('ceoWeek', null, () => this.ceo.week(founderUser));
  }

  /** Отправленные недели CEO с понедельника недели fromIso — для опыта
   *  основателя (§4). Цифры — те, что кабинет сам записал при отправке
   *  (ceo_weeks); приоритет выполнен — отметка done, как в CeoService.trend.
   *  Текущую неотправленную неделю берите из ceoWeek(). Только для основателя:
   *  проверку isCeo / «Войти как» делает вызывающий слой. */
  async ceoWeeks(founderId: string, fromIso: string): Promise<CeoWeekFact[] | null> {
    if (!founderId) return [];
    const from = mondayOf(isDay(fromIso) ? fromIso : GAME_DEFAULT_START);
    return this.safe('ceoWeeks', null, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT w."weekStart"::text AS ws, w."strategyHours", w."workHours", w."oneOnOneHeld",
                w."oneOnOnePlanned", w.delegated, w.fires, w."leaderIndex", w."growthIndex",
                (SELECT count(*) FROM ceo_week_priorities p WHERE p."weekId" = w.id)::int AS "pTotal",
                (SELECT count(*) FROM ceo_week_priorities p WHERE p."weekId" = w.id AND p.done)::int AS "pDone"
           FROM ceo_weeks w
          WHERE w."userId"::text = $1 AND w.status = 'submitted' AND w."weekStart" >= $2::date
          ORDER BY w."weekStart"`,
        [founderId, from],
      );
      const numOrNull = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
      return rows.map(r => ({
        weekStart: String(r.ws).slice(0, 10),
        submitted: true,
        prioritiesDone: num(r.pDone),
        prioritiesTotal: num(r.pTotal),
        oneOnOneHeld: numOrNull(r.oneOnOneHeld),
        oneOnOnePlanned: numOrNull(r.oneOnOnePlanned),
        delegated: numOrNull(r.delegated),
        fires: numOrNull(r.fires),
        strategyHours: numOrNull(r.strategyHours),
        workHours: numOrNull(r.workHours),
        leaderIndex: numOrNull(r.leaderIndex),
        growthIndex: numOrNull(r.growthIndex),
      }));
    });
  }

  /** Активные сотрудники (не заблокированные). Основатель — isFounder
   *  (основная роль founder, как isCeo). */
  async activeUsers(): Promise<ActiveUserFact[] | null> {
    return this.safe('activeUsers', null, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT id::text AS id, name, role::text AS role, "secondaryRole"::text AS "secondaryRole", avatar
           FROM users
          WHERE "isActive" = true AND COALESCE("isBlocked", false) = false
            -- служебная учётка «Администратор» — не сотрудник, в городе ей не место (04.12.2026)
            AND NOT (role::text = 'admin' AND name ~* '^\s*(администратор|admin)\s*$')
          ORDER BY name`,
      );
      return rows.map(r => ({
        id: r.id, name: r.name ?? '', role: r.role ?? '', secondaryRole: r.secondaryRole ?? null,
        isFounder: r.role === 'founder', gender: null, avatar: r.avatar ?? null,
      }));
    });
  }
}
