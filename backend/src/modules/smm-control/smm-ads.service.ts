import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Project } from '../projects/project.entity';
import { ProjectAd } from '../project-ads/project-ad.entity';
import { patchSmmData } from '../projects/project-access';
import { canMarkControl, ControlActor, CONTROL_TOP_ROLES, rolesOf } from './control-access';
import {
  AdRow, adCellOf, AdCell, adPhase, checkDay, checkMoney, checkPeriod, legacyInMonth, overlaps, statusByDates, sumOrNull,
} from './smm-ads.logic';

const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const RESULT_MAX = 500;

const todayDushanbe = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());

/** Ошибка проверки из smm-ads.logic → 400 с тем же текстом. */
function check<T>(fn: () => T): T {
  try { return fn(); } catch (e: any) { throw new BadRequestException(e?.message || 'Проверьте данные рекламы'); }
}

type CampaignView = {
  id: string; start: string; end: string; phase: 'planned' | 'running' | 'finished';
  /** Платит компания — сумма идёт к бюджету проекта (старая логика project_ads). */
  companyPays: boolean;
  budget?: number | null; spent?: number | null; result?: string | null;
  reportedAt?: string | null; reportedBy?: string | null;
};

/**
 * Реклама проекта в «СММ → Контроль» (09.12.2026, просьба владельца): даты
 * начала и конца, сумма запуска, отчёт — сколько потрачено и итог. Те же
 * записи project_ads видит и правит Telegram-помощник.
 * Вести рекламу (и видеть суммы) — те же, кто ставит отметки «Контроля»
 * (control-access.ts); остальные, кому открыт «Контроль», видят только даты.
 */
@Injectable()
export class SmmAdsService {
  constructor(
    @InjectRepository(ProjectAd) private repo: Repository<ProjectAd>,
    @InjectRepository(Project) private projectRepo: Repository<Project>,
    private ds: DataSource,
  ) {}

  /** Кампании проектов; даты — днём (время в project_ads служебное: 09:00 / 18:00). */
  async rowsFor(projectIds: string[], opts: { endFrom?: string; startTo?: string } = {}): Promise<AdRow[]> {
    if (!projectIds.length) return [];
    const params: any[] = [projectIds];
    let where = `a."projectId" = ANY($1::uuid[])`;
    if (opts.endFrom) { params.push(opts.endFrom); where += ` AND a."endDate"::date >= $${params.length}::date`; }
    if (opts.startTo) { params.push(opts.startTo); where += ` AND a."startDate"::date <= $${params.length}::date`; }
    const raw: any[] = await this.ds.query(
      `SELECT a.id, a."projectId" AS "projectId",
              to_char(a."startDate", 'YYYY-MM-DD') AS start,
              to_char(a."endDate", 'YYYY-MM-DD') AS "end",
              a.status, a.budget, a.spent, a.result, a."budgetSource" AS "budgetSource",
              to_char(a."reportedAt" AT TIME ZONE 'Asia/Dushanbe', 'YYYY-MM-DD') AS "reportedAt",
              a."reportedById" AS "reportedById"
         FROM project_ads a
        WHERE ${where}
        ORDER BY a."startDate" DESC, a."createdAt" DESC`,
      params,
    );
    return raw.map(r => ({
      id: r.id, projectId: r.projectId, start: r.start, end: r.end,
      status: String(r.status || 'planned'),
      budget: r.budget == null ? null : Number(r.budget),
      spent: r.spent == null ? null : Number(r.spent),
      result: r.result ?? null,
      budgetSource: String(r.budgetSource || 'client'),
      reportedAt: r.reportedAt ?? null,
      reportedById: r.reportedById ?? null,
    }));
  }

  /** Ячейки «Реклама» для таблицы «Контроля»: по каждому проекту — на сегодня. */
  async cellsFor(projects: Project[], actor: ControlActor, today: string): Promise<Map<string, AdCell>> {
    const rows = await this.rowsFor(projects.map(p => p.id), { endFrom: today }).catch(() => [] as AdRow[]);
    const byProject = new Map<string, AdRow[]>();
    for (const r of rows) {
      if (!byProject.has(r.projectId)) byProject.set(r.projectId, []);
      byProject.get(r.projectId)!.push(r);
    }
    const out = new Map<string, AdCell>();
    for (const p of projects) {
      const sd: any = p.smmData || {};
      out.set(p.id, adCellOf(
        byProject.get(p.id) || [],
        { running: !!sd.adsRunning, since: typeof sd.adsSince === 'string' ? sd.adsSince : null },
        today,
        canMarkControl(actor, p),
      ));
    }
    return out;
  }

  private async loadProject(projectId: string): Promise<Project> {
    const p = await this.projectRepo.findOne({ where: { id: projectId }, relations: ['members'] });
    if (!p) throw new NotFoundException('Проект не найден');
    if (p.projectType !== 'SMM') throw new BadRequestException('Реклама в «Контроле» — только у SMM-проектов');
    return p;
  }

