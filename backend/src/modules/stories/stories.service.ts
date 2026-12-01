import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { StoryLog } from './story.entity';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityAction } from '../activity-log/activity-log.entity';
import { TelegramService } from '../telegram/telegram.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/notification.entity';
import { Project } from '../projects/project.entity';
import { User } from '../users/user.entity';
import { AppGateway } from '../gateway/app.gateway';
import { projectListFields } from '../../common/project-list-fields';
import { escapeHtml } from '../../common/html-escape';

/** Роли, которым разрешено ОТМЕЧАТЬ сторис (решение владельца, сент. 2026). Остальные — только чтение. */
const STORY_WRITE_ROLES = ['admin', 'founder', 'smm_director', 'smm_specialist'];
const STORY_MGMT_ROLES = ['admin', 'founder', 'smm_director'];
/** id проекта — uuid; всё остальное база не примет. */
const STORY_PROJECT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Кто ведёт сторис проекта: SMM-специалисты (основная или вторая
 *  роль) — участники проекта и назначенные через smmData.smmSpecialistIds,
 *  плюс назначенный туда же руководитель SMM (isAssignedStoryCrew).
 *  Раньше «командой» считались ВСЕ участники проекта, и основатель числился
 *  ответственным за сторис в десяти проектах (замечание владельца 02.10.2026).
 *  Руководство, видеографы и дизайнеры сторис не ведут; если кто-то из них
 *  всё же отметил сторис, факт засчитывается проекту, но норма на них не
 *  вешается. */
const isStoryCrew = (u?: { role?: string | null; secondaryRole?: string | null; isActive?: boolean } | null) =>
  !!u && u.isActive !== false && [u.role, u.secondaryRole].includes('smm_specialist');
/** Руководитель SMM ведёт сторис только тех проектов, где его назначили
 *  SMM-специалистом (30.10.2026): по ним норма и проверка — как у
 *  специалиста. Просто участие в проекте как руководителя сторис не вешает. */
const isAssignedStoryCrew = (u?: { role?: string | null; secondaryRole?: string | null; isActive?: boolean } | null) =>
  isStoryCrew(u) || (!!u && u.isActive !== false && [u.role, u.secondaryRole].includes('smm_director'));
/** Только роли разработки (28.11.2026): сторис SMM-проектов им не нужны —
 *  ни экрана, ни задач по ним нет. Есть SMM- или продажная роль (основная
 *  или вторая), руководство — видят как раньше. */
