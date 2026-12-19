import {
  BadRequestException, Injectable, Logger, OnModuleInit, Optional, PayloadTooLargeException, ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SCHEMES_DDL } from '../../database/migrations/1852000000000-Schemes';
import { DEV_PROJECT_TYPES, getSalesSegment, salesRoleOf } from '../../common/sales-segment';
import { dushanbeDay, dushanbeDayEnd, dushanbeDayStart } from '../clients/sales-kpi.logic';
import { FinanceSchemesMoney, FinanceService } from '../finance/finance.service';
import { contentOntime, wonDeals } from '../goals/goal-sources';
import { loadDeptUsers, resolveLeaders } from '../goals/departments';
import { monthEnd, monthStart } from '../goals/goals.logic';
import { firstName } from '../game/game.logic';
import type { Milestone } from '../sales/sales-analytics.logic';
import { SmmPaymentsService } from '../smm-control/smm-payments.service';
import { CreateTaskDto } from '../tasks/dto/create-task.dto';
import { TaskKind, TaskPriority, TaskScope } from '../tasks/task.entity';
import { TasksService } from '../tasks/tasks.service';
import {
  CohortLeadRow, DEV_FIN_DIRS, LeadDir, LostLeadRow, SalesManagerRow, SamadLeadRow, UserRow,
  boardProblem, cleanYm, dueDeadline, dueProblem, finScopes, funnelOwners, lateSummary, leadFunnel,
  newLeadsByScope, openTaskCounts, peopleOf, periodWindows, samadLeadCounts, schemeName, schemeOwners, taskDescription,
} from './schemes-data.logic';
import type { Funnel, MetValues, SavedBoard, SchemeTask, SchemesData } from './schemes.types';

/** Кто делает запрос: req.user (основатель — проверил CeoGuard). */
export interface SchemesUser {
  id: string;
  role?: string | null;
  secondaryRole?: string | null;
  [k: string]: any;
}

/** Всё, кроме «Открытых задач», — их считаем на каждый запрос. */
type SchemesBase = Omit<SchemesData, 'met'> & { met: Omit<SchemesData['met'], 'tk.open'> };

/** Сколько живут посчитанные цифры месяца: сайт держит их 60 с, повторный
 *  заход и переключение месяцев туда-обратно не считают всё заново. */
const CACHE_MS = 30_000;
const CACHE_MAX = 24;

/**
 * «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3): доска основателя,
 * живые цифры месяца из разделов CRM и задачи из схем.
 *
 * Цифры не считаются по-своему: деньги — FinanceService.schemesMoney (те же
 * расчёты, что «Доход» и «Обзор»), заявки — функции «Продаж» и источники
 * «Компаса» (goal-sources), «получено» менеджеров — SmmPaymentsService (план
 * продаж), анкеты — как «База лиц» в «Игре». Задачи — обычный TasksService.create,
 * поэтому уведомления исполнителю те же, что у любой задачи основателя.
 * Новые зависимости конструктора — в конец и @Optional() (тесты собирают сервис
 * по позициям).
 */
@Injectable()
export class SchemesService implements OnModuleInit {
  private readonly logger = new Logger(SchemesService.name);
  private readonly cache = new Map<string, { at: number; value: Promise<SchemesBase> }>();

  constructor(
    private ds: DataSource,
    @Optional() private finance?: FinanceService,
    @Optional() private tasks?: TasksService,
    @Optional() private payments?: SmmPaymentsService,
  ) {}

  /** Схема — как миграция 1852: если миграция отстала, раздел не падает. */
  async onModuleInit() {
    try {
      for (const sql of SCHEMES_DDL) await this.ds.query(sql);
    } catch (e: any) {
      this.logger.warn(`schemes schema: ${String(e?.message || e).slice(0, 200)}`);
    }
  }

  // ─── Доска ───────────────────────────────────────────────────────────────

  async board(): Promise<{ board: SavedBoard | null; updatedAt: string | null }> {
    const row = (await this.ds.query(`SELECT board, "updatedAt" FROM business_schemes WHERE id = 'main'`))?.[0];
    return row ? { board: row.board ?? null, updatedAt: isoOf(row.updatedAt) } : { board: null, updatedAt: null };
  }

