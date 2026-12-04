// «Игра» (04.12.2026, владелец: «у Игры своё подменю — всё, что относится только к игре»).
// Один список разделов игры — для подменю бокового меню, шторки «Ещё» на телефоне
// и вкладок на страницах игры (на телефоне). Лёгкий модуль: иконки, права и один флажок.
//
// v3 (05.12.2026, п.5): «Бизнесы» и для команды бизнеса с мэром — пункт виден сотруднику, если он
// есть в команде хоть одного бизнеса (useGameBiz: /game/me → projects, тот же кэш, что у «Моего
// города»; спрашиваем, только пока человек в разделе «Игра»).
import { useQuery } from '@tanstack/react-query'
import { BookOpen, CalendarCheck, Castle, Home, Map as MapIcon, Sun, Users } from 'lucide-react'
import { canAccessRoute, canSeeCeo } from '@/lib/permissions'
import { gameApi, gameKeys } from '@/services/game.api'
import type { User } from '@/store/auth.store'

export interface GameNavLink {
  to: string
  label: string
  /** Короткая подпись для нижней вкладки телефона (полная не влезает в 1/5 ширины). */
  short?: string
  icon: typeof Castle
  /** Кому пункт: только основателю, только сотрудникам (не основателю), сотрудникам из команды
   *  какого-нибудь бизнеса (member) или всем. */
  who?: 'founder' | 'staff' | 'member'
  /** Вкладка на телефоне (на компьютере всё — в подменю бокового меню). */
  tab?: boolean
  /** Подсвечивать и на вложенных страницах: город бизнеса /game/town/:id — это «Бизнесы». */
  activePrefix?: string
}

/** Пункт игры активен: точный путь или его вложенные страницы (activePrefix). */
export function gameLinkActive(l: Pick<GameNavLink, 'to' | 'activePrefix'>, pathname: string): boolean {
  return pathname === l.to || (!!l.activePrefix && (pathname === l.activePrefix || pathname.startsWith(l.activePrefix + '/')))
}

/** Основателю: Бизнесы · Команда · Главный город · Мой день · Итоги недели · Правила;
 *  сотруднику: Мой город · (Бизнесы — если он в команде бизнеса) · Главный город · Правила. */
export const GAME_SUBNAV: GameNavLink[] = [
  { to: '/game/world', label: 'Бизнесы', icon: MapIcon, who: 'founder', tab: true, activePrefix: '/game/town' },
  { to: '/game/team', label: 'Команда', icon: Users, who: 'founder', tab: true },
  { to: '/game/me', label: 'Мой город', icon: Home, who: 'staff', tab: true },
  { to: '/game/town', label: 'Бизнесы', icon: MapIcon, who: 'member', tab: true, activePrefix: '/game/town' },
  { to: '/game/city', label: 'Главный город', short: 'Город', icon: Castle, tab: true },
  { to: '/game/ceo', label: 'Мой день', icon: Sun, who: 'founder' },
  { to: '/game/week', label: 'Итоги недели', icon: CalendarCheck, who: 'founder' },
  { to: '/game/rules', label: 'Правила', icon: BookOpen },
]

/** Поля пользователя, которые смотрят canSeeCeo и гард маршрутов. */
export type GameNavUser = Pick<User, 'role'> & Partial<Pick<User, 'secondaryRole' | 'isActive' | 'isBlocked' | 'impersonator'>>

/** Виден ли пункт: экраны основателя — по canSeeCeo (как сами страницы: «Войти как» их
 *  не открывает), «Мой город» — остальным, «Бизнесы» сотрудника — если он в команде бизнеса
 *  (ctx.biz, см. useGameBiz); плюс общий гард маршрута canAccessRoute. */
export function gameLinkVisible(l: GameNavLink, user: GameNavUser | null | undefined, ctx?: { biz?: boolean }): boolean {
  if (!user) return false
  const founder = canSeeCeo(user)
  if (l.who === 'founder' && !founder) return false
  if (l.who === 'staff' && founder) return false
  if (l.who === 'member' && (founder || user.impersonator || !ctx?.biz)) return false
  return canAccessRoute(user.role, l.to, user.secondaryRole)
}

/**
 * Есть ли у сотрудника бизнесы (команда или мэр) — для пункта «Бизнесы». Берёт /game/me (тот же
 * кэш, что «Мой город»); спрашивает сервер, только когда active (человек в разделе «Игра»), иначе
 * отвечает по уже загруженному. Основателю — false (у него свой пункт).
 */
export function useGameBiz(user: GameNavUser | null | undefined, active: boolean): boolean {
  const staff = !!user && !canSeeCeo(user) && !user.impersonator
  const q = useQuery({
    queryKey: gameKeys.me,
    queryFn: gameApi.me,
    enabled: staff && active,
    staleTime: 60_000,
    select: d => (d?.projects?.length ?? 0) > 0,
  })
  return staff && q.data === true
}
