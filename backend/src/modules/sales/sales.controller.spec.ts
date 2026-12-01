import { ForbiddenException } from '@nestjs/common';
import { SalesController } from './sales.controller';
import { isSalesOwner } from './sales-access';

/** «Продажи» — только основателю (21.11.2026): аналитику продаж админ не
 *  получает и по прямому запросу. Право clients.kpi.all у админа остаётся —
 *  на нём KPI менеджеров в «Базе клиентов», — поэтому проверка своя. */

const FOUNDER = { id: 'f', role: 'founder', secondaryRole: null };
const ADMIN = { id: 'a', role: 'admin', secondaryRole: null };

function make(actor: any = null) {
  const analytics = {
    analytics: jest.fn(async () => ({ ok: true })),
    getSettings: jest.fn(async () => ({ norms: { calls: 1 }, commission: { m: 5 }, managers: [] })),
  };
  const ds = { manager: { findOne: jest.fn(async () => actor) } };
  const ctrl = new SalesController({} as any, analytics as any, ds as any);
  return { ctrl, analytics, ds };
}

describe('GET /sales/analytics — только основатель', () => {
  it('основатель получает аналитику с теми же параметрами', async () => {
    const { ctrl, analytics } = make();
    await expect(ctrl.analytics('2026-11-01', '2026-11-30', 'smm', { user: FOUNDER })).resolves.toEqual({ ok: true });
    expect(analytics.analytics).toHaveBeenCalledWith('2026-11-01', '2026-11-30', 'smm');
  });

  it('админу и руководителю направления — 403, сервис не вызывается', async () => {
    const { ctrl, analytics } = make();
    await expect(ctrl.analytics(undefined, undefined, undefined, { user: ADMIN })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(ctrl.analytics(undefined, undefined, undefined, { user: { id: 'd', role: 'smm_director' } }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(analytics.analytics).not.toHaveBeenCalled();
  });
});

/** Свой процент комиссии — по правилу «Моей зарплаты» (28.11.2026). */
describe('GET /sales/settings — свой процент комиссии', () => {
  const MANAGER = { id: 'm', role: 'sales_manager_smm', secondaryRole: null };

  it('менеджер видит свой процент', async () => {
    const { ctrl } = make();
    await expect(ctrl.settings({ user: MANAGER })).resolves.toMatchObject({ commission: { m: 5 } });
  });

  it('«Войти как» админом без права на зарплаты — процента нет, нормы остаются', async () => {
    const { ctrl } = make({ id: 'a', role: 'admin', secondaryRole: null, deniedPermissions: null });
    const res: any = await ctrl.settings({ user: { ...MANAGER, impersonatorId: 'a' } });
    expect(res.commission).toEqual({});
    expect(res.norms).toEqual({ calls: 1 });
  });

  it('«Войти как» основателем — процент виден', async () => {
    const { ctrl } = make({ id: 'f', role: 'founder', secondaryRole: null, deniedPermissions: null });
    await expect(ctrl.settings({ user: { ...MANAGER, impersonatorId: 'f' } })).resolves.toMatchObject({ commission: { m: 5 } });
  });

  it('временный пароль от администратора не сменён — процента нет', async () => {
    const { ctrl } = make();
    const res: any = await ctrl.settings({ user: { ...MANAGER, mustChangePassword: true } });
    expect(res.commission).toEqual({});
  });
});

describe('isSalesOwner', () => {
  it('основатель — да; админ, помощник админа, руководители, МП — нет', () => {
    expect(isSalesOwner(FOUNDER)).toBe(true);
    expect(isSalesOwner(ADMIN)).toBe(false);
    expect(isSalesOwner({ id: 'd', role: 'smm_director' })).toBe(false);
    expect(isSalesOwner({ id: 'm', role: 'sales_manager_smm' })).toBe(false);
    expect(isSalesOwner(null)).toBe(false);
  });
});
