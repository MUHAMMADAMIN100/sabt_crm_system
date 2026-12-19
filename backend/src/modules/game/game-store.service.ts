/**
 * «Игра» — свои таблицы и массовые чтения для фокуса основателя (04.12.2026,
 * docs/GAME_SPEC.md §3, §5; требование владельца «быстрее»).
 *
 * Здесь:
 *  - game_settings, game_user_state, game_events, game_task_links — чтение и запись;
 *  - факты портфеля одним SQL на всех людей (без запросов в цикле по человеку):
 *    задачи недели по людям, движение бизнесов, действия основателя, открытые
 *    задачи команды, счётчики домов;
 *  - v3 (05.12.2026): денег в игре нет — зарплаты, выручка и фонд не читаются; «золото» —
 *    результаты бизнесов (заявки + цели), свойства человека, правка схемы под блокировкой.
 * Формулы и тексты — в game-views.ts / game.logic.ts, сборка — в game.service.ts.
 *
 * Правила (как game-data.service.ts):
 *  - колонки `timestamp` без зоны (tasks, comments, task_assignees) хранят UTC —
 *    день по Душанбе: `x AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dushanbe'`;
 *  - задачи без встреч (kind='meeting'), без отменённых и без личных (scope='personal');
 *  - каждый метод чтения переживает ошибку источника: warn и пустой ответ.
 * Деструктивного SQL нет: только SELECT, INSERT … ON CONFLICT и точечные UPDATE своих таблиц
 * (v3: удаление этапа схемы отвязывает его задачи — DELETE строк game_task_links, задачи CRM целы).
 * Цифры зданий от заявок и мэра (05.12.2026) пишутся в транзакции с блокировкой строки
 * game_settings 'world' (SELECT … FOR UPDATE): два одобрения разом не теряют друг друга.
 */
import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { DEV_PROJECT_TYPES } from '../../common/sales-segment';
import { GOAL_XP_CAPS, GOAL_XP_MONTH_CAP } from './game-defaults';
import { eventCoins, normalizeStoredTowns, withBuildingFact } from './game-views';
import type { BusinessDoneRow, FactRequestRow, FounderActionRow, PropMark, WeekTaskRow } from './game-views';
import type { GameEventKind } from './game.entity';
import type { NpcLook, Town } from './game.types';

const TZ = 'Asia/Dushanbe';
const DAY = (expr: string) => `((${expr}) AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}')::date`;
const NOW_UTC = `(now() AT TIME ZONE 'UTC')`;
const MAX_ROWS = 20000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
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
/** Связь задачи с бизнесом: проект и его тип, закрепление в «Игре». */
const BIZ_JOINS = (alias: string) => `
  LEFT JOIN projects pr ON pr.id = ${alias}."projectId"
  LEFT JOIN game_task_links l ON l."taskId" = ${alias}.id`;

// ─── Формы ──────────────────────────────────────────────────────────────

/** Отметки разовых правок карты сервером (game_settings.world). */
const WORLD_FLAGS = {
  crmAutoAt: 'crmAutoAt', factsCleanAt: 'factsCleanAt', startupsV2At: 'startupsV2At',
  startupsV3At: 'startupsV3At', season1At: 'season1At', noMoneyAt: 'noMoneyAt',
} as const;
export type WorldFlag = keyof typeof WORLD_FLAGS;

export interface UserStateRow {
  userId: string;
  chests: Record<string, any>;
  decorations: string[];
  restoreUsedAt: string | null;
  look: (Partial<NpcLook> & { gender?: 'm' | 'f' }) | null;
  lastLevel: number | null;
  /** v3: отметки свойств основателем. */
  props?: Record<string, PropMark> | null;
}

export interface XpEventRow {
  userId: string;
  kind: string;
  amount: number;
  /** День события по Душанбе. */
  day: string;
  /** v3.1: монеты за событие (за результат в срок, eventCoins); нет — 0. Опыт (amount) — только для уровня. */
  coins?: number;
  /** v3.1: момент события (ISO) — для «последних поступлений» монет. */
  at?: string;
  /** v3.1: подпись поступления («выезд снят по плану»); нет — по виду события. */
  text?: string;
}

export interface GameEventView {
  id: string;
  userId: string | null;
  userName: string | null;
  actorId: string | null;
  actorName: string | null;
  kind: GameEventKind;
  amount: number;
  text: string | null;
  meta: Record<string, any>;
  createdAt: string;
}

/** Открытая задача человека (пара «задача — исполнитель», его шаг не закрыт). */
export interface OpenTaskRow {
  uid: string;
  taskId: string;
  title: string;
  status: 'new' | 'in_progress';
  deadlineDay: string | null;
  overdue: boolean;
  projectId: string | null;
  projectType: string | null;
  linkTown: string | null;
}

/** Задача CRM, закреплённая за зданием и ещё не закрытая (WorldView.towns[].jobs). */
export interface JobRow {
  taskId: string;
  townId: string;
  buildingId: string;
  amount: number;
  unit: 'h' | 'd';
  units: number;
  title: string;
  assigneeId: string | null;
  deadlineAt: string | null;
  late: boolean;
}

export interface CrmProjectRow {
  id: string;
  name: string;
  projectType: string | null;
  archived: boolean;
}

/** Сколько «домов» у человека по каждому виду — одним SQL на всех. */
export interface HouseCountRow {
  smm: number;
  dev: number;
  sales: number;
  prep: number;
  tasks: number;
}

export interface TargetUser {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  isBlocked: boolean;
}

@Injectable()
export class GameStoreService {
  private readonly logger = new Logger(GameStoreService.name);

  // v3.1: денег в игре нет — «Финансы» не читаются и не пишутся (зависимость убрана).
  constructor(private ds: DataSource) {}

