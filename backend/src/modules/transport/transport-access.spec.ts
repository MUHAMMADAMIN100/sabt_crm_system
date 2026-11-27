import { TransportService } from './transport.service';

/** 27.11.2026: список проектов для заявки на транспорт — только тем, кто
 *  заявки подаёт (SMM-специалист, видеограф — основной или второй ролью). */
function make(projects: any[]) {
  const svc: any = Object.create(TransportService.prototype);
  const qb: any = {
    leftJoin: () => qb, addSelect: () => qb, where: () => qb, andWhere: () => qb,
    getMany: jest.fn(async () => projects),
  };
  svc.projectRepo = { createQueryBuilder: jest.fn(() => qb) };
  return { svc: svc as TransportService, qb, projectRepo: svc.projectRepo };
}

const PROJECTS = [
  { id: 'p1', name: 'Бета', status: 'in_progress', managerId: 'pm', members: [], smmData: { videographerIds: ['vg-1'] } },
  { id: 'p2', name: 'Альфа', status: 'in_progress', managerId: 'pm', members: [], smmData: {} },
  { id: 'p3', name: 'Гамма', status: 'archived', managerId: 'pm', members: [], smmData: {} },
];

describe('Транспорт: проекты для заявки', () => {
  it('тем, кто заявки не подаёт, — пустой список без запроса к проектам', async () => {
    for (const actor of [
      { id: 'd-1', role: 'developer' },
      { id: 'm-1', role: 'sales_manager_dev', secondaryRole: 'dev_director' },
      { id: 'e-1', role: 'employee', secondaryRole: null },
    ]) {
      const { svc, projectRepo } = make(PROJECTS);
      expect(await svc.projectsFor(actor)).toEqual([]);
      expect(projectRepo.createQueryBuilder).not.toHaveBeenCalled();
    }
  });

  it('видеографу — активные проекты, свои первыми', async () => {
    const { svc } = make(PROJECTS);
    expect(await svc.projectsFor({ id: 'vg-1', role: 'videographer' })).toEqual([
      { id: 'p1', name: 'Бета', mine: true },
      { id: 'p2', name: 'Альфа', mine: false },
    ]);
  });

  it('SMM-специалист второй ролью — тоже подаёт заявки', async () => {
    const { svc } = make(PROJECTS);
    const list = await svc.projectsFor({ id: 'u-1', role: 'video_editor', secondaryRole: 'smm_specialist' });
    expect(list.map(p => p.id)).toEqual(['p2', 'p1']);
  });
});
