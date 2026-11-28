import { EntityManager } from 'typeorm';
import { hasGrant } from './permissions';
import { User } from '../users/user.entity';

/**
 * Личные деньги учётки — «Моя зарплата» и комиссия менеджера продаж
 * (28.11.2026). Одно правило на все ответы, где они есть:
 *
 *  - «Войти как»: деньги видит только тот, у кого есть право на зарплаты
 *    сотрудников (права входящего — из базы);
 *  - пароль выдан администратором и ещё не сменён: деньги откроются после
 *    смены пароля. Сам человек этого не замечает — CRM всё равно сначала
 *    просит сменить временный пароль.
 */
type GrantUser = Parameters<typeof hasGrant>[0];

export type PayViewer = {
  id: string;
  impersonatorId?: string | null;
  mustChangePassword?: boolean | null;
};

export const PAY_HIDDEN_IMPERSONATION = 'Зарплата сотрудника недоступна при входе от его имени';
export const PAY_HIDDEN_TEMP_PASSWORD = 'Зарплата откроется после смены временного пароля';

/** Почему деньги скрыть — или null, если можно показать.
 *  actor — учётка входящего («Войти как»), для обычного входа не нужна. */
export function payHiddenReason(viewer: PayViewer, actor?: GrantUser | null): string | null {
  if (viewer.impersonatorId) {
    return hasGrant(actor ?? null, 'employees.salary.view') ? null : PAY_HIDDEN_IMPERSONATION;
  }
  if (viewer.mustChangePassword) return PAY_HIDDEN_TEMP_PASSWORD;
  return null;
}

/** То же с загрузкой входящего из базы. */
export async function loadPayHiddenReason(viewer: PayViewer, manager: EntityManager): Promise<string | null> {
  const actor = viewer.impersonatorId
    ? await manager.findOne(User, { where: { id: viewer.impersonatorId } })
    : null;
  return payHiddenReason(viewer, actor as GrantUser | null);
}
