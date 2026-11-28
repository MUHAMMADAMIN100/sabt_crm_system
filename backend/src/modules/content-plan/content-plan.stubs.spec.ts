import { ContentPlanService } from './content-plan.service';
import { ContentPlanController } from './content-plan.controller';
import { UserRole } from '../users/user.entity';

/** Норма проекта и заготовки «Рилс N / Пост N» (28.11.2026). Страница проекта
 *  сохраняет норму в режиме «только добавить»: недостающие заготовки
 *  создаются, лишние не удаляются. Окно цикла в календаре по-прежнему
 *  доводит ровно до нормы. Сервис без базы: SQL — заглушка. */

const P1 = '00000000-0000-4000-8000-000000000011';

function make(existing: number) {
  const auto = Array.from({ length: existing }, (_, i) => ({
    id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
    taskId: null, status: 'planned', undated: true, prepDone: false,
  }));
  const saved: any[] = [];
  const repo: any = {
    manager: {
      query: jest.fn(async (sql: string) => (/SELECT ci\.id/.test(sql) ? auto.map(r => ({ ...r })) : [])),
    },
    create: (v: any) => v,
    save: jest.fn(async (rows: any[]) => { saved.push(...rows); return rows; }),
  };
  const svc: any = Object.create(ContentPlanService.prototype);
  svc.repo = repo;
  svc.logger = { warn: jest.fn(), log: jest.fn() };
  svc.deleteWithTasks = jest.fn(async (items: any[]) => items.length);
  return { svc, saved };
}

describe('заготовки под норму цикла', () => {
  it('«только добавить»: норму подняли с 4 до 8 — появляются Рилс 5…8', async () => {
    const { svc, saved } = make(4);
    const n = await svc.reconcileStub(P1, 'reel', 'Рилс', 8, null, true);
    expect(n).toBe(4);
    expect(saved.map(r => r.topic)).toEqual(['Рилс 5', 'Рилс 6', 'Рилс 7', 'Рилс 8']);
    expect(svc.deleteWithTasks).not.toHaveBeenCalled();
  });

  it('«только добавить»: норму снизили с 8 до 4 — ничего не удаляется', async () => {
    const { svc, saved } = make(8);
    const n = await svc.reconcileStub(P1, 'reel', 'Рилс', 4, null, true);
    expect(n).toBe(0);
    expect(saved).toHaveLength(0);
    expect(svc.deleteWithTasks).not.toHaveBeenCalled();
  });

  it('обычный режим (окно цикла в календаре): лишние незапланированные удаляются', async () => {
    const { svc } = make(8);
    const n = await svc.reconcileStub(P1, 'reel', 'Рилс', 4, null);
    expect(n).toBe(4);
    expect(svc.deleteWithTasks).toHaveBeenCalledTimes(1);
    expect(svc.deleteWithTasks.mock.calls[0][0]).toHaveLength(4);
  });
});

describe('полная очистка контента проекта', () => {
  it('доступна только админу и основателю', () => {
    const roles = Reflect.getMetadata('roles', ContentPlanController.prototype.smartClear);
    expect([...roles].sort()).toEqual([UserRole.ADMIN, UserRole.FOUNDER].sort());
  });
});
