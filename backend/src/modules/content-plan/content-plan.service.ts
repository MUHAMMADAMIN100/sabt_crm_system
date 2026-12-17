import { projectListFields } from '../../common/project-list-fields';
import { shootPlaceKind, shootPlaceLabel } from '../../common/shoot-place';
import { tiktokNeeded } from '../../common/tiktok';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger, Optional, OnModuleInit } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { dushanbeToday, VACATION_NOW_SQL } from '../employees/vacation';
import { In, IsNull, Not, Repository } from 'typeorm';
import { USER_LEAVING, UserLeavingEvent } from '../../common/user-events';
import {
  ContentPlanItem,
  ContentPlanStatus,
  ContentApprovalStatus,
  ContentItemType,
} from './content-plan-item.entity';
import { ShootSession } from './shoot-session.entity';
import { ActivityLog, ActivityAction } from '../activity-log/activity-log.entity';
import { Task, TaskStatus, TaskPriority } from '../tasks/task.entity';
import { Project, ProjectStatus } from '../projects/project.entity';
import { User, UserRole } from '../users/user.entity';
import { AppGateway } from '../gateway/app.gateway';
import { emitTasksChanged as sendTasksChanged, TasksChangedPayload } from '../gateway/tasks-changed';
import { CANCEL_COPIES_SQL, CLOSE_PUBLISHED_COPIES_SQL, REOPEN_COPIES_SQL } from './copy-tasks.sql';
import { hasGrant } from '../auth/permissions';
import { RETIRED_ROLES } from '../auth/roles.helper';
import {
  AccessUser, assertCanEditSmmProject, assertCanViewProject, canViewProjectRow, directionTypesOf,
  crewProjectSql, editorDesignerIdsOf, hasAnyRole, idsOf, isSmmManagement, isTop, loadAccessRow, ownProjectSql, patchSmmData,
} from '../projects/project-access';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** publishedAt (15.11.2026): когда карточка стала «опубликовано/готово».
 *  Ставим в момент перехода в published, снимаем, когда статус уходит из
 *  published. По этой отметке KPI считает «в срок»
 *  (COALESCE(c."publishedAt", c."updatedAt")) — updatedAt сдвигался любой
 *  правкой карточки. Повторный published отметку не двигает. */
export function publishedAtPatch(
  nextStatus: string | null | undefined, prevStatus: string | null | undefined, now = new Date(),
): { publishedAt?: Date | null } {
  if (!nextStatus) return {};
  const PUB = 'published';
  if (nextStatus === PUB && prevStatus !== PUB) return { publishedAt: now };
  if (nextStatus !== PUB && prevStatus === PUB) return { publishedAt: null };
  return {};
}

export interface ContentPlanFilters {
  projectId?: string;
  status?: ContentPlanStatus;
  approvalStatus?: ContentApprovalStatus;
  assigneeId?: string;
  contentType?: ContentItemType;
  from?: string;  // YYYY-MM-DD — нижняя граница publishDate
  to?: string;    // YYYY-MM-DD — верхняя граница publishDate
}

/** Правила авторасстановки публикаций проекта (smmData.autoPlan, 06.10.2026).
 *  Дни недели: 0 — понедельник … 6 — воскресенье. Та же раскладка живёт во
 *  фронте (pages/smm/AutoPlanModal.tsx, planDates) — держать их одинаковыми. */
export type AutoPlanRules = {
  reelDays: number[]; postDays: number[]; reelTime: string; postTime: string;
  shootLead: number; shootTime: string; sep: boolean; spread: boolean; auto: boolean;
};
const AUTO_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const CONTENT_TYPE_LABEL: Record<string, string> = {
  reel: 'Reel',
  story: 'История',
  post: 'Пост',
  design: 'Дизайн',
  ad: 'Реклама',
  video: 'Видео',
  carousel: 'Карусель',
  other: 'Контент',
};

/** Кто правит контент умного календаря целиком. */
const SMM_EDITOR_ROLES = ['admin', 'founder', 'smm_director', 'smm_specialist'];
/** Продюсер без СММ-роли (09.11.2026): в умном календаре у него полный доступ
 *  к производству — съёмки, монтаж, дизайн: день, время, место, длительность,
 *  «готово». Публикации (рилсы, посты) и их тексты правит СММ. */
export function isProductionOnly(u: { role?: string | null; secondaryRole?: string | null }): boolean {
  const roles = [u.role, u.secondaryRole].filter((r): r is string => typeof r === 'string' && !!r);
  return roles.includes('producer') && !roles.some(r => SMM_EDITOR_ROLES.includes(r));
}

/** Событие «съёмка изменилась»: id карточки и как было до правки. */
export const SHOOT_CHANGED = 'content-plan.shoot-changed';

export interface ShootChangedEvent {
  itemId: string;
  actorId: string | null;
  before: { date: string | null; time: string | null; place: string | null; assigneeId: string | null; status: string };
}

@Injectable()
export class ContentPlanService implements OnModuleInit {
  private readonly logger = new Logger(ContentPlanService.name);

  constructor(
    @InjectRepository(ContentPlanItem) private repo: Repository<ContentPlanItem>,
    @InjectRepository(Task) private taskRepo: Repository<Task>,
    private gateway: AppGateway,
    @Optional() private events?: EventEmitter2,
  ) {}

  /** Идемпотентно (15.11.2026): колонка publishedAt — момент публикации
   *  (см. publishedAtPatch) и разовое заполнение у уже опубликованных:
   *  лучшее, что есть, — updatedAt (timestamp в UTC). Условие
   *  "publishedAt" IS NULL делает повторный запуск пустым. */
  async onModuleInit() {
    try {
      await this.repo.manager.query(
        `ALTER TABLE content_plan_items ADD COLUMN IF NOT EXISTS "publishedAt" timestamptz NULL`,
      );
      await this.repo.manager.query(
        `UPDATE content_plan_items
            SET "publishedAt" = ("updatedAt" AT TIME ZONE 'UTC')
          WHERE status = 'published' AND "publishedAt" IS NULL`,
      );
    } catch (e: any) {
      this.logger.warn(`content_plan_items.publishedAt: ${e?.message || e}`);
    }
    // Копии уже вышедших и отменённых публикаций закрываются при старте
    // (17.12.2026); повторный запуск пустой — закрытые копии не трогает.
    const closed = await this.syncCopyTasks(null);
    if (closed) this.logger.log(`Копии публикаций закрыты: ${closed}`);
  }

  /** Копия публикации закрывается вместе с ней (решение владельца
   *  17.12.2026) — см. copy-tasks.sql.ts. ids — карточки (null — все);
   *  reopen — карточки вернули из «опубликовано»/«отменено» в работу (см.
   *  leftFinal): их копии снова открыть. Сбой не мешает основной правке. */
  /** Карточка ушла из конечного статуса (вышла/отменена) обратно в работу. */
  static leftFinal(from?: string | null, to?: string | null): boolean {
    const fin = (s?: string | null) => s === ContentPlanStatus.PUBLISHED || s === ContentPlanStatus.CANCELLED;
    return !!to && fin(from) && !fin(to);
  }

  async syncCopyTasks(ids: string[] | null, reopen = false): Promise<number> {
    if (ids && !ids.length) return 0;
    // UPDATE через TypeORM (postgres) отдаёт [строки, сколько затронуто].
    const affected = (r: any) => (Array.isArray(r) && typeof r[1] === 'number' ? r[1] : 0);
    try {
      const q = (sql: string) => this.repo.manager.query(sql, [ids]);
      let n = affected(await q(CLOSE_PUBLISHED_COPIES_SQL)) + affected(await q(CANCEL_COPIES_SQL));
      if (reopen && ids) n += affected(await q(REOPEN_COPIES_SQL));
      return n;
    } catch (e: any) {
      this.logger.warn(`Копии публикаций не сверены: ${e?.message || e}`);
      return 0;
    }
  }

  /** Править SMM-контент проекта может руководство SMM или «свой»
   *  (менеджер, участник, назначенный специалист) — 15.11.2026. Раньше
   *  SMM-специалист правил, расставлял и очищал контент ЛЮБОГО SMM-проекта.
   *  production — производственная операция: продюсеру разрешена везде
   *  (его права — только производство, их проверяют вызывающие).
   *  Без actor — внутренний вызов, не ограничиваем. */
  private async assertOwnContent(
    projectId: string | null | undefined, actor?: AccessUser | null, opts: { production?: boolean } = {},
  ): Promise<void> {
    if (!actor || !projectId) return;
    if (isSmmManagement(actor)) return;
    if (opts.production && hasAnyRole(actor, ['producer'])) return;
    await assertCanEditSmmProject(this.repo.manager, actor, projectId);
  }

  /** Съёмка изменилась (день, время, место, исполнитель, статус). Слушает
   *  ProducerService: если видеографу уже ушло сообщение о ней — пришлёт
   *  «Время съёмки изменилось». Событие, а не прямой вызов: Telegram в
   *  зависимостях этого модуля замкнул бы кольцо модулей. */
  private shootChanged(before: ContentPlanItem | null | undefined, actorId?: string | null) {
    if (!before?.shootForItemId) return;
    try {
      this.events?.emit(SHOOT_CHANGED, {
        itemId: before.id,
        actorId: actorId || null,
        before: {
          date: this.dayOf(before.publishDate), time: before.publishTime || null,
          place: before.shootPlace || null, assigneeId: before.assigneeId || null, status: String(before.status || ''),
        },
      } as ShootChangedEvent);
    } catch (e) {
      this.logger.warn(`shoot.changed не отправлено: ${(e as Error).message}`);
    }
  }

  /** Смонтировано — значит снято (09.11.2026). Монтажёр отметил монтаж, а
   *  съёмка того же рилса всё ещё «в работе» — видеограф снимает пачками и
   *  отмечает задним числом, если вообще отмечает. Закрываем её сами, иначе
   *  ему и продюсеру приходят «съёмки на завтра» по давно снятому. Съёмку с
   *  будущей датой ставим на сегодня: снята она точно не позже, а будущие
   *  дни освобождаются. О правке не сообщаем — это не изменение съёмки. */
  private async closeShootAfterEdit(
    edit: Pick<ContentPlanItem, 'prepStage' | 'shootForItemId'> | null | undefined,
    actor?: { id?: string; name?: string } | null,
  ): Promise<number> {
    if (!edit || edit.prepStage !== 'edit' || !edit.shootForItemId) return 0;
    try {
      const open: ContentPlanItem[] = await this.repo.createQueryBuilder('s')
        .where('s.shootForItemId = :rid', { rid: edit.shootForItemId })
        .andWhere(`COALESCE(s.prepStage, 'shoot') = 'shoot'`)
        .andWhere(`s.status NOT IN ('published', 'cancelled')`)
        .getMany();
      if (!open.length) return 0;
      const today = dushanbeToday();
      for (const s of open) {
        const day = this.dayOf(s.publishDate);
        const set: Partial<ContentPlanItem> = { status: ContentPlanStatus.PUBLISHED, ...publishedAtPatch(ContentPlanStatus.PUBLISHED, s.status) };
        if (day && day > today) set.publishDate = new Date(`${today}T00:00:00`);
        await this.repo.update(s.id, set);
        await this.logItemAction(s, ActivityAction.TASK_STATUS,
          { kind: 'status', from: s.status, to: ContentPlanStatus.PUBLISHED, plannedDate: day, auto: 'edit-done' },
          actor ?? undefined);
      }
      await this.syncCopyTasks(open.map(s => s.id));
      return open.length;
    } catch (e) {
      this.logger.warn(`Съёмка после монтажа не закрыта: ${(e as Error).message}`);
      return 0;
    }
  }

  /** Рилсы, посты, сторис и съёмки бывают только у SMM-проектов: у
   *  разработки своя доска (решение владельца 14.10.2026). 07.11.2026
   *  видеографу приходили «снять рилс» по проектам разработки — от
   *  карточек, заведённых до разделения. Теперь сервер их не заводит. */
  private async assertSmmProject(projectIds: Array<string | null | undefined>) {
    const ids = [...new Set(projectIds.filter((x): x is string => typeof x === 'string' && !!x))];
    if (!ids.length) return;
    const rows: Array<{ id: string }> = await this.repo.manager.query(
      `SELECT id FROM projects WHERE id = ANY($1::uuid[]) AND COALESCE("projectType", '') <> 'SMM'`, [ids],
    );
    if (rows.length) throw new BadRequestException('Рилсы, посты и съёмки бывают только у SMM-проектов');
  }

  /** Сообщить фронту что задачи проекта изменились — он перезагрузит
   *  канбан и календарь без F5 (useSocket подписан на tasks:changed).
   *  ctx (08.11.2026): кто и что поменял — фронт по нему решает, нужен ли
   *  тяжёлый список проектов, и узнаёт эхо собственной правки.
   *  content: true — у всех обновится умный календарь и экраны контента
   *  (раньше событие их не трогало). kind по умолчанию 'content': тронуты
   *  только карточки, сами задачи нет — списки задач перезапрашивать не надо.
   *  Через broadcast — он же сбрасывает кэш ответов сервера. */
  private emitTasksChanged(projectId?: string | null, ctx: Omit<TasksChangedPayload, 'projectId' | 'content'> = {}) {
    sendTasksChanged(this.gateway, {
      ...(projectId ? { projectId } : {}),
      kind: 'content',
      ...ctx,
      content: true,
    });
  }

  /** Собирает payload задачи из элемента контент-плана. */
  private buildTaskPayload(item: ContentPlanItem, createdById?: string): Partial<Task> {
    const typeLabel = CONTENT_TYPE_LABEL[item.contentType] || 'Контент';
    return {
      title: `${typeLabel}: ${item.topic}`,
      description: item.caption || undefined,
      projectId: item.projectId,
      assigneeId: item.assigneeId || undefined,
      createdById: createdById || undefined,
      // Дедлайн задачи = дата публикации; стартовая = дедлайн подготовки.
      deadline: item.publishDate || item.preparationDeadline || undefined,
      startDate: (item.preparationDeadline || item.publishDate || undefined) as any,
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.NEW,
    };
  }

