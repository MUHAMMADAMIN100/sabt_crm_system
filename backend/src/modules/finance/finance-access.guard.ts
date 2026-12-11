import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { hasGrant } from '../auth/permissions';
import { CeoUser, isCeo } from '../ceo/ceo-access';

/**
 * Доступ к финансовому модулю: право `finance.manage` (нативно у FOUNDER /
 * либо персональным грантом extraPermissions).
 *
 * Нужен отдельным guard'ом, потому что RolesGuard/PermissionsGuard читают
 * метаданные только с обработчика (getHandler) — классовые @Roles/@RequirePerm
 * на контроллере ими не видны, и без этого guard'а финансы были бы доступны
 * любому залогиненному пользователю.
 */
@Injectable()
export class FinanceAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest().user;
    if (hasGrant(user, 'finance.manage')) return true;
    throw new ForbiddenException('Недостаточно прав для этого действия');
  }
}

export const FINANCE_OWNER_ONLY = 'Сбросить, восстановить или выгрузить все финансы может только основатель';
export const FINANCE_OWNER_NO_IMPERSONATION =
  'Сбросить, восстановить или выгрузить все финансы можно только под своей учёткой, не через «Войти как»';

/**
 * Опасные действия с финансами целиком (11.12.2026): сброс, импорт файла,
 * восстановление снимка, выгрузка всех данных. Раньше их закрывал только
 * FinanceAccessGuard — то есть право finance.manage, которое можно выдать
 * любому сотруднику грантом. Теперь — только основатель по ОСНОВНОЙ роли,
 * с живой учёткой и не через «Войти как» (то же правило, что isCeo).
 * Ставится на метод поверх классовых guard'ов контроллера.
 */
@Injectable()
export class FinanceOwnerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest()?.user as CeoUser | undefined;
    if (user?.impersonatorId) throw new ForbiddenException(FINANCE_OWNER_NO_IMPERSONATION);
    if (!isCeo(user)) throw new ForbiddenException(FINANCE_OWNER_ONLY);
    return true;
  }
}