  private async safe<T>(what: string, fallback: T, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e: any) {
      this.logger.warn(`game store: ${what} failed: ${String(e?.message || e).slice(0, 200)}`);
      return fallback;
    }
  }

  // ── Настройки ─────────────────────────────────────────────────────────

  /** Все ключи game_settings разом: { world, citadel, start }. Нет записей — пусто;
   *  сбой чтения — null (разовые правки сервера тогда не запускаются: не затереть настройки). */
  async settings(keys: string[]): Promise<Record<string, any> | null> {
    return this.safe('settings', null as Record<string, any> | null, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT key, value FROM game_settings WHERE key = ANY($1::text[])`, [keys]);
      return Object.fromEntries(rows.map(r => [String(r.key), r.value]));
    });
  }

  /** Записать ключ настроек (ошибка записи — наверх: основатель должен её увидеть). */
  async saveSetting(key: string, value: unknown): Promise<void> {
    await this.ds.query(
      `INSERT INTO game_settings (key, value, "updatedAt") VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`,
      [key, JSON.stringify(value ?? {})],
    );
  }

  /**
   * Автоподбор проектов CRM сохраняет карту, только если основатель её ещё не
   * сохранял (нет отметки crmAutoAt): гонка с PUT /game/world не затрёт его карту.
   */
  async saveAutoWorld(value: unknown, flag: WorldFlag = 'crmAutoAt'): Promise<void> {
    // Разовые правки карты сервером: пишем, только если отметки ещё нет —
    // сохранение основателя (PUT /game/world ставит все отметки) не затирается.
    const col = WORLD_FLAGS[flag];
    await this.ds.query(
      `INSERT INTO game_settings (key, value, "updatedAt") VALUES ('world', $1::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()
        WHERE game_settings.value->>'${col}' IS NULL`,
      [JSON.stringify(value ?? {})],
    );
  }

  /**
   * 05.12.2026, «сезон с нуля» — один раз (отметка season1At в карте): дата начала игры
   * не раньше startDate (раньше или нет — пишем startDate), уровень Цитадели — level.
   * Точечно по полям jsonb, без чтения: сбой чтения настроек не затрёт счёт фонда.
   */
  async seasonReset(startDate: string, citadelLevel: number): Promise<void> {
    await this.ds.query(
      `INSERT INTO game_settings (key, value, "updatedAt") VALUES ('start', jsonb_build_object('startDate', $1::text), now())
       ON CONFLICT (key) DO UPDATE
         SET value = COALESCE(game_settings.value, '{}'::jsonb) || jsonb_build_object('startDate', $1::text), "updatedAt" = now()
        WHERE COALESCE(game_settings.value->>'startDate', '') < $1::text`,
      [startDate],
    );
    await this.ds.query(
      `UPDATE game_settings SET value = jsonb_set(value, '{level}', to_jsonb($1::int)), "updatedAt" = now()
        WHERE key = 'citadel' AND jsonb_typeof(value) = 'object'`,
      [citadelLevel],
    );
  }

  // ── Состояние игрока ──────────────────────────────────────────────────

  async userStates(userIds: string[]): Promise<Record<string, UserStateRow>> {
    const ids = uniq(userIds);
    if (!ids.length) return {};
    return this.safe('userStates', {} as Record<string, UserStateRow>, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT "userId"::text AS "userId", chests, decorations, "restoreUsedAt", look, "lastLevel", to_jsonb(s) -> 'props' AS props
           FROM game_user_state s WHERE "userId"::text = ANY($1::text[])`,
        [ids],
      );
      return Object.fromEntries(rows.map(r => [r.userId, {
        userId: r.userId,
        chests: r.chests && typeof r.chests === 'object' ? r.chests : {},
        decorations: Array.isArray(r.decorations) ? r.decorations.map(String) : [],
        restoreUsedAt: iso(r.restoreUsedAt),
        look: r.look && typeof r.look === 'object' ? r.look : null,
        lastLevel: r.lastLevel === null || r.lastLevel === undefined ? null : num(r.lastLevel),
        props: r.props && typeof r.props === 'object' && !Array.isArray(r.props) ? r.props : null,
      }]));
    });
  }

  private ensureState(userId: string): Promise<unknown> {
    return this.ds.query(
      `INSERT INTO game_user_state ("userId") VALUES ($1) ON CONFLICT ("userId") DO NOTHING`, [userId]);
  }

  /**
   * Запомнить уровень. 'init' — первый раз (без поздравления), 'up' — вырос
   * (поздравить), 'same' — не изменился. Каждый UPDATE атомарен: две вкладки
   * разом не поздравят дважды.
   */
  async markLevel(userId: string, level: number): Promise<'init' | 'up' | 'same'> {
    return this.safe('markLevel', 'same' as 'init' | 'up' | 'same', async () => {
      await this.ensureState(userId);
      const init: any[] = await this.ds.query(
        `UPDATE game_user_state SET "lastLevel" = $2, "updatedAt" = now()
          WHERE "userId" = $1 AND "lastLevel" IS NULL RETURNING "userId"`, [userId, level]);
      if (rowsOf(init).length) return 'init';
      const up: any[] = await this.ds.query(
        `UPDATE game_user_state SET "lastLevel" = $2, "updatedAt" = now()
          WHERE "userId" = $1 AND "lastLevel" < $2 RETURNING "userId"`, [userId, level]);
      if (rowsOf(up).length) return 'up';
      // Уровень стал ниже (новый сезон, 05.12.2026, или основатель сдвинул дату начала) —
      // запомнить молча, чтобы следующий рост снова поздравил.
      await this.ds.query(
        `UPDATE game_user_state SET "lastLevel" = $2, "updatedAt" = now()
          WHERE "userId" = $1 AND "lastLevel" > $2`, [userId, level]);
      return 'same';
    });
  }

  /** Открыть сундук дня: атомарно, только если сегодня ещё не открыт. false — уже открыт. */
  async openChest(userId: string, day: string, decoration: string): Promise<boolean> {
    await this.ensureState(userId);
    const r: any[] = await this.ds.query(
      `UPDATE game_user_state
          SET chests = COALESCE(chests, '{}'::jsonb) || jsonb_build_object($2::text, true),
              decorations = COALESCE(decorations, '[]'::jsonb) || jsonb_build_array($3::text),
              "updatedAt" = now()
        WHERE "userId" = $1 AND NOT jsonb_exists(COALESCE(chests, '{}'::jsonb), $2::text)
        RETURNING "userId"`,
      [userId, day, decoration],
    );
    return rowsOf(r).length > 0;
  }

  // ── События ───────────────────────────────────────────────────────────

  async addEvent(e: { userId: string | null; actorId: string | null; kind: GameEventKind; amount?: number | null; text?: string | null; meta?: Record<string, any> }): Promise<void> {
    await this.ds.query(
      `INSERT INTO game_events ("userId", "actorId", kind, amount, text, meta) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [e.userId, e.actorId, e.kind, e.amount ?? null, e.text ? String(e.text).slice(0, 300) : null, JSON.stringify(e.meta || {})],
    );
  }

  /**
   * Опыт из событий (звезда, сундук, заявки, ремесло, цели) с дня fromIso — массово по людям.
   * v3 (ревью): «Личное развитие» (game-goals) — с лимитами против накрутки самоотметками:
   * отметка (dev_checkin) — опыт не больше 1 раза в день; цель выполнена (dev_done) — только
   * цель от 14 дней и не больше 1 в неделю.
   */
  async xpEvents(userIds: string[], fromIso: string): Promise<XpEventRow[]> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(fromIso)) return [];
    return this.safe('xpEvents', [] as XpEventRow[], async () => {
      const day = `("createdAt" AT TIME ZONE '${TZ}')::date`;
      const rows: any[] = await this.ds.query(
        `WITH ev AS (
           SELECT "userId"::text AS uid, kind, COALESCE(amount, 0)::float AS amount, ${day} AS d, "createdAt", meta
             FROM game_events
            WHERE "userId"::text = ANY($1::text[])
              AND kind IN ('praise', 'chest', 'result', 'craft', 'goal', 'dev_checkin', 'dev_done')
              AND ${day} >= $2::date
            LIMIT ${MAX_ROWS}
         )
         SELECT uid, kind, amount, to_char(d, 'YYYY-MM-DD') AS day, "createdAt" AS at,
                meta->>'kind' AS sub, meta->>'devStage' AS stage FROM ev
          WHERE kind NOT IN ('dev_checkin', 'dev_done')
         UNION ALL
         SELECT * FROM (
           SELECT DISTINCT ON (uid, d) uid, kind, LEAST(amount, ${GOAL_XP_CAPS.checkin})::float AS amount, to_char(d, 'YYYY-MM-DD') AS day,
                  "createdAt" AS at, NULL::text AS sub, NULL::text AS stage
             FROM ev WHERE kind = 'dev_checkin' ORDER BY uid, d, "createdAt"
         ) c
         UNION ALL
         SELECT * FROM (
           SELECT DISTINCT ON (uid, date_trunc('week', d)) uid, kind, LEAST(amount, ${GOAL_XP_CAPS.done})::float AS amount,
                  to_char(d, 'YYYY-MM-DD') AS day, "createdAt" AS at, NULL::text AS sub, NULL::text AS stage
             FROM ev
            WHERE kind = 'dev_done'
              AND (CASE WHEN COALESCE(meta->>'targetDays', '') ~ '^[0-9]{1,4}$' THEN (meta->>'targetDays')::int ELSE 0 END) >= ${GOAL_XP_CAPS.doneMinDays}
            ORDER BY uid, date_trunc('week', d), "createdAt"
         ) w`,
        [ids, fromIso],
      );
      return rows.map(r => {
        const at = r.at instanceof Date ? r.at.toISOString() : r.at ? String(r.at) : undefined;
        return {
          userId: r.uid, kind: r.kind, amount: num(r.amount), day: r.day,
          coins: eventCoins({ kind: r.kind, amount: num(r.amount), sub: r.sub ?? null, stage: r.stage ?? null }),
          ...(at ? { at } : {}),
        };
      });
    });
  }

  /** События с именами: лента города (kinds) или похвала одного человека (userId). */
  async events(opts: { kinds: GameEventKind[]; userId?: string; limit?: number; fromIso?: string }): Promise<GameEventView[]> {
    const limit = Math.max(1, Math.min(100, Math.floor(Number(opts.limit) || 20)));
    return this.safe('events', [] as GameEventView[], async () => {
      const params: any[] = [opts.kinds];
      let byUser = '';
      if (opts.userId) {
        params.push(opts.userId);
        byUser = `AND e."userId"::text = $${params.length}`;
      }
      // Лента сезона (05.12.2026): события до даты начала игры не показываем.
      if (isDay(opts.fromIso)) {
        params.push(opts.fromIso);
        byUser += ` AND (e."createdAt" AT TIME ZONE '${TZ}')::date >= $${params.length}::date`;
      }
      const rows: any[] = await this.ds.query(
        `SELECT e.id::text AS id, e."userId"::text AS "userId", u.name AS "userName",
                e."actorId"::text AS "actorId", a.name AS "actorName", e.kind,
                COALESCE(e.amount, 0)::float AS amount, e.text, e.meta, e."createdAt"
           FROM game_events e
           LEFT JOIN users u ON u.id = e."userId"
           LEFT JOIN users a ON a.id = e."actorId"
          WHERE e.kind = ANY($1::text[]) ${byUser}
          ORDER BY e."createdAt" DESC
          LIMIT ${limit}`,
        params,
      );
      return rows.map(r => ({
        id: r.id, userId: r.userId ?? null, userName: r.userName ?? null, actorId: r.actorId ?? null,
        actorName: r.actorName ?? null, kind: r.kind, amount: num(r.amount), text: r.text ?? null,
        meta: r.meta && typeof r.meta === 'object' ? r.meta : {}, createdAt: iso(r.createdAt) || new Date(0).toISOString(),
      }));
    });
  }

  // ── Задачи, закреплённые за зданиями ─────────────────────────────────

  async jobs(): Promise<JobRow[]> {
    return this.safe('jobs', [] as JobRow[], async () => {
      const rows: any[] = await this.ds.query(
        `SELECT l."taskId"::text AS "taskId", l."townId", l."buildingId", l.amount::float AS amount, l.unit,
                l.units::float AS units, t.title, t."assigneeId"::text AS "assigneeId",
                (t.deadline AT TIME ZONE 'UTC') AS "deadlineAt",
                (t.deadline IS NOT NULL AND t.deadline < ${NOW_UTC}) AS late
           FROM game_task_links l
           JOIN tasks t ON t.id = l."taskId"
          WHERE t.status::text IN ('new', 'in_progress')
          ORDER BY t.deadline ASC NULLS LAST, l."createdAt" ASC
          LIMIT 2000`,
      );
      return rows.map(r => ({
        taskId: r.taskId, townId: r.townId, buildingId: r.buildingId, amount: num(r.amount),
        unit: r.unit === 'd' ? 'd' : 'h', units: num(r.units), title: r.title ?? '',
        assigneeId: r.assigneeId ?? null, deadlineAt: iso(r.deadlineAt), late: !!r.late,
      }));
    });
  }

  async addLink(l: { taskId: string; townId: string; buildingId: string; amount: number; unit: 'h' | 'd'; units: number }): Promise<void> {
    await this.ds.query(
      `INSERT INTO game_task_links ("taskId", "townId", "buildingId", amount, unit, units)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT ("taskId") DO UPDATE SET "townId" = EXCLUDED."townId", "buildingId" = EXCLUDED."buildingId",
         amount = EXCLUDED.amount, unit = EXCLUDED.unit, units = EXCLUDED.units`,
      [l.taskId, l.townId, l.buildingId, l.amount, l.unit, l.units],
    );
  }

  // ── Проекты CRM ───────────────────────────────────────────────────────

  async crmProjects(): Promise<CrmProjectRow[]> {
    return this.safe('crmProjects', [] as CrmProjectRow[], async () => {
      const rows: any[] = await this.ds.query(
        `SELECT id::text AS id, name, "projectType" AS "projectType",
                (COALESCE("isArchived", false) OR status::text = 'archived') AS archived
           FROM projects ORDER BY name LIMIT 5000`,
      );
      return rows.map(r => ({ id: r.id, name: r.name ?? '', projectType: r.projectType ?? null, archived: !!r.archived }));
    });
  }

  // ── Фокус основателя: массовые факты ──────────────────────────────────

  /**
   * Задачи недели [from, to] по людям: закрытые в эти дни и открытые со сроком в
   * эти дни. Исполнитель — основной и каждый из очереди. Один SQL на всю команду.
   */
  async weekTasks(fromIso: string, toIso: string): Promise<WeekTaskRow[]> {
    if (!isDay(fromIso) || !isDay(toIso) || fromIso > toIso) return [];
    return this.safe('weekTasks', [] as WeekTaskRow[], async () => {
      const rows: any[] = await this.ds.query(
        `WITH wt AS (
           SELECT t.id, t."assigneeId", t."projectId", t.status::text AS status
             FROM tasks t
            WHERE t.status::text <> 'cancelled'
              AND COALESCE(t.kind, 'task') <> 'meeting'
              AND COALESCE(t.scope::text, '') <> 'personal'
              -- Копии публикаций из контент-плана — не задачи (17.12.2026):
              -- теперь они закрываются вместе с публикацией и иначе пошли бы сюда.
              AND NOT EXISTS (SELECT 1 FROM content_plan_items cpx WHERE cpx."taskId" = t.id)
              AND ((t.status::text = 'done'
                    AND ${DAY('COALESCE(t."completedAt", t."reviewedAt", t."updatedAt")')} BETWEEN $1::date AND $2::date)
                OR (t.status::text <> 'done' AND t.deadline IS NOT NULL
                    AND ${DAY('t.deadline')} BETWEEN $1::date AND $2::date))
         ), pairs AS (
           SELECT wt.id AS tid, wt."assigneeId"::text AS uid FROM wt WHERE wt."assigneeId" IS NOT NULL
           UNION
           SELECT ta."taskId", ta."userId"::text FROM task_assignees ta JOIN wt ON wt.id = ta."taskId"
         )
         SELECT p.uid, wt.id::text AS "taskId", wt."projectId"::text AS "projectId",
                pr."projectType" AS "projectType", l."townId" AS "linkTown", (wt.status = 'done') AS done
           FROM pairs p
           JOIN wt ON wt.id = p.tid
           ${BIZ_JOINS('wt')}
          LIMIT ${MAX_ROWS}`,
        [fromIso, toIso],
      );
      return rows.map(r => ({
        uid: String(r.uid), taskId: r.taskId, projectId: r.projectId ?? null, projectType: r.projectType ?? null,
        linkTown: r.linkTown ?? null, done: !!r.done,
      }));
    });
  }

  /**
   * Движение бизнесов: закрытые задачи (уровень задачи, не пары) по проектам и
   * закреплениям — сколько за неделю [w1From, w1To], за прошлую [w0From, w0To] и
   * последний день закрытия (не позже w1To).
   */
  async businessDone(w1From: string, w1To: string, w0From: string, w0To: string): Promise<BusinessDoneRow[]> {
    if (![w1From, w1To, w0From, w0To].every(isDay)) return [];
    return this.safe('businessDone', [] as BusinessDoneRow[], async () => {
      const rows: any[] = await this.ds.query(
        `WITH d AS (
           SELECT t.id, t."projectId",
                  ${DAY('COALESCE(t."completedAt", t."reviewedAt", t."updatedAt")')} AS day
             FROM tasks t
            WHERE t.status::text = 'done'
              AND COALESCE(t.kind, 'task') <> 'meeting'
              AND COALESCE(t.scope::text, '') <> 'personal'
              -- Копии публикаций — не задачи (17.12.2026), см. weekTasks.
              AND NOT EXISTS (SELECT 1 FROM content_plan_items cpx WHERE cpx."taskId" = t.id)
              AND (t."projectId" IS NOT NULL OR EXISTS (SELECT 1 FROM game_task_links gl WHERE gl."taskId" = t.id))
         )
         SELECT d."projectId"::text AS "projectId", pr."projectType" AS "projectType", l."townId" AS "linkTown",
                COUNT(*) FILTER (WHERE d.day BETWEEN $1::date AND $2::date)::int AS "doneWeek",
                COUNT(*) FILTER (WHERE d.day BETWEEN $3::date AND $4::date)::int AS "doneLastWeek",
                to_char(MAX(d.day), 'YYYY-MM-DD') AS "lastDay"
           FROM d
           ${BIZ_JOINS('d')}
          WHERE d.day <= $2::date
          GROUP BY 1, 2, 3
          LIMIT ${MAX_ROWS}`,
        [w1From, w1To, w0From, w0To],
      );
      return rows.map(r => ({
        projectId: r.projectId ?? null, projectType: r.projectType ?? null, linkTown: r.linkTown ?? null,
        doneWeek: num(r.doneWeek), doneLastWeek: num(r.doneLastWeek), lastDay: r.lastDay ?? null,
      }));
    });
  }

  /**
   * Действия основателя по бизнесам с дня fromIso (для очков недели и «N дней без
   * внимания»): поставленные им задачи, его комментарии к задачам, встречи с его
   * участием, приоритеты недели «Кабинета CEO» с задачей. Только задачи с проектом
   * или закреплением в «Игре» — остальное ни к какому бизнесу не относится.
   * Четыре запроса разом; сбой одного (нет таблицы) не роняет остальные.
   */
  async founderActions(founderId: string, fromIso: string): Promise<FounderActionRow[]> {
    if (!founderId || !isDay(fromIso)) return [];
    const biz = `(t."projectId" IS NOT NULL OR l."taskId" IS NOT NULL)`;
    const sel = (kind: string, dayExpr: string) =>
      `SELECT '${kind}' AS kind, t."projectId"::text AS "projectId", pr."projectType" AS "projectType",
              l."townId" AS "linkTown", to_char(${dayExpr}, 'YYYY-MM-DD') AS day`;
    const run = (what: string, sql: string) => this.safe(`founderActions ${what}`, [] as any[], () => this.ds.query(sql, [founderId, fromIso]));
    const [tasks, comments, meetings, priorities] = await Promise.all([
      run('tasks', `${sel('task', DAY('t."createdAt"'))}
          FROM tasks t ${BIZ_JOINS('t')}
         WHERE t."createdById"::text = $1
           AND COALESCE(t.kind, 'task') <> 'meeting'
           AND COALESCE(t.scope::text, '') <> 'personal'
           AND t."createdAt" >= ($2::date - 1)::timestamp
           AND ${biz}
         LIMIT 5000`),
      run('comments', `${sel('comment', DAY('c."createdAt"'))}
          FROM comments c
          JOIN tasks t ON t.id = c."taskId" ${BIZ_JOINS('t')}
         WHERE c."authorId"::text = $1
           AND c."createdAt" >= ($2::date - 1)::timestamp
           AND COALESCE(t.scope::text, '') <> 'personal'
           AND ${biz}
         LIMIT 5000`),
      run('meetings', `${sel('meeting', DAY('t.deadline'))}
          FROM tasks t ${BIZ_JOINS('t')}
         WHERE t.kind = 'meeting' AND t.status::text <> 'cancelled'
           AND COALESCE(t.scope::text, '') <> 'personal'
           AND t.deadline IS NOT NULL AND t.deadline >= ($2::date - 1)::timestamp
           AND (t."createdById"::text = $1 OR t."assigneeId"::text = $1
                OR EXISTS (SELECT 1 FROM task_assignees x WHERE x."taskId" = t.id AND x."userId"::text = $1))
           AND ${biz}
         LIMIT 5000`),
      run('priorities', `${sel('priority', 'w."weekStart"')}
          FROM ceo_week_priorities p
          JOIN ceo_weeks w ON w.id = p."weekId"
          JOIN tasks t ON t.id = p."taskId" ${BIZ_JOINS('t')}
         WHERE w."userId"::text = $1 AND w."weekStart" >= ($2::date - 7)
           AND ${biz}
         LIMIT 5000`),
    ]);
    return [...tasks, ...comments, ...meetings, ...priorities].map((r: any) => ({
      kind: r.kind, projectId: r.projectId ?? null, projectType: r.projectType ?? null,
      linkTown: r.linkTown ?? null, day: r.day,
    }));
  }

  /** Открытые задачи многих людей одним SQL (правила как GameDataService.openTasks). */
  async openTasksMany(userIds: string[]): Promise<Record<string, OpenTaskRow[]> | null> {
    const ids = uniq(userIds);
    if (!ids.length) return {};
    return this.safe('openTasksMany', null as Record<string, OpenTaskRow[]> | null, async () => {
      const rows: any[] = await this.ds.query(
        `WITH op AS (
           SELECT t.id, t.title, t.status::text AS status, t.deadline, t."projectId", t."assigneeId"
             FROM tasks t
            WHERE t.status::text IN ('new', 'in_progress')
              AND COALESCE(t.kind, 'task') <> 'meeting'
              AND COALESCE(t.scope::text, '') <> 'personal'
         ), pairs AS (
           SELECT op.id AS tid, op."assigneeId"::text AS uid FROM op
            WHERE op."assigneeId" IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM task_assignees x
                               WHERE x."taskId" = op.id AND x."userId"::text = op."assigneeId"::text)
           UNION
           SELECT ta."taskId", ta."userId"::text FROM task_assignees ta JOIN op ON op.id = ta."taskId"
            WHERE NOT ta."isDone"
         )
         SELECT p.uid, op.id::text AS "taskId", op.title, op.status,
                to_char(${DAY('op.deadline')}, 'YYYY-MM-DD') AS "deadlineDay",
                (op.deadline IS NOT NULL AND op.deadline < ${NOW_UTC}) AS overdue,
                op."projectId"::text AS "projectId", pr."projectType" AS "projectType", l."townId" AS "linkTown"
           FROM pairs p
           JOIN op ON op.id = p.tid
           ${BIZ_JOINS('op')}
          WHERE p.uid = ANY($1::text[])
          LIMIT ${MAX_ROWS}`,
        [ids],
      );
      const out: Record<string, OpenTaskRow[]> = Object.fromEntries(ids.map(id => [id, [] as OpenTaskRow[]]));
      for (const r of rows) {
        out[String(r.uid)]?.push({
          uid: String(r.uid), taskId: r.taskId, title: r.title ?? '',
          status: r.status === 'in_progress' ? 'in_progress' : 'new',
          deadlineDay: r.deadlineDay ?? null, overdue: !!r.overdue,
          projectId: r.projectId ?? null, projectType: r.projectType ?? null, linkTown: r.linkTown ?? null,
        });
      }
      return out;
    });
  }

  /** Сколько «домов» у каждого (по виду) — одним SQL: СММ-проекты, dev-проекты,
   *  лиды в работе, проекты с карточками съёмки/монтажа месяца, проекты открытых задач. */
  async houseCounts(userIds: string[], monthFrom: string, monthTo: string): Promise<Record<string, HouseCountRow>> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(monthFrom) || !isDay(monthTo)) return {};
    return this.safe('houseCounts', {} as Record<string, HouseCountRow>, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT u.uid,
                (SELECT COUNT(*) FROM projects p
                  WHERE p."projectType" = 'SMM' AND p."isArchived" = false AND p.status::text <> 'archived'
                    AND COALESCE(p."isOneOffSystem", false) = false
                    AND jsonb_exists(COALESCE(p."smmData"->'smmSpecialistIds', '[]'::jsonb), u.uid))::int AS smm,
                (SELECT COUNT(*) FROM projects p
                  WHERE p."projectType" = ANY($2::text[]) AND p."isArchived" = false
                    AND p.status::text NOT IN ('archived', 'completed')
                    AND (p."managerId"::text = u.uid
                      OR EXISTS (SELECT 1 FROM project_members pm WHERE pm."projectsId" = p.id AND pm."usersId"::text = u.uid)))::int AS dev,
                (SELECT COUNT(*) FROM client_leads c
                  WHERE c."ownerId"::text = u.uid AND c.status::text NOT IN ('lost', 'won')
                    AND c.base = 'webrand')::int AS sales,
                (SELECT COUNT(DISTINCT ci."projectId") FROM content_plan_items ci
                  WHERE ci."shootForItemId" IS NOT NULL AND ci."assigneeId"::text = u.uid
                    AND ci.status::text <> 'cancelled' AND ci."publishDate" IS NOT NULL
                    AND ci."publishDate"::date BETWEEN $3::date AND $4::date)::int AS prep,
                (SELECT COUNT(DISTINCT t."projectId") FROM tasks t
                  WHERE t.status::text IN ('new', 'in_progress') AND t."projectId" IS NOT NULL
                    AND COALESCE(t.kind, 'task') <> 'meeting'
                    AND COALESCE(t.scope::text, '') <> 'personal'
                    AND (t."assigneeId"::text = u.uid
                      OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta."taskId" = t.id AND ta."userId"::text = u.uid)))::int AS tasks
           FROM unnest($1::text[]) AS u(uid)`,
        [ids, DEV_PROJECT_TYPES, monthFrom, monthTo],
      );
      return Object.fromEntries(rows.map(r => [String(r.uid), {
        smm: num(r.smm), dev: num(r.dev), sales: num(r.sales), prep: num(r.prep), tasks: num(r.tasks),
      }]));
    });
  }

  /** Человек для похвалы и «закрепить». */
  async user(userId: string): Promise<TargetUser | null> {
    const r: any[] = await this.ds.query(
      `SELECT id::text AS id, name, role::text AS role, COALESCE("isActive", false) AS "isActive",
              COALESCE("isBlocked", false) AS "isBlocked"
         FROM users WHERE id::text = $1`, [userId]);
    const u = rowsOf(r)[0];
    return u ? { id: u.id, name: u.name ?? '', role: u.role ?? '', isActive: !!u.isActive, isBlocked: !!u.isBlocked } : null;
  }

  // ── Заявки «сделали результат» (05.12.2026) ──────────────────────────

  private static readonly REQUEST_SELECT = `
    SELECT r.id::text AS id, r."townId", r."buildingId", r."userId"::text AS "userId", u.name AS "userName",
           COALESCE(r.delta, 0)::float AS delta, COALESCE(r.note, '') AS note, r.status, r."createdAt",
           r."decidedAt", d.name AS "decidedByName", r.reason,
           COALESCE(r.kind, 'result') AS kind, COALESCE(r.title, '') AS title, r.link, r."taskId"::text AS "taskId", r.xp
      FROM game_fact_requests r
      LEFT JOIN users u ON u.id = r."userId"
      LEFT JOIN users d ON d.id = r."decidedBy"`;

  private requestRow(r: any): FactRequestRow {
    const status = r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending';
    return {
      id: r.id, townId: String(r.townId), buildingId: String(r.buildingId), userId: r.userId,
      userName: r.userName ?? null, delta: num(r.delta), note: String(r.note || ''), status,
      createdAt: iso(r.createdAt) || new Date(0).toISOString(), decidedAt: iso(r.decidedAt),
      decidedByName: r.decidedByName ?? null, reason: r.reason ?? null,
      kind: r.kind === 'learning' || r.kind === 'idea' ? r.kind : 'result',
      title: String(r.title || ''), link: r.link ?? null, taskId: r.taskId ?? null,
      xp: r.xp === null || r.xp === undefined ? null : num(r.xp),
    };
  }

  async createFactRequest(r: {
    townId: string; buildingId: string; userId: string; delta: number; note: string;
    kind?: 'result' | 'learning' | 'idea'; title?: string; link?: string | null;
  }): Promise<FactRequestRow> {
    const ins: any[] = await this.ds.query(
      `INSERT INTO game_fact_requests ("townId", "buildingId", "userId", delta, note, kind, title, link)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::text AS id`,
      [r.townId, r.buildingId, r.userId, r.delta, r.note.slice(0, 300), r.kind || 'result', String(r.title || '').slice(0, 120),
        r.link ? r.link.slice(0, 500) : null],
    );
    const id = rowsOf(ins)[0]?.id;
    const row = id ? await this.factRequest(id) : null;
    if (!row) throw new Error('game request insert failed');
    return row;
  }

  async factRequest(id: string): Promise<FactRequestRow | null> {
    const r: any[] = await this.ds.query(`${GameStoreService.REQUEST_SELECT} WHERE r.id::text = $1`, [id]);
    const row = rowsOf(r)[0];
    return row ? this.requestRow(row) : null;
  }

  /** Заявки: свои за N дней (userId + sinceDays) или ждущие решения (status) по бизнесам (townIds). */
  async factRequests(opts: { userId?: string; sinceDays?: number; status?: 'pending' | 'approved'; townIds?: string[]; kinds?: string[] }): Promise<FactRequestRow[]> {
    return this.safe('factRequests', [] as FactRequestRow[], async () => {
      const where: string[] = [];
      const params: any[] = [];
      if (opts.userId) {
        params.push(opts.userId);
        where.push(`r."userId"::text = $${params.length}`);
      }
      if (opts.sinceDays && opts.sinceDays > 0) {
        params.push(Math.floor(opts.sinceDays));
        where.push(`r."createdAt" >= now() - make_interval(days => $${params.length}::int)`);
      }
      if (opts.status) {
        params.push(opts.status);
        where.push(`r.status = $${params.length}`);
      }
      if (opts.townIds) {
        if (!opts.townIds.length) return [];
        params.push(opts.townIds);
        where.push(`r."townId" = ANY($${params.length}::text[])`);
      }
      if (opts.kinds?.length) {
        params.push(opts.kinds);
        where.push(`COALESCE(r.kind, 'result') = ANY($${params.length}::text[])`);
      }
      const rows: any[] = await this.ds.query(
        `${GameStoreService.REQUEST_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY r."createdAt" DESC LIMIT 200`,
        params,
      );
      return rows.map(r => this.requestRow(r));
    });
  }

  /** Строка 'world' под блокировкой транзакции; нет строки — пишем fallback (карта из config). */
  private async lockWorld(m: EntityManager, fallback: unknown): Promise<any> {
    const sel = `SELECT value FROM game_settings WHERE key = 'world' FOR UPDATE`;
    let w = rowsOf(await m.query(sel))[0];
    if (!w && fallback) {
      await m.query(
        `INSERT INTO game_settings (key, value, "updatedAt") VALUES ('world', $1::jsonb, now()) ON CONFLICT (key) DO NOTHING`,
        [JSON.stringify(fallback)]);
      w = rowsOf(await m.query(sel))[0];
    }
    return w?.value ?? null;
  }

  /**
   * Одобрить заявку атомарно: заявка (FOR UPDATE, только pending) → карта 'world'
   * (FOR UPDATE) → fact += delta → статус → событие 'result' с опытом автору.
   */
  async approveFactRequest(
    id: string, deciderId: string, xp: number, text: string, fallbackWorld: unknown,
  ): Promise<'ok' | 'not_found' | 'decided' | 'no_building'> {
    return this.ds.transaction(async m => {
      const req = rowsOf(await m.query(
        `SELECT "townId", "buildingId", "userId"::text AS "userId", COALESCE(delta, 0)::float AS delta, status,
                COALESCE(kind, 'result') AS kind
           FROM game_fact_requests WHERE id::text = $1 FOR UPDATE`, [id]))[0];
      if (!req) return 'not_found' as const;
      if (req.status !== 'pending') return 'decided' as const;
      // v3: здание растёт только у «сделали результат»; «изучил» и «идея» — запись в летописи.
      if (req.kind === 'result' || (req.buildingId && num(req.delta) > 0)) {
        const next = withBuildingFact(await this.lockWorld(m, fallbackWorld), req.townId, req.buildingId, { add: num(req.delta) });
        if (!next) return 'no_building' as const;
        await m.query(`UPDATE game_settings SET value = $1::jsonb, "updatedAt" = now() WHERE key = 'world'`, [JSON.stringify(next)]);
      }
      await m.query(
        `UPDATE game_fact_requests SET status = 'approved', "decidedBy" = $2, "decidedAt" = now(), xp = $3 WHERE id::text = $1`,
        [id, deciderId, Math.round(xp)]);
      await m.query(
        `INSERT INTO game_events ("userId", "actorId", kind, amount, text, meta) VALUES ($1, $2, 'result', $3, $4, $5::jsonb)`,
        [req.userId, deciderId, xp, String(text || '').slice(0, 300),
          JSON.stringify({ requestId: id, townId: req.townId, buildingId: req.buildingId, delta: num(req.delta), kind: req.kind })]);
      return 'ok' as const;
    });
  }

  /** v3: задача CRM, созданная из одобренной идеи. */
  async setRequestTask(id: string, taskId: string): Promise<void> {
    await this.ds.query(`UPDATE game_fact_requests SET "taskId" = $2 WHERE id::text = $1`, [id, taskId]);
  }

  /** v3: сколько одобренных заявок вида kind с опытом > 0 у автора с дня fromIso (лимит недели). */
  async approvedWithXp(userId: string, kind: string, fromIso: string): Promise<number> {
    if (!isDay(fromIso)) return 0;
    const r: any[] = await this.ds.query(
      `SELECT COUNT(*)::int AS n FROM game_fact_requests
        WHERE "userId"::text = $1 AND COALESCE(kind, 'result') = $2 AND status = 'approved' AND COALESCE(xp, 0) > 0
          AND ("decidedAt" AT TIME ZONE '${TZ}')::date >= $3::date`, [userId, kind, fromIso]);
    return num(rowsOf(r)[0]?.n);
  }

  /**
   * v3: «золото» клана — результаты бизнесов (штуки): одобренные заявки любого вида +
   * этапы, дошедшие до плана месяца (game_events kind 'goal'), с дня fromIso; всего и за 30 дней.
   */
  async gold(fromIso: string): Promise<{ total: number; last30: number } | null> {
    if (!isDay(fromIso)) return null;
    return this.safe('gold', null as { total: number; last30: number } | null, async () => {
      const r: any[] = await this.ds.query(
        `WITH x AS (
           SELECT ("decidedAt" AT TIME ZONE '${TZ}')::date AS day FROM game_fact_requests
            WHERE status = 'approved' AND "decidedAt" IS NOT NULL
              -- «изучил» и «идея» сверх недельного лимита (опыт 0) золото не дают (ревью)
              AND (COALESCE(kind, 'result') = 'result' OR COALESCE(xp, 0) > 0)
           UNION ALL
           SELECT ("createdAt" AT TIME ZONE '${TZ}')::date FROM game_events WHERE kind = 'goal'
         )
         SELECT COUNT(*) FILTER (WHERE day >= $1::date)::int AS total,
                COUNT(*) FILTER (WHERE day >= $1::date AND day > (now() AT TIME ZONE '${TZ}')::date - 30)::int AS last30
           FROM x`, [fromIso]);
      const row = rowsOf(r)[0];
      return { total: num(row?.total), last30: num(row?.last30) };
    });
  }

  /**
   * v3: этапы бизнеса, дошедшие до плана месяца — событие goal один раз на здание и месяц
   * (ключ в meta; уникальный индекс + ON CONFLICT — параллельные запросы не задвоят). Опыт —
   * мэру бизнеса (нет мэра — без опыта), не больше GOAL_XP_MONTH_CAP целей с опытом в месяц
   * (meta.ym); сверх лимита — событие без опыта (золото клану есть). Возвращает, сколько добавлено.
   */
  async ensureGoals(items: { key: string; userId: string | null; xp: number; text: string; meta: Record<string, any> }[]): Promise<number> {
    let added = 0;
    for (const it of items) {
      const r: any[] = await this.ds.query(
        `INSERT INTO game_events ("userId", "actorId", kind, amount, text, meta)
         SELECT $1::uuid, NULL, 'goal',
                CASE WHEN $1::uuid IS NULL THEN 0
                     WHEN (SELECT COUNT(*) FROM game_events g
                            WHERE g.kind = 'goal' AND g."userId" = $1::uuid AND COALESCE(g.amount, 0) > 0
                              AND g.meta->>'ym' = $6::text) >= $7::int THEN 0
                     ELSE $2::numeric END,
                $3::varchar, $4::jsonb
          WHERE NOT EXISTS (SELECT 1 FROM game_events WHERE kind = 'goal' AND meta->>'key' = $5::text)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [it.userId, it.userId ? it.xp : 0, it.text.slice(0, 300), JSON.stringify({ ...it.meta, key: it.key }), it.key,
          String(it.meta?.ym ?? ''), GOAL_XP_MONTH_CAP]);
      added += rowsOf(r).length;
    }
    return added;
  }

  /**
   * v3: бонус ремесла один раз на ключ (meta.key) — событие craft (опыт человеку) или метка без
   * человека (userId null, опыт 0: «этот этап проекта уже видели»). Возвращает, сколько добавлено.
   */
  async ensureCraft(items: { key: string; userId: string | null; xp: number; text: string; meta: Record<string, any> }[]): Promise<number> {
    let added = 0;
    for (const it of items) {
      const r: any[] = await this.ds.query(
        `INSERT INTO game_events ("userId", "actorId", kind, amount, text, meta)
         SELECT $1::uuid, NULL, 'craft', $2::numeric, $3::varchar, $4::jsonb
          WHERE NOT EXISTS (SELECT 1 FROM game_events WHERE kind = 'craft' AND meta->>'key' = $5::text)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [it.userId, it.userId ? it.xp : 0, it.text.slice(0, 300), JSON.stringify({ ...it.meta, key: it.key }), it.key]);
      added += rowsOf(r).length;
    }
    return added;
  }

  /** v3: ключи событий craft с префиксом (память бонусов ремесла: какие этапы уже видели). */
  async craftKeys(prefix: string): Promise<Set<string> | null> {
    return this.safe('craftKeys', null as Set<string> | null, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT meta->>'key' AS key FROM game_events WHERE kind = 'craft' AND meta ? 'key' AND meta->>'key' LIKE $1 LIMIT ${MAX_ROWS}`,
        [`${prefix.replace(/[%_\\]/g, '')}%`]);
      return new Set(rowsOf(rows).map(r => String(r.key)));
    });
  }

  /**
   * v3, цели мэра: ручные этапы, у которых в этом месяце (с fromIso) одобрены заявки «сделали
   * результат» — ключ «townId:buildingId» → авторы заявок. Цель по ручной цифре засчитывается,
   * только если факт двигали заявками команды, а не цифрой мэра.
   */
  async approvedResultAuthors(fromIso: string): Promise<Map<string, Set<string>> | null> {
    if (!isDay(fromIso)) return null;
    return this.safe('approvedResultAuthors', null as Map<string, Set<string>> | null, async () => {
      const rows: any[] = await this.ds.query(
        `SELECT "townId" AS t, "buildingId" AS b, "userId"::text AS uid FROM game_fact_requests
          WHERE status = 'approved' AND COALESCE(kind, 'result') = 'result' AND "buildingId" <> ''
            AND COALESCE(delta, 0) > 0 AND "decidedAt" IS NOT NULL
            AND ("decidedAt" AT TIME ZONE '${TZ}')::date >= $1::date
          LIMIT ${MAX_ROWS}`, [fromIso]);
      const out = new Map<string, Set<string>>();
      for (const r of rowsOf(rows)) {
        const k = `${r.t}:${r.b}`;
        if (!out.has(k)) out.set(k, new Set());
        out.get(k)!.add(String(r.uid));
      }
      return out;
    });
  }

  /** v3, мэр: решения по заявкам за 24 часа (по дням решения) с дня fromIso. */
  async quickDecisions(userIds: string[], fromIso: string): Promise<{ userId: string; day: string }[]> {
    const ids = uniq(userIds);
    if (!ids.length || !isDay(fromIso)) return [];
    return this.safe('quickDecisions', [] as { userId: string; day: string }[], async () => {
      const rows: any[] = await this.ds.query(
        `SELECT "decidedBy"::text AS uid, to_char(("decidedAt" AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day
           FROM game_fact_requests
          WHERE "decidedBy"::text = ANY($1::text[]) AND "userId" <> "decidedBy" AND "decidedAt" IS NOT NULL
            AND "decidedAt" - "createdAt" <= interval '24 hours'
            AND ("decidedAt" AT TIME ZONE '${TZ}')::date >= $2::date
          LIMIT ${MAX_ROWS}`, [ids, fromIso]);
      return rows.map(r => ({ userId: r.uid, day: r.day }));
    });
  }

  // ── v3: свойства человека ──────────────────────────────────────────────

  /** Отметки основателя: has true/false — поставить, null — снять (вернуть автоопределение). */
  async setProps(userId: string, items: { id: string; has: boolean | null; note?: string | null }[], by: string): Promise<Record<string, PropMark>> {
    await this.ensureState(userId);
    return this.ds.transaction(async m => {
      const row = rowsOf(await m.query(`SELECT props FROM game_user_state WHERE "userId" = $1 FOR UPDATE`, [userId]))[0];
      const cur: Record<string, PropMark> = row?.props && typeof row.props === 'object' && !Array.isArray(row.props) ? { ...row.props } : {};
      const at = new Date().toISOString();
      for (const it of items) {
        if (it.has === null) {
          delete cur[it.id];
        } else {
          const note = it.note === undefined ? cur[it.id]?.note ?? null : it.note ? String(it.note).slice(0, 120) : null;
          cur[it.id] = { has: !!it.has, note, at, by };
        }
      }
      await m.query(`UPDATE game_user_state SET props = $2::jsonb, "updatedAt" = now() WHERE "userId" = $1`, [userId, JSON.stringify(cur)]);
      return cur;
    });
  }

  // ── v3: схема ↔ город ─────────────────────────────────────────────────

  /**
   * Правка одного бизнеса под блокировкой строки 'world': fn получает текущий город (из базы)
   * и возвращает новый (или бросает ошибку — тогда ничего не пишется). Нет бизнеса — null.
   */
  async mutateTown(townId: string, fn: (town: Town) => Town, fallbackWorld: unknown): Promise<Town | null> {
    return this.ds.transaction(async m => {
      const world = await this.lockWorld(m, fallbackWorld);
      if (!world || !Array.isArray(world.towns)) return null;
      const i = world.towns.findIndex((t: any) => t && t.id === townId);
      if (i < 0) return null;
      const cur = normalizeStoredTowns({ towns: [world.towns[i]] }, [])[0];
      if (!cur) return null;
      const next = fn(cur);
      const towns = [...world.towns];
      towns[i] = next;
      await m.query(`UPDATE game_settings SET value = $1::jsonb, "updatedAt" = now() WHERE key = 'world'`, [JSON.stringify({ ...world, towns })]);
      return next;
    });
  }

  /**
   * v3, PUT /game/world: вся карта под той же блокировкой строки 'world', что правки мэра и
   * цифры. fn получает сохранённую карту и возвращает новую (или бросает — ничего не пишется).
   */
  async replaceWorld(fn: (world: any) => Record<string, any>, fallbackWorld: unknown): Promise<Record<string, any>> {
    return this.ds.transaction(async m => {
      const next = fn(await this.lockWorld(m, fallbackWorld));
      await m.query(
        `INSERT INTO game_settings (key, value, "updatedAt") VALUES ('world', $1::jsonb, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`, [JSON.stringify(next)]);
      return next;
    });
  }

  /** Этап удалён — задачи CRM остаются, только отвязываются от здания. */
  async unlinkBuilding(townId: string, buildingId: string): Promise<void> {
    await this.ds.query(`DELETE FROM game_task_links WHERE "townId" = $1 AND "buildingId" = $2`, [townId, buildingId]);
  }

  /** Отклонить: только pending. false — уже решена или нет такой. */
  async rejectFactRequest(id: string, deciderId: string, reason: string | null): Promise<boolean> {
    const r: any[] = await this.ds.query(
      `UPDATE game_fact_requests SET status = 'rejected', "decidedBy" = $2, "decidedAt" = now(), reason = $3
        WHERE id::text = $1 AND status = 'pending' RETURNING id`,
      [id, deciderId, reason ? reason.slice(0, 300) : null]);
    return rowsOf(r).length > 0;
  }

  /** Цифра мэра или основателя: «сделано» = fact, атомарно с блокировкой карты. */
  async setBuildingFact(townId: string, buildingId: string, fact: number, fallbackWorld: unknown): Promise<boolean> {
    return this.ds.transaction(async m => {
      const next = withBuildingFact(await this.lockWorld(m, fallbackWorld), townId, buildingId, { set: fact });
      if (!next) return false;
      await m.query(`UPDATE game_settings SET value = $1::jsonb, "updatedAt" = now() WHERE key = 'world'`, [JSON.stringify(next)]);
      return true;
    });
  }

  /** Активные люди для колокольчика всем (улучшение Цитадели). */
  async activeUserIds(): Promise<string[]> {
    return this.safe('activeUserIds', [] as string[], async () => {
      const r: any[] = await this.ds.query(
        `SELECT id::text AS id FROM users WHERE "isActive" = true AND COALESCE("isBlocked", false) = false`);
      return r.map(x => x.id);
    });
  }
}

/** UPDATE … RETURNING у драйвера pg через TypeORM приходит [rows, count]; SELECT — rows. */
function rowsOf(r: any): any[] {
  if (Array.isArray(r) && r.length === 2 && Array.isArray(r[0]) && typeof r[1] === 'number') return r[0];
  return Array.isArray(r) ? r : [];
}