  /** Последняя запись побеждает. Содержимое узлов — как прислал сайт. */
  async saveBoard(user: SchemesUser, board: unknown): Promise<{ updatedAt: string }> {
    const problem = boardProblem(board);
    if (problem) {
      throw problem.status === 413 ? new PayloadTooLargeException(problem.message) : new BadRequestException(problem.message);
    }
    const rows = await this.ds.query(
      `INSERT INTO business_schemes (id, board, "updatedAt", "updatedBy")
       VALUES ('main', $1::jsonb, now(), $2)
       ON CONFLICT (id) DO UPDATE SET board = EXCLUDED.board, "updatedAt" = now(), "updatedBy" = EXCLUDED."updatedBy"
       RETURNING "updatedAt"`,
      [JSON.stringify(board), user.id],
    );
    return { updatedAt: isoOf(rows?.[0]?.updatedAt) ?? new Date().toISOString() };
  }

  /** Сохранённая доска для подписей и областей; нет или сбой — null. */
  private async savedBoard(): Promise<SavedBoard | null> {
    try {
      return (await this.board()).board;
    } catch (e: any) {
      this.logger.warn(`schemes board read: ${String(e?.message || e).slice(0, 200)}`);
      return null;
    }
  }

  // ─── Цифры месяца ────────────────────────────────────────────────────────

  async data(ymRaw?: string): Promise<SchemesData> {
    const ym = cleanYm(ymRaw, dushanbeDay());
    if (!ym) throw new BadRequestException('Месяц — в виде ГГГГ-ММ');
    const [base, open] = await Promise.all([this.baseCached(ym), this.openTasks()]);
    return { ...base, met: { ...base.met, 'tk.open': open } as SchemesData['met'] };
  }

  private baseCached(ym: string): Promise<SchemesBase> {
    const now = Date.now();
    const hit = this.cache.get(ym);
    if (hit && now - hit.at < CACHE_MS) return hit.value;
    const value = this.base(ym);
    this.cache.set(ym, { at: now, value });
    if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    // Ошибку не кэшируем — следующий запрос посчитает заново.
    value.catch(() => { if (this.cache.get(ym)?.value === value) this.cache.delete(ym); });
    return value;
  }

