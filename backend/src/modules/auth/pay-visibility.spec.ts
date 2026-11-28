import {
  loadPayHiddenReason, payHiddenReason, PAY_HIDDEN_IMPERSONATION, PAY_HIDDEN_TEMP_PASSWORD,
} from './pay-visibility';

/** Личные деньги учётки (зарплата, комиссия) — одно правило (28.11.2026). */
describe('payHiddenReason', () => {
  const FOUNDER = { role: 'founder', secondaryRole: null, deniedPermissions: null };
  const ADMIN = { role: 'admin', secondaryRole: null, deniedPermissions: null };

  it('обычный вход со своим паролем — деньги видны', () => {
    expect(payHiddenReason({ id: 'u' })).toBeNull();
    expect(payHiddenReason({ id: 'u', mustChangePassword: false })).toBeNull();
  });

  it('временный пароль не сменён — скрыто', () => {
    expect(payHiddenReason({ id: 'u', mustChangePassword: true })).toBe(PAY_HIDDEN_TEMP_PASSWORD);
  });

  it('«Войти как» основателем — видно, даже если у сотрудника временный пароль', () => {
    expect(payHiddenReason({ id: 'u', impersonatorId: 'f', mustChangePassword: true }, FOUNDER)).toBeNull();
  });

  it('«Войти как» админом без права на зарплаты — скрыто', () => {
    expect(payHiddenReason({ id: 'u', impersonatorId: 'a' }, ADMIN)).toBe(PAY_HIDDEN_IMPERSONATION);
  });

  it('админ с выданным правом на зарплаты — видно; входящий не найден — скрыто', () => {
    const granted = { ...ADMIN, extraPermissions: ['employees.salary.view'] };
    expect(payHiddenReason({ id: 'u', impersonatorId: 'a' }, granted)).toBeNull();
    expect(payHiddenReason({ id: 'u', impersonatorId: 'a' }, null)).toBe(PAY_HIDDEN_IMPERSONATION);
  });

  it('основатель с личным запретом на зарплаты — скрыто', () => {
    const denied = { ...FOUNDER, deniedPermissions: ['employees.salary.view'] };
    expect(payHiddenReason({ id: 'u', impersonatorId: 'f' }, denied)).toBe(PAY_HIDDEN_IMPERSONATION);
  });
});

describe('loadPayHiddenReason', () => {
  it('без «Войти как» в базу не ходит', async () => {
    const manager = { findOne: jest.fn() };
    await expect(loadPayHiddenReason({ id: 'u' }, manager as any)).resolves.toBeNull();
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it('права входящего берутся из базы', async () => {
    const manager = { findOne: jest.fn(async () => ({ id: 'a', role: 'admin', secondaryRole: null, deniedPermissions: null })) };
    await expect(loadPayHiddenReason({ id: 'u', impersonatorId: 'a' }, manager as any)).resolves.toBe(PAY_HIDDEN_IMPERSONATION);
    expect(manager.findOne).toHaveBeenCalledWith(expect.anything(), { where: { id: 'a' } });
  });
});
