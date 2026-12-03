import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/**
 * Журнал ошибок и все отзывы видит только основатель (03.12.2026): по
 * ОСНОВНОЙ роли, с живой учёткой и не через «Войти как» — как «Кабинет CEO».
 */
export interface CrmOwnerUser { id?: string | null; role?: string | null; isActive?: boolean | null; isBlocked?: boolean | null; impersonatorId?: string | null }

export const CRM_OWNER_FORBIDDEN = 'Журнал ошибок и отзывы видит только основатель';

export function isCrmOwner(u?: CrmOwnerUser | null): boolean {
  return !!u?.id && u.role === 'founder' && u.isActive !== false && !u.isBlocked && !u.impersonatorId;
}

@Injectable()
export class CrmOwnerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest()?.user as CrmOwnerUser | undefined;
    if (!isCrmOwner(user)) throw new ForbiddenException(CRM_OWNER_FORBIDDEN);
    return true;
  }
}
