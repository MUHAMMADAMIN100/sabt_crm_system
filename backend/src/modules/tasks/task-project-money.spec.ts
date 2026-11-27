import { TasksService } from './tasks.service';

/** Карточка задачи (27.11.2026): от проекта в ней — только «списочные» поля
 *  и менеджер. Деньги, тариф и бриф отдаёт карточка проекта со своими правами. */

const MONEY = [
  'paidAmount', 'totalContractValue', 'outstandingAmount', 'monthlyFee',
  'internalCostEstimate', 'marginEstimate', 'tariffLimitOveruseCost', 'tariffPriceSnapshot',
  'discount', 'discountType',
];

const project = () => ({
  id: 'p1', name: 'Chrono', projectType: 'SMM', managerId: 'pm', members: [{ id: 'worker' }],
  budget: 50000, paidAmount: 20000, totalContractValue: 84000, outstandingAmount: 64000, monthlyFee: 7000,
  internalCostEstimate: 30000, marginEstimate: 54000, tariffLimitOveruseCost: 100, tariffPriceSnapshot: 7499,
  discount: 10, discountType: 'percent',
  customTariff: { reels: 10, monthlyPrice: 9000 },
  smmData: { salesManagerId: 'sales-1' },
});

function make() {
  const svc: any = Object.create(TasksService.prototype);
  svc.repo = {
    findOne: jest.fn(async () => ({
      id: 't1', projectId: 'p1', assigneeId: 'worker', createdById: 'pm', project: project(),
    })),
  };
  svc.loadAssignees = jest.fn(async () => new Map());
  svc.hasPmPowersOnProject = jest.fn(async () => false);
  return svc as TasksService;
}

describe('карточка задачи: деньги проекта (27.11.2026)', () => {
  it('исполнитель видит проект, но не его деньги', async () => {
    const task: any = await make().findOne('t1', { id: 'worker', role: 'videographer' });
    expect(task.project).toMatchObject({ id: 'p1', name: 'Chrono', projectType: 'SMM', managerId: 'pm' });
    for (const f of [...MONEY, 'budget', 'customTariff', 'smmData', 'members']) expect(task.project).not.toHaveProperty(f);
  });

  it('и основателю, и руководителю SMM — те же поля: деньги смотрят в карточке проекта', async () => {
    for (const role of ['founder', 'smm_director']) {
      const t: any = await make().findOne('t1', { id: 'x', role });
      expect(t.project).toMatchObject({ id: 'p1', name: 'Chrono', projectType: 'SMM', managerId: 'pm' });
      for (const f of [...MONEY, 'budget', 'customTariff']) expect(t.project).not.toHaveProperty(f);
    }
  });

  it('внутренний вызов без смотрящего (ответ на создание и правку) — тоже без денег', async () => {
    const task: any = await make().findOne('t1');
    for (const f of [...MONEY, 'budget']) expect(task.project).not.toHaveProperty(f);
    expect(task.project.name).toBe('Chrono');
  });
});
