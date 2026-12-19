/**
 * База Samad (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §1): кто работает с
 * клиентами-застройщиками проекта Samad и кого можно поставить ответственным.
 *
 *  · Доступ — одно право samad.clients (нативно у основателя, остальным
 *    основатель включает сам). Его проверяет PermissionsGuard на каждом
 *    методе /api/samad-clients; внутри базы все с правом видят и правят всех
 *    клиентов Samad — правил «только свои» и «своё направление» нет.
 *  · Ответственный — основатель или сотрудник с правом samad.clients,
 *    активный и не заблокированный. Правила менеджеров продаж WeBrand
 *    (lead-access.ts) к базе Samad не применяются и здесь не меняются.
 */
import { hasGrant } from '../auth/permissions';

/** Право на базу Samad. */
export const SAMAD_PERM = 'samad.clients';

export interface SamadCandidate {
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
export const isSamadFounder = (u?: { role?: string | null; secondaryRole?: string | null } | null): boolean =>
  !!u && (u.role === 'founder' || u.secondaryRole === 'founder');

/** Есть ли у человека доступ к базе Samad (право с учётом запрета). */
export function canUseSamad(u?: SamadCandidate | null): boolean {
  if (!u) return false;
  return hasGrant({ ...u, deniedPermissions: u.deniedPermissions ?? null }, SAMAD_PERM);
}

/** Можно ли сделать candidate ответственным за клиента Samad.
 *  null — можно; строка — почему нельзя (это 400: запрос понятен, неверен
 *  выбранный человек). */
export function samadOwnerCandidateError(candidate: SamadCandidate | null | undefined): string | null {
  if (!candidate) return 'Сотрудник не найден';
  if (candidate.isActive === false || candidate.isBlocked) return 'Сотрудник неактивен или заблокирован';
  if (isSamadFounder(candidate) || canUseSamad(candidate)) return null;
  return 'Ответственным в базе Samad может быть основатель или сотрудник с доступом к базе Samad';
}
