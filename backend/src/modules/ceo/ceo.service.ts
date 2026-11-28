import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { cachedResponse } from '../../common/response-cache';
import { CEO_DDL, CEO_NOTIFICATION_TYPES } from '../../database/migrations/1840000000000-CeoCabinet';
import { AppGateway } from '../gateway/app.gateway';
import { addDays, dayOfWeek, monthEnd, monthStart, round1, shiftYm, todayDushanbe, weekStart, ymOf } from '../goals/goals.logic';
import { CeoSetting, CeoWeek, CeoWeekPriority } from './ceo.entity';
import {
  CEO_AUTO_FIELDS, DEFAULT_NORMS, DEFAULT_REMINDERS, GROWTH_META, LEADER_META, MAX_PRIORITIES, MeetingRow, ShiftRow,
  avg, checkinStreak, classifyOneOnOnes, firesCount, growthIndex, indexColor, leaderIndex, mondayOf, monthLabel,
  normalizeNorms, normalizeReminders, normsEqual, validateNorms, validateReminders, weekBounds, weekEndOf,
  weekLabel, weekShiftHours, weekWarnings,
} from './ceo.logic';
import type {
  CeoAutoField, CeoAutoValue, CeoIndexColor, CeoNorms, CeoOptionsView, CeoPriorityView, CeoReminders,
  CeoSettingsView, CeoSourceItem, CeoTrendPoint, CeoTrendRange, CeoTrendView, CeoTrendWeekRow, CeoWeekStatus,
  CeoWeekValues, CeoWeekView, CeoWidgetView,
} from './ceo.types';
import type { CeoUser } from './ceo-access';
import type {
  CeoCheckinDto, CeoPlanDto, CeoPriorityPatchDto, CeoSettingsDto, CeoWeekRefDto,
} from './dto/ceo.dto';

/** Авто-цифры держим минуту (§6); свои записи и любые события изменения кэш сбрасывают. */
const AUTO_TTL = 60_000;
/** Поколение кэша модуля: растёт при каждой своей записи. */
let ceoGen = 0;

const has = (body: any, key: string) => !!body && Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
const cleanText = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, 2000) : null;
};
const numOrNull = (v: unknown): number | null =>
  v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
};
/** Дата из базы: строка YYYY-MM-DD или Date (локальная полночь драйвера). */
function isoDay(v: unknown): string {
  if (v instanceof Date) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v ?? '').slice(0, 10);
}

/** Что CRM посчитала за неделю — до ручных правок и «не пожар». */
interface RawAuto {
  workHours: number | null;
  shiftDays: CeoSourceItem[];
  meetings: CeoSourceItem[];
  delegated: CeoSourceItem[];
  fires: CeoSourceItem[];
}

/** Снимок авто-значений при отправке: число и из чего посчитано. */
type AutoSnapshot = Partial<Record<CeoAutoField, { auto: number | null; items: CeoSourceItem[] }>>;

interface StoredAuto {
  firesExcluded?: string[];
  firesAdded?: number;
  snapshot?: AutoSnapshot;
}

interface PrioRow {
  id: string;
  weekId: string;
  position: number;
  title: string;
  keyResultId: string | null;
  taskId: string | null;
  done: boolean;
  doneAt: Date | string | null;
  carryCount: number;
  taskTitle: string | null;
  taskStatus: string | null;
  taskDeadline: Date | string | null;
  taskCompletedAt: Date | string | null;
  taskAssignee: string | null;
  krTitle: string | null;
  krYm: string | null;
}

const EMPTY_VALUES: CeoWeekValues = {
  strategyHours: null, workHours: null, oneOnOneHeld: null, oneOnOnePlanned: null, delegated: null, fires: null,
  learningHours: null, mentorMeetings: null, energy: null, sleepHours: null,
  win: null, lesson: null, stopDoing: null, nextFocus: null,
};

/**
 * «Кабинет CEO», этап 1 (28.11.2026, docs/CEO_SPEC.md): неделя (план и
 * чек-ин), динамика, настройки и виджет панели. Только основатель и только
 * свои данные — каждый запрос фильтруется по user.id (доступ — ceo-access.ts).
 * Формы ответов — ceo.types.ts (= frontend/src/types/ceo.ts), правила —
 * ceo.logic.ts.
 *
 * Личные поля (энергия, сон, выводы) никуда, кроме ответов владельцу, не
 * уходят: в журнал действий модуль не пишет, таблицы закрыты для запросов
 * ИИ-помощника (BLOCKED_TABLES в db.tools.ts).
 */
@Injectable()
export class CeoService implements OnModuleInit {
  private readonly logger = new Logger(CeoService.name);

  constructor(
    @InjectRepository(CeoSetting) private settingRepo: Repository<CeoSetting>,
    @InjectRepository(CeoWeek) private weekRepo: Repository<CeoWeek>,
    @InjectRepository(CeoWeekPriority) private prioRepo: Repository<CeoWeekPriority>,
    private ds: DataSource,
    private gateway: AppGateway,
  ) {}

