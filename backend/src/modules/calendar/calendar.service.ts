import { projectListFields } from '../../common/project-list-fields';
import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Task } from '../tasks/task.entity';
import { Project } from '../projects/project.entity';
import { ClientLead, leadBaseOf, leadPageOf } from '../clients/client-lead.entity';
import { getSalesSegment, getSalesSegmentOfUser } from '../../common/sales-segment';
import { directionScopeOf } from '../../common/direction-scope';
import { isTaskPm, ownTasksSql } from '../tasks/task-access';
import { SmmPaymentsService } from '../smm-control/smm-payments.service';

/** Прогресс задачи в % для отображения на карточке календаря.
 *  Приоритет: 1) доля выполненных подзадач (acceptanceCriteria),
 *  2) если подзадач нет — оценка по статусу. */
function computeTaskProgress(t: Task): number {
  const ac = (t as any).acceptanceCriteria;
  if (Array.isArray(ac) && ac.length > 0) {
    const done = ac.filter((c: any) => c?.done).length;
    return Math.round((done / ac.length) * 100);
  }
  // 4-статусная модель: NEW=0%, IN_PROGRESS=50%, DONE=100%, CANCELLED=0%.
  switch (t.status) {
    case 'done':
      return 100;
    case 'in_progress':
      return 50;
    default:
      return 0; // new / cancelled
  }
}

@Injectable()
export class CalendarService {
  private readonly logger = new Logger(CalendarService.name);

  constructor(
    @InjectRepository(Task) private taskRepo: Repository<Task>,
    @InjectRepository(Project) private projectRepo: Repository<Project>,
    @InjectRepository(ClientLead) private leadRepo: Repository<ClientLead>,
    private payments: SmmPaymentsService,
  ) {}