  private async base(ym: string): Promise<SchemesBase> {
    const today = dushanbeDay();
    const win = periodWindows(ym);
    const month = { from: monthStart(ym), to: monthEnd(ym) };
    const [money, users, leads, deals, content, devProj, faces, mayors, samad] = await Promise.all([
      this.finance ? this.finance.schemesMoney(ym) : Promise.resolve(null as FinanceSchemesMoney | null),
      loadDeptUsers(this.ds) as Promise<UserRow[]>,
      this.leadRows(win.y.from, win.y.to),
      this.safe('sl.deals', async () => {
        const [all, smm, dev] = await Promise.all([
          wonDeals(this.ds, month), wonDeals(this.ds, month, { direction: 'smm' }), wonDeals(this.ds, month, { direction: 'development' }),
        ]);
        return all.value === null ? null : { _: all.value, smm: smm.value ?? 0, dev: dev.value ?? 0 } as MetValues;
      }),
      // Процент публикаций в срок (как в «Компасе»); публикаций в месяце не
      // было — цифры нет, а не «0 %» (detail пуст только при нуле публикаций).
      this.safe('smm.content', async () => {
        const r = await contentOntime(this.ds, month, {}, today);
        return r.detail ? r.value : null;
      }),
      this.safe('dev.proj', () => this.devProjects()),
      this.safe('cast.faces', () => this.castingFaces()),
      this.safe('game mayors', () => this.gameMayors()),
      this.safe('samad leads', () => this.samadLeads()),
    ]);

    const { people, names } = peopleOf(users);
    const leaders = await this.safe('leaders', () => resolveLeaders(this.ds, users));
    const owners = schemeOwners({
      users,
      leaders: { smm: leaders?.smm?.id ?? null, dev: leaders?.dev?.id ?? null, sales: leaders?.sales?.id ?? null },
      mayors: mayors || {},
    });
    const fOwners = funnelOwners(users, owners);

    // Менеджеры продаж и их «получено» по плану продаж за 12 месяцев.
    const managers = this.salesManagers(users, leads.cohort);
    const received = await this.managerReceived(managers, win.y.months[0], ym);
    const funnelInput = { windows: win, cohort: leads.cohort, milestones: leads.milestones, lost: leads.lost, managers, received, names };
    const smmLeads = leadFunnel('smm', funnelInput);
    const devLeads = leadFunnel('development', funnelInput);

    const dir = (d: string) => money?.dirs.find(x => x.direction === d);
    const sumDirs = (dirs: readonly string[], f: (x: FinanceSchemesMoney['dirs'][number]) => number) =>
      r2(dirs.reduce((s, d) => s + (dir(d) ? f(dir(d)!) : 0), 0));
    const byDir = (f: (x: FinanceSchemesMoney['dirs'][number]) => number): Record<string, number> | null =>
      money ? Object.fromEntries(money.dirs.map(x => [x.direction, f(x)])) : null;

    const lateAll = money ? lateSummary(money.late, ['smm', ...DEV_FIN_DIRS]) : null;
    const lateSmm = money ? lateSummary(money.late, ['smm']) : null;
    const lateDev = money ? lateSummary(money.late, DEV_FIN_DIRS) : null;
    const waitAll = money ? r2(money.dirs.reduce((s, d) => s + d.expected, 0)) : 0;

    const met: SchemesBase['met'] = {
      'fin.in': finScopes(byDir(x => x.received), money?.income),
      'fin.wait': finScopes(byDir(x => x.expected)),
      'fin.late': lateAll ? { _: lateAll.amount, smm: lateSmm!.amount, dev: lateDev!.amount } : {},
      'fin.spent': money ? { _: money.expense } : {},
      'fin.payers': finScopes(money?.payers ?? null),
      'cl.active': finScopes(byDir(x => x.projectCount)),
      'cl.pause': finScopes(byDir(x => x.pausedCount)),
      // У заявок в «Клиентах» нет поля метки — посчитать нечего (сайт покажет «—»).
      'cl.tag': {},
      'sl.new': newLeadsByScope(leads.cohort, win.m),
      'sl.deals': deals || {},
      'smm.content': content === null || content === undefined ? {} : { _: content, smm: content },
      'dev.proj': devProj ? { _: devProj.active, dev: devProj.active } : {},
      'cast.faces': faces === null || faces === undefined ? {} : { _: faces, namo: faces },
    };
    // Владелец 19.12.2026: «База Samad» (застройщики) в «Схемах» — только область
    // Samad: «Договоры» — клиенты на этапе «Выиграно» (за всё время, цель «из 2»),
    // в работе, на паузе, новые за месяц. «_» (итоги WeBrand) не трогаем.
    // Не посчиталось — ключа samad нет, на доске «—».
    if (samad) {
      const c = samadLeadCounts(samad, win.m);
      met['sl.deals'] = { ...met['sl.deals'], samad: c.clients };
      met['cl.active'] = { ...met['cl.active'], samad: c.work };
      met['cl.pause'] = { ...met['cl.pause'], samad: c.pause };
      met['sl.new'] = { ...met['sl.new'], samad: c.fresh };
    }

    const funnel = (
      leadsPart: ReturnType<typeof leadFunnel>, dirs: readonly string[], late: ReturnType<typeof lateSummary> | null,
      clients: Funnel['clients'], extra: Partial<Funnel['money']>, owners: Funnel['owners'],
    ): Funnel => {
      const received = sumDirs(dirs, x => x.received);
      const waiting = sumDirs(dirs, x => x.expected);
      return {
        steps: leadsPart.steps, got: leadsPart.got, who: leadsPart.who, from: leadsPart.from, lost: leadsPart.lost,
        clients,
        money: {
          in: received, waiting, plan: r2(received + waiting),
          late: late ?? { amount: 0, count: 0, items: [] },
          lostLeads: leadsPart.lostLeads,
          ...extra,
        },
        owners,
      };
    };

    const smmDir = dir('smm');
    const funnels = {
      smm: funnel(smmLeads, ['smm'], lateSmm, {
        active: smmDir?.projectCount ?? 0, pause: smmDir?.pausedCount ?? 0,
        ...(money ? { renewed: money.smmRenewal.kept, prevActive: money.smmRenewal.prev } : {}),
      }, money ? { pauseMonthly: smmDir?.pausedTariff ?? 0 } : {}, fOwners.smm),
      dev: funnel(devLeads, DEV_FIN_DIRS, lateDev, {
        active: devProj?.active ?? 0, pause: devProj?.pause ?? 0, ...(devProj ? { review: devProj.review } : {}),
      }, {}, fOwners.dev),
    };

    return {
      ym,
      total: { received: money ? money.income : 0, spent: money ? money.expense : 0, waiting: waitAll },
      met,
      funnels,
      people,
      owners,
    };
  }

