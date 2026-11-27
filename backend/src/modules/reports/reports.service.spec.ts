import { ForbiddenException } from '@nestjs/common';
import { ReportsService } from './reports.service';

/** Отчёты за день (27.11.2026): из запроса берём только поля самого отчёта,
 *  а проект и задачу в ответе отдаём короткими — как в списках. */

const ME = 'u-me';
const PROJECT = {
  id: 'p1', name: 'Chrono', projectType: 'SMM', status: 'in_progress', isArchived: false, color: '#111',
  budget: 50000, paidAmount: 20000, clientInfo: { phone: '+992' }, briefToken: 'token',
};
const TASK = {
  id: 't1', title: 'Смонтировать рилс', status: 'in_progress', projectId: 'p1',
  description: 'внутреннее', assignee: { id: 'x', email: 'x@x' },
};
const SLIM_PROJECT = { id: 'p1', name: 'Chrono', projectType: 'SMM', status: 'in_progress', isArchived: false, color: '#111' };
const SLIM_TASK = { id: 't1', title: 'Смонтировать рилс', status: 'in_progress', projectId: 'p1' };

function make(stored: any = null) {
  const svc: any = Object.create(ReportsService.prototype);
  const saved: any[] = [];
  svc.repo = {
    create: jest.fn((x: any) => ({ ...x })),
    save: jest.fn(async (x: any) => { const row = { id: 'r-new', ...x }; saved.push(row); return row; }),
    findOne: jest.fn(async () => stored ?? {
      ...saved[saved.length - 1], employee: { id: ME }, project: { ...PROJECT }, task: { ...TASK },
    }),
    find: jest.fn(async () => [
      { id: 'r1', employeeId: ME, project: { ...PROJECT }, task: { ...TASK } },
      { id: 'r2', employeeId: ME, project: null, task: null },
    ]),
    update: jest.fn(async () => undefined),
  };
  svc.notificationsService = { create: jest.fn(async () => undefined) };
  svc.activityLog = { log: jest.fn(async () => undefined) };
  svc.gateway = { broadcast: jest.fn() };
  return { svc: svc as ReportsService, raw: svc };
}

describe('отчёт за день: что принимаем и что отдаём (27.11.2026)', () => {
  it('создание: автор — тот, кто вошёл; id, автор и даты из запроса не принимаются', async () => {
    const { svc, raw } = make();
    const body: any = {
      id: 'r-other', employeeId: 'u-other', createdAt: '2020-01-01',
      date: '2026-11-27', description: 'Сделал', timeSpent: 2, projectId: 'p1',
    };
    await svc.create(body, ME);
    expect(raw.repo.create).toHaveBeenCalledWith({
      date: '2026-11-27', description: 'Сделал', timeSpent: 2, projectId: 'p1', employeeId: ME,
    });
  });

  it('ответ на создание: проект и задача — только поля для списков', async () => {
    const { svc } = make();
    const res: any = await svc.create(
      { date: '2026-11-27', description: 'Сделал', timeSpent: 2, projectId: 'p1', taskId: 't1' }, ME,
    );
    expect(res.project).toEqual(SLIM_PROJECT);
    expect(res.task).toEqual(SLIM_TASK);
  });

  it('мои отчёты: то же правило; отчёт без проекта и задачи не ломается', async () => {
    const list: any[] = await make().svc.getMyReports(ME);
    expect(list[0].project).toEqual(SLIM_PROJECT);
    expect(list[0].task).toEqual(SLIM_TASK);
    expect(list[1].project).toBeNull();
    expect(list[1].task).toBeNull();
  });

  it('правка: только свой отчёт, и автора в нём не сменить', async () => {
    const own = { id: 'r1', employeeId: ME, project: null, task: null };
    const { svc, raw } = make(own);
    await svc.update('r1', { description: 'Поправил', employeeId: 'u-other', id: 'r2' } as any, ME);
    expect(raw.repo.update).toHaveBeenCalledWith('r1', { description: 'Поправил' });

    const foreign = make({ ...own, employeeId: 'u-other' });
    await expect(foreign.svc.update('r1', { description: 'x' }, ME)).rejects.toBeInstanceOf(ForbiddenException);
    expect(foreign.raw.repo.update).not.toHaveBeenCalled();
  });

  it('чужой отчёт по id — только с правом на отчёты, и тоже без денег проекта', async () => {
    const foreign = () => ({
      id: 'r1', employeeId: 'u-other', employee: { id: 'u-other', role: 'videographer' },
      project: { ...PROJECT }, task: { ...TASK },
    });
    await expect(make(foreign()).svc.findOneForViewer('r1', { id: ME, role: 'videographer', deniedPermissions: null }))
      .rejects.toBeInstanceOf(ForbiddenException);
    const res: any = await make(foreign()).svc.findOneForViewer('r1', { id: 'f', role: 'founder', deniedPermissions: null });
    expect(res.project).toEqual(SLIM_PROJECT);
    expect(res.task).toEqual(SLIM_TASK);
  });
});
