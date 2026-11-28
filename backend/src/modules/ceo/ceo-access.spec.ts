import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NO_IMPERSONATION } from '../auth/impersonation';
import { ImpersonationInterceptor } from '../auth/impersonation.interceptor';
import { checkReadOnlySql, voiceRoDdl } from '../voice-assistant/tools/db.tools';
import { CEO_NO_IMPERSONATION, CeoGuard, isCeo } from './ceo-access';
import { CeoController } from './ceo.controller';

/** «Кабинет CEO» — только основатель и не через «Войти как» (ТЗ §2). */

const FOUNDER = { id: 'f', role: 'founder', isActive: true, isBlocked: false };
const ADMIN = { id: 'a', role: 'admin', isActive: true, isBlocked: false };

function ctxFor(user: any, handler: (...a: any[]) => any = CeoController.prototype.week): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ user }), getResponse: () => ({}), getNext: () => undefined }),
    getHandler: () => handler,
    getClass: () => CeoController,
  } as unknown as ExecutionContext;
}

describe('isCeo', () => {
  it('основатель с живой учёткой — да', () => {
    expect(isCeo(FOUNDER)).toBe(true);
  });

  it('админ, помощник админа, руководители — нет', () => {
    expect(isCeo(ADMIN)).toBe(false);
    expect(isCeo({ id: 'd', role: 'smm_director' })).toBe(false);
    expect(isCeo(null)).toBe(false);
    expect(isCeo({ role: 'founder' })).toBe(false);
  });

  it('вторая роль «основатель» не считается — только основная', () => {
    expect(isCeo({ id: 'x', role: 'admin', secondaryRole: 'founder' } as any)).toBe(false);
  });

  it('отключённая или заблокированная учётка — нет', () => {
    expect(isCeo({ ...FOUNDER, isActive: false })).toBe(false);
    expect(isCeo({ ...FOUNDER, isBlocked: true })).toBe(false);
  });
});

describe('CeoGuard — любой запрос /ceo/*', () => {
  const guard = new CeoGuard();

  it('основатель проходит', () => {
    expect(guard.canActivate(ctxFor(FOUNDER))).toBe(true);
  });

  it('админу — 403', () => {
    expect(() => guard.canActivate(ctxFor(ADMIN))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctxFor({ id: 's', role: 'smm_director' }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctxFor(undefined))).toThrow(ForbiddenException);
  });

  it('админ через «Войти как» под основателем — 403', () => {
    const impersonated = { ...FOUNDER, impersonatorId: 'a' };
    expect(() => guard.canActivate(ctxFor(impersonated))).toThrow(ForbiddenException);
  });

  it('контроллер закрыт JwtAuthGuard и CeoGuard целиком', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, CeoController);
    expect(guards).toEqual([JwtAuthGuard, CeoGuard]);
  });
});

describe('@NoImpersonation на контроллере', () => {
  const interceptor = new ImpersonationInterceptor(new Reflector());
  const next = { handle: jest.fn(() => of('ok')) };

  beforeEach(() => next.handle.mockClear());

  it('метка стоит на классе — действует на все маршруты', () => {
    expect(Reflect.getMetadata(NO_IMPERSONATION, CeoController)).toBe(CEO_NO_IMPERSONATION);
  });

  it('вход «от имени» основателя отклоняется до обработчика', () => {
    const impersonated = { ...FOUNDER, impersonatorId: 'a' };
    for (const handler of [CeoController.prototype.week, CeoController.prototype.saveSettings, CeoController.prototype.submit]) {
      expect(() => interceptor.intercept(ctxFor(impersonated, handler), next)).toThrow(ForbiddenException);
    }
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('сам основатель проходит', () => {
    interceptor.intercept(ctxFor(FOUNDER), next);
    expect(next.handle).toHaveBeenCalledTimes(1);
  });
});

describe('таблицы ceo_* закрыты для запросов к базе через бота', () => {
  it('запрос к ceo_* отклоняется', () => {
    for (const sql of [
      'select energy, "sleepHours" from ceo_weeks',
      'select * from ceo_survey_responses',
      'select * from ceo_survey_participants p join users u on u.id = p."userId"',
    ]) {
      expect(() => checkReadOnlySql(sql)).toThrow();
    }
  });

  it('представлений для ceo_* не создаётся', () => {
    const ddl = voiceRoDdl([
      { table_name: 'users', column_name: 'id' },
      { table_name: 'ceo_weeks', column_name: 'energy' },
      { table_name: 'ceo_survey_responses', column_name: 'answers' },
    ]).join('\n');
    expect(ddl).toContain('voice_ro."users"');
    expect(ddl).not.toMatch(/ceo_/);
  });
});