  /** Схема — как миграция 1840: на проде synchronize выключен, и если
   *  миграция отстала, страница не должна падать. Всё идемпотентно. */
  async onModuleInit() {
    for (const sql of CEO_DDL) {
      await this.ds.query(sql).catch((e: any) => this.logger.warn(`ceo DDL failed: ${String(e?.message || e).slice(0, 200)}`));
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
        for (const v of CEO_NOTIFICATION_TYPES) {
          await this.ds.query(`ALTER TYPE "${type}" ADD VALUE IF NOT EXISTS '${v}'`);
        }
      }
    } catch (e: any) {
      this.logger.warn(`notification types for ceo failed: ${String(e?.message || e).slice(0, 200)}`);
    }
  }

  // ─── Настройки ──────────────────────────────────────────────────────────

  private async loadSettings(userId: string): Promise<{ norms: CeoNorms; reminders: CeoReminders }> {
    const row = await this.settingRepo.findOne({ where: { userId } });
    return { norms: normalizeNorms(row?.norms), reminders: normalizeReminders(row?.reminders) };
  }

  /** Напоминания основателя — для планировщика. */
  remindersOf(userId: string): Promise<CeoReminders> {
    return this.loadSettings(userId).then(s => s.reminders);
  }

  async settings(user: CeoUser): Promise<CeoSettingsView> {
    const { norms, reminders } = await this.loadSettings(user.id!);
    return {
      norms,
      defaultNorms: normalizeNorms(DEFAULT_NORMS),
      isDefaultNorms: normsEqual(norms, DEFAULT_NORMS),
      reminders,
      defaultReminders: normalizeReminders(DEFAULT_REMINDERS),
      indicators: { leader: LEADER_META, growth: GROWTH_META },
    };
  }

  /** Новые нормы действуют с текущей недели: отправленные недели живут по
   *  своему normsSnapshot и не пересчитываются. */
  async saveSettings(user: CeoUser, dto: CeoSettingsDto): Promise<CeoSettingsView> {
    const userId = user.id!;
    const row = (await this.settingRepo.findOne({ where: { userId } })) || this.settingRepo.create({ userId, norms: {}, reminders: {} });
    if (dto.resetNorms) {
      row.norms = {};
    } else if (dto.norms) {
      const norms = normalizeNorms(dto.norms);
      const err = validateNorms(norms);
      if (err) throw new BadRequestException(err);
      row.norms = normsEqual(norms, DEFAULT_NORMS) ? {} : norms;
    }
    if (dto.reminders) {
      const err = validateReminders(dto.reminders);
      if (err) throw new BadRequestException(err);
      row.reminders = normalizeReminders(dto.reminders);
    }
    await this.settingRepo.save(row);
    this.changed(userId, null);
    return this.settings(user);
  }

  // ─── Неделя ─────────────────────────────────────────────────────────────

  /** Понедельник недели из запроса; пусто — текущая неделя. */
  private weekOf(raw: unknown): string {
    if (raw === undefined || raw === null || raw === '') return weekStart(todayDushanbe());
    const ws = mondayOf(raw);
    if (!ws) throw new BadRequestException('Неделя — дата в виде YYYY-MM-DD');
    return ws;
  }

  private findWeek(userId: string, ws: string): Promise<CeoWeek | null> {
    return this.weekRepo.findOne({ where: { userId, weekStart: ws } });
  }

  /** Запись недели (создаёт пустую); гонка двух вкладок — ON CONFLICT. */
  private async ensureWeek(userId: string, ws: string): Promise<CeoWeek> {
    const found = await this.findWeek(userId, ws);
    if (found) return found;
    await this.ds.query(
      `INSERT INTO ceo_weeks ("userId", "weekStart") VALUES ($1, $2::date) ON CONFLICT ("userId", "weekStart") DO NOTHING`,
      [userId, ws],
    );
    const row = await this.findWeek(userId, ws);
    if (!row) throw new NotFoundException('Неделя не найдена');
    return row;
  }

  private async loadPriorities(weekIds: string[], em?: EntityManager): Promise<Map<string, PrioRow[]>> {
    const out = new Map<string, PrioRow[]>();
    if (!weekIds.length) return out;
    const rows: PrioRow[] = await (em || this.ds).query(
      `SELECT p.id, p."weekId", p.position, p.title, p."keyResultId", p."taskId", p.done, p."doneAt", p."carryCount",
              t.title AS "taskTitle", t.status::text AS "taskStatus", t.deadline AS "taskDeadline",
              t."completedAt" AS "taskCompletedAt", au.name AS "taskAssignee",
              kr.title AS "krTitle", kr.ym AS "krYm"
         FROM ceo_week_priorities p
         LEFT JOIN tasks t ON t.id = p."taskId"
         LEFT JOIN users au ON au.id = t."assigneeId"
         LEFT JOIN goal_key_results kr ON kr.id = p."keyResultId"
        WHERE p."weekId" = ANY($1::uuid[])
        ORDER BY p.position`,
      [weekIds],
    );
    for (const r of rows) out.set(r.weekId, [...(out.get(r.weekId) || []), r]);
    return out;
  }

  /** frozen — неделя отправлена: при отправке закрытые задачей приоритеты
   *  уже записаны в done, а то, что случилось с задачей потом, индексы
   *  отправленной недели менять не должно. */
  private priorityView(r: PrioRow, frozen = false): CeoPriorityView {
    const byTask = !frozen && r.taskStatus === 'done';
    return {
      id: r.id,
      position: Number(r.position),
      title: r.title,
      keyResultId: r.keyResultId,
      keyResult: r.keyResultId && r.krTitle ? { id: r.keyResultId, title: r.krTitle, ym: r.krYm || '' } : null,
      taskId: r.taskId,
      task: r.taskId && r.taskTitle
        ? { id: r.taskId, title: r.taskTitle, status: r.taskStatus || 'new', deadline: iso(r.taskDeadline), assigneeName: r.taskAssignee }
        : null,
      // Связанная задача выполнена — приоритет отмечен сам (§4.2).
      done: !!r.done || byTask,
      doneBy: r.done ? 'manual' : byTask ? 'task' : null,
      doneAt: iso(r.doneAt) || (byTask ? iso(r.taskCompletedAt) : null),
      carryCount: Number(r.carryCount) || 0,
    };
  }

  /** Авто-цифры недели из задач, встреч и смен (§6). Независимые чтения —
   *  разом; кэш 60 с. */
  private rawAuto(userId: string, ws: string): Promise<RawAuto> {
    return cachedResponse(`ceo:auto:${userId}:${ws}:${ceoGen}`, AUTO_TTL, async () => {
      const { from, to } = weekBounds(ws);
      const safe = <T>(p: Promise<T>, what: string, fallback: T): Promise<T> =>
        p.catch((e: any) => {
          this.logger.warn(`ceo auto ${what} failed: ${String(e?.message || e).slice(0, 160)}`);
          return fallback;
        });
      const [shifts, meetings, delegated, fires] = await Promise.all([
        safe(this.ds.query(
          `SELECT "startedAt", "endedAt", "pauseKind", to_char(date, 'YYYY-MM-DD') AS day
             FROM work_shifts
            WHERE "employeeId" = $1 AND date BETWEEN $2::date AND $3::date`,
          [userId, ws, weekEndOf(ws)],
        ) as Promise<ShiftRow[]>, 'shifts', [] as ShiftRow[]),
        safe(this.ds.query(
          `SELECT t.id, t.title, t.deadline, t.status::text AS status, t."createdById", t."assigneeId",
                  COALESCE((SELECT array_agg(DISTINCT ta."userId"::text) FROM task_assignees ta WHERE ta."taskId" = t.id), '{}') AS "assigneeIds"
             FROM tasks t
            WHERE t.kind = 'meeting' AND t.deadline IS NOT NULL
              AND t.deadline >= $2::timestamptz AND t.deadline <= $3::timestamptz
              AND (t."createdById" = $1 OR t."assigneeId" = $1
                   OR EXISTS (SELECT 1 FROM task_assignees x WHERE x."taskId" = t.id AND x."userId" = $1))
            ORDER BY t.deadline
            LIMIT 300`,
          [userId, from, to],
        ) as Promise<MeetingRow[]>, 'meetings', [] as MeetingRow[]),
        // Делегировано: создал основатель за неделю, рабочая задача (не
        // встреча и не личная), исполнитель — другой человек.
        safe(this.ds.query(
          `SELECT t.id, t.title, t."createdAt" AS at, t.status::text AS status, u.name AS person
             FROM tasks t
             LEFT JOIN users u ON u.id = t."assigneeId"
            WHERE t."createdById" = $1
              AND COALESCE(t.kind, 'task') = 'task'
              AND t.scope::text <> 'personal'
              AND t."assigneeId" IS NOT NULL AND t."assigneeId" <> $1
              AND t."createdAt" >= $2::timestamptz AND t."createdAt" <= $3::timestamptz
            ORDER BY t."createdAt"
            LIMIT 500`,
          [userId, from, to],
        ), 'delegated', [] as any[]),
        // Пожары: поставили другие люди за неделю, основатель исполнитель или
        // участник, приоритет «высокий» или «критичный».
        safe(this.ds.query(
          `SELECT t.id, t.title, t."createdAt" AS at, t.status::text AS status, u.name AS person
             FROM tasks t
             LEFT JOIN users u ON u.id = t."createdById"
            WHERE t."createdById" IS NOT NULL AND t."createdById" <> $1
              AND t.priority::text IN ('high', 'critical')
              AND COALESCE(t.kind, 'task') = 'task'
              AND (t."assigneeId" = $1
                   OR EXISTS (SELECT 1 FROM task_assignees x WHERE x."taskId" = t.id AND x."userId" = $1))
              AND t."createdAt" >= $2::timestamptz AND t."createdAt" <= $3::timestamptz
            ORDER BY t."createdAt"
            LIMIT 500`,
          [userId, from, to],
        ), 'fires', [] as any[]),
      ]);

      const oneOnOnes = classifyOneOnOnes(meetings, userId, new Date());
      const otherIds = [...new Set(oneOnOnes.map(m => m.otherId))];
      const names = new Map<string, string>();
      if (otherIds.length) {
        const rows: Array<{ id: string; name: string }> = await safe(
          this.ds.query(`SELECT id, name FROM users WHERE id::text = ANY($1::text[])`, [otherIds]), 'names', [],
        );
        for (const r of rows) names.set(String(r.id), r.name);
      }
      const work = weekShiftHours(shifts);
      const taskItem = (r: any): CeoSourceItem => ({
        id: String(r.id), kind: 'task', title: r.title, at: iso(r.at), person: r.person ?? null, status: r.status ?? null,
      });
      return {
        workHours: work.hours,
        shiftDays: work.days,
        meetings: oneOnOnes.map(m => ({
          id: m.id, kind: 'meeting' as const, title: m.title, at: m.at, person: names.get(m.otherId) ?? null,
          status: m.status, held: m.held,
        })),
        delegated: (delegated || []).map(taskItem),
        fires: (fires || []).map(taskItem),
      };
    });
  }

  /** Авто-значения поля: из живых цифр CRM (черновик) или из снимка (отправлена). */
  private autoFields(raw: RawAuto | null, stored: StoredAuto, submitted: boolean): Record<CeoAutoField, { auto: number | null; items: CeoSourceItem[] }> {
    const excluded = Array.isArray(stored.firesExcluded) ? stored.firesExcluded : [];
    const added = Number(stored.firesAdded) || 0;
    const snap = submitted ? stored.snapshot || {} : null;
    const pick = (f: CeoAutoField, live: () => { auto: number | null; items: CeoSourceItem[] }) =>
      snap ? { auto: snap[f]?.auto ?? null, items: snap[f]?.items || [] } : live();
    const fireItems = snap ? snap.fires?.items || [] : raw?.fires || [];
    const marked = fireItems.map(i => ({ ...i, excluded: excluded.includes(i.id) }));
    return {
      workHours: pick('workHours', () => ({ auto: raw?.workHours ?? null, items: raw?.shiftDays || [] })),
      oneOnOnePlanned: pick('oneOnOnePlanned', () => ({ auto: raw ? raw.meetings.length : null, items: raw?.meetings || [] })),
      oneOnOneHeld: pick('oneOnOneHeld', () => ({
        auto: raw ? raw.meetings.filter(m => m.held).length : null,
        items: (raw?.meetings || []).filter(m => m.held),
      })),
      delegated: pick('delegated', () => ({ auto: raw ? raw.delegated.length : null, items: raw?.delegated || [] })),
      // «Не пожар» и «добавить пожар» работают и после отправки — по снимку списка.
      fires: { auto: snap || raw ? firesCount(fireItems, excluded, added) : null, items: marked },
    };
  }

  /** Собрать ответ недели. raw — живые авто-цифры (для неотправленной). */
  private assemble(
    ws: string, row: CeoWeek | null, prios: PrioRow[], raw: RawAuto | null, currentNorms: CeoNorms, streak: number,
  ): CeoWeekView {
    const today = todayDushanbe();
    const current = weekStart(today);
    const status = (row?.status || 'plan') as CeoWeekStatus;
    const submitted = status === 'submitted';
    const stored: StoredAuto = (row?.autoValues as StoredAuto) || {};
    const manual = new Set((row?.manualFields || []).filter(f => (CEO_AUTO_FIELDS as string[]).includes(f))) as Set<CeoAutoField>;
    const autoRaw = this.autoFields(raw, stored, submitted);
    const auto = {} as Record<CeoAutoField, CeoAutoValue>;
    for (const f of CEO_AUTO_FIELDS) {
      const isManual = manual.has(f);
      const value = isManual ? numOrNull((row as any)?.[f]) : autoRaw[f].auto;
      auto[f] = { value, auto: autoRaw[f].auto, manual: isManual, items: autoRaw[f].items };
    }
    const values: CeoWeekValues = row
      ? {
        strategyHours: numOrNull(row.strategyHours),
        workHours: auto.workHours.value,
        oneOnOneHeld: auto.oneOnOneHeld.value,
        oneOnOnePlanned: auto.oneOnOnePlanned.value,
        delegated: auto.delegated.value,
        fires: auto.fires.value,
        learningHours: numOrNull(row.learningHours),
        mentorMeetings: numOrNull(row.mentorMeetings),
        energy: numOrNull(row.energy),
        sleepHours: numOrNull(row.sleepHours),
        win: row.win, lesson: row.lesson, stopDoing: row.stopDoing, nextFocus: row.nextFocus,
      }
      : {
        ...EMPTY_VALUES,
        workHours: auto.workHours.value, oneOnOneHeld: auto.oneOnOneHeld.value,
        oneOnOnePlanned: auto.oneOnOnePlanned.value, delegated: auto.delegated.value, fires: auto.fires.value,
      };
    const priorities = prios.map(p => this.priorityView(p, submitted));
    const done = priorities.filter(p => p.done).length;
    const norms = submitted && row?.normsSnapshot ? normalizeNorms(row.normsSnapshot) : currentNorms;
    const input = { ...values, prioritiesDone: priorities.length ? done : null };
    return {
      weekStart: ws,
      weekEnd: weekEndOf(ws),
      today,
      isCurrent: ws === current,
      isFuture: ws > current,
      exists: !!row,
      status,
      hasPlan: priorities.length > 0,
      submittedAt: iso(row?.submittedAt),
      streak,
      priorities,
      prioritiesDone: { done, total: priorities.length },
      strategyHoursPlan: numOrNull(row?.strategyHoursPlan),
      values,
      auto,
      manualFields: [...manual],
      firesExcluded: Array.isArray(stored.firesExcluded) ? stored.firesExcluded : [],
      firesAdded: Number(stored.firesAdded) || 0,
      leader: leaderIndex(input, norms),
      growth: growthIndex(input, norms),
      norms,
      warnings: weekWarnings(values),
    };
  }

  private async streakOf(userId: string): Promise<number> {
    const rows: Array<{ ws: string }> = await this.ds.query(
      `SELECT "weekStart"::text AS ws FROM ceo_weeks
        WHERE "userId" = $1 AND status = 'submitted'
        ORDER BY "weekStart" DESC LIMIT 260`,
      [userId],
    );
    return checkinStreak(rows.map(r => isoDay(r.ws)), weekStart(todayDushanbe()));
  }

  private async buildView(userId: string, ws: string, warnings: string[] = []): Promise<CeoWeekView> {
    const [row, settings, streak] = await Promise.all([
      this.findWeek(userId, ws),
      this.loadSettings(userId),
      this.streakOf(userId),
    ]);
    const submitted = row?.status === 'submitted';
    const [prios, raw] = await Promise.all([
      row ? this.loadPriorities([row.id]).then(m => m.get(row.id) || []) : Promise.resolve([] as PrioRow[]),
      submitted ? Promise.resolve(null) : this.rawAuto(userId, ws),
    ]);
    const view = this.assemble(ws, row, prios, raw, settings.norms, streak);
    view.warnings = [...view.warnings, ...warnings];
    return view;
  }

  async week(user: CeoUser, weekStartRaw?: string): Promise<CeoWeekView> {
    return this.buildView(user.id!, this.weekOf(weekStartRaw));
  }

  /** После записи: сбросить кэш, у отправленной недели — переписать
   *  итоговые значения и индексы по её же снимку норм, сообщить вкладкам. */
  private async afterWrite(userId: string, ws: string, warnings: string[] = []): Promise<CeoWeekView> {
    ceoGen++;
    const view = await this.buildView(userId, ws, warnings);
    if (view.status === 'submitted') await this.writeTotals(userId, ws, view);
    this.changed(userId, ws);
    return view;
  }

  private async writeTotals(userId: string, ws: string, view: CeoWeekView, em?: EntityManager): Promise<void> {
    const v = view.values;
    await (em || this.ds).query(
      `UPDATE ceo_weeks SET "workHours" = $3, "oneOnOneHeld" = $4, "oneOnOnePlanned" = $5, delegated = $6, fires = $7,
              "leaderIndex" = $8, "growthIndex" = $9, "updatedAt" = now()
        WHERE "userId" = $1 AND "weekStart" = $2::date`,
      [userId, ws, v.workHours, v.oneOnOneHeld, v.oneOnOnePlanned, v.delegated, v.fires, view.leader.value, view.growth.value],
    );
  }

  private changed(userId: string, ws: string | null) {
    this.gateway.notifyUser(userId, 'ceo:changed', { weekStart: ws });
  }

  /** Проверить, что КР и задачи существуют — иначе внешний ключ уронит запись. */
  private async assertRefs(keyResultIds: string[], taskIds: string[]): Promise<void> {
    const kr = [...new Set(keyResultIds.filter(Boolean))];
    const tasks = [...new Set(taskIds.filter(Boolean))];
    const [krRows, taskRows] = await Promise.all([
      kr.length ? this.ds.query(`SELECT id::text AS id FROM goal_key_results WHERE id = ANY($1::uuid[])`, [kr]) : [],
      tasks.length ? this.ds.query(`SELECT id::text AS id FROM tasks WHERE id = ANY($1::uuid[])`, [tasks]) : [],
    ]);
    if ((krRows as any[]).length !== kr.length) throw new BadRequestException('Результат «Компаса» не найден');
    if ((taskRows as any[]).length !== tasks.length) throw new BadRequestException('Задача не найдена');
  }

  /** План недели: до 3 приоритетов (порядок = номер) и часы на стратегию. */
  async savePlan(user: CeoUser, dto: CeoPlanDto): Promise<CeoWeekView> {
    const userId = user.id!;
    const ws = this.weekOf(dto.weekStart);
    const items = (dto.priorities || []).map(p => ({ ...p, title: String(p.title || '').trim() }));
    if (items.length > MAX_PRIORITIES) throw new BadRequestException('Приоритетов недели — не больше трёх');
    if (items.some(p => !p.title)) throw new BadRequestException('У приоритета должно быть название');
    await this.assertRefs(items.map(p => p.keyResultId || ''), items.map(p => p.taskId || ''));
    const week = await this.ensureWeek(userId, ws);
    await this.ds.transaction(async em => {
      const old = await em.find(CeoWeekPriority, { where: { weekId: week.id } });
      const byId = new Map(old.map(p => [p.id, p]));
      // Порядок мог поменяться, а (weekId, position) уникален — пишем заново.
      await em.delete(CeoWeekPriority, { weekId: week.id });
      const rows = items.map((p, i) => {
        const prev = p.id ? byId.get(p.id) : undefined;
        const done = typeof p.done === 'boolean' ? p.done : prev?.done ?? false;
        return em.create(CeoWeekPriority, {
          ...(prev ? { id: prev.id } : {}),
          weekId: week.id,
          position: i + 1,
          title: p.title.slice(0, 200),
          keyResultId: p.keyResultId || null,
          taskId: p.taskId || null,
          done,
          doneAt: done ? prev?.doneAt ?? new Date() : null,
          carryCount: prev?.carryCount ?? 0,
        });
      });
      if (rows.length) await em.save(CeoWeekPriority, rows);
      if (has(dto, 'strategyHoursPlan')) {
        await em.update(CeoWeek, { id: week.id }, { strategyHoursPlan: numOrNull(dto.strategyHoursPlan) });
      }
    });
    return this.afterWrite(userId, ws);
  }

  /** Черновик чек-ина: только присланные поля; возвращает пересчитанные индексы. */
  async saveCheckin(user: CeoUser, dto: CeoCheckinDto): Promise<CeoWeekView> {
    const userId = user.id!;
    const ws = this.weekOf(dto.weekStart);
    if (ws > weekStart(todayDushanbe())) throw new BadRequestException('Чек-ин будущей недели заполнить нельзя');
    const week = await this.ensureWeek(userId, ws);
    const patch: Partial<CeoWeek> = {};
    const manual = new Set(week.manualFields || []);

    for (const f of ['strategyHours', 'learningHours', 'mentorMeetings', 'energy', 'sleepHours'] as const) {
      if (has(dto, f)) (patch as any)[f] = numOrNull((dto as any)[f]);
    }
    for (const f of ['win', 'lesson', 'stopDoing', 'nextFocus'] as const) {
      if (has(dto, f)) (patch as any)[f] = cleanText((dto as any)[f]);
    }
    // Авто-поле: число — ручная правка («изменено вручную»), null — вернуть CRM.
    for (const f of CEO_AUTO_FIELDS) {
      if (!has(dto, f)) continue;
      const v = numOrNull((dto as any)[f]);
      if (v === null) {
        manual.delete(f);
        (patch as any)[f] = null;
      } else {
        manual.add(f);
        (patch as any)[f] = v;
      }
    }
    for (const f of dto.resetFields || []) {
      manual.delete(f);
      (patch as any)[f] = null;
    }
    patch.manualFields = [...manual];

    const stored: StoredAuto = { ...((week.autoValues as StoredAuto) || {}) };
    if (has(dto, 'firesExcluded')) stored.firesExcluded = [...new Set(dto.firesExcluded || [])];
    if (has(dto, 'firesAdded')) stored.firesAdded = Math.max(0, Math.trunc(Number(dto.firesAdded) || 0));
    patch.autoValues = stored;
    if (week.status === 'plan') patch.status = 'draft';

    await this.ds.transaction(async em => {
      await em.update(CeoWeek, { id: week.id }, patch);
      for (const p of dto.priorities || []) {
        await em.query(
          `UPDATE ceo_week_priorities
              SET done = $3, "doneAt" = CASE WHEN $3 THEN COALESCE("doneAt", now()) ELSE NULL END
            WHERE id = $1 AND "weekId" = $2`,
          [p.id, week.id, p.done],
        );
      }
    });
    return this.afterWrite(userId, ws);
  }

  /** Отправить: зафиксировать значения, индексы, снимок норм и список
   *  того, из чего посчитаны авто-цифры. */
  async submit(user: CeoUser, dto: CeoWeekRefDto): Promise<CeoWeekView> {
    const userId = user.id!;
    const ws = this.weekOf(dto.weekStart);
    if (ws > weekStart(todayDushanbe())) throw new BadRequestException('Будущую неделю отправить нельзя');
    const week = await this.ensureWeek(userId, ws);
    if (week.status === 'submitted') return this.buildView(userId, ws);
    const view = await this.buildView(userId, ws);
    const snapshot: AutoSnapshot = {};
    for (const f of CEO_AUTO_FIELDS) {
      // У пожаров в снимке — весь список (с «не пожар» число считается заново).
      const items = view.auto[f].items.map(({ excluded: _e, ...rest }) => rest);
      snapshot[f] = { auto: f === 'fires' ? items.length : view.auto[f].auto, items };
    }
    const stored: StoredAuto = { ...((week.autoValues as StoredAuto) || {}), snapshot };
    await this.ds.transaction(async em => {
      // Приоритеты, закрытые связанной задачей, отмечаем в базе — снимок не
      // должен зависеть от того, что потом станет с задачей.
      for (const p of view.priorities) {
        if (p.doneBy === 'task') {
          await em.query(
            `UPDATE ceo_week_priorities SET done = true, "doneAt" = COALESCE($2::timestamptz, now()) WHERE id = $1`,
            [p.id, p.doneAt],
          );
        }
      }
      await em.update(CeoWeek, { id: week.id }, {
        status: 'submitted',
        submittedAt: new Date(),
        normsSnapshot: view.norms as any,
        autoValues: stored as Record<string, any>,
      });
      await this.writeTotals(userId, ws, view, em);
    });
    return this.afterWrite(userId, ws);
  }

  /** Перенести незакрытые приоритеты прошлой недели в свободные места. */
  async carryOver(user: CeoUser, dto: CeoWeekRefDto): Promise<CeoWeekView> {
    const userId = user.id!;
    const ws = this.weekOf(dto.weekStart);
    const prevWeek = await this.findWeek(userId, addDays(ws, -7));
    if (!prevWeek) return this.buildView(userId, ws, ['На прошлой неделе приоритетов не было']);
    const week = await this.ensureWeek(userId, ws);
    const map = await this.loadPriorities([prevWeek.id, week.id]);
    const open = (map.get(prevWeek.id) || []).map(p => ({ row: p, view: this.priorityView(p) })).filter(p => !p.view.done);
    const mine = map.get(week.id) || [];
    if (!open.length) return this.afterWrite(userId, ws, ['Незакрытых приоритетов прошлой недели нет']);
    const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
    const titles = new Set(mine.map(p => norm(p.title)));
    const used = new Set(mine.map(p => Number(p.position)));
    const free = [1, 2, 3].filter(n => !used.has(n));
    const toCarry = open.filter(p => !titles.has(norm(p.row.title)));
    const rows = toCarry.slice(0, free.length).map((p, i) => this.prioRepo.create({
      weekId: week.id,
      position: free[i],
      title: p.row.title,
      keyResultId: p.row.keyResultId,
      taskId: p.row.taskId,
      done: false,
      doneAt: null,
      carryCount: (Number(p.row.carryCount) || 0) + 1,
    }));
    if (rows.length) await this.prioRepo.save(rows);
    const warnings: string[] = [];
    if (toCarry.length > rows.length) warnings.push('Не всё поместилось: приоритетов недели — не больше трёх');
    if (!rows.length && toCarry.length === 0) warnings.push('Эти приоритеты уже есть в плане недели');
    return this.afterWrite(userId, ws, warnings);
  }

  async patchPriority(user: CeoUser, id: string, dto: CeoPriorityPatchDto): Promise<CeoWeekView> {
    const userId = user.id!;
    const prio = await this.prioRepo.findOne({ where: { id } });
    const week = prio ? await this.weekRepo.findOne({ where: { id: prio.weekId } }) : null;
    // Чужой приоритет — как несуществующий: не подсказываем, что он есть.
    if (!prio || !week || week.userId !== userId) throw new NotFoundException('Приоритет не найден');
    await this.assertRefs(
      has(dto, 'keyResultId') && dto.keyResultId ? [dto.keyResultId] : [],
      has(dto, 'taskId') && dto.taskId ? [dto.taskId] : [],
    );
    const patch: Partial<CeoWeekPriority> = {};
    if (has(dto, 'title')) {
      const t = String(dto.title || '').trim();
      if (!t) throw new BadRequestException('У приоритета должно быть название');
      patch.title = t.slice(0, 200);
    }
    if (has(dto, 'keyResultId')) patch.keyResultId = dto.keyResultId || null;
    if (has(dto, 'taskId')) patch.taskId = dto.taskId || null;
    if (has(dto, 'done')) {
      patch.done = !!dto.done;
      patch.doneAt = dto.done ? prio.doneAt ?? new Date() : null;
    }
    if (Object.keys(patch).length) await this.prioRepo.update({ id }, patch);
    return this.afterWrite(userId, isoDay(week.weekStart));
  }

  // ─── Динамика ───────────────────────────────────────────────────────────

  async trend(user: CeoUser, rangeRaw?: string): Promise<CeoTrendView> {
    const userId = user.id!;
    const range: CeoTrendRange = rangeRaw === '6m' || rangeRaw === '12m' ? rangeRaw : '12w';
    const today = todayDushanbe();
    const current = weekStart(today);
    const months = range === '6m' ? 6 : range === '12m' ? 12 : 0;
    const firstYm = months ? shiftYm(ymOf(today), -(months - 1)) : null;
    // Неделя относится к месяцу своего понедельника.
    const from = firstYm ? monthStart(firstYm) : addDays(current, -7 * 11);
    const to = firstYm ? monthEnd(ymOf(today)) : current;
    const [rows, settings] = await Promise.all([
      this.ds.query(
        `SELECT w.id, w."weekStart"::text AS ws, w.status, w."strategyHours", w."workHours", w."oneOnOneHeld",
                w."oneOnOnePlanned", w.delegated, w.fires, w."learningHours", w.energy, w."sleepHours",
                w."leaderIndex", w."growthIndex", w.win, w."normsSnapshot",
                (SELECT count(*) FROM ceo_week_priorities p WHERE p."weekId" = w.id)::int AS "pTotal",
                (SELECT count(*) FROM ceo_week_priorities p LEFT JOIN tasks t ON t.id = p."taskId"
                  WHERE p."weekId" = w.id AND (p.done OR (w.status <> 'submitted' AND t.status::text = 'done')))::int AS "pDone"
           FROM ceo_weeks w
          WHERE w."userId" = $1 AND w."weekStart" BETWEEN $2::date AND $3::date
          ORDER BY w."weekStart"`,
        [userId, from, to],
      ) as Promise<any[]>,
      this.loadSettings(userId),
    ]);
    const thresholds = settings.norms.thresholds;
    const byWeek = new Map<string, any>(rows.map(r => [isoDay(r.ws), r]));
    const metrics = (r: any) => {
      const s = numOrNull(r.strategyHours);
      const w = numOrNull(r.workHours);
      const p = numOrNull(r.oneOnOnePlanned);
      const h = numOrNull(r.oneOnOneHeld);
      return {
        strategyShare: s !== null && w !== null && w > 0 ? round1((s / w) * 100) : null,
        oneOnOneRate: p !== null && p > 0 && h !== null ? round1((h / p) * 100) : null,
        delegated: numOrNull(r.delegated),
        fires: numOrNull(r.fires),
        learningHours: numOrNull(r.learningHours),
        energy: numOrNull(r.energy),
        sleepHours: numOrNull(r.sleepHours),
      };
    };
    const emptyPoint = (key: string, label: string): CeoTrendPoint => ({
      key, label, leaderIndex: null, growthIndex: null, submittedWeeks: 0,
      strategyShare: null, oneOnOneRate: null, delegated: null, fires: null, learningHours: null, energy: null, sleepHours: null,
    });

    const points: CeoTrendPoint[] = [];
    if (!months) {
      for (let i = 11; i >= 0; i--) {
        const ws = addDays(current, -7 * i);
        const r = byWeek.get(ws);
        // Индексы и цифры графика — только по отправленным неделям.
        if (!r || r.status !== 'submitted') { points.push(emptyPoint(ws, weekLabel(ws))); continue; }
        points.push({
          key: ws, label: weekLabel(ws),
          leaderIndex: numOrNull(r.leaderIndex), growthIndex: numOrNull(r.growthIndex), submittedWeeks: 1,
          ...metrics(r),
        });
      }
    } else {
      for (let i = 0; i < months; i++) {
        const ym = shiftYm(firstYm!, i);
        const list = rows.filter(r => r.status === 'submitted' && ymOf(isoDay(r.ws)) === ym);
        if (!list.length) { points.push(emptyPoint(ym, monthLabel(ym))); continue; }
        const ms = list.map(metrics);
        const avgInt = (xs: Array<number | null>) => { const a = avg(xs); return a === null ? null : Math.round(a); };
        points.push({
          key: ym, label: monthLabel(ym),
          leaderIndex: avgInt(list.map(r => numOrNull(r.leaderIndex))),
          growthIndex: avgInt(list.map(r => numOrNull(r.growthIndex))),
          submittedWeeks: list.length,
          strategyShare: avg(ms.map(m => m.strategyShare)),
          oneOnOneRate: avg(ms.map(m => m.oneOnOneRate)),
          delegated: avg(ms.map(m => m.delegated)),
          fires: avg(ms.map(m => m.fires)),
          learningHours: avg(ms.map(m => m.learningHours)),
          energy: avg(ms.map(m => m.energy)),
          sleepHours: avg(ms.map(m => m.sleepHours)),
        });
      }
    }

    const weeks: CeoTrendWeekRow[] = rows
      .filter(r => r.status === 'submitted' || Number(r.pTotal) > 0 || r.status === 'draft')
      .map(r => {
        const submitted = r.status === 'submitted';
        // Цвет — по порогам, с которыми неделю отправили.
        const t = submitted && r.normsSnapshot ? normalizeNorms(r.normsSnapshot).thresholds : thresholds;
        const li = submitted ? numOrNull(r.leaderIndex) : null;
        const gi = submitted ? numOrNull(r.growthIndex) : null;
        return {
          weekStart: isoDay(r.ws),
          status: r.status as CeoWeekStatus,
          leaderIndex: li,
          growthIndex: gi,
          leaderColor: indexColor(li, t),
          growthColor: indexColor(gi, t),
          prioritiesDone: Number(r.pDone) || 0,
          prioritiesTotal: Number(r.pTotal) || 0,
          win: r.win ?? null,
        };
      })
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart));

    return { range, granularity: months ? 'month' : 'week', target: thresholds.good, thresholds, points, weeks };
  }

  // ─── Виджет панели основателя ──────────────────────────────────────────

  async widget(user: CeoUser): Promise<CeoWidgetView> {
    const userId = user.id!;
    const today = todayDushanbe();
    const current = weekStart(today);
    const last = addDays(current, -7);
    const before = addDays(current, -14);
    const [rows, settings] = await Promise.all([
      this.weekRepo.createQueryBuilder('w')
        .where('w.userId = :userId', { userId })
        .andWhere('w.weekStart IN (:...weeks)', { weeks: [current, last, before] })
        .getMany(),
      this.loadSettings(userId),
    ]);
    const byWeek = new Map(rows.map(r => [isoDay(r.weekStart), r]));
    const cur = byWeek.get(current) || null;
    const lastRow = byWeek.get(last) || null;
    const beforeRow = byWeek.get(before) || null;
    const prios = cur ? (await this.loadPriorities([cur.id])).get(cur.id) || [] : [];
    const views = prios.map(p => this.priorityView(p, cur?.status === 'submitted'));
    const sub = (r: CeoWeek | null) => r?.status === 'submitted';
    const idx = (r: CeoWeek | null, k: 'leaderIndex' | 'growthIndex') => (sub(r) ? numOrNull(r![k]) : null);
    const delta = (k: 'leaderIndex' | 'growthIndex') => {
      const a = idx(lastRow, k);
      const b = idx(beforeRow, k);
      return a !== null && b !== null ? a - b : null;
    };
    const colorOf = (r: CeoWeek | null, v: number | null): CeoIndexColor =>
      indexColor(v, r?.normsSnapshot ? normalizeNorms(r.normsSnapshot).thresholds : settings.norms.thresholds);

    const hasPlan = views.length > 0;
    const dow = dayOfWeek(today);
    let action: CeoWidgetView['action'] = null;
    let actionWeekStart: string | null = null;
    let actionLink: string | null = null;
    if (dow >= 5 && !sub(cur)) {
      action = 'checkin'; actionWeekStart = current; actionLink = '/ceo?checkin=1';
    } else if (!hasPlan) {
      action = 'plan'; actionWeekStart = current; actionLink = '/ceo?tab=week';
    } else if (!sub(lastRow)) {
      action = 'checkin'; actionWeekStart = last; actionLink = `/ceo?checkin=1&week=${last}`;
    }
    const li = idx(lastRow, 'leaderIndex');
    const gi = idx(lastRow, 'growthIndex');
    return {
      today,
      current: {
        weekStart: current,
        status: (cur?.status || 'plan') as CeoWeekStatus,
        hasPlan,
        priorities: views.map(p => ({ id: p.id, title: p.title, done: p.done })),
      },
      last: {
        weekStart: last,
        submitted: sub(lastRow),
        leaderIndex: li,
        growthIndex: gi,
        leaderColor: colorOf(lastRow, li),
        growthColor: colorOf(lastRow, gi),
        leaderDelta: delta('leaderIndex'),
        growthDelta: delta('growthIndex'),
      },
      action,
      actionWeekStart,
      actionLink,
    };
  }

  // ─── Выбор в плане недели ─────────────────────────────────────────────

  async options(user: CeoUser, weekStartRaw?: string): Promise<CeoOptionsView> {
    const userId = user.id!;
    const ym = ymOf(this.weekOf(weekStartRaw));
    const [krs, people, tasks] = await Promise.all([
      this.ds.query(
        `SELECT id::text AS id, title, ym, level, department FROM goal_key_results
          WHERE ym = $1 ORDER BY CASE WHEN level = 'company' THEN 0 ELSE 1 END, department NULLS FIRST, "sortOrder"`,
        [ym],
      ).catch(() => []) as Promise<any[]>,
      this.ds.query(
        `SELECT id::text AS id, name, avatar FROM users
          WHERE "isActive" = true AND COALESCE("isBlocked", false) = false AND role::text <> 'founder'
          ORDER BY name`,
      ) as Promise<any[]>,
      this.ds.query(
        `SELECT t.id::text AS id, t.title, t.status::text AS status, t.deadline, t.kind, u.name AS "assigneeName"
           FROM tasks t
           LEFT JOIN users u ON u.id = t."assigneeId"
          WHERE (t."createdById" = $1 OR t."assigneeId" = $1)
            AND t.status::text NOT IN ('done', 'cancelled')
            AND COALESCE(t.kind, 'task') = 'task'
            AND t."createdAt" > now() - interval '60 days'
          ORDER BY t.deadline NULLS LAST, t."createdAt" DESC
          LIMIT 50`,
        [userId],
      ) as Promise<any[]>,
    ]);
    return {
      ym,
      keyResults: krs.map(k => ({ id: k.id, title: k.title, ym: k.ym, level: k.level, department: k.department ?? null })),
      people: people.map(p => ({ id: p.id, name: p.name, avatar: p.avatar ?? null })),
      tasks: tasks.map(t => ({
        id: t.id, title: t.title, status: t.status, deadline: iso(t.deadline), assigneeName: t.assigneeName ?? null, kind: t.kind || 'task',
      })),
    };
  }

  // ─── Для планировщика ──────────────────────────────────────────────────

  /** Основатели с живой учёткой (как isCeo: основная роль). */
  async ceoIds(): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.ds.query(
      `SELECT id::text AS id FROM users
        WHERE role::text = 'founder' AND "isActive" = true AND COALESCE("isBlocked", false) = false`,
    );
    return rows.map(r => r.id);
  }

  /** Есть ли план и отправлен ли чек-ин недели. */
  async weekState(userId: string, ws: string): Promise<{ hasPlan: boolean; submitted: boolean }> {
    const rows: Array<{ status: string; n: number }> = await this.ds.query(
      `SELECT w.status, (SELECT count(*) FROM ceo_week_priorities p WHERE p."weekId" = w.id)::int AS n
         FROM ceo_weeks w WHERE w."userId" = $1 AND w."weekStart" = $2::date`,
      [userId, ws],
    );
    const r = rows[0];
    return { hasPlan: !!r && Number(r.n) > 0, submitted: r?.status === 'submitted' };
  }
}