  /** Заявки окна 12 месяцев (когорта), их вехи и проигранные в окне — те же
   *  выборки, что «Продажи → Аналитика» (sales-analytics.service).
   *  Воронки WeBrand — только база WeBrand (19.12.2026, SAMAD_CLIENTS_SPEC §1 п.5). */
  private async leadRows(from: string, to: string): Promise<{ cohort: CohortLeadRow[]; milestones: Milestone[]; lost: LostLeadRow[] }> {
    const start = dushanbeDayStart(from);
    const end = dushanbeDayEnd(to);
    const [cohort, milestones, lost] = await Promise.all([
      this.ds.query(
        `SELECT c.id::text AS id, c.status::text AS status, c."ownerId"::text AS "ownerId", c."leadSource",
                c.direction::text AS direction, c."createdAt"
           FROM client_leads c
          WHERE c."createdAt" BETWEEN $1 AND $2 AND c.base = 'webrand'`,
        [start, end],
      ) as Promise<CohortLeadRow[]>,
      // Вехи когорты: до какого этапа заявки доходили (даже если сейчас проиграны).
      (this.ds.query(
        `SELECT lp.lead_id::text AS "leadId", lp.status_to AS "statusTo", lp.stage_to AS "stageTo"
           FROM lead_progress lp
           JOIN client_leads c ON c.id = lp.lead_id
          WHERE c."createdAt" BETWEEN $1 AND $2 AND c.base = 'webrand' AND lp.delta > 0`,
        [start, end],
      ) as Promise<Milestone[]>).catch((e: any) => {
        this.logger.warn(`lead_progress for schemes failed: ${String(e?.message || e).slice(0, 200)}`);
        return [] as Milestone[];
      }),
      // Проигранные в окне: момент проигрыша — последнее событие «→ lost», у
      // старых заявок (до ленты событий) — последняя правка.
      (this.ds.query(
        `SELECT x."lostReason", x.direction, x.lost_at AS "lostAt" FROM (
           SELECT c."lostReason", c.direction::text AS direction,
                  COALESCE(
                    (SELECT MAX(e.created_at) FROM lead_events e
                      WHERE e.lead_id = c.id AND e.kind = 'stage' AND e.data->>'to' = 'lost'),
                    c."updatedAt") AS lost_at
             FROM client_leads c
            WHERE c.status::text = 'lost' AND c.base = 'webrand'
         ) x WHERE x.lost_at BETWEEN $1 AND $2`,
        [start, end],
      ) as Promise<LostLeadRow[]>).catch(() => this.ds.query(
        `SELECT c."lostReason", c.direction::text AS direction, c."updatedAt" AS "lostAt"
           FROM client_leads c
          WHERE c.status::text = 'lost' AND c.base = 'webrand' AND c."updatedAt" BETWEEN $1 AND $2`,
        [start, end],
      ) as Promise<LostLeadRow[]>),
    ]);
    return { cohort: cohort || [], milestones: milestones || [], lost: lost || [] };
  }

  /** Менеджеры продаж — как в «Продажах → Аналитика»: действующие с ролью
   *  продаж (основной или второй) и ушедшие, у которых есть заявки окна. */
  private salesManagers(users: UserRow[], cohort: CohortLeadRow[]): SalesManagerRow[] {
    const owners = new Set(cohort.map(l => l.ownerId).filter(Boolean) as string[]);
    return users
      .filter(u => !!salesRoleOf(u) && ((u.isActive !== false && !u.isBlocked) || owners.has(u.id)))
      .map(u => ({
        id: u.id, name: u.name,
        direction: (getSalesSegment(salesRoleOf(u))?.leadDirection ?? null) as LeadDir | null,
      }));
  }

