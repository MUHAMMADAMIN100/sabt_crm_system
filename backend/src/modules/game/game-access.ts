import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { isCeo } from '../ceo/ceo-access';
import type { CeoUser } from '../ceo/ceo-access';

/**
 * Кто что видит в «Игре» (04.12.2026, docs/GAME_SPEC.md §6–§7).
 *
 *  - canSeeGame — все активные и не заблокированные: «Главный город», «Мой
 *    город», «Правила», сундук.
 *  - canManageGame — только основатель (isCeo: основная роль founder, живая
 *    учётка) и не через «Войти как»: города команды, карта бизнесов, свой город
 *    основателя и все изменения, кроме сундука. Суммы золота, чужие зарплата,
 *    энергия и статус CRM — тоже только ему.
 */
export type GameUser = CeoUser;

export const GAME_FORBIDDEN = 'Этот раздел игры доступен только основателю';
export const GAME_NO_IMPERSONATION = 'В игре под «Войти как» можно только смотреть';

export function canSeeGame(u?: GameUser | null): boolean {
  return !!u?.id && u.isActive !== false && !u.isBlocked;
}

export function canManageGame(u?: GameUser | null): boolean {
  return isCeo(u) && !u?.impersonatorId;
}

/** Охрана методов основателя: не основатель или «Войти как» — 403. */
@Injectable()
export class GameFounderGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest()?.user as GameUser | undefined;
    if (!canManageGame(user)) throw new ForbiddenException(GAME_FORBIDDEN);
    return true;
  }
}

/** Охрана общих методов: только активные учётки. */
@Injectable()
export class GameMemberGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest()?.user as GameUser | undefined;
    if (!canSeeGame(user)) throw new ForbiddenException('Игра доступна активным сотрудникам');
    return true;
  }
}