const DEV_ONLY_ROLES = ['dev_director', 'pm_dev', 'developer'];
export function storiesHiddenFor(u?: { role?: string | null; secondaryRole?: string | null } | null): boolean {
  const roles = [u?.role, u?.secondaryRole].filter(Boolean) as string[];
  return roles.length > 0 && roles.every(r => DEV_ONLY_ROLES.includes(r));
}
/** Статус дня в сводке проверки: выполнено / частично / не отмечено. */
type CheckDay = 'done' | 'partial' | 'none';
/** Число дней в месяце даты 'YYYY-MM-DD' — дневная норма = месячная / дни месяца. */
function daysInMonthOf(dateStr: string): number {
  const [y, m] = dateStr.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
/** Дневная норма сторис проекта на дату: месячная / дни месяца (минимум 1;
 *  0 — проект без сторис), фолбэк — сохранённый storiesPerDay, иначе 3.
 *  Та же формула, что в вечернем отчёте 18:00. */
function dailyTarget(p: Project, date: string): number {
  const sd: any = p.smmData || {};
  const mNorm = sd.storiesPerMonth;
  return (mNorm != null && Number.isFinite(Number(mNorm)))
    ? (Number(mNorm) > 0 ? Math.max(1, Math.round(Number(mNorm) / daysInMonthOf(date))) : 0)
    : (Number(sd.storiesPerDay) || 3);
}

@Injectable()
export class StoriesService {
  private readonly logger = new Logger(StoriesService.name);

  constructor(
    @InjectRepository(StoryLog) private repo: Repository<StoryLog>,
    @InjectRepository(Project) private projectRepo: Repository<Project>,
    @InjectRepository(User) private userRepo: Repository<User>,
    private activityLog: ActivityLogService,
    private telegramService: TelegramService,
    private notificationsService: NotificationsService,
    private gateway: AppGateway,
  ) {}

  async getByEmployee(employeeId: string, from: string, to: string) {
    return this.repo.createQueryBuilder('s')
      .leftJoin('s.project', 'project').addSelect(projectListFields('project'))
      .where('s.employeeId = :employeeId', { employeeId })
      .andWhere('s.date BETWEEN :from AND :to', { from, to })
      .getMany();
  }

  async getAll(from: string, to: string) {
    return this.repo.createQueryBuilder('s')
      .leftJoinAndSelect('s.employee', 'employee')
      .leftJoin('s.project', 'project').addSelect(projectListFields('project'))
      .where('s.date BETWEEN :from AND :to', { from, to })
      .getMany();
  }

  async upsert(
    employeeId: string, projectId: string, date: string, storiesCount: number,
    actor?: { id: string; role?: string | null; secondaryRole?: string | null },
  ) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException('Некорректная дата (ожидается формат YYYY-MM-DD)');
    }
    // Кто может писать: только SMM-специалист и руководство. Специалист — только по
    // своим проектам (менеджер, участник или назначен через smmData.smmSpecialistIds).
    // Внутренние вызовы без actor не ограничиваем.
    if (actor) {
      const roles = [actor.role, actor.secondaryRole].filter(Boolean) as string[];
      if (!roles.some(r => STORY_WRITE_ROLES.includes(r))) {
        throw new ForbiddenException('Отмечать сторис могут SMM-специалисты и руководство');
      }
      // Сторис ведут только у SMM-проектов, поэтому проект проверяем у всех,
      // кто отмечает, — и у руководства тоже (27.11.2026).
      const project = STORY_PROJECT_ID_RE.test(String(projectId || ''))
        ? await this.projectRepo.findOne({ where: { id: projectId }, relations: ['members'] })
        : null;
      if (!project) throw new BadRequestException('Проект не найден');
      if (project.projectType !== 'SMM') throw new BadRequestException('Сторис отмечают только у SMM-проектов');
      if (!roles.some(r => STORY_MGMT_ROLES.includes(r))) {
        const ids = (project.smmData as any)?.smmSpecialistIds;
        const assigned = Array.isArray(ids) && ids.includes(employeeId);
        const isMember = project.managerId === employeeId || (project.members || []).some(m => m.id === employeeId);
        if (!assigned && !isMember) throw new ForbiddenException('Вы не назначены на этот проект');
      }
    }
    // UI-лимиты на количество сторис в день сняты для сторисмейкера — защитный
    // кламп на бэке, чтобы нельзя было записать мусор/отрицательные значения.
    const safeStoriesCount = Math.max(0, Math.min(30, Math.round(Number(storiesCount) || 0)));

    let log = await this.repo.findOne({ where: { employeeId, projectId, date } });
    const isUpdate = !!log;

    if (log) {
      log.storiesCount = safeStoriesCount;
    } else {
      log = this.repo.create({ employeeId, projectId, date, storiesCount: safeStoriesCount });
    }
    const saved = await this.repo.save(log);

    await this.activityLog.log({
      userId: employeeId,
      action: ActivityAction.STORY_UPDATE,
      entity: 'project',
      entityId: projectId,
      details: { date, storiesCount: safeStoriesCount, isUpdate },
    });

    this.gateway.broadcast('stories:changed', { projectId, employeeId, date });
    return saved;
  }

  /** Активные SMM-проекты со сторис и команда каждого — только
   *  SMM-специалисты (isStoryCrew): участники с этой ролью и назначенные
   *  через smmData.smmSpecialistIds. Общая часть проверки по месяцу и по дню. */
  private async storyCrews() {
    const projects = await this.projectRepo.createQueryBuilder('p')
      .leftJoinAndSelect('p.members', 'members')
      .where('p.projectType = :type', { type: 'SMM' })
      .andWhere('p.isArchived = false')
      .andWhere('p."storiesArchived" = false')
      // Служебный проект «Одноразовые съёмки» сторис не ведёт (15.11.2026).
      .andWhere('p."isOneOffSystem" = false')
      .getMany();

    const known = new Map<string, any>();
    for (const p of projects) for (const m of p.members || []) known.set(m.id, m);
    const assignedOf = (p: Project): string[] => {
      const ids = (p.smmData as any)?.smmSpecialistIds;
      return Array.isArray(ids) ? ids.filter((x: any) => typeof x === 'string') : [];
    };
    const unknownIds = new Set<string>();
    for (const p of projects) for (const id of assignedOf(p)) if (!known.has(id)) unknownIds.add(id);
    if (unknownIds.size) {
      const extra = await this.userRepo.find({ where: { id: In([...unknownIds]) } }).catch(() => [] as User[]);
      for (const u of extra) known.set(u.id, u);
    }

    // Неизвестный/удалённый id в smmSpecialistIds и не-специалисты отпадают.
    const crewOf = new Map<string, string[]>();
    for (const p of projects) {
      const crew = new Set<string>((p.members || []).map(m => m.id).filter(id => isStoryCrew(known.get(id))));
      for (const id of assignedOf(p)) if (isAssignedStoryCrew(known.get(id))) crew.add(id);
      crewOf.set(p.id, [...crew]);
    }
    return { projects, known, crewOf };
  }

  /**
   * Сводка «кто делал сторис, а кто нет» за период — для роли «Проверяющий
   * сторис» (только чтение) и руководства. Считает по тем же правилам, что
   * и вечерний cron 18:00, чтобы цифры на странице и в Telegram сходились:
   *   • команда сторис проекта = SMM-специалисты: участники с этой ролью и
   *     назначенные через smmData.smmSpecialistIds (isStoryCrew);
   *   • дневная норма проекта = месячная / дни месяца (dailyTarget);
   *   • день проекта закрыт, если команда СУММАРНО выполнила норму.
   * Срез по специалистам: день закрыт, когда закрыты ВСЕ его проекты — кем
   * угодно из команды (общий проект засчитывается команде; раньше на каждого
   * вешалась полная норма общего проекта). Будущие дни не считаются.
   *
   * Всё считается на сервере: роли-проверяющему не нужен доступ ни к списку
   * проектов, ни к календарю — только этот эндпоинт.
   */
  async check(from: string, to: string) {
    const isIso = (v: any) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (!isIso(from) || !isIso(to) || from > to) throw new BadRequestException('Некорректный период');

    const days: string[] = [];
    for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      days.push(d.toISOString().slice(0, 10));
      if (days.length > 70) throw new BadRequestException('Период не больше двух месяцев');
    }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());
    const past = days.filter(d => d <= today);

    const { projects, known, crewOf } = await this.storyCrews();

    // Норма проекта в конкретном месяце (кешируем по projectId|YYYY-MM).
    const targetCache = new Map<string, number>();
    const targetOf = (p: Project, date: string): number => {
      const key = `${p.id}|${date.slice(0, 7)}`;
      const hit = targetCache.get(key);
      if (hit !== undefined) return hit;
      const val = dailyTarget(p, date);
      targetCache.set(key, val);
      return val;
    };

    // Факт из story_logs: отдельно по человеку и суммарно по проекту за день.
    const logs = await this.repo.createQueryBuilder('s')
      .select(['s.id', 's.projectId', 's.employeeId', 's.date', 's.storiesCount'])
      .where('s.date BETWEEN :from AND :to', { from, to })
      .getMany();
    const byPerson = new Map<string, number>();   // projectId|date|employeeId
    const byProject = new Map<string, number>();  // projectId|date
    for (const l of logs) {
      const date = String(l.date).slice(0, 10);  // колонка date → строка 'YYYY-MM-DD'
      const n = Number(l.storiesCount) || 0;
      const pk = `${l.projectId}|${date}`;
      byPerson.set(`${pk}|${l.employeeId}`, (byPerson.get(`${pk}|${l.employeeId}`) || 0) + n);
      byProject.set(pk, (byProject.get(pk) || 0) + n);
    }

    const statusOf = (actual: number, target: number): CheckDay =>
      actual >= target ? 'done' : actual > 0 ? 'partial' : 'none';
    const tally = (byDay: Record<string, CheckDay>) => {
      const c = { done: 0, partial: 0, none: 0 };
      for (const v of Object.values(byDay)) c[v]++;
      return c;
    };
    const nameOf = (id: string) => known.get(id)?.name || 'Сотрудник';

    // ── Срез по проектам ─────────────────────────────────────────────
    const projectRows = projects.map(p => {
      const byDay: Record<string, CheckDay> = {};
      let marked = 0, expected = 0;
      for (const d of past) {
        const target = targetOf(p, d);
        if (target <= 0) continue;                 // проект без сторис — дни не красим
        const actual = byProject.get(`${p.id}|${d}`) || 0;
        byDay[d] = statusOf(actual, target);
        marked += actual; expected += target;
      }
      const crew = crewOf.get(p.id) || [];
      return {
        id: p.id, name: p.name, crew: crew.length,
        team: crew.map(id => ({ id, name: nameOf(id) })),
        target: targetOf(p, past[past.length - 1] || to),
        days: byDay, marked, expected, ...tally(byDay),
      };
    }).filter(r => Object.keys(r.days).length > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const projectDay = new Map<string, Record<string, CheckDay>>();
    for (const r of projectRows) projectDay.set(r.id, r.days);

    // ── Срез по специалистам ─────────────────────────────────────────
    const projectsOf = new Map<string, Project[]>();
    for (const p of projects) {
      for (const uid of crewOf.get(p.id) || []) {
        const list = projectsOf.get(uid) || [];
        list.push(p);
        projectsOf.set(uid, list);
      }
    }
    const peopleRows = [...projectsOf.entries()].map(([uid, list]) => {
      const u = known.get(uid) || {};
      const byDay: Record<string, CheckDay> = {};
      let marked = 0, expected = 0;
      for (const d of past) {
        const sts: CheckDay[] = [];
        for (const p of list) {
          const st = projectDay.get(p.id)?.[d];
          if (!st) continue;
          sts.push(st);
          marked += byPerson.get(`${p.id}|${d}|${uid}`) || 0;   // свои отметки — для справки
          expected += targetOf(p, d);
        }
        if (!sts.length) continue;
        byDay[d] = sts.every(x => x === 'done') ? 'done' : sts.every(x => x === 'none') ? 'none' : 'partial';
      }
      return {
        id: uid, name: u.name || 'Сотрудник', role: u.role ?? null, position: u.position ?? null,
        avatar: u.avatar ?? null,
        projects: list.map(p => ({ id: p.id, name: p.name })),
        days: byDay, marked, expected, ...tally(byDay),
      };
    }).filter(r => Object.keys(r.days).length > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

    // ── Кто не закрыл сегодняшний день (проекты — по команде) ────────
    const inRange = today >= from && today <= to;
    const missingToday = !inRange ? [] : peopleRows
      .filter(r => r.days[today] && r.days[today] !== 'done')
      .map(r => {
        const list = projectsOf.get(r.id) || [];
        return {
          id: r.id, name: r.name, status: r.days[today],
          projects: list.map(p => ({
            id: p.id, name: p.name,
            target: targetOf(p, today),
            actual: byProject.get(`${p.id}|${today}`) || 0,
          })).filter(x => x.target > 0 && x.actual < x.target),
        };
      });

    const totals = {
      people: peopleRows.length,
      projects: projectRows.length,
      marked: projectRows.reduce((s, r) => s + r.marked, 0),
      expected: projectRows.reduce((s, r) => s + r.expected, 0),
      todayDone: inRange ? projectRows.filter(r => r.days[today] === 'done').length : 0,
      todayTotal: inRange ? projectRows.filter(r => r.days[today]).length : 0,
    };

    return { from, to, today, days, people: peopleRows, projects: projectRows, missingToday, totals };
  }

  /**
   * Один день проверки сторис — вид «День» на странице проверки: карточка на
   * каждого SMM-специалиста с его проектами. По проекту — норма дня, сколько
   * выложено всего и кем. Общий проект засчитывается команде: выложил один —
   * у второго проект тоже закрыт, с подписью, кем выложено.
   */
  async checkDay(date: string) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException('Некорректная дата');
    }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());
    const { projects, known, crewOf } = await this.storyCrews();

    const logs = await this.repo.find({ where: { date } as any });
    const posted = new Map<string, Map<string, number>>();   // projectId → (кто → сколько)
    for (const l of logs) {
      const n = Number(l.storiesCount) || 0;
      if (n <= 0) continue;
      const per = posted.get(l.projectId) || new Map<string, number>();
      per.set(l.employeeId, (per.get(l.employeeId) || 0) + n);
      posted.set(l.projectId, per);
    }
    // Имена отметивших вне команд (руководитель выложил сам).
    const strangers = new Set<string>();
    for (const per of posted.values()) for (const id of per.keys()) if (!known.has(id)) strangers.add(id);
    if (strangers.size) {
      const extra = await this.userRepo.find({ where: { id: In([...strangers]) } }).catch(() => [] as User[]);
      for (const u of extra) known.set(u.id, u);
    }
    const nameOf = (id: string) => known.get(id)?.name || 'Сотрудник';

    const rows = projects.map(p => {
      const target = dailyTarget(p, date);
      const per = posted.get(p.id) || new Map<string, number>();
      let actual = 0;
      for (const n of per.values()) actual += n;
      const status: CheckDay = actual >= target ? 'done' : actual > 0 ? 'partial' : 'none';
      return {
        id: p.id, name: p.name, target, actual, status,
        crew: (crewOf.get(p.id) || []).map(id => ({ id, name: nameOf(id) })),
        posters: [...per.entries()]
          .map(([id, count]) => ({ id, name: nameOf(id), count }))
          .sort((a, b) => b.count - a.count),
      };
    }).filter(r => r.target > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

    const mine = new Map<string, string[]>();
    for (const r of rows) {
      for (const c of r.crew) {
        const list = mine.get(c.id) || [];
        list.push(r.id);
        mine.set(c.id, list);
      }
    }
    const people = [...mine.entries()].map(([id, projectIds]) => {
      const u = known.get(id) || {};
      return { id, name: u.name || 'Сотрудник', avatar: u.avatar ?? null, projectIds };
    }).sort((a, b) => a.name.localeCompare(b.name, 'ru'));

    const totals = {
      projects: rows.length,
      done: rows.filter(r => r.status === 'done').length,
      partial: rows.filter(r => r.status === 'partial').length,
      none: rows.filter(r => r.status === 'none').length,
    };
    return { date, today, future: date > today, projects: rows, people, totals };
  }

  /**
   * Каждый день в 18:00 (Душанбе) — подробная сводка PM по сторис
   * каждого SMM-проекта: кто сколько сделал, кто не сделал, общий процент.
   */
  @Cron('0 18 * * *', { timeZone: 'Asia/Dushanbe' })
  async notifyManagerAboutMissingStories() {
    this.logger.log('Running 18:00 stories check...');

    // Дата по Душанбе, как во всех остальных суточных сравнениях. По UTC в
    // 18:00 она пока совпадает, но сдвинь крон на вечер — и сводка ушла бы
    // за вчерашний день.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());

    // Берём все активные SMM-проекты с менеджером и участниками
    const projects = await this.projectRepo.createQueryBuilder('p')
      .leftJoinAndSelect('p.manager', 'manager')
      .leftJoinAndSelect('p.members', 'members')
      .where('p.projectType = :type', { type: 'SMM' })
      .andWhere('p.isArchived = false')
      // Архив историй: проект больше не требует сторис — не напоминаем.
      .andWhere('p."storiesArchived" = false')
      // Служебный проект «Одноразовые съёмки» — без сторис (15.11.2026).
      .andWhere('p."isOneOffSystem" = false')
      .andWhere('p.managerId IS NOT NULL')
      .getMany();

    for (const project of projects) {
      if (!project.manager) continue;
      // Команда сторис = участники проекта + назначенные SMM-специалисты
      // (smmData.smmSpecialistIds) — назначение через «Схему»/поле проекта не
      // добавляет в project_members, но вклад такого специалиста учитываем.
      const assignedIds: string[] = Array.isArray((project.smmData as any)?.smmSpecialistIds)
        ? ((project.smmData as any).smmSpecialistIds as any[]).filter(x => typeof x === 'string') : [];
      const memberIds = new Set((project.members || []).map(m => m.id));
      const extraIds = assignedIds.filter(id => !memberIds.has(id));
      const extraUsers = extraIds.length
        ? await this.userRepo.find({ where: { id: In(extraIds) } }).catch(() => [] as User[])
        : [];
      // Только SMM-специалисты (isStoryCrew) и назначенный на проект
      // руководитель SMM — так же, как на странице проверки.
      const assignedSet = new Set(assignedIds);
      const crew = [...(project.members || []), ...extraUsers]
        .filter(u => isStoryCrew(u) || (assignedSet.has(u.id) && isAssignedStoryCrew(u)));

      // План на день для этого проекта (на проект, не на каждого участника).
      // Сторис — это командная работа: достаточно, чтобы любой участник
      // отметил план дня — день считается выполненным.
      // Дневная норма = месячная / дни месяца (сегодняшнего); фолбэк — сохранённый storiesPerDay.
      const sd: any = project.smmData || {};
      const mNorm = sd.storiesPerMonth;
      const target = (mNorm != null && Number.isFinite(Number(mNorm)))
        ? (Number(mNorm) > 0 ? Math.max(1, Math.round(Number(mNorm) / daysInMonthOf(today))) : 0)
        : (Number(sd.storiesPerDay) || 3);
      // Если проект явно настроен без stories (target=0) — пропускаем
      // его в cron, чтобы не слать бессмысленные "0/0" уведомления.
      if (target <= 0) continue;

      // Истории за сегодня по проекту → суммируем по сотрудникам
      const todayLogs = await this.repo.find({ where: { projectId: project.id, date: today } });
      const countByUser: Record<string, number> = {};
      for (const log of todayLogs) {
        countByUser[log.employeeId] = (countByUser[log.employeeId] || 0) + (log.storiesCount || 0);
      }

      // Отметившие вне команды (руководитель сам выложил сторис) — их вклад
      // засчитывается проекту и виден в сводке, но норма на них не вешается.
      const crewIds = new Set(crew.map(m => m.id));
      const outsiderIds = Object.keys(countByUser).filter(id => !crewIds.has(id) && countByUser[id] > 0);
      const outsiders = outsiderIds.length
        ? await this.userRepo.find({ where: { id: In(outsiderIds) } }).catch(() => [] as User[])
        : [];
      const memberStats = [...crew, ...outsiders].map(m => ({
        id: m.id,
        name: m.name,
        count: countByUser[m.id] || 0,
      }));

      // Факт = суммарно опубликовано по проекту, кем бы ни было отмечено
      const totalActual = memberStats.reduce((s, m) => s + m.count, 0);
      const pct = target > 0 ? Math.min(100, Math.round((totalActual / target) * 100)) : 0;

      // Статус дня:
      //  - выполнено   — суммарно >= плана (хоть кто-то один справился — день закрыт)
      //  - частично    — что-то опубликовано, но меньше плана
      //  - не отмечено — никто не отметил
      const dayStatus: 'done' | 'partial' | 'missed' =
        totalActual >= target ? 'done' :
        totalActual > 0 ? 'partial' : 'missed';

      // Если команда выполнила план — PM не дёргаем. Уведомляем только
      // когда что-то пошло не так (частично или нулевой день).
      if (dayStatus === 'done') continue;

      // Контрибьюторы — кто реально публиковал что-то сегодня.
      const contributors = memberStats
        .filter(s => s.count > 0)
        .sort((a, b) => b.count - a.count);
      const visible = contributors.slice(0, 25);
      const overflow = contributors.length - visible.length;
      // Имена и название проекта — через escapeHtml (15.11.2026): «<» в имени
      // ломал разметку Telegram, и сводка молча терялась.
      const contributorLines = visible.map(s => `✅ <b>${escapeHtml(s.name)}</b> — ${s.count}`).join('\n');
      const overflowLine = overflow > 0 ? `\n…и ещё ${overflow}` : '';

      const statusLine =
        dayStatus === 'partial'
          ? '🟡 <b>Статус:</b> частично выполнено'
          : '❌ <b>Статус:</b> никто не отметил';

      const contributorsBlock = contributors.length > 0
        ? `\n\n<b>Опубликовали:</b>\n${contributorLines}${overflowLine}`
        : crew.length > 0
          ? `\n\nНикто из SMM-специалистов проекта (${crew.length} чел.) не отмечал сторис сегодня.`
          : `\n\nSMM-специалист на проект не назначен — сторис вести некому.`;

      const tgMsg =
        `📊 <b>Сводка по сторис — ${escapeHtml(project.name)}</b>\n\n` +
        `📅 Дата: ${today}\n` +
        `🎯 План: <b>${target}</b> сторис/день на проект · SMM-специалистов: ${crew.length}\n` +
        `📈 Факт: <b>${totalActual}/${target}</b> (${pct}%)\n\n` +
        statusLine +
        contributorsBlock +
        `\n\n👉 ${this.telegramService.appUrl}/projects/${project.id}`;

      try {
        await this.telegramService.sendToUser(project.managerId, tgMsg);
      } catch (e) {
        this.logger.warn(`Failed to send Telegram to manager ${project.managerId}: ${e.message}`);
      }

      try {
        await this.notificationsService.create({
          userId: project.managerId,
          type: NotificationType.DEADLINE_APPROACHING,
          title: `📊 Сторис: ${project.name} — ${pct}%`,
          message: dayStatus === 'partial'
            ? `${totalActual}/${target} сторис · 🟡 частично`
            : `0/${target} сторис · ❌ никто не отметил`,
          link: `/projects/${project.id}`,
          data: { projectId: project.id, target, totalActual, dayStatus, contributors: contributors.length },
        });
      } catch (e) {
        this.logger.warn(`Failed to create notification: ${e.message}`);
      }

      this.logger.log(`Stories summary sent for ${project.name}: ${pct}% (${totalActual}/${target}, ${dayStatus})`);
    }
  }
}
