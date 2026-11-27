import { AnalyticsService } from './analytics.service';

/** 27.11.2026: карточки проектов в «Аналитике» считают задачи сводным
 *  запросом, а не загрузкой всех задач каждого проекта. Цифры прежние. */
describe('AnalyticsService.getProjectsPerformance', () => {
  function make(projects: any[], countRows: any[]) {
    const qb: any = {};
    for (const m of ['select', 'addSelect', 'where', 'setParameter', 'groupBy']) qb[m] = jest.fn(() => qb);
    qb.getRawMany = jest.fn(async () => countRows);
    const svc: any = Object.create(AnalyticsService.prototype);
    svc.projectRepo = { findAndCount: jest.fn(async () => [projects, projects.length]) };
    svc.taskRepo = { createQueryBuilder: jest.fn(() => qb) };
    return { svc, qb };
  }

  it('число задач и «готово» — из сводного запроса; у проекта без задач нули', async () => {
    const { svc, qb } = make(
      [
        { id: 'p1', name: 'Первый', status: 'in_progress', progress: 40, members: [{ id: 'u1', name: 'Участник', avatar: null, role: 'developer' }] },
        { id: 'p2', name: 'Второй', status: 'planning', progress: 0, members: [] },
      ],
      [{ projectId: 'p1', total: '5', done: '2' }],
    );

    const res = await svc.getProjectsPerformance(1, 9);

    expect(svc.projectRepo.findAndCount).toHaveBeenCalledWith(expect.objectContaining({ relations: ['members'], take: 9, skip: 0 }));
    expect(qb.where).toHaveBeenCalledWith('t.projectId IN (:...ids)', { ids: ['p1', 'p2'] });
    expect(qb.setParameter).toHaveBeenCalledWith('doneStatus', 'done');
    expect(res.data).toEqual([
      { id: 'p1', name: 'Первый', status: 'in_progress', progress: 40, taskCount: 5, doneTasks: 2, members: [{ id: 'u1', name: 'Участник', avatar: null }] },
      { id: 'p2', name: 'Второй', status: 'planning', progress: 0, taskCount: 0, doneTasks: 0, members: [] },
    ]);
    expect(res.total).toBe(2);
  });

  it('проектов нет — задачи не запрашиваем', async () => {
    const { svc } = make([], []);
    const res = await svc.getProjectsPerformance();
    expect(svc.taskRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(res).toEqual({ data: [], total: 0, page: 1, limit: 10, totalPages: 0 });
  });
});