  /** «Получено» каждым менеджером по месяцам — те же деньги, что в плане продаж. */
  private async managerReceived(managers: SalesManagerRow[], fromYm: string, toYm: string) {
    const out = new Map<string, Record<string, number> | null>();
    await Promise.all(managers.map(async u => {
      if (!this.payments) { out.set(u.id, null); return; }
      try {
        out.set(u.id, await this.payments.receivedByMonth(u.id, fromYm, toYm));
      } catch (e: any) {
        this.logger.warn(`received for ${u.id} failed: ${String(e?.message || e).slice(0, 200)}`);
        out.set(u.id, null);
      }
    }));
    return out;
  }

  /** Проекты раздела «Разработка» (не в архиве): в работе, на паузе и на
   *  показе клиенту (этап 5 «Демонстрация и согласование»). Завершённые — не в работе. */
  private async devProjects(): Promise<{ active: number; pause: number; review: number }> {
    const r = (await this.ds.query(
      `SELECT COUNT(*) FILTER (WHERE p.status::text NOT IN ('completed', 'on_hold'))::int AS active,
              COUNT(*) FILTER (WHERE p.status::text = 'on_hold')::int AS pause,
              COUNT(*) FILTER (WHERE p.status::text NOT IN ('completed', 'on_hold') AND p."devStage" = 5)::int AS review
         FROM projects p
        WHERE p."projectType" = ANY($1::text[])
          AND p."isArchived" = false
          AND p.status::text <> 'archived'`,
      [DEV_PROJECT_TYPES],
    ))?.[0];
    return { active: num(r?.active), pause: num(r?.pause), review: num(r?.review) };
  }

  /** Заявки «Базы Samad» — все (база маленькая, считаем в samadLeadCounts). */
  private async samadLeads(): Promise<SamadLeadRow[]> {
    const rows = await this.ds.query(
      `SELECT c.status::text AS status, c."onHold" AS "onHold", c."createdAt" AS "createdAt"
         FROM client_leads c
        WHERE c.base = 'samad'`,
    );
    return (rows || []) as SamadLeadRow[];
  }

  /** Анкет в базе «Кастинга» без архива — как «База лиц» в «Игре». */
  private async castingFaces(): Promise<number> {
    const r = await this.ds.query(`SELECT COUNT(*)::int AS n FROM casting_talents WHERE "isArchived" = false`);
    return num(r?.[0]?.n);
  }

  /** Мэры городов «Игры» (game_settings 'world'): id города → id человека. */
  private async gameMayors(): Promise<Record<string, string | null>> {
    const r = await this.ds.query(`SELECT value FROM game_settings WHERE key = 'world' LIMIT 1`);
    const towns = r?.[0]?.value?.towns;
    const out: Record<string, string | null> = {};
    if (Array.isArray(towns)) {
      for (const t of towns) {
        if (t && typeof t.id === 'string') out[t.id] = typeof t.mayorId === 'string' && t.mayorId ? t.mayorId : null;
      }
    }
    return out;
  }

  // ─── Задачи из схем ──────────────────────────────────────────────────────

  /** «Открытые задачи» из схем — на каждый запрос (не кэшируются). */
  private async openTasks(): Promise<MetValues> {
    const [rows, board] = await Promise.all([
      this.ds.query(
        `SELECT st.scheme, COUNT(*)::int AS open
           FROM business_scheme_tasks st
           JOIN tasks t ON t.id = st."taskId"
          WHERE t.status::text IN ('new', 'in_progress')
          GROUP BY st.scheme`,
      ).catch((e: any) => {
        this.logger.warn(`schemes open tasks: ${String(e?.message || e).slice(0, 200)}`);
        return null;
      }),
      this.savedBoard(),
    ]);
    return rows ? openTaskCounts(rows, board) : {};
  }

