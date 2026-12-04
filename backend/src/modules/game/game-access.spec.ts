// Доступ к «Игре» (04.12.2026, docs/GAME_SPEC.md §6–§7).
import { canManageGame, canSeeGame } from './game-access';

describe('canSeeGame', () => {
  it('видят все активные сотрудники', () => {
    expect(canSeeGame({ id: 'u1', role: 'smm_specialist', isActive: true })).toBe(true);
    expect(canSeeGame({ id: 'f1', role: 'founder', isActive: true })).toBe(true);
  });

  it('отключённые, заблокированные и пустые — нет', () => {
    expect(canSeeGame({ id: 'u1', role: 'developer', isActive: false })).toBe(false);
    expect(canSeeGame({ id: 'u1', role: 'developer', isBlocked: true })).toBe(false);
    expect(canSeeGame(null)).toBe(false);
    expect(canSeeGame({ role: 'founder' })).toBe(false);
  });

  it('под «Войти как» смотреть можно', () => {
    expect(canSeeGame({ id: 'u1', role: 'developer', impersonatorId: 'f1' })).toBe(true);
  });
});

describe('canManageGame', () => {
  it('только основатель по основной роли', () => {
    expect(canManageGame({ id: 'f1', role: 'founder', isActive: true })).toBe(true);
    expect(canManageGame({ id: 'a1', role: 'admin', isActive: true })).toBe(false);
    expect(canManageGame({ id: 'u1', role: 'smm_director', isActive: true })).toBe(false);
  });

  it('не через «Войти как» и не заблокированный', () => {
    expect(canManageGame({ id: 'f1', role: 'founder', impersonatorId: 'x' })).toBe(false);
    expect(canManageGame({ id: 'f1', role: 'founder', isBlocked: true })).toBe(false);
    expect(canManageGame({ id: 'f1', role: 'founder', isActive: false })).toBe(false);
  });
});
