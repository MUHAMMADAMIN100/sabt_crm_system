import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NO_IMPERSONATION } from '../auth/impersonation';
import { ImpersonationInterceptor } from '../auth/impersonation.interceptor';
import { CeoGuard } from '../ceo/ceo-access';
import { SCHEMES_NO_IMPERSONATION, SchemesController } from './schemes.controller';

// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3): только основатель,
// не через «Войти как»; контроллер только передаёт запрос сервису.

const FOUNDER = { id: 'f', role: 'founder', isActive: true, isBlocked: false };

function ctxFor(user: any, handler: (...a: any[]) => any = SchemesController.prototype.data): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ user }), getResponse: () => ({}), getNext: () => undefined }),
    getHandler: () => handler,
    getClass: () => SchemesController,
  } as unknown as ExecutionContext;
}

describe('SchemesController — доступ', () => {
  const guard = new CeoGuard();

  it('контроллер закрыт JwtAuthGuard и CeoGuard целиком', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SchemesController)).toEqual([JwtAuthGuard, CeoGuard]);
  });

  it('основатель проходит, остальные — 403', () => {
    expect(guard.canActivate(ctxFor(FOUNDER))).toBe(true);
    expect(() => guard.canActivate(ctxFor({ id: 'a', role: 'admin', isActive: true }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctxFor({ id: 's', role: 'smm_director', secondaryRole: 'founder' }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctxFor({ ...FOUNDER, isBlocked: true }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctxFor(undefined))).toThrow(ForbiddenException);
  });

  it('«Войти как» под основателем — 403 и в guard, и в перехватчике', () => {
    const impersonated = { ...FOUNDER, impersonatorId: 'a' };
    expect(() => guard.canActivate(ctxFor(impersonated))).toThrow(ForbiddenException);
    expect(Reflect.getMetadata(NO_IMPERSONATION, SchemesController)).toBe(SCHEMES_NO_IMPERSONATION);
    const interceptor = new ImpersonationInterceptor(new Reflector());
    const next = { handle: jest.fn(() => of('ok')) };
    for (const handler of [SchemesController.prototype.saveBoard, SchemesController.prototype.createTask, SchemesController.prototype.data]) {
      expect(() => interceptor.intercept(ctxFor(impersonated, handler), next)).toThrow(ForbiddenException);
    }
    expect(next.handle).not.toHaveBeenCalled();
  });
});

describe('SchemesController — маршруты', () => {
  const service = {
    board: jest.fn().mockResolvedValue({ board: null, updatedAt: null }),
    saveBoard: jest.fn().mockResolvedValue({ updatedAt: '2026-12-18T10:00:00.000Z' }),
    data: jest.fn().mockResolvedValue({ ym: '2026-12' }),
    listTasks: jest.fn().mockResolvedValue([]),
    createTask: jest.fn().mockResolvedValue({ id: 't1' }),
  };
  const ctrl = new SchemesController(service as any);
  const req = { user: FOUNDER };

  it('доска: чтение и запись от имени вошедшего', async () => {
    await expect(ctrl.board()).resolves.toEqual({ board: null, updatedAt: null });
    const board = { v: 2, nodes: [], links: [], groups: {} };
    await ctrl.saveBoard({ board }, req);
    expect(service.saveBoard).toHaveBeenCalledWith(FOUNDER, board);
  });

  it('цифры месяца и задачи', async () => {
    await ctrl.data('2026-11');
    expect(service.data).toHaveBeenCalledWith('2026-11');
    await ctrl.tasks();
    expect(service.listTasks).toHaveBeenCalled();
    const dto = { scheme: 'smm', key: 'money:late', title: 'Позвонить', assigneeId: '00000000-0000-4000-8000-000000000001', dueDate: '2026-12-20' };
    await ctrl.createTask(dto, req);
    expect(service.createTask).toHaveBeenCalledWith(FOUNDER, dto);
  });
});