  private assertCanEdit(actor: ControlActor, p: Project) {
    if (canMarkControl(actor, p)) return;
    throw new ForbiddenException('Рекламу ведут руководство СММ, SMM-специалист проекта и его менеджер по продажам');
  }

  private async namesOf(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return new Map();
    const users: Array<{ id: string; name: string }> =
      await this.ds.query(`SELECT id, name FROM users WHERE id = ANY($1::uuid[])`, [uniq]);
    return new Map(users.map(u => [u.id, u.name]));
  }

  private view(r: AdRow, seeMoney: boolean, today: string, names: Map<string, string>): CampaignView {
    const v: CampaignView = {
      id: r.id, start: r.start, end: r.end, phase: adPhase(r, today), companyPays: r.budgetSource === 'company',
    };
    if (seeMoney) {
      v.budget = r.budget; v.spent = r.spent; v.result = r.result;
      v.reportedAt = r.reportedAt;
      v.reportedBy = r.reportedById ? names.get(r.reportedById) || 'Сотрудник' : null;
    }
    return v;
  }

  /** Окно «Реклама» проекта: все кампании, итог и старая отметка «идёт» без дат. */
  async projectAds(projectId: string, actor: ControlActor) {
    const p = await this.loadProject(projectId);
    const canEdit = canMarkControl(actor, p);
    const today = todayDushanbe();
    const rows = await this.rowsFor([projectId]);
    const names = canEdit ? await this.namesOf(rows.map(r => r.reportedById)) : new Map<string, string>();
    const sd: any = p.smmData || {};
    return {
      projectId, name: p.name, today, canEdit, seeMoney: canEdit,
      legacy: sd.adsRunning ? { since: typeof sd.adsSince === 'string' ? sd.adsSince : null } : null,
      campaigns: rows.map(r => this.view(r, canEdit, today, names)),
      totals: canEdit
        ? { count: rows.length, budget: sumOrNull(rows.map(r => r.budget)), spent: sumOrNull(rows.map(r => r.spent)) }
        : { count: rows.length },
    };
  }

  /** Сумма запуска у кампании, которую оплачивает компания, входит в бюджет
   *  проекта (так делает ProjectAdsService) — правка суммы двигает бюджет. */
  private async adjustProjectBudget(projectId: string, delta: number) {
    if (!delta) return;
    await this.ds.query(`UPDATE projects SET budget = COALESCE(budget, 0) + $1 WHERE id = $2`, [delta, projectId]);
  }

  /** Запустить рекламу: { start, end, budget, spent?, result? }. */
  async create(projectId: string, dto: any, actor: ControlActor) {
    const p = await this.loadProject(projectId);
    this.assertCanEdit(actor, p);
    const start = check(() => checkDay(dto?.start, 'Начало'));
    const end = check(() => checkDay(dto?.end, 'Конец'));
    check(() => checkPeriod(start, end));
    const budget = check(() => checkMoney(dto?.budget, 'Сумма запуска', true));
    const spent = check(() => checkMoney(dto?.spent, 'Потрачено', false));
    const result = typeof dto?.result === 'string' ? dto.result.trim().slice(0, RESULT_MAX) || null : null;
    const today = todayDushanbe();
    const saved = await this.repo.save(this.repo.create({
      projectId,
      title: 'Реклама',
      budget: budget as number,
      status: statusByDates(start, end, today),
      // Как у Telegram-помощника: начало в 09:00, конец в 18:00 того дня.
      startDate: `${start}T09:00` as any,
      endDate: `${end}T18:00` as any,
      createdById: actor.id,
      spent,
      result,
      ...(spent != null || result ? { reportedAt: new Date(), reportedById: actor.id } : {}),
    } as Partial<ProjectAd>));
    // Старая отметка «реклама идёт» без дат больше не нужна: её заменила реклама с датами.
    const sd: any = p.smmData || {};
    if (sd.adsRunning || sd.adsSince) {
      await patchSmmData(this.projectRepo.manager, projectId, { adsRunning: false, adsById: actor.id }, ['adsSince']);
    }
    const [row] = (await this.rowsFor([projectId])).filter(r => r.id === saved.id);
    return this.view(row, true, today, await this.namesOf([row?.reportedById]));
  }

