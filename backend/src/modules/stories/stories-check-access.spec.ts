import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from '../auth/guards/roles.guard';
import { StoriesController } from './stories.controller';
import { storiesStatus } from '../voice-assistant/tools/smm.tools';

// 28.11.2026: сводка «Проверка сторис» — только SMM-стороне.
describe('Проверка сторис — кому отдаётся сводка', () => {
  const guard = new RolesGuard(new Reflector());
  const ctxFor = (handler: any, user: any): ExecutionContext => ({
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user, url: '/stories/check' }) }),
  }) as any;
  const proto = StoriesController.prototype as any;

  it.each(['stories_checker', 'admin', 'founder', 'smm_director', 'smm_specialist', 'producer', 'sales_manager_smm'])(
    '%s получает сводку и день', (role) => {
      expect(guard.canActivate(ctxFor(proto.check, { role }))).toBe(true);
      expect(guard.canActivate(ctxFor(proto.checkDay, { role }))).toBe(true);
    });

  it.each(['developer', 'dev_director', 'pm_dev', 'employee', 'targetologist', 'videographer', 'sales_manager_dev'])(
    '%s получает отказ', (role) => {
      expect(guard.canActivate(ctxFor(proto.check, { role }))).toBe(false);
      expect(guard.canActivate(ctxFor(proto.checkDay, { role }))).toBe(false);
    });

  it('вторая роль из SMM-стороны открывает сводку', () => {
    expect(guard.canActivate(ctxFor(proto.checkDay, { role: 'videographer', secondaryRole: 'smm_specialist' }))).toBe(true);
  });

  it('свои отметки (GET /stories/my) роль не ограничивает', () => {
    expect(guard.canActivate(ctxFor(proto.getMy, { role: 'employee' }))).toBe(true);
  });

  it('ИИ-помощник показывает инструмент сводки тем же ролям', () => {
    const u = (role: string) => ({ id: 'u', role, secondaryRole: null, extraPermissions: [], deniedPermissions: [] });
    expect(storiesStatus.available!(u('smm_specialist') as any)).toBe(true);
    expect(storiesStatus.available!(u('stories_checker') as any)).toBe(true);
    expect(storiesStatus.available!(u('developer') as any)).toBe(false);
    expect(storiesStatus.available!(u('employee') as any)).toBe(false);
  });
});