  /** Последние 200 задач из схем — свежие сверху. */
  async listTasks(): Promise<SchemeTask[]> {
    const [rows, users] = await Promise.all([
      this.ds.query(
        `SELECT t.id::text AS id, st.scheme, st."key" AS key, t.title, t."assigneeId"::text AS "assigneeId",
                u.name AS "assigneeFullName",
                to_char((t.deadline AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dushanbe', 'YYYY-MM-DD') AS "dueDate",
                t.status::text AS status
           FROM business_scheme_tasks st
           JOIN tasks t ON t.id = st."taskId"
           LEFT JOIN users u ON u.id::text = t."assigneeId"::text
          ORDER BY st."createdAt" DESC
          LIMIT 200`,
      ),
      loadDeptUsers(this.ds) as Promise<UserRow[]>,
    ]);
    const { names } = peopleOf(users);
    return (rows || []).map((r: any) => ({
      id: r.id, scheme: r.scheme, key: r.key, title: r.title ?? '',
      assigneeId: r.assigneeId ?? null,
      assigneeName: r.assigneeId ? names.get(r.assigneeId) || firstName(r.assigneeFullName) || null : null,
      dueDate: r.dueDate ?? null,
      status: r.status ?? 'new',
      done: r.status === 'done',
    }));
  }

  /**
   * Задача из схемы — обычная задача CRM (TasksService.create: исполнитель
   * получает уведомление, как на любую задачу основателя), постановщик — сам
   * основатель, срок — день в 18:00 по Душанбе. Связь со схемой — в
   * business_scheme_tasks.
   */
  async createTask(user: SchemesUser, dto: { scheme: string; key: string; title: string; assigneeId: string; dueDate: string }): Promise<SchemeTask> {
    if (!this.tasks) throw new ServiceUnavailableException('Задачи CRM сейчас недоступны');
    const scheme = String(dto.scheme || '').trim();
    const key = String(dto.key || '').trim();
    const title = String(dto.title || '').trim();
    if (!scheme || !key) throw new BadRequestException('Не указано, из какой схемы задача');
    if (!title) throw new BadRequestException('Напишите, что сделать');
    const dueErr = dueProblem(dto.dueDate, dushanbeDay());
    if (dueErr) throw new BadRequestException(dueErr);

    const users = await loadDeptUsers(this.ds) as UserRow[];
    const { people, names } = peopleOf(users);
    if (!people.some(p => p.id === dto.assigneeId)) throw new BadRequestException('Сотрудник не найден или отключён');

    const board = await this.savedBoard();
    const taskDto = {
      title,
      description: taskDescription(schemeName(scheme, board), key),
      scope: TaskScope.BUSINESS,
      kind: TaskKind.TASK,
      priority: TaskPriority.MEDIUM,
      fromFounder: true,
      assigneeId: dto.assigneeId,
      assigneeIds: [dto.assigneeId],
      deadline: dueDeadline(dto.dueDate),
    } as CreateTaskDto;
    const task: any = await this.tasks.create(taskDto, user.id, String(user.role || ''), user.secondaryRole ?? null, user as any);
    const taskId = String(task?.id || '');
    if (!taskId) throw new BadRequestException('Задача не создалась');

    try {
      await this.ds.query(
        `INSERT INTO business_scheme_tasks ("taskId", scheme, "key", "createdBy") VALUES ($1, $2, $3, $4)
         ON CONFLICT ("taskId") DO NOTHING`,
        [taskId, scheme.slice(0, 80), key.slice(0, 80), user.id],
      );
    } catch (e: any) {
      // Задача уже у исполнителя — не роняем ответ, иначе повтор создал бы вторую.
      this.logger.error(`scheme task link ${taskId}: ${String(e?.message || e).slice(0, 200)}`);
    }
    this.cache.clear();
    const status = String(task?.status || 'new');
    return {
      id: taskId, scheme, key, title: String(task?.title || title),
      assigneeId: dto.assigneeId,
      assigneeName: names.get(dto.assigneeId) ?? null,
      dueDate: dto.dueDate,
      status,
      done: status === 'done',
    };
  }

  // ─── Мелочи ──────────────────────────────────────────────────────────────

  /** Источник цифры не отвечает — цифры нет (null), раздел работает. */
  private async safe<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
    try {
      return await fn();
    } catch (e: any) {
      this.logger.warn(`schemes ${what} failed: ${String(e?.message || e).slice(0, 200)}`);
      return null;
    }
  }
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v) || 0);
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
function isoOf(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