  /** Правка: даты, сумма, отчёт (spent, result) или { stop: true } — остановить сегодня. */
  async update(projectId: string, adId: string, dto: any, actor: ControlActor) {
    const p = await this.loadProject(projectId);
    this.assertCanEdit(actor, p);
    const [old] = (await this.rowsFor([projectId])).filter(r => r.id === adId);
    if (!old) throw new NotFoundException('Реклама не найдена');
    const today = todayDushanbe();
    const set: Record<string, any> = {};

    if (dto?.stop) {
      if (adPhase(old, today) !== 'running') throw new BadRequestException('Остановить можно только идущую рекламу');
      set.endDate = `${today}T18:00`;
      set.status = 'finished';
    } else if ('start' in (dto || {}) || 'end' in (dto || {})) {
      const start = 'start' in dto ? check(() => checkDay(dto.start, 'Начало')) : old.start;
      const end = 'end' in dto ? check(() => checkDay(dto.end, 'Конец')) : old.end;
      check(() => checkPeriod(start, end));
      if (start !== old.start || end !== old.end) {
        set.startDate = `${start}T09:00`;
        set.endDate = `${end}T18:00`;
        set.status = statusByDates(start, end, today);
      }
    }
    let budgetDelta = 0;
    if ('budget' in (dto || {})) {
      const budget = check(() => checkMoney(dto.budget, 'Сумма запуска', true)) as number;
      if (budget !== old.budget) {
        set.budget = budget;
        if (old.budgetSource === 'company') budgetDelta = budget - (old.budget || 0);
      }
    }
    let reported = false;
    if ('spent' in (dto || {})) {
      const spent = check(() => checkMoney(dto.spent, 'Потрачено', false));
      if (spent !== old.spent) { set.spent = spent; reported = true; }
    }
    if ('result' in (dto || {})) {
      const result = typeof dto.result === 'string' ? dto.result.trim().slice(0, RESULT_MAX) || null : null;
      if (result !== old.result) { set.result = result; reported = true; }
    }
    if (reported) { set.reportedAt = new Date(); set.reportedById = actor.id; }

    if (Object.keys(set).length) {
      await this.repo.update({ id: adId, projectId }, set as any);
      if (budgetDelta) await this.adjustProjectBudget(projectId, budgetDelta);
    }
    const [row] = (await this.rowsFor([projectId])).filter(r => r.id === adId);
    return this.view(row, true, today, await this.namesOf([row?.reportedById]));
  }

  /** Удалить ошибочную запись. Оплачивала компания — сумма уходит из бюджета проекта. */
  async remove(projectId: string, adId: string, actor: ControlActor) {
    const p = await this.loadProject(projectId);
    this.assertCanEdit(actor, p);
    const [old] = (await this.rowsFor([projectId])).filter(r => r.id === adId);
    if (!old) throw new NotFoundException('Реклама не найдена');
    await this.repo.delete({ id: adId, projectId });
    if (old.budgetSource === 'company' && old.budget) await this.adjustProjectBudget(projectId, -old.budget);
    return { ok: true };
  }

  /**
   * Отчёт по рекламе за месяц: кампании, которые шли хотя бы день месяца.
   * Руководство SMM видит все проекты; остальные — те, где ведут рекламу сами.
   */
  async monthReport(ym: string | undefined, actor: ControlActor) {
    const today = todayDushanbe();
    const month = YM_RE.test(ym || '') ? (ym as string) : today.slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const from = `${month}-01`;
    const to = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
    const all = rolesOf(actor).some(r => CONTROL_TOP_ROLES.includes(r));

    const projects = await this.projectRepo.createQueryBuilder('p')
      .leftJoinAndSelect('p.members', 'members')
      .where('p.projectType = :type', { type: 'SMM' })
      .andWhere('p.isArchived = false')
      .andWhere('p."isOneOffSystem" = false')
      .getMany();
    const mine = projects.filter(p => String(p.status) !== 'archived' && canMarkControl(actor, p));
    const nameOf = new Map(mine.map(p => [p.id, p.name]));
    const rows = (await this.rowsFor(mine.map(p => p.id), { endFrom: from, startTo: to }))
      .filter(r => overlaps(r, from, to));
    const names = await this.namesOf(rows.map(r => r.reportedById));
    const items = rows
      .map(r => ({ projectId: r.projectId, project: nameOf.get(r.projectId) || 'Проект', ...this.view(r, true, today, names) }))
      .sort((a, b) => a.project.localeCompare(b.project, 'ru') || a.start.localeCompare(b.start));
    // Старые отметки «реклама идёт» без дат и суммы — отдельным списком (11.12.2026).
    const dated = new Set(items.map(i => i.projectId));
    const undated = mine
      .filter(p => !dated.has(p.id))
      .map(p => {
        const sd: any = p.smmData || {};
        return { projectId: p.id, project: p.name, running: !!sd.adsRunning, since: typeof sd.adsSince === 'string' ? sd.adsSince : null };
      })
      .filter(l => legacyInMonth(l, from, to, today))
      .map(({ projectId, project, since }) => ({ projectId, project, since }))
      .sort((a, b) => a.project.localeCompare(b.project, 'ru'));
    return {
      ym: month, today, scope: all ? 'all' : 'mine',
      items,
      undated,
      totals: {
        count: items.length,
        projects: new Set(items.map(i => i.projectId)).size,
        budget: sumOrNull(rows.map(r => r.budget)),
        spent: sumOrNull(rows.map(r => r.spent)),
        // Закончилась, а сколько потрачено — не внесли.
        noReport: items.filter(i => i.phase === 'finished' && i.spent == null).length,
      },
    };
  }
}
