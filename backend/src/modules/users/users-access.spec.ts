import { ForbiddenException } from '@nestjs/common';
import { UsersService } from './users.service';

/** «Доступы сотрудников» и карточка учётной записи (27.11.2026): кто что
 *  выдаёт и кому учётка отдаётся целиком. */

const FOUNDER = { id: 'f', name: 'Основатель', role: 'founder', secondaryRole: null, extraPermissions: null, deniedPermissions: null };
const ADMIN = { id: 'a', name: 'Администратор', role: 'admin', secondaryRole: null, extraPermissions: null, deniedPermissions: null };
/** Помощник администратора: в базе — SMM-специалист, в запросе приходит admin. */
const HELPER = { id: 'h', name: 'Помощник', role: 'smm_specialist', secondaryRole: null, extraPermissions: null, deniedPermissions: null };
const WORKER = {
  id: 'w', name: 'Сотрудник', email: 'w@x', role: 'videographer', secondaryRole: null,
  extraPermissions: null, deniedPermissions: null, avatar: null, teamId: null,
  isActive: true, isBlocked: false, mustChangePassword: true, twoFactorEnabled: false, blockReason: null,
};

function make() {
  const byId: Record<string, any> = { f: FOUNDER, a: ADMIN, h: HELPER, w: WORKER };
  const svc: any = Object.create(UsersService.prototype);
  svc.repo = {
    findOne: jest.fn(async ({ where }: any) => byId[where.id] ?? null),
    update: jest.fn(async () => undefined),
  };
  svc.employeeRepo = { findOne: jest.fn(async () => null) };
  svc.activityLog = { log: jest.fn(async () => undefined) };
  svc.gateway = { broadcast: jest.fn() };
  return { svc: svc as UsersService, raw: svc };
}

describe('доступы сотрудников: кто что выдаёт', () => {
  it('основатель выдаёт «Календарь», хотя по роли его у него нет', async () => {
    const { svc, raw } = make();
    const res = await svc.setAccess('w', ['calendar.view'], { id: 'f', role: 'founder' }, []);
    expect(res.extraPermissions).toEqual(['calendar.view']);
    expect(raw.repo.update).toHaveBeenCalledWith('w', { extraPermissions: ['calendar.view'], deniedPermissions: null });
  });

  it('администратор не выдаёт то, чего нет у него самого', async () => {
    const { svc, raw } = make();
    await expect(svc.setAccess('w', ['finance.manage'], { id: 'a', role: 'admin' }, []))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.setAccess('w', ['calendar.view'], { id: 'a', role: 'admin' }, []))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(raw.repo.update).not.toHaveBeenCalled();
  });

  it('администратор выдаёт то, что есть у него по роли', async () => {
    const { svc, raw } = make();
    const res = await svc.setAccess('w', ['security-log.view'], { id: 'a', role: 'admin' }, ['ai.chat']);
    expect(res).toEqual({ id: 'w', extraPermissions: ['security-log.view'], deniedPermissions: ['ai.chat'] });
    expect(raw.repo.update).toHaveBeenCalledWith('w', { extraPermissions: ['security-log.view'], deniedPermissions: ['ai.chat'] });
  });

  it('помощник администратора выдаёт как администратор — роль берётся из запроса', async () => {
    const { svc } = make();
    const res = await svc.setAccess('w', ['security-log.view'], { id: 'h', role: 'admin' }, []);
    expect(res.extraPermissions).toEqual(['security-log.view']);
    // Финансов нет и у администратора — помощнику они тоже не открываются.
    await expect(svc.setAccess('w', ['finance.manage'], { id: 'h', role: 'admin' }, []))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('свои доступы не меняет администратор, основатель — может (28.11.2026)', async () => {
    const { svc, raw } = make();
    await expect(svc.setAccess('a', ['security-log.view'], { id: 'a', role: 'admin' }, []))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(raw.repo.update).not.toHaveBeenCalled();
    const res = await svc.setAccess('f', ['calendar.view'], { id: 'f', role: 'founder' }, []);
    expect(res.extraPermissions).toEqual(['calendar.view']);
    expect(raw.repo.update).toHaveBeenCalledWith('f', { extraPermissions: ['calendar.view'], deniedPermissions: null });
  });

  it('администратор правит сотрудника с доступами от основателя: уже выданное сохраняется', async () => {
    const { svc, raw } = make();
    const granted = { ...WORKER, extraPermissions: ['finance.manage'] };
    const base = raw.repo.findOne;
    raw.repo.findOne = jest.fn(async (q: any) => (q.where.id === 'w' ? granted : base(q)));
    const res = await svc.setAccess('w', ['finance.manage', 'security-log.view'], { id: 'a', role: 'admin' }, []);
    expect(res.extraPermissions).toEqual(['finance.manage', 'security-log.view']);
    // Новое, чего нет у самого админа, по-прежнему не выдаётся.
    await expect(svc.setAccess('w', ['finance.manage', 'calendar.view'], { id: 'a', role: 'admin' }, []))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(raw.repo.update).toHaveBeenCalledTimes(1);
  });
});

describe('учётная запись по id: кому целиком', () => {
  it('коллеге — только краткая карточка', async () => {
    const { svc } = make();
    expect(await svc.findOneFor('w', { id: 'h', role: 'smm_specialist' })).toEqual({
      id: 'w', name: 'Сотрудник', email: 'w@x', role: 'videographer', secondaryRole: null,
      avatar: null, isActive: true, isBlocked: false, teamId: null,
    });
  });

  it('самому человеку и руководству — целиком', async () => {
    const { svc } = make();
    expect(await svc.findOneFor('w', { id: 'w', role: 'videographer' })).toBe(WORKER);
    expect(await svc.findOneFor('w', { id: 'a', role: 'admin' })).toBe(WORKER);
    expect(await svc.findOneFor('w', { id: 'f', role: 'founder' })).toBe(WORKER);
    expect(await svc.findOneFor('w', { id: 'x', role: 'employee', secondaryRole: 'admin' })).toBe(WORKER);
  });
});