  /** Создаёт или обновляет связанную задачу под элемент плана.
   *  Минимальная синхронизация: title/description/assignee/dates. Без
   *  уведомлений и activity-log — это служебная авто-задача от плана. */
  private async syncTaskForItem(item: ContentPlanItem, createdById?: string): Promise<string | null> {
    const hasTopic = !!(item.topic && item.topic.trim());
    const hasDate = !!(item.publishDate || item.preparationDeadline);
    // Без topic ИЛИ без даты задача бесполезна. Если ранее существовала
    // связанная задача (item.taskId) и теперь стало "не задача" — удаляем
    // её, чтобы не оставлять сирот с устаревшими данными в канбане/календаре.
    if (!hasTopic || !hasDate) {
      if (item.taskId) {
        await this.removeTaskForItem(item);
        return null;
      }
      return null;
    }
    const payload = this.buildTaskPayload(item, createdById);
    if (item.taskId) {
      // Обновляем существующую задачу (если она ещё жива).
      const existing = await this.taskRepo.findOne({ where: { id: item.taskId } });
      if (existing) {
        await this.taskRepo.update(item.taskId, {
          title: payload.title,
          description: payload.description,
          assigneeId: payload.assigneeId,
          deadline: payload.deadline,
          startDate: payload.startDate as any,
        });
        return item.taskId;
      }
      // Задача удалена вручную — пересоздадим.
    }
    const task = this.taskRepo.create(payload);
    const saved = await this.taskRepo.save(task);
    return saved.id;
  }

  /** Удаляет авто-задачу под элемент плана (если она была привязана). */
  private async removeTaskForItem(item: ContentPlanItem): Promise<void> {
    if (!item.taskId) return;
    try {
      await this.taskRepo.delete(item.taskId);
    } catch (e) {
      this.logger.warn(`Failed to delete linked task ${item.taskId}: ${(e as Error).message}`);
    }
  }

  /** Начало цикла проекта, содержащего дату ref (день старта цикла anchor 1..31).
   *  Зеркалит cycleBoundsFor на фронте — нужно для клэмпа авто-съёмки по циклу. */
  private cycleStartForDate(ref: Date, anchor: number): Date {
    const dim = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
    const y = ref.getFullYear(), m = ref.getMonth(), d = ref.getDate();
    const anchorThis = Math.min(anchor, dim(y, m));
    let sy = y, sm = m;
    if (d < anchorThis) { sm -= 1; if (sm < 0) { sm = 11; sy -= 1; } }
    const sAnchor = Math.min(anchor, dim(sy, sm));
    return new Date(sy, sm, sAnchor);
  }

  /** Роль, которая закрывает этап подготовки. Монтаж и дизайн — одна роль
   *  «Монтажёр-дизайнер» (18.11.2026); карточки остаются разными — это разная
   *  работа, просто у одного человека. */
  private static readonly PREP_ROLE = { shoot: 'videographer', edit: 'video_editor', design: 'video_editor' } as const;

  /** Единственный активный сотрудник с ролью (или второй ролью). Если таких
   *  ноль или несколько — null: угадывать за людей не беремся.
   *  exclude — уходящий сотрудник: при удалении он ещё активен, но в счёт
   *  уже не идёт. */
  private async soleUserWithRole(role: string, exclude?: string | null): Promise<string | null> {
    // Упразднённая роль, которую заменила эта, считается ею же (18.11.2026:
    // designer → video_editor «Монтажёр-дизайнер»): человек со старой
    // записью — тоже монтажёр-дизайнер, и «единственным» другой не станет.
    const roles = [role, ...Object.keys(RETIRED_ROLES).filter(k => RETIRED_ROLES[k] === role)];
    const users = await this.repo.manager.getRepository(User).find({
      where: [{ role: In(roles) as any, isActive: true }, { secondaryRole: In(roles) as any, isActive: true }],
      select: ['id'], take: 4,
    });
    const ids = [...new Set(users.map(u => u.id))].filter(id => id !== exclude);
    return ids.length === 1 ? ids[0] : null;
  }

  /** Кто сейчас в отпуске — им карточки сами не назначаем (27.10.2026). */
  private async usersOnVacation(): Promise<Set<string>> {
    try {
      const rows: Array<{ userId: string }> = await this.repo.manager.query(
        `SELECT e."userId" FROM employees e WHERE e."userId" IS NOT NULL AND ${VACATION_NOW_SQL('e', '$1')}`,
        [dushanbeToday()],
      );
      return new Set(rows.map(r => r.userId));
    } catch {
      return new Set();
    }
  }

  /** Кто получит карточку подготовки. Порядок такой:
   *    1. назначенный на ПРОЕКТЕ (smmData.videographerIds и т.п.) — руководитель
   *       закрепил человека за проектом, съёмки идут сразу ему;
   *    2. для СЪЁМКИ — ОСНОВНОЙ видеограф (решение владельца, 18.09.2026):
   *       большую часть съёмок делает один и тот же человек, поэтому он и
   *       отвечает по умолчанию, а передаёт напарнику, когда не успевает.
   *       Если основной не назначен — руководитель видеографии, чтобы съёмка
   *       не осталась ничьей;
   *    3. иначе — единственный в агентстве сотрудник с ролью этапа. Так решается
   *       случай «монтажёр-дизайнер у нас один»: монтаж и дизайн уходят ему сами;
   *    4. если таких несколько и на проекте никто не назначен — никто.
   *  Вторую роль учитываем: «Видеограф / Монтажёр» — обычная у нас связка.
   *
   *  Неактивного (уволенного) из команды проекта пропускаем, как отпускника
   *  (21.11.2026): раньше макеты уходили уволенному дизайнеру, которого
   *  забыли убрать из проекта, и их никто не видел. exclude — уходящий
   *  сотрудник, у которого забираем карточки (см. handOverPrepCards). */
  private async resolvePrepAssignee(
    stage: 'shoot' | 'edit' | 'design', project: Project | null, exclude?: string | null,
  ): Promise<string | null> {
    try {
      // Кто в отпуске — пропускаем: карточка достанется следующему по правилам
      // или останется ничьей, и руководитель назначит сам.
      const away = await this.usersOnVacation();
      if (exclude) away.add(exclude);
      // Назначенные на проект (smmData): съёмка — videographerIds, монтаж и
      // дизайн — общий список монтажёров-дизайнеров (videoEditorIds ∪ designerIds,
      // 18.11.2026). Порядок — как в проекте: первый назначенный, кто сейчас
      // работает (неактивных и отпускников пропускаем, 21.11.2026).
      const assigned = stage === 'shoot'
        ? idsOf((project?.smmData as any)?.videographerIds)
        : editorDesignerIdsOf(project?.smmData);
      const ids = assigned.filter(x => UUID_RE.test(x) && !away.has(x));
      if (ids.length) {
        const active = new Set((await this.repo.manager.getRepository(User)
          .find({ where: { id: In(ids), isActive: true }, select: ['id'] })).map(u => u.id));
        const first = ids.find(x => active.has(x));
        if (first) return first;
      }
      if (stage === 'shoot') {
        const main = await this.repo.manager.getRepository(User)
          .findOne({ where: { isDefaultVideographer: true, isActive: true }, select: ['id'] });
        if (main && !away.has(main.id)) return main.id;
      }
      const sole = await this.soleUserWithRole(ContentPlanService.PREP_ROLE[stage], exclude);
      return sole && !away.has(sole) ? sole : null;
    } catch (e) {
      this.logger.warn(`resolvePrepAssignee(${stage}) failed: ${(e as Error).message}`);
      return null;
    }
  }

  /** Сотрудник ушёл из работы — учётку сделали неактивной или удаляют
   *  (21.11.2026). Его незакрытые карточки подготовки — съёмки, монтаж,
   *  макеты — переходят к следующему по тем же правилам, что и при создании
   *  карточки (resolvePrepAssignee). Раньше они оставались на уволенном: он в
   *  CRM не входит, а у остальных их нет в «Моих задачах» — так 20 макетов
   *  уволенного дизайнера никто не видел, а СММ каждый день переносил их на
   *  завтра. Преемника нет (например, дизайнеров двое и на проекте никто не
   *  закреплён) — карточка остаётся без исполнителя, и её назначает
   *  руководство в «Задачах недели». Готовые и отменённые не трогаем. */
  async handOverPrepCards(userId: string): Promise<{ total: number; reassigned: number }> {
    if (!UUID_RE.test(String(userId || ''))) return { total: 0, reassigned: 0 };
    const cards = (await this.repo.find({
      where: { assigneeId: userId, shootForItemId: Not(IsNull()) },
    })).filter(c => c.status !== ContentPlanStatus.PUBLISHED && c.status !== ContentPlanStatus.CANCELLED);
    if (!cards.length) return { total: 0, reassigned: 0 };

    // Легаси-карточки без этапа: под пост — дизайн, остальное — съёмка
    // (как в календаре и в «Моих задачах»).
    const legacyParents = [...new Set(cards.filter(c => !c.prepStage).map(c => c.shootForItemId))];
    const parentType = new Map((legacyParents.length
      ? await this.repo.find({ where: { id: In(legacyParents) }, select: ['id', 'contentType'] })
      : []).map(p => [p.id, String(p.contentType)] as const));
    const projects = new Map<string, Project | null>();

    let reassigned = 0;
    for (const card of cards) {
      const stage = (card.prepStage as 'shoot' | 'edit' | 'design' | null)
        || (parentType.get(card.shootForItemId) === ContentItemType.POST ? 'design' : 'shoot');
      if (!projects.has(card.projectId)) {
        projects.set(card.projectId, await this.repo.manager.getRepository(Project)
          .findOne({ where: { id: card.projectId } }).catch(() => null));
      }
      const next = await this.resolvePrepAssignee(stage, projects.get(card.projectId) ?? null, userId);
      await this.repo.update(card.id, { assigneeId: next as any });
      if (next) reassigned++;
      // Съёмку на сегодня/завтра продюсер узнаёт, что снимает другой.
      if (stage === 'shoot') this.shootChanged(card, null);
    }
    // Один сигнал на всё: карточки могут быть в десятке проектов.
    this.emitTasksChanged(undefined);
    this.logger.log(`handOverPrepCards ${userId}: ${cards.length} карточек, передано ${reassigned}, без исполнителя ${cards.length - reassigned}`);
    return { total: cards.length, reassigned };
  }

  @OnEvent(USER_LEAVING)
  async onUserLeaving(ev: UserLeavingEvent) {
    try {
      await this.handOverPrepCards(ev?.userId);
    } catch (e) {
      // Уход сотрудника не должен падать из-за карточек: в худшем случае они
      // остаются на нём, как было до 21.11.2026, и видны в логах.
      this.logger.warn(`handOverPrepCards(${ev?.userId}) failed: ${(e as Error).message}`);
    }
  }

  /** Кто распоряжается съёмками вообще: основатель и админ. */
  private canReassignShoot(user?: { role?: string | null; secondaryRole?: string | null }): boolean {
    const roles = [user?.role, user?.secondaryRole].filter(Boolean) as string[];
    return roles.some(r => [UserRole.ADMIN, UserRole.FOUNDER].includes(r as UserRole));
  }

