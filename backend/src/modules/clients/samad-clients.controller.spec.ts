import { ExecutionContext, ForbiddenException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { ClientsController } from './clients.controller';
import { SAMAD_PERM } from './samad-access';
import { SamadClientsController } from './samad-clients.controller';

// /api/samad-clients (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §2): каждый метод
// закрыт правом samad.clients (PermissionsGuard читает его только с метода),
// контроллер передаёт запрос тем же сервисам с base = 'samad'.

const proto = SamadClientsController.prototype as unknown as Record<string, (...a: any[]) => any>;
const handlers = Object.getOwnPropertyNames(SamadClientsController.prototype).filter(n => n !== 'constructor');

describe('SamadClientsController — доступ', () => {
  it('маршрут samad-clients, guards JwtAuthGuard + PermissionsGuard', () => {
    expect(Reflect.getMetadata(PATH_METADATA, SamadClientsController)).toBe('samad-clients');
    expect(Reflect.getMetadata(GUARDS_METADATA, SamadClientsController)).toEqual([JwtAuthGuard, PermissionsGuard]);
  });

  it('все 17 адресов из спецификации на месте', () => {
    expect([...handlers].sort()).toEqual([
      'board', 'call', 'callRequest', 'claim', 'comment', 'create', 'email', 'events', 'findAll', 'findOne',
      'list', 'meeting', 'owners', 'remove', 'settings', 'stats', 'update',
    ]);
  });

  it.each(handlers)('%s — @RequirePerm(samad.clients) на самом методе', (name) => {
    expect(Reflect.getMetadata('perm', proto[name])).toBe(SAMAD_PERM);
  });

  it('статические адреса объявлены раньше :id (иначе /list ушёл бы в findOne)', () => {
    const order = Object.getOwnPropertyNames(SamadClientsController.prototype).filter(n => n !== 'constructor');
    const firstParam = order.findIndex(n => String(Reflect.getMetadata(PATH_METADATA, proto[n])).startsWith(':id'));
    expect(firstParam).toBeGreaterThan(0);
    for (const n of order.slice(firstParam)) {
      expect(String(Reflect.getMetadata(PATH_METADATA, proto[n]))).toMatch(/^:id/);
    }
  });

  const routes: Array<[string, RequestMethod, string]> = [
    ['list', RequestMethod.GET, 'list'],
    ['board', RequestMethod.GET, 'board'],
    ['stats', RequestMethod.GET, 'stats'],
    ['owners', RequestMethod.GET, 'owners'],
    ['settings', RequestMethod.GET, 'settings'],
    ['callRequest', RequestMethod.POST, 'call-request'],
    ['call', RequestMethod.POST, 'leads/:id/calls'],
    ['email', RequestMethod.POST, 'leads/:id/emails'],
    ['meeting', RequestMethod.POST, 'leads/:id/meeting'],
    ['events', RequestMethod.GET, 'leads/:id/events'],
    ['comment', RequestMethod.POST, 'leads/:id/comments'],
    ['findAll', RequestMethod.GET, '/'],
    ['create', RequestMethod.POST, '/'],
    ['findOne', RequestMethod.GET, ':id'],
    ['claim', RequestMethod.POST, ':id/claim'],
    ['update', RequestMethod.PATCH, ':id'],
    ['remove', RequestMethod.DELETE, ':id'],
  ];
  it.each(routes)('%s → %s %s', (name, method, path) => {
    expect(Reflect.getMetadata(METHOD_METADATA, proto[name])).toBe(method);
    expect(Reflect.getMetadata(PATH_METADATA, proto[name])).toBe(path);
  });

  it('PermissionsGuard: без права — 403, основатель и сотрудник с правом — проходят', () => {
    const guard = new PermissionsGuard(new Reflector());
    const ctx = (user: Record<string, unknown>): ExecutionContext => ({
      getHandler: () => proto.list,
      getClass: () => SamadClientsController,
      switchToHttp: () => ({ getRequest: () => ({ user, url: '/api/samad-clients/list', method: 'GET' }) }),
    } as unknown as ExecutionContext);
    expect(guard.canActivate(ctx({ id: 'f', role: 'founder', deniedPermissions: null }))).toBe(true);
    expect(guard.canActivate(ctx({ id: 's', role: 'pm_dev', extraPermissions: [SAMAD_PERM], deniedPermissions: null }))).toBe(true);
    expect(() => guard.canActivate(ctx({ id: 'a', role: 'admin', deniedPermissions: null }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx({ id: 'm', role: 'sales_manager_smm', deniedPermissions: null }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx({ id: 'f', role: 'founder', deniedPermissions: [SAMAD_PERM] }))).toThrow(ForbiddenException);
  });

  it('адреса базы WeBrand (/clients) правом Samad не закрыты — там всё как было', () => {
    const webrand = ClientsController.prototype as unknown as Record<string, (...a: any[]) => any>;
    for (const name of Object.getOwnPropertyNames(ClientsController.prototype)) {
      if (name === 'constructor') continue;
      expect(Reflect.getMetadata('perm', webrand[name])).not.toBe(SAMAD_PERM);
    }
  });
});

describe('SamadClientsController — передаёт запрос с base = samad', () => {
  const ID = '0b0b0b0b-0000-4000-8000-000000000001';
  const user = { id: 'u1', role: 'pm_dev', name: 'Самад' };
  const req = { user, headers: {} };
  function make() {
    const clients = {
      list: jest.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 10 })),
      board: jest.fn(async () => ({ items: [] })),
      stats: jest.fn(async () => ({})),
      samadOwners: jest.fn(async () => []),
      samadSettings: jest.fn(async () => ({ norms: {}, commission: {}, managers: [] })),
      setCallRequest: jest.fn(async () => ({ ok: true, updated: 0 })),
      findAll: jest.fn(async () => []),
      createWithAuth: jest.fn(async () => ({ id: ID })),
      findOne: jest.fn(async () => ({ id: ID })),
      claim: jest.fn(async () => ({ id: ID })),
      updateWithAuth: jest.fn(async () => ({ id: ID })),
      removeWithAuth: jest.fn(async () => ({ message: 'Lead deleted' })),
    };
    const sales = {
      logCall: jest.fn(async () => ({})),
      logEmail: jest.fn(async () => ({})),
      meetingResult: jest.fn(async () => ({})),
      events: jest.fn(async () => []),
      addComment: jest.fn(async () => ({})),
    };
    const ctrl = new SamadClientsController(clients as any, sales as any);
    return { ctrl, clients, sales };
  }

  it('списки, счётчики, ответственные и настройки', async () => {
    const { ctrl, clients } = make();
    await ctrl.list(req, { page: '2' } as any);
    expect(clients.list).toHaveBeenCalledWith({ page: '2' }, user, null, 'samad');
    await ctrl.board(req, 'all', 'ЖК');
    expect(clients.board).toHaveBeenCalledWith({ owner: 'all', search: 'ЖК' }, user, null, 'samad');
    await ctrl.stats();
    expect(clients.stats).toHaveBeenCalledWith(undefined, 'samad');
    await ctrl.owners();
    expect(clients.samadOwners).toHaveBeenCalled();
    await ctrl.settings();
    expect(clients.samadSettings).toHaveBeenCalled();
    await ctrl.findAll('ЖК', 'new');
    expect(clients.findAll).toHaveBeenCalledWith(expect.objectContaining({ search: 'ЖК', status: 'new', base: 'samad' }));
  });

  it('создание: base = samad, направление сбрасывается', async () => {
    const { ctrl, clients } = make();
    await ctrl.create({ name: 'ЖК «Навруз»', direction: 'smm' } as any, req);
    expect(clients.createWithAuth).toHaveBeenCalledWith(
      { name: 'ЖК «Навруз»', direction: null }, user, { via: 'form', base: 'samad' },
    );
  });

  it('карточка, «Взять себе», правка (без направления), удаление, «Позвонить»', async () => {
    const { ctrl, clients } = make();
    await ctrl.findOne(ID);
    expect(clients.findOne).toHaveBeenCalledWith(ID, undefined, 'samad');
    await ctrl.claim(ID, req);
    expect(clients.claim).toHaveBeenCalledWith(ID, user, 'samad');
    await ctrl.update(ID, { name: 'ЖК 2', direction: 'smm' } as any, req);
    expect(clients.updateWithAuth).toHaveBeenCalledWith(ID, { name: 'ЖК 2' }, user, 'samad');
    await ctrl.remove(ID, req);
    expect(clients.removeWithAuth).toHaveBeenCalledWith(ID, user, 'samad');
    await ctrl.callRequest({ ids: [ID], flag: true }, req);
    expect(clients.setCallRequest).toHaveBeenCalledWith([ID], true, user, 'samad');
  });

  it('звонки, письма, встречи, лента и комментарии — SalesService с base = samad', async () => {
    const { ctrl, sales } = make();
    await ctrl.call(ID, { result: 'reached' } as any, req);
    expect(sales.logCall).toHaveBeenCalledWith(ID, { result: 'reached' }, user, 'samad');
    await ctrl.email(ID, {} as any, req);
    expect(sales.logEmail).toHaveBeenCalledWith(ID, {}, user, 'samad');
    await ctrl.meeting(ID, { held: true } as any, req);
    expect(sales.meetingResult).toHaveBeenCalledWith(ID, { held: true }, user, 'samad');
    await ctrl.events(ID, req);
    expect(sales.events).toHaveBeenCalledWith(ID, user, 'samad');
    await ctrl.comment(ID, { text: 'Перезвонить' } as any, req);
    expect(sales.addComment).toHaveBeenCalledWith(ID, { text: 'Перезвонить' }, user, 'samad');
  });
});
