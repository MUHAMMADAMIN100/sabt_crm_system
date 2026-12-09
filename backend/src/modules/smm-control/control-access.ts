import type { Project } from '../projects/project.entity';
import { isAssignedSalesManager } from '../projects/project-access';

/** Кто что делает в «СММ → Контроль». Общее для отметок месяца и рекламы. */
export type ControlActor = { id: string; role?: string | null; secondaryRole?: string | null };

/** Руководство SMM: отметки, реклама и галочки публикаций — в любом проекте. */
export const CONTROL_TOP_ROLES = ['admin', 'founder', 'smm_director'];
/** Менеджер по продажам SMM (основной или второй ролью) — только свои проекты. */
export const CONTROL_SALES_ROLE = 'sales_manager_smm';

export const rolesOf = (a: ControlActor) => [a.role, a.secondaryRole].filter(Boolean) as string[];

type MarkProject = Pick<Project, 'salesManagerId' | 'smmData' | 'managerId'> & { members?: Array<{ id: string }> };

/**
 * Может ли человек ставить отметки «Контроля» и вести рекламу проекта
 * (15.11.2026, SALES_SPEC §6): руководство SMM — по любому проекту;
 * менеджер по продажам SMM — по своему (ответственный в карточке);
 * SMM-специалист — по своему (менеджер, участник или назначен специалистом).
 */
export function canMarkControl(actor: ControlActor, p: MarkProject): boolean {
  const roles = rolesOf(actor);
  if (roles.some(r => CONTROL_TOP_ROLES.includes(r))) return true;
  if (roles.includes(CONTROL_SALES_ROLE) && isAssignedSalesManager(actor, p)) return true;
  if (roles.includes('smm_specialist')) {
    const spec: string[] = ((p.smmData as any)?.smmSpecialistIds || []);
    return p.managerId === actor.id
      || (p.members || []).some(x => x?.id === actor.id)
      || spec.includes(actor.id);
  }
  return false;
}