  /** Видеографы агентства — кому руководитель может передать съёмку.
   *  Себя тоже возвращаем: «оставить у себя» — валидный выбор. */
  async shootAssignees(actor: { id: string; role?: string | null; secondaryRole?: string | null }) {
    const users = await this.repo.manager.getRepository(User).find({
      where: [
        { role: UserRole.VIDEOGRAPHER as any, isActive: true },
        { secondaryRole: UserRole.VIDEOGRAPHER as any, isActive: true },
      ],
    });
    // Кому передать — видит и сам исполнитель съёмки: список людей не секрет,
    // а вот назначить основного может только руководитель (setDefaultVideographer).
    return {
      canManage: this.canReassignShoot(actor),
      defaultId: users.find(u => (u as any).isDefaultVideographer)?.id ?? null,
      candidates: users
        .map(u => ({ id: u.id, name: u.name, avatar: u.avatar || null, role: u.role }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    };
  }

  /** Назначить основного видеографа: за ним закрепляются все новые съёмки.
   *  Заодно разово переводим на него будущие незакрытые съёмки — иначе
   *  настройка подействовала бы только на карточки, созданные после неё, а
   *  текущие остались бы разобранными по-старому. Проекты, где видеограф
   *  закреплён отдельно, не трогаем: это осознанное решение руководителя. */
  async setDefaultVideographer(
    userId: string | null, actor: { id: string; role?: string | null; secondaryRole?: string | null },
  ) {
    if (!this.canReassignShoot(actor)) throw new ForbiddenException('Основного видеографа назначает руководитель видеографии');
    const users = this.repo.manager.getRepository(User);
    if (userId) {
      const user = await users.findOne({ where: { id: userId } });
      const roles = [user?.role, user?.secondaryRole].filter(Boolean) as string[];
      const ok = user?.isActive !== false
        && roles.some(r => (r as UserRole) === UserRole.VIDEOGRAPHER);
      if (!ok) throw new BadRequestException('Основным можно назначить только видеографа');
    }
    // Основной ровно один: снимаем флаг со всех, ставим одному.
    await users.update({ isDefaultVideographer: true }, { isDefaultVideographer: false });
    if (!userId) return { userId: null, moved: 0 };
    await users.update(userId, { isDefaultVideographer: true });

    const moved: any[] = await this.repo.manager.query(
      `UPDATE content_plan_items ci
       SET "assigneeId" = $1
       FROM projects p
       WHERE p.id = ci."projectId"
         AND ci."prepStage" = 'shoot'
         AND ci."publishDate" IS NOT NULL
         AND ci."publishDate"::date >= $2::date
         AND ci.status NOT IN ('published', 'cancelled')
         AND ci."assigneeId" IS DISTINCT FROM $1
         AND (CASE WHEN jsonb_typeof(p."smmData"->'videographerIds') = 'array'
                   THEN jsonb_array_length(p."smmData"->'videographerIds')
                   ELSE 0 END) = 0
       RETURNING ci.id`,
      // «Сегодня» — по Душанбе (15.11.2026): CURRENT_DATE базы в UTC, и до
      // 05:00 по Душанбе вчерашние съёмки ещё считались будущими.
      [userId, dushanbeToday()],
    ).catch((e: any) => { this.logger.warn(`setDefaultVideographer backfill failed: ${e?.message || e}`); return []; });

    this.emitTasksChanged(undefined, { actorId: actor.id });
    // UPDATE … RETURNING через manager.query отдаёт пару [строки, число]
    // (27.11.2026): раньше считали длину самой пары, и «перенесено съёмок»
    // всегда показывало 2 — даже когда не перенеслось ни одной.
    const movedRows: any[] = Array.isArray(moved?.[0]) ? moved[0] : (Array.isArray(moved) ? moved : []);
    return { userId, moved: movedRows.length };
  }

  /** Передать съёмку другому исполнителю. Только карточка съёмки и только у
   *  руководителя видеографии — остальные этапы и роли сюда не ходят. */
  async reassignShoot(
    itemId: string, userId: string | null,
    actor: { id: string; role?: string | null; secondaryRole?: string | null },
  ) {
    const item = await this.repo.findOne({ where: { id: itemId } });
    if (!item) throw new BadRequestException('Карточка не найдена');
    if (item.prepStage !== 'shoot') throw new BadRequestException('Передавать можно только съёмку');
    // Свою съёмку передаёт сам исполнитель — ради этого всё и затевалось:
    // основной видеограф отдаёт напарнику то, что не успевает.
    if (item.assigneeId !== actor.id && !this.canReassignShoot(actor)) {
      throw new ForbiddenException('Передать можно только свою съёмку');
    }
    if (userId) {
      const user = await this.repo.manager.getRepository(User).findOne({ where: { id: userId } });
      const roles = [user?.role, user?.secondaryRole].filter(Boolean) as string[];
      const ok = user?.isActive !== false
        && roles.some(r => (r as UserRole) === UserRole.VIDEOGRAPHER);
      if (!ok) throw new BadRequestException('Съёмку можно передать только видеографу');
    }
    await this.repo.update(itemId, { assigneeId: userId });
    this.emitTasksChanged(item.projectId, { actorId: actor.id });
    this.shootChanged(item, actor.id);
    return { id: itemId, assigneeId: userId };
  }

  /** Назначить исполнителя карточке подготовки — перетаскиванием в «Задачах
   *  недели» у основателя. Этап задаёт роль: съёмка — видеографу, монтаж и
   *  дизайн — монтажёру-дизайнеру (18.11.2026). Промахнулся строкой при
   *  перетаскивании — сервер не даст отдать съёмку не видеографу. Только админ и основатель:
   *  исполнитель передаёт свою съёмку через reassignShoot. */
  async assignPrep(
    itemId: string, userId: string | null,
    actor: { id: string; role?: string | null; secondaryRole?: string | null },
  ) {
    const item = await this.repo.findOne({ where: { id: itemId } });
    if (!item || !item.shootForItemId) throw new BadRequestException('Карточка подготовки не найдена');
    if (!this.canReassignShoot(actor)) throw new ForbiddenException('Назначать исполнителя может только руководство');
    let stage = (item.prepStage as string | null) || null;
    if (!stage) {
      // Легаси-карточки без этапа: под пост — дизайн, остальное — съёмка
      // (так же их показывает календарь).
      const parent = await this.repo.findOne({ where: { id: item.shootForItemId } });
      stage = String(parent?.contentType) === 'post' ? 'design' : 'shoot';
    }
    const need: Record<string, UserRole> = {
      shoot: UserRole.VIDEOGRAPHER, edit: UserRole.VIDEO_EDITOR, design: UserRole.VIDEO_EDITOR,
    };
    const refuse: Record<string, string> = {
      shoot: 'Съёмку можно назначить только видеографу',
      edit: 'Монтаж можно назначить только монтажёру-дизайнеру',
      design: 'Дизайн можно назначить только монтажёру-дизайнеру',
    };
    if (userId) {
      const user = await this.repo.manager.getRepository(User).findOne({ where: { id: userId } });
      const roles = [user?.role, user?.secondaryRole].filter(Boolean) as string[];
      const ok = !!user && user.isActive !== false && roles.some(r => r === need[stage as string]);
      if (!ok) throw new BadRequestException(refuse[stage as string] || 'Этому сотруднику карточку назначить нельзя');
    }
    await this.repo.update(itemId, { assigneeId: userId });
    this.emitTasksChanged(item.projectId, { actorId: actor.id });
    if (stage === 'shoot') this.shootChanged(item, actor.id);
    return { id: itemId, assigneeId: userId };
  }

  /** «Мои задачи производства» за период: всё, где человек назначен
   *  исполнителем — съёмки, монтаж, макеты. Публикации тоже попадут, если
   *  когда-нибудь начнём назначать исполнителя и на них.
   *
   *  Отдаём вместе с родителем: монтажёру важно, к какому выходу ролик, а
   *  видеографу — что именно снимать (сценарий лежит у родителя). */
  async myWork(userId: string, from: string, to: string) {
    const isIso = (v: any) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (!isIso(from) || !isIso(to) || from > to) throw new BadRequestException('Некорректный период');

    const rows: any[] = await this.repo.manager.query(
      `SELECT ci.id, ci."projectId" AS "projectId", p.name AS "projectName",
              ci."assigneeId" AS "assigneeId", au.name AS "assigneeName",
              ci."prepStage" AS stage, ci.topic AS topic, ci.status AS status,
              ci."publishTime" AS time, ci."durationMin" AS "durationMin",
              ci."fileLink" AS "fileLink", ci."contentType" AS "contentType",
              ci."shootForItemId" AS "parentId",
              to_char(ci."publishDate"::date, 'YYYY-MM-DD') AS date,
              parent.topic AS "parentTopic", parent."contentType" AS "parentType",
              parent."scriptText" AS "scriptText", parent.caption AS caption,
              to_char(parent."publishDate"::date, 'YYYY-MM-DD') AS "parentDate",
              sh.status AS "shootStatus", sh.d AS "shootDate", sh.done_at AS "shootDoneAt"
       FROM content_plan_items ci
       JOIN projects p ON p.id = ci."projectId"
       LEFT JOIN content_plan_items parent ON parent.id = ci."shootForItemId"
       LEFT JOIN users au ON au.id = ci."assigneeId"
       -- Монтажёру важно, снят ли уже рилс: берём съёмку того же рилса.
       LEFT JOIN LATERAL (
         SELECT s.status::text AS status,
                to_char(s."publishDate"::date, 'YYYY-MM-DD') AS d,
                -- Когда сняли — по отметке публикации (15.11.2026), иначе updatedAt.
                to_char(COALESCE(s."publishedAt", s."updatedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dushanbe', 'YYYY-MM-DD') AS done_at
           FROM content_plan_items s
          WHERE ci."prepStage" = 'edit' AND s."shootForItemId" = ci."shootForItemId" AND s.id <> ci.id
            AND COALESCE(s."prepStage", 'shoot') = 'shoot'
          ORDER BY s."createdAt" ASC LIMIT 1
       ) sh ON true
       WHERE ci."assigneeId" = $1
         AND p."projectType" = 'SMM'
         -- Архивный проект — не работа исполнителя (28.11.2026): панель
         -- продюсера, календарь СММ и KPI его уже не учитывают.
         AND COALESCE(p."isArchived", false) = false
         AND COALESCE(p.status::text, '') <> 'archived'
         AND ci."publishDate" IS NOT NULL
         AND ci."publishDate"::date >= ($2)::date AND ci."publishDate"::date <= ($3)::date
       ORDER BY ci."publishDate" ASC, ci."publishTime" ASC NULLS LAST, ci."createdAt" ASC, ci.id ASC`,
      [userId, from, to],
    ).catch((e: any) => { this.logger.warn(`myWork failed: ${e?.message || e}`); return []; });

    return {
      from, to,
      items: rows.map(r => ({
        ...r,
        // Легаси-карточки без этапа: пост → дизайн, остальное → съёмка.
        stage: r.stage || (r.parentId ? (r.parentType === 'post' ? 'design' : 'shoot') : null),
        durationMin: Number(r.durationMin) > 0 ? Number(r.durationMin) : null,
        // Съёмка рилса для задачи монтажа: снято ли, на какой день стоит, когда отметили.
        shoot: r.shootStatus ? {
          done: r.shootStatus === 'published',
          date: r.shootDate || null,
          doneAt: r.shootStatus === 'published' ? (r.shootDoneAt || null) : null,
        } : null,
      })),
    };
  }

  /** Своя карточка: «готово» (= статус published, та же договорённость, что
   *  в кабинете СММ) или перенос на другой день. Перенос не трогает
   *  родителя — карточка подготовки и так двигается независимо. */
  async updateMyWork(userId: string, id: string, patch: { done?: boolean; date?: string }) {
    const item = await this.repo.findOne({ where: { id } });
    if (!item) throw new BadRequestException('Карточка не найдена');
    if (item.assigneeId !== userId) throw new ForbiddenException('Это не ваша задача');
    const upd: Partial<ContentPlanItem> = {};
    if (typeof patch.done === 'boolean') upd.status = patch.done ? ContentPlanStatus.PUBLISHED : ContentPlanStatus.PLANNED;
    if (patch.date !== undefined) {
      if (typeof patch.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(patch.date)) throw new BadRequestException('Некорректная дата');
      // Окно переноса исполнителя: не раньше сегодня и не позже дня выхода
      // публикации — дальше это уже зона СММ-специалиста. Проверяем здесь,
      // а не только в интерфейсе, чтобы правило нельзя было обойти.
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());
      if (patch.date < today) throw new BadRequestException('Нельзя перенести в прошлое');
      if (item.shootForItemId) {
        const parent = await this.repo.findOne({ where: { id: item.shootForItemId } });
        if (parent?.publishDate) {
          const out = new Date(parent.publishDate).toISOString().slice(0, 10);
          if (patch.date > out) throw new BadRequestException(`Нельзя позже дня выхода (${out.slice(8, 10)}.${out.slice(5, 7)})`);
        }
      }
      upd.publishDate = new Date(`${patch.date}T00:00:00`);
      upd.status = ContentPlanStatus.PLANNED;              // перенесённая — снова в работе
    }
    if (!Object.keys(upd).length) return { id, status: item.status };
    Object.assign(upd, publishedAtPatch(upd.status, item.status));
    await this.repo.update(id, upd);
    if (upd.status && upd.status !== item.status) {
      await this.syncCopyTasks([id], ContentPlanService.leftFinal(item.status, upd.status));
    }
    // След в истории задачи (27.11.2026): перенос и отметку исполнителя из
    // «Моих задач» журнал не видел — в отличие от правок из умного календаря
    // (smartUpdateItem), и в «Истории» карточки их не было.
    const wasDate = this.dayOf(item.publishDate);
    const nowDate = patch.date !== undefined ? patch.date : wasDate;
    if (patch.date !== undefined && wasDate !== nowDate) {
      await this.logItemAction(item, ActivityAction.TASK_UPDATE, { kind: 'move', from: wasDate, to: nowDate }, { id: userId });
      // Продюсер узнаёт о переносе так же, как при правке из умного календаря
      // (28.11.2026); самому видеографу сообщение не уходит (actorId).
      // Не-съёмки отсеивает сам получатель события.
      this.shootChanged(item, userId);
    }
    if (upd.status && upd.status !== item.status) {
      await this.logItemAction(item, ActivityAction.TASK_STATUS,
        { kind: 'status', from: item.status, to: upd.status, plannedDate: nowDate }, { id: userId });
    }
    if (upd.status === ContentPlanStatus.PUBLISHED && item.status !== ContentPlanStatus.PUBLISHED) {
      await this.closeShootAfterEdit(item, { id: userId });
    }
    this.emitTasksChanged(item.projectId, { actorId: userId });
    return { id, status: upd.status ?? item.status };
  }

  /** Этапы подготовки под публикацию и за сколько дней до выхода они стоят.
   *  У РИЛСА их два: съёмка (X−2) и монтаж (X−1) — монтажёру нужна своя
   *  карточка со своим сроком, иначе его работы в системе не существует.
   *  У ПОСТА один — дизайн/макет (X−1). */
  private prepStagesFor(type: ContentItemType): { stage: 'shoot' | 'edit' | 'design'; topic: string; daysBefore: number }[] {
    if (type === ContentItemType.REEL) {
      return [
        { stage: 'shoot', topic: 'Съёмка', daysBefore: 2 },
        { stage: 'edit',  topic: 'Монтаж', daysBefore: 1 },
      ];
    }
    if (type === ContentItemType.POST) return [{ stage: 'design', topic: 'Дизайн', daysBefore: 1 }];
    return [];
  }

  /** Авто-задачи подготовки под публикацию. Механика на каждый этап та же,
   *  что была у единственной съёмки: при переносе/создании родителя с датой:
   *  — карточки нет (удалили) → создаём заново на своём смещении;
   *  — карточка есть НА ДАТЕ → не трогаем (двигается независимо от родителя);
   *  — карточка есть БЕЗ даты (сняли в «Не запланировано») → возвращаем.
   *  15.11.2026: готовые (published) и отменённые карточки не трогаем вовсе —
   *  ни переносом на старт цикла, ни сбросом в «запланировано»; под уже
   *  опубликованный или отменённый родитель подготовку заново не заводим. */
  private async ensurePrepForItem(
    parent: ContentPlanItem | null,
    // Авторасстановка: съёмка — за shootLead дней в своё время, монтаж и
    // дизайн — без времени. Без opts всё как раньше (время родителя).
    opts?: { shootLead?: number; shootTime?: string | null },
  ): Promise<void> {
    if (!parent) return;
    if (parent.shootForItemId) return;                    // сама подготовка — не плодим задачу под задачей
    const stages = this.prepStagesFor(parent.contentType);
    if (!stages.length) return;
    const isClosed = (st: any) => st === ContentPlanStatus.PUBLISHED || st === ContentPlanStatus.CANCELLED;
    if (!parent.publishDate) {
      // Родителя вернули в «Не запланировано» → НЕЗАКРЫТЫЕ карточки подготовки
      // исчезают с календаря (иначе остаются сиротами), вместе с их задачами.
      // Готовые остаются (15.11.2026): работа сделана и идёт в KPI.
      try {
        const prep = await this.repo.find({ where: { shootForItemId: parent.id } });
        const drop = prep.filter(x => x.status !== ContentPlanStatus.PUBLISHED);
        await this.deleteWithTasks(drop);
      } catch (e) {
        this.logger.warn(`ensurePrepForItem: подготовка ${parent.id} не убрана: ${(e as Error).message}`);
      }
      return;
    }
    const parentClosed = isClosed(parent.status);
    try {
      // Клэмп по началу цикла: подготовка не должна уходить раньше старта
      // цикла проекта (рилс в первый день цикла → съёмка в тот же день).
      const project = await this.repo.manager.getRepository(Project)
        .findOne({ where: { id: parent.projectId } }).catch(() => null);
      const cycleDay = Number(project?.smmData?.cycleStartDay);
      const cycleStart = Number.isFinite(cycleDay) && cycleDay >= 1
        ? this.cycleStartForDate(new Date(parent.publishDate), cycleDay) : null;

      const existing = await this.repo.find({ where: { shootForItemId: parent.id } });
      // Карточки, заведённые до появления монтажа, этапа не имеют: считаем их
      // тем единственным этапом, который тогда существовал.
      const legacy = parent.contentType === ContentItemType.POST ? 'design' : 'shoot';

      for (const st of stages) {
        const cur = existing.find(e => (e.prepStage || legacy) === st.stage);
        const daysBefore = st.stage === 'shoot' && opts?.shootLead ? opts.shootLead : st.daysBefore;
        const prepTime = opts
          ? (st.stage === 'shoot' ? (opts.shootTime ?? null) : null)
          : (parent.publishTime ?? null);
        let date = new Date(parent.publishDate);
        date.setDate(date.getDate() - daysBefore);
        if (cycleStart && date < cycleStart) date = cycleStart;

        if (cur) {
          if (!cur.prepStage) await this.repo.update(cur.id, { prepStage: st.stage });
          if (!cur.assigneeId && !isClosed(cur.status)) {  // карточка из прошлого — дозаполняем исполнителя
            const uid = await this.resolvePrepAssignee(st.stage, project);
            if (uid) await this.repo.update(cur.id, { assigneeId: uid });
          }
          // Готовую или отменённую карточку не двигаем и статус не сбрасываем.
          if (isClosed(cur.status)) continue;
          if (cur.publishDate) {
            // На дате — двигается независимо; трогаем ТОЛЬКО если уехала
            // раньше старта цикла (невалидно) — подтягиваем на старт, статус
            // остаётся прежним.
            if (cycleStart && new Date(cur.publishDate) < cycleStart) {
              await this.repo.update(cur.id, { publishDate: cycleStart });
            }
            continue;
          }
          if (parentClosed) continue;                     // родитель закрыт — в календарь не возвращаем
          await this.repo.update(cur.id, {                // была снята с даты — возвращаем
            publishDate: date,
            publishTime: prepTime,
            status: ContentPlanStatus.PLANNED,
          });
          continue;
        }

        if (parentClosed) continue;                       // под закрытый родитель подготовку не заводим

        await this.repo.save(this.repo.create({           // карточки нет — создаём
          assigneeId: await this.resolvePrepAssignee(st.stage, project),
          projectId: parent.projectId,
          contentType: parent.contentType,                // тип родителя; shootForItemId делает её подготовкой
          topic: st.topic,
          shootForItemId: parent.id,
          prepStage: st.stage,
          publishDate: date,
          publishTime: prepTime,
          durationMin: parent.durationMin ?? null,
          status: ContentPlanStatus.PLANNED,
        }));
      }
    } catch (e) {
      this.logger.warn(`ensurePrepForItem failed for ${parent.id}: ${(e as Error).message}`);
    }
  }

  /** Удалить карточки вместе с их авто-задачами (15.11.2026): раньше
   *  удаление заготовки или подготовки оставляло задачу-сироту в канбане. */
  private async deleteWithTasks(items: Array<Pick<ContentPlanItem, 'id' | 'taskId'>>): Promise<number> {
    if (!items.length) return 0;
    const taskIds = items.map(i => i.taskId).filter((x): x is string => !!x);
    if (taskIds.length) {
      await this.taskRepo.delete(taskIds).catch((e: any) =>
        this.logger.warn(`Задачи удалённых карточек не удалены: ${e?.message || e}`));
    }
    await this.repo.delete(items.map(i => i.id));
    return items.length;
  }

  async findAll(f: ContentPlanFilters = {}, user?: AccessUser | null) {
    const qb = this.repo.createQueryBuilder('c')
      .leftJoinAndSelect('c.assignee', 'assignee')
      .leftJoinAndSelect('c.pm', 'pm')
      .leftJoin('c.project', 'project').addSelect(projectListFields('project'));

    // Доступ (15.11.2026, раньше — TODO «любой авторизованный»): план
    // проекта — тем, кто видит проект (project-access); без projectId —
    // только видимые проекты: направление, свои, свои карточки.
    if (user) {
      if (f.projectId) {
        if (!UUID_RE.test(f.projectId)) return [];
        await assertCanViewProject(this.repo.manager, user, f.projectId);
      } else if (!isTop(user)) {
        const dir = directionTypesOf(user);
        if (dir) {
          qb.andWhere(`(project.projectType IN (:...cpDir) OR c.assigneeId = :cpUid OR ${ownProjectSql('project', 'cpUid')})`,
            { cpDir: dir, cpUid: user.id });
        } else if (!hasGrant(user as any, 'projects.view')) {
          // Свои карточки, свои проекты и проекты, где он в съёмочной группе
          // (видеограф, монтажёр, дизайнер) — как при открытии одного проекта.
          qb.andWhere(`(c.assigneeId = :cpUid OR ${ownProjectSql('project', 'cpUid')} OR ${crewProjectSql('project', 'cpUid')})`, { cpUid: user.id });
        }
      }
    }

    if (f.projectId) qb.andWhere('c.projectId = :pid', { pid: f.projectId });
    if (f.status) qb.andWhere('c.status = :st', { st: f.status });
    if (f.approvalStatus) qb.andWhere('c.approvalStatus = :ast', { ast: f.approvalStatus });
    if (f.assigneeId) qb.andWhere('c.assigneeId = :aid', { aid: f.assigneeId });
    if (f.contentType) qb.andWhere('c.contentType = :ct', { ct: f.contentType });
    if (f.from) qb.andWhere('c.publishDate >= :from', { from: f.from });
    if (f.to) qb.andWhere('c.publishDate <= :to', { to: f.to });

    qb.orderBy('c.publishDate', 'ASC', 'NULLS LAST')
      .addOrderBy('c.createdAt', 'DESC');
    const items = await qb.getMany();

    // Lazy backfill: при открытии плана конкретного проекта проверяем,
    // что у каждого элемента с датой есть связанная задача. Если нет —
    // создаём задачу-плэйсхолдер. Это гарантирует что элементы, созданные
    // до миграции taskId или сгенерированные авто-генерацией из тарифа
    // без assignee, появятся в канбане задач и в календаре проекта.
    // Делаем синхронно (await), чтобы при следующем переходе на /tasks
    // или /calendar данные уже были на месте — без необходимости F5.
    if (f.projectId) {
      const orphans = items.filter(it =>
        !it.taskId && (it.publishDate || it.preparationDeadline),
      );
      if (orphans.length > 0) {
        let created = 0;
        await Promise.all(orphans.map(async (it) => {
          try {
            const taskId = await this.syncTaskForItem(it);
            if (taskId && taskId !== it.taskId) {
              await this.repo.update(it.id, { taskId });
              it.taskId = taskId;
              created++;
            }
          } catch (e) {
            this.logger.warn(`Backfill task for item ${it.id} failed: ${(e as Error).message}`);
          }
        }));
        // Уведомляем фронт, только если задачи и правда появились
        // (08.11.2026). Карточка с датой, но без темы, задачу не получает и
        // остаётся «сиротой» навсегда — раньше из-за неё КАЖДОЕ открытие
        // плана рассылало всем «задачи изменились», и вся команда
        // перезапрашивала задачи, проекты и KPI просто от чтения.
        if (created > 0) this.emitTasksChanged(f.projectId, { kind: 'create' });
      }
    }

    return items;
  }

  /** Карточка с проектом — только «списочные» поля проекта (15.11.2026):
   *  раньше уезжал проект целиком — бюджет, абонплата, оплачено, бриф,
   *  ссылка для клиента и контакты (common/project-list-fields). */
  async findOne(id: string) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) throw new NotFoundException('Content plan item not found');
    const item = await this.repo.createQueryBuilder('c')
      .leftJoinAndSelect('c.assignee', 'assignee')
      .leftJoinAndSelect('c.pm', 'pm')
      .leftJoin('c.project', 'project').addSelect(projectListFields('project'))
      .where('c.id = :id', { id })
      .getOne();
    if (!item) throw new NotFoundException('Content plan item not found');
    return item;
  }

  /** Видит ли пользователь карточку: исполнитель или тот, кто видит проект. */
  private async assertCanViewItem(item: Pick<ContentPlanItem, 'projectId' | 'assigneeId'>, user?: AccessUser | null) {
    if (!user) return;
    if (user.id && item.assigneeId === user.id) return;
    const row = await loadAccessRow(this.repo.manager, item.projectId);
    if (!row || !(await canViewProjectRow(this.repo.manager, user, row))) {
      throw new ForbiddenException('Нет доступа к этому проекту');
    }
  }

  /** GET /content-plan/:id — с проверкой доступа (15.11.2026). */
  async findOneForUser(id: string, user?: AccessUser | null) {
    const item = await this.findOne(id);
    await this.assertCanViewItem(item, user);
    return item;
  }

  async create(dto: Partial<ContentPlanItem>, createdById?: string, actor?: AccessUser | null) {
    await this.assertSmmProject([dto.projectId]);
    // Заводить контент — в своём проекте (руководство — в любом), 15.11.2026.
    await this.assertOwnContent(dto.projectId, actor);
    // Служебные отметки ставит сервер.
    delete (dto as any).publishedAt;
    if (dto.status === ContentPlanStatus.PUBLISHED) (dto as any).publishedAt = new Date();
    const item = this.repo.create(dto);
    const saved = await this.repo.save(item);
    // Авто-создание задачи под этот элемент (если есть assignee + дата).
    const taskId = await this.syncTaskForItem(saved, createdById);
    if (taskId && taskId !== saved.taskId) {
      saved.taskId = taskId;
      await this.repo.update(saved.id, { taskId });
    }
    // Заведена сразу вышедшей или отменённой — копия закрывается (17.12.2026).
    if (saved.status === ContentPlanStatus.PUBLISHED || saved.status === ContentPlanStatus.CANCELLED) {
      await this.syncCopyTasks([saved.id]);
    }
    await this.ensurePrepForItem(saved); // авто-съёмка под рилс (если рилс с датой)
    // Шлём всегда (08.11.2026): карточка без задачи тоже видна в умном
    // календаре у других. После ensurePrep — чтобы приехала и съёмка.
    this.emitTasksChanged(saved.projectId, taskId
      ? { taskId, actorId: createdById ?? null, kind: 'create' }
      : { actorId: createdById ?? null });
    return saved;
  }

  /** Массовое создание — нужно для авто-генерации плана из тарифа. */
  async createMany(items: Partial<ContentPlanItem>[], createdById?: string) {
    if (!items.length) return [];
    await this.assertSmmProject(items.map(d => d.projectId));
    const entities = items.map(d => this.repo.create({
      ...d,
      ...(d.status === ContentPlanStatus.PUBLISHED ? { publishedAt: new Date() } : {}),
    }));
    const saved = await this.repo.save(entities);
    // Параллельно создаём задачи. Игнорируем ошибки отдельных элементов —
    // план уже сохранён, задачи это вторичный артефакт.
    let createdAny = false;
    await Promise.all(saved.map(async (s) => {
      try {
        const taskId = await this.syncTaskForItem(s, createdById);
        if (taskId && taskId !== s.taskId) {
          s.taskId = taskId;
          await this.repo.update(s.id, { taskId });
          createdAny = true;
        }
      } catch (e) {
        this.logger.warn(`Failed to auto-create task for plan item ${s.id}: ${(e as Error).message}`);
      }
    }));
    await this.syncCopyTasks(saved
      .filter(s => s.status === ContentPlanStatus.PUBLISHED || s.status === ContentPlanStatus.CANCELLED)
      .map(s => s.id));
    // Шлём всегда: карточки без задач тоже видны в умном календаре.
    this.emitTasksChanged(saved[0]?.projectId, createdAny
      ? { actorId: createdById ?? null, kind: 'create' }
      : { actorId: createdById ?? null });
    return saved;
  }

  async update(id: string, dto: Partial<ContentPlanItem>, updatedById?: string, actor?: AccessUser | null) {
    const before = await this.findOne(id);
    // Правка — в своём проекте (и в проекте, куда переносят), 15.11.2026.
    await this.assertOwnContent(before.projectId, actor);
    const { id: _id, createdAt, updatedAt, publishedAt: _pa, project: _p, assignee: _a, pm: _pm, ...patch } = dto as any;
    if (patch.projectId && patch.projectId !== before.projectId) {
      await this.assertSmmProject([patch.projectId]);
      await this.assertOwnContent(patch.projectId, actor);
    }
    Object.assign(patch, publishedAtPatch(patch.status, before.status));
    await this.repo.update(id, patch);
    const after = await this.findOne(id);
    // Синхронизируем связанную задачу — title/assignee/dates могли измениться.
    // syncTaskForItem может вернуть null (если задача была удалена из-за
    // удаления дат или очистки topic) — тогда обнуляем taskId в БД.
    const hadTask = !!after.taskId;
    try {
      const taskId = await this.syncTaskForItem(after, updatedById);
      if (taskId !== after.taskId) {
        after.taskId = taskId as any;
        await this.repo.update(after.id, { taskId: taskId as any });
      }
    } catch (e) {
      this.logger.warn(`Failed to sync task for plan item ${id}: ${(e as Error).message}`);
    }
    // Копия — вслед за статусом карточки (17.12.2026). После syncTaskForItem:
    // он мог завести копию заново.
    if (after.status !== before.status) {
      await this.syncCopyTasks([id], ContentPlanService.leftFinal(before.status, after.status));
    }
    if (after.status === ContentPlanStatus.PUBLISHED && before.status !== ContentPlanStatus.PUBLISHED) {
      await this.closeShootAfterEdit(after, updatedById ? { id: updatedById } : null);
    }
    // Задача появилась/исчезла — меняются счётчики проекта; иначе это правка.
    const hasTask = !!after.taskId;
    this.emitTasksChanged(after.projectId, {
      taskId: after.taskId ?? null,
      actorId: updatedById ?? null,
      // Задачи не было и нет — тронута только карточка.
      kind: hasTask === hadTask ? (hasTask ? 'edit' : 'content') : hasTask ? 'create' : 'delete',
    });
    this.shootChanged(before, updatedById);
    return after;
  }

  /** Умный календарь: привести контент под норму цикла. СУММАРНО за текущий
   *  цикл (незапланированные + поставленные на даты В ОКНЕ цикла) держим ровно
   *  норму: лишние удаляем, недостающие создаём как незапланированные. Так
   *  «в корзине + в календаре» всегда не больше нормы. */
  /** addOnly (28.11.2026): только добавить недостающие, ничего не удалять —
   *  так сохраняет норму страница проекта. */
  async smartGenerateStubs(projectId: string, reels: number, posts: number, actor?: AccessUser | null, addOnly = false) {
    if (!projectId) return { ok: true };
    const norm = (v: any) => Math.max(0, Math.min(999, Math.trunc(Number(v) || 0)));
    const project = await this.repo.manager.getRepository(Project).findOne({ where: { id: projectId } }).catch(() => null);
    // Рилсы и посты — только у SMM-проектов: раньше окно «Новый проект
    // разработки» заводило их и в dev-проекты (исправлено 14.10.2026).
    if (project && project.projectType !== 'SMM') {
      throw new BadRequestException('Рилсы и посты заводятся только в SMM-проектах');
    }
    // Норму своего проекта (15.11.2026): специалист правит только свои.
    await this.assertOwnContent(projectId, actor);
    const anchor = Number(project?.smmData?.cycleStartDay);
    const win = (Number.isFinite(anchor) && anchor >= 1) ? this.currentCycleBounds(anchor) : null;
    const changed = await this.reconcileStub(projectId, ContentItemType.REEL, 'Рилс', norm(reels), win, addOnly)
      + await this.reconcileStub(projectId, ContentItemType.POST, 'Пост', norm(posts), win, addOnly);
    // Заготовки добавились/убрались — у остальных обновится корзина
    // «Не запланировано» (08.11.2026). Норма и так совпадала — молчим.
    if (changed > 0) this.emitTasksChanged(projectId);
    return { ok: true };
  }

  /** Довести суммарное число авто-заготовок этого типа за цикл ровно до нормы.
   *  Считаем: без даты ИЛИ с датой в окне цикла [win.start, win.end]. Лишние
   *  удаляем, недостающие создаём как незапланированные. Трогаем только
   *  авто-заготовки («Рилс N» / «Пост N») — реальный контент не затрагиваем.
   *  15.11.2026: опубликованные не удаляем никогда (они и так считаются в
   *  норму); удаляем сначала незапланированные, потом поставленные на дату,
   *  но только в статусе «запланировано», начиная с самых поздних. Заготовку,
   *  у которой уже сделана подготовка (снято/нарисовано), не трогаем. Вместе
   *  с заготовкой уходят её карточки подготовки и авто-задачи. */
  /** Возвращает, сколько заготовок удалено или создано. */
  private async reconcileStub(projectId: string, type: ContentItemType, label: string, norm: number, win: { start: string; end: string } | null, addOnly = false): Promise<number> {
    const params: any[] = [projectId, String(type), label];
    let dateCond = `ci."publishDate" IS NULL`;
    if (win) {
      params.push(win.start, win.end);
      dateCond = `(ci."publishDate" IS NULL OR (ci."publishDate"::date >= $4::date AND ci."publishDate"::date <= $5::date))`;
    }
    // Порядок кандидатов на удаление: незапланированные, затем поставленные
    // на дату — от самых поздних к ранним.
    const auto: Array<{ id: string; taskId: string | null; status: string; undated: boolean; prepDone: boolean }> =
      await this.repo.manager.query(
        `SELECT ci.id, ci."taskId", ci.status::text AS status, (ci."publishDate" IS NULL) AS undated,
                EXISTS (SELECT 1 FROM content_plan_items s
                         WHERE s."shootForItemId" = ci.id AND s.status = 'published') AS "prepDone"
           FROM content_plan_items ci
          WHERE ci."projectId" = $1 AND ci."contentType"::text = $2 AND ci."shootForItemId" IS NULL
            AND ci.topic ~ ('^' || $3 || ' [0-9]+$') AND ${dateCond}
          ORDER BY ci."publishDate" DESC NULLS FIRST, ci.id DESC`,
        params,
      ).catch(() => []);
    if (auto.length > norm) {
      if (addOnly) return 0;
      const surplus = auto.length - norm;
      const deletable = auto.filter(r => r.status !== ContentPlanStatus.PUBLISHED && !r.prepDone
        && (r.undated || r.status === ContentPlanStatus.PLANNED));
      const del = deletable.slice(0, surplus);
      if (!del.length) return 0;
      const ids = del.map(r => r.id);
      const prep: Array<{ id: string; taskId: string | null }> = await this.repo.manager.query(
        `SELECT id, "taskId" FROM content_plan_items WHERE "shootForItemId" = ANY($1::uuid[])`, [ids],
      ).catch(() => []);
      try {
        await this.deleteWithTasks([...prep, ...del]);
      } catch (e) {
        this.logger.warn(`reconcileStub: заготовки не удалены: ${(e as Error).message}`);
        return 0;
      }
      return del.length;
    } else if (auto.length < norm) {
      const rows: ContentPlanItem[] = [];
      for (let i = auto.length; i < norm; i++) rows.push(this.repo.create({ projectId, contentType: type, topic: `${label} ${i + 1}`, status: ContentPlanStatus.PLANNED }));
      if (rows.length) await this.repo.save(rows).catch(() => {});
      return rows.length;
    }
    return 0;
  }

  /** Умный календарь: полностью очистить контент проекта (для сброса теста).
   *  Удаляет ВСЕ элементы content_plan_items проекта. Доску не затрагивает.
   *  15.11.2026: только руководство SMM или свой проект; задачи карточек —
   *  вместе с ними. */
  async smartClearProject(projectId: string, actor?: AccessUser | null) {
    if (!projectId) return { ok: true, deleted: 0 };
    await this.assertOwnContent(projectId, actor);
    const taskRows: Array<{ taskId: string }> = await this.repo.manager.query(
      `SELECT "taskId" FROM content_plan_items WHERE "projectId" = $1 AND "taskId" IS NOT NULL`, [projectId],
    ).catch(() => []);
    const res = await this.repo.delete({ projectId }).catch(() => ({ affected: 0 } as any));
    if (taskRows.length && (res?.affected ?? 0) > 0) {
      await this.taskRepo.delete(taskRows.map(r => r.taskId)).catch(() => undefined);
    }
    if ((res?.affected ?? 0) > 0) this.emitTasksChanged(projectId, taskRows.length ? { kind: 'delete' } : {});
    return { ok: true, deleted: res?.affected ?? 0 };
  }

  /** Умный календарь: быстрый апдейт позиции (перенос даты / статус) БЕЗ
   *  синхронизации задач и прочих побочных эффектов старой системы —
   *  это отдельный контур, не связанный с «Доской проектов» и канбаном. */
  /** Дата в виде YYYY-MM-DD (или null) — для сравнения и записи в журнал. */
  private dayOf(v: any): string | null {
    return !v ? null : (typeof v === 'string' ? v.slice(0, 10) : new Date(v).toISOString().slice(0, 10));
  }

  /** Запись в общий журнал активности. Контент-план раньше в него не писал,
   *  поэтому у перенесённых и отменённых задач не оставалось следа: дата
   *  просто перезаписывалась. Своих действий в enum нет — переиспользуем
   *  TASK_UPDATE/TASK_STATUS, а различает записи поле entity. */
  private async logItemAction(item: ContentPlanItem, action: ActivityAction, details: Record<string, any>, actor?: { id?: string; name?: string }) {
    try {
      const repo = this.repo.manager.getRepository(ActivityLog);
      await repo.save(repo.create({
        userId: actor?.id || null,
        userName: actor?.name || null,
        action,
        entity: 'content_plan_item',
        entityId: item.id,
        entityName: item.topic || null,
        details,
      } as any));
    } catch (e) {
      this.logger.warn(`logItemAction failed for ${item?.id}: ${(e as Error).message}`);
    }
  }

  /** История одной задачи контент-плана: перенос, закрытие, отмена.
   *  15.11.2026: только тем, кто видит карточку (исполнитель или видит проект). */
  async itemHistory(id: string, user?: AccessUser | null) {
    if (user) {
      if (typeof id !== 'string' || !UUID_RE.test(id)) return [];
      const item = await this.repo.findOne({ where: { id }, select: ['id', 'projectId', 'assigneeId'] as any });
      if (!item) return [];
      await this.assertCanViewItem(item, user);
    }
    const rows: any[] = await this.repo.manager.query(
      `SELECT a.action::text AS action, a.details AS details, a."userName" AS "userName",
              u.name AS "userFullName",
              to_char((a."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dushanbe', 'YYYY-MM-DD HH24:MI') AS at
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a."userId"
       WHERE a.entity = 'content_plan_item' AND a."entityId" = $1
       ORDER BY a."createdAt" DESC
       LIMIT 30`,
      [id],
    ).catch((e: any) => { this.logger.warn(`itemHistory failed: ${e?.message || e}`); return []; });
    return rows.map(r => ({
      at: r.at,
      who: r.userFullName || r.userName || null,
      ...(r.details || {}),
    }));
  }

  async smartUpdateItem(id: string, patch: { publishDate?: string | null; status?: ContentPlanStatus; publishTime?: string | null; durationMin?: number | null; shootPlace?: string | null; tiktok?: boolean }, actor?: { id?: string; name?: string; role?: string | null; secondaryRole?: string | null }) {
    const before = await this.repo.findOne({ where: { id } });
    if (actor && isProductionOnly(actor) && !before?.shootForItemId) {
      throw new ForbiddenException('Продюсер правит производство: съёмки, монтаж и дизайн. Публикации ведёт СММ-специалист');
    }
    // Свой проект (15.11.2026): SMM-специалист правит календарь только своих
    // проектов; руководство — любых; продюсер — производство любых.
    if (actor && before) {
      await this.assertOwnContent(before.projectId, actor, { production: !!before.shootForItemId });
    }
    // Окно переноса для продюсера — то же, что у исполнителя в «Моих
    // задачах» (updateMyWork): не в прошлое и не позже выхода публикации.
    // В коммите bdff091 это было обещано, но проверялось только там.
    if (actor && before?.shootForItemId && isProductionOnly(actor) && patch.publishDate) {
      const d = String(patch.publishDate).slice(0, 10);
      if (!ISO_DAY_RE.test(d)) throw new BadRequestException('Некорректная дата');
      if (d < dushanbeToday()) throw new BadRequestException('Нельзя перенести в прошлое');
      const parent = await this.repo.findOne({ where: { id: before.shootForItemId } });
      const out = this.dayOf(parent?.publishDate);
      if (out && d > out) throw new BadRequestException(`Нельзя позже дня выхода (${out.slice(8, 10)}.${out.slice(5, 7)})`);
    }
    const set: Partial<ContentPlanItem> = {};
    // Отменённой съёмке назначили новый день — она снова в работе (09.11.2026):
    // так съёмку, отменённую клиентом, переназначают, не заводя новую.
    if (patch.publishDate && !('status' in patch) && before?.prepStage === 'shoot'
      && before.status === ContentPlanStatus.CANCELLED) set.status = ContentPlanStatus.PLANNED;
    if ('publishDate' in patch) set.publishDate = patch.publishDate ? new Date(patch.publishDate) : null;
    // Время съёмки 'HH:MM' (или null — «Весь день»). tz-безопасно, отдельно от даты.
    if ('publishTime' in patch) set.publishTime = (typeof patch.publishTime === 'string' && /^\d{2}:\d{2}$/.test(patch.publishTime)) ? patch.publishTime : null;
    // Длительность в минутах (15..600) или null.
    if ('durationMin' in patch) { const d = Math.trunc(Number(patch.durationMin)); set.durationMin = Number.isFinite(d) && d >= 15 && d <= 600 ? d : null; }
    if ('status' in patch && patch.status) set.status = patch.status;
    // Место съёмки: пусто — студия, '@client' — адрес клиента, иначе текст.
    if ('shootPlace' in patch) {
      const v = typeof patch.shootPlace === 'string' ? patch.shootPlace.trim().slice(0, 300) : '';
      set.shootPlace = v || null;
    }
    // «Выложено в TikTok» (14.11.2026) — только у публикаций (не у съёмки,
    // монтажа, дизайна и не у сторис). Instagram — это status «published».
    const tiktokChanged = 'tiktok' in patch && !!before && !before.shootForItemId
      && before.contentType !== ContentItemType.STORY && !!patch.tiktok !== !!before.tiktokAt;
    if (tiktokChanged) set.tiktokAt = patch.tiktok ? new Date() : null;
    // Отметка публикации (15.11.2026) — см. publishedAtPatch.
    Object.assign(set, publishedAtPatch(set.status, before?.status));
    if (Object.keys(set).length) await this.repo.update(id, set);
    // Копия — вслед за статусом карточки (17.12.2026).
    if (set.status && set.status !== before?.status) {
      await this.syncCopyTasks([id], ContentPlanService.leftFinal(before?.status, set.status));
    }
    // Авто-съёмка при переносе рилса: если съёмки нет (удалили) или она без даты (сняли) —
    // создаём/возвращаем на X−1. Если съёмка на дате — НЕ двигаем (остаётся на месте).
    const item = await this.repo.findOne({ where: { id } });
    await this.ensurePrepForItem(item);

    // След в журнале: без него перенос молча стирает просрочку.
    if (before && item) {
      const wasDate = this.dayOf(before.publishDate), nowDate = this.dayOf(item.publishDate);
      if ('publishDate' in patch && wasDate !== nowDate) {
        await this.logItemAction(item, ActivityAction.TASK_UPDATE, { kind: 'move', from: wasDate, to: nowDate }, actor);
      }
      if ('status' in patch && patch.status && before.status !== patch.status) {
        await this.logItemAction(item, ActivityAction.TASK_STATUS,
          { kind: 'status', from: before.status, to: patch.status, plannedDate: nowDate }, actor);
      }
      if (tiktokChanged) {
        await this.logItemAction(item, ActivityAction.TASK_STATUS, { kind: 'tiktok', to: !!patch.tiktok, plannedDate: nowDate }, actor);
      }
    }
    if (Object.keys(set).length) this.shootChanged(before, actor?.id);
    if (item && before && set.status === ContentPlanStatus.PUBLISHED && before.status !== ContentPlanStatus.PUBLISHED) {
      await this.closeShootAfterEdit(item, actor);
    }
    // Перенос/статус/время в умном календаре раньше не слал событий — у
    // остальных карточка стояла на старом месте до перезагрузки (08.11.2026).
    // Пачка переносов у получателей сливается в одно обновление.
    if (before) this.emitTasksChanged(item?.projectId ?? before.projectId, { actorId: actor?.id ?? null });
    return { ok: true };
  }

  async remove(id: string, actor?: AccessUser | null) {
    const item = await this.findOne(id);
    // Удалять — в своём проекте (руководство — в любом), 15.11.2026.
    await this.assertOwnContent(item.projectId, actor);
    // Удаляем связанную задачу (если ещё жива).
    await this.removeTaskForItem(item);
    // Каскад: удаляем авто-съёмку этого рилса (если есть) вместе с её задачами.
    const prep = await this.repo.find({ where: { shootForItemId: id } });
    await this.deleteWithTasks(prep);
    await this.repo.remove(item);
    // Шлём и без задачи: карточка пропадает из умного календаря у всех.
    this.emitTasksChanged(item.projectId, item.taskId ? { taskId: item.taskId, kind: 'delete' } : {});
    return { message: 'Content plan item deleted' };
  }

  /** План-факт по проекту: сколько чего запланировано vs опубликовано.
   *  Используется в Wave 5 (план-факт) и в риск-скоринге. */
  async getPlanFactByProject(projectId: string, user?: AccessUser | null) {
    // Только тем, кто видит проект (15.11.2026).
    if (user) await assertCanViewProject(this.repo.manager, user, projectId);
    const rows = await this.repo
      .createQueryBuilder('c')
      .select('c.contentType', 'contentType')
      .addSelect('COUNT(*)', 'planned')
      .addSelect(`SUM(CASE WHEN c.status = 'published' THEN 1 ELSE 0 END)`, 'published')
      .addSelect(`SUM(CASE WHEN c.status = 'cancelled' THEN 1 ELSE 0 END)`, 'cancelled')
      .where('c.projectId = :pid', { pid: projectId })
      .groupBy('c.contentType')
      .getRawMany();

    return rows.map(r => ({
      contentType: r.contentType,
      planned: Number(r.planned),
      published: Number(r.published),
      cancelled: Number(r.cancelled),
      remaining: Math.max(0, Number(r.planned) - Number(r.published) - Number(r.cancelled)),
    }));
  }

  /** Текущий месяц по бизнес-зоне (Душанбе), формат YYYY-MM. */
  private currentYm(): string {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dushanbe' }).slice(0, 7);
  }

  /** Границы ТЕКУЩЕГО цикла (в котором сегодня) по дню старта anchor.
   *  «Сегодня» — по Душанбе (15.11.2026): сервер в UTC, и с полуночи до 05:00
   *  по Душанбе в день старта цикла заготовки считались по прошлому циклу. */
  private currentCycleBounds(anchor: number): { start: string; end: string } {
    const today = new Date(`${dushanbeToday()}T00:00:00`);
    const dim = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
    const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
    const anchorThis = Math.min(anchor, dim(y, m));
    let sy = y, sm = m;
    if (d < anchorThis) { sm -= 1; if (sm < 0) { sm = 11; sy -= 1; } }
    const sAnchor = Math.min(anchor, dim(sy, sm));
    const start = new Date(sy, sm, sAnchor);
    const nAnchor = Math.min(anchor, dim(start.getFullYear(), start.getMonth() + 1));
    const end = new Date(start.getFullYear(), start.getMonth() + 1, nAnchor);
    end.setDate(end.getDate() - 1);
    const iso = (dt: Date) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    return { start: iso(start), end: iso(end) };
  }

  // ─── Авторасстановка публикаций (вариант 2, 06.10.2026) ────────────────

  /** Правила из smmData.autoPlan → проверенный вид с умолчаниями. */
  sanitizeAutoPlan(raw: any): AutoPlanRules {
    const days = (v: any, def: number[]): number[] => Array.isArray(v)
      ? [...new Set<number>(v.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
      : def;
    const time = (v: any, def: string): string => (typeof v === 'string' && AUTO_TIME_RE.test(v) ? v : def);
    const lead = Math.trunc(Number(raw?.shootLead));
    return {
      reelDays: days(raw?.reelDays, [0, 2, 4]),
      postDays: days(raw?.postDays, [1, 3]),
      reelTime: time(raw?.reelTime, '19:00'),
      postTime: time(raw?.postTime, '12:00'),
      shootLead: Number.isFinite(lead) && lead >= 1 && lead <= 5 ? lead : 2,
      shootTime: time(raw?.shootTime, '11:00'),
      sep: raw?.sep !== false,
      spread: raw?.spread !== false,
      auto: raw?.auto === true,
    };
  }

  /** Сегодня по Душанбе, YYYY-MM-DD. */
  private todayDushanbe(): string {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dushanbe' });
  }

  private static isoOf(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private static addDaysIso(iso: string, n: number): string {
    const d = new Date(`${iso}T00:00:00`);
    d.setDate(d.getDate() + n);
    return ContentPlanService.isoOf(d);
  }

  /** Вышла или отменена — такую позицию авторасстановка не ставит (16.12.2026). */
  static isClosedStatus(status: any): boolean {
    return status === ContentPlanStatus.PUBLISHED || status === ContentPlanStatus.CANCELLED;
  }

  /** Этот цикл уже расставлен (16.12.2026). Раньше сравнивали lastCycle только
   *  с началом окна: сменили день начала цикла (1 → 6) — окно сдвинулось, и
   *  утренний проход расставлял тот же месяц второй раз. Теперь цикл считается
   *  расставленным, если отметка лежит внутри текущего окна. */
  static cycleAlreadyPlanned(lastCycle: any, win: { start: string; end: string }): boolean {
    return typeof lastCycle === 'string' && ISO_DAY_RE.test(lastCycle) && lastCycle >= win.start && lastCycle <= win.end;
  }

  /** Окно цикла так же, как его видит календарь (activeCycle на фронте): если
   *  задан якорь и сегодня раньше него — предстоящий цикл, иначе цикл с сегодняшним днём. */
  private activeCycleWindow(project: Project | null | undefined, todayIso: string): { start: string; end: string } | null {
    const day = Number(project?.smmData?.cycleStartDay);
    if (!Number.isFinite(day) || day < 1) return null;
    const anchor = project?.smmData?.cycleAnchor;
    const ref = typeof anchor === 'string' && ISO_DAY_RE.test(anchor) && todayIso < anchor ? anchor : todayIso;
    const r = new Date(`${ref}T00:00:00`);
    const dim = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
    const y = r.getFullYear(), m = r.getMonth(), d = r.getDate();
    const anchorThis = Math.min(day, dim(y, m));
    let sy = y, sm = m;
    if (d < anchorThis) { sm -= 1; if (sm < 0) { sm = 11; sy -= 1; } }
    const start = new Date(sy, sm, Math.min(day, dim(sy, sm)));
    const nAnchor = Math.min(day, dim(start.getFullYear(), start.getMonth() + 1));
    const end = new Date(start.getFullYear(), start.getMonth() + 1, nAnchor);
    end.setDate(end.getDate() - 1);
    return { start: ContentPlanService.isoOf(start), end: ContentPlanService.isoOf(end) };
  }

  /** Раскладка по правилам: подходящие дни недели внутри цикла, равномерно.
   *  Рилс — когда съёмка успевает (не раньше завтра), пост — когда успевает
   *  дизайн. Занятые дни проекта, дни рилсов (для постов) и дни других проектов
   *  специалиста обходим, если подходящих дней хватает. */
  static planDates(input: {
    window: { start: string; end: string }; today: string; startFrom?: string | null;
    rules: AutoPlanRules; reels: number; posts: number; taken: Set<string>; busy: Set<string>;
  }): { reels: string[]; posts: string[] } {
    const { window: w, today, rules } = input;
    const add = ContentPlanService.addDaysIso;
    const maxIso = (...xs: string[]) => xs.reduce((a, b) => (a > b ? a : b));
    const from = input.startFrom && ISO_DAY_RE.test(input.startFrom) ? input.startFrom : add(today, 1);
    const rMin = maxIso(w.start, from, add(today, 1 + rules.shootLead));
    const pMin = maxIso(w.start, from, add(today, 2));
    const weekday = (d: string) => (new Date(`${d}T00:00:00`).getDay() + 6) % 7;
    const cands = (min: string, days: number[]) => {
      const out: string[] = [];
      for (let d = min, guard = 0; d <= w.end && guard < 400; d = add(d, 1), guard++) {
        if (days.includes(weekday(d))) out.push(d);
      }
      return out;
    };
    const prefer = (pool: string[], bad: Set<string>, k: number) => {
      const ok = pool.filter(d => !bad.has(d));
      return ok.length >= k ? ok : pool;
    };
    const pick = (pool: string[], k: number) => {
      if (k <= 0) return [];
      if (pool.length <= k) return pool.slice();
      const out: string[] = [];
      for (let i = 0; i < k; i++) out.push(pool[Math.floor((i + 0.5) * pool.length / k)]);
      return out;
    };
    let rPool = prefer(cands(rMin, rules.reelDays), input.taken, input.reels);
    if (rules.spread) rPool = prefer(rPool, input.busy, input.reels);
    const reels = pick(rPool, input.reels);
    let pPool = prefer(cands(pMin, rules.postDays), input.taken, input.posts);
    if (rules.sep) pPool = prefer(pPool, new Set(reels), input.posts);
    if (rules.spread) pPool = prefer(pPool, input.busy, input.posts);
    return { reels, posts: pick(pPool, input.posts) };
  }

  /** Сохранить правила проекта и поставить публикации на даты, которые
   *  показал планировщик. Позиция без itemId — недостающая до нормы: заводим
   *  заготовку «Рилс N» / «Пост N». */
  async applyAutoPlan(projectId: string, body: any, actor?: AccessUser & { name?: string }) {
    const projectRepo = this.repo.manager.getRepository(Project);
    if (typeof projectId !== 'string' || !UUID_RE.test(projectId)) throw new NotFoundException('Проект не найден');
    const project = await projectRepo.findOne({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Проект не найден');
    if (project.projectType !== 'SMM') throw new BadRequestException('Авторасстановка — только для SMM-проектов');
    if (project.isOneOffSystem) throw new BadRequestException('Служебный проект не расставляется');
    // Расставлять — только свой проект (руководство — любой), 15.11.2026.
    await this.assertOwnContent(projectId, actor);
    const rules = this.sanitizeAutoPlan(body?.rules);
    const today = this.todayDushanbe();
    const win = this.activeCycleWindow(project, today);
    const list = [
      ...(Array.isArray(body?.reels) ? body.reels : []).map((x: any) => ({ itemId: x?.itemId ?? null, date: x?.date, type: ContentItemType.REEL })),
      ...(Array.isArray(body?.posts) ? body.posts : []).map((x: any) => ({ itemId: x?.itemId ?? null, date: x?.date, type: ContentItemType.POST })),
    ].slice(0, 120);
    const res = await this.placeItems(project, list, rules, win, today, actor ? { id: actor.id ?? undefined, name: actor.name } : undefined);
    // Правила — в проект. Этот цикл расставлен руками, поэтому автозапуск
    // отмечаем как сделанный: следующий сработает в начале нового цикла.
    // Пишем только ключ autoPlan — атомарно (15.11.2026).
    const fresh = await projectRepo.findOne({ where: { id: projectId } });
    const prevAuto: any = (fresh?.smmData || project.smmData || {})?.autoPlan;
    await patchSmmData(this.repo.manager, projectId, {
      autoPlan: { ...rules, lastCycle: win?.start ?? prevAuto?.lastCycle ?? null },
    });
    // Шлём и при placed = 0: правила авторасстановки сохранены в проект.
    this.emitTasksChanged(projectId, { actorId: actor?.id ?? null });
    return { ok: true, ...res };
  }

  private async placeItems(
    project: Project,
    list: Array<{ itemId: string | null; date: any; type: ContentItemType }>,
    rules: AutoPlanRules,
    win: { start: string; end: string } | null,
    today: string,
    actor?: { id?: string; name?: string },
  ): Promise<{ placed: number; skipped: number }> {
    const tomorrow = ContentPlanService.addDaysIso(today, 1);
    // Номер следующей заготовки «Рилс N» — после уже заведённых в этом цикле.
    const stubNo: Record<string, number> = {};
    const nextStubNo = async (type: ContentItemType, label: string) => {
      if (stubNo[type] == null) {
        const rows: any[] = await this.repo.manager.query(
          `SELECT topic FROM content_plan_items
            WHERE "projectId" = $1 AND "contentType"::text = $2 AND "shootForItemId" IS NULL
              AND topic ~ ('^' || $3 || ' [0-9]+$')
              AND ("publishDate" IS NULL${win ? ` OR "publishDate"::date >= $4::date` : ''})`,
          win ? [project.id, String(type), label, win.start] : [project.id, String(type), label],
        ).catch(() => []);
        stubNo[type] = rows.reduce((mx, r) => Math.max(mx, Number(String(r.topic).replace(/\D+/g, '')) || 0), 0);
      }
      stubNo[type] += 1;
      return stubNo[type];
    };
    let placed = 0, skipped = 0;
    for (const pl of list) {
      const date = String(pl?.date || '');
      if (!ISO_DAY_RE.test(date) || date < tomorrow || (win && (date < win.start || date > win.end))) { skipped++; continue; }
      let item: ContentPlanItem | null = null;
      if (pl.itemId) {
        item = await this.repo.findOne({ where: { id: String(pl.itemId) } }).catch(() => null);
        // Чужая позиция, задача подготовки или её уже поставили на дату — не трогаем.
        // Вышедшее и отменённое тоже (16.12.2026, заявка Навруза): авторасстановка
        // ставила рилсы, опубликованные в ноябре, на свободные дни декабря.
        if (!item || item.projectId !== project.id || item.shootForItemId || item.publishDate
          || ContentPlanService.isClosedStatus(item.status)) { skipped++; continue; }
      } else {
        const label = pl.type === ContentItemType.REEL ? 'Рилс' : 'Пост';
        const n = await nextStubNo(pl.type, label);
        item = await this.repo.save(this.repo.create({
          projectId: project.id, contentType: pl.type, topic: `${label} ${n}`, status: ContentPlanStatus.PLANNED,
        }));
      }
      const isReel = item.contentType === ContentItemType.REEL;
      await this.repo.update(item.id, { publishDate: new Date(date), publishTime: isReel ? rules.reelTime : rules.postTime });
      const fresh = await this.repo.findOne({ where: { id: item.id } });
      await this.ensurePrepForItem(fresh, { shootLead: rules.shootLead, shootTime: rules.shootTime });
      if (fresh) await this.logItemAction(fresh, ActivityAction.TASK_UPDATE, { kind: 'move', from: null, to: date }, actor);
      placed++;
    }
    return { placed, skipped };
  }

  /** Дни окна, где у специалистов проекта уже стоят публикации их других проектов. */
  private async busyDaysFor(project: Project, win: { start: string; end: string }): Promise<Set<string>> {
    const ids: string[] = Array.isArray(project.smmData?.smmSpecialistIds) ? project.smmData.smmSpecialistIds.map(String) : [];
    if (!ids.length) return new Set();
    const rows: any[] = await this.repo.manager.query(
      `SELECT DISTINCT to_char(ci."publishDate"::date, 'YYYY-MM-DD') AS date
         FROM content_plan_items ci
         JOIN projects pr ON pr.id = ci."projectId"
        WHERE ci."projectId" <> $1 AND ci."shootForItemId" IS NULL AND ci."contentType" <> 'story'
          AND ci."publishDate"::date >= $2::date AND ci."publishDate"::date <= $3::date
          AND pr."smmData" -> 'smmSpecialistIds' ?| $4::text[]`,
      [project.id, win.start, win.end, ids],
    ).catch(() => []);
    return new Set(rows.map(r => String(r.date)));
  }

  /** Расставить цикл проекта по его правилам (автозапуск в начале цикла). */
  private async autoPlanProject(project: Project, win: { start: string; end: string }, today: string): Promise<number> {
    const rules = this.sanitizeAutoPlan(project.smmData?.autoPlan);
    const pubs: any[] = await this.repo.manager.query(
      `SELECT "contentType"::text AS kind, to_char("publishDate"::date, 'YYYY-MM-DD') AS date
         FROM content_plan_items
        WHERE "projectId" = $1 AND "contentType" <> 'story' AND "shootForItemId" IS NULL
          AND "publishDate"::date >= $2::date AND "publishDate"::date <= $3::date`,
      [project.id, win.start, win.end],
    ).catch(() => []);
    const backlog: any[] = await this.repo.manager.query(
      `SELECT id, "contentType"::text AS kind FROM content_plan_items
        WHERE "projectId" = $1 AND "contentType" <> 'story' AND "shootForItemId" IS NULL
          AND "publishDate" IS NULL AND status::text NOT IN ('published', 'cancelled')
        ORDER BY "createdAt" ASC, topic ASC`,
      [project.id],
    ).catch(() => []);
    const schedR = pubs.filter(r => r.kind === 'reel').length;
    const schedP = pubs.length - schedR;
    const blR = backlog.filter(r => r.kind === 'reel');
    const blP = backlog.filter(r => r.kind !== 'reel');
    const normR = Number(project.smmData?.normReels), normP = Number(project.smmData?.normPosts);
    const needR = Number.isFinite(normR) && normR > 0 ? Math.max(0, normR - schedR) : blR.length;
    const needP = Number.isFinite(normP) && normP > 0 ? Math.max(0, normP - schedP) : blP.length;
    if (!needR && !needP) return 0;
    const plan = ContentPlanService.planDates({
      window: win, today, startFrom: win.start, rules, reels: needR, posts: needP,
      taken: new Set(pubs.map(r => String(r.date))),
      busy: rules.spread ? await this.busyDaysFor(project, win) : new Set(),
    });
    const list = [
      ...plan.reels.map((date, i) => ({ date, itemId: blR[i]?.id ?? null, type: ContentItemType.REEL })),
      ...plan.posts.map((date, i) => ({ date, itemId: blP[i]?.id ?? null, type: ContentItemType.POST })),
    ];
    const res = await this.placeItems(project, list, rules, win, today, { name: 'Авторасстановка' });
    if (res.placed) this.emitTasksChanged(project.id);
    return res.placed;
  }

  /** Утренний проход: у кого с включённым «Каждый цикл — автоматически»
   *  начался новый цикл — расставляем по правилам. Каждый цикл — один раз
   *  (smmData.autoPlan.lastCycle). Возвращает, кого уведомить. */
  async autoPlanTick(): Promise<Array<{ projectName: string; placed: number; window: { start: string; end: string }; notify: string[] }>> {
    const projectRepo = this.repo.manager.getRepository(Project);
    // Служебный проект «Одноразовые съёмки» не расставляем (15.11.2026).
    const projects = await projectRepo.find({ where: { projectType: 'SMM', isArchived: false, isOneOffSystem: false } as any }).catch(() => [] as Project[]);
    const today = this.todayDushanbe();
    const out: Array<{ projectName: string; placed: number; window: { start: string; end: string }; notify: string[] }> = [];
    for (const p of projects) {
      if (String(p.status) === 'archived') continue;
      // Проект на паузе (16.12.2026) — не расставляем.
      if (String(p.status) === ProjectStatus.ON_HOLD) continue;
      const ap: any = p.smmData?.autoPlan;
      if (!ap || ap.auto !== true) continue;
      const win = this.activeCycleWindow(p, today);
      if (!win || today < win.start || ContentPlanService.cycleAlreadyPlanned(ap.lastCycle, win)) continue;
      try {
        const placed = await this.autoPlanProject(p, win, today);
        const fresh = await projectRepo.findOne({ where: { id: p.id } });
        const sd: any = { ...(fresh?.smmData || p.smmData || {}) };
        sd.autoPlan = { ...(sd.autoPlan || {}), lastCycle: win.start };
        // Только ключ autoPlan — атомарно (15.11.2026).
        await patchSmmData(this.repo.manager, p.id, { autoPlan: sd.autoPlan });
        const spec: string[] = Array.isArray(sd.smmSpecialistIds) ? sd.smmSpecialistIds.map(String) : [];
        const notify = spec.length ? spec : (p.managerId ? [p.managerId] : []);
        out.push({ projectName: p.name, placed, window: win, notify });
      } catch (e) {
        this.logger.warn(`autoPlan ${p.id} failed: ${(e as Error).message}`);
      }
    }
    return out;
  }

  /**
   * Календарь производства за месяц: что и когда ПУБЛИКОВАТЬ (из контент-
   * плана, по publishDate) и что и когда СНИМАТЬ (из shoot_sessions, по date).
   * Фокус на проектах руководителя, без KPI. Готовность/цвет считает фронт.
   *
   * Только SMM-проекты: у раздела «Разработка» свой календарь — вид
   * «Календарь» на доске задач (решение владельца 14.10.2026, направления
   * не смешиваем).
   */
  /** projectId — только один проект (страница SMM-проекта, 19.10.2026):
   *  раньше она грузила календарь всех проектов, чтобы показать один.
   *  Цвета проектов при этом считаются по всем — отдаём colorIds. */
  async smmCalendar(from?: string, to?: string, actorId?: string, projectId?: string) {
    // Диапазон дат [from, to] (YYYY-MM-DD). По умолчанию — текущий месяц.
    const ym = this.currentYm();
    const f = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : `${ym}-01`;
    const lastDay = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
    const t = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : `${ym}-${String(lastDay).padStart(2, '0')}`;

    const projectRepo = this.repo.manager.getRepository(Project);
    const one = projectId && /^[0-9a-f-]{36}$/i.test(projectId) ? projectId : null;
    // Служебный проект «Одноразовые съёмки» в календаре СММ не показываем —
    // как и в списке проектов (15.11.2026).
    const all = await projectRepo.find({ where: one
      ? { projectType: 'SMM', id: one, isOneOffSystem: false }
      : { projectType: 'SMM', isOneOffSystem: false } });
    const active = all.filter(p => String(p.status) !== 'archived');
    // Цвет проекта зависит от его места среди всех активных SMM-проектов.
    const colorIds: string[] | undefined = one
      ? (await this.repo.manager.query(
          `SELECT id FROM projects WHERE "projectType" = 'SMM' AND COALESCE(status::text, '') <> 'archived'
             AND "isOneOffSystem" = false`,
        ).catch(() => [] as any[])).map((r: any) => String(r.id))
      : undefined;
    const nameById = new Map(active.map(p => [p.id, p.name] as const));
    // TikTok (17.11.2026): включён ли он — на дату публикации, по журналу
    // проекта (smmData.tiktokLog); по умолчанию у всех.
    const smmDataById = new Map(active.map(p => [p.id, p.smmData] as const));
    // «Мои проекты» — то же правило, что в кабинете специалиста: менеджер,
    // участник или назначенный SMM-специалист проекта.
    const memberOf = new Set<string>();
    if (actorId) {
      const rows: any[] = await this.repo.manager.query(
        `SELECT "projectsId" AS id FROM project_members WHERE "usersId" = $1`, [actorId],
      ).catch(() => []);
      rows.forEach(r => memberOf.add(String(r.id)));
    }
    const specIds = (p: Project): string[] =>
      Array.isArray(p.smmData?.smmSpecialistIds) ? p.smmData.smmSpecialistIds.map(String) : [];
    // Даты проекта (начало работы / конец) — для окна «Настройки проекта».
    const dOnly = (v: any): string | null =>
      !v ? null : (typeof v === 'string' ? v.slice(0, 10) : new Date(v).toISOString().slice(0, 10));
    const num = (v: any): number | null => (Number.isFinite(Number(v)) ? Number(v) : null);
    const projects = active
      .map(p => ({
        id: p.id, name: p.name,
        startDate: dOnly(p.startDate), endDate: dOnly(p.endDate),
        cycleStartDay: p.smmData ? num(p.smmData.cycleStartDay) : null,
        cycleAnchor: p.smmData && typeof p.smmData.cycleAnchor === 'string' ? p.smmData.cycleAnchor : null,
        normReels: p.smmData ? num(p.smmData.normReels) : null,
        normPosts: p.smmData ? num(p.smmData.normPosts) : null,
        // Для страницы «Сторисы»: месячная норма сторис (равномерно делится на дни) + дневная (KPI),
        // и дата, с которой проект ждёт сторис.
        storiesPerMonth: p.smmData ? num((p.smmData as any).storiesPerMonth) : null,
        storiesPerDay: p.smmData ? num((p.smmData as any).storiesPerDay) : null,
        // Архив историй — проект больше не требует сторис. Страница «Сторисы»
        // без этого флага красила такие проекты каждый день.
        storiesArchived: !!(p as any).storiesArchived,
        isArchived: !!(p as any).isArchived,
        since: dOnly((p as any).createdAt),
        // Авторасстановка: специалисты проекта (чьи другие проекты учитывать),
        // «мой ли проект» для переключателя «Мои / Все» и сохранённые правила.
        specialistIds: specIds(p),
        mine: !!actorId && (p.managerId === actorId || memberOf.has(p.id) || specIds(p).includes(actorId)),
        autoPlan: p.smmData?.autoPlan ? this.sanitizeAutoPlan(p.smmData.autoPlan) : null,
        // Адрес съёмок проекта — подсказка у поля «Другое место».
        shootAddress: typeof p.smmData?.shootAddress === 'string' ? p.smmData.shootAddress : null,
        // На паузе (16.12.2026): с какого дня — для подписи «на паузе с 16 дек.».
        paused: String(p.status) === ProjectStatus.ON_HOLD,
        pausedAt: String(p.status) === ProjectStatus.ON_HOLD && typeof p.smmData?.pausedAt === 'string' ? p.smmData.pausedAt : null,
      }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
    // Проект на паузе (16.12.2026, заявка Навруза): в общем календаре его
    // публикаций, съёмок и «Не запланировано» нет; сам проект в списке остаётся
    // (paused) — страница «Проекты» показывает его серым. Запрос одного проекта
    // (его страница) отдаёт всё как есть. Сторис пауза не трогает: их план и
    // KPI ведёт «Архив историй», как раньше.
    const allIds = active.map(p => p.id);
    const ids = active.filter(p => one || String(p.status) !== ProjectStatus.ON_HOLD).map(p => p.id);
    if (!allIds.length) return { from: f, to: t, events: [], projects, backlog: [], colorIds };

    // Умный календарь работает на СВОЁМ хранилище (content_plan_items),
    // отдельном от «Доски проектов». Контент управляется НОРМОЙ цикла
    // (генерируется при сохранении цикла), Доска не копируется.

    // Публикации — из собственного хранилища (content_plan_items), по publishDate.
    const pubs: any[] = await this.repo.manager.query(
      `SELECT ci."projectId" AS "projectId", ci.id AS "itemId", ci."assigneeId" AS "assigneeId",
              ci."contentType" AS "itemKind", ci.topic AS title, ci."scriptText" AS "scriptText",
              ci.status AS status, ci."taskId" AS "taskId",
              ci.caption AS caption, ci."fileLink" AS "fileLink",
              to_char(ci."updatedAt"::date, 'YYYY-MM-DD') AS "changedAt",
              -- tiktokAt — timestamptz: в местное время Душанбе переводит один
              -- AT TIME ZONE (15.11.2026; двойной переводил в обратную сторону).
              to_char((ci."tiktokAt" AT TIME ZONE 'Asia/Dushanbe')::date, 'YYYY-MM-DD') AS "tiktokAt",
              ci."publishTime" AS time, ci."durationMin" AS "durationMin",
              to_char(ci."publishDate"::date, 'YYYY-MM-DD') AS date
       FROM content_plan_items ci
       WHERE ci."projectId" = ANY($1::uuid[])
         AND ci."contentType" <> 'story'
         AND ci."shootForItemId" IS NULL
         AND ci."publishDate" IS NOT NULL
         AND ci."publishDate"::date >= ($2)::date AND ci."publishDate"::date <= ($3)::date`,
      [ids, f, t],
    ).catch((e: any) => { this.logger.warn(`smmCalendar pubs failed: ${e?.message || e}`); return []; });

    // Авто-съёмки под рилсы — тоже content_plan_items, но со shootForItemId (= id рилса).
    // Отдельны от рилсов; двигаются независимо. reelId нужен для линии-связки на фронте.
    const shootItems: any[] = await this.repo.manager.query(
      `SELECT ci."projectId" AS "projectId", ci.id AS "itemId", ci."assigneeId" AS "assigneeId", ci."shootForItemId" AS "reelId",
              ci."prepStage" AS "prepStage",
              ci.status AS status, ci."fileLink" AS "fileLink",
              to_char(ci."updatedAt"::date, 'YYYY-MM-DD') AS "changedAt",
              reel.topic AS "reelTopic", reel."scriptText" AS "reelScript", reel."contentType" AS "parentType",
              to_char(reel."publishDate"::date, 'YYYY-MM-DD') AS "reelDate",
              ci."publishTime" AS time, ci."durationMin" AS "durationMin", ci."shootPlace" AS place,
              au.name AS "assigneeName",
              to_char(ci."publishDate"::date, 'YYYY-MM-DD') AS date
       FROM content_plan_items ci
       LEFT JOIN content_plan_items reel ON reel.id = ci."shootForItemId"
       LEFT JOIN users au ON au.id = ci."assigneeId"
       WHERE ci."projectId" = ANY($1::uuid[])
         AND ci."shootForItemId" IS NOT NULL
         AND ci."publishDate" IS NOT NULL
         AND ci."publishDate"::date >= ($2)::date AND ci."publishDate"::date <= ($3)::date`,
      [ids, f, t],
    ).catch((e: any) => { this.logger.warn(`smmCalendar shootItems failed: ${e?.message || e}`); return []; });

    // Съёмки — из shoot_sessions.
    const shoots: any[] = await this.repo.manager.query(
      `SELECT s.id, s."projectId" AS "projectId", s.title, s.time, s.location, s.note,
              to_char(s.date::date, 'YYYY-MM-DD') AS date
       FROM shoot_sessions s
       WHERE s.date IS NOT NULL
         AND s."projectId" = ANY($1::uuid[])
         AND s.date::date >= ($2)::date AND s.date::date <= ($3)::date
       ORDER BY s.date ASC`,
      [ids, f, t],
    ).catch((e: any) => { this.logger.warn(`smmCalendar shoots failed: ${e?.message || e}`); return []; });

    // Сторис — из журнала сторисмейкера (story_logs), а не контент-плана.
    // Нужны точками в мини-календарях; в большом календаре сторис скрыты.
    const storyRows: any[] = await this.repo.manager.query(
      `SELECT sl."projectId" AS "projectId", to_char(sl.date::date, 'YYYY-MM-DD') AS date,
              SUM(sl."storiesCount")::int AS cnt
       FROM story_logs sl
       WHERE sl."projectId" = ANY($1::uuid[]) AND sl."storiesCount" > 0
         AND sl.date::date >= ($2)::date AND sl.date::date <= ($3)::date
       GROUP BY sl."projectId", sl.date`,
      [allIds, f, t],
    ).catch((e: any) => { this.logger.warn(`smmCalendar stories failed: ${e?.message || e}`); return []; });

    const events = [
      ...shoots.map(s => ({
        id: `shoot:${s.id}`, shootId: s.id, kind: 'shoot', date: s.date,
        projectId: s.projectId, projectName: nameById.get(s.projectId) || '',
        title: s.title || 'Съёмка', time: s.time || null, location: s.location || null, note: s.note || null,
      })),
      ...pubs.map(p => ({
        id: `item:${p.itemId}`, itemId: p.itemId, kind: 'publication', date: p.date,
        // Исполнитель нужен сетке «Задачи недели»: без него SMM-специалист
        // выглядит незагруженным, хотя у него восемь рилсов за неделю.
        assigneeId: p.assigneeId || null,
        projectId: p.projectId, projectName: nameById.get(p.projectId) || '',
        contentType: p.itemKind === 'reel' ? 'reel' : 'design',
        topic: p.title || null, scriptText: p.scriptText || null, status: p.status || undefined, taskId: p.taskId || null,
        // TikTok (14.11.2026): нужен ли он этой публикации и когда отметили.
        tiktok: tiktokNeeded(smmDataById.get(p.projectId), p.date), tiktokAt: p.tiktokAt || null,
        // Проект выходит и в Telegram-канале (16.12.2026) — подсказка в окне публикации.
        ...(smmDataById.get(p.projectId)?.telegram === true ? { telegram: true } : {}),
        time: p.time || null,   // время съёмки ('HH:MM') — для часовой сетки недели
        durationMin: Number(p.durationMin) > 0 ? Number(p.durationMin) : null, // длительность (мин)
      })),
      ...shootItems.map(s => ({
        id: `item:${s.itemId}`, itemId: s.itemId, kind: 'shoot', date: s.date, changedAt: s.changedAt || null,
        assigneeId: s.assigneeId || null, assigneeName: s.assigneeName || null,
        fileLink: s.fileLink || null,
        projectId: s.projectId, projectName: nameById.get(s.projectId) || '',
        title: s.reelTopic || null, time: s.time || null,   // название родителя (рилс/пост) = название задачи подготовки
        // Где снимаем (09.11.2026): студия — без подписи, «У клиента» или текст.
        location: shootPlaceLabel(s.place), placeKind: shootPlaceKind(s.place),
        scriptText: s.reelScript || null, reelDate: s.reelDate || null, parentKind: s.parentType || null, // описание/дата/тип родителя — для модалки
        // Этап подготовки: shoot — съёмка, edit — монтаж, design — макет.
        // Легаси-карточки без этапа: пост → дизайн, остальное → съёмка.
        prepStage: s.prepStage || (s.parentType === 'post' ? 'design' : 'shoot'),
        status: s.status || undefined, // статус задачи подготовки — для отметки «готово» в панели дня
        durationMin: Number(s.durationMin) > 0 ? Number(s.durationMin) : null,
        reelId: s.reelId, // связь с родителем → линия-связка на фронте
      })),
      ...storyRows.map(s => ({
        id: `story:${s.projectId}:${s.date}`, kind: 'publication', date: s.date,
        projectId: s.projectId, projectName: nameById.get(s.projectId) || '',
        contentType: 'story', topic: `Сторис ×${s.cnt}`, status: 'published',
        count: Number(s.cnt) || 0, // фактически опубликовано за день (для заливки статуса на странице «Сторисы»)
      })),
    ];

    // «Не запланировано» — контент без даты публикации и съёмки без даты
    // (их перетаскивают на календарь из панели сверху). Диапазон не важен.
    // caption / fileLink / changedAt раньше не выбирались — в «Не
    // запланировано» они всегда приходили null (15.11.2026).
    const bpubs: any[] = await this.repo.manager.query(
      `SELECT ci."projectId" AS "projectId", ci.id AS "itemId",
              ci."contentType" AS "itemKind", ci.topic AS title, ci."scriptText" AS "scriptText",
              ci.caption AS caption, ci."fileLink" AS "fileLink",
              to_char(ci."updatedAt"::date, 'YYYY-MM-DD') AS "changedAt"
       FROM content_plan_items ci
       WHERE ci."projectId" = ANY($1::uuid[])
         AND ci."contentType" <> 'story' AND ci."shootForItemId" IS NULL AND ci."publishDate" IS NULL
         -- Вышедшее и отменённое расставлять не нужно (16.12.2026): у Навруза
         -- «Не запланировано» было забито опубликованными рилсами, снятыми с дат,
         -- и «Расставить N» брало их вместо новых.
         AND ci.status::text NOT IN ('published', 'cancelled')`,
      [ids],
    ).catch((e: any) => { this.logger.warn(`smmCalendar backlog pubs failed: ${e?.message || e}`); return []; });
    // Несплан­ированные авто-съёмки (сняли с даты) — тоже в «Не запланировано».
    const bshootItems: any[] = await this.repo.manager.query(
      `SELECT ci."projectId" AS "projectId", ci.id AS "itemId", ci."shootForItemId" AS "reelId",
              ci."prepStage" AS "prepStage",
              reel.topic AS "reelTopic", reel."scriptText" AS "reelScript", reel."contentType" AS "parentType",
              to_char(reel."publishDate"::date, 'YYYY-MM-DD') AS "reelDate"
       FROM content_plan_items ci
       LEFT JOIN content_plan_items reel ON reel.id = ci."shootForItemId"
       WHERE ci."projectId" = ANY($1::uuid[]) AND ci."shootForItemId" IS NOT NULL AND ci."publishDate" IS NULL
         -- Готовую и отменённую подготовку расставлять не нужно (16.12.2026):
         -- у Sabt в «Не запланировано» висели 6 уже снятых съёмок и дизайнов.
         AND ci.status::text NOT IN ('published', 'cancelled')`,
      [ids],
    ).catch((e: any) => { this.logger.warn(`smmCalendar backlog shootItems failed: ${e?.message || e}`); return []; });
    const bshoots: any[] = await this.repo.manager.query(
      `SELECT s.id, s."projectId" AS "projectId", s.title, s.location
       FROM shoot_sessions s
       WHERE s."projectId" = ANY($1::uuid[]) AND s.date IS NULL
       ORDER BY s."createdAt" ASC`,
      [ids],
    ).catch((e: any) => { this.logger.warn(`smmCalendar backlog shoots failed: ${e?.message || e}`); return []; });

    const backlog = [
      ...bpubs.map(c => ({
        id: `item:${c.itemId}`, itemId: c.itemId, kind: 'publication', changedAt: c.changedAt || null,
        caption: c.caption || null, fileLink: c.fileLink || null,
        projectId: c.projectId, projectName: nameById.get(c.projectId) || '',
        contentType: c.itemKind === 'reel' ? 'reel' : 'design', topic: c.title || null, scriptText: c.scriptText || null,
      })),
      ...bshoots.map(s => ({
        id: `shoot:${s.id}`, shootId: s.id, kind: 'shoot',
        projectId: s.projectId, projectName: nameById.get(s.projectId) || '',
        title: s.title || 'Съёмка', location: s.location || null,
      })),
      ...bshootItems.map(s => ({
        id: `item:${s.itemId}`, itemId: s.itemId, kind: 'shoot',
        projectId: s.projectId, projectName: nameById.get(s.projectId) || '',
        title: s.reelTopic || null, scriptText: s.reelScript || null, reelDate: s.reelDate || null, parentKind: s.parentType || null, reelId: s.reelId,
        prepStage: s.prepStage || (s.parentType === 'post' ? 'design' : 'shoot'),
      })),
    ];

    return { from: f, to: t, events, projects, backlog, colorIds };
  }

  /** Перенос старой съёмочной сессии (наследие удалённой «Доски проектов»)
   *  на другую дату/время — перетаскиванием в умном календаре. Новые съёмки
   *  живут как задачи подготовки контент-плана (shootForItemId), но старые
   *  сессии остаются в календаре, и их нужно уметь двигать. */
  async updateShootSession(
    id: string,
    dto: { date?: string; time?: string | null; location?: string | null; title?: string | null },
    actor?: AccessUser | null,
  ) {
    const repo = this.repo.manager.getRepository(ShootSession);
    const session = await repo.findOne({ where: { id } });
    if (!session) throw new NotFoundException('Съёмка не найдена');
    // Съёмка — производство: продюсер двигает любые, СММ-специалист — своих
    // проектов, руководство — все (15.11.2026).
    await this.assertOwnContent(session.projectId, actor, { production: true });

    const patch: any = {};
    if (dto.date !== undefined) patch.date = dto.date;
    if (dto.time !== undefined) patch.time = dto.time;
    if (dto.location !== undefined) patch.location = dto.location;
    if (dto.title !== undefined) patch.title = dto.title;
    if (Object.keys(patch).length) await repo.update(id, patch);

    this.emitTasksChanged(session.projectId);
    return { ...session, ...patch };
  }
}