  async getEvents(
    from: string,
    to: string,
    employeeId?: string,
    projectId?: string,
    scope?: 'personal' | 'business' | 'general',
    viewerId?: string,
    viewerRole?: string,
    viewerSecondaryRole?: string | null,
    /** Есть ли у смотрящего доступ к базе Samad (право samad.clients, 19.12.2026). */
    viewerSeesSamad = false,
  ) {
    if (from && to && new Date(from) > new Date(to)) {
      throw new BadRequestException('from date must be before to date');
    }
    // Фронт присылает границы датами без времени ('2026-07-31'). Postgres
    // трактует такую верхнюю границу как 00:00, из-за чего ВСЁ, что назначено
    // на последний день позже полуночи (встреча в 15:00, повторный звонок,
    // дедлайн задачи), выпадало из выборки. Растягиваем `to` до конца суток.
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to.trim())) {
      to = `${to.trim()} 23:59:59.999`;
    }
    const taskQb = this.taskRepo
      .createQueryBuilder('t')
      .leftJoinAndSelect('t.assignee', 'assignee')
      .leftJoin('t.project', 'project').addSelect(projectListFields('project'))
      .where('t.deadline IS NOT NULL')
      .andWhere(
        `(t.deadline >= :from AND COALESCE(t."startDate"::date, DATE(t."createdAt")) <= :to)`,
        { from, to },
      )
      // КП-задачи (автозадачи клиента на стадии КП) скрываем из Календаря —
      // они должны быть видны только в Онбординге на колонке «КП».
      .andWhere(`(t."originStage" IS NULL OR t."originStage" <> 'kp_creation')`)
      // «Истории» из контент-плана засоряют календарь (десятки в день).
      // Они нужны в самом контент-плане и в Stories-виджете — там их видно.
      // Здесь — прячем. Ловим двумя способами:
      //   1) задача связана с content_plan_items записью типа 'story';
      //   2) фолбэк: заголовок начинается на «История:» (для старых задач,
      //      где связь с content_plan_items могла быть потеряна).
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM content_plan_items cpi
        WHERE cpi."taskId" = t.id AND cpi."contentType" = 'story'
      )`)
      .andWhere(`t.title NOT ILIKE 'История:%'`)
      // Авто-задачи клиентов из Базы клиентов («Новый лид: …», «Встреча
      // с клиентом: …» и т.п.) НЕ показываем в Календаре — встречи идут
      // отдельными событиями client_meeting (из nextContactAt).
      //   1) задача связана с лидом через client_leads.meetingTaskId;
      //   2) фолбэк по заголовку для «осиротевших» старых задач.
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM client_leads cl WHERE cl."meetingTaskId" = t.id
      )`)
      .andWhere(`t.title NOT ILIKE 'Новый лид:%'`);

    if (employeeId) taskQb.andWhere('t.assigneeId = :employeeId', { employeeId });
    if (projectId) taskQb.andWhere('t.projectId = :projectId', { projectId });

    // Явный фильтр по scope (из UI: Личные / Бизнес / Общие)
    if (scope) {
      taskQb.andWhere('t.scope = :scope', { scope });
    }
    // Личные задачи приватны: всегда скрываем чужие PERSONAL.
    if (viewerId) {
      taskQb.andWhere(
        `(t.scope <> 'personal' OR t."createdById" = :viewerId)`,
        { viewerId },
      );
    }

    // Сегментация менеджеров продаж: МП видит только задачи проектов
    // своего направления. Задачи без проекта видны, если они созданы им,
    // назначены ему или это общие задачи (scope='general').
    const salesSegment = getSalesSegment(viewerRole);
    // Руководитель направления (в т.ч. второй ролью — dev_director у Сабрины)
    // видит в календаре задачи и вехи ВСЕХ проектов своего направления и
    // поручения своей команды, но не чужую сферу. Клиентские встречи/лиды
    // ниже остаются по salesSegment — это её продажная часть.
    const dirScope = directionScopeOf({ role: viewerRole, secondaryRole: viewerSecondaryRole });
    if (dirScope) {
      taskQb.andWhere(
        `(project.projectType IN (:...dirTypes)
          OR (t.projectId IS NULL AND (
            t."createdById" IN (SELECT id FROM users WHERE role IN (:...dirRoles) OR "secondaryRole" IN (:...dirRoles))
            OR t.assigneeId IN (SELECT id FROM users WHERE role IN (:...dirRoles) OR "secondaryRole" IN (:...dirRoles))
            OR t.scope = 'general'
          )))`,
        { dirTypes: dirScope.projectTypes, dirRoles: dirScope.teamRoles },
      );
    }
    const taskSegment = dirScope ? null : salesSegment;
    if (taskSegment) {
      // Все типы сегмента, а не один дефолтный (у МП по разработке их пять).
      taskQb.andWhere(
        `(project.projectType IN (:...salesProjTypes)
          OR (t.projectId IS NULL AND (
            t."createdById" = :salesViewerId
            OR t.assigneeId = :salesViewerId
            OR t.scope = 'general'
          )))`,
        { salesProjTypes: taskSegment.projectTypes, salesViewerId: viewerId ?? null },
      );
    }

    // Остальные (календарь выдан лично, без руководящей роли и сегмента
    // продаж) — только «свои» задачи, как в списке задач (28.11.2026):
    // раньше личный доступ к календарю открывал задачи всей компании.
    const viewerRoles = { role: viewerRole, secondaryRole: viewerSecondaryRole };
    if (!dirScope && !taskSegment && !getSalesSegmentOfUser(viewerRoles) && !isTaskPm(viewerRoles)) {
      taskQb.andWhere(ownTasksSql('t', 'project', 'calOwnId'), {
        calOwnId: viewerId || '00000000-0000-0000-0000-000000000000',
      });
    }

    const projectQb = this.projectRepo
      .createQueryBuilder('p')
      .where('(p.startDate BETWEEN :from AND :to OR p.endDate BETWEEN :from AND :to)', { from, to })
      .andWhere('p.isArchived = false');

    if (projectId) projectQb.andWhere('p.id = :projectId', { projectId });
    // Вехи проектов — только своего направления. ВСЕ типы сегмента, а не один
    // дефолтный: у направления разработки их пять, иначе видны вехи только
    // «Лендинга» (как уже сделано для задач выше).
    const projTypesFilter = dirScope?.projectTypes ?? taskSegment?.projectTypes;
    if (projTypesFilter) {
      projectQb.andWhere('p.projectType IN (:...salesProjTypesP)', {
        salesProjTypesP: projTypesFilter,
      });
    }
    // Если фильтр по scope активен — не показываем старты/концы проектов
    // (они не относятся к scope задачи).
    const hideProjectEvents = !!scope;

    // Встречи клиентов (nextContactAt). У менеджеров продаж клиенты НЕ
    // создают задач (чтобы не плодить ложные просрочки в «Задачах»),
    // поэтому встречи берём напрямую из client_leads и показываем в
    // календаре по дате/времени, которые поставил менеджер.
    //   • МП видит свои встречи (ownerId = он);
    //   • топ (admin/founder/co_founder) видит все;
    //   • остальным ролям встречи клиентов не показываем.
    // Закрытые сделки (won/lost) и записи без даты — пропускаем. С 15.11.2026
    // (единая воронка) — ещё лиды «на паузе» и встречи, по которым уже
    // отмечен итог («состоялась»/«не состоялась»): дела по ним нет.
    const role = viewerRole || '';
    const isTop = ['admin', 'founder'].includes(role);
    const showClientMeetings = !scope || scope === 'personal';
    // База Samad (19.12.2026, SAMAD_CLIENTS_SPEC §1 п.6): ответственный Samad может
    // быть не из продаж (например, pm_dev с правом samad.clients). Его встречи —
    // в его календаре: задача-двойник встречи в календаре скрыта (выше), поэтому
    // показываем сами встречи и перезвоны — только свои и только клиентов Samad.
    const samadOwnView = !salesSegment && !isTop && viewerSeesSamad && !!viewerId
      && (!employeeId || employeeId === viewerId);
    let leads: ClientLead[] = [];
    if (showClientMeetings && (salesSegment || isTop || samadOwnView)) {
      const leadQb = this.leadRepo
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.owner', 'owner')
        .where('c.nextContactAt IS NOT NULL')
        .andWhere('c.nextContactAt BETWEEN :from AND :to', { from, to })
        .andWhere(`c.status NOT IN ('won', 'lost')`)
        .andWhere('c."onHold" = false')
        .andWhere('c."meetingResult" IS NULL');
      if (salesSegment) {
        // МП — только свои лиды (+ совместимость со старыми без owner — нет).
        leadQb.andWhere('c.ownerId = :leadViewer', { leadViewer: viewerId ?? null });
      } else if (samadOwnView) {
        leadQb.andWhere('c.ownerId = :leadViewer', { leadViewer: viewerId }).andWhere(`c.base = 'samad'`);
      } else {
        // Топ — фильтр по конкретному менеджеру, если выбран employeeId.
        if (employeeId) leadQb.andWhere('c.ownerId = :empId', { empId: employeeId });
      }
      // База Samad (19.12.2026, SAMAD_CLIENTS_SPEC §1 п.6): встречи клиентов Samad —
      // в календаре ответственного; чужие — только тем, у кого есть доступ к базе.
      if (!viewerSeesSamad) leadQb.andWhere(`(c.base = 'webrand' OR c.ownerId = :samadViewer)`, { samadViewer: viewerId ?? null });
      leads = await leadQb.getMany();
    }

    // Повторные звонки (repeatCallAt) — отдельные события, рисуются оранжевым.
    // Видимость та же, что у встреч: свои — менеджеру, все — руководству.
    let repeatLeads: ClientLead[] = [];
    if (showClientMeetings && (salesSegment || isTop || samadOwnView)) {
      const rcQb = this.leadRepo
        .createQueryBuilder('c')
        .leftJoinAndSelect('c.owner', 'owner')
        .where('c."repeatCallAt" IS NOT NULL')
        .andWhere('c."repeatCallAt" BETWEEN :from AND :to', { from, to })
        .andWhere(`c.status NOT IN ('won', 'lost')`)
        .andWhere('c."onHold" = false');
      if (salesSegment) {
        rcQb.andWhere('c.ownerId = :leadViewer', { leadViewer: viewerId ?? null });
      } else if (samadOwnView) {
        rcQb.andWhere('c.ownerId = :leadViewer', { leadViewer: viewerId }).andWhere(`c.base = 'samad'`);
      } else if (employeeId) {
        rcQb.andWhere('c.ownerId = :empId', { empId: employeeId });
      }
      if (!viewerSeesSamad) rcQb.andWhere(`(c.base = 'webrand' OR c.ownerId = :samadViewer)`, { samadViewer: viewerId ?? null });
      // catch — защита на первый деплой, пока идемпотентный DDL ещё не добавил
      // колонку repeatCallAt. Ошибку логируем, а не глотаем молча.
      repeatLeads = await rcQb.getMany().catch((e: any) => {
        this.logger.warn(`repeatCallAt events query failed: ${e?.message || e}`);
        return [] as ClientLead[];
      });
    }

    // Съёмки (shoot_sessions) — отдельными событиями, чтобы видеографы и вся
    // SMM-команда видели в календаре, КОГДА съёмка. У съёмки нет исполнителя,
    // поэтому показываем всей производственной/управленческой команде (не МП
    // и не разработчикам), и не при фильтре по конкретному сотруднику/личном.
    // designer слита с video_editor «Монтажёр-дизайнер» (18.11.2026).
    const SHOOT_ROLES = [
      'admin', 'founder', 'smm_director', 'smm_specialist', 'videographer', 'video_editor',
    ];
    const showShoots = !employeeId && scope !== 'personal'
      && (SHOOT_ROLES.includes(role) || (!!viewerSecondaryRole && SHOOT_ROLES.includes(viewerSecondaryRole)));
    let shootRows: any[] = [];
    if (showShoots) {
      shootRows = await this.taskRepo.manager.query(
        `SELECT s.id, s."projectId" AS "projectId", s.title, s.time, s.location, s.note,
                to_char(s.date::date, 'YYYY-MM-DD') AS date, p.name AS "projectName"
         FROM shoot_sessions s
         LEFT JOIN projects p ON p.id = s."projectId"
         WHERE s.date IS NOT NULL
           AND s.date::date >= ($1)::date AND s.date::date <= ($2)::date`,
        [from, to],
      ).catch((e: any) => { this.logger.warn(`shoot events query failed: ${e?.message || e}`); return []; });
    }
    const shootEvents = shootRows.map(s => ({
      id: `shoot-${s.id}`,
      title: `📸 Съёмка: ${s.projectName || s.title || 'проект'}${s.time ? ` · ${s.time}` : ''}`,
      description: [s.location, s.note].filter(Boolean).join(' · ') || null,
      date: `${s.date}T12:00:00`,
      startDate: `${s.date}T12:00:00`,
      type: 'shoot',
      projectName: s.projectName || null,
      location: s.location || null,
      time: s.time || null,
      scope: 'business',
      link: null,
    }));

    // Оплаты клиентов (решение владельца 12.10.2026): менеджер по продажам
    // видит в своём календаре, когда клиент должен заплатить. С 14.11.2026 —
    // те же оплаты, что в календаре «Панели» (одно правило сроков): SMM-проекты
    // и клиенты разработки, полученная — в день прихода денег. Сумм нет.
    // При фильтре «Личные»/«Общие» и в чужом календаре не показываем.
    const SALES_ROLES = ['sales_manager_smm', 'sales_manager_dev'];
    const isSalesViewer = SALES_ROLES.includes(role)
      || (!!viewerSecondaryRole && SALES_ROLES.includes(viewerSecondaryRole));
    let paymentEvents: any[] = [];
    if (isSalesViewer && viewerId && (!scope || scope === 'business') && (!employeeId || employeeId === viewerId)) {
      const fromDay = String(from || '').slice(0, 10);
      const toDay = String(to || '').slice(0, 10);
      const pays = await this.payments.forManager(viewerId, fromDay, toDay).catch((e: any) => {
        this.logger.warn(`client payment events failed: ${e?.message || e}`);
        return [];
      });
      paymentEvents = pays
        .filter(it => (!fromDay || it.date >= fromDay) && (!toDay || it.date <= toDay)
          && (!projectId || it.projectId === projectId))
        .map(it => ({
          id: `client-payment-${it.key}`,
          title: `Оплата: ${it.projectName}${it.partNo === 2 ? ' · 2-я часть' : ''}`,
          description: null,
          // Без часового пояса — день не съезжает; полночь — событие «на
          // весь день»: в недельном виде оно стоит в шапке дня, а не в 12:00.
          date: `${it.date}T00:00:00`,
          startDate: `${it.date}T00:00:00`,
          type: 'client_payment',
          // late — просрочена, today — сегодня, wait — ждём, paid — оплачено.
          payState: it.state,
          dueDate: it.dueDate,
          paidAt: it.paidAt,
          projectName: it.projectName,
          assigneeId: viewerId,
          scope: 'business',
          // Клиент разработки без проекта CRM — на «Панель», к его деньгам.
          link: it.projectId ? `/smm/projects/${it.projectId}` : '/',
        }));
    }

    const [tasks, projects] = await Promise.all([taskQb.getMany(), projectQb.getMany()]);

    const clientMeetingEvents = leads.map(c => {
      // ВАЖНО: отдаём ПОЛНЫЙ ISO-timestamp (как у задач t.deadline), а не
      // дату-строку. Фронт делает new Date(e.date) → переводит в локальное
      // время (UTC+5) и для раскладки по дню, и для показа часа встречи.
      // Дата-строка теряла время и ломала час в календаре.
      const iso = new Date(c.nextContactAt).toISOString();
      return {
        id: `client-meeting-${c.id}`,
        clientId: c.id, // для drag-обновления и карточки клиента в календаре
        // База клиента (19.12.2026): клиент Samad открывается и правится через /samad-clients.
        clientBase: leadBaseOf(c),
        title: `Встреча: ${c.name}`,
        description: c.nextStep || null,
        date: iso,
        startDate: iso,
        type: 'client_meeting',
        status: c.status,
        assigneeName: c.owner?.name,
        assigneeId: c.ownerId,
        createdById: c.ownerId,
        scope: 'personal',
        link: `${leadPageOf(c.base)}?id=${c.id}`,
      };
    });

    const repeatCallEvents = repeatLeads.map(c => {
      const iso = new Date(c.repeatCallAt as Date).toISOString();
      return {
        id: `client-repeat-call-${c.id}`,
        clientId: c.id,
        clientBase: leadBaseOf(c),
        title: `Повторно позвонить: ${c.name}`,
        description: c.nextStep || null,
        date: iso,
        startDate: iso,
        type: 'client_repeat_call',
        status: c.status,
        assigneeName: c.owner?.name,
        assigneeId: c.ownerId,
        createdById: c.ownerId,
        scope: 'personal',
        link: `${leadPageOf(c.base)}?id=${c.id}`,
      };
    });

    const taskEvents = tasks.map(t => ({
      id: `task-${t.id}`,
      taskId: t.id, // для drag-and-drop и быстрого редактирования из модалки
      title: t.title,
      description: t.description,
      date: t.deadline,
      startDate: t.startDate || new Date(t.createdAt).toISOString().split('T')[0],
      type: 'task',
      status: t.status,
      priority: t.priority,
      projectName: t.project?.name,
      assigneeName: t.assignee?.name,
      // Нужны на фронте для фильтра «мои задачи» у founder/co_founder
      // и для других персональных view.
      assigneeId: t.assigneeId,
      createdById: t.createdById,
      fromFounder: (t as any).fromFounder ?? false,
      scope: (t as any).scope ?? 'business',
      // Вид записи и место: календарь рисует встречу отдельным значком,
      // а место показывает прямо на карточке.
      kind: (t as any).kind ?? 'task',
      location: (t as any).location ?? null,
      // Прогресс задачи в % — по подзадачам (acceptanceCriteria) если
      // они есть, иначе оценка по статусу. Показывается на карточке
      // задачи в календаре.
      progress: computeTaskProgress(t),
      createdAt: t.createdAt,
      link: `/tasks/${t.id}`,
    }));

    const projectStartEvents = hideProjectEvents ? [] : projects
      .filter(p => p.startDate)
      .map(p => ({
        id: `project-start-${p.id}`,
        title: `Старт: ${p.name}`,
        date: p.startDate,
        type: 'project_start',
        status: p.status,
        link: `/projects/${p.id}`,
      }));

    const projectEndEvents = hideProjectEvents ? [] : projects
      .filter(p => p.endDate)
      .map(p => ({
        id: `project-end-${p.id}`,
        title: `Завершение: ${p.name}`,
        date: p.endDate,
        type: 'project_end',
        status: p.status,
        link: `/projects/${p.id}`,
      }));

    return [
      ...taskEvents,
      ...clientMeetingEvents,
      ...repeatCallEvents,
      ...projectStartEvents,
      ...projectEndEvents,
      ...shootEvents,
      ...paymentEvents,
    ].sort(
      (a, b) => new Date(a.date as unknown as string).getTime() - new Date(b.date as unknown as string).getTime(),
    );
  }
}
