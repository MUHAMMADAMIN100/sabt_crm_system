import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import {
  FINANCE_OWNER_NO_IMPERSONATION, FINANCE_OWNER_ONLY, FinanceAccessGuard, FinanceOwnerGuard,
} from './finance-access.guard';
import { FinanceController } from './finance.controller';

/** Сброс, импорт, восстановление и полная выгрузка финансов — только
 *  основатель, не через «Войти как» (11.12.2026). */

const FOUNDER = { id: 'f', role: 'founder', isActive: true, isBlocked: false };
// Финансист: право finance.manage выдано грантом — финансы открыты, опасное нет.
const FINANCIER = { id: 'fin', role: 'employee', isActive: true, isBlocked: false, extraPermissions: ['finance.manage'] };

function ctxFor(user: any): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ user }), getResponse: () => ({}), getNext: () => undefined }),
    getHandler: () => FinanceController.prototype.resetAll,
    getClass: () => FinanceController,
  } as unknown as ExecutionContext;
}

function message(fn: () => unknown): string {
  try { fn(); } catch (e: any) { return e instanceof ForbiddenException ? String(e.message) : `не 403: ${e}`; }
  return 'пропустил';
}

describe('FinanceOwnerGuard — опасные действия с финансами', () => {
  const guard = new FinanceOwnerGuard();

  it('финансист с finance.manage в финансы входит, но сбросить/восстановить не может — 403', () => {
    expect(new FinanceAccessGuard().canActivate(ctxFor(FINANCIER))).toBe(true);
    expect(message(() => guard.canActivate(ctxFor(FINANCIER)))).toBe(FINANCE_OWNER_ONLY);
  });

  it('основатель проходит', () => {
    expect(guard.canActivate(ctxFor(FOUNDER))).toBe(true);
  });

  it('«Войти как» — 403 со своим текстом, даже если вход под основателем', () => {
    expect(message(() => guard.canActivate(ctxFor({ ...FOUNDER, impersonatorId: 'a' }))))
      .toBe(FINANCE_OWNER_NO_IMPERSONATION);
    expect(message(() => guard.canActivate(ctxFor({ ...FINANCIER, impersonatorId: 'f' }))))
      .toBe(FINANCE_OWNER_NO_IMPERSONATION);
  });

  it('админ, вторая роль «основатель», отключённый или заблокированный основатель — 403', () => {
    expect(message(() => guard.canActivate(ctxFor({ id: 'a', role: 'admin' })))).toBe(FINANCE_OWNER_ONLY);
    expect(message(() => guard.canActivate(ctxFor({ id: 'x', role: 'admin', secondaryRole: 'founder' })))).toBe(FINANCE_OWNER_ONLY);
    expect(message(() => guard.canActivate(ctxFor({ ...FOUNDER, isActive: false })))).toBe(FINANCE_OWNER_ONLY);
    expect(message(() => guard.canActivate(ctxFor({ ...FOUNDER, isBlocked: true })))).toBe(FINANCE_OWNER_ONLY);
    expect(message(() => guard.canActivate(ctxFor(undefined)))).toBe(FINANCE_OWNER_ONLY);
  });
});

describe('FinanceController — на каких маршрутах стоит guard основателя', () => {
  const guardsOf = (handler: (...a: any[]) => any) => Reflect.getMetadata(GUARDS_METADATA, handler) ?? [];

  it('сброс, импорт, восстановление, выгрузка и скачивание снимка — только основатель', () => {
    const P = FinanceController.prototype;
    for (const handler of [P.resetAll, P.importAll, P.restoreBackup, P.exportAll, P.getBackup]) {
      expect(guardsOf(handler)).toContain(FinanceOwnerGuard);
    }
  });

  it('список снимков и «Создать снимок» — как остальные финансы', () => {
    const P = FinanceController.prototype;
    expect(guardsOf(P.listBackups)).not.toContain(FinanceOwnerGuard);
    expect(guardsOf(P.createBackup)).not.toContain(FinanceOwnerGuard);
  });

  it('классовые guard\'ы финансов на месте', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, FinanceController)).toContain(FinanceAccessGuard);
  });
});
