import { EmployeesService } from './employees.service';

/** Личные данные в списке сотрудников (27.11.2026): контакты и поля учётной
 *  записи — тем, у кого открыт раздел «Сотрудники», и самому сотруднику.
 *  Остальным список нужен только для выбора человека. */

const PRIVATE = ['email', 'phone', 'telegram', 'telegramChatId', 'instagram', 'birthDate', 'hireDate', 'bio', 'vacationPaid'];

const row = (over: any = {}) => ({
  id: 'e1', userId: 'u1', fullName: 'Сотрудник Первый', position: 'Видеограф', department: 'Общий', status: 'active',
  email: 'first@example.com', phone: '+10000000001', telegram: '@first', telegramChatId: '555', instagram: '@first',
  birthDate: '1999-01-02', hireDate: '2024-03-01', bio: 'заметка', vacationPaid: true, salary: 5000,
  avatar: null, isSubAdmin: false, isStoryMaker: false,
  user: {
    id: 'u1', name: 'Сотрудник Первый', email: 'first@example.com', role: 'videographer', secondaryRole: null,
    avatar: 'db:1', isActive: true, isBlocked: false, teamId: null,
    extraPermissions: ['finance.manage'], deniedPermissions: null,
    blockReason: 'причина', twoFactorEnabled: false, mustChangePassword: true,
  },
  ...over,
});

const copy = (r: any) => ({ ...r, user: r.user ? { ...r.user } : r.user });

function make(rows: any[]) {
  const svc: any = Object.create(EmployeesService.prototype);
  svc.repo = {
    find: jest.fn(async () => rows.map(copy)),
    findOne: jest.fn(async () => copy(rows[0])),
  };
  return svc as EmployeesService;
}

const viewer = (over: any = {}) => ({
  id: 'v', role: 'videographer', secondaryRole: null, extraPermissions: null, deniedPermissions: null, ...over,
});

const list = (v: any, rows: any[] = [row()]): Promise<any[]> =>
  make(rows).findAll(undefined, undefined, undefined, v) as Promise<any[]>;

describe('список сотрудников: личные данные (27.11.2026)', () => {
  it('обычный сотрудник: имя, должность и роль — да; контакты, оклад и учётка — нет', async () => {
    const [e] = await list(viewer());
    expect(e).toMatchObject({ id: 'e1', userId: 'u1', fullName: 'Сотрудник Первый', position: 'Видеограф', status: 'active' });
    for (const f of [...PRIVATE, 'salary']) expect(e).not.toHaveProperty(f);
    expect(e.user).toEqual({
      id: 'u1', name: 'Сотрудник Первый', role: 'videographer', secondaryRole: null,
      avatar: 'db:1', isActive: true, isBlocked: false, teamId: null,
    });
  });

  it('своя карточка — целиком, кроме оклада', async () => {
    const [e] = await list(viewer({ id: 'u1' }));
    expect(e.phone).toBe('+10000000001');
    expect(e.user.email).toBe('first@example.com');
    expect(e).not.toHaveProperty('salary');
  });

  it('раздел «Сотрудники» открыт ролью или личным доступом — данные целиком; запрет его закрывает', async () => {
    const [dir] = await list(viewer({ role: 'smm_director' }));
    expect(dir.phone).toBe('+10000000001');
    expect(dir.user.blockReason).toBe('причина');
    expect(dir).not.toHaveProperty('salary');

    const [granted] = await list(viewer({ extraPermissions: ['employees.view'] }));
    expect(granted.email).toBe('first@example.com');

    const [denied] = await list(viewer({ role: 'admin', deniedPermissions: ['employees.view'] }));
    for (const f of PRIVATE) expect(denied).not.toHaveProperty(f);

    const [founder] = await list(viewer({ id: 'f', role: 'founder' }));
    expect(founder.salary).toBe(5000);
    expect(founder.birthDate).toBe('1999-01-02');
  });

  it('карточка по id: то же правило; внутренний вызов без смотрящего — целиком', async () => {
    const svc = make([row()]);
    const other: any = await svc.findOne('e1', viewer());
    for (const f of PRIVATE) expect(other).not.toHaveProperty(f);
    expect(other.user).not.toHaveProperty('email');
    expect(other.user).not.toHaveProperty('extraPermissions');

    const internal: any = await svc.findOne('e1');
    expect(internal.phone).toBe('+10000000001');
    expect(internal.salary).toBe(5000);
  });

  it('карточка без учётной записи список не ломает', async () => {
    const [e] = await list(viewer(), [row({ userId: null, user: null })]);
    expect(e.user).toBeNull();
    expect(e).not.toHaveProperty('phone');
  });
});

describe('правка карточки сотрудника (27.11.2026)', () => {
  it('карточку нельзя перепривязать к другой учётной записи', async () => {
    const svc: any = Object.create(EmployeesService.prototype);
    svc.findOne = jest.fn(async () => ({
      id: 'e1', userId: 'u1', fullName: 'Сотрудник Первый', status: 'active', position: 'Видеограф', salary: 0,
    }));
    svc.repo = { update: jest.fn(async () => undefined) };
    svc.userRepo = {
      findOne: jest.fn(async () => ({ id: 'u1', role: 'videographer', secondaryRole: null, isActive: true, email: 'first@example.com' })),
      update: jest.fn(async () => undefined),
    };
    svc.salaryHistoryRepo = { save: jest.fn(), create: jest.fn() };
    svc.activityLog = { log: jest.fn(async () => undefined) };
    svc.gateway = { notifyUser: jest.fn(), broadcast: jest.fn() };
    svc.mailService = { sendPositionChanged: jest.fn(async () => undefined) };
    svc.telegramService = { sendToUser: jest.fn(async () => undefined) };
    svc.logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() };

    await svc.update('e1', { bio: 'новая заметка', userId: 'u-other' } as any, { id: 'f', name: 'Основатель', role: 'founder' });

    expect(svc.repo.update).toHaveBeenCalledWith('e1', { bio: 'новая заметка' });
    expect(svc.userRepo.update).not.toHaveBeenCalled();
  });
});
