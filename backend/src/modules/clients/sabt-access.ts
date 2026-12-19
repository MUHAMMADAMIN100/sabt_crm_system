/**
 * База Sabt (19.12.2026, docs/SABT_CLIENTS_SPEC.md §1): кто работает с
 * клиентами-застройщиками проекта Sabt и кого можно поставить ответственным.
 *
 *  · Доступ — одно право sabt.clients (нативно у основателя, остальным
 *    основатель включает сам). Его проверяет PermissionsGuard на каждом
 *    методе /api/sabt-clients; внутри базы все с правом видят и правят всех
 *    клиентов Sabt — правил «только свои» и «своё направление» нет.
 *  · Ответственный — основатель или сотрудник с правом sabt.clients,
 *    активный и не заблокированный. Правила менеджеров продаж WeBrand
 *    (lead-access.ts) к базе Sabt не применяются и здесь не меняются.
 */
import { hasGrant } from '../auth/permissions';

/** Право на базу Sabt. */
export const SABT_PERM = 'sabt.clients';

export interface SabtCandidate {
  id: string;
  name?: string | null;
  role?: string | null;
  secondaryRole?: string | null;
  isActive?: boolean | null;
  isBlocked?: boolean | null;
  extraPermissions?: string[] | null;
  deniedPermissions?: string[] | null;
}

/** Основатель — основной или второй ролью. */
export const isSabtFounder = (u?: { role?: string | null; secondaryRole?: string | null } | null): boolean =>
  !!u && (u.role === 'founder' || u.secondaryRole === 'founder');

/** Есть ли у человека доступ к базе Sabt (право с учётом запрета). */
export function canUseSabt(u?: SabtCandidate | null): boolean {
  if (!u) return false;
  return hasGrant({ ...u, deniedPermissions: u.deniedPermissions ?? null }, SABT_PERM);
}

/** Можно ли сделать candidate ответственным за клиента Sabt.
 *  null — можно; строка — почему нельзя (это 400: запрос понятен, неверен
 *  выбранный человек). */
export function sabtOwnerCandidateError(candidate: SabtCandidate | null | undefined): string | null {
  if (!candidate) return 'Сотрудник не найден';
  if (candidate.isActive === false || candidate.isBlocked) return 'Сотрудник неактивен или заблокирован';
  if (isSabtFounder(candidate) || canUseSabt(candidate)) return null;
  return 'Ответственным в базе Sabt может быть основатель или сотрудник с доступом к базе Sabt';
}
