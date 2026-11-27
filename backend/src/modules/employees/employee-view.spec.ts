import { NotFoundException } from '@nestjs/common';
import { EmployeesService } from './employees.service';

/** Карточка сотрудника в ответе API (27.11.2026): оклад и служебные поля
 *  учётной записи — только тем, кому положено; поиск карточки по id учётки. */

const account = () => ({
  id: 'u1', name: 'Видеограф Тестовый', role: 'videographer', secondaryRole: null, avatar: null,
  isActive: true, isBlocked: false,
  extraPermissions: ['clients.view'], deniedPermissions: null,
  mustChangePassword: true, twoFactorEnabled: false, blockReason: 'причина', blockedByName: 'кто-то',
});
const card = (): any => ({ id: 'e1', userId: 'u1', fullName: 'Видеограф Тестовый', salary: 3000, avatar: null, user: account() });

const colleague = { id: 'u2', role: 'smm_specialist', secondaryRole: null, extraPermissions: null, deniedPermissions: null };
const self = { id: 'u1', role: 'videographer', secondaryRole: null, extraPermissions: null, deniedPermissions: null };
const admin = { id: 'a', role: 'admin', secondaryRole: null, extraPermissions: null, deniedPermissions: null };
const founder = { id: 'f', role: 'founder', secondaryRole: null, extraPermissions: null, deniedPermissions: null };

function make() {
  const svc: any = Object.create(EmployeesService.prototype);
  svc.repo = {
    findOne: jest.fn(async ({ where }: any) => (where.id === 'e1' || where.userId === 'u1' ? card() : null)),
  };
  return svc as EmployeesService;
}

describe('карточка сотрудника: что видно в ответе', () => {
  it('коллеге — без оклада и без служебных полей учётки', () => {
    const out: any = make().forViewer(card(), colleague);
    expect(out.salary).toBeUndefined();
    expect(out.user).toEqual({
      id: 'u1', name: 'Видеограф Тестовый', role: 'videographer', secondaryRole: null, avatar: null,
      isActive: true, isBlocked: false,
    });
  });

  it('свою учётку человек видит целиком, оклад — нет', () => {
    const out: any = make().forViewer(card(), self);
    expect(out.salary).toBeUndefined();
    expect(out.user.mustChangePassword).toBe(true);
    expect(out.user.extraPermissions).toEqual(['clients.view']);
  });

  it('администратору — учётка целиком, но без оклада', () => {
    const out: any = make().forViewer(card(), admin);
    expect(out.salary).toBeUndefined();
    expect(out.user.blockReason).toBe('причина');
    expect(out.user.extraPermissions).toEqual(['clients.view']);
  });

  it('основателю — всё', () => {
    const out: any = make().forViewer(card(), founder);
    expect(out.salary).toBe(3000);
    expect(out.user.blockedByName).toBe('кто-то');
  });

  it('список обрабатывается так же, как одна карточка', () => {
    const out: any[] = make().forViewer([card(), card()], colleague);
    expect(out).toHaveLength(2);
    expect(out.every(e => e.salary === undefined && e.user.mustChangePassword === undefined)).toBe(true);
  });
});

describe('карточка сотрудника: поиск по id учётной записи', () => {
  it('для просмотра находит карточку и по id учётки', async () => {
    const found: any = await make().findOne('u1', founder);
    expect(found.id).toBe('e1');
  });

  it('внутренние вызовы (правка, удаление) — только по id самой карточки', async () => {
    const svc = make();
    await expect(svc.findOne('u1')).rejects.toBeInstanceOf(NotFoundException);
    expect((await svc.findOne('e1') as any).salary).toBe(3000);
  });
});
