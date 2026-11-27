import { ClientsService } from './clients.service';

// Задача-двойник встречи (27.11.2026). Итог встречи и новую встречу из шторки
// звонка SalesService пишет прямо в client_leads, поэтому двойника просит
// пересобрать отдельно — ClientsService.resyncMeetingTask. База — заглушка.

const LEAD = '0b0b0b0b-0000-4000-8000-000000000001';
const TASK = '0c0c0c0c-0000-4000-8000-000000000001';
const BOSS = '0a0a0a0a-0000-4000-8000-000000000005';
const MP = '0a0a0a0a-0000-4000-8000-000000000001';

const USERS: Record<string, any> = {
  [BOSS]: { id: BOSS, role: 'founder', secondaryRole: null },
  [MP]: { id: MP, role: 'sales_manager_smm', secondaryRole: null },
};

function make(lead: Record<string, any> | null) {
  const manager: any = { query: jest.fn(async () => []) };
  const repo: any = {
    manager,
    findOne: jest.fn(async () => (lead ? { ...lead } : null)),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const taskRepo: any = {
    delete: jest.fn(async () => undefined),
    findOne: jest.fn(async () => null),
    update: jest.fn(async () => undefined),
    create: jest.fn((x: any) => x),
    save: jest.fn(async (x: any) => ({ id: TASK, ...x })),
  };
  const userRepo: any = { findOne: jest.fn(async ({ where }: any) => USERS[where?.id] ?? null) };
  const svc = new ClientsService(
    repo, taskRepo, { manager } as any, userRepo, {} as any,
    { log: jest.fn() } as any, { broadcast: jest.fn() } as any, { create: jest.fn() } as any,
  );
  return { svc, repo, taskRepo };
}

const lead = (patch: Record<string, any> = {}) => ({
  id: LEAD, name: 'Кофейня', ownerId: BOSS, status: 'proposal', onHold: false,
  nextContactAt: new Date('2026-11-21T06:00:00Z'), meetingResult: null, meetingTaskId: null, ...patch,
});

describe('ClientsService.resyncMeetingTask', () => {
  it('лид руководителя, итог встречи отмечен — задача-двойник удаляется', async () => {
    const t = make(lead({ meetingResult: 'held', meetingTaskId: TASK }));
    await t.svc.resyncMeetingTask(LEAD);
    expect(t.taskRepo.delete).toHaveBeenCalledWith(TASK);
    expect(t.repo.update).toHaveBeenCalledWith(LEAD, { meetingTaskId: null });
    expect(t.taskRepo.save).not.toHaveBeenCalled();
  });

  it('лид руководителя, назначена новая встреча — личная задача на её время', async () => {
    const t = make(lead());
    await t.svc.resyncMeetingTask(LEAD);
    expect(t.taskRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Встреча с клиентом: Кофейня',
      deadline: new Date('2026-11-21T06:00:00Z'),
      scope: 'personal',
      assigneeId: BOSS,
      createdById: BOSS,
    }));
    expect(t.repo.update).toHaveBeenCalledWith(LEAD, { meetingTaskId: TASK });
  });

  it('лид менеджера продаж — задач не создаём: встречи у него в «Сегодня» и Календаре', async () => {
    const t = make(lead({ ownerId: MP }));
    await t.svc.resyncMeetingTask(LEAD);
    expect(t.taskRepo.save).not.toHaveBeenCalled();
    expect(t.taskRepo.delete).not.toHaveBeenCalled();
    expect(t.repo.update).not.toHaveBeenCalled();
  });

  it('лида нет — ничего не делаем', async () => {
    const t = make(null);
    await expect(t.svc.resyncMeetingTask(LEAD)).resolves.toBeUndefined();
    expect(t.taskRepo.delete).not.toHaveBeenCalled();
    expect(t.taskRepo.save).not.toHaveBeenCalled();
  });
});
