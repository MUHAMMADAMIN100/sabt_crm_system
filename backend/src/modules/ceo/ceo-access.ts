import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/**
 * Кто видит «Кабинет CEO» (28.11.2026, docs/CEO_SPEC.md §2). Правило жёсткое,
 * как у «Продаж»: отдельного гранта в «Доступах сотрудников» нет. Только
 * основатель по ОСНОВНОЙ роли и с живой учёткой; каждый — только свои данные
 * (сервис везде фильтрует по req.user.id).
 *
 * В отличие от isSalesOwner вторая роль founder не считается: кабинет личный,
 * и сотрудник со второй ролью основателем компании не становится.
 */
export interface CeoUser {
  id?: string | null;
  role?: string | null;
  isActive?: boolean | null;
  isBlocked?: boolean | null;
  /** Есть — запрос сделан через «Войти как». */
  impersonatorId?: string | null;
}

export const CEO_FORBIDDEN = 'Кабинет CEO доступен только основателю';
export const CEO_NO_IMPERSONATION = 'Кабинет CEO личный — под чужой учёткой он не открывается';

export function isCeo(u?: CeoUser | null): boolean {
  return !!u?.id && u.role === 'founder' && u.isActive !== false && !u.isBlocked;
}

/**
 * Охрана контроллера: не основатель — 403. Вход «от имени» отсекает и
 * @NoImpersonation на контроллере (перехватчик), но guard срабатывает раньше
 * перехватчика — проверяем и здесь, чтобы ни одна строка сервиса не
 * выполнилась под чужой учёткой.
 */
@Injectable()
export class CeoGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest()?.user as CeoUser | undefined;
    if (user?.impersonatorId) throw new ForbiddenException(CEO_NO_IMPERSONATION);
    if (!isCeo(user)) throw new ForbiddenException(CEO_FORBIDDEN);
    return true;
  }
}
